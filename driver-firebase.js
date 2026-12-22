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

// ✅ إنشاء تطبيق Firebase مستقل للسائق باسم "blink-driver"
const driverApp = initializeApp(firebaseConfig, "blink-driver");

// قاعدة البيانات وجلسة الدخول الخاصة بالسائق فقط
const db = getFirestore(driverApp);
const auth = getAuth(driverApp);

export { db, auth };