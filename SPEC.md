# SPEC.md — Sistem Presensi RFID JTI Polnes (v2)

## 1. Arsitektur & Aturan Mutlak (DILARANG DILANGGAR)
- **Stack Aplikasi:** Vanilla HTML5, CSS3, JavaScript (ES6+), Supabase JS SDK v2 (via CDN), dan Vercel Serverless Functions (`/api/*.js`). **JANGAN** mengubah proyek ini menjadi React, Next.js, Vite, atau framework build lainnya.
- **Database Final:** Skema PostgreSQL, RLS, Trigger, View, dan RPC di Supabase SUDAH TERPASANG dan FINAL. Dilarang membuat tabel baru atau mengubah nama kolom/fungsi.
- **Kontrak Hardware:** Endpoint `/api/tap` menggunakan `SUPABASE_SERVICE_ROLE_KEY` untuk memanggil `proses_tap(p_uid)` dan mengembalikan JSON `{"ok","code","buzzer","lcd_line1","lcd_line2"}`. Jangan sentuh `api/tap.js`.
- **Aset Gambar Tersedia di Root (`/`):**
  `/kampus.jpg`, `/logo-polnes.png`, `/rangkaian_digital.jpg`, `/pemrograman_web.jpg`, `/pemrograman_berorientasi_obyek.jpg`, `/mikroprosesor.jpg`, `/organisasi_dan_arsitektur_komputer.jpg`, `/administrator_jaringan.jpg`, `/telekomunikasi.jpg`.

## 2. Skema Database Supabase (`public`)
1. **`prodi`**: `id` (SERIAL PK), `kode_prodi` (VARCHAR UNIQUE: `'TI'`, `'TK'`, `'TIM'`, `'TRK'`), `nama_prodi` (TEXT).
2. **`ruangan`**: `id` (SERIAL PK), `kode_ruangan` (VARCHAR UNIQUE), `nama_ruangan` (TEXT).
3. **`anggota`**:
   - `id` (UUID PK), `user_id` (UUID UNIQUE), `email` (TEXT UNIQUE), `nama` (TEXT), `nim_nidn` (VARCHAR UNIQUE NULL)
   - `role` (`'admin'` | `'dosen'` | `'mahasiswa'`)
   - `prodi_id` (INT FK -> `prodi.id` NULL), `kelas` (`'A'` | `'B'` | `'C'` | NULL)
   - `status_verifikasi` (`'PENDING'` | `'VERIFIED'`), `created_at` (TIMESTAMPTZ)
4. **`kartu_rfid`**: `id` (UUID PK), `uid_kartu` (VARCHAR UNIQUE), `anggota_id` (UUID FK -> `anggota.id` NULL), `keterangan` (TEXT), `created_at` (TIMESTAMPTZ). *(Maksimal 3 kartu per anggota, 1 kartu = 1 anggota).*
5. **`mata_kuliah`**: `id` (SERIAL PK), `prodi_id` (INT FK), `kelas` (`'A'`|`'B'`|`'C'`), `dosen_id` (UUID FK -> `anggota.id` NULL), `ruangan_id` (INT FK -> `ruangan.id` NULL), `nama_matkul` (TEXT), `hari` (INT 1-7, 1=Senin), `jam_mulai` (TIME), `jam_selesai` (TIME), `toleransi_menit` (INT DEFAULT 15), `gambar_url` (TEXT NULL).
6. **`presensi`**: `id` (UUID PK), `anggota_id` (UUID FK), `matkul_id` (INT FK), `tanggal` (DATE), `waktu_masuk` (TIMESTAMPTZ NULL), `waktu_pulang` (TIMESTAMPTZ NULL), `status` (`'HADIR_AWAL'`|`'TEPAT_WAKTU'`|`'TERLAMBAT'`|`'IZIN'`|`'SAKIT'`|`'ALPHA'`), `catatan` (TEXT NULL).
7. **`pengaturan_sistem`**: `id` (`1`), `mode_scan` (`'PRESENSI'` | `'REGISTER_TARGET'` | `'REGISTER_BEBAS'`), `target_anggota_id` (UUID NULL).
8. **View `v_presensi_ringkas`**: `tanggal`, `nama`, `nim_nidn`, `role`, `kode_prodi`, `kelas`, `matkul_id`, `nama_matkul`, `status`, `anggota_id` *(tanpa kolom waktu/detik, hanya hari ini & kemarin, terfilter otomatis sesuai role yang login)*.

## 3. Daftar Fungsi RPC Supabase (Dipanggil via `supabase.rpc(...)`)
- `sinkronisasi_alpha()` — Admin mengisi status `ALPHA` otomatis untuk matkul hari ini yang sudah lewat `jam_selesai`.
- `terapkan_paket_matkul(p_prodi_id INT, p_kelas VARCHAR)` — Admin mengisi 7 matkul standar untuk prodi & kelas tertentu.
- `ubah_status_presensi(p_anggota_id UUID, p_matkul_id INT, p_tanggal DATE, p_status VARCHAR, p_catatan TEXT)` — Admin (ubah mahasiswa/dosen) & Dosen (ubah mahasiswa di matkul ampuannya menjadi `'IZIN'`, `'SAKIT'`, `'ALPHA'`). Dilarang mengubah diri sendiri.
- `hapus_anggota_palsu(p_anggota_id UUID)` — Admin menghapus akun user palsu/iseng secara permanen.

## 4. Alur UI & 3 Menu Wajib (Google OAuth Only)
- **Halaman Login:** Hanya tombol **Login dengan Google** (`supabase.auth.signInWithOAuth({ provider: 'google' })`).
- **User Baru (`status_verifikasi = 'PENDING'`):** Tampilkan form lengkapi profil (`nama`, `nim_nidn`, `prodi_id`, `kelas`) dan status *"Menunggu verifikasi & sinkronisasi kartu RFID oleh Admin"*.
- **Silent Auto-Refresh 5 Detik:** Perbarui data tabel di latar belakang setiap **5 detik** tanpa `location.reload()` (jeda otomatis saat modal/form sedang dibuka).
- **Menu Mahasiswa (`VERIFIED`):**
  1. Riwayat kehadiran hari ini & kemarin pada kelasnya (baca dari `v_presensi_ringkas`, tanpa jam/detik).
  2. Jadwal mata kuliah kelasnya (tampilkan kartu dengan `gambar_url`).
  3. Daftar kartu RFID miliknya (`kartu_rfid`).
- **Menu Dosen (`VERIFIED`):**
  1. Daftar kehadiran mahasiswa pada mata kuliah yang dia ampu (`v_presensi_ringkas`, tanpa jam/detik).
  2. Tombol aksi mengubah status mahasiswa menjadi `IZIN`, `SAKIT`, atau `ALPHA` via `ubah_status_presensi` (tanpa tombol ubah pada baris dirinya sendiri).
  3. Jadwal mengajar miliknya.
- **Menu Admin (`VERIFIED`):**
  1. **Log Presensi Lengkap:** Baca langsung dari tabel `presensi` (tampilkan `waktu_masuk` & `waktu_pulang` lengkap sampai detik), filter prodi/kelas/tanggal, tombol `sinkronisasi_alpha()`, dan ubah status mahasiswa/dosen via `ubah_status_presensi` (kecuali dirinya sendiri).
  2. **Verifikasi User & Sinkronisasi Kartu RFID:** Daftar semua user (`PENDING` & `VERIFIED`), edit data user, hapus user palsu (`hapus_anggota_palsu`), tombol Opsi A (*Pilih User $\rightarrow$ Scan Kartu* via `mode_scan = 'REGISTER_TARGET'`), daftar Opsi B (*Kartu Belum Bertuan* via `mode_scan = 'REGISTER_BEBAS'`), serta **dialog konfirmasi wajib** (*"Apakah data mahasiswa/dosen ini sudah benar?"*) sebelum mengubah status menjadi `VERIFIED`.
  3. **Manajemen Akademik:** CRUD manual `prodi`, `ruangan`, dan `mata_kuliah` (pilih dosen pengampu & ruangan), serta tombol **Terapkan Paket Mata Kuliah** (`terapkan_paket_matkul`).