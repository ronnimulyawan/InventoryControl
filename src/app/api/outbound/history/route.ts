import { NextResponse } from 'next/server';
import { getPickingListRows, EntityFilter } from '@/lib/db';

export const dynamic = 'force-dynamic';

export interface OutboundTransaction {
  pickingListNo: string;
  roNumber: string;
  customer: string;
  branch: string;
  doNumber: string;
  outletNama: string;
  cluster: string;
  entitas: string;
  status: string;
  date: string;
  items: Array<{
    skuName: string;
    rackId: string;
    qty: number;
    expiredDate: string;
    status: string;
    zone?: string;
    sequence?: number;
  }>;
  totalItems: number;
  totalQty: number;
}

/**
 * GET /api/outbound/history?ent=BBB|BBT|ALL&from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Daftar outbound yang SUDAH SELESAI (hasil submit Picking List Generator
 * yang berhasil diselesaikan). Data diambil dari tabel picking_list +
 * picking_list_items melalui getPickingListRows(), dikelompokkan per
 * Picking List No, dan difilter berdasarkan rentang tanggal.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const entParam = searchParams.get('ent')?.toUpperCase();
    const valid = ['BBB', 'BBT', 'ALL'] as const;
    const entity: EntityFilter = valid.includes(entParam as any)
      ? (entParam as EntityFilter)
      : 'ALL';
    const from = searchParams.get('from') || '';
    const to = searchParams.get('to') || '';

    const rows = await getPickingListRows();

    let filtered =
      entity === 'ALL' ? rows : rows.filter((r) => r.entitas === entity);

    // Filter by date range (based on picking list timestamp / roDate).
    const fromMs = from ? new Date(from + 'T00:00:00').getTime() : NaN;
    const toMs = to ? new Date(to + 'T23:59:59').getTime() : NaN;
    if (!isNaN(fromMs) || !isNaN(toMs)) {
      filtered = filtered.filter((r) => {
        const tsStr = r.timestamp || r.roDate;
        if (!tsStr) return false;
        const t = new Date(tsStr).getTime();
        if (isNaN(t)) return false;
        if (!isNaN(fromMs) && t < fromMs) return false;
        if (!isNaN(toMs) && t > toMs) return false;
        return true;
      });
    }

    // Group by picking list number.
    const groups = new Map<string, OutboundTransaction>();

    for (const row of filtered) {
      const no = row.pickingListNo || 'UNKNOWN';
      let tx = groups.get(no);
      if (!tx) {
        tx = {
          pickingListNo: no,
          roNumber: row.roNumber || '',
          customer: row.customer || '',
          branch: row.branch || '',
          doNumber: row.doNumber || '',
          outletNama: row.outletNama || row.customer || '',
          cluster: row.cluster || '',
          entitas: row.entitas,
          status: row.status || 'COMPLETED',
          date: row.timestamp || row.roDate || '',
          items: [],
          totalItems: 0,
          totalQty: 0,
        };
        groups.set(no, tx);
      }
      tx.items.push({
        skuName: row.skuName,
        rackId: row.rackId,
        qty: row.qtyPick,
        expiredDate: row.expiredDate || '-',
        status: row.status || '',
        zone: row.zone || '',
        sequence: row.sequence || 0,
      });
      tx.totalQty += row.qtyPick;
    }

    const transactions = Array.from(groups.values()).map((tx) => ({
      ...tx,
      totalItems: tx.items.length,
    }));

    // Newest first.
    transactions.sort((a, b) => b.date.localeCompare(a.date));

    const totals = {
      transactionCount: transactions.length,
      totalQty: transactions.reduce((s, t) => s + t.totalQty, 0),
      totalItems: transactions.reduce((s, t) => s + t.totalItems, 0),
    };

    return NextResponse.json({ entity, transactions, totals });
  } catch (error) {
    console.error('Outbound history API error:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil riwayat outbound' },
      { status: 500 }
    );
  }
}
