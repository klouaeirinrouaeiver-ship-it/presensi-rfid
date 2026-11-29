import { createClient } from '@supabase/supabase-js';
import { createHash, timingSafeEqual } from 'node:crypto';

const teks = (res, status, isi) =>
  res.status(status).setHeader('Content-Type', 'text/plain; charset=utf-8').send(isi);

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return teks(res, 405, 'ERROR||Metode tidak diizinkan');
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const deviceKey = process.env.DEVICE_KEY;

  if (!url || !key) {
    console.error('Env SUPABASE_URL atau SUPABASE_SECRET_KEY belum diatur');
    return teks(res, 500, 'ERROR||Konfigurasi server');
  }

  if (!deviceKey) {
    console.error('Env DEVICE_KEY belum diatur');
    return teks(res, 500, 'ERROR||Konfigurasi server (DEVICE_KEY kosong)');
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Validasi x-device-key dari ESP8266 vs DEVICE_KEY (perbandingan aman konstan waktu)
  const kunci = req.headers['x-device-key'];
  if (!kunci) {
    return teks(res, 401, 'AUTH||Kunci perangkat kosong (Header x-device-key tidak ditemukan)');
  }

  const bufEnv = createHash('sha256').update(String(deviceKey)).digest();
  const bufReq = createHash('sha256').update(String(kunci)).digest();

  if (bufEnv.length !== bufReq.length || !timingSafeEqual(bufEnv, bufReq)) {
    return teks(res, 401, 'AUTH||Kunci perangkat tidak valid');
  }

  // 2. Ambil perangkat aktif pertama dari database (untuk p_perangkat parameter RPC)
  const { data: perangkat, error: errPerangkat } = await supabase
    .from('perangkat')
    .select('id')
    .eq('aktif', true)
    .limit(1)
    .maybeSingle();

  if (errPerangkat) {
    console.error('Gagal membaca perangkat:', errPerangkat.message);
    return teks(res, 500, 'ERROR||Server bermasalah');
  }

  if (!perangkat) {
    return teks(res, 500, 'ERROR||Tidak ada perangkat aktif terdaftar di database');
  }

  // 3. Parsing body
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  // 4. Heartbeat (PING) atau Proses UID
  const uid = String(body?.uid ?? '').trim().toUpperCase();
  if (body?.ping === true || !uid) {
    await supabase
      .from('perangkat')
      .update({ terakhir_terlihat: new Date().toISOString() })
      .eq('id', perangkat.id);
    return teks(res, 200, 'PING||OK');
  }

  if (!/^[0-9A-F]{8,14}$/.test(uid)) {
    return teks(res, 400, 'ERROR||UID tidak valid');
  }

  // 5. Jalankan RPC proses_tap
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
