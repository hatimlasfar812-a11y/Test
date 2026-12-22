/* =====================================================
   QUICKLY - core.js
   نظام مشترك للغة والاتجاه والثيم.
   يُحمَّل كسكربت عادي (غير module) داخل <head> حتى تُطبَّق
   الإعدادات قبل أول رسم للصفحة (لا وميض للثيم الفاتح).
   ===================================================== */
(function () {
  "use strict";

  var LANG_KEY = "quickly_lang";
  var THEME_KEY = "quickly_theme";
  var LANGS = ["fr", "ar", "en"];
  var DEFAULT_LANG = "fr";
  var root = document.documentElement;

  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* تخزين غير متاح */ } }
  function drop(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  function validLang(l) {
    l = String(l || "").toLowerCase().slice(0, 2);
    return LANGS.indexOf(l) > -1 ? l : null;
  }
  function validTheme(t) { return t === "dark" || t === "light" ? t : null; }

  /* ---- استعادة الإعدادات (مع ترحيل المفاتيح القديمة "lang" و"language") ---- */
  var lang = validLang(read(LANG_KEY)) || validLang(read("lang")) || validLang(read("language")) || DEFAULT_LANG;
  drop("lang");
  drop("language");
  if (validLang(read(LANG_KEY)) !== lang) write(LANG_KEY, lang);

  var theme = validTheme(read(THEME_KEY));
  if (!theme) {
    var prefersDark = false;
    try { prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { /* ignore */ }
    theme = prefersDark ? "dark" : "light"; // قيمة أولية فقط، ولا تُحفظ حتى يختار المستخدم
  }

  /* ---- التطبيق على <html> ---- */
  function applyLang(l) {
    root.setAttribute("lang", l);
    root.setAttribute("dir", l === "ar" ? "rtl" : "ltr");
  }
  function applyTheme(t) {
    if (t === "dark") root.setAttribute("data-theme", "dark");
    else root.removeAttribute("data-theme");
  }
  applyLang(lang);
  applyTheme(theme);

  function emit(name, detail) {
    try { document.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* ignore */ }
  }

  /* ---- مزامنة عناصر التحكم الموجودة في الصفحة (إن وجدت) ---- */
  function syncControls() {
    var sel = document.getElementById("languageSelect");
    if (sel) sel.value = lang;
    var tog = document.getElementById("darkModeToggle");
    if (tog) tog.checked = theme === "dark";
  }

  var api = {
    languages: LANGS.slice(),
    getLang: function () { return lang; },
    getTheme: function () { return theme; },
    isRTL: function () { return lang === "ar"; },
    setLang: function (l, fromStorage) {
      l = validLang(l);
      if (!l || l === lang) return;
      lang = l;
      if (!fromStorage) write(LANG_KEY, l);
      applyLang(l);
      syncControls();
      emit("quickly:langchange", { lang: l });
    },
    setTheme: function (t, fromStorage) {
      t = validTheme(t);
      if (!t || t === theme) return;
      theme = t;
      if (!fromStorage) write(THEME_KEY, t);
      applyTheme(t);
      syncControls();
      emit("quickly:themechange", { theme: t });
    },
    toggleTheme: function () { api.setTheme(theme === "dark" ? "light" : "dark"); }
  };
  window.QuicklyCore = api;

  /* ---- ربط عناصر التحكم + مزامنة التبويبات الأخرى ---- */
  document.addEventListener("DOMContentLoaded", function () {
    syncControls();
    var sel = document.getElementById("languageSelect");
    if (sel) sel.addEventListener("change", function (e) { api.setLang(e.target.value); });
    var tog = document.getElementById("darkModeToggle");
    if (tog) tog.addEventListener("change", function (e) { api.setTheme(e.target.checked ? "dark" : "light"); });
  });

  window.addEventListener("storage", function (e) {
    if (e.key === LANG_KEY) api.setLang(e.newValue, true);
    if (e.key === THEME_KEY) api.setTheme(e.newValue, true);
  });
})();

/* =====================================================
   BLINK — Native bridge + Offline banner
   - على الويب: يعرض شريط "لا يوجد اتصال" فقط.
   - داخل Capacitor: زر الرجوع، شريط الحالة، الروابط الخارجية، شاشة البداية.
   لا يُنفَّذ أي كود أصلي إن لم تكن الإضافة مثبّتة.
   ===================================================== */
(function () {
  "use strict";

  var MSG = {
    fr: { off: "Pas de connexion Internet", on: "Connexion rétablie" },
    ar: { off: "لا يوجد اتصال بالإنترنت", on: "عاد الاتصال" },
    en: { off: "No internet connection", on: "Back online" }
  };
  function msg(k) {
    var l = (window.QuicklyCore && window.QuicklyCore.getLang()) || "fr";
    return (MSG[l] || MSG.fr)[k];
  }

  /* ---- شريط انقطاع الاتصال ---- */
  var bar = null, hideTimer = null;
  function ensureBar() {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");
    bar.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:100000;padding:calc(8px + env(safe-area-inset-top,0px)) 16px 8px;text-align:center;font:600 13px/1.4 Cairo,Inter,sans-serif;color:#fff;transform:translateY(-110%);transition:transform .25s ease;pointer-events:none";
    document.body.appendChild(bar);
    return bar;
  }
  function showBar(text, bg, autoHide) {
    var b = ensureBar();
    clearTimeout(hideTimer);
    b.textContent = text;
    b.style.background = bg;
    b.style.transform = "translateY(0)";
    if (autoHide) hideTimer = setTimeout(function () { b.style.transform = "translateY(-110%)"; }, 2200);
  }
  window.addEventListener("offline", function () { showBar(msg("off"), "#B42318", false); });
  window.addEventListener("online", function () { showBar(msg("on"), "#3B2A1A", true); });
  document.addEventListener("DOMContentLoaded", function () {
    if (navigator.onLine === false) showBar(msg("off"), "#B42318", false);
  });

  /* ---- Capacitor ---- */
  var cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  var P = cap.Plugins || {};
  var ROOT_PAGES = ["", "index.html"];

  function currentPage() {
    var p = location.pathname.split("/").pop();
    return p || "index.html";
  }

  // زر الرجوع في أندرويد: رجوع في السجل، وعلى الصفحة الرئيسية يخرج من التطبيق
  if (P.App && P.App.addListener) {
    P.App.addListener("backButton", function (e) {
      var modal = document.querySelector(".modal-overlay-backdrop:not(.hidden), .product-modal.active");
      if (modal) {
        var close = modal.querySelector(".close-sheet-btn, .pm-close-btn");
        if (close) { close.click(); return; }
        modal.classList.add("hidden"); modal.classList.remove("active");
        return;
      }
      var drawer = document.getElementById("sideDrawer");
      if (drawer && drawer.classList.contains("open")) { drawer.classList.remove("open"); document.getElementById("drawerOverlay") && document.getElementById("drawerOverlay").classList.add("hidden"); return; }
      if (ROOT_PAGES.indexOf(currentPage()) > -1 || !e.canGoBack) { P.App.exitApp && P.App.exitApp(); }
      else history.back();
    });
  }

  // شريط الحالة
  function syncStatusBar() {
    if (!P.StatusBar) return;
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    try {
      P.StatusBar.setStyle({ style: dark ? "DARK" : "LIGHT" });
      if (cap.getPlatform() === "android") P.StatusBar.setBackgroundColor({ color: dark ? "#3A2A1A" : "#FFD59A" });
    } catch (e) {}
  }
  syncStatusBar();
  document.addEventListener("quickly:themechange", syncStatusBar);

  // الروابط الخارجية (واتساب، خرائط، اتصال) تُفتح خارج الـ WebView
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest && ev.target.closest("a[href]");
    if (!a) return;
    var href = a.getAttribute("href") || "";
    if (/^tel:|^mailto:|^sms:/i.test(href)) return;
    if (/^https?:\/\//i.test(href) && a.host !== location.host) {
      ev.preventDefault();
      if (P.Browser && P.Browser.open) P.Browser.open({ url: a.href });
      else window.open(a.href, "_system");
    }
  }, true);

  // إخفاء شاشة البداية الأصلية بعد جاهزية الصفحة
  window.addEventListener("load", function () {
    if (P.SplashScreen && P.SplashScreen.hide) setTimeout(function () { P.SplashScreen.hide(); }, 200);
  });
})();
