# HAYAT EXPERIENCE
اجرا محلی: npm install && ADMIN_PASSWORD="رمز-قوی-شما" npm start  -> http://localhost:3000
پنل مدیر: /#/admin
متغیرها: ADMIN_PASSWORD (رمز اولیه)، PORT، DB_PATH (مسیر فایل دیتابیس؛ روی Railway به Volume اشاره کند، مثلا /data/data.db)
دیپلوی Railway: ریپو را وصل کنید، Volume به مسیر /data اضافه کنید، DB_PATH=/data/data.db و ADMIN_PASSWORD را تنظیم کنید.
(Vercel برای SQLite مناسب نیست چون دیسک ماندگار ندارد.)
