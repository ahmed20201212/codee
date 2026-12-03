require('dotenv').config();
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || 'CHANGE_ME_SECRET_KEY';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// فحص سريع إن السيرفر شغال
app.get('/', (req, res) => {
  res.json({ ok: true, message: 'Server is running' });
});

// استقبال الرقم من التطبيق
app.post('/send', async (req, res) => {
  try {
    const { phone, api_key, message } = req.body;

    if (!api_key || api_key !== API_KEY) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    if (!phone || typeof phone !== 'string') {
      return res.status(400).json({ ok: false, error: 'Phone number is required' });
    }

    const cleanPhone = phone.replace(/[^\d+]/g, '').trim();
    if (cleanPhone.length < 8) {
      return res.status(400).json({ ok: false, error: 'Invalid phone number format' });
    }

    // هنا مكان دالة الإرسال الفعلية (مثلاً ربط واتساب أو خدمة إشعارات)
    return res.status(200).json({
      ok: true,
      phone: cleanPhone,
      message: message || 'Request received successfully'
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
