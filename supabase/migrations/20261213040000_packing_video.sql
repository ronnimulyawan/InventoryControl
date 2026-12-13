-- ============================================================================
-- Packing List: kolom video packing (wajib sebelum submit/terkirim)
-- ----------------------------------------------------------------------------
-- Menyimpan video packing sebagai data URL (base64) agar dapat ditampilkan
-- dan divalidasi sebelum packing list ditandai TERKIRIM.
-- Jalankan sekali di Supabase SQL Editor.
-- ============================================================================

ALTER TABLE public.packing_lists ADD COLUMN IF NOT EXISTS video_url TEXT;
