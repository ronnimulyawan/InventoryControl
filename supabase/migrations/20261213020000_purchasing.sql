-- ============================================================================
-- Modul Purchasing: vendor, gudang tujuan, purchase order & item PO
-- ----------------------------------------------------------------------------
-- Dipakai halaman /purchasing (role: super-admin & purchasing):
--   * vendors            — daftar penerima PO (nama, alamat lengkap, HP, email)
--   * warehouses_dest    — lokasi gudang tujuan (dikelola Super Admin)
--   * purchase_orders    — header PO (snapshot vendor & gudang saat dibuat)
--   * purchase_order_items — baris item PO (qty pesan & harga satuan)
--   * ledger.po_number   — tautan penerimaan barang di Inbound ke nomor PO
--                          (dipakai Actual Order: pesan vs diterima)
--
-- Jalankan sekali di Supabase SQL Editor. Aplikasi tetap berjalan sebelum
-- migrasi ini dijalankan; halaman Purchasing akan menampilkan pesan agar
-- migrasi dijalankan terlebih dahulu.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama_vendor TEXT NOT NULL,
  alamat_lengkap TEXT NOT NULL DEFAULT '',
  nomor_hp TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  penanggung_jawab TEXT NOT NULL DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.warehouses_dest (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama_gudang TEXT NOT NULL UNIQUE,
  alamat TEXT NOT NULL DEFAULT '',
  kota TEXT NOT NULL DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.warehouses_dest (nama_gudang)
SELECT 'Vittoria'
WHERE NOT EXISTS (SELECT 1 FROM public.warehouses_dest WHERE nama_gudang = 'Vittoria');

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number TEXT NOT NULL UNIQUE,
  vendor_id UUID REFERENCES public.vendors(id),
  vendor_nama TEXT NOT NULL,
  vendor_alamat TEXT NOT NULL DEFAULT '',
  vendor_hp TEXT NOT NULL DEFAULT '',
  vendor_email TEXT NOT NULL DEFAULT '',
  gudang_id UUID REFERENCES public.warehouses_dest(id),
  gudang_nama TEXT NOT NULL DEFAULT '',
  tanggal_po DATE NOT NULL DEFAULT CURRENT_DATE,
  catatan TEXT NOT NULL DEFAULT '',
  email_status TEXT NOT NULL DEFAULT 'BELUM'
    CHECK (email_status IN ('BELUM', 'TERKIRIM', 'GAGAL')),
  email_sent_at TIMESTAMPTZ,
  email_note TEXT NOT NULL DEFAULT '',
  dibuat_oleh TEXT NOT NULL DEFAULT '',
  total_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
  total_nilai DECIMAL(16, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  po_number TEXT NOT NULL,
  sku_id TEXT NOT NULL DEFAULT '',
  sku_name TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'Pcs',
  qty_order DECIMAL(12, 2) NOT NULL CHECK (qty_order > 0),
  harga_satuan DECIMAL(16, 2) NOT NULL DEFAULT 0,
  subtotal DECIMAL(16, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_po_items_po ON public.purchase_order_items (po_id);
CREATE INDEX IF NOT EXISTS idx_po_items_number ON public.purchase_order_items (po_number);
CREATE INDEX IF NOT EXISTS idx_po_tanggal ON public.purchase_orders (tanggal_po DESC);

ALTER TABLE public.ledger ADD COLUMN IF NOT EXISTS po_number TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_ledger_po_number
  ON public.ledger (po_number) WHERE po_number <> '';

ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses_dest ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;
-- Aplikasi mengakses tabel ini dari server dengan service_role (bypass RLS).
