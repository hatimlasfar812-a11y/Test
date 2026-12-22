import { auth, db } from "./firebase.js";
import {
  collection,
  getDocs,
  doc,
  getDoc,
  query,
  limit,
  orderBy,
  documentId,
  startAfter,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { swr, TTL, MAX_AGE } from "./data-cache.js";
import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

/* =====================================================
   BLINK SHOPS — MAIN LOGIC (Premium UI Version)
===================================================== */

// دالة تحديث الأيقونات
function refreshIcons() {
  if (window.lucide?.createIcons) {
    try { window.lucide.createIcons(); } catch (e) {}
  }
}

// دالة عرض الأخطاء
function showFatalError(msg) {
  const grid = document.getElementById("shopsGridContainer");
  if (!grid) return;
  if (msg) console.error("Shops load error:", msg);
  grid.innerHTML = `
    <div class="state-box error">
      <i data-lucide="alert-circle"></i>
      <p class="state-title">تعذر تحميل المتاجر</p>
      <button class="retry-btn" id="shopsRetryBtn" type="button">إعادة المحاولة</button>
    </div>
  `;
  document.getElementById("shopsRetryBtn")?.addEventListener("click", initStoresRealtimeListener);
  refreshIcons();
}

const state = {
  allStores: [],
  currentStoreProducts: [],
  category: "all",
  search: "",
  
  productsCursor: null,
  productsDone: false,
  productsLoading: false,
  productIds: new Set(),
  productsObserver: null
};

/* =====================================================
   CATEGORY ALIASES
===================================================== */
const CATEGORY_ALIASES = {
  fashion: ["fashion", "أزياء", "ملابس"],
  electronics: ["electronics", "إلكترونيات", "تقنية"],
  perfume: ["perfume", "عطور", "عطر"],
  accessories: ["accessories", "إكسسوارات"],
  home: ["home", "منزل", "ديكور"],
  sports: ["sports", "رياضة"],
  gifts: ["gifts", "هدايا"],
  other: ["other", "أخرى"]
  
};
/* كلمات تعرّف متجر Para & Beauty (حقل section أو categoryType أو category) */
const PARA_KEYS = [
  "para", "parapharmacy", "parapharmacie", "pharmacy",
  "beauty", "para & beauty", "para-beauty",
  "عناية", "جمال", "عناية وجمال", "صيدلية"
];

function isParaStore(s) {
  return [s.section, s.categoryType, s.category]
    .some(v => PARA_KEYS.includes(String(v || "").toLowerCase().trim()));
}

/* =====================================================
   SHELL: نصوص الهيدر الموحَّد (نفس نصوص index.html)
   اللغة تديرها core.js (QuicklyCore)
===================================================== */
const SHELL_TXT = {
  fr: { deliver_to: "Livrer à", choose_address: "Choisir mon adresse", nav_home: "Accueil", nav_explore: "Explorer", nav_cart: "Panier", nav_profile: "Profil", our_services: "Nos services", quick_nav: "Navigation rapide", cat_food: "Food", cat_groceries: "Groceries", cat_shops: "Shops", cat_package: "Package", s_para: "Para & Beauté", settings_title: "Paramètres", lang_label: "Langue", dark_mode: "Mode Sombre", profile_mgmt: "Profil", loyalty_points: "Points", dev_credit: "Premium Experience", paused: "Ce service est temporairement indisponible." },
  ar: { deliver_to: "التوصيل إلى", choose_address: "اختر عنوانك", nav_home: "الرئيسية", nav_explore: "استكشاف", nav_cart: "السلة", nav_profile: "الملف الشخصي", our_services: "خدماتنا", quick_nav: "تنقل سريع", cat_food: "طعام", cat_groceries: "مؤونة", cat_shops: "متاجر", cat_package: "طرود", s_para: "عناية وجمال", settings_title: "إعدادات التطبيق", lang_label: "اللغة", dark_mode: "الوضع المظلم", profile_mgmt: "إدارة الحساب", loyalty_points: "نقاط الولاء", dev_credit: "تجربة احترافية", paused: "هذه الخدمة متوقفة مؤقتاً." },
  en: { deliver_to: "Deliver to", choose_address: "Choose address", nav_home: "Home", nav_explore: "Explore", nav_cart: "Cart", nav_profile: "Profile", our_services: "Our Services", quick_nav: "Quick navigation", cat_food: "Food", cat_groceries: "Groceries", cat_shops: "Shops", cat_package: "Package", s_para: "Beauty & Care", settings_title: "Settings", lang_label: "Language", dark_mode: "Dark Mode", profile_mgmt: "Profile", loyalty_points: "Points", dev_credit: "Premium Experience", paused: "This service is temporarily unavailable." }
};
let shellLang = (window.QuicklyCore ? QuicklyCore.getLang() : "fr").toLowerCase();
const st = key => SHELL_TXT[shellLang]?.[key] ?? SHELL_TXT.fr[key] ?? key;

function applyShellLanguage() {
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const v = SHELL_TXT[shellLang]?.[el.getAttribute("data-i18n")];
    if (v) el.textContent = v;
  });
}

let toastTimer;
function showToast(message) {
  const box = document.getElementById("toast-container");
  if (!box) return;
  let el = box.querySelector(".svc-toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "svc-toast";
    box.appendChild(el);
  }
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

/* =====================================================
   SERVICES STATUS — حالة الخدمات من لوحة الأدمن (settings/services)
   نفس المصدر المستخدم في script.js و food.js، مع نسخة محفوظة في localStorage.
   المفاتيح food / shops / extra اختيارية (القيمة الافتراضية: مفعّلة).
===================================================== */
const SERVICES_CACHE_KEY = "blink_services_state";
const serviceState = { food: true, groceries: true, shops: true, package: true, parapharmacy: true, extra: true };
const SERVICE_TARGETS = {
  food: { sel: ['.drawer-item[href="food.html?category=all"]'] },
  groceries: { sel: ['.drawer-item[href^="groceries.html"]'] },
  shops: { sel: ['.drawer-item[href="shops.html"]'] },
  package: { sel: ['.drawer-item[href*="category=package"]'] },
  parapharmacy: { sel: ['.drawer-item[href*="category=para"]', '#sectionSwitchRow [data-section="para"]'] },
  extra: { sel: ['.drawer-item[href*="category=extra"]'] }
};

function serviceElements(key) {
  const found = new Set();
  SERVICE_TARGETS[key].sel.forEach(s => document.querySelectorAll(s).forEach(el => found.add(el)));
  return [...found];
}

function applyServiceState() {
  Object.keys(SERVICE_TARGETS).forEach(key => {
    const off = serviceState[key] === false;
    serviceElements(key).forEach(el => {
      el.classList.toggle("service-disabled", off);
      el.setAttribute("aria-disabled", off ? "true" : "false");
    });
  });
}

// منع الدخول إلى هذه الصفحة نفسها إن كانت خدمتها متوقفة (Shops أو Para)
function guardCurrentPage() {
  const cat = String(new URLSearchParams(location.search).get("category") || "").toLowerCase();
  const key = (cat === "para" || cat === "parapharmacy") ? "parapharmacy" : "shops";
  if (serviceState[key] === false) location.replace("index.html");
}

try {
  const saved = JSON.parse(localStorage.getItem(SERVICES_CACHE_KEY) || "null");
  if (saved && typeof saved === "object") Object.keys(serviceState).forEach(k => { if (saved[k] === false) serviceState[k] = false; });
} catch (_) { /* ignore */ }

// اعتراض النقرات في مرحلة capture: يمنع الانتقال حتى لو كان الرابط مكتوباً في HTML
document.addEventListener("click", e => {
  for (const key of Object.keys(SERVICE_TARGETS)) {
    if (serviceState[key] !== false) continue;
    const hit = serviceElements(key).find(el => el.contains(e.target));
    if (hit) {
      e.preventDefault();
      e.stopImmediatePropagation();
      showToast(st("paused"));
      return;
    }
  }
}, true);

onSnapshot(doc(db, "settings", "services"), snap => {
  const d = snap.exists() ? snap.data() : {};
  Object.keys(serviceState).forEach(k => { serviceState[k] = d[k] !== false; });
  try { localStorage.setItem(SERVICES_CACHE_KEY, JSON.stringify(serviceState)); } catch (_) { /* ignore */ }
  applyServiceState();
  guardCurrentPage();
}, err => console.warn("Services listener:", err.message));

// تمييز الصفحة الحالية في القائمة الجانبية: Para عند ?category=para، وإلا Shops
function markDrawerActive() {
  const cat = String(new URLSearchParams(location.search).get("category") || "").toLowerCase();
  const selector = (cat === "para" || cat === "parapharmacy") ? '[href*="category=para"]' : '[href="shops.html"]';
  document.querySelectorAll("#sideDrawer .drawer-item").forEach(a => a.classList.toggle("active", a.matches(selector)));
}

// تغيير اللغة من نافذة الإعدادات
document.addEventListener("quickly:langchange", e => {
  shellLang = String((e.detail && e.detail.lang) || "fr").toLowerCase();
  applyShellLanguage();
  renderLocationBar();
});

/* =====================================================
   START
===================================================== */
async function boot() {
  refreshIcons();
  applyShellLanguage();
  applyServiceState();
  guardCurrentPage();
  markDrawerActive();
  initDrawerAndNav();
  renderLocationBar();
  watchLocationChanges();
  
  try {
    initUserProfileListener();
  } catch (e) {
    console.error("Profile initialization:", e);
  }

  const urlParams = new URLSearchParams(window.location.search);
  const storeId = urlParams.get("id");

  if (storeId) {
    showDetailsView();
    await loadSingleStoreDetails(storeId);
  } else {
        showListView();
    setupSectionSwitch();
    initStoresRealtimeListener();
    setupCategoryFilters();
    setupSearchInput();
    setupFilterButton();
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}

/* =====================================================
   DRAWER & NAVIGATION
===================================================== */
function initDrawerAndNav() {
  const menuToggleBtn = document.getElementById("menuToggleBtn");
  const sideDrawer = document.getElementById("sideDrawer");
  const drawerOverlay = document.getElementById("drawerOverlay");
  const closeDrawerBtn = document.getElementById("closeDrawerBtn");

  if (menuToggleBtn && sideDrawer && drawerOverlay) {
    menuToggleBtn.addEventListener("click", () => {
      markDrawerActive();
      sideDrawer.classList.add("open");
      drawerOverlay.classList.remove("hidden");
      document.body.style.overflow = "hidden";
    });

    const close = () => {
      sideDrawer.classList.remove("open");
      drawerOverlay.classList.add("hidden");
      document.body.style.overflow = "";
    };

    closeDrawerBtn?.addEventListener("click", close);
    drawerOverlay.addEventListener("click", close);
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") close();
    });
  }

  // نافذة الإعدادات (نفس سلوك index.html؛ اللغة والوضع الليلي يديرهما core.js)
  const settingsBtn = document.getElementById("settingsBtn");
  const settingsModal = document.getElementById("settingsModal");
  const closeSettingsModal = document.getElementById("closeSettingsModal");
  if (settingsBtn && settingsModal) {
    settingsBtn.addEventListener("click", () => settingsModal.classList.remove("hidden"));
    closeSettingsModal?.addEventListener("click", () => settingsModal.classList.add("hidden"));
    settingsModal.addEventListener("click", e => { if (e.target === settingsModal) settingsModal.classList.add("hidden"); });
  }

  // تحديث عداد السلة
  const updateCart = () => {
    const badge = document.getElementById("cartBadgeCount");
    if (!badge) return;
    try {
      const cart = JSON.parse(localStorage.getItem("cart")) || [];
      const count = cart.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.style.display = count > 0 ? "flex" : "none";
    } catch (e) {
      console.error("Cart badge error:", e);
    }
  };
  updateCart();
  window.addEventListener("cart:changed", updateCart);
  window.addEventListener("storage", updateCart);
}

/* =====================================================
   LOCATION & USER PROFILE
   Deliver to: نفس نظام index.html. الخانة رابط إلى addresses.html،
   وهذه الصفحة تقرأ فقط selectedAddress ولا تكتب أي مفتاح عناوين.
===================================================== */
function renderLocationBar() {
  const el = document.getElementById("locationText");
  if (el) el.textContent = localStorage.getItem("selectedAddress") || st("choose_address");
}

// تحديث الخانة عند العودة من addresses.html (bfcache) أو عند تغيير العنوان من تبويب آخر
function watchLocationChanges() {
  window.addEventListener("pageshow", e => { if (e.persisted) renderLocationBar(); });
  window.addEventListener("storage", e => { if (e.key === "selectedAddress") renderLocationBar(); });
}

// صورة الحساب لم تعد في الهيدر الموحَّد؛ الدالة تبقى محمية من العنصر المفقود
function initUserProfileListener() {
  const profileImgEl = document.getElementById("userProfileImg");
  if (!profileImgEl || !auth) return;

  onAuthStateChanged(auth, user => {
    if (user) {
      profileImgEl.src = user.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.email || "U")}&background=059669&color=fff`;
    } else {
      profileImgEl.src = "https://cdn-icons-png.flaticon.com/512/1144/1144760.png";
    }
  });
}

/* =====================================================
   VIEW MANAGEMENT
===================================================== */
function showListView() {
  document.getElementById("shopsListView")?.classList.remove("hidden-view");
  document.getElementById("storeDetailsView")?.classList.add("hidden-view");
}

function showDetailsView() {
  document.getElementById("shopsListView")?.classList.add("hidden-view");
  document.getElementById("storeDetailsView")?.classList.remove("hidden-view");
}

/* =====================================================
   REALTIME STORES
===================================================== */
function initStoresRealtimeListener() {
  const gridContainer = document.getElementById("shopsGridContainer");
  if (!gridContainer) return;

  // المتاجر تتغير نادراً: عرض فوري من الكاش + تحديث في الخلفية (بدون مستمع دائم)
  const hasData = state.allStores.length > 0;
  if (!hasData) renderSkeletonGrid(gridContainer);

  return swr("stores:all200", async () => {
    const snap = await getDocs(query(collection(db, "stores"), limit(200)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }, {
    ttl: TTL.restaurants,
    maxAge: MAX_AGE,
    onData: rows => {
      state.allStores = rows;
      renderShops();
    },
    onError: err => showFatalError(err && err.message)
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !new URLSearchParams(location.search).get("id")) {
    initStoresRealtimeListener();
  }
});
window.addEventListener("pageshow", e => {
  if (e.persisted && !new URLSearchParams(location.search).get("id")) initStoresRealtimeListener();
});

/* =====================================================
   FILTERS & SEARCH
===================================================== */
function normalizeCategory(raw) { return String(raw || "").toLowerCase().trim(); }
function matchesCategory(val, filter) {
  if (filter === "all") return true;
  const aliases = CATEGORY_ALIASES[filter] || [filter];
  return aliases.some(a => normalizeCategory(a) === normalizeCategory(val));
}

function applyFilters() {
  let list = [...state.allStores];
  list = list.filter(s =>
    state.section === "para" ?
    isParaStore(s) :
    ((s.section === "shops" || !s.section) && !isParaStore(s))
  );

  if (state.category !== "all") {
    list = list.filter(s => matchesCategory(s.categoryType || s.category, state.category));
  }

  const q = state.search.toLowerCase().trim();
  if (q) {
    list = list.filter(s =>
      String(s.name || "").toLowerCase().includes(q) ||
      String(s.categoryType || s.category || "").toLowerCase().includes(q)
    );
  }

  if (state.onlyFeatured) {
    list = list.filter(s => s.isFeatured === true || s.todayOffer === true);
  }

  return list;
}

function esc(v) {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

/* =====================================================
   RENDER SHOPS (Premium UI)
===================================================== */
function renderShops() {
  const grid = document.getElementById("shopsGridContainer");
  if (!grid) return;

  const list = applyFilters();
  grid.setAttribute("aria-busy", "false");

  if (!list.length) {
    grid.innerHTML = `
      <div class="state-box">
        <i data-lucide="store"></i>
        <p class="state-title">${state.section === "para" ? "لا توجد متاجر عناية وجمال حالياً" : "لا توجد نتائج مطابقة"}
        <p>جرّب البحث عن متجر آخر أو تغيير التصنيف.</p>
      </div>
    `;
    refreshIcons();
    return;
  }

  grid.innerHTML = list.map(store => {
    const name = String(store.name || "").trim() || "متجر بدون اسم";
    const catName = String(store.categoryType || store.category || "").trim();
    const img = String(store.image || "").trim();
    const featured = store.isFeatured === true;

    return `
      <a href="shops.html?id=${encodeURIComponent(store.id)}" class="shop-card">
        <div class="shop-img-box">
          ${img ? `<img src="${esc(img)}" alt="${esc(name)}" loading="lazy" onerror="this.style.display='none'">` : ""}
          ${featured ? `<span class="shop-badge">مميز</span>` : ""}
        </div>
        <div class="shop-info">
          <div class="shop-title-row">
            <h4>${esc(name)}</h4>
          </div>
          ${catName ? `<p class="shop-meta">${esc(catName)}</p>` : ""}
        </div>
      </a>
    `;
  }).join("");

  refreshIcons();
}

/* =====================================================
   SKELETON LOADING
===================================================== */
function renderSkeletonGrid(container) {
  container.innerHTML = Array.from({ length: 4 }).map(() => `
    <div class="skeleton-card">
      <div class="skeleton-img"></div>
      <div class="skeleton-info">
        <div class="skeleton-line w-70"></div>
        <div class="skeleton-line w-40"></div>
      </div>
    </div>
  `).join("");
}

/* =====================================================
   CATEGORY BUTTONS
===================================================== */
function setupCategoryFilters() {
  document.querySelectorAll("#shopCategoriesSection .cat-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#shopCategoriesSection .cat-pill").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.category = btn.dataset.category || "all";
      renderShops();
    });
  });
}

/* =====================================================
   SEARCH
===================================================== */
function setupSearchInput() {
  const input = document.getElementById("shopSearchInput");
  const clearBtn = document.getElementById("clearSearchBtn");
  if (!input) return;

  let timer;
  input.addEventListener("input", e => {
    state.search = e.target.value;
    if (clearBtn) clearBtn.classList.toggle("hidden", !e.target.value);
    clearTimeout(timer);
    timer = setTimeout(renderShops, 180);
  });

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      input.value = "";
      state.search = "";
      clearBtn.classList.add("hidden");
      renderShops();
      input.focus();
    });
  }
}

/* =====================================================
   FILTER MODAL
===================================================== */
function setupFilterButton() {
  const openBtn = document.getElementById("openFilterBtn");
  const modal = document.getElementById("filterModal");
  if (!openBtn || !modal) return;

  openBtn.addEventListener("click", () => {
    modal.classList.remove("hidden");
    const body = document.getElementById("filterModalBody");
    if (!body) return;

    body.innerHTML = `
      <div class="filter-option-row ${state.onlyFeatured ? "selected" : ""}" id="toggleFeatured" role="button" tabindex="0">
        <span>المتاجر المميزة فقط</span>
        <i data-lucide="check" class="check"></i>
      </div>
      <button class="retry-btn" id="applyBtn" style="margin-top:20px;">تطبيق الفلاتر</button>
    `;
    refreshIcons();

    const toggle = document.getElementById("toggleFeatured");
    const changeFeatured = () => {
      state.onlyFeatured = !state.onlyFeatured;
      toggle.classList.toggle("selected", state.onlyFeatured);
    };
    toggle.addEventListener("click", changeFeatured);
    toggle.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); changeFeatured(); }
    });

    document.getElementById("applyBtn").addEventListener("click", () => {
      renderShops();
      modal.classList.add("hidden");
    });
  });

  document.getElementById("closeFilterModal")?.addEventListener("click", () => {
    modal.classList.add("hidden");
  });

  modal.addEventListener("click", e => {
    if (e.target === modal) modal.classList.add("hidden");
  });
}

/* =====================================================
   STORE DETAILS
===================================================== */
async function loadSingleStoreDetails(storeId) {
  const hero = document.getElementById("storeHeroContainer");
  const grid = document.getElementById("storeProductsGrid");
  if (!hero || !grid) return;

  try {
    const storeSnap = await getDoc(doc(db, "stores", storeId));
    if (!storeSnap.exists()) {
      hero.innerHTML = `
        <div class="state-box error">
          <i data-lucide="store"></i>
          <p class="state-title">المتجر غير موجود</p>
        </div>
      `;
      grid.innerHTML = "";
      refreshIcons();
      return;
    }

    const store = storeSnap.data();
    const storeImage = String(store.image || "").trim();

    hero.innerHTML = `
      ${storeImage ? `<img src="${esc(storeImage)}" alt="${esc(store.name || "متجر")}">` : ""}
      <div class="store-hero-body">
        <h2>${esc(store.name || "متجر")}</h2>
      </div>
    `;

    renderSkeletonGrid(grid);

    state.productsCursor = null;
    state.productsDone = false;
    state.productsLoading = false;
    state.productIds = new Set();
    if (state.productsObserver) { state.productsObserver.disconnect(); state.productsObserver = null; }

    let sentinel = document.getElementById("productsSentinel");
    if (!sentinel) {
      sentinel = document.createElement("div");
      sentinel.id = "productsSentinel";
      sentinel.style.cssText = "min-height:1px;width:100%;";
      grid.insertAdjacentElement("afterend", sentinel);
    }
    sentinel.innerHTML = "";

    await loadMoreProducts(storeId, true);

    if (!state.productsDone && "IntersectionObserver" in window) {
      state.productsObserver = new IntersectionObserver(entries => {
        if (entries.some(en => en.isIntersecting)) loadMoreProducts(storeId, false);
      }, { rootMargin: "600px 0px" });
      state.productsObserver.observe(sentinel);
    }

  } catch (err) {
    console.error("Store details error:", err);
    hero.innerHTML = `
      <div class="state-box error">
        <i data-lucide="alert-triangle"></i>
        <p class="state-title">تعذر تحميل المتجر</p>
        <button class="retry-btn" type="button" onclick="location.reload()">إعادة المحاولة</button>
      </div>
    `;
    grid.innerHTML = "";
    refreshIcons();
  }
}

/* =====================================================
   PRODUCTS PAGINATION (24 منتجاً في كل دفعة)
   الأسعار لا تُخزَّن في الكاش: تُجلب من Firestore في كل زيارة
===================================================== */
const PRODUCTS_PAGE_SIZE = 24;

function productCardHtml(id, p) {
  return `
    <div class="shop-card product-card" data-product-id="${esc(id)}">
      <div class="shop-img-box">
        ${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name || "منتج")}" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ""}
      </div>
      <div class="shop-info">
        <h4>${esc(p.name || "منتج")}</h4>
        <p class="product-price">${Number(p.price || 0).toFixed(2)} د.م</p>
      </div>
    </div>
  `;
}

async function loadMoreProducts(storeId, isFirst) {
  if (state.productsLoading || state.productsDone) return;
  const grid = document.getElementById("storeProductsGrid");
  const sentinel = document.getElementById("productsSentinel");
  if (!grid) return;
  state.productsLoading = true;

  try {
    const constraints = [orderBy(documentId()), limit(PRODUCTS_PAGE_SIZE)];
    if (state.productsCursor) constraints.splice(1, 0, startAfter(state.productsCursor));
    const snap = await getDocs(query(collection(db, "stores", storeId, "products"), ...constraints));

    if (isFirst) grid.innerHTML = "";
    if (sentinel) sentinel.innerHTML = "";

    if (isFirst && snap.empty) {
      grid.innerHTML = `
        <div class="state-box">
          <i data-lucide="package-open"></i>
          <p class="state-title">لا توجد منتجات حالياً</p>
        </div>
      `;
      state.productsDone = true;
      refreshIcons();
      return;
    }

    const html = [];
    snap.docs.forEach(d => {
      if (state.productIds.has(d.id)) return;
      state.productIds.add(d.id);
      html.push(productCardHtml(d.id, d.data()));
    });
    if (html.length) grid.insertAdjacentHTML("beforeend", html.join(""));

    if (snap.docs.length) state.productsCursor = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < PRODUCTS_PAGE_SIZE) {
      state.productsDone = true;
      if (state.productsObserver) { state.productsObserver.disconnect(); state.productsObserver = null; }
    }
    refreshIcons();
  } catch (err) {
    console.error("Products load error:", err);
    const msg = `
      <div class="state-box error">
        <p class="state-title">تعذر تحميل المنتجات</p>
        <button class="retry-btn" id="productsRetryBtn" type="button">إعادة المحاولة</button>
      </div>`;
    if (isFirst) grid.innerHTML = msg;
    else if (sentinel) sentinel.innerHTML = msg;
    document.getElementById("productsRetryBtn")?.addEventListener("click", () => {
      if (isFirst) renderSkeletonGrid(grid);
      else if (sentinel) sentinel.innerHTML = "";
      state.productsLoading = false;
      loadMoreProducts(storeId, isFirst);
    });
  } finally {
    state.productsLoading = false;
  }
}

/* =====================================================
   SECTION SWITCH: Shops / Para & Beauty
===================================================== */
function applySection(section, shouldRender) {
  state.section = section === "para" ? "para" : "shops";
  state.category = "all";
  
  document.querySelectorAll("#sectionSwitchRow .cat-pill").forEach(b =>
    b.classList.toggle("active", b.dataset.section === state.section));
  
  document.querySelectorAll("#shopCategoriesSection .cat-pill").forEach(b =>
    b.classList.toggle("active", (b.dataset.category || "all") === "all"));
  
  const catsBox = document.getElementById("shopCategoriesSection");
  if (catsBox) catsBox.style.display = state.section === "para" ? "none" : "";
  
  const title = document.getElementById("shopsSectionTitle");
  if (title) title.textContent = state.section === "para" ? "العناية والجمال" : "المتاجر المميزة";
  
  if (shouldRender) renderShops();
}

function setupSectionSwitch() {
  const row = document.getElementById("sectionSwitchRow");
  if (!row) return;
  
  const cat = String(new URLSearchParams(location.search).get("category") || "").toLowerCase();
  applySection(["para", "parapharmacy"].includes(cat) ? "para" : "shops", false);
  
  row.querySelectorAll(".cat-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.dataset.section === state.section) return;
      applySection(btn.dataset.section, true);
      
      const url = new URL(location.href);
      if (state.section === "para") url.searchParams.set("category", "para");
      else url.searchParams.delete("category");
      history.replaceState(null, "", url);
      markDrawerActive();
    });
  });
}
