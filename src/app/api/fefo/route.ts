import { NextResponse } from 'next/server';
import { getFefoLots, EntityFilter } from '@/lib/google-sheets';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = Math.min(500, Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50));
    const entParam = searchParams.get('ent')?.toUpperCase();
    const entity: EntityFilter = (entParam === 'BBB' || entParam === 'BBT' || entParam === 'ALL') ? entParam : 'ALL';

    const lots = await getFefoLots(limit, entity);
    return NextResponse.json(lots);
  } catch (error) {
    console.error('FEFO API error:', error);
    return NextResponse.json({ error: 'Gagal memuat data FEFO' }, { status: 500 });
  }
}