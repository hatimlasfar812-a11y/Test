
import { initializeApp, getApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";

import { getFirestore } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { getAuth } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

// نفس إعدادات مشروع Firebase
const firebaseConfig = {
  apiKey: "AIzaSyAIVM0mpmmPUlTipfa6H7dA0G1UUnuaelY",
  authDomain: "quickly-5856d.firebaseapp.com",
  projectId: "quickly-5856d",
  storageBucket: "quickly-5856d.firebasestorage.app",
  messagingSenderId: "589837703010",
  appId: "1:589837703010:web:99d18d82236eee45e9be3b"
};

// إنشاء تطبيق Firebase مستقل للشريك
const partnerApp = initializeApp(firebaseConfig, "blink-partner");

// قاعدة البيانات نفسها
const db = getFirestore(partnerApp);

// جلسة تسجيل دخول مستقلة للشريك
const auth = getAuth(partnerApp);

export { db, auth };
