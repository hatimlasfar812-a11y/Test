import {
  CATEGORY_TREE,
  fetchAllProducts,
  bindCartBadge,
  showToast,
  addProductToCart,
} from "./hypermarket-core.js";

import { getCart, addToCart, clearCart, CART_EVENT } from "./cart.js";
import { db } from "./firebase.js";
import {
  collection, query, where, limit, getDocs,
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* =====================================================================
   CONSTANTES
===================================================================== */
const STORE_NAME = "Carrefour";                       // نفس الاسم المستعمل سابقاً مع fetchAllProducts
const STORE_REF = { id: "carrefour", name: "Carrefour" };
const WISH_KEY = "carrefour_wishlist";                // نفس المفتاح السابق (المفضلة المحفوظة لا تضيع)
const MINE_KEY = "carrefour_my_products";
const MINE_MAX = 60;
const ROW_SIZE = 12;                                  // عدد المنتجات في كل صف أفقي
const BATCH = 24;                                     // حجم الدفعة في القوائم الطويلة
const POP_FIELDS = ["popularity", "popular", "salesCount", "ordersCount", "orderCount", "soldCount", "sold"];
const UNIT_FIELDS = ["unit", "weight", "size", "volume", "format", "packaging"];
const PLACEHOLDER_IMG = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="#f4f6f5"/><g fill="none" stroke="#b8c2bd" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M92 120h116l-10 98H102z"/><path d="M122 120c0-20 12-34 28-34s28 14 28 34"/></g></svg>'
);

/* =====================================================================
   TRADUCTIONS
===================================================================== */
const translations = {
  fr: {
    deliver_to: "Livrer à", search_placeholder: "Rechercher un produit...", choose_address: "Choisir mon adresse",
    hero_subtitle: "Vos courses livrées chez vous", open: "Ouvert", closed: "Fermé", free: "Gratuite",
    store_info: "Informations du magasin", delivery_time: "Délai de livraison", delivery_fee: "Frais de livraison",
    status: "Statut", address: "Adresse", phone: "Téléphone",
    categories: "Catégories", sort_relevance: "Trier : Pertinence",
    sort_price_asc: "Prix croissant", sort_price_desc: "Prix décroissant", sort_name: "Nom (A-Z)",
    nav_home: "Accueil", nav_explore: "Explorer", nav_cart: "Panier", nav_profile: "Profil",
    nav_promo: "Promotions", nav_fav: "Favoris", nav_new: "Nouveautés", nav_mine: "Mes produits", nav_orders: "Mes commandes",
    sec_promo: "Promotions", sec_fav: "Produits favoris", sec_popular: "Les plus populaires",
    sec_reco: "Produits recommandés", sec_new: "Nouveautés",
    see_all: "Voir tout", all: "Tout", back: "Retour", aisle: "Rayon",
    add: "Ajouter", add_to_cart: "Ajouter au panier", view_cart: "Voir le panier", added: "Ajouté au panier",
    unavailable: "Indisponible.", cart_conflict: "Panier contient d'autres articles.", soon: "Bientôt disponible !",
    fav_added: "Ajouté aux favoris", fav_removed: "Retiré des favoris",
    out_of_stock: "Épuisé", new_badge: "Nouveau",
    results_all: "Voir tous les résultats", search_for: "Résultats pour", search_none: "Aucun résultat",
    search_none_hint: "Essayez un autre mot ou vérifiez l’orthographe.", loading: "Chargement…",
    fav_empty: "Aucun favori pour le moment", fav_empty_hint: "Touchez le cœur d’un produit pour le retrouver ici.",
    mine_empty: "Rien ici pour l’instant", mine_empty_hint: "Les produits que vous ajoutez au panier apparaîtront ici.",
    list_empty: "Aucun produit dans cette section", list_empty_hint: "Revenez plus tard ou explorez d’autres rayons.",
    store_empty: "Aucun produit disponible pour le moment", go_home: "Retour à l’accueil",
    error_title: "Impossible de charger les produits", error_hint: "Vérifiez votre connexion puis réessayez.",
    offline_hint: "Vous êtes hors ligne. Vérifiez votre connexion.", retry: "Réessayer",
    drawer_promo: "Promotions & Offres", drawer_orders: "Mes Commandes",
    drawer_categories: "Rayons Carrefour", drawer_catalogue: "Catalogue de la Semaine",
    drawer_rewards: "Carte de Fidélité", drawer_settings: "Paramètres", drawer_support: "Aide & Support",
    settings_title: "Paramètres", settings_lang: "Langue", settings_dark: "Mode Sombre",
    products_count: "produits", no_results: "Aucun produit trouvé.",
      cat_food: "Food", cat_groceries: "Groceries", cat_package: "Package", cat_shops: "Shops",
      s_para: "Para & Beauté", our_services: "Nos services",
      profile_mgmt: "Profil", loyalty_points: "Points", dev_credit: "Premium Experience"
  },
  ar: {
    deliver_to: "التوصيل إلى", search_placeholder: "البحث عن منتج...", choose_address: "اختر عنوانك",
    hero_subtitle: "مشترياتك توصل لبابك", open: "مفتوح", closed: "مغلق", free: "مجاني",
    store_info: "معلومات المتجر", delivery_time: "مدة التوصيل", delivery_fee: "رسوم التوصيل",
    status: "الحالة", address: "العنوان", phone: "الهاتف",
    categories: "الأقسام", sort_relevance: "ترتيب: الصلة",
    sort_price_asc: "السعر: الأقل أولاً", sort_price_desc: "السعر: الأعلى أولاً", sort_name: "الاسم (أ-ي)",
    nav_home: "الرئيسية", nav_explore: "استكشاف", nav_cart: "السلة", nav_profile: "الملف",
    nav_promo: "العروض", nav_fav: "المفضلة", nav_new: "الجديد", nav_mine: "منتجاتي", nav_orders: "طلباتي",
    sec_promo: "العروض", sec_fav: "منتجاتك المفضلة", sec_popular: "الأكثر شعبية",
    sec_reco: "منتجات مقترحة", sec_new: "وصل حديثاً",
    see_all: "عرض الكل", all: "الكل", back: "رجوع", aisle: "قسم",
    add: "إضافة", add_to_cart: "أضف إلى السلة", view_cart: "عرض السلة", added: "تمت الإضافة إلى السلة",
    unavailable: "غير متوفر.", cart_conflict: "السلة تحتوي على منتجات أخرى.", soon: "قريباً !",
    fav_added: "أضيف إلى المفضلة", fav_removed: "أزيل من المفضلة",
    out_of_stock: "نفد المخزون", new_badge: "جديد",
    results_all: "عرض كل النتائج", search_for: "نتائج البحث عن", search_none: "لا توجد نتائج",
    search_none_hint: "جرّب كلمة أخرى أو تحقق من الإملاء.", loading: "جارٍ التحميل…",
    fav_empty: "لا توجد منتجات مفضلة بعد", fav_empty_hint: "اضغط على القلب في أي منتج لتجده هنا.",
    mine_empty: "لا شيء هنا حالياً", mine_empty_hint: "المنتجات التي تضيفها إلى السلة ستظهر هنا.",
    list_empty: "لا توجد منتجات في هذا القسم", list_empty_hint: "عد لاحقاً أو تصفح أقساماً أخرى.",
    store_empty: "لا توجد منتجات متاحة حالياً", go_home: "العودة للرئيسية",
    error_title: "تعذر تحميل المنتجات", error_hint: "تحقق من اتصالك بالإنترنت ثم أعد المحاولة.",
    offline_hint: "أنت غير متصل بالإنترنت. تحقق من اتصالك.", retry: "إعادة المحاولة",
    drawer_promo: "العروض والتخفيضات", drawer_orders: "طلباتي",
    drawer_categories: "أقسام كارفور", drawer_catalogue: "كتالوج الأسبوع",
    drawer_rewards: "بطاقة الولاء", drawer_settings: "الإعدادات", drawer_support: "المساعدة والدعم",
    settings_title: "الإعدادات", settings_lang: "اللغة", settings_dark: "الوضع المظلم",
    products_count: "منتجات", no_results: "لا توجد منتجات.",
      cat_food: "طعام", cat_groceries: "مؤونة", cat_package: "طرود", cat_shops: "متاجر",
      s_para: "عناية وجمال", our_services: "خدماتنا",
      profile_mgmt: "إدارة الحساب", loyalty_points: "نقاط الولاء", dev_credit: "تجربة احترافية"
  },
  en: {
    deliver_to: "Deliver to", search_placeholder: "Search for a product...", choose_address: "Choose address",
    hero_subtitle: "Groceries delivered to your door", open: "Open", closed: "Closed", free: "Free",
    store_info: "Store information", delivery_time: "Delivery time", delivery_fee: "Delivery fee",
    status: "Status", address: "Address", phone: "Phone",
    categories: "Categories", sort_relevance: "Sort: Relevance",
    sort_price_asc: "Price: Low to High", sort_price_desc: "Price: High to Low", sort_name: "Name (A-Z)",
    nav_home: "Home", nav_explore: "Explore", nav_cart: "Cart", nav_profile: "Profile",
    nav_promo: "Promotions", nav_fav: "Favorites", nav_new: "New", nav_mine: "My products", nav_orders: "My orders",
    sec_promo: "Promotions", sec_fav: "Your favorites", sec_popular: "Most popular",
    sec_reco: "Recommended for you", sec_new: "New arrivals",
    see_all: "See all", all: "All", back: "Back", aisle: "Aisle",
    add: "Add", add_to_cart: "Add to cart", view_cart: "View cart", added: "Added to cart",
    unavailable: "Unavailable.", cart_conflict: "Your cart contains other items.", soon: "Coming soon!",
    fav_added: "Added to favorites", fav_removed: "Removed from favorites",
    out_of_stock: "Out of stock", new_badge: "New",
    results_all: "See all results", search_for: "Results for", search_none: "No results",
    search_none_hint: "Try another word or check the spelling.", loading: "Loading…",
    fav_empty: "No favorites yet", fav_empty_hint: "Tap the heart on a product to find it here.",
    mine_empty: "Nothing here yet", mine_empty_hint: "Products you add to your cart will appear here.",
    list_empty: "No products in this section", list_empty_hint: "Come back later or explore other aisles.",
    store_empty: "No products available right now", go_home: "Back to home",
    error_title: "Could not load products", error_hint: "Check your connection and try again.",
    offline_hint: "You are offline. Check your connection.", retry: "Try again",
    drawer_promo: "Promotions & Offers", drawer_orders: "My Orders",
    drawer_categories: "Carrefour Aisles", drawer_catalogue: "Weekly Catalogue",
    drawer_rewards: "Loyalty Card", drawer_settings: "Settings", drawer_support: "Help & Support",
    settings_title: "Settings", settings_lang: "Language", settings_dark: "Dark Mode",
    products_count: "products", no_results: "No products found.",
      cat_food: "Food", cat_groceries: "Groceries", cat_package: "Package", cat_shops: "Shops",
      s_para: "Beauty & Care", our_services: "Our Services",
      profile_mgmt: "Profile", loyalty_points: "Points", dev_credit: "Premium Experience"
  }
};

let currentLang = QuicklyCore.getLang();
const t = (key) => translations[currentLang]?.[key] ?? translations.fr[key] ?? key;

/* =====================================================================
   UTILITAIRES
===================================================================== */
const $ = (id) => document.getElementById(id);
const icons = () => { try { window.lucide?.createIcons(); } catch (_) { /* ignore */ } };
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const fmt = (n) => `${Number(n).toFixed(2)} DH`;

// تطبيع النص للبحث: حروف صغيرة، بدون تشكيل/لكنات، توحيد الألف والياء والتاء المربوطة
const norm = (s) => String(s ?? "")
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, "")
  .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .trim();

function readList(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch (_) { return []; }
}
function writeList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch (_) { /* mode privé */ }
}

const I = {
  plus: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>',
  heart: '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
  chev: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
};

/* =====================================================================
   ÉTAT
===================================================================== */
let catalog = [];
let byId = new Map();
let catItems = {};
let catKeys = [];
let promoList = [], newList = [], popList = [];
let ready = false, loadFailed = false, homeBuilt = false;

const cartQty = new Map();
let wishIds = readList(WISH_KEY);
let wishSet = new Set(wishIds);
let mineIds = readList(MINE_KEY);

let cur = { name: "", arg: "" };
let homeScroll = 0;
let pendingAnchor = null;
let navDepth = (history.state && history.state.d) || 0;
let activeNav = null;
let sheetId = null;

const lst = { base: [], items: [], shown: 0, sort: "default", io: null, meta: null };

const homeView = $("homeView");
const listView = $("listView");
const navEl = $("storeNav");
const searchInput = $("globalSearchInput");
const searchClear = $("searchClear");
const searchDrop = $("searchDropdown");

const cartBadgeEl = $("cartBadgeCount");
if (cartBadgeEl) bindCartBadge(cartBadgeEl);

/* =====================================================================
   LANGUE
===================================================================== */
function applyLanguage(lang) {
  currentLang = lang; // التخزين والاتجاه يديرهما core.js
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.getAttribute("data-i18n")); });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => { el.placeholder = t(el.getAttribute("data-i18n-placeholder")); });
  renderLocation();
  renderStoreCard();
  if (ready) { homeBuilt = false; route(); }
}
document.addEventListener("quickly:langchange", (e) => applyLanguage(e.detail.lang));

/* =====================================================================
   ADRESSE (نفس نظام باقي الصفحات: addresses.html + localStorage.selectedAddress)
===================================================================== */
function renderLocation() {
  const el = $("locationText");
  if (!el) return;
  let addr = "";
  try { addr = localStorage.getItem("selectedAddress") || ""; } catch (_) { /* ignore */ }
  el.textContent = addr || t("choose_address");
}
window.addEventListener("pageshow", (e) => { if (e.persisted) renderLocation(); });
window.addEventListener("storage", (e) => {
  if (e.key === "selectedAddress") renderLocation();
  if (e.key === WISH_KEY) { wishIds = readList(WISH_KEY); wishSet = new Set(wishIds); syncHearts(); updateFavCount(); }
});

/* =====================================================================
   FICHE MAGASIN (القيم الافتراضية = القيم السابقة؛ تُستبدل ببيانات Firebase إن وُجدت)
===================================================================== */
const storeInfo = {
  name: "Carrefour Oujda", rating: 4.5, eta: "30-50 min", fee: "10 DH",
  open: true, logo: "", address: "", phone: "",
};

function renderStoreCard() {
  const s = storeInfo;
  $("storeName").textContent = s.name;
  const chip = $("storeRatingChip");
  if (chip) chip.hidden = !(s.rating > 0);
  $("storeRating").textContent = s.rating > 0 ? Number(s.rating).toFixed(1) : "";
  $("storeEta").textContent = s.eta;
  $("storeFee").textContent = s.fee === "free" ? t("free") : s.fee;
  const pill = $("storeStatus");
  pill.classList.toggle("is-open", s.open);
  pill.classList.toggle("is-closed", !s.open);
  $("storeStatusText").textContent = s.open ? t("open") : t("closed");
  if (s.logo) $("storeLogo").src = s.logo;
}

async function loadStoreInfo() {
  const names = ["Carrefour Oujda", "Carrefour"];
  for (const col of ["stores", "restaurants"]) {
    try {
      const snap = await getDocs(query(collection(db, col), where("name", "in", names), limit(1)));
      if (snap.empty) continue;
      applyStoreDoc(snap.docs[0].data());
      return;
    } catch (_) { /* لا صلاحية/لا اتصال: نبقي القيم الافتراضية */ }
  }
}

function applyStoreDoc(d) {
  const s = storeInfo;
  if (typeof d.name === "string" && d.name.trim()) s.name = d.name.trim();
  const rating = Number(d.rating ?? d.averageRating ?? d.avgRating);
  if (Number.isFinite(rating) && rating > 0) s.rating = rating;
  if (d.deliveryTime) s.eta = String(d.deliveryTime);
  const feeNum = Number(d.deliveryFee);
  const hasFee = d.deliveryFee !== undefined && d.deliveryFee !== null && d.deliveryFee !== "" && Number.isFinite(feeNum);
  if (d.freeDelivery === true || (hasFee && feeNum === 0)) s.fee = "free";
  else if (hasFee) s.fee = `${feeNum} DH`;
  if (typeof d.isOpen === "boolean") s.open = d.isOpen;
  if (typeof d.logo === "string" && d.logo.trim()) s.logo = d.logo.trim();
  s.address = String(d.address || d.street || d.city || "");
  s.phone = String(d.phone || "");
  renderStoreCard();
}

function openInfoSheet() {
  const s = storeInfo;
  const row = (label, val, cls = "") => `<div class="info-row"><span>${esc(label)}</span><b class="${cls}">${esc(val)}</b></div>`;
  $("infoBody").innerHTML = `<div class="info-sheet"><h2>${esc(t("store_info"))}</h2>
    ${row(t("status"), s.open ? t("open") : t("closed"), s.open ? "is-open" : "is-closed")}
    ${row(t("delivery_time"), s.eta)}
    ${row(t("delivery_fee"), s.fee === "free" ? t("free") : s.fee)}
    ${s.address ? row(t("address"), s.address) : ""}
    ${s.phone ? row(t("phone"), s.phone) : ""}</div>`;
  showSheet($("infoSheet"));
}

/* =====================================================================
   PRÉPARATION DU CATALOGUE
   (منطق التصنيف isCategoryMatch محفوظ كما كان)
===================================================================== */
function isCategoryMatch(pCat, pName, uiKey, uiLabel) {
  const cat = (pCat || "").toLowerCase();
  const name = (pName || "").toLowerCase();
  const label = (uiLabel || "").toLowerCase();

  if (label.includes("fruit") || label.includes("légume")) return cat.includes("fruit") || cat.includes("légume") || cat.includes("agrume") || name.includes("kiwi") || name.includes("pomme") || name.includes("banane") || name.includes("citron") || name.includes("orange") || name.includes("tomate");
  if (label.includes("viande") || label.includes("volaille")) return (cat.includes("viande") || cat.includes("volaille") || name.includes("viande") || name.includes("poulet") || name.includes("bœuf")) && !cat.includes("poisson") && !name.includes("poisson");
  if (label.includes("poisson")) return cat.includes("poisson") || cat.includes("saumon") || name.includes("poisson") || name.includes("saumon");
  if (label.includes("laitier") || label.includes("crémerie")) return (cat.includes("lait") || cat.includes("yaourt") || cat.includes("œuf") || name.includes("lait") || name.includes("yaourt")) && !cat.includes("fromage") && !name.includes("fromage");
  if (label.includes("fromage")) return cat.includes("fromagerie") || cat.includes("fromage") || name.includes("fromage") || name.includes("jben");
  if (label.includes("hygiène") || label.includes("beauté") || label.includes("hygiene")) return cat.includes("dentifrice") || cat.includes("hygiène") || cat.includes("beauté") || name.includes("dentifrice") || name.includes("savon");
  if (label.includes("boisson") || label.includes("eau")) return cat.includes("eau") || cat.includes("boisson") || cat.includes("jus") || name.includes("eau") || name.includes("jus");
  if (label.includes("pain") || label.includes("boulangerie") || label.includes("pâtisserie")) return cat.includes("pain") || cat.includes("baguette") || cat.includes("viennoiserie") || name.includes("pain") || name.includes("croissant");
  if (label.includes("surgelé") || label.includes("glace")) return cat.includes("glacée") || cat.includes("surgelé") || name.includes("glace") || name.includes("frite");
  if (label.includes("maison") || label.includes("accessoire") || label.includes("bazar")) return cat.includes("vaisselle") || cat.includes("écouteur") || name.includes("assiette") || name.includes("écouteur");
  if (label.includes("épicerie") || label.includes("epicerie")) return cat.includes("huile") || cat.includes("biscuit") || cat.includes("café") || name.includes("huile") || name.includes("biscuit");
  if (label.includes("entretien") || label.includes("nettoyage")) return cat.includes("lessive") || cat.includes("nettoyant") || name.includes("lessive") || name.includes("nettoyant");
  if (label.includes("animalerie")) return cat.includes("animalerie") || name.includes("whiskas") || name.includes("chat");

  return cat === label;
}

function popScore(p) {
  for (const k of POP_FIELDS) { const n = Number(p[k]); if (n > 0) return n; }
  return 0;
}

function unitOf(p) {
  for (const k of UNIT_FIELDS) {
    const v = p[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && v > 0) return String(v);
  }
  return "";
}

function prepareCatalog(raw) {
  const entries = Object.entries(CATEGORY_TREE);
  catalog = (raw || []).filter(Boolean);
  byId = new Map();
  catItems = {};
  entries.forEach(([k]) => { catItems[k] = []; });

  for (const p of catalog) {
    byId.set(String(p.id), p);
    const price = p.price == null ? NaN : Number(p.price);
    const old = p.originalPrice == null ? NaN : Number(p.originalPrice);
    p._price = Number.isFinite(price) ? price : null;
    p._old = Number.isFinite(old) ? old : null;
    p._disc = p._price != null && p._old != null && p._old > p._price ? Math.round((1 - p._price / p._old) * 100) : 0;
    p._promo = p._disc >= 1;
    p._out = p.stockStatus === "out_of_stock";
    p._name = norm(p.name);
    p._n = norm(`${p.name || ""} ${p.category || ""} ${p.searchText || ""}`);
    p._pop = popScore(p);
    p._cats = [];
    for (const [k, def] of entries) {
      if (isCategoryMatch(p.category, p.name, k, def.label)) { p._cats.push(k); catItems[k].push(p); }
    }
  }

  catKeys = entries.map(([k]) => k).filter((k) => catItems[k].length > 0);
  promoList = catalog.filter((p) => p._promo).sort((a, b) => b._disc - a._disc);
  newList = catalog.filter((p) => p.isNew);
  popList = catalog.filter((p) => p._pop > 0 && !p._out).sort((a, b) => b._pop - a._pop);
  searchCache.clear();
}

const inStockFirst = (items) => [...items.filter((p) => !p._out), ...items.filter((p) => p._out)];

async function loadCatalog() {
  loadFailed = false;
  ready = false;
  route();
  try {
    const raw = await fetchAllProducts(STORE_NAME);
    prepareCatalog(raw);
    ready = true;
    homeBuilt = false;
    updateNav();
    refreshCartMap();
    route();
    if (searchInput.value.trim()) renderSearchDrop(searchInput.value);
  } catch (err) {
    console.error("Erreur chargement Carrefour:", err);
    loadFailed = true;
    route();
  }
}
window.addEventListener("online", () => { if (loadFailed) loadCatalog(); });

/* =====================================================================
   PANIER / FAVORIS / HISTORIQUE
===================================================================== */
function refreshCartMap() {
  cartQty.clear();
  try { getCart().forEach((i) => cartQty.set(String(i.id), Number(i.quantity) || 0)); } catch (_) { /* ignore */ }
}

function addProduct(id) {
  const p = byId.get(id);
  if (!p || p.price == null || p.stockStatus === "out_of_stock") return showToast(t("unavailable"), "error");
  const result = addProductToCart(p, STORE_REF);
  if (result === "added") { showToast(t("added")); remember(id); }
  else if (result === "cancelled") showToast(t("cart_conflict"), "error");
  scheduleSync();
}

function decrementProduct(id) {
  const cart = getCart();
  const item = cart.find((i) => String(i.id) === id);
  if (!item) return;
  const updated = cart
    .map((i) => (String(i.id) === id ? { ...i, quantity: i.quantity - 1 } : i))
    .filter((i) => i.quantity > 0);
  clearCart();
  updated.forEach((i) => addToCart(i));
  scheduleSync();
}

function remember(id) {
  mineIds = [id, ...mineIds.filter((x) => x !== id)].slice(0, MINE_MAX);
  writeList(MINE_KEY, mineIds);
}

function toggleFav(id) {
  const was = wishSet.has(id);
  if (was) { wishSet.delete(id); wishIds = wishIds.filter((x) => x !== id); }
  else { wishSet.add(id); wishIds.push(id); }
  writeList(WISH_KEY, wishIds);
  syncHearts();
  updateFavCount();
  showToast(t(was ? "fav_removed" : "fav_added"));
  if (was && cur.name === "favorites") removeFromList(id);
}

function syncHearts() {
  document.querySelectorAll(".p-wish").forEach((b) => {
    const on = wishSet.has(b.dataset.id);
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
}

let syncQueued = false;
function scheduleSync() {
  if (syncQueued) return;
  syncQueued = true;
  requestAnimationFrame(() => { syncQueued = false; syncActions(); });
}
window.addEventListener(CART_EVENT, scheduleSync);

function syncActions() {
  refreshCartMap();
  document.querySelectorAll(".p-action").forEach((el) => {
    const q = cartQty.get(el.dataset.id) || 0;
    if (el.dataset.qty === String(q)) return;
    const p = byId.get(el.dataset.id);
    if (!p) return;
    el.dataset.qty = String(q);
    el.innerHTML = actionInner(p);
  });
  const sh = document.querySelector(".sh-action");
  if (sh) {
    const q = cartQty.get(sh.dataset.id) || 0;
    if (sh.dataset.qty !== String(q)) {
      const p = byId.get(sh.dataset.id);
      if (p) { sh.dataset.qty = String(q); sh.innerHTML = sheetActionInner(p); }
    }
  }
}

/* =====================================================================
   CARTES PRODUIT
===================================================================== */
function actionInner(p) {
  const q = cartQty.get(String(p.id)) || 0;
  if (q > 0) {
    return `<div class="p-stepper"><button type="button" class="st-btn" data-act="dec" aria-label="-">${I.minus}</button><span class="st-qty">${q}</span><button type="button" class="st-btn" data-act="inc" aria-label="+">${I.plus}</button></div>`;
  }
  return `<button type="button" class="p-add" data-act="add" aria-label="${esc(t("add"))}">${I.plus}</button>`;
}

function imgTag(p) {
  return `<img class="p-img" src="${esc(p.image || PLACEHOLDER_IMG)}" alt="${esc(p.name)}" width="300" height="300" loading="lazy" decoding="async">`;
}

function cardHtml(p) {
  const id = esc(p.id);
  const fav = wishSet.has(String(p.id));
  const q = cartQty.get(String(p.id)) || 0;
  const unit = unitOf(p);
  const badge = p._promo
    ? `<span class="p-badge is-promo">-${p._disc}%</span>`
    : (p.isNew ? `<span class="p-badge is-new">${esc(t("new_badge"))}</span>` : "");
  const bottom = p._out
    ? `<span class="p-out-tag">${esc(t("out_of_stock"))}</span>`
    : `<div class="p-action" data-id="${id}" data-qty="${q}">${actionInner(p)}</div>`;
  return `<article class="p-card${p._out ? " is-out" : ""}" data-act="open" data-id="${id}">
    <div class="p-media">${imgTag(p)}${badge}
      <button type="button" class="p-wish${fav ? " active" : ""}" data-act="wish" data-id="${id}" aria-label="${esc(t("nav_fav"))}" aria-pressed="${fav}">${I.heart}</button>
      ${bottom}
    </div>
    <div class="p-body">
      <div class="p-prices"><span class="p-price${p._promo ? " is-promo" : ""}">${p._price != null ? fmt(p._price) : "---"}</span>${p._promo ? `<s class="p-old">${fmt(p._old)}</s>` : ""}</div>
      <h3 class="p-name">${esc(p.name)}</h3>
      ${unit ? `<p class="p-unit">${esc(unit)}</p>` : ""}
    </div>
  </article>`;
}

// الصور التي تفشل تُستبدل بصورة بديلة محلية (بدون طلبات خارجية)
document.addEventListener("error", (e) => {
  const im = e.target;
  if (im && im.tagName === "IMG" && (im.classList.contains("p-img") || im.classList.contains("sr-img")) && !im.dataset.fb) {
    im.dataset.fb = "1";
    im.src = PLACEHOLDER_IMG;
  }
}, true);

/* =====================================================================
   RANGÉES HORIZONTALES
===================================================================== */
const skCard = `<div class="p-card sk-card"><div class="p-media sk"></div><div class="p-body"><div class="sk sk-line w60"></div><div class="sk sk-line"></div></div></div>`;
const skRow = (n = 5) => `<div class="h-scroller">${skCard.repeat(n)}</div>`;

function rowInner({ title, items, total, kind }) {
  const more = total > items.length
    ? `<button type="button" class="see-all" data-act="see-all" data-kind="${esc(kind)}">${esc(t("see_all"))}${I.chev}</button>` : "";
  return `<div class="sec-head"><h2>${esc(title)}</h2>${more}</div>
    <div class="h-row">
      <button type="button" class="row-arrow prev" data-act="row-prev" aria-label="Précédent">${I.chev}</button>
      <div class="h-scroller">${items.map(cardHtml).join("")}</div>
      <button type="button" class="row-arrow next" data-act="row-next" aria-label="Suivant">${I.chev}</button>
    </div>`;
}

function rowSection({ id, title, items, kind, nav = "", cls = "" }) {
  if (!items.length) return "";
  const shown = inStockFirst(items).slice(0, ROW_SIZE);
  return `<section class="sec ${cls}" id="sec-${id}"${nav ? ` data-nav="${nav}"` : ""}>${rowInner({ title, items: shown, total: items.length, kind })}</section>`;
}

/* =====================================================================
   LISTES DÉRIVÉES
===================================================================== */
function favProducts() { return [...wishIds].reverse().map((id) => byId.get(id)).filter(Boolean); }
function mineProducts() { return mineIds.map((id) => byId.get(id)).filter(Boolean); }

// توصيات مبنية على بيانات المستخدم الفعلية: فئات المفضلة + السلة + المنتجات السابقة
function recoProducts() {
  const seeds = new Set([...wishIds, ...cartQty.keys(), ...mineIds]);
  if (!seeds.size) return [];
  const weights = {};
  seeds.forEach((id) => { byId.get(id)?._cats.forEach((k) => { weights[k] = (weights[k] || 0) + 1; }); });
  const best = new Map();
  Object.keys(weights).forEach((k) => {
    (catItems[k] || []).forEach((p) => {
      const pid = String(p.id);
      if (seeds.has(pid) || p._out || p._price == null) return;
      const score = weights[k] + (p._promo ? 0.5 : 0);
      if (!best.has(pid) || best.get(pid)[0] < score) best.set(pid, [score, p]);
    });
  });
  return [...best.values()].sort((a, b) => b[0] - a[0]).slice(0, 40).map((x) => x[1]);
}

/* =====================================================================
   ACCUEIL
===================================================================== */
function catStripHtml() {
  return `<div class="cat-strip">${catKeys.map((k) => {
    const def = CATEGORY_TREE[k];
    return `<button type="button" class="cat-tile" data-act="go-cat" data-key="${esc(k)}"><span class="cat-ico"><i data-lucide="${esc(def.icon)}"></i></span><span class="cat-lbl">${esc(def.label)}</span></button>`;
  }).join("")}</div>`;
}

function buildHomeHtml() {
  if (!catalog.length) return stateBox("package-open", t("store_empty"), "", "");
  return `<div class="page">
    <section class="sec sec-cats" id="sec-categories">
      <div class="sec-head"><h2>${esc(t("categories"))}</h2><button type="button" class="see-all" data-act="go-categories">${esc(t("see_all"))}${I.chev}</button></div>
      ${catStripHtml()}
    </section>
    <div id="slotPromo">${rowSection({ id: "promo", title: t("sec_promo"), items: promoList, kind: "promo", nav: "promo", cls: "sec-promo" })}</div>
    <div id="slotFav"></div>
    <div id="slotPopular">${rowSection({ id: "popular", title: t("sec_popular"), items: popList, kind: "popular" })}</div>
    <div id="slotReco"></div>
    <div id="slotNew">${rowSection({ id: "new", title: t("sec_new"), items: newList, kind: "new", nav: "new" })}</div>
    <div id="slotCats">${catKeys.map((k) => `<section class="sec sec-lazy" id="sec-cat-${esc(k)}" data-cat="${esc(k)}" style="min-height:300px"><div class="sk sk-head"></div>${skRow(4)}</section>`).join("")}</div>
  </div>`;
}

function ensureHome() {
  if (homeBuilt) return;
  homeView.innerHTML = buildHomeHtml();
  homeBuilt = true;
  icons();
  observeLazy();
}

function refreshHomeDynamic() {
  const fav = $("slotFav"), reco = $("slotReco");
  if (!fav || !reco) return;
  refreshCartMap();
  fav.innerHTML = rowSection({ id: "fav", title: t("sec_fav"), items: favProducts(), kind: "fav" });
  reco.innerHTML = rowSection({ id: "reco", title: t("sec_reco"), items: recoProducts(), kind: "reco" });
}

let rowIO = null;
function observeLazy() {
  if (rowIO) rowIO.disconnect();
  const els = homeView.querySelectorAll(".sec-lazy");
  if (!("IntersectionObserver" in window)) { els.forEach(fillLazy); return; }
  rowIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { rowIO.unobserve(en.target); fillLazy(en.target); } });
  }, { rootMargin: "700px 0px" });
  els.forEach((el) => rowIO.observe(el));
}

function fillLazy(el) {
  const key = el.dataset.cat;
  const items = catItems[key] || [];
  el.classList.remove("sec-lazy");
  el.style.minHeight = "";
  refreshCartMap();
  el.innerHTML = rowInner({
    title: CATEGORY_TREE[key].label,
    items: inStockFirst(items).slice(0, ROW_SIZE),
    total: items.length,
    kind: `cat:${key}`,
  });
}

/* =====================================================================
   VUES LISTE (catégorie / promo / nouveautés / favoris / mes produits / recherche)
===================================================================== */
function stateBox(icon, title, hint, extra) {
  return `<div class="state-box"><div class="state-ico"><i data-lucide="${icon}"></i></div><h2>${esc(title)}</h2>${hint ? `<p>${esc(hint)}</p>` : ""}${extra || ""}</div>`;
}

function listMeta(r) {
  switch (r.name) {
    case "cat": {
      const def = CATEGORY_TREE[r.arg];
      if (r.arg !== "all" && def) return { title: def.label, items: catItems[r.arg] || [], pills: r.arg, empty: ["package-open", "list_empty", "list_empty_hint"] };
      return { title: t("all"), items: catalog, pills: "all", empty: ["package-open", "list_empty", "list_empty_hint"] };
    }
    case "promo": return { title: t("sec_promo"), items: promoList, empty: ["tag", "list_empty", "list_empty_hint"] };
    case "new": return { title: t("sec_new"), items: newList, empty: ["sparkles", "list_empty", "list_empty_hint"] };
    case "popular": return { title: t("sec_popular"), items: popList, empty: ["flame", "list_empty", "list_empty_hint"] };
    case "reco": return { title: t("sec_reco"), items: recoProducts(), empty: ["thumbs-up", "list_empty", "list_empty_hint"] };
    case "favorites": return { title: t("nav_fav"), items: favProducts(), empty: ["heart", "fav_empty", "fav_empty_hint"] };
    case "mine": return { title: t("nav_mine"), items: mineProducts(), empty: ["shopping-basket", "mine_empty", "mine_empty_hint"] };
    case "search": return { title: `${t("search_for")} “${r.arg}”`, items: searchProducts(r.arg), empty: ["search-x", "search_none", "search_none_hint"] };
    default: return { title: "", items: [], empty: ["package-open", "list_empty", "list_empty_hint"] };
  }
}

function catPillsHtml(active) {
  const pill = (key, label, icon) => `<button type="button" class="cat-pill${key === active ? " active" : ""}" data-act="go-cat-replace" data-key="${esc(key)}"><i data-lucide="${esc(icon)}"></i>${esc(label)}</button>`;
  return `<div class="cat-pills">${pill("all", t("all"), "layout-grid")}${catKeys.map((k) => pill(k, CATEGORY_TREE[k].label, CATEGORY_TREE[k].icon)).join("")}</div>`;
}

function sortSelectHtml() {
  const o = (v, k) => `<option value="${v}"${lst.sort === v ? " selected" : ""}>${esc(t(k))}</option>`;
  return `<select id="sortSelect" class="sort-select" aria-label="Tri">${o("default", "sort_relevance")}${o("price-asc", "sort_price_asc")}${o("price-desc", "sort_price_desc")}${o("name", "sort_name")}</select>`;
}

function renderListFor(r) {
  refreshCartMap();
  const meta = listMeta(r);
  lst.meta = meta;
  lst.base = meta.items;
  lst.sort = "default";
  listView.innerHTML = `<div class="page">
    <div class="list-top">
      <button type="button" class="back-btn" data-act="back" aria-label="${esc(t("back"))}">${I.back}</button>
      <div class="list-title"><h1>${esc(meta.title)}</h1><span id="resultCount"></span></div>
      ${meta.items.length > 1 ? sortSelectHtml() : ""}
    </div>
    ${meta.pills ? catPillsHtml(meta.pills) : ""}
    <div class="p-grid" id="listGrid"></div>
    <div id="listEmpty"></div>
    <div class="sentinel" id="listSentinel"></div>
  </div>`;
  icons();
  fillGrid();
  const active = listView.querySelector(".cat-pill.active");
  if (active) active.scrollIntoView({ inline: "center", block: "nearest" });
}

function sortedItems(items, mode) {
  const arr = [...items];
  if (mode === "price-asc") arr.sort((a, b) => (a._price ?? Infinity) - (b._price ?? Infinity));
  else if (mode === "price-desc") arr.sort((a, b) => (b._price ?? -Infinity) - (a._price ?? -Infinity));
  else if (mode === "name") arr.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return arr;
}

function updateCount() {
  const el = $("resultCount");
  if (el) el.textContent = `${lst.items.length} ${t("products_count")}`;
}

function fillGrid() {
  if (lst.io) { lst.io.disconnect(); lst.io = null; }
  const grid = $("listGrid"), empty = $("listEmpty");
  if (!grid) return;
  lst.items = sortedItems(lst.base, lst.sort);
  lst.shown = 0;
  grid.innerHTML = "";
  empty.innerHTML = "";
  updateCount();
  if (!lst.items.length) { showListEmpty(); return; }
  appendBatch();
  const sentinel = $("listSentinel");
  if (sentinel && "IntersectionObserver" in window) {
    lst.io = new IntersectionObserver((ents) => {
      if (ents.some((e) => e.isIntersecting)) appendBatch();
    }, { rootMargin: "800px 0px" });
    lst.io.observe(sentinel);
  } else { while (lst.shown < lst.items.length) appendBatch(); }
}

function appendBatch() {
  const grid = $("listGrid");
  if (!grid || lst.shown >= lst.items.length) return;
  const next = lst.items.slice(lst.shown, lst.shown + BATCH);
  grid.insertAdjacentHTML("beforeend", next.map(cardHtml).join(""));
  lst.shown += next.length;
  if (lst.shown >= lst.items.length && lst.io) { lst.io.disconnect(); lst.io = null; }
}

function showListEmpty() {
  const [icon, title, hint] = lst.meta.empty;
  const cta = cur.name === "favorites" || cur.name === "mine"
    ? `<button type="button" class="state-btn" data-act="go-home">${esc(t("go_home"))}</button>` : "";
  $("listEmpty").innerHTML = stateBox(icon, t(title), t(hint), cta);
  icons();
}

function removeFromList(id) {
  lst.base = lst.base.filter((p) => String(p.id) !== id);
  lst.items = lst.items.filter((p) => String(p.id) !== id);
  document.querySelectorAll("#listGrid .p-card").forEach((c) => { if (c.dataset.id === id) c.remove(); });
  lst.shown = Math.min(lst.shown, lst.items.length);
  updateCount();
  if (!lst.items.length) showListEmpty();
}

document.addEventListener("change", (e) => {
  if (e.target && e.target.id === "sortSelect") { lst.sort = e.target.value; fillGrid(); }
});

function renderCategoriesView() {
  refreshCartMap();
  const tile = (key, label, icon, count) => `<button type="button" class="cat-card" data-act="go-cat" data-key="${esc(key)}"><span class="cat-ico"><i data-lucide="${esc(icon)}"></i></span><span><b>${esc(label)}</b><small>${count} ${esc(t("products_count"))}</small></span></button>`;
  listView.innerHTML = `<div class="page">
    <div class="list-top">
      <button type="button" class="back-btn" data-act="back" aria-label="${esc(t("back"))}">${I.back}</button>
      <div class="list-title"><h1>${esc(t("categories"))}</h1><span>${catKeys.length}</span></div>
    </div>
    <div class="cat-grid">${tile("all", t("all"), "layout-grid", catalog.length)}${catKeys.map((k) => tile(k, CATEGORY_TREE[k].label, CATEGORY_TREE[k].icon, catItems[k].length)).join("")}</div>
  </div>`;
  icons();
}

/* =====================================================================
   ROUTEUR (hash + history: يعمل مع زر الرجوع/السحب في iPhone)
===================================================================== */
function parseRoute() {
  let raw = location.hash.replace(/^#\/?/, "");
  try { raw = decodeURIComponent(raw); } catch (_) { /* ignore */ }
  const i = raw.indexOf("/");
  const name = (i < 0 ? raw : raw.slice(0, i)) || "home";
  const arg = i < 0 ? "" : raw.slice(i + 1);
  const valid = ["home", "categories", "cat", "promo", "new", "popular", "reco", "favorites", "mine", "search"];
  return { name: valid.includes(name) ? name : "home", arg };
}

function go(hash, { replace = false } = {}) {
  if (location.hash === hash) { route(); return; }
  if (!replace) navDepth += 1;
  history[replace ? "replaceState" : "pushState"]({ d: navDepth }, "", hash);
  route();
}

window.addEventListener("popstate", (e) => {
  navDepth = (e.state && e.state.d) || 0;
  route({ fromHistory: true });
});

function showView(which) {
  homeView.hidden = which !== "home";
  listView.hidden = which !== "list";
}

function navKeyFor(r) {
  switch (r.name) {
    case "home": return "home";
    case "categories": case "cat": return "categories";
    case "promo": return "promo";
    case "new": return "new";
    case "favorites": return "favorites";
    case "mine": return "mine";
    default: return null;
  }
}

function route(opts = {}) {
  const r = parseRoute();
  const prev = cur;
  if (prev.name === "home" && r.name !== "home") homeScroll = window.scrollY;
  cur = r;
  closeSheets();
  hideSearchDrop();
  setNavActive(navKeyFor(r));
  if (r.name === "search" && searchInput.value !== r.arg) { searchInput.value = r.arg; toggleClear(); }

  if (!ready) { renderPending(r); return; }

  if (r.name === "home") {
    showView("home");
    ensureHome();
    refreshHomeDynamic();
    icons();
    if (pendingAnchor) {
      const a = pendingAnchor; pendingAnchor = null;
      requestAnimationFrame(() => scrollToSec(a, "auto"));
    } else if (opts.fromHistory && prev.name && prev.name !== "home") {
      window.scrollTo(0, homeScroll);
    } else if (prev.name !== "home") {
      window.scrollTo(0, 0);
    }
  } else {
    showView("list");
    if (r.name === "categories") renderCategoriesView(); else renderListFor(r);
    window.scrollTo(0, 0);
  }
}

function renderPending(r) {
  const target = r.name === "home" ? homeView : listView;
  showView(r.name === "home" ? "home" : "list");
  if (loadFailed) {
    const hint = navigator.onLine === false ? t("offline_hint") : t("error_hint");
    target.innerHTML = stateBox("wifi-off", t("error_title"), hint, `<button type="button" class="state-btn" data-act="retry">${esc(t("retry"))}</button>`);
  } else if (r.name === "home") {
    homeView.innerHTML = `<div class="page"><div class="sk-strip"><span class="sk sk-circle"></span><span class="sk sk-circle"></span><span class="sk sk-circle"></span><span class="sk sk-circle"></span><span class="sk sk-circle"></span></div><div class="sk sk-head"></div>${skRow(4)}<div class="sk sk-head"></div>${skRow(4)}</div>`;
  } else {
    listView.innerHTML = `<div class="page"><div class="p-grid">${skCard.repeat(6)}</div></div>`;
  }
  icons();
}

/* =====================================================================
   NAVIGATION DU MAGASIN
===================================================================== */
function updateNav() {
  const promo = navEl.querySelector('[data-nav="promo"]');
  const news = navEl.querySelector('[data-nav="new"]');
  if (promo) promo.hidden = !promoList.length;
  if (news) news.hidden = !newList.length;
  updateFavCount();
}

function updateFavCount() {
  const el = $("navFavCount");
  if (!el) return;
  el.textContent = String(wishIds.length);
  el.hidden = wishIds.length === 0;
}

function setNavActive(key) {
  if (key === activeNav) return;
  activeNav = key;
  navEl.querySelectorAll("[data-nav]").forEach((b) => {
    const on = b.dataset.nav === key;
    b.classList.toggle("active", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  const a = navEl.querySelector(".sn-item.active");
  if (a) a.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
}

function scrollToSec(key, behavior = "smooth") {
  const el = $(`sec-${key}`);
  if (el) el.scrollIntoView({ behavior, block: "start" });
}

function goHomeAnchor(key) {
  if (cur.name === "home" && ready) scrollToSec(key);
  else { pendingAnchor = key; go("#/home"); }
}

function onNav(key) {
  switch (key) {
    case "home":
      if (cur.name === "home") window.scrollTo({ top: 0, behavior: "smooth" });
      else { pendingAnchor = null; go("#/home"); }
      break;
    case "categories": go("#/categories"); break;
    case "promo": case "new": goHomeAnchor(key); break;
    case "favorites": go("#/favorites"); break;
    case "mine": go("#/mine"); break;
    default: break;
  }
}

// تمييز القسم النشط أثناء التمرير في الصفحة الرئيسية
let spyRaf = 0;
window.addEventListener("scroll", () => {
  if (cur.name !== "home" || !ready || spyRaf) return;
  spyRaf = requestAnimationFrame(() => {
    spyRaf = 0;
    const y = navEl.getBoundingClientRect().bottom + 12;
    let key = "home";
    homeView.querySelectorAll(".sec").forEach((el) => { if (el.getBoundingClientRect().top <= y) key = el.dataset.nav || "home"; });
    setNavActive(key);
  });
}, { passive: true });

/* =====================================================================
   RECHERCHE EN DIRECT
===================================================================== */
const searchCache = new Map();
let searchTimer = 0;

function searchProducts(q) {
  const key = norm(q);
  if (!key || !ready) return [];
  if (searchCache.has(key)) return searchCache.get(key);
  const tokens = key.split(" ");
  const scored = [];
  for (const p of catalog) {
    let ok = true;
    for (const tk of tokens) { if (!p._n.includes(tk)) { ok = false; break; } }
    if (!ok) continue;
    let s = 1;
    if (p._name.startsWith(key)) s = 3;
    else if (p._name.includes(` ${key}`)) s = 2.5;
    else if (p._name.includes(key)) s = 2;
    if (!p._out) s += 0.5;
    scored.push([s, p]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const res = scored.map((x) => x[1]);
  if (searchCache.size >= 40) searchCache.delete(searchCache.keys().next().value);
  searchCache.set(key, res);
  return res;
}

function toggleClear() { searchClear.classList.toggle("hidden", !searchInput.value); }
function hideSearchDrop() { searchDrop.classList.add("hidden"); }

function renderSearchDrop(q) {
  const key = norm(q);
  if (!key) { hideSearchDrop(); return; }
  if (!ready) {
    searchDrop.innerHTML = `<div class="sr-msg">${esc(t("loading"))}</div>`;
    searchDrop.classList.remove("hidden");
    return;
  }
  refreshCartMap();
  const res = searchProducts(q);
  const cats = catKeys.filter((k) => norm(CATEGORY_TREE[k].label).includes(key)).slice(0, 2);
  let html = "";
  if (!res.length && !cats.length) {
    html = `<div class="sr-msg"><i data-lucide="search-x" class="empty-ico"></i><strong>${esc(t("search_none"))}</strong>${esc(t("search_none_hint"))}</div>`;
  } else {
    html += cats.map((k) => `<button type="button" class="sr-cat" data-act="go-cat" data-key="${esc(k)}"><span class="cat-ico sm"><i data-lucide="${esc(CATEGORY_TREE[k].icon)}"></i></span><span>${esc(CATEGORY_TREE[k].label)}</span><small>${esc(t("aisle"))}</small></button>`).join("");
    html += res.slice(0, 8).map((p) => {
      const id = esc(p.id);
      const q2 = cartQty.get(String(p.id)) || 0;
      return `<div class="sr-row" data-act="open" data-id="${id}">
        <img class="sr-img" src="${esc(p.image || PLACEHOLDER_IMG)}" alt="" loading="lazy" decoding="async">
        <div class="sr-info"><div class="sr-name">${esc(p.name)}</div>
          <div class="sr-price"><span class="${p._promo ? "is-promo" : ""}">${p._price != null ? fmt(p._price) : "---"}</span>${p._promo ? `<s>${fmt(p._old)}</s>` : ""}</div></div>
        ${p._out ? `<span class="meta-chip">${esc(t("out_of_stock"))}</span>` : `<div class="p-action sr-action" data-id="${id}" data-qty="${q2}">${actionInner(p)}</div>`}
      </div>`;
    }).join("");
    if (res.length > 8) html += `<button type="button" class="sr-all" data-act="search-all">${esc(t("results_all"))} (${res.length})${I.chev}</button>`;
  }
  searchDrop.innerHTML = html;
  searchDrop.classList.remove("hidden");
  icons();
}

function submitSearch() {
  const q = searchInput.value.trim();
  if (!q) return;
  hideSearchDrop();
  searchInput.blur();
  go(`#/search/${encodeURIComponent(q)}`, { replace: cur.name === "search" });
}

searchInput.addEventListener("input", () => {
  toggleClear();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => renderSearchDrop(searchInput.value), 140);
});
searchInput.addEventListener("focus", () => { if (searchInput.value.trim()) renderSearchDrop(searchInput.value); });
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); submitSearch(); }
  else if (e.key === "Escape") hideSearchDrop();
});
searchClear.addEventListener("click", () => {
  searchInput.value = "";
  toggleClear();
  hideSearchDrop();
  searchInput.focus();
  if (cur.name === "search") go("#/home", { replace: true });
});
document.addEventListener("click", (e) => {
  if (!$("searchBox").contains(e.target)) hideSearchDrop();
});

/* =====================================================================
   FEUILLES (تفاصيل المنتج + معلومات المتجر)
===================================================================== */
function showSheet(el) {
  el.classList.remove("hidden");
  document.body.classList.add("no-scroll");
  icons();
}
function closeSheets() {
  const open = document.querySelector(".sheet-overlay:not(.hidden)");
  document.querySelectorAll(".sheet-overlay").forEach((s) => s.classList.add("hidden"));
  if (open && !$("sideDrawer").classList.contains("open")) document.body.classList.remove("no-scroll");
  sheetId = null;
}

function sheetActionInner(p) {
  if (p._out) return `<button type="button" class="sh-btn" disabled>${esc(t("out_of_stock"))}</button>`;
  const q = cartQty.get(String(p.id)) || 0;
  if (q > 0) {
    return `<div class="sh-stepper"><button type="button" class="st-btn" data-act="dec" aria-label="-">${I.minus}</button><span class="st-qty">${q}</span><button type="button" class="st-btn" data-act="inc" aria-label="+">${I.plus}</button></div><a class="sh-cart" href="cart.html">${esc(t("view_cart"))}</a>`;
  }
  return `<button type="button" class="sh-btn" data-act="add">${esc(t("add_to_cart"))}${p._price != null ? ` · ${fmt(p._price)}` : ""}</button>`;
}

function openProduct(id) {
  const p = byId.get(id);
  if (!p) return;
  hideSearchDrop();
  refreshCartMap();
  sheetId = id;
  const fav = wishSet.has(id);
  const q = cartQty.get(id) || 0;
  const unit = unitOf(p);
  const catKey = p._cats[0];
  const desc = typeof p.description === "string" ? p.description.trim() : "";
  const badge = p._promo ? `<span class="p-badge is-promo">-${p._disc}%</span>` : (p.isNew ? `<span class="p-badge is-new">${esc(t("new_badge"))}</span>` : "");
  $("sheetBody").innerHTML = `
    <div class="sh-media">${imgTag(p)}${badge}</div>
    <div class="sh-info">
      <h2 class="sh-name">${esc(p.name)}</h2>
      ${unit ? `<p class="sh-unit">${esc(unit)}</p>` : ""}
      <div class="p-prices"><span class="p-price${p._promo ? " is-promo" : ""}">${p._price != null ? fmt(p._price) : "---"}</span>${p._promo ? `<s class="p-old">${fmt(p._old)}</s>` : ""}</div>
      ${catKey ? `<span class="sh-chip">${esc(CATEGORY_TREE[catKey].label)}</span>` : ""}
      ${desc ? `<p class="sh-desc">${esc(desc)}</p>` : ""}
    </div>
    <div class="sh-foot">
      <button type="button" class="p-wish${fav ? " active" : ""}" data-act="wish" data-id="${esc(id)}" aria-label="${esc(t("nav_fav"))}" aria-pressed="${fav}">${I.heart}</button>
      <div class="sh-action" data-id="${esc(id)}" data-qty="${q}">${sheetActionInner(p)}</div>
    </div>`;
  showSheet($("productSheet"));
}

/* =====================================================================
   TIROIR + PARAMÈTRES (الوظائف السابقة كما هي)
===================================================================== */
const sideDrawer = $("sideDrawer");
const drawerOverlay = $("drawerOverlay");
const settingsModal = $("settingsModal");

function openDrawer() {
  sideDrawer.classList.add("open");
  drawerOverlay.classList.remove("hidden");
  document.body.classList.add("no-scroll");
}
function closeDrawer() {
  sideDrawer.classList.remove("open");
  drawerOverlay.classList.add("hidden");
  document.body.classList.remove("no-scroll");
}
function openSettings() {
  settingsModal.classList.remove("hidden");
  icons();
}

$("menuToggleBtn")?.addEventListener("click", openDrawer);
$("closeDrawerBtn")?.addEventListener("click", closeDrawer);
drawerOverlay?.addEventListener("click", closeDrawer);
$("settingsBtn")?.addEventListener("click", openSettings);
$("drawerSettingsBtn")?.addEventListener("click", (e) => { e.preventDefault(); closeDrawer(); setTimeout(openSettings, 300); });
$("closeSettingsModal")?.addEventListener("click", () => settingsModal.classList.add("hidden"));

$("drawerPromo")?.addEventListener("click", (e) => { e.preventDefault(); closeDrawer(); go("#/promo"); });
$("drawerCategories")?.addEventListener("click", (e) => { e.preventDefault(); closeDrawer(); go("#/categories"); });
$("drawerCatalogue")?.addEventListener("click", (e) => { e.preventDefault(); closeDrawer(); showToast(t("soon"), "error"); });
/* ===== Sticky header: ارتفاع الجزء الظاهر من الهيدر (مطابق لـ index.html) ===== */
{
  const header = document.querySelector(".app-header");
  const root = document.documentElement;
  const syncStickyOffsets = () => {
    if (!header) return;
    const hidden = -parseFloat(getComputedStyle(header).top) || 0;
    root.style.setProperty("--sticky-header-h", Math.max(0, header.offsetHeight - hidden) + "px");
  };
  syncStickyOffsets();
  if (window.ResizeObserver && header) new ResizeObserver(syncStickyOffsets).observe(header);
  window.addEventListener("load", syncStickyOffsets);
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeSheets();
  hideSearchDrop();
});

/* =====================================================================
   GESTIONNAIRE DE CLICS (تفويض الأحداث: لا دوال عامة ولا onclick داخل البطاقات)
===================================================================== */
document.addEventListener("click", (e) => {
  if (e.target.classList && e.target.classList.contains("sheet-overlay")) { closeSheets(); return; }

  const navBtn = e.target.closest("[data-nav]");
  if (navBtn) { onNav(navBtn.dataset.nav); return; }

  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id || el.closest("[data-id]")?.dataset.id;

  switch (act) {
    case "add": case "inc": addProduct(id); break;
    case "dec": decrementProduct(id); break;
    case "wish": toggleFav(id); break;
    case "open": openProduct(id); break;
    case "close-sheet": closeSheets(); break;
    case "open-info": openInfoSheet(); break;
    case "focus-search":
      searchInput.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "smooth" });
      break;
    case "go-cat": hideSearchDrop(); go(`#/cat/${encodeURIComponent(el.dataset.key)}`); break;
    case "go-cat-replace": go(`#/cat/${encodeURIComponent(el.dataset.key)}`, { replace: true }); break;
    case "go-categories": go("#/categories"); break;
    case "go-home": go("#/home"); break;
    case "search-all": submitSearch(); break;
    case "see-all": {
      const kind = el.dataset.kind || "";
      go(kind.startsWith("cat:") ? `#/cat/${encodeURIComponent(kind.slice(4))}` : kind === "fav" ? "#/favorites" : `#/${kind}`);
      break;
    }
    case "back":
      if (history.state && history.state.d > 0) history.back(); else go("#/home", { replace: true });
      break;
    case "retry": loadCatalog(); break;
    case "row-prev": case "row-next": {
      const sc = el.parentElement.querySelector(".h-scroller");
      const rtl = document.documentElement.dir === "rtl";
      const dir = (act === "row-next" ? 1 : -1) * (rtl ? -1 : 1);
      sc.scrollBy({ left: dir * sc.clientWidth * 0.8, behavior: "smooth" });
      break;
    }
    default: break;
  }
});

/* =====================================================================
   DÉMARRAGE
===================================================================== */
if (!history.state) history.replaceState({ d: 0 }, "", location.href);
applyLanguage(currentLang);
updateFavCount();
refreshCartMap();
loadCatalog();
loadStoreInfo();
icons();
