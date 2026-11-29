import { createClient } from '@supabase/supabase-js';
import { createHash, timingSafeEqual } from 'node:crypto';

const teks = (res, status, isi) =>
  res.status(status).setHeader('Content-Type', 'text/plain; charset=utf-8').send(isi);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return teks(res, 405, 'ERROR||Metode tidak diizinkan');
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    console.error('SUPABASE_URL atau SUPABASE_SECRET_KEY belum diatur di env Vercel');
    return teks(res, 500, 'ERROR||Konfigurasi server (Supabase env kosong)');
  }

  const deviceKeyEnv = process.env.DEVICE_KEY;
  if (!deviceKeyEnv) {
    console.error('DEVICE_KEY belum diatur di env Vercel');
    return teks(res, 500, 'ERROR||Konfigurasi server (DEVICE_KEY kosong)');
  }

  // 1. Validasi x-device-key dari ESP8266
  const kunci = req.headers['x-device-key'];
  if (!kunci) {
    return teks(res, 401, 'AUTH||Kunci perangkat kosong (Header x-device-key tidak ditemukan)');
  }

  // Bandingkan header x-device-key dengan DEVICE_KEY menggunakan timingSafeEqual
  try {
    const bufEnv = createHash('sha256').update(String(deviceKeyEnv)).digest();
    const bufReq = createHash('sha256').update(String(kunci)).digest();
    if (bufEnv.length !== bufReq.length || !timingSafeEqual(bufEnv, bufReq)) {
      return teks(res, 401, 'AUTH||Kunci perangkat tidak valid');
    }
  } catch (err) {
    console.error('Error saat validasi device key:', err);
    return teks(res, 401, 'AUTH||Validasi kunci gagal');
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 2. Cari perangkat aktif pertama atau daftarkan jika belum ada
  let { data: perangkat, error: errPerangkat } = await supabase
    .from('perangkat')
    .select('id, aktif')
    .eq('aktif', true)
    .limit(1)
    .maybeSingle();

  if (errPerangkat) {
    console.error('Gagal membaca tabel perangkat:', errPerangkat.message);
    return teks(res, 500, 'ERROR||Gagal baca perangkat');
  }

  // Jika belum ada record perangkat sama sekali di database, buat otomatis
  if (!perangkat) {
    const kunciHash = createHash('sha256').update(String(deviceKeyEnv)).digest('hex');
    const { data: newDev, error: insErr } = await supabase
      .from('perangkat')
      .insert({ nama: 'ESP8266 RFID Utama', kunci_hash: kunciHash, aktif: true })
      .select('id, aktif')
      .single();
    if (insErr) {
      console.error('Gagal membuat record perangkat default:', insErr.message);
      return teks(res, 500, 'ERROR||Gagal inisialisasi perangkat');
    }
    perangkat = newDev;
  }

  // 3. Parsing body aman
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  // 4. Cek apakah ini Heartbeat / Ping dari ESP8266
  const uid = String(body?.uid ?? '').trim().toUpperCase();
  if (body?.ping === true || !uid) {
    await supabase
      .from('perangkat')
      .update({ terakhir_terlihat: new Date().toISOString() })
      .eq('id', perangkat.id);
    return teks(res, 200, 'PONG||Perangkat||Online');
  }

  // Validasi format UID (hex 8 sampai 14 karakter)
  if (!/^[0-9A-F]{8,14}$/.test(uid)) {
    return teks(res, 400, 'ERROR||Format UID tidak valid');
  }

  // 5. Jalankan RPC proses_tap di database Supabase
  const { data, error } = await supabase.rpc('proses_tap', {
    p_uid: uid,
    p_perangkat: perangkat.id,
  });

  if (error) {
    console.error('Gagal menjalankan RPC proses_tap:', error.message);
    return teks(res, 500, 'ERROR||Gagal memproses tap kartu');
  }

  // Respon standar untuk ESP8266 (misal: "HADIR|Nama Mahasiswa|Matakuliah")
  const hasilRespon = typeof data === 'string' ? data : (data?.reply || 'OK||Tap Berhasil');
  return teks(res, 200, hasilRespon);
}
