/* =====================================================
   QUICKLY — Track Order
   Statut réel + Carte (restaurant / client / livreur)
===================================================== */

import { db, auth } from "./firebase.js";

import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* ===== CONSTANTES ===== */
const SPEED_KMH = 22; // تقدير احتياطي فقط (إذا تعذر حساب مسار الطريق)
const ROAD_FACTOR = 1.3; // تقدير احتياطي فقط
const STALE_SECONDS = 120; // نتجاهل موقعاً أقدم من دقيقتين
const OVERDUE_MINUTES = 120; // بعدها لا نعرض تقديراً

// حساب مسار الطريق (OSRM). يمكن تبديل العنوان لاحقاً بخادمك الخاص
const ROUTE_API = "https://router.project-osrm.org/route/v1/driving/";
const ROUTE_TIMEOUT_MS = 6000;
const ROUTE_MOVE_METERS = 150; // نعيد الحساب فقط إذا تحرك السائق أكثر من 150 م
const ROUTE_MIN_GAP_MS = 20000; // وبفاصل لا يقل عن 20 ثانية
const ROUTE_RETRY_MS = 60000; // بعد أي فشل ننتظر دقيقة


/* ===== STATE ===== */
let orderId = null;
let orderData = null;
let currentUser = null;

let unsubscribeOrder = null;
let unsubscribeDriver = null;
let trackedDriverId = null;
let driverProfile = null;
let locFromOrder = null;
let locFromDoc = null;
let driverLoc = null;
let etaTimer = null;
let selectedRating = 0;
let started = false;

let place = null;          // restaurant / boutique
let placeKey = "";

let map = null;
let customerMarker = null;
let placeMarker = null;
let driverMarker = null;
let fitSig = "";

/* ===== DOM ===== */
const $ = id => document.getElementById(id);

const loader = $("appLoader");
const mainHeader = $("mainHeader");
const mapEl = $("map");
const bottomSheet = $("bottomSheet");
const errorState = $("errorState");
const recenterBtn = $("recenterBtn");

/* ===== ICONS ===== */
function refreshIcons() {
  if (window.lucide?.createIcons) {
    try { window.lucide.createIcons(); } catch (_) { /* ignore */ }
  }
}

/* ===== TOAST ===== */
function showToast(message, type = "success") {
  const container = $("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;

  const icon = document.createElement("i");
  icon.setAttribute("data-lucide", type === "success" ? "circle-check" : "circle-alert");

  const text = document.createElement("span");
  text.textContent = message;

  toast.append(icon, text);
  container.appendChild(toast);
  refreshIcons();

  setTimeout(() => {
    toast.style.transition = "opacity .3s";
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/* ===== HELPERS ===== */
function escapeHtml(s) {
  const map = {
    "\u0026": "\u0026amp;",
    "\u003c": "\u0026lt;",
    "\u003e": "\u0026gt;",
    "\u0022": "\u0026quot;",
    "\u0027": "\u0026#039;"
  };
  return String(s ?? "").replace(/[\u0026\u003c\u003e\u0022\u0027]/g, ch => map[ch]);
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

function formatTime(date) {
  if (!date) return "";
  return date.toLocaleTimeString("ar-MA", { hour: "2-digit", minute: "2-digit" });
}

function validCoords(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0);
}

// distance en km (formule de Haversine) entre deux points {lat,lng}
function distanceKm(a, b) {
  const R = 6371, rad = x => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function formatKm(km) {
  return km < 1 ? Math.max(50, Math.round(km * 1000 / 10) * 10) + " م" : km.toFixed(1) + " كم";
}

function travelMinutes(km) {
  return Math.ceil((km * ROAD_FACTOR / SPEED_KMH) * 60) + 1;
}

// يحوّل 06XXXXXXXX إلى صيغة دولية مناسبة لروابط واتساب
function toIntlPhone(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = "212" + digits.slice(1);
  return digits;
}

/* ===== STATUS CONFIG ===== */
const STATUS_ALIASES = {
  pending: "pending", new: "pending",
  confirmed: "confirmed",
  preparing: "preparing",
  ready: "ready",
  searching_driver: "searching_driver",
  assigned: "assigned", "driver assigned": "assigned", driver_assigned: "assigned",
  accepted: "accepted",
  picked_up: "picked_up", "picked up": "picked_up",
  on_the_way: "on_the_way", "on the way": "on_the_way", ontheway: "on_the_way", onway: "on_the_way",
  delivered: "delivered", completed: "delivered",
  cancelled: "cancelled", canceled: "cancelled",
  rejected: "rejected"
};

function normalizeStatus(raw) {
  return STATUS_ALIASES[String(raw || "").trim().toLowerCase()] || "pending";
}

const STATUS_CONFIG = {
  pending:    { title: "تم استلام طلبك",            subtitle: "جاري تأكيد الطلب",            badge: "قيد المراجعة", step: 0 },
  confirmed:  { title: "تم تأكيد طلبك",            subtitle: "المطعم سيبدأ التحضير قريباً", badge: "مؤكد",         step: 1 },
  preparing:  { title: "جاري التحضير",             subtitle: "المطعم يحضر طلبك الآن",       badge: "قيد التحضير",  step: 1 },
  ready:      { title: "الطلب جاهز",               subtitle: "في انتظار السائق",            badge: "جاهز",         step: 2 },
  searching_driver: { title: "نبحث عن سائق قريب", subtitle: "نرسل طلبك إلى السائقين المتاحين", badge: "جاري البحث عن سائق", step: 2 },
  assigned:   { title: "تم تعيين السائق",          subtitle: "سيتوجه للمطعم قريباً",        badge: "معيّن",        step: 2 },
  accepted:   { title: "السائق في الطريق للمطعم",  subtitle: "سيستلم طلبك قريباً",          badge: "في الطريق",    step: 2 },
  picked_up:  { title: "تم استلام طلبك",           subtitle: "السائق في الطريق إليك",       badge: "مع السائق",    step: 3 },
  on_the_way: { title: "السائق في الطريق إليك",    subtitle: "يصل خلال دقائق",              badge: "في الطريق",    step: 3 },
  delivered:  { title: "تم التسليم بنجاح",         subtitle: "بالهناء والشفاء!",            badge: "مكتمل",        step: 4 },
  cancelled:  { title: "تم إلغاء الطلب",           subtitle: "نأسف لذلك",                   badge: "ملغي",         step: -1 },
  rejected:   { title: "تم رفض الطلب",             subtitle: "المطعم غير قادر على التحضير", badge: "مرفوض",        step: -1 }
};

const TIMELINE_STEPS = [
  { key: "pending",    title: "تم استلام الطلب", icon: "clipboard-check", fields: ["createdAt"] },
  { key: "preparing",  title: "جاري التحضير",    icon: "chef-hat",        fields: ["preparingAt", "confirmedAt"] },
  { key: "on_the_way", title: "في الطريق",       icon: "bike",            fields: ["on_the_wayAt", "onTheWayAt", "pickedUpAt", "picked_upAt"] },
  { key: "delivered",  title: "تم التسليم",      icon: "house",           fields: ["deliveredAt"] }
];

// الحالات التي يكون فيها السائق مرتبطاً فعلاً بهذا الطلب
const DRIVER_STATUSES = ["assigned", "accepted", "picked_up", "on_the_way"];
const TO_CUSTOMER_STATUSES = ["picked_up", "on_the_way"];

const isTerminal = status => ["delivered", "cancelled", "rejected"].includes(status);
const getStatus = () => normalizeStatus(orderData?.status);
const getConfig = () => STATUS_CONFIG[getStatus()];

function driverIsOnThisOrder() {
  return !!(orderData?.driverId || orderData?.driverName) &&
    DRIVER_STATUSES.includes(getStatus());
}

/* ===== COORDS ===== */
function getCustomerCoords() {
  const d = orderData?.delivery;
  const lat = Number(d?.latitude ?? d?.lat ?? orderData?.latitude ?? orderData?.customerLat ?? orderData?.location?.lat ?? orderData?.location?.latitude);
  const lng = Number(d?.longitude ?? d?.lng ?? orderData?.longitude ?? orderData?.customerLng ?? orderData?.location?.lng ?? orderData?.location?.longitude);
  return validCoords(lat, lng) ? { lat, lng } : null;
}

function getPlaceCoords() {
  if (place && validCoords(place.lat, place.lng)) return { lat: place.lat, lng: place.lng };
  const r = orderData?.restaurantLocation;
  const lat = Number(r?.lat ?? r?.latitude);
  const lng = Number(r?.lng ?? r?.longitude);
  return validCoords(lat, lng) ? { lat, lng } : null;
}

/* ===== RESTAURANT / STORE (من قاعدة البيانات الحقيقية) ===== */
async function loadPlace() {
  const id = orderData.storeId || orderData.restaurantId;
  if (!id) return;

  const col = orderData.storeId ? "stores" : "restaurants";
  const key = col + "/" + id;
  if (key === placeKey) return;
  placeKey = key;

  try {
    const snap = await getDoc(doc(db, col, id));
    if (!snap.exists()) { place = null; renderPlace(); return; }

    const p = snap.data();
       place = {
      name: p.name || "",
      lat: Number(p.lat ?? p.latitude ?? p.location?.lat ?? p.location?.latitude),
      lng: Number(p.lng ?? p.longitude ?? p.location?.lng ?? p.location?.longitude),
      deliveryTime: p.deliveryTime || ""
    };
  } catch (err) {
    console.warn("Place load:", err);
    place = null;
  }

  renderHeader();
  renderPlace();
  ensureMap();
  renderETA();
}

/* ===== ETA ===== */
function parseMinutes(text, fallback) {
  const nums = String(text || "").match(/\d+/g);
  return nums ? Math.max(...nums.map(Number)) : fallback;
}

/* 1) وقت التحضير: يحدده المطعم فقط (بدون قيمة افتراضية) */
/* 1) وقت التحضير: يحدده المطعم فقط (الحقل preparationTime في وثيقة الطلب) */
function getPrepMinutes() {
  const m = Number(orderData?.preparationTime);
  return Number.isFinite(m) && m > 0 ? Math.round(m) : null;
}

/* 2) وقت التوصيل: مسار الطريق الفعلي بعد استلام السائق */
let routeInfo = null; // { from, to, km, minutes, at }
let routeBusy = false;
let routeFailedAt = 0;

const metersBetween = (a, b) => distanceKm(a, b) * 1000;

// نقطة الانطلاق: موقع السائق إن وُجد، وإلا موقع المطعم
function routeOrigin() {
  return driverLoc || getPlaceCoords();
}

function routeIsUsable(from, to) {
  return !!routeInfo &&
    metersBetween(routeInfo.to, to) < 30 &&
    metersBetween(routeInfo.from, from) < 300;
}

async function refreshRoute() {
  const to = getCustomerCoords();
  const from = routeOrigin();
  if (!to || !from || routeBusy) return;
  if (Date.now() - routeFailedAt < ROUTE_RETRY_MS) return;
  
  if (routeInfo && metersBetween(routeInfo.to, to) < 30) {
    const moved = metersBetween(routeInfo.from, from);
    if (moved < ROUTE_MOVE_METERS || Date.now() - routeInfo.at < ROUTE_MIN_GAP_MS) return;
  }
  
  routeBusy = true;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ROUTE_TIMEOUT_MS);
  
  try {
    const url = ROUTE_API + from.lng + "," + from.lat + ";" + to.lng + "," + to.lat + "?overview=full&geometries=geojson";
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    const r = data?.routes?.[0];
    if (data?.code !== "Ok" || !r || !Number.isFinite(r.duration) || !Number.isFinite(r.distance)) {
      throw new Error("no route");
    }
    routeInfo = { from, to, km: r.distance / 1000, minutes: r.duration / 60, at: Date.now(), coords: r.geometry?.coordinates || null };
    drawRoute();
    routeFailedAt = 0;
  } catch (err) {
    console.warn("Route:", err);
    routeFailedAt = Date.now();
  } finally {
    clearTimeout(timer);
    routeBusy = false;
  }
  renderETA();
}

function calculateETA() {
  const status = getStatus();
  if (isTerminal(status)) return { minutes: 0, progress: 100, note: "" };
  
  const created = toDate(orderData.createdAt);
  const elapsed = created ? (Date.now() - created.getTime()) / 60000 : 0;
  
  if (elapsed > OVERDUE_MINUTES) {
    return { minutes: null, progress: 95, note: "الطلب يستغرق وقتاً أطول من المعتاد، تواصل مع الدعم" };
  }
  
  // بعد استلام السائق للطلب: وقت التوصيل المتوقع
  if (TO_CUSTOMER_STATUSES.includes(status)) {
    const customer = getCustomerCoords();
    const from = routeOrigin();
    if (!customer || !from) return { minutes: null, progress: 70, note: "" };
    
    let minutes, note;
    if (routeIsUsable(from, customer)) {
      minutes = Math.max(1, Math.ceil(routeInfo.minutes) + 1);
      note = "المسافة عبر الطريق " + formatKm(routeInfo.km);
    } else {
      const km = distanceKm(from, customer);
      minutes = Math.max(1, travelMinutes(km));
      note = "تقدير تقريبي (" + formatKm(km) + " في خط مستقيم)";
    }
    const progress = Math.min(95, Math.max(70, Math.round((elapsed / (elapsed + minutes)) * 100)));
    return { minutes, progress, note };
  }
  
  // قبل الاستلام: وقت التحضير الذي حدده المطعم
  if (["pending", "confirmed", "preparing"].includes(status)) {
    const prep = getPrepMinutes();
    if (prep) {
      return {
        minutes: prep,
        progress: Math.min(60, Math.round((elapsed / prep) * 60)),
        note: "وقت التحضير الذي حدده المطعم"
      };
    }
    return { minutes: null, progress: 5, note: "في انتظار تحديد المطعم لوقت التحضير" };
  }
  
  // ready / searching_driver / assigned / accepted
  return { minutes: null, progress: 65, note: "سيظهر وقت التوصيل بعد استلام السائق للطلب" };
}

/* ===== RENDER ===== */
function renderHeader() {
  const cfg = getConfig();
  const status = getStatus();

  $("restaurantName").textContent =
    place?.name || orderData.restaurantName || orderData.storeName || "المطعم";
  $("orderStatus").textContent = cfg.subtitle;
  $("orderNumber").textContent = "#" + String(orderData.orderNumber || orderData.id).substring(0, 8).toUpperCase();
  $("statusBadgeText").textContent = cfg.badge;

  const badge = $("statusBadge");
  badge.classList.toggle("is-delivered", status === "delivered");
  badge.classList.toggle("is-cancelled", status === "cancelled" || status === "rejected");
}
function drawRoute() {
  if (!window.BlinkTrackingMap) return;
  const to = getCustomerCoords();
  const show = TO_CUSTOMER_STATUSES.includes(getStatus()) && routeInfo?.coords && to && routeIsUsable(routeOrigin(), to);
  window.BlinkTrackingMap.setRoute(show ? routeInfo.coords : null);
}
function renderETA() {
  if (!orderData) return;
  if (TO_CUSTOMER_STATUSES.includes(getStatus())) refreshRoute();
  drawRoute();// ← الجديد
  const { minutes, progress, note } = calculateETA();

  $("etaMinutes").textContent = minutes === null ? "—" : minutes;
  $("etaUnit").classList.toggle("hidden", minutes === null);
  $("etaFill").style.width = progress + "%";

  const noteEl = $("etaNote");
  noteEl.textContent = note;
  noteEl.classList.toggle("hidden", !note);
}

function stepSubtitle(step, state) {
  const date = step.fields.map(f => toDate(orderData[f])).find(Boolean);
  const time = formatTime(date);

  if (state === "completed") return time ? "تم في " + time : "تم";
  if (state === "active") return time ? "بدأ في " + time : "الآن";
  return "قيد الانتظار";
}

function renderTimeline() {
  const currentStep = getConfig().step;

  $("timeline").innerHTML = TIMELINE_STEPS.map((step, i) => {
    const state = currentStep > i ? "completed" : currentStep === i ? "active" : "";

    return `
      <div class="step ${state}">
        <div class="step-circle">
          <i data-lucide="${state === "completed" ? "check" : step.icon}"></i>
        </div>
        <div class="step-body">
          <span>${escapeHtml(step.title)}</span>
          <small>${escapeHtml(stepSubtitle(step, state))}</small>
        </div>
      </div>`;
  }).join("");
}

function renderStatusBlocks() {
  const status = getStatus();
  const cancelled = status === "cancelled" || status === "rejected";

  $("cancelledBox").classList.toggle("hidden", !cancelled);
  if (cancelled) $("cancelledTitle").textContent = getConfig().title;

  $("timeline").classList.toggle("hidden", cancelled);
  $("etaCard").classList.toggle("hidden", cancelled || status === "delivered");
}

function renderDriver() {
  const card = $("driverCard");

  // السائق لا يظهر إلا إذا كان الطلب فعلاً معه
  if (!driverIsOnThisOrder()) {
    card.classList.add("hidden");
    return;
  }

  card.classList.remove("hidden");
  $("driverName").textContent = orderData.driverName || driverProfile?.name || "السائق";

  const phone = toIntlPhone(orderData.driverPhone || driverProfile?.phone);
  const call = $("callBtn");
  const wa = $("whatsappBtn");

  if (phone) {
    call.href = "tel:+" + phone;
    wa.href = "https://wa.me/" + phone;
    call.classList.remove("disabled");
    wa.classList.remove("disabled");
  } else {
    call.removeAttribute("href");
    wa.removeAttribute("href");
    call.classList.add("disabled");
    wa.classList.add("disabled");
  }

  const rating = Number(orderData.driverRating ?? driverProfile?.rating);
  $("ratingChip").classList.toggle("hidden", !Number.isFinite(rating) || rating <= 0);
  if (Number.isFinite(rating) && rating > 0) $("driverRating").textContent = rating.toFixed(1);

  const vehicle = driverProfile?.vehicle || orderData.driverVehicle || "";
  $("driverVehicle").textContent = vehicle;
  $("driverVehicle").classList.toggle("hidden", !vehicle);
}

function renderPlace() {
  const card = $("placeCard");
  const name = place?.name || orderData.restaurantName || orderData.storeName;

  if (!name) { card.classList.add("hidden"); return; }

  card.classList.remove("hidden");
  $("placeName").textContent = name;

  const link = $("placeLink");
  const pt = getPlaceCoords();
  if (pt) {
    link.href = `https://www.google.com/maps?q=${pt.lat},${pt.lng}`;
    link.classList.remove("hidden");
  } else {
    link.removeAttribute("href");
    link.classList.add("hidden");
  }
}

function renderAddress() {
  $("deliveryAddress").textContent =
    orderData.delivery?.address || orderData.address || orderData.deliveryAddress || orderData.customerAddress || "—";
}

function renderDelivered() {
  const delivered = getStatus() === "delivered";
  $("deliveredActions").classList.toggle("hidden", !delivered);

  if (!delivered) return;

  $("rateBtn").classList.toggle("hidden", !reviewsReady() || allReviewsDone());
  triggerConfetti();
  maybeAutoOpenRating();
}

/* ===== CONFETTI ===== */
function triggerConfetti() {
  const key = "confettiShown_" + orderId;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch (_) { /* ignore */ }

  const colors = [, "#10B981", "#F59E0B", "#EF4444", "#8B5CF6"];
  const cont = $("confettiContainer");

  for (let i = 0; i < 60; i++) {
    const c = document.createElement("div");
    c.className = "confetti";
    c.style.left = Math.random() * 100 + "%";
    c.style.top = "-10px";
    c.style.background = colors[Math.floor(Math.random() * colors.length)];
    c.style.animationDelay = Math.random() * 0.5 + "s";
    c.style.animationDuration = (2 + Math.random() * 1.5) + "s";
    cont.appendChild(c);
    setTimeout(() => c.remove(), 4500);
  }
}

let mapCreated = false;

// علامة المطعم تظهر فقط قبل استلام السائق للطلب (حسب status الحقيقي في Firestore)
function placeForMap() {
  const s = getStatus();
  return (TO_CUSTOMER_STATUSES.includes(s) || s === "delivered") ? null : getPlaceCoords();
}

function allPoints() {
  return [getCustomerCoords(), placeForMap(), driverLoc].filter(Boolean);
}

// ارتفاع الجزء الذي تغطيه الورقة السفلية، حتى لا تختفي النقاط تحتها
function mapPadding() {
  const sheetH = Math.min(bottomSheet.offsetHeight || 0, window.innerHeight * 0.6);
  return { top: 30, left: 50, right: 50, bottom: sheetH + 20 };
}

function fitAll(animate = true) {
  if (window.BlinkTrackingMap) window.BlinkTrackingMap.fit(animate);
}

function hideMapUi() {
  mapEl.classList.add("hidden");
  recenterBtn.classList.add("hidden");
  document.body.classList.add("no-map");
}

function ensureMap() {
  const customer = getCustomerCoords();
 const placePt = placeForMap();
  const pts = allPoints();
  window.__mapDbg = { pts: pts.length, created: mapCreated, ml: !!window.maplibregl, tm: !!window.BlinkTrackingMap };
  
  // لا خريطة بدون أي نقطة حقيقية، وبدون مكتبة الخريطة
  if (!pts.length || !window.maplibregl || !window.BlinkTrackingMap) {
    if (window.BlinkTrackingMap) window.BlinkTrackingMap.destroy();
    mapCreated = false;
    hideMapUi();
    return;
  }
  
  mapEl.classList.remove("hidden");
  recenterBtn.classList.remove("hidden");
  document.body.classList.remove("no-map");
  
  if (!mapCreated) {
    // تُنشأ الخريطة مرة واحدة فقط
    mapCreated = window.BlinkTrackingMap.create("map", {
      customer,
      restaurant: placePt,
      driver: driverLoc,
      getPadding: mapPadding
    });
    if (!mapCreated) hideMapUi();
    return;
  }
  
  // في الحالات التالية نحدّث النقاط فقط (السائق يتحرك بسلاسة)
  window.BlinkTrackingMap.update({ customer, restaurant: placePt, driver: driverLoc });
}

recenterBtn.addEventListener("click", () => fitAll(true));
window.addEventListener("resize", () => { if (map) map.invalidateSize(); });

/* ===== DRIVER TRACKING ===== */
// موقع صالح فقط إذا كان حديثاً (أقل من دقيقتين)
function parseLoc(obj, atValue) {
  if (!obj) return null;
  const lat = Number(obj.lat ?? obj.latitude);
  const lng = Number(obj.lng ?? obj.longitude ?? obj.lon);
  if (!validCoords(lat, lng)) return null;

  const at = toDate(atValue ?? obj.updatedAt);
  if (at && (Date.now() - at.getTime()) / 1000 > STALE_SECONDS) return null;

  return { lat, lng, at };
}

function refreshDriverLoc() {
  const a = locFromOrder, b = locFromDoc;
  if (a && b) driverLoc = a.at && b.at && b.at > a.at ? b : a;
  else driverLoc = a || b || null;
}



// يُستدعى مع كل تحديث للطلب: يتتبع السائق فقط عندما يكون الطلب معه
function stopDriverTracking() {
  if (unsubscribeDriver) { unsubscribeDriver(); unsubscribeDriver = null; }
  trackedDriverId = null;
  driverProfile = null;
  locFromOrder = null;
  locFromDoc = null;
  driverLoc = null;
}

// الموقع يأتي من وثيقة الطلب نفسها (القواعد تمنع الزبون من قراءة drivers/{id})
function ensureDriverTracking() {
  const driverId = orderData.driverId || null;
  const live = driverId && driverIsOnThisOrder();

  if (!live) {
    if (trackedDriverId || driverLoc) stopDriverTracking();
    return;
  }

  trackedDriverId = driverId;
  driverProfile = null;
  locFromDoc = null;
  locFromOrder = parseLoc(orderData.driverLocation, orderData.driverLocationUpdatedAt);
  refreshDriverLoc();
}

/* ===== RENDER ALL ===== */
function renderAll() {
  if (!orderData) return;

  ensureDriverTracking();
  loadPlace();

  renderHeader();
  renderStatusBlocks();
  renderTimeline();
  renderDriver();
  renderPlace();
  renderAddress();
  renderDelivered();
  ensureMap();
  renderETA();

  loader.classList.add("hidden");
  errorState.classList.add("hidden");
  mainHeader.classList.remove("hidden");
  bottomSheet.classList.remove("hidden");

  refreshIcons();
}

function showError() {
  stopDriverTracking();
  loader.classList.add("hidden");
  mainHeader.classList.add("hidden");
  bottomSheet.classList.add("hidden");
  mapEl.classList.add("hidden");
  recenterBtn.classList.add("hidden");
  errorState.classList.remove("hidden");
  refreshIcons();
}

/* ===== LISTEN TO ORDER ===== */
function startListening() {
  if (started) return;
  started = true;

  const params = new URLSearchParams(location.search);
  orderId = params.get("id") || params.get("orderId") || localStorage.getItem("lastOrderId");

    if (!orderId) {
    showError();
    return;
  }
  
  startReviewListeners();
  
  unsubscribeOrder = onSnapshot(
    doc(db, "orders", orderId),
    snap => {
      if (!snap.exists()) {
        showError();
        return;
      }

      const data = { id: snap.id, ...snap.data() };

      // الطلب يخص صاحبه فقط
      if (data.uid && currentUser && data.uid !== currentUser.uid) {
        showError();
        return;
      }

      orderData = data;
      renderAll();
    },
    err => {
      console.error("Order listener:", err);
      showError();
    }
  );

  // كل 30 ثانية: نتخلص من المواقع القديمة ونعيد حساب الوقت
  etaTimer = setInterval(() => {
    if (!orderData) return;
    if (isTerminal(getStatus())) { clearInterval(etaTimer); return; }

    if (trackedDriverId) {
      locFromOrder = parseLoc(orderData.driverLocation, orderData.driverLocationUpdatedAt);
      if (locFromDoc?.at && (Date.now() - locFromDoc.at.getTime()) / 1000 > STALE_SECONDS) locFromDoc = null;
      refreshDriverLoc();
      ensureMap();
    }
    renderETA();
  }, 30000);
}

// نبدأ الاستماع بعد اكتمال تسجيل الدخول (وإلا ترفضه قواعد Firestore)
onAuthStateChanged(auth, user => {
  currentUser = user;

  if (!user) {
    location.replace("login.html");
    return;
  }

  startListening();
});

window.addEventListener("pagehide", () => {
  if (unsubscribeOrder) { unsubscribeOrder(); unsubscribeOrder = null; }
  if (unsubscribeDriver) { unsubscribeDriver(); unsubscribeDriver = null; }
  stopReviewListeners();
  if (etaTimer) { clearInterval(etaTimer); etaTimer = null; }
  // يسمح بإعادة التشغيل عند الرجوع للصفحة من الذاكرة (bfcache) بدل بقائها متجمدة
  started = false;
});

// عند العودة للصفحة (مثلاً من تطبيق آخر على iPhone) نعيد الاستماع لحالة الطلب
window.addEventListener("pageshow", e => {
  if (e.persisted && currentUser) startListening();
});

/* ===== BACK + SHEET ===== */
$("backBtn").addEventListener("click", () => {
  if (history.length > 1) history.back();
  else location.href = "my-orders.html";
});

const handle = $("sheetHandle");
const toggleSheet = () => bottomSheet.classList.toggle("expanded");
handle.addEventListener("click", toggleSheet);
handle.addEventListener("keydown", e => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSheet(); }
});
/* ===== RATING (restaurant + driver, independent) ===== */
const RV_I18N = {
  fr: {
    tab_restaurant: "Restaurant", tab_driver: "Livreur",
    q_restaurant: "Comment était votre repas ?",
    q_driver: "Comment s'est passée la livraison ?",
    ph_restaurant: "Un commentaire sur le restaurant (optionnel)",
    ph_driver: "Un commentaire sur le livreur (optionnel)",
    labels: ["", "Très mauvais", "Mauvais", "Correct", "Bien", "Excellent"],
    choose: "Choisir une note", pick: "Choisissez une note",
    close: "Fermer", sending: "Envoi...",
    thanks: "Merci pour votre avis", sent_note: "Votre avis a bien été envoyé",
    already: "Déjà noté", denied: "Avis refusé ou déjà envoyé",
    failed: "Échec de l'envoi, réessayez",
    default_restaurant: "Restaurant", default_driver: "Livreur"
  },
  ar: {
    tab_restaurant: "المطعم", tab_driver: "السائق",
    q_restaurant: "كيف كانت وجبتك؟",
    q_driver: "كيف كان التوصيل؟",
    ph_restaurant: "تعليق عن المطعم (اختياري)",
    ph_driver: "تعليق عن السائق (اختياري)",
    labels: ["", "سيء جداً", "سيء", "مقبول", "جيد", "ممتاز"],
    choose: "اختر تقييماً", pick: "اختر عدد النجوم",
    close: "إغلاق", sending: "جاري الإرسال...",
    thanks: "شكراً لتقييمك", sent_note: "تم إرسال تقييمك بنجاح",
    already: "تم التقييم مسبقاً", denied: "التقييم مرفوض أو أُرسل مسبقاً",
    failed: "فشل الإرسال، حاول مرة أخرى",
    default_restaurant: "المطعم", default_driver: "السائق"
  },
  en: {
    tab_restaurant: "Restaurant", tab_driver: "Driver",
    q_restaurant: "How was your meal?",
    q_driver: "How was the delivery?",
    ph_restaurant: "A comment about the restaurant (optional)",
    ph_driver: "A comment about the driver (optional)",
    labels: ["", "Very bad", "Bad", "Okay", "Good", "Excellent"],
    choose: "Choose a rating", pick: "Choose a rating",
    close: "Close", sending: "Sending...",
    thanks: "Thanks for your feedback", sent_note: "Your review has been sent",
    already: "Already rated", denied: "Review rejected or already sent",
    failed: "Could not send, please try again",
    default_restaurant: "Restaurant", default_driver: "Driver"
  }
};

function rvLang() {
  const l = window.QuicklyCore?.getLang?.() || "fr";
  return RV_I18N[l] ? l : "fr";
}
const rv = key => RV_I18N[rvLang()][key];

// وثيقة واحدة لكل طلب ولكل نوع، ومعرّفها = orderId (لا يمكن تقييم نفس الطلب مرتين)
const REVIEW_COL = { restaurant: "restaurant_reviews", driver: "driver_reviews" };

const reviews = { restaurant: null, driver: null };          // التقييم المحفوظ أو null
const reviewLoaded = { restaurant: false, driver: false };
const reviewDrafts = {                                       // مسودات تبقى عند إغلاق النافذة
  restaurant: { rating: 0, comment: "" },
  driver: { rating: 0, comment: "" }
};
let activeReviewTab = "restaurant";
let reviewUnsubs = [];
let autoRateKind = new URLSearchParams(location.search).get("rate");

function reviewKinds() {
  const kinds = [];
  if (orderData?.restaurantId) kinds.push("restaurant");
  if (orderData?.driverId) kinds.push("driver");   // لا تقييم سائق بدون سائق مرتبط
  return kinds;
}
const reviewsReady = () => reviewLoaded.restaurant && reviewLoaded.driver;
const allReviewsDone = () => reviewKinds().every(k => !!reviews[k]);

function startReviewListeners() {
  stopReviewListeners();
  Object.keys(REVIEW_COL).forEach(kind => {
    const unsub = onSnapshot(
      doc(db, REVIEW_COL[kind], orderId),
      snap => {
        reviews[kind] = snap.exists() ? snap.data() : null;
        reviewLoaded[kind] = true;
        onReviewsChanged();
      },
      err => {
        console.warn("Review listener (" + kind + "):", err);
        reviewLoaded[kind] = true;
        onReviewsChanged();
      }
    );
    reviewUnsubs.push(unsub);
  });
}

function stopReviewListeners() {
  reviewUnsubs.forEach(u => u());
  reviewUnsubs = [];
}

function onReviewsChanged() {
  if (!orderData) return;
  renderDelivered();
  if (!$("ratingModal").classList.contains("hidden")) renderReviewSheet();
}

function targetInfo(kind) {
  if (kind === "driver") {
    return {
      name: orderData.driverName || driverProfile?.name || rv("default_driver"),
      photo: orderData.driverPhoto || orderData.driverImage || ""
    };
  }
  return {
    name: place?.name || orderData.restaurantName || rv("default_restaurant"),
    photo: orderData.restaurantLogo || ""
  };
}

function renderReviewStars() {
  const kind = activeReviewTab;
  const saved = reviews[kind];
  const rating = saved ? Number(saved.rating) || 0 : reviewDrafts[kind].rating;

  document.querySelectorAll(".star-btn").forEach(b => {
    b.classList.toggle("active", parseInt(b.dataset.value, 10) <= rating);
    b.disabled = !!saved;
  });
  $("starsRow").classList.toggle("is-locked", !!saved);

  const label = $("ratingLabel");
  label.textContent = rating > 0 ? rv("labels")[rating] : rv("choose");
  label.classList.toggle("has-value", rating > 0);
}

function renderReviewSheet() {
  const kinds = reviewKinds();
  if (!kinds.length) { closeRatingModal(); return; }
  if (!kinds.includes(activeReviewTab)) activeReviewTab = kinds[0];

  const kind = activeReviewTab;
  const saved = reviews[kind];

  // التبويبات
  $("rvTabs").classList.toggle("hidden", kinds.length < 2);
  document.querySelectorAll(".rv-tab").forEach(tab => {
    const k = tab.dataset.target;
    tab.classList.toggle("hidden", !kinds.includes(k));
    tab.classList.toggle("active", k === kind);
    tab.setAttribute("aria-selected", String(k === kind));
    tab.querySelector(".rv-tab-label").textContent = rv("tab_" + k);
    tab.querySelector(".rv-tab-check")?.classList.toggle("hidden", !reviews[k]);
  });

  // بطاقة الهدف (اسم + شعار/صورة أو الحرف الأول)
  const info = targetInfo(kind);
  $("rvTargetKind").textContent = rv("tab_" + kind);
  $("rvTargetName").textContent = info.name;

  const av = $("rvAvatar");
  av.replaceChildren();
  const letter = document.createElement("span");
  letter.textContent = (String(info.name).trim()[0] || "B").toUpperCase();
  av.appendChild(letter);
  if (info.photo) {
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.src = info.photo;
    img.onerror = () => img.remove();
    av.appendChild(img);
  }

  // السؤال + التعليق
  $("rvQuestion").textContent = rv("q_" + kind);
  const box = $("ratingComment");
  box.placeholder = rv("ph_" + kind);
  box.value = saved ? (saved.feedback || "") : reviewDrafts[kind].comment;
  box.disabled = !!saved;

  // الأزرار
  $("submitRatingBtn").classList.toggle("hidden", !!saved);
  $("rvCloseBtn").textContent = rv("close");
  $("rvCloseBtn").classList.toggle("rv-wide", !!saved);
  $("rvDone").textContent = rv("sent_note");
  $("rvDone").classList.toggle("hidden", !saved);

  renderReviewStars();
  refreshIcons();
}

function openRatingModal(preferred) {
  if (!orderData || getStatus() !== "delivered") return;

  const kinds = reviewKinds();
  if (!kinds.length || allReviewsDone()) {
    showToast(rv("already"), "error");
    return;
  }

  activeReviewTab = kinds.includes(preferred) && !reviews[preferred]
    ? preferred
    : kinds.find(k => !reviews[k]);

  $("ratingModal").classList.remove("hidden");
  renderReviewSheet();
}

// الإغلاق لا يمسح المسودات ولا التقييمات المحفوظة
function closeRatingModal() {
  $("ratingModal").classList.add("hidden");
}

// فتح تلقائي عند القدوم من My Orders (?rate=restaurant | driver)
function maybeAutoOpenRating() {
  if (!autoRateKind || !orderData || getStatus() !== "delivered" || !reviewsReady()) return;
  const kind = autoRateKind;
  autoRateKind = null;
  if (!allReviewsDone()) openRatingModal(kind);
}

document.querySelectorAll(".star-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    if (reviews[activeReviewTab]) return;
    reviewDrafts[activeReviewTab].rating = parseInt(btn.dataset.value, 10);
    renderReviewStars();
  });
});

$("ratingComment").addEventListener("input", () => {
  if (!reviews[activeReviewTab]) reviewDrafts[activeReviewTab].comment = $("ratingComment").value;
});

document.querySelectorAll(".rv-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    activeReviewTab = tab.dataset.target;
    renderReviewSheet();
  });
});

$("rateBtn").addEventListener("click", () => openRatingModal());
document.querySelectorAll("[data-close-rating]").forEach(el => el.addEventListener("click", closeRatingModal));

$("ratingModal").addEventListener("click", e => {
  if (e.target === $("ratingModal")) closeRatingModal();
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("ratingModal").classList.contains("hidden")) closeRatingModal();
});

async function submitReview() {
  const kind = activeReviewTab;
  const draft = reviewDrafts[kind];

  if (!currentUser || !orderData || getStatus() !== "delivered") return;
  if (!reviewKinds().includes(kind)) return;
  if (reviews[kind]) { showToast(rv("already"), "error"); return; }
  if (draft.rating < 1) { showToast(rv("pick"), "error"); return; }

  const btn = $("submitRatingBtn");
  const originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<i data-lucide="loader"></i><span>${rv("sending")}</span>`;
  refreshIcons();

  const payload = {
    orderId,
    restaurantId: orderData.restaurantId || null,
      userId: currentUser.uid,
      customerId: currentUser.uid,
      customerName: orderData.customerName || "",
      rating: draft.rating,
    rating: draft.rating,
    feedback: draft.comment.trim(),
    createdAt: serverTimestamp(),
    verified: true
  };
  if (kind === "driver") {
    payload.driverId = orderData.driverId;
    payload.driverName = orderData.driverName || "";
  } else {
    payload.restaurantName = orderData.restaurantName || place?.name || "";
  }

  try {
    await setDoc(doc(db, REVIEW_COL[kind], orderId), payload);

    reviewDrafts[kind] = { rating: 0, comment: "" };
    showToast(rv("thanks"));

    const next = reviewKinds().find(k => k !== kind && !reviews[k]);
    if (next) {
      activeReviewTab = next;     // ننتقل للتقييم الآخر إن لم يتم
      renderReviewSheet();
    } else {
      closeRatingModal();
    }
  } catch (err) {
    console.error(err);
    showToast(err?.code === "permission-denied" ? rv("denied") : rv("failed"), "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = originalHtml;
    refreshIcons();
  }
}

$("submitRatingBtn").addEventListener("click", submitReview);

/* ===== BOOT ===== */
refreshIcons();