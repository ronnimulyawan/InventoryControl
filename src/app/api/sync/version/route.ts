import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0, must-revalidate' };

/** GET /api/sync/version — versi data global untuk deteksi perubahan realtime. */
export async function GET() {
  try {
    const { data, error } = await supabaseAdmin
      .from('sync_state')
      .select('version, updated_at')
      .eq('id', 1)
      .maybeSingle();
    if (error) throw error;
    return NextResponse.json(
      {
        version: String(data?.version ?? '0'),
        updatedAt: data?.updated_at ?? null,
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    return NextResponse.json(
      {
        version: '0',
        error: error instanceof Error ? error.message : 'Gagal membaca versi data',
      },
      { status: 500, headers: NO_STORE }
    );
  }
}
