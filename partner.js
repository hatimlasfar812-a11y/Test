/* ═══════════════════════════════════════════════════════
   BLINK PARTNER — Main Logic
   Requires firestore.rules update for full functionality
═══════════════════════════════════════════════════════ */

import { auth, db } from "./partner-firebase.js";
import { resolveOptionGroups } from "./menu-options.js";
import { initFCM, clearFCMAuth } from "./notifications.js?v=1";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import {
  doc, getDoc, getDocs, updateDoc, onSnapshot, collection, query,
  where, orderBy, runTransaction, serverTimestamp, Timestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* ===================== STATE ===================== */
const state = {
  user: null,
  partnerData: null,
  restaurantId: null,
  restaurantData: null,
  orders: [],
  products: [],
  productsLoaded: false,
  productsLoadError: false,
  unsubscribers: [],
  audioEnabled: false,
  audioInterval: null,
  pendingAcceptOrder: null,
  pendingRejectOrder: null,
  confirmCallback: null,
  completedFilter: "all",
  productSearch: "",
  tempCloseTick: null,
   alertedOrders: new Set(),
     driverPhones: {},
      driverRequests: [],
      requestOffers: [],
      requestDispatching: new Set()
    };

/* ===================== DOM SHORTCUT ===================== */
const $ = id => document.getElementById(id);


/* ===================== LANGUAGE SYSTEM ===================== */

const translations = {
  fr: {
    "السبت": "Samedi",
    "الأحد": "Dimanche",
    "الإثنين": "Lundi",
    "الثلاثاء": "Mardi",
    "الأربعاء": "Mercredi",
    "الخميس": "Jeudi",
    "الجمعة": "Vendredi",
    "الصلصات": "Sauces",
    "متوفرة": "Disponible",
    "غير متوفرة": "Indisponible",
    "استقبال الطلبات": "Réception des commandes",
    "أوقات العمل": "Horaires",
    "أوقف الصلصة التي نفدت، فتختفي عند الزبون.": "Désactivez une sauce épuisée, elle disparaît côté client.",
    "صوت الطلبات الجديدة": "Son des nouvelles commandes",
    "يعمل والتطبيق مفتوح على الشاشة": "Fonctionne quand l’application est ouverte",
    "اختبار الصوت": "Tester le son",
    "مدة أخرى بالدقائق": "Autre durée (minutes)",
    "حدد أيام وساعات استقبال الطلبات": "Définissez vos jours et horaires de réception",
"المدة المقترحة عند قبول أي طلب": "Durée proposée à chaque commande acceptée",
"أوقف استقبال الطلبات لفترة قصيرة": "Suspendez les commandes pour une courte durée",
"تطبيق على كل الأيام": "Appliquer à tous les jours",
"حفظ ساعات العمل": "Enregistrer les horaires",
"اليوم": "Aujourd’hui",
"دقيقة": "min",
    "اللغة / Langue / Language": "Langue / Language",
    "جاري تحميل التطبيق...": "Chargement de l’application...",
    "مرحباً بعودتك": "Bon retour",
    "سجل الدخول لإدارة طلبات مطعمك": "Connectez-vous pour gérer les commandes de votre restaurant",
    "البريد الإلكتروني": "Adresse e-mail",
    "كلمة المرور": "Mot de passe",
    "أدخل كلمة المرور": "Entrez votre mot de passe",
    "تسجيل الدخول": "Se connecter",
    "حسابك محمي بواسطة DASH": "Votre compte est protégé par DASH",
    "القائمة": "Menu",
    "الإشعارات": "Notifications",
    "إغلاق": "Fermer",
    "غير متصل": "Déconnecté",
    "الطلبات الجديدة": "Nouvelles commandes",
    "قيد التحضير": "En préparation",
    "مكتملة وملغاة": "Terminées et annulées",
    "المنتجات": "Produits",
    "الإحصائيات": "Statistiques",
    "الإعدادات": "Paramètres",
    "تسجيل الخروج": "Se déconnecter",
    "مرحباً بك في DASH": "Bienvenue sur DASH",
    "حالة العمل": "État du restaurant",
    "استعد لاستقبال الطلبات": "Préparez-vous à recevoir des commandes",
    "قم بتفعيل الحالة لتستقبل الطلبات": "Activez le statut pour recevoir des commandes",
    "طلبات جديدة": "Nouvelles commandes",
    "لا توجد طلبات جديدة": "Aucune nouvelle commande",
    "ستظهر هنا الطلبات الجديدة من الزبائن": "Les nouvelles commandes apparaîtront ici",
    "الطلبات قيد التحضير": "Commandes en préparation",
    "لا توجد طلبات قيد التحضير": "Aucune commande en préparation",
    "الطلبات المقبولة ستظهر هنا": "Les commandes acceptées apparaîtront ici",
    "سجل الطلبات": "Historique des commandes",
    "لا توجد طلبات سابقة": "Aucune commande précédente",
    "سيظهر سجل الطلبات هنا": "L’historique des commandes apparaîtra ici",
    "الكل": "Tout",
    "مكتملة": "Terminées",
    "ملغاة": "Annulées",
    "مرفوضة": "Refusées",
    "إدارة قائمة الطعام": "Gestion du menu",
    "يمكنك فقط تفعيل أو تعطيل المنتجات. لإضافة أو تعديل الأسعار، تواصل مع فريق DASH.": "Vous pouvez activer ou désactiver les produits. Pour ajouter des produits ou modifier les prix, contactez l’équipe DASH.",
    "ابحث باسم المنتج...": "Rechercher un produit...",
    "لا توجد منتجات": "Aucun produit",
    "أداء اليوم": "Performance du jour",
    "تحديث": "Actualiser",
    "طلبات اليوم": "Commandes du jour",
    "قيمة الطلبات": "Valeur des commandes",
    "أفضل المنتجات اليوم": "Meilleurs produits du jour",
    "لا توجد بيانات بعد": "Aucune donnée pour le moment",
    "إعدادات المطعم": "Paramètres du restaurant",
    "ساعات العمل": "Horaires d’ouverture",
    "وقت التحضير الافتراضي": "Temps de préparation par défaut",
    "بالدقائق": "En minutes",
    "حفظ": "Enregistrer",
    "إيقاف مؤقت": "Fermeture temporaire",
    "15 دقيقة": "15 minutes",
    "30 دقيقة": "30 minutes",
    "60 دقيقة": "60 minutes",
    "معلومات الحساب": "Informations du compte",
    "رقم الهاتف:": "Téléphone :",
    "جديدة": "Nouvelles",
    "التحضير": "Préparation",
    "تفاصيل الطلب": "Détails de la commande",
    "قبول الطلب": "Accepter la commande",
    "حدد وقت التحضير المتوقع لهذا الطلب": "Sélectionnez le temps de préparation estimé",
    "وقت التحضير (دقيقة)": "Temps de préparation (minutes)",
    "إلغاء": "Annuler",
    "رفض الطلب": "Refuser la commande",
    "سبب الرفض *": "Motif du refus *",
    "-- اختر سبباً --": "-- Choisir un motif --",
    "نفاد المخزون": "Rupture de stock",
    "مشغول جداً": "Trop occupé",
    "سنغلق قريباً": "Fermeture imminente",
    "منتج غير متوفر": "Produit indisponible",
    "مشكلة في العنوان": "Problème d’adresse",
    "سبب آخر": "Autre motif",
    "ملاحظات (اختياري)": "Remarques (facultatif)",
    "وضح للزبون سبب الرفض...": "Expliquez au client le motif du refus...",
    "تأكيد الرفض": "Confirmer le refus",
    "تأكيد": "Confirmer",
    "هل أنت متأكد؟": "Êtes-vous sûr ?",
    "المطعم": "Restaurant",
    "مطعمك": "Votre restaurant",
    "عميل": "Client",
    "منتج": "Produit",
    "عام": "Général",
    "الإجمالي": "Total",
    "ملاحظة:": "Remarque :",
    "المنتجات": "Produits",
    "لا توجد تفاصيل": "Aucun détail",
    "العميل:": "Client :",
    "هاتف:": "Téléphone :",
    "العنوان:": "Adresse :",
    "طريقة الدفع:": "Mode de paiement :",
    "نقدي": "Espèces",
    "مدفوع مسبقاً": "Payé à l’avance",
    "وقت القبول:": "Heure d’acceptation :",
    "وقت التحضير:": "Temps de préparation :",
    "السائق:": "Livreur :",
    "حالة المطعم": "Statut du restaurant",
    "مفتوح": "Ouvert",
    "مغلق": "Fermé",
    "عطلة": "Fermé",
    "جديد": "Nouveau",
    "مرفوض": "Refusé",
    "مكتمل": "Terminé",
    "ملغي": "Annulé",
    "جاهز": "Prêt",
    "في التوصيل": "En livraison"
    
  },

  en: {
    "السبت": "Saturday",
    "الأحد": "Sunday",
    "الإثنين": "Monday",
    "الثلاثاء": "Tuesday",
    "الأربعاء": "Wednesday",
    "الخميس": "Thursday",
    "الجمعة": "Friday",
    "الصلصات": "Sauces",
    "متوفرة": "Available",
    "غير متوفرة": "Unavailable",
    "استقبال الطلبات": "Order intake",
    "أوقات العمل": "Opening hours",
    "أوقف الصلصة التي نفدت، فتختفي عند الزبون.": "Turn off a sold-out sauce to hide it from customers.",
    "صوت الطلبات الجديدة": "New order sound",
    "يعمل والتطبيق مفتوح على الشاشة": "Works while the app is open",
    "اختبار الصوت": "Test sound",
    "مدة أخرى بالدقائق": "Other duration (minutes)",
    "حدد أيام وساعات استقبال الطلبات": "Set the days and hours you accept orders",
"المدة المقترحة عند قبول أي طلب": "Suggested time when accepting any order",
"أوقف استقبال الطلبات لفترة قصيرة": "Pause incoming orders for a short while",
"تطبيق على كل الأيام": "Apply to all days",
"حفظ ساعات العمل": "Save working hours",
"اليوم": "Today",
"دقيقة": "min",
    "اللغة / Langue / Language": "Language",
"جاري تحميل التطبيق...": "Loading application...",
    "مرحباً بعودتك": "Welcome back",
    "سجل الدخول لإدارة طلبات مطعمك": "Sign in to manage your restaurant orders",
    "البريد الإلكتروني": "Email",
    "كلمة المرور": "Password",
    "أدخل كلمة المرور": "Enter your password",
    "تسجيل الدخول": "Sign in",
    "حسابك محمي بواسطة DASH": "Your account is protected by DASH",
    "القائمة": "Menu",
    "الإشعارات": "Notifications",
    "إغلاق": "Close",
    "غير متصل": "Offline",
    "الطلبات الجديدة": "New orders",
    "قيد التحضير": "Preparing",
    "مكتملة وملغاة": "Completed and cancelled",
    "المنتجات": "Products",
    "الإحصائيات": "Statistics",
    "الإعدادات": "Settings",
    "تسجيل الخروج": "Log out",
    "مرحباً بك في DASH": "Welcome to DASH",
    "حالة العمل": "Restaurant status",
    "استعد لاستقبال الطلبات": "Get ready to receive orders",
    "قم بتفعيل الحالة لتستقبل الطلبات": "Turn on your status to receive orders",
    "طلبات جديدة": "New orders",
    "لا توجد طلبات جديدة": "No new orders",
    "ستظهر هنا الطلبات الجديدة من الزبائن": "New customer orders will appear here",
    "الطلبات قيد التحضير": "Orders in preparation",
    "لا توجد طلبات قيد التحضير": "No orders being prepared",
    "الطلبات المقبولة ستظهر هنا": "Accepted orders will appear here",
    "سجل الطلبات": "Order history",
    "لا توجد طلبات سابقة": "No previous orders",
    "سيظهر سجل الطلبات هنا": "Order history will appear here",
    "الكل": "All",
    "مكتملة": "Completed",
    "ملغاة": "Cancelled",
    "مرفوضة": "Rejected",
    "إدارة قائمة الطعام": "Menu management",
    "يمكنك فقط تفعيل أو تعطيل المنتجات. لإضافة أو تعديل الأسعار، تواصل مع فريق DASH.": "You can only enable or disable products. To add products or change prices, contact the DASH team.",
    "ابحث باسم المنتج...": "Search products...",
    "لا توجد منتجات": "No products",
    "أداء اليوم": "Today's performance",
    "تحديث": "Refresh",
    "طلبات اليوم": "Today's orders",
    "قيمة الطلبات": "Order value",
    "أفضل المنتجات اليوم": "Top products today",
    "لا توجد بيانات بعد": "No data yet",
    "إعدادات المطعم": "Restaurant settings",
    "ساعات العمل": "Working hours",
    "وقت التحضير الافتراضي": "Default preparation time",
    "بالدقائق": "In minutes",
    "حفظ": "Save",
    "إيقاف مؤقت": "Temporary closure",
    "15 دقيقة": "15 minutes",
    "30 دقيقة": "30 minutes",
    "60 دقيقة": "60 minutes",
    "معلومات الحساب": "Account information",
    "رقم الهاتف:": "Phone:",
    "جديدة": "New",
    "التحضير": "Preparing",
    "تفاصيل الطلب": "Order details",
    "قبول الطلب": "Accept order",
    "حدد وقت التحضير المتوقع لهذا الطلب": "Set the estimated preparation time",
    "وقت التحضير (دقيقة)": "Preparation time (minutes)",
    "إلغاء": "Cancel",
    "رفض الطلب": "Reject order",
    "سبب الرفض *": "Reason for rejection *",
    "-- اختر سبباً --": "-- Select a reason --",
    "نفاد المخزون": "Out of stock",
    "مشغول جداً": "Too busy",
    "سنغلق قريباً": "Closing soon",
    "منتج غير متوفر": "Item unavailable",
    "مشكلة في العنوان": "Address issue",
    "سبب آخر": "Other reason",
    "ملاحظات (اختياري)": "Notes (optional)",
    "وضح للزبون سبب الرفض...": "Explain the reason to the customer...",
    "تأكيد الرفض": "Confirm rejection",
    "تأكيد": "Confirm",
    "هل أنت متأكد؟": "Are you sure?",
    "المطعم": "Restaurant",
    "مطعمك": "Your restaurant",
    "عميل": "Customer",
    "منتج": "Product",
    "عام": "General",
    "الإجمالي": "Total",
    "ملاحظة:": "Note:",
    "لا توجد تفاصيل": "No details",
    "العميل:": "Customer:",
    "هاتف:": "Phone:",
    "العنوان:": "Address:",
    "طريقة الدفع:": "Payment method:",
    "نقدي": "Cash",
    "مدفوع مسبقاً": "Paid in advance",
    "وقت القبول:": "Accepted at:",
    "وقت التحضير:": "Preparation time:",
    "السائق:": "Driver:",
    "حالة المطعم": "Restaurant status",
    "مفتوح": "Open",
    "مغلق": "Closed",
    "عطلة": "Closed",
    "جديد": "New",
    "مرفوض": "Rejected",
    "مكتمل": "Completed",
    "ملغي": "Cancelled",
    "جاهز": "Ready",
    "في التوصيل": "Out for delivery"
  }
};

const LANGUAGE_KEY = "blink_partner_language";
let currentLanguage = localStorage.getItem(LANGUAGE_KEY) || "ar";
const originalTextNodes = new WeakMap();
const originalAttributes = new WeakMap();

function translateText(text) {
  const dictionary = translations[currentLanguage] || {};
  return dictionary[text] || text;
}

function translateElement(root = document.body) {
  if (!root) return;

  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (node.parentElement?.closest("script, style, textarea, input")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    }
  );

  let node;
  while ((node = walker.nextNode())) {
    if (!originalTextNodes.has(node)) {
      originalTextNodes.set(node, node.nodeValue);
    }

    const original = originalTextNodes.get(node);
    const trimmed = original.trim();
    const translated = translateText(trimmed);

    node.nodeValue = original.replace(trimmed, translated);
  }

  root.querySelectorAll("[placeholder], [aria-label], [title]").forEach(el => {
    ["placeholder", "aria-label", "title"].forEach(attr => {
      if (!el.hasAttribute(attr)) return;

      let saved = originalAttributes.get(el);
      if (!saved) {
        saved = {};
        originalAttributes.set(el, saved);
      }

      if (!(attr in saved)) saved[attr] = el.getAttribute(attr);
      el.setAttribute(attr, translateText(saved[attr]));
    });
  });
}

function applyLanguage(language) {
  currentLanguage = ["ar", "fr", "en"].includes(language) ? language : "ar";
  localStorage.setItem(LANGUAGE_KEY, currentLanguage);

  const isArabic = currentLanguage === "ar";
  document.documentElement.lang = currentLanguage;
  document.documentElement.dir = isArabic ? "rtl" : "ltr";

  translateElement(document.body);

  const selector = $("languageSelect");
  if (selector) selector.value = currentLanguage;
}

function setupLanguageSelector() {
  const selector = $("languageSelect");
  if (!selector) return;

  selector.value = currentLanguage;
  selector.addEventListener("change", () => {
    applyLanguage(selector.value);
  });

  applyLanguage(currentLanguage);
}

// ترجم النصوص التي تظهر لاحقاً داخل الطلبات والنوافذ
const languageObserver = new MutationObserver(mutations => {
  if (!currentLanguage || currentLanguage === "ar") return;

  mutations.forEach(mutation => {
    mutation.addedNodes.forEach(node => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!originalTextNodes.has(node)) {
          originalTextNodes.set(node, node.nodeValue);
        }
        const original = originalTextNodes.get(node);
        const trimmed = original.trim();
        node.nodeValue = original.replace(trimmed, translateText(trimmed));
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        translateElement(node);
      }
    });
  });
});

languageObserver.observe(document.body, {
  childList: true,
  subtree: true
});

/* ===================== HELPERS ===================== */
function setText(id, v) { const el = $(id); if (el) el.textContent = v ?? ""; }
function setHTML(id, html) { const el = $(id); if (el) el.innerHTML = html; }
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}
function toDate(v) {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  if (typeof v === "object" && typeof v.seconds === "number") {
    return new Date(v.seconds * 1000 + (v.nanoseconds || 0) / 1e6);
  }
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
function formatTime(date) {
  if (!date) return "—";
  const d = date instanceof Date ? date : toDate(date);
  if (!d) return "—";
  return d.toLocaleTimeString("ar-MA", { hour: "2-digit", minute: "2-digit" });
}

// ✅ دالة حساب المسافة بين نقطتين بالكيلومتر
function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // نصف قطر الأرض
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
// ✅ قراءة آمنة لإحداثيات GPS (تقبل lat/lng أو latitude/longitude أو GeoPoint، والصفر قيمة صحيحة)
function getLatLng(loc) {
  if (!loc || typeof loc !== "object") return null;
  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== "");
  const lat = Number(pick(loc.lat, loc.latitude, loc._lat));
  const lng = Number(pick(loc.lng, loc.lon, loc.longitude, loc._long));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

// ✅ المسافة بين السائق والمطعم + نسبة الشريط الأخضر (15 كم = 0% ، الوصول = 100%)
function getDriverProgress(order) {
  const r = getLatLng(state.restaurantData?.location);
  const d = getLatLng(order?.driverLocation);
  if (!r || !d) return null;
  const dist = getDistanceFromLatLonInKm(r.lat, r.lng, d.lat, d.lng);
  const pct = Math.max(0, Math.min(100, ((15 - dist) / 15) * 100));
  return { dist, pct };
}

// ✅ مراقبة تأخر السائق عن استلام طلب جاهز (مهلة 5 دقائق)
const PICKUP_GRACE_MS = 5 * 60 * 1000;

// وقت بداية المهلة (ms) أو null إذا لم تتحقق الشروط: جاهز + سائق معيّن وقابل
function getPickupDelayStartMs(order) {
  if (!order || !order.driverId) return null;
  if (!["assigned", "accepted"].includes(order.status)) return null; // بعد picked_up / on_the_way / delivered / cancelled يختفي
  const readyMs = toDate(order.foodReadyAt)?.getTime() || toDate(order.readyAt)?.getTime() || null;
  const assignedMs = toDate(order.assignedAt)?.getTime() || null;
  if (!readyMs || !assignedMs) return null;
  return Math.max(readyMs, assignedMs);
}

// دقائق التأخر بعد انتهاء المهلة (0 = لا تأخر بعد)
function getPickupDelayMinutes(startMs) {
  const over = Date.now() - startMs - PICKUP_GRACE_MS;
  if (over <= 0) return 0;
  return Math.max(1, Math.floor(over / 60000));
}


function formatDateTime(date) {
  if (!date) return "—";
  const d = date instanceof Date ? date : toDate(date);
  if (!d) return "—";
  return d.toLocaleString("ar-MA", {
    month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit"
  });
}
function timeAgo(date) {
  if (!date) return "—";
  const diff = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diff < 10) return "الآن";
  if (diff < 60) return `منذ ${diff} ثانية`;
  if (diff < 3600) return `منذ ${Math.floor(diff / 60)} د`;
  if (diff < 86400) return `منذ ${Math.floor(diff / 3600)} س`;
  return formatDateTime(date);
}
function formatMoney(n) {
  return `${Number(n || 0).toFixed(2)} DH`;
}
// ✅ دالة التحقق مما إذا كان التاريخ هو "اليوم" بتوقيت المغرب
function isTodayMorocco(date) {
  if (!date) return false;
  const now = new Date();
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const orderDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return todayStr === orderDateStr;
}
function countdownStr(msLeft) {
  if (msLeft <= 0) return "00:00";
  const totalSec = Math.floor(msLeft / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
function refreshIcons() {
  if (window.lucide?.createIcons) {
    try { window.lucide.createIcons(); } catch (e) {}
  }
}

/* ===================== TOAST ===================== */
function showToast(msg, type = "success") {
  const container = $("toastContainer");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 300);
  }, 3500);
}

/* ===================== AUDIO ===================== */
const beepAudio = new Audio("https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3");
beepAudio.preload = "auto";

function playBeep() {
  try {
    beepAudio.currentTime = 0;
    beepAudio.volume = 1;
    beepAudio.play().catch(() => {});
  } catch (_) {}
}

function startAudioLoop() {
  if (state.audioInterval) return;
  playBeep();
  state.audioInterval = setInterval(playBeep, 1500);
}

function stopAudioLoop() {
  if (state.audioInterval) {
    clearInterval(state.audioInterval);
    state.audioInterval = null;
  }
}

function enableAudio() {
  return new Promise((resolve, reject) => {
    beepAudio.currentTime = 0;
    beepAudio.volume = 0.85;
    const p = beepAudio.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        beepAudio.pause();
        beepAudio.currentTime = 0;
        state.audioEnabled = true;
        resolve();
      }).catch(reject);
    } else {
      beepAudio.pause();
      state.audioEnabled = true;
      resolve();
    }
  });
}
// محاولة تفعيل الصوت تلقائياً عند فتح التطبيق
enableAudio()
  .then(() => {
    manageAudioForNewOrders();
  })
  .catch(() => {
    // إذا منع المتصفح التشغيل التلقائي،
    // يتم التفعيل عند أول تفاعل مع الصفحة
  });

// التفعيل عند أول لمسة أو ضغط داخل الصفحة
async function unlockPartnerAudio() {
  if (state.audioEnabled) return;
  
  try {
    await enableAudio();
    manageAudioForNewOrders();
  } catch (err) {
    console.log("Audio requires user interaction:", err);
  }
}

document.addEventListener("pointerdown", unlockPartnerAudio, {
  once: true
});

document.addEventListener("keydown", unlockPartnerAudio, {
  once: true
});




/* ===================== LOGIN ===================== */
$("loginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("loginEmail")?.value.trim();
  const password = $("loginPassword")?.value;
  const errEl = $("loginError");
  const btn = $("loginBtn");

  if (errEl) errEl.textContent = "";
  if (!email || !password) {
    if (errEl) errEl.textContent = "أدخل البريد وكلمة المرور";
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = "جاري الدخول..."; }
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    console.error("Login error:", err);
    let msg = "تعذر تسجيل الدخول";
    if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") {
      msg = "البريد أو كلمة المرور غير صحيحة";
    } else if (err.code === "auth/too-many-requests") {
      msg = "محاولات كثيرة. حاول لاحقاً";
    } else if (err.code === "auth/network-request-failed") {
      msg = "تعذر الاتصال. تحقق من الإنترنت";
    }
    if (errEl) errEl.textContent = msg;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "تسجيل الدخول"; }
  }
});

$("logoutBtn")?.addEventListener("click", async () => {
  try {
    cleanup();
    await signOut(auth);
  } catch (err) {
    console.error("Logout error:", err);
  }
});

/* ===================== CLEANUP ===================== */
function cleanup() {
  state.alertedOrders.clear(); 
  state.unsubscribers.forEach((unsub) => { try { unsub(); } catch (_) {} });
  state.unsubscribers = [];
  stopAudioLoop();

  if (state.tempCloseTick) { clearInterval(state.tempCloseTick); state.tempCloseTick = null; }
  if (window.dispatcherInterval) { clearInterval(window.dispatcherInterval); window.dispatcherInterval = null; }
  if (window.countdownTicker) { clearInterval(window.countdownTicker); window.countdownTicker = null; }
   if (window._mapInterval) { clearInterval(window._mapInterval); window._mapInterval = null; }
  if (window.requestMonitorInterval) { clearInterval(window.requestMonitorInterval); window.requestMonitorInterval = null; }
  if (window.BlinkTrackingMap) window.BlinkTrackingMap.destroy();
  $("liveMapModal")?.classList.add("hidden");
  state.driverRequests = []; state.requestOffers = [];

  state.user = null; state.partnerData = null; state.restaurantId = null; state.restaurantData = null;
  state.orders = []; state.products = []; state.productsLoaded = false; state.productsLoadError = false;
}

/* ===================== AUTH STATE ===================== */
onAuthStateChanged(auth, async (user) => {
  const loader = $("appLoader");

   if (!user) {
  clearFCMAuth(); // 👈 هذا هو السطر الصحيح (لمسح الجلسة عند الخروج)
  cleanup();
    if (loader) loader.classList.add("hidden");
    $("view-login")?.classList.add("active");
    $("mainApp")?.classList.add("hidden");
    refreshIcons();
    return;
  }

  try {
    // 1. Get user doc
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists()) throw new Error("USER_NOT_FOUND");

    const userData = userSnap.data();
    if (userData.role !== "partner") throw new Error("NOT_PARTNER");

    const restaurantId = userData.restaurantId;
    if (!restaurantId) throw new Error("NO_RESTAURANT_LINK");

    // 2. Get restaurant
    const restSnap = await getDoc(doc(db, "restaurants", restaurantId));
    if (!restSnap.exists()) throw new Error("RESTAURANT_NOT_FOUND");

    // 3. Set state
    state.user = user;
    state.partnerData = userData;
    state.restaurantId = restaurantId;
    state.restaurantData = { id: restaurantId, ...restSnap.data() };
    // 🔔 تفعيل الإشعارات (يجب أن يكون هنا، لأن المستخدم الآن مسجل دخوله)
window.Capacitor?.Plugins?.FirebaseMessaging?.createChannel({ id: "orders", name: "الطلبات الجديدة", importance: 5, vibration: true })?.catch(() => {});
initFCM({ db, auth, appType: "partner" }).catch(e => console.warn("[FCM] Partner init failed:", e));

    // 4. Show app
    $("view-login")?.classList.remove("active");
    $("mainApp")?.classList.remove("hidden");
    if (loader) loader.classList.add("hidden");

    // 5. Setup
    setupHeader();
    setupListeners();
    setupNavigation();
    setupOpenToggle();
    setupAcceptModal();
    setupRejectModal();
    setupCompletedFilters();
    setupProductSearch();
    setupDriverRequestListeners();
    renderAll();

    refreshIcons();
  } catch (err) {
    console.error("Auth flow error:", err);
    let msg = "تعذر تحميل الحساب";
    if (err.message === "NOT_PARTNER") msg = "هذا الحساب ليس حساب مطعم شريك";
    else if (err.message === "NO_RESTAURANT_LINK") msg = "لا يوجد مطعم مرتبط بحسابك";
    else if (err.message === "RESTAURANT_NOT_FOUND") msg = "ملف المطعم غير موجود";

    showToast(msg, "error");
    setTimeout(async () => {
      try { await signOut(auth); } catch (_) {}
    }, 1500);
  }
});

/* ===================== HEADER ===================== */
function setupHeader() {
  const name = state.restaurantData?.name || "المطعم";
  setText("headerRestaurantName", name);
  setText("restaurantNameHome", name);
  setText("menuName", name);
  setText("settingsRestaurantName", name);
  setText("menuPhone", state.restaurantData?.phone || "—");
  setText("settingsPhone", state.restaurantData?.phone || "—");
  setText("settingsEmail", state.user?.email || "—");
  setText("settingsAvatar", (name.trim()[0] || "B").toUpperCase());

  const avatar = $("menuAvatar");
  if (avatar) {
    const image = state.restaurantData?.image || state.restaurantData?.logo;
    if (image) {
      avatar.src = image;
      avatar.onerror = () => {
        avatar.onerror = null;
        avatar.src = placeholderRestaurant();
      };
    } else {
      avatar.src = placeholderRestaurant();
    }
  }
}

function placeholderRestaurant() {
  const letter = (state.restaurantData?.name || "B").trim()[0].toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
    <rect width="120" height="120" fill="#1F2937"/>
    <text x="50%" y="50%" dy=".35em" text-anchor="middle" fill="#fff" font-family="Arial" font-size="56" font-weight="700">${letter}</text>
  </svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

/* ===================== LISTENERS ===================== */
function setupListeners() {
  // Restaurant snapshot
  const restUnsub = onSnapshot(
    doc(db, "restaurants", state.restaurantId),
    (snap) => {
      if (!snap.exists()) return;
      state.restaurantData = { id: snap.id, ...snap.data() };
      renderStatusCard();
      renderSettings();
      checkTempCloseAutoReopen();
    },
    (err) => console.error("Restaurant listener:", err)
  );
  state.unsubscribers.push(restUnsub);

  // Orders snapshot
  const ordersQ = query(
    collection(db, "orders"),
    where("restaurantId", "==", state.restaurantId),
    orderBy("createdAt", "desc")
  );

  const ordersUnsub = onSnapshot(
    ordersQ,
    (snap) => {
      state.orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAll();
      manageAudioForNewOrders();
    },
    (err) => {
      console.error("Orders listener:", err);
      if (err.code === "failed-precondition") {
        showToast("يجب إنشاء Index في Firebase (restaurantId + createdAt)", "error");
      }
    }
  );
  state.unsubscribers.push(ordersUnsub);

  // Products snapshot
 // Products snapshot
state.productsLoaded = false;
state.productsLoadError = false;
state.products = [];
renderProducts();

const productsUnsub = onSnapshot(
  collection(db, "restaurants", state.restaurantId, "menu"),
  
  (snap) => {
    state.products = snap.docs.map((d) => ({
      id: d.id,
      ...d.data()
    }));
    
    state.productsLoaded = true;
    state.productsLoadError = false;
    
    renderProducts();
    loadSauces().catch((e) => { console.error("Sauces:", e); setText("saucesList", "تعذر تحميل الصلصات"); });
  },
  
  (err) => {
    console.error("Products listener error:", err);
    
    state.productsLoaded = true;
    state.productsLoadError = true;
    
    renderProducts();
    
    showToast("تعذر تحميل المنتجات. تحقق من الاتصال والصلاحيات.", "error");
  }
);

state.unsubscribers.push(productsUnsub);
}

/* ===================== AUDIO FOR NEW ORDERS ===================== */
function manageAudioForNewOrders() {
  const newOrders = state.orders.filter((o) => o.confirmationStatus === "pending");

  if (newOrders.length > 0 && state.audioEnabled && isSoundOn()) {
    if (!state.audioInterval) startAudioLoop();
  } else {
    stopAudioLoop();
  }
}

const SOUND_KEY = "dash_order_sound";
function isSoundOn() { return localStorage.getItem(SOUND_KEY) !== "off"; }
const soundToggle = $("soundToggle");
if (soundToggle) {
  soundToggle.checked = isSoundOn();
  soundToggle.onchange = () => {
    localStorage.setItem(SOUND_KEY, soundToggle.checked ? "on" : "off");
    manageAudioForNewOrders();
  };
}

/* ===================== STATUS ===================== */
function getRestaurantOpenState() {
  const r = state.restaurantData || {};

  if (r.emergencyClosed === true) {
    return { state: "closed", isOpen: false, label: "مغلق" };
  }

  const tempUntil = toDate(r.tempClosedUntil);
  if (tempUntil && tempUntil.getTime() > Date.now()) {
    return { state: "temp", isOpen: false, label: "إغلاق مؤقت", until: tempUntil };
  }

  if (r.isOpen === true) {
    return { state: "open", isOpen: true, label: "مفتوح" };
  }

  return { state: "closed", isOpen: false, label: "مغلق" };
}

function renderStatusCard() {
  const openInfo = getRestaurantOpenState();

  // Toggle switch
  const toggle = $("openToggle");
  if (toggle) toggle.checked = openInfo.isOpen;
  setText("openStatusText", openInfo.label);

  // Menu status badge
  const menuBadge = $("menuStatusBadge");
  if (menuBadge) {
    menuBadge.classList.toggle("is-open", openInfo.isOpen);
    setText("menuStatusText", openInfo.label);
  }

  // Status card
  const card = $("statusCard");
  if (card) {
    card.classList.remove("is-closed", "is-busy", "is-temp-closed");
    if (openInfo.state === "closed") card.classList.add("is-closed");
    else if (openInfo.state === "temp") card.classList.add("is-temp-closed");
  }

  if (openInfo.state === "open") {
    setText("statusCardTitle", "المطعم مفتوح");
    setText("statusCardSub", "يستقبل الطلبات الآن");
  } else if (openInfo.state === "temp" && openInfo.until) {
    const remaining = Math.max(0, openInfo.until.getTime() - Date.now());
    setText("statusCardTitle", "إغلاق مؤقت");
    setText("statusCardSub", `يعود على الساعة ${formatTime(openInfo.until)} (بعد ${countdownStr(remaining)})`);
  } else {
    setText("statusCardTitle", "المطعم مغلق");
    setText("statusCardSub", "قم بتفعيل الحالة لاستقبال الطلبات");
  }

  // Menu working hours
  const wh = state.restaurantData?.workingHours;
  if (wh) {
    const today = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date().getDay()];
    const day = wh[today];
    if (day && !day.closed) {
      setText("menuWorkingHours", `${day.open || "—"} - ${day.close || "—"}`);
    } else {
      setText("menuWorkingHours", "عطلة اليوم");
    }
  }
}

/* ===================== OPEN TOGGLE ===================== */
function setupOpenToggle() {
  const toggle = $("openToggle");
  if (!toggle) return;

  toggle.onchange = async (e) => {
    const wantOpen = e.target.checked;
    toggle.disabled = true;

    try {
      const ref = doc(db, "restaurants", state.restaurantId);
      await updateDoc(ref, {
        isOpen: wantOpen,
        tempClosedUntil: null,
        emergencyClosed: false,
        updatedAt: serverTimestamp()
      });
      showToast(wantOpen ? "تم فتح المطعم" : "تم إغلاق المطعم");
    } catch (err) {
      console.error("Toggle error:", err);
      e.target.checked = !wantOpen;
      if (err.code === "permission-denied") {
        showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
      } else {
        showToast("تعذر تغيير الحالة", "error");
      }
    } finally {
      toggle.disabled = false;
    }
  };
}

/* ===================== TEMP CLOSE ===================== */
window.temporaryClose = async function (minutes) {
  try {
    const until = new Date(Date.now() + minutes * 60000);
    await updateDoc(doc(db, "restaurants", state.restaurantId), {
      isOpen: false,
      tempClosedUntil: Timestamp.fromDate(until),
      emergencyClosed: false,
      updatedAt: serverTimestamp()
    });
    showToast(`تم الإغلاق المؤقت لمدة ${minutes} دقيقة`);
  } catch (err) {
    console.error("Temp close error:", err);
    if (err.code === "permission-denied") {
      showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
    } else {
      showToast("تعذر الإغلاق المؤقت", "error");
    }
  }
};

window.customTemporaryClose = function () {
  const m = parseInt($("tempCustomMinutes")?.value, 10);
  if (!Number.isFinite(m) || m < 5 || m > 720) return showToast("أدخل مدة بين 5 و 720 دقيقة", "error");
  temporaryClose(m);
};

window.cancelTemporaryClose = async function () {
  try {
    await updateDoc(doc(db, "restaurants", state.restaurantId), {
      isOpen: true,
      tempClosedUntil: null,
      updatedAt: serverTimestamp()
    });
    showToast("تم إلغاء الإغلاق المؤقت");
  } catch (err) {
    showToast("تعذر الإلغاء", "error");
  }
};

function checkTempCloseAutoReopen() {
  const r = state.restaurantData || {};
  const statusEl = $("tempCloseStatus");
  const remainingEl = $("tempCloseRemaining");
  const tempUntil = toDate(r.tempClosedUntil);

  // لا يوجد إغلاق مؤقت (أُلغي أو انتهى): أخفِ الشريط وأوقف العدّاد
  if (!tempUntil) {
    if (state.tempCloseTick) { clearInterval(state.tempCloseTick); state.tempCloseTick = null; }
    if (statusEl) statusEl.classList.add("hidden");
    return;
  }

  const remaining = tempUntil.getTime() - Date.now();

  if (remaining <= 0) {
    if (state.tempCloseTick) { clearInterval(state.tempCloseTick); state.tempCloseTick = null; }
    if (statusEl) statusEl.classList.add("hidden");
    if (r.isOpen === false && r.emergencyClosed !== true) {
      // Auto reopen
      updateDoc(doc(db, "restaurants", state.restaurantId), {
        isOpen: true,
        tempClosedUntil: null,
        updatedAt: serverTimestamp()
      }).then(() => {
        showToast("انتهى الإغلاق المؤقت. المطعم مفتوح الآن.");
      }).catch(() => {});
    }
    return;
  }

  // Live countdown
  if (state.tempCloseTick) clearInterval(state.tempCloseTick);
  if (statusEl) statusEl.classList.remove("hidden");
  if (remainingEl) remainingEl.textContent = countdownStr(remaining);

  state.tempCloseTick = setInterval(() => {
    const left = tempUntil.getTime() - Date.now();
    if (left <= 0) {
      clearInterval(state.tempCloseTick);
      state.tempCloseTick = null;
      if (statusEl) statusEl.classList.add("hidden");
      checkTempCloseAutoReopen(); // إعادة الفتح الفعلية عند انتهاء المدة
      return;
    }
    if (remainingEl) remainingEl.textContent = countdownStr(left);
    renderStatusCard(); // تحديث الوقت المتبقي في البطاقة الرئيسية
  }, 1000);
}
/* ===================== RENDER ALL ===================== */
function renderAll() {
  renderStatusCard();
  renderNewOrders();
  renderPreparingOrders();
  renderCompletedOrders();
  renderStats();
  renderSettings();
  updateNavBadges();
  refreshIcons();
  updateTimers()
}

function updateNavBadges() {
  const newCount = state.orders.filter((o) => o.confirmationStatus === "pending").length;
  
  // ✅ التعديل هنا: حساب فقط الطلبات التي لا تزال قيد التحضير (واستبعاد الجاهزة)
  const prepCount = state.orders.filter(
    (o) => o.confirmationStatus === "confirmed" &&
    o.status !== "ready" && !o.foodReadyAt && !o.readyAt && // استبعاد الطلبات الجاهزة من العداد
    !["delivered", "cancelled", "rejected"].includes(o.status)
  ).length;
  
  const navNew = $("navNewOrdersCount");
  const navPrep = $("navPreparingCount");
  const bottomBadge = $("bottomNewOrdersBadge");
  const notifBadge = $("notifBadge");
  
  if (navNew) {
    navNew.textContent = newCount;
    navNew.classList.toggle("hidden", newCount === 0);
  }
  
  if (navPrep) {
    navPrep.textContent = prepCount;
    // إذا أصبح الرقم صفر (كل الطلبات صارت جاهزة)، سيختفي العداد
    navPrep.classList.toggle("hidden", prepCount === 0);
  }
  
  if (bottomBadge) bottomBadge.classList.toggle("hidden", newCount === 0);
  
  if (notifBadge) {
    // إجمالي الإشعارات (الجديدة + قيد التحضير فقط)
    const total = newCount + prepCount;
    notifBadge.textContent = total > 9 ? "9+" : String(total);
    notifBadge.classList.toggle("hidden", total === 0);
  }
  
  setText("newOrdersCount", String(newCount));
}




/* ===================== ORDER STATUS HELPERS ===================== */
function isDelivered(s) { return ["delivered", "تم التوصيل"].includes(s); }
function isCancelled(s) { return ["cancelled", "rejected", "مرفوض", "ملغي"].includes(s); }

function getStatusBadge(order) {
  if (order.confirmationStatus === "pending") {
    return { cls: "new", label: "جديد" };
  }
  if (order.confirmationStatus === "rejected") {
    return { cls: "cancelled", label: "مرفوض" };
  }
  if (isDelivered(order.status)) {
    return { cls: "completed", label: "مكتمل" };
  }
  if (isCancelled(order.status)) {
    return { cls: "cancelled", label: "ملغي" };
  }
  if (order.status === "ready") {
    return { cls: "ready", label: "جاهز" };
  }
  if (order.status === "assigned" || order.status === "accepted" || order.status === "picked_up" || order.status === "on_the_way") {
    return { cls: "preparing", label: "في التوصيل" };
  }
  return { cls: "preparing", label: "قيد التحضير" };
}

/* ===================== NEW ORDERS ===================== */
function renderNewOrders() {
  const list = $("newOrdersList");
  if (!list) return;

  const newOrders = state.orders.filter((o) => o.confirmationStatus === "pending");

  if (newOrders.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i data-lucide="inbox"></i></div>
        <h3>لا توجد طلبات جديدة</h3>
        <p>ستظهر هنا الطلبات الجديدة من الزبائن</p>
      </div>
    `;
    refreshIcons();
    return;
  }

  list.innerHTML = newOrders.map((o) => renderOrderCard(o, "new")).join("");
  refreshIcons();
  startCountdownTicker();
}

let countdownTicker = null;
function startCountdownTicker() {
  if (countdownTicker) clearInterval(countdownTicker);
  countdownTicker = setInterval(() => {
    document.querySelectorAll("[data-order-countdown]").forEach((el) => {
      const orderId = el.getAttribute("data-order-countdown");
      const order = state.orders.find((o) => o.id === orderId);
      if (!order) return;
      const createdAt = toDate(order.createdAt);
      if (!createdAt) return;
      const left = Math.max(0, 5 * 60 * 1000 - (Date.now() - createdAt.getTime()));
      const cls = left < 60000 ? "is-warning" : "";
      el.className = `offer-countdown ${cls}`;
      el.innerHTML = `<i data-lucide="clock" style="width:12px;height:12px;"></i> ${countdownStr(left)}`;
    });
  }, 1000);
}

/* ===================== PREPARING ORDERS ===================== */
function renderPreparingOrders() {
  const list = $("preparingOrdersList");
  if (!list) return;

  const preparing = state.orders.filter(
    (o) => o.confirmationStatus === "confirmed" &&
           !["delivered", "cancelled", "rejected"].includes(o.status)
  );

  if (preparing.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i data-lucide="chef-hat"></i></div>
        <h3>لا توجد طلبات قيد التحضير</h3>
        <p>الطلبات المقبولة ستظهر هنا</p>
      </div>
    `;
    refreshIcons();
    return;
  }

  list.innerHTML = preparing.map((o) => renderOrderCard(o, "preparing")).join("");
  refreshIcons();
}
function renderCompletedOrders() {
  const list = $("completedOrdersList");
  if (!list) return;
  
  let completed = state.orders.filter((o) => isDelivered(o.status) || isCancelled(o.status) || o.confirmationStatus === "rejected");
  
  // ✅ التصفية الدقيقة للفلاتر
  if (state.completedFilter === "delivered") {
    completed = completed.filter((o) => isDelivered(o.status));
  } else if (state.completedFilter === "cancelled") {
    completed = completed.filter((o) => o.status === "cancelled" && o.confirmationStatus !== "rejected");
  } else if (state.completedFilter === "rejected") {
    completed = completed.filter((o) => o.confirmationStatus === "rejected" || o.status === "rejected");
  }
  
  // ✅ منع تكرار الطلبات
  const seen = new Set();
  completed = completed.filter(o => {
    if (seen.has(o.id)) return false;
    seen.add(o.id);
    return true;
  });
  
  if (completed.length === 0) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon"><i data-lucide="history"></i></div><h3>لا توجد طلبات سابقة</h3><p>سيظهر سجل الطلبات هنا</p></div>`;
    refreshIcons();
    return;
  }
  
  list.innerHTML = completed.slice(0, 50).map((o) => renderOrderCard(o, "completed")).join("");
  refreshIcons();
}
/* ===================== COMPLETED ORDERS ===================== */
function setupCompletedFilters() {
  document.querySelectorAll("#view-completed .filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#view-completed .filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      state.completedFilter = chip.dataset.filter || "all";
      renderCompletedOrders();
    });
  });
}

// ✅ إذا لم يُحفظ driverPhone في الطلب، نجلبه من مجموعة drivers
// undefined = لم يُطلب بعد | null = قيد الجلب | string = النتيجة (قد تكون فارغة)
async function ensureDriverPhone(order) {
  const driverId = order?.driverId;
  if (!driverId || order.driverPhone) return;
  if (state.driverPhones[driverId] !== undefined) return;
  
  state.driverPhones[driverId] = null;
  try {
    const snap = await getDoc(doc(db, "drivers", driverId));
    const data = snap.exists() ? snap.data() : {};
    state.driverPhones[driverId] = String(data.phone || data.phoneNumber || "");
    renderAll();
  } catch (err) {
    console.warn("Driver phone fetch failed:", err);
    delete state.driverPhones[driverId]; // للسماح بإعادة المحاولة لاحقاً
  }
}

function renderOrderCard(order, mode) {
  const badge = getStatusBadge(order);
  const createdAt = toDate(order.createdAt);
  const items = order.items || [];
  const itemsHtml = items.map((i) => `<div>${esc(i.quantity || 1)}× ${esc(i.name || "منتج")} — ${formatMoney(i.price)}</div>`).join("");
  
  let amount = order.pricing?.total ?? order.total ?? order.totalAmount ?? order.subtotal ?? 0;
  
  // ✅ الشرط الوحيد لإخفاء العداد وزر "جاهز": أن يضغط المطعم على "جاهز"
  const isFoodMarkedReady = !!order.foodReadyAt || !!order.readyAt || order.status === "ready";
  const isTerminal = ["delivered", "cancelled", "rejected"].includes(order.status);
  
  // ✅ واجهة السائق (رقم الهاتف + شريط المسافة)
  let driverHtml = "";
  if (order.driverId && order.driverName && !isDelivered(order.status)) {
    ensureDriverPhone(order);
    
    const fetched = state.driverPhones[order.driverId];
    const rawPhone = order.driverPhone || fetched || "";
    const cleanPhone = String(rawPhone).replace(/[^\d+]/g, "");
    const phoneLoading = !rawPhone && (fetched === null || fetched === undefined);
    
       const callBtn = cleanPhone ?
      `<a href="tel:${esc(cleanPhone)}" aria-label="اتصال بالسائق" style="background:#22C55E; color:white; padding:0 14px; min-height:40px; border-radius:10px; text-decoration:none; font-size:13px; font-weight:800; display:inline-flex; align-items:center; justify-content:center; gap:6px;"><i data-lucide="phone" style="width:16px;height:16px;"></i><span>اتصال</span></a>` :
      `<span style="font-size:11px; color:#166534;">${phoneLoading ? "جاري جلب رقم السائق..." : "رقم السائق غير متوفر"}</span>`;
    // شريط المسافة يظهر فقط والسائق في طريقه للمطعم (assigned)
    let progressBarHtml = "";
    if (order.status === "assigned") {
      const prog = getDriverProgress(order);
      progressBarHtml = `
        <div style="margin-top:10px;" id="driver-progress-container-${order.id}">
          <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px; color:#166534;">
            <span>المسافة للمطعم</span>
            <strong class="driver-distance-text">${prog ? prog.dist.toFixed(1) + " كم" : "بانتظار موقع السائق..."}</strong>
          </div>
          <div style="width:100%; background:#E5E7EB; height:6px; border-radius:4px; overflow:hidden;">
            <div class="driver-progress-bar" style="background:#22C55E; height:100%; width:${prog ? prog.pct.toFixed(1) : 0}%; transition: width 1s linear;"></div>
          </div>
        </div>`;
    }
        let delayHtml = "";
    const delayStart = getPickupDelayStartMs(order);
    if (delayStart) {
      const lateMin = getPickupDelayMinutes(delayStart);
      delayHtml = `
        <div class="pickup-delay" data-delay-start="${delayStart}" style="display:${lateMin > 0 ? "flex" : "none"}; align-items:center; gap:6px; margin-top:10px; padding:8px 10px; background:#FEF2F2; border:1px solid #FECACA; border-radius:8px; color:#DC2626; font-size:12px; font-weight:800;">
          <i data-lucide="alert-triangle" style="width:14px;height:14px;flex-shrink:0;"></i>
          <span class="pickup-delay-text">Retard livreur : ${lateMin} min</span>
        </div>`;
    }
    
    driverHtml = `
      <div style="background:#F0FDF4; border:1px solid #BBF7D0; padding:12px; border-radius:8px; margin-bottom:12px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="background:#22C55E; color:white; border-radius:50%; width:36px; height:36px; display:flex; justify-content:center; align-items:center; flex-shrink:0;"><i data-lucide="bike" style="width:18px;height:18px;"></i></div>
            <div>
              <p style="margin:0 0 2px 0; font-size:11px; color:#166534;">${order.status === "assigned" ? "السائق في الطريق" : "السائق استلم الطلب"}</p>
              <strong style="font-size:14px; color:#14532D;">${esc(order.driverName)}</strong>
            </div>
          </div>
          <div style="flex-shrink:0;">${callBtn}</div>
        </div>
                ${progressBarHtml}
        ${delayHtml}
      </div>`;
  }
  
  // ✅ العداد: يبقى ظاهراً (حتى لو أصبح سالباً أو تم تعيين سائق مبكراً) ويختفي فقط عند "جاهز"
  let timerHtml = "";
  if (mode === "preparing" && !isFoodMarkedReady && !isTerminal) {
    let endTimeMs = 0;
    let totalDurationSec = 0;
    
    if (order.preparationTime) totalDurationSec = Number(order.preparationTime) * 60;
    if (order.estimatedReadyAt) endTimeMs = toDate(order.estimatedReadyAt)?.getTime() || 0;
    if (!endTimeMs && order.confirmedAt && totalDurationSec > 0) {
      const confirmedMs = toDate(order.confirmedAt)?.getTime() || 0;
      if (confirmedMs) endTimeMs = confirmedMs + totalDurationSec * 1000;
    }
    
    if (endTimeMs > 0 && totalDurationSec > 0) {
      const remainingMs = endTimeMs - Date.now();
      const totalSeconds = Math.floor(Math.abs(remainingMs) / 1000);
      const timeString = `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
      timerHtml = `
        <div class="circular-timer-wrapper" data-end-time="${endTimeMs}" data-total-duration="${totalDurationSec}">
          <svg viewBox="0 0 100 100"><circle class="ring-bg" cx="50" cy="50" r="45"></circle><circle class="ring-progress" cx="50" cy="50" r="45" stroke-dasharray="282.7" stroke-dashoffset="0"></circle></svg>
          <div class="timer-text">${remainingMs > 0 ? timeString : `-${timeString}`}</div>
        </div>`;
    }
  }
  
  // ✅ الأزرار
  let actionsHtml = "";
  if (mode === "new" && order.confirmationStatus === "pending") {
    actionsHtml = `<div class="order-actions"><button class="outline-btn" onclick="openRejectModal('${order.id}')"><i data-lucide="x"></i> رفض</button><button class="primary-btn" onclick="openAcceptModal('${order.id}')"><i data-lucide="check"></i> قبول</button></div>`;
  } else if (mode === "preparing" && order.confirmationStatus === "confirmed") {
    const hasDriver = !!order.driverId;
    const canMarkReady = !isFoodMarkedReady && !isTerminal;
    actionsHtml = `
      <div class="order-actions" style="flex-wrap: wrap; gap: 8px;">
        <button class="outline-btn" onclick="openOrderDetails('${order.id}')"><i data-lucide="eye"></i> تفاصيل</button>
        ${hasDriver ? `<button class="outline-btn" style="color: var(--primary); border-color: var(--primary);" onclick="openDriverMap('${order.id}')"><i data-lucide="map-pin"></i> تتبع السائق</button>` : ""}
        ${canMarkReady ? `<button class="primary-btn" onclick="markOrderReady('${order.id}')"><i data-lucide="package-check"></i> جاهز</button>` : ""}
        ${hasDriver ? `<button class="outline-btn" onclick="alertDriverLate('${order.id}')"><i data-lucide="alert-triangle"></i></button>` : ""}
      </div>`;
  }
  
  return `
    <div class="order-card is-${badge.cls}">
      <div class="order-card-header">
        <div class="order-card-header-left"><div class="order-number"><i data-lucide="receipt" style="width:14px;height:14px;"></i>#${order.id.substring(0, 6).toUpperCase()}</div><div class="order-time">${createdAt ? formatTime(createdAt) : "—"}</div></div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;"><span class="order-status-badge ${badge.cls}">${badge.label}</span></div>
      </div>
      ${timerHtml}${driverHtml}
      <div class="customer-name-centered"><i data-lucide="user" style="width:16px;height:16px;color:var(--primary);"></i>${esc(order.customerName || "عميل")}</div>
      ${itemsHtml ? `<div class="order-items-preview">${itemsHtml}</div>` : ""}
      ${order.note ? `<div class="order-note"><strong>ملاحظة:</strong> ${esc(order.note)}</div>` : ""}
      <div class="order-footer"><div><span class="order-total-label">الإجمالي</span><div class="order-total">${formatMoney(amount)}</div></div></div>
      ${actionsHtml}
    </div>`;
}
/* ===================== PRODUCTS ===================== */
function setupProductSearch() {
  const input = $("productSearchInput");
  if (!input) return;
  input.addEventListener("input", (e) => {
    state.productSearch = e.target.value.toLowerCase().trim();
    renderProducts();
  });
}

function renderProducts() {
  const list = $("productsList");
  if (!list) return;

  let products = state.products;
  // لا تعرض حالة "لا توجد منتجات" قبل انتهاء التحميل
if (!state.productsLoaded) {
  list.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">
        <i data-lucide="loader-circle"></i>
      </div>
      <h3>جاري تحميل المنتجات...</h3>
      <p>يرجى الانتظار</p>
    </div>
  `;
  refreshIcons();
  return;
}

// عرض رسالة الخطأ إذا فشل تحميل المنتجات
if (state.productsLoadError) {
  list.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">
        <i data-lucide="alert-circle"></i>
      </div>
      <h3>تعذر تحميل المنتجات</h3>
      <p>تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة</p>
    </div>
  `;
  refreshIcons();
  return;
}
  if (state.productSearch) {
    products = products.filter((p) =>
      (p.name || "").toLowerCase().includes(state.productSearch)
    );
  }

  if (products.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i data-lucide="utensils"></i></div>
        <h3>لا توجد منتجات</h3>
        <p>${state.productSearch ? "لا توجد نتائج للبحث" : "سيتم تحميل منتجات مطعمك قريباً"}</p>
      </div>
    `;
    refreshIcons();
    return;
  }

  list.innerHTML = products.map((p) => {
    const isAvailable = p.available !== false;
    return `
      <div class="product-card ${isAvailable ? "" : "is-unavailable"}">
        <img class="product-image" src="${esc(p.image || "")}" alt="${esc(p.name || "")}" onerror="this.src='data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" fill="#E8EDF3"/></svg>')}'">
        <div class="product-info">
          <h4>${esc(p.name || "منتج")}</h4>
          <p>${esc(p.category || "عام")}</p>
          <span class="product-price">${formatMoney(p.price)}</span>
        </div>
        <label class="switch">
          <input type="checkbox" ${isAvailable ? "checked" : ""} onchange="toggleProductAvailable('${p.id}', this.checked)">
          <span class="switch-slider"></span>
        </label>
      </div>
    `;
  }).join("");
  refreshIcons();
}

window.toggleProductAvailable = async function (productId, available) {
  try {
    await updateDoc(doc(db, "restaurants", state.restaurantId, "menu", productId), {
      available: available,
      updatedAt: serverTimestamp()
    });
    showToast(available ? "تم تفعيل المنتج" : "تم تعطيل المنتج");
  } catch (err) {
    console.error("Toggle product error:", err);
    if (err.code === "permission-denied") {
      showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
    } else {
      showToast("تعذر تحديث المنتج", "error");
    }
    renderProducts(); // revert UI
  }
};

/* ===================== STATS ===================== */
function renderStats() {
  const todayOrders = state.orders.filter((o) => {
    const created = toDate(o.createdAt);
    return created && isTodayMorocco(created);
  });
  
  const completed = todayOrders.filter((o) => isDelivered(o.status)).length;
  const cancelled = todayOrders.filter((o) => isCancelled(o.status) || o.confirmationStatus === "rejected").length;
  
  // ✅ حساب الأرباح بشكل مرن ومضمون
  const revenue = todayOrders.filter((o) => isDelivered(o.status)).reduce((sum, o) => {
    let amount = 0;
    if (o.pricing) amount = Number(o.pricing.total ?? o.pricing.subtotal ?? 0);
    else amount = Number(o.total ?? o.totalAmount ?? o.subtotal ?? 0);
    return sum + (amount || 0);
  }, 0);
  
  setText("statTodayOrders", String(todayOrders.length));
  setText("statCompletedOrders", String(completed));
  setText("statCancelledOrders", String(cancelled));
  setText("statTodayRevenue", formatMoney(revenue));
  
  // ✅ تجميع المنتجات بالـ ID لمنع التكرار
  const productCounts = {};
  todayOrders.filter((o) => isDelivered(o.status)).forEach((o) => {
    (o.items || []).forEach((item) => {
      const key = item.id || item.name || "unknown";
      if (!productCounts[key]) productCounts[key] = { name: item.name || "منتج", count: 0 };
      productCounts[key].count += Number(item.quantity || 1);
    });
  });
  
  const sorted = Object.values(productCounts).sort((a, b) => b.count - a.count).slice(0, 5);
  const topList = $("topProductsList");
  if (topList) {
    if (sorted.length === 0) topList.innerHTML = `<div class="empty-state" style="padding:20px;"><p style="font-size:12px;color:var(--text-muted);">لا توجد بيانات بعد</p></div>`;
    else topList.innerHTML = sorted.map((item) => `<div class="top-product-row"><span>${esc(item.name)}</span><strong>${item.count}×</strong></div>`).join("");
  }
}
window.refreshStats = function () {
  renderStats();
  showToast("تم التحديث");
};

/* ===================== SETTINGS ===================== */
function renderSettings() {
  renderSauces();
  // لا تُعِد بناء الحقول أثناء تعديل المستخدم لها، وإلا تُمحى تغييراته عند أي تحديث للطلبات
  if (state.settingsDirty && $("view-settings")?.classList.contains("active")) return;
  
  // Default prep time
  const prepInput = $("defaultPrepTime");
  if (prepInput) {
    prepInput.value = state.restaurantData?.defaultPrepTime || 20;
  }
  
  // Work hours
  renderWorkHours();
}

["input", "change"].forEach((evt) => {
  document.addEventListener(evt, (e) => {
    if (e.target?.closest?.("#workHoursForm, #defaultPrepTime")) state.settingsDirty = true;
  });
});

function renderWorkHours() {
  const container = $("workHoursForm");
  if (!container) return;
  
  const days = [
    { key: "sat", label: "السبت" },
    { key: "sun", label: "الأحد" },
    { key: "mon", label: "الإثنين" },
    { key: "tue", label: "الثلاثاء" },
    { key: "wed", label: "الأربعاء" },
    { key: "thu", label: "الخميس" },
    { key: "fri", label: "الجمعة" }
  ];
  
  const todayKey = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date().getDay()];
  const wh = state.restaurantData?.workingHours || {};
  
  container.innerHTML = days.map(({ key, label }) => {
    const day = wh[key] || {};
    const isClosed = day.closed === true;
    const isToday = key === todayKey;
    return `
      <div class="st-day ${isClosed ? "is-closed" : ""} ${isToday ? "is-today" : ""}" data-day="${key}">
        <div class="st-day-name">
          <label class="switch">
            <input type="checkbox" data-day="${key}" data-field="enabled" ${isClosed ? "" : "checked"}>
            <span class="switch-slider"></span>
          </label>
          <b>${label}</b>
          ${isToday ? `<span class="st-today-tag">اليوم</span>` : ""}
        </div>
        <div class="st-time">
          <input type="time" data-day="${key}" data-field="open" value="${esc(day.open || "09:00")}">
          <span class="st-time-sep"></span>
          <input type="time" data-day="${key}" data-field="close" value="${esc(day.close || "23:00")}">
        </div>
        <span class="st-closed-badge">عطلة</span>
      </div>`;
  }).join("");
  
  container.querySelectorAll('input[data-field="enabled"]').forEach((inp) => {
    inp.addEventListener("change", () => {
      inp.closest(".st-day")?.classList.toggle("is-closed", !inp.checked);
    });
  });
  
  refreshIcons();
}

window.saveWorkHours = async function() {
  const container = $("workHoursForm");
  if (!container) return;
  
  const workingHours = {};
  ["sat", "sun", "mon", "tue", "wed", "thu", "fri"].forEach((key) => {
    const enabled = container.querySelector(`input[data-day="${key}"][data-field="enabled"]`)?.checked ?? true;
    if (!enabled) { workingHours[key] = { closed: true }; return; }
    workingHours[key] = {
      closed: false,
      open: container.querySelector(`input[data-day="${key}"][data-field="open"]`)?.value || "09:00",
      close: container.querySelector(`input[data-day="${key}"][data-field="close"]`)?.value || "23:00"
    };
  });
  
  try {
    await updateDoc(doc(db, "restaurants", state.restaurantId), {
      workingHours,
      updatedAt: serverTimestamp()
    });
    state.settingsDirty = false;
    showToast("تم حفظ ساعات العمل");
  } catch (err) {
    console.error("Save work hours error:", err);
    if (err.code === "permission-denied") {
      showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
    } else {
      showToast("تعذر الحفظ", "error");
    }
  }
};

window.copyHoursToAll = function() {
  const container = $("workHoursForm");
  if (!container) return;
  const rows = [...container.querySelectorAll(".st-day")];
  const source = rows.find((r) => r.querySelector('[data-field="enabled"]')?.checked);
  if (!source) return showToast("فعّل يوماً واحداً على الأقل", "warning");
  
  const open = source.querySelector('[data-field="open"]').value;
  const close = source.querySelector('[data-field="close"]').value;
  rows.forEach((r) => {
    r.querySelector('[data-field="open"]').value = open;
    r.querySelector('[data-field="close"]').value = close;
  });
  state.settingsDirty = true;
  showToast("تم تطبيق الساعات على كل الأيام. اضغط حفظ");
};

window.stepPrepTime = function(delta) {
  const input = $("defaultPrepTime");
  if (!input) return;
  const current = parseInt(input.value, 10) || 20;
  input.value = Math.min(120, Math.max(5, current + delta));
  state.settingsDirty = true;
};

window.saveDefaultPrepTime = async function () {
  const input = $("defaultPrepTime");
  if (!input) return;

  const value = parseInt(input.value, 10);
  if (!Number.isFinite(value) || value < 5 || value > 120) {
    showToast("أدخل قيمة صحيحة (5 - 120 دقيقة)", "error");
    return;
  }

  try {
    await updateDoc(doc(db, "restaurants", state.restaurantId), {
      defaultPrepTime: value,
      updatedAt: serverTimestamp()
    });
    showToast("تم حفظ وقت التحضير الافتراضي");
  } catch (err) {
    console.error("Save prep time error:", err);
    if (err.code === "permission-denied") {
      showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
    } else {
      showToast("تعذر الحفظ", "error");
    }
  }
};

/* ===================== ACCEPT MODAL ===================== */

function setupAcceptModal() {
  document.querySelectorAll(".prep-btn").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".prep-btn").forEach((b) => {
        b.classList.remove("active");
      });

      btn.classList.add("active");

      const input = $("prepTimeInput");
      if (input) input.value = btn.dataset.minutes;
    };
  });

  const prepInput = $("prepTimeInput");

  if (prepInput) {
    prepInput.oninput = (e) => {
      const val = e.target.value;

      document.querySelectorAll(".prep-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.minutes === val);
      });
    };
  }

  const confirmBtn = $("confirmAcceptBtn");

  if (confirmBtn) {
    confirmBtn.onclick = async () => {
      if (!state.pendingAcceptOrder || confirmBtn.disabled) return;

      const orderId = state.pendingAcceptOrder;
      const minutes = parseInt($("prepTimeInput")?.value || "20", 10);

      if (!Number.isFinite(minutes) || minutes < 5 || minutes > 120) {
        showToast("أدخل وقتاً بين 5 و 120 دقيقة", "error");
        return;
      }

      confirmBtn.disabled = true;

      try {
        const accepted = await acceptOrder(orderId, minutes);

        if (accepted) {
          closeModal("acceptModal");
          state.pendingAcceptOrder = null;
        }

      } catch (err) {
        // نترك النافذة مفتوحة عند فشل حقيقي حتى يستطيع المطعم إعادة المحاولة
        console.error("Confirm accept error:", err);

      } finally {
        confirmBtn.disabled = false;
      }
    };
  }
}


window.openAcceptModal = function (orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;

  state.pendingAcceptOrder = orderId;

  const defaultPrep = state.restaurantData?.defaultPrepTime || 20;
  const input = $("prepTimeInput");
  if (input) input.value = defaultPrep;

  document.querySelectorAll(".prep-btn").forEach((b) => {
    b.classList.toggle("active", parseInt(b.dataset.minutes, 10) === defaultPrep);
  });

  openModal("acceptModal");
};


// قبول/رفض الطلب عبر الخادم (يتحقق من المطعم والحالة والاشتراك ويسجّل من قبِل الطلب أو رفضه)
async function partnerConfirmViaWorker(payload) {
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/orders/partner-confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
    body: JSON.stringify(payload)
  });
  if (res.ok) return;
  const info = await res.json().catch(() => ({}));
  const map = { ALREADY_HANDLED: "ALREADY_HANDLED", NOT_YOUR_RESTAURANT: "NOT_YOURS", ORDER_NOT_FOUND: "ORDER_NOT_FOUND" };
  const e = new Error(map[info.code] || info.code || "REQUEST_FAILED");
  e.serverCode = info.code;
  throw e;
}

async function acceptOrder(orderId, prepMinutes) {
  const orderRef = doc(db, "orders", orderId);
  
  try {
    const now = new Date();
    const readyAt = new Date(now.getTime() + prepMinutes * 60000);
    
    await partnerConfirmViaWorker({ orderId, action: "accept", preparationTime: prepMinutes });
    
    // ✅ إيقاف الصوت فوراً بعد نجاح القبول
    stopAudioLoop();
    
    // تحديث الواجهة محلياً لسرعة الاستجابة
    state.orders = state.orders.map((order) =>
      order.id === orderId ?
      { ...order, confirmationStatus: "confirmed", status: "confirmed", preparationTime: prepMinutes, estimatedReadyAt: Timestamp.fromDate(readyAt) } :
      order
    );
    
    renderAll();
    showToast(`تم قبول الطلب. جاهز خلال ${prepMinutes} دقيقة.`);
    // 🔔 إرسال إشعار للزبون بأن المطعم قبل الطلب
try {
  const idToken = await auth.currentUser.getIdToken();
  await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/notify", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
    body: JSON.stringify({ type: "order_confirmed", orderId: orderId })
  });
} catch (err) {
  console.warn("فشل إرسال إشعار القبول للزبون:", err);
}
    return true;
    
  } catch (err) {
    console.error("Accept order error:", err);
    if (err.serverCode === "RESTAURANT_SUSPENDED") { showToast("مطعمك موقوف أو اشتراكه منتهٍ. تواصل مع الإدارة.", "error"); throw err; }
    if (err.message === "ALREADY_HANDLED") {
      try {
        const latestSnap = await getDoc(orderRef);
        if (latestSnap.exists()) {
          const latestOrder = { id: latestSnap.id, ...latestSnap.data() };
          state.orders = state.orders.map((order) => order.id === orderId ? latestOrder : order);
          renderAll();
          if (latestOrder.restaurantId === state.restaurantId && latestOrder.confirmationStatus === "confirmed") {
            stopAudioLoop(); // إيقاف الصوت إذا تم قبوله مسبقاً
            showToast("تم قبول هذا الطلب مسبقاً", "success");

            return true;
          }
        }
      } catch (refreshError) {}
      showToast("تم التعامل مع هذا الطلب مسبقاً", "warning");
      return false;
    }
    
    if (err.message === "NOT_YOURS") showToast("هذا الطلب لا يخص مطعمك", "error");
    else if (err.message === "ORDER_NOT_FOUND") showToast("الطلب لم يعد موجوداً", "error");
    else if (err.code === "permission-denied") showToast("ليس لديك صلاحية لقبول الطلب", "error");
    else showToast("تعذر قبول الطلب. تحقق من الاتصال وحاول مجدداً.", "error");
    
    throw err;
  }
}
/* ===================== REJECT MODAL ===================== */
function setupRejectModal() {
  $("confirmRejectBtn")?.addEventListener("click", async () => {
    if (!state.pendingRejectOrder) return;

    const reason = $("rejectReasonSelect")?.value;
    const notes = $("rejectNotesInput")?.value.trim() || "";

    if (!reason) {
      showToast("اختر سبب الرفض", "error");
      return;
    }

    const btn = $("confirmRejectBtn");
    btn.disabled = true;

    try {
      await rejectOrder(state.pendingRejectOrder, reason, notes);
      closeModal("rejectModal");
    } catch (err) {
      console.error("Reject error:", err);
    } finally {
      btn.disabled = false;
      state.pendingRejectOrder = null;
    }
  });
}

window.openRejectModal = function (orderId) {
  state.pendingRejectOrder = orderId;
  const select = $("rejectReasonSelect");
  const notes = $("rejectNotesInput");
  if (select) select.value = "";
  if (notes) notes.value = "";
  openModal("rejectModal");
};

async function rejectOrder(orderId, reason, notes) {
  const orderRef = doc(db, "orders", orderId);
  
  try {
    await partnerConfirmViaWorker({ orderId, action: "reject", reason, notes });
    
    // ✅ إيقاف الصوت فوراً بعد نجاح الرفض
    stopAudioLoop();
    showToast("تم رفض الطلب", "warning");
    
  } catch (err) {
    console.error("Reject order error:", err);
    if (err.message === "ALREADY_HANDLED") showToast("تم التعامل مع هذا الطلب مسبقاً", "warning");
    else if (err.code === "permission-denied") showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
    else showToast("تعذر رفض الطلب", "error");
    throw err;
  }
}

/* ===================== MARK READY ===================== */
window.markOrderReady = async function(orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;
  
  if (order.foodReadyAt || order.readyAt || order.status === "ready") {
    showToast("تم تحديد الطلب كجاهز مسبقاً", "warning");
    return;
  }
  
  try {
    const updateData = {
      foodReadyAt: serverTimestamp(),
      readyAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    
    // نغيّر الحالة إلى "ready" فقط إذا لا يوجد سائق ولا عرض مُرسل (حتى لا نُفسد assigned / searching_driver)
    if (!order.driverId && ["confirmed", "preparing"].includes(order.status)) {
      updateData.status = "ready";
    }
    
    await updateDoc(doc(db, "orders", orderId), updateData);
    showToast("تم تحديد الطلب كجاهز... 🏍️");
    
    if (!order.driverId) dispatchOrderToNearestDriver(orderId);
  } catch (err) {
    console.error("Mark ready error:", err);
    if (err.code === "permission-denied") {
      showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
    } else {
      showToast("تعذر تحديث الطلب", "error");
    }
  }
};


/* ===================== DRIVER LATE ALERT ===================== */
window.alertDriverLate = async function (orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;

  if (!order.driverId) {
    showToast("لم يتم تعيين سائق بعد", "warning");
    return;
  }

  try {
    await updateDoc(doc(db, "orders", orderId), {
      restaurantAlert: "driver_late",
      restaurantAlertAt: serverTimestamp(),
      restaurantAlertBy: state.user.uid,
      updatedAt: serverTimestamp()
    });
    showToast("تم إرسال تنبيه للفريق");
  } catch (err) {
    console.error("Alert error:", err);
    if (err.code === "permission-denied") {
      showToast("ليس لديك صلاحية", "error");
    } else {
      showToast("تعذر إرسال التنبيه", "error");
    }
  }
};

/* ===================== ORDER DETAILS MODAL ===================== */
window.openOrderDetails = function (orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;

  const items = (order.items || []).map((i) =>
    `<div class="order-details-item">
      <strong>${esc(i.quantity || 1)}× ${esc(i.name || "منتج")}</strong>
      <span>${formatMoney(i.price)}</span>
    </div>`
  ).join("") || "<p style='text-align:center;color:var(--muted);font-size:12px;'>لا توجد تفاصيل</p>";

  const content = `
    <div style="margin-bottom:16px;">
      <div class="detail-row"><span>رقم الطلب:</span><strong>#${order.id.substring(0,8).toUpperCase()}</strong></div>
      <div class="detail-row"><span>العميل:</span><strong>${esc(order.customerName || "عميل")}</strong></div>
      <div class="detail-row"><span>هاتف:</span><strong>${esc(order.customerPhone || "—")}</strong></div>
      <div class="detail-row"><span>العنوان:</span><strong>${esc(order.address || order.deliveryAddress || "—")}</strong></div>
      <div class="detail-row"><span>طريقة الدفع:</span><strong>${["cash", "cod", "نقدا", "نقداً"].includes(String(order.paymentMethod || order.payment?.method || "").toLowerCase()) ? "نقدي" : "مدفوع مسبقاً"}</strong></div>
      ${order.confirmedAt ? `<div class="detail-row"><span>وقت القبول:</span><strong>${formatTime(toDate(order.confirmedAt))}</strong></div>` : ""}
      ${order.preparationTime ? `<div class="detail-row"><span>وقت التحضير:</span><strong>${order.preparationTime} دقيقة</strong></div>` : ""}
      ${order.driverName ? `<div class="detail-row"><span>السائق:</span><strong>${esc(order.driverName)}</strong></div>` : ""}
    </div>

    <h4 style="font-size:13px;font-weight:800;margin-bottom:8px;">المنتجات</h4>
    <div class="order-details-list">${items}</div>

    ${order.note ? `<div class="order-note" style="margin-top:12px;"><strong>ملاحظة:</strong> ${esc(order.note)}</div>` : ""}

    <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
      <span style="font-size:13px;color:var(--text-secondary);">الإجمالي</span>
      <strong style="font-size:20px;font-family:var(--font-num);color:var(--primary);">${formatMoney(order.pricing?.total ?? order.total ?? order.totalAmount ?? order.subtotal ?? 0)}</strong>
    </div>
  `;

  setHTML("orderDetailsContent", content);
  openModal("orderDetailsModal");
};

/* ===================== MODAL HELPERS ===================== */
function openModal(id) {
  $(id)?.classList.remove("hidden");
  setTimeout(refreshIcons, 50);
}

window.closeModal = function (id) {
  $(id)?.classList.add("hidden");
};

// Close on overlay click
document.querySelectorAll(".modal-overlay").forEach((overlay) => {
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.classList.add("hidden");
  });
});

/* ===================== NAVIGATION ===================== */
const viewTitles = {
  "view-new-orders": "الطلبات الجديدة",
  "view-preparing": "قيد التحضير",
  "view-completed": "مكتملة وملغاة",
  "view-products": "المنتجات",
  "view-stats": "الإحصائيات",
  "view-settings": "الإعدادات"
};

function setupNavigation() {
  document.querySelectorAll(".nav-link[data-target], .bottom-nav .nav-item[data-target]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      const target = el.dataset.target;
      if (target) goToView(target);
    });
  });

  $("menuToggleBtn")?.addEventListener("click", openSideMenu);
  $("closeMenuBtn")?.addEventListener("click", closeSideMenu);
  $("sideMenuOverlay")?.addEventListener("click", closeSideMenu);
  $("notifBtn")?.addEventListener("click", () => {
    goToView("view-new-orders");
    showToast(`${state.orders.filter((o) => o.confirmationStatus === "pending").length} طلب جديد`);
  });

 
}

function goToView(viewId) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  $(viewId)?.classList.add("active");

  document.querySelectorAll(".nav-link").forEach((l) => {
    l.classList.toggle("active", l.dataset.target === viewId);
  });
  document.querySelectorAll(".bottom-nav .nav-item").forEach((l) => {
    l.classList.toggle("active", l.dataset.target === viewId);
  });

  closeSideMenu();
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (viewId === "view-stats") renderStats();
  if (viewId === "view-settings") { state.settingsDirty = false; renderSettings(); }
}

function openSideMenu() {
  $("sideMenu")?.classList.add("open");
  $("sideMenuOverlay")?.classList.remove("hidden");
}

function closeSideMenu() {
  $("sideMenu")?.classList.remove("open");
  $("sideMenuOverlay")?.classList.add("hidden");
}

/* ===================== INIT ===================== */
document.addEventListener("DOMContentLoaded", () => {
  setupLanguageSelector();
  refreshIcons();
});

/* ===================== TIMER ENGINE ===================== */
// يعمل هذا المؤقت في الخلفية لتحديث كل العدادات المعروضة في الشاشة
/* ===================== TIMER ENGINE (Updated: Negative Time) ===================== */
/* ===================== 🏍️ DISPATCHER SYSTEM (البحث عن سائق) ===================== */
let dispatcherInterval = null;

// دالة البحث عن سائق وإرسال العرض

// دالة الفحص الدوري (كل 30 ثانية)
// دالة إظهار التنبيه

// ✅ إلغاء آمن للطلب المتأخر عبر Transactions
window.autoCancelOverdueOrder = async function(orderId) {
  try {
    const orderRef = doc(db, "orders", orderId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists()) return;
      const o = snap.data();
      if (["delivered", "cancelled", "rejected"].includes(o.status)) return;
      
      tx.update(orderRef, {
        status: "cancelled",
        confirmationStatus: "rejected",
        rejectionReason: "auto_cancel_delay",
        rejectionNotes: "تم الإلغاء تلقائياً لتجاوز وقت التحضير 60 دقيقة",
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });
    showToast("تم إلغاء الطلب تلقائياً بسبب التأخير", "error");
  } catch (e) {
    console.error("Auto cancel error:", e);
  }
};

// ✅ نافذة الطوارئ
function showEmergencyModal(orderId) {
  let modal = $("emergencyNoDriverModal");
  if (!modal) {
    // إنشاء النافذة ديناميكياً لتجنب تعديل ملف HTML
    const html = `
      <div id="emergencyNoDriverModal" class="modal-overlay hidden">
        <div class="modal-card" style="border-top: 4px solid #ef4444;">
          <div class="modal-header">
            <h3 style="color: #ef4444;"><i data-lucide="alert-triangle"></i> تنبيه طارئ — لا يوجد سائق متاح</h3>
          </div>
          <div class="modal-body" style="text-align: center;">
            <div style="background:#fee2e2; color:#ef4444; width:64px; height:64px; border-radius:50%; display:flex; align-items:center; justify-content:center; margin: 0 auto 16px;">
              <i data-lucide="bell-ring" style="width:32px;height:32px;"></i>
            </div>
            <p style="color:var(--text-secondary); margin-bottom:20px; font-size:14px;">لم نتمكن من العثور على سائق متاح لهذا الطلب. يرجى التواصل مع فريق طوارئ DASH للحصول على المساعدة.</p>
            <a href="tel:${state.restaurantData?.emergencyPhone || state.restaurantData?.supportPhone || '0500000000'}" class="primary-btn" style="display:block; width:100%; text-decoration:none; background:#ef4444; color:#fff; padding:12px; border-radius:8px; font-weight:bold;">
              <i data-lucide="phone-call"></i> اتصل بطوارئ DASH
            </a>
          </div>
          <div class="modal-footer">
            <button type="button" class="outline-btn" onclick="document.getElementById('emergencyNoDriverModal').classList.add('hidden')">إغلاق</button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
    modal = $("emergencyNoDriverModal");
    refreshIcons();
  }
  if (modal && modal.classList.contains("hidden")) {
    modal.classList.remove("hidden");
    playBeep();
  }
}

// ✅ خريطة تتبع السائق الحية
// ✅ إغلاق الخريطة وإيقاف التحديث
// ✅ نقاط الخريطة: نفس طريقة قراءة الإحداثيات المستخدمة في صفحة تتبع الزبون
function isRealPoint(p) {
  return !!p && !(p.lat === 0 && p.lng === 0);
}

function getCustomerPoint(order) {
  const d = order?.delivery;
  const p = getLatLng({
    lat: d?.latitude ?? d?.lat ?? order?.latitude ?? order?.customerLat ?? order?.location?.lat ?? order?.location?.latitude,
    lng: d?.longitude ?? d?.lng ?? order?.longitude ?? order?.customerLng ?? order?.location?.lng ?? order?.location?.longitude
  });
  return isRealPoint(p) ? p : null;
}

function getRestaurantPoint() {
  const r = state.restaurantData || {};
  const p = getLatLng(r.location) || getLatLng({ lat: r.lat ?? r.latitude, lng: r.lng ?? r.longitude });
  return isRealPoint(p) ? p : null;
}

// ✅ إغلاق الخريطة وإيقاف التحديث
window.closeDriverMap = function () {
  $("liveMapModal")?.classList.add("hidden");
  if (window._mapInterval) { clearInterval(window._mapInterval); window._mapInterval = null; }
  if (window.BlinkTrackingMap) window.BlinkTrackingMap.destroy();
};

// ✅ خريطة تتبع السائق الحية (نفس خريطة الزبون: MapLibre + OpenFreeMap)
window.openDriverMap = function (orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order || !order.driverId) return showToast("لم يتم تعيين سائق بعد", "error");
  if (!window.maplibregl || !window.BlinkTrackingMap) {
    return showToast("تعذر تحميل الخريطة. تحقق من الإنترنت", "error");
  }

  let modal = $("liveMapModal");
  if (!modal) {
    const html = `
      <div id="liveMapModal" class="modal-overlay hidden">
        <div class="modal-card" style="width:95%; max-width:600px; height:80vh; display:flex; flex-direction:column;">
          <div class="modal-header">
            <h3><i data-lucide="map-pin"></i> تتبع السائق</h3>
            <button type="button" class="icon-btn" onclick="closeDriverMap()">
              <i data-lucide="x"></i>
            </button>
          </div>
          <div class="modal-body" style="flex:1; padding:0; position:relative;">
            <div id="liveMapContainer" style="width:100%; height:100%; min-height:320px; border-radius: 0 0 16px 16px;"></div>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML("beforeend", html);
    modal = $("liveMapModal");
    refreshIcons();
  }

  modal.classList.remove("hidden");

  // ننتظر انتهاء حركة فتح النافذة حتى تقيس الخريطة حجمها الصحيح
  setTimeout(() => {
    if (modal.classList.contains("hidden")) return;
    if (window._mapInterval) { clearInterval(window._mapInterval); window._mapInterval = null; }

    const readPoints = () => {
      const latest = state.orders.find((o) => o.id === orderId) || order;
      return {
        restaurant: getRestaurantPoint(),
        customer: getCustomerPoint(latest),
        driver: getLatLng(latest.driverLocation)
      };
    };

    const ok = window.BlinkTrackingMap.create("liveMapContainer", {
      ...readPoints(),
      getPadding: () => ({ top: 50, bottom: 50, left: 50, right: 50 })
    });

    if (!ok) {
      showToast("تعذر عرض الخريطة على هذا الجهاز", "error");
      return;
    }

    let warned = false;
    window._mapInterval = setInterval(() => {
      const pts = readPoints();
      if (!pts.driver && !warned) {
        warned = true;
        showToast("بانتظار موقع السائق...", "warning");
      }
      window.BlinkTrackingMap.update(pts);
    }, 2000);
  }, 320);
};

// دالة الفحص الدوري (كل 30 ثانية)

// ✅ هل العرض الحالي للسائق ما زال صالحاً؟
function isOfferLive(o) {
  if (!o || !o.offeredTo) return false;
  const exp = toDate(o.offerExpiresAt)?.getTime();
  if (!exp || exp <= Date.now()) return false;
  const rejected = Array.isArray(o.rejectedBy) ? o.rejectedBy : [];
  return !rejected.includes(o.offeredTo);
}

// ✅ البحث عن أقرب سائق وإرسال عرض له
async function dispatchOrderToNearestDriver(orderId) {
  if (!state.restaurantId) return;
  try {
    const orderRef = doc(db, "orders", orderId);
    const orderSnap = await getDoc(orderRef);
    if (!orderSnap.exists()) return;
    const orderData = orderSnap.data();

    if (orderData.confirmationStatus !== "confirmed") return;
    if (orderData.driverId || ["cancelled", "delivered", "rejected"].includes(orderData.status)) return;
    if (isOfferLive(orderData)) return;

    // ✅ إحداثيات المطعم (الصفر قيمة صحيحة)
    const rest = getLatLng(state.restaurantData?.location);
    if (!rest) {
      console.warn("Dispatch: restaurant location is missing or invalid");
      return;
    }

    const driversSnap = await getDocs(query(collection(db, "drivers"), where("status", "==", "online")));
    const now = Date.now();
    const rejectedBy = Array.isArray(orderData.rejectedBy) ? orderData.rejectedBy : [];
    const availableDrivers = [];

    driversSnap.forEach((docSnap) => {
      const driver = { id: docSnap.id, ...docSnap.data() };

      if (driver.currentOrderId || driver.adminStatus === "banned") return;

      if (driver.adminStatus === "suspended_temp") {
        const until = toDate(driver.suspendedUntil)?.getTime();
        if (!until || until > now) return;
      }

      const heartbeat = toDate(driver.lastHeartbeat)?.getTime();
      if (!heartbeat || now - heartbeat > 5 * 60 * 1000) return;

      if (rejectedBy.includes(driver.id)) return;

      // ✅ إحداثيات السائق
      const loc = getLatLng(driver.location);
      if (!loc) return;

      const distance = getDistanceFromLatLonInKm(rest.lat, rest.lng, loc.lat, loc.lng);
      if (distance <= 15) availableDrivers.push({ ...driver, distance });
    });

    if (availableDrivers.length === 0) return;
    availableDrivers.sort((a, b) => a.distance - b.distance);
    const nearestDriver = availableDrivers[0];

    await runTransaction(db, async (tx) => {
      const freshSnap = await tx.get(orderRef);
      if (!freshSnap.exists()) return;
      const fresh = freshSnap.data();
      if (fresh.driverId || ["cancelled", "delivered", "rejected"].includes(fresh.status) || isOfferLive(fresh)) return;

      tx.update(orderRef, {
            status: "searching_driver",
            offeredTo: nearestDriver.id,
            offeredAt: serverTimestamp(),
            offerExpiresAt: Timestamp.fromDate(new Date(Date.now() + 180 * 1000)),
        lastOfferResult: "pending",
        updatedAt: serverTimestamp()
      });
    });
    // 🔔 إرسال إشعار Push للسائق عبر الـ Worker
try {
  const idToken = await auth.currentUser.getIdToken();
  await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/notify", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
    body: JSON.stringify({ type: "order_offer", orderId: orderId })
  });
} catch (err) {
  console.warn("فشل إرسال إشعار السائق:", err);
}
  } catch (err) {
    console.error("Dispatch error:", err);
  }
}

// ✅ محرك الإرسال: يعمل كل 10 ثوانٍ
function startDispatcherEngine() {
  if (window.dispatcherInterval) clearInterval(window.dispatcherInterval);

  const FIVE_MIN = 5 * 60 * 1000;
  const TERMINAL = ["cancelled", "delivered", "rejected"];

  window.dispatcherInterval = setInterval(() => {
    if (!state.restaurantId || !state.orders || !state.orders.length) return;

    state.orders.forEach((order) => {
      // 1) تجاهل غير المؤكدة / التي لها سائق / المنتهية
      if (order.confirmationStatus !== "confirmed" || order.driverId || TERMINAL.includes(order.status)) {
        state.alertedOrders.delete(order.id);
        return;
      }

      const nowMs = Date.now();
      const estReadyMs = toDate(order.estimatedReadyAt)?.getTime() || null;
      const foodReady = !!order.foodReadyAt || !!order.readyAt || order.status === "ready";
      const searching = order.status === "searching_driver";

      // 2) إلغاء تلقائي بعد 60 دقيقة من التأخير
      if (
        estReadyMs &&
        nowMs - estReadyMs > 60 * 60 * 1000 &&
        ["confirmed", "preparing", "searching_driver", "ready"].includes(order.status)
      ) {
        window.autoCancelOverdueOrder?.(order.id);
        return;
      }

      // 3) حساب وقت بدء البحث (anchorTime)
      let anchorTime;
      if (estReadyMs) {
        const searchStartMs = estReadyMs - FIVE_MIN; // قبل الجاهزية بـ 5 دقائق
        if (nowMs < searchStartMs && !foodReady && !searching) return; // لم يحن الوقت بعد
        anchorTime = searchStartMs;

        // إذا ضغط المطعم "جاهز" مبكراً، نبدأ من لحظة الضغط
        const readyMs = toDate(order.foodReadyAt)?.getTime() || toDate(order.readyAt)?.getTime();
        if (foodReady && readyMs) anchorTime = Math.min(searchStartMs, readyMs);
      } else if (foodReady || searching) {
        anchorTime = toDate(order.readyAt)?.getTime() || toDate(order.updatedAt)?.getTime() || nowMs;
      } else {
        return;
      }

      // 4) مرّت 5 دقائق من بدء البحث دون سائق → تنبيه طارئ مرة واحدة (والبحث يستمر)
      if (nowMs - anchorTime > FIVE_MIN && !state.alertedOrders.has(order.id)) {
        state.alertedOrders.add(order.id);
        showEmergencyModal(order.id);
      }

      // 5) عرض صالح لسائق؟ ننتظر رده
      const offerRejected = !!order.offeredTo && (order.rejectedBy || []).includes(order.offeredTo);
      if (isOfferLive(order)) return;

      // 6) عرض منتهٍ أو مرفوض → نحرره ثم نبحث عن سائق آخر
      if (order.offeredTo && order.status === "searching_driver") {
        updateDoc(doc(db, "orders", order.id), {
          offeredTo: null,
          offerExpiresAt: null,
          lastOfferResult: offerRejected ? "rejected" : "expired",
          updatedAt: serverTimestamp()
        })
          .then(() => dispatchOrderToNearestDriver(order.id))
          .catch(console.error);
      } else {
        dispatchOrderToNearestDriver(order.id);
      }
    });
  }, 10000);
}
// تشغيل المحرك عند فتح التطبيق
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(startDispatcherEngine, 5000); // ننتظر 5 ثواني حتى يتم تحميل البيانات
});
/* ===================== TIMER ENGINE ===================== */
function updateTimers() {
  // 1) العدادات الدائرية
  document.querySelectorAll(".circular-timer-wrapper").forEach((wrapper) => {
    const endTime = parseInt(wrapper.getAttribute("data-end-time"), 10);
    const totalDuration = parseInt(wrapper.getAttribute("data-total-duration"), 10);
    if (!Number.isFinite(endTime) || !Number.isFinite(totalDuration) || totalDuration <= 0) return;
    
    const remainingMs = endTime - Date.now();
    
    const textEl = wrapper.querySelector(".timer-text");
    const circleEl = wrapper.querySelector(".ring-progress");
    if (!textEl || !circleEl) return;
    
    const totalSeconds = Math.floor(Math.abs(remainingMs) / 1000);
    const timeString = `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
    
    if (remainingMs > 0) {
      textEl.textContent = timeString;
      const elapsedSec = totalDuration - Math.floor(remainingMs / 1000);
      const progress = Math.max(0, Math.min(1, elapsedSec / totalDuration));
      circleEl.style.strokeDashoffset = 282.7 * progress;
      
      const percentLeft = 1 - progress;
      let color = "#10b981";
      if (percentLeft < 0.15) color = "#ef4444";
      else if (percentLeft < 0.4) color = "#f59e0b";
      circleEl.style.stroke = color;
    } else {
      // ✅ الوقت السالب: يبقى العداد ظاهراً بالأحمر
      textEl.textContent = `-${timeString}`;
      circleEl.style.stroke = "#ef4444";
      circleEl.style.strokeDashoffset = 0;
    }
  });
  
  // 2) شريط مسافة السائق (الخط الأخضر)
  state.orders.forEach((order) => {
    if (order.status !== "assigned") return;
    
    const container = document.getElementById(`driver-progress-container-${order.id}`);
    if (!container) return;
    
    const textEl = container.querySelector(".driver-distance-text");
    const barEl = container.querySelector(".driver-progress-bar");
    const prog = getDriverProgress(order);
    
    if (!prog) {
      if (textEl) textEl.textContent = "بانتظار موقع السائق...";
      return;
    }
    
       if (textEl) textEl.textContent = `${prog.dist.toFixed(1)} كم`;
    if (barEl) barEl.style.width = `${prog.pct}%`;
    });
    
    // 3) مؤشر تأخر السائق عن الاستلام (يُحسب من Timestamps المحفوظة، وليس من عدّاد محلي)
    document.querySelectorAll(".pickup-delay").forEach((el) => {
      const start = parseInt(el.getAttribute("data-delay-start"), 10);
      if (!Number.isFinite(start)) return;
      
      const late = getPickupDelayMinutes(start);
      el.style.display = late > 0 ? "flex" : "none";
      
      const text = el.querySelector(".pickup-delay-text");
      if (text && late > 0) text.textContent = `Retard livreur : ${late} min`;
    });
    }
    // ✅ تشغيل المؤقت تلقائياً كل ثانية
    setInterval(updateTimers, 1000);
    /* ═══════════════════════════════════════════════════════
   🏍️ RESTAURANT-REQUESTED DRIVERS (طلب سائق من المطعم)
   ملاحظة: الدوال findNearestDrivers / addOffersToBatch / processDriverRequest
   مكتوبة بحيث تُنقل لاحقاً كما هي إلى Cloud Functions.
═══════════════════════════════════════════════════════ */
const REQ_MAX_DRIVERS = 5;                    // الحد الأقصى (سياسة النظام) - يطابق أزرار النافذة
const REQ_OFFER_TTL_MS = 90 * 1000;           // مهلة قبول السائق
const REQ_MAX_RADIUS_KM = 15;                 // نفس نطاق نظام الطلبات الحالي
const REQ_MAX_DATA_AGE_MS = 5 * 60 * 1000;    // أقصى عمر لـ heartbeat و GPS
const REQ_SEARCH_WINDOW_MS = 10 * 60 * 1000;  // مدة إعادة البحث عن بدلاء
const REQ_ACTIVE = ["pending", "offered", "partially_accepted", "accepted"];
const REQ_STATUS_LABELS = {
  pending: "بانتظار البحث", offered: "تم إرسال الطلب", partially_accepted: "قبول جزئي",
  accepted: "اكتمل العدد", cancelled: "ملغى", completed: "منتهية"
};
const requestLastSearch = new Map();
let reqSelectedCount = 1;

// ---------- أدوات ----------
function normalizeMoroccoPhone(raw) {
  let p = String(raw || "").replace(/\D/g, "");
  if (p.startsWith("00212")) p = p.slice(5);
  else if (p.startsWith("212")) p = p.slice(3);
  if (p.startsWith("0")) p = p.slice(1);
  return /^[5-8]\d{8}$/.test(p) ? "+212" + p : null;
}

function getRestaurantAddress() {
  const r = state.restaurantData || {};
  return r.address || r.street || r.city || r.location?.address || "";
}

// ---------- البحث عن أقرب السائقين ----------
async function findNearestDrivers(excludeIds, count) {
  const rest = getRestaurantPoint();
  if (!rest) throw new Error("NO_RESTAURANT_LOCATION");

  const snap = await getDocs(query(collection(db, "drivers"), where("status", "==", "online")));
  const now = Date.now();
  const list = [];

  snap.forEach((s) => {
    const d = { id: s.id, ...s.data() };
    if (excludeIds.has(d.id)) return;
    if (d.currentOrderId || d.currentRequestId) return;           // مشغول
    if (d.adminStatus === "banned") return;
    if (d.adminStatus === "suspended_temp") {
      const until = toDate(d.suspendedUntil)?.getTime();
      if (!until || until > now) return;
    }
    const hb = toDate(d.lastHeartbeat)?.getTime();
    if (!hb || now - hb > REQ_MAX_DATA_AGE_MS) return;            // غير متصل فعلياً
    const locAt = toDate(d.locationUpdatedAt)?.getTime();
    if (!locAt || now - locAt > REQ_MAX_DATA_AGE_MS) return;      // موقع قديم
    const loc = getLatLng(d.location);
    if (!isRealPoint(loc)) return;                                // موقع غير صالح

    const distance = getDistanceFromLatLonInKm(rest.lat, rest.lng, loc.lat, loc.lng);
    if (distance <= REQ_MAX_RADIUS_KM) list.push({ ...d, distance });
  });

  list.sort((a, b) => a.distance - b.distance);
  return list.slice(0, count);
}

// ---------- كتابة العروض في batch ----------
function addOffersToBatch(batch, requestId, req, drivers) {
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + REQ_OFFER_TTL_MS));
  drivers.forEach((d) => {
    batch.set(doc(db, "driver_request_offers", `${requestId}_${d.id}`), {
      requestId,
      driverId: d.id,
      driverName: d.name || "سائق",
      driverPhone: d.phone || "",
      restaurantId: req.restaurantId,
      restaurantName: req.restaurantName,
      restaurantPhone: req.restaurantPhone,
      restaurantLocation: req.restaurantLocation,
      restaurantAddress: req.restaurantAddress || "",
      customerPhone: req.customerPhone,
      source: "restaurant_phone",
      type: "restaurant_requested_driver",
      distanceKm: Number(d.distance.toFixed(2)),
      status: "offered",
      offeredAt: serverTimestamp(),
      expiresAt,
      updatedAt: serverTimestamp()
    });
  });
}

// ---------- إنشاء الطلب ----------
async function createDriverRequest(customerPhone, count) {
  const rest = getRestaurantPoint();
  if (!rest) throw new Error("NO_RESTAURANT_LOCATION");
  const r = state.restaurantData || {};

  const drivers = await findNearestDrivers(new Set(), count);
  const reqRef = doc(collection(db, "driver_requests"));
  const req = {
    source: "restaurant_phone",
    restaurantId: state.restaurantId,
    restaurantName: r.name || "المطعم",
    restaurantPhone: r.phone || "",
    restaurantLocation: { lat: rest.lat, lng: rest.lng },
    restaurantAddress: getRestaurantAddress(),
    customerPhone,
    requestedCount: count,
    acceptedCount: 0,
    acceptedDriverIds: [],
    status: drivers.length ? "offered" : "pending",
    createdByUid: state.user.uid,
    createdAt: serverTimestamp(),
    lastSearchAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  const batch = writeBatch(db);
  batch.set(reqRef, req);
  addOffersToBatch(batch, reqRef.id, req, drivers);
  await batch.commit();
  return { id: reqRef.id, found: drivers.length };
}

// ---------- النافذة ----------
window.selectRequestCount = function (n) {
  reqSelectedCount = Math.min(REQ_MAX_DRIVERS, Math.max(1, Number(n) || 1));
  document.querySelectorAll(".req-count-btn").forEach((b) =>
    b.classList.toggle("active", Number(b.dataset.count) === reqSelectedCount));
};

window.openRequestDriverModal = function () {
  if (!getRestaurantPoint()) {
    return showToast("موقع المطعم غير مسجل. تواصل مع فريق DASH", "error");
  }
  const r = state.restaurantData || {};
  const phoneInput = $("reqCustomerPhone");
  if (phoneInput) phoneInput.value = "";
  setText("reqPhoneError", "");
  selectRequestCount(1);
  setText("reqRestName", r.name || "—");
  setText("reqRestPhone", r.phone || "—");
  setText("reqRestAddress", getRestaurantAddress() || "الموقع محفوظ ✓");
  openModal("requestDriverModal");
};

window.submitDriverRequest = async function () {
  const btn = $("submitDriverRequestBtn");
  if (!btn || btn.disabled) return;

  const phone = normalizeMoroccoPhone($("reqCustomerPhone")?.value);
  if (!phone) { setText("reqPhoneError", "أدخل رقماً مغربياً صحيحاً (مثال: 0612345678)"); return; }
  setText("reqPhoneError", "");

  if (state.driverRequests.some((r) => REQ_ACTIVE.includes(r.status) && r.customerPhone === phone)) {
    return showToast("يوجد طلب سائق نشط لهذا الرقم", "warning");
  }

  btn.disabled = true;
  try {
    const res = await createDriverRequest(phone, reqSelectedCount);
    closeModal("requestDriverModal");
    if (res.found === 0) showToast("لا يوجد سائق متاح الآن. سنواصل البحث...", "warning");
    else if (res.found < reqSelectedCount) showToast(`تم العثور على ${res.found} من أصل ${reqSelectedCount} سائقين`, "warning");
    else showToast("تم إرسال الطلب للسائقين الأقرب");
  } catch (err) {
    console.error("Create driver request error:", err);
    if (err.message === "NO_RESTAURANT_LOCATION") showToast("موقع المطعم غير مسجل", "error");
    else if (err.code === "permission-denied") showToast("ليس لديك صلاحية. يجب تحديث Firestore Rules.", "error");
    else showToast("تعذر إرسال الطلب", "error");
  } finally {
    btn.disabled = false;
  }
};

// ---------- المستمعات + المراقب ----------
function setupDriverRequestListeners() {
  const rid = state.restaurantId;
  if (!rid) return;

  const u1 = onSnapshot(
    query(collection(db, "driver_requests"), where("restaurantId", "==", rid)),
    (snap) => {
      state.driverRequests = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (toDate(b.createdAt)?.getTime() || Date.now()) - (toDate(a.createdAt)?.getTime() || Date.now()));
      renderDriverRequests();
    },
    (err) => console.error("driver_requests listener:", err)
  );
  const u2 = onSnapshot(
    query(collection(db, "driver_request_offers"), where("restaurantId", "==", rid)),
    (snap) => {
      state.requestOffers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderDriverRequests();
    },
    (err) => console.error("driver_request_offers listener:", err)
  );
  state.unsubscribers.push(u1, u2);

  if (window.requestMonitorInterval) clearInterval(window.requestMonitorInterval);
  window.requestMonitorInterval = setInterval(monitorDriverRequests, 10000);
}

async function monitorDriverRequests() {
  if (!state.restaurantId) return;
  for (const req of state.driverRequests) {
    if (!REQ_ACTIVE.includes(req.status)) continue;
    if (state.requestDispatching.has(req.id)) continue;
    state.requestDispatching.add(req.id);
    try { await processDriverRequest(req); }
    catch (e) { console.warn("processDriverRequest:", e); }
    finally { state.requestDispatching.delete(req.id); }
  }
}

async function processDriverRequest(req) {
  const now = Date.now();
  const offers = state.requestOffers.filter((o) => o.requestId === req.id);

  // 1) إنهاء العروض التي انتهت مهلتها
  const expiredIds = new Set();
  const expBatch = writeBatch(db);
  offers.forEach((o) => {
    if (o.status === "offered" && (toDate(o.expiresAt)?.getTime() || 0) < now - 3000) {
      expiredIds.add(o.id);
      expBatch.update(doc(db, "driver_request_offers", o.id), { status: "expired", updatedAt: serverTimestamp() });
    }
  });
  if (expiredIds.size) await expBatch.commit();

  // 2) اكتمال العدد: نراقب إنهاء المهمة فقط
   // 2) انتهاء المهمة (كل السائقين أنهوا مهامهم) → completed
  if (isRequestFinished(req, offers)) {
    await finalizeRequest(req);
    return;
  }
  if (req.status === "accepted") return; // اكتمل العدد: لا بحث عن بدلاء

  // 3) البحث عن بدلاء (خلال نافذة البحث فقط)
  const createdMs = toDate(req.createdAt)?.getTime() || now;
  if (now - createdMs > REQ_SEARCH_WINDOW_MS) return;
  if (!expiredIds.size && now - (requestLastSearch.get(req.id) || 0) < 15000) return;
  requestLastSearch.set(req.id, now);

  const live = offers.filter((o) =>
    o.status === "offered" && !expiredIds.has(o.id) && (toDate(o.expiresAt)?.getTime() || 0) >= now - 3000).length;
  const need = Number(req.requestedCount) - Number(req.acceptedCount || 0) - live;
  if (need <= 0) return;

  const drivers = await findNearestDrivers(new Set(offers.map((o) => o.driverId)), need);
  if (!drivers.length) return;

  const b = writeBatch(db);
  addOffersToBatch(b, req.id, req, drivers);
  if (req.status === "pending") {
    b.update(doc(db, "driver_requests", req.id), { status: "offered", lastSearchAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  await b.commit();
}

// ---------- الإلغاء ----------
function openConfirm(title, msg, cb) {
  setText("confirmTitle", title);
  setText("confirmMsg", msg);
  const btn = $("confirmActionBtn");
  if (!btn) return;
  btn.onclick = async () => {
    btn.disabled = true;
    try { await cb(); } finally { btn.disabled = false; closeModal("confirmModal"); }
  };
  openModal("confirmModal");
}

window.cancelDriverRequest = function (requestId) {
  openConfirm("إلغاء الطلب", "سيتم إلغاء طلب السائقين وإشعار جميع السائقين المرتبطين به. متابعة؟", async () => {
    try {
      const req = state.driverRequests.find((r) => r.id === requestId);
      if (!req || !REQ_ACTIVE.includes(req.status)) return;

      const offersSnap = await getDocs(query(
        collection(db, "driver_request_offers"),
        where("requestId", "==", requestId),
        where("restaurantId", "==", state.restaurantId)
      ));

      const batch = writeBatch(db);
      batch.update(doc(db, "driver_requests", requestId), {
        status: "cancelled", cancelledAt: serverTimestamp(), cancelledBy: state.user.uid,
        cancelReason: "restaurant_cancelled", updatedAt: serverTimestamp()
      });
      offersSnap.forEach((s) => {
        const st = s.data().status;
        if (st === "offered" || st === "accepted") {
          batch.update(s.ref, { status: "cancelled", cancelledAt: serverTimestamp(), updatedAt: serverTimestamp() });
        }
      });
      await batch.commit();
      showToast("تم إلغاء الطلب", "warning");
    } catch (err) {
      console.error("Cancel driver request error:", err);
      showToast("تعذر إلغاء الطلب", "error");
    }
  });
};

// ---------- العرض ---------

// ---------- العرض ----------
const finalizeTried = new Map();

function offersOfRequest(r) {
  return state.requestOffers.filter((o) => o.requestId === r.id);
}

// هل انتهت المهمة فعلاً؟ (كل من قبل أنهى مهمته ولا أحد ما زال في الطريق)
function isRequestFinished(r, offers) {
  if (!REQ_ACTIVE.includes(r.status)) return false;
  const completed = offers.filter((o) => o.status === "completed").length;
  if (!completed) return false;
  if (offers.some((o) => o.status === "accepted")) return false;
  if (completed >= Number(r.requestedCount || 1)) return true;
  // العدد لم يكتمل: تنتهي فقط بعد انتهاء نافذة البحث وعدم وجود عروض حية
  const createdMs = toDate(r.createdAt)?.getTime() || Date.now();
  const searchOver = Date.now() - createdMs > REQ_SEARCH_WINDOW_MS;
  const live = offers.some((o) => o.status === "offered" && (toDate(o.expiresAt)?.getTime() || 0) > Date.now());
  return searchOver && !live;
}

function isActiveRequest(r) {
  return REQ_ACTIVE.includes(r.status) && !isRequestFinished(r, offersOfRequest(r));
}

// يحفظ حالة completed مرة واحدة فقط (معاملة آمنة)، ووقت الانتهاء = آخر وقت أنهى فيه سائق مهمته
async function finalizeRequest(req) {
  if (Date.now() - (finalizeTried.get(req.id) || 0) < 30000) return;
  finalizeTried.set(req.id, Date.now());
  const offers = offersOfRequest(req);
  const lastMs = Math.max(0, ...offers.map((o) => toDate(o.completedAt)?.getTime() || 0));
  const completedAt = lastMs ? Timestamp.fromMillis(lastMs) : serverTimestamp();
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, "driver_requests", req.id);
      const snap = await tx.get(ref);
      if (!snap.exists() || !REQ_ACTIVE.includes(snap.data().status)) return;
      tx.update(ref, { status: "completed", completedAt, updatedAt: serverTimestamp() });
    });
  } catch (e) { console.warn("finalizeRequest:", e.code || e.message); }
}

function finalizeFinishedRequests() {
  state.driverRequests.forEach((r) => {
    if (isRequestFinished(r, offersOfRequest(r))) finalizeRequest(r);
  });
}

function renderDriverRequests() {
  finalizeFinishedRequests();
  const box = $("driverRequestsList");
  if (box) {
    const active = state.driverRequests.filter(isActiveRequest);
    box.innerHTML = active.length ?
      `<div class="section-heading"><h2>طلبات السائقين</h2><span class="count-pill">${active.length}</span></div>` +
      active.map(renderDriverRequestCard).join("") :
      "";
  }
  renderDriverRequestHistory();
  refreshIcons();
}

// ---------- الطلبات النشطة ----------
function renderDriverRequestCard(r) {
  const offers = offersOfRequest(r);
  const working = offers.filter((o) => ["accepted", "completed"].includes(o.status));
  const sent = offers.length;
  const rejected = offers.filter((o) => o.status === "rejected").length;
  const noReply = offers.filter((o) => o.status === "expired").length;
  const need = Number(r.requestedCount || 1);
  const got = Number(r.acceptedCount || 0);
  const createdMs = toDate(r.createdAt)?.getTime() || Date.now();
  const searchOver = Date.now() - createdMs > REQ_SEARCH_WINDOW_MS;
  
  let msg;
  if (got >= need) msg = `<i data-lucide="check-circle-2" style="width:16px;height:16px;vertical-align:middle;color:#059669;"></i> اكتمل العدد المطلوب`;
  else if (!sent) msg = searchOver ? "لم يتم العثور على أي سائق متاح" : "جاري البحث عن سائقين...";
  else if (searchOver) msg = `<i data-lucide="alert-triangle" style="width:16px;height:16px;vertical-align:middle;color:#D97706;"></i> لم يكتمل العدد: قبل ${got} من ${need} (تم العثور على ${sent})`;
  else msg = `بانتظار السائقين: قبل ${got} من ${need}`;
  
  const cell = (label, val, color = "var(--text)") =>
    `<div style="flex:1;text-align:center;background:var(--surface-2,#F9FAFB);border-radius:10px;padding:8px 4px;">
       <div style="font-size:10px;color:var(--text-secondary);">${label}</div>
       <strong style="font-size:16px;color:${color};">${val}</strong></div>`;
  
  const driversHtml = working.map((o) => {
    const live = o.status === "accepted";
    const ph = String(o.driverPhone || "").replace(/[^\d+]/g, "");
    const acceptedMs = toDate(o.acceptedAt)?.getTime() || null;
    const arrivedMs = toDate(o.arrivedAt)?.getTime() || null;
    
    let stateHtml = "";
    if (live && arrivedMs) {
      stateHtml = `<div style="display:flex;align-items:center;gap:6px;margin-top:6px;padding:6px 10px;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:8px;color:#047857;font-size:12px;font-weight:700;">
        <i data-lucide="check-circle-2" style="width:14px;height:14px;flex-shrink:0;"></i><span>وصل إلى المطعم ${formatTime(new Date(arrivedMs))}</span></div>`;
    } else if (live && acceptedMs) {
      const late = getPickupDelayMinutes(acceptedMs); // نفس دالة تأخر الطلبات العادية (مهلة 5 دقائق)
      stateHtml = `<div class="req-delay" data-delay-start="${acceptedMs}" style="display:${late > 0 ? "flex" : "none"};align-items:center;gap:6px;margin-top:6px;padding:8px 10px;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;color:#DC2626;font-size:12px;font-weight:800;">
        <i data-lucide="alert-triangle" style="width:14px;height:14px;flex-shrink:0;"></i>
        <span class="req-delay-text">تأخر السائق ${late} min</span></div>`;
    }
    
    return `<div style="margin-top:6px;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:10px;">
        <span style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px;"><span style="width:30px;height:30px;border-radius:50%;background:#fff;border:1.5px solid #059669;color:#059669;display:flex;align-items:center;justify-content:center;flex-shrink:0;"><i data-lucide="bike" style="width:16px;height:16px;"></i></span>${esc(o.driverName)}${o.status === "completed" ? ` <i data-lucide="check" style="width:14px;height:14px;vertical-align:middle;"></i>` : ""}</span>
        ${live && ph ? `<a href="tel:${esc(ph)}" style="color:#16A34A;"><i data-lucide="phone" style="width:16px;height:16px;"></i></a>` : ""}
      </div>
      ${stateHtml}
    </div>`;
  }).join("");
  
  const anyLive = working.some((o) => o.status === "accepted");
  
  return `
  <div class="order-card" style="margin-bottom:12px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong style="font-size:14px;"><i data-lucide="phone-call" style="width:14px;height:14px;vertical-align:middle;"></i> <span dir="ltr">${esc(r.customerPhone)}</span></strong>
      <span class="order-status-badge ${r.status === "accepted" ? "completed" : "preparing"}">${esc(REQ_STATUS_LABELS[r.status] || r.status)}</span>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:8px;">
      ${cell("مطلوب", need)}${cell("أُرسل", sent)}${cell("قبل", got, "#059669")}${cell("رفض", rejected, "#DC2626")}${cell("لم يرد", noReply, "#B45309")}
    </div>
    <p style="margin:0 0 4px;font-size:13px;font-weight:700;">${msg}</p>
    ${driversHtml}
    <div class="order-actions" style="margin-top:10px;gap:8px;flex-wrap:wrap;">
      ${anyLive ? `<button class="outline-btn" onclick="openRequestDriversMap('${r.id}')"><i data-lucide="map-pin"></i> السائقون على الخريطة</button>` : ""}
      <button class="danger-btn" onclick="cancelDriverRequest('${r.id}')"><i data-lucide="x"></i> إلغاء الطلب</button>
    </div>
  </div>`;
}

// ---------- سجل المهام المنتهية (مكتملة / ملغاة) داخل صفحة «مكتملة وملغاة» ----------
function renderDriverRequestHistory() {
  const host = $("completedOrdersList");
  if (!host) return;
  let box = $("completedDriverRequestsList");
  if (!box) {
    box = document.createElement("div");
    box.id = "completedDriverRequestsList";
    host.insertAdjacentElement("afterend", box);
  }
  const filter = document.querySelector("#view-completed .filter-chip.active")?.dataset.filter || "all";
  const done = state.driverRequests.filter((r) => !isActiveRequest(r));
  let list = done;
  if (filter === "delivered") list = done.filter((r) => r.status !== "cancelled");
  else if (filter === "cancelled") list = done.filter((r) => r.status === "cancelled");
  else if (filter === "rejected") list = [];
  
  if (!list.length) { box.innerHTML = ""; return; }
  box.innerHTML =
    `<div class="section-heading" style="margin-top:20px;"><h2>مهام طلب السائق</h2><span class="count-pill">${list.length}</span></div>` +
    list.slice(0, 30).map(renderDriverRequestHistoryCard).join("");
  refreshIcons();
}

function renderDriverRequestHistoryCard(r) {
  const offers = offersOfRequest(r);
  const cancelled = r.status === "cancelled";
  const drivers = offers.filter((o) => o.acceptedAt);
  const t = (v) => { const d = toDate(v); return d ? formatTime(d) : "—"; };
  const endValue = cancelled ? r.cancelledAt : (r.completedAt || offers.find((o) => o.completedAt)?.completedAt);
  
  const rows = drivers.map((o) => {
    const acc = toDate(o.acceptedAt)?.getTime();
    const arr = toDate(o.arrivedAt)?.getTime();
    const lateMin = acc && arr ? Math.floor((arr - acc - PICKUP_GRACE_MS) / 60000) : 0;
    return `<div style="padding:8px 10px;background:var(--surface-2,#F9FAFB);border:1px solid var(--border,#E5E7EB);border-radius:10px;margin-top:6px;font-size:12px;">
      <div style="display:flex;align-items:center;gap:6px;font-weight:800;font-size:13px;margin-bottom:4px;"><i data-lucide="bike" style="width:15px;height:15px;color:#059669;"></i>${esc(o.driverName)}</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--text-secondary);">
        <span>قبل: <strong>${t(o.acceptedAt)}</strong></span>
        <span>وصل: <strong>${t(o.arrivedAt)}</strong></span>
        <span>أنهى: <strong>${t(o.completedAt)}</strong></span>
        ${lateMin > 0 ? `<span style="color:#DC2626;font-weight:700;">تأخر ${lateMin} min</span>` : ""}
      </div></div>`;
  }).join("");
  
  return `
  <div class="order-card" style="margin-bottom:12px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong style="font-size:14px;"><i data-lucide="phone-call" style="width:14px;height:14px;vertical-align:middle;"></i> <span dir="ltr">${esc(r.customerPhone)}</span></strong>
      <span class="order-status-badge ${cancelled ? "cancelled" : "completed"}">${cancelled ? "ملغى" : "منتهية"}</span>
    </div>
    <div style="font-size:12px;color:var(--text-secondary);">
      <span>${esc(r.restaurantName || "")}</span> ·
      <span>أُرسل: <strong>${formatDateTime(r.createdAt)}</strong></span> ·
      <span>${cancelled ? "ألغي" : "انتهى"}: <strong>${formatDateTime(endValue)}</strong></span>
    </div>
    <div style="font-size:12px;margin-top:4px;">المطلوب ${Number(r.requestedCount || 1)} · قبل ${drivers.length}</div>
    ${rows}
  </div>`;
}

// ---------- تحديث عدّاد التأخر مباشرة (بدون إعادة رسم) ----------
function updateRequestDelays() {
  document.querySelectorAll(".req-delay").forEach((el) => {
    const start = parseInt(el.getAttribute("data-delay-start"), 10);
    if (!Number.isFinite(start)) return;
    const late = getPickupDelayMinutes(start);
    el.style.display = late > 0 ? "flex" : "none";
    const text = el.querySelector(".req-delay-text");
    if (text && late > 0) text.textContent = `تأخر السائق ${late} min`;
  });
}
setInterval(updateRequestDelays, 5000);

// إعادة رسم سجل المهام عند الضغط على أزرار التصفية (الكل / مكتملة / ملغاة / مرفوضة)
document.addEventListener("click", (e) => {
  if (e.target.closest("#view-completed .filter-chip")) renderDriverRequestHistory();
});

// ---------- خريطة السائقين المقبولين ----------
let reqMap = null, reqMapMarkers = {}, reqMapTimer = null;

function makeMapPin(icon, kind) {
  const el = document.createElement("div");
  el.className = `map-pin ${kind}`;
  el.innerHTML = `<i data-lucide="${icon}"></i>`;
  return el;
}

window.closeRequestMap = function () {
  $("requestMapModal")?.classList.add("hidden");
  if (reqMapTimer) { clearInterval(reqMapTimer); reqMapTimer = null; }
  if (reqMap) { try { reqMap.remove(); } catch (_) {} reqMap = null; }
  reqMapMarkers = {};
};

window.openRequestDriversMap = function (requestId) {
  if (!window.maplibregl) return showToast("تعذر تحميل الخريطة", "error");
  const rest = getRestaurantPoint();
  if (!rest) return showToast("موقع المطعم غير مسجل", "error");

  if (!$("requestMapModal")) {
    document.body.insertAdjacentHTML("beforeend", `
      <div id="requestMapModal" class="modal-overlay hidden">
        <div class="modal-card" style="width:95%;max-width:600px;height:80vh;display:flex;flex-direction:column;">
          <div class="modal-header"><h3><i data-lucide="map-pin"></i> السائقون</h3>
            <button type="button" class="icon-btn" onclick="closeRequestMap()"><i data-lucide="x"></i></button></div>
          <div class="modal-body" style="flex:1;padding:0;"><div id="requestMapContainer" style="width:100%;height:100%;min-height:320px;"></div></div>
        </div></div>`);
    refreshIcons();
  }
  $("requestMapModal").classList.remove("hidden");

  setTimeout(() => {
    if (reqMapTimer) clearInterval(reqMapTimer);
    if (reqMap) { try { reqMap.remove(); } catch (_) {} }
    reqMapMarkers = {};
    reqMap = new maplibregl.Map({
      container: "requestMapContainer",
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [rest.lng, rest.lat], zoom: 13
    });
      new maplibregl.Marker({ element: makeMapPin("store", "rest") }).setLngLat([rest.lng, rest.lat])
      .setPopup(new maplibregl.Popup({ offset: 24 }).setText(state.restaurantData?.name || "المطعم")).addTo(reqMap);
    refreshIcons();

    let fitted = false;
    const refresh = async () => {
      const mine = state.requestOffers.filter((o) => o.requestId === requestId && o.status === "accepted");
      const pts = [[rest.lng, rest.lat]];
      for (const o of mine) {
        try {
          const s = await getDoc(doc(db, "drivers", o.driverId));
          const p = getLatLng(s.data()?.location);
          if (!p || !reqMap) continue;
          pts.push([p.lng, p.lat]);
                if (reqMapMarkers[o.driverId]) reqMapMarkers[o.driverId].setLngLat([p.lng, p.lat]);
          else {
            reqMapMarkers[o.driverId] = new maplibregl.Marker({ element: makeMapPin("bike", "driver") }).setLngLat([p.lng, p.lat])
              .setPopup(new maplibregl.Popup({ offset: 24 }).setText(o.driverName || "سائق")).addTo(reqMap);
            refreshIcons();
          }
        } catch (_) {}
      }
      if (!fitted && pts.length > 1 && reqMap) {
        fitted = true;
        const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
        pts.forEach((p) => b.extend(p));
        reqMap.fitBounds(b, { padding: 60, maxZoom: 15 });
      }
    };
    refresh();
    reqMapTimer = setInterval(refresh, 5000);
  }, 320);
};
/* ===================== SAUCES ===================== */
let sauceNames = null;
async function loadSauces() {
  const cache = {};
  const fetchDoc = (type) => cache[type] ||= getDoc(doc(db, "menuOptions", type)).then((x) => x.exists() ? x.data() : null);
  const names = new Set();
  for (const p of state.products) {
    const data = await resolveOptionGroups(p, fetchDoc);
    data?.groups?.filter((g) => ["sauces", "sauce"].includes(g.key)).forEach((g) => g.options.forEach((o) => names.add(o.name)));
  }
  sauceNames = [...names].sort();
  renderSauces();
}

function renderSauces() {
  const box = $("saucesList");
  if (!box || !sauceNames) return;
  const off = state.restaurantData?.unavailableSauces || [];
  box.innerHTML = sauceNames.length ? sauceNames.map((n) => `
    <div class="sauce-row"><span>${esc(n)}<small>${off.includes(n) ? "غير متوفرة" : "متوفرة"}</small></span>
      <label class="switch"><input type="checkbox" data-sauce="${esc(n)}" ${off.includes(n) ? "" : "checked"}><span class="switch-slider"></span></label></div>`).join("")
    : "لا توجد صلصات في قائمة منتجاتك";
}

$("saucesList")?.addEventListener("change", async (e) => {
  const name = e.target.dataset.sauce;
  if (!name) return;
  const off = new Set(state.restaurantData?.unavailableSauces || []);
  e.target.checked ? off.delete(name) : off.add(name);
  try {
    await updateDoc(doc(db, "restaurants", state.restaurantId), { unavailableSauces: [...off], updatedAt: serverTimestamp() });
  } catch (err) {
    console.error("Sauce update error:", err);
    showToast("تعذر حفظ حالة الصلصة", "error");
    renderSauces();
  }
});

/* ===================== ANDROID BACK + OFFLINE ===================== */
window.Capacitor?.Plugins?.App?.addListener("backButton", () => {
  const modal = [...document.querySelectorAll(".modal-overlay:not(.hidden)")].pop();
  if (modal?.id === "liveMapModal") return window.closeDriverMap();
  if (modal?.id === "requestMapModal") return window.closeRequestMap();
  if (modal) return modal.classList.add("hidden");
  if ($("sideMenu")?.classList.contains("open")) return closeSideMenu();
  if (!$("view-new-orders")?.classList.contains("active") && !$("mainApp")?.classList.contains("hidden")) return goToView("view-new-orders");
  window.Capacitor.Plugins.App.minimizeApp();
});
const updateOnline = () => $("offlineBar")?.classList.toggle("hidden", navigator.onLine);
window.addEventListener("online", updateOnline);
window.addEventListener("offline", updateOnline);
updateOnline();

document.querySelectorAll(".seg-btn").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
  ["tabProducts", "tabSauces"].forEach((id) => $(id)?.classList.toggle("hidden", id !== btn.dataset.tab));
}));
