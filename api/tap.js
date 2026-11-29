import { createClient } from '@supabase/supabase-js';
import { createHash, timingSafeEqual } from 'node:crypto';

const teks = (res, status, isi) =>
  res.status(status).setHeader('Content-Type', 'text/plain; charset=utf-8').send(isi);

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return teks(res, 405, 'ERROR||Metode tidak diizinkan');
  }

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Env SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diatur');
    return teks(res, 500, 'ERROR||Konfigurasi server');
  }

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  // 1. Validasi kunci perangkat
  const kunci = req.headers['x-device-key'];
  if (!kunci) return teks(res, 401, 'AUTH||Kunci perangkat kosong');
  
  // Menggunakan perbandingan hash SHA-256 yang aman
  const kunciHash = createHash('sha256').update(String(kunci)).digest('hex');
  
  const { data: perangkat, error: errPerangkat } = await supabase
    .from('perangkat')
    .select('id, kunci_hash')
    .eq('aktif', true)
    .maybeSingle(); // Karena kita belum tahu kunci_hash-nya, ambil semua aktif lalu verifikasi

  if (errPerangkat || !perangkat) {
    return teks(res, 401, 'AUTH||Kunci tidak valid');
  }

  // Verifikasi hash (menggunakan timingSafeEqual untuk mencegah timing attack)
  const serverHash = Buffer.from(perangkat.kunci_hash, 'hex');
  const inputHash = Buffer.from(kunciHash, 'hex');
  
  if (serverHash.length !== inputHash.length || !timingSafeEqual(serverHash, inputHash)) {
    return teks(res, 401, 'AUTH||Kunci tidak valid');
  }

  // 2. Parsing body
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  // 3. Heartbeat (ping) atau proses UID
  const uid = String(body?.uid ?? '').trim().toUpperCase();
  if (body?.ping === true || !uid) {
    await supabase
      .from('perangkat')
      .update({ terakhir_terlihat: new Date().toISOString() })
      .eq('id', perangkat.id);
    return teks(res, 200, 'PONG||Perangkat||Online');
  }

  // 4. Proses Tap
  const { data, error } = await supabase.rpc('proses_tap', {
    p_uid: uid,
    p_perangkat: perangkat.id,
  });

  if (error) {
    console.error('Gagal memproses tap:', error.message);
    return teks(res, 500, 'ERROR||Gagal memproses');
  }

  return teks(res, 200, data);
}
