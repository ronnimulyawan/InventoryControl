-- Persist picking-list document details so Excel export prints the real
-- RO header (number/customer/branch/date) and the allocated picking path
-- (zone + sequence per line) instead of blanks/fabricated order.
ALTER TABLE public.picking_list
  ADD COLUMN IF NOT EXISTS ro_number TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS customer TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS branch TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS ro_date DATE;

ALTER TABLE public.picking_list_items
  ADD COLUMN IF NOT EXISTS zone TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS sequence INTEGER;

COMMENT ON COLUMN public.picking_list.ro_number IS 'RO Number from outbound confirm';
COMMENT ON COLUMN public.picking_list_items.zone IS 'Warehouse zone of the pick point';
COMMENT ON COLUMN public.picking_list_items.sequence IS 'Picking sequence (walking path order)';

CREATE INDEX IF NOT EXISTS idx_picking_items_pl_seq
  ON public.picking_list_items (picking_list_id, sequence);
