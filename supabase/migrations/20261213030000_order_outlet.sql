-- ============================================================================
-- Order Outlet: master outlet, Delivery Order (DO), packing list, tautan picking
-- ----------------------------------------------------------------------------
-- Alur: Outlet membuat request order → terbit nomor DO (status MENUNGGU)
--       → Admin generate di Request Order → Picking List (FEFO) di Picking
--         List Generator (status DO: DIPROSES)
--       → Picker mencentang item yang disiapkan → Generate Packing List
--         (status DO: SELESAI, picking: CONFIRMED)
--
-- Jalankan sekali di Supabase SQL Editor. Checklist picker memakai kolom
-- qty_picked/status picking_list_items yang sudah ada. Kolom do_number &
-- outlet_nama pada picking_list bersifat best-effort (fallback dipertahankan
-- aplikasi bila belum ada).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.outlets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama_outlet TEXT NOT NULL,
  entitas TEXT NOT NULL CHECK (entitas IN ('BBB', 'BBT')),
  alamat TEXT NOT NULL DEFAULT '',
  pic TEXT NOT NULL DEFAULT '',
  nomor_hp TEXT NOT NULL DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (nama_outlet, entitas)
);

INSERT INTO public.outlets (nama_outlet, entitas) VALUES
  ('Ciputat Cirendeu', 'BBT'),
  ('Cinere', 'BBT'),
  ('Ciawi Bogor', 'BBT'),
  ('Cibadak', 'BBB'),
  ('Metland Cikarang', 'BBB'),
  ('Larangan Indah', 'BBB')
ON CONFLICT (nama_outlet, entitas) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  do_number TEXT NOT NULL UNIQUE,
  outlet_id UUID REFERENCES public.outlets(id),
  outlet_nama TEXT NOT NULL,
  entitas TEXT NOT NULL CHECK (entitas IN ('BBB', 'BBT')),
  status TEXT NOT NULL DEFAULT 'MENUNGGU'
    CHECK (status IN ('MENUNGGU', 'DIPROSES', 'SELESAI')),
  catatan TEXT NOT NULL DEFAULT '',
  dibuat_oleh TEXT NOT NULL DEFAULT '',
  total_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.delivery_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  do_id UUID NOT NULL REFERENCES public.delivery_orders(id) ON DELETE CASCADE,
  do_number TEXT NOT NULL,
  sku_id TEXT NOT NULL DEFAULT '',
  sku_name TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'Pcs',
  qty_order DECIMAL(12, 2) NOT NULL CHECK (qty_order > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.packing_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  packing_number TEXT NOT NULL UNIQUE,
  do_number TEXT NOT NULL DEFAULT '',
  picking_list_no TEXT NOT NULL DEFAULT '',
  outlet_id UUID REFERENCES public.outlets(id),
  outlet_nama TEXT NOT NULL DEFAULT '',
  entitas TEXT NOT NULL DEFAULT 'BBB',
  status TEXT NOT NULL DEFAULT 'SIAP_KIRIM'
    CHECK (status IN ('SIAP_KIRIM', 'TERKIRIM')),
  dibuat_oleh TEXT NOT NULL DEFAULT '',
  total_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.packing_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  packing_id UUID NOT NULL REFERENCES public.packing_lists(id) ON DELETE CASCADE,
  packing_number TEXT NOT NULL,
  sku_name TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'Pcs',
  qty_picked DECIMAL(12, 2) NOT NULL DEFAULT 0,
  rack_id TEXT NOT NULL DEFAULT '',
  expired_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_do_outlet ON public.delivery_orders (outlet_id);
CREATE INDEX IF NOT EXISTS idx_do_status ON public.delivery_orders (status);
CREATE INDEX IF NOT EXISTS idx_do_items_do ON public.delivery_order_items (do_id);
CREATE INDEX IF NOT EXISTS idx_packing_do ON public.packing_lists (do_number);
CREATE INDEX IF NOT EXISTS idx_packing_items_packing ON public.packing_list_items (packing_id);

-- Tautan picking list ke DO (best-effort; aplikasi tetap jalan tanpa kolom ini)
ALTER TABLE public.picking_list ADD COLUMN IF NOT EXISTS do_number TEXT NOT NULL DEFAULT '';
ALTER TABLE public.picking_list ADD COLUMN IF NOT EXISTS outlet_nama TEXT NOT NULL DEFAULT '';

-- Akun outlet terikat ke satu outlet (ditentukan Super Admin saat membuat akun)
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS outlet_id UUID REFERENCES public.outlets(id);

ALTER TABLE public.outlets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packing_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packing_list_items ENABLE ROW LEVEL SECURITY;
-- Aplikasi mengakses tabel ini dari server dengan service_role (bypass RLS).
