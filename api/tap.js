import { createClient } from '@supabase/supabase-js';
import { createHash, timingSafeEqual } from 'node:crypto';

const teks = (res, status, isi) =>
  res.status(status).setHeader('Content-Type', 'text/plain; charset=utf-8').send(isi);

// LCD 16x2 pada firmware ESP8266: maksimal 16 karakter per baris.
const LEBAR_LCD = 16;

// Jam saat ini (WITA) untuk layar standby LCD, format HH:MM
const jamWita = () =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());

// Pastikan respon RPC selalu berformat KODE|Baris1|Baris2 dengan tiap baris <= 16 karakter.
const rapikanRespon = (mentah) => {
  const bagian = String(mentah ?? '').replace(/[\r\n]+/g, ' ').split('|');
  const kode = (bagian[0] || 'OK').trim().toUpperCase();
  const baris1 = (bagian[1] ?? '').trim().slice(0, LEBAR_LCD);
  const baris2 = bagian.slice(2).join('|').trim().slice(0, LEBAR_LCD);
  return `${kode}|${baris1}|${baris2}`;
};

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
    // Layar standby LCD: "Saat ini HH:MM" + "Scan Kartu Sini!" (masing-masing <= 16 karakter)
    return teks(res, 200, `PONG|Saat ini ${jamWita()}|Scan Kartu Sini!`);
  }

  // Validasi format UID (hex 8 sampai 14 karakter)
  if (!/^[0-9A-F]{8,14}$/.test(uid)) {
    return teks(res, 400, 'ERROR||Format UID tidak valid');
  }

  // 5. Jalankan RPC proses_tap di database Supabase.
  //    Logika jadwal, validasi prodi, Lebih Awal/Tepat Waktu/Terlambat dan teks LCD ada di
  //    fungsi SQL public.proses_tap.
  const { data, error } = await supabase.rpc('proses_tap', {
    p_uid: uid,
    p_perangkat: perangkat.id,
  });

  if (error) {
    console.error('Gagal menjalankan RPC proses_tap:', error.message);
    return teks(res, 500, 'ERROR||Gagal memproses tap kartu');
  }

  // Respon standar untuk ESP8266: KODE|Baris1|Baris2 (tiap baris maks. 16 karakter)
  const hasilRespon = typeof data === 'string' ? data : (data?.reply || 'OK||Tap Berhasil');
  return teks(res, 200, rapikanRespon(hasilRespon));
}
