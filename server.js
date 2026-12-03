const express = require('express');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || 'CHANGE_ME_SECRET_KEY';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// تخزين مؤقت في الذاكرة (للتجربة؛ يفضل قاعدة بيانات أو Redis في الإنتاج)
const otpStore = new Map();

function normalizePhone(rawPhone) {
  let cleaned = String(rawPhone || '').replace(/[^\d+]/g, '').trim();
  if (cleaned.startsWith('00')) cleaned = '+' + cleaned.slice(2);
  // تحويل أرقام مصر المحلية مثل 010... إلى +2010...
  if (/^01[0125]\d{8}$/.test(cleaned)) {
    cleaned = '+2' + cleaned;
  }
  return cleaned;
}

// دالة الإرسال من رقم السيرفر (تُربط ببوابة الإرسال المعتمدة)
async function sendMessageFromServerNumber(phone, code) {
  const messageText = `كود التحقق الخاص بك هو: ${code}`;

  // هنا يتم استدعاء بوابة الإرسال التي تستخدم رقم السيرفر لإرسال الرسالة إلى (phone)
  // مثال: await providerClient.send({ to: phone, body: messageText });

  console.log(`[OUTBOUND] From Server Number -> To: ${phone} | Body: ${messageText}`);
  return { sent: true };
}

app.get('/', (req, res) => {
  res.json({ ok: true, status: 'Server OTP ready' });
});

// 1) استقبال الرقم وإرسال الكود من رقم السيرفر
app.post('/send-otp', async (req, res) => {
  try {
    const { phone, api_key } = req.body;

    if (!api_key || api_key !== API_KEY) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone.startsWith('+') || cleanPhone.length < 10) {
      return res.status(400).json({
        ok: false,
        error: 'أدخل رقماً صحيحاً بصيغة دولية مثل +2010XXXXXXXX'
      });
    }

    const code = crypto.randomInt(100000, 999999).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000;

    otpStore.set(cleanPhone, { code, expiresAt, attempts: 0 });

    await sendMessageFromServerNumber(cleanPhone, code);

    return res.status(200).json({
      ok: true,
      phone: cleanPhone,
      expiresInSeconds: 300,
      message: 'تم إرسال الكود من رقم السيرفر'
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 2) التحقق من الكود المدخل من المستخدم
app.post('/verify-otp', (req, res) => {
  const { phone, code, api_key } = req.body;

  if (!api_key || api_key !== API_KEY) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const cleanPhone = normalizePhone(phone);
  const record = otpStore.get(cleanPhone);

  if (!record) {
    return res.status(400).json({ ok: false, error: 'لا يوجد كود نشط لهذا الرقم' });
  }

  if (Date.now() > record.expiresAt) {
    otpStore.delete(cleanPhone);
    return res.status(400).json({ ok: false, error: 'انتهت صلاحية الكود' });
  }

  if (record.attempts >= 5) {
    otpStore.delete(cleanPhone);
    return res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات المسموحة' });
  }

  if (String(code || '').trim() !== record.code) {
    record.attempts += 1;
    return res.status(400).json({ ok: false, error: 'الكود غير صحيح' });
  }

  otpStore.delete(cleanPhone);
  return res.status(200).json({
    ok: true,
    verified: true,
    phone: cleanPhone,
    message: 'تم التحقق بنجاح'
  });
});

app.listen(PORT, () => {
  console.log(`OTP server listening on port ${PORT}`);
});
