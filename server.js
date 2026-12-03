const http = require('http');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.API_KEY || 'CHANGE_ME_SECRET_KEY';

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

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
      if (raw.length > 1e6) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        const params = new URLSearchParams(raw);
        const obj = {};
        for (const [k, v] of params.entries()) obj[k] = v;
        resolve(obj);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    });
    return res.end();
  }

  if (req.method === 'GET' && urlPath === '/') {
    return sendJson(res, 200, {
      ok: true,
      service: 'albarka-otp-server',
      status: 'running',
      timestamp: new Date().toISOString()
    });
  }

  if (req.method === 'POST' && urlPath === '/send-otp') {
    try {
      const { phone, api_key } = await readBody(req);

      if (!api_key || api_key !== API_KEY) {
        return sendJson(res, 401, {
          ok: false,
          error: 'مفتاح API_KEY غير صحيح'
        });
      }

      const cleanPhone = normalizePhone(phone);
      if (!cleanPhone.startsWith('+') || cleanPhone.length < 10) {
        return sendJson(res, 400, {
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

      console.log(`[OUTBOUND] From Server Number -> To: ${cleanPhone} | Code: ${code}`);

      const targetForWhatsApp = WHATSAPP_TARGET_PHONE || cleanPhone;
      const whatsappUrl = buildWhatsAppUrl(targetForWhatsApp, code);

      return sendJson(res, 200, {
        ok: true,
        phone: cleanPhone,
        expiresInSeconds: 300,
        whatsappUrl,
        message: 'تم توليد الكود وتجهيز رابط واتساب بنجاح'
      });
    } catch (err) {
      console.error('[SEND-OTP ERROR]', err);
      return sendJson(res, 500, {
        ok: false,
        error: err.message || 'خطأ داخلي في السيرفر'
      });
    }
  }

  if (req.method === 'POST' && urlPath === '/verify-otp') {
    try {
      const { phone, code, api_key } = await readBody(req);

      if (!api_key || api_key !== API_KEY) {
        return sendJson(res, 401, {
          ok: false,
          error: 'مفتاح API_KEY غير صحيح'
        });
      }

      const cleanPhone = normalizePhone(phone);
      const inputCode = String(code || '').trim();
      const record = otpStore.get(cleanPhone);

      if (!record) {
        return sendJson(res, 400, {
          ok: false,
          verified: false,
          error: 'لا يوجد كود نشط لهذا الرقم'
        });
      }

      if (Date.now() > record.expiresAt) {
        otpStore.delete(cleanPhone);
        return sendJson(res, 400, {
          ok: false,
          verified: false,
          error: 'انتهت صلاحية الكود'
        });
      }

      if (record.attempts >= 5) {
        otpStore.delete(cleanPhone);
        return sendJson(res, 429, {
          ok: false,
          verified: false,
          error: 'تم تجاوز الحد الأقصى للمحاولات'
        });
      }

      if (inputCode !== record.code) {
        record.attempts += 1;
        return sendJson(res, 400, {
          ok: false,
          verified: false,
          error: 'الكود غير صحيح'
        });
      }

      otpStore.delete(cleanPhone);
      return sendJson(res, 200, {
        ok: true,
        verified: true,
        phone: cleanPhone,
        message: 'تم التحقق من الرقم بنجاح'
      });
    } catch (err) {
      console.error('[VERIFY-OTP ERROR]', err);
      return sendJson(res, 500, {
        ok: false,
        verified: false,
        error: err.message || 'خطأ أثناء التحقق'
      });
    }
  }

  return sendJson(res, 404, {
    ok: false,
    error: `المسار غير موجود: ${req.method} ${urlPath}`
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});
