import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { normalizeSkuKey } from '@/lib/accurate-export';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin', 'manager', 'admin-warehouse'];

interface AccurateStockDbError {
  code?: string;
  message?: string;
}

function isMissingTableError(err: AccurateStockDbError | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  if (code === '42P01' || code === 'PGRST205') return true;
  return /accurate_stock/i.test(msg) && /(does not exist|schema cache|not find|could not find)/i.test(msg);
}

function toDateOnly(v: unknown): string {
  if (!v) return '';
  const s = String(v);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

/**
 * GET /api/inventory/accurate-stock?ent=BBB|BBT|ALL
 *
 * Mengembalikan stok Accurate terakhir (hasil upload file export Excel).
 * Jika tabel `accurate_stock` belum dibuat di database (mis. production),
 * mengembalikan { available: false, rows: [], metaByEntity: {} } agar klien
 * bisa memakai penyimpanan lokal perangkat sebagai fallback.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const entParam = (searchParams.get('ent') || 'ALL').toUpperCase();
    const entity: 'BBB' | 'BBT' | 'ALL' =
      entParam === 'BBB' || entParam === 'BBT' ? entParam : 'ALL';

    let query = supabaseAdmin
      .from('accurate_stock')
      .select('entity,sku_key,sku_name,unit,qty,as_of_date,source_file,synced_at');
    if (entity !== 'ALL') query = query.eq('entity', entity);

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({ available: false, rows: [], metaByEntity: {} });
      }
      throw new Error(error.message);
    }

    const rows = (data || []).map((r: Record<string, unknown>) => ({
      entity: String(r.entity || '').toUpperCase(),
      skuKey: String(r.sku_key || ''),
      skuName: String(r.sku_name || ''),
      unit: String(r.unit || ''),
      qty: Number(r.qty) || 0,
      asOfDate: toDateOnly(r.as_of_date),
      sourceFile: String(r.source_file || ''),
      syncedAt: r.synced_at ? String(r.synced_at) : '',
    }));

    const metaByEntity: Record<
      string,
      {
        entity: string;
        asOfDate: string;
        syncedAt: string;
        sourceFile: string;
        count: number;
        totalQty: number;
      }
    > = {};

    for (const row of rows) {
      const m =
        metaByEntity[row.entity] ||
        (metaByEntity[row.entity] = {
          entity: row.entity,
          asOfDate: '',
          syncedAt: '',
          sourceFile: '',
          count: 0,
          totalQty: 0,
        });
      m.count += 1;
      m.totalQty += row.qty;
      if (row.asOfDate && (!m.asOfDate || row.asOfDate > m.asOfDate)) m.asOfDate = row.asOfDate;
      if (row.syncedAt && (!m.syncedAt || row.syncedAt > m.syncedAt)) {
        m.syncedAt = row.syncedAt;
        m.sourceFile = row.sourceFile;
      }
    }

    return NextResponse.json(
      { available: true, rows, metaByEntity },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('Accurate stock GET error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat stock Accurate' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/inventory/accurate-stock
 * Body JSON: { entity, asOfDate, sourceFile, rows: [{ skuName, skuKey?, unit?, qty }], force? }
 *
 * Mengganti seluruh baris stok Accurate untuk entitas tsb dengan data baru.
 * Menolak bila tanggal as-of lebih lama dari data tersimpan (kecuali force).
 */
export async function POST(request: Request) {
  const session = await auth();
  const user = session?.user as { email?: string; role?: string } | undefined;
  if (!user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!user.role || !WRITE_ROLES.includes(user.role)) {
    return NextResponse.json(
      { error: 'Forbidden: hanya Super Admin, Manager, atau Admin Warehouse yang dapat menyimpan Qty Accurate' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const entity = String(body?.entity || '').toUpperCase();
    if (entity !== 'BBB' && entity !== 'BBT') {
      return NextResponse.json({ error: 'Entitas tidak valid (BBB/BBT)' }, { status: 400 });
    }

    const asOfRaw = String(body?.asOfDate || '');
    const asOfDate = /^\d{4}-\d{2}-\d{2}$/.test(asOfRaw) ? asOfRaw : null;
    const sourceFile = String(body?.sourceFile || '').slice(0, 200);
    const force = !!body?.force;

    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const rows: { skuKey: string; skuName: string; unit: string; qty: number }[] = [];
    const seen = new Set<string>();
    for (const r of rawRows) {
      const skuName = String(r?.skuName || '').trim();
      if (!skuName) continue;
      const skuKey = normalizeSkuKey(r?.skuKey || skuName);
      if (!skuKey || seen.has(skuKey)) continue;
      const qty = Number(r?.qty);
      if (!Number.isFinite(qty)) continue;
      seen.add(skuKey);
      rows.push({
        skuKey,
        skuName,
        unit: String(r?.unit || '').trim(),
        qty,
      });
    }
    if (!rows.length) {
      return NextResponse.json(
        { error: 'Tidak ada baris stok Accurate yang valid untuk disimpan' },
        { status: 400 }
      );
    }

    // Cek data tersimpan (sekaligus deteksi tabel belum ada).
    const { data: existing, error: exErr } = await supabaseAdmin
      .from('accurate_stock')
      .select('as_of_date')
      .eq('entity', entity);
    if (exErr) {
      if (isMissingTableError(exErr)) {
        return NextResponse.json({
          ok: false,
          available: false,
          message:
            'Tabel accurate_stock belum ada di database — data akan disimpan di perangkat ini. Jalankan migrasi 20261227000000_accurate_stock.sql agar tersinkron antar perangkat.',
        });
      }
      throw new Error(exErr.message);
    }

    const existingDate = (existing || [])
      .map((r: Record<string, unknown>) => toDateOnly(r.as_of_date))
      .filter(Boolean)
      .sort()
      .pop() || '';

    if (!force && asOfDate && existingDate && asOfDate < existingDate) {
      return NextResponse.json(
        {
          error: `Tanggal file (${asOfDate}) lebih lama dari data tersimpan (${existingDate}).`,
          code: 'OLDER_DATE',
        },
        { status: 409 }
      );
    }

    const del = await supabaseAdmin.from('accurate_stock').delete().eq('entity', entity);
    if (del.error) throw new Error(del.error.message);

    const syncedAt = new Date().toISOString();
    const payload = rows.map((r) => ({
      entity,
      sku_key: r.skuKey,
      sku_name: r.skuName,
      unit: r.unit,
      qty: r.qty,
      as_of_date: asOfDate,
      source_file: sourceFile,
      synced_at: syncedAt,
    }));

    const CHUNK = 500;
    for (let i = 0; i < payload.length; i += CHUNK) {
      const { error: insErr } = await supabaseAdmin
        .from('accurate_stock')
        .insert(payload.slice(i, i + CHUNK));
      if (insErr) throw new Error(insErr.message);
    }

    return NextResponse.json({
      ok: true,
      available: true,
      entity,
      asOfDate,
      count: rows.length,
      totalQty: rows.reduce((s, r) => s + r.qty, 0),
    });
  } catch (error) {
    console.error('Accurate stock POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menyimpan stock Accurate' },
      { status: 500 }
    );
  }
}
