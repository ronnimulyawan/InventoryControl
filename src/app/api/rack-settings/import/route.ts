import { NextResponse } from 'next/server';
import { getWarehouse, getRackStockTotals } from '@/lib/db';
import { supabaseAdmin } from '@/lib/supabase';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin', 'manager'];
const VALID_ZONES = ['RACKING', 'FLOOR', 'CONTAINER', 'FREEZER'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: hanya Super Admin dan Manager yang dapat mengimpor rak';
  }
  return null;
}

function inferEntitas(rackId: string): 'BBB' | 'BBT' {
  const r = rackId.toUpperCase();
  if (/^(A02|FLOOR.?B|C-[CD]|FR2)/.test(r)) return 'BBB';
  return 'BBT';
}

/**
 * POST /api/rack-settings/import  (multipart/form-data: file, entity?)
 *
 * Impor/Upsert rak dari Excel. Format kolom (baris pertama = header):
 *   Nomor Rak | Jenis Lokasi | Entitas | Status | Batas Qty
 * "Nomor Rak" wajib. Rak yang sudah ada akan diperbarui (kecuali bila
 * entitasnya diubah saat rak masih berisi stok — baris tersebut ditolak).
 * Khusus Super Admin & Manager.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: 'File Excel wajib diunggah' }, { status: 400 });
    }

    const XLSX = await import('xlsx');
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' }) as any[][];

    if (jsonData.length < 2) {
      return NextResponse.json(
        { error: 'File Excel kosong atau hanya berisi header' },
        { status: 400 }
      );
    }

    const headers = jsonData[0] as string[];
    const findCol = (...names: string[]): number => {
      for (const n of names) {
        const idx = headers.findIndex(
          (c) => String(c ?? '').trim().toLowerCase() === n.toLowerCase()
        );
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const idxRack = findCol('Nomor Rak', 'Rak', 'Rack', 'Rack_ID');
    const idxJenis = findCol('Jenis Lokasi', 'Zona', 'Jenis', 'Location Type');
    const idxEnt = findCol('Entitas', 'Entity');
    const idxStatus = findCol('Status');
    const idxMax = findCol('Batas Qty', 'Max Qty', 'Batas', 'MaxQty');

    if (idxRack < 0) {
      return NextResponse.json(
        {
          error:
            'Header tidak valid. Kolom "Nomor Rak" wajib ada. Format: Nomor Rak | Jenis Lokasi | Entitas | Status | Batas Qty',
        },
        { status: 400 }
      );
    }

    const [warehouse, totals] = await Promise.all([
      getWarehouse(),
      getRackStockTotals(),
    ]);
    const existingByLower = new Map(warehouse.map((w) => [w.rackId.toLowerCase(), w]));

    let created = 0;
    let updated = 0;
    const errors: Array<{ row: number; rackId: string; reason: string }> = [];

    for (let i = 1; i < jsonData.length; i++) {
      const row = jsonData[i] as any[];
      const rowNum = i + 1;
      const rackId = String(row[idxRack] ?? '').trim();
      if (!rackId) continue; // blank row

      const jenisRaw =
        idxJenis >= 0 ? String(row[idxJenis] ?? '').trim().toUpperCase() : '';
      const jenisLokasi = jenisRaw || 'RACKING';
      if (!VALID_ZONES.includes(jenisLokasi)) {
        errors.push({
          row: rowNum,
          rackId,
          reason: `Jenis lokasi "${jenisRaw}" tidak valid (pilih: ${VALID_ZONES.join(', ')})`,
        });
        continue;
      }

      const entRaw =
        idxEnt >= 0 ? String(row[idxEnt] ?? '').trim().toUpperCase() : '';
      const entitas: 'BBB' | 'BBT' =
        entRaw === 'BBB' || entRaw === 'BBT' ? entRaw : inferEntitas(rackId);

      const statusRaw =
        idxStatus >= 0 ? String(row[idxStatus] ?? '').trim().toLowerCase() : '';
      const status =
        statusRaw === 'nonaktif' || statusRaw === 'inactive' || statusRaw === 'tidak aktif'
          ? 'Nonaktif'
          : 'Active';

      let maxQty: number | null = null;
      if (idxMax >= 0) {
        const rawMax = String(row[idxMax] ?? '').trim();
        if (rawMax !== '') {
          const n = Number(rawMax);
          if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
            errors.push({
              row: rowNum,
              rackId,
              reason: 'Batas Qty harus bilangan bulat >= 0 atau kosong',
            });
            continue;
          }
          maxQty = n;
        }
      }

      const existing = existingByLower.get(rackId.toLowerCase());
      if (existing && existing.entitas !== entitas) {
        const currentQty = totals.get(existing.rackId) || 0;
        if (currentQty !== 0) {
          errors.push({
            row: rowNum,
            rackId,
            reason: `Entitas rak tidak dapat diubah (rak berisi stok ${currentQty}, entitas saat ini ${existing.entitas})`,
          });
          continue;
        }
      }

      const payload = {
        rack_id: existing ? existing.rackId : rackId,
        jenis_lokasi: jenisLokasi,
        entitas,
        status,
        max_qty: maxQty,
      };
      const { error } = await supabaseAdmin
        .from('physical_warehouse')
        .upsert(payload, { onConflict: 'rack_id' });
      if (error) {
        errors.push({ row: rowNum, rackId, reason: error.message });
        continue;
      }
      if (existing) updated += 1;
      else created += 1;
    }

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'UPDATE',
        entity: 'physical_warehouse',
        recordId: 'rack-import',
        newValues: { created, updated, errors: errors.length },
      });
    } catch (auditErr) {
      console.error('Rack import audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({ success: true, created, updated, errors });
  } catch (error) {
    console.error('Rack import error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal mengimpor rak' },
      { status: 500 }
    );
  }
}
