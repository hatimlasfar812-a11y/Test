# النسخ الاحتياطي والاستعادة (يتطلب خطة Blaze وبطاقة، ولم يُنفَّذ أو يُختبر)

- جدولة يومية تحتفظ 14 يوماً:
  `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=14d --project=quickly-5856d`
- أسبوعية 14 أسبوعاً:
  `gcloud firestore backups schedules create --database='(default)' --recurrence=weekly --day-of-week=SUN --retention=14w --project=quickly-5856d`
- **الاستعادة** تكون إلى قاعدة جديدة (لا تستبدل الحالية):
  `gcloud firestore databases restore --source-backup=BACKUP_NAME --destination-database=restore-test --project=quickly-5856d`
- اختبر الاستعادة كل شهر وتحقق من عدد الطلبات والمطاعم.
- بدون Blaze: صدّر دورياً ما يهمك من لوحة الإدارة (CSV الطلبات والأرباح). هذا ليس نسخة كاملة.
- صور Cloudinary محفوظة خارج Firestore: احتفظ بنسخ الأصول المهمة.

# بيئة Staging
1. أنشئ مشروع Firebase ثانٍ، وانسخ القواعد إليه، وأنشئ Worker ثانياً بأسراره.
2. غيّر إعداد Firebase في `firebase.js` و`firebase-admin.js` و`partner-firebase.js` و`driver-firebase.js` و`firebase-messaging-sw.js` وعنوان الـ Worker في نسخة staging.
3. لا تنسخ بيانات الزبائن الحقيقية إليه.
