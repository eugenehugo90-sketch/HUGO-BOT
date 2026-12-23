require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const API_BASE = (process.env.DVARY_API_BASE || 'https://dvarytech.online/api/pay/v1').replace(/\/+$/, '');
const DVARY_API_KEY = process.env.DVARY_API_KEY || '';
const DVARY_WEBHOOK_SECRET = process.env.DVARY_WEBHOOK_SECRET || '';

// Hifadhi ya muda (kwenye production tumia PostgreSQL / Supabase / Redis)
const orders = new Map();

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);

app.use(express.static(path.join(__dirname, 'public')));

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return header.split(';').reduce((acc, part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      acc[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
    return acc;
  }, {});
}

function findOrderByToken(token) {
  if (!token) return null;
  for (const [orderId, order] of orders.entries()) {
    if (order.token === token && order.status === 'paid' && Date.now() < order.expiresAt) {
      return { orderId, ...order };
    }
  }
  return null;
}

function verifySignature(rawBody, signatureHeader) {
  if (!DVARY_WEBHOOK_SECRET) return true; // Ruhusu majaribio kama bado hujaweka secret
  if (!signatureHeader || !rawBody) return false;

  const cleanSig = String(signatureHeader).replace(/^sha256=/i, '').trim();
  const expectedHex = crypto
    .createHmac('sha256', DVARY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(cleanSig, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// 1. Anzisha malipo ya 1,000 TZS
app.post('/api/create-payment', async (req, res) => {
  try {
    if (!req.body || req.body.ageConfirmed !== true) {
      return res.status(400).json({ error: 'Lazima uthibitishe kuwa una miaka 18+.' });
    }
    if (!DVARY_API_KEY) {
      return res.status(500).json({ error: 'DVARY_API_KEY haijawekwa kwenye .env' });
    }

    const orderId = 'AV-' + crypto.randomBytes(6).toString('hex');
    const amount = 1000;
    const serverName = String(req.body.server || 'Demo Server (RNG)');

    orders.set(orderId, {
      status: 'pending',
      amount,
      server: serverName,
      token: null,
      expiresAt: null,
    });

    const response = await fetch(`${API_BASE}/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${DVARY_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount,
        currency: 'TZS',
        order_id: orderId,
        description: `Aviator Signal Access - ${serverName}`,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({ error: 'Imeshindwa kuunda link ya malipo', details: data });
    }

    const checkoutUrl =
      data.checkout_url ||
      data.payment_url ||
      data.checkoutUrl ||
      data.url ||
      (data.data && (data.data.checkout_url || data.data.payment_url || data.data.url)) ||
      null;

    return res.json({ orderId, amount, checkoutUrl });
  } catch (err) {
    return res.status(500).json({ error: 'Hitilafu ya server wakati wa kuanzisha malipo' });
  }
});

// 2. Webhook ya dvarytech.online
app.post('/api/webhooks/dvary', (req, res) => {
  const signature =
    req.headers['x-dvary-signature'] ||
    req.headers['x-webhook-signature'] ||
    req.headers['x-signature'];

  if (!verifySignature(req.rawBody, signature)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  const event = req.body || {};
  const payload = event.data && typeof event.data === 'object' ? event.data : event;
  const orderId = payload.order_id || payload.reference || event.order_id;
  const status = String(payload.status || event.status || event.type || '').toLowerCase();
  const amount = Number(payload.amount || event.amount || 0);

  const isPaid =
    status.includes('paid') ||
    status.includes('success') ||
    status.includes('completed');

  if (orderId && isPaid && amount >= 1000) {
    const existing = orders.get(orderId) || { amount: 1000, server: 'Demo Server (RNG)' };
    existing.status = 'paid';
    existing.token = existing.token || crypto.randomBytes(24).toString('hex');
    existing.expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    orders.set(orderId, existing);
  }

  return res.status(200).json({ received: true });
});

// 3. Kagua hali ya malipo na kuweka cookie ya ufikiaji
app.get('/api/check-payment/:orderId', (req, res) => {
  const order = orders.get(req.params.orderId);
  if (!order || order.status !== 'paid' || Date.now() > order.expiresAt) {
    return res.json({ paid: false });
  }

  res.cookie('av_access', order.token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
  });

  return res.json({ paid: true, expiresAt: order.expiresAt, server: order.server });
});

// 4. Endpoint ya signal (inahitaji token halali ya aliyelipa)
app.post('/api/signal', (req, res) => {
  const cookies = parseCookies(req);
  const authHeader = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const token = authHeader || cookies.av_access;

  const session = findOrderByToken(token);
  if (!session) {
    return res.status(402).json({ error: 'Malipo ya 1,000 TZS yanahitajika ili kupata signal.' });
  }

  const risk = ['low', 'medium', 'high'].includes(req.body?.risk) ? req.body.risk : 'medium';
  const ranges = {
    low: [1.15, 2.1],
    medium: [1.6, 5.5],
    high: [3.2, 22.0],
  };
  const [min, max] = ranges[risk];
  const multiplier = Number((min + Math.random() * (max - min)).toFixed(2));
  const confidence = Math.floor(
    risk === 'low' ? 62 + Math.random() * 22 : risk === 'medium' ? 42 + Math.random() * 24 : 18 + Math.random() * 22
  );

  return res.json({
    multiplier,
    confidence,
    server: req.body?.server || session.server,
    generatedAt: new Date().toISOString(),
  });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
