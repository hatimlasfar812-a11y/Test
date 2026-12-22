import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

// إعدادات مشروع Firebase
const firebaseConfig = {
  apiKey: "AIzaSyAIVM0mpmmPUlTipfa6H7dA0G1UUnuaelY",
  authDomain: "quickly-5856d.firebaseapp.com",
  projectId: "quickly-5856d",
  storageBucket: "quickly-5856d.firebasestorage.app",
  messagingSenderId: "589837703010",
  appId: "1:589837703010:web:99d18d82236eee45e9be3b"
};

// ✅ إنشاء تطبيق Firebase مستقل للإدارة باسم "blink-admin"
const adminApp = initializeApp(firebaseConfig, "blink-admin");

// قاعدة البيانات وجلسة الدخول الخاصة بالإدارة فقط
const db = getFirestore(adminApp);
const auth = getAuth(adminApp);

export { db, auth };