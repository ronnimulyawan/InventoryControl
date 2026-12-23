import { NextRequest, NextResponse } from 'next/server';
import type { EntityFilter } from '@/lib/google-sheets';
import { supabaseAdmin } from '@/lib/supabase';

export async function GET(request: NextRequest) {
  const stream = new TransformStream();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();

  const { searchParams } = new URL(request.url);
  const entParam = searchParams.get('ent')?.toUpperCase();
  const entity: EntityFilter = (entParam === 'BBB' || entParam === 'BBT' || entParam === 'ALL') ? entParam : 'BBB';

  const getDashboardData = async () => {
    const { getFullDashboard } = await import('@/lib/google-sheets');
    return await getFullDashboard(entity);
  };

  const send = async (data: unknown) => {
    await writer.write(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
  };

  const getSyncVersion = async (): Promise<string | null> => {
    try {
      const { data } = await supabaseAdmin
        .from('sync_state')
        .select('version')
        .eq('id', 1)
        .maybeSingle();
      return data?.version != null ? String(data.version) : null;
    } catch {
      return null;
    }
  };

  let lastVersion = await getSyncVersion();
  const initial = await getDashboardData();
  await send(initial);

  let tick = 0;
  const interval = setInterval(async () => {
    try {
      tick++;
      const version = await getSyncVersion();
      if (version !== null) {
        if (version === lastVersion) return;
        lastVersion = version;
      } else if (tick % 4 !== 0) {
        // Fallback bila tabel sync_state belum tersedia: cek tiap ~10 detik.
        return;
      }
      const data = await getDashboardData();
      await send(data);
    } catch (e) {
      console.error('SSE Error:', e);
    }
  }, 2500);

  // Clean up on disconnect
  request.signal.onabort = () => {
    clearInterval(interval);
    writer.close();
  };

  return new Response(stream.readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}