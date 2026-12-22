import { db, auth } from "./firebase.js";
import { getCart } from "./cart.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* Existing screens for the Security rows. Set these to the real page paths of your
   password-change and privacy-settings screens. While null, the row shows "coming soon"
   instead of navigating to a guessed page. */
const ROUTES = {
  password: null, // e.g. "change-password.html"
  privacy: null   // e.g. "privacy-settings.html"
};

/* =========================================
   TRANSLATIONS
========================================= */
const translations = {
  fr: {
    title: "Compte", loading: "Chargement…", back: "Retour", close: "Fermer", member_badge: "Membre BLINK",
    personal_info: "Informations personnelles", full_name: "Nom complet", phone: "Téléphone", edit: "Modifier", add_phone: "Ajouter un numéro",
    security: "Sécurité du compte", change_password: "Changer le mot de passe", change_phone: "Changer le numéro de téléphone", manage_privacy: "Gérer la confidentialité",
    actions: "Actions du compte", logout: "Déconnexion", logout_confirm: "Voulez-vous vraiment vous déconnecter ?", cancel: "Annuler",
    secure_title: "Vos données sont sécurisées", secure_text: "Nous ne partageons jamais vos informations personnelles.",
    edit_name_title: "Modifier le nom", edit_phone_title: "Modifier le téléphone", save: "Enregistrer", saving: "Enregistrement…",
    saved: "Profil mis à jour avec succès", save_error: "Erreur lors de la mise à jour",
    invalid_name: "Veuillez saisir votre nom (2 caractères minimum)", invalid_phone: "Numéro de téléphone invalide (ex : 06XXXXXXXX)",
    soon: "Bientôt disponible", logout_error: "Échec de la déconnexion. Vérifiez votre connexion.",
    nav_home: "Accueil", nav_explore: "Explorer", nav_cart: "Panier", nav_profile: "Profil", default_name: "Client BLINK"
  },
  ar: {
    title: "الحساب", loading: "جاري التحميل…", back: "رجوع", close: "إغلاق", member_badge: "عضو BLINK",
    personal_info: "المعلومات الشخصية", full_name: "الاسم الكامل", phone: "رقم الهاتف", edit: "تعديل", add_phone: "إضافة رقم",
    security: "أمان الحساب", change_password: "تغيير كلمة المرور", change_phone: "تغيير رقم الهاتف", manage_privacy: "إدارة الخصوصية",
    actions: "إجراءات الحساب", logout: "تسجيل الخروج", logout_confirm: "هل تريد فعلًا تسجيل الخروج؟", cancel: "إلغاء",
    secure_title: "بياناتك آمنة", secure_text: "نحن لا نشارك معلوماتك الشخصية أبدًا.",
    edit_name_title: "تعديل الاسم", edit_phone_title: "تعديل رقم الهاتف", save: "حفظ", saving: "جاري الحفظ…",
    saved: "تم تحديث الملف الشخصي بنجاح", save_error: "حدث خطأ أثناء التحديث",
    invalid_name: "يرجى إدخال الاسم (حرفان على الأقل)", invalid_phone: "رقم الهاتف غير صالح (مثال: 06XXXXXXXX)",
    soon: "قريبًا", logout_error: "تعذر تسجيل الخروج. تحقق من الاتصال.",
    nav_home: "الرئيسية", nav_explore: "استكشاف", nav_cart: "السلة", nav_profile: "حسابي", default_name: "عميل BLINK"
  },
  en: {
    title: "Account", loading: "Loading…", back: "Back", close: "Close", member_badge: "BLINK Member",
    personal_info: "Personal Information", full_name: "Full Name", phone: "Phone Number", edit: "Edit", add_phone: "Add a number",
    security: "Account Security", change_password: "Change Password", change_phone: "Change Phone Number", manage_privacy: "Manage Privacy",
    actions: "Account Actions", logout: "Log Out", logout_confirm: "Do you really want to log out?", cancel: "Cancel",
    secure_title: "Your data is secure", secure_text: "We never share your personal information.",
    edit_name_title: "Edit name", edit_phone_title: "Edit phone number", save: "Save", saving: "Saving…",
    saved: "Profile updated successfully", save_error: "Could not update your profile",
    invalid_name: "Please enter your name (2 characters minimum)", invalid_phone: "Invalid phone number (e.g. 06XXXXXXXX)",
    soon: "Coming soon", logout_error: "Could not log out. Please check your connection.",
    nav_home: "Home", nav_explore: "Explore", nav_cart: "Cart", nav_profile: "Profile", default_name: "BLINK Customer"
  }
};

const lang = translations[QuicklyCore.getLang()] ? QuicklyCore.getLang() : "fr";
const dict = translations[lang];
const t = key => dict[key] ?? translations.en[key] ?? key;

const $ = id => document.getElementById(id);
const refreshIcons = () => { if (window.lucide) window.lucide.createIcons(); };

document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
document.documentElement.setAttribute("lang", lang);
document.documentElement.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
document.title = `BLINK - ${t("title")}`;
refreshIcons();

const PHONE_REGEX = /^(?:\+212|00212|0)[5-7]\d{8}$/;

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
  $("accName").textContent = name;
  $("accFullName").textContent = name;
  $("accEmail").textContent = user.email || user.phoneNumber || "—";
  $("accPhone").textContent = currentProfile.phone || t("add_phone");

  const avatar = $("accAvatar");
  const letter = $("accAvatarLetter");
  letter.textContent = (name.trim()[0] || "B").toUpperCase();
  const existing = avatar.querySelector("img");
  if (existing) existing.remove();
  if (currentProfile.avatar) {
    const img = document.createElement("img");
    img.alt = "";
    img.onerror = () => { img.remove(); letter.hidden = false; };
    img.src = currentProfile.avatar;
    letter.hidden = true;
    avatar.prepend(img);
  } else {
    letter.hidden = false;
  }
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
    } else {
      currentProfile.name = user.displayName || "";
    }
  } catch (err) {
    console.error("Error fetching user profile:", err);
  }
  renderUser(user);
}

onAuthStateChanged(auth, async user => {
  if (!user) { location.replace("login.html"); return; }
  renderUser(user);
  await loadProfile(user);
  hideLoader();
});

/* =========================================
   SHEETS
========================================= */
function openSheet(sheet) {
  sheet.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}
function closeSheet(sheet) {
  sheet.classList.add("hidden");
  if (!document.querySelector(".modal-overlay-backdrop:not(.hidden)")) document.body.style.overflow = "";
}
function closeAllSheets() {
  document.querySelectorAll(".modal-overlay-backdrop").forEach(s => s.classList.add("hidden"));
  document.body.style.overflow = "";
}

document.querySelectorAll(".modal-overlay-backdrop").forEach(sheet => {
  sheet.addEventListener("click", e => { if (e.target === sheet) closeSheet(sheet); });
  sheet.querySelectorAll("[data-close-sheet]").forEach(btn => btn.addEventListener("click", () => closeSheet(sheet)));
});
document.addEventListener("keydown", e => { if (e.key === "Escape") closeAllSheets(); });

/* ----- Name ----- */
function openNameSheet() {
  $("nameInput").value = currentProfile.name || auth.currentUser?.displayName || "";
  openSheet($("nameSheet"));
  setTimeout(() => $("nameInput").focus(), 50);
}
$("editNameBtn").addEventListener("click", openNameSheet);

$("nameForm").addEventListener("submit", async e => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user) return;
  const name = $("nameInput").value.trim();
  if (name.length < 2) { toast(t("invalid_name"), "error"); $("nameInput").focus(); return; }

  const btn = $("nameSaveBtn");
  btn.disabled = true;
  btn.textContent = t("saving");
  try {
    // Same fields the existing profile code writes
    await setDoc(doc(db, "users", user.uid), { uid: user.uid, name, fullName: name, updatedAt: serverTimestamp() }, { merge: true });
    currentProfile.name = name;
    renderUser(user);
    closeSheet($("nameSheet"));
    toast(t("saved"), "success");
  } catch (err) {
    console.error("Error updating name:", err);
    toast(t("save_error"), "error");
  } finally {
    btn.disabled = false;
    btn.textContent = t("save");
  }
});

/* ----- Phone (used by both the Edit button and Change Phone Number) ----- */
function openPhoneSheet() {
  $("phoneInput").value = currentProfile.phone || "";
  openSheet($("phoneSheet"));
  setTimeout(() => $("phoneInput").focus(), 50);
}
$("editPhoneBtn").addEventListener("click", openPhoneSheet);
$("changePhoneBtn").addEventListener("click", openPhoneSheet);

$("phoneForm").addEventListener("submit", async e => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user) return;
  const phone = $("phoneInput").value.replace(/[\s.-]/g, "");
  if (!PHONE_REGEX.test(phone)) { toast(t("invalid_phone"), "error"); $("phoneInput").focus(); return; }

  const btn = $("phoneSaveBtn");
  btn.disabled = true;
  btn.textContent = t("saving");
  try {
    await setDoc(doc(db, "users", user.uid), { uid: user.uid, phone, updatedAt: serverTimestamp() }, { merge: true });
    currentProfile.phone = phone;
    renderUser(user);
    closeSheet($("phoneSheet"));
    toast(t("saved"), "success");
  } catch (err) {
    console.error("Error updating phone:", err);
    toast(t("save_error"), "error");
  } finally {
    btn.disabled = false;
    btn.textContent = t("save");
  }
});

/* ----- Password / Privacy ----- */
function goOrSoon(path) {
  if (path) location.href = path;
  else toast(t("soon"), "info");
}
$("changePasswordBtn").addEventListener("click", () => goOrSoon(ROUTES.password));
$("privacyBtn").addEventListener("click", () => goOrSoon(ROUTES.privacy));

/* ----- Logout (with confirmation) ----- */
$("accLogoutBtn").addEventListener("click", () => openSheet($("logoutSheet")));

$("logoutConfirmBtn").addEventListener("click", async () => {
  const btn = $("logoutConfirmBtn");
  btn.disabled = true;
  try {
    await signOut(auth);
    location.replace("login.html");
  } catch (err) {
    console.error("Logout error:", err);
    toast(t("logout_error"), "error");
    btn.disabled = false;
  }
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
