const express = require('express');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || 'CHANGE_ME_SECRET_KEY';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// دعم CORS بالكامل مع المتصفح وصفحة الاختبار HTML
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// تخزين مؤقت للأكواد في الذاكرة
const otpStore = new Map();

function normalizePhone(rawPhone) {
  let cleaned = String(rawPhone || '').replace(/[^\d+]/g, '').trim();
  if (cleaned.startsWith('00')) {
    cleaned = '+' + cleaned.slice(2);
  }
  if (/^01[0125]\d{8}$/.test(cleaned)) {
    cleaned = '+2' + cleaned;
  }
  return cleaned;
}

const WHATSAPP_TARGET_PHONE = normalizePhone(process.env.WHATSAPP_TARGET_PHONE || '');

function buildWhatsAppUrl(targetPhone, code) {
  const digitsOnly = String(targetPhone || '').replace(/\D/g, '');
  if (!digitsOnly) return null;
  const text = encodeURIComponent(`كود التحقق الخاص بك هو: ${code}`);
  return `https://wa.me/${digitsOnly}?text=${text}`;
}

// دالة الإرسال من رقم السيرفر
async function sendMessageFromServerNumber(phone, code) {
  const messageText = `كود التحقق الخاص بك هو: ${code}`;
  console.log(`[OUTBOUND] From Server Number -> To: ${phone} | Code: ${code} | Msg: ${messageText}`);
  return { sent: true };
}

// فحص حالة السيرفر
app.get('/', (req, res) => {
  res.status(200).json({
    ok: true,
    service: 'albarka-otp-server',
    status: 'running',
    timestamp: new Date().toISOString()
  });
});

// 1) إرسال كود التحقق وإرجاع رابط واتساب
app.post('/send-otp', async (req, res) => {
  try {
    const { phone, api_key } = req.body || {};

    if (!api_key || api_key !== API_KEY) {
      return res.status(401).json({
        ok: false,
        error: 'مفتاح API_KEY غير صحيح'
      });
    }

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone.startsWith('+') || cleanPhone.length < 10) {
      return res.status(400).json({
        ok: false,
        error: 'أدخل رقماً صحيحاً مثل +201022927235 أو 01022927235'
      });
    }

    const code = crypto.randomInt(100000, 999999).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000;

    otpStore.set(cleanPhone, {
      code,
      expiresAt,
      attempts: 0
    });

    await sendMessageFromServerNumber(cleanPhone, code);

    const targetForWhatsApp = WHATSAPP_TARGET_PHONE || cleanPhone;
    const whatsappUrl = buildWhatsAppUrl(targetForWhatsApp, code);

    return res.status(200).json({
      ok: true,
      phone: cleanPhone,
      expiresInSeconds: 300,
      whatsappUrl,
      message: 'تم توليد الكود وتجهيز رابط واتساب بنجاح'
    });
  } catch (err) {
    console.error('[SEND-OTP ERROR]', err);
    return res.status(500).json({
      ok: false,
      error: err.message || 'حدث خطأ داخلي في السيرفر'
    });
  }
});

// 2) تأكيد الكود
app.post('/verify-otp', (req, res) => {
  try {
    const { phone, code, api_key } = req.body || {};

    if (!api_key || api_key !== API_KEY) {
      return res.status(401).json({
        ok: false,
        error: 'مفتاح API_KEY غير صحيح'
      });
    }

    const cleanPhone = normalizePhone(phone);
    const inputCode = String(code || '').trim();
    const record = otpStore.get(cleanPhone);

    if (!record) {
      return res.status(400).json({
        ok: false,
        verified: false,
        error: 'لا يوجد كود نشط لهذا الرقم'
      });
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(cleanPhone);
      return res.status(400).json({
        ok: false,
        verified: false,
        error: 'انتهت صلاحية الكود'
      });
    }

    if (record.attempts >= 5) {
      otpStore.delete(cleanPhone);
      return res.status(429).json({
        ok: false,
        verified: false,
        error: 'تم تجاوز الحد الأقصى للمحاولات'
      });
    }

    if (inputCode !== record.code) {
      record.attempts += 1;
      return res.status(400).json({
        ok: false,
        verified: false,
        error: 'الكود غير صحيح'
      });
    }

    otpStore.delete(cleanPhone);
    return res.status(200).json({
      ok: true,
      verified: true,
      phone: cleanPhone,
      message: 'تم التحقق من الرقم بنجاح'
    });
  } catch (err) {
    console.error('[VERIFY-OTP ERROR]', err);
    return res.status(500).json({
      ok: false,
      verified: false,
      error: err.message || 'حدث خطأ أثناء التحقق'
    });
  }
});

// معالج أي مسار غير موجود أو خطأ غير متوقع كـ JSON واضح
app.use((req, res) => {
  res.status(404).json({
    ok: false,
    error: `المسار غير موجود: ${req.method} ${req.originalUrl}`
  });
});

app.use((err, req, res, next) => {
  console.error('[UNHANDLED ERROR]', err);
  res.status(500).json({
    ok: false,
    error: err.message || 'خطأ غير متوقع في السيرفر'
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});
