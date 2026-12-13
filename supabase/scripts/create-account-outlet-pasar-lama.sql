-- ============================================================================
-- Akun Outlet: Pasar Lama
-- ----------------------------------------------------------------------------
-- Jalankan SEKALI di Supabase SQL Editor (project yang sama dengan aplikasi).
-- Membuat (bila belum ada):
--   1) Outlet "Pasar Lama"
--   2) Akun login role 'outlet' yang terikat ke outlet tersebut
--
-- PENTING: entitas default di bawah adalah BBT. Bila Pasar Lama termasuk
-- entitas BBB, ganti 'BBT' menjadi 'BBB' pada statement INSERT outlet pertama
-- sebelum menjalankan skrip ini.
--
-- Setelah berjalan, akun dapat langsung dipakai login:
--   Email    : outlet.pasarlama@bangor.id
--   Password : Bangor-d2cb2716
-- (Minta pengguna mengganti password setelah login pertama bila diinginkan,
--  melalui Super Admin di Manajemen Pengguna → Reset Password.)
-- ============================================================================

-- 1) Outlet Pasar Lama (idempotent)
INSERT INTO public.outlets (nama_outlet, entitas, alamat, pic, nomor_hp, aktif)
VALUES ('Pasar Lama', 'BBT', '', '', '', TRUE)
ON CONFLICT (nama_outlet, entitas) DO UPDATE SET aktif = TRUE;

-- 2) Akun outlet terikat ke outlet Pasar Lama (hanya dibuat bila email belum ada)
INSERT INTO public.users (email, password_hash, name, role, entity, outlet_id)
SELECT
  'outlet.pasarlama@bangor.id',
  '$2b$10$0PFTdIkTqz5Rj83egD3Vme8yH0eTSrLXVrn9xq/fFJXnm/nO0GOCG',
  'Outlet Pasar Lama',
  'outlet',
  NULL,
  o.id
FROM public.outlets o
WHERE o.nama_outlet = 'Pasar Lama'
  AND NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.email = 'outlet.pasarlama@bangor.id'
  );

-- 3) Bila akun email tersebut sudah terlanjur ada: ikatkan ke outlet & role outlet
UPDATE public.users u
SET role = 'outlet',
    outlet_id = o.id,
    name = 'Outlet Pasar Lama'
FROM public.outlets o
WHERE u.email = 'outlet.pasarlama@bangor.id'
  AND o.nama_outlet = 'Pasar Lama';

-- Verifikasi hasil (jalankan terpisah bila ingin memeriksa):
-- SELECT email, name, role FROM public.users WHERE email = 'outlet.pasarlama@bangor.id';
-- SELECT id, nama_outlet, entitas, aktif FROM public.outlets WHERE nama_outlet = 'Pasar Lama';
