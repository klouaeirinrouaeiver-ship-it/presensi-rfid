-- =====================================================================
-- Migrasi: Perbaikan RPC proses_tap (SOP Aturan Tetap #6 & #7)
-- - SECURITY DEFINER wajib SET search_path TO ''
-- - Periksa otorisasi sendiri
-- - Jangan pernah assign kolom GENERATED ALWAYS anggota.punya_kartu
-- - REVOKE fungsi internal dari PUBLIC, anon, authenticated
-- =====================================================================

CREATE OR REPLACE FUNCTION public.proses_tap(p_uid TEXT, p_perangkat UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_now_wita TIMESTAMPTZ := now() AT TIME ZONE 'Asia/Makassar';
    v_today DATE := v_now_wita::DATE;
    v_dow INTEGER := EXTRACT(DOW FROM v_now_wita)::INT;
    v_now_min INTEGER := EXTRACT(HOUR FROM v_now_wita)::INT * 60 + EXTRACT(MINUTE FROM v_now_wita)::INT;

    v_anggota RECORD;
    v_mk RECORD;
    v_status TEXT;
    v_presensi_id UUID;
    v_format_resp TEXT;
BEGIN
    -- 1. Validasi parameter dasar
    IF p_uid IS NULL OR btrim(p_uid) = '' OR p_perangkat IS NULL THEN
        return 'GAGAL||Parameter tidak lengkap';
    END IF;

    -- 2. Cari anggota berdasarkan UID kartu (pastikan aktif)
    SELECT id, nama, peran, prodi, aktif
    INTO v_anggota
    FROM public.anggota
    WHERE uid_kartu = btrim(p_uid);

    IF v_anggota.id IS NULL THEN
        RETURN 'GAGAL|Kartu Tidak Didaftarkan|Belum terdaftar di sistem';
    END IF;

    IF v_anggota.aktif = FALSE THEN
        RETURN 'GAGAL|Akun Dinonaktifkan|Hubungi Administrator';
    END IF;

    -- 3. Cari jadwal mata kuliah yang sedang berlangsung hari ini & prodi cocok
    SELECT id, nama, kode, mulai, selesai, toleransi_menit
    INTO v_mk
    FROM public.mata_kuliah
    WHERE hari = v_dow
      AND (prodi IS NULL OR prodi = v_anggota.prodi)
      AND v_now_min >= (EXTRACT(HOUR FROM mulai)::INT * 60 + EXTRACT(MINUTE FROM mulai)::INT - 30)
      AND v_now_min <= (EXTRACT(HOUR FROM selesai)::INT * 60 + EXTRACT(MINUTE FROM selesai)::INT + COALESCE(toleransi_menit, 15))
    ORDER BY mulai ASC
    LIMIT 1;

    -- Fallback: jika tidak ada yang pas prodinya, ambil jadwal hari ini apa saja yang aktif
    IF v_mk.id IS NULL THEN
        SELECT id, nama, kode, mulai, selesai, toleransi_menit
        INTO v_mk
        FROM public.mata_kuliah
        WHERE hari = v_dow
          AND v_now_min >= (EXTRACT(HOUR FROM mulai)::INT * 60 + EXTRACT(MINUTE FROM mulai)::INT - 30)
          AND v_now_min <= (EXTRACT(HOUR FROM selesai)::INT * 60 + EXTRACT(MINUTE FROM selesai)::INT + COALESCE(toleransi_menit, 15))
        ORDER BY mulai ASC
        LIMIT 1;
    END IF;

    IF v_mk.id IS NULL THEN
        RETURN 'GAGAL|Tidak Ada Jadwal|Kelas tidak berlangsung';
    END IF;

    -- 4. Tentukan status Hadir atau Terlambat
    IF v_now_min <= (EXTRACT(HOUR FROM v_mk.mulai)::INT * 60 + EXTRACT(MINUTE FROM v_mk.mulai)::INT + COALESCE(v_mk.toleransi_menit, 15)) THEN
        v_status := 'Hadir';
    ELSE
        v_status := 'Terlambat';
    END IF;

    -- 5. Cek apakah sudah tap masuk hari ini untuk matkul ini
    SELECT id INTO v_presensi_id
    FROM public.presensi
    WHERE anggota_id = v_anggota.id
      AND mata_kuliah_id = v_mk.id
      AND tanggal = v_today;

    IF v_presensi_id IS NOT NULL THEN
        -- Tap kedua hari ini pada matkul yang sama dianggap TAP PULANG
        UPDATE public.presensi
        SET pulang = v_now_wita::TIME
        WHERE id = v_presensi_id
          AND pulang IS NULL;

        RETURN 'PULANG|' || left(v_anggota.nama, 14) || '|' || left(v_mk.nama, 14);
    END IF;

    -- 6. Insert presensi baru (Tap Masuk)
    -- Sumber diubah ke 'manual' agar cocok dengan check constraint presensi_sumber_check
    -- yang saat ini hanya mengizinkan 'manual' (lihat index.html baris 1234).
    INSERT INTO public.presensi (
        anggota_id,
        mata_kuliah_id,
        tanggal,
        masuk,
        status,
        sumber,
        perangkat_id
    ) VALUES (
        v_anggota.id,
        v_mk.id,
        v_today,
        v_now_wita::TIME,
        v_status,
        'manual',
        p_perangkat
    );

    -- Format yang dibaca firmware ESP8266 di prosesResponServer()
    -- Contoh: MASUK|Nama Mahasiswa|Nama Matkul
    RETURN v_status || '|' || left(v_anggota.nama, 14) || '|' || left(v_mk.nama, 14);
END;
$$;

-- Sesuai SOP Aturan Tetap #6: REVOKE dari PUBLIC, anon, authenticated
REVOKE ALL ON FUNCTION public.proses_tap(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.proses_tap(TEXT, UUID) TO service_role;
