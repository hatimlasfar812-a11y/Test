// اختبار تكاملي للـ Worker أمام Firestore وهمي في الذاكرة. التشغيل: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createMock } from "./mock-firestore.mjs";

// نحمّل الـ Worker كوحدة (نسخة مؤقتة لأن الملف الأصلي لا يصدّر دواله الداخلية)
const src = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
const tmp = new URL("./.worker.under-test.mjs", import.meta.url);
writeFileSync(tmp, src + "\nexport { distanceFee, withinWorkingHours, restaurantIsClosed, normalizeOrdering, haversineKm };\n");
const worker = await import(tmp.href);

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const env = {
  "FIREBASE-PROJECT-ID": "p",
  "FIREBASE-WEB-API-KEY": "k",
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
    project_id: "p", client_email: "sa@p.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  })
};

const mock = createMock();
globalThis.fetch = mock.fetch;
let clock = Date.now();
const realNow = Date.now;
Date.now = () => clock;                    // للقفز فوق مدة كاش الإعدادات (30 ثانية)
const tick = () => { clock += 60_000; };

const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
async function call(path, token, body, method = "POST") {
  const req = new Request("https://w.test" + path, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(body || {})
  });
  const res = await worker.default.fetch(req, env, ctx);
  await Promise.allSettled(pending.splice(0));
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const future = new Date(Date.now() + 86400_000).toISOString();
const T = { cust: "aaa.bbb.cust", cust2: "aaa.bbb.cust2", drv: "aaa.bbb.drv", drv2: "aaa.bbb.drv2", part: "aaa.bbb.part", part2: "aaa.bbb.part2" };

function seed() {
  mock.docs.clear(); mock.users.clear();
  const now = Date.now();
  mock.users.set(T.cust, { localId: "c1", email: "c@x", lastLoginAt: String(now) });
  mock.users.set(T.cust2, { localId: "c2", email: "c2@x", lastLoginAt: String(now - 3600_000) });
  mock.users.set(T.drv, { localId: "u-d1", email: "d@x" });
  mock.users.set(T.drv2, { localId: "u-d2", email: "d2@x" });
  mock.users.set(T.part, { localId: "u-p1", email: "p@x" });
  mock.users.set(T.part2, { localId: "u-p2", email: "p2@x" });
  mock.set("users/c1", { role: "customer", name: "Ali", phone: "+212600000001" });
  mock.set("users/c2", { role: "customer", name: "Sara", phone: "+212600000002" });
  mock.set("users/u-d1", { role: "driver", driverDocId: "d1", name: "Driver1" });
  mock.set("users/u-d2", { role: "driver", driverDocId: "d2", name: "Driver2" });
  mock.set("users/u-p1", { role: "partner", restaurantId: "r1", name: "Partner1" });
  mock.set("users/u-p2", { role: "partner", restaurantId: "r2", name: "Partner2" });
  mock.set("restaurants/r1", { name: "Resto1", isOpen: true, deliveryFee: 10, location: { lat: 34.6814, lng: -1.9086 }, phone: "0500" });
  mock.set("restaurants/r2", { name: "Resto2", isOpen: true, deliveryFee: 10, location: { lat: 34.6814, lng: -1.9086 } });
  mock.set("restaurants/r1/menu/p1", { name: "Burger", price: 30, available: true });
  mock.set("offers/o1", { restaurantId: "r1", title: "Promo", discountValue: 25, originalPrice: 40, active: true, endAt: future });
  mock.set("offers/o2", { restaurantId: "r2", title: "Other", discountValue: 10, active: true, endAt: future });
  mock.set("drivers/d1", { name: "Driver1", phone: "0611", status: "online", adminStatus: "active" });
  mock.set("drivers/d2", { name: "Driver2", phone: "0622", status: "online", adminStatus: "active" });
  tick(); tick();
}

const delivery = (lat, lng) => ({ address: "Rue 1", ...(lat !== undefined ? { latitude: lat, longitude: lng } : {}) });
const order = (over = {}) => ({ orderId: "ORD" + Math.random().toString(36).slice(2, 12).padEnd(10, "x"), restaurantId: "r1", items: [{ id: "p1", quantity: 1 }], delivery: delivery(34.69, -1.91), ...over });

// ---------- دوال نقية ----------
test("distanceFee: معادلة الرسوم والسقف", () => {
  const s = worker.normalizeOrdering({ feeMode: "distance", baseFee: 5, freeKm: 1, perKmFee: 2, maxFee: 12 });
  assert.equal(worker.distanceFee(0.5, s), 5);
  assert.equal(worker.distanceFee(3, s), 9);
  assert.equal(worker.distanceFee(50, s), 12);
});
test("withinWorkingHours: يدعم الإغلاق بعد منتصف الليل", () => {
  const wh = { workingHours: Object.fromEntries(["sun","mon","tue","wed","thu","fri","sat"].map((d) => [d, { closed: false, open: "18:00", close: "02:00" }])) };
  assert.equal(worker.withinWorkingHours(wh, new Date("2026-06-10T21:00:00Z")), true);   // 21:00-22:00 المغرب
  assert.equal(worker.withinWorkingHours(wh, new Date("2026-06-10T11:00:00Z")), false);
  assert.equal(worker.withinWorkingHours({}, new Date()), true);
});
test("restaurantIsClosed: الإيقاف والاشتراك", () => {
  assert.equal(worker.restaurantIsClosed({ status: "suspended" }), true);
  assert.equal(worker.restaurantIsClosed({ subscriptionStatus: "expired" }), true);
  assert.equal(worker.restaurantIsClosed({ subscriptionEndsAt: "2020-01-01T00:00:00Z" }), true);
  assert.equal(worker.restaurantIsClosed({ isOpen: true }), false);
});

// ---------- إنشاء الطلب ----------
test("إنشاء طلب عادي: الأسعار من الخادم + حدث إنشاء", async () => {
  seed();
  const body = order(); body.items[0].price = 1; body.deliveryFee = 0; body.total = 1; body.paymentStatus = "paid";
  const r = await call("/api/orders/create", T.cust, body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const o = mock.get("orders/" + body.orderId);
  assert.equal(o.subtotal, 30); assert.equal(o.deliveryFee, 10); assert.equal(o.paymentStatus, "pending"); assert.equal(o.status, "pending");
  const ev = mock.all(`orders/${body.orderId}/events/`);
  assert.equal(ev.length, 1); assert.equal(mock.get(ev[0]).type, "order_created");
});
test("منع التكرار: نفس orderId مرتين", async () => {
  seed(); const b = order();
  assert.equal((await call("/api/orders/create", T.cust, b)).status, 201);
  const again = await call("/api/orders/create", T.cust, b);
  assert.equal(again.status, 200); assert.equal(again.body.duplicate, true);
  assert.equal(mock.all(`orders/${b.orderId}/events/`).length, 1);
});
test("مطعم موقوف / اشتراك منتهٍ → RESTAURANT_CLOSED", async () => {
  seed(); mock.set("restaurants/r1", { name: "R", isOpen: true, status: "suspended", deliveryFee: 10 });
  assert.equal((await call("/api/orders/create", T.cust, order())).body.code, "RESTAURANT_CLOSED");
  mock.set("restaurants/r1", { name: "R", isOpen: true, subscriptionEndsAt: "2020-01-01T00:00:00Z", deliveryFee: 10 });
  assert.equal((await call("/api/orders/create", T.cust, order())).body.code, "RESTAURANT_CLOSED");
});
test("الحد الأدنى يضبطه الأدمن من settings/ordering", async () => {
  seed(); mock.set("settings/ordering", { minOrder: 50 }); tick();
  const low = await call("/api/orders/create", T.cust, order());
  assert.equal(low.status, 409); assert.equal(low.body.code, "MIN_ORDER_NOT_MET");
  const ok = await call("/api/orders/create", T.cust, order({ items: [{ id: "p1", quantity: 2 }] }));
  assert.equal(ok.status, 201);
});
test("الرسوم حسب المسافة + أقصى مسافة + موقع مطلوب", async () => {
  seed(); mock.set("settings/ordering", { feeMode: "distance", baseFee: 5, freeKm: 1, perKmFee: 2, maxFee: 40, maxDistanceKm: 5 }); tick();
  const near = order({ delivery: delivery(34.70, -1.9086) });           // ≈2.1 كم
  const rn = await call("/api/orders/create", T.cust, near);
  assert.equal(rn.status, 201, JSON.stringify(rn.body));
  const km = mock.get("orders/" + near.orderId).pricing.distanceKm;
  assert.ok(km > 1.5 && km < 2.6, "km=" + km);
  assert.equal(mock.get("orders/" + near.orderId).deliveryFee, Math.round((5 + (km - 1) * 2) * 100) / 100);
  const far = await call("/api/orders/create", T.cust, order({ delivery: delivery(34.78, -1.9086) })); // ≈10.8 كم
  assert.equal(far.body.code, "OUT_OF_DELIVERY_RANGE");
  const noLoc = await call("/api/orders/create", T.cust, order({ delivery: delivery() }));
  assert.equal(noLoc.body.code, "LOCATION_REQUIRED");
});
test("العروض: تُسعَّر من offers وتُرفض من مطعم آخر", async () => {
  seed();
  const ok = order({ items: [{ id: "offer_o1", quantity: 1 }] });
  assert.equal((await call("/api/orders/create", T.cust, ok)).status, 201);
  assert.equal(mock.get("orders/" + ok.orderId).subtotal, 25);
  const bad = await call("/api/orders/create", T.cust, order({ items: [{ id: "offer_o2", quantity: 1 }] }));
  assert.equal(bad.body.code, "OFFER_RESTAURANT_MISMATCH");
});

// ---------- الشريك ----------
async function makeOrder() { const b = order(); await call("/api/orders/create", T.cust, b); return b.orderId; }

test("الشريك: قبول/رفض عبر الخادم مع سجل، ومنع شريك مطعم آخر", async () => {
  seed(); const id = await makeOrder();
  assert.equal((await call("/api/orders/partner-confirm", T.part2, { orderId: id, action: "accept", preparationTime: 15 })).status, 403);
  const r = await call("/api/orders/partner-confirm", T.part, { orderId: id, action: "accept", preparationTime: 15 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const o = mock.get("orders/" + id); assert.equal(o.status, "confirmed"); assert.equal(o.confirmedByUid, "u-p1");
  assert.equal((await call("/api/orders/partner-confirm", T.part, { orderId: id, action: "reject" })).body.code, "ALREADY_HANDLED");
  const types = mock.all(`orders/${id}/events/`).map((k) => mock.get(k).type);
  assert.deepEqual(types.sort(), ["order_created", "partner_accepted"]);
});
test("الشريك الموقوف لا يقبل لكنه يرفض", async () => {
  seed(); const id = await makeOrder(); const id2 = await makeOrder();
  mock.set("restaurants/r1", { name: "R", isOpen: true, status: "suspended", deliveryFee: 10 });
  assert.equal((await call("/api/orders/partner-confirm", T.part, { orderId: id, action: "accept", preparationTime: 10 })).body.code, "RESTAURANT_SUSPENDED");
  assert.equal((await call("/api/orders/partner-confirm", T.part, { orderId: id2, action: "reject", reason: "closed" })).status, 200);
  assert.equal(mock.get("orders/" + id2).status, "cancelled");
});

// ---------- السائق ----------
function offerTo(id, driver = "d1") {
  const o = mock.get("orders/" + id);
  mock.set("orders/" + id, { ...o, status: "searching_driver", confirmationStatus: "confirmed", offeredTo: driver, offerExpiresAt: new Date(Date.now() + 60_000).toISOString() });
}
test("السائق: قبول واحد فقط، وانتقالات صارمة، وسجل أحداث", async () => {
  seed(); const id = await makeOrder(); offerTo(id, "d1");
  assert.equal((await call("/api/driver/accept-order", T.drv2, { orderId: id })).body.code, "NOT_OFFERED_TO_YOU");
  assert.equal((await call("/api/driver/accept-order", T.drv, { orderId: id })).status, 200);
  assert.equal(mock.get("drivers/d1").currentOrderId, id);
  assert.equal((await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "delivered" })).body.code, "INVALID_TRANSITION");
  assert.equal((await call("/api/orders/update-status", T.drv2, { orderId: id, newStatus: "picked_up" })).status, 403);
  assert.equal((await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "picked_up" })).status, 200);
  assert.equal((await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "delivered" })).status, 200);
  assert.equal(mock.get("orders/" + id).status, "delivered"); assert.equal(mock.get("drivers/d1").currentOrderId, null);
  const types = mock.all(`orders/${id}/events/`).map((k) => mock.get(k).type);
  assert.ok(types.includes("driver_accepted") && types.filter((t) => t === "status_change").length === 2, types.join());
});
test("أرباح السائق تُسجَّل مرة واحدة من الخادم عند التسليم", async () => {
  seed(); const id = await makeOrder(); offerTo(id, "d1");
  await call("/api/driver/accept-order", T.drv, { orderId: id });
  await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "picked_up" });
  assert.equal((await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "delivered" })).status, 200);
  const e = mock.get("driver_earnings/" + id);
  assert.equal(e.amount, 10); assert.equal(e.status, "pending"); assert.equal(e.driverId, "d1");
  assert.equal(mock.get("orders/" + id).earningRecorded, true);
  assert.equal(mock.get("drivers/d1").totalEarnings, 10); assert.equal(mock.get("drivers/d1").completedOrdersCount, 1);
  // محاولة تسليم ثانية لا تضاعف الأرباح
  const again = await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "delivered" });
  assert.notEqual(again.status, 200);
  assert.equal(mock.get("drivers/d1").totalEarnings, 10);
});
test("سائق محظور لا يقبل، وموقوف مؤقتاً يُنهي طلبه الجاري فقط", async () => {
  seed(); const id = await makeOrder(); offerTo(id, "d1");
  assert.equal((await call("/api/driver/accept-order", T.drv, { orderId: id })).status, 200);
  mock.set("drivers/d1", { ...mock.get("drivers/d1"), adminStatus: "suspended_temp", suspendedUntil: new Date(Date.now() + 3600_000).toISOString() });
  assert.equal((await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "picked_up" })).status, 200);
  mock.set("drivers/d1", { ...mock.get("drivers/d1"), adminStatus: "banned" });
  assert.equal((await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "delivered" })).body.code, "DRIVER_SUSPENDED");
  const id2 = await makeOrder(); offerTo(id2, "d2");
  mock.set("drivers/d2", { ...mock.get("drivers/d2"), adminStatus: "suspended_temp", suspendedUntil: new Date(Date.now() + 3600_000).toISOString() });
  assert.equal((await call("/api/driver/accept-order", T.drv2, { orderId: id2 })).body.code, "DRIVER_SUSPENDED");
});
test("سجل السائق لا يحتوي هاتف الزبون ولا عنوانه", async () => {
  seed(); const id = await makeOrder(); offerTo(id, "d1");
  await call("/api/driver/accept-order", T.drv, { orderId: id });
  await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "picked_up" });
  await call("/api/orders/update-status", T.drv, { orderId: id, newStatus: "delivered" });
  const r = await call("/api/driver/history", T.drv, {});
  assert.equal(r.status, 200); assert.equal(r.body.orders.length, 1);
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes("+2126") && !text.includes("Rue 1"), text);
});

// ---------- حذف الحساب ----------
test("حذف الحساب: رفض مع طلب جارٍ، ثم إخفاء الهوية مع الاحتفاظ بالمبالغ", async () => {
  seed(); mock.set("users/c1/addresses/a1", { address: "Rue 1" }); mock.set("users/c1/fcm_tokens/t1", { token: "x" });
  const id = await makeOrder();
  assert.equal((await call("/api/user/delete", T.cust, { confirm: "DELETE" })).body.code, "ACTIVE_ORDER_EXISTS");
  mock.set("orders/" + id, { ...mock.get("orders/" + id), status: "delivered" });
  assert.equal((await call("/api/user/delete", T.cust, {})).body.code, "CONFIRM_REQUIRED");
  const r = await call("/api/user/delete", T.cust, { confirm: "DELETE" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const o = mock.get("orders/" + id);
  assert.equal(o.customerPhone, ""); assert.equal(o.address, ""); assert.equal(o.customerName, "Deleted user");
  assert.ok(String(o.uid).startsWith("deleted:")); assert.equal(o.subtotal, 30);
  assert.equal(mock.get("users/c1"), null); assert.equal(mock.get("users/c1/addresses/a1"), null); assert.equal(mock.get("users/c1/fcm_tokens/t1"), null);
  assert.equal(mock.users.has(T.cust), false);
});
test("حذف الحساب يتطلب تسجيل دخول حديثاً", async () => {
  seed();
  const r = await call("/api/user/delete", T.cust2, { confirm: "DELETE" });
  assert.equal(r.status, 401); assert.equal(r.body.code, "REAUTH_REQUIRED");
  assert.notEqual(mock.get("users/c2"), null);
});

test.after(() => { Date.now = realNow; });
