-- ============================================================
-- MIGRASI: Reminder "Belum Absen" via Telegram Bot
-- ============================================================
-- Jalankan di Supabase SQL Editor (Dashboard > SQL Editor > New Query)
-- ============================================================

-- 1. Tambah kolom tracking reminder di notifikasi_log (idempotent)
ALTER TABLE public.notifikasi_log
ADD COLUMN IF NOT EXISTS tipe_notifikasi TEXT DEFAULT 'umum',
ADD COLUMN IF NOT EXISTS referensi_id UUID,           -- ID mata_kuliah / presensi
ADD COLUMN IF NOT EXISTS referensi_tipe TEXT,         -- 'belum_absen', 'jadwal', dll
ADD COLUMN IF NOT EXISTS dikirim_ke UUID;             -- anggota_id (untuk dedup)

-- Index untuk query cepat dedup & cron
CREATE INDEX IF NOT EXISTS idx_notif_tipe_ref ON public.notifikasi_log(tipe_notifikasi, referensi_id, dikirim_ke);
CREATE INDEX IF NOT EXISTS idx_notif_status_tanggal ON public.notifikasi_log(status_kirim, tanggal);

-- 2. Fungsi helper: ambil waktu sekarang di WITA (Asia/Makassar)
CREATE OR REPLACE FUNCTION public.now_wita() RETURNS TIMESTAMPTZ
LANGUAGE sql STABLE AS $$
  SELECT now() AT TIME ZONE 'Asia/Makassar';
$$;

-- 3. RPC: cek_belum_absen()
--    Dipanggil pg_cron tiap 5 menit saat jam kuliah.
--    Mencari mahasiswa yang HARUS hadir (peserta) tapi BELUM tap pada kelas yang sedang berlangsung.
CREATE OR REPLACE FUNCTION public.cek_belum_absen()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER := 0;
  v_now_wita TIMESTAMPTZ := public.now_wita();
  v_today DATE := v_now_wita::DATE;
  v_dow INTEGER := EXTRACT(DOW FROM v_now_wita)::INT; -- 0=Minggu..6=Sabtu
  v_now_min INTEGER := EXTRACT(HOUR FROM v_now_wita)::INT * 60 + EXTRACT(MINUTE FROM v_now_wita)::INT;
  v_mk RECORD;
  v_peserta RECORD;
  v_presensi_exists BOOLEAN;
  v_reminder_exists BOOLEAN;
  v_min_since_start INTEGER;
BEGIN
  -- Loop setiap mata kuliah yang hari ini & sudah lewat waktu mulai (tapi belum selesai + toleransi)
  FOR v_mk IN
    SELECT id, nama, kode, hari, mulai, selesai, toleransi_menit, prodi
    FROM public.mata_kuliah
    WHERE hari = v_dow
      AND _seed = FALSE
  LOOP
    -- Hitung menit sejak kelas mulai
    v_min_since_start := v_now_min - (EXTRACT(HOUR FROM v_mk.mulai)::INT * 60 + EXTRACT(MINUTE FROM v_mk.mulai)::INT);

    -- Hanya proses jika kelas sudah mulai minimal 10 menit (bisa diatur via env/config nanti)
    -- Dan belum lewat waktu selesai + toleransi
    IF v_min_since_start >= 10
       AND v_now_min <= (EXTRACT(HOUR FROM v_mk.selesai)::INT * 60 + EXTRACT(MINUTE FROM v_mk.selesai)::INT + v_mk.toleransi_menit)
    THEN
      -- Ambil peserta (mahasiswa aktif) yang punya telegram_chat_id
      FOR v_peserta IN
        SELECT a.id, a.nama, a.telegram_chat_id, a.nim
        FROM public.peserta p
        JOIN public.anggota a ON a.id = p.anggota_id
        WHERE p.mata_kuliah_id = v_mk.id
          AND a.aktif = TRUE
          AND a.peran = 'mahasiswa'
          AND a.telegram_chat_id IS NOT NULL
          AND a.telegram_chat_id <> ''
      LOOP
        -- Cek apakah sudah absen hari ini (masuk ATAU pulang ATAU status Izin/Sakit)
        SELECT EXISTS (
          SELECT 1 FROM public.presensi
          WHERE anggota_id = v_peserta.id
            AND mata_kuliah_id = v_mk.id
            AND tanggal = v_today
        ) INTO v_presensi_exists;

        IF NOT v_presensi_exists THEN
          -- Cek dedup: apakah reminder untuk MK ini hari ini sudah dikirim ke user ini?
          SELECT EXISTS (
            SELECT 1 FROM public.notifikasi_log
            WHERE tipe_notifikasi = 'belum_absen'
              AND referensi_id = v_mk.id
              AND dikirim_ke = v_peserta.id
              AND tanggal::DATE = v_today
          ) INTO v_reminder_exists;

          IF NOT v_reminder_exists THEN
            -- Insert ke antrean notifikasi
            INSERT INTO public.notifikasi_log (
              nomor_tujuan,
              pesan,
              tanggal,
              status_kirim,
              tipe_notifikasi,
              referensi_id,
              referensi_tipe,
              dikirim_ke
            ) VALUES (
              v_peserta.telegram_chat_id,
              format(
                '⚠️ <b>Peringatan Absen</b>%s%sKelas <b>%s (%s)</b> sudah dimulai <b>%s menit yang lalu</b>, tapi kamu <b>BELUM ABSEN</b>.%s%sSegera tap kartu RFID di reader ruangan!%s%s<i>Jika sudah hadir tapi lupa tap, hubungi dosen untuk koreksi manual.</i>',
                E'\n\n', E'\n',
                v_mk.nama, v_mk.kode,
                v_min_since_start,
                E'\n\n', E'\n', E'\n'
              ),
              v_now_wita,
              'antri',
              'belum_absen',
              v_mk.id,
              'mata_kuliah',
              v_peserta.id
            );
            v_count := v_count + 1;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

-- 4. RPC: picu_kirim_wa() — flush antrean notifikasi via pg_net ke Telegram Bot API
--    Dipanggil pg_cron tiap 1 menit.
CREATE OR REPLACE FUNCTION public.picu_kirim_wa()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER := 0;
  v_batch_size CONSTANT INTEGER := 20;
  v_row RECORD;
  v_resp JSONB;
BEGIN
  -- Ambil batch yang status 'antri', order by tanggal ASC (FIFO)
  FOR v_row IN
    SELECT id, nomor_tujuan, pesan
    FROM public.notifikasi_log
    WHERE status_kirim = 'antri'
    ORDER BY tanggal ASC
    LIMIT v_batch_size
    FOR UPDATE SKIP LOCKED
  LOOP
    -- Tandai 'proses' supaya tidak diambil worker lain
    UPDATE public.notifikasi_log
    SET status_kirim = 'proses'
    WHERE id = v_row.id;

    -- Kirim via HTTP ke Telegram Bot API (pakai pg_net)
    -- Butuh extension pg_net enabled di Supabase
    -- Butuh secret TELEGRAM_BOT_TOKEN di vault / app.telegram_bot_token setting
    v_resp := pg_net.POST(
      url := 'https://api.telegram.org/bot' || current_setting('app.telegram_bot_token') || '/sendMessage',
      headers := '{"Content-Type": "application/json"}'::JSONB,
      body := jsonb_build_object(
        'chat_id', v_row.nomor_tujuan,
        'text', v_row.pesan,
        'parse_mode', 'HTML',
        'disable_web_page_preview', TRUE
      ),
      timeout_milliseconds := 10000
    );

    -- Update status berdasarkan response
    IF v_resp IS NOT NULL AND (v_resp->>'status_code')::INT = 200 THEN
      UPDATE public.notifikasi_log
      SET status_kirim = 'terkirim',
          dikirim_pada = now(),
          respon_gateway = v_resp->>'body'
      WHERE id = v_row.id;
    ELSE
      -- Kembalikan ke antri untuk retry berikutnya
      UPDATE public.notifikasi_log
      SET status_kirim = 'antri',
          respon_gateway = COALESCE(v_resp->>'body', 'pg_net error / timeout')
      WHERE id = v_row.id;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- 5. REVOKE eksposur fungsi internal ke anon/authenticated
REVOKE ALL ON FUNCTION public.cek_belum_absen() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.picu_kirim_wa() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.now_wita() FROM PUBLIC, anon, authenticated;

-- 6. GRANT ke service_role (untuk pg_cron & api/kirim-wa.js)
GRANT EXECUTE ON FUNCTION public.cek_belum_absen() TO service_role;
GRANT EXECUTE ON FUNCTION public.picu_kirim_wa() TO service_role;
GRANT EXECUTE ON FUNCTION public.now_wita() TO service_role;

-- ============================================================
-- 7. pg_cron JOBS — Jalankan SETELAH migrasi di atas berhasil
--    Jalankan di Supabase SQL Editor (butuh extension pg_cron enabled)
-- ============================================================

-- Job 1: Cek belum absen tiap 5 menit (hanya jam aktif 06:00-22:00 WITA)
SELECT cron.schedule(
  'reminder-cek-belum-absen',
  '*/5 6-22 * * *',  -- tiap 5 menit jam 06-22 WITA
  $$SELECT public.cek_belum_absen();$$,
  DATABASE := current_database()
);

-- Job 2: Flush antrean notifikasi tiap 1 menit
SELECT cron.schedule(
  'reminder-kirim-notifikasi',
  '* * * * *',  -- tiap menit
  $$SELECT public.picu_kirim_wa();$$,
  DATABASE := current_database()
);

-- ============================================================
-- 8. VERIFIKASI
-- ============================================================
-- Cek job terdaftar:
-- SELECT * FROM cron.job;

-- Test manual:
-- SELECT public.cek_belum_absen();
-- SELECT public.picu_kirim_wa();

-- Lihat antrean:
-- SELECT * FROM notifikasi_log WHERE tipe_notifikasi='belum_absen' ORDER BY tanggal DESC LIMIT 20;

-- Hapus job kalau salah:
-- SELECT cron.unschedule('reminder-cek-belum-absen');
-- SELECT cron.unschedule('reminder-kirim-notifikasi');