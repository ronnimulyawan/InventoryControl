-- ============================================================================
-- Stock Accurate: hasil sinkronisasi file export Excel Accurate (tanpa API).
-- Satu baris per SKU per entitas; isi tabel entitas diganti setiap upload
-- file export terbaru. Dipakai untuk kolom "Stock Accurate" di menu Inventory.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.accurate_stock (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity text NOT NULL CHECK (entity IN ('BBB', 'BBT')),
  sku_key text NOT NULL,
  sku_name text NOT NULL,
  unit text NOT NULL DEFAULT '',
  qty numeric NOT NULL DEFAULT 0,
  as_of_date date NULL,
  source_file text NOT NULL DEFAULT '',
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity, sku_key)
);

CREATE INDEX IF NOT EXISTS accurate_stock_entity_idx ON public.accurate_stock (entity);

ALTER TABLE public.accurate_stock ENABLE ROW LEVEL SECURITY;

-- Naikkan versi sinkronisasi realtime (bila fungsi dari migrasi
-- realtime_sync_version tersedia) supaya halaman lain ikut refresh.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'bump_sync_version') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_accurate_stock_sync') THEN
      CREATE TRIGGER trg_accurate_stock_sync
        AFTER INSERT OR UPDATE OR DELETE ON public.accurate_stock
        FOR EACH STATEMENT EXECUTE FUNCTION public.bump_sync_version();
    END IF;
  END IF;
END $$;
