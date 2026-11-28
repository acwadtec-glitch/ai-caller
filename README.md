# موقع "كلّمني" — ذكاء اصطناعي بيتصل بيك

## التشغيل
1. `npm install`
2. انسخ `.env.example` إلى `.env` واملأ القيم (مفاتيح Twilio و Anthropic).
3. شغّل: `node --env-file=.env server.js`
4. محتاج رابط https عام: محليًا `ngrok http 3000` وحط الرابط في `PUBLIC_URL`
   (أو انشر على Render / Railway / Fly وحط رابطهم).
5. افتح الرابط، اكتب الباسورد، واضغط "اتصل بيّا".

## ملاحظات مهمة في Twilio
- الحساب التجريبي (Trial) بيتصل بس بالأرقام الموثّقة (Verified Caller IDs): وثّق رقمك الأول.
- فعّل صلاحية الاتصال بمصر: Console → Voice → Settings → Geo permissions → Egypt.
- لازم يكون عندك رقم تويلو بيدعم Voice.
