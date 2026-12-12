-- ============================================================================
-- Arsip harian Stock Opname
-- ----------------------------------------------------------------------------
-- Tabel utama stock_opname unik per (rack_id, sku_name, entitas) sehingga
-- input hari baru menimpa baris hari sebelumnya. Tabel ini menyimpan satu
-- baris per rak+SKU+entitas per TANGGAL, sehingga riwayat opname setiap
-- tanggal tetap bisa dicari dan diunduh meski SOH hari berjalan ter-reset.
--
-- Jalankan sekali di Supabase SQL Editor (project yang sama dengan aplikasi).
-- Aplikasi tetap berjalan tanpa migrasi ini: arsip bersifat best-effort dan
-- pencarian riwayat turun ke tabel utama.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.stock_opname_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rack_id TEXT NOT NULL,
  sku_name TEXT NOT NULL,
  qty_sistem DECIMAL(12, 2) NOT NULL DEFAULT 0,
  qty_fisik_soh DECIMAL(12, 2) NOT NULL DEFAULT 0,
  variance DECIMAL(12, 2) NOT NULL DEFAULT 0,
  selisih_rp DECIMAL(16, 2) NOT NULL DEFAULT 0,
  tolerance_status TEXT CHECK (tolerance_status IN ('Akurat', 'Toleransi', 'Selisih')) DEFAULT 'Akurat',
  akurasi_pct DECIMAL(5, 2) NOT NULL DEFAULT 100,
  tanggal_opname DATE NOT NULL,
  petugas TEXT,
  catatan TEXT,
  entitas TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (rack_id, sku_name, entitas, tanggal_opname)
);

CREATE INDEX IF NOT EXISTS idx_opname_history_tanggal
  ON public.stock_opname_history (tanggal_opname DESC);
CREATE INDEX IF NOT EXISTS idx_opname_history_entitas
  ON public.stock_opname_history (entitas);

ALTER TABLE public.stock_opname_history ENABLE ROW LEVEL SECURITY;

-- Aplikasi mengakses tabel ini dari server dengan service_role (bypass RLS),
-- jadi tidak ada policy anon/authenticated yang diperlukan.

-- Backfill: salin hitungan yang masih tersimpan di tabel utama sebagai
-- riwayat tanggalnya masing-masing.
INSERT INTO public.stock_opname_history (
  rack_id, sku_name, qty_sistem, qty_fisik_soh, variance, selisih_rp,
  tolerance_status, akurasi_pct, tanggal_opname, petugas, catatan, entitas
)
SELECT
  rack_id, sku_name, qty_sistem, qty_fisik_soh, variance,
  COALESCE(selisih_rp, 0), tolerance_status, akurasi_pct,
  tanggal_opname, petugas, catatan, entitas::text
FROM public.stock_opname
ON CONFLICT (rack_id, sku_name, entitas, tanggal_opname) DO NOTHING;
