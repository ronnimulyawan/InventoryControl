import { NextResponse } from 'next/server';
import { getLedger, getCatalog, getWarehouse, appendLedgerEntry, ensureRackExists, CatalogEntry, EntityFilter } from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: hanya Super Admin yang dapat mengimpor inventory';
  }
  return null;
}

/**
 * Parse an Excel expiry cell into a local calendar date (YYYY-MM-DD).
 * Returns '' for empty, null for unparseable (caller rejects the row).
 */
function parseExpiryCell(raw: unknown): string | null {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return null;
    return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(raw.getDate()).padStart(2, '0')}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date (epoch 1899-12-30 UTC).
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000);
    if (isNaN(d.getTime())) return null;
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  const s = String(raw).trim();
  if (s === '' || s === '-') return '';
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * POST /api/inventory/import  (multipart/form-data: file, entity?)
 *
 * Impor stok fisik (physical count) dari Excel lalu buat entry penyesuaian
 * ledger agar qty sistem sama dengan qty fisik per lot.
 *
 * Format Excel (baris pertama = header):
 *   Nama Barang | Rak | Tanggal Kadaluwarsa | Qty Fisik
 *
 * Kolom "Nama Barang" dan "Qty Fisik" wajib ada.
 * Untuk setiap baris: selisih = Qty Fisik - qty sistem saat ini
 * (per SKU + Rak + Tanggal Kadaluwarsa). Jika selisih != 0, append
 * 1 entry ledger penyesuaian dengan remarks "IMPORT_INVENTORY".
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const entParam = formData.get('entity') as string | null;

    if (!file) {
      return NextResponse.json({ error: 'File Excel wajib diunggah' }, { status: 400 });
    }

    const entity: EntityFilter =
      entParam === 'BBB' || entParam === 'BBT' || entParam === 'ALL' ? entParam : 'ALL';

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
        const idx = headers.findIndex((c) => String(c ?? '').trim().toLowerCase() === n.toLowerCase());
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const idxSku = findCol('Nama Barang', 'SKU', 'Nama', 'SKU Name');
    const idxRack = findCol('Rak', 'Rack', 'Rack_ID', 'Nomor Rak');
    const idxExp = findCol('Tanggal Kadaluwarsa', 'Expired Date', 'Exp Date', 'Kadaluwarsa');
    const idxQty = findCol('Qty Fisik', 'Qty', 'Qty Fisik SOH', 'Jumlah', 'QTY');
    const idxEnt = findCol('Entitas', 'Entity');

    if (idxSku < 0 || idxRack < 0 || idxQty < 0) {
      return NextResponse.json(
        {
          error:
            'Header tidak valid. Kolom "Nama Barang", "Rak", dan "Qty Fisik" wajib ada. Format: Nama Barang | Rak | Tanggal Kadaluwarsa | Qty Fisik',
        },
        { status: 400 }
      );
    }

    const [ledger, catalog, warehouse] = await Promise.all([
      getLedger(),
      getCatalog(),
      getWarehouse(),
    ]);
    const catalogByName = new Map<string, CatalogEntry[]>();
    for (const c of catalog) {
      const k = c.namaBarang.trim().toLowerCase();
      const arr = catalogByName.get(k) || [];
      arr.push(c);
      catalogByName.set(k, arr);
    }
    const rackByLowerId = new Map(warehouse.map((w) => [w.rackId.toLowerCase(), w]));

    // Qty sistem saat ini per (sku|rack|expiry), rack case-insensitive.
    const sysQty = new Map<string, number>();
    for (const e of ledger) {
      const key = `${e.skuName.trim().toLowerCase()}|${e.entitas}|${e.rackId.toLowerCase()}|${e.expiredDate || ''}`;
      sysQty.set(key, (sysQty.get(key) || 0) + e.qtyIn);
    }

    let imported = 0;
    let adjusted = 0;
    let racksCreated = 0;
    const errors: Array<{ row: number; sku: string; reason: string }> = [];

    for (let i = 1; i < jsonData.length; i++) {
      const row = jsonData[i] as any[];
      const skuName = String(row[idxSku] ?? '').trim();
      if (!skuName) continue;

      const rowNum = i + 1;

      // Rack is required. Unknown racks are auto-registered below (once the
      // SKU entity is known) so a fresh warehouse bootstraps from the file.
      const rackInput = String(row[idxRack] ?? '').trim();
      if (!rackInput) {
        errors.push({ row: rowNum, sku: skuName, reason: 'Rak wajib diisi' });
        continue;
      }
      let rack = rackByLowerId.get(rackInput.toLowerCase());
      let rackId = rack?.rackId ?? rackInput;

      // Strict physical qty: blank/text/negative are errors, never zero.
      const qtyStr = String(row[idxQty] ?? '').trim();
      const qtyFisik = qtyStr === '' ? NaN : Number(qtyStr.replace(/[^\d.-]/g, ''));
      if (!Number.isFinite(qtyFisik) || qtyFisik < 0) {
        errors.push({
          row: rowNum,
          sku: skuName,
          reason: 'Qty Fisik tidak valid (harus angka >= 0)',
        });
        continue;
      }

      // Strict expiry parse to a local calendar date (YYYY-MM-DD).
      const expiredDate = parseExpiryCell(idxExp >= 0 ? row[idxExp] : '');
      if (expiredDate === null) {
        errors.push({ row: rowNum, sku: skuName, reason: 'Tanggal kedaluwarsa tidak valid' });
        continue;
      }

      // Resolve SKU considering dual-entity names: prefer the file's own
      // Entitas column, then the rack's entity, then the import filter.
      const candidates = catalogByName.get(skuName.trim().toLowerCase()) || [];
      const fileEntRaw =
        idxEnt >= 0 ? String(row[idxEnt] ?? '').trim().toUpperCase() : '';
      const fileEnt = fileEntRaw === 'BBB' || fileEntRaw === 'BBT' ? fileEntRaw : '';
      const rackEntHint = rack?.entitas;
      const cat =
        (fileEnt ? candidates.find((c) => c.entitas === fileEnt) : undefined) ||
        (rackEntHint ? candidates.find((c) => c.entitas === rackEntHint) : undefined) ||
        (entity !== 'ALL' ? candidates.find((c) => c.entitas === entity) : undefined) ||
        candidates[0];
      if (!cat) {
        errors.push({
          row: rowNum,
          sku: skuName,
          reason: fileEnt
            ? `SKU tidak ditemukan untuk entitas ${fileEnt} di katalog`
            : 'SKU tidak ditemukan di katalog',
        });
        continue;
      }

      const entitas: 'BBB' | 'BBT' = cat.entitas === 'BBT' ? 'BBT' : 'BBB';
      if (!rack) {
        try {
          rack = await ensureRackExists(rackInput, entitas);
          rackByLowerId.set(rackInput.toLowerCase(), rack);
          rackId = rack.rackId;
          racksCreated += 1;
        } catch (err) {
          errors.push({
            row: rowNum,
            sku: skuName,
            reason: `Gagal membuat rak baru ${rackInput}: ${err instanceof Error ? err.message : String(err)}`,
          });
          continue;
        }
      } else if (rack.entitas !== entitas) {
        errors.push({
          row: rowNum,
          sku: skuName,
          reason: `Entitas rak ${rackId} (${rack.entitas}) tidak sesuai SKU (${entitas})`,
        });
        continue;
      }
      if (entity !== 'ALL' && entitas !== entity) {
        errors.push({ row: rowNum, sku: skuName, reason: `SKU bukan entitas ${entity}` });
        continue;
      }

      const key = `${skuName.trim().toLowerCase()}|${entitas}|${rackId.toLowerCase()}|${expiredDate}`;
      const current = sysQty.get(key) || 0;
      const diff = qtyFisik - current;

      if (diff !== 0) {
        try {
          await appendLedgerEntry({
            skuName: cat.namaBarang,
            rackId,
            qtyIn: diff,
            expiredDate: expiredDate || undefined,
            sjNumber: '',
            remarks: 'IMPORT_INVENTORY',
            entitas,
          });
          sysQty.set(key, qtyFisik);
          adjusted += 1;
        } catch (err) {
          errors.push({
            row: rowNum,
            sku: skuName,
            reason: `Gagal menyimpan penyesuaian: ${err instanceof Error ? err.message : String(err)}`,
          });
          continue;
        }
      }

      imported += 1;
    }

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'UPDATE',
        entity: 'ledger',
        recordId: 'inventory-import',
        newValues: {
          imported,
          adjusted,
          racksCreated,
          errors: errors.length,
          entity,
        },
      });
    } catch (auditErr) {
      console.error('Import audit log failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      imported,
      adjusted,
      racksCreated,
      errors,
    });
  } catch (error) {
    console.error('Inventory import error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal mengimpor inventory' },
      { status: 500 }
    );
  }
}
