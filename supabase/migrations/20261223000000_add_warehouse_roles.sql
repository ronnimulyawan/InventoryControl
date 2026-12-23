-- ============================================================================
-- Tambah role baru pada tabel users:
--   admin-logistic, leader-stockkeeper, leader-inbound, telesales-admin,
--   packing-checker
-- ============================================================================

ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users
  ADD CONSTRAINT users_role_check
  CHECK (role IN (
    'super-admin',
    'manager',
    'operator',
    'purchasing',
    'admin-warehouse',
    'picker',
    'outlet',
    'admin-logistic',
    'leader-stockkeeper',
    'leader-inbound',
    'telesales-admin',
    'packing-checker'
  ));
