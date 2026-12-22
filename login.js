/* =====================================================
   BLINK — Customer Login (Sign In + OTP)
   Strict Auth: NO auto-creation of user documents.
===================================================== */
import { doc, getDocFromServer } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { auth, db } from "./firebase.js";
import {
  GoogleAuthProvider, signInWithPopup, RecaptchaVerifier, signInWithPhoneNumber,
  signOut, setPersistence, browserLocalPersistence, browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

window.__blinkLogin = true;
auth.languageCode = "ar";

/* ===== DOM ===== */
const $ = id => document.getElementById(id);
const VIEWS = ["signin", "otp"];
const signinForm = $("signinForm"), otpForm = $("otpForm");
const signinPhone = $("signinPhone"), signinName = $("signinName");
const otpInput = $("otpInput"), rememberCb = $("rememberMe");
const signinBtn = $("signinBtn"), confirmBtn = $("confirmBtn"), googleSignin = $("googleSignin");
const resendBtn = $("resendBtn"), resendText = $("resendText"), otpPhoneEl = $("otpPhone");
const lockables = Array.from(document.querySelectorAll(".js-lock"));
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

/* ===== STATE ===== */
let busy = false, redirecting = false, currentView = "signin";
let confirmation = null, verifier = null, pendingPhone = "";
let resendTimer = null, cooldownUntil = 0;

class AppError extends Error {
  constructor(key) { super(key); this.key = key; }
}

/* ===== TEXT ===== */
const TEXT = {
  err_network: "لا يوجد اتصال بالإنترنت. تحقق من الشبكة وحاول مجدداً.",
  err_timeout: "استغرقت العملية وقتاً طويلاً. تحقق من الشبكة وحاول مجدداً.",
  err_generic: "حدث خطأ غير متوقع. حاول مرة أخرى.",
  err_name: "يرجى إدخال اسمك الكامل (حرفين على الأقل).",
  err_phone_invalid: "أدخل رقم هاتف صحيحاً، مثال: 06 12 34 56 78.",
  err_code_invalid: "الرمز غير صحيح. تحقق من الأرقام الستة وحاول مجدداً.",
  err_code_expired: "انتهت صلاحية الرمز. اطلب رمزاً جديداً.",
  err_too_many: "محاولات كثيرة. انتظر بضع دقائق ثم حاول مجدداً.",
  err_popup_blocked: "تم حظر نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة وحاول مجدداً.",
  err_browser: "هذا المتصفح لا يدعم تسجيل الدخول. افتح الصفحة في Chrome أو Safari.",
  err_unavailable: "طريقة الدخول هذه غير متاحة حالياً. تواصل مع الدعم.",
  err_disabled: "هذا الحساب معطّل. تواصل مع الدعم.",
  err_captcha: "فشل التحقق الأمني. أعد تحميل الصفحة وحاول مجدداً.",
  err_profile: "تعذر التحقق من حسابك. حاول مرة أخرى.",
  err_account_not_found: "هذا الحساب غير مسجل في Blink. يرجى التواصل مع الدعم لإنشاء حساب.",
  err_role_driver: "هذا حساب سائق. سجّل الدخول من تطبيق Blink Driver.",
  err_role_partner: "هذا حساب مطعم. سجّل الدخول من تطبيق Blink Partner.",
  err_role_admin: "هذا حساب إدارة. سجّل الدخول من تطبيق Blink Admin.",
  err_role_unknown: "نوع هذا الحساب غير مدعوم هنا. تواصل مع الدعم.",
  resend_in: "إعادة إرسال الرمز بعد"
};
const t = key => TEXT[key] || key;

/* ===== MESSAGES ===== */
function showAlert(key) {
  const box = $("alert-" + currentView);
  box.textContent = t(key);
  box.classList.remove("hidden");
}
function setFieldError(input, errId, key) {
  $(errId).textContent = t(key);
  $(errId).classList.remove("hidden");
  input.setAttribute("aria-invalid", "true");
}
function clearFieldError(input, errId) {
  $(errId).textContent = "";
  $(errId).classList.add("hidden");
  input.removeAttribute("aria-invalid");
}
function clearAllMessages() {
  document.querySelectorAll(".alert, .field-error").forEach(e => { e.textContent = ""; e.classList.add("hidden"); });
  document.querySelectorAll("[aria-invalid]").forEach(i => i.removeAttribute("aria-invalid"));
}

/* ===== VIEWS & BUSY ===== */
function showView(name, focusId) {
  currentView = name;
  VIEWS.forEach(v => $("view-" + v).classList.toggle("active", v === name));
  clearAllMessages();
  window.scrollTo(0, 0);
  if (focusId) setTimeout(() => $(focusId)?.focus(), 60);
}
const showCard = () => document.body.classList.remove("is-checking");
function setBusy(on, activeBtn) {
  busy = on;
  lockables.forEach(b => {
    b.disabled = on;
    if (!on) { b.classList.remove("is-loading"); b.removeAttribute("aria-busy"); }
  });
  if (on && activeBtn) { activeBtn.classList.add("is-loading"); activeBtn.setAttribute("aria-busy", "true"); }
}
function toEnglishDigits(s) {
  return String(s || "").replace(/[\u0660-\u0669\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) & 0xF));
}
function withTimeout(promise, ms) {
  let id;
  const limit = new Promise((_, reject) => { id = setTimeout(() => reject(new AppError("err_timeout")), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(id));
}

/* ===== ERRORS ===== */
const CODES = {
  "auth/popup-blocked": "err_popup_blocked",
  "auth/network-request-failed": "err_network", "unavailable": "err_network",
  "auth/invalid-phone-number": "err_phone_invalid", "auth/missing-phone-number": "err_phone_invalid",
  "auth/invalid-verification-code": "err_code_invalid", "auth/missing-verification-code": "err_code_invalid",
  "auth/code-expired": "err_code_expired", "auth/session-expired": "err_code_expired",
  "auth/too-many-requests": "err_too_many", "auth/quota-exceeded": "err_too_many",
  "auth/user-disabled": "err_disabled",
  "auth/captcha-check-failed": "err_captcha", "auth/invalid-app-credential": "err_captcha",
  "auth/operation-not-allowed": "err_unavailable", "auth/unauthorized-domain": "err_unavailable",
  "auth/web-storage-unsupported": "err_browser", "auth/operation-not-supported-in-this-environment": "err_browser",
  "auth/admin-restricted-operation": "err_account_not_found",
  "permission-denied": "err_profile"
};
const CANCELLED = ["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"];

function handleError(err) {
  if (CANCELLED.includes(err?.code)) return;
  // الرمز فقط: كائن خطأ Firebase قد يحتوي رقم الهاتف أو البريد
  console.error("Login error:", err?.code || err?.key || err?.message);
  const key = err instanceof AppError ? err.key : CODES[err?.code] || "err_generic";

  if (currentView === "otp" && (key === "err_code_invalid" || key === "err_code_expired")) {
    setFieldError(otpInput, "errOtp", key);
    if (key === "err_code_expired") { cooldownUntil = 0; startResendTimer(); }
    return;
  }
  if (key === "err_phone_invalid" && currentView === "signin") {
    setFieldError(signinPhone, "errSigninPhone", key); return;
  }
  showAlert(key);
}

/* ===== ACCOUNT ROLE (STRICT) ===== */
function getAccountType(userData) {
  const role = String(userData.role || "").trim().toLowerCase();
  if (role === "admin") return "admin";
  if (role === "driver" || userData.driverDocId) return "driver";
  if (role === "partner" || userData.partnerId || userData.restaurantId) return "partner";
  return !role || role === "customer" ? "customer" : "unknown";
}

async function safeSignOut() {
  try { await signOut(auth); } catch (e) { console.warn("Sign-out failed:", e?.code); }
}

/* fresh = دخول جديد: أي فشل في التحقق ينهي الجلسة.
   جلسة محفوظة: لا ننهيها بسبب خلل مؤقت في الشبكة. */
async function routeUser(user, fresh) {
  try {
    const snap = await withTimeout(getDocFromServer(doc(db, "users", user.uid)), 15000);
    if (!snap.exists()) throw new AppError("err_account_not_found");
    const type = getAccountType(snap.data());
    if (type !== "customer") throw new AppError("err_role_" + type);
  } catch (err) {
    const denied = err instanceof AppError && err.key !== "err_timeout";
    if (fresh || denied) await safeSignOut();
    throw err;
  }
  redirecting = true;
  window.location.replace("index.html");
}

/* ===== EXISTING SESSION (مرة واحدة عند التحميل) ===== */
const checkTimeout = setTimeout(showCard, 4000);
auth.authStateReady().then(async () => {
  clearTimeout(checkTimeout);
  const user = auth.currentUser;
  if (!user || busy || redirecting) { showCard(); return; }
  setBusy(true);
  try {
    await routeUser(user, false);
  } catch (err) {
    showCard();
    handleError(err);
  } finally {
    if (!redirecting) setBusy(false);
  }
});

/* ===== REMEMBER ME ===== */
function applyPersistence() {
  const mode = rememberCb.checked ? browserLocalPersistence : browserSessionPersistence;
  return setPersistence(auth, mode).catch(e => console.warn("Persistence:", e?.code));
}

/* ===== GOOGLE AUTH ===== */
googleSignin.addEventListener("click", async () => {
  if (busy) return;
  clearAllMessages();
  if (!navigator.onLine) { showAlert("err_network"); return; }
  setBusy(true, googleSignin);
  try {
    applyPersistence(); // بدون await حتى لا يحظر المتصفح النافذة
    const result = await signInWithPopup(auth, provider);
    await routeUser(result.user, true);
  } catch (err) {
    handleError(err);
  } finally {
    if (!redirecting) setBusy(false);
  }
});

/* ===== PHONE AUTH ===== */
function normalizePhone(raw) {
  let p = toEnglishDigits(raw).replace(/[\s().\-\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  p = p.replace(/^\+2120/, "+212");
  if (p.startsWith("+212")) return /^\+212[5-8]\d{8}$/.test(p) ? p : "";
  if (p.startsWith("+")) return /^\+[1-9]\d{7,14}$/.test(p) ? p : "";
  const m = p.match(/^(?:0|212)?([5-8]\d{8})$/);
  return m ? "+212" + m[1] : "";
}

/* عنصر جديد لكل Verifier: clear() لا يفرغ العنصر في الوضع المخفي */
function getVerifier() {
  if (!verifier) {
    const slot = document.createElement("div");
    $("recaptcha-container").replaceChildren(slot);
    verifier = new RecaptchaVerifier(auth, slot, { size: "invisible" });
  }
  return verifier;
}
function resetVerifier() {
  try { verifier?.clear(); } catch (e) { console.warn("Recaptcha cleanup:", e?.code); }
  verifier = null;
}
async function requestCode(phone) {
  try {
    return await withTimeout(signInWithPhoneNumber(auth, phone, getVerifier()), 60000);
  } finally {
    resetVerifier();
  }
}

/* المؤقت يعتمد على الساعة، فلا يتأخر عند الانتقال لتطبيق الرسائل */
function stopResendTimer() { clearInterval(resendTimer); resendTimer = null; }
function startResendTimer() {
  stopResendTimer();
  const render = () => {
    const left = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
    resendText.textContent = t("resend_in") + " 0:" + String(left).padStart(2, "0");
    resendText.classList.toggle("hidden", !left);
    resendBtn.classList.toggle("hidden", !!left);
    if (!left) stopResendTimer();
  };
  render();
  if (cooldownUntil > Date.now()) resendTimer = setInterval(render, 500);
}

function openOtp() {
  otpPhoneEl.textContent = pendingPhone;
  otpInput.value = "";
  showView("otp", "otpInput");
  startResendTimer();
}

signinForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (busy) return;
  clearAllMessages();
  const phone = normalizePhone(signinPhone.value);
  if (signinName.value.trim().length < 2) { setFieldError(signinName, "errSigninName", "err_name"); return; }
  if (!phone) { setFieldError(signinPhone, "errSigninPhone", "err_phone_invalid"); return; }

  // العودة ثم المتابعة بنفس الرقم خلال المهلة لا ترسل رسالة جديدة
  if (confirmation && phone === pendingPhone && cooldownUntil > Date.now()) { openOtp(); return; }
  if (!navigator.onLine) { showAlert("err_network"); return; }

  setBusy(true, signinBtn);
  try {
    confirmation = await requestCode(phone);
    pendingPhone = phone;
    cooldownUntil = Date.now() + 30000;
    openOtp();
  } catch (err) {
    handleError(err);
  } finally {
    setBusy(false);
  }
});

otpForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (busy || !confirmation) return;
  clearAllMessages();
  const code = toEnglishDigits(otpInput.value).replace(/\D/g, "");
  if (code.length !== 6) { setFieldError(otpInput, "errOtp", "err_code_invalid"); return; }

  setBusy(true, confirmBtn);
  let user = null;
  try {
    await applyPersistence();
    const pending = confirmation.confirm(code);
    try {
      user = (await withTimeout(pending, 20000)).user;
    } catch (err) {
      if (err.key === "err_timeout") pending.then(safeSignOut, () => {});
      throw err;
    }
    await routeUser(user, true);
  } catch (err) {
    if (user) { confirmation = null; leaveOtp(); } // الرمز استُهلك
    handleError(err);
  } finally {
    if (!redirecting) setBusy(false);
  }
});

resendBtn.addEventListener("click", async () => {
  if (busy || !pendingPhone || cooldownUntil > Date.now()) return;
  clearAllMessages();
  if (!navigator.onLine) { showAlert("err_network"); return; }
  setBusy(true);
  try {
    confirmation = await requestCode(pendingPhone);
    otpInput.value = "";
  } catch (err) {
    handleError(err);
  } finally {
    cooldownUntil = Date.now() + 30000; // حتى بعد الفشل
    startResendTimer();
    setBusy(false);
  }
});

/* ===== NAVIGATION ===== */
$("backSignin").addEventListener("click", () => {
  let sameSite = false;
  try { sameSite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (_) {}
  if (sameSite && history.length > 1) history.back();
  else window.location.href = "index.html";
});
function leaveOtp() {
  stopResendTimer();
  otpInput.value = "";
  showView("signin");
}
$("backOtp").addEventListener("click", leaveOtp);
$("otpToSignin").addEventListener("click", leaveOtp);

/* ===== INPUT HELPERS ===== */
[[signinName, "errSigninName"], [signinPhone, "errSigninPhone"], [otpInput, "errOtp"]].forEach(([input, errId]) => {
  input.addEventListener("input", () => clearFieldError(input, errId));
  input.addEventListener("focus", () => {
    setTimeout(() => input.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
  });
});
otpInput.addEventListener("input", () => {
  otpInput.value = toEnglishDigits(otpInput.value).replace(/\D/g, "").slice(0, 6);
});
// تهيئة reCAPTCHA مبكراً لتسريع أول إرسال
signinPhone.addEventListener("focus", () => { getVerifier().render().catch(resetVerifier); }, { once: true });
