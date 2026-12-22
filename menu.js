
import { db } from "./firebase.js";
import { addToCart, bindCartBadge } from "./cart.js";
import { fetchShared } from "./data-cache.js";

import {
  collection,
  doc,
  getDoc,
  query,
  where,
  limit,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import {
  resolveOptionGroups,
  groupLabel
} from "./menu-options.js";

/* =========================================
   TRANSLATIONS
========================================= */
const translations = {
  fr: {
    loading: "Chargement du menu...",
    no_products: "Aucun produit disponible.",
    no_products_cat: "Aucun produit dans cette catégorie.",
    error_load: "Erreur lors du chargement du menu.",
    all: "Tout",
    add_to_cart: "Ajouter au panier",
    currency: "DH",
    required: "(Requis)",
    choose_req: "Veuillez choisir",
    added_to_cart: "Ajouté au panier",
    unavailable: "Indisponible",
    product_unavailable: "Ce produit n'est plus disponible.",
    different_store: "Votre panier contient déjà des articles d’un autre restaurant. Terminez ou annulez cette commande avant d’en commencer une nouvelle. Votre panier actuel est conservé.",
    close: "Fermer"
  },

  ar: {
    loading: "جاري تحميل المنيو...",
    no_products: "لا توجد منتجات متاحة.",
    no_products_cat: "لا توجد منتجات في هذه الفئة.",
    error_load: "حدث خطأ أثناء تحميل المنيو.",
    all: "الكل",
    add_to_cart: "إضافة للسلة",
    currency: "د.م",
    required: "(مطلوب)",
    choose_req: "الرجاء اختيار",
    added_to_cart: "تمت الإضافة للسلة",
    unavailable: "غير متوفر",
    product_unavailable: "عذراً، هذا المنتج غير متوفر حالياً.",
    different_store: "سلتك تحتوي بالفعل على منتجات من مطعم آخر. أتمم طلبك الحالي أو ألغِه أولاً قبل الطلب من مطعم جديد. لا تقلق، سلتك الحالية محفوظة ولم نحذف منها أي شيء.",
    close: "إغلاق"
  },

  en: {
    loading: "Loading menu...",
    no_products: "No products available.",
    no_products_cat: "No products in this category.",
    error_load: "Error loading menu.",
    all: "All",
    add_to_cart: "Add to cart",
    currency: "MAD",
    required: "(Required)",
    choose_req: "Please choose",
    added_to_cart: "Added to cart",
    unavailable: "Unavailable",
    product_unavailable: "Sorry, this product is currently unavailable.",
    different_store: "Your cart already contains items from another restaurant. Complete or cancel that order before starting a new one. Your current cart is safe and has not been changed.",
    close: "Close"
  }
};

function getLang() {
  const l = (window.QuicklyCore && QuicklyCore.getLang)
    ? QuicklyCore.getLang()
    : "fr";

  return translations[l] ? l : "fr";
}

const lang = getLang();
const t = key =>
  translations[lang][key] || translations.en[key] || key;

/* =========================================
   HELPERS
========================================= */

const params = new URLSearchParams(window.location.search);
const restaurantId = params.get("id");

const productModal = document.getElementById("productModal");
const menuContainer = document.getElementById("restaurantMenu");
const categoriesContainer = document.getElementById("restaurantCategories");

const FALLBACK_IMG = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#F3F4F6"/><path d="M50 30v40M30 50h40" stroke="#9CA3AF" stroke-width="4" stroke-linecap="round"/></svg>'
);

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function showToast(message, type = "success") {
  let el = document.getElementById("menuToast");

  if (!el) {
    el = document.createElement("div");
    el.id = "menuToast";
    el.className = "menu-toast";
    document.body.appendChild(el);
  }

  el.textContent = message;
  el.dataset.type = type;
  el.classList.toggle("error", type === "error");
  el.classList.add("show");

  clearTimeout(showToast.timer);

  showToast.timer = setTimeout(
    () => el.classList.remove("show"),
    type === "error" ? 4500 : 2500
  );
}

let restaurant = {};
let products = [];
let currentCategory = "All";
let menuUnsubscribe = null;
let offersUnsubscribe = null;
let menuItems = []; // وجبات المنيو العادية
let offerItems = []; // عروض هذا المطعم (محوّلة لعناصر منتج)
let menuLoaded = false;
let restaurantReady = Promise.resolve();
const OFFERS_CATEGORY = "Offers";

/* المنتج متوفر إذا لم تكن قيمته false */
function isProductAvailable(product) {
  // العرض المنتهي لا يمكن طلبه
  if (product?.isOffer && product.endAtMs && product.endAtMs < Date.now()) return false;
  return product?.available !== false;
}

function offerToDate(v) {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

// نفس شروط الصلاحية المستعملة في script.js
function isOfferActive(o) {
  if (o.active === false) return false;
  const now = new Date();
  const s = offerToDate(o.startAt);
  const e = offerToDate(o.endAt || o.endsAt || o.endDate || o.expiresAt);
  return !(s && s > now) && !(e && e < now);
}

// تحويل مستند عرض إلى عنصر بنفس شكل منتج المنيو
function offerToItem(o) {
  const price = Number(o.discountValue);
  const original = Number(o.originalPrice ?? o.oldPrice);
  const percent = Number(o.discountPercent ?? o.discountPercentage);
  const end = offerToDate(o.endAt || o.endsAt || o.endDate || o.expiresAt);
  return {
    id: "offer_" + o.id,
    offerId: o.id,
    isOffer: true,
    name: o.title || "Offer",
    description: o.description || o.subtitle || "",
    image: o.image || restaurant.image || "",
    price: Number.isFinite(price) && price > 0 ? price : 0,
    originalPrice: Number.isFinite(original) && original > 0 ? original : 0,
    discountPercent: Number.isFinite(percent) && percent > 0 ? percent : 0,
    category: OFFERS_CATEGORY,
    available: true,
    endAtMs: end ? end.getTime() : 0
  };
}

// دمج العروض مع المنيو وإعادة الرسم
function rebuildMenu() {
  products = [...offerItems, ...menuItems];
  if (!menuLoaded) return;
  
  if (products.length === 0) {
    if (categoriesContainer) categoriesContainer.innerHTML = "";
    menuContainer.innerHTML = `<p class="empty-state">${t("no_products")}</p>`;
    return;
  }
  
  const availableCategories = products.map(p => p.category).filter(Boolean);
  if (currentCategory !== "All" && !availableCategories.includes(currentCategory)) {
    currentCategory = "All";
  }
  
  createCategories();
  
  const filtered = currentCategory === "All" ?
    products :
    products.filter(p => p.category === currentCategory);
  
  renderProducts(filtered);
}

async function fetchOptionsFromFirebase(type) {
  try {
    const docRef = doc(db, "menuOptions", type);
    const snap = await getDoc(docRef);

    return snap.exists() ? snap.data() : null;
  } catch (e) {
    console.error("Options loading error:", e);
    return null;
  }
}

/* =========================================
   LOAD MENU
========================================= */

async function loadMenu() {
  if (!restaurantId || !menuContainer) {
    if (menuContainer) {
      menuContainer.innerHTML =
        `<p class="error-state">Restaurant introuvable</p>`;
    }
    return;
  }

  menuContainer.innerHTML = Array(4).fill(`
    <div class="menu-card skeleton-card">
      <div class="food-info">
        <div class="sk-line w-60"></div>
        <div class="sk-line w-80"></div>
        <div class="sk-line w-40"></div>
      </div>
      <div class="food-image sk-img"></div>
    </div>
  `).join("");

  menuItems = [];
  offerItems = [];
  menuLoaded = false;

  if (menuUnsubscribe) { menuUnsubscribe(); menuUnsubscribe = null; }
  if (offersUnsubscribe) { offersUnsubscribe(); offersUnsubscribe = null; }

  try {
    // 1) المنيو: يبدأ فوراً دون انتظار وثيقة المطعم
    menuUnsubscribe = onSnapshot(
      query(collection(db, "restaurants", restaurantId, "menu"), limit(100)),

      snapshot => {
        menuItems = snapshot.docs.map(d => {
          const data = d.data();
          return { ...data, id: d.id, image: data.image || "" };
        });
        menuLoaded = true;
        rebuildMenu();
      },

      error => {
        console.error("Blink menu listener error:", error);
        if (categoriesContainer) categoriesContainer.innerHTML = "";
        menuContainer.innerHTML =
          `<p class="error-state">${t("error_load")}</p>`;
      }
    );

    // 2) العروض النشطة الخاصة بهذا المطعم فقط (بالتوازي)
    offersUnsubscribe = onSnapshot(
      query(
        collection(db, "offers"),
        where("restaurantId", "==", restaurantId),
        limit(20)
      ),

      snap => {
        offerItems = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(isOfferActive)
          .map(offerToItem)
          .filter(i => i.price > 0);
        rebuildMenu();
      },

      err => {
        console.warn("Offers listener error:", err);
        offerItems = [];
        rebuildMenu();
      }
    );

    // 3) وثيقة المطعم بالتوازي (مشتركة مع restaurant.js)
    restaurantReady = fetchShared("restaurant:" + restaurantId, async () => {
      const snap = await getDoc(doc(db, "restaurants", restaurantId));
      return snap.exists() ? snap.data() : null;
    }).then(data => {
      if (!data) {
        restaurant = {};
        products = [];
        menuItems = [];
        offerItems = [];
        if (menuUnsubscribe) { menuUnsubscribe(); menuUnsubscribe = null; }
        if (offersUnsubscribe) { offersUnsubscribe(); offersUnsubscribe = null; }
        if (categoriesContainer) categoriesContainer.innerHTML = "";
        menuContainer.innerHTML =
          `<p class="empty-state">Restaurant introuvable</p>`;
        return;
      }
      restaurant = data;
    }).catch(err => {
      console.error("Restaurant doc error:", err);
    });

    await restaurantReady;

  } catch (err) {
    console.error("Blink menu loading error:", err);
    if (categoriesContainer) categoriesContainer.innerHTML = "";
    menuContainer.innerHTML =
      `<p class="error-state">${t("error_load")}</p>`;
  }
}

// إيقاف المستمع عند مغادرة الصفحة وإعادة تشغيله عند العودة من الذاكرة (bfcache)
window.addEventListener("pagehide", () => {
  if (menuUnsubscribe) { menuUnsubscribe(); menuUnsubscribe = null; }
  if (offersUnsubscribe) { offersUnsubscribe(); offersUnsubscribe = null; }
});
window.addEventListener("pageshow", e => {
  if (e.persisted && !menuUnsubscribe) loadMenu();
});

/* =========================================
   RENDER CATEGORIES
========================================= */

function createCategories() {
  if (!categoriesContainer) return;

  categoriesContainer.innerHTML = "";

  const uniqueCats = [
    ...new Set(products.map(p => p.category).filter(Boolean))
  ];

  const allCats = ["All", ...uniqueCats];

  allCats.forEach(cat => {
    const btn = document.createElement("button");

    btn.className =
      "category-btn" +
      (cat === currentCategory ? " active" : "");

    btn.textContent = cat === "All" ? t("all") : cat;

    btn.onclick = () => {
      document.querySelectorAll(".category-btn").forEach(b => {
        b.classList.remove("active");
      });

      btn.classList.add("active");
      currentCategory = cat;

      const filtered = cat === "All"
        ? products
        : products.filter(p => p.category === cat);

      renderProducts(filtered);
    };

    categoriesContainer.appendChild(btn);
  });
}

/* =========================================
   RENDER PRODUCTS
========================================= */

function renderProducts(list) {
  if (!list.length) {
    menuContainer.innerHTML =
      `<p class="empty-state">${t("no_products_cat")}</p>`;

    return;
  }

  menuContainer.innerHTML = list.map(item => {
    const available = isProductAvailable(item);

    return `
      <div class="menu-card ${available ? "" : "is-unavailable"}"
           data-id="${item.id}">

        <div class="food-info">
          <h3>${item.name || "Product"}</h3>

          <p>${item.description || ""}</p>

                  <h4>
            ${Number(item.price || 0).toFixed(2)}
            ${t("currency")}
            ${item.isOffer && item.originalPrice > item.price
              ? `<del style="font-weight:400;opacity:.6;font-size:12px;margin-inline-start:6px;">${item.originalPrice.toFixed(2)}</del>`
              : ""}
            ${item.isOffer && item.discountPercent > 0
              ? `<span style="font-size:11px;font-weight:700;color:var(--danger);margin-inline-start:6px;">-${item.discountPercent}%</span>`
              : ""}
          </h4>
        </div>

        <div class="food-image">

          <img
            loading="lazy"
            decoding="async"
            src="${item.image || FALLBACK_IMG}"
            alt="${item.name || "Product"}"
            onerror="this.onerror=null;this.src='${FALLBACK_IMG}'"
          >

          ${
            available
              ? `
                <button class="product-plus" aria-label="Add">
                  <i data-lucide="plus"
                     style="width:16px;height:16px;stroke-width:3;">
                  </i>
                </button>
              `
              : `
                <div class="unavailable-badge">
                  ${t("unavailable")}
                </div>
              `
          }

        </div>
      </div>
    `;
  }).join("");

  refreshIcons();
}

/* =========================================
   PRODUCT CLICK
========================================= */

menuContainer.addEventListener("click", e => {
  const card = e.target.closest(".menu-card");

  if (!card) return;

  const product = products.find(p => p.id === card.dataset.id);

  if (!product) return;

  if (!isProductAvailable(product)) {
    showToast(t("product_unavailable"), "error");
    return;
  }

  openProductModal(product.id);
});

/* =========================================
   PRODUCT MODAL
========================================= */

async function openProductModal(id) {
  const product = products.find(p => p.id === id);

  if (!product) return;

  if (!isProductAvailable(product)) {
    showToast(t("product_unavailable"), "error");
    return;
  }

  const content = document.getElementById("productContent");

  content.innerHTML = `
    <div class="pm-image-wrap">

      <button class="pm-close-btn" onclick="closeProductModal()">
        <i data-lucide="x"></i>
      </button>

      <img
        src="${product.image || FALLBACK_IMG}"
        onerror="this.onerror=null;this.src='${FALLBACK_IMG}'"
      >

    </div>

    <div class="pm-content">
      <h2 class="pm-title">${product.name}</h2>

      <p class="pm-desc">${product.description || ""}</p>

      <div id="pm-options-container">
        <p style="text-align:center;color:var(--text-secondary);font-size:13px;">
          ${t("loading")}
        </p>
      </div>
    </div>

    <div class="pm-footer">
      <button class="pm-add-btn" id="pm-add-to-cart">
        <span>${t("add_to_cart")}</span>

        <span id="pm-total-price">
          ${Number(product.price || 0).toFixed(2)}
          ${t("currency")}
        </span>
      </button>
    </div>
  `;

  productModal.classList.add("active");
  document.body.style.overflow = "hidden";

  refreshIcons();

  // جلب خيارات المنتج
    const optionsData = product.isOffer ?
    { groups: [] } :
    await resolveOptionGroups(product, fetchOptionsFromFirebase);

  const optionsContainer =
    document.getElementById("pm-options-container");

  if (!optionsContainer) return;

  // التأكد مجدداً من توفر المنتج بعد تحميل الخيارات
  const latestProduct = products.find(p => p.id === id);

  if (!latestProduct || !isProductAvailable(latestProduct)) {
    showToast(t("product_unavailable"), "error");
    window.closeProductModal();
    return;
  }

  if (
    !optionsData ||
    !optionsData.groups ||
    optionsData.groups.length === 0
  ) {
    optionsContainer.innerHTML = "";
  } else {
    optionsContainer.innerHTML = optionsData.groups.map(
      (group, index) => `
        <details class="pm-option-group"
          ${group.required ? "open" : ""}>

          <summary>
            ${groupLabel(group, lang)}

            ${
              group.required
                ? `<span style="color:var(--danger);font-size:12px;">
                     ${t("required")}
                   </span>`
                : ""
            }
          </summary>

          <div class="pm-option-list">

            ${group.options.map(opt => `
              <label class="pm-option-item">

                <div class="pm-option-left">

                  <input
                    type="${group.type === "single" ? "radio" : "checkbox"}"
                    name="group-${index}"
                    value="${opt.name}"
                    data-price="${opt.price}"
                    data-group-key="${group.key}"
                  >

                  <span>${opt.name}</span>

                </div>

                ${
                  opt.price > 0
                    ? `<span class="pm-option-price">
                         + ${opt.price.toFixed(2)} ${t("currency")}
                       </span>`
                    : ""
                }

              </label>
            `).join("")}

          </div>
        </details>
      `
    ).join("");

    const inputs = optionsContainer.querySelectorAll("input");

    inputs.forEach(input => {
      input.addEventListener("change", () => {
        updateModalPrice(product.price);
      });
    });
  }

  /* =========================================
     ADD TO CART
  ========================================= */

  const addBtn = document.getElementById("pm-add-to-cart");

  addBtn.onclick = async () => {
        try { await restaurantReady; } catch (_) {}
        
        // الحصول على أحدث نسخة من المنتج

    // الحصول على أحدث نسخة من المنتج
    const latest = products.find(p => p.id === id);

    if (!latest || !isProductAvailable(latest)) {
      showToast(t("product_unavailable"), "error");
      window.closeProductModal();
      return;
    }

    // التحقق من الخيارات الإجبارية
    if (optionsData && optionsData.groups) {
      for (let i = 0; i < optionsData.groups.length; i++) {
        const group = optionsData.groups[i];

        if (group.required) {
          const checked = optionsContainer.querySelector(
            `input[name="group-${i}"]:checked`
          );

          if (!checked) {
            showToast(
              `${t("choose_req")} ${groupLabel(group, lang)}`
            );

            return;
          }
        }
      }
    }

    const sauce = [];
    const extras = [];
    const without = [];

    optionsContainer.querySelectorAll("input:checked").forEach(input => {
      const groupKey = String(input.dataset.groupKey).toLowerCase();

      const optionObj = {
        name: input.value,
        price: Number(input.dataset.price) || 0
      };

      if (groupKey === "sauces" || groupKey === "sauce") {
        sauce.push(optionObj);
      } else if (groupKey === "extras" || groupKey === "with") {
        extras.push(optionObj);
      } else if (groupKey === "without") {
        without.push(optionObj);
      } else {
        extras.push(optionObj);
      }
    });

    // تجهيز بيانات المنتج للسلة
    const cartProduct = {
      id: latest.id,
      name: latest.name,
      price: Number(latest.price) || 0,
      image: latest.image || "",

      restaurantId: restaurantId,
      restaurantName: restaurant.name || "Restaurant",
      restaurantLogo: restaurant.logo || "",

      sauce,
      extras,
      without,

      // مهم: إرسال حالة التوفر إلى cart.js
      available: latest.available !== false,
        
        // بيانات العرض (تُحفظ كما هي في السلة)
        ...(latest.isOffer ?
          { isOffer: true, offerId: latest.offerId, originalPrice: latest.originalPrice } :
          {}),
        
        quantity: 1
      };

    const added = addToCart(cartProduct);

    if (added === false) {
      // التفريق بين عدم التوفر واختلاف المطعم
      if (!isProductAvailable(latest)) {
        showToast(t("product_unavailable"), "error");
      } else {
        showToast(t("different_store"), "error");
      }

      return;
    }

    showToast(t("added_to_cart"));
    window.closeProductModal();
  };
}

/* =========================================
   CLOSE MODAL
========================================= */

window.closeProductModal = function() {
  productModal.classList.remove("active");
  document.body.style.overflow = "";
};

function updateModalPrice(basePrice) {
  let total = Number(basePrice) || 0;

  const optionsContainer =
    document.getElementById("pm-options-container");

  optionsContainer.querySelectorAll("input:checked").forEach(input => {
    total += Number(input.dataset.price) || 0;
  });

  const priceEl = document.getElementById("pm-total-price");

  if (priceEl) {
    priceEl.textContent =
      `${total.toFixed(2)} ${t("currency")}`;
  }
}

productModal.addEventListener("click", function(e) {
  if (e.target === this) {
    window.closeProductModal();
  }
});

/* =========================================
   CART BADGE
========================================= */

const cartBadgeEl = document.getElementById("cartBadge");

if (cartBadgeEl) {
  bindCartBadge(cartBadgeEl);
}

/* =========================================
   START
========================================= */

loadMenu();

