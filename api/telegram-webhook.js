import { createClient } from '@supabase/supabase-js';
import { createHash, timingSafeEqual } from 'node:crypto';

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  return timingSafeEqual(Buffer.from(createHash('sha256').update(a).digest()), Buffer.from(createHash('sha256').update(b).digest()));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) return res.status(401).json({ ok: false, error: 'Fail-closed: No webhook secret' });
  const incoming = req.headers['x-telegram-bot-api-secret-token'];
  if (!safeEqual(String(incoming || ''), secret)) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  // ... (sisa logika webhook)
  res.status(200).json({ ok: true });
}
