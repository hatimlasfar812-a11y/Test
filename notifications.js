import {
  getMessaging, getToken, onMessage, isSupported
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-messaging.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

const VAPID_KEY = "BINV_6c6Id37w0QqG3HNaXo-YKnjnSXId1M9_L3xEExd9rxKZfTntaHTNvhjHBRHVKeyjWBx9i_mK4Toyel5vpU";
const DEVICE_ID_KEY = "blink_device_id";
const CACHE_NAME = "blink-auth-state";
const CACHE_KEY = "/__current_uid";

function getDeviceId() {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) || "test_device_id_123456789";
    try { localStorage.setItem(DEVICE_ID_KEY, id); } catch (_) {}
  }
  return id;
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}

async function storeUid(uid) {
  try {
    const cache = await caches.open(CACHE_NAME);
    if (uid) await cache.put(CACHE_KEY, new Response(uid));
    else await cache.delete(CACHE_KEY);
  } catch (e) {}
}

let nativeListenerAdded = false;

/* داخل تطبيق Capacitor: إشعارات أصلية عبر @capacitor-firebase/messaging (تعطي FCM token على Android وiOS) */
async function initNativePush({ db, auth, appType, autoPrompt }) {
  const FM = window.Capacitor?.Plugins?.FirebaseMessaging;
  if (!FM) return { error: "native_plugin_missing" };
  const uid = auth.currentUser?.uid;
  if (!uid) return { error: "no_user" };
  await storeUid(uid);

  let perm = await FM.checkPermissions();
  if ((perm.receive === "prompt" || perm.receive === "prompt-with-rationale") && autoPrompt) {
    perm = await FM.requestPermissions();
  }
  if (perm.receive !== "granted") return { error: "permission_denied" };

  const { token } = await FM.getToken();
  if (!token) return { error: "no_token" };

  const tokenHash = (await sha256Hex(token)).substring(0, 32);
  await setDoc(doc(db, "users", uid, "fcm_tokens", tokenHash), {
    token, platform: window.Capacitor.getPlatform(), appType, deviceId: getDeviceId(),
    userAgent: navigator.userAgent.substring(0, 200),
    status: "active", createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(), lastSeenAt: serverTimestamp()
  }, { merge: true });

  if (!nativeListenerAdded) {
    nativeListenerAdded = true;
    FM.addListener("notificationReceived", (ev) => {
      const n = ev.notification || {};
      window.dispatchEvent(new CustomEvent("blink:fcm-message", { detail: { title: n.title || "إشعار", body: n.body || "", data: n.data || {} } }));
    });
    FM.addListener("notificationActionPerformed", (ev) => {
      const d = ev.notification?.data || {};
      if (d.orderId) location.href = "track-order.html?id=" + encodeURIComponent(d.orderId);
    });
  }
  return { token };
}

export async function initFCM({ db, auth, appType, autoPrompt = true }) {
  try {
    if (window.Capacitor?.isNativePlatform?.()) return await initNativePush({ db, auth, appType, autoPrompt });
    if (!(await isSupported())) return { error: "not_supported" };

    const uid = auth.currentUser?.uid;
    if (!uid) return { error: "no_user" };
    await storeUid(uid);

    let permission = Notification.permission;
    if (permission === "default" && autoPrompt) {
      permission = await Notification.requestPermission();
    }
    if (permission !== "granted") return { error: "permission_denied" };

    let registration = null;
    if ("serviceWorker" in navigator) {
      try {
        const swUrl = new URL('firebase-messaging-sw.js', window.location.href).href;
        registration = await navigator.serviceWorker.register(swUrl, { scope: './' });
        await navigator.serviceWorker.ready;
      } catch (e) {
        return { error: "sw_failed" };
      }
    }

    const messaging = getMessaging(auth.app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      ...(registration ? { serviceWorkerRegistration: registration } : {})
    });

    if (!token) return { error: "no_token" };

    const tokenHash = (await sha256Hex(token)).substring(0, 32);
    const deviceId = getDeviceId();
    const tokenRef = doc(db, "users", uid, "fcm_tokens", tokenHash);

    await setDoc(tokenRef, {
      token, platform: "web", appType, deviceId,
      userAgent: navigator.userAgent.substring(0, 200),
      status: "active", createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(), lastSeenAt: serverTimestamp()
    }, { merge: true });

    onMessage(messaging, (payload) => {
      const d = payload.data || {};
      window.dispatchEvent(new CustomEvent("blink:fcm-message", { detail: { title: payload.notification?.title || "إشعار", body: payload.notification?.body || "", data: d } }));
    });

    return { token };
  } catch (err) {
    return { error: err.message };
  }
}

export async function clearFCMAuth() {
  await storeUid(null);
}