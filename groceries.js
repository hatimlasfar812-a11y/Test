import {
  fetchHypermarkets,
  resolveStoreConfig,
  escapeHtml,
  normalizeText,
  safeImageUrl,
  PLACEHOLDER_IMG,
  refreshIcons
} from "./hypermarket-core.js";
import { getCartCount, CART_EVENT } from "./cart.js";
import { db } from "./firebase.js";
import { doc, onSnapshot } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);

const grid = $("storesGrid");
const searchInput = $("searchInput");
const countInfo = $("countInfo");

let stores = [];
let storesLoaded = false;

/* =========================================
   LANGUE — نفس نصوص الهيدر والقائمة في الصفحة الرئيسية (script.js)
========================================= */
const translations = {
  fr: {
    cat_food: "Food", cat_groceries: "Groceries", cat_package: "Package", cat_shops: "Shops",
    our_services: "Nos services", s_para: "Para & Beauté",
    nav_home: "Accueil", nav_explore: "Explorer", nav_cart: "Panier", nav_profile: "Profil",
    settings_title: "Paramètres", lang_label: "Langue", dark_mode: "Mode Sombre", profile_mgmt: "Profil", loyalty_points: "Points", dev_credit: "Premium Experience",
    deliver_to: "Livrer à", choose_address: "Choisir mon adresse", filter_title: "Filtrer", soon: "Bientôt disponible"
  },
  ar: {
    cat_food: "طعام", cat_groceries: "مؤونة", cat_package: "طرود", cat_shops: "متاجر",
    our_services: "خدماتنا", s_para: "عناية وجمال",
    nav_home: "الرئيسية", nav_explore: "استكشاف", nav_cart: "السلة", nav_profile: "الملف الشخصي",
    settings_title: "إعدادات التطبيق", lang_label: "اللغة", dark_mode: "الوضع المظلم", profile_mgmt: "إدارة الحساب", loyalty_points: "نقاط الولاء", dev_credit: "تجربة احترافية",
    deliver_to: "التوصيل إلى", choose_address: "اختر عنوانك", filter_title: "تصفية", soon: "قريباً"
  },
  en: {
    cat_food: "Food", cat_groceries: "Groceries", cat_package: "Package", cat_shops: "Shops",
    our_services: "Our Services", s_para: "Beauty & Care",
    nav_home: "Home", nav_explore: "Explore", nav_cart: "Cart", nav_profile: "Profile",
    settings_title: "Settings", lang_label: "Language", dark_mode: "Dark Mode", profile_mgmt: "Profile", loyalty_points: "Points", dev_credit: "Premium Experience",
    deliver_to: "Deliver to", choose_address: "Choose address", filter_title: "Filter", soon: "Coming soon"
  }
};

function currentLang() {
  try { return window.QuicklyCore?.getLang?.() || "fr"; } catch (_) { return "fr"; }
}
function t(key) {
  const lang = currentLang();
  return (translations[lang] && translations[lang][key]) || translations.fr[key] || key;
}
function applyLanguage(lang) {
  const dict = translations[lang] || translations.fr;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });
}

/* =========================================
   HEADER : drawer, paramètres, filtres, adresse, panier
   (نفس سلوك index.html)
========================================= */
const drawer = $("sideDrawer");
const drawerOverlay = $("drawerOverlay");
const settingsModal = $("settingsModal");
const filterModal = $("filterModal");

function openDrawer() {
  drawer?.classList.add("open");
  drawerOverlay?.classList.remove("hidden");
}
function closeDrawer() {
  drawer?.classList.remove("open");
  drawerOverlay?.classList.add("hidden");
}
function closeSettings() {
  settingsModal?.classList.add("hidden");
}
function closeFilter() {
  filterModal?.classList.add("hidden");
}

$("menuToggleBtn")?.addEventListener("click", openDrawer);
$("closeDrawerBtn")?.addEventListener("click", closeDrawer);
drawerOverlay?.addEventListener("click", closeDrawer);

$("settingsBtn")?.addEventListener("click", () => {
  settingsModal?.classList.remove("hidden");
  setTimeout(refreshIcons, 60);
});
$("closeSettingsModal")?.addEventListener("click", closeSettings);
settingsModal?.addEventListener("click", (e) => {
  if (e.target === settingsModal) closeSettings();
});

$("filterBtn")?.addEventListener("click", () => {
  filterModal?.classList.remove("hidden");
  setTimeout(refreshIcons, 60);
});
$("closeFilterModal")?.addEventListener("click", closeFilter);
filterModal?.addEventListener("click", (e) => {
  if (e.target === filterModal) closeFilter();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeDrawer(); closeSettings(); closeFilter(); }
});

function renderLocationBar() {
  const el = $("locationText");
  if (!el) return;
  let saved = "";
  try { saved = localStorage.getItem("selectedAddress") || ""; } catch (_) {}
  el.textContent = saved || t("choose_address");
}
renderLocationBar();
window.addEventListener("pageshow", (e) => { if (e.persisted) renderLocationBar(); });
window.addEventListener("storage", (e) => {
  if (e.key === "selectedAddress") renderLocationBar();
});

function updateCartBadge() {
  const badge = $("cartBadgeCount");
  if (!badge) return;
  let n = 0;
  try { n = getCartCount(); } catch (_) {}
  badge.textContent = n > 99 ? "99+" : String(n);
  badge.style.display = n > 0 ? "flex" : "none";
}
updateCartBadge();
window.addEventListener(CART_EVENT, updateCartBadge);
window.addEventListener("storage", updateCartBadge);

applyLanguage(currentLang());
document.addEventListener("quickly:langchange", (e) => {
  applyLanguage(e.detail?.lang || currentLang());
  renderLocationBar();
  if (serviceState.groceries === false) render();
});

/* =========================================
   TOAST (نفس إشعار الصفحة الرئيسية #homeToast)
========================================= */
let toastTimer;
function showToast(message) {
  let el = $("homeToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "homeToast"; el.className = "filter-toast";
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

/* =========================================
   MAGASINS
========================================= */
const isStoreOpen = (h) =>
  h.isOpen !== false &&
  !["inactive", "disabled", "closed", "hidden"].includes(String(h.status || "").toLowerCase());

function formatDelivery(value) {
  const s = String(value ?? "").trim() || "30-50";
  return /[a-z]/i.test(s) ? s : `${s} min`;
}

function cardHtml(h) {
  const cfg = resolveStoreConfig(h);
  const href = cfg ? cfg.page : "carrefour.html";
  const name = h.name || "Carrefour Oujda";
  const place = [h.city, h.address].filter(Boolean).join(" · ") || "Oujda";
  const delivery = formatDelivery(h.deliveryTime);
  const open = isStoreOpen(h);
  const src = safeImageUrl(h.image);

  return `
    <a class="store-card${open ? "" : " is-closed"}" href="${escapeHtml(href)}">
      <div class="store-media">
        <img src="${escapeHtml(src || PLACEHOLDER_IMG)}" class="${src ? "" : "is-fallback"}" alt="${escapeHtml(name)}" loading="lazy">
        <span class="store-status"><i class="dot"></i>${open ? "Disponible" : "Fermé"}</span>
        <span class="store-time"><i data-lucide="clock"></i>${escapeHtml(delivery)}</span>
      </div>
      <div class="store-body">
        <div class="store-head">
          <h3>${escapeHtml(name)}</h3>
          <span class="store-type">Supermarché</span>
        </div>
        <p class="store-place"><i data-lucide="map-pin"></i><span>${escapeHtml(place)}</span></p>
        <div class="store-cta"><span>Voir les produits</span><i data-lucide="chevron-right"></i></div>
      </div>
    </a>`;
}

function emptyHtml(hasQuery) {
  return `
    <div class="gr-empty">
      <i data-lucide="store"></i>
      <strong>${hasQuery ? "Aucun résultat" : "Aucun supermarché disponible"}</strong>
      <span>${hasQuery ? "Essayez un autre nom de magasin ou de ville." : "Revenez un peu plus tard."}</span>
    </div>`;
}

// الخدمة موقوفة من لوحة الأدمن: لا تُعرض أي بطاقة قابلة للضغط (لا مدخل إلى صفحات المتاجر)
function pausedHtml() {
  return `
    <div class="gr-empty">
      <i data-lucide="store"></i>
      <strong>${escapeHtml(SERVICE_PAUSED_MSG[currentLang()] || SERVICE_PAUSED_MSG.fr)}</strong>
    </div>`;
}

function render() {
  if (!grid) return;

  if (serviceState.groceries === false) {
    if (countInfo) countInfo.textContent = "";
    grid.innerHTML = pausedHtml();
    refreshIcons();
    return;
  }

  const raw = searchInput ? searchInput.value : "";
  const q = normalizeText(raw);
  const list = stores.filter(
    (h) => !q || normalizeText(`${h.name} ${h.city} ${h.chain}`).includes(q)
  );

  if (countInfo) {
    countInfo.textContent = stores.length
      ? `${list.length} magasin${list.length > 1 ? "s" : ""}`
      : "";
  }

  grid.innerHTML = list.length ? list.map(cardHtml).join("") : emptyHtml(!!q);
  refreshIcons();
}

// Image absente ou cassée : logo par défaut, puis masquage si échec aussi
grid?.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.dataset.fb === "1") { img.style.visibility = "hidden"; return; }
  img.dataset.fb = "1";
  img.classList.add("is-fallback");
  img.src = PLACEHOLDER_IMG;
}, true);

async function load() {
  if (grid && serviceState.groceries !== false) {
    grid.innerHTML = `
      <div class="store-skeleton"><div class="sk-img"></div><div class="sk-body"><div class="sk-line w60"></div><div class="sk-line w40"></div></div></div>
      <div class="store-skeleton"><div class="sk-img"></div><div class="sk-body"><div class="sk-line w60"></div><div class="sk-line w40"></div></div></div>`;
  }
  try {
    stores = await fetchHypermarkets();
  } catch (err) {
    console.error(err);
    stores = [{ name: "Carrefour Oujda", city: "Oujda", deliveryTime: "30-50" }];
  }
  storesLoaded = true;
  render();
}

/* =========================================
   RECHERCHE
========================================= */
let timer;
searchInput?.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(render, 150);
});
searchInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(timer);
    render();
    searchInput.blur();
  }
});

/* =========================================
   SERVICES STATUS — حالة الخدمات من لوحة الأدمن
   (نفس النظام والمستند settings/services المستخدم في الصفحة الرئيسية)
========================================= */
const SERVICE_PAUSED_MSG = {
  fr: "Ce service est temporairement indisponible.",
  ar: "هذه الخدمة متوقفة مؤقتاً.",
  en: "This service is temporarily unavailable."
};
const serviceState = { groceries: true, package: true, parapharmacy: true };
const SERVICE_TARGETS = {
  groceries: {
    sel: ['.service-pill[onclick*="groceries.html"]', '.drawer-item[href^="groceries.html"]'],
    i18n: []
  },
  package: {
    sel: ['#packageServiceBtn', '.drawer-item[href*="category=package"]'],
    i18n: ["s_colis"]
  },
  parapharmacy: {
    sel: ['#paraServiceBtn', '.drawer-item[href*="category=para"]'],
    i18n: ["s_para"]
  }
};

function serviceElements(key) {
  const cfg = SERVICE_TARGETS[key];
  const found = new Set();
  cfg.sel.forEach((s) => document.querySelectorAll(s).forEach((el) => found.add(el)));
  cfg.i18n.forEach((k) => document.querySelectorAll(`[data-i18n="${k}"]`).forEach((el) => {
    const box = el.closest(".service-card-item, .drawer-item");
    if (box) found.add(box);
  }));
  return [...found];
}

function applyServiceState() {
  Object.keys(SERVICE_TARGETS).forEach((key) => {
    const off = serviceState[key] === false;
    serviceElements(key).forEach((el) => {
      el.classList.toggle("service-disabled", off);
      el.setAttribute("aria-disabled", off ? "true" : "false");
    });
  });
}

// اعتراض النقرات في مرحلة capture: يمنع الانتقال حتى لو كان الرابط مكتوباً في HTML
document.addEventListener("click", (e) => {
  for (const key of Object.keys(SERVICE_TARGETS)) {
    if (serviceState[key] !== false) continue;
    const hit = serviceElements(key).find((el) => el.contains(e.target));
    if (hit) {
      e.preventDefault();
      e.stopImmediatePropagation();
      showToast(SERVICE_PAUSED_MSG[currentLang()] || SERVICE_PAUSED_MSG.fr);
      return;
    }
  }
}, true);

onSnapshot(doc(db, "settings", "services"), (snap) => {
  const d = snap.exists() ? snap.data() : {};
  Object.keys(serviceState).forEach((k) => { serviceState[k] = d[k] !== false; });
  applyServiceState();
  // لا نرسم قائمة فارغة قبل اكتمال تحميل المتاجر؛ الإيقاف يُعرض فوراً
  if (storesLoaded || serviceState.groceries === false) render();
}, (err) => console.warn("Services listener:", err.message));

refreshIcons();
load();
