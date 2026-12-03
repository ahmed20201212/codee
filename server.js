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
    if (!
