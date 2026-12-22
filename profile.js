import { db, auth } from "./firebase.js";
import { getCart } from "./cart.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  addDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* =========================================
   TRANSLATIONS
========================================= */
const translations = {
  fr: {
    page_title: "BLINK - Mon compte", profile_title: "Mon Profil", loading: "Chargement du compte…", member_badge: "Membre BLINK", account: "Compte", my_orders: "Mes Commandes", track_order: "Suivi de commande", track_unavailable: "Disponible uniquement pour les commandes actives", rewards_title: "Mes Points & Fidélité", support: "Support & Aide", privacy_policy: "Politique de Confidentialité", logout: "Déconnexion", nav_home: "Accueil", nav_explore: "Explorer", nav_cart: "Panier", nav_profile: "Profil", back: "Retour", soon: "Bientôt disponible", default_name: "Client BLINK"
  },
  ar: {
    page_title: "BLINK - حسابي", profile_title: "الملف الشخصي", loading: "جاري تحميل الحساب…", member_badge: "عضو BLINK", account: "الحساب", my_orders: "طلباتي", track_order: "تتبع الطلب", track_unavailable: "متاح فقط للطلبات النشطة", rewards_title: "النقاط والمكافآت", support: "الدعم والمساعدة", privacy_policy: "سياسة الخصوصية", logout: "تسجيل الخروج", nav_home: "الرئيسية", nav_explore: "استكشاف", nav_cart: "السلة", nav_profile: "حسابي", back: "رجوع", soon: "قريبًا", default_name: "عميل BLINK"
  },
  en: {
    page_title: "BLINK - My Account", profile_title: "My Profile", loading: "Loading your account…", member_badge: "BLINK Member", account: "Account", my_orders: "My Orders", track_order: "Track Order", track_unavailable: "Available only for active orders", rewards_title: "Rewards & Points", support: "Support & Help", privacy_policy: "Privacy Policy", logout: "Logout", nav_home: "Home", nav_explore: "Explore", nav_cart: "Cart", nav_profile: "Profile", back: "Back", soon: "Coming soon", default_name: "BLINK Customer"
  }
};

function getLang() {
  const l = QuicklyCore.getLang();
  return translations[l] ? l : "fr";
}

const lang = getLang();
const dict = translations[lang];
const t = key => dict[key] ?? translations.en[key] ?? key;

function applyLanguage() {
  document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
  const root = document.documentElement;
  root.setAttribute("lang", lang);
  root.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  document.title = t("page_title");
}

function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }

applyLanguage();
refreshIcons();

/* =========================================
   HELPERS
========================================= */
const $ = id => document.getElementById(id);

function toast(message, type = "info") {
  const container = $("toastContainer");
  if (!container) return;
  const icons = { success: "circle-check", error: "circle-alert", info: "info" };
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  const icon = document.createElement("i");
  icon.setAttribute("data-lucide", icons[type] || icons.info);
  const text = document.createElement("span");
  text.textContent = message;
  el.append(icon, text);
  container.appendChild(el);
  refreshIcons();
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 260); }, 2800);
}

function initialAvatar(name) {
  const letter = (String(name).trim()[0] || "B").toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#3B2A1A"/><text x="50%" y="50%" dy=".35em" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="56" font-weight="700">${letter.replace(/[<>&"]/g, "")}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function hideLoader() {
  const loader = $("customerLoader");
  if (!loader || loader.dataset.hiding) return;
  loader.dataset.hiding = "1";
  loader.style.opacity = "0";
  setTimeout(() => loader.remove(), 350);
}

setTimeout(hideLoader, 6000);

/* =========================================
   USER STATE + RENDER
========================================= */
let currentProfile = { name: "", phone: "", avatar: "" };

function renderUser(user) {
  const name = currentProfile.name || user.displayName || t("default_name");
  $("userName").textContent = name;
  $("userEmail").textContent = user.email || user.phoneNumber || "—";
  const avatar = $("userAvatarImg");
  avatar.onerror = () => { avatar.onerror = null; avatar.src = initialAvatar(name); };
  avatar.src = currentProfile.avatar || initialAvatar(name);
}

async function loadProfile(user) {
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) {
      const data = snap.data();
      currentProfile = {
        name: data.fullName || data.name || user.displayName || "",
        phone: data.phone || "",
        avatar: data.avatar || ""
      };

      // هدية التسجيل: إذا لم يكن للزبون حقل نقاط، نمنحه 20 نقطة ونسجلها
      if (data.points === undefined) {
        try {
          await setDoc(doc(db, "users", user.uid), { points: 20 }, { merge: true });
          await addDoc(collection(db, "pointTransactions"), {
            userId: user.uid,
            title: "مكافأة التسجيل", // Welcome Bonus
            amount: 20,
            createdAt: serverTimestamp()
          });
          console.log("Welcome bonus of 20 points granted.");
        } catch (err) {
          console.error("Failed to grant welcome bonus:", err);
        }
      }

    } else {
      currentProfile.name = user.displayName || "";
    }
  } catch (err) {
    console.error("Error fetching user profile:", err);
  }
  renderUser(user);
}

/* =========================================
   ACTIVE ORDERS + TRACK ORDER AVAILABILITY
========================================= */
// Terminal statuses: an order with any of these is NOT trackable.
// Mirrors STATUS_ALIASES / isTerminal() in track-order.js (delivered|completed, cancelled|canceled, rejected).
// Any other value (including unknown ones) is treated as active, exactly like the tracking page does.
const FINISHED = new Set(["delivered", "completed", "cancelled", "canceled", "rejected"]);
const isActiveOrder = order => !FINISHED.has(String(order.status || "").trim().toLowerCase());

let activeOrders = [];
let unsubscribeOrders = null;

const trackBtn = $("trackOrderBtn");
const trackHint = $("trackOrderHint");

function setTrackState(state) {
  if (!trackBtn) return;
  const enabled = state === "active";
  trackBtn.dataset.state = state;
  trackBtn.disabled = !enabled;
  trackBtn.setAttribute("aria-disabled", String(!enabled));
  if (trackHint) trackHint.hidden = state !== "none"; // hint only once we KNOW there is no active order
}

function updateOrderBadge() {
  const badge = $("activeOrderBadge");
  if (!badge) return;
  badge.textContent = activeOrders.length;
  badge.classList.toggle("hidden", activeOrders.length === 0);
  badge.classList.toggle("pulse-badge", activeOrders.length > 0);
}

function watchActiveOrders(user) {
  if (unsubscribeOrders) { unsubscribeOrders(); unsubscribeOrders = null; }
  setTrackState("loading");
  const q = query(collection(db, "orders"), where("uid", "==", user.uid));
  unsubscribeOrders = onSnapshot(q, snapshot => {
    activeOrders = snapshot.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(isActiveOrder)
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)); // newest first
    updateOrderBadge();
    setTrackState(activeOrders.length > 0 ? "active" : "none");
  }, err => {
    console.error("Orders listener error:", err);
    activeOrders = [];
    updateOrderBadge();
    setTrackState("none");
  });
}

if (trackBtn) {
  trackBtn.addEventListener("click", () => {
    if (trackBtn.disabled || activeOrders.length === 0) return;
    // Open the tracking page directly for the most recent active order
    location.href = `track-order.html?id=${encodeURIComponent(activeOrders[0].id)}`;
  });
}

/* =========================================
   AUTH
========================================= */
onAuthStateChanged(auth, async user => {
  if (unsubscribeOrders) { unsubscribeOrders(); unsubscribeOrders = null; }

  if (!user) {
    location.replace("login.html");
    return;
  }

  renderUser(user);
  watchActiveOrders(user);
  await loadProfile(user);
  hideLoader();
});

/* =========================================
   LOGOUT (تم إصلاحه ليعمل في WebView/SPCK)
========================================= */
const logoutBtn = $("logoutBtn");
if (logoutBtn) {
  logoutBtn.addEventListener("click", async (e) => {
    e.preventDefault(); // منع السلوك الافتراضي
    console.log("Logout clicked. Signing out...");

    // تغيير شكل الزر
    const originalHTML = logoutBtn.innerHTML;
    logoutBtn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> <span>${t("logout")}...</span>`;
    if (window.lucide) window.lucide.createIcons();

    try {
      await signOut(auth);
      console.log("Signed out successfully.");
      // إجبار المتصفح على الانتقال لصفحة اللوجن
      window.location.replace("login.html");
    } catch (err) {
      console.error("Logout error:", err);
      toast("Impossible de se déconnecter. Vérifiez votre connexion. · تعذر تسجيل الخروج، تحقق من الاتصال", "error");
      // إرجاع الزر لحالته الأصلية في حال فشل الاتصال
      logoutBtn.innerHTML = originalHTML;
      if (window.lucide) window.lucide.createIcons();
    }
  });
}

/* =========================================
   SOON PAGES
========================================= */
document.querySelectorAll("[data-soon]").forEach(link => {
  link.addEventListener("click", e => {
    e.preventDefault();
    toast(t("soon"), "info");
  });
});

/* =========================================
   CART BADGE
========================================= */
function updateCartBadge() {
  const badge = $("cartBadgeCount");
  if (!badge) return;
  let count = 0;
  try { count = getCart().reduce((sum, item) => sum + (Number(item.quantity) || 0), 0); } catch (_) {}
  badge.textContent = count;
  badge.style.display = count > 0 ? "inline-block" : "none";
}

updateCartBadge();
window.addEventListener("cart:changed", updateCartBadge);
window.addEventListener("storage", updateCartBadge);
window.addEventListener("pageshow", updateCartBadge);

// إيقاف مستمع الطلبات عند مغادرة الصفحة وإعادته عند العودة من الذاكرة (bfcache)
window.addEventListener("pagehide", () => {
  if (unsubscribeOrders) { unsubscribeOrders(); unsubscribeOrders = null; }
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted && auth.currentUser) watchActiveOrders(auth.currentUser);
});


/* =========================================
   DELETE ACCOUNT — حذف الحساب عبر الخادم
========================================= */
const DELETE_TXT = {
  fr: {
    button: "Supprimer mon compte",
    note: "La suppression est définitive : adresses, points et notifications sont effacés. Les commandes passées sont conservées sans votre nom, téléphone ni adresse (obligations comptables).",
    confirm1: "Supprimer définitivement votre compte BLINK ?",
    confirm2: "Dernière confirmation : cette action est irréversible. Continuer ?",
    working: "Suppression…",
    done: "Votre compte a été supprimé.",
    reauth: "Pour votre sécurité, reconnectez-vous puis réessayez la suppression.",
    active: "Vous avez une commande en cours. Réessayez après sa livraison.",
    fail: "Suppression impossible pour le moment. Réessayez."
  },
  ar: {
    button: "حذف حسابي",
    note: "الحذف نهائي: تُمحى العناوين والنقاط والإشعارات. وتبقى الطلبات السابقة بدون اسمك أو هاتفك أو عنوانك (لأسباب محاسبية).",
    confirm1: "هل تريد حذف حسابك في BLINK نهائياً؟",
    confirm2: "تأكيد أخير: لا يمكن التراجع عن هذا الإجراء. هل تتابع؟",
    working: "جاري الحذف…",
    done: "تم حذف حسابك.",
    reauth: "لحمايتك، سجّل الدخول من جديد ثم أعد محاولة الحذف.",
    active: "لديك طلب جارٍ. أعد المحاولة بعد توصيله.",
    fail: "تعذر الحذف حالياً. أعد المحاولة."
  },
  en: {
    button: "Delete my account",
    note: "Deletion is permanent: addresses, points and notifications are erased. Past orders are kept without your name, phone or address (accounting requirements).",
    confirm1: "Permanently delete your BLINK account?",
    confirm2: "Final confirmation: this cannot be undone. Continue?",
    working: "Deleting…",
    done: "Your account has been deleted.",
    reauth: "For your security, please sign in again and retry.",
    active: "You have an order in progress. Try again after delivery.",
    fail: "Could not delete right now. Please try again."
  }
};
const delT = (k) => (DELETE_TXT[window.QuicklyCore?.getLang?.()] || DELETE_TXT.fr)[k];
const deleteBtn = document.getElementById("deleteAccountBtn");
const deleteNote = document.getElementById("deleteAccountNote");

function renderDeleteTexts() {
  if (deleteBtn) deleteBtn.textContent = delT("button");
  if (deleteNote) deleteNote.textContent = delT("note");
}
renderDeleteTexts();
document.addEventListener("quickly:langchange", renderDeleteTexts);

deleteBtn?.addEventListener("click", async () => {
  const user = auth.currentUser;
  if (!user) { window.location.replace("login.html"); return; }
  if (!window.confirm(delT("confirm1")) || !window.confirm(delT("confirm2"))) return;

  deleteBtn.disabled = true;
  deleteBtn.textContent = delT("working");
  try {
    const idToken = await user.getIdToken(true);
    const res = await fetch("https://blink-backend.hatimlasfar812.workers.dev/api/user/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken },
      body: JSON.stringify({ confirm: "DELETE" })
    });
    const info = await res.json().catch(() => ({}));
    if (res.ok) {
      try { localStorage.clear(); } catch (e) {}
      try { await signOut(auth); } catch (e) {}
      alert(delT("done"));
      window.location.replace("index.html");
      return;
    }
    if (info.code === "REAUTH_REQUIRED") {
      alert(delT("reauth"));
      await signOut(auth);
      window.location.replace("login.html");
      return;
    }
    alert(info.code === "ACTIVE_ORDER_EXISTS" ? delT("active") : delT("fail"));
  } catch (err) {
    console.error("Delete account error:", err);
    alert(delT("fail"));
  }
  deleteBtn.disabled = false;
  renderDeleteTexts();
});
