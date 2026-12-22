# Blink Customer — بناء تطبيق Android / iOS (Capacitor 7)

> لم يُنفَّذ أي بناء أصلي في بيئة التطوير هذه (لا يوجد Android SDK ولا Xcode). الملفات مجهّزة وتحتاج منك تشغيل الخطوات أدناه.

## المتطلبات
- Node 20+، Android Studio (JDK 17+)، وعلى macOS: Xcode 15+ و CocoaPods.
- حساب Apple Developer (99$/سنة) وحساب Google Play (25$ مرة واحدة).

## الخطوات
```bash
npm install
npm run build:www          # ينسخ ملفات الزبون فقط إلى www/
npx cap add android        # مرة واحدة
npx cap add ios            # مرة واحدة (macOS)
npm run assets             # يولّد الأيقونات وشاشة البداية من resources/
npm run sync
npm run android            # يفتح Android Studio
npm run ios                # يفتح Xcode
```

## ملفات Firebase الأصلية (إلزامية للإشعارات)
من Firebase Console ← Project settings ← Add app:
1. Android: package `ma.blink.customer` → ضع `google-services.json` في `android/app/`.
2. iOS: bundle id `ma.blink.customer` → ضع `GoogleService-Info.plist` في `ios/App/App/`.
3. iOS فقط: ارفع مفتاح APNs (.p8) في Firebase ← Cloud Messaging، وفعّل Push Notifications و Background Modes ← Remote notifications في Xcode.
4. اتبع تعليمات `@capacitor-firebase/messaging` لإضافة plugin الـ Gradle (`com.google.gms.google-services`).

## الصلاحيات (أضفها فقط)
- Android (`AndroidManifest.xml`): `INTERNET`، `ACCESS_COARSE_LOCATION`، `ACCESS_FINE_LOCATION`، `POST_NOTIFICATIONS`.
- iOS (`Info.plist`): `NSLocationWhenInUseUsageDescription` = "نستخدم موقعك لتحديد عنوان التوصيل وإظهار المطاعم القريبة".

## ⚠️ عوائق معروفة قبل النشر (لم تُحل في الكود)
1. **تسجيل الدخول**: `login.js` يستعمل `signInWithPopup` (Google) و `RecaptchaVerifier` (الهاتف). كلاهما لا يعمل داخل WebView الأصلي. الحل: استعمال `@capacitor-firebase/authentication` (مضافة في package.json لكن **غير موصولة** بـ login.js). متجر Apple يشترط أيضاً "Sign in with Apple" إن وُجد تسجيل Google.
2. **أرقام واتساب وهمية** في `profile.html` و `order-details.html` (212000000000) و `carrefour.html` (212600000000). استبدلها برقم الدعم الحقيقي.
3. **الشعار** (`Blink.png`, `Blink1.png`, `blink-logo.webp`) أخضر ليموني ولم يُغيَّر (أصل علامة تجارية). أيقونة التطبيق في `resources/` مولّدة آلياً منه على خلفية #FFF5E6، فاستبدلها بأيقونة نهائية 1024×1024.
4. **سياسة الخصوصية** (`privacy.html`) يجب أن تُنشر على رابط عام وتُدخل في المتجرين، مع حذف الحساب من داخل التطبيق (شرط Apple و Google).
5. **الـ Worker**: انشر `worker.js` المعدَّل (دعم العروض) قبل أي طلب عرض.
