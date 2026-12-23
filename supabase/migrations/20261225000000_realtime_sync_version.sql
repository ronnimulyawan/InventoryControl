-- ============================================================================
-- Realtime sync version: satu angka versi yang naik otomatis setiap ada
-- perubahan data operasional di database. Dipakai aplikasi (web & Android)
-- untuk mendeteksi perubahan dan memuat ulang data secara otomatis.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.sync_state (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.sync_state (id, version)
VALUES (1, 1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.sync_state ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.bump_sync_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.sync_state
    SET version = version + 1,
        updated_at = NOW()
    WHERE id = 1;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ledger',
    'stock_opname',
    'stock_opname_history',
    'physical_warehouse',
    'catalog',
    'picking_list',
    'picking_list_items',
    'packing_lists',
    'packing_list_items',
    'delivery_orders',
    'delivery_order_items',
    'outlets',
    'purchase_orders',
    'purchase_order_items',
    'vendors',
    'rack_labels',
    'users',
    'warehouses_dest'
  ] LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_sync_%s ON public.%I', t, t);
      EXECUTE format(
        'CREATE TRIGGER trg_sync_%s AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.bump_sync_version()',
        t, t
      );
    END IF;
  END LOOP;
END $$;
