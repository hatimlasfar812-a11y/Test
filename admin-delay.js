/* ═══════════════════════════════════════════════════════
   BLINK ADMIN — Driver Delay Monitor
   - إشعارات الإدارة (admin_notifications)
   - نافذة تفاصيل التأخير + اتصال + إنذار + عرض الطلب
   جاهز لنقل الإنشاء إلى Cloud Function: CFG.clientEngineEnabled = false
═══════════════════════════════════════════════════════ */
import { db, auth } from "./firebase-admin.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import {
    doc, getDoc, updateDoc, onSnapshot, collection, query, where, orderBy, limit,
    runTransaction, serverTimestamp, arrayUnion, increment, writeBatch
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

const CFG = {
    graceMs: 5 * 60 * 1000,                  // نفس مهلة تطبيق الشريك
    tickMs: 15000,
    activeStatuses: ["assigned", "accepted"],
    clientEngineEnabled: true                // ← اجعلها false عند نشر Cloud Function
};

const S = {
    uid: null, orders: new Map(), reqOffers: new Map(), notifs: [], firstSnap: true,
    unsubs: [], watchers: new Map(), tick: null,
    creating: new Set(), cooldown: new Map(), resolving: new Set(), warnedPerm: false
};
const M = { notif: null, order: null, offer: null, driver: null, restaurant: null, unsubs: [], timer: null };

/* ───────── helpers ───────── */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toMs = v => {
    if (!v) return null;
    if (typeof v === "number") return v;
    if (typeof v.toMillis === "function") return v.toMillis();
    if (typeof v.seconds === "number") return v.seconds * 1000;
    const t = new Date(v).getTime();
    return Number.isNaN(t) ? null : t;
};
const fmtClock = ms => ms ? new Date(ms).toLocaleTimeString("ar-MA", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
const fmtDur = ms => {
    const s = Math.floor(Math.max(0, ms) / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const arMin = n => n === 1 ? "دقيقة واحدة" : n === 2 ? "دقيقتين" : n <= 10 ? `${n} دقائق` : `${n} دقيقة`;
const shortId = id => String(id || "").substring(0, 6).toUpperCase();
const timeAgo = ms => {
    if (!ms) return "";
    const d = Math.floor((Date.now() - ms) / 1000);
    if (d < 60) return "الآن";
    if (d < 3600) return `منذ ${Math.floor(d / 60)} د`;
    if (d < 86400) return `منذ ${Math.floor(d / 3600)} س`;
    return new Date(ms).toLocaleDateString("ar-MA");
};
const icons = () => window.refreshIcons?.();
const toast = (m, t = "success") => window.showToast?.(m, t);

function beep() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination);
        o.frequency.value = 880; o.type = "sine";
        g.gain.setValueAtTime(0.15, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
        o.start(); o.stop(ctx.currentTime + 0.6);
    } catch (_) {}
}

const STATUS_AR = {
    pending: "معلق", confirmed: "مؤكد", preparing: "قيد التحضير", ready: "جاهز",
    searching_driver: "عرض على سائق", assigned: "السائق في الطريق للمطعم", accepted: "مقبول",
    picked_up: "تم الاستلام", on_the_way: "في الطريق للزبون", delivered: "تم التوصيل",
    cancelled: "ملغي", rejected: "مرفوض"
};

/* ───────── حساب التأخر (نفس منطق partner.js) ───────── */
function getDelayStartMs(o) {
    if (!o || !o.driverId) return null;
    if (!CFG.activeStatuses.includes(o.status)) return null;
    const readyMs = toMs(o.foodReadyAt) || toMs(o.readyAt);
    const assignedMs = toMs(o.assignedAt);
    if (!readyMs || !assignedMs) return null;
    return Math.max(readyMs, assignedMs);
}

// معرّف ثابت لكل (طلب + سائق + تعيين) → لا يتكرر أبداً
const caseIdOf = (o, assignedMs) => `delay_${o.id}_${o.driverId}_${assignedMs}`;

// هل انتهت الحالة؟ (استلام / إلغاء / تغيير سائق)
function resolveFromOrder(n, o) {
    if (!o) return { status: "cancelled", endMs: Date.now() };
    if (["cancelled", "rejected"].includes(o.status))
        return { status: "cancelled", endMs: toMs(o.cancelledAt) || toMs(o.updatedAt) || Date.now() };
    if (o.driverId !== n.driverId)
        return { status: "reassigned", endMs: Date.now() };
    if (["picked_up", "on_the_way", "delivered"].includes(o.status))
        return { status: "picked_up", endMs: toMs(o.pickedUpAt) || toMs(o.deliveredAt) || toMs(o.updatedAt) || Date.now() };
    return null;
}

/* ───────── المحرك (يُعطَّل عند تفعيل Cloud Function) ───────── */
function startEngine() {
    const q = query(collection(db, "orders"), where("status", "in", CFG.activeStatuses));
    S.unsubs.push(onSnapshot(q, snap => {
        S.orders.clear();
        snap.docs.forEach(d => S.orders.set(d.id, { id: d.id, ...d.data() }));
        evaluateAll();
    }, err => console.warn("delay engine orders:", err.message)));
    // مهام «طلب سائق من المطعم»: سائق قبل المهمة ولم يسجّل وصوله بعد
    const qr = query(collection(db, "driver_request_offers"), where("status", "==", "accepted"));
    S.unsubs.push(onSnapshot(qr, snap => {
        S.reqOffers.clear();
        snap.docs.forEach(d => S.reqOffers.set(d.id, { id: d.id, ...d.data() }));
        evaluateAll();
    }, err => console.warn("delay engine requests:", err.message)));
    S.tick = setInterval(evaluateAll, CFG.tickMs);
}

async function evaluateAll() {
    if (!CFG.clientEngineEnabled || !S.uid) return;
    const now = Date.now();
    for (const o of S.orders.values()) {
        const start = getDelayStartMs(o);
        if (!start || now < start + CFG.graceMs) continue;
        await ensureDelayNotification(o, start);
    }
    // مهام المطاعم: بداية العدّ = وقت قبول السائق، ويتوقف عند تسجيل الوصول
    for (const ro of S.reqOffers.values()) {
        const start = toMs(ro.acceptedAt);
        if (!start || ro.arrivedAt || ro.status !== "accepted") continue;
        if (now < start + CFG.graceMs) continue;
        await ensureRequestDelayNotification(ro, start);
    }
}

async function ensureDelayNotification(o, start) {
    const assignedMs = toMs(o.assignedAt);
    const id = caseIdOf(o, assignedMs);
    if (S.notifs.some(n => n.id === id) || S.creating.has(id)) return;
    if ((S.cooldown.get(id) || 0) > Date.now()) return;

    S.creating.add(id);
    try {
        const ref = doc(db, "admin_notifications", id);
        const oRef = doc(db, "orders", o.id);
        const trigger = start + CFG.graceMs;
        const mins = Math.max(1, Math.floor((Date.now() - trigger) / 60000));
        const driverName = o.driverName || "سائق";
        const orderNumber = shortId(o.id);

        await runTransaction(db, async tx => {
            const nS = await tx.get(ref);
            const oS = await tx.get(oRef);
            if (nS.exists() || !oS.exists()) return;
            const f = oS.data();
            // تأكد أن الحالة ما زالت قائمة لحظة الإنشاء
            if (f.driverId !== o.driverId || !CFG.activeStatuses.includes(f.status)) return;

            tx.set(ref, {
                type: "driver_delay",
                title: "⚠️ تأخر سائق عن استلام طلب",
                message: `السائق ${driverName} تأخر عن استلام الطلب #${orderNumber} لمدة ${arMin(mins)}.`,
                caseId: id,
                orderId: o.id, orderNumber,
                driverId: o.driverId, driverName,
                restaurantId: o.restaurantId || null,
                restaurantName: o.restaurantName || o.restaurant?.name || "",
                assignedAtMs: assignedMs,
                delayStartMs: start,
                triggerAtMs: trigger,
                status: "active",            // active | picked_up | cancelled | reassigned
                readBy: [],
                warningIssued: false,
                createdBy: "admin_client",   // سيصبح "cloud_function" لاحقاً
                createdAt: serverTimestamp()
            });
        });
    } catch (err) {
        console.warn("create delay notification failed:", err.code || err.message);
        S.cooldown.set(id, Date.now() + 60000);
        if (err.code === "permission-denied" && !S.warnedPerm) {
            S.warnedPerm = true;
            toast("تعذر حفظ إشعار التأخير: صلاحيات Firestore لم تُحدَّث بعد", "error");
        }
    } finally {
        S.creating.delete(id);
    }
}

/* ───────── مهام «طلب سائق من المطعم» ───────── */
function resolveFromRequestOffer(n, ro) {
    if (!ro) return { status: "cancelled", endMs: Date.now() };
    if (["cancelled", "rejected", "expired"].includes(ro.status))
        return { status: "cancelled", endMs: toMs(ro.cancelledAt) || toMs(ro.updatedAt) || Date.now() };
    if (ro.arrivedAt || ro.status === "completed")
        return { status: "arrived", endMs: toMs(ro.arrivedAt) || toMs(ro.completedAt) || Date.now() };
    return null;
}

function reqCaseIdOf(ro, acceptedMs) { return `delay_req_${ro.id}_${acceptedMs}`; }

async function ensureRequestDelayNotification(ro, start) {
    const id = reqCaseIdOf(ro, start);
    if (S.notifs.some(n => n.id === id) || S.creating.has(id)) return;
    if ((S.cooldown.get(id) || 0) > Date.now()) return;

    S.creating.add(id);
    try {
        const ref = doc(db, "admin_notifications", id);
        const oRef = doc(db, "driver_request_offers", ro.id);
        const trigger = start + CFG.graceMs;
        const mins = Math.max(1, Math.floor((Date.now() - trigger) / 60000));
        const driverName = ro.driverName || "سائق";
        const restaurantName = ro.restaurantName || "المطعم";

        await runTransaction(db, async tx => {
            const nS = await tx.get(ref);
            const oS = await tx.get(oRef);
            if (nS.exists() || !oS.exists()) return;
            const f = oS.data();
            if (f.status !== "accepted" || f.arrivedAt) return;   // تأكد أن الحالة ما زالت قائمة

            tx.set(ref, {
                type: "driver_delay",
                source: "restaurant_request",
                title: "تأخر سائق عن الوصول إلى المطعم",
                message: `السائق ${driverName} تأخر عن الوصول إلى مطعم ${restaurantName} لمدة ${arMin(mins)}.`,
                caseId: id,
                requestId: ro.requestId, offerId: ro.id,
                orderId: null, orderNumber: null,
                driverId: ro.driverId, driverName, driverPhone: ro.driverPhone || "",
                restaurantId: ro.restaurantId || null,
                restaurantName, restaurantPhone: ro.restaurantPhone || "",
                assignedAtMs: start,
                delayStartMs: start,
                triggerAtMs: trigger,
                status: "active",            // active | arrived | cancelled
                readBy: [],
                warningIssued: false,
                createdBy: "admin_client",   // سيصبح "cloud_function" لاحقاً
                createdAt: serverTimestamp()
            });
        });
    } catch (err) {
        console.warn("create request delay notification failed:", err.code || err.message);
        S.cooldown.set(id, Date.now() + 60000);
        if (err.code === "permission-denied" && !S.warnedPerm) {
            S.warnedPerm = true;
            toast("تعذر حفظ إشعار التأخير: صلاحيات Firestore لم تُحدَّث بعد", "error");
        }
    } finally {
        S.creating.delete(id);
    }
}

// نص الإشعار يتجدد عند كل رسم للقائمة (دون إرسال إشعار جديد)
function liveMessage(n) {
    if (n.type !== "driver_delay" || n.status !== "active" || !n.triggerAtMs) return n.message;
    const mins = Math.max(1, Math.floor((Date.now() - n.triggerAtMs) / 60000));
    return n.source === "restaurant_request"
        ? `السائق ${n.driverName} تأخر عن الوصول إلى مطعم ${n.restaurantName || ""} لمدة ${arMin(mins)}.`
        : `السائق ${n.driverName} تأخر عن استلام الطلب #${n.orderNumber} لمدة ${arMin(mins)}.`;
}

// نافذة تفاصيل تأخر مهمة المطعم
function renderRequestModal(body, n) {
    const o = M.offer || {}, d = M.driver || {}, r = M.restaurant || {};
    const c = currentCase();

    const banner = {
        active: ["danger", "alert-triangle", "السائق متأخر عن الوصول إلى المطعم"],
        arrived: ["ok", "circle-check", "وصل السائق إلى المطعم — توقف العدّاد"],
        cancelled: ["muted", "ban", "أُلغيت المهمة — توقفت المتابعة"]
    }[c.status] || ["muted", "info", c.status];

    const driverName = d.name || n.driverName || "—";
    const phoneRaw = d.phone || o.driverPhone || n.driverPhone || "";
    const phone = String(phoneRaw).replace(/[^\d+]/g, "");
    const restName = n.restaurantName || o.restaurantName || r.name || "—";
    const restPhoneRaw = r.phone || o.restaurantPhone || n.restaurantPhone || "";
    const restPhone = String(restPhoneRaw).replace(/[^\d+]/g, "");
    const restAddr = r.address || o.restaurantAddress || "—";
    const dStatus = d.status === "online_busy" || d.currentOrderId || d.currentRequestId ? "مشغول" : d.status === "online" ? "متصل" : d.status ? "غير متصل" : "—";
    const initials = String(driverName).trim().split(/\s+/).slice(0, 2).map(x => x[0] || "").join("");
    const avatar = d.image
        ? `<img src="${esc(d.image)}" class="dd-avatar" alt="" onerror="this.outerHTML='<div class=&quot;dd-avatar dd-avatar-fb&quot;>${esc(initials)}</div>'">`
        : `<div class="dd-avatar dd-avatar-fb">${esc(initials)}</div>`;

    const taskStatus = o.status === "completed" ? "انتهت المهمة"
        : ["cancelled", "rejected", "expired"].includes(o.status) ? "ملغاة"
        : o.arrivedAt ? "وصل السائق إلى المطعم"
        : o.status === "accepted" ? "السائق في الطريق إلى المطعم" : (o.status || "—");
    const offeredMs = toMs(o.offeredAt);
    const acceptedMs = toMs(o.acceptedAt) || n.assignedAtMs;
    const arrivedMs = toMs(o.arrivedAt) || (c.status === "arrived" ? c.endMs : null);

    const warnBtn = n.warningIssued
        ? `<button type="button" class="btn-outline dd-act" disabled><i data-lucide="check"></i> تم إصدار إنذار</button>`
        : `<button type="button" class="dd-act dd-warn" onclick="openDriverDelayWarning()"><i data-lucide="gavel"></i> إعطاء إنذار</button>`;
    const callBtn = phone
        ? `<a class="btn-primary dd-act" href="tel:${esc(phone)}"><i data-lucide="phone"></i> اتصال بالسائق</a>`
        : `<button type="button" class="btn-outline dd-act" disabled><i data-lucide="phone-off"></i> رقم السائق غير متوفر</button>`;
    const restCallBtn = restPhone
        ? `<a class="btn-outline dd-act" href="tel:${esc(restPhone)}"><i data-lucide="phone"></i> اتصال بالمطعم</a>`
        : `<button type="button" class="btn-outline dd-act" disabled><i data-lucide="phone-off"></i> رقم المطعم غير متوفر</button>`;

    body.innerHTML = `
    <div class="dd-wrap">
        <div class="dd-banner ${banner[0]}"><i data-lucide="${banner[1]}"></i><span>${banner[2]}</span></div>

        <div class="dd-timer-box ${c.status === "active" ? "danger" : ""}">
            <small>مدة التأخير (بعد مهلة 5 دقائق من قبول المهمة)</small>
            <div class="dd-timer" id="ddTimer">00:00</div>
            <small>بدأ التأخير ${esc(fmtClock(n.triggerAtMs))}</small>
        </div>

        <div class="dd-actions">${callBtn}${warnBtn}${restCallBtn}</div>

        <section class="dd-section">
            <h4><i data-lucide="store"></i> معلومات المهمة</h4>
            <div class="detail-row"><span>نوع المهمة</span><strong>طلب سائق من المطعم</strong></div>
            <div class="detail-row"><span>حالة المهمة</span><strong>${esc(taskStatus)}</strong></div>
            <div class="detail-row"><span>وقت إرسال المهمة</span><strong>${esc(fmtClock(offeredMs))}</strong></div>
            <div class="detail-row"><span>وقت بداية المهمة (قبول السائق)</span><strong>${esc(fmtClock(acceptedMs))}</strong></div>
            <div class="detail-row"><span>وقت الوصول</span><strong>${esc(fmtClock(arrivedMs))}</strong></div>
        </section>

        <section class="dd-section">
            <h4><i data-lucide="bike"></i> معلومات السائق</h4>
            <div class="dd-driver">${avatar}<div><strong>${esc(driverName)}</strong><small>${esc(d.driverId || n.driverId || "")}</small></div></div>
            <div class="detail-row"><span>رقم الهاتف</span><strong dir="ltr">${esc(phoneRaw || "—")}</strong></div>
            <div class="detail-row"><span>معرف السائق</span><strong class="order-id">${esc(d.driverId || n.driverId || "—")}</strong></div>
            <div class="detail-row"><span>الحالة</span><strong>${esc(dStatus)}</strong></div>
        </section>

        <section class="dd-section">
            <h4><i data-lucide="utensils"></i> المطعم الذي ينتظر السائق</h4>
            <div class="detail-row"><span>الاسم</span><strong>${esc(restName)}</strong></div>
            <div class="detail-row"><span>رقم الهاتف</span><strong dir="ltr">${esc(restPhoneRaw || "—")}</strong></div>
            <div class="detail-row"><span>العنوان</span><strong>${esc(restAddr)}</strong></div>
        </section>
    </div>`;
    icons();
    updateTimer();
}
/* ───────── الإشعارات (قراءة + عدّاد + متابعة الحالة) ───────── */
function startNotifications() {
    const q = query(collection(db, "admin_notifications"), orderBy("createdAt", "desc"), limit(100));
    S.unsubs.push(onSnapshot(q, snap => {
        const first = S.firstSnap; S.firstSnap = false;
        S.notifs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

        if (!first) {
            snap.docChanges().forEach(ch => {
                const n = ch.doc.data();
                if (ch.type === "added" && n.type === "driver_delay" && n.status === "active") {
                    toast(`${n.title} — ${n.driverName}`, "error");
                    beep();
                }
            });
        }
        renderBell();
        syncWatchers();
        if (M.notif) {
            const fresh = S.notifs.find(x => x.id === M.notif.id);
            if (fresh) { M.notif = fresh; renderModal(); }
        }
    }, err => console.warn("admin_notifications:", err.message)));
}

function syncWatchers() {
    const active = new Map(S.notifs.filter(n => n.type === "driver_delay" && n.status === "active").map(n => [n.id, n]));
    for (const [id, un] of S.watchers) if (!active.has(id)) { un(); S.watchers.delete(id); }
    for (const [id, n] of active) {
        if (S.watchers.has(id)) continue;
        const watchRef = n.source === "restaurant_request"
            ? doc(db, "driver_request_offers", n.offerId)
            : doc(db, "orders", n.orderId);
        S.watchers.set(id, onSnapshot(watchRef,
            snap => resolveCase(id, snap),
            err => console.warn("case watcher:", err.message)));
    }
}
async function resolveCase(id, snap) {
    const n = S.notifs.find(x => x.id === id);
    if (!n || n.status !== "active" || S.resolving.has(id)) return;
    const data = snap.exists() ? snap.data() : null;
    const res = n.source === "restaurant_request" ? resolveFromRequestOffer(n, data) : resolveFromOrder(n, data);
    if (!res) return;
    S.resolving.add(id);
    try {
        await updateDoc(doc(db, "admin_notifications", id), {
            status: res.status, // السجل يبقى، فقط تتغير الحالة
            resolvedAt: serverTimestamp(),
            pickedUpAtMs: ["picked_up", "arrived"].includes(res.status) ? res.endMs : null
        });
    } catch (e) { console.warn("resolve case:", e.code || e.message); }
    finally { S.resolving.delete(id); }
}

function unreadCount() { return S.notifs.filter(n => !(n.readBy || []).includes(S.uid)).length; }

function renderBell() {
    const b = $("adminNotifBadge");
    if (b) {
        const u = unreadCount();
        b.textContent = u > 9 ? "9+" : String(u);
        b.classList.toggle("hidden", u === 0);
    }
    renderPanel();
}

function chipFor(n) {
    if (n.type !== "driver_delay") return "";
    const m = {
        active: ['status-cancelled', 'متأخر الآن'], picked_up: ['status-active', 'تم الاستلام'],
            arrived: ['status-active', 'وصل السائق'],
        cancelled: ['badge-gray', 'أُلغي الطلب'], reassigned: ['badge-gray', 'تغيّر السائق']
    }[n.status] || ['badge-gray', n.status];
    return `<span class="badge ${m[0]}">${m[1]}</span>`;
}

function renderPanel() {
    const list = $("adminNotifList"); if (!list) return;
    if (!S.notifs.length) {
        list.innerHTML = `<div class="an-empty"><i data-lucide="bell-off"></i><p>لا توجد إشعارات</p></div>`;
        icons(); return;
    }
    list.innerHTML = S.notifs.map(n => {
        const unread = !(n.readBy || []).includes(S.uid);
        const ms = n.triggerAtMs || toMs(n.createdAt);
        return `<button type="button" class="an-item ${unread ? "unread" : ""}" data-id="${esc(n.id)}">
            <span class="an-ico ${n.type === "driver_delay" && n.status === "active" ? "danger" : ""}"><i data-lucide="${n.type === "driver_delay" ? "alert-triangle" : "bell"}"></i></span>
            <span class="an-body">
                <strong>${esc(n.title)}</strong>
                <small>${esc(liveMessage(n))}</small>
                <span class="an-meta">${chipFor(n)}<em>${esc(timeAgo(ms))}</em></span>
            </span>
            ${unread ? '<i class="an-dot"></i>' : ""}
        </button>`;
    }).join("");
    icons();
}

async function markRead(n) {
    if (!n || (n.readBy || []).includes(S.uid)) return;
    try { await updateDoc(doc(db, "admin_notifications", n.id), { readBy: arrayUnion(S.uid) }); }
    catch (e) { console.warn("markRead:", e.code || e.message); }
}

async function markAllRead() {
    const un = S.notifs.filter(n => !(n.readBy || []).includes(S.uid));
    if (!un.length) return;
    try {
        const batch = writeBatch(db);
        un.forEach(n => batch.update(doc(db, "admin_notifications", n.id), { readBy: arrayUnion(S.uid) }));
        await batch.commit();
    } catch (e) { toast("تعذر تحديث الإشعارات", "error"); }
}

function bindPanel() {
    const btn = $("adminNotifBtn"), panel = $("adminNotifPanel");
    if (!btn || !panel) return;
    btn.addEventListener("click", e => { e.stopPropagation(); panel.classList.toggle("hidden"); renderPanel(); });
    document.addEventListener("click", e => {
        if (!panel.classList.contains("hidden") && !panel.contains(e.target) && e.target !== btn) panel.classList.add("hidden");
    });
    $("adminNotifReadAll")?.addEventListener("click", markAllRead);
    setInterval(() => { if (!panel.classList.contains("hidden")) renderPanel(); }, 30000);
  $("adminNotifList")?.addEventListener("click", e => {
        const item = e.target.closest(".an-item"); if (!item) return;
        panel.classList.add("hidden");
        // ✅ إصلاح: إضافة window. و open للاسم الصحيح للدالة
        window.openDriverDelayDetails(item.dataset.id);
    });
}

/* ───────── نافذة تفاصيل التأخير ───────── */
function clearModalSubs() {
    M.unsubs.forEach(u => { try { u(); } catch (_) {} });
    M.unsubs = [];
    if (M.timer) { clearInterval(M.timer); M.timer = null; }
}


window.openDriverDelayDetails = async function (notifId) {
    const n = S.notifs.find(x => x.id === notifId);
    if (!n) return toast("الإشعار غير موجود", "error");
    markRead(n);
    clearModalSubs();
    Object.assign(M, { notif: n, order: null, offer: null, driver: null, restaurant: null });

    if (n.source === "restaurant_request") {
        M.unsubs.push(onSnapshot(doc(db, "driver_request_offers", n.offerId), s => { M.offer = s.exists() ? { id: s.id, ...s.data() } : null; renderModal(); }));
    } else {
        M.unsubs.push(onSnapshot(doc(db, "orders", n.orderId), s => { M.order = s.exists() ? { id: s.id, ...s.data() } : null; renderModal(); }));
    }
    if (n.driverId) M.unsubs.push(onSnapshot(doc(db, "drivers", n.driverId), s => { M.driver = s.exists() ? { id: s.id, ...s.data() } : null; renderModal(); }));
    if (n.restaurantId) {
        getDoc(doc(db, "restaurants", n.restaurantId)).then(s => { if (M.notif?.id === n.id) { M.restaurant = s.exists() ? s.data() : null; renderModal(); } }).catch(() => {});
    }

    renderModal();
    window.openModal("driverDelayModal");
    M.timer = setInterval(updateTimer, 1000);
};
window.closeDriverDelayModal = function () {
    clearModalSubs();
    M.notif = null;
    window.closeModal("driverDelayModal");
};
function currentCase() {
    const n = M.notif; if (!n) return null;
    let status = n.status, endMs = null;
    if (status === "active") {
        const isReq = n.source === "restaurant_request";
        const src = isReq ? M.offer : M.order;
        const live = src ? (isReq ? resolveFromRequestOffer(n, src) : resolveFromOrder(n, src)) : null;
        if (live) { status = live.status; endMs = live.endMs; }
    } else {
        endMs = n.pickedUpAtMs || toMs(n.resolvedAt) || Date.now();
    }
    return { status, endMs };
}

function updateTimer() {
    const el = $("ddTimer"); if (!el || !M.notif) return;
    const c = currentCase();
    const end = c.status === "active" ? Date.now() : (c.endMs || Date.now());
    el.textContent = fmtDur(end - M.notif.triggerAtMs);
}

function renderModal() {
    const body = $("driverDelayBody"), n = M.notif;
    if (!body || !n) return;
    if (n.source === "restaurant_request") { renderRequestModal(body, n); return; }
    const o = M.order || {}, d = M.driver || {}, r = M.restaurant || {};
    const c = currentCase();

    const banner = {
        active: ["danger", "alert-triangle", "السائق متأخر عن استلام الطلب"],
        picked_up: ["ok", "circle-check", "استلم السائق الطلب — توقف العدّاد"],
        cancelled: ["muted", "ban", "أُلغي الطلب — توقفت المتابعة"],
        reassigned: ["muted", "repeat", "تم تغيير السائق — لا تستمر المتابعة على هذا السائق"]
    }[c.status] || ["muted", "info", c.status];

    const driverName = d.name || n.driverName || "—";
    const phoneRaw = d.phone || o.driverPhone || "";
    const phone = String(phoneRaw).replace(/[^\d+]/g, "");
    const dStatus = d.status === "online_busy" || d.currentOrderId ? "مشغول" : d.status === "online" ? "متصل" : d.status ? "غير متصل" : "—";
    const initials = String(driverName).trim().split(/\s+/).slice(0, 2).map(x => x[0] || "").join("");
    const avatar = d.image
        ? `<img src="${esc(d.image)}" class="dd-avatar" alt="" onerror="this.outerHTML='<div class=&quot;dd-avatar dd-avatar-fb&quot;>${esc(initials)}</div>'">`
        : `<div class="dd-avatar dd-avatar-fb">${esc(initials)}</div>`;

    const readyMs = toMs(o.foodReadyAt) || toMs(o.readyAt) || n.delayStartMs;
    const estMs = toMs(o.estimatedReadyAt);
    const assignedMs = toMs(o.offeredAt) || n.assignedAtMs;   // وقت التعيين/العرض
    const acceptedMs = toMs(o.assignedAt) || n.assignedAtMs;  // قبول السائق = assignedAt
    const restName = n.restaurantName || o.restaurantName || r.name || "—";
    const restAddr = r.address || r.location?.address || o.restaurantAddress || "—";

    const warnBtn = n.warningIssued
        ? `<button type="button" class="btn-outline dd-act" disabled><i data-lucide="check"></i> تم إصدار إنذار</button>`
        : `<button type="button" class="dd-act dd-warn" onclick="openDriverDelayWarning()"><i data-lucide="gavel"></i> إعطاء إنذار</button>`;
    const callBtn = phone
        ? `<a class="btn-primary dd-act" href="tel:${esc(phone)}"><i data-lucide="phone"></i> اتصال بالسائق</a>`
        : `<button type="button" class="btn-outline dd-act" disabled><i data-lucide="phone-off"></i> رقم السائق غير متوفر</button>`;

    body.innerHTML = `
    <div class="dd-wrap">
        <div class="dd-banner ${banner[0]}"><i data-lucide="${banner[1]}"></i><span>${banner[2]}</span></div>

        <div class="dd-timer-box ${c.status === "active" ? "danger" : ""}">
            <small>مدة التأخير (بعد مهلة 5 دقائق)</small>
            <div class="dd-timer" id="ddTimer">00:00</div>
            <small>بدأ التأخير ${esc(fmtClock(n.triggerAtMs))}</small>
        </div>

        <div class="dd-actions">
            ${callBtn}
            ${warnBtn}
            <button type="button" class="btn-outline dd-act" onclick="openDriverDelayOrder()"><i data-lucide="eye"></i> عرض الطلب</button>
        </div>

        <section class="dd-section">
            <h4><i data-lucide="receipt"></i> معلومات الطلب</h4>
            <div class="detail-row"><span>رقم الطلب</span><strong class="order-id">#${esc(n.orderNumber)}</strong></div>
            <div class="detail-row"><span>الحالة الحالية</span><strong>${esc(STATUS_AR[o.status] || o.status || "—")}</strong></div>
            <div class="detail-row"><span>وقت جاهزية الطلب</span><strong>${esc(fmtClock(readyMs))}</strong></div>
            <div class="detail-row"><span>وقت تعيين السائق</span><strong>${esc(fmtClock(assignedMs))}</strong></div>
            <div class="detail-row"><span>وقت قبول السائق</span><strong>${esc(fmtClock(acceptedMs))}</strong></div>
        </section>

        <section class="dd-section">
            <h4><i data-lucide="bike"></i> معلومات السائق</h4>
            <div class="dd-driver">${avatar}<div><strong>${esc(driverName)}</strong><small>${esc(d.driverId || n.driverId || "")}</small></div></div>
            <div class="detail-row"><span>رقم الهاتف</span><strong dir="ltr">${esc(phoneRaw || "—")}</strong></div>
            <div class="detail-row"><span>معرف السائق</span><strong class="order-id">${esc(d.driverId || n.driverId || "—")}</strong></div>
            <div class="detail-row"><span>الحالة</span><strong>${esc(dStatus)}</strong></div>
        </section>

        <section class="dd-section">
            <h4><i data-lucide="utensils"></i> المطعم الذي ينتظر السائق</h4>
            <div class="detail-row"><span>الاسم</span><strong>${esc(restName)}</strong></div>
            <div class="detail-row"><span>العنوان</span><strong>${esc(restAddr)}</strong></div>
            <div class="detail-row"><span>إعلان الجاهزية</span><strong>${esc(fmtClock(readyMs))}</strong></div>
            ${estMs ? `<div class="detail-row"><span>وقت التجهيز المتوقع</span><strong>${esc(fmtClock(estMs))}</strong></div>` : ""}
        </section>
    </div>`;
    icons();
    updateTimer();
}

window.openDriverDelayOrder = function () {
    if (!M.notif) return;
    if (typeof window.openOrderDetails === "function") window.openOrderDetails(M.notif.orderId);
};

/* ───────── الإنذار ───────── */
async function assertAdmin() {
    const u = auth.currentUser;
    if (!u) throw new Error("NOT_AUTH");
    const s = await getDoc(doc(db, "users", u.uid));
    if (!s.exists() || s.data().role !== "admin") throw new Error("NOT_ADMIN");
    return { uid: u.uid, name: s.data().name || u.email, email: u.email };
}

window.openDriverDelayWarning = function () {
    const n = M.notif; if (!n || n.warningIssued) return;
    $("dwDriver").textContent = M.driver?.name || n.driverName || "—";
    $("dwOrder").textContent = n.source === "restaurant_request" ? `طلب سائق — ${n.restaurantName || "مطعم"}` : `#${n.orderNumber}`;
    $("dwReasonSelect").value = "late_pickup";
    $("dwNote").value = "";
    window.openModal("delayWarnModal");
};

const REASONS = {
    late_pickup: "تأخر عن استلام الطلب من المطعم بعد تجاوز مهلة 5 دقائق",
    no_answer: "تأخر وعدم الرد على اتصال الإدارة",
    repeated: "تكرار التأخر عن استلام الطلبات",
    other: ""
};

async function issueWarning() {
    const n = M.notif; if (!n) return;
    const key = $("dwReasonSelect").value;
    const note = $("dwNote").value.trim();
    if (key === "other" && note.length < 3) return toast("اكتب سبب الإنذار", "error");
    const base = (n.source === "restaurant_request" && key === "late_pickup") ?
        "تأخر عن الوصول إلى المطعم بعد تجاوز مهلة 5 دقائق من قبول المهمة" :
        REASONS[key];
    const reason = [base, note].filter(Boolean).join(" — ");

    const btn = $("dwConfirmBtn");
    btn.disabled = true;
    try {
        const admin = await assertAdmin();                         // تحقق من صلاحية المدير
        const nRef = doc(db, "admin_notifications", n.id);
        const dRef = doc(db, "drivers", n.driverId);
        const wRef = doc(db, "drivers", n.driverId, "warnings", `w_${n.id}`); // إنذار واحد لكل حالة
        const auditRef = doc(collection(db, "admin_audit"));
        const delayMin = Math.max(1, Math.floor(((currentCase()?.endMs || Date.now()) - n.triggerAtMs) / 60000));

        await runTransaction(db, async tx => {
            const wS = await tx.get(wRef);
            const dS = await tx.get(dRef);
            if (wS.exists()) throw new Error("ALREADY_WARNED");
            if (!dS.exists()) throw new Error("DRIVER_NOT_FOUND");
            const drv = dS.data();

            tx.set(wRef, {
                                type: "delay", reason,
                    orderId: n.orderId || null, orderNumber: n.orderNumber || null, requestId: n.requestId || null,    
                restaurantName: n.restaurantName || "",
                notificationId: n.id, delayMinutes: delayMin,
                issuedBy: admin.uid, issuedByName: admin.name, issuedByEmail: admin.email,
                createdAt: serverTimestamp(), acknowledged: false
            });
            tx.update(nRef, {
                warningIssued: true, warningId: wRef.id, warningReason: reason,
                warningBy: admin.uid, warningByName: admin.name, warningAt: serverTimestamp()
            });

            // نفس بنية النظام الحالية (adminStatus/adminNotes/warningTimestamp) دون تخفيف إيقاف أو حظر قائم
            const upd = { lastWarningAt: serverTimestamp(), warningsCount: increment(1), updatedAt: serverTimestamp() };
            const st = drv.adminStatus || "active";
            if (st === "active" || st === "warned") {
                upd.adminStatus = "warned";
                upd.adminNotes = reason;
                upd.warningTimestamp = serverTimestamp();
            }
            tx.update(dRef, upd);

            tx.set(auditRef, {
                adminName: admin.name, adminEmail: admin.email, adminUid: admin.uid,
                action: "driver_warning_delay", targetType: "driver", targetId: n.driverId,
                 details: { orderId: n.orderId || null, orderNumber: n.orderNumber || null, requestId: n.requestId || null, reason, notificationId: n.id },
                createdAt: serverTimestamp()
            });
        });

        window.closeModal("delayWarnModal");
        toast("تم إرسال الإنذار للسائق وتسجيله", "success");
    } catch (err) {
        console.error("issueWarning:", err);
        const msg = err.message === "ALREADY_WARNED" ? "سبق إصدار إنذار لهذه الحالة"
            : err.message === "NOT_ADMIN" ? "ليست لديك صلاحية المدير"
            : err.code === "permission-denied" ? "صلاحيات Firestore مرفوضة"
            : "تعذر إرسال الإنذار";
        toast(msg, "error");
    } finally {
        btn.disabled = false;
    }
}

/* ───────── التشغيل ───────── */
function teardown() {
    S.unsubs.forEach(u => { try { u(); } catch (_) {} }); S.unsubs = [];
    S.watchers.forEach(u => { try { u(); } catch (_) {} }); S.watchers.clear();
    if (S.tick) { clearInterval(S.tick); S.tick = null; }
    clearModalSubs();
    Object.assign(S, { uid: null, notifs: [], firstSnap: true });
    S.orders.clear();
}

bindPanel();
$("dwConfirmBtn")?.addEventListener("click", issueWarning);

onAuthStateChanged(auth, async user => {
    teardown();
    if (!user) return;
    try {
        const s = await getDoc(doc(db, "users", user.uid));
        if (!s.exists() || s.data().role !== "admin") return;
        S.uid = user.uid;
        startNotifications();
        if (CFG.clientEngineEnabled) startEngine();
    } catch (e) { console.warn("delay module init:", e.message); }
});