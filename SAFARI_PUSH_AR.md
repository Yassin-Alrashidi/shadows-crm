# تفعيل إشعارات الآيفون (Safari PWA) مجانًا — v157

تم تعديل الملفات بالفعل وتجهيزها بالكامل، ومش محتاج تغيّر أي كود:

## 1) في Supabase (مرة واحدة)
1. افتح لوحة **Supabase** → **Edge Functions** → **Secrets** وضيف الـ 3 قيم اللي في ملف `VAPID_SECRETS.txt`:
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT`
2. ارفع أو انسخ محتوى `supabase/functions/push/index.ts` الجديد مكان القديم في دالة `push` في Supabase واعملها **Deploy**. (الأندرويد هيفضل شغال زي ما هو بالضبط!)

## 2) على GitHub Pages (تحديث الموقع)
- ارفع الملفات الجديدة للريبو (`index.html`, `sw.js`, `js/config.js`, `js/app.js`, `js/bundle.min.js`).
- **مهم:** امسح ملف `VAPID_SECRETS.txt` قبل الرفع على GitHub عشان الـ Private Key يفضل سري في Supabase بس.

## 3) على الآيفون (iOS 16.4 أو أحدث)
1. افتح `https://yassin-alrashidi.github.io/shadows-crm/` في متصفح **Safari**.
2. دوس زر المشاركة **Share** → **Add to Home Screen** → **Add**.
3. افتح **Shadows** من الشاشة الرئيسية (مش من تاب Safari!) وسجّل دخول.
4. لما تظهرلك شاشة **الإشعارات** دوس **سماح (Allow)** — وكده أي إشعار جديد في `push_queue` هيوصل للآيفون فورًا ومجانًا!
