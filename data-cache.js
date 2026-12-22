/* =====================================================
   BLINK - data-cache.js
   تخزين مؤقت (Cache) للبيانات العامة فقط: الفئات، العروض، قوائم المطاعم.

   القواعد:
   - لا يُخزَّن هنا أي شيء خاص بالمستخدم (طلبات، حساب، عناوين، دفع).
   - البيانات تُحفظ في الذاكرة + sessionStorage (تُمسح بإغلاق التبويب).
   - البيانات الأقدم من maxAge لا تُعرض أبداً.
   - البيانات الأقدم من ttl تُعرض فوراً ثم تُحدَّث في الخلفية (stale-while-revalidate).
   - الأسعار وتوفر المنتجات وحالة الطلب لا تمر من هنا إطلاقاً.
===================================================== */

const PREFIX = "blink:cache:v1:";
const mem = new Map();        // key -> { t, raw, data }
const inflight = new Map();   // key -> Promise (يمنع الطلبات المتزامنة المكررة)

/* ---------- تحويل قيم Firestore الخاصة إلى JSON وإرجاعها ---------- */

function isTimestamp(v) {
  return v && typeof v === "object" && typeof v.toMillis === "function" && typeof v.toDate === "function";
}
function isGeoPoint(v) {
  return v && typeof v === "object" && typeof v.latitude === "number" && typeof v.longitude === "number" && typeof v.isEqual === "function";
}
function isDocRef(v) {
  return v && typeof v === "object" && typeof v.path === "string" && v.firestore;
}

function encode(v, depth = 0) {
  if (v === null || typeof v !== "object") return v;
  if (depth > 12) return null;
  if (isTimestamp(v)) return { __ts: v.toMillis() };
  if (isGeoPoint(v)) return { latitude: v.latitude, longitude: v.longitude };
  if (isDocRef(v)) return { __ref: v.path };
  if (Array.isArray(v)) return v.map(x => encode(x, depth + 1));
  const out = {};
  for (const k of Object.keys(v)) {
    const x = v[k];
    if (typeof x === "function") continue;
    out[k] = encode(x, depth + 1);
  }
  return out;
}

function makeTimestamp(ms) {
  return {
    seconds: Math.floor(ms / 1000),
    nanoseconds: (ms % 1000) * 1e6,
    toMillis: () => ms,
    toDate: () => new Date(ms)
  };
}

function decode(v) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(decode);
  if (typeof v.__ts === "number") return makeTimestamp(v.__ts);
  const out = {};
  for (const k of Object.keys(v)) out[k] = decode(v[k]);
  return out;
}

/* ---------- القراءة والكتابة ---------- */

function readStorage(key) {
  try {
    const s = sessionStorage.getItem(PREFIX + key);
    if (!s) return null;
    const obj = JSON.parse(s);
    if (!obj || typeof obj.t !== "number" || typeof obj.raw !== "string") return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function writeStorage(key, entry) {
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify({ t: entry.t, raw: entry.raw }));
  } catch (e) {
    // الذاكرة ممتلئة أو التخزين غير متاح: نكتفي بالذاكرة العادية
    try { sessionStorage.removeItem(PREFIX + key); } catch (_) { /* ignore */ }
  }
}

function load(key) {
  let e = mem.get(key);
  if (e) return e;
  const s = readStorage(key);
  if (!s) return null;
  try {
    e = { t: s.t, raw: s.raw, data: decode(JSON.parse(s.raw)) };
  } catch (err) {
    return null;
  }
  mem.set(key, e);
  return e;
}

/**
 * يقرأ نسخة محفوظة إن كانت صالحة (أحدث من maxAge).
 * يعيد null إن لم توجد نسخة أو كانت قديمة جداً.
 * stale = true تعني أنها أقدم من ttl ويجب تحديثها.
 */
export function peek(key, { ttl = 60000, maxAge = 600000 } = {}) {
  const e = load(key);
  if (!e) return null;
  const age = Date.now() - e.t;
  if (age < 0 || age > maxAge) {
    mem.delete(key);
    try { sessionStorage.removeItem(PREFIX + key); } catch (_) { /* ignore */ }
    return null;
  }
  return { data: e.data, age, stale: age > ttl, raw: e.raw };
}

/**
 * يجلب بيانات جديدة من المصدر ويحفظها. الطلبات المتزامنة لنفس المفتاح تتشارك طلباً واحداً.
 * عند الفشل يرمي الخطأ (لا نخفيه).
 */
export function fetchAndCache(key, fetcher) {
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const fresh = await fetcher();
    const raw = JSON.stringify(encode(fresh));
    const entry = { t: Date.now(), raw, data: fresh };
    mem.set(key, entry);
    writeStorage(key, entry);
    return { data: fresh, raw };
  })();
  inflight.set(key, p);
  const clear = () => { inflight.delete(key); };
  p.then(clear, clear);
  return p;
}

/**
 * عرض فوري من الكاش ثم تحديث في الخلفية عند الحاجة.
 * onData(data, { cached }) تُستدعى:
 *   - مرة بالنسخة المحفوظة (إن وُجدت وصالحة)
 *   - ومرة بالنسخة الجديدة فقط إذا اختلفت فعلاً عن المحفوظة
 * onError(err) تُستدعى فقط إذا فشل الجلب ولم تكن هناك أي نسخة صالحة معروضة.
 */
export async function swr(key, fetcher, { ttl = 60000, maxAge = 600000, onData, onError } = {}) {
  const cached = peek(key, { ttl, maxAge });

  const refresh = async () => {
    try {
      const res = await fetchAndCache(key, fetcher);
      if (!cached || cached.raw !== res.raw) onData && onData(res.data, { cached: false });
    } catch (err) {
      if (cached) console.warn("Background refresh failed:", key, err);
      else onError && onError(err);
    }
  };

  if (cached) {
    onData && onData(cached.data, { cached: true });
    // النسخة المحفوظة ظهرت فوراً: التحديث يجري في الخلفية دون أن ننتظره
    if (cached.stale) refresh();
    return;
  }
  await refresh();
}

/**
 * قراءة واحدة مشتركة بين عدة سكربتات في نفس الصفحة (مثلاً restaurant.js و menu.js).
 * إن وُجدت نسخة أحدث من maxAgeMs نعيدها، وإلا نجلب نسخة جديدة (بطلب واحد حتى لو تزامن النداءان).
 */
export async function fetchShared(key, fetcher, maxAgeMs = 10000) {
  const hit = peek(key, { ttl: maxAgeMs, maxAge: maxAgeMs });
  if (hit && !hit.stale) return hit.data;
  const res = await fetchAndCache(key, fetcher);
  return res.data;
}

export function invalidate(key) {
  mem.delete(key);
  try { sessionStorage.removeItem(PREFIX + key); } catch (_) { /* ignore */ }
}

export function clearAll() {
  mem.clear();
  try {
    Object.keys(sessionStorage)
      .filter(k => k.startsWith(PREFIX))
      .forEach(k => sessionStorage.removeItem(k));
  } catch (_) { /* ignore */ }
}

/* مدد الصلاحية الموصى بها (بالمللي ثانية) */
export const TTL = {
  restaurants: 60 * 1000,        // حالة مفتوح/مغلق تتغير: دقيقة واحدة
  offers: 2 * 60 * 1000,
  categories: 10 * 60 * 1000,
  banners: 5 * 60 * 1000
};
export const MAX_AGE = 15 * 60 * 1000; // أقدم من هذا لا يُعرض إطلاقاً
