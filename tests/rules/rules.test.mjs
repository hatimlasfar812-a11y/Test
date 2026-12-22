// اختبارات قواعد Firestore. تتطلب المحاكي: npm run test:rules
// (لم تُنفَّذ في بيئة التطوير لعدم توفر الشبكة. شغّلها قبل نشر القواعد.)
import test from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-blink",
  firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") }
});

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const set = (p, d) => setDoc(doc(db, p), d);
    await set("users/admin", { role: "admin" });
    await set("users/cust", { role: "customer" });
    await set("users/other", { role: "customer" });
    await set("users/drvU", { role: "driver", driverDocId: "d1" });
    await set("users/partU", { role: "partner", restaurantId: "r1" });
    await set("drivers/d1", { adminStatus: "active", status: "online" });
    await set("drivers/d1/private/docs", { cinImage: "x" });
    await set("orders/done", { uid: "cust", userId: "cust", restaurantId: "r1", driverId: "d1", status: "delivered", confirmationStatus: "confirmed" });
    await set("orders/active", { uid: "cust", userId: "cust", restaurantId: "r1", driverId: "d1", status: "assigned", confirmationStatus: "confirmed" });
    await set("orders/offer", { uid: "cust", restaurantId: "r1", status: "searching_driver", offeredTo: "d1", confirmationStatus: "confirmed", offerExpiresAt: new Date(Date.now() + 60000) });
    await set("driver_earnings/done", { driverId: "d1", amount: 10 });
  });
}
const as = (uid) => env.authenticatedContext(uid).firestore();

test.beforeEach(seed);
test.after(() => env.cleanup());

test("الزبون يقرأ طلبه ولا يقرأ طلب غيره ولا ينشئ طلباً", async () => {
  await assertSucceeds(getDoc(doc(as("cust"), "orders/done")));
  await assertFails(getDoc(doc(as("other"), "orders/done")));
  await assertFails(setDoc(doc(as("cust"), "orders/new"), { uid: "cust", total: 1 }));
});
test("السائق: الطلب النشط والعرض فقط، لا المنتهي", async () => {
  await assertSucceeds(getDoc(doc(as("drvU"), "orders/active")));
  await assertSucceeds(getDoc(doc(as("drvU"), "orders/offer")));
  await assertFails(getDoc(doc(as("drvU"), "orders/done")));
  await assertSucceeds(getDocs(query(collection(as("drvU"), "orders"), where("driverId", "==", "d1"), where("status", "in", ["assigned", "picked_up", "on_the_way"]))));
  await assertSucceeds(getDocs(query(collection(as("drvU"), "orders"), where("offeredTo", "==", "d1"), where("status", "==", "searching_driver"))));
});
test("السائق لا يقبل ولا يغيّر الحالة مباشرة", async () => {
  await assertFails(updateDoc(doc(as("drvU"), "orders/offer"), { status: "assigned", driverId: "d1", offeredTo: null }));
  await assertFails(updateDoc(doc(as("drvU"), "orders/active"), { status: "picked_up" }));
});
test("الشريك لا يعيد فتح طلب منتهٍ ولا يقبل مباشرة", async () => {
  await assertFails(updateDoc(doc(as("partU"), "orders/done"), { status: "ready" }));
  await assertFails(updateDoc(doc(as("partU"), "orders/done"), { status: "searching_driver", offeredTo: "d1" }));
  await assertFails(updateDoc(doc(as("partU"), "orders/active"), { status: "searching_driver", offeredTo: "d1" }));
});
test("وثائق الهوية والأرباح وسجل الأحداث", async () => {
  await assertFails(getDoc(doc(as("partU"), "drivers/d1/private/docs")));
  await assertSucceeds(getDoc(doc(as("admin"), "drivers/d1/private/docs")));
  await assertSucceeds(getDoc(doc(as("admin"), "driver_earnings/done")));
  await assertSucceeds(getDoc(doc(as("drvU"), "driver_earnings/done")));
  await assertFails(updateDoc(doc(as("drvU"), "driver_earnings/done"), { amount: 999 }));
  await assertFails(setDoc(doc(as("admin"), "orders/done/events/x"), { type: "fake" }));
});
