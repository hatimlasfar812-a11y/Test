/* =====================================================
   BLINK - pricing.js
   يعرض للزبون رسم التوصيل الحقيقي للمطعم (نفس منطق الـ Worker)
   حتى لا يختلف المجموع المعروض عن المجموع المحسوب في الخادم.
   ملاحظة: القيمة هنا للعرض فقط؛ الخادم هو الذي يحسب السعر النهائي.
===================================================== */
import { db } from "./firebase.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { fetchShared } from "./data-cache.js";
import { getVendors, setDeliveryFeeOverride, DEFAULT_DELIVERY_FEE } from "./cart.js";

const MAX_FEE = 100; // نفس سقف الـ Worker

function toNum(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(typeof v === "string" ? v.replace(",", ".") : v);
  return Number.isFinite(n) ? n : null;
}

// نفس منطق restaurantDeliveryFee في worker.js (وضع "restaurant")
export function restaurantDeliveryFee(restaurant) {
  if (!restaurant) return DEFAULT_DELIVERY_FEE;
  if (restaurant.freeDelivery === true) return 0;
  const raw = restaurant.deliveryFee;
  if (typeof raw === "string" && raw.trim().toLowerCase() === "free") return 0;
  const n = toNum(raw);
  if (n !== null && n >= 0 && n <= MAX_FEE) return Math.round(n * 100) / 100;
  return DEFAULT_DELIVERY_FEE;
}

/** يجلب مطعم السلة ويضبط رسم التوصيل المعروض. يعيد الرسم أو null عند الفشل. */
export async function syncDeliveryFee() {
  const vendors = getVendors();
  if (vendors.length !== 1 || !vendors[0].id) return null;
  const id = vendors[0].id;
  try {
    const data = await fetchShared("restaurant:" + id, async () => {
      const snap = await getDoc(doc(db, "restaurants", id));
      return snap.exists() ? snap.data() : null;
    });
    if (!data) return null;
    let fee = restaurantDeliveryFee(data);
    // قواعد الأدمن (settings/ordering): رسوم حسب المسافة (للعرض فقط، والخادم يحسب النهائي)
    try {
      const rules = await fetchShared("settings:ordering", async () => {
        const snap = await getDoc(doc(db, "settings", "ordering"));
        return snap.exists() ? snap.data() : {};
      });
      const loc = data.location || data.coordinates || {};
      const rLat = toNum(loc.latitude ?? loc.lat), rLng = toNum(loc.longitude ?? loc.lng ?? loc.lon);
      const uLat = toNum(localStorage.getItem("latitude")), uLng = toNum(localStorage.getItem("longitude"));
      if (rules && rules.feeMode === "distance" && data.freeDelivery !== true &&
          rLat !== null && rLng !== null && uLat !== null && uLng !== null) {
        const R = 6371, rad = (x) => (x * Math.PI) / 180;
        const h = Math.sin(rad(uLat - rLat) / 2) ** 2 + Math.cos(rad(rLat)) * Math.cos(rad(uLat)) * Math.sin(rad(uLng - rLng) / 2) ** 2;
        const km = Math.round(2 * R * Math.asin(Math.sqrt(h)) * 100) / 100;
        const base = toNum(rules.baseFee) ?? 0, freeKm = toNum(rules.freeKm) ?? 0;
        const perKm = toNum(rules.perKmFee) ?? 0, maxFee = toNum(rules.maxFee) ?? MAX_FEE;
        fee = Math.round(Math.min(maxFee, base + Math.max(0, km - freeKm) * perKm) * 100) / 100;
      }
    } catch (e) { /* نبقى على رسم المطعم */ }
    setDeliveryFeeOverride(fee);
    return fee;
  } catch (err) {
    console.warn("Delivery fee sync failed:", err);
    return null;
  }
}
