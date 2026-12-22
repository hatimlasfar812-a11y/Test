import { db, auth } from "./driver-firebase.js";
import { initFCM, clearFCMAuth } from "./notifications.js?v=2"; // أضفنا ?v=2 هنا

import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, sendEmailVerification
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import {
  doc, getDoc, updateDoc, onSnapshot, collection, query, where,
  runTransaction, getDocs, serverTimestamp, arrayUnion
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* ===================== STATE ===================== */
const state = {
  user: null, driverData: null,
  activeOrders: [], historyOrders: [],
  currentOffer: null, offerTimer: null, offerDeadline: 0,
  map: null, driverMarker: null, customerMarker: null, restaurantMarker: null,
  heartbeatInterval: null, gpsInterval: null,
  currentLocation: null, lastLocationUpdate: 0, lastRouteUpdate: 0,
  unsubscribers: [], orderUnsubs: [],
  isProcessing: false, backgroundWritesLocked: false,
  offerDocs: [], dismissed: new Set(),
  formsBound: false, activeOrdersSnapshotReady: false,
  previousAdminStatus: null,
  backgroundWrites: new Set(),
  earningsPeriod: "today"
};

const $ = id => document.getElementById(id);
const isDelivered = s => ["delivered", "تم التوصيل"].includes(s);
const isCancelled = s => ["cancelled", "Cancelled", "rejected", "مرفوض", "ملغي"].includes(s);
const isOfferEligible = s => s === "searching_driver";

// إحصاءات تقييم السائق (من driver_reviews): { average, count } أو null
let ratingStats = null;

/* ===================== EXTERNAL ORDER HELPERS ===================== */
function isExternalOrder(order) {
  if (!order) return false;
  return order.orderType === "external" ||
    order.orderType === "package" ||
    order.orderSubtype === "external" ||
    (order.pickupLocation && !order.restaurantId);
}

function getPickupLabel(order) {
  if (isExternalOrder(order)) return order.pickupAddress || "نقطة استلام";
  return order.restaurantName || order.restaurant?.name || "المطعم";
}

function getPickupTitle(order) {
  return isExternalOrder(order) ? "نقطة الاستلام" : "المطعم";
}

function getDeliveryLabel(order) {
  return order.address || order.deliveryAddress || order.customerAddress || "عنوان غير محدد";
}

function getOrderTypeLabel(order) {
  if (!isExternalOrder(order)) return "طلب مطعم";
  if (order.orderType === "package") return "توصيل طرد";
  return "خدمة مخصصة";
}

function getDriverEarning(order) {
  return Number(order.driverFee ?? order.driverEarnings ?? order.deliveryFee ?? 0);
}

/* ===================== DISTANCE HELPERS ===================== */
function haversineKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const routeCache = new Map();
async function getRoadInfo(from, to) {
  if (!from || !to) return null;
  const key = `${from[0].toFixed(3)},${from[1].toFixed(3)}|${to[0].toFixed(3)},${to[1].toFixed(3)}`;
  if (routeCache.has(key)) return routeCache.get(key);
  let info = null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=false`, { signal: ctrl.signal });
    clearTimeout(t);
    const rt = (await r.json()).routes?.[0];
    if (rt) info = { km: rt.distance / 1000, min: Math.max(1, Math.round(rt.duration / 60)), approx: false };
  } catch (_) {}
  if (!info) { // احتياطي: خط مستقيم × 1.3
    const km = haversineKm(from, to) * 1.3;
    info = { km, min: Math.max(1, Math.round(km / 25 * 60)), approx: true };
  }
  routeCache.set(key, info);
  return info;
}
function formatKm(km) { return km < 1 ? `${Math.round(km * 1000)} م` : `${km.toFixed(1)} كم`; }
const fmtInfo = i => i ? `${i.approx ? "≈ " : ""}${formatKm(i.km)}` : "—";

// تحديث المسافة إلى الوجهة تلقائياً عند تحرك السائق
async function refreshDriverDistance() {
  if (!state.currentLocation) return;
  const els = document.querySelectorAll(".js-dist-target");
  for (const el of els) {
    const lat = parseFloat(el.dataset.lat), lng = parseFloat(el.dataset.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const info = await getRoadInfo(state.currentLocation, [lat, lng]);
    if (info) el.textContent = `${fmtInfo(info)} • ${info.min} د`;
  }
}

function waLink(phone) {
  let p = String(phone || "").replace(/\D/g, "");
  if (p.startsWith("00")) p = p.slice(2);
  else if (p.startsWith("0")) p = "212" + p.slice(1);
  return p ? `https://wa.me/${p}` : "";
}

function safeText(v, fb = "") { return v === null || v === undefined || v === "" ? fb : String(v); }
function setText(id, v) { const el = $(id); if (el) el.textContent = safeText(v); }
function setImage(id, v, fbName = "Driver") {
  const el = $(id); if (!el || el.tagName !== "IMG") return;
  const fallback = initialsAvatar(fbName);
  el.onerror = () => { el.onerror = null; el.src = fallback; };
  el.alt = fbName ? `صورة ${fbName}` : "صورة السائق";
  el.src = v || fallback;
}
function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ===================== BACKGROUND WRITES ===================== */
function trackBackgroundWrite(promise) {
  const tracked = Promise.resolve(promise);
  state.backgroundWrites.add(tracked);
  tracked.finally(() => state.backgroundWrites.delete(tracked));
  return tracked;
}
async function waitForBackgroundWrites() {
  const pending = [...state.backgroundWrites];
  if (pending.length) await Promise.allSettled(pending);
}
function canWriteBackground() { return !state.isProcessing && !state.backgroundWritesLocked; }

/* ===================== UI / TOAST / AUDIO ===================== */
function showToast(message, type = "success") {
  const c = $("toastContainer"); if (!c) return;
  const t = document.createElement("div");
  t.className = `toast ${type}`; t.textContent = message;
  c.appendChild(t); setTimeout(() => t.remove(), 3500);
}

const beepAudio = new Audio("https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3");
let offerSoundInterval = null;
function playOfferBeep() { try { beepAudio.currentTime = 0; beepAudio.volume = 1; beepAudio.play().catch(() => {}); } catch (_) {} }
function startOfferSound() { stopOfferSound(); playOfferBeep(); offerSoundInterval = setInterval(playOfferBeep, 1500); }
function stopOfferSound() { if (offerSoundInterval) { clearInterval(offerSoundInterval); offerSoundInterval = null; } }

window.enableAudio = async function () {
  const btn = $("audioPromptBtn");
  try {
    beepAudio.currentTime = 0; beepAudio.volume = 0.8;
    await beepAudio.play(); beepAudio.pause(); beepAudio.currentTime = 0;
    btn?.classList.add("activated"); if (btn) btn.style.display = "none";
    showToast("تم تفعيل نظام التنبيه الصوتي 🔔");
  } catch (_) {
    if (btn) btn.style.display = "none";
    showToast("لم يتم تفعيل الصوت. تحقق من إعدادات المتصفح", "error");
  }
};

const notifications = {
  items: [],
  key() { return state.driverData?.id ? `notifications_${state.driverData.id}` : null; },
  init() {
    const k = this.key(); if (!k) return;
    try { const s = localStorage.getItem(k); this.items = s ? JSON.parse(s) : []; if (!Array.isArray(this.items)) this.items = []; }
    catch (_) { this.items = []; }
    this.render(); this.updateBadge();
  },
  add(type, title, message) {
    const k = this.key(); if (!k) return;
    if (this.items.some(n => n.title === title && n.message === message)) return;
    this.items.unshift({ id: Date.now(), type, title, message, time: new Date().toISOString(), read: false });
    if (this.items.length > 50) this.items = this.items.slice(0, 50);
    this.save(); this.updateBadge(); this.render();
  },
  save() { const k = this.key(); if (!k) return; try { localStorage.setItem(k, JSON.stringify(this.items)); } catch (_) {} },
  updateBadge() {
    const b = $("notifBadge"); if (!b) return;
    const u = this.items.filter(n => !n.read).length;
    b.textContent = u > 9 ? "9+" : String(u); b.classList.toggle("hidden", u === 0);
  },
  markAllRead() { this.items.forEach(n => n.read = true); this.save(); this.updateBadge(); this.render(); },
  render() {
    const l = $("notificationsList"); if (!l) return;
    if (!this.items.length) {
      l.innerHTML = `<div class="empty-state"><i data-lucide="bell-off"></i><p>لا توجد إشعارات</p></div>`;
      window.lucide?.createIcons?.(); return;
    }
    l.innerHTML = this.items.map(n => {
      const color = n.type === "warning" ? "#EF4444" : n.type === "order" ? "#059669" : "#3B82F6";
      const icon = n.type === "warning" ? "alert-triangle" : n.type === "order" ? "package" : "info";
      const time = new Date(n.time).toLocaleString("ar-MA", { hour: "2-digit", minute: "2-digit" });
      return `<div style="padding:12px;border:1px solid var(--border);border-radius:12px;margin-bottom:10px;background:${n.read ? "var(--surface)" : "var(--primary-soft)"}">
        <div style="display:flex;gap:10px;align-items:flex-start">
          <div style="width:32px;height:32px;border-radius:50%;background:${color};color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0"><i data-lucide="${icon}" style="width:16px;height:16px"></i></div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;justify-content:space-between;gap:8px"><strong style="font-size:13px">${esc(n.title)}</strong><small style="color:var(--muted);font-size:10px">${esc(time)}</small></div>
            <p style="font-size:12px;color:var(--text-secondary);margin-top:4px;line-height:1.4;word-break:break-word">${esc(n.message)}</p>
          </div>
        </div></div>`;
    }).join("");
    window.lucide?.createIcons?.();
  }
};

/* ===================== SIDE MENU / NOTIFICATIONS PANEL ===================== */
function closeSideMenu() { $("sideMenu")?.classList.remove("open"); $("sideMenuOverlay")?.classList.add("hidden"); }
function openSideMenu() { $("sideMenu")?.classList.add("open"); $("sideMenuOverlay")?.classList.remove("hidden"); }
function closeNotifPanel() { $("notificationsPanel")?.classList.remove("open"); $("notificationsOverlay")?.classList.add("hidden"); }
function openNotifPanel() { $("notificationsPanel")?.classList.add("open"); $("notificationsOverlay")?.classList.remove("hidden"); setTimeout(() => notifications.markAllRead(), 1500); }

/* ===================== NAVIGATION ===================== */
const headerTitles = {
  "view-home": "الرئيسية", "view-orders-active": "الطلب الحالي", "view-order-details": "تفاصيل الطلب",
  "view-history": "سجل الطلبات", "view-earnings": "الأرباح", "view-profile": "حسابي",
  "view-edit-profile": "تعديل المعلومات", "view-vehicle": "المركبة", "view-documents": "الوثائق",
  "view-settings": "الإعدادات", "view-offer": "طلب جديد"
};
window.goToView = function (viewId) {
  if (state.currentOffer && viewId !== "view-offer") return;
  const t = $(viewId); if (!t) return;
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  t.classList.add("active");
  document.querySelectorAll(".nav-item, .bottom-nav-item, .nav-link").forEach(i => i.classList.remove("active"));
  document.querySelectorAll(`[data-target="${viewId}"]`).forEach(i => i.classList.add("active"));
  setText("headerTitle", headerTitles[viewId] || "Blink");
  closeSideMenu(); window.scrollTo(0, 0);

  if (viewId === "view-orders-active" && state.map) setTimeout(() => state.map?.invalidateSize(), 300);
  if (viewId === "view-history") renderHistory();
  if (viewId === "view-earnings") renderEarnings();
};
document.querySelectorAll(".nav-item, .bottom-nav-item, .nav-link").forEach(el => {
  el.addEventListener("click", e => { e.preventDefault(); if (el.dataset.target) window.goToView(el.dataset.target); });
});
$("menuToggleBtn")?.addEventListener("click", openSideMenu);
$("closeMenuBtn")?.addEventListener("click", closeSideMenu);
$("sideMenuOverlay")?.addEventListener("click", closeSideMenu);
$("notifBtn")?.addEventListener("click", openNotifPanel);
$("closeNotifPanel")?.addEventListener("click", closeNotifPanel);
$("notificationsOverlay")?.addEventListener("click", closeNotifPanel);
$("audioPromptBtn")?.addEventListener("click", window.enableAudio);

/* ===================== HEARTBEAT & GPS ===================== */
// منع انطفاء الشاشة أثناء العمل: المتصفح يوقف GPS عند قفل الشاشة فيفقد الزبون موقع السائق
let wakeLockSentinel = null;
async function requestWakeLock() {
  try {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible" || wakeLockSentinel) return;
    wakeLockSentinel = await navigator.wakeLock.request("screen");
    wakeLockSentinel.addEventListener("release", () => { wakeLockSentinel = null; });
  } catch (err) {
    wakeLockSentinel = null;
    console.warn("Wake Lock unavailable:", err);
  }
}
function releaseWakeLock() {
  if (wakeLockSentinel) { wakeLockSentinel.release().catch(() => {}); wakeLockSentinel = null; }
}

function stopHeartbeatAndGPS() {
  releaseWakeLock();
  if (state.heartbeatInterval) clearInterval(state.heartbeatInterval);
  if (state.gpsInterval) clearInterval(state.gpsInterval);
  state.heartbeatInterval = null; state.gpsInterval = null; state.lastLocationUpdate = 0;
}
function requestDriverLocation() {
  if (!state.driverData || isDriverSuspended() || !canWriteBackground() || !navigator.geolocation) return;
  const driverId = state.driverData.id;

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      if (!state.driverData || state.driverData.id !== driverId || isDriverSuspended() || !canWriteBackground()) return;

      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      state.currentLocation = [lat, lng];
      updateDriverMapMarker([lat, lng]);
      refreshDriverDistance();

      // 1) تحديث موقع السائق في وثيقة drivers
      try {
        await trackBackgroundWrite(updateDoc(doc(db, "drivers", driverId), {
          location: { lat, lng },
          locationUpdatedAt: serverTimestamp(),
          lastHeartbeat: serverTimestamp()
        }));
        if (state.driverData?.id === driverId) state.driverData.location = { lat, lng };
      } catch (error) {
        console.warn("تعذر تحديث موقع السائق:", error);
      }

      // 2) إرسال الموقع لوثيقة الطلب النشط (حتى لو فشلت الخطوة 1)
      const activeOrder = (state.activeOrders || []).find((o) =>
        ["assigned", "picked_up", "on_the_way"].includes(o.status)
      );
      const orderId = activeOrder?.id || state.driverData?.currentOrderId;

      if (orderId) {
        try {
          await trackBackgroundWrite(updateDoc(doc(db, "orders", orderId), {
            driverLocation: { lat, lng },
            driverLocationUpdatedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }));
        } catch (error) {
          console.warn("Order GPS update failed:", error);
        }
      }
    },
    (error) => console.warn("GPS error:", error.message),
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }
  );
}
function startHeartbeatAndGPS() {
  if (!state.driverData || isDriverSuspended()) return;
  if (!["online", "online_busy"].includes(state.driverData.status)) return;
  requestWakeLock();
  if (!state.heartbeatInterval) {
    state.heartbeatInterval = setInterval(async () => {
      if (!state.driverData || isDriverSuspended() || !canWriteBackground()) return;
      try {
        await trackBackgroundWrite(updateDoc(doc(db, "drivers", state.driverData.id), { lastHeartbeat: serverTimestamp() }));
      } catch (error) { console.warn("Heartbeat update failed:", error); }
    }, 60000);
  }
  if (!navigator.geolocation) return;
  if (!state.gpsInterval) { requestDriverLocation(); state.gpsInterval = setInterval(requestDriverLocation, 30000); }
}

/* ===================== LOGIN / LOGOUT ===================== */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_SENT_MSG = "إذا كان هذا البريد مرتبطاً بحساب سائق، فقد أرسلنا إليه رابط استعادة كلمة المرور. افتح Gmail واضغط على الرابط، وتفقّد مجلد Spam إن لم تجد الرسالة.";

function setInvalid(ids, on) {
  ids.forEach(id => { const el = $(id); if (el) el.setAttribute("aria-invalid", on ? "true" : "false"); });
}
["loginEmail", "loginPassword", "forgotEmail"].forEach(id => {
  $(id)?.addEventListener("input", () => setInvalid([id], false));
});

// إظهار / إخفاء كلمة المرور
document.querySelectorAll(".pw-toggle").forEach(btn => {
  btn.addEventListener("click", () => {
    const input = $(btn.dataset.for); if (!input) return;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.classList.toggle("is-visible", show);
    btn.setAttribute("aria-label", show ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
  });
});

function loginErrorMessage(err) {
  switch (err?.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email": return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
    case "auth/user-disabled": return "تم تعطيل هذا الحساب. تواصل مع الإدارة.";
    case "auth/too-many-requests": return "محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة، أو استعد كلمة المرور.";
    case "auth/network-request-failed": return "تعذر الاتصال بالإنترنت.";
    default: return "تعذر تسجيل الدخول. تحقق من بياناتك.";
  }
}

$("loginForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("loginEmail")?.value.trim(); const password = $("loginPassword")?.value;
  const errorEl = $("loginError"); const btn = $("loginBtn");
  if (errorEl) { errorEl.textContent = ""; errorEl.classList.remove("hidden"); }
  setInvalid(["loginEmail", "loginPassword"], false);
  if (!email || !password) {
    if (errorEl) errorEl.textContent = "يرجى إدخال البريد وكلمة المرور";
    setInvalid(["loginEmail"], !email); setInvalid(["loginPassword"], !password);
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = "جاري الدخول..."; }
  try { await signInWithEmailAndPassword(auth, email, password); }
  catch (err) {
    console.error("Login error:", err);
    if (errorEl) errorEl.textContent = loginErrorMessage(err);
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(err?.code)) {
      setInvalid(["loginEmail", "loginPassword"], true);
    }
  }
  finally { if (btn) { btn.disabled = false; btn.textContent = "تسجيل الدخول"; } }
});

/* ---------- نسيت كلمة المرور ---------- */
function showAuthPanel(which) {
  $("loginPanel")?.classList.toggle("hidden", which !== "login");
  $("forgotPanel")?.classList.toggle("hidden", which !== "forgot");
  if (which === "forgot") {
    const typed = $("loginEmail")?.value.trim();
    if (typed && $("forgotEmail") && !$("forgotEmail").value) $("forgotEmail").value = typed;
    setForgotMessage("");
  }
}
function setForgotMessage(text, type = "") {
  const el = $("forgotMessage"); if (!el) return;
  el.textContent = text || "";
  el.className = "form-message" + (text && type ? " " + type : "");
}
let resetCooldownTimer = null;
function startResetCooldown(seconds = 60) {
  const btn = $("forgotBtn"); if (!btn) return;
  let left = seconds;
  clearInterval(resetCooldownTimer);
  btn.disabled = true;
  const tick = () => {
    if (left <= 0) {
      clearInterval(resetCooldownTimer);
      btn.disabled = false; btn.textContent = "إعادة إرسال الرابط";
      return;
    }
    btn.textContent = `إعادة الإرسال بعد ${left} ث`;
    left--;
  };
  tick();
  resetCooldownTimer = setInterval(tick, 1000);
}
$("forgotPasswordLink")?.addEventListener("click", () => showAuthPanel("forgot"));
$("backToLoginBtn")?.addEventListener("click", () => showAuthPanel("login"));
if (location.hash === "#forgot") showAuthPanel("forgot");

$("forgotForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("forgotEmail")?.value.trim();
  const btn = $("forgotBtn");
  setForgotMessage("");
  if (!email || !EMAIL_RE.test(email)) {
    setInvalid(["forgotEmail"], true);
    setForgotMessage("يرجى إدخال بريد إلكتروني صحيح.", "error");
    return;
  }
  let sent = false;
  if (btn) { btn.disabled = true; btn.textContent = "جاري الإرسال..."; }
  try {
    auth.languageCode = "fr"; // لغة قالب الرسالة (غيّرها إلى "ar" لرسالة عربية)
    await sendPasswordResetEmail(auth, email);
    sent = true;
    setForgotMessage(RESET_SENT_MSG, "success");
  } catch (err) {
    console.warn("Password reset error:", err?.code);
    const code = err?.code;
    if (code === "auth/user-not-found") {
      // لا نكشف هل البريد مسجل أم لا: نفس رسالة النجاح
      sent = true;
      setForgotMessage(RESET_SENT_MSG, "success");
    } else if (code === "auth/invalid-email") {
      setInvalid(["forgotEmail"], true);
      setForgotMessage("البريد الإلكتروني غير صحيح.", "error");
    } else if (code === "auth/too-many-requests") {
      setForgotMessage("محاولات كثيرة. انتظر بضع دقائق ثم أعد المحاولة.", "error");
    } else if (code === "auth/network-request-failed") {
      setForgotMessage("تعذر الاتصال بالإنترنت. تحقق من الشبكة وأعد المحاولة.", "error");
    } else {
      setForgotMessage("تعذر إرسال رابط الاستعادة. حاول لاحقاً.", "error");
    }
  } finally {
    if (sent) startResetCooldown();
    else if (btn) { btn.disabled = false; btn.textContent = "إرسال رابط الاستعادة"; }
  }
});

/* ---------- توثيق البريد (تنبيه فقط، لا يمنع الدخول) ---------- */
function updateEmailVerifyBanner() {
  const u = auth.currentUser;
  $("emailVerifyBanner")?.classList.toggle("hidden", !u || !u.email || u.emailVerified);
}
$("sendVerifyBtn")?.addEventListener("click", async () => {
  const u = auth.currentUser; const btn = $("sendVerifyBtn"); if (!u || !btn) return;
  btn.disabled = true;
  try {
    auth.languageCode = "fr";
    await sendEmailVerification(u);
    showToast("تم إرسال رابط التحقق إلى بريدك");
  } catch (err) {
    console.warn("Verification email error:", err?.code);
    showToast(err?.code === "auth/too-many-requests" ? "محاولات كثيرة، حاول لاحقاً" : "تعذر إرسال رسالة التحقق", "error");
  } finally { setTimeout(() => { btn.disabled = false; }, 30000); }
});
$("refreshVerifyBtn")?.addEventListener("click", async () => {
  const u = auth.currentUser; if (!u) return;
  try {
    await u.reload();
    await u.getIdToken(true);
    updateEmailVerifyBanner();
    showToast(u.emailVerified ? "تم توثيق بريدك بنجاح" : "لم يتم التحقق بعد. افتح الرابط في Gmail أولاً", u.emailVerified ? "success" : "error");
  } catch (err) { showToast("تعذر تحديث الحالة", "error"); }
});
$("logoutBtn")?.addEventListener("click", async () => {
  cleanupAll();
  try { await clearFCMAuth(); } catch (_) {}
  try { await signOut(auth); } catch (error) { console.error("Logout error:", error); }
  showToast("تم تسجيل الخروج");
});
function cleanupAll() {
  if (state.heartbeatInterval) clearInterval(state.heartbeatInterval);
  if (state.gpsInterval) clearInterval(state.gpsInterval);
  stopOfferSound();
  if (state.offerTimer) clearInterval(state.offerTimer);
  state.unsubscribers.forEach(fn => { try { fn(); } catch (_) {} }); state.unsubscribers = [];
  state.orderUnsubs.forEach(fn => { try { fn(); } catch (_) {} }); state.orderUnsubs = [];
  if (state.map) { try { state.map.remove(); } catch (_) {} state.map = null; }
  state.currentOffer = null; state.driverData = null; state.user = null;
  state.activeOrders = []; state.offerDocs = []; state.historyOrders = []; state.dismissed.clear();
  ratingStats = null;
}

/* ===================== AUTH ===================== */
onAuthStateChanged(auth, async user => {
  if (!user) {
    cleanupAll();
    try { await clearFCMAuth(); } catch (_) {}   // ← مسح UID المخزّن
    $("appLoader")?.classList.add("hidden"); $("view-login")?.classList.add("active"); $("mainApp")?.classList.add("hidden");
    if ($("view-login")) $("view-login").style.display = "";
    return;
  }
  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists() || userSnap.data().role !== "driver") {
      await signOut(auth); showToast("هذا الحساب غير مسجل كسائق", "error"); return;
    }
    const driverDocId = userSnap.data().driverDocId;
    if (!driverDocId) throw new Error("لا يوجد ملف سائق مرتبط بحسابك");
    const driverSnap = await getDoc(doc(db, "drivers", driverDocId));
    if (!driverSnap.exists()) throw new Error("ملف السائق غير موجود");
    state.user = user; state.driverData = { id: driverDocId, ...driverSnap.data() };
    $("view-login")?.classList.remove("active"); $("mainApp")?.classList.remove("hidden"); $("appLoader")?.classList.add("hidden");
    if ($("view-login")) $("view-login").style.display = "none";
   notifications.init(); fillDriverProfile(); setupOrdersListeners(); setupOnlineToggle();
    bindDriverForms(); applySavedTheme(); updateEmailVerifyBanner();

    // 🔔 تفعيل الإشعارات (FCM) - للكمبيوتر والأندرويد
initFCM({ db, auth, appType: "driver" })
  .catch(e => console.warn("[FCM] Driver init failed:", e));



    if (["online", "online_busy"].includes(state.driverData.status)) startHeartbeatAndGPS();
    subscribeDriverSnapshot(driverDocId); // ← مرة واحدة فقط
    subscribeDriverReviews(driverDocId);
  } catch (err) {
    console.error("Driver authentication error:", err);
    $("appLoader")?.classList.add("hidden"); $("view-login")?.classList.add("active");
    showToast(err.message || "تعذر تحميل الحساب", "error");
    try { await signOut(auth); } catch (_) {}
  }
});

/* ===================== TIMER / HELPERS ===================== */
function stopOfferTimer() { if (state.offerTimer) { clearInterval(state.offerTimer); state.offerTimer = null; } }
function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (typeof value.seconds === "number") return new Date(value.seconds * 1000 + (value.nanoseconds || 0) / 1e6);
  const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d;
}
function isDriverSuspended(d = state.driverData) {
  if (!d) return false;
  if (d.adminStatus === "banned") return true;
  if (d.adminStatus === "suspended_temp") {
    const until = toDate(d.suspendedUntil);
    return !until || until.getTime() > Date.now();
  }
  return false;
}

/* ===================== DRIVER PROFILE ===================== */
function initialsAvatar(name) {
  const ini = String(name || "س").trim().split(/\s+/).slice(0, 2).map(x => x[0] || "").join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="100%" height="100%" rx="80" fill="#e8f7f1"/><text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle" font-family="Arial" font-size="58" font-weight="700" fill="#059669">${esc(ini)}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
function fillDriverProfile() {
  const d = state.driverData; if (!d) return;
  const name = d.name || state.user?.displayName || "السائق";
  const phone = d.phone || state.user?.phoneNumber || "لم يضف رقم الهاتف";
  const image = d.image || state.user?.photoURL || initialsAvatar(name);
  ["driverNameHome", "menuName", "profileName"].forEach(id => setText(id, name));
  ["menuPhone", "profilePhone"].forEach(id => setText(id, phone));
  ["menuAvatar", "profileAvatar"].forEach(id => setImage(id, image, name));
  renderDriverRating(d);
  setText("profileDriverId", d.driverId || "—");
  setText("verificationStatus", d.verificationStatus === "verified" ? "الحساب موثق" : d.verificationStatus === "rejected" ? "الوثائق مرفوضة" : "التحقق قيد المراجعة");
  // homeRating يُحدَّث داخل renderDriverRating
  setText("vType", vehicleName(d.vehicle)); setText("vPlate", d.plate || "غير مسجل");
  if ($("editName")) $("editName").value = d.name || "";
  if ($("editPhone")) $("editPhone").value = d.phone || "";
  updateAdminStatusUI(d); setupOnlineToggle();
}
function vehicleName(v) { const map = { moto: "دراجة نارية", motorcycle: "دراجة نارية", bike: "دراجة", bicycle: "دراجة", car: "سيارة", scooter: "سكوتر" }; return map[v] || v || "غير مسجل"; }
function updateAdminStatusUI(d) {
  const banner = $("warningBanner"); if (!banner || !d) return;
  const status = d.adminStatus || "active"; const suspended = isDriverSuspended(d);
  if (status === "warned" || suspended) {
    const title = banner.querySelector("strong");
    if (title) title.textContent = status === "warned" ? "إنذار من الإدارة" : "حسابك موقوف";
    setText("warningMessageText", d.adminNotes || "يرجى التواصل مع الإدارة.");
    banner.classList.remove("hidden");
  } else banner.classList.add("hidden");
  state.previousAdminStatus = status;
}

/* ===================== DRIVER SNAPSHOT ===================== */
function subscribeDriverSnapshot(driverId) {
  const unsub = onSnapshot(doc(db, "drivers", driverId), async snap => {
    if (!snap.exists()) return;
    const prevStatus = state.driverData?.status;
    const prevOrderId = state.driverData?.currentOrderId;
    state.driverData = { id: snap.id, ...snap.data() };
    fillDriverProfile();

    // إصلاح تلقائي: التحقق من الطلب العالق
    if (state.driverData.currentOrderId && !state.isProcessing) {
      try {
        const orderSnap = await getDoc(doc(db, "orders", state.driverData.currentOrderId));
        let isStale = false;

        if (!orderSnap.exists()) {
          isStale = true; // الطلب محذوف من قاعدة البيانات
        } else {
          const o = orderSnap.data();
          // إذا كان الطلب مكتملاً أو ملغياً أو مسنداً لسائق آخر
          if (isDelivered(o.status) || isCancelled(o.status) || o.driverId !== driverId) {
            isStale = true;
          }
        }

        if (isStale) {
          console.log("Auto-cleaning stale order:", state.driverData.currentOrderId);
          await updateDoc(doc(db, "drivers", driverId), {
            currentOrderId: null,
            status: "online",
            updatedAt: serverTimestamp()
          });
          return; // سننتظر تحديث الـ snapshot مرة أخرى
        }
      } catch (e) {
        console.warn("Auto-cleanup check failed:", e);
      }
    }

    if (isDriverSuspended()) stopHeartbeatAndGPS();
    else {
      const shouldRun = ["online", "online_busy"].includes(state.driverData.status);
      if (!shouldRun) stopHeartbeatAndGPS();
      else if (prevStatus !== state.driverData.status || prevOrderId !== state.driverData.currentOrderId) startHeartbeatAndGPS();
    }
    evaluateOffers();
  }, error => console.error("Driver snapshot error:", error));
  state.unsubscribers.push(unsub);
}
/* ===================== DRIVER RATING (من driver_reviews) ===================== */
function subscribeDriverReviews(driverId) {
  ratingStats = null;
  const q = query(collection(db, "driver_reviews"), where("driverId", "==", driverId));
  const unsub = onSnapshot(q, snap => {
    let sum = 0, count = 0;
    snap.forEach(d => {
      const r = Number(d.data().rating);
      if (Number.isFinite(r) && r >= 1 && r <= 5) { sum += r; count++; }
    });
    ratingStats = count ? { average: sum / count, count } : null;
    renderDriverRating();
  }, error => console.warn("Driver reviews listener error:", error));
  state.unsubscribers.push(unsub);   // يُلغى تلقائياً في cleanupAll عند الخروج
}

function renderDriverRating(d = state.driverData) {
  let avg = null, count = 0;
  if (ratingStats) { avg = ratingStats.average; count = ratingStats.count; }
  else if (d?.rating?.average) { avg = Number(d.rating.average); }

  setText("profileRating", avg ? (count ? `${avg.toFixed(1)} (${count})` : avg.toFixed(1)) : "لا يوجد تقييم بعد");
  setText("homeRating", avg ? avg.toFixed(1) : "—");
}
/* ===================== ONLINE TOGGLE ===================== */
function setupOnlineToggle() {
  const toggle = $("onlineToggle"); const d = state.driverData; if (!toggle || !d) return;
  const suspended = isDriverSuspended(d);
  const busy = d.status === "online_busy" || !!d.currentOrderId;
  const online = d.status === "online" || busy;
  toggle.checked = online && !suspended; toggle.disabled = busy || suspended;
  setText("statusText", suspended ? "الحساب موقوف" : busy ? "لديك طلب" : online ? "متصل الآن" : "غير متصل");
  toggle.onchange = async e => {
    const wantOnline = e.target.checked;
    if (isDriverSuspended()) { e.target.checked = false; showToast("حسابك موقوف من الإدارة", "error"); return; }
    if (state.isProcessing) { e.target.checked = !wantOnline; return; }
    toggle.disabled = true;
    try {
      await updateDoc(doc(db, "drivers", d.id), { status: wantOnline ? "online" : "offline", updatedAt: serverTimestamp() });
      state.driverData.status = wantOnline ? "online" : "offline";
      if (wantOnline) startHeartbeatAndGPS(); else stopHeartbeatAndGPS();
      setupOnlineToggle(); evaluateOffers();
    } catch (error) {
      console.error("Online toggle error:", error); e.target.checked = !wantOnline; showToast("تعذر تغيير حالة الاتصال", "error");
    } finally { toggle.disabled = false; setupOnlineToggle(); }
  };
}

/* ===================== ORDERS LISTENERS ===================== */
function setupOrdersListeners() {
  if (!state.driverData) return;
  state.orderUnsubs.forEach(fn => { try { fn(); } catch (_) {} }); state.orderUnsubs = [];
  const id = state.driverData.id; if (!id) return;

  // القواعد تسمح للسائق بقراءة العرض الموجَّه له والطلب النشط فقط، لذلك نقيّد الاستعلامين بالحالة
  const offersQ = query(collection(db, "orders"), where("offeredTo", "==", id), where("status", "==", "searching_driver"));
  const driverQ = query(collection(db, "orders"), where("driverId", "==", id), where("status", "in", ["assigned", "picked_up", "on_the_way"]));

  const u1 = onSnapshot(offersQ, snap => {
    state.offerDocs = snap.docs.map(x => ({ id: x.id, ...x.data() })).filter(o => isOfferEligible(o.status));
    evaluateOffers();
  }, error => console.error("Offers listener error:", error));

  const u2 = onSnapshot(driverQ, snap => {
    const allDriverOrders = snap.docs.map(x => ({ id: x.id, ...x.data() }));

    state.activeOrders = allDriverOrders.filter(o => !isDelivered(o.status) && !isCancelled(o.status));
    renderActiveOrders(state.activeOrders);

  }, error => console.error("Driver orders listener error:", error));

  state.orderUnsubs.push(u1, u2);
  loadDriverHistory();
}

// سجل التوصيلات والأرباح يأتي من الخادم (بدون هاتف الزبون أو عنوانه): الطلبات المنتهية لم تعد قابلة للقراءة من Firestore
async function loadDriverHistory() {
  try {
    const idToken = await state.user.getIdToken();
    const res = await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/driver/history", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
      body: "{}"
    });
    if (!res.ok) throw new Error("history_" + res.status);
    const data = await res.json();
    state.historyOrders = (data.orders || []).map(o => ({ ...o, status: "delivered" }));
  } catch (err) {
    console.warn("Driver history load failed:", err);
  }
  renderHistory();
  renderEarnings();
  if (typeof updateHomeSummary === "function") updateHomeSummary();
}

/* ===================== OFFER MANAGEMENT ===================== */
function evaluateOffers() {
  if (state.currentOffer || state.isProcessing || isDriverSuspended()) return;
  if (state.driverData?.status !== "online" || state.driverData?.currentOrderId) return;
  const next = state.offerDocs.find(o => !state.dismissed.has(o.id));
  if (next) showOffer(next);
}
function showOffer(order) {
  if (state.currentOffer || !isOfferEligible(order.status) || isDriverSuspended()) return;
  const expiry = toDate(order.offerExpiresAt);
  if (!expiry || expiry.getTime() <= Date.now()) {
    state.dismissed.add(order.id);
    releaseExpiredOfferIfMine(order.id);
    return;
  }
  state.currentOffer = order;

  const isExt = isExternalOrder(order);

  // عنوان المصدر
  setText("offerRest", isExt ? getPickupLabel(order) : (order.restaurantName || order.restaurant?.name || "المطعم"));

  // التسمية فوق العنوان
  setText("offerRestLabel", isExt ? "نقطة الاستلام" : "المطعم");

  // السطر الفرعي (للطلبات الخارجية: الوجهة)
  const subEl = $("offerRestSub");
  if (subEl) {
    if (isExt) {
      subEl.style.display = "block";
      subEl.textContent = `إلى: ${getDeliveryLabel(order)}`;
    } else {
      subEl.style.display = "none";
      subEl.textContent = "";
    }
  }

  // الأيقونة
  const iconEl = $("offerTypeIcon");
  if (iconEl) {
    iconEl.innerHTML = isExt ? `<i data-lucide="package"></i>` : `<i data-lucide="utensils"></i>`;
    window.lucide?.createIcons?.();
  }

  // الأجرة
  const fee = getDriverEarning(order);
  setText("offerPrice", `${Number.isFinite(fee) ? fee.toFixed(2) : "0.00"} DH`);

  window.goToView("view-offer"); startOfferSound();
  state.offerDeadline = expiry.getTime(); stopOfferTimer();
  state.offerTimer = setInterval(() => {
    const left = Math.max(0, Math.ceil((state.offerDeadline - Date.now()) / 1000));
    setText("timerText", left);
    if (!left && !state.isProcessing) {
      state.dismissed.add(order.id);
      releaseExpiredOfferIfMine(order.id);
      hideOffer();
    }
  }, 250);
  setText("timerText", Math.max(0, Math.ceil((state.offerDeadline - Date.now()) / 1000)));
  const acceptBtn = $("acceptOfferBtn");
  if (acceptBtn) { acceptBtn.disabled = false; acceptBtn.onclick = acceptCurrentOffer; }
  const rejectBtn = $("rejectOfferBtn");
  if (rejectBtn) rejectBtn.onclick = () => $("rejectReasonModal")?.classList.remove("hidden");
}
function hideOffer() {
  stopOfferSound(); stopOfferTimer(); state.currentOffer = null;
  if (state.activeOrders.length) window.goToView("view-orders-active"); else window.goToView("view-home");
  setTimeout(evaluateOffers, 300);
}

/* ===================== RELEASE EXPIRED OFFER ===================== */
async function releaseExpiredOfferIfMine(orderId) {
  if (!state.driverData) return;
  try {
    const ref = doc(db, "orders", orderId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const o = snap.data();
    if (o.offeredTo !== state.driverData.id) return;
    if (o.status !== "searching_driver") return;
    const exp = toDate(o.offerExpiresAt);
    const stillActive = exp && exp.getTime() > Date.now();
    if (stillActive) return;
    await updateDoc(ref, {
      offeredTo: null,
      offerExpiresAt: null,
      lastOfferResult: "expired",
      updatedAt: serverTimestamp()
    });
    state.offerDocs = state.offerDocs.filter(x => x.id !== orderId);
  } catch (err) {
    console.warn("releaseExpiredOfferIfMine failed:", err);
  }
}

/* ===================== REJECT OFFER ===================== */
window.submitRejectOffer = async function (reason = "other") {
  const order = state.currentOffer; if (!order || !state.driverData) return;
  try {
    await updateDoc(doc(db, "orders", order.id), {
      rejectedBy: arrayUnion(state.driverData.id),
      lastRejectReason: reason,
      updatedAt: serverTimestamp()
    });
    state.dismissed.add(order.id); state.offerDocs = state.offerDocs.filter(o => o.id !== order.id);
    $("rejectReasonModal")?.classList.add("hidden"); hideOffer(); showToast("تم الرفض");
  } catch (err) { showToast("تعذر الرفض", "error"); }
};

/* ===================== ACCEPT OFFER ===================== */
function mkErr(code) { const e = new Error(code); e.customCode = code; return e; }
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }
function isRetryableAcceptError(err) {
  const code = err.customCode || err.code;
  const msg = String(err.message || "");
  if (code === "aborted" || code === "failed-precondition" || code === "unavailable") return true;
  if (msg.toLowerCase().includes("version") || msg.toLowerCase().includes("contention")) return true;
  return false;
}
function translateAcceptError(err) {
  const code = err.customCode || err.code;
  const msg = String(err.message || "");
  if (code === "permission-denied") return { message: "لا تملك صلاحية قبول هذا الطلب.", dismiss: true };
  if (code === "aborted" || code === "failed-precondition" || msg.toLowerCase().includes("version")) return { message: "حدث تعارض مؤقت. أعد المحاولة.", dismiss: false };
  if (code === "unavailable" || msg.includes("network") || msg.includes("unavailable")) return { message: "تعذر الاتصال بالإنترنت.", dismiss: false };
  if (code === "ORDER_MISSING") return { message: "الطلب لم يعد موجوداً.", dismiss: true };
  if (code === "DRIVER_MISSING") return { message: "ملف السائق غير موجود.", dismiss: true };
  if (code === "DRIVER_SUSPENDED") return { message: "حسابك موقوف. راجع الإدارة.", dismiss: false };
  if (code === "DRIVER_BUSY") return { message: "لديك طلب نشط بالفعل.", dismiss: false };
  if (code === "DRIVER_NOT_ONLINE") return { message: "حسابك غير متصل.", dismiss: false };
  if (code === "ORDER_NOT_AVAILABLE") return { message: "الطلب لم يعد متاحاً.", dismiss: true };
  if (code === "ORDER_NOT_YOURS") return { message: "هذا الطلب لم يعد موجهاً إليك.", dismiss: true };
  if (code === "OFFER_NO_EXPIRY") return { message: "انتهت صلاحية العرض.", dismiss: true };
  if (code === "OFFER_EXPIRED") return { message: "انتهت مهلة قبول الطلب.", dismiss: true };
  return { message: msg || "تعذر قبول الطلب.", dismiss: false };
}

async function acceptCurrentOffer() {
  if (!state.currentOffer || state.isProcessing || !state.driverData || isDriverSuspended()) return;
  const selected = state.currentOffer;
  const driverId = state.driverData.id;
  state.isProcessing = true;
  let accepted = false;

  const acceptBtn = $("acceptOfferBtn");
  if (acceptBtn) { acceptBtn.disabled = true; acceptBtn.textContent = "جاري القبول..."; }

  // نوقف النبض مؤقتاً ونصفّر المتغير ليُعاد تشغيله لاحقاً
  if (state.heartbeatInterval) { clearInterval(state.heartbeatInterval); state.heartbeatInterval = null; }

  try {
    // القبول عبر الخادم فقط: يتحقق من العرض والمهلة والسائق ويكتب بصلاحية الخدمة (ويسجّل الحدث)
    const acceptToken = await state.user.getIdToken();
    const acceptRes = await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/driver/accept-order", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + acceptToken },
      body: JSON.stringify({ orderId: selected.id })
    });
    if (!acceptRes.ok) {
      const info = await acceptRes.json().catch(() => ({}));
      const msgs = {
        NOT_OFFERED_TO_YOU: "هذا الطلب لم يعد موجهاً إليك.",
        ORDER_TAKEN: "الطلب أُخذ من سائق آخر.",
        ORDER_NOT_AVAILABLE: "الطلب لم يعد متاحاً.",
        OFFER_EXPIRED: "انتهت مهلة قبول الطلب.",
        DRIVER_SUSPENDED: "حسابك موقوف. راجع الإدارة.",
        DRIVER_BUSY: "لديك طلب نشط بالفعل.",
        DRIVER_NOT_ONLINE: "حسابك غير متصل.",
        CONFLICT: "حدث تعارض مؤقت. أعد المحاولة."
      };
      const e = new Error(msgs[info.code] || "تعذر قبول الطلب. تحقق من الاتصال وأعد المحاولة.");
      e.customCode = info.code;
      throw e;
    }
    // 🔔 إرسال إشعار للزبون والمطعم بأن السائق استلم الطلب
try {
  const idToken = await state.user.getIdToken();
  await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/notify", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
    body: JSON.stringify({ type: "order_assigned", orderId: selected.id })
  });
} catch (err) {
  console.warn("فشل إرسال إشعار القبول للسائق:", err);
}
    state.driverData.status = "online_busy";
    state.driverData.currentOrderId = selected.id;
    state.offerDocs = state.offerDocs.filter((o) => o.id !== selected.id);
    accepted = true;
    hideOffer();
    showToast("تم قبول الطلب بنجاح");
  } catch (err) {
    showToast(err.message || "تعذر قبول الطلب", "error");
    state.dismissed.add(selected.id);
    hideOffer();
  } finally {
    state.isProcessing = false;
    if (acceptBtn) { acceptBtn.disabled = false; acceptBtn.textContent = "قبول"; }

    // بعد انتهاء المعالجة: أعد تشغيل النبض و GPS، وأرسل الموقع فوراً للمطعم
    startHeartbeatAndGPS();
    if (accepted) requestDriverLocation();
  }
}

/* ===================== MAP & ACTIVE ORDER WORKFLOW ===================== */
function validLatLng(v) {
  if (!v || typeof v !== "object") return null;
  const lat = Number(v.lat ?? v.latitude ?? v._lat); const lng = Number(v.lng ?? v.lon ?? v.longitude ?? v._long);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
}

function orderCoords(o, type) {
  const c = type === "restaurant" ? [o.restaurantLocation, o.restaurantCoordinates, o.restaurant?.location] : [o.customerLocation, o.deliveryLocation, { lat: o.latitude, lng: o.longitude }];
  for (const x of c) { const coords = validLatLng(x); if (coords) return coords; }
  return null;
}
async function getRestaurantCoords(order) {
  // الطلبات الخارجية: استخدام pickupLocation
  if (isExternalOrder(order)) {
    const loc = order.pickupLocation;
    if (loc?.lat && loc?.lng) {
      const lat = Number(loc.lat), lng = Number(loc.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    }
    return null;
  }

  // الطلبات العادية: من بيانات الطلب أو من مجموعة restaurants
  let coords = orderCoords(order, "restaurant");
  if (coords) return coords;

  if (order.restaurantId) {
    try {
      const restSnap = await getDoc(doc(db, "restaurants", order.restaurantId));
      if (restSnap.exists()) {
        const rData = restSnap.data();
        return validLatLng(rData.location || rData.coordinates);
      }
    } catch (e) { console.warn("Could not fetch restaurant coords:", e); }
  }
  return null;
}

async function getRestaurantDetails(order) {
  // الطلبات الخارجية: بيانات نقطة الاستلام
  if (isExternalOrder(order)) {
    return {
      address: order.pickupAddress || "نقطة استلام",
      phone: "" // لا نعرض هاتف العميل في بطاقة الاستلام
    };
  }

  // الطلبات العادية
  let address = order.restaurantAddress || "";
  let phone = order.restaurantPhone || "";

  if ((!address || !phone) && order.restaurantId) {
    try {
      const restSnap = await getDoc(doc(db, "restaurants", order.restaurantId));
      if (restSnap.exists()) {
        const rData = restSnap.data();
        address = address || rData.address || rData.street || rData.city || rData.location?.address || rData.location?.street || "";
        phone = phone || rData.phone || rData.phoneNumber || "";
      }
    } catch (e) { console.warn("Could not fetch restaurant details:", e); }
  }

  return {
    address: address || "الموقع متاح على الخريطة",
    phone
  };
}

function getActionButtonText(status, order) {
  const isExt = order && isExternalOrder(order);
  if (status === "assigned") return isExt ? "استلمت الغرض" : "استلمت الطلب من المطعم";
  if (status === "picked_up" || status === "on_the_way") return isExt ? "تم توصيل الغرض" : "تم توصيل الطلب للزبون";
  return "متابعة";
}
function getNextStatus(current) {
  if (current === "assigned") return "picked_up";
  if (current === "picked_up" || current === "on_the_way") return "delivered";
  return null;
}

/* ===================== HOME SUMMARY (الصفحة الرئيسية) ===================== */
// تضع قيمة داخل عنصر: تجرب الـ id أولاً، وإذا لم تجده تبحث عنه بنص العنوان داخل الصفحة الرئيسية
function setHomeValue(ids, labelText, value) {
  let el = null;
  for (const id of ids) { el = $(id); if (el) break; }

  if (!el) {
    const home = $("view-home");
    if (home) {
      const label = [...home.querySelectorAll("*")].find(
        (n) => n.children.length === 0 && n.textContent.trim() === labelText
      );
      if (label) {
        el = label.nextElementSibling || label.parentElement?.lastElementChild || null;
        if (el === label) el = null;
      }
    }
  }
  if (el) el.textContent = value;
}

function updateHomeSummary() {
  // 1) أرباح اليوم + عدد طلبات اليوم (نفس طريقة حساب صفحة الأرباح)
  const todayStr = new Date().toDateString();
  let todayEarnings = 0;
  let todayCount = 0;

  (state.historyOrders || []).forEach((o) => {
    if (!o.deliveredAt) return;
    const d = o.deliveredAt.toDate ? o.deliveredAt.toDate() : new Date(o.deliveredAt);
    if (!Number.isNaN(d.getTime()) && d.toDateString() === todayStr) {
      todayEarnings += getDriverEarning(o);
      todayCount++;
    }
  });

  setHomeValue(["homeEarnings", "homeTodayEarnings", "todayEarnings"], "أرباح اليوم", `DH ${todayEarnings.toFixed(2)}`);
  setHomeValue(["homeOrders", "homeTodayOrders", "todayOrders"], "طلبات اليوم", String(todayCount));

  // 2) بيانات الطلب الحالي
  const current = (state.activeOrders || [])[0];
  if (current) {
    const amount = Number(current.pricing?.total ?? current.total ?? current.totalAmount ?? current.subtotal ?? 0) || 0;
    setHomeValue(["homeOrderRestaurant", "homeCurrentRestaurant", "activeOrderRestaurant"], "المطعم", getPickupLabel(current));
    setHomeValue(["homeOrderTotal", "homeCurrentTotal", "activeOrderTotal"], "قيمة الطلب", `DH ${amount.toFixed(2)}`);
  } else {
    setHomeValue(["homeOrderRestaurant", "homeCurrentRestaurant", "activeOrderRestaurant"], "المطعم", "—");
    setHomeValue(["homeOrderTotal", "homeCurrentTotal", "activeOrderTotal"], "قيمة الطلب", "DH 0.00");
  }
}

async function renderActiveOrders(orders) {
  updateHomeSummary(); // تحديث ملخص الصفحة الرئيسية
  const list = $("activeOrdersList");
  const empty = $("homeEmptyState");
  const summary = $("activeOrderSummary");
  const mapBox = $("map-container");

  if (!orders.length) {
    if (list) list.innerHTML = `<div class="empty-state"><p>لا يوجد طلب نشط حالياً</p></div>`;
    empty?.classList.remove("hidden"); summary?.classList.add("hidden"); mapBox?.classList.add("hidden"); return;
  }

  const first = orders[0];
  empty?.classList.add("hidden"); summary?.classList.remove("hidden"); mapBox?.classList.remove("hidden");

  if (list) {
    let html = '';
    for (const o of orders) {
      const btnText = getActionButtonText(o.status, o);
      const nextStatus = getNextStatus(o.status);

      const restCoords = await getRestaurantCoords(o);
      const restDetails = await getRestaurantDetails(o);
      const custCoords = orderCoords(o, "customer");

      const isExt = isExternalOrder(o);
      const pickupTitle = getPickupTitle(o);
      const pickupLabel = getPickupLabel(o);
      const deliveryLabel = getDeliveryLabel(o);

      let navCoords = null;
      let navLabel = "";
      if (o.status === 'assigned' && restCoords) {
        navCoords = restCoords;
        navLabel = isExt ? "التوجه لنقطة الاستلام" : "التوجه إلى المطعم";
      }
      if ((o.status === 'picked_up' || o.status === 'on_the_way') && custCoords) {
        navCoords = custCoords;
        navLabel = isExt ? "التوجه لنقطة التسليم" : "التوجه إلى الزبون";
      }

      // المسافات (مسافة الطريق الحقيقية عبر OSRM)
      const tripInfo = await getRoadInfo(restCoords, custCoords); // مطعم ← زبون
      const toTarget = (navCoords && state.currentLocation) ? await getRoadInfo(state.currentLocation, navCoords) : null; // أنت ← الوجهة

      // الأرباح والمبلغ
      const earning = getDriverEarning(o);
      const orderTotal = Number(o.pricing?.total ?? o.total ?? o.totalAmount ?? 0) || 0;
      const payRaw = String(o.paymentMethod || o.payment?.method || "").toLowerCase();
      const isCash = ["cash", "cod", "نقدا", "نقداً"].includes(payRaw);
      const earnHtml = `<div style="display:flex;justify-content:space-between;padding:12px;background:#ECFDF5;color:#047857;border-radius:12px;font-size:13px;margin-bottom:8px;"><span>أجرتك من هذا الطلب</span><strong>${earning.toFixed(2)} DH</strong></div>
        ${isCash && orderTotal ? `<div style="display:flex;justify-content:space-between;padding:12px;background:#FEF3C7;color:#92400E;border-radius:12px;font-size:13px;"><span>💵 المبلغ المطلوب تحصيله</span><strong>${orderTotal.toFixed(2)} DH</strong></div>` : ''}`;

      const isPickedUp = o.status === 'picked_up' || o.status === 'on_the_way';
      const isDelivered = o.status === 'delivered';

      // محتوى بطاقة المصدر: items للعادي، description للخارجي
      const cardBody = isExt
        ? `
          <div style="margin-top:12px; padding-top:12px; border-top:1px dashed var(--border);">
            <p style="font-size:12px; font-weight:bold; margin-bottom:6px; color:var(--text-secondary);">وصف المهمة:</p>
            <p style="margin:0; font-size:13px; color:var(--text); line-height:1.5;">${esc(o.description || o.title || "—")}</p>
            ${o.orderType ? `<p style="margin:8px 0 0; font-size:11px; color:var(--warning); font-weight:600;">${esc(getOrderTypeLabel(o))}</p>` : ''}
          </div>
        `
        : `
          <div style="margin-top:12px; padding-top:12px; border-top:1px dashed var(--border);">
            <p style="font-size:12px; font-weight:bold; margin-bottom:6px; color:var(--text-secondary);">محتويات الطلب:</p>
            <ul style="margin:0; padding:0 16px; font-size:13px; color:var(--text);">
              ${(o.items || []).map(i => `<li style="margin-bottom:4px;">${i.quantity || 1}× ${esc(i.name)}</li>`).join('') || '<li>لا توجد تفاصيل</li>'}
            </ul>
          </div>
        `;

      html += `
      <article class="driver-order-card" style="background: var(--surface); border-radius: 16px; padding: 20px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); margin-bottom: 16px;">

        <!-- Progress Bar -->
        <div style="display:flex; justify-content:space-between; margin-bottom:24px; position:relative; padding: 0 10px;">
          <div style="position:absolute; top:12px; left:30px; right:30px; height:4px; background:#E5E7EB; z-index:1;"></div>
          <div style="position:absolute; top:12px; left:30px; right:${isDelivered ? '30px' : isPickedUp ? '50%' : 'calc(100% - 30px)'}; height:4px; background:var(--primary); z-index:2; transition:0.3s;"></div>

          <div style="z-index:3; text-align:center; width:60px;">
            <div style="width:24px; height:24px; border-radius:50%; background:var(--primary); color:#fff; margin:0 auto 4px; display:flex; align-items:center; justify-content:center; font-size:12px;">✓</div>
            <span style="font-size:10px; font-weight:bold; color:var(--primary);">مقبول</span>
          </div>
          <div style="z-index:3; text-align:center; width:60px;">
            <div style="width:24px; height:24px; border-radius:50%; background:${isPickedUp || isDelivered ? 'var(--primary)' : '#E5E7EB'}; color:#fff; margin:0 auto 4px; display:flex; align-items:center; justify-content:center; font-size:12px;">${isPickedUp || isDelivered ? '✓' : '2'}</div>
            <span style="font-size:10px; color:${isPickedUp || isDelivered ? 'var(--primary)' : '#9CA3AF'}; font-weight:bold;">استلام</span>
          </div>
          <div style="z-index:3; text-align:center; width:60px;">
            <div style="width:24px; height:24px; border-radius:50%; background:${isDelivered ? 'var(--primary)' : '#E5E7EB'}; color:#fff; margin:0 auto 4px; display:flex; align-items:center; justify-content:center; font-size:12px;">${isDelivered ? '✓' : '3'}</div>
            <span style="font-size:10px; color:${isDelivered ? 'var(--primary)' : '#9CA3AF'}; font-weight:bold;">تسليم</span>
          </div>
        </div>

        <!-- Trip Info -->
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:16px;">
          <div style="background:#F0FDF4; border-radius:12px; padding:12px; text-align:center;">
            <p style="margin:0 0 4px; font-size:11px; color:var(--text-secondary);">${isExt ? 'استلام ← تسليم' : 'مطعم ← زبون'}</p>
            <strong style="font-size:16px; color:#059669;">${fmtInfo(tripInfo)}</strong>
          </div>
          <div style="background:#EFF6FF; border-radius:12px; padding:12px; text-align:center;">
            <p style="margin:0 0 4px; font-size:11px; color:var(--text-secondary);">${o.status === 'assigned' ? 'المسافة إلى الاستلام' : 'المسافة إلى الزبون'}</p>
            <strong class="js-dist-target" data-lat="${navCoords ? navCoords[0] : ''}" data-lng="${navCoords ? navCoords[1] : ''}" style="font-size:14px; color:#1D4ED8;">${toTarget ? fmtInfo(toTarget) + ' • ' + toTarget.min + ' د' : '—'}</strong>
          </div>
          <div style="background:#FFFBEB; border-radius:12px; padding:12px; text-align:center;">
            <p style="margin:0 0 4px; font-size:11px; color:var(--text-secondary);">أرباحك</p>
            <strong style="font-size:16px; color:#B45309;">${earning.toFixed(2)} DH</strong>
          </div>
          <div style="background:#F5F3FF; border-radius:12px; padding:12px; text-align:center;">
            <p style="margin:0 0 4px; font-size:11px; color:var(--text-secondary);">قيمة الطلب</p>
            <strong style="font-size:16px; color:#6D28D9;">${orderTotal.toFixed(2)} DH</strong>
          </div>
        </div>

        <!-- Pickup Card (Restaurant or Pickup Point) -->
        <div style="border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 16px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;">
            <div style="flex:1;min-width:0;">
              <p style="margin:0 0 2px; font-size:11px; color:${isExt ? 'var(--warning)' : 'var(--primary)'}; font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">${esc(pickupTitle)}</p>
              <h4 style="margin:0 0 4px; font-size:16px; font-weight:bold;">${esc(pickupLabel)}</h4>
              <p style="margin:0; font-size:12px; color:var(--text-secondary);">${esc(restDetails.address)}</p>
            </div>
            <div style="display:flex; gap:8px;">
              ${restDetails.phone ? `<a href="tel:${restDetails.phone}" style="width:36px;height:36px;border-radius:50%;background:#E0F2FE;color:#0284C7;display:flex;align-items:center;justify-content:center;"><i data-lucide="phone" style="width:16px;"></i></a>` : ''}
            </div>
          </div>
          ${cardBody}
        </div>

        <!-- Delivery Card (Customer or Destination) -->
        ${isPickedUp || isDelivered || isExt ? `
        <div style="border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 16px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;">
            <div style="flex:1;min-width:0;">
              <p style="margin:0 0 2px; font-size:11px; color:#6D28D9; font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">${isExt ? 'نقطة التسليم' : 'الزبون'}</p>
              <h4 style="margin:0 0 4px; font-size:16px; font-weight:bold;">${esc(o.customerName || "الزبون")}</h4>
              <p style="margin:0; font-size:12px; color:var(--text-secondary);">${esc(deliveryLabel)}</p>
            </div>
            <div style="display:flex; gap:8px;">
              ${o.customerPhone ? `<a href="tel:${esc(o.customerPhone)}" style="width:36px;height:36px;border-radius:50%;background:#DCFCE7;color:#16A34A;display:flex;align-items:center;justify-content:center;"><i data-lucide="phone" style="width:16px;"></i></a>` : ''}
              ${o.customerPhone && waLink(o.customerPhone) ? `<a href="${waLink(o.customerPhone)}" target="_blank" rel="noopener" style="width:36px;height:36px;border-radius:50%;background:#DCFCE7;color:#16A34A;display:flex;align-items:center;justify-content:center;"><i data-lucide="message-circle" style="width:16px;"></i></a>` : ''}
            </div>
          </div>
          ${o.note ? `<div style="background:#FEF3C7; color:#92400E; padding:8px; border-radius:8px; font-size:12px; margin-top:8px;"><strong>ملاحظة:</strong> ${esc(o.note)}</div>` : ''}
        </div>` : ''}

        ${earnHtml}

        <!-- Actions -->
        <div style="display: flex; gap: 8px; flex-direction: column; margin-top: 20px;">
          ${navCoords ? `
          <button onclick="openNavigation(${navCoords[0]}, ${navCoords[1]})"
                  style="width:100%; padding:14px; background:#EFF6FF; color:#1D4ED8; border:1px solid #BFDBFE; border-radius:12px; font-weight:bold; font-size:15px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px;">
            <i data-lucide="navigation"></i> ${navLabel} (Google Maps)
          </button>` : ''}

          ${nextStatus ? `
          <button onclick="updateOrderStatus('${o.id}', '${nextStatus}')"
                  style="width:100%; padding:16px; background:var(--primary); color:#fff; border:none; border-radius:12px; font-weight:bold; font-size:16px; cursor:pointer; transition: 0.2s; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3);">
            ${btnText}
          </button>` : `
          <div style="text-align: center; padding: 14px; color: var(--success); font-weight: bold; background: #ECFDF5; border-radius: 12px;">
            <i data-lucide="check-circle"></i> اكتمل هذا الطلب
          </div>`}
        </div>
      </article>
      `;
    }
    list.innerHTML = html;
  }

  drawOrderMap(first);
  window.lucide?.createIcons?.();
}

// تحديث الحالة عبر الـ Worker (تحقق من الانتقال، منح النقاط، إشعار الزبون)
// يعيد { ok } أو { ok:false, retryable } حيث retryable = عطل شبكة/خادم يمكن بعده استعمال الكتابة المباشرة
async function workerUpdateStatus(orderId, newStatus) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const idToken = await state.user.getIdToken();
    const res = await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/orders/update-status", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
      body: JSON.stringify({ orderId, newStatus }),
      signal: ctrl.signal
    });
    if (res.ok) return { ok: true };
    const info = await res.json().catch(() => ({}));
    console.warn("Worker update-status rejected:", res.status, info);
    return { ok: false, retryable: res.status >= 500 || res.status === 401, status: res.status, message: info.error };
  } catch (err) {
    console.warn("Worker update-status unreachable:", err);
    return { ok: false, retryable: true };
  } finally {
    clearTimeout(timer);
  }
}

window.updateOrderStatus = async function(orderId, newStatus) {
  if (state.isProcessing) return;

  // تأكيد قبل التنفيذ (قبل تفعيل isProcessing حتى لا يتجمد التطبيق عند الإلغاء)
  const confirmMsg = newStatus === 'delivered' ? "هل سلّمت الطلب للزبون فعلاً؟" : "هل استلمت الطلب فعلاً؟";
  if (!confirm(confirmMsg)) return;

  state.isProcessing = true;

  document.querySelectorAll(`button[onclick*="updateOrderStatus('${orderId}'"]`).forEach(b => {
    b.disabled = true;
    b.style.opacity = "0.7";
  });

  try {
    const orderRef = doc(db, "orders", orderId);
    const driverRef = doc(db, "drivers", state.driverData.id);
    const now = serverTimestamp();

    let updateData = { status: newStatus, updatedAt: now };
    if (newStatus === 'picked_up') updateData.pickedUpAt = now;
    if (newStatus === 'delivered') updateData.deliveredAt = now;

    if (newStatus === 'delivered') {
      // 1) الطريق الأساسي: الـ Worker ينفّذ التسليم ويمنح نقاط الزبون ذرياً (مرة واحدة فقط)
      let done = (await workerUpdateStatus(orderId, "delivered")).ok;

      // 2) ربما نجح الـ Worker فعلاً رغم انقطاع الرد: نتحقق قبل أي محاولة ثانية
      if (!done) {
        // الطلب المنتهي لم يعد قابلاً للقراءة من Firestore، فنتحقق من سجل الخادم
        try {
          await loadDriverHistory();
          if (state.historyOrders.some(o => o.id === orderId)) done = true;
        } catch (err) { console.warn("Delivered re-check failed:", err); }
      }

      // 3) لا توجد كتابة مباشرة بديلة: القواعد تمنعها حتى لا يُتجاوز التحقق والسجل والنقاط
      if (!done) throw new Error("تعذر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة.");
      state.driverData.currentOrderId = null;
      state.driverData.status = "online";
      loadDriverHistory();
      showToast("تم توصيل الطلب بنجاح! 🎉");
      window.goToView("view-home");
    } else {
      const wr = await workerUpdateStatus(orderId, newStatus);
      if (!wr.ok) {
        // لا كتابة مباشرة بديلة (القواعد تمنعها): نُظهر السبب ونترك السائق يعيد المحاولة
        throw new Error(wr.retryable ? "تعذر الاتصال بالخادم. أعد المحاولة." : (wr.message || "status_rejected"));
      }
      showToast("تم تحديث حالة الطلب بنجاح");
      const orderIndex = state.activeOrders.findIndex(o => o.id === orderId);
      if (orderIndex > -1) {
        state.activeOrders[orderIndex].status = newStatus;
        renderActiveOrders(state.activeOrders);
      }
    }
  } catch (error) {
    console.error("Update status error:", error);
    showToast("تعذر تحديث حالة الطلب، تحقق من الاتصال", "error");
  } finally {
    state.isProcessing = false;
  }
};

window.openNavigation = function(lat, lng) {
  if (!lat || !lng) return showToast("لا يوجد موقع متاح للتوجه إليه", "error");
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`, '_blank');
};

async function drawOrderMap(order) {
  const box = $("map-container"); const el = $("map"); if (!box || !el) return;

  const customer = orderCoords(order, "customer");
  const rest = await getRestaurantCoords(order);
  const driver = state.currentLocation || (state.driverData?.location ? [state.driverData.location.lat, state.driverData.location.lng] : [33.5731, -7.5898]);
  const points = [driver, rest, customer].filter(Boolean);

  if (!points.length) return;
  box.classList.remove("hidden"); if (!window.L) return;

  if (!state.map) {
    state.map = L.map(el, { zoomControl: false }).setView(driver, 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(state.map);
  }

  // Driver Marker (Blue)
  if (driver) {
    const driverIcon = L.divIcon({ className: 'custom-marker', html: '<div style="background:#3B82F6;width:16px;height:16px;border-radius:50%;border:3px solid white;box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>', iconSize: [22,22], iconAnchor: [11,11] });
    if (!state.driverMarker) state.driverMarker = L.marker(driver, {icon: driverIcon}).addTo(state.map).bindPopup("أنت هنا");
    else state.driverMarker.setLatLng(driver);
  }

  // Restaurant Marker (Orange)
  if (rest) {
    const restIcon = L.divIcon({ className: 'custom-marker', html: '<div style="background:#F59E0B;width:16px;height:16px;border-radius:50%;border:3px solid white;box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>', iconSize: [22,22], iconAnchor: [11,11] });
    if (!state.restaurantMarker) state.restaurantMarker = L.marker(rest, {icon: restIcon}).addTo(state.map).bindPopup("المطعم");
    else state.restaurantMarker.setLatLng(rest);
  }

  // Customer Marker (Purple)
  if (customer) {
    const custIcon = L.divIcon({ className: 'custom-marker', html: '<div style="background:#8B5CF6;width:16px;height:16px;border-radius:50%;border:3px solid white;box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>', iconSize: [22,22], iconAnchor: [11,11] });
    if (!state.customerMarker) state.customerMarker = L.marker(customer, {icon: custIcon}).addTo(state.map).bindPopup("الزبون");
    else state.customerMarker.setLatLng(customer);
  }

  const bounds = L.latLngBounds(points);
  if (bounds.isValid()) state.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
}

function updateDriverMapMarker(coords) {
  if (!window.L || !state.map || !coords) return;
  const driverIcon = L.divIcon({ className: 'custom-marker', html: '<div style="background:#3B82F6;width:16px;height:16px;border-radius:50%;border:3px solid white;box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>', iconSize: [22,22], iconAnchor: [11,11] });
  if (!state.driverMarker) state.driverMarker = L.marker(coords, {icon: driverIcon}).addTo(state.map).bindPopup("موقعي");
  else state.driverMarker.setLatLng(coords);
}

/* ===================== HISTORY & EARNINGS ===================== */
function renderHistory() {
  const container = $("view-history");
  if (!container) return;

  container.innerHTML = `
    <div style="padding: 16px;">
      <div style="text-align: right; margin-bottom: 24px;">
        <p style="font-size: 13px; color: var(--text-secondary); margin-bottom: 4px;">سجل التوصيلات</p>
        <h2 style="margin: 0; font-size: 24px; font-weight: 900;">طلباتي السابقة</h2>
      </div>
      <div id="history-list-container"></div>
    </div>
  `;

  const listEl = $("history-list-container");

  if (!state.historyOrders.length) {
    listEl.innerHTML = `<div class="empty-state" style="text-align:center; padding:40px 20px; color:var(--text-muted); display:flex; flex-direction:column; align-items:center;">
      <i data-lucide="history" style="width:48px;height:48px;margin-bottom:12px;opacity:0.5;"></i>
      <p>لا توجد طلبات سابقة</p>
    </div>`;
    window.lucide?.createIcons?.();
    return;
  }

  listEl.innerHTML = state.historyOrders.map(o => {
    const dateStr = o.deliveredAt?.toDate ? o.deliveredAt.toDate().toLocaleString("ar-MA", { dateStyle: 'medium', timeStyle: 'short' }) : "غير محدد";
    const fee = getDriverEarning(o).toFixed(2);
    const isExt = isExternalOrder(o);

    return `
      <div style="background: var(--surface); border-radius: 12px; padding: 16px; margin-bottom: 12px; border: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center;">
        <div style="flex:1;min-width:0;">
          <h4 style="margin: 0 0 6px; font-size: 15px; font-weight: bold; color: var(--text);">${esc(getPickupLabel(o))}</h4>
          <p style="margin: 0 0 4px; font-size: 11px; color: var(--text-muted);">${esc(isExt ? "خدمة مخصصة" : "مطعم")}</p>
          <p style="margin: 0; font-size: 12px; color: var(--text-secondary);"><i data-lucide="clock" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:4px;"></i>${dateStr}</p>
        </div>
        <div style="text-align: left;">
          <span class="badge" style="background:#ECFDF5; color:#059669; padding: 4px 8px; border-radius: 8px; font-size: 11px; font-weight: bold; display:inline-block; margin-bottom: 6px;">
            <i data-lucide="check-circle" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:2px;"></i> مكتمل
          </span>
          <div style="font-size: 15px; font-weight: 900; color: var(--text);">${fee} <span style="font-size:10px;">درهم</span></div>
        </div>
      </div>
    `;
  }).join("");
  window.lucide?.createIcons?.();
}

function periodStart(p) {
  const n = new Date();
  const d = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  if (p === "week") d.setDate(d.getDate() - 6);
  if (p === "month") d.setDate(1);
  return d;
}
window.setEarningsPeriod = function (p) { state.earningsPeriod = p; renderEarnings(); };

function renderEarnings() {
  const container = $("view-earnings");
  if (!container) return;
  const period = state.earningsPeriod || "today";
  const labels = { today: "اليوم", week: "آخر 7 أيام", month: "هذا الشهر" };
  const start = periodStart(period);
  const orders = state.historyOrders.filter(o => { const d = toDate(o.deliveredAt); return d && d >= start; });
  const total = orders.reduce((s, o) => s + getDriverEarning(o), 0);
  const avg = orders.length ? total / orders.length : 0;

  const tabs = Object.keys(labels).map(k => `
    <button onclick="setEarningsPeriod('${k}')" style="flex:1; padding:8px; border:none; border-radius:8px; font-size:13px; font-weight:bold; ${k === period ? 'color:var(--primary); background:#fff; box-shadow:0 1px 3px rgba(0,0,0,0.1);' : 'color:var(--text-secondary); background:transparent;'}">${labels[k]}</button>`).join("");

  const rows = orders.slice(0, 20).map(o => {
    const d = toDate(o.deliveredAt);
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:16px; background:var(--surface); border-radius:12px; border:1px solid var(--border);">
        <div style="flex:1; min-width:0;">
          <h5 style="margin:0 0 4px; font-size:14px; font-weight:bold;">${esc(getPickupLabel(o))}</h5>
          <span style="font-size:11px; color:var(--text-muted);">${d ? d.toLocaleString("ar-MA", { dateStyle: "medium", timeStyle: "short" }) : ""}</span>
        </div>
        <span style="font-size:15px; color:var(--success); font-weight:900;">+${getDriverEarning(o).toFixed(2)} DH</span>
      </div>`;
  }).join("") || '<p style="text-align:center; color:var(--text-muted); font-size:12px; padding:20px;">لا توجد أرباح في هذه الفترة</p>';

  container.innerHTML = `
    <div style="padding:16px;">
      <div style="text-align:right; margin-bottom:24px;">
        <p style="font-size:13px; color:var(--text-secondary); margin-bottom:4px;">ملخصك المالي</p>
        <h2 style="margin:0; font-size:24px; font-weight:900;">الأرباح</h2>
      </div>
      <div style="display:flex; background:#F3F4F6; border-radius:12px; padding:4px; margin-bottom:24px;">${tabs}</div>
      <div style="background:var(--primary); color:#fff; padding:24px; border-radius:20px; text-align:center; margin-bottom:24px; box-shadow:0 4px 16px rgba(16,185,129,0.3);">
        <p style="margin:0 0 8px; font-size:14px; opacity:0.9;">إجمالي أرباح ${labels[period]}</p>
        <h1 style="margin:0; font-size:36px; font-weight:900;">${total.toFixed(2)} <span style="font-size:16px; font-weight:normal;">DH</span></h1>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:24px;">
        <div style="background:var(--surface); border:1px solid var(--border); padding:16px; border-radius:16px; text-align:center;">
          <p style="margin:0 0 8px; font-size:12px; color:var(--text-secondary); font-weight:bold;">الطلبات المكتملة</p>
          <h3 style="margin:0; font-size:22px; font-weight:900;">${orders.length}</h3>
        </div>
        <div style="background:var(--surface); border:1px solid var(--border); padding:16px; border-radius:16px; text-align:center;">
          <p style="margin:0 0 8px; font-size:12px; color:var(--text-secondary); font-weight:bold;">متوسط الطلب</p>
          <h3 style="margin:0; font-size:22px; font-weight:900;">${avg.toFixed(2)} <span style="font-size:12px;">DH</span></h3>
        </div>
      </div>
      <h4 style="margin:0 0 12px; font-size:16px;">تفاصيل الأرباح</h4>
      <div style="display:flex; flex-direction:column; gap:8px;">${rows}</div>
    </div>`;
  window.lucide?.createIcons?.();
}

/* ===================== FORMS ===================== */
function bindDriverForms() {
  if (state.formsBound) return; state.formsBound = true;
  $("editProfileForm")?.addEventListener("submit", async e => {
    e.preventDefault(); if (!state.driverData) return;
    const name = $("editName")?.value.trim(); const phone = $("editPhone")?.value.trim();
    if (!name || !phone) return;
    if (state.isProcessing) { showToast("جاري معالجة عملية أخرى، حاول بعد لحظات.", "error"); return; }
    try {
      await updateDoc(doc(db, "drivers", state.driverData.id), { name, phone, updatedAt: serverTimestamp() });
      state.driverData.name = name; state.driverData.phone = phone;
      showToast("تم الحفظ بنجاح"); window.goToView("view-profile");
    } catch (error) { console.error("Edit profile error:", error); showToast("تعذر الحفظ", "error"); }
  });
}

/* ===================== THEME ===================== */
function applySavedTheme() {
  let dark = false; try { dark = localStorage.getItem("blinkDriverDark") === "1"; } catch (_) {}
  document.documentElement.toggleAttribute("data-theme", dark);
}

/* ===================== WAKE UP ON VISIBILITY ===================== */
// تحديث حالة السائق فوراً عند فتح الشاشة أو العودة للتطبيق
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.driverData) {
    if (["online", "online_busy"].includes(state.driverData.status)) {
      if (typeof startHeartbeatAndGPS === "function") startHeartbeatAndGPS();
      if (typeof requestDriverLocation === "function") requestDriverLocation();
      if (typeof evaluateOffers === "function") evaluateOffers();
    }
  }
});

/* ===================== REJECT MODAL BUTTONS ===================== */
document.querySelectorAll(".reject-reason-btn").forEach(btn => {
  btn.addEventListener("click", () => window.submitRejectOffer(btn.dataset.reason));
});
document.querySelector(".cancel-reject-btn")?.addEventListener("click", () => {
  $("rejectReasonModal")?.classList.add("hidden");
});

/* ===================== BFCACHE / OFFLINE ===================== */
// عند العودة للصفحة من الذاكرة تكون المستمعات متوقفة: إعادة تحميل نظيفة أسلم للسائق
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
window.addEventListener("offline", () => showToast("لا يوجد اتصال بالإنترنت", "error"));
window.addEventListener("online", () => {
  showToast("عاد الاتصال");
  if (state.driverData && ["online", "online_busy"].includes(state.driverData.status)) {
    startHeartbeatAndGPS();
    requestDriverLocation();
  }
});
