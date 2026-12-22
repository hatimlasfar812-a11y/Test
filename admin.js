/* ═══════════════════════════════════════════════════════
   ONE CALL ADMIN v9.0 — Clean Monochrome UI + Full Features
═══════════════════════════════════════════════════════ */

console.log("🚀 admin.js v9.0 بدأ");

setTimeout(() => {
    const loader = document.getElementById("appLoader");
    const unauth = document.getElementById("unauthorizedScreen");
    if (loader && !loader.classList.contains("hidden")) {
        loader.classList.add("hidden");
        if (unauth) unauth.classList.remove("hidden");
    }
}, 5000);

import { db, auth } from "./firebase-admin.js";
import { initFCM, clearFCMAuth } from "./notifications.js?v=1";
import {
    onAuthStateChanged, signInWithEmailAndPassword, signOut,
    createUserWithEmailAndPassword, getAuth, updateProfile
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import {
    doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc,
    collection, query, orderBy, limit, where, onSnapshot,
   serverTimestamp, writeBatch, increment, runTransaction,
   Timestamp, deleteField
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import {
    initializeApp as initializeSecondaryApp, deleteApp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";

console.log("✅ Imports جاهزة");


/* ═══ CONFIG ═══ */
const firebaseConfig = {
    apiKey: "AIzaSyAIVM0mpmmPUlTipfa6H7dA0G1UUnuaelY",
    authDomain: "quickly-5856d.firebaseapp.com",
    projectId: "quickly-5856d",
    storageBucket: "quickly-5856d.firebasestorage.app",
    messagingSenderId: "589837703010",
    appId: "1:589837703010:web:99d18d82236eee45e9be3b"
};

const BUSINESS_CONFIG = {
    driverCommission: 20,        
    driverCommissionPercent: 0,  
    maxAssignDistanceKm: 15,     
    driverLocationFreshnessMs: 5 * 60 * 1000 
};

let secondaryAppInstance = null;
let secondaryAuthInstance = null;
function getSecondaryAuth() {
    if (!secondaryAuthInstance) {
        secondaryAppInstance = initializeSecondaryApp(firebaseConfig, "secondary-" + Date.now());
        secondaryAuthInstance = getAuth(secondaryAppInstance);
    }
    return secondaryAuthInstance;
}
async function cleanupSecondaryApp() {
    try {
        if (secondaryAppInstance) {
            await deleteApp(secondaryAppInstance);
            secondaryAppInstance = null;
            secondaryAuthInstance = null;
        }
    } catch (e) {}
}


/* ═══ STATE ═══ */
const stateCache = {
    zones: [], coupons: [], offers: [], banners: [],
    driverReviews: [], driverEarnings: [],
    restaurants: [], stores: [], orders: [], drivers: [],
    hypermarkets: [], hyperProducts: [], syncLogs: [],
    menuProducts: [], storeProducts: [], auditLogs: [],
    mapInstance: null, mapMarkers: { drivers: {}, restaurants: {}, stores: {}, hypermarkets: {} },
    shopsCategory: "all",
    driversSearch: "", driversStatus: "all", driversVerification: "all",
    hyperProductsSearch: "",
    ordersSearch: "", ordersStatus: "all",
    ordersPage: 1, ordersPerPage: 15,
    lastOrderCount: 0,
    adminName: "", adminEmail: ""
};

let activeUnsubscribers = [];
let ordersChartInstance = null;
let pendingConfirmAction = null;
let currentStoreSection = "shops";

const DRIVER_STATUS = {
    ONLINE_AVAILABLE: "online_available",
    ONLINE_BUSY: "online_busy",
    OFFLINE: "offline",
    ON_BREAK: "on_break",
    SUSPENDED: "suspended",
    PENDING_VERIFICATION: "pending_verification"
};

const HYPER_CHAINS = {
    carrefour: { name: "Carrefour", color: "#0057B8", icon: "🛒" },
    marjane: { name: "Marjane", color: "#E30613", icon: "🏪" },
    bim: { name: "BIM", color: "#0066CC", icon: "🔵" },
    labelvie: { name: "Label Vie", color: "#00A651", icon: "🌿" },
    aswak: { name: "Aswak Assalam", color: "#F7941D", icon: "🏬" },
    atimab: { name: "Atacadao", color: "#E2231A", icon: "🛍️" },
    custom: { name: "مخصص", color: "#64748B", icon: "⚙️" }
};

const PRODUCT_CATEGORIES = [
    { value: "beverages", label: "مشروبات" },
    { value: "dairy", label: "حليب" },
    { value: "bakery", label: "مخبوزات" },
    { value: "meat", label: "لحوم" },
    { value: "fruits", label: "فواكه" },
    { value: "cleaning", label: "تنظيف" },
    { value: "hygiene", label: "عناية" },
    { value: "other", label: "أخرى" }
];


/* ═══ LUCIDE ═══ */
function refreshIcons() {
    if (window.lucide?.createIcons) {
        try { window.lucide.createIcons(); } catch (e) {}
    }
}
window.refreshIcons = refreshIcons;


/* ═══ HELPERS ═══ */
function setText(id, t) { const el = document.getElementById(id); if (el) el.textContent = t; }
function setValue(id, v) { const el = document.getElementById(id); if (el) el.value = v ?? ""; }
function hidePreview(id) { const el = document.getElementById(id); if (el) el.classList.add("hidden"); }
function showPreview(id, src) { const el = document.getElementById(id); if (el) { el.src = src; el.classList.remove("hidden"); } }
function setElementWidth(id, w) { const el = document.getElementById(id); if (el) el.style.width = w; }

function safe(str) {
    if (str === null || str === undefined) return "";
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
function safeAttr(s) { return safe(s); }
function escapeJs(str) {
    if (!str) return "";
    return String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;");
}

function statusBadge(status) {
    const map = {
        active: ['status-active', 'نشط'],
        delivered: ['status-active', 'مكتمل'],
        online: ['status-active', 'متصل'],
        pending: ['status-pending', 'معلق'],
        confirmed: ['status-preparing', 'مؤكد'],
        preparing: ['status-preparing', 'قيد التحضير'],
        ready: ['status-busy', 'جاهز'],
        assigned: ['status-preparing', 'معين'],
        accepted: ['status-preparing', 'مقبول'],
        searching_driver: ['status-busy', 'عرض على سائق'],
        picked_up: ['status-busy', 'مستلم'],
        on_the_way: ['status-busy', 'في الطريق'],
        cancelled: ['status-cancelled', 'ملغي'],
        rejected: ['status-cancelled', 'مرفوض'],
        offline: ['status-inactive', 'غير متصل']
    };
    const [cls, label] = map[status] || ['status-pending', status || 'جديد'];
    return `<span class="badge ${cls}">${label}</span>`;
}

function driverStatusBadge(status) {
    const map = {
        online_available: ['status-active', 'متاح'],
        online_busy: ['status-busy', 'مشغول'],
        offline: ['status-inactive', 'غير متصل'],
        on_break: ['status-pending', 'استراحة'],
        suspended: ['status-cancelled', 'موقوف'],
        pending_verification: ['status-pending', 'قيد التحقق']
    };
    const [cls, label] = map[status] || ['status-inactive', status];
    return `<span class="badge ${cls}">${label}</span>`;
}

function vehicleLabel(v) {
    const map = { moto: "موتو", scooter: "سكوتر", car: "سيارة", bike: "دراجة", van: "شاحنة" };
    return map[v] || safe(v || "—");
}

function formatRelativeTime(date) {
    const diff = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diff < 60) return "الآن";
    if (diff < 3600) return Math.floor(diff / 60) + " د";
    if (diff < 86400) return Math.floor(diff / 3600) + " س";
    return Math.floor(diff / 86400) + " ي";
}

function calculateDistance(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat/2) ** 2 +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLng/2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}


/* ═══ MODALS ═══ */
window.openModal = function (id) {
    document.getElementById(id)?.classList.remove("hidden");
    setTimeout(refreshIcons, 50);
};
window.closeModal = function (id) {
    document.getElementById(id)?.classList.add("hidden");
};
window.openConfirmModal = function (title, msg, cb) {
    setText("confirmModalTitle", title);
    setText("confirmModalMsg", msg);
    pendingConfirmAction = cb;
    openModal("confirmModal");
};


/* ═══ TOAST + SOUND ═══ */
window.showToast = function (message, type = "success") {
    let cont = document.getElementById("toastContainer");
    if (!cont) {
        cont = document.createElement("div");
        cont.id = "toastContainer";
        cont.className = "toast-container";
        document.body.appendChild(cont);
    }
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    cont.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = "0";
        setTimeout(() => toast.remove(), 300);
    }, 3500);
};

function playOrderSound() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = 1000;
        osc.type = "sine";
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
        osc.start();
        osc.stop(ctx.currentTime + 0.5);
    } catch (e) {}
}


/* ═══ FILE UPLOAD ═══ */
const CLOUDINARY_CLOUD_NAME = "av1r74zg";
const CLOUDINARY_UPLOAD_PRESET = "blink_unsigned";

window.handleFileUpload = function(event, targetInputId, previewId) {
    const file = event.target.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        showToast("الرجاء اختيار صورة صالحة", "error");
        event.target.value = "";
        return;
    }

    showToast("جاري رفع الصورة...", "info");

    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const MAX = 1000;
            let width = img.width;
            let height = img.height;
            if (width > height) {
                if (width > MAX) { height *= MAX / width; width = MAX; }
            } else {
                if (height > MAX) { width *= MAX / height; height = MAX; }
            }

            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            canvas.getContext("2d").drawImage(img, 0, 0, width, height);

            canvas.toBlob(async (blob) => {
                if (!blob) {
                    showToast("فشل معالجة الصورة", "error");
                    return;
                }
                try {
                    const fd = new FormData();
                    fd.append("file", blob);
                    fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);

                    const resp = await fetch(
                        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
                        { method: "POST", body: fd }
                    );
                    if (!resp.ok) throw new Error("HTTP " + resp.status);
                    const data = await resp.json();
                    if (!data.secure_url) throw new Error("no url");

                    const url = data.secure_url.replace("/upload/", "/upload/f_auto,q_auto,w_600/");

                    const input = document.getElementById(targetInputId);
                    if (input) input.value = url;
                    showPreview(previewId, url);
                    showToast("تم رفع الصورة بنجاح", "success");
                } catch (err) {
                    console.error("Image upload failed:", err);
                    showToast("فشل رفع الصورة، حاول مجدداً", "error");
                    event.target.value = "";
                }
            }, "image/jpeg", 0.85);
        };
        img.onerror = function() {
            showToast("فشل قراءة الصورة، جرب صورة أخرى", "error");
        };
        img.src = e.target.result;
    };
    reader.onerror = function() {
        showToast("فشل في قراءة الملف", "error");
    };
    reader.readAsDataURL(file);
};

window.getCurrentLocation = function (latId, lngId) {
    if (!navigator.geolocation) {
        return showToast("متصفحك لا يدعم تحديد الموقع", "error");
    }
    showToast("📍 جاري تحديد الموقع...", "info");
    navigator.geolocation.getCurrentPosition(
        pos => {
            setValue(latId, pos.coords.latitude.toFixed(6));
            setValue(lngId, pos.coords.longitude.toFixed(6));
            showToast("✅ تم التحديد", "success");
        },
        err => showToast("فشل: " + err.message, "error"),
        { enableHighAccuracy: true, timeout: 10000 }
    );
};


/* ═══ NAVIGATION ═══ */
window.switchTab = function (tabName) {
    console.log("📑 Tab:", tabName);
    document.querySelectorAll(".nav-item").forEach(el => el.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach(el => el.classList.remove("active"));

    const navItem = document.querySelector(`.nav-item[data-tab="${tabName}"]`);
    const pane = document.getElementById(`tab-${tabName}`);
    if (navItem) navItem.classList.add("active");
    if (pane) pane.classList.add("active");

    document.getElementById("sidebar")?.classList.remove("open");
    document.getElementById("sidebarOverlay")?.classList.remove("show");

    const breadcrumb = document.getElementById("breadcrumb");
    if (breadcrumb && navItem) {
        const iconEl = navItem.querySelector("[data-lucide]");
        const iconName = iconEl?.getAttribute("data-lucide") || "layout-dashboard";
        const label = navItem.querySelector("span")?.textContent || "";
        breadcrumb.innerHTML = `<i data-lucide="${iconName}"></i><span>${label}</span>`;
        refreshIcons();
    }

    if (tabName === "driver-map") {
        setTimeout(() => {
            initDriversMap();
            if (stateCache.mapInstance) {
                try { stateCache.mapInstance.invalidateSize(); } catch(e) {}
            }
        }, 500);
    }
};

function setupNavigation() {
    document.querySelectorAll(".nav-item").forEach(item => {
        item.addEventListener("click", () => {
            switchTab(item.dataset.tab);
        });
    });
    document.getElementById("mobileToggle")?.addEventListener("click", () => {
        document.getElementById("sidebar")?.classList.toggle("open");
        document.getElementById("sidebarOverlay")?.classList.toggle("show");
    });
    document.getElementById("sidebarOverlay")?.addEventListener("click", () => {
        document.getElementById("sidebar")?.classList.remove("open");
        document.getElementById("sidebarOverlay")?.classList.remove("show");
    });
        const darkToggle = document.getElementById("darkModeToggle");
    if (localStorage.getItem("adminTheme") === "dark") document.body.classList.add("dark-mode");
    if (darkToggle) darkToggle.checked = document.body.classList.contains("dark-mode");
    darkToggle?.addEventListener("change", () => {
        document.body.classList.toggle("dark-mode", darkToggle.checked);
        localStorage.setItem("adminTheme", darkToggle.checked ? "dark" : "light");
        refreshIcons();
    });
}


/* ═══ CATEGORY TABS ═══ */
function setupCategoryTabs() {
    document.querySelectorAll(".cat-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            document.querySelectorAll(".cat-tab").forEach(t => t.classList.remove("active"));
            tab.classList.add("active");
            stateCache.shopsCategory = tab.dataset.cat;
            renderShopsTable();
        });
    });
}


/* ═══ AUTH ═══ */
function initAuth() {
    onAuthStateChanged(auth, async (user) => {
        if (user) {
    // 🔔 تفعيل إشعارات الإدارة
    initFCM({ db, auth, appType: "admin" }).catch(e => console.warn("[FCM] Admin init failed:", e));
}
        const loader = document.getElementById("appLoader");
        const adminApp = document.getElementById("adminApp");
        const unauthorized = document.getElementById("unauthorizedScreen");

        try {
            if (!user) {
                loader?.classList.add("hidden");
                unauthorized?.classList.remove("hidden");
                adminApp?.classList.add("hidden");
                stopRealtimeListeners();
                refreshIcons();
                return;
            }
            const userSnap = await getDoc(doc(db, "users", user.uid));
            if (!userSnap.exists() || userSnap.data().role !== "admin") {
                await signOut(auth);
                return;
            }
            const userData = userSnap.data();
            stateCache.adminName = userData.name || user.email;
            stateCache.adminEmail = user.email;
            
            const nameEl = document.getElementById("adminNameDisplay");
            const emailEl = document.getElementById("adminEmailDisplay");
            if (nameEl) nameEl.textContent = stateCache.adminName;
            if (emailEl) emailEl.textContent = stateCache.adminEmail;

            loader?.classList.add("hidden");
            unauthorized?.classList.add("hidden");
            adminApp?.classList.remove("hidden");

            refreshIcons();
            showToast("مرحبا " + (stateCache.adminName || ""), "success");
            initRealtimeListeners();
        } catch (err) {
            console.error(err);
            loader?.classList.add("hidden");
            unauthorized?.classList.remove("hidden");
            adminApp?.classList.add("hidden");
        }
    });

    document.getElementById("adminLoginForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const errorBox = document.getElementById("loginError");
        errorBox?.classList.add("hidden");
        try {
            await signInWithEmailAndPassword(auth,
                document.getElementById("loginEmail").value.trim(),
                document.getElementById("loginPassword").value);
        } catch (err) {
            if (errorBox) {
                errorBox.textContent = "البريد أو كلمة المرور غير صحيحة";
                errorBox.classList.remove("hidden");
            }
        }
    });

    document.getElementById("logoutBtn")?.addEventListener("click", async () => {
        try { await signOut(auth); showToast("تم الخروج", "success"); } catch (e) {}
    });
}


/* ═══ REALTIME LISTENERS ═══ */
function initRealtimeListeners() {
    stopRealtimeListeners();
    console.log("🔴 تفعيل المستمعين...");

    try {
        activeUnsubscribers.push(onSnapshot(collection(db, "restaurants"), snap => {
            stateCache.restaurants = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderRestaurantsTable();
            updateDashboardMetrics();
            updateMapMarkers();
            setText("badgeRestaurants", stateCache.restaurants.length);
        }, err => console.warn("Restaurants:", err.message)));

        activeUnsubscribers.push(onSnapshot(collection(db, "stores"), snap => {
            stateCache.stores = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderShopsTable();
            renderParaTable();
            updateDashboardMetrics();
            updateMapMarkers();
            const shops = stateCache.stores.filter(s => s.section === "shops" || !s.section);
            setText("badgeShops", shops.length);
        }, err => console.warn("Stores:", err.message)));

        activeUnsubscribers.push(onSnapshot(
            query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(200)),
            snap => {
                const newOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                if (stateCache.lastOrderCount > 0 && newOrders.length > stateCache.lastOrderCount) {
                    const newest = newOrders[0];
                    showToast(`🔔 طلب جديد من ${newest.customerName || "عميل"}`, "info");
                    playOrderSound();
                }
                stateCache.lastOrderCount = newOrders.length;
                stateCache.orders = newOrders;
                updateDashboardMetrics();
                updateRecentOrdersTable();
                renderOrdersTable();
                                updatePendingOrdersBadge();
                refreshLeaderboardIfActive();
                }, err => console.warn("Orders:", err.message)));

        activeUnsubscribers.push(onSnapshot(collection(db, "drivers"), snap => {
            stateCache.drivers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderDriversTable();
            updateDriverStats();
            updateDashboardMetrics();
            populateAuthDriverDropdown();
            updateMapMarkers();
        }, err => console.warn("Drivers:", err.message)));

        activeUnsubscribers.push(onSnapshot(collection(db, "hypermarkets"), snap => {
            stateCache.hypermarkets = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderHypermarkets();
            updateHyperStats();
            updateMapMarkers();
        }, err => console.warn("Hypermarkets:", err.message)));

        activeUnsubscribers.push(onSnapshot(
            query(collection(db, "driver_earnings"), orderBy("createdAt", "desc"), limit(300)),
            snap => {
                stateCache.driverEarnings = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            }, err => {}));

        activeUnsubscribers.push(onSnapshot(
            query(collection(db, "hypermarket_products"), orderBy("updatedAt", "desc"), limit(300)),
            snap => {
                stateCache.hyperProducts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                renderHyperProductsTable();
                updateHyperStats();
            }, err => {}));

        activeUnsubscribers.push(onSnapshot(
            query(collection(db, "sync_logs"), orderBy("createdAt", "desc"), limit(50)),
            snap => {
                stateCache.syncLogs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                renderSyncLogs();
            }, err => {}));

        activeUnsubscribers.push(onSnapshot(
            query(collection(db, "admin_audit"), orderBy("createdAt", "desc"), limit(100)),
            snap => {
                stateCache.auditLogs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                renderAuditTable();
            }, err => {}));

        activeUnsubscribers.push(onSnapshot(doc(db, "settings", "services"), snap => {
            const data = snap.exists() ? snap.data() : {};
            Object.entries(SERVICE_TOGGLE_IDS).forEach(([key, id]) => {
                const el = document.getElementById(id);
                if (el) el.checked = data[key] !== false;
            });
        }, err => console.warn("Services:", err.message)));
        
        activeUnsubscribers.push(onSnapshot(doc(db, "settings", "ordering"), snap => {
            fillOrderingForm(snap.exists() ? snap.data() : {});
        }, err => console.warn("Ordering settings:", err.message)));

        activeUnsubscribers.push(onSnapshot(collection(db, "zones"), snap => {
            stateCache.zones = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderZonesTable();
        }, err => {}));

        activeUnsubscribers.push(onSnapshot(collection(db, "coupons"), snap => {
            stateCache.coupons = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderCouponsTable();
        }, err => {}));

        activeUnsubscribers.push(onSnapshot(collection(db, "offers"), snap => {
            stateCache.offers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderOffersTable();
            populateOfferRestaurantsDropdown();
        }, err => {}));

        activeUnsubscribers.push(onSnapshot(collection(db, "banners"), snap => {
            stateCache.banners = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderBannersTable();
        }, err => {}));

        activeUnsubscribers.push(onSnapshot(
            query(collection(db, "driver_reviews"), orderBy("createdAt", "desc"), limit(200)),
            snap => {
                stateCache.driverReviews = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                renderReviewsTable();
                renderDriversTable();
                refreshLeaderboardIfActive();
            }, err => {}));

        console.log("✅ كل المستمعين جاهزون");
    } catch (err) {
        console.error("❌ خطأ:", err);
    }
}

function stopRealtimeListeners() {
    activeUnsubscribers.forEach(u => { try { u(); } catch {} });
    activeUnsubscribers = [];
}

function updatePendingOrdersBadge() {
    const pending = stateCache.orders.filter(o => o.status === "pending" || o.status === "confirmed").length;
    const badge = document.getElementById("pendingOrdersBadge");
    if (badge) {
        badge.textContent = pending;
        badge.classList.toggle("hidden", pending === 0);
    }
}


/* ═══ DASHBOARD ═══ */
function updateDashboardMetrics() {
    setText("statTotalRestaurants", stateCache.restaurants.length);
    const activeShops = stateCache.stores.filter(s => (s.section === "shops" || !s.section) && s.status === "active").length;
    setText("statActiveStores", activeShops + stateCache.hypermarkets.length);
    setText("statOnlineDrivers", stateCache.drivers.filter(d => d.status === "online").length);

    const now = new Date();
    const todayOrders = stateCache.orders.filter(o => {
        if (!o.createdAt?.toDate) return false;
        const d = o.createdAt.toDate();
        return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });

    setText("statTodayOrders", todayOrders.length);
    const activeStatuses = ["pending", "confirmed", "preparing", "ready", "assigned", "accepted", "picked_up", "on_the_way"];
    setText("statActiveOrders", stateCache.orders.filter(o => activeStatuses.includes(o.status)).length);

    const todaySales = todayOrders.reduce((s, o) => s + Number(o.totalAmount ?? o.total ?? 0), 0);
    setText("statTodaySales", todaySales.toFixed(2) + " د.م");
    setText("repOrdersToday", todayOrders.length);
    setText("repSalesToday", todaySales.toFixed(2) + " د.م");

    const monthSales = stateCache.orders.reduce((s, o) => {
        if (!o.createdAt?.toDate) return s;
        const d = o.createdAt.toDate();
        if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear())
            return s + Number(o.totalAmount ?? o.total ?? 0);
        return s;
    }, 0);
    setText("repSalesMonth", monthSales.toFixed(2) + " د.م");

    const total = stateCache.orders.length || 1;
    const completed = stateCache.orders.filter(o => o.status === "delivered").length;
    const pending = stateCache.orders.filter(o => activeStatuses.includes(o.status)).length;
    const cancelled = stateCache.orders.filter(o => o.status === "cancelled" || o.status === "rejected").length;
    const c = Math.round(completed / total * 100);
    const p = Math.round(pending / total * 100);
    const x = Math.round(cancelled / total * 100);
    setElementWidth("repCompletedBar", c + "%"); setText("repCompletedPercent", c + "%");
    setElementWidth("repPendingBar", p + "%"); setText("repPendingPercent", p + "%");
    setElementWidth("repCancelledBar", x + "%"); setText("repCancelledPercent", x + "%");

    updateMiniChart(todayOrders);
}

function updateRecentOrdersTable() {
    const table = document.getElementById("dashRecentOrdersTable");
    if (!table) return;
    const recent = stateCache.orders.slice(0, 6);
    if (!recent.length) {
        table.innerHTML = `<tr><td colspan="5" class="text-center empty-state"><p>لا توجد طلبات.</p></td></tr>`;
        return;
    }
    table.innerHTML = recent.map(o => `
        <tr>
            <td><span class="order-id">#${o.id.substring(0, 6)}</span></td>
            <td>${safe(o.customerName || "عميل")}</td>
            <td>${safe(o.restaurantName || o.storeName || "متجر")}</td>
            <td><strong>${Number(o.totalAmount ?? o.total ?? 0).toFixed(2)} د.م</strong></td>
            <td>${statusBadge(o.status)}</td>
        </tr>
    `).join("");
}

function updateMiniChart(todayOrders) {
    const canvas = document.getElementById("ordersMiniChart");
    if (!canvas || typeof Chart === "undefined") return;
    const hours = Array(24).fill(0);
    todayOrders.forEach(o => {
        if (o.createdAt?.toDate) hours[o.createdAt.toDate().getHours()]++;
    });
    if (ordersChartInstance) ordersChartInstance.destroy();
    ordersChartInstance = new Chart(canvas, {
        type: "line",
        data: {
            labels: Array.from({ length: 24 }, (_, i) => i + "h"),
            datasets: [{
                label: "الطلبات", data: hours,
                borderColor: "#18181B", 
                backgroundColor: "rgba(24, 24, 27, 0.1)",
                fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, ticks: { precision: 0 } },
                x: { ticks: { maxTicksLimit: 8, font: { size: 10 } } }
            }
        }
    });
}

window.refreshDashboard = function () {
    updateDashboardMetrics();
    updateRecentOrdersTable();
    showToast("تم التحديث", "success");
};


/* ═══ RESTAURANTS ═══ */
function renderRestaurantsTable() {
    const tbody = document.getElementById("restaurantsTableBody");
    if (!tbody) return;
    const search = document.getElementById("searchRestaurantInput")?.value.toLowerCase().trim() || "";
    let list = stateCache.restaurants;
    if (search) list = list.filter(r => (r.name || "").toLowerCase().includes(search));

    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center empty-state"><p>لا توجد مطاعم.</p></td></tr>`;
        return;
    }
    tbody.innerHTML = list.map(r => {
        const open = r.isOpen !== false;
        const hasLoc = r.location?.lat && r.location?.lng;
        return `
            <tr>
                <td>
                    <div class="driver-cell">
                        <img src="${safeAttr(r.image || 'https://via.placeholder.com/40')}" class="img-thumb" onerror="this.src='https://via.placeholder.com/40'">
                        <div>
                            <strong>${safe(r.name || "—")}</strong>
                            ${!hasLoc ? '<br><small style="color:#F59E0B;font-size:10px;">📍 بدون موقع</small>' : ''}
                        </div>
                    </div>
                </td>
                <td>${safe(r.categoryName || r.cuisine || r.category || "مطعم")}</td>
                <td>${safe(r.phone || "-")}</td>
                <td>${safe(r.deliveryTime || "30 min")}</td>
                <td>${hasLoc ? '<span class="badge status-active">متوفر</span>' : '<span class="badge status-pending">مفقود</span>'}</td>
                <td>
                    <button class="badge ${open ? "status-active" : "status-cancelled"}" onclick="toggleRestaurantStatus('${r.id}', ${open})">
                        ${open ? "مفتوح" : "مغلق"}
                    </button>
                </td>
                <td>
                    <button class="btn-sm btn-secondary" onclick="openMenuManager('${r.id}', '${escapeJs(r.name || "")}')"><i data-lucide="list"></i></button>
                    <button class="btn-sm btn-secondary" onclick="openEditRestaurantModal('${r.id}')"><i data-lucide="pen"></i></button>
                    <button class="btn-sm btn-danger" onclick="deleteRestaurant('${r.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`;
    }).join("");
    refreshIcons();
}
populateOfferRestaurantsDropdown();
window.openAddRestaurantModal = function () {
    document.getElementById("restaurantForm")?.reset();
    document.getElementById("restFormId").value = "";
    document.getElementById("restModalTitle").textContent = "إضافة مطعم جديد";
    document.getElementById("restFormIsOpen").checked = true;
    hidePreview("restImgPreview");
    openModal("restaurantModal");
};
window.openEditRestaurantModal = function(id) {
    const r = stateCache.restaurants.find(x => x.id === id);
    if (!r) return showToast("المطعم غير موجود", "error");
    
    document.getElementById("restaurantForm")?.reset();
    document.getElementById("restModalTitle").textContent = "تعديل المطعم";
    
    setValue("restFormId", r.id);
    setValue("restFormName", r.name || "");
    setValue("restFormCuisine", r.cuisine || r.category || "");
    setValue("restFormCategoryName", r.categoryName || "");
    setValue("restFormTime", r.deliveryTime || "");
    setValue("restFormPhone", r.phone || "");
    setValue("restFormAddress", r.address || "");
    setValue("restFormImage", r.image || "");
    setValue("restFormLat", r.location?.lat ?? "");
    setValue("restFormLng", r.location?.lng ?? "");
    
    const free = r.freeDelivery === true || r.deliveryFee === "Free";
    setValue("restFormFee", free ? 0 : (Number(r.deliveryFee) || 0));
    document.getElementById("restFormFreeDelivery").checked = free;
    document.getElementById("restFormTodayOffer").checked = !!r.todayOffer;
    document.getElementById("restFormIsOpen").checked = r.isOpen !== false;
    
    if (r.image) showPreview("restImgPreview", r.image);
    else hidePreview("restImgPreview");
    
    openModal("restaurantModal");
};



window.deleteRestaurant = function (id) {
    openConfirmModal("حذف المطعم", "سيتم الحذف مع المنيو", async () => {
        try {
            const snap = await getDocs(collection(db, "restaurants", id, "menu"));
            const batch = writeBatch(db);
            snap.forEach(m => batch.delete(m.ref));
            await batch.commit();
            await deleteDoc(doc(db, "restaurants", id));
            showToast("تم", "success");
        } catch { showToast("فشل", "error"); }
    });
};

window.toggleRestaurantStatus = async function (id, cur) {
    try {
        await updateDoc(doc(db, "restaurants", id), { isOpen: !cur, updatedAt: serverTimestamp() });
        showToast(!cur ? "فُتح" : "أُغلق", "success");
    } catch { showToast("فشل", "error"); }
};


/* ═══ MENU ═══ */
window.openMenuManager = async function (restId, restName) {
    setText("menuModalTitle", "المنيو: " + restName);
    setText("menuModalSub", "إضافة وتعديل وحذف الوجبات");
    document.getElementById("menuProductForm")?.reset();
    document.getElementById("menuProdRestId").value = restId;
    document.getElementById("menuProdId").value = "";
    hidePreview("menuImgPreview");
    openModal("menuModal");
    await loadRestaurantMenu(restId);
};

async function loadRestaurantMenu(restId) {
    const tbody = document.getElementById("menuProductsTableBody");
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="4" class="text-center">جاري التحميل...</td></tr>`;
    try {
        const snap = await getDocs(collection(db, "restaurants", restId, "menu"));
        stateCache.menuProducts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        if (!stateCache.menuProducts.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center empty-state"><p>لا توجد وجبات.</p></td></tr>`;
            return;
        }
        tbody.innerHTML = stateCache.menuProducts.map(p => `
            <tr>
                <td><img src="${safeAttr(p.image || 'https://via.placeholder.com/40')}" class="img-thumb"></td>
                <td><strong>${safe(p.name)}</strong></td>
                <td>${Number(p.price || 0).toFixed(2)} د.م</td>
                <td>
                    <button class="btn-sm btn-secondary" onclick="editMenuProduct('${restId}', '${p.id}')"><i data-lucide="pen"></i></button>
                    <button class="btn-sm btn-danger" onclick="deleteMenuProduct('${restId}', '${p.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`).join("");
        refreshIcons();
    } catch { tbody.innerHTML = `<tr><td colspan="4" class="text-center text-danger">فشل</td></tr>`; }
}

window.editMenuProduct = function (restId, pid) {
    const p = stateCache.menuProducts.find(x => x.id === pid);
    if (!p) return;
    setValue("menuProdId", p.id);
    setValue("menuProdRestId", restId);
    setValue("menuProdName", p.name || "");
    setValue("menuProdPrice", p.price || 0);
    setValue("menuProdCat", p.category || "");
    setValue("menuProdImage", p.image || "");
    setValue("menuProdDesc", p.description || "");
    if (p.image) showPreview("menuImgPreview", p.image);
    showToast("جاهز للتعديل", "info");
};

window.deleteMenuProduct = function (restId, pid) {
    openConfirmModal("حذف الوجبة", "تأكيد؟", async () => {
        try {
            await deleteDoc(doc(db, "restaurants", restId, "menu", pid));
            showToast("تم", "success");
            await loadRestaurantMenu(restId);
        } catch { showToast("فشل", "error"); }
    });
};


/* ═══ SHOPS ═══ */
function renderShopsTable() {
    const tbody = document.getElementById("shopsTableBody");
    if (!tbody) return;
    const shopCats = ["Fashion", "Electronics", "Perfume", "Accessories", "Home", "Sports", "Gifts", "Other"];
    let stores = stateCache.stores.filter(s => {
        const cat = s.categoryType || s.category || "";
        const sec = s.section || "";
        return sec === "shops" || shopCats.includes(cat) || (!sec && shopCats.includes(cat));
    });
    if (stateCache.shopsCategory !== "all") {
        stores = stores.filter(s => (s.categoryType || "") === stateCache.shopsCategory);
    }
    if (!stores.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center empty-state"><p>لا توجد متاجر.</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stores.map(s => {
        const hasLoc = s.location?.lat && s.location?.lng;
        return `
            <tr>
                <td>
                    <div class="driver-cell">
                        <img src="${safeAttr(s.image)}" class="img-thumb" onerror="this.src='https://via.placeholder.com/40'">
                        <div>
                            <strong>${safe(s.name)}</strong>
                            ${!hasLoc ? '<br><small style="color:#F59E0B;font-size:10px;">📍 بدون موقع</small>' : ''}
                        </div>
                    </div>
                </td>
                <td><span class="badge badge-gray">${safe(s.categoryType || s.section || "عام")}</span></td>
                <td>${safe(s.phone || "-")}</td>
                <td>${statusBadge(s.status || "active")}</td>
                <td>
                    <button class="btn-sm btn-secondary" onclick="openStoreProductsManager('${s.id}', '${escapeJs(s.name || "")}')"><i data-lucide="boxes"></i></button>
                    <button class="btn-sm btn-danger" onclick="deleteStore('${s.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`;
    }).join("");
    refreshIcons();
}

function renderParaTable() {
    const tbody = document.getElementById("paraTableBody");
    if (!tbody) return;
    const stores = stateCache.stores.filter(s => s.section === "parapharmacy");
    if (!stores.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center empty-state"><p>لا توجد متاجر.</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stores.map(s => `
        <tr>
            <td>
                <div class="driver-cell">
                    <img src="${safeAttr(s.image)}" class="img-thumb">
                    <div><strong>${safe(s.name)}</strong></div>
                </div>
            </td>
            <td><span class="badge badge-gray">${safe(s.categoryType || "عناية")}</span></td>
            <td>${safe(s.phone || "-")}</td>
            <td>${statusBadge(s.status || "active")}</td>
            <td>
                <button class="btn-sm btn-secondary" onclick="openStoreProductsManager('${s.id}', '${escapeJs(s.name || "")}')"><i data-lucide="boxes"></i></button>
                <button class="btn-sm btn-danger" onclick="deleteStore('${s.id}')"><i data-lucide="trash-2"></i></button>
            </td>
        </tr>
    `).join("");
    refreshIcons();
}

window.openAddStoreModal = function (section) {
    currentStoreSection = section || "shops";
    document.getElementById("storeForm")?.reset();
    document.getElementById("storeModalTitle").textContent = "إضافة متجر";
    hidePreview("storeImgPreview");
    openModal("storeModal");
};

window.deleteStore = function (id) {
    openConfirmModal("حذف المتجر", "سيتم الحذف مع منتجاته", async () => {
        try {
            const prods = await getDocs(collection(db, "stores", id, "products"));
            const batch = writeBatch(db);
            prods.forEach(p => batch.delete(p.ref));
            await batch.commit();
            await deleteDoc(doc(db, "stores", id));
            showToast("تم", "success");
        } catch { showToast("فشل", "error"); }
    });
};


/* ═══ STORE PRODUCTS ═══ */
window.openStoreProductsManager = async function (storeId, storeName) {
    setText("storeProductsModalTitle", "منتجات: " + storeName);
    setText("storeProductsModalSub", "إدارة المنتجات");
    document.getElementById("storeProductForm")?.reset();
    document.getElementById("storeProdStoreId").value = storeId;
    document.getElementById("storeProdId").value = "";
    hidePreview("storeProdImgPreview");
    openModal("storeProductsModal");
    await loadStoreProducts(storeId);
};

async function loadStoreProducts(storeId) {
    const tbody = document.getElementById("storeProductsTableBody");
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="4" class="text-center">جاري التحميل...</td></tr>`;
    try {
        const snap = await getDocs(collection(db, "stores", storeId, "products"));
        stateCache.storeProducts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        if (!stateCache.storeProducts.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center empty-state"><p>لا توجد منتجات.</p></td></tr>`;
            return;
        }
        tbody.innerHTML = stateCache.storeProducts.map(p => `
            <tr>
                <td><img src="${safeAttr(p.image)}" class="img-thumb"></td>
                <td><strong>${safe(p.name)}</strong></td>
                <td>${Number(p.price || 0).toFixed(2)} د.م</td>
                <td>
                    <button class="btn-sm btn-secondary" onclick="editStoreProduct('${storeId}', '${p.id}')"><i data-lucide="pen"></i></button>
                    <button class="btn-sm btn-danger" onclick="deleteStoreProduct('${storeId}', '${p.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`).join("");
        refreshIcons();
    } catch { tbody.innerHTML = `<tr><td colspan="4" class="text-center text-danger">فشل</td></tr>`; }
}

window.editStoreProduct = function (storeId, pid) {
    const p = stateCache.storeProducts.find(x => x.id === pid);
    if (!p) return;
    setValue("storeProdId", p.id);
    setValue("storeProdName", p.name || "");
    setValue("storeProdPrice", p.price || 0);
    setValue("storeProdCat", p.category || "");
    setValue("storeProdImage", p.image || "");
    setValue("storeProdDesc", p.description || "");
    if (p.image) showPreview("storeProdImgPreview", p.image);
    showToast("جاهز", "info");
};

window.deleteStoreProduct = function (storeId, pid) {
    openConfirmModal("حذف المنتج", "تأكيد؟", async () => {
        try {
            await deleteDoc(doc(db, "stores", storeId, "products", pid));
            showToast("تم", "success");
            await loadStoreProducts(storeId);
        } catch { showToast("فشل", "error"); }
    });
};


/* ═══ DRIVERS ═══ */
function computeDriverLiveStatus(driver) {
    const adminStatus = driver.adminStatus || "active";
    if (adminStatus === "banned") return DRIVER_STATUS.SUSPENDED;
    if (adminStatus === "suspended_temp") {
        const until = driver.suspendedUntil?.toDate?.();
        if (!until || until > new Date()) return DRIVER_STATUS.SUSPENDED;
    }
    if (driver.verificationStatus === "pending") return DRIVER_STATUS.PENDING_VERIFICATION;

    const online = driver.status === "online" || driver.status === "online_busy";
    const lastHeartbeat = driver.lastHeartbeat?.toDate?.();
    const stale = !lastHeartbeat || (Date.now() - lastHeartbeat.getTime() > 120000);

    if (!online || stale) return DRIVER_STATUS.OFFLINE;
    if (driver.onBreak === true) return DRIVER_STATUS.ON_BREAK;
    if (driver.currentOrderId || driver.currentRequestId) return DRIVER_STATUS.ONLINE_BUSY;
    return DRIVER_STATUS.ONLINE_AVAILABLE;
}

function updateDriverStats() {
    const drivers = stateCache.drivers;
    const stats = { total: drivers.length, online: 0, available: 0, busy: 0, offline: 0, suspended: 0 };
    drivers.forEach(d => {
        const s = computeDriverLiveStatus(d);
        if (s === DRIVER_STATUS.ONLINE_AVAILABLE) { stats.online++; stats.available++; }
        else if (s === DRIVER_STATUS.ONLINE_BUSY) { stats.online++; stats.busy++; }
        else if (s === DRIVER_STATUS.OFFLINE) stats.offline++;
        else if (s === DRIVER_STATUS.ON_BREAK) stats.online++;
        else if (s === DRIVER_STATUS.SUSPENDED) stats.suspended++;
    });
    setText("drvStatTotal", stats.total);
    setText("drvStatOnline", stats.online);
    setText("drvStatAvailable", stats.available);
    setText("drvStatBusy", stats.busy);
    setText("drvStatOffline", stats.offline);
    setText("drvStatSuspended", stats.suspended);
}

function getFilteredDrivers() {
    let list = [...stateCache.drivers];
    if (stateCache.driversSearch) {
        const q = stateCache.driversSearch.toLowerCase();
        list = list.filter(d =>
            (d.name || "").toLowerCase().includes(q) ||
            (d.phone || "").includes(q) ||
            (d.driverId || "").toLowerCase().includes(q));
    }
    if (stateCache.driversStatus !== "all") list = list.filter(d => computeDriverLiveStatus(d) === stateCache.driversStatus);
    if (stateCache.driversVerification !== "all") list = list.filter(d => (d.verificationStatus || "pending") === stateCache.driversVerification);
    return list;
}
// تقييم السائق الحقيقي من driver_reviews (مفتاح الربط: معرّف مستند السائق)
function getDriverRatingStats(driverDocId) {
    let sum = 0, count = 0;
    stateCache.driverReviews.forEach(r => {
        if (r.driverId !== driverDocId) return;
        const v = Number(r.rating);
        if (Number.isFinite(v) && v >= 1 && v <= 5) { sum += v; count++; }
    });
    return { average: count ? sum / count : 0, count };
}
function renderDriversTable() {
    const tbody = document.getElementById("driversTableBody");
    if (!tbody) return;
    const list = getFilteredDrivers();
    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center empty-state"><p>لا يوجد سائقون.</p></td></tr>`;
        refreshIcons();
        return;
    }

    tbody.innerHTML = list.map(d => {
        const liveStatus = computeDriverLiveStatus(d);
        const { average: ratingAvg, count: ratingCount } = getDriverRatingStats(d.id);
        const verif = d.verificationStatus || "pending";
        const verifBadge = verif === "verified" ? '<span class="badge status-active">موثق</span>' :
                          verif === "rejected" ? '<span class="badge status-cancelled">مرفوض</span>' :
                          '<span class="badge status-pending">قيد المراجعة</span>';
        const hasLoc = d.location?.lat && d.location?.lng;
        return `
            <tr>
                <td>
                    <div class="driver-cell">
                        <img src="${safeAttr(d.image || 'https://via.placeholder.com/40')}" class="img-thumb" onerror="this.src='https://via.placeholder.com/40'">
                        <div>
                            <strong>${safe(d.name || "—")}</strong>
                            ${!hasLoc ? '<br><small style="color:#F59E0B;font-size:10px;">📍 بدون موقع</small>' : ''}
                        </div>
                    </div>
                </td>
                <td><span class="order-id">${safe(d.driverId || "—")}</span></td>
                <td>${safe(d.phone || "-")}</td>
                <td>${vehicleLabel(d.vehicle)}</td>
                <td>${driverStatusBadge(liveStatus)}</td>
                <td>${verifBadge}</td>
                <td>${ratingCount > 0 ? `<span class="rating-display">⭐ ${ratingAvg.toFixed(1)} <small>(${ratingCount})</small></span>` : '<small>—</small>'}</td>
                <td>
                    <button class="btn-sm btn-secondary" onclick="openDriverControlModal('${d.id}')"><i data-lucide="gavel"></i></button>
                    <button class="btn-sm btn-secondary" onclick="openEditDriverModal('${d.id}')"><i data-lucide="pen"></i></button>
                    <button class="btn-sm btn-danger" onclick="deleteDriver('${d.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`;
    }).join("");
    refreshIcons();
}

async function generateUniqueDriverId() {
    const existing = new Set(stateCache.drivers.map(d => d.driverId));
    for (let i = 0; i < 30; i++) {
        const num = Math.floor(10000 + Math.random() * 90000);
        const id = `OC-D-${num}`;
        if (!existing.has(id)) return id;
    }
    throw new Error("تعذر توليد ID");
}

window.regenerateDriverId = async function () {
    try {
        setValue("driverFormId", await generateUniqueDriverId());
        showToast("تم", "success");
    } catch (e) { showToast(e.message, "error"); }
};

window.openAddDriverModal = async function () {
    document.getElementById("driverForm")?.reset();
    document.getElementById("driverFormFirebaseId").value = "";
    document.getElementById("driverModalTitleText").textContent = "إضافة سائق";
    try { setValue("driverFormId", await generateUniqueDriverId()); } catch {}
    document.getElementById("driverFormAdminStatus").value = "active";
    document.getElementById("driverFormVerification").value = "pending";
    hidePreview("driverImgPreview");
    hidePreview("driverCinPreview");
    openModal("driverModal");
};

window.openEditDriverModal = function (id) {
    const d = stateCache.drivers.find(x => x.id === id);
    if (!d) return;
    document.getElementById("driverModalTitleText").textContent = "تعديل السائق";
    setValue("driverFormFirebaseId", d.id);
    setValue("driverFormId", d.driverId || "");
    setValue("driverFormName", d.name || "");
    setValue("driverFormPhone", d.phone || "");
    setValue("driverFormEmail", d.email || "");
    setValue("driverFormVehicle", d.vehicle || "moto");
    setValue("driverFormPlate", d.plate || "");
    setValue("driverFormAdminStatus", d.adminStatus || "active");
    setValue("driverFormVerification", d.verificationStatus || "pending");
    setValue("driverFormImage", d.image || "");
    setValue("driverFormCinImage", d.cinImage || "");
    getDoc(doc(db, "drivers", d.id, "private", "docs")).then(sn => {
        const v = sn.exists() ? (sn.data().cinImage || "") : (d.cinImage || "");
        setValue("driverFormCinImage", v);
        if (v) showPreview("driverCinPreview", v);
    }).catch(() => {});
    setValue("driverFormAdminNotes", d.adminNotes || "");
    if (d.image) showPreview("driverImgPreview", d.image);
    if (d.cinImage) showPreview("driverCinPreview", d.cinImage);
    openModal("driverModal");
};

window.openDriverControlModal = function (id) {
    const d = stateCache.drivers.find(x => x.id === id);
    if (!d) return;
    setValue("ctrlDriverFirebaseId", d.id);
    setText("ctrlDriverNameTitle", d.name);
    setValue("ctrlDriverAdminStatus", d.adminStatus || "active");
    setValue("ctrlDriverReason", d.adminNotes || "");
    toggleSuspensionField(d.adminStatus || "active");
    openModal("driverControlModal");
};

window.toggleSuspensionField = function (status) {
    const grp = document.getElementById("suspensionDurationGroup");
    if (grp) grp.style.display = status === "suspended_temp" ? "block" : "none";
};

window.deleteDriver = function (id) {
    openConfirmModal("حذف السائق", "سيتم الحذف", async () => {
        try {
            await deleteDoc(doc(db, "drivers", id));
            showToast("تم", "success");
        } catch { showToast("فشل", "error"); }
    });
};

function generateTempPassword(length = 10) {
    const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    let pwd = "";
    for (let i = 0; i < length; i++) pwd += chars[Math.floor(Math.random() * chars.length)];
    return pwd;
}

window.regenerateTempPassword = () => setValue("createAuthPassword", generateTempPassword());

window.copyToClipboard = function (text) {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => showToast("تم النسخ", "success"));
};

window.openCreateAuthModal = function () {
    const sel = document.getElementById("createAuthDriverSelect");
    if (sel) {
        const noAuth = stateCache.drivers.filter(d => !d.uid);
        sel.innerHTML = `<option value="">-- اختر (${noAuth.length} بدون حساب) --</option>` +
            noAuth.map(d => `<option value="${d.id}">${safe(d.name)} - ${safe(d.driverId)}</option>`).join("");
    }
    setValue("createAuthEmail", "");
    setValue("createAuthDriverId", "");
    setValue("createAuthDriverDocId", "");
    setValue("createAuthPassword", generateTempPassword());
    openModal("createAuthModal");
};

function populateAuthDriverDropdown() {
    const sel = document.getElementById("createAuthDriverSelect");
    if (!sel) return;
    const current = sel.value;
    const noAuth = stateCache.drivers.filter(d => !d.uid);
    sel.innerHTML = `<option value="">-- اختر (${noAuth.length} بدون حساب) --</option>` +
        noAuth.map(d => `<option value="${d.id}">${safe(d.name)} - ${safe(d.driverId)}</option>`).join("");
    if (current) sel.value = current;
}

document.addEventListener("change", (e) => {
    if (e.target.id === "createAuthDriverSelect") {
        const driverId = e.target.value;
        const d = stateCache.drivers.find(x => x.id === driverId);
        setValue("createAuthDriverDocId", driverId);
        setValue("createAuthDriverId", d?.driverId || "");
        setValue("createAuthEmail", d?.email || "");
    }
});

async function createDriverAuthAccount(driverDocId, driverId, password, email) {
    const secondaryAuth = getSecondaryAuth();
    const generatedEmail = email || `${driverId.toLowerCase()}@drivers.onecall.app`;
    const cred = await createUserWithEmailAndPassword(secondaryAuth, generatedEmail, password);
    const uid = cred.user.uid;
    try { await updateProfile(cred.user, { displayName: driverId }); } catch {}
    try { await signOut(secondaryAuth); } catch {}

    const driver = stateCache.drivers.find(d => d.id === driverDocId);
    await setDoc(doc(db, "users", uid), {
        name: driver?.name || "سائق",
        email: generatedEmail,
        role: "driver",
        driverDocId, driverId,
        mustChangePassword: true,
        createdAt: serverTimestamp()
    });
    await updateDoc(doc(db, "drivers", driverDocId), {
        uid, email: generatedEmail,
        authCreatedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    });
    return { uid, email: generatedEmail };
}

/* ═══════════════════════════════════════════════════════
   PARTNER ACCOUNT CREATION (Restaurant Partner)
═══════════════════════════════════════════════════════ */

function slugifyPartnerEmail(name) {
    const slug = String(name || "partner")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\w\s.-]/g, "")
        .replace(/\s+/g, ".")
        .replace(/\.+/g, ".")
        .replace(/^\.|\.$/g, "")
        .substring(0, 24) || "partner";
    return `${slug}@partner.blink.ma`;
}

window.openCreatePartnerAuthModal = function() {
    const sel = document.getElementById("createPartnerRestaurantSelect");
    if (!sel) {
        console.error("createPartnerRestaurantSelect not found in DOM");
        return;
    }
    
    const restaurants = stateCache.restaurants || [];
    const available = restaurants.filter(r => !r.partnerUid);
    
    console.log("Open partner modal. Restaurants loaded:", restaurants.length, "Available:", available.length);
    
    if (restaurants.length === 0) {
        showToast("لم يتم تحميل المطاعم بعد. انتظر ثانية ثم أعد المحاولة", "error");
        return;
    }
    
    if (available.length === 0) {
        showToast("جميع المطاعم لديها حساب شريك بالفعل", "info");
        return;
    }
    
    sel.innerHTML = `<option value="">-- اختر (${available.length} بدون حساب) --</option>` +
        available
        .slice()
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ar"))
        .map(r => `<option value="${r.id}" data-name="${safeAttr(r.name || "")}">${safe(r.name || "—")}</option>`)
        .join("");
    
    setValue("createPartnerRestaurantId", "");
    setValue("createPartnerEmail", "");
    setValue("createPartnerPassword", generateTempPassword());
    
    openModal("createPartnerAuthModal");
    refreshIcons();
};

window.regeneratePartnerPassword = function() {
    setValue("createPartnerPassword", generateTempPassword());
};

async function createPartnerAuthAccount(restaurantId, email, password) {
    const restaurant = stateCache.restaurants.find(r => r.id === restaurantId);
    if (!restaurant) throw new Error("RESTAURANT_NOT_FOUND");
    
    const secondaryAuth = getSecondaryAuth();
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const uid = cred.user.uid;
    
    try {
        await updateProfile(cred.user, { displayName: restaurant.name || "Partner" });
    } catch (_) {}
    
    try { await signOut(secondaryAuth); } catch (_) {}
    
    await setDoc(doc(db, "users", uid), {
        uid,
        name: restaurant.name || "Partner",
        email: email,
        role: "partner",
        restaurantId: restaurantId,
        createdAt: serverTimestamp()
    });
    
    await updateDoc(doc(db, "restaurants", restaurantId), {
        partnerUid: uid,
        authCreatedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    });
    
    return { uid, email };
}

/* ═══════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════
   🗺️ MAP — خريطة شاملة (سائقين + مطاعم + متاجر)
═══════════════════════════════════════════════════════ */
function initDriversMap() {
    const container = document.getElementById("driversMap");
    if (!container) return;

    if (stateCache.mapInstance) {
        setTimeout(() => {
            try { stateCache.mapInstance.invalidateSize(); } catch(e) {}
        }, 300);
        updateMapMarkers();
        return;
    }

    if (typeof L === "undefined") {
        container.innerHTML = '<div style="padding:40px;text-align:center;color:#888;">⏳ تحميل المكتبة...</div>';
        return;
    }

    try {
        stateCache.mapInstance = L.map("driversMap", {
            center: [34.6814, -1.9086],
            zoom: 14,
            zoomControl: false,
            rotate: true,
            touchRotate: true,
            rotateControl: { closeOnZeroBearing: false },
            bearing: 0,
            shiftKeyRotate: true,
            dragging: true,
            touchZoom: true,
            scrollWheelZoom: true,
            doubleClickZoom: true,
            boxZoom: true,
            keyboard: true
        });

        const osmFrance = L.tileLayer("https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png", {
            attribution: '&copy; OpenStreetMap France',
            subdomains: "abc", maxZoom: 19, crossOrigin: true
        });
        const esriTopo = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", {
            attribution: '&copy; Esri', maxZoom: 19
        });
        const esriSat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
            attribution: '&copy; Esri', maxZoom: 19
        });

        osmFrance.addTo(stateCache.mapInstance);

        L.control.layers({
            "🗺️ خريطة الشوارع": osmFrance,
            "🏔️ تضاريس": esriTopo,
            "🛰️ فضائية": esriSat
        }, null, { position: "topright", collapsed: true }).addTo(stateCache.mapInstance);

        L.control.scale({ position: "bottomleft", imperial: false, maxWidth: 150 }).addTo(stateCache.mapInstance);
        L.control.zoom({ position: "topright" }).addTo(stateCache.mapInstance);

        const FullscreenControl = L.Control.extend({
            options: { position: "topleft" },
            onAdd: function () {
                const btn = L.DomUtil.create("div", "leaflet-control-fullscreen");
                btn.innerHTML = "⛶";
                btn.title = "ملء الشاشة";
                L.DomEvent.on(btn, "click", function (e) {
                    L.DomEvent.stopPropagation(e);
                    const elem = document.getElementById("driversMap");
                    if (elem.requestFullscreen) elem.requestFullscreen();
                    else if (elem.webkitRequestFullscreen) elem.webkitRequestFullscreen();
                });
                return btn;
            }
        });
        stateCache.mapInstance.addControl(new FullscreenControl());

        setTimeout(() => { try { stateCache.mapInstance.invalidateSize(); } catch(e) {} }, 500);
        setTimeout(() => { try { stateCache.mapInstance.invalidateSize(); } catch(e) {} }, 1200);

        console.log("✅ الخريطة جاهزة");
        updateMapMarkers();

    } catch (err) {
        console.error("❌ Map error:", err);
    }
}

function updateMapMarkers() {
    if (!stateCache.mapInstance || typeof L === "undefined") return;

    Object.values(stateCache.mapMarkers).forEach(group => {
        Object.values(group).forEach(m => {
            try { stateCache.mapInstance.removeLayer(m); } catch(e) {}
        });
    });
    stateCache.mapMarkers = { drivers: {}, restaurants: {}, stores: {}, hypermarkets: {} };

    const now = Date.now();
    let counts = { drivers: 0, restaurants: 0, stores: 0, hypermarkets: 0 };

    const createSvgIcon = (bgColor, svgPath, size = 38) => {
        return L.divIcon({
            className: "custom-map-marker",
            html: `<div style="
                width: ${size}px; height: ${size}px; border-radius: 50%;
                background: ${bgColor}; border: 3px solid #fff;
                box-shadow: 0 3px 10px rgba(0,0,0,0.3);
                display: flex; align-items: center; justify-content: center;
                color: #fff;
            ">
                <svg xmlns="http://www.w3.org/2000/svg" width="${size * 0.5}px" height="${size * 0.5}px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    ${svgPath}
                </svg>
            </div>`,
            iconSize: [size, size], iconAnchor: [size/2, size/2]
        });
    };

    const restSvg = `<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2v0a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12v0a2 2 0 0 1-2-2V7"/>`;
    stateCache.restaurants.forEach(r => {
        if (!r.location?.lat || !r.location?.lng) return;
        const icon = createSvgIcon("#18181B", restSvg);
        const open = r.isOpen !== false;
        const marker = L.marker([r.location.lat, r.location.lng], { icon })
            .addTo(stateCache.mapInstance)
            .bindPopup(`
                <div style="font-family:inherit; direction:rtl; padding:6px; min-width:180px;">
                    <strong style="font-size:14px;">🍽️ ${safe(r.name)}</strong><br>
                    <small>${safe(r.phone || "-")}</small><br>
                    <span class="badge ${open ? "status-active" : "status-cancelled"}" style="padding:2px 8px; border-radius:10px; font-size:11px; margin-top:6px; display:inline-block;">
                        ${open ? "مفتوح" : "مغلق"}
                    </span>
                </div>
            `);
        stateCache.mapMarkers.restaurants[r.id] = marker;
        counts.restaurants++;
    });

    const storeSvg = `<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>`;
    stateCache.stores.forEach(s => {
        if (!s.location?.lat || !s.location?.lng) return;
        const icon = createSvgIcon("#52525B", storeSvg, 36);
        const marker = L.marker([s.location.lat, s.location.lng], { icon })
            .addTo(stateCache.mapInstance)
            .bindPopup(`
                <div style="font-family:inherit; direction:rtl; padding:6px;">
                    <strong>🛍️ ${safe(s.name)}</strong><br>
                    <small>${safe(s.phone || "-")}</small>
                </div>
            `);
        stateCache.mapMarkers.stores[s.id] = marker;
        counts.stores++;
    });

    const hyperSvg = `<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>`;
    stateCache.hypermarkets.forEach(h => {
        if (!h.location?.lat || !h.location?.lng) return;
        const icon = createSvgIcon("#10B981", hyperSvg, 40);
        const marker = L.marker([h.location.lat, h.location.lng], { icon })
            .addTo(stateCache.mapInstance)
            .bindPopup(`
                <div style="font-family:inherit; direction:rtl; padding:6px;">
                    <strong>🏬 ${safe(h.name)}</strong>
                </div>
            `);
        stateCache.mapMarkers.hypermarkets[h.id] = marker;
        counts.hypermarkets++;
    });

    const driverSvg = `<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2"/>`;
    stateCache.drivers.forEach(d => {
        const loc = d.location;
        if (!loc || typeof loc.lat !== "number") return;

        const updatedAt = d.locationUpdatedAt?.toDate?.();
        if (!updatedAt || (now - updatedAt.getTime()) > BUSINESS_CONFIG.driverLocationFreshnessMs) return;

        const status = computeDriverLiveStatus(d);
        const color = status === "online_available" ? "#10B981" :
                     status === "online_busy" ? "#F59E0B" :
                     status === "on_break" ? "#FF7A00" : "#71717A";

        const icon = createSvgIcon(color, driverSvg, 38);

        const marker = L.marker([loc.lat, loc.lng], { icon })
            .addTo(stateCache.mapInstance)
            .bindPopup(`
                <div style="font-family:inherit; direction:rtl; padding:6px;">
                    <strong>🏍️ ${safe(d.name)}</strong><br>
                    <small>${safe(d.driverId)}</small><br>
                    <span style="color:${color}; font-weight:bold;">●</span>
                    <span>${status === "online_available" ? "متاح" : status === "online_busy" ? "مشغول" : status === "on_break" ? "استراحة" : "غير متصل"}</span>
                </div>
            `);

        marker.on("click", () => {
            stateCache.mapInstance.flyTo([loc.lat, loc.lng], 16, { duration: 1.2 });
        });

        stateCache.mapMarkers.drivers[d.id] = marker;
        counts.drivers++;
    });

    console.log("📍 Markers:", counts);
}


/* ═══════════════════════════════════════════════════════
   🎯 AUTO-DISPATCH — التعيين التلقائي
═══════════════════════════════════════════════════════ */
function findClosestDriver(restaurantLat, restaurantLng, excludedIds = []) {
    const maxKm = BUSINESS_CONFIG.maxAssignDistanceKm;
    const now = Date.now();

    const available = stateCache.drivers.filter(d => {
        if (excludedIds.includes(d.id)) return false;
        const status = computeDriverLiveStatus(d);
        if (status !== DRIVER_STATUS.ONLINE_AVAILABLE) return false;
        if (!d.location?.lat || !d.location?.lng) return false;
        const updatedAt = d.locationUpdatedAt?.toDate?.();
        if (!updatedAt || (now - updatedAt.getTime()) > BUSINESS_CONFIG.driverLocationFreshnessMs) return false;
        return true;
    });

    if (!available.length) return { driver: null, reason: "لا يوجد سائقون متاحون الآن" };

    const withDist = available.map(d => ({
        driver: d,
        distance: calculateDistance(restaurantLat, restaurantLng, d.location.lat, d.location.lng)
    }));

    const withinRange = withDist.filter(x => x.distance <= maxKm);
    if (!withinRange.length) {
        return { driver: null, reason: `لا يوجد سائقون في نطاق ${maxKm} كم` };
    }

    withinRange.sort((a, b) => {
        const distDiff = a.distance - b.distance;
        if (Math.abs(distDiff) < 1) {
            return (b.driver.rating?.average || 0) - (a.driver.rating?.average || 0);
        }
        return distDiff;
    });

    return {
        driver: withinRange[0].driver,
        distance: withinRange[0].distance
    };
}

async function autoAssignOrder(orderId) {
    // ✅ جلب الطلب من الكاش أو من DB إن لم يكن موجوداً
    let order = stateCache.orders.find(o => o.id === orderId);
    if (!order) {
        try {
            const snap = await getDoc(doc(db, "orders", orderId));
            if (!snap.exists()) return { success: false, reason: "الطلب غير موجود" };
            order = { id: snap.id, ...snap.data() };
        } catch (e) {
            return { success: false, reason: "تعذر جلب الطلب: " + e.message };
        }
    }
    
    if (order.driverId) return { success: false, reason: "الطلب معين بالفعل" };
    
    // ✅ تحديد إحداثيات الاستلام حسب نوع الطلب
    let pickupLat, pickupLng;
    
    if (order.orderType === "external" || order.orderType === "package") {
        const loc = order.pickupLocation;
        if (!loc?.lat || !loc?.lng) {
            return { success: false, reason: "الطلب الخارجي لا يملك إحداثيات استلام" };
        }
        pickupLat = Number(loc.lat);
        pickupLng = Number(loc.lng);
    } else {
        const restaurant = stateCache.restaurants.find(r =>
            r.id === order.restaurantId ||
            r.name === (order.restaurantName || order.storeName)
        );
        if (!restaurant) return { success: false, reason: "المطعم غير موجود" };
        if (!restaurant.location?.lat || !restaurant.location?.lng) {
            return { success: false, reason: `المطعم "${restaurant.name}" لا يملك موقع` };
        }
        pickupLat = restaurant.location.lat;
        pickupLng = restaurant.location.lng;
    }
    
    const result = findClosestDriver(pickupLat, pickupLng, order.rejectedBy || []);
    if (!result.driver) return { success: false, reason: result.reason };
    
    try {
        const oRef = doc(db, "orders", orderId);
        await runTransaction(db, async tx => {
            const s = await tx.get(oRef);
            if (!s.exists()) throw new Error("الطلب لم يعد موجوداً");
            const o = s.data();
            if (o.driverId) throw new Error("الطلب معين بالفعل");
            
            if (o.offeredTo) {
                const exp = o.offerExpiresAt?.toDate?.() ||
                    (o.offerExpiresAt instanceof Date ? o.offerExpiresAt : null);
                const stillActive = exp && exp.getTime() > Date.now();
                if (stillActive) throw new Error("يوجد عرض نشط بالفعل لهذا الطلب");
            }
            
            const cur = String(o.status || "").toLowerCase();
            const OFFER_WINDOW_MS = 90 * 1000;
            const offerExpiresAt = Timestamp.fromMillis(Date.now() + OFFER_WINDOW_MS);
            
            tx.update(oRef, {
                offeredTo: result.driver.id,
                status: "searching_driver",
                preOfferStatus: cur === "searching_driver" ? (o.preOfferStatus || "pending") : cur,
                offeredAt: serverTimestamp(),
                offerExpiresAt,
                offerAttempts: (Number(o.offerAttempts) || 0) + 1,
                assignedBy: "admin",
                driverName: null,
                updatedAt: serverTimestamp()
            });
        });
        return { success: true, driver: result.driver, distance: result.distance };
    } catch (err) {
        return { success: false, reason: "فشل: " + err.message };
    }
}

window.autoAssignAllPending = async function () {
    const pendingOrders = stateCache.orders.filter(o =>
        ["pending", "confirmed", "ready"].includes(String(o.status || "").toLowerCase()) && !o.driverId && !o.offeredTo
    );

    if (!pendingOrders.length) return showToast("لا توجد طلبات معلقة", "info");

    if (!confirm(`سيتم تعيين ${pendingOrders.length} طلب تلقائياً. متابعة؟`)) return;

    let assigned = 0, failed = 0;
    const failures = [];

    for (const order of pendingOrders) {
        const result = await autoAssignOrder(order.id);
        if (result.success) {
            assigned++;
            console.log(`✅ ${order.id.substring(0,6)} → ${result.driver.name} (${result.distance.toFixed(2)} كم)`);
        } else {
            failed++;
            failures.push(`#${order.id.substring(0,6)}: ${result.reason}`);
        }
    }

    if (assigned > 0) {
        showToast(`✅ تم تعيين ${assigned} طلب${failed ? ` (فشل ${failed})` : ""}`, "success");
    } else {
        showToast(`❌ فشل. السبب: ${failures[0] || "غير معروف"}`, "error");
    }

    if (failures.length) console.warn("Failures:", failures);
};

window.assignOrderAuto = async function (orderId) {
    showToast("🎯 البحث عن أقرب سائق...", "info");
    const result = await autoAssignOrder(orderId);
    if (result.success) {
        showToast(`✅ تم تعيين ${result.driver.name} (${result.distance.toFixed(1)} كم)`, "success");
    } else {
        showToast(`❌ ${result.reason}`, "error");
    }
};
window.clearStaleOffer = async function(orderId) {
    try {
        const oRef = doc(db, "orders", orderId);
        await runTransaction(db, async tx => {
            const s = await tx.get(oRef);
            if (!s.exists()) throw new Error("الطلب غير موجود");
            const o = s.data();
            if (o.driverId) throw new Error("الطلب معين بالفعل");
            const exp = o.offerExpiresAt?.toDate?.();
            if (exp && exp.getTime() > Date.now())
                throw new Error("العرض ما يزال نشطاً");
            tx.update(oRef, {
                offeredTo: null,
                offerExpiresAt: null,
                status: o.preOfferStatus || "pending",
                updatedAt: serverTimestamp()
            });
        });
        showToast("تم تنظيف العرض", "success");
    } catch (err) { showToast(err.message, "error"); }
};


/* ═══════════════════════════════════════════════════════
   💰 DRIVER EARNINGS — أرباح السائقين
═══════════════════════════════════════════════════════ */
async function recordDriverEarning(order) {
    if (!order.driverId) return;

    const amount = BUSINESS_CONFIG.driverCommission;
    try {
        const oRef = doc(db, "orders", order.id), dRef = doc(db, "drivers", order.driverId);
        await runTransaction(db, async tx => {
            const oS = await tx.get(oRef);
            if (!oS.exists() || oS.data().earningRecorded) return;
            const dS = await tx.get(dRef);
            tx.set(doc(db, "driver_earnings", order.id), {
                orderId: order.id, driverId: order.driverId, driverName: order.driverName || "",
                amount, type: "delivery", status: "pending", createdAt: serverTimestamp()
            });
            tx.update(oRef, { earningRecorded: true, earningAmount: amount });
            if (dS.exists()) tx.update(dRef, { completedOrdersCount: increment(1), totalEarnings: increment(amount) });
        });

        console.log(`💰 أرباح ${order.driverName}: ${amount} د.م`);
    } catch (err) {
        console.error("Earning record failed:", err);
    }
}


/* ═══ HYPERMARKETS ═══ */
window.openAddHypermarketModal = function () {
    document.getElementById("hypermarketForm")?.reset();
    document.getElementById("hyperId").value = "";
    document.getElementById("hyperModalTitle").textContent = "إضافة هايبرماركت";
    document.getElementById("categoryMappingList").innerHTML = "";
    addMappingRow();
    hidePreview("hyperImgPreview");
    openModal("hypermarketModal");
};

window.onChainChange = function (chain) {
    const info = HYPER_CHAINS[chain];
    if (!info) return;
    const nameInput = document.getElementById("hyperName");
    if (!nameInput.value) nameInput.value = info.name;
};

window.addMappingRow = function (source = "", target = "other") {
    const list = document.getElementById("categoryMappingList");
    if (!list) return;
    const row = document.createElement("div");
    row.className = "mapping-row";
    row.innerHTML = `
        <input type="text" placeholder="تصنيف المصدر" class="source-cat" value="${safeAttr(source)}">
        <select class="target-cat">
            ${PRODUCT_CATEGORIES.map(c => `<option value="${c.value}" ${c.value === target ? "selected" : ""}>${c.label}</option>`).join("")}
        </select>
        <button type="button" class="btn-icon danger" onclick="this.parentElement.remove()"><i data-lucide="x"></i></button>
    `;
    list.appendChild(row);
    refreshIcons();
};

function renderHypermarkets() {
    const grid = document.getElementById("hyperGrid");
    if (!grid) return;
    if (!stateCache.hypermarkets.length) {
        grid.innerHTML = `<div class="empty-state-card"><i data-lucide="store"></i><h3>لا توجد هايبرماركت</h3></div>`;
        refreshIcons();
        return;
    }
    grid.innerHTML = stateCache.hypermarkets.map(h => {
        const info = HYPER_CHAINS[h.chain] || HYPER_CHAINS.custom;
        const lastSync = h.lastSync?.toDate ? formatRelativeTime(h.lastSync.toDate()) : "لم تتم";
        return `
            <div class="hyper-card">
                <div class="hyper-cover">
                    ${h.image ? `<img src="${safeAttr(h.image)}" onerror="this.style.display='none'">` : `<div style="font-size:50px;">${info.icon}</div>`}
                    <div class="hyper-chain-logo" style="color:${info.color};">${info.icon} ${safe(info.name)}</div>
                </div>
                <div class="hyper-body">
                    <h3>${safe(h.name)}</h3>
                    <p class="sub">${safe(h.city || "المغرب")}</p>
                    <div class="hyper-stats">
                        <div class="hyper-stat-item"><strong>${h.productsCount || 0}</strong><span>منتج</span></div>
                        <div class="hyper-stat-item"><strong>+${h.priceMarkup || 0}%</strong><span>هامش</span></div>
                    </div>
                    <p style="font-size:11px; color:#888; margin:6px 0;">آخر مزامنة: ${lastSync}</p>
                    <div class="hyper-actions">
                        <button class="btn-danger btn-sm" onclick="deleteHypermarket('${h.id}')"><i data-lucide="trash-2"></i></button>
                    </div>
                </div>
            </div>`;
    }).join("");
    refreshIcons();
}

window.deleteHypermarket = function (id) {
    openConfirmModal("حذف", "تأكيد؟", async () => {
        try {
            const prods = await getDocs(query(collection(db, "hypermarket_products"), where("hypermarketId", "==", id)));
            const batch = writeBatch(db);
            prods.forEach(p => batch.delete(p.ref));
            await batch.commit();
            await deleteDoc(doc(db, "hypermarkets", id));
            showToast("تم", "success");
        } catch { showToast("فشل", "error"); }
    });
};

function renderHyperProductsTable() {
    const tbody = document.getElementById("hyperProductsTableBody");
    if (!tbody) return;
    const q = (stateCache.hyperProductsSearch || "").toLowerCase();
    let list = stateCache.hyperProducts;
    if (q) list = list.filter(p => (p.name || "").toLowerCase().includes(q));
    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center empty-state"><p>لا توجد منتجات</p></td></tr>`;
        return;
    }
    tbody.innerHTML = list.slice(0, 100).map(p => {
        const chain = HYPER_CHAINS[p.chain] || HYPER_CHAINS.custom;
        const finalPrice = Number(p.finalPrice || 0);
        return `
            <tr>
                <td>
                    <div class="driver-cell">
                        <img src="${safeAttr(p.image || 'https://via.placeholder.com/40')}" class="img-thumb" onerror="this.src='https://via.placeholder.com/40'">
                        <div><strong style="font-size:12px;">${safe((p.name || "").substring(0, 40))}</strong></div>
                    </div>
                </td>
                <td><span class="badge badge-gray">${chain.icon} ${safe(chain.name)}</span></td>
                <td><small>${safe(p.barcode || "-")}</small></td>
                <td>${finalPrice.toFixed(2)} د.م</td>
                <td><span class="badge status-active">متوفر</span></td>
                <td></td>
            </tr>`;
    }).join("");
}

function updateHyperStats() {
    setText("hyperChainsCount", stateCache.hypermarkets.length);
    const total = stateCache.hypermarkets.reduce((s, h) => s + Number(h.productsCount || 0), 0);
    setText("hyperProductsTotal", total);
    const last = stateCache.hypermarkets.map(h => h.lastSync?.toDate?.()).filter(Boolean).sort((a, b) => b - a)[0];
    setText("hyperLastSync", last ? formatRelativeTime(last) : "—");
}

window.openSyncSettingsModal = function () { openModal("syncSettingsModal"); };

function renderSyncLogs() {
    const tbody = document.getElementById("syncLogTableBody");
    if (!tbody) return;
    if (!stateCache.syncLogs.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center empty-state"><p>لا توجد عمليات</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stateCache.syncLogs.map(l => {
        const chain = HYPER_CHAINS[l.chain] || HYPER_CHAINS.custom;
        const sb = l.status === "success" ? '<span class="badge status-active">نجح</span>' :
                   l.status === "error" ? '<span class="badge status-cancelled">فشل</span>' :
                   '<span class="badge status-pending">جاري</span>';
        return `
            <tr>
                <td><small>${l.createdAt?.toDate ? l.createdAt.toDate().toLocaleString("ar-MA") : "-"}</small></td>
                <td>${chain.icon} ${safe(l.hypermarketName || chain.name)}</td>
                <td>${sb}</td>
                <td><strong>${l.productsCount || 0}</strong></td>
                <td>${l.duration ? (l.duration / 1000).toFixed(1) + "s" : "-"}</td>
                <td><small>${safe(l.details || l.error || "-")}</small></td>
            </tr>`;
    }).join("");
}

window.openSyncLogModal = function () {
    renderSyncLogs();
    openModal("syncLogModal");
};


/* ═══ ORDERS ═══ */
function renderOrdersTable() {
    const tbody = document.getElementById("ordersTableBody");
    if (!tbody) return;

    let list = stateCache.orders;
    if (stateCache.ordersStatus !== "all") list = list.filter(o => o.status === stateCache.ordersStatus);
    if (stateCache.ordersSearch) {
        const q = stateCache.ordersSearch;
        list = list.filter(o =>
            o.id.toLowerCase().includes(q) ||
            (o.customerName || "").toLowerCase().includes(q) ||
            (o.restaurantName || o.storeName || "").toLowerCase().includes(q));
    }

    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / stateCache.ordersPerPage));
    const safePage = Math.min(stateCache.ordersPage, pages);
    stateCache.ordersPage = safePage;
    const start = (safePage - 1) * stateCache.ordersPerPage;
    const pageList = list.slice(start, start + stateCache.ordersPerPage);

    if (!pageList.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center empty-state"><p>لا توجد طلبات</p></td></tr>`;
    } else {
        tbody.innerHTML = pageList.map(o => `
            <tr>
                <td><span class="order-id">#${o.id.substring(0, 6)}</span></td>
                <td>${safe(o.customerName || "عميل")}</td>
                <td>${safe(o.restaurantName || o.storeName || "متجر")}</td>
                <td>${safe(o.driverName || "—")}</td>
                <td><strong>${Number(o.totalAmount ?? o.total ?? 0).toFixed(2)} د.م</strong></td>
                <td>
                    <select onchange="updateOrderStatus('${o.id}', this.value)" class="status-select status-${o.status}">
                        <option value="pending" ${o.status === "pending" ? "selected" : ""}>معلق</option>
                        <option value="confirmed" ${o.status === "confirmed" ? "selected" : ""}>مؤكد</option>
                        <option value="preparing" ${o.status === "preparing" ? "selected" : ""}>قيد التحضير</option>
                        <option value="ready" ${o.status === "ready" ? "selected" : ""}>جاهز</option>
                        <option value="searching_driver" ${o.status === "searching_driver" ? "selected" : ""}>عرض على سائق</option>
                        <option value="assigned" ${o.status === "assigned" ? "selected" : ""}>معين</option>
                        <option value="accepted" ${o.status === "accepted" ? "selected" : ""}>مقبول</option>
                        <option value="picked_up" ${o.status === "picked_up" ? "selected" : ""}>مستلم</option>
                        <option value="on_the_way" ${o.status === "on_the_way" ? "selected" : ""}>في الطريق</option>
                        <option value="delivered" ${o.status === "delivered" ? "selected" : ""}>مكتمل</option>
                        <option value="cancelled" ${o.status === "cancelled" ? "selected" : ""}>ملغي</option>
                    </select>
                </td>
                <td><small>${o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString("ar-MA") : "-"}</small></td>
                <td>
                    <button class="btn-sm btn-outline" onclick="openOrderDetails('${o.id}')"><i data-lucide="eye"></i></button>
                    ${!o.driverId ? `<button class="btn-sm btn-primary" onclick="assignOrderAuto('${o.id}')" title="تعيين تلقائي"><i data-lucide="zap"></i></button>` : ""}
                </td>
            </tr>`).join("");
    }

    const pag = document.getElementById("ordersPagination");
    if (pag) pag.innerHTML = `
        <button class="btn-sm btn-outline" ${safePage <= 1 ? "disabled" : ""} onclick="goOrdersPage(${safePage - 1})">‹</button>
        <span>صفحة ${safePage} من ${pages} (${total})</span>
        <button class="btn-sm btn-outline" ${safePage >= pages ? "disabled" : ""} onclick="goOrdersPage(${safePage + 1})">›</button>
    `;
    refreshIcons();
}

window.goOrdersPage = function (p) { stateCache.ordersPage = p; renderOrdersTable(); };

 window.updateOrderStatus = async function (id, status) {
    try {
        const order = stateCache.orders.find(o => o.id === id);

        // منع التحويل اليدوي إلى searching_driver لأن هذا يتطلب كتابة offeredTo/offerExpiresAt
        if (status === "searching_driver" && order && !order.offeredTo) {
            showToast("استخدم زر ⚡ للتعيين التلقائي بدل تغيير الحالة يدوياً", "error");
            renderOrdersTable();
            return;
        }

        await updateDoc(doc(db, "orders", id), { status, updatedAt: serverTimestamp() });

        if (status === "delivered" && order) {
            await recordDriverEarning({ ...order, status: "delivered" });
            if (order.driverId) {
                await updateDoc(doc(db, "drivers", order.driverId), {
                    currentOrderId: null, status: "online", updatedAt: serverTimestamp()
                });
            }
        }
        showToast("تم", "success");
    } catch (err) {
        console.error(err);
        showToast("فشل", "error");
    }
};

window.openOrderDetails = function (id) {
    const o = stateCache.orders.find(x => x.id === id);
    if (!o) return;
    document.getElementById("ordModalTitle").textContent = "الطلب #" + id.substring(0, 6);
    const items = (o.items || []).map(i => `
        <div class="order-item-row">
            <span>${safe(i.name || "منتج")} × ${i.quantity || 1}</span>
            <strong>${Number(i.price || 0).toFixed(2)} د.م</strong>
        </div>
    `).join("") || "<p style='padding:10px;color:#888;'>لا تفاصيل</p>";

    document.getElementById("ordModalContent").innerHTML = `
        <div class="order-details-grid">
            <div class="detail-row"><span>العميل:</span><strong>${safe(o.customerName || "عميل")}</strong></div>
            <div class="detail-row"><span>الهاتف:</span><strong>${safe(o.customerPhone || "-")}</strong></div>
            <div class="detail-row"><span>العنوان:</span><strong>${safe(o.address || o.deliveryAddress || "-")}</strong></div>
            <div class="detail-row"><span>المتجر:</span><strong>${safe(o.restaurantName || o.storeName || "-")}</strong></div>
            <div class="detail-row"><span>السائق:</span><strong>${safe(o.driverName || "—")}</strong></div>
            <div class="detail-row"><span>الحالة:</span>${statusBadge(o.status)}</div>
            <div class="detail-row"><span>الدفع:</span><strong>${safe(o.paymentMethod || "نقدي")}</strong></div>
            <div class="detail-row"><span>التاريخ:</span><strong>${o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString("ar-MA") : "-"}</strong></div>
        </div>
        <h4 class="mt-2">المنتجات:</h4>
        <div class="order-items-list">${items}</div>
        <div class="order-total"><span>الإجمالي:</span><strong>${Number(o.totalAmount ?? o.total ?? 0).toFixed(2)} د.م</strong></div>
    `;
    openModal("orderDetailsModal");
};

window.exportOrdersCSV = function () {
    const rows = [["الرقم", "العميل", "المتجر", "السائق", "المبلغ", "الحالة", "التاريخ"]];
    stateCache.orders.forEach(o => rows.push([
        o.id.substring(0, 8),
        o.customerName || "عميل",
        o.restaurantName || o.storeName || "-",
        o.driverName || "-",
        Number(o.totalAmount ?? o.total ?? 0).toFixed(2),
        o.status || "-",
        o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString("ar-MA") : "-"
    ]));
    const csv = "\uFEFF" + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "orders_" + new Date().toISOString().slice(0, 10) + ".csv";
    link.click();
    showToast("تم التصدير", "success");
};


/* ═══ AUDIT ═══ */
function renderAuditTable() {
    const tbody = document.getElementById("auditTableBody");
    if (!tbody) return;
    if (!stateCache.auditLogs.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center empty-state"><p>لا توجد سجلات</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stateCache.auditLogs.map(l => `
        <tr>
            <td><small>${l.createdAt?.toDate ? l.createdAt.toDate().toLocaleString("ar-MA") : "-"}</small></td>
            <td>${safe(l.adminName)}</td>
            <td>${safe(l.action)}</td>
            <td><span class="order-id">${safe(l.targetId?.substring(0, 10) || "-")}</span></td>
        </tr>
    `).join("");
}


/* ═══ ZONES ═══ */
function renderZonesTable() {
    const tbody = document.getElementById("zonesTableBody");
    if (!tbody) return;
    if (!stateCache.zones.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center empty-state"><p>لا توجد مناطق</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stateCache.zones.map(z => `
        <tr>
            <td><strong>${safe(z.name)}</strong></td>
            <td>${safe(z.city || "-")}</td>
            <td>${Number(z.deliveryFee || 0).toFixed(2)} د.م</td>
            <td><button class="btn-sm btn-danger" onclick="deleteZone('${z.id}')"><i data-lucide="trash-2"></i></button></td>
        </tr>
    `).join("");
    refreshIcons();
}

window.openZoneModal = function () {
    document.getElementById("zoneForm")?.reset();
    openModal("zoneModal");
};

window.deleteZone = function (id) {
    openConfirmModal("حذف المنطقة", "تأكيد؟", async () => {
        try { await deleteDoc(doc(db, "zones", id)); showToast("تم", "success"); } catch { showToast("فشل", "error"); }
    });
};


/* ═══ COUPONS ═══ */
function renderCouponsTable() {
    const tbody = document.getElementById("couponsTableBody");
    if (!tbody) return;
    if (!stateCache.coupons.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center empty-state"><p>لا توجد كوبونات</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stateCache.coupons.map(c => `
        <tr>
            <td><strong>${safe(c.code)}</strong></td>
            <td>${c.value}%</td>
            <td>${c.usedCount || 0}</td>
            <td><button class="btn-sm btn-danger" onclick="deleteCoupon('${c.id}')"><i data-lucide="trash-2"></i></button></td>
        </tr>
    `).join("");
    refreshIcons();
}

window.openCouponModal = function () {
    document.getElementById("couponForm")?.reset();
    openModal("couponModal");
};

window.deleteCoupon = async function (id) {
    try { await deleteDoc(doc(db, "coupons", id)); showToast("تم", "success"); } catch { showToast("فشل", "error"); }
};


/* ═══ OFFERS ═══ */
function populateOfferRestaurantsDropdown() {
    const sel = document.getElementById("offerRestSelect");
    if (!sel) return;
    sel.innerHTML = stateCache.restaurants.map(r => `<option value="${r.id}">${safe(r.name)}</option>`).join("");
}

function renderOffersTable() {
    const tbody = document.getElementById("offersTableBody");
    if (!tbody) return;
    if (!stateCache.offers.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center empty-state"><p>لا توجد عروض</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stateCache.offers.map(o => `
        <tr>
            <td><img src="${safeAttr(o.image)}" class="img-thumb" onerror="this.src='https://via.placeholder.com/40'"></td>
            <td><strong>${safe(o.title)}</strong></td>
            <td>${safe(o.restaurantName || "-")}</td>
            <td><strong>${Number(o.discountValue || 0).toFixed(2)} د.م</strong>${Number(o.originalPrice || 0) > 0 ? `<br><small><del>${Number(o.originalPrice).toFixed(2)} د.م</del> · ${Number(o.discountPercent || 0)}% تخفيض</small>` : ""}</td>
            <td><button class="btn-sm btn-danger" onclick="deleteOffer('${o.id}')"><i data-lucide="trash-2"></i></button></td>
        </tr>
    `).join("");
    refreshIcons();
}

window.openOfferModal = function () {
    document.getElementById("offerForm")?.reset();
    hidePreview("offerImgPreview");
    openModal("offerModal");
};

window.deleteOffer = async function (id) {
    try { await deleteDoc(doc(db, "offers", id)); showToast("تم", "success"); } catch { showToast("فشل", "error"); }
};


/* ═══ BANNERS ═══ */
function renderBannersTable() {
    const tbody = document.getElementById("bannersTableBody");
    if (!tbody) return;
    if (!stateCache.banners.length) {
        tbody.innerHTML = `<tr><td colspan="3" class="text-center empty-state"><p>لا توجد بانرات</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stateCache.banners.map(b => `
        <tr>
            <td><img src="${safeAttr(b.image)}" class="img-thumb" onerror="this.src='https://via.placeholder.com/40'"></td>
            <td><strong>${safe(b.title)}</strong></td>
            <td><button class="btn-sm btn-danger" onclick="deleteBanner('${b.id}')"><i data-lucide="trash-2"></i></button></td>
        </tr>
    `).join("");
    refreshIcons();
}

window.openBannerModal = function () {
    document.getElementById("bannerForm")?.reset();
    hidePreview("bannerImgPreview");
    openModal("bannerModal");
};

window.deleteBanner = async function (id) {
    try { await deleteDoc(doc(db, "banners", id)); showToast("تم", "success"); } catch { showToast("فشل", "error"); }
};


/* ═══ REVIEWS ═══ */
function renderReviewsTable() {
    const tbody = document.getElementById("reviewsTableBody");
    if (!tbody) return;
    if (!stateCache.driverReviews.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center empty-state"><p>لا توجد تقييمات</p></td></tr>`;
        return;
    }
    tbody.innerHTML = stateCache.driverReviews.map(r => {
        const driver = stateCache.drivers.find(d => d.id === r.driverId);
        return `
            <tr>
                <td><small>${r.createdAt?.toDate ? r.createdAt.toDate().toLocaleString("ar-MA") : "-"}</small></td>
                <td>${safe(driver?.name || "-")}</td>
                <td>${safe(r.customerName || "عميل")}</td>
                <td><span class="rating-display">⭐ ${r.rating} / 5</span></td>
                <td><small>${safe((r.feedback || "").substring(0, 50))}</small></td>
            </tr>`;
    }).join("");
}


/* ═══ FORMS ═══ */
function setupForms() {
    console.log("📝 تفعيل Forms");

    document.getElementById("restaurantForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const id = document.getElementById("restFormId").value.trim();
        const freeDelivery = document.getElementById("restFormFreeDelivery").checked;
        const data = {
            name: document.getElementById("restFormName").value.trim(),
            category: document.getElementById("restFormCuisine").value.trim(),
            cuisine: document.getElementById("restFormCuisine").value.trim(),
            categoryName: document.getElementById("restFormCategoryName").value.trim() || document.getElementById("restFormCuisine").value.trim(),
            phone: document.getElementById("restFormPhone").value.trim(),
            address: document.getElementById("restFormAddress").value.trim(), // ✅ تمت إضافة حفظ العنوان هنا
            deliveryTime: document.getElementById("restFormTime").value.trim() || "30 min",
            deliveryFee: freeDelivery ? "Free" : Number(document.getElementById("restFormFee").value),
            freeDelivery,
            todayOffer: document.getElementById("restFormTodayOffer").checked,
            isOpen: document.getElementById("restFormIsOpen").checked,
            image: document.getElementById("restFormImage").value.trim(),
            location: {
                lat: Number(document.getElementById("restFormLat")?.value) || null,
                lng: Number(document.getElementById("restFormLng")?.value) || null
            },
            updatedAt: serverTimestamp()
        };
        try {
            if (id) {
                await updateDoc(doc(db, "restaurants", id), data);
                showToast("تم التحديث", "success");
            } else {
                data.createdAt = serverTimestamp();
                data.ratingStats = { average: 0, count: 0 };
                await addDoc(collection(db, "restaurants"), data);
                showToast("تمت الإضافة", "success");
            }
            closeModal("restaurantModal");
        } catch { showToast("فشل", "error"); }
    });

    document.getElementById("menuProductForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const restId = document.getElementById("menuProdRestId").value;
        const pid = document.getElementById("menuProdId").value.trim();
        if (!restId) return showToast("لم يُحدد المطعم", "error");
        const data = {
            name: document.getElementById("menuProdName").value.trim(),
            price: Number(document.getElementById("menuProdPrice").value),
            category: document.getElementById("menuProdCat").value.trim(),
            image: document.getElementById("menuProdImage").value.trim(),
            description: document.getElementById("menuProdDesc").value.trim(),
            available: true,
            updatedAt: serverTimestamp()
        };
        try {
            if (pid) await updateDoc(doc(db, "restaurants", restId, "menu", pid), data);
            else { data.createdAt = serverTimestamp(); await addDoc(collection(db, "restaurants", restId, "menu"), data); }
            showToast("تم", "success");
            e.target.reset();
            document.getElementById("menuProdRestId").value = restId;
            document.getElementById("menuProdId").value = "";
            hidePreview("menuImgPreview");
            await loadRestaurantMenu(restId);
        } catch { showToast("فشل", "error"); }
    });

    document.getElementById("storeForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
            await addDoc(collection(db, "stores"), {
                name: document.getElementById("storeFormName").value.trim(),
                phone: document.getElementById("storeFormPhone").value.trim(),
                image: document.getElementById("storeFormImage").value.trim(),
                categoryType: document.getElementById("storeFormCategory").value,
                section: currentStoreSection,
                status: "active",
                location: {
                    lat: Number(document.getElementById("storeFormLat")?.value) || null,
                    lng: Number(document.getElementById("storeFormLng")?.value) || null
                },
                createdAt: serverTimestamp()
            });
            showToast("تم", "success");
            closeModal("storeModal");
        } catch { showToast("فشل", "error"); }
    });

    document.getElementById("storeProductForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const storeId = document.getElementById("storeProdStoreId").value;
        const pid = document.getElementById("storeProdId").value.trim();
        if (!storeId) return showToast("لم يُحدد المتجر", "error");
        const data = {
            name: document.getElementById("storeProdName").value.trim(),
            price: Number(document.getElementById("storeProdPrice").value),
            category: document.getElementById("storeProdCat").value.trim() || "عام",
            image: document.getElementById("storeProdImage").value.trim(),
            description: document.getElementById("storeProdDesc").value.trim(),
            available: true,
            updatedAt: serverTimestamp()
        };
        try {
            if (pid) await updateDoc(doc(db, "stores", storeId, "products", pid), data);
            else { data.createdAt = serverTimestamp(); await addDoc(collection(db, "stores", storeId, "products"), data); }
            showToast("تم", "success");
            e.target.reset();
            document.getElementById("storeProdStoreId").value = storeId;
            document.getElementById("storeProdId").value = "";
            hidePreview("storeProdImgPreview");
            await loadStoreProducts(storeId);
        } catch { showToast("فشل", "error"); }
    });

    document.getElementById("driverForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fid = document.getElementById("driverFormFirebaseId").value.trim();
        const driverId = document.getElementById("driverFormId").value.trim();
        let phone = document.getElementById("driverFormPhone").value.trim().replace(/\s+/g, "");
        if (phone.startsWith("0")) phone = "+212" + phone.substring(1);
        else if (!phone.startsWith("+212")) phone = "+212" + phone;

        const duplicate = stateCache.drivers.find(d => d.driverId === driverId && d.id !== fid);
        if (duplicate) return showToast("Driver ID مستخدم!", "error");

        const data = {
            driverId,
            name: document.getElementById("driverFormName").value.trim(),
            phone,
            email: document.getElementById("driverFormEmail").value.trim(),
            vehicle: document.getElementById("driverFormVehicle").value,
            plate: document.getElementById("driverFormPlate").value.trim(),
            adminStatus: document.getElementById("driverFormAdminStatus").value,
            verificationStatus: document.getElementById("driverFormVerification").value,
            image: document.getElementById("driverFormImage").value.trim(),
            adminNotes: document.getElementById("driverFormAdminNotes").value.trim(),
            updatedAt: serverTimestamp()
        };
        try {
            const cinImage = document.getElementById("driverFormCinImage").value.trim();
            if (fid) {
                await updateDoc(doc(db, "drivers", fid), { ...data, cinImage: deleteField() });
                await setDoc(doc(db, "drivers", fid, "private", "docs"), { cinImage, updatedAt: serverTimestamp() }, { merge: true });
                showToast("تم التحديث", "success");
            } else {
                data.createdAt = serverTimestamp();
                data.status = "offline";
                data.completedOrdersCount = 0;
                data.totalEarnings = 0;
                data.rating = { average: 0, count: 0 };
                const newRef = await addDoc(collection(db, "drivers"), data);
                if (cinImage) await setDoc(doc(db, "drivers", newRef.id, "private", "docs"), { cinImage, createdAt: serverTimestamp() });
                showToast("أضيف", "success");
            }
            closeModal("driverModal");
        } catch { showToast("فشل", "error"); }
    });

    document.getElementById("driverControlForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fid = document.getElementById("ctrlDriverFirebaseId").value;
        const adminStatus = document.getElementById("ctrlDriverAdminStatus").value;
        const duration = document.getElementById("ctrlDriverSuspendDuration").value;
        const reason = document.getElementById("ctrlDriverReason").value.trim();
        
        const payload = { adminStatus, adminNotes: reason, updatedAt: serverTimestamp() };
        
        if (adminStatus === "warned") {
            payload.warningTimestamp = serverTimestamp(); 
            payload.suspendedUntil = null; 
        } 
        else if (adminStatus === "suspended_temp") {
            payload.suspendedUntil = new Date(Date.now() + Number(duration) * 3600 * 1000);
            payload.status = "offline"; 
            payload.currentOrderId = null;
        } 
        else if (adminStatus === "banned") {
            payload.suspendedUntil = null;
            payload.status = "offline"; 
            payload.currentOrderId = null;
        } 
        else if (adminStatus === "active") {
            payload.suspendedUntil = null;
            payload.warningTimestamp = null;
        }

        try {
            await updateDoc(doc(db, "drivers", fid), payload);
            showToast("تم تحديث حالة السائق", "success");
            closeModal("driverControlModal");
        } catch (err) {
            console.error(err);
            showToast("فشل تحديث الحالة", "error"); 
        }
    });

    document.getElementById("createAuthForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const driverDocId = document.getElementById("createAuthDriverDocId").value;
        const driverId = document.getElementById("createAuthDriverId").value;
        const password = document.getElementById("createAuthPassword").value;
        const email = document.getElementById("createAuthEmail").value.trim();
        if (!driverDocId || !driverId) return showToast("اختر سائق", "error");
        if (password.length < 8) return showToast("كلمة المرور قصيرة", "error");

        const btn = e.target.querySelector('button[type="submit"]');
        const original = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = "جاري الإنشاء...";

        try {
            const result = await createDriverAuthAccount(driverDocId, driverId, password, email);
            const credText = "Driver ID: " + driverId + "\nEmail: " + result.email + "\nPassword: " + password;
            document.getElementById("reviewDetailsContent").innerHTML = `
                <div class="alert alert-success"><div><strong>تم!</strong></div></div>
                <div style="background:#f5f5f5; padding:14px; border-radius:10px; font-family:monospace; font-size:13px; line-height:1.8;">
                    <div><strong>Driver ID:</strong> ${safe(driverId)}</div>
                    <div><strong>Email:</strong> ${safe(result.email)}</div>
                    <div><strong>Password:</strong> ${safe(password)}</div>
                </div>
                <button class="btn-primary w-100 mt-2" onclick="copyToClipboard('${credText.replace(/'/g, "\\'")}')"><i data-lucide="copy"></i> نسخ</button>
            `;
            openModal("reviewDetailsModal");
            closeModal("createAuthModal");
            showToast("تم", "success");
            refreshIcons();
        } catch (err) {
            console.error(err);
            let msg = "فشل";
            if (err.code === "auth/email-already-in-use") msg = "البريد مستخدم";
            else if (err.code === "auth/weak-password") msg = "كلمة المرور ضعيفة";
            showToast(msg, "error");
        } finally {
            btn.disabled = false;
            btn.innerHTML = original;
            await cleanupSecondaryApp();
        }
    });
    
    // ═══════════════════════════════════════════════════════
// PARTNER AUTH FORM
// ═══════════════════════════════════════════════════════

document.getElementById("createPartnerRestaurantSelect")?.addEventListener("change", (e) => {
    const opt = e.target.options[e.target.selectedIndex];
    if (!opt || !opt.value) {
        setValue("createPartnerRestaurantId", "");
        setValue("createPartnerEmail", "");
        return;
    }
    setValue("createPartnerRestaurantId", opt.value);
    const name = opt.dataset.name || opt.textContent.replace(/^--.*--$/, "").trim();
    setValue("createPartnerEmail", slugifyPartnerEmail(name));
});

document.getElementById("createPartnerAuthForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    
    const restaurantId = document.getElementById("createPartnerRestaurantId").value;
    const email = document.getElementById("createPartnerEmail").value.trim();
    const password = document.getElementById("createPartnerPassword").value;
    
    if (!restaurantId) return showToast("اختر مطعماً", "error");
    if (!email || !email.includes("@")) return showToast("أدخل بريداً صالحاً", "error");
    if (!password || password.length < 8) return showToast("كلمة المرور قصيرة (8 أحرف على الأقل)", "error");
    
    const restaurant = stateCache.restaurants.find(r => r.id === restaurantId);
    if (!restaurant) return showToast("المطعم غير موجود", "error");
    if (restaurant.partnerUid) return showToast("هذا المطعم لديه حساب شريك بالفعل", "error");
    
    const btn = e.target.querySelector('button[type="submit"]');
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<i data-lucide="loader" class="spin"></i> جاري الإنشاء...`;
    refreshIcons();
    
    try {
        const result = await createPartnerAuthAccount(restaurantId, email, password);
        
        document.getElementById("reviewDetailsContent").innerHTML = `
                <div class="alert alert-success"><div><strong>✅ تم إنشاء حساب الشريك بنجاح</strong></div></div>
                <div style="background:#f5f5f5;padding:14px;border-radius:10px;font-family:monospace;font-size:13px;line-height:1.8;direction:ltr;text-align:left;">
                    <div><strong>Restaurant:</strong> ${safe(restaurant.name)}</div>
                    <div><strong>Email:</strong> ${safe(result.email)}</div>
                    <div><strong>Password:</strong> ${safe(password)}</div>
                    <div><strong>Login:</strong> partner.html</div>
                </div>
                <p style="margin:12px 0;font-size:12px;color:#64748b;text-align:center;">شارك هذه البيانات مع صاحب المطعم.</p>
            `;
        
        openModal("reviewDetailsModal");
        closeModal("createPartnerAuthModal");
        showToast("تم إنشاء الحساب بنجاح", "success");
        refreshIcons();
        
    } catch (err) {
        console.error("Create partner error:", err);
        let msg = "تعذر إنشاء الحساب";
        if (err.code === "auth/email-already-in-use") msg = "البريد مستخدم بالفعل";
        else if (err.code === "auth/weak-password") msg = "كلمة المرور ضعيفة";
        else if (err.code === "auth/invalid-email") msg = "البريد غير صالح";
        else if (err.code === "permission-denied") msg = "صلاحيات Firestore مرفوضة";
        else if (err.message === "RESTAURANT_NOT_FOUND") msg = "المطعم غير موجود";
        showToast(msg, "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = original;
        await cleanupSecondaryApp();
        refreshIcons();
    }
});

// ═══════════════════════════════════════════════════════

    document.getElementById("hypermarketForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const id = document.getElementById("hyperId").value;
        const mapping = {};
        document.querySelectorAll("#categoryMappingList .mapping-row").forEach(row => {
            const src = row.querySelector(".source-cat")?.value.trim();
            const tgt = row.querySelector(".target-cat")?.value;
            if (src && tgt) mapping[src] = tgt;
        });
        const data = {
            chain: document.getElementById("hyperChainSelect").value,
            name: document.getElementById("hyperName").value.trim(),
            phone: document.getElementById("hyperPhone").value.trim(),
            city: document.getElementById("hyperCity").value.trim(),
            address: document.getElementById("hyperAddress").value.trim(),
            image: document.getElementById("hyperImage").value.trim(),
            section: "groceries",
            isHypermarket: true,
            sourceUrl: document.getElementById("hyperSourceUrl").value.trim(),
            syncFrequency: document.getElementById("hyperSyncFrequency").value,
            priceMarkup: Number(document.getElementById("hyperPriceMarkup").value || 0),
            currency: "MAD",
            syncEnabled: document.getElementById("hyperSyncEnabled").value === "true",
            categoryMapping: mapping,
            status: "active",
            updatedAt: serverTimestamp()
        };
        try {
            if (id) { await updateDoc(doc(db, "hypermarkets", id), data); showToast("تم التحديث", "success"); }
            else { data.createdAt = serverTimestamp(); data.productsCount = 0; await addDoc(collection(db, "hypermarkets"), data); showToast("تمت الإضافة", "success"); }
            closeModal("hypermarketModal");
        } catch { showToast("فشل", "error"); }
    });

    document.getElementById("confirmModalActionBtn")?.addEventListener("click", async () => {
        if (!pendingConfirmAction) return;
        const cb = pendingConfirmAction;
        pendingConfirmAction = null;
        try { await cb(); } catch { showToast("فشل", "error"); }
        closeModal("confirmModal");
    });

    document.getElementById("searchRestaurantInput")?.addEventListener("input", renderRestaurantsTable);
    document.getElementById("searchDriverInput")?.addEventListener("input", e => {
        stateCache.driversSearch = e.target.value.toLowerCase().trim();
        renderDriversTable();
    });
    document.getElementById("filterDriverStatus")?.addEventListener("change", e => {
        stateCache.driversStatus = e.target.value;
        renderDriversTable();
    });
    document.getElementById("filterDriverVerification")?.addEventListener("change", e => {
        stateCache.driversVerification = e.target.value;
        renderDriversTable();
    });
    document.getElementById("searchHyperProduct")?.addEventListener("input", e => {
        stateCache.hyperProductsSearch = e.target.value.toLowerCase().trim();
        renderHyperProductsTable();
    });
    document.getElementById("searchOrderInput")?.addEventListener("input", e => {
        stateCache.ordersSearch = e.target.value.toLowerCase().trim();
        stateCache.ordersPage = 1;
        renderOrdersTable();
    });
    document.getElementById("filterOrderStatus")?.addEventListener("change", e => {
        stateCache.ordersStatus = e.target.value;
        stateCache.ordersPage = 1;
        renderOrdersTable();
    });
}



/* ═══ FORM HANDLERS (Zones/Coupons/Offers/Banners) ═══ */
document.getElementById("zoneForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        await addDoc(collection(db, "zones"), {
            name: document.getElementById("zoneName").value.trim(),
            city: document.getElementById("zoneCity").value.trim(),
            deliveryFee: Number(document.getElementById("zoneFee").value || 0),
            active: true,
            createdAt: serverTimestamp()
        });
        showToast("تم", "success");
        closeModal("zoneModal");
        e.target.reset();
    } catch { showToast("فشل", "error"); }
});

document.getElementById("couponForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        await addDoc(collection(db, "coupons"), {
            code: document.getElementById("couponCode").value.trim().toUpperCase(),
            value: Number(document.getElementById("couponValue").value),
            usedCount: 0, active: true, createdAt: serverTimestamp()
        });
        showToast("تم", "success");
        closeModal("couponModal");
        e.target.reset();
    } catch { showToast("فشل", "error"); }
});

function calculateOfferDiscountPercent() {
    const original = Number(document.getElementById("offerOriginalPrice")?.value || 0);
    const current = Number(document.getElementById("offerDiscount")?.value || 0);
    const percentInput = document.getElementById("offerDiscountPercent");
    if (!percentInput) return;
    const percent = original > 0 && current >= 0 && current < original
        ? Math.round(((original - current) / original) * 100)
        : 0;
    percentInput.value = percent ? String(percent) : "";
}
document.getElementById("offerOriginalPrice")?.addEventListener("input", calculateOfferDiscountPercent);
document.getElementById("offerDiscount")?.addEventListener("input", calculateOfferDiscountPercent);

document.getElementById("offerForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const rid = document.getElementById("offerRestSelect").value;
    const rest = stateCache.restaurants.find(r => r.id === rid);
    const originalPrice = Number(document.getElementById("offerOriginalPrice").value);
    const currentPrice = Number(document.getElementById("offerDiscount").value);
    if (!(originalPrice > 0) || !(currentPrice > 0) || currentPrice >= originalPrice) {
        showToast("يجب أن يكون الثمن بعد التخفيض أقل من الثمن الأصلي", "error");
        return;
    }
        const discountPercent = Math.round(((originalPrice - currentPrice) / originalPrice) * 100);
    
    const endRaw = document.getElementById("offerEndAt").value;
    const endAt = new Date(endRaw && endRaw.length === 10 ? endRaw + "T23:59:59" : endRaw);
    if (isNaN(endAt.getTime())) { showToast("حدد تاريخ انتهاء صالحاً", "error"); return; }
    if (!rid) { showToast("اختر المطعم", "error"); return; }
    
    try {
        await addDoc(collection(db, "offers"), {
            title: document.getElementById("offerTitle").value.trim(),
            restaurantId: rid,
            restaurantName: rest?.name || "",
            discountValue: currentPrice,
            originalPrice,
            discountPercent,
            description: document.getElementById("offerDescription").value.trim(),
            badgeLabel: document.getElementById("offerBadgeLabel").value.trim() || "عرض خاص",
            image: document.getElementById("offerImage").value.trim(),
            endAt,
            active: true,
            createdAt: serverTimestamp()
        });
        showToast("تم", "success");
        closeModal("offerModal");
        e.target.reset();
    } catch { showToast("فشل", "error"); }
});

document.getElementById("bannerForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        await addDoc(collection(db, "banners"), {
            title: document.getElementById("bannerTitle").value.trim(),
            subtitle: document.getElementById("bannerSub").value.trim(),
            image: document.getElementById("bannerImage").value.trim(),
            active: true,
            createdAt: serverTimestamp()
        });
        showToast("تم", "success");
        closeModal("bannerModal");
        e.target.reset();
    } catch { showToast("فشل", "error"); }
});


/* ═══════════════════════════════════════════════════════
   💰 EARNINGS SYSTEM — النظام المالي
═══════════════════════════════════════════════════════ */
const PAYMENT_CONFIG = {
    basePerDelivery: 10,
    bonus10Deliveries: 30,
    bonus20Deliveries: 100,
    bonusRating: 50,
    latePenalty: 5,
    cancelPenalty: 10
};

function getPeriodStart(period) {
    const now = new Date();
    if (period === "today") {
        return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    if (period === "week") {
        const day = now.getDay();
        const diff = now.getDate() - day;
        return new Date(now.getFullYear(), now.getMonth(), diff);
    }
    if (period === "month") {
        return new Date(now.getFullYear(), now.getMonth(), 1);
    }
    return new Date(0);
}

function calculateDriverEarnings(driverId, period = "all") {
    const periodStart = getPeriodStart(period);
    const earnings = stateCache.driverEarnings.filter(e => {
        if (e.driverId !== driverId) return false;
        const createdAt = e.createdAt?.toDate?.();
        if (!createdAt || createdAt < periodStart) return false;
        return true;
    });

    const total = earnings.reduce((s, e) => s + Number(e.amount || 0), 0);
    const paid = earnings.filter(e => e.status === "paid").reduce((s, e) => s + Number(e.amount || 0), 0);
    const pending = total - paid;

    return { deliveries: earnings.length, total, paid, pending, earnings };
}

window.renderEarnings = function () {
    const tbody = document.getElementById("earningsTableBody");
    if (!tbody) return;

    const search = document.getElementById("searchEarningsInput")?.value.toLowerCase().trim() || "";
    const period = document.getElementById("filterEarningsPeriod")?.value || "all";

    let drivers = stateCache.drivers.filter(d => {
        if (!search) return true;
        return (d.name || "").toLowerCase().includes(search) || (d.driverId || "").toLowerCase().includes(search);
    });

    const driversWithEarnings = drivers.map(d => ({
        driver: d,
        ...calculateDriverEarnings(d.id, period)
    })).filter(x => x.deliveries > 0 || x.driver.uid);

    if (!driversWithEarnings.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center empty-state"><p>لا توجد بيانات أرباح</p></td></tr>`;
        updateEarningsStats();
        return;
    }

    tbody.innerHTML = driversWithEarnings.map(({ driver, deliveries, total, paid, pending }) => {
        const lastEarning = stateCache.driverEarnings
            .filter(e => e.driverId === driver.id && e.status === "paid")
            .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))[0];

        return `
            <tr>
                <td>
                    <div class="driver-cell">
                        <img src="${safeAttr(driver.image || 'https://via.placeholder.com/40')}" class="img-thumb" onerror="this.src='https://via.placeholder.com/40'">
                        <div><strong>${safe(driver.name)}</strong></div>
                    </div>
                </td>
                <td><span class="order-id">${safe(driver.driverId)}</span></td>
                <td><strong>${deliveries}</strong></td>
                <td>${total.toFixed(2)} د.م</td>
                <td style="color:var(--success);">${paid.toFixed(2)} د.م</td>
                <td style="color:${pending > 0 ? 'var(--warning)' : 'var(--text-muted)'}; font-weight:900;">
                    ${pending.toFixed(2)} د.م
                </td>
                <td><small>${lastEarning?.createdAt?.toDate ? formatRelativeTime(lastEarning.createdAt.toDate()) : "—"}</small></td>
                <td>
                    <button class="btn-sm btn-primary" onclick="openPaymentForDriver('${driver.id}')" title="دفع">
                        <i data-lucide="banknote"></i>
                    </button>
                    <button class="btn-sm btn-secondary" onclick="openDriverDetails('${driver.id}')" title="تفاصيل">
                        <i data-lucide="eye"></i>
                    </button>
                </td>
            </tr>`;
    }).join("");

    refreshIcons();
    updateEarningsStats();
};

function updateEarningsStats() {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const monthEarnings = stateCache.driverEarnings.filter(e => {
        const createdAt = e.createdAt?.toDate?.();
        return createdAt && createdAt >= monthStart;
    });

    const totalMonth = monthEarnings.reduce((s, e) => s + Number(e.amount || 0), 0);
    const paid = monthEarnings.filter(e => e.status === "paid").reduce((s, e) => s + Number(e.amount || 0), 0);
    const pending = totalMonth - paid;

    setText("earnStatTotalMonth", totalMonth.toFixed(2) + " د.م");
    setText("earnStatPaid", paid.toFixed(2) + " د.م");
    setText("earnStatPending", pending.toFixed(2) + " د.م");
    setText("earnStatCount", monthEarnings.filter(e => e.status === "paid").length);
}

function renderPaymentHistory() {
    const tbody = document.getElementById("paymentsHistoryBody");
    if (!tbody) return;

    const payments = stateCache.driverEarnings
        .filter(e => e.status === "paid" && e.paymentId)
        .sort((a, b) => (b.paidAt?.toMillis?.() || 0) - (a.paidAt?.toMillis?.() || 0))
        .slice(0, 50);

    if (!payments.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center empty-state"><p>لا توجد دفعات</p></td></tr>`;
        return;
    }

    tbody.innerHTML = payments.map(p => `
        <tr>
            <td><small>${p.paidAt?.toDate ? p.paidAt.toDate().toLocaleString("ar-MA") : "-"}</small></td>
            <td>${safe(p.driverName)}</td>
            <td><strong style="color:var(--success);">${Number(p.amount || 0).toFixed(2)} د.م</strong></td>
            <td><span class="badge badge-gray">${safe(p.period || "all")}</span></td>
            <td>${p.paymentMethod === "cash" ? "💵 نقدي" : p.paymentMethod === "bank" ? "🏦 تحويل" : "📱 محفظة"}</td>
            <td><small>${safe(p.paidBy || "Admin")}</small></td>
            <td><small>${safe(p.notes || "-")}</small></td>
        </tr>
    `).join("");
}

window.openPaymentModal = function () {
    const sel = document.getElementById("payDriverSelect");
    if (sel) {
        sel.innerHTML = `<option value="">-- اختر سائق --</option>` +
            stateCache.drivers.map(d => `<option value="${d.id}">${safe(d.name)} - ${safe(d.driverId)}</option>`).join("");
    }
    document.getElementById("paySummaryBox").innerHTML = `
        <i data-lucide="info"></i>
        <div><strong>اختر سائقاً لعرض المستحقات</strong></div>`;
    setValue("payAmount", "");
    setValue("payNotes", "");
    setValue("payReference", "");
    openModal("paymentModal");
};

window.openPaymentForDriver = function (driverId) {
    openPaymentModal();
    setValue("payDriverSelect", driverId);
    updatePaymentSummary();
};

function updatePaymentSummary() {
    const driverId = document.getElementById("payDriverSelect").value;
    const period = document.getElementById("payPeriod").value;
    const box = document.getElementById("paySummaryBox");
    if (!box) return;

    if (!driverId) {
        box.innerHTML = `<i data-lucide="info"></i><div>اختر سائقاً أولاً</div>`;
        refreshIcons();
        return;
    }

    const summary = calculateDriverEarnings(driverId, period);
    const driver = stateCache.drivers.find(d => d.id === driverId);

    box.className = "alert alert-success";
    box.innerHTML = `
        <i data-lucide="check-circle"></i>
        <div style="width:100%;">
            <strong>${safe(driver?.name)}</strong><br>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px; margin-top:8px;">
                <div><small>التوصيلات:</small><br><strong>${summary.deliveries}</strong></div>
                <div><small>الإجمالي:</small><br><strong>${summary.total.toFixed(2)}</strong></div>
                <div><small>المتبقي:</small><br><strong style="color:var(--warning);">${summary.pending.toFixed(2)} د.م</strong></div>
            </div>
        </div>
    `;
    refreshIcons();
    setValue("payAmount", summary.pending.toFixed(2));
}

document.getElementById("paymentForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const driverId = document.getElementById("payDriverSelect").value;
    const period = document.getElementById("payPeriod").value;
    const amount = Number(document.getElementById("payAmount").value);
    const method = document.getElementById("payMethod").value;
    const reference = document.getElementById("payReference").value.trim();
    const notes = document.getElementById("payNotes").value.trim();

    if (!driverId) return showToast("اختر سائقاً", "error");
    if (amount <= 0) return showToast("المبلغ يجب أن يكون أكبر من 0", "error");

    const driver = stateCache.drivers.find(d => d.id === driverId);
    const summary = calculateDriverEarnings(driverId, period);

    if (amount > summary.pending + 0.01) {
        if (!confirm(`المبلغ (${amount}) أكبر من المستحق (${summary.pending.toFixed(2)}). متابعة؟`)) return;
    }

    const btn = e.target.querySelector('button[type="submit"]');
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = "جاري التسجيل...";

    try {
        const periodStart = getPeriodStart(period);
        const pendingEarnings = stateCache.driverEarnings.filter(eg => {
            if (eg.driverId !== driverId) return false;
            if (eg.status === "paid") return false;
            const createdAt = eg.createdAt?.toDate?.();
            if (!createdAt || createdAt < periodStart) return false;
            return true;
        });

        const batch = writeBatch(db);
        const paymentId = "PAY-" + Date.now();
        let remaining = amount;

        for (const eg of pendingEarnings) {
            const egAmount = Number(eg.amount || 0);
            if (remaining >= egAmount) {
                batch.update(doc(db, "driver_earnings", eg.id), {
                    status: "paid", paymentId: paymentId, paidAt: serverTimestamp(),
                    paidBy: stateCache.adminName || "Admin", paymentMethod: method,
                    period: period, notes: notes
                });
                remaining -= egAmount;
            }
            if (remaining <= 0) break;
        }
        await batch.commit();

        await addDoc(collection(db, "admin_audit"), {
            adminName: stateCache.adminName, adminEmail: stateCache.adminEmail,
            action: "driver_payment", targetType: "driver", targetId: driverId,
            details: { amount, method, period, reference, notes, driverName: driver?.name },
            createdAt: serverTimestamp()
        });

        showToast(`✅ تم تسجيل دفعة ${amount.toFixed(2)} د.م لـ ${driver?.name}`, "success");
        closeModal("paymentModal");
        renderEarnings();
        renderPaymentHistory();
    } catch (err) {
        console.error(err);
        showToast("فشل: " + err.message, "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = original;
    }
});

document.getElementById("payDriverSelect")?.addEventListener("change", updatePaymentSummary);
document.getElementById("payPeriod")?.addEventListener("change", updatePaymentSummary);
document.getElementById("searchEarningsInput")?.addEventListener("input", renderEarnings);
document.getElementById("filterEarningsPeriod")?.addEventListener("change", renderEarnings);
document.getElementById("filterEarningsStatus")?.addEventListener("change", renderEarnings);

window.exportEarningsCSV = function () {
    const rows = [["السائق", "Driver ID", "التوصيلات", "الإجمالي", "المدفوع", "المتبقي", "الفترة"]];
    stateCache.drivers.forEach(d => {
        const summary = calculateDriverEarnings(d.id, "all");
        if (summary.deliveries === 0) return;
        rows.push([d.name || "", d.driverId || "", summary.deliveries, summary.total.toFixed(2), summary.paid.toFixed(2), summary.pending.toFixed(2), "كل الفترات"]);
    });
    const csv = "\uFEFF" + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "earnings_" + new Date().toISOString().slice(0, 10) + ".csv";
    link.click();
    showToast("تم التصدير", "success");
};


/* ═══════════════════════════════════════════════════════
   👤 DRIVER DETAILS MODAL
═══════════════════════════════════════════════════════ */
window.openDriverDetails = async function (driverId) {
    const driverBase = stateCache.drivers.find(d => d.id === driverId);
    if (!driverBase) return;
    let cinImage = driverBase.cinImage || "";
    try {
        const sn = await getDoc(doc(db, "drivers", driverId, "private", "docs"));
        if (sn.exists() && sn.data().cinImage) cinImage = sn.data().cinImage;
    } catch (e) {}
    const driver = { ...driverBase, cinImage };

    const earnings = calculateDriverEarnings(driverId, "all");
    const reviews = stateCache.driverReviews.filter(r => r.driverId === driverId);
    const orders = stateCache.orders.filter(o => o.driverId === driverId);
    const completedOrders = orders.filter(o => o.status === "delivered");

    setText("ddTitle", driver.name || "سائق");
    setText("ddId", `${driver.driverId} • ${driver.phone || ""}`);

    const avgRating = reviews.length
        ? (reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviews.length).toFixed(2)
        : "—";

    document.getElementById("ddContent").innerHTML = `
        <div style="display:flex; gap:14px; align-items:center; padding:16px; background:var(--bg-body); border-radius:12px; margin-bottom:16px;">
            <img src="${safeAttr(driver.image || 'https://via.placeholder.com/80')}" style="width:80px;height:80px;border-radius:50%;border:4px solid var(--primary);object-fit:cover;">
            <div style="flex:1;">
                <h3 style="margin-bottom:4px;">${safe(driver.name)}</h3>
                <p style="color:var(--text-muted); font-size:13px;">${safe(driver.driverId)} • ${safe(driver.phone)}</p>
                <p style="margin-top:6px;">${driverStatusBadge(computeDriverLiveStatus(driver))}</p>
            </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; margin-bottom:16px;">
            <div style="background:var(--bg-body); padding:14px; border-radius:10px; text-align:center;">
                <div style="font-size:11px; color:var(--text-muted); font-weight:800; text-transform:uppercase;">التوصيلات</div>
                <div style="font-size:22px; font-weight:900; color:var(--primary);">${completedOrders.length}</div>
            </div>
            <div style="background:var(--bg-body); padding:14px; border-radius:10px; text-align:center;">
              <div style="font-size:11px; color:var(--text-muted); font-weight:800; text-transform:uppercase;">التقييم</div>
                <div style="font-size:22px; font-weight:900; color:#F59E0B;">⭐ ${avgRating}</div>
            </div>
            <div style="background:var(--bg-body); padding:14px; border-radius:10px; text-align:center;">
                <div style="font-size:11px; color:var(--text-muted); font-weight:800; text-transform:uppercase;">الإجمالي</div>
                <div style="font-size:22px; font-weight:900; color:var(--success);">${earnings.total.toFixed(0)}</div>
                <div style="font-size:10px; color:var(--text-muted);">د.م</div>
            </div>
            <div style="background:var(--bg-body); padding:14px; border-radius:10px; text-align:center;">
                <div style="font-size:11px; color:var(--text-muted); font-weight:800; text-transform:uppercase;">المتبقي</div>
                <div style="font-size:22px; font-weight:900; color:var(--warning);">${earnings.pending.toFixed(0)}</div>
                <div style="font-size:10px; color:var(--text-muted);">د.م</div>
            </div>
        </div>

        <div class="order-details-grid" style="margin-bottom:16px;">
            <div class="detail-row"><span>البريد:</span><strong>${safe(driver.email || "—")}</strong></div>
            <div class="detail-row"><span>المركبة:</span><strong>${vehicleLabel(driver.vehicle)}</strong></div>
            <div class="detail-row"><span>اللوحة:</span><strong>${safe(driver.plate || "—")}</strong></div>
            <div class="detail-row"><span>التوثيق:</span><strong>${driver.verificationStatus === "verified" ? "✅ موثق" : "⏳"}</strong></div>
            <div class="detail-row"><span>آخر نشاط:</span><strong>${driver.lastHeartbeat?.toDate ? formatRelativeTime(driver.lastHeartbeat.toDate()) : "—"}</strong></div>
            <div class="detail-row"><span>عدد التقييمات:</span><strong>${reviews.length}</strong></div>
        </div>

        ${driver.cinImage || driver.image ? `
            <h4 style="margin-bottom:8px;">📄 الوثائق</h4>
            <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(120px,1fr)); gap:10px; margin-bottom:16px;">
                ${driver.image ? `<a href="${safeAttr(driver.image)}" target="_blank" style="text-decoration:none; background:var(--bg-body); padding:10px; border-radius:10px; text-align:center;">
                    <img src="${safeAttr(driver.image)}" style="width:100%; height:80px; object-fit:cover; border-radius:6px;">
                    <div style="font-size:11px; margin-top:4px; color:var(--text-muted); font-weight:700;">الصورة</div>
                </a>` : ""}
                ${driver.cinImage ? `<a href="${safeAttr(driver.cinImage)}" target="_blank" style="text-decoration:none; background:var(--bg-body); padding:10px; border-radius:10px; text-align:center;">
                    <img src="${safeAttr(driver.cinImage)}" style="width:100%; height:80px; object-fit:cover; border-radius:6px;">
                    <div style="font-size:11px; margin-top:4px; color:var(--text-muted); font-weight:700;">CIN</div>
                </a>` : ""}
            </div>
        ` : ""}

        <h4 style="margin-bottom:8px;">📋 آخر 10 طلبات</h4>
        <div style="background:var(--bg-body); border-radius:10px; padding:12px; max-height:250px; overflow-y:auto; margin-bottom:16px;">
            ${completedOrders.slice(0, 10).map(o => `
                <div style="display:flex; justify-content:space-between; padding:8px 4px; border-bottom:1px solid var(--border-light); font-size:13px;">
                    <span><span class="order-id">#${o.id.substring(0,6)}</span> ${safe(o.customerName || "عميل")}</span>
                    <strong>${Number(o.totalAmount ?? o.total ?? 0).toFixed(2)} د.م</strong>
                </div>
            `).join("") || "<p style='text-align:center; color:#888; padding:20px;'>لا توجد طلبات</p>"}
        </div>

        <h4 style="margin-bottom:8px;">⭐ آخر التقييمات</h4>
        <div style="background:var(--bg-body); border-radius:10px; padding:12px; max-height:200px; overflow-y:auto;">
            ${reviews.slice(0, 5).map(r => `
                <div style="padding:8px; border-bottom:1px solid var(--border-light);">
                    <div style="display:flex; justify-content:space-between; font-size:13px;">
                        <strong>${safe(r.customerName || "عميل")}</strong>
                        <span>${"⭐".repeat(r.rating)}</span>
                    </div>
                    ${r.feedback ? `<p style="font-size:12px; color:var(--text-muted); margin-top:4px;">${safe(r.feedback)}</p>` : ""}
                </div>
            `).join("") || "<p style='text-align:center; color:#888; padding:20px;'>لا توجد تقييمات</p>"}
        </div>
    `;

    openModal("driverDetailsModal");
};


/* ═══════════════════════════════════════════════════════
   📊 ANALYTICS
═══════════════════════════════════════════════════════ */
window.renderAnalytics = function () {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const monthOrders = stateCache.orders.filter(o => {
        const d = o.createdAt?.toDate?.();
        return d && d >= monthStart;
    });

    const completed = monthOrders.filter(o => o.status === "delivered").length;
    const total = monthOrders.length || 1;
    setText("anaCompletionRate", Math.round(completed / total * 100) + "%");

    const avgValue = monthOrders.reduce((s, o) => s + Number(o.totalAmount ?? o.total ?? 0), 0) / total;
    setText("anaAvgOrderValue", avgValue.toFixed(2) + " د.م");

    const deliveredOrders = monthOrders.filter(o => o.status === "delivered" && o.deliveredAt?.toDate && o.createdAt?.toDate);
    const avgTime = deliveredOrders.length
        ? deliveredOrders.reduce((s, o) => s + (o.deliveredAt.toDate() - o.createdAt.toDate()), 0) / deliveredOrders.length / 60000
        : 0;
    setText("anaAvgDeliveryTime", Math.round(avgTime) + " د");

    const customerCounts = {};
    stateCache.orders.forEach(o => {
        if (o.customerPhone) customerCounts[o.customerPhone] = (customerCounts[o.customerPhone] || 0) + 1;
    });
    const totalCustomers = Object.keys(customerCounts).length || 1;
    const repeatCustomers = Object.values(customerCounts).filter(c => c > 1).length;
    setText("anaRepeatRate", Math.round(repeatCustomers / totalCustomers * 100) + "%");

    const weekCanvas = document.getElementById("analyticsWeekChart");
    if (weekCanvas && typeof Chart !== "undefined") {
        const days = [];
        const counts = [];
        for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            days.push(d.toLocaleDateString("ar-MA", { weekday: "short" }));
            counts.push(stateCache.orders.filter(o => {
                const od = o.createdAt?.toDate?.();
                return od && od.getDate() === d.getDate() && od.getMonth() === d.getMonth();
            }).length);
        }

        if (window.analyticsChart) window.analyticsChart.destroy();
        window.analyticsChart = new Chart(weekCanvas, {
            type: "bar",
            data: {
                labels: days,
                datasets: [{ label: "الطلبات", data: counts, backgroundColor: "#18181B", borderRadius: 4 }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
            }
        });
    }

    const driverStats = stateCache.drivers.map(d => ({
        driver: d,
        deliveries: stateCache.orders.filter(o => o.driverId === d.id && o.status === "delivered").length,
        earnings: stateCache.driverEarnings.filter(e => e.driverId === d.id).reduce((s, e) => s + Number(e.amount || 0), 0)
    })).filter(x => x.deliveries > 0).sort((a, b) => b.deliveries - a.deliveries).slice(0, 5);

    const topList = document.getElementById("topDriversList");
    if (topList) {
        topList.innerHTML = driverStats.map((x, i) => `
            <div style="display:flex; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--border-light);">
                <div style="font-size:20px; width:30px;">${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : "#" + (i+1)}</div>
                <img src="${safeAttr(x.driver.image || 'https://via.placeholder.com/36')}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;">
                <div style="flex:1;">
                    <strong style="font-size:13px;">${safe(x.driver.name)}</strong><br>
                    <small style="color:var(--text-muted);">${x.deliveries} توصيل • ${x.earnings.toFixed(0)} د.م</small>
                </div>
            </div>
        `).join("") || "<p style='text-align:center; color:#888; padding:20px;'>لا توجد بيانات</p>";
    }

    const restStats = stateCache.restaurants.map(r => ({
        rest: r,
        orders: stateCache.orders.filter(o => (o.restaurantName === r.name) && o.status === "delivered").length,
        revenue: stateCache.orders.filter(o => o.restaurantName === r.name && o.status === "delivered").reduce((s, o) => s + Number(o.totalAmount ?? 0), 0),
        rating: r.ratingStats?.average || 0
    })).filter(x => x.orders > 0).sort((a, b) => b.orders - a.orders).slice(0, 10);

    const restBody = document.getElementById("topRestaurantsBody");
    if (restBody) {
        restBody.innerHTML = restStats.map((x, i) => `
            <tr>
                <td><strong>#${i+1}</strong></td>
                <td>${safe(x.rest.name)}</td>
                <td><strong>${x.orders}</strong></td>
                <td>${x.revenue.toFixed(2)} د.م</td>
                <td>⭐ ${x.rating.toFixed(1)}</td>
            </tr>
        `).join("") || `<tr><td colspan="5" class="text-center empty-state"><p>لا توجد بيانات</p></td></tr>`;
    }
};


/* ═══════════════════════════════════════════════════════
   HOOK INTO switchTab
═══════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════════════
   BLINK DISPATCH — Complete Module (Phase #4-B)
═══════════════════════════════════════════════════════════════════ */

const dispatchState = {
    map: null,
    markers: {},
    refreshTimer: null,
    lastSignature: ""
};

function isExternalType(order) {
    return order.orderType === "external" || order.orderType === "package";
}

function getOrderPickupCoords(order) {
    if (isExternalType(order)) {
        const loc = order.pickupLocation;
        if (loc?.lat && loc?.lng) return { lat: Number(loc.lat), lng: Number(loc.lng) };
        return null;
    }
    if (order.restaurantLocation?.lat && order.restaurantLocation?.lng) {
        return { lat: Number(order.restaurantLocation.lat), lng: Number(order.restaurantLocation.lng) };
    }
    const rest = stateCache.restaurants.find(r => r.id === order.restaurantId);
    if (rest?.location?.lat && rest?.location?.lng) {
        return { lat: Number(rest.location.lat), lng: Number(rest.location.lng) };
    }
    return null;
}

function getOrderDeliveryCoords(order) {
    const candidates = [
        order.deliveryLocation,
        order.customerLocation,
        (order.latitude && order.longitude) ? { lat: order.latitude, lng: order.longitude } : null
    ];
    for (const c of candidates) {
        if (c?.lat && c?.lng) return { lat: Number(c.lat), lng: Number(c.lng) };
    }
    return null;
}

function getOrderSourceLabel(order) {
    if (isExternalType(order)) return order.pickupAddress || "نقطة استلام";
    return order.restaurantName || order.storeName || "مطعم";
}

function getOrderDestinationLabel(order) {
    return order.address || order.deliveryAddress || "عنوان غير محدد";
}

function updateDispatchStats() {
    const orders = stateCache.orders;
    const pending = orders.filter(o => ["pending", "confirmed", "ready"].includes(o.status)).length;
    const searching = orders.filter(o => o.status === "searching_driver").length;
    const assigned = orders.filter(o => ["assigned", "accepted", "picked_up", "on_the_way"].includes(o.status)).length;
    const external = orders.filter(o => isExternalType(o) && !["delivered", "cancelled", "rejected"].includes(o.status)).length;

    setText("dispatchPendingCount", pending);
    setText("dispatchSearchingCount", searching);
    setText("dispatchAssignedCount", assigned);
    setText("dispatchExternalCount", external);

    let available = 0, busy = 0;
    stateCache.drivers.forEach(d => {
        const s = computeDriverLiveStatus(d);
        if (s === "online_available") available++;
        else if (s === "online_busy") busy++;
    });
    setText("dispatchAvailableDrivers", available);
    setText("dispatchBusyDrivers", busy);

    const now = Date.now();
    let stale = 0, stuck = 0;
    orders.forEach(o => {
        if (o.status !== "searching_driver" || !o.offeredTo) return;
        const exp = o.offerExpiresAt?.toDate?.();
        if (exp && exp.getTime() < now) stale++;
        if ((Number(o.offerAttempts) || 0) >= 3) stuck++;
    });
    setText("dispatchStaleOffers", stale);
    setText("dispatchStuckOrders", stuck);

    const badge = document.getElementById("dispatchPendingBadge");
    if (badge) {
        const total = pending + searching;
        badge.textContent = total > 99 ? "99+" : String(total);
        badge.classList.toggle("hidden", total === 0);
    }

    const legend = document.getElementById("dispatchMapLegend");
    if (legend) legend.textContent = `${available} متاح · ${busy} مشغول`;
}

function getDispatchFilteredOrders() {
    const filter = document.getElementById("dispatchFilterStatus")?.value || "active";
    const search = (document.getElementById("dispatchSearchInput")?.value || "").trim().toLowerCase();

    let list = [...stateCache.orders];

    if (filter === "active") {
        list = list.filter(o => !["delivered", "cancelled", "rejected"].includes(o.status));
    } else if (filter === "pending") {
        list = list.filter(o => o.status === "pending");
    } else if (filter === "searching_driver") {
        list = list.filter(o => o.status === "searching_driver");
    } else if (filter === "assigned") {
        list = list.filter(o => ["assigned", "accepted", "picked_up", "on_the_way"].includes(o.status));
    } else if (filter === "external") {
        list = list.filter(o => isExternalType(o));
    }

    if (search) {
        list = list.filter(o =>
            o.id.toLowerCase().includes(search) ||
            (o.customerName || "").toLowerCase().includes(search) ||
            (o.pickupAddress || "").toLowerCase().includes(search) ||
            (o.restaurantName || "").toLowerCase().includes(search)
        );
    }

    return list.slice(0, 100);
}

function renderDispatchTable() {
    const tbody = document.getElementById("dispatchTableBody");
    if (!tbody) return;

    const list = getDispatchFilteredOrders();
    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="text-center empty-state"><p>لا توجد طلبات مطابقة</p></td></tr>`;
        refreshIcons();
        return;
    }

    tbody.innerHTML = list.map(o => {
        const driver = o.driverId ? stateCache.drivers.find(d => d.id === o.driverId) : null;
        const driverName = o.driverName || driver?.name || "—";
        const dateStr = o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString("ar-MA", { dateStyle: "short", timeStyle: "short" }) : "-";
        const attempts = Number(o.offerAttempts) || 0;
        const canAssign = !o.driverId && !["delivered", "cancelled", "rejected"].includes(o.status);

        return `
            <tr>
                <td><span class="order-id">#${o.id.substring(0, 6)}</span></td>
                <td>${safe(o.customerName || "عميل")}</td>
                <td>${safe(getOrderSourceLabel(o))}</td>
                <td>${safe(getOrderDestinationLabel(o))}</td>
                <td>${statusBadge(o.status)}</td>
                <td>${safe(driverName)}</td>
                <td><strong>${attempts}</strong></td>
                <td><small>${dateStr}</small></td>
                <td>
                    <button class="btn-sm btn-outline" onclick="openOrderDetails('${o.id}')" title="تفاصيل"><i data-lucide="eye"></i></button>
                    ${canAssign ? `<button class="btn-sm btn-primary" onclick="assignOrderAuto('${o.id}')" title="تعيين تلقائي"><i data-lucide="zap"></i></button>` : ""}
                    ${o.status === "searching_driver" ? `<button class="btn-sm btn-secondary" onclick="clearStaleOffer('${o.id}')" title="تنظيف"><i data-lucide="eraser"></i></button>` : ""}
                </td>
            </tr>
        `;
    }).join("");

    refreshIcons();
}

function initDispatchMap() {
    const container = document.getElementById("dispatchMap");
    if (!container) return;
    if (typeof L === "undefined") return;

    if (dispatchState.map) {
        setTimeout(() => { try { dispatchState.map.invalidateSize(); } catch(e) {} }, 200);
        return;
    }

    try {
        dispatchState.map = L.map("dispatchMap", {
            center: [34.6814, -1.9086],
            zoom: 13,
            zoomControl: true
        });

        L.tileLayer("https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap France",
            subdomains: "abc",
            maxZoom: 19,
            crossOrigin: true
        }).addTo(dispatchState.map);

        setTimeout(() => { try { dispatchState.map.invalidateSize(); } catch(e) {} }, 300);
        setTimeout(() => { try { dispatchState.map.invalidateSize(); } catch(e) {} }, 800);

        updateDispatchMapMarkers();
    } catch (e) {
        console.error("Dispatch map init error:", e);
    }
}

function updateDispatchMapMarkers() {
    if (!dispatchState.map || typeof L === "undefined") return;

    Object.values(dispatchState.markers).forEach(m => {
        try { dispatchState.map.removeLayer(m); } catch(e) {}
    });
    dispatchState.markers = {};

    const makeIcon = (color, size = 30) => L.divIcon({
        className: "dispatch-marker",
        html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>`,
        iconSize: [size, size],
        iconAnchor: [size/2, size/2]
    });

    stateCache.orders.forEach(o => {
        if (["delivered", "cancelled", "rejected"].includes(o.status)) return;
        const pickup = getOrderPickupCoords(o);
        const delivery = getOrderDeliveryCoords(o);
        if (pickup) {
            const m = L.marker([pickup.lat, pickup.lng], { icon: makeIcon("#F59E0B", 28) })
                .addTo(dispatchState.map)
                .bindPopup(`<strong>استلام</strong><br>${safe(getOrderSourceLabel(o))}<br><small>#${o.id.substring(0,6)}</small>`);
            dispatchState.markers["pickup_" + o.id] = m;
        }
        if (delivery) {
            const m = L.marker([delivery.lat, delivery.lng], { icon: makeIcon("#8B5CF6", 28) })
                .addTo(dispatchState.map)
                .bindPopup(`<strong>تسليم</strong><br>${safe(getOrderDestinationLabel(o))}<br><small>#${o.id.substring(0,6)}</small>`);
            dispatchState.markers["delivery_" + o.id] = m;
        }
    });

    const now = Date.now();
    stateCache.drivers.forEach(d => {
        const loc = d.location;
        if (!loc?.lat || !loc?.lng) return;
        const upd = d.locationUpdatedAt?.toDate?.();
        if (!upd || (now - upd.getTime()) > BUSINESS_CONFIG.driverLocationFreshnessMs) return;
        const status = computeDriverLiveStatus(d);
        const color = status === "online_available" ? "#10B981" :
                     status === "online_busy" ? "#F59E0B" : "#71717A";
        const m = L.marker([loc.lat, loc.lng], { icon: makeIcon(color, 24) })
            .addTo(dispatchState.map)
            .bindPopup(`<strong>${safe(d.name)}</strong><br><small>${safe(d.driverId)}</small>`);
        dispatchState.markers["driver_" + d.id] = m;
    });
}

/* ═══════════════════════════════════════════════════════════════════
   LOCATION PICKER SYSTEM — Pickup & Delivery
═══════════════════════════════════════════════════════════════════ */

const locPickerState = {
    maps: { pickup: null, delivery: null },
    markers: { pickup: null, delivery: null },
    coords: {
        pickup: { lat: null, lng: null, source: null },
        delivery: { lat: null, lng: null, source: null }
    },
    reverseGeocodePending: { pickup: false, delivery: false }
};

function isValidLatLng(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng)
        && lat >= -90 && lat <= 90
        && lng >= -180 && lng <= 180
        && !(lat === 0 && lng === 0);
}

function isShortMapsLink(url) {
    return /maps\.app\.goo\.gl|goo\.gl\/maps|bit\.ly/i.test(url);
}

function extractCoordsFromText(raw) {
    if (!raw || typeof raw !== "string") return null;
    const s = raw.trim();

    const patterns = [
        /[?&](?:q|ll|center|query)=(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/i,
        /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,
        /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/
    ];

    for (const p of patterns) {
        const m = s.match(p);
        if (m) {
            const lat = parseFloat(m[1]);
            const lng = parseFloat(m[2]);
            if (isValidLatLng(lat, lng)) return { lat, lng };
        }
    }
    return null;
}

function ensureLocationMap(type) {
    const containerId = type === "pickup" ? "pickupMapPicker" : "deliveryMapPicker";
    const container = document.getElementById(containerId);
    if (!container) return null;
    if (typeof L === "undefined") return null;

    if (locPickerState.maps[type]) {
        setTimeout(() => {
            try { locPickerState.maps[type].invalidateSize(); } catch (e) {}
        }, 150);
        return locPickerState.maps[type];
    }

    try {
        const map = L.map(containerId, {
            center: [34.6814, -1.9086],
            zoom: 12,
            zoomControl: true
        });

        L.tileLayer("https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap France",
            subdomains: "abc",
            maxZoom: 19,
            crossOrigin: true
        }).addTo(map);

        const marker = L.marker([34.6814, -1.9086], {
            draggable: true,
            autoPan: true
        });
        // لا نضيف العلامة للمرّة الأولى حتى يختار المستخدم موقعاً

        marker.on("dragend", () => {
            const pos = marker.getLatLng();
            applyLocation(type, pos.lat, pos.lng, "map");
        });

        map.on("click", (e) => {
            marker.setLatLng(e.latlng);
            if (!map.hasLayer(marker)) marker.addTo(map);
            applyLocation(type, e.latlng.lat, e.latlng.lng, "map");
        });

        locPickerState.maps[type] = map;
        locPickerState.markers[type] = marker;

        setTimeout(() => { try { map.invalidateSize(); } catch (e) {} }, 250);
        setTimeout(() => { try { map.invalidateSize(); } catch (e) {} }, 600);

        return map;
    } catch (e) {
        console.error("Map init failed:", e);
        return null;
    }
}

function applyLocation(type, lat, lng, source) {
    if (!isValidLatLng(lat, lng)) return;

    locPickerState.coords[type] = { lat, lng, source: source || "manual" };

    const latId = type === "pickup" ? "extPickupLat" : "extDeliveryLat";
    const lngId = type === "pickup" ? "extPickupLng" : "extDeliveryLng";
    const srcId = type === "pickup" ? "extPickupSource" : "extDeliverySource";
    const statusId = type === "pickup" ? "pickupStatus" : "deliveryStatus";

    const latEl = document.getElementById(latId);
    const lngEl = document.getElementById(lngId);
    const srcEl = document.getElementById(srcId);
    if (latEl) latEl.value = lat.toFixed(6);
    if (lngEl) lngEl.value = lng.toFixed(6);
    if (srcEl) srcEl.value = source || "manual";

    // تحديث العلامة على الخريطة
    const marker = locPickerState.markers[type];
    const map = locPickerState.maps[type];
    if (marker && map) {
        marker.setLatLng([lat, lng]);
        if (!map.hasLayer(marker)) marker.addTo(map);
        map.setView([lat, lng], Math.max(map.getZoom(), 15));
    }

    // تحديث حالة العرض
    const statusEl = document.getElementById(statusId);
    if (statusEl) {
        statusEl.textContent = `✅ تم تحديد الموقع: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        statusEl.classList.remove("error");
        statusEl.classList.add("success");
    }

    // محاولة الحصول على العنوان تلقائياً (لا يعطل العملية)
    if (!locPickerState.reverseGeocodePending[type]) {
        reverseGeocodeLocation(type, lat, lng);
    }
}

async function reverseGeocodeLocation(type, lat, lng) {
    locPickerState.reverseGeocodePending[type] = true;
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&accept-language=ar,fr`;
        const resp = await fetch(url, { headers: { "Accept": "application/json" } });
        if (!resp.ok) return;
        const data = await resp.json();
        if (data?.display_name) {
            const addrId = type === "pickup" ? "extPickupAddress" : "extDeliveryAddress";
            const addrEl = document.getElementById(addrId);
            if (addrEl && !addrEl.value.trim()) {
                addrEl.value = data.display_name;
            }
        }
    } catch (e) {
        // صامت — ليس حرجاً
    } finally {
        locPickerState.reverseGeocodePending[type] = false;
    }
}

window.parseLocationUrl = function(type) {
    const urlId = type === "pickup" ? "pickupUrlInput" : "deliveryUrlInput";
    const urlEl = document.getElementById(urlId);
    const raw = urlEl?.value?.trim();

    if (!raw) {
        return showToast("الرجاء لصق رابط أو إحداثيات أولاً", "error");
    }

    if (isShortMapsLink(raw)) {
        return showToast(
            "هذا رابط مختصر. افتحه في المتصفح ثم انسخ الرابط الكامل من شريط العناوين، أو استخدم زر (اختيار من الخريطة).",
            "error"
        );
    }

    const coords = extractCoordsFromText(raw);
    if (!coords) {
        return showToast(
            "لم يتم العثور على إحداثيات في الرابط. جرب زر (اختيار من الخريطة).",
            "error"
        );
    }

    ensureLocationMap(type);
    applyLocation(type, coords.lat, coords.lng, "url");
    urlEl.value = "";
    showToast("✅ تم استخراج الموقع بنجاح", "success");
};

window.pickFromMap = function(type) {
    ensureLocationMap(type);
    const mapId = type === "pickup" ? "pickupMapPicker" : "deliveryMapPicker";
    const mapEl = document.getElementById(mapId);
    if (mapEl) {
        mapEl.scrollIntoView({ behavior: "smooth", block: "center" });
        mapEl.style.outline = "3px solid #059669";
        mapEl.style.outlineOffset = "2px";
        setTimeout(() => { mapEl.style.outline = ""; mapEl.style.outlineOffset = ""; }, 2500);
    }
    showToast("اضغط على الخريطة لتحديد الموقع بدقة", "info");
};

window.useGpsFor = function(type) {
    if (!navigator.geolocation) {
        return showToast("متصفحك لا يدعم تحديد الموقع", "error");
    }

    showToast("📍 جاري تحديد موقعك الحالي...", "info");
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            ensureLocationMap(type);
            applyLocation(type, pos.coords.latitude, pos.coords.longitude, "gps");
            showToast("✅ تم تحديد موقعك", "success");
        },
        (err) => {
            showToast("فشل تحديد الموقع: " + err.message, "error");
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
};

window.resetLocation = function(type) {
    locPickerState.coords[type] = { lat: null, lng: null, source: null };

    const latId = type === "pickup" ? "extPickupLat" : "extDeliveryLat";
    const lngId = type === "pickup" ? "extPickupLng" : "extDeliveryLng";
    const srcId = type === "pickup" ? "extPickupSource" : "extDeliverySource";
    const statusId = type === "pickup" ? "pickupStatus" : "deliveryStatus";
    const urlId = type === "pickup" ? "pickupUrlInput" : "deliveryUrlInput";
    const addrId = type === "pickup" ? "extPickupAddress" : "extDeliveryAddress";

    ["extPickupLat", "extPickupLng", "extPickupSource", "extDeliveryLat", "extDeliveryLng", "extDeliverySource"].forEach(() => {});
    const latEl = document.getElementById(latId); if (latEl) latEl.value = "";
    const lngEl = document.getElementById(lngId); if (lngEl) lngEl.value = "";
    const srcEl = document.getElementById(srcId); if (srcEl) srcEl.value = "";
    const urlEl = document.getElementById(urlId); if (urlEl) urlEl.value = "";
    const addrEl = document.getElementById(addrId); if (addrEl) addrEl.value = "";

    const statusEl = document.getElementById(statusId);
    if (statusEl) {
        statusEl.textContent = "لم يتم تحديد الموقع — الصق رابطاً أو اختر من الخريطة";
        statusEl.classList.remove("success", "error");
    }

    const marker = locPickerState.markers[type];
    const map = locPickerState.maps[type];
    if (marker && map && map.hasLayer(marker)) {
        map.removeLayer(marker);
    }
};

function resetAllLocations() {
    ["pickup", "delivery"].forEach(type => {
        locPickerState.coords[type] = { lat: null, lng: null, source: null };

        const ids = type === "pickup"
            ? ["extPickupLat", "extPickupLng", "extPickupSource", "pickupUrlInput", "extPickupAddress"]
            : ["extDeliveryLat", "extDeliveryLng", "extDeliverySource", "deliveryUrlInput", "extDeliveryAddress"];

        ids.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = "";
        });

        const statusId = type === "pickup" ? "pickupStatus" : "deliveryStatus";
        const statusEl = document.getElementById(statusId);
        if (statusEl) {
            statusEl.textContent = "لم يتم تحديد الموقع — الصق رابطاً أو اختر من الخريطة";
            statusEl.classList.remove("success", "error");
        }

        const marker = locPickerState.markers[type];
        const map = locPickerState.maps[type];
        if (marker && map && map.hasLayer(marker)) {
            map.removeLayer(marker);
        }
    });
}




window.openExternalOrderModal = function() {
    const form = document.getElementById("externalOrderForm");
    if (form) form.reset();
    
    // إعادة ضبط قيم التسعير
    const totalEl = document.getElementById("extTotal");
    const feeEl = document.getElementById("extDriverFee");
    if (totalEl) totalEl.value = "20";
    if (feeEl) feeEl.value = "15";
    
    // تصفير حالات تحديد المواقع
    resetAllLocations();
    
    openModal("externalOrderModal");
    
    // إعادة تحجيم الخرائط بعد ظهور المودال
    setTimeout(() => {
        ["pickup", "delivery"].forEach(type => {
            if (locPickerState.maps[type]) {
                try { locPickerState.maps[type].invalidateSize(); } catch (e) {}
            }
        });
    }, 300);
};

async function submitExternalOrder(e) {
    e.preventDefault();
    
    // — جمع الحقول النصية —
    const title = document.getElementById("extOrderTitle").value.trim();
    const description = document.getElementById("extOrderDescription").value.trim();
    const customerName = document.getElementById("extCustomerName").value.trim();
    const customerPhone = document.getElementById("extCustomerPhone").value.trim();
    const pickupAddress = document.getElementById("extPickupAddress").value.trim();
    const deliveryAddress = document.getElementById("extDeliveryAddress").value.trim();
    const total = Number(document.getElementById("extTotal").value);
    const driverFee = Number(document.getElementById("extDriverFee").value);
    const orderType = document.getElementById("extOrderType").value;
    const paymentMethod = document.getElementById("extPaymentMethod").value;
    const notes = document.getElementById("extNotes").value.trim();
    
    // — التحقق من الحقول النصية —
    if (!title || !description || !customerName || !customerPhone) {
        return showToast("يرجى ملء جميع الحقول المطلوبة", "error");
    }
    if (!pickupAddress) {
        return showToast("يرجى إدخال عنوان نقطة الاستلام", "error");
    }
    if (!deliveryAddress) {
        return showToast("يرجى إدخال عنوان نقطة التسليم", "error");
    }
    
    // — التحقق من الإحداثيات (من state، وليس من الحقول النصية) —
    const pickupCoords = locPickerState.coords.pickup;
    const deliveryCoords = locPickerState.coords.delivery;
    
    if (!isValidLatLng(pickupCoords?.lat, pickupCoords?.lng)) {
        return showToast("يجب تحديد موقع الاستلام على الخريطة أولاً", "error");
    }
    if (!isValidLatLng(deliveryCoords?.lat, deliveryCoords?.lng)) {
        return showToast("يجب تحديد موقع التسليم على الخريطة أولاً", "error");
    }
    
    // — التحقق من السعر —
    if (!Number.isFinite(total) || total < 0) {
        return showToast("المبلغ الإجمالي غير صحيح", "error");
    }
    if (!Number.isFinite(driverFee) || driverFee < 0) {
        return showToast("أجرة السائق غير صحيحة", "error");
    }
    if (driverFee > total) {
        return showToast("أجرة السائق لا يمكن أن تتجاوز المبلغ الإجمالي", "error");
    }
    
    const btn = e.target.querySelector('button[type="submit"]');
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<i data-lucide="loader" class="spin"></i> جاري الإنشاء...`;
    refreshIcons();
    
    try {
        const orderRef = doc(collection(db, "orders"));
        const orderId = orderRef.id;
        
        const orderData = {
            orderType,
            orderSubtype: "external",
            orderNumber: orderId.slice(0, 8).toUpperCase(),
            title,
            description,
            customerName,
            customerPhone,
            
            // — الاستلام (بيانات مستقلة تماماً) —
            pickupAddress,
            pickupLocation: {
                lat: pickupCoords.lat,
                lng: pickupCoords.lng
            },
            pickupSource: pickupCoords.source || "manual",
            
            // — التسليم (بيانات مستقلة تماماً) —
            deliveryAddress,
            address: deliveryAddress, // للتوافق مع الكود الحالي
            deliveryLocation: {
                lat: deliveryCoords.lat,
                lng: deliveryCoords.lng
            },
            deliverySource: deliveryCoords.source || "manual",
            
            // — التسعير —
            total,
            subtotal: total,
            driverFee,
            driverEarnings: driverFee,
            deliveryFee: 0,
            serviceFee: 0,
            discount: 0,
            paymentMethod,
            notes,
            note: notes,
            status: "pending",
           uid: auth.currentUser.uid,
            userId: null,
            createdByAdmin: auth.currentUser.uid,
            assignedBy: "admin",
            offerAttempts: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        };
        
        await setDoc(orderRef, orderData);
        
        showToast("تم إنشاء الطلب. جاري البحث عن سائق...", "success");
        closeModal("externalOrderModal");
        
        setTimeout(() => {
            autoAssignOrder(orderId).then(r => {
                if (r.success) showToast(`✅ تم تعيين ${r.driver.name} للطلب`, "success");
                else showToast(`⚠️ لم يتم العثور على سائق: ${r.reason}`, "error");
            });
        }, 1500);
        
    } catch (err) {
        console.error("External order create error:", err);
        showToast("فشل: " + (err.message || "خطأ غير متوقع"), "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = orig;
        refreshIcons();
    }
}

window.runDispatchCycle = async function() {
    const pending = stateCache.orders.filter(o =>
        ["pending", "confirmed", "ready"].includes(o.status) && !o.driverId && !o.offeredTo
    );

    if (!pending.length) return showToast("لا توجد طلبات بحاجة لتوزيع", "info");

    showToast(`جاري توزيع ${pending.length} طلب...`, "info");
    let ok = 0, fail = 0;
    for (const order of pending) {
        const r = await autoAssignOrder(order.id);
        if (r.success) ok++; else fail++;
    }
    showToast(`تم توزيع ${ok}${fail ? ` · فشل ${fail}` : ""}`, ok ? "success" : "error");
};

window.cleanAllStaleOffers = async function() {
    const now = Date.now();
    const stale = stateCache.orders.filter(o => {
        if (o.status !== "searching_driver" || !o.offeredTo) return false;
        const exp = o.offerExpiresAt?.toDate?.();
        return exp && exp.getTime() < now;
    });

    if (!stale.length) return showToast("لا توجد عروض منتهية", "info");

    showToast(`تنظيف ${stale.length} عرض...`, "info");
    let ok = 0;
    for (const o of stale) {
        try { await clearStaleOffer(o.id); ok++; } catch (e) {}
    }
    showToast(`تم تنظيف ${ok} عرض`, "success");
};

window.renderDispatch = function() {
    updateDispatchStats();
    renderDispatchTable();
    setTimeout(() => {
        initDispatchMap();
        updateDispatchMapMarkers();
    }, 300);
};

function initDispatchAutoRefresh() {
    if (dispatchState.refreshTimer) clearInterval(dispatchState.refreshTimer);
    dispatchState.refreshTimer = setInterval(() => {
        if (!document.getElementById("tab-dispatch")?.classList.contains("active")) return;

        updateDispatchStats();
        renderDispatchTable();

        const sig = [
            stateCache.orders.length,
            stateCache.drivers.length,
            stateCache.orders.filter(o => o.status === "searching_driver").length
        ].join("_");

        if (sig !== dispatchState.lastSignature) {
            dispatchState.lastSignature = sig;
            updateDispatchMapMarkers();
        }
    }, 3000);
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("externalOrderForm")?.addEventListener("submit", submitExternalOrder);
    document.getElementById("dispatchSearchInput")?.addEventListener("input", renderDispatchTable);
    document.getElementById("dispatchFilterStatus")?.addEventListener("change", renderDispatchTable);
    initDispatchAutoRefresh();
});
const _originalSwitchTab = window.switchTab;
window.switchTab = function (tabName) {
    _originalSwitchTab(tabName);
    if (tabName === "earnings") {
        setTimeout(() => { renderEarnings(); renderPaymentHistory(); }, 100);
    }
    if (tabName === "analytics") {
        setTimeout(renderAnalytics, 200);
    }
    if (tabName === "dispatch") {
        setTimeout(() => { if (window.renderDispatch) window.renderDispatch(); }, 150);
    }
    if (tabName === "top-drivers") {
        setTimeout(renderLeaderboard, 100);
    }
    };
/* ═══════════════════════════════════════════════════════
   🏆 LEADERBOARD — لوحة الشرف
═══════════════════════════════════════════════════════ */
let leaderboardPeriod = "week";

function getLeaderboardData(period) {
    const start = getPeriodStart(period);
    const counts = new Map();
    
    stateCache.orders.forEach(o => {
        if (o.status !== "delivered" || !o.driverId) return;
        const t = o.deliveredAt?.toDate?.() || o.updatedAt?.toDate?.() || o.createdAt?.toDate?.();
        if (!t || t < start) return;
        counts.set(o.driverId, (counts.get(o.driverId) || 0) + 1);
    });
    
    return stateCache.drivers
        .filter(d => counts.has(d.id))
        .map(d => ({ driver: d, deliveries: counts.get(d.id), ...getDriverRatingStats(d.id) }))
        .sort((a, b) =>
            (b.deliveries - a.deliveries) ||
            (b.average - a.average) ||
            (b.count - a.count) ||
            String(a.driver.name || "").localeCompare(String(b.driver.name || ""))
        )
        .slice(0, 10);
}

function lbAvatar(d, cls) {
    const initials = String(d.name || "?").trim().split(/\s+/).slice(0, 2).map(x => x[0] || "").join("");
    return d.image ?
        `<img src="${safeAttr(d.image)}" class="${cls}" alt="" onerror="this.src='https://via.placeholder.com/64'">` :
        `<div class="${cls} lb-avatar-fb">${safe(initials)}</div>`;
}

function renderLeaderboard() {
    const box = document.getElementById("podiumContainer");
    if (!box) return;
    
    document.querySelectorAll(".lb-tab").forEach(t =>
        t.classList.toggle("active", t.dataset.period === leaderboardPeriod));
    
    const rows = getLeaderboardData(leaderboardPeriod);
    if (!rows.length) {
        box.innerHTML = `<div class="empty-state-card"><i data-lucide="trophy"></i><h3>لا توجد توصيلات مكتملة في هذه الفترة</h3></div>`;
        refreshIcons();
        return;
    }
    
    const medals = ["🥇", "🥈", "🥉"];
    const ratingHtml = r => r.count > 0 ?
        `⭐ ${r.average.toFixed(1)} <small>(${r.count})</small>` :
        "—";
    
    const podium = rows.slice(0, 3).map((r, i) => `
        <div class="lb-card lb-rank-${i + 1}">
            <div class="lb-medal">${medals[i]}</div>
            ${lbAvatar(r.driver, "lb-avatar")}
            <strong class="lb-name">${safe(r.driver.name || "—")}</strong>
            <small class="order-id">${safe(r.driver.driverId || "")}</small>
            <div class="lb-stats">
                <div><b>${r.deliveries}</b><span>التوصيلات</span></div>
                <div><b>${ratingHtml(r)}</b><span>التقييم</span></div>
            </div>
        </div>`).join("");
    
    const rest = rows.slice(3);
    const table = rest.length ? `
        <div class="card-box"><div class="table-responsive">
            <table class="custom-table">
                <thead><tr><th>#</th><th>السائق</th><th>التوصيلات</th><th>التقييم</th></tr></thead>
                <tbody>${rest.map((r, i) => `
                    <tr>
                        <td><strong>${i + 4}</strong></td>
                        <td><div class="driver-cell">${lbAvatar(r.driver, "img-thumb")}<div><strong>${safe(r.driver.name || "—")}</strong></div></div></td>
                        <td><strong>${r.deliveries}</strong></td>
                        <td>${ratingHtml(r)}</td>
                    </tr>`).join("")}
                </tbody>
            </table>
        </div></div>` : "";
    
    box.innerHTML = `<div class="lb-podium">${podium}</div>${table}`;
}

function refreshLeaderboardIfActive() {
    if (document.getElementById("tab-top-drivers")?.classList.contains("active")) renderLeaderboard();
}

document.addEventListener("click", e => {
    const tab = e.target.closest(".lb-tab");
    if (!tab) return;
    leaderboardPeriod = tab.dataset.period || "week";
    renderLeaderboard();
});
/* ═══════════════════════════════════════════════════════
   🔌 SERVICES STATUS — حالة الخدمات
═══════════════════════════════════════════════════════ */
const SERVICE_TOGGLE_IDS = {
    package: "toggleServicePackage",
    groceries: "toggleServiceGroceries",
    parapharmacy: "toggleServicePara"
};

window.toggleServiceStatus = async function(service, enabled) {
    const input = document.getElementById(SERVICE_TOGGLE_IDS[service]);
    if (!SERVICE_TOGGLE_IDS[service]) return showToast("خدمة غير معروفة", "error");
    try {
        await setDoc(doc(db, "settings", "services"), {
            [service]: !!enabled,
            updatedAt: serverTimestamp()
        }, { merge: true });
        showToast(enabled ? "تم تفعيل الخدمة" : "تم إيقاف الخدمة", "success");
    } catch (err) {
        console.error("toggleServiceStatus error:", err);
        if (input) input.checked = !enabled;
        showToast("فشل تحديث حالة الخدمة", "error");
    }
};
/* ═══ BOOT ═══ */
document.addEventListener("DOMContentLoaded", () => {
    console.log("🚀 DOM ready");
    refreshIcons();
    setTimeout(refreshIcons, 300);

    setupNavigation();
    setupCategoryTabs();
    setupForms();
    initAuth();

    console.log("✅ admin.js v9.0 جاهز — Clean Monochrome UI");
});

/* ═══ MIGRATION v2 ═══ */
const MIGRATION_MAX = 100000; // للتجربة. بعد النجاح غيّره إلى 100000

async function uploadDataUrlToCloudinary(dataUrl) {
    const fd = new FormData();
    fd.append("file", dataUrl);
    fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
    const resp = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, { method: "POST", body: fd }
    );
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const data = await resp.json();
    if (!data.secure_url) throw new Error("no url");
    return data.secure_url.replace("/upload/", "/upload/f_auto,q_auto,w_600/");
}

async function migrateDocs(snap, fields, label, btn, stats) {
    for (const d of snap.docs) {
        const data = d.data();
        for (const f of fields) {
            const v = data[f];
            if (typeof v !== "string" || !v.startsWith("data:image")) continue;
            if (stats.done >= MIGRATION_MAX) return;
            try {
                const url = await uploadDataUrlToCloudinary(v);
                await updateDoc(d.ref, {
                    [f]: url });
                stats.ok++;
                console.log("✅", label, d.id, f);
            } catch (err) {
                stats.fail++;
                console.warn("❌", label, d.id, f, err);
            }
            stats.done++;
            btn.textContent = `رُحّلت ${stats.ok} (فشل ${stats.fail})`;
        }
    }
}

async function runImageMigration(btn) {
    if (!auth.currentUser) return showToast("سجّل الدخول أولاً", "error");

    showToast("بدأ الترحيل... أبقِ الشاشة شغالة", "info");
    
    const original = btn.textContent;
    btn.disabled = true;
    const stats = { ok: 0, fail: 0, done: 0 };
    
    try {
        btn.textContent = "قراءة المطاعم...";
        const restaurants = await getDocs(collection(db, "restaurants"));
        await migrateDocs(restaurants, ["image", "logo"], "restaurants", btn, stats);
        
        for (let i = 0; i < restaurants.docs.length; i++) {
            if (stats.done >= MIGRATION_MAX) break;
            const r = restaurants.docs[i];
            btn.textContent = `مطعم ${i + 1}/${restaurants.docs.length} · رُحّلت ${stats.ok}`;
            try {
                const menu = await getDocs(collection(db, "restaurants", r.id, "menu"));
                await migrateDocs(menu, ["image"], `menu(${r.id})`, btn, stats);
            } catch (err) {
                console.warn("تعذر قراءة منيو", r.id, err);
            }
        }
        
        if (stats.done < MIGRATION_MAX) {
            for (const col of ["offers", "banners", "stores"]) {
                try {
                    await migrateDocs(await getDocs(collection(db, col)), ["image"], col, btn, stats);
                } catch (err) { console.warn("تعذر قراءة", col, err); }
            }
        }
        
        showToast(`انتهى: رُحّلت ${stats.ok} صورة${stats.fail ? `، فشل ${stats.fail}` : ""}`, stats.fail ? "error" : "success");
    } catch (err) {
        console.error("Migration error:", err);
        showToast(`توقف الترحيل بعد ${stats.ok} صورة: ${err.message}`, "error");
    } finally {
        btn.disabled = false;
        btn.textContent = original;
    }
}

onAuthStateChanged(auth, (user) => {
    const old = document.getElementById("migrateImagesBtn");
    if (!user) { old?.remove(); return; }
    if (old) return;
    const btn = document.createElement("button");
    btn.id = "migrateImagesBtn";
    btn.type = "button";
    btn.textContent = "🔄 ترحيل الصور";
    btn.style.cssText = "position:fixed;bottom:20px;left:20px;z-index:99999;background:#18181B;color:#fff;padding:12px 18px;border:none;border-radius:14px;font-weight:700;font-size:14px;box-shadow:0 4px 12px rgba(0,0,0,.3);cursor:pointer;";
    btn.onclick = () => runImageMigration(btn);
    document.body.appendChild(btn);
});


/* ═══════════════════════════════════════════════════════
   ⚙️ ORDERING RULES — قواعد الطلب والتوصيل (settings/ordering)
   يقرؤها الخادم عند كل طلب. غياب الوثيقة = لا قيود جديدة.
═══════════════════════════════════════════════════════ */
function fillOrderingForm(d) {
    const set = (id, v, def) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = (v ?? def); };
    set("ordMinOrder", d.minOrder, 0);
    set("ordMaxDistance", d.maxDistanceKm, 0);
    set("ordFeeMode", d.feeMode, "restaurant");
    set("ordBaseFee", d.baseFee, 10);
    set("ordFreeKm", d.freeKm, 2);
    set("ordPerKmFee", d.perKmFee, 2);
    set("ordMaxFee", d.maxFee, 50);
    const hrs = document.getElementById("ordEnforceHours");
    if (hrs) hrs.checked = d.enforceWorkingHours === true;
    updateOrderingPreview();
}

function readOrderingForm() {
    const n = (id) => Number(document.getElementById(id)?.value);
    return {
        minOrder: n("ordMinOrder"),
        maxDistanceKm: n("ordMaxDistance"),
        feeMode: document.getElementById("ordFeeMode")?.value === "distance" ? "distance" : "restaurant",
        baseFee: n("ordBaseFee"),
        freeKm: n("ordFreeKm"),
        perKmFee: n("ordPerKmFee"),
        maxFee: n("ordMaxFee"),
        enforceWorkingHours: !!document.getElementById("ordEnforceHours")?.checked
    };
}

function updateOrderingPreview() {
    const el = document.getElementById("ordPreview");
    if (!el) return;
    const v = readOrderingForm();
    if (v.feeMode !== "distance") { el.textContent = "الرسوم الحالية: رسم التوصيل المسجّل لكل مطعم."; return; }
    const fee = (km) => Math.min(v.maxFee, v.baseFee + Math.max(0, km - v.freeKm) * v.perKmFee);
    el.textContent = `أمثلة: 1 كم = ${fee(1).toFixed(2)} د.م · 3 كم = ${fee(3).toFixed(2)} د.م · 6 كم = ${fee(6).toFixed(2)} د.م · 10 كم = ${fee(10).toFixed(2)} د.م (المسافة بخط مستقيم بين المطعم والزبون)`;
}

document.getElementById("orderingForm")?.addEventListener("input", updateOrderingPreview);
document.getElementById("orderingForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = readOrderingForm();
    const bad = (k, max) => !Number.isFinite(v[k]) || v[k] < 0 || v[k] > max;
    if (bad("minOrder", 1000) || bad("maxDistanceKm", 200) || bad("baseFee", 100) || bad("freeKm", 100) || bad("perKmFee", 100) || bad("maxFee", 100)) {
        return showToast("تحقق من القيم: أرقام موجبة ضمن الحدود المسموحة", "error");
    }
    if (v.feeMode === "distance" && v.maxFee < v.baseFee) {
        return showToast("أقصى رسم لا يمكن أن يقل عن الرسم الأساسي", "error");
    }
    try {
        await setDoc(doc(db, "settings", "ordering"), { ...v, updatedAt: serverTimestamp(), updatedBy: auth.currentUser?.uid || null });
        await addDoc(collection(db, "admin_audit"), {
            adminName: stateCache.adminName, adminEmail: stateCache.adminEmail,
            action: "ordering_settings_update", targetType: "settings", targetId: "ordering",
            details: v, createdAt: serverTimestamp()
        });
        showToast("تم حفظ القواعد. تُطبَّق على الطلبات الجديدة خلال دقيقة", "success");
    } catch (err) {
        console.error(err);
        showToast("فشل الحفظ", "error");
    }
});

/* ═══════════════════════════════════════════════════════
   🔒 SECURE LEGACY DATA — نقل البيانات الحساسة القديمة
   - صور هوية السائقين: من وثيقة السائق (يقرؤها كل الشركاء) إلى drivers/{id}/private/docs (للأدمن فقط)
   - بريد الشريك: يُحذف من وثيقة المطعم (المقروءة للجميع)
═══════════════════════════════════════════════════════ */
function legacySensitiveCount() {
    const d = stateCache.drivers.filter(x => x.cinImage).length;
    const r = stateCache.restaurants.filter(x => x.partnerEmail).length;
    return { drivers: d, restaurants: r, total: d + r };
}

async function runSecureLegacyData(btn) {
    const c = legacySensitiveCount();
    if (!c.total) return;
    btn.disabled = true;
    let ok = 0, fail = 0;
    for (const d of stateCache.drivers.filter(x => x.cinImage)) {
        try {
            await setDoc(doc(db, "drivers", d.id, "private", "docs"), { cinImage: d.cinImage, migratedAt: serverTimestamp() }, { merge: true });
            await updateDoc(doc(db, "drivers", d.id), { cinImage: deleteField() });
            ok++;
        } catch (err) { fail++; console.warn("❌ cin", d.id, err); }
        btn.textContent = `تأمين... ${ok}/${c.total}`;
    }
    for (const r of stateCache.restaurants.filter(x => x.partnerEmail)) {
        try { await updateDoc(doc(db, "restaurants", r.id), { partnerEmail: deleteField() }); ok++; }
        catch (err) { fail++; console.warn("❌ partnerEmail", r.id, err); }
        btn.textContent = `تأمين... ${ok}/${c.total}`;
    }
    showToast(`تم تأمين ${ok} عنصراً${fail ? ` (فشل ${fail})` : ""}`, fail ? "error" : "success");
    btn.disabled = false;
    refreshSecureLegacyButton();
}

function refreshSecureLegacyButton() {
    const c = legacySensitiveCount();
    let btn = document.getElementById("secureLegacyBtn");
    if (!c.total || !auth.currentUser) { btn?.remove(); return; }
    if (!btn) {
        btn = document.createElement("button");
        btn.id = "secureLegacyBtn";
        btn.type = "button";
        btn.style.cssText = "position:fixed;bottom:20px;right:20px;z-index:99999;background:#B42318;color:#fff;padding:12px 18px;border:none;border-radius:14px;font-weight:700;font-size:14px;box-shadow:0 4px 12px rgba(0,0,0,.3);cursor:pointer;";
        btn.onclick = () => runSecureLegacyData(btn);
        document.body.appendChild(btn);
    }
    btn.textContent = `🔒 تأمين بيانات حساسة (${c.total})`;
}
setInterval(refreshSecureLegacyButton, 5000);
