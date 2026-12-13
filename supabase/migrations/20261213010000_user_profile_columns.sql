-- ============================================================================
-- Kolom profil pengguna: NIP & foto (avatar_url)
-- ----------------------------------------------------------------------------
-- Ditampilkan di Profil Pengguna aplikasi Android (Nama, Jabatan/role, NIP,
-- Foto yang dapat diunggah pengguna dan terlihat oleh semua pengguna).
-- Foto disimpan sebagai data URL JPEG terkompresi (±350 KB maks) di avatar_url.
--
-- Jalankan sekali di Supabase SQL Editor (project yang sama dengan aplikasi).
-- Sebelum migrasi dijalankan, API profil tetap berfungsi untuk nama/role dan
-- pembacaan daftar pengguna memakai fallback tanpa kolom ini.
-- ============================================================================

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS nip TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
