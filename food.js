import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { collection, getDocs, query, limit, doc, onSnapshot } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { swr, TTL, MAX_AGE } from "./data-cache.js";
import { isFavorite, toggleFavorite } from "./favorites.js";
import { getCartCount, CART_EVENT } from "./cart.js";

// الأخطاء التقنية تُسجَّل في الكونسول فقط ولا تُعرض للزبون
window.addEventListener('error', function(e) {
  console.error('Unhandled error:', e.message, e.filename, e.lineno);
});

const TOP_RATING = 4.0; // ✅ تغيير من 4.5 إلى 4.0 ليتناسب مع الصفحة الرئيسية
const NEAR_KM = 7;
const DEBOUNCE_MS = 150;

const FALLBACK_IMG = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#f3f4f6"/><text x="200" y="140" font-size="72" text-anchor="middle" fill="#9ca3af">🍽️</text></svg>'
);

// ✅ قاموس الصور المحلية (نفس القاموس الموجود في script.js)
const customCategoryIcons = {
  "asia": "images/food-categories/asia.png",
  "bakery": "images/food-categories/bakery.png",
  "breakfast": "images/food-categories/breakfast.png",
  "burger": "images/food-categories/burger.png",
  "chicken": "images/food-categories/chicken.png",
  "international": "images/food-categories/international.png",
  "moroccan": "images/food-categories/moroccan.png",
  "pizza": "images/food-categories/pizza.png",
  "sandwich": "images/food-categories/sandwich.png",
  "shawarma": "images/food-categories/shawarma.png",
  "sushi": "images/food-categories/sushi.png",
  "vegetarians": "images/food-categories/vegetarians.png"
};

const translations = {
  fr: { search_placeholder: "Rechercher un restaurant, un plat...", food_headline: "Envie d'un délicieux repas ? 🍕", food_sub: "Choisissez parmi les meilleurs restaurants de votre ville.", deliver_to: "Livrer à", choose_address: "Choisir mon adresse", restaurants_offers: "Restaurants & Offres", found: "{n} trouvé(s)", chip_all: "Tout", chip_top: "Mieux notés", chip_offers: "Offres", chip_near: "Près de vous", chip_free: "Livraison gratuite", chip_open: "Ouverts", sort_recommended: "Recommandés", sort_rating: "Mieux notés", sort_fast: "Plus rapides", sort_near: "Plus proches", sort_cheap: "Livraison moins chère", open: "Ouvert", closed: "Fermé", free_delivery: "Livraison gratuite", delivery_fee: "Livraison", offer_today: "Offre du jour", new_badge: "Nouveau", load_error: "Impossible de charger les restaurants.", retry: "Réessayer", no_results: "Aucun restaurant trouvé", no_results_sub: "Essayez de modifier vos filtres ou votre recherche.", reset: "Réinitialiser", geo_unsupported: "Géolocalisation non supportée.", geo_denied: "Impossible d'obtenir votre position.", pick_point: "Veuillez sélectionner un point sur la carte.", nav_home: "Accueil", nav_explore: "Explorer", nav_cart: "Panier", nav_profile: "Profil", our_services: "Nos services", quick_nav: "Navigation rapide", cat_food: "Food", cat_groceries: "Groceries", cat_shops: "Shops", cat_package: "Package", cat_para: "Parapharmacie", cat_extra: "Fleurs & Extra", s_para: "Para & Beauté", settings_title: "Paramètres", lang_label: "Langue", dark_mode: "Mode Sombre", profile_mgmt: "Profil", loyalty_points: "Points", dev_credit: "Premium Experience", filter_title: "Filtrer", filter_top: "Mieux notés", filter_fast: "Livraison rapide", filter_all: "Tous les restaurants", delivery_address: "Adresse de livraison", gps_current: "Position GPS actuelle", gps_sub: "Localiser automatiquement mon appareil", map_select: "Sélectionner sur la carte", map_sub: "Choisir l'emplacement manuellement", confirm_loc: "Valider cet emplacement", close: "Fermer", current_pos: "Position actuelle", chosen_pos: "Emplacement choisi" },
  ar: { search_placeholder: "ابحث عن مطعم أو وجبة...", food_headline: "هل تشتهي وجبة لذيذة؟ 🍕", food_sub: "اختر من أفضل مطاعم مدينتك.", deliver_to: "التوصيل إلى", choose_address: "اختر عنوانك", restaurants_offers: "المطاعم والعروض", found: "{n} نتيجة", chip_all: "الكل", chip_top: "الأعلى تقييماً", chip_offers: "العروض", chip_near: "قريب منك", chip_free: "توصيل مجاني", chip_open: "مفتوح الآن", sort_recommended: "موصى به", sort_rating: "الأعلى تقييماً", sort_fast: "الأسرع", sort_near: "الأقرب", sort_cheap: "الأرخص توصيلاً", open: "مفتوح", closed: "مغلق", free_delivery: "توصيل مجاني", delivery_fee: "التوصيل", offer_today: "عرض اليوم", new_badge: "جديد", load_error: "تعذر تحميل المطاعم.", retry: "إعادة المحاولة", no_results: "لم نجد أي مطعم", no_results_sub: "جرّب تعديل الفلاتر أو البحث.", reset: "إعادة ضبط", geo_unsupported: "تحديد الموقع غير مدعوم.", geo_denied: "تعذّر الحصول على موقعك.", pick_point: "الرجاء اختيار نقطة على الخريطة.", nav_home: "الرئيسية", nav_explore: "استكشاف", nav_cart: "السلة", nav_profile: "الملف الشخصي", our_services: "خدماتنا", quick_nav: "تنقل سريع", cat_food: "طعام", cat_groceries: "مؤونة", cat_shops: "متاجر", cat_package: "طرود", cat_para: "الصيدلية", cat_extra: "الورود وأخرى", s_para: "عناية وجمال", settings_title: "إعدادات التطبيق", lang_label: "اللغة", dark_mode: "الوضع المظلم", profile_mgmt: "إدارة الحساب", loyalty_points: "نقاط الولاء", dev_credit: "تجربة احترافية", filter_title: "تصفية", filter_top: "الأعلى تقييماً", filter_fast: "توصيل سريع", filter_all: "كل المطاعم", delivery_address: "عنوان التوصيل", gps_current: "الموقع الحالي GPS", gps_sub: "تحديد موقع جهازي تلقائياً", map_select: "اختر على الخريطة", map_sub: "اختيار الموقع يدوياً", confirm_loc: "تأكيد الموقع", close: "إغلاق", current_pos: "الموقع الحالي", chosen_pos: "الموقع المختار" },
  en: { search_placeholder: "Search for a restaurant, dish...", food_headline: "Craving a delicious meal? 🍕", food_sub: "Pick from the best restaurants in your city.", deliver_to: "Deliver to", choose_address: "Choose address", restaurants_offers: "Restaurants & Offers", found: "{n} found", chip_all: "All", chip_top: "Top rated", chip_offers: "Offers", chip_near: "Near you", chip_free: "Free delivery", chip_open: "Open now", sort_recommended: "Recommended", sort_rating: "Top rated", sort_fast: "Fastest", sort_near: "Nearest", sort_cheap: "Cheapest delivery", open: "Open", closed: "Closed", free_delivery: "Free delivery", delivery_fee: "Delivery", offer_today: "Today's offer", new_badge: "New", load_error: "Could not load restaurants.", retry: "Retry", no_results: "No restaurants found", no_results_sub: "Try changing your filters or search.", reset: "Reset", geo_unsupported: "Geolocation not supported.", geo_denied: "Couldn't get your location.", pick_point: "Please select a point on the map.", nav_home: "Home", nav_explore: "Explore", nav_cart: "Cart", nav_profile: "Profile", our_services: "Our Services", quick_nav: "Quick navigation", cat_food: "Food", cat_groceries: "Groceries", cat_shops: "Shops", cat_package: "Package", cat_para: "Parapharmacy", cat_extra: "Flowers & Extra", s_para: "Beauty & Care", settings_title: "Settings", lang_label: "Language", dark_mode: "Dark Mode", profile_mgmt: "Profile", loyalty_points: "Points", dev_credit: "Premium Experience", filter_title: "Filter", filter_top: "Top rated", filter_fast: "Fast delivery", filter_all: "All restaurants", delivery_address: "Delivery Address", gps_current: "Current GPS Position", gps_sub: "Locate my device automatically", map_select: "Select on Map", map_sub: "Choose the location manually", confirm_loc: "Confirm Location", close: "Close", current_pos: "Current position", chosen_pos: "Chosen location" }
};

let lang = (window.QuicklyCore ? QuicklyCore.getLang() : "fr").toLowerCase();
const t = key => translations[lang]?.[key] ?? translations.fr[key] ?? key;

function applyGlobalLanguage() {
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const v = translations[lang]?.[el.getAttribute("data-i18n")];
    if (v) el.textContent = v;
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach(el => {
    const v = translations[lang]?.[el.getAttribute("data-i18n-placeholder")];
    if (v) el.placeholder = v;
  });
  const root = document.documentElement;
  root.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  root.setAttribute("lang", lang);
}
applyGlobalLanguage();

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
const norm = s => String(s ?? "").toLowerCase().trim();

function validCoords(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

function distanceKm(a, b) {
  const R = 6371, rad = x => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function formatDistance(km) { return km < 1 ? Math.max(50, Math.round(km * 100) * 10) + " m" : km.toFixed(1) + " km"; }
function formatTime(v) { const s = String(v ?? "").trim(); if (!s) return ""; return /^\d+$/.test(s) ? s + " min" : s; }
function minutesOf(v) { const nums = String(v ?? "").match(/\d+/g); return nums ? Math.min(...nums.map(Number)) : Infinity; }

let toastTimer;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
}

const state = {
  restaurants: [], offers: new Map(), categories: [], selectedCats: new Set(),
  filters: new Set(), sort: "recommended", search: "", userPos: null,
  loaded: false, unsubs: []
};

{
  const lat = Number(localStorage.getItem("latitude"));
  const lng = Number(localStorage.getItem("longitude"));
  if (validCoords(lat, lng)) state.userPos = { lat, lng };
}

const CHIPS = [
  { key: "all", icon: "layers", label: "chip_all" },
  { key: "top", icon: "star", label: "chip_top" },
  { key: "offers", icon: "tag", label: "chip_offers" },
  { key: "near", icon: "locate", label: "chip_near" },
  { key: "free", icon: "bike", label: "chip_free" },
  { key: "open", icon: "door-open", label: "chip_open" }
];

const PREDICATES = {
  top: r => r.rating !== null && r.rating >= TOP_RATING,
  offers: r => r.hasOffer,
  free: r => r.free,
  open: r => r.isOpen,
  near: r => r.distance !== null && r.distance <= NEAR_KM
};

const SORTS = ["recommended", "rating", "fast", "near", "cheap"];
const SPLIT_CATS = /[•·,.&/|+]/;

/* ✅ دالة تقييم ذكية (محدثة لتقرأ أي شكل للبيانات من Firebase) */
function ratingOf(raw) {
  if (!raw) return null;
  let val = raw.ratingStats?.average ?? raw.rating ?? raw.averageRating ?? raw.avgRating ?? raw.ratingAverage ?? raw.rate ?? raw.stars ?? raw.score ?? raw.ratingValue ?? raw.reviewsRating;
  
  if (val && typeof val === 'object') {
    val = val.average ?? val.score ?? val.value ?? val.overall ?? val.rating ?? val.stars;
  }
  
  if (typeof val === 'string') {
    val = val.replace(',', '.');
    const match = val.match(/(\d+(\.\d+)?)/);
    if (match) val = match[0];
  }

  if (val === undefined || val === null || isNaN(parseFloat(val))) {
    for (const key in raw) {
      if (/rating|rate|star|score|review/i.test(key)) {
        let v = raw[key];
        if (v && typeof v === 'object') v = v.average ?? v.score ?? v.value ?? v.overall ?? v.rating;
        if (typeof v === 'string') {
          v = v.replace(',', '.');
          const match = v.match(/(\d+(\.\d+)?)/);
          if (match) v = match[0];
        }
        const n = parseFloat(v);
        if (Number.isFinite(n) && n > 0 && n <= 5) { val = n; break; }
      }
    }
  }
  const n = parseFloat(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/* ✅ دالة جلب عدد المقيمين */
function reviewsCountOf(raw) {
  if (!raw) return 0;
  let val = raw.reviewsCount ?? raw.ratingCount ?? raw.totalRatings ?? raw.reviewCount ?? raw.reviews ?? raw.ratings ?? raw.count ?? raw.ratingStats?.count;
  if (Array.isArray(val)) return val.length;
  if (val && typeof val === 'object') val = val.count ?? val.total ?? val.length;
  
  if (val === undefined || val === null) {
    for (const key in raw) {
      if (/review|rating|count/i.test(key)) {
         let v = raw[key];
         if (Array.isArray(v)) return v.length;
         if (typeof v === 'number') return v;
         if (v && typeof v === 'object' && (v.count || v.total)) return v.count || v.total;
      }
    }
  }
  const n = parseInt(val, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function enrich(raw) {
  const rating = ratingOf(raw);
  const reviewsCount = reviewsCountOf(raw);
  const feeRaw = raw.deliveryFee;
  const feeNum = feeRaw === "" || feeRaw == null ? NaN : Number(feeRaw);
  const free = raw.freeDelivery === true || String(feeRaw).toLowerCase() === "free" || feeNum === 0;
  const offer = state.offers.get(raw.id) || (raw.todayOffer === true ? t("offer_today") : "");
  const lat = Number(raw.location?.lat ?? raw.lat ?? raw.latitude);
  const lng = Number(raw.location?.lng ?? raw.lng ?? raw.longitude);
  const coords = validCoords(lat, lng) ? { lat, lng } : null;

  const tokens = new Set();
  (Array.isArray(raw.foodCategories) ? raw.foodCategories : []).forEach(c => tokens.add(norm(c)));
  [raw.category, raw.cuisine, raw.categoryName].forEach(v => {
    if (!v) return;
    tokens.add(norm(v));
    String(v).split(SPLIT_CATS).forEach(p => p.trim() && tokens.add(norm(p)));
  });

  return {
    id: raw.id, name: raw.name || "", image: raw.image || "", logo: raw.logo || "",
    categoryName: raw.categoryName || raw.cuisine || raw.category || "",
    keywords: Array.isArray(raw.searchKeywords) ? raw.searchKeywords : [],
    rating: rating,
    reviewsCount: reviewsCount,
    isOpen: raw.isOpen !== false,
    free, fee: Number.isFinite(feeNum) ? feeNum : null,
    offer, hasOffer: !!offer,
    time: formatTime(raw.deliveryTime), minutes: minutesOf(raw.deliveryTime),
    distance: coords && state.userPos ? distanceKm(state.userPos, coords) : null,
    tokens
  };
}

function matchesSearch(r, text) {
  if (!text) return true;
  return norm(r.name).includes(text) || norm(r.categoryName).includes(text) || r.keywords.some(k => norm(k).includes(text));
}

function matchesCategories(r) {
  if (!state.selectedCats.size) return true;
  if (state.categories.length === 0) return true; 
  return state.categories.some(c => state.selectedCats.has(c.slug) && (r.tokens.has(norm(c.slug)) || r.tokens.has(norm(c.name))));
}

const num = (v, fallback) => (v === null || v === undefined ? fallback : v);

function compare(a, b) {
  const byName = () => a.name.localeCompare(b.name);
  switch (state.sort) {
    case "rating": return num(b.rating, -1) - num(a.rating, -1) || (b.reviewsCount - a.reviewsCount) || byName();
    case "fast": return a.minutes - b.minutes || byName();
    case "near": return num(a.distance, Infinity) - num(b.distance, Infinity) || byName();
    case "cheap": {
      const fa = a.free ? 0 : num(a.fee, Infinity);
      const fb = b.free ? 0 : num(b.fee, Infinity);
      return fa - fb || byName();
    }
    default: return (b.isOpen - a.isOpen) || (b.hasOffer - a.hasOffer) || (num(b.rating, 0) - num(a.rating, 0)) || (b.reviewsCount - a.reviewsCount) || byName();
  }
}

const restaurantsContainer = $("restaurantsContainer");
const foodCategories = $("foodCategories");

function renderChips(counts) {
  $("filterChips").innerHTML = CHIPS.map(c => {
    const active = c.key === "all" ? state.filters.size === 0 : state.filters.has(c.key);
    const count = c.key === "all" ? null : counts[c.key];
    const empty = count === 0 ? " is-empty" : "";
    return `
      <button class="chip${active ? " active" : ""}${empty}" data-chip="${c.key}" type="button" aria-pressed="${active}">
        <i data-lucide="${c.icon}"></i><span>${esc(t(c.label))}</span>
        ${count === null || count === undefined ? "" : `<span class="chip-count">${count}</span>`}
      </button>`;
  }).join("");
  
  if(window.lucide) lucide.createIcons();
}

function renderSort() {
  const sel = $("sortSelect");
  sel.innerHTML = SORTS.map(s => `<option value="${s}">${esc(t("sort_" + s))}</option>`).join("");
  sel.value = state.sort;
}

function cardHtml(r, index) {
  const fav = isFavorite(r.id);
  const badges = [
    r.hasOffer ? `<span class="r-badge offer"><i data-lucide="tag"></i><span>${esc(r.offer)}</span></span>` : "",
    r.free ? `<span class="r-badge free"><i data-lucide="bike"></i><span>${esc(t("free_delivery"))}</span></span>` : ""
  ].join("");

  const rating = r.rating !== null ? `<span class="r-rating"><i data-lucide="star"></i>${r.rating.toFixed(1)} <small>(${r.reviewsCount})</small></span>` : `<span class="r-rating is-new">${esc(t("new_badge"))}</span>`;
  const feeTxt = r.free ? `<span class="free-txt"><i data-lucide="bike"></i>${esc(t("free_delivery"))}</span>` : r.fee !== null ? `<span><i data-lucide="bike"></i>${r.fee} DH</span>` : "";
  const dist = r.distance !== null ? `<span><i data-lucide="map-pin"></i>${formatDistance(r.distance)}</span>` : "";

  return `
    <article class="r-card${r.isOpen ? "" : " is-closed"}" data-id="${esc(r.id)}" tabindex="0" role="link" aria-label="${esc(r.name)}" style="animation-delay:${Math.min(index, 8) * 40}ms">
      <div class="r-media">
        <img class="r-img" loading="lazy" src="${esc(r.image || FALLBACK_IMG)}" alt="${esc(r.name)}">
        <div class="r-shade"></div>
        ${badges ? `<div class="r-badges">${badges}</div>` : ""}
        <button class="r-fav${fav ? " is-fav" : ""}" data-fav="${esc(r.id)}" type="button" aria-label="Favori">
          <i data-lucide="heart" ${fav ? 'style="fill: currentColor;"' : ''}></i>
        </button>
        ${r.time ? `<span class="r-time"><i data-lucide="clock"></i>${esc(r.time)}</span>` : ""}
        ${r.isOpen ? "" : `<div class="r-closed"><span>${esc(t("closed"))}</span></div>`}
        ${r.logo ? `<img class="r-logo" loading="lazy" src="${esc(r.logo)}" alt="">` : ""}
      </div>
      <div class="r-body${r.logo ? " has-logo" : ""}">
        <div class="r-title-row"><h3>${esc(r.name)}</h3>${rating}</div>
        ${r.categoryName ? `<p class="r-cats">${esc(r.categoryName)}</p>` : ""}
        <div class="r-meta">${feeTxt}${dist}<span class="r-status ${r.isOpen ? "open" : "closed"}">${esc(t(r.isOpen ? "open" : "closed"))}</span></div>
      </div>
    </article>`;
}

function renderSkeleton() {
  foodCategories.innerHTML = Array.from({ length: 6 }, () => `<div class="cat-skeleton skel"></div>`).join("");
  restaurantsContainer.innerHTML = Array.from({ length: 3 }, () => `
    <div class="r-skeleton"><div class="sk-img skel"></div><div class="sk-body"><div class="sk-line w60 skel"></div><div class="sk-line w40 skel"></div><div class="sk-line skel"></div></div></div>`).join("");
}

function render() {
  if (!state.loaded) return;
  if (state.restaurants.length === 0) return;

  const text = norm(state.search);
  const all = state.restaurants.map(enrich);
  const base = all.filter(r => matchesSearch(r, text) && matchesCategories(r));

  const counts = {};
  Object.keys(PREDICATES).forEach(k => { counts[k] = base.filter(PREDICATES[k]).length; });
  if (!state.userPos) counts.near = null;
  renderChips(counts);

  let list = base;
  state.filters.forEach(k => { list = list.filter(PREDICATES[k]); });
  list = [...list].sort(compare);

  $("restaurantsCountBadge").textContent = t("found").replace("{n}", list.length);
  $("sortSelect").value = state.sort;

  if (!list.length) {
    restaurantsContainer.innerHTML = `<div class="empty-state"><i data-lucide="search-x"></i><h3>${esc(t("no_results"))}</h3><p>${esc(t("no_results_sub"))}</p><button type="button" data-reset>${esc(t("reset"))}</button></div>`;
    if(window.lucide) lucide.createIcons();
    return;
  }
  
  restaurantsContainer.innerHTML = list.map(cardHtml).join("");
  if(window.lucide) lucide.createIcons(); 
}

function syncCategoryUi() { 
  document.querySelectorAll(".food-category").forEach(el => el.classList.toggle("active", state.selectedCats.has(el.dataset.category))); 
}

function resetAll() {
  state.filters.clear(); state.selectedCats.clear(); state.search = ""; state.sort = "recommended";
  $("searchInput").value = ""; $("searchClearBtn").classList.add("hidden"); syncCategoryUi(); render();
}

function requestPosition() {
  return new Promise(resolve => {
    if (state.userPos) return resolve(true);
    if (!navigator.geolocation) { toast(t("geo_unsupported")); return resolve(false); }
    navigator.geolocation.getCurrentPosition(
      pos => { state.userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude }; resolve(true); },
      () => { toast(t("geo_denied")); resolve(false); },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
    );
  });
}

$("filterChips").addEventListener("click", async e => {
  const btn = e.target.closest("[data-chip]");
  if (!btn) return;
  const key = btn.dataset.chip;
  if (key === "all") state.filters.clear();
  else if (state.filters.has(key)) state.filters.delete(key);
  else {
    if (key === "near" && !state.userPos) {
      btn.classList.add("is-loading");
      if (!await requestPosition()) { render(); return; }
    }
    state.filters.add(key);
  }
  render();
});

$("sortSelect").addEventListener("change", async e => {
  const value = e.target.value;
  if (value === "near" && !state.userPos) {
    if (!await requestPosition()) { $("sortSelect").value = state.sort; return; }
  }
  state.sort = value; render();
});

restaurantsContainer.addEventListener("click", e => {
  if (e.target.closest("[data-reset]")) { resetAll(); return; }
  const favBtn = e.target.closest("[data-fav]");
  if (favBtn) {
    e.stopPropagation();
    const on = toggleFavorite(favBtn.dataset.fav);
    favBtn.classList.toggle("is-fav", on);
    favBtn.innerHTML = `<i data-lucide="heart" ${on ? 'style="fill: currentColor;"' : ''}></i>`;
    if(window.lucide) lucide.createIcons();
    favBtn.classList.remove("pop"); void favBtn.offsetWidth; favBtn.classList.add("pop");
    return;
  }
  const card = e.target.closest(".r-card");
  if (card) window.location.href = `restaurant.html?id=${encodeURIComponent(card.dataset.id)}`;
});

restaurantsContainer.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.target.closest("[data-fav]")) return;
  const card = e.target.closest(".r-card");
  if (card) window.location.href = `restaurant.html?id=${encodeURIComponent(card.dataset.id)}`;
});

document.addEventListener("error", e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.classList.contains("r-logo")) { img.style.display = "none"; return; }
  if (img.dataset.fb === "1") return;
  if (img.closest(".r-media, .food-category, .s-item-row")) { img.dataset.fb = "1"; img.src = FALLBACK_IMG; }
}, true);

{
  const bar = $("filtersBar");
  const header = document.querySelector(".app-header");
  const root = document.documentElement;
  let hiddenPx = 0; // الجزء الذي يختفي من الهيدر عند التمرير

  /* ارتفاع الجزء الظاهر من الهيدر الثابت + ارتفاع شريط الفلاتر → متغيرات CSS */
  const syncStickyOffsets = () => {
    if (!header) return;
    hiddenPx = -parseFloat(getComputedStyle(header).top) || 0;
    root.style.setProperty("--sticky-header-h", Math.max(0, header.offsetHeight - hiddenPx) + "px");
    root.style.setProperty("--sticky-chips-h", bar.offsetHeight + "px");
  };
  syncStickyOffsets();
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(syncStickyOffsets);
    if (header) ro.observe(header);
    ro.observe(bar);
  }
  window.addEventListener("load", syncStickyOffsets);

  let ticking = false;
  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { bar.classList.toggle("is-stuck", window.scrollY > hiddenPx + 1); ticking = false; });
  }, { passive: true });
}

const searchInput = $("searchInput"), searchSuggestions = $("searchSuggestions"), searchClearBtn = $("searchClearBtn");
let debounceTimer;

function showSuggestions(text) {
  const matches = state.restaurants.map(enrich).filter(r => norm(r.name).includes(text)).slice(0, 5);
  if (!matches.length) { searchSuggestions.classList.add("hidden"); return; }
  searchSuggestions.innerHTML = matches.map(r => `<div class="s-item-row" data-name="${esc(r.name)}"><img src="${esc(r.image || FALLBACK_IMG)}" alt=""><span>${esc(r.name)}</span><small>${esc(r.categoryName)}</small></div>`).join("");
  searchSuggestions.classList.remove("hidden");
}

searchInput.addEventListener("input", e => {
  clearTimeout(debounceTimer);
  const value = e.target.value;
  searchClearBtn.classList.toggle("hidden", !value);
  debounceTimer = setTimeout(() => {
    state.search = value.trim(); render();
    if (state.search) showSuggestions(norm(state.search)); else searchSuggestions.classList.add("hidden");
  }, DEBOUNCE_MS);
});

searchInput.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } });
function runSearch() { state.search = searchInput.value.trim(); searchSuggestions.classList.add("hidden"); searchInput.blur(); render(); document.querySelector(".restaurants-section").scrollIntoView({ behavior: "smooth", block: "start" }); }
// الزر الأخير في شريط البحث أصبح زر الفلاتر (مثل index.html)؛ البحث يبقى بمفتاح Enter
if ($("searchActionBtn")) $("searchActionBtn").addEventListener("click", runSearch);

searchClearBtn.addEventListener("click", () => {
  searchInput.value = ""; state.search = ""; searchClearBtn.classList.add("hidden"); searchSuggestions.classList.add("hidden"); render(); searchInput.focus();
});

searchSuggestions.addEventListener("click", e => {
  const row = e.target.closest(".s-item-row");
  if (!row) return;
  searchInput.value = row.dataset.name; state.search = row.dataset.name; searchClearBtn.classList.remove("hidden"); searchSuggestions.classList.add("hidden"); render();
});

document.addEventListener("click", e => { if (!searchInput.contains(e.target) && !searchSuggestions.contains(e.target)) searchSuggestions.classList.add("hidden"); });

const sideDrawer = $("sideDrawer"), drawerOverlay = $("drawerOverlay");
function openDrawer() { markDrawerActive(); sideDrawer.classList.add("open"); drawerOverlay.classList.remove("hidden"); }
function closeDrawer() { sideDrawer.classList.remove("open"); drawerOverlay.classList.add("hidden"); }
$("menuToggleBtn").onclick = openDrawer; $("closeDrawerBtn").onclick = closeDrawer; drawerOverlay.onclick = closeDrawer;
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeDrawer(); } });

/* =========================================
   SHELL: الإعدادات + الفلاتر + الصفحة النشطة (نفس سلوك index.html)
   اللغة والوضع الليلي يديرهما core.js عبر #languageSelect و #darkModeToggle
========================================= */
{
  const settingsBtn = $("settingsBtn"), settingsModal = $("settingsModal"), closeSettingsModal = $("closeSettingsModal");
  const filterBtn = $("filterBtn"), filterModal = $("filterModal"), closeFilterModal = $("closeFilterModal");
  if (settingsBtn && settingsModal) {
    settingsBtn.onclick = () => settingsModal.classList.remove("hidden");
    if (closeSettingsModal) closeSettingsModal.onclick = () => settingsModal.classList.add("hidden");
  }
  if (filterBtn && filterModal) {
    filterBtn.onclick = () => filterModal.classList.remove("hidden");
    if (closeFilterModal) closeFilterModal.onclick = () => filterModal.classList.add("hidden");
  }
}

// تمييز الصفحة الحالية في القائمة الجانبية: food.html?category=package يميّز Package، وغير ذلك يميّز Food
function markDrawerActive() {
  const cat = new URLSearchParams(location.search).get("category");
  const items = [...document.querySelectorAll("#sideDrawer .drawer-item")];
  const selector = cat === "package" ? '[href*="category=package"]' : '[href="food.html?category=all"]';
  items.forEach(a => a.classList.toggle("active", a.matches(selector)));
}
markDrawerActive();

// تغيير اللغة من نافذة الإعدادات: نعيد تطبيق النصوص دون إعادة تحميل الصفحة
document.addEventListener("quickly:langchange", e => {
  lang = String((e.detail && e.detail.lang) || "fr").toLowerCase();
  applyGlobalLanguage();
  renderSort();
  syncLocationFromStorage();
  render();
  if (window.lucide) lucide.createIcons();
});

/* =========================================
   SERVICES STATUS — حالة الخدمات من لوحة الأدمن (settings/services)
   نفس المصدر المستخدم في script.js، مع نسخة محفوظة في localStorage
   حتى لا تُفقد الحالة أثناء التنقل بين الصفحات قبل وصول Firestore.
   المفاتيح food / shops / extra اختيارية (القيمة الافتراضية: مفعّلة).
========================================= */
const SERVICES_CACHE_KEY = "blink_services_state";
const SERVICE_PAUSED_MSG = {
  fr: "Ce service est temporairement indisponible.",
  ar: "هذه الخدمة متوقفة مؤقتاً.",
  en: "This service is temporarily unavailable."
};
const serviceState = { food: true, groceries: true, shops: true, package: true, parapharmacy: true, extra: true };
const SERVICE_TARGETS = {
  food: { sel: ['.drawer-item[href="food.html?category=all"]'] },
  groceries: { sel: ['.drawer-item[href^="groceries.html"]'] },
  shops: { sel: ['.drawer-item[href="shops.html"]'] },
  package: { sel: ['.drawer-item[href*="category=package"]'] },
  parapharmacy: { sel: ['.drawer-item[href*="category=para"]'] },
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

// منع الدخول إلى هذه الصفحة نفسها إن كانت خدمتها متوقفة (Food أو Package أو Para)
function guardCurrentPage() {
  const cat = new URLSearchParams(location.search).get("category");
  let key = "food";
  if (cat === "package") key = "package";
  else if (cat === "para" || cat === "parapharmacy") key = "parapharmacy";
  if (serviceState[key] === false) location.replace("index.html");
}

try {
  const saved = JSON.parse(localStorage.getItem(SERVICES_CACHE_KEY) || "null");
  if (saved && typeof saved === "object") Object.keys(serviceState).forEach(k => { if (saved[k] === false) serviceState[k] = false; });
} catch (_) { /* ignore */ }
applyServiceState();
guardCurrentPage();

// اعتراض النقرات في مرحلة capture: يمنع الانتقال حتى لو كان الرابط مكتوباً في HTML
document.addEventListener("click", e => {
  for (const key of Object.keys(SERVICE_TARGETS)) {
    if (serviceState[key] !== false) continue;
    const hit = serviceElements(key).find(el => el.contains(e.target));
    if (hit) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toast(SERVICE_PAUSED_MSG[lang] || SERVICE_PAUSED_MSG.fr);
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

// ✅ تحديث دالة تصنيفات الطعام لتستخدم الصور المحلية وتفلتر التكرار والفئات الفارغة
function renderCategories(rows) {
  state.categories = [];
  const seenCats = new Set();
  const seenImgs = new Set();

  rows.forEach(item => {
    if (item.active === false) return;

    const name = (item.name || "").trim();
    const slug = String(item.slug || item._docId).toLowerCase().trim();
    const normName = name.toLowerCase().trim();

    // 1. إزالة الفئات المكررة (الكل / Tout)
    if (['tout', 'all', 'الكل'].includes(slug) || ['tout', 'all', 'الكل'].includes(normName)) return;

    // 2. البحث عن الصورة المحلية
    let imgSrc = customCategoryIcons[slug] || customCategoryIcons[normName];

    // 3. تجاهل الفئات التي ليس لديها صورة محلية
    if (!imgSrc) return;

    // 4. منع التكرار
    if (seenCats.has(slug) || seenCats.has(normName) || seenImgs.has(imgSrc)) return;

    seenCats.add(slug);
    seenCats.add(normName);
    seenImgs.add(imgSrc);

    state.categories.push({
      slug: String(item.slug || item._docId),
      name: name,
      image: imgSrc
    });
  });

  // 5. إرجاع الصور
  foodCategories.innerHTML = state.categories.map(c => `
    <button class="food-category" type="button" data-category="${esc(c.slug)}">
      <img loading="lazy" src="${esc(c.image)}" alt="${esc(c.name)}" onerror="this.closest('.food-category').style.display='none';">
      <span>${esc(c.name)}</span>
    </button>
  `).join("");

  syncCategoryUi();
  if (state.loaded) render();
}

// الفئات تتغير نادراً: تُعرض من الكاش فوراً وتُحدَّث في الخلفية عند الحاجة
function loadCategories() {
  return swr("foodCategories:plain20", async () => {
    const snap = await getDocs(query(collection(db, "foodCategories"), limit(20)));
    return snap.docs.map(d => ({ _docId: d.id, ...d.data() }));
  }, {
    ttl: TTL.categories,
    maxAge: MAX_AGE,
    onData: rows => renderCategories(rows),
    onError: err => {
      console.error("Categories error:", err);
      foodCategories.innerHTML = "";
    }
  });
}

foodCategories.addEventListener("click", e => {
  const el = e.target.closest(".food-category");
  if (!el) return;
  const slug = el.dataset.category;
  if (state.selectedCats.has(slug)) state.selectedCats.delete(slug); else state.selectedCats.add(slug);
  syncCategoryUi(); render();
});

function loadOffers() {
  return swr("offers:20", async () => {
    const snap = await getDocs(query(collection(db, "offers"), limit(20)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }, {
    ttl: TTL.offers,
    maxAge: MAX_AGE,
    onData: rows => {
      state.offers.clear();
      rows.forEach(o => {
        if (o.active === false || !o.restaurantId || state.offers.has(o.restaurantId)) return;
        state.offers.set(o.restaurantId, o.title || t("offer_today"));
      });
      if (state.loaded) render();
    },
    onError: err => console.warn("Offers error:", err)
  });
}

// حالة مفتوح/مغلق تتغير، لذلك المدة قصيرة (دقيقة) مع تحديث تلقائي عند العودة للصفحة
function loadRestaurants() {
  return swr("restaurants:50", async () => {
    const snap = await getDocs(query(collection(db, "restaurants"), limit(50)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }, {
    ttl: TTL.restaurants,
    maxAge: MAX_AGE,
    onData: rows => {
      state.restaurants = rows;
      if (rows.length === 0) {
        restaurantsContainer.innerHTML = `<div class="empty-state"><h3>${esc(t("no_results"))}</h3></div>`;
        return;
      }
      if (state.loaded) render();
    },
    onError: err => {
      console.error("Restaurants error:", err);
      restaurantsContainer.innerHTML = `<div class="empty-state"><h3>${esc(t("load_error"))}</h3><button type="button" data-retry-restaurants>${esc(t("retry"))}</button></div>`;
    }
  });
}

restaurantsContainer.addEventListener("click", e => {
  if (!e.target.closest("[data-retry-restaurants]")) return;
  renderSkeleton();
  loadCategories();
  loadOffers();
  loadRestaurants();
});

// عند العودة إلى الصفحة (من تبويب آخر أو من الخلف) نحدّث إن انتهت مدة الكاش
function refreshIfStale() {
  loadOffers();
  loadRestaurants();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshIfStale(); });
window.addEventListener("pageshow", e => { if (e.persisted) refreshIfStale(); });

/* =========================================
   DELIVER TO — نظام index.html الموحَّد
   الزر <a href="addresses.html"> يفتح نفس صفحة العناوين المعتمدة في index.html.
   هذه الصفحة لا تكتب أي مفتاح عناوين: تقرأ فقط ما تحفظه addresses.html
   (selectedAddress / latitude / longitude) مثل index.html تماماً.
========================================= */
const currentLocation = $("currentLocation");

function syncLocationFromStorage() {
  currentLocation.textContent = localStorage.getItem("selectedAddress") || t("choose_address");
  const lat = parseFloat(localStorage.getItem("latitude"));
  const lng = parseFloat(localStorage.getItem("longitude"));
  if (validCoords(lat, lng)) state.userPos = { lat, lng };
}
syncLocationFromStorage();

// العودة من addresses.html (bfcache) أو تغيير العنوان من تبويب/صفحة أخرى
window.addEventListener("pageshow", e => { if (e.persisted) { syncLocationFromStorage(); render(); } });
window.addEventListener("storage", e => {
  if (["selectedAddress", "latitude", "longitude"].includes(e.key)) { syncLocationFromStorage(); render(); }
});

// زر الحساب لم يعد في الهيدر الموحَّد (الحساب متاح من الشريط السفلي والإعدادات)؛ نُبقي الكود محمياً من العنصر المفقود
const profileBtn = $("profileBtn");
if (profileBtn) {
  profileBtn.onclick = () => { window.location.href = "profile.html"; };
  onAuthStateChanged(auth, user => { 
    profileBtn.innerHTML = user && user.photoURL ? `<img src="${esc(user.photoURL)}" alt="">` : `<i data-lucide="user"></i>`;
    if(window.lucide) lucide.createIcons();
  });
}

function updateCartBadge() {
  const el = $("cartBadgeCount");
  let n = 0; try { n = getCartCount(); } catch (_) {}
  el.textContent = n > 99 ? "99+" : n; el.style.display = n > 0 ? "flex" : "none";
}
window.addEventListener(CART_EVENT, updateCartBadge); window.addEventListener("storage", updateCartBadge);

async function applyUrlParams() {
  const params = new URLSearchParams(location.search);
  const cat = params.get("category");
  if (cat && cat !== "all") { const found = state.categories.find(c => norm(c.slug) === norm(cat)); if (found) state.selectedCats.add(found.slug); }
  const filter = params.get("filter");
  if (filter && PREDICATES[filter]) { if (filter !== "near" || await requestPosition()) state.filters.add(filter); }
  const sort = params.get("sort");
  if (sort === "rating") state.filters.add("top");
  if (sort === "fast") state.sort = "fast";
  if (sort === "near" && await requestPosition()) state.sort = "near";
}

async function init() {
  renderSkeleton(); renderSort(); renderChips({}); updateCartBadge();
  
  state.loaded = true; 
  
  loadCategories();
  loadOffers();
  loadRestaurants();
  
  applyUrlParams();
  syncCategoryUi();
  
  if(window.lucide) lucide.createIcons();
}
init();
