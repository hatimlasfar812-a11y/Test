/* ============================================================
   Blink — Firebase Messaging Service Worker (v2)
   الموقع: جذر مجلد المشروع (بجانب driver.html / partner.html / ...)
   ============================================================ */

importScripts('https://www.gstatic.com/firebasejs/12.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.0.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyAIVM0mpmmPUlTipfa6H7dA0G1UUnuaelY",
  authDomain: "quickly-5856d.firebaseapp.com",
  projectId: "quickly-5856d",
  storageBucket: "quickly-5856d.firebasestorage.app",
  messagingSenderId: "589837703010",
  appId: "1:589837703010:web:99d18d82236eee45e9be3b"
});

const messaging = firebase.messaging();

/* ---- قراءة uid المستخدم الحالي من Cache API (مشترك بين كل التطبيقات) ---- */
async function getCurrentUid() {
  try {
    const cache = await caches.open('blink-auth-state');
    const resp = await cache.match('/__current_uid');
    if (!resp) return null;
    const uid = (await resp.text()).trim();
    return uid || null;
  } catch (_) {
    return null;
  }
}

/* ---- منع تكرار الإشعارات داخل نفس دورة حياة الـ SW ---- */
const shownIds = new Set();
function seen(id) {
  if (!id) return false;
  if (shownIds.has(id)) return true;
  shownIds.add(id);
  if (shownIds.size > 100) shownIds.delete(shownIds.values().next().value);
  return false;
}

/* ---- استقبال الإشعارات في الخلفية ---- */
messaging.onBackgroundMessage(async (payload) => {
  const n = payload.notification || {};
  const d = payload.data || {};

  // ✅ فلترة أمنية: إذا كان الإشعار يحمل targetUid، نتحقق أن المستخدم الحالي هو المستهدف
  const targetUid = d.targetUid || '';
  if (targetUid) {
    const currentUid = await getCurrentUid();
    if (!currentUid || currentUid !== targetUid) {
      return; // إسقاط صامت — ليس إشعار هذا المستخدم
    }
  }

  // منع التكرار
  const msgId = d.messageId || payload.messageId || '';
  if (seen(msgId)) return;

  const title = n.title || d.title || 'Blink';
  const body = n.body || d.body || '';

  const options = {
    body,
    tag: d.tag || msgId || 'blink-' + Date.now(),
    data: {
      deepLink: d.deepLink || '/',
      orderId: d.orderId || '',
      role: d.role || '',
      eventType: d.eventType || '',
      messageId: msgId
    },
    requireInteraction: d.requireInteraction === 'true' || d.requireInteraction === true,
    renotify: false
  };

  if (d.icon) options.icon = d.icon;
  if (d.badge) options.badge = d.badge;

  return self.registration.showNotification(title, options);
});

/* ---- عند الضغط على الإشعار: افتح الصفحة الصحيحة ---- */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  let targetUrl = data.deepLink || '/';

  try {
    targetUrl = new URL(targetUrl, self.registration.scope).href;
  } catch (_) {
    targetUrl = self.registration.scope;
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url === targetUrl && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(clients.claim()));