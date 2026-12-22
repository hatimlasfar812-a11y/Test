import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { collection, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// =========================================
// TRANSLATIONS
// =========================================
const translations = {
  fr: {
    page_title: "Mes Commandes",
    back: "Retour",
    order_num: "Commande",
    no_orders: "Aucune commande",
    no_orders_sub: "Vous n'avez pas encore passé de commande.",
    start_order: "Commander maintenant",
    load_error: "Erreur de chargement.",
    section_active: "En cours",
    section_past: "Historique",
    track_order: "Suivre la commande",
    view_details: "Voir les détails",
    default_rest: "Restaurant",
    st_pending: "En attente",
    st_confirmed: "Confirmée",
    st_preparing: "En préparation",
    st_ready: "Prête",
    st_searching: "Recherche d'un livreur",
    st_assigned: "Livreur assigné",
    st_accepted: "Livreur en chemin",
    st_picked_up: "Récupérée",
    st_on_the_way: "En route",
    st_delivered: "Livré",
    st_cancelled: "Annulé",
        st_rejected: "Refusée",
      label_restaurant: "Restaurant",
      label_driver: "Livreur",
      rated: "Noté",
      not_rated: "Non noté",
      rate_experience: "Noter l'expérience",
      rate_restaurant: "Noter le restaurant",
      rate_driver: "Noter le livreur"
    },
    ar: {
    page_title: "طلباتي",
    back: "رجوع",
    order_num: "طلب",
    no_orders: "لا توجد طلبات",
    no_orders_sub: "لم تقم بأي طلب حتى الآن.",
    start_order: "اطلب الآن",
    load_error: "خطأ في التحميل.",
    section_active: "قيد التنفيذ",
    section_past: "السجل",
    track_order: "تتبع الطلب",
    view_details: "عرض التفاصيل",
    default_rest: "مطعم",
    st_pending: "قيد الانتظار",
    st_confirmed: "تم التأكيد",
    st_preparing: "قيد التحضير",
    st_ready: "جاهز",
    st_searching: "جاري البحث عن سائق",
    st_assigned: "تم تعيين سائق",
    st_accepted: "السائق في الطريق",
    st_picked_up: "تم الاستلام",
    st_on_the_way: "في الطريق",
    st_delivered: "تم التوصيل",
    st_cancelled: "ملغى",
       st_rejected: "مرفوض",
      label_restaurant: "المطعم",
      label_driver: "السائق",
      rated: "تم التقييم",
      not_rated: "لم يُقيَّم",
      rate_experience: "قيّم تجربتك",
      rate_restaurant: "قيّم المطعم",
      rate_driver: "قيّم السائق"
    },
    en: {
    page_title: "My Orders",
    back: "Back",
    order_num: "Order",
    no_orders: "No Orders Yet",
    no_orders_sub: "You haven't placed any orders yet.",
    start_order: "Order Now",
    load_error: "Loading error.",
    section_active: "In progress",
    section_past: "History",
    track_order: "Track order",
    view_details: "View details",
    default_rest: "Restaurant",
    st_pending: "Pending",
    st_confirmed: "Confirmed",
    st_preparing: "Preparing",
    st_ready: "Ready",
    st_searching: "Finding a driver",
    st_assigned: "Driver assigned",
    st_accepted: "Driver on the way",
    st_picked_up: "Picked up",
    st_on_the_way: "On the way",
    st_delivered: "Delivered",
    st_cancelled: "Cancelled",
        st_rejected: "Rejected",
      label_restaurant: "Restaurant",
      label_driver: "Driver",
      rated: "Rated",
      not_rated: "Not rated",
      rate_experience: "Rate your experience",
      rate_restaurant: "Rate restaurant",
      rate_driver: "Rate driver"
    }
    };

function getLang() {
  const l = QuicklyCore.getLang ? QuicklyCore.getLang() : "fr";
  return translations[l] ? l : "fr";
}

const lang = getLang();
const dict = translations[lang];
const t = key => dict[key] ?? translations.en[key] ?? key;

function applyLanguage() {
  document.querySelectorAll("[data-i18n]").forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach(el => {
    el.setAttribute("aria-label", t(el.dataset.i18nAria));
  });
  const root = document.documentElement;
  root.setAttribute("lang", lang);
  root.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  document.title = "BLINK - " + t("page_title");
}

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

// =========================================
// HELPERS
// =========================================
const ordersContainer = document.getElementById("ordersContainer");
const backBtn = document.getElementById("backBtn");

if (backBtn) {
  backBtn.onclick = () => {
    if (history.length > 1) history.back();
    else location.href = "profile.html";
  };
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function formatDate(timestamp) {
  if (!timestamp) return "";
  let date;
  if (typeof timestamp.toDate === "function") {
    date = timestamp.toDate();
  } else {
    date = new Date(timestamp);
  }

  if (isNaN(date.getTime())) return "";

  const options = { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-MA' : (lang === 'fr' ? 'fr-FR' : 'en-US'), options).format(date);
}

/* ---------- Statuts : mêmes valeurs que track-order.js (STATUS_ALIASES) ----------
   Avant : seuls preparing / "driver assigned" / "on the way" / delivered / cancelled
   étaient reconnus ; "on_the_way", "picked_up", "confirmed", "ready", "completed",
   "rejected"... s'affichaient tous comme "En attente". */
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

// tone : wait | active | done | bad  —  step : progression 0..4 (comme track-order.js)
const STATUS_INFO = {
  pending:          { key: "st_pending",    tone: "wait",   step: 0 },
  confirmed:        { key: "st_confirmed",  tone: "active", step: 1 },
  preparing:        { key: "st_preparing",  tone: "active", step: 1 },
  ready:            { key: "st_ready",      tone: "active", step: 2 },
  searching_driver: { key: "st_searching",  tone: "active", step: 2 },
  assigned:         { key: "st_assigned",   tone: "active", step: 2 },
  accepted:         { key: "st_accepted",   tone: "active", step: 2 },
  picked_up:        { key: "st_picked_up",  tone: "active", step: 3 },
  on_the_way:       { key: "st_on_the_way", tone: "active", step: 3 },
  delivered:        { key: "st_delivered",  tone: "done",   step: 4 },
  cancelled:        { key: "st_cancelled",  tone: "bad",    step: -1 },
  rejected:         { key: "st_rejected",   tone: "bad",    step: -1 }
};

function normalizeStatus(raw) {
  return STATUS_ALIASES[String(raw || "").trim().toLowerCase()] || "pending";
}

const isActiveOrder = order => !["delivered", "cancelled", "rejected"].includes(normalizeStatus(order.status));
// ---------- حالة التقييم (مصدرها مستندات التقييم، معرّف المستند = orderId) ----------
const reviewedRestaurant = new Set();
const reviewedDriver = new Set();
const reviewsReady = { restaurant: false, driver: false };
let lastOrders = [];
let reviewUnsubs = [];

function rerenderOrders() {
  if (lastOrders.length) renderOrders(lastOrders);
}

function startReviewWatch(uid) {
  [
    ["restaurant_reviews", reviewedRestaurant, "restaurant"],
    ["driver_reviews", reviewedDriver, "driver"]
  ].forEach(([col, store, key]) => {
    reviewUnsubs.push(onSnapshot(
      query(collection(db, col), where("userId", "==", uid)),
      snap => {
        store.clear();
        snap.forEach(d => store.add(d.id));
        reviewsReady[key] = true;
        rerenderOrders();
      },
      err => console.warn("Reviews (" + col + "):", err) // عند الفشل لا نعرض أي طلب تقييم
    ));
  });
}

function stopReviewWatch() {
  reviewUnsubs.forEach(u => u());
  reviewUnsubs = [];
  reviewedRestaurant.clear();
  reviewedDriver.clear();
  reviewsReady.restaurant = false;
  reviewsReady.driver = false;
}

function reviewSection(order, norm) {
  if (norm !== "delivered" || !reviewsReady.restaurant || !reviewsReady.driver) return "";
  
  const items = [];
  if (order.restaurantId) items.push({ kind: "restaurant", done: reviewedRestaurant.has(order.id) });
  if (order.driverId) items.push({ kind: "driver", done: reviewedDriver.has(order.id) }); // لا سائق = لا تقييم سائق
  if (!items.length) return "";
  
  const chips = items.map(i => `
    <span class="rate-chip${i.done ? " is-done" : ""}">
      <i data-lucide="${i.done ? "check" : "star"}"></i>
      <span>${esc(t("label_" + i.kind))} · ${esc(t(i.done ? "rated" : "not_rated"))}</span>
    </span>`).join("");
  
  // بعد إتمام التقييمين: تبقى الحالة ظاهرة ولا يظهر أي زر جديد
  const pending = items.filter(i => !i.done);
  const cta = pending.length ?
    `<a class="rate-btn" href="track-order.html?id=${encodeURIComponent(order.id)}&rate=${pending[0].kind}">
         <i data-lucide="star"></i><span>${esc(t(pending.length > 1 ? "rate_experience" : "rate_" + pending[0].kind))}</span>
       </a>` :
    "";
  
  return `<div class="review-row"><div class="review-chips">${chips}</div>${cta}</div>`;
}


// =========================================
// RENDER
// =========================================
function orderCard(order) {
  const norm = normalizeStatus(order.status);
  const info = STATUS_INFO[norm];
  const active = isActiveOrder(order);
  const totalVal = Number(order.total || order.totalPrice || 0).toFixed(2);
  const dateStr = formatDate(order.createdAt);
  const restName = order.restaurantName || t("default_rest");
  const orderNum = `${t("order_num")} #${order.id.slice(0, 6).toUpperCase()}`;
  // Logo : affiché seulement s'il existe dans la commande, sinon l'initiale du restaurant
  const logo = order.restaurantLogo || order.restaurantImage || order.logo || "";
  const letter = (String(restName).trim()[0] || "B").toUpperCase();

    const reviewRow = reviewSection(order, norm);
  
  const progress = active
  
    ? `<div class="progress" aria-hidden="true">${[0, 1, 2, 3].map(i => `<i class="${i < Math.min(4, info.step + 1) ? "on" : ""}"></i>`).join("")}</div>`
    : "";

  const actions = active
    ? `<div class="order-actions">
         <a class="track-btn" href="track-order.html?id=${encodeURIComponent(order.id)}">
           <i data-lucide="navigation"></i><span>${esc(t("track_order"))}</span>
         </a>
         <span class="view-btn"><span>${esc(t("view_details"))}</span><i data-lucide="chevron-right" class="chev"></i></span>
       </div>`
    : `<div class="order-actions">
         <span class="view-btn"><span>${esc(t("view_details"))}</span></span>
         <i data-lucide="chevron-right" class="chev"></i>
       </div>`;

  return `
    <article class="order-card${active ? " is-active" : ""}" data-id="${esc(order.id)}" tabindex="0">
      <div class="order-top">
        <div class="rest-avatar">
          <span>${esc(letter)}</span>
          ${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
        </div>
        <div class="order-id-block">
          <h3 class="restaurant-name">${esc(restName)}</h3>
          <span class="order-number">${esc(orderNum)}</span>
        </div>
        <span class="status st-${info.tone}"><span class="dot"></span><span>${esc(t(info.key))}</span></span>
      </div>
      ${progress}
      <div class="order-middle">
        <span class="date"><i data-lucide="calendar"></i><span>${esc(dateStr)}</span></span>
        <span class="price">${esc(totalVal)} DH</span>
      </div>
            ${reviewRow}
      ${actions}
    </article>`;
}

function group(titleKey, orders, cls) {
  if (!orders.length) return "";
  return `
    <section class="orders-group ${cls}">
      <h3 class="group-title"><span>${esc(t(titleKey))}</span><span class="group-count">${orders.length}</span></h3>
      ${orders.map(orderCard).join("")}
    </section>`;
}

function renderEmpty() {
  ordersContainer.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon"><i data-lucide="package-search"></i></div>
      <h3>${esc(t("no_orders"))}</h3>
      <p>${esc(t("no_orders_sub"))}</p>
      <a href="index.html">${esc(t("start_order"))}</a>
    </div>`;
  refreshIcons();
}

function renderOrders(orders) {
  const active = orders.filter(isActiveOrder);
  const past = orders.filter(o => !isActiveOrder(o));
  ordersContainer.innerHTML = group("section_active", active, "group-active") + group("section_past", past, "group-past");
  refreshIcons();
}

// =========================================
// NAVIGATION (une seule écoute, délégation d'événements)
// =========================================
function openCard(card) {
  location.href = `order-details.html?id=${card.dataset.id}`;
}

ordersContainer.addEventListener("click", (e) => {
  if (e.target.closest("a")) return;            // Track order / Commander : le lien gère la navigation
  const card = e.target.closest(".order-card");
  if (card) openCard(card);
});

ordersContainer.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.target.closest("a")) return;
  const card = e.target.closest(".order-card");
  if (card) openCard(card);
});

// =========================================
// AUTH & DATA FETCHING
// =========================================
applyLanguage();
refreshIcons();

let unsubscribeOrders = null;

function startOrders(user) {
  if (unsubscribeOrders) { unsubscribeOrders(); unsubscribeOrders = null; }
  stopReviewWatch();

  startReviewWatch(user.uid);

  const q = query(
    collection(db, "orders"),
    where("uid", "==", user.uid)
  );

  // استخدام onSnapshot للتحديث الفوري
  unsubscribeOrders = onSnapshot(q, (snapshot) => {
    if (snapshot.empty) {
      lastOrders = [];
      renderEmpty();
      return;
    }
    // تحويل البيانات إلى مصفوفة وترتيبها من الأحدث للأقدم
    const orders = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    orders.sort((a, b) => {
      const dateA = a.createdAt?.toMillis?.() || 0;
      const dateB = b.createdAt?.toMillis?.() || 0;
      return dateB - dateA;
    });

    lastOrders = orders;
    renderOrders(orders);

  }, (err) => {
    console.error("Error fetching orders:", err);
    ordersContainer.innerHTML = `<div class="empty-state"><p class="error-text">${esc(t("load_error"))}</p></div>`;
  });
}

onAuthStateChanged(auth, (user) => {
  if (unsubscribeOrders) { unsubscribeOrders(); unsubscribeOrders = null; }
  stopReviewWatch();

  if (!user) {
    location.href = "login.html";
    return;
  }

  startOrders(user);
});

window.addEventListener("pagehide", () => {
  if (unsubscribeOrders) { unsubscribeOrders(); unsubscribeOrders = null; }
  stopReviewWatch();
});

// العودة للصفحة من الذاكرة (bfcache): نعيد الاستماع بدل بقاء الطلبات متجمدة
window.addEventListener("pageshow", (e) => {
  if (e.persisted && auth.currentUser) startOrders(auth.currentUser);
});
