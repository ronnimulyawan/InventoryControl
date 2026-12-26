import { supabaseAdmin } from './supabase';
import { calculateInventoryMetrics, CalculatorResult } from './inventory-calculator';
import { filterActiveSkus } from './warehouse-optimization';
import { jakartaDateKey, isOpnameForDate, normalizeOpnameDate } from './opname-daily';
import { normalizeUnitCost } from './currency-input';

// ============================================================================
// SUPABASE DATA LAYER
// ============================================================================
// This module is the single source of truth for all inventory data. It was
// migrated from Google Sheets (see scripts/migrate-to-supabase.mjs) and keeps
// the exact same exported API so that API routes and components need no change.
//
// Tables:
//   catalog            - SKU master data
//   physical_warehouse - Rack layout
//   ledger             - Transaction log (source of truth; +/- qty_in)
//   stock_opname       - Physical count (SOH)
//   rack_labels        - Label print references
//   picking_list       - Outbound picking headers
//   picking_list_items - Outbound picking rows
//   users              - Auth + roles
// ============================================================================

export type EntityFilter = 'BBB' | 'BBT' | 'ALL';

export interface CalculatorSummary {
  kritisCount: number;
  amanCount: number;
  overstockCount: number;
  totalInventoryValue: number;
  totalSaranOrderValue: number;
  topKritis: Array<{
    skuName: string;
    doi: string;
    coverageDays: string;
    entitas: string;
  }>;
}

// Legacy alias kept so imports such as `import { SHEETS } from '@/lib/google-sheets'`
// do not break. No longer used for actual reads/writes.
export const SHEETS = {
  CATALOG: 'catalog',
  WAREHOUSE: 'physical_warehouse',
  LEDGER: 'ledger',
  STOCK_OPNAME: 'stock_opname',
  RACK_LABELS: 'rack_labels',
  USERS: 'users',
  PICKING_LIST: 'picking_list',
  LEGACY_INVENTORY: 'catalog',
  LEGACY_INBOUND: 'ledger',
  LEGACY_DASHBOARD: 'catalog',
  LEGACY_MASTER: 'catalog',
} as const;

// ============================================================================
// HELPERS
// ============================================================================

function _str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

function _num(v: unknown): number {
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

/** Parse a value to a number, falling back to `fallback` when null/undefined/NaN. */
function _numOr(v: unknown, fallback: number): number {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return isNaN(n) ? fallback : n;
}

function _entity(v: unknown): 'BBB' | 'BBT' {
  const s = String(v || '').trim().toUpperCase();
  return s === 'BBT' ? 'BBT' : 'BBB';
}

/**
 * Normalize a DB date/timestamp value into a YYYY-MM-DD string.
 * Returns '' for null/invalid values so downstream formatting can show '-'.
 */
function toDateOnly(v: unknown): string {
  if (!v) return '';
  const s = String(v);
  // Already ISO date or timestamp — take the date portion.
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

/**
 * Number of rows PostgREST returns per request. Supabase caps this at 1000 by
 * default, so we page through results for large tables (e.g. ledger).
 */
const PAGE_SIZE = 1000;

async function selectAll<T = any>(
  table: string,
  columns = '*',
  build?: (q: any) => any
): Promise<T[]> {
  const out: T[] = [];
  let from = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    let query = supabaseAdmin.from(table).select(columns).range(from, from + PAGE_SIZE - 1);
    if (build) query = build(query);
    const { data, error } = await query;
    if (error) throw new Error(`[${table}] ${error.message}`);
    const rows = (data || []) as T[];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return out;
}

// ============================================================================
// CATALOG (SKU Master Data)
// ============================================================================

export interface CatalogEntry {
  skuId: string;
  namaBarang: string;
  satuan: string;
  kategori: string;
  status: string;
  entitas: string;
  barcode: string;
  unitCost: number;
  leadTimeDays: number;
  safetyStockDays: number;
  activeFlag?: boolean;
  // Product detail attributes (null/undefined = not set)
  gramasiGram?: number | null;
  panjangCm?: number | null;
  lebarCm?: number | null;
  tinggiCm?: number | null;
  volumeMl?: number | null;
  merek?: string;
  deskripsi?: string;
}

/** Parse a nullable numeric DB value (null/undefined/'' → null). */
function _numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

export async function getCatalog(options?: { entity?: EntityFilter }): Promise<CatalogEntry[]> {
  const rows = await selectAll<any>('catalog', '*');
  return rows
    .filter(r => !options?.entity || options.entity === 'ALL' || _entity(r.entitas) === options.entity)
    .map((r) => ({
      skuId: _str(r.sku_id),
      namaBarang: _str(r.nama_barang),
      satuan: _str(r.satuan) || 'Pcs',
      kategori: _str(r.kategori) || 'General',
      status: _str(r.status) || 'Active',
      entitas: _entity(r.entitas),
      barcode: _str(r.barcode),
      unitCost: normalizeUnitCost(r.unit_cost),
      leadTimeDays: _numOr(r.lead_time_days, 3),
      safetyStockDays: _numOr(r.safety_stock_days, 3),
      activeFlag: r.activeFlag ?? r.activeflag ?? true,
      gramasiGram: _numOrNull(r.gramasi_gram),
      panjangCm: _numOrNull(r.dimensi_panjang_cm),
      lebarCm: _numOrNull(r.dimensi_lebar_cm),
      tinggiCm: _numOrNull(r.dimensi_tinggi_cm),
      volumeMl: _numOrNull(r.volume_ml),
      merek: _str(r.merek),
      deskripsi: _str(r.deskripsi),
    }));
}

export async function getSKUNames(): Promise<string[]> {
  const catalog = await getCatalog();
  return catalog
    .filter((c) => c.status === 'Active')
    .map((c) => c.namaBarang)
    .sort();
}

export async function getSKUById(skuId: string): Promise<CatalogEntry | null> {
  const { data, error } = await supabaseAdmin
    .from('catalog')
    .select('*')
    .eq('sku_id', skuId)
    .maybeSingle();
  if (error) throw new Error(`[catalog] ${error.message}`);
  if (!data) return null;
  return {
    skuId: _str(data.sku_id),
    namaBarang: _str(data.nama_barang),
    satuan: _str(data.satuan) || 'Pcs',
    kategori: _str(data.kategori) || 'General',
    status: _str(data.status) || 'Active',
    entitas: _entity(data.entitas),
    barcode: _str(data.barcode),
    unitCost: normalizeUnitCost(data.unit_cost),
    leadTimeDays: _numOr(data.lead_time_days, 3),
    safetyStockDays: _numOr(data.safety_stock_days, 3),
    activeFlag: data.activeFlag ?? data.activeflag ?? true,
    gramasiGram: _numOrNull(data.gramasi_gram),
    panjangCm: _numOrNull(data.dimensi_panjang_cm),
    lebarCm: _numOrNull(data.dimensi_lebar_cm),
    tinggiCm: _numOrNull(data.dimensi_tinggi_cm),
    volumeMl: _numOrNull(data.volume_ml),
    merek: _str(data.merek),
    deskripsi: _str(data.deskripsi),
  };
}

export async function getSKUByName(namaBarang: string): Promise<CatalogEntry | null> {
  const { data, error } = await supabaseAdmin
    .from('catalog')
    .select('*')
    .ilike('nama_barang', namaBarang)
    .maybeSingle();
  if (error) throw new Error(`[catalog] ${error.message}`);
  if (!data) return null;
  return {
    skuId: _str(data.sku_id),
    namaBarang: _str(data.nama_barang),
    satuan: _str(data.satuan) || 'Pcs',
    kategori: _str(data.kategori) || 'General',
    status: _str(data.status) || 'Active',
    entitas: _entity(data.entitas),
    barcode: _str(data.barcode),
    unitCost: normalizeUnitCost(data.unit_cost),
    leadTimeDays: _numOr(data.lead_time_days, 3),
    safetyStockDays: _numOr(data.safety_stock_days, 3),
    activeFlag: data.activeFlag ?? data.activeflag ?? true,
    gramasiGram: _numOrNull(data.gramasi_gram),
    panjangCm: _numOrNull(data.dimensi_panjang_cm),
    lebarCm: _numOrNull(data.dimensi_lebar_cm),
    tinggiCm: _numOrNull(data.dimensi_tinggi_cm),
    volumeMl: _numOrNull(data.volume_ml),
    merek: _str(data.merek),
    deskripsi: _str(data.deskripsi),
  };
}

// ----------------------------------------------------------------------------
// CATALOG WRITE OPERATIONS (Master Data Management)
// ----------------------------------------------------------------------------

export interface CatalogInput {
  skuId: string;
  namaBarang: string;
  satuan: string;
  kategori: string;
  entitas: 'BBB' | 'BBT';
  barcode?: string;
  unitCost?: number;
  leadTimeDays?: number;
  safetyStockDays?: number;
  status?: string;
  activeFlag?: boolean;
  gramasiGram?: number | null;
  panjangCm?: number | null;
  lebarCm?: number | null;
  tinggiCm?: number | null;
  volumeMl?: number | null;
  merek?: string;
  deskripsi?: string;
}

/** Map a CatalogEntry/input into the snake_case DB row shape. */
function toCatalogRow(entry: Partial<CatalogInput>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (entry.skuId !== undefined) row.sku_id = entry.skuId;
  if (entry.namaBarang !== undefined) row.nama_barang = entry.namaBarang;
  if (entry.satuan !== undefined) row.satuan = entry.satuan;
  if (entry.kategori !== undefined) row.kategori = entry.kategori;
  if (entry.entitas !== undefined) row.entitas = entry.entitas;
  if (entry.barcode !== undefined) row.barcode = entry.barcode;
  if (entry.unitCost !== undefined) row.unit_cost = normalizeUnitCost(entry.unitCost);
  if (entry.leadTimeDays !== undefined) row.lead_time_days = entry.leadTimeDays;
  if (entry.safetyStockDays !== undefined) row.safety_stock_days = entry.safetyStockDays;
  if (entry.status !== undefined) row.status = entry.status;
  if (entry.activeFlag !== undefined) row.activeflag = entry.activeFlag;
  if (entry.gramasiGram !== undefined) row.gramasi_gram = entry.gramasiGram;
  if (entry.panjangCm !== undefined) row.dimensi_panjang_cm = entry.panjangCm;
  if (entry.lebarCm !== undefined) row.dimensi_lebar_cm = entry.lebarCm;
  if (entry.tinggiCm !== undefined) row.dimensi_tinggi_cm = entry.tinggiCm;
  if (entry.volumeMl !== undefined) row.volume_ml = entry.volumeMl;
  if (entry.merek !== undefined) row.merek = entry.merek;
  if (entry.deskripsi !== undefined) row.deskripsi = entry.deskripsi;
  return row;
}

export async function createCatalogEntry(entry: CatalogInput): Promise<CatalogEntry> {
  if (!entry.skuId || !entry.namaBarang) {
    throw new Error('SKU ID dan Nama Barang wajib diisi');
  }
  const row = {
    sku_id: entry.skuId,
    nama_barang: entry.namaBarang,
    satuan: entry.satuan || 'Pcs',
    kategori: entry.kategori || 'General',
    entitas: entry.entitas,
    barcode: entry.barcode || '',
    unit_cost: normalizeUnitCost(entry.unitCost ?? 0),
    lead_time_days: entry.leadTimeDays ?? 3,
    safety_stock_days: entry.safetyStockDays ?? 3,
    status: entry.status || 'Active',
    activeFlag: entry.activeFlag ?? true,
    gramasi_gram: entry.gramasiGram ?? null,
    dimensi_panjang_cm: entry.panjangCm ?? null,
    dimensi_lebar_cm: entry.lebarCm ?? null,
    dimensi_tinggi_cm: entry.tinggiCm ?? null,
    volume_ml: entry.volumeMl ?? null,
    merek: entry.merek || '',
    deskripsi: entry.deskripsi || '',
  };
  const { error } = await supabaseAdmin.from('catalog').insert(row);
  if (error) throw new Error(`[catalog] ${error.message}`);
  const created = await getSKUById(entry.skuId);
  if (!created) throw new Error('Gagal membuat SKU');
  return created;
}

export async function updateCatalogEntry(
  skuId: string,
  updates: Partial<Omit<CatalogInput, 'skuId'>>
): Promise<CatalogEntry> {
  const patch = toCatalogRow(updates);
  if (Object.keys(patch).length === 0) {
    throw new Error('Tidak ada perubahan untuk disimpan');
  }
  const { error } = await supabaseAdmin
    .from('catalog')
    .update(patch)
    .eq('sku_id', skuId);
  if (error) throw new Error(`[catalog] ${error.message}`);
  const updated = await getSKUById(skuId);
  if (!updated) throw new Error('SKU tidak ditemukan setelah pembaruan');
  return updated;
}

export async function deleteCatalogEntry(skuId: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from('catalog')
    .delete()
    .eq('sku_id', skuId);
  if (error) throw new Error(`[catalog] ${error.message}`);
}

// ----------------------------------------------------------------------------
// BULK OPERATIONS (Import / Export)
// ----------------------------------------------------------------------------

export interface BulkUpsertResult {
  created: number;
  updated: number;
  errors: Array<{ row: number; skuId: string; error: string }>;
}

/**
 * Bulk upsert catalog entries. Existing SKUs (matched by sku_id) are updated,
 * new SKUs are created. Falls back to per-row operations when the batched
 * upsert fails, so callers still get precise error reporting.
 */
export async function bulkUpsertCatalog(
  entries: CatalogInput[]
): Promise<BulkUpsertResult> {
  const result: BulkUpsertResult = { created: 0, updated: 0, errors: [] };
  if (entries.length === 0) return result;

  const skuIds = entries.map((e) => e.skuId);
  const existing = await supabaseAdmin
    .from('catalog')
    .select('sku_id')
    .in('sku_id', skuIds);
  const existingSet = new Set((existing.data || []).map((r) => r.sku_id));

  const rows = entries.map((entry) => ({
    sku_id: entry.skuId,
    nama_barang: entry.namaBarang,
    satuan: entry.satuan || 'Pcs',
    kategori: entry.kategori || 'General',
    entitas: entry.entitas,
    barcode: entry.barcode || '',
    unit_cost: normalizeUnitCost(entry.unitCost ?? 0),
    lead_time_days: entry.leadTimeDays ?? 3,
    safety_stock_days: entry.safetyStockDays ?? 3,
    status: entry.status || 'Active',
    activeflag: entry.activeFlag ?? true,
    gramasi_gram: entry.gramasiGram ?? null,
    dimensi_panjang_cm: entry.panjangCm ?? null,
    dimensi_lebar_cm: entry.lebarCm ?? null,
    dimensi_tinggi_cm: entry.tinggiCm ?? null,
    volume_ml: entry.volumeMl ?? null,
    merek: entry.merek || '',
    deskripsi: entry.deskripsi || '',
  }));

  const { error } = await supabaseAdmin
    .from('catalog')
    .upsert(rows, { onConflict: 'sku_id', ignoreDuplicates: false });

  if (error) {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      try {
        if (existingSet.has(entry.skuId)) {
          await updateCatalogEntry(entry.skuId, entry);
          result.updated++;
        } else {
          await createCatalogEntry(entry);
          result.created++;
        }
      } catch (err) {
        result.errors.push({
          row: i + 1,
          skuId: entry.skuId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return result;
  }

  for (const entry of entries) {
    if (existingSet.has(entry.skuId)) result.updated++;
    else result.created++;
  }
  return result;
}

export async function seedUnitCost(): Promise<{ updated: number; errors: string[] }> {
  // Unit cost data extracted from the Excel files
  const unitCostData: Record<string, number> = {
    // BBB Entity
    'Apron': 50000,
    'Ayam Crispy': 37636,
    'BBQ Sauce': 14942.35,
    'BBQ Spicy': 15767.17,
    'BEEF SLICE': 31317.64,
    'Bangor Chicken Wings': 1682.80,
    'Bangor Crazy Bucket': 5000,
    'Bangor Fried Chicken': 74044.69,
    'Bangor Sticker 10Cm': 0,
    'Beef Large': 93119.87,
    'Bekas Burger': 0,
    'Bekas Kentang': 0,
    'Bekas Nasi': 0,
    'Bun Burger': 5000,
    'Bun Hotdog': 4500,
    'Cheese Sauce': 18000,
    'Chicken Burger': 8500,
    'Chicken Nugget': 12000,
    'Chili Sauce': 12000,
    'Coca Cola': 3500,
    'Coleslaw': 8000,
    'Cornetto': 4500,
    'Daging Asap': 45000,
    'Daging Giling': 35000,
    'Double Cheese': 15000,
    'Es Krim': 3000,
    'Fries': 8000,
    'Gorengan': 2000,
    'Hotdog': 7000,
    'Ice Tea': 2500,
    'Kentang Goreng': 8000,
    'Kopi': 2000,
    'Mayonaise': 15000,
    'Mie Goreng': 5000,
    'Mineral Water': 2000,
    'Nasi': 3000,
    'Nugget Ayam': 12000,
    'Oreo': 3000,
    'Patty Ayam': 8500,
    'Patty Beef': 12000,
    'Sambal': 8000,
    'Saus Sambal': 12000,
    'Saus Tomat': 10000,
    'Sayur': 2000,
    'Smoothies': 5000,
    'Sprite': 3500,
    'Teh Manis': 2000,
    'Topping': 5000,
    
    // BBT Entity
    'Bun': 4500,
    'Burger Patty': 12000,
    'Chicken Fillet': 18000,
    'Cheese Slice': 8000,
    'Lettuce': 3000,
    'Tomato': 4000,
    'Onion': 2500,
    'Pickles': 3500,
    'Burger Sauce': 15000,
    'Fries BBT': 7500,
    'Nuggets BBT': 11000,
    'Soda': 3000,
    'Water BBT': 2000,
    'Coffee BBT': 2500,
    'Tea BBT': 2000,
    'Ice Cream BBT': 4000,
    'Wrap': 6000,
    'Salad': 8000,
    'Soup': 7000,
    'Dessert': 5000,
    'Sauce BBT': 12000,
    'Breading': 4000,
    'Oil': 15000,
    'Packaging Box': 2000,
    'Packaging Bag': 1500,
    'Tissue': 1000,
    'Straw': 500,
    'Cup': 800,
    'Lid': 500,
  };

  let updated = 0;
  const errors: string[] = [];

  for (const [skuName, unitCost] of Object.entries(unitCostData)) {
    try {
      const { data: affected, error } = await supabaseAdmin
        .from('catalog')
        .update({ unit_cost: unitCost })
        .select('sku_id')
        .ilike('nama_barang', skuName);
      
      if (error) {
        errors.push(`${skuName}: ${error.message}`);
      } else {
        updated += affected?.length || 0;
      }
    } catch (e) {
      errors.push(`${skuName}: ${e}`);
    }
  }

  return { updated, errors };
}

// ============================================================================
// WAREHOUSE (Physical Rack Layout)
// ============================================================================

export interface WarehouseRack {
  rackId: string;
  jenisLokasi: string;
  entitas: string;
  status: string;
  /** Max total qty allowed in this rack. Null = unlimited. */
  maxQty: number | null;
}

export async function getWarehouse(): Promise<WarehouseRack[]> {
  const rows = await selectAll<any>('physical_warehouse', '*');
  return rows.map((r) => ({
    rackId: _str(r.rack_id),
    jenisLokasi: _str(r.jenis_lokasi) || 'RACKING',
    entitas: _entity(r.entitas),
    status: _str(r.status) || 'Active',
    maxQty:
      r.max_qty === null || r.max_qty === undefined ? null : _num(r.max_qty),
  }));
}

export async function getActiveRacks(): Promise<WarehouseRack[]> {
  const warehouse = await getWarehouse();
  return warehouse.filter((r) => r.status === 'Active');
}

/** Total current qty per rack (all SKUs) computed from the ledger. */
export async function getRackStockTotals(): Promise<Map<string, number>> {
  const ledger = await getLedger();
  const totals = new Map<string, number>();
  for (const e of ledger) {
    totals.set(e.rackId, (totals.get(e.rackId) || 0) + e.qtyIn);
  }
  return totals;
}

/** Set (or clear, with null) the qty limit for a rack. Null = unlimited. */
export async function setRackMaxQty(
  rackId: string,
  maxQty: number | null
): Promise<void> {
  const { error } = await supabaseAdmin
    .from('physical_warehouse')
    .update({ max_qty: maxQty })
    .eq('rack_id', rackId);
  if (error) throw new Error(`[physical_warehouse] ${error.message}`);
}

/** Update editable rack fields (limit/entity/zone/status) and return the fresh row. */
export async function updateRack(
  rackId: string,
  patch: {
    maxQty?: number | null;
    entitas?: 'BBB' | 'BBT';
    jenisLokasi?: string;
    status?: string;
  }
): Promise<WarehouseRack> {
  const row: Record<string, unknown> = {};
  if (patch.maxQty !== undefined) row.max_qty = patch.maxQty;
  if (patch.entitas !== undefined) row.entitas = patch.entitas;
  if (patch.jenisLokasi !== undefined) row.jenis_lokasi = patch.jenisLokasi;
  if (patch.status !== undefined) row.status = patch.status;
  const { error } = await supabaseAdmin
    .from('physical_warehouse')
    .update(row)
    .eq('rack_id', rackId);
  if (error) throw new Error(`[physical_warehouse] ${error.message}`);
  const warehouse = await getWarehouse();
  const updated = warehouse.find((w) => w.rackId === rackId);
  if (!updated) throw new Error(`Rack ${rackId} tidak ditemukan setelah pembaruan`);
  return updated;
}

/**
 * Create a rack if it does not exist yet (used by inventory import to
 * bootstrap a fresh warehouse from the import file itself).
 * New racks default to zone RACKING, status Active, unlimited qty.
 */
export async function ensureRackExists(
  rackId: string,
  entitas: 'BBB' | 'BBT'
): Promise<WarehouseRack> {
  const { error } = await supabaseAdmin.from('physical_warehouse').insert({
    rack_id: rackId,
    jenis_lokasi: 'RACKING',
    entitas,
    status: 'Active',
  });
  if (error) throw new Error(`[physical_warehouse] ${error.message}`);
  return { rackId, jenisLokasi: 'RACKING', entitas, status: 'Active', maxQty: null };
}

/** Staging racks untuk alur inbound dua tahap (Admin → Stage → Stockkeeper → Rak).
 * Definisi & deteksi varian nama (Stage-11/Stage C11/…) ada di stage-racks.ts. */
export {
  STAGE_RACK_BY_ENTITY,
  STAGE_RACK_IDS,
  isStageRack,
  stageEntityForRack,
} from './stage-racks';

/** Create a new rack (Pengaturan Rak → Tambah Rak). */
export async function createRack(input: {
  rackId: string;
  jenisLokasi: string;
  entitas: 'BBB' | 'BBT';
  status?: string;
  maxQty?: number | null;
}): Promise<WarehouseRack> {
  const { error } = await supabaseAdmin.from('physical_warehouse').insert({
    rack_id: input.rackId,
    jenis_lokasi: input.jenisLokasi,
    entitas: input.entitas,
    status: input.status || 'Active',
    max_qty: input.maxQty ?? null,
  });
  if (error) throw new Error(`[physical_warehouse] ${error.message}`);
  return {
    rackId: input.rackId,
    jenisLokasi: input.jenisLokasi,
    entitas: input.entitas,
    status: input.status || 'Active',
    maxQty: input.maxQty ?? null,
  };
}

/** Delete a rack row (callers must ensure it holds no stock first). */
export async function deleteRack(rackId: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from('physical_warehouse')
    .delete()
    .eq('rack_id', rackId);
  if (error) throw new Error(`[physical_warehouse] ${error.message}`);
}

export interface RackDetail {
  rackId: string;
  jenisLokasi: string;
  entitas: string;
  currentSku: string;
  currentQty: number;
  expiredDate: string;
  expiredLabel: string;
  daysToExpiry: number;
  skuBarcode: string;
}

export async function getRackDetail(rackId: string): Promise<RackDetail | null> {
  const [warehouse, ledger, catalog] = await Promise.all([
    getWarehouse(),
    getLedger(),
    getCatalog(),
  ]);

  const rack = warehouse.find((w) => w.rackId === rackId);
  if (!rack) return null;

  const rackEntries = ledger
    .filter((l) => l.rackId === rackId)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const currentSku =
    rackEntries.find((l) => l.qtyIn > 0)?.skuName || rackEntries[0]?.skuName || '-';
  // Net quantity across ALL entries (inbound minus outbound).
  const totalQty = rackEntries.reduce((sum, l) => sum + l.qtyIn, 0);
  // Earliest expiry among lots that still have stock.
  const lotTotals = new Map<string, number>();
  for (const e of rackEntries) {
    lotTotals.set(e.expiredDate || '', (lotTotals.get(e.expiredDate || '') || 0) + e.qtyIn);
  }
  const liveExpiries = Array.from(lotTotals.entries())
    .filter(([, q]) => q > 0)
    .map(([exp]) => exp)
    .filter(Boolean)
    .sort();
  const latestExpiry = liveExpiries[0] || '';

  const skuEntry = catalog.find(
    (c) => c.namaBarang.toLowerCase() === currentSku.toLowerCase()
  );

  return {
    rackId,
    jenisLokasi: rack.jenisLokasi,
    entitas: rack.entitas,
    currentSku,
    currentQty: totalQty,
    expiredDate: latestExpiry,
    expiredLabel: formatDateShort(latestExpiry),
    daysToExpiry: calculateDaysToExpiry(latestExpiry),
    skuBarcode: skuEntry?.barcode || '',
  };
}

export function getZoneLabels(): Record<string, string> {
  return {
    RACKING: 'Zona Racking',
    FLOOR: 'Zona Floor',
    CONTAINER: 'Zona Container',
    FREEZER: 'Zona Freezer',
  };
}

export interface RackLabel {
  rackId: string;
  skuName: string;
  jenisLokasi: string;
  barcode: string;
  qrUrl: string;
}

export async function getRackLabels(): Promise<RackLabel[]> {
  const [warehouse, ledger, tableRows] = await Promise.all([
    getWarehouse(),
    getLedger(),
    selectAll<any>('rack_labels', '*'),
  ]);

  // Referensi label yang pernah disimpan manual (barcode/URL/SKU) menang bila ada.
  const tableByRack = new Map<string, any>();
  for (const r of tableRows) {
    const key = _str(r.rack_id).trim().toLowerCase();
    if (key) tableByRack.set(key, r);
  }

  // Stok bersih per (rak, SKU) dari ledger → SKU dominan di tiap rak.
  const netByRackSku = new Map<string, { skuName: string; qty: number }>();
  for (const e of ledger) {
    const rackKey = e.rackId.trim().toLowerCase();
    const skuKey = e.skuName.trim().toLowerCase();
    if (!rackKey || !skuKey) continue;
    const key = `${rackKey}|${skuKey}`;
    const cur = netByRackSku.get(key) || { skuName: e.skuName, qty: 0 };
    cur.qty += e.qtyIn;
    netByRackSku.set(key, cur);
  }
  const topSkuByRack = new Map<string, string>();
  const topSkuQty = new Map<string, number>();
  for (const [key, v] of netByRackSku) {
    if (v.qty <= 0) continue;
    const rackKey = key.split('|')[0];
    const prev = topSkuByRack.get(rackKey);
    // Simpan nama SKU dengan qty terbesar; bandingkan via qty yang sama
    // dengan cara menyimpan qty di map terpisah.
    topSkuByRack.set(rackKey, prev && (topSkuQty.get(rackKey) ?? 0) >= v.qty ? prev : v.skuName);
    if (!prev || v.qty > (topSkuQty.get(rackKey) ?? 0)) topSkuQty.set(rackKey, v.qty);
  }

  const labels: RackLabel[] = warehouse
    .filter((w) => w.status === 'Active')
    .map((w) => {
      const rackKey = w.rackId.trim().toLowerCase();
      const t = tableByRack.get(rackKey);
      return {
        rackId: w.rackId,
        skuName: _str(t?.sku_name) || topSkuByRack.get(rackKey) || '-',
        jenisLokasi: w.jenisLokasi || _str(t?.jenis_lokasi) || 'RACKING',
        barcode: _str(t?.barcode) || w.rackId,
        qrUrl: _str(t?.qr_url),
      };
    });

  // Rak yang hanya ada di tabel label manual (belum masuk master fisik).
  const warehouseKeys = new Set(warehouse.map((w) => w.rackId.trim().toLowerCase()));
  for (const [key, r] of tableByRack) {
    if (warehouseKeys.has(key)) continue;
    labels.push({
      rackId: _str(r.rack_id),
      skuName: _str(r.sku_name) || topSkuByRack.get(key) || '-',
      jenisLokasi: _str(r.jenis_lokasi) || 'RACKING',
      barcode: _str(r.barcode) || _str(r.rack_id),
      qrUrl: _str(r.qr_url),
    });
  }

  return labels.sort((a, b) => a.rackId.localeCompare(b.rackId));
}

// ============================================================================
// LEDGER (Transaction Log - Source of Truth)
// ============================================================================

export interface LedgerEntry {
  recordId: string;
  timestamp: string;
  skuName: string;
  rackId: string;
  qtyIn: number;
  expiredDate: string;
  sjNumber: string;
  remarks: string;
  entitas: 'BBB' | 'BBT';
}

export async function getLedger(): Promise<LedgerEntry[]> {
  const rows = await selectAll<any>('ledger', '*');
  return rows.map((r) => ({
    recordId: _str(r.record_id),
    timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : '',
    skuName: _str(r.sku_name),
    rackId: _str(r.rack_id),
    qtyIn: _num(r.qty_in),
    expiredDate: toDateOnly(r.expired_date),
    sjNumber: _str(r.sj_number),
    remarks: _str(r.remarks),
    entitas: _entity(r.entitas),
  }));
}

/**
 * Append a single ledger row. `qtyIn` is positive for inbound, negative for
 * outbound. Returns the generated record id.
 */
export async function appendLedgerEntry(entry: {
  recordId?: string;
  timestamp?: string;
  skuName: string;
  rackId: string;
  qtyIn: number;
  expiredDate?: string;
  sjNumber?: string;
  remarks?: string;
  entitas: 'BBB' | 'BBT';
  /** Nomor PO Purchasing (untuk Actual Order) — opsional. */
  poNumber?: string;
}): Promise<string> {
  const recordId = entry.recordId || `REC-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const payload: Record<string, unknown> = {
    record_id: recordId,
    timestamp: entry.timestamp || new Date().toISOString(),
    sku_name: entry.skuName,
    rack_id: entry.rackId,
    qty_in: entry.qtyIn,
    expired_date: entry.expiredDate ? entry.expiredDate.slice(0, 10) : null,
    sj_number: entry.sjNumber || '',
    remarks: entry.remarks || '',
    entitas: entry.entitas,
  };
  const poNumber = (entry.poNumber || '').trim();
  if (poNumber) {
    const withPo = await supabaseAdmin
      .from('ledger')
      .insert({ ...payload, po_number: poNumber });
    if (!withPo.error) return recordId;
    // Kolom po_number belum ada (migrasi purchasing belum dijalankan) —
    // simpan tanpa tautan PO agar penerimaan tidak gagal.
    console.warn('[ledger] po_number belum tersedia, entri disimpan tanpa tautan PO:', withPo.error.message);
  }
  const { error } = await supabaseAdmin.from('ledger').insert(payload);
  if (error) throw new Error(`[ledger] ${error.message}`);
  return recordId;
}

// ============================================================================
// STOCK OPNAME (Physical Count / Cycle Count)
// ============================================================================

export interface StockOpnameEntry {
  rackId: string;
  skuName: string;
  qtySistem: number;
  qtyFisikSOH: number;
  variance: number;
  selisihRp: number;
  toleranceStatus: 'Akurat' | 'Toleransi' | 'Selisih';
  akurasi: string;
  tanggalOpname: string;
  petugas: string;
  catatan: string;
  entitas?: string;
}

export async function getStockOpname(): Promise<StockOpnameEntry[]> {
  const rows = await selectAll<any>('stock_opname', '*');
  return rows.map((r) => ({
    rackId: _str(r.rack_id),
    skuName: _str(r.sku_name),
    qtySistem: _num(r.qty_sistem),
    qtyFisikSOH: _num(r.qty_fisik_soh),
    variance: _num(r.variance),
    selisihRp: _num(r.selisih_rp),
    toleranceStatus: (_str(r.tolerance_status) || 'Akurat') as 'Akurat' | 'Toleransi' | 'Selisih',
    akurasi: `${_num(r.akurasi_pct).toFixed(2)}%`,
    tanggalOpname: toDateOnly(r.tanggal_opname),
    petugas: _str(r.petugas),
    catatan: _str(r.catatan),
    entitas: _str(r.entitas).toUpperCase() || undefined,
  }));
}

/**
 * Riwayat opname per tanggal (untuk pencarian & unduhan).
 *
 * Sumber utama: tabel arsip `stock_opname_history` (satu baris per
 * rak+SKU+entitas+tanggal; dibuat oleh migrasi
 * 20261213000000_stock_opname_history.sql). Bila tabel arsip belum ada,
 * turun ke tabel utama `stock_opname` yang difilter tanggalnya — hanya
 * baris terakhir per rak+SKU yang tersedia dalam mode cadangan ini.
 */
export async function getStockOpnameHistory(
  from: string,
  to: string,
  entity?: EntityFilter
): Promise<StockOpnameEntry[]> {
  const mapRow = (r: any): StockOpnameEntry => ({
    rackId: _str(r.rack_id),
    skuName: _str(r.sku_name),
    qtySistem: _num(r.qty_sistem),
    qtyFisikSOH: _num(r.qty_fisik_soh),
    variance: _num(r.variance),
    selisihRp: _num(r.selisih_rp),
    toleranceStatus: (_str(r.tolerance_status) || 'Akurat') as 'Akurat' | 'Toleransi' | 'Selisih',
    akurasi: `${_num(r.akurasi_pct).toFixed(2)}%`,
    tanggalOpname: toDateOnly(r.tanggal_opname),
    petugas: _str(r.petugas),
    catatan: _str(r.catatan),
    entitas: _str(r.entitas).toUpperCase() || undefined,
  });

  try {
    let q = supabaseAdmin
      .from('stock_opname_history')
      .select('*')
      .gte('tanggal_opname', from)
      .lte('tanggal_opname', to)
      .order('tanggal_opname', { ascending: false })
      .order('rack_id', { ascending: true });
    if (entity && entity !== 'ALL') q = q.eq('entitas', entity);
    const { data, error } = await q.limit(5000);
    if (!error && data) return data.map(mapRow);
    if (error) {
      console.warn('[stock_opname_history] belum tersedia, memakai tabel utama:', error.message);
    }
  } catch (e) {
    console.warn('[stock_opname_history] gagal dibaca, memakai tabel utama:', e);
  }

  const rows = await getStockOpname();
  return rows.filter((r) => {
    const k = normalizeOpnameDate(r.tanggalOpname);
    if (!k || k < from || k > to) return false;
    if (entity && entity !== 'ALL' && r.entitas !== entity) return false;
    return true;
  });
}

/**
 * Deteksi nama kolom generated dari pesan error PostgreSQL/PostgREST.
 * Pada sebagian database `stock_opname.variance` dan `akurasi_pct`
 * merupakan GENERATED ALWAYS column sehingga tidak boleh ditulis langsung.
 */
function generatedColumnFromError(message?: string): string | null {
  if (!message) return null;
  const patterns = [
    /cannot insert a non-DEFAULT value into column "([^"]+)"/i,
    /column "([^"]+)" can only be updated to DEFAULT/i,
    /cannot update generated column "([^"]+)"/i,
  ];
  for (const re of patterns) {
    const m = message.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

async function upsertIgnoringGenerated(
  table: string,
  payload: Record<string, any>,
  onConflict: string
): Promise<void> {
  const row: Record<string, any> = { ...payload };
  for (let attempt = 0; attempt < 10; attempt++) {
    const { error } = await supabaseAdmin.from(table).upsert(row, { onConflict });
    if (!error) return;
    const col = generatedColumnFromError(error.message);
    if (col && Object.prototype.hasOwnProperty.call(row, col)) {
      delete row[col];
      continue;
    }
    throw new Error(`[${table}] ${error.message}`);
  }
  throw new Error(`[${table}] Gagal menyimpan: kolom generated tidak dapat ditulis.`);
}

async function updateIgnoringGenerated(
  table: string,
  patch: Record<string, any>,
  apply: (q: any) => any
): Promise<void> {
  const row: Record<string, any> = { ...patch };
  for (let attempt = 0; attempt < 10; attempt++) {
    const { error } = await apply(supabaseAdmin.from(table).update(row));
    if (!error) return;
    const col = generatedColumnFromError(error.message);
    if (col && Object.prototype.hasOwnProperty.call(row, col)) {
      delete row[col];
      continue;
    }
    throw new Error(`[${table}] ${error.message}`);
  }
  throw new Error(`[${table}] Gagal memperbarui: kolom generated tidak dapat ditulis.`);
}

export async function updateStockOpnameSOH(
  rackId: string,
  skuName: string,
  qtyFisikSOH: number,
  petugas: string = '',
  catatan: string = ''
): Promise<void> {
  // Determine the entity from the warehouse rack (error if unknown).
  const { data: rack } = await supabaseAdmin
    .from('physical_warehouse')
    .select('entitas')
    .eq('rack_id', rackId)
    .maybeSingle();
  if (!rack) throw new Error(`Rack ${rackId} tidak ditemukan`);
  const entitas = _entity(rack.entitas);

  // Current system qty for this rack+sku (paginated ledger sum).
  const ledgerAll = await getLedger();
  const qtySistem = ledgerAll
    .filter(
      (e) =>
        e.rackId === rackId &&
        e.skuName.trim().toLowerCase() === skuName.trim().toLowerCase()
    )
    .reduce((sum, e) => sum + e.qtyIn, 0);

  // Calculate variance
  const variance = qtyFisikSOH - qtySistem;
  
  // Calculate accuracy
  const akurasiPct =
    qtySistem > 0 ? (qtyFisikSOH / qtySistem) * 100 : qtyFisikSOH === 0 ? 100 : 0;
  
  // Get unit cost from catalog, scoped to this entity (names can collide
  // across BBB/BBT).
  const catalogAll = await getCatalog();
  const sku = catalogAll.find(
    (c) =>
      c.namaBarang.trim().toLowerCase() === skuName.trim().toLowerCase() &&
      c.entitas === entitas
  );
  const unitCost = sku?.unitCost || 0;
  
  // Calculate Rupiah variance
  const selisihRp = variance * unitCost;
  
  // Determine tolerance status
  const absVariance = Math.abs(variance);
  const accuracyDiff = Math.abs(100 - akurasiPct);
  let toleranceStatus: 'Akurat' | 'Toleransi' | 'Selisih';
  if (absVariance === 0) {
    toleranceStatus = 'Akurat';
  } else if (absVariance <= 1 || accuracyDiff <= 1.0) {
    toleranceStatus = 'Toleransi';
  } else {
    toleranceStatus = 'Selisih';
  }

  // Stempel tanggal memakai hari kalender Asia/Jakarta (bukan UTC) agar
  // reset harian berganti tepat tengah malam waktu gudang.
  const todayKey = jakartaDateKey(new Date());

  await upsertIgnoringGenerated(
    'stock_opname',
    {
      rack_id: rackId,
      sku_name: skuName,
      qty_sistem: qtySistem,
      qty_fisik_soh: qtyFisikSOH,
      variance,
      selisih_rp: selisihRp,
      tolerance_status: toleranceStatus,
      akurasi_pct: Math.round(akurasiPct * 100) / 100,
      tanggal_opname: todayKey,
      petugas,
      catatan,
      entitas,
    },
    'rack_id,sku_name,entitas'
  );

  // Arsipkan ke riwayat per tanggal (best-effort): satu baris per
  // rak+SKU+entitas+tanggal. Bila tabel arsip belum dibuat (migrasi belum
  // dijalankan), kegagalan diabaikan — penyimpanan utama tidak ikut gagal.
  try {
    await upsertIgnoringGenerated(
      'stock_opname_history',
      {
        rack_id: rackId,
        sku_name: skuName,
        qty_sistem: qtySistem,
        qty_fisik_soh: qtyFisikSOH,
        variance,
        selisih_rp: selisihRp,
        tolerance_status: toleranceStatus,
        akurasi_pct: Math.round(akurasiPct * 100) / 100,
        tanggal_opname: todayKey,
        petugas,
        catatan,
        entitas,
      },
      'rack_id,sku_name,entitas,tanggal_opname'
    );
  } catch (e) {
    console.warn('[stock_opname_history] arsip dilewati:', e instanceof Error ? e.message : e);
  }
}

export async function syncStockOpnameWithSystem(): Promise<void> {
  const [ledger, opname, catalogAll, warehouse] = await Promise.all([
    getLedger(),
    getStockOpname(),
    getCatalog(),
    getWarehouse(),
  ]);
  const rackEntitas = new Map(warehouse.map((w) => [w.rackId, w.entitas]));
  const costByKey = new Map<string, number>();
  for (const c of catalogAll) {
    costByKey.set(`${c.namaBarang.trim().toLowerCase()}|${c.entitas}`, c.unitCost || 0);
  }

  const systemMap = new Map<string, number>();
  for (const l of ledger) {
    const key = `${l.rackId}|${l.skuName.trim().toLowerCase()}`;
    systemMap.set(key, (systemMap.get(key) || 0) + l.qtyIn);
  }

  for (const o of opname) {
    // Reset harian: hitungan dari hari sebelumnya tidak disinkronkan —
    // SOH-nya dianggap 0 sampai diinput ulang pada hari berjalan.
    if (!isOpnameForDate(o.tanggalOpname)) continue;
    const key = `${o.rackId}|${o.skuName.trim().toLowerCase()}`;
    const newSistem = systemMap.get(key) || 0;
    if (newSistem === o.qtySistem) continue;

    // Recompute ALL derived columns so stored variance/Rp/accuracy/status
    // stay consistent with the new system quantity.
    const variance = o.qtyFisikSOH - newSistem;
    const entitas = rackEntitas.get(o.rackId) || 'BBB';
    const unitCost = costByKey.get(`${o.skuName.trim().toLowerCase()}|${entitas}`) || 0;
    const akurasiPct =
      newSistem > 0 ? (o.qtyFisikSOH / newSistem) * 100 : o.qtyFisikSOH === 0 ? 100 : 0;
    const absVariance = Math.abs(variance);
    const accuracyDiff = Math.abs(100 - akurasiPct);
    const toleranceStatus =
      absVariance === 0
        ? 'Akurat'
        : absVariance <= 1 || accuracyDiff <= 1.0
          ? 'Toleransi'
          : 'Selisih';

    await updateIgnoringGenerated(
      'stock_opname',
      {
        qty_sistem: newSistem,
        variance,
        selisih_rp: variance * unitCost,
        akurasi_pct: Math.round(akurasiPct * 100) / 100,
        tolerance_status: toleranceStatus,
      },
      (q) => q.eq('rack_id', o.rackId).ilike('sku_name', o.skuName)
    );
  }
}

// ============================================================================
// INVENTORY COMPUTATION (Calculated from Ledger + Warehouse + Catalog)
// ============================================================================

export interface InventoryLot {
  nomorRak: string;
  namaBarang: string;
  qtySistem: number;
  tanggalInbound: string;
  tanggalExpired: string;
  expiredLabel: string;
  daysToExpiry: number;
  soh: number;
  variance: number;
  akurasi: number;
  statusFefo: string;
  urutanFefo: number;
  stockPicking: number;
  barcode: string;
  category: string;
  unit: string;
  skuId: string;
  jenisLokasi: string;
  entitas: string;
  /** True when this lot's rack+SKU has a physical opname count. */
  counted?: boolean;
}

function formatDateShort(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/** Calendar date (YYYY-MM-DD) in Asia/Jakarta for a Date or timestamp string. */
function jakartaDateStr(input: Date | string = new Date()): string {
  return jakartaDateKey(input);
}

/** Parse a YYYY-MM-DD date string to UTC-midnight epoch ms (NaN if invalid). */
function dateOnlyMs(s: string): number {
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function calculateDaysToExpiry(expiredDate: string): number {
  if (!expiredDate) return 9999;
  const expMs = dateOnlyMs(expiredDate);
  if (isNaN(expMs)) return 9999;
  const todayMs = dateOnlyMs(jakartaDateStr());
  return Math.round((expMs - todayMs) / 86400000);
}

function calculateFEFOStatus(daysToExpiry: number, qtySistem: number): string {
  if (qtySistem <= 0) return 'HABIS';
  if (daysToExpiry < 0) return 'EXPIRED';
  if (daysToExpiry === 0) return 'EXPIRED HARI INI';
  return 'OK';
}

export async function getInventoryLots(): Promise<InventoryLot[]> {
  const [ledger, allCatalog, warehouse, opname] = await Promise.all([
    getLedger(),
    getCatalog(),
    getWarehouse(),
    getStockOpname(),
  ]);
  const catalog = filterActiveSkus(allCatalog);

  const catalogByNameEnt = new Map<string, CatalogEntry>();
  const catalogByName = new Map<string, CatalogEntry>();
  for (const c of catalog) {
    const nameKey = c.namaBarang.trim().toLowerCase();
    catalogByNameEnt.set(`${nameKey}|${c.entitas}`, c);
    if (!catalogByName.has(nameKey)) catalogByName.set(nameKey, c);
  }
  const warehouseByRack = new Map(warehouse.map((w) => [w.rackId, w]));

  const opnameMap = new Map<string, StockOpnameEntry>();
  for (const o of opname) {
    // Reset harian: hanya hitungan fisik hari ini (Asia/Jakarta) yang
    // berlaku; hitungan hari sebelumnya diperlakukan sebagai SOH 0
    // (belum dihitung) dan tetap tersimpan sebagai riwayat per tanggal.
    if (!isOpnameForDate(o.tanggalOpname)) continue;
    opnameMap.set(`${o.rackId}|${o.skuName.trim().toLowerCase()}`, o);
  }

  // Aggregate ledger by (SKU + Entitas + Rack + Expiry) for FEFO batches.
  // Entitas: rack entity (physical_warehouse) wins, ledger entity as fallback.
  interface AggLot {
    skuKey: string;
    skuName: string;
    entitas: string;
    rackId: string;
    qtyIn: number;
    timestamps: string[];
    expiryDates: string[];
  }
  const lotMap = new Map<string, AggLot>();

  for (const entry of ledger) {
    const skuKey = entry.skuName.trim().toLowerCase();
    const entitas = warehouseByRack.get(entry.rackId)?.entitas ?? entry.entitas;
    const key = `${skuKey}|${entitas}|${entry.rackId}|${entry.expiredDate}`;
    let lot = lotMap.get(key);
    if (!lot) {
      lot = {
        skuKey,
        skuName: entry.skuName,
        entitas,
        rackId: entry.rackId,
        qtyIn: 0,
        timestamps: [],
        expiryDates: [],
      };
      lotMap.set(key, lot);
    }
    lot.qtyIn += entry.qtyIn;
    lot.timestamps.push(entry.timestamp);
    lot.expiryDates.push(entry.expiredDate);
  }

  const lots: InventoryLot[] = [];

  // Group aggregated lots by rack+SKU+entity so the rack-level physical
  // count (SOH) is allocated FEFO-first across that group's lots.
  interface LotOut extends AggLot {
    expiry: string;
    soh: number;
  }
  const lotsByGroup = new Map<string, LotOut[]>();
  for (const lot of lotMap.values()) {
    const expiry = [...lot.expiryDates].filter(Boolean).sort()[0] || '';
    const out: LotOut = { ...lot, expiry, soh: 0 };
    const gKey = `${lot.rackId}|${lot.skuKey}|${lot.entitas}`;
    if (!lotsByGroup.has(gKey)) lotsByGroup.set(gKey, []);
    lotsByGroup.get(gKey)!.push(out);
  }

  const fefoCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const racksWithLots = new Set<string>();

  for (const groupLots of lotsByGroup.values()) {
    groupLots.sort((a, b) => {
      const ta = a.expiry ? dateOnlyMs(a.expiry) : Infinity;
      const tb = b.expiry ? dateOnlyMs(b.expiry) : Infinity;
      if (ta !== tb) return ta - tb;
      return fefoCollator.compare(a.rackId, b.rackId);
    });

    const first = groupLots[0];
    racksWithLots.add(first.rackId);
    const opnameEntry = opnameMap.get(`${first.rackId}|${first.skuKey}`);
    const hasOpname = !!opnameEntry;
    const physical = opnameEntry?.qtyFisikSOH ?? 0;

    // FEFO-fill the physical count across lots; any remainder
    // (surplus/phantom) goes to the last lot so group sums reconcile.
    if (hasOpname) {
      let remaining = physical;
      for (const lot of groupLots) {
        if (lot.qtyIn > 0) {
          lot.soh = Math.min(lot.qtyIn, Math.max(0, remaining));
          remaining -= lot.soh;
        }
      }
      if (remaining > 0) {
        groupLots[groupLots.length - 1].soh += remaining;
      }
    }

    for (const lot of groupLots) {
      const meta =
        catalogByNameEnt.get(`${lot.skuKey}|${lot.entitas}`) ||
        catalogByName.get(lot.skuKey);
      const latestTimestamp = [...lot.timestamps].sort().reverse()[0] || '-';
      const variance = lot.soh - lot.qtyIn;
      const akurasi = lot.qtyIn > 0 ? (lot.soh / lot.qtyIn) * 100 : 100;
      const days = calculateDaysToExpiry(lot.expiry);

      lots.push({
        nomorRak: lot.rackId,
        namaBarang: lot.skuName,
        qtySistem: lot.qtyIn,
        tanggalInbound: latestTimestamp,
        tanggalExpired: lot.expiry,
        expiredLabel: formatDateShort(lot.expiry),
        daysToExpiry: days,
        soh: lot.soh,
        variance,
        akurasi: Math.round(akurasi * 100) / 100,
        statusFefo: calculateFEFOStatus(days, lot.qtyIn),
        urutanFefo: 0,
        stockPicking: 0,
        barcode: meta?.barcode || '',
        category: meta?.kategori || '',
        unit: meta?.satuan || 'Pcs',
        skuId: meta?.skuId || '',
        jenisLokasi: warehouseByRack.get(lot.rackId)?.jenisLokasi || 'RACKING',
        entitas: lot.entitas,
        counted: hasOpname,
      });
    }
  }

  // Placeholder rows for racks with no lots at all (empty racks).
  for (const rack of warehouse) {
    if (racksWithLots.has(rack.rackId)) continue;
    lots.push({
      nomorRak: rack.rackId,
      namaBarang: '-',
      qtySistem: 0,
      tanggalInbound: '-',
      tanggalExpired: '-',
      expiredLabel: '-',
      daysToExpiry: 9999,
      soh: 0,
      variance: 0,
      akurasi: 100,
      statusFefo: 'OK',
      urutanFefo: 0,
      stockPicking: 0,
      barcode: '',
      category: '',
      unit: 'Pcs',
      skuId: '',
      jenisLokasi: rack.jenisLokasi,
      entitas: rack.entitas,
      counted: false,
    });
  }

  return lots.sort((a, b) => {
    const ba = a.qtySistem > 0 ? 0 : 1;
    const bb = b.qtySistem > 0 ? 0 : 1;
    if (ba !== bb) return ba - bb;
    if (ba === 0) return a.daysToExpiry - b.daysToExpiry;
    return a.nomorRak.localeCompare(b.nomorRak);
  });
}

export interface StockLotRow {
  skuId: string;
  skuName: string;
  entitas: string;
  rackId: string;
  qty: number;
  expiredDate: string;
  daysToExpiry: number;
}

/**
 * Point-in-time warehouse stock: lot-level quantities (SKU + Rack + Expiry)
 * computed from ledger entries up to (and including) the end of `asOf`.
 * Entries are included when they have no timestamp (opening balances) or
 * when their timestamp is <= end-of-day of `asOf`.
 */
export async function getStockAsOf(
  asOf: string,
  entity?: EntityFilter
): Promise<StockLotRow[]> {
  const [ledger, warehouse, catalog] = await Promise.all([
    getLedger(),
    getWarehouse(),
    getCatalog(),
  ]);
  const rackEntitas = new Map(warehouse.map((w) => [w.rackId, w.entitas]));
  const rackZone = new Map(
    warehouse.map((w) => [w.rackId, String(w.jenisLokasi || '').trim().toUpperCase()])
  );
  // Urutan zona yang diminta: Racking → Floor → Container → Freezer.
  const ZONE_ORDER: Record<string, number> = {
    RACKING: 1,
    FLOOR: 2,
    CONTAINER: 3,
    FREEZER: 4,
  };
  const skuIdMap = new Map(
    catalog.map((c) => [`${c.namaBarang.trim().toLowerCase()}|${c.entitas}`, c.skuId])
  );

  const refMs = asOf ? dateOnlyMs(asOf) : dateOnlyMs(jakartaDateStr());

  const daysTo = (exp: string): number => {
    if (!exp) return 9999;
    const expMs = dateOnlyMs(exp);
    if (isNaN(expMs) || isNaN(refMs)) return 9999;
    return Math.round((expMs - refMs) / 86400000);
  };

  const map = new Map<
    string,
    { skuId: string; skuName: string; entitas: string; rackId: string; qty: number; expiredDate: string }
  >();

  for (const e of ledger) {
    if (e.qtyIn === 0) continue;
    if (asOf && e.timestamp) {
      // Calendar-date cutoff in Asia/Jakarta (YYYY-MM-DD string compare).
      const entryDate = jakartaDateStr(e.timestamp);
      if (entryDate && entryDate > asOf) continue;
    }

    // Entity: prefer the rack's entity (physical_warehouse — authoritative,
    // same source the dashboard uses), falling back to the ledger entry.
    const entitas = rackEntitas.get(e.rackId) ?? e.entitas;
    if (entity && entity !== 'ALL' && entitas !== entity) continue;

    const exp = e.expiredDate || '';
    const skuKey = e.skuName.trim().toLowerCase();
    const key = `${skuKey}|${e.rackId}|${exp}`;
    let lot = map.get(key);
    if (!lot) {
      lot = {
        skuId: skuIdMap.get(`${skuKey}|${entitas}`) || '',
        skuName: e.skuName,
        entitas,
        rackId: e.rackId,
        qty: 0,
        expiredDate: exp,
      };
      map.set(key, lot);
    }
    lot.qty += e.qtyIn;
  }

  return Array.from(map.values())
    .filter((l) => l.qty > 0)
    .map((l) => ({
      skuId: l.skuId,
      skuName: l.skuName,
      entitas: l.entitas,
      rackId: l.rackId,
      qty: l.qty,
      expiredDate: l.expiredDate || '-',
      daysToExpiry: daysTo(l.expiredDate),
    }))
    .sort((a, b) => {
      // 1) Zona: Racking, Floor, Container, Freezer (zona lain di akhir).
      const zoneA = ZONE_ORDER[rackZone.get(a.rackId) || ''] ?? 99;
      const zoneB = ZONE_ORDER[rackZone.get(b.rackId) || ''] ?? 99;
      if (zoneA !== zoneB) return zoneA - zoneB;

      // 2) Nomor rak A–Z (natural, mis. A0102 sebelum A01010).
      const byRack = a.rackId.localeCompare(b.rackId, 'id', {
        numeric: true,
        sensitivity: 'base',
      });
      if (byRack !== 0) return byRack;

      // 3) Nama barang A–Z.
      const bySku = a.skuName.localeCompare(b.skuName, 'id', {
        numeric: true,
        sensitivity: 'base',
      });
      if (bySku !== 0) return bySku;

      // 4) Tanggal kedaluwarsa terdekat lebih dulu; '-' di akhir.
      if (a.expiredDate === '-' && b.expiredDate === '-') return 0;
      if (a.expiredDate === '-') return 1;
      if (b.expiredDate === '-') return -1;
      return a.expiredDate.localeCompare(b.expiredDate);
    });
}

// ============================================================================
// DASHBOARD AGGREGATIONS
// ============================================================================

export async function getFullDashboard(entity?: EntityFilter) {
  const [lots, warehouse, catalog] = await Promise.all([
    getInventoryLots(),
    getWarehouse(),
    getCatalog(),
  ]);

  const entityWarehouse =
    entity && entity !== 'ALL' ? warehouse.filter((w) => w.entitas === entity) : warehouse;

  const entityCatalog =
    entity && entity !== 'ALL' ? catalog.filter((c) => c.entitas === entity) : catalog;

  const entityWarehouseIds = new Set(entityWarehouse.map((w) => w.rackId));
  const entityCatalogNames = new Set(entityCatalog.map((c) => c.namaBarang.toLowerCase()));

  // Single authoritative entity source: each lot's entitas (rack-derived in
  // getInventoryLots). No catalog-name gating, so stock is never invisible.
  const reqEntity: EntityFilter = entity && entity !== 'ALL' ? entity : 'ALL';
  const matchEntity = (e: string) => reqEntity === 'ALL' || e === reqEntity;
  const filteredLots = lots.filter((l) => matchEntity(l.entitas));

  const activeLots = filteredLots.filter((l) => l.qtySistem > 0);

  const expiredLots = activeLots.filter((l) => l.daysToExpiry < 0);
  const expiringSoon = activeLots.filter(
    (l) => l.daysToExpiry >= 0 && l.daysToExpiry <= 30
  );

  const zoneMap: Record<string, number> = {};
  for (const lot of activeLots) {
    const zone = lot.jenisLokasi || 'Unknown';
    zoneMap[zone] = (zoneMap[zone] || 0) + lot.qtySistem;
  }
  const zoneLabels = getZoneLabels();
  const zoneDistribution = Object.entries(zoneMap)
    .map(([zone, qty]) => ({ zone: zoneLabels[zone] || zone, qty }))
    .sort((a, b) => b.qty - a.qty);

  const skuTotals: Record<string, number> = {};
  for (const lot of activeLots) {
    skuTotals[lot.namaBarang] = (skuTotals[lot.namaBarang] || 0) + lot.qtySistem;
  }
  const topSkus = Object.entries(skuTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([namaBarang, qty]) => ({ namaBarang, qty }));

  const entityRackIds = new Set(entityWarehouse.map((w) => w.rackId));

  // Distinct active racks (in scope) whose NET qty (all lots incl. <= 0,
  // excluding '-' placeholders) is zero or absent.
  const rackNet = new Map<string, number>();
  for (const l of filteredLots) {
    if (l.namaBarang === '-') continue;
    rackNet.set(l.nomorRak, (rackNet.get(l.nomorRak) || 0) + l.qtySistem);
  }
  let emptyRacks = 0;
  for (const rid of entityRackIds) {
    if (!rackNet.has(rid) || rackNet.get(rid) === 0) emptyRacks += 1;
  }

  // SKU-level out-of-stock: active catalog SKUs with no positive net stock.
  const activeCatalog = filterActiveSkus(entityCatalog);
  const stockBySkuKey = new Map<string, number>();
  for (const l of activeLots) {
    const k = `${l.namaBarang.trim().toLowerCase()}|${l.entitas}`;
    stockBySkuKey.set(k, (stockBySkuKey.get(k) || 0) + l.qtySistem);
  }
  const outOfStockSkus = activeCatalog.filter(
    (c) => !(stockBySkuKey.get(`${c.namaBarang.trim().toLowerCase()}|${c.entitas}`) || 0)
  );

  // Accuracy over COUNTED groups only (rack+SKU+entity with an opname
  // record), quantity-weighted and capped at 100.
  const countedGroups = new Map<string, { system: number; soh: number }>();
  for (const l of filteredLots) {
    if (!l.counted || l.namaBarang === '-') continue;
    const k = `${l.nomorRak}|${l.namaBarang.trim().toLowerCase()}|${l.entitas}`;
    const g = countedGroups.get(k) || { system: 0, soh: 0 };
    g.system += l.qtySistem;
    g.soh += l.soh;
    countedGroups.set(k, g);
  }
  let countedSystem = 0;
  let countedAbsVar = 0;
  let countedVariance = 0;
  for (const g of countedGroups.values()) {
    countedSystem += g.system;
    countedAbsVar += Math.abs(g.soh - g.system);
    countedVariance += g.soh - g.system;
  }
  const avgAccuracy =
    countedSystem > 0
      ? Math.max(0, Math.min(100, 100 - (countedAbsVar / countedSystem) * 100))
      : 100;

  const totalSKU = new Set(activeCatalog.map((c) => c.skuId)).size;
  const totalSystemQty = filteredLots
    .filter((l) => l.namaBarang !== '-')
    .reduce((sum, l) => sum + l.qtySistem, 0);
  const totalSOH = filteredLots.reduce((sum, l) => sum + l.soh, 0);

  return {
    entity: entity || 'ALL',
    summary: {
      totalSKU,
      totalSystemQty,
      totalSOH,
      variance: Math.round(countedVariance),
      accuracy: Math.round(avgAccuracy * 100) / 100,
      expiredCount: expiredLots.length,
      expiringCount: expiringSoon.length,
      outOfStockCount: outOfStockSkus.length,
      emptySlots: emptyRacks,
    },
    alerts: {
      expired: expiredLots.slice(0, 10).map((l) => ({
        namaBarang: l.namaBarang,
        nomorRak: l.nomorRak,
        qty: l.qtySistem,
        expiredDate: l.expiredLabel,
        entitas: l.entitas,
      })),
      expiring: expiringSoon.slice(0, 10).map((l) => ({
        namaBarang: l.namaBarang,
        nomorRak: l.nomorRak,
        qty: l.qtySistem,
        expiredDate: l.expiredLabel,
        daysLeft: l.daysToExpiry,
        entitas: l.entitas,
      })),
      outOfStock: outOfStockSkus
        .slice(0, 10)
        .map((c) => ({ namaBarang: c.namaBarang, entitas: c.entitas })),
    },
    charts: {
      topSkus: topSkus.map((s) => ({ ...s, entitas: entity || 'ALL' })),
      zoneDistribution: zoneDistribution.map((z) => ({ ...z, entitas: entity || 'ALL' })),
    },
    inventory: filteredLots,
    calculatorSummary: await getCalculatorSummary(entity),
  };
}

export async function getFefoLots(limit = 50, entity?: EntityFilter) {
  const lots = await getInventoryLots();
  return lots
    .filter((l) => l.qtySistem > 0 && (!entity || entity === 'ALL' || l.entitas === entity))
    .sort((a, b) => a.daysToExpiry - b.daysToExpiry)
    .slice(0, limit)
    .map((l) => ({
      namaBarang: l.namaBarang,
      nomorRak: l.nomorRak,
      qtySistem: l.qtySistem,
      daysToExpiry: l.daysToExpiry,
      expiredLabel: l.expiredLabel,
      statusFefo: l.statusFefo,
      category: l.category,
      entitas: l.entitas,
    }));
}

// ============================================================================
// WAREHOUSE HEALTH CHECK
// ============================================================================

export async function getWarehouseHealth() {
  const [ledger, catalog, warehouse, lots] = await Promise.all([
    getLedger(),
    getCatalog(),
    getWarehouse(),
    getInventoryLots(),
  ]);

  const activeRacks = warehouse.filter((w) => w.status === 'Active');
  const totalMasterRacks = activeRacks.length;
  const activeSkus = catalog.filter((c) => c.status === 'Active').length;

  const racksWithStock = new Set(ledger.filter((l) => l.qtyIn > 0).map((l) => l.rackId));
  const synced = activeRacks.filter((r) => racksWithStock.has(r.rackId)).length;

  return {
    totalMasterRacks,
    inventoryRows: lots.length,
    uniqueMasterSkus: activeSkus,
    synced,
    coverage: totalMasterRacks ? Math.round((synced / totalMasterRacks) * 100) : 100,
    issues: 0,
    emptyRacks: totalMasterRacks - racksWithStock.size,
    racksWithStock: racksWithStock.size,
    missingInInventory: [],
    skuMismatch: [],
    orphanRacks: [],
  };
}

// ============================================================================
// CALCULATOR SUMMARY (Dashboard KPIs & KRITIS Alerts)
// ============================================================================

/**
 * Fetches inventory data and computes calculator-based summary for dashboard.
 * Includes KRITIS/AMAN/OVERSTOCK counts, inventory value, reorder value, and top KRITIS SKUs.
 */
export async function getCalculatorSummary(entity?: EntityFilter): Promise<CalculatorSummary> {
  const [lots, catalog, ledger] = await Promise.all([
    getInventoryLots(),
    getCatalog(),
    getLedger(),
  ]);

  const entityFilter = entity || 'ALL';
  const results = filterActiveSkus(
    calculateInventoryMetrics({ lots, catalog, ledger, entity: entityFilter })
  );

  const kritisItems = results.filter((r) => r.status === 'KRITIS');
  const amanItems = results.filter((r) => r.status === 'AMAN');
  const overstockItems = results.filter((r) => r.status === 'OVERSTOCK');

  const totalInventoryValue = results.reduce((sum, r) => sum + r.inventoryValue, 0);
  const totalSaranOrderValue = results.reduce((sum, r) => sum + r.saranOrderQty * r.unitCost, 0);

  const topKritis = kritisItems
    .sort((a, b) => a.coverageDays - b.coverageDays)
    .slice(0, 10)
    .map((r) => {
      // 999 adalah sentinel "tanpa pemakaian" — tampilkan sebagai ∞.
      const noUsage = !(r.avgDailyUsage > 0);
      return {
        skuName: r.skuName,
        doi: noUsage || !Number.isFinite(r.doi) ? '∞' : r.doi.toFixed(1),
        coverageDays:
          noUsage || !Number.isFinite(r.coverageDays) ? '∞' : r.coverageDays.toFixed(1),
        entitas: r.entitas,
      };
    });

  return {
    kritisCount: kritisItems.length,
    amanCount: amanItems.length,
    overstockCount: overstockItems.length,
    totalInventoryValue,
    totalSaranOrderValue,
    topKritis,
  };
}

// ============================================================================
// STOCK BY SKU (for stock tables)
// ============================================================================

export async function getStockBySku(search?: string) {
  const lots = await getInventoryLots();
  const catalog = await getCatalog();
  const catalogByName = new Map(catalog.map((c) => [c.namaBarang.toLowerCase(), c]));

  let activeLots = lots.filter((l) => l.qtySistem > 0);
  if (search) {
    const term = search.toLowerCase();
    activeLots = activeLots.filter(
      (l) =>
        l.namaBarang.toLowerCase().includes(term) || l.nomorRak.toLowerCase().includes(term)
    );
  }

  const skuMap: Record<string, any> = {};

  for (const lot of activeLots) {
    const key = lot.namaBarang.toLowerCase();
    if (!skuMap[key]) {
      const masterEntry = catalogByName.get(key);
      skuMap[key] = {
        namaBarang: lot.namaBarang,
        category: masterEntry?.kategori || '',
        barcode: masterEntry?.barcode || '',
        unit: masterEntry?.satuan || 'Pcs',
        totalQtySystem: 0,
        totalSoh: 0,
        rackCount: 0,
        earliestExpiry: '9999-12-31',
        earliestExpiryDate: '-',
        statusFefo: 'OK',
        racks: [],
        moreRacks: 0,
      };
    }
    const entry = skuMap[key];
    entry.totalQtySystem += lot.qtySistem;
    entry.totalSoh += lot.soh;
    entry.rackCount++;
    entry.racks.push(lot.nomorRak);

    if (lot.tanggalExpired && lot.tanggalExpired < entry.earliestExpiry) {
      entry.earliestExpiry = lot.tanggalExpired;
      entry.earliestExpiryDate = formatDateShort(lot.tanggalExpired);
    }

    const statusOrder = { EXPIRED: 4, 'EXPIRED HARI INI': 3, HABIS: 2, OK: 1 };
    if (
      (statusOrder[lot.statusFefo as keyof typeof statusOrder] || 0) >
      (statusOrder[entry.statusFefo as keyof typeof statusOrder] || 0)
    ) {
      entry.statusFefo = lot.statusFefo;
    }
  }

  return Object.values(skuMap)
    .map((s: any) => ({
      ...s,
      moreRacks: Math.max(0, s.racks.length - 3),
      racks: s.racks.slice(0, 3),
    }))
    .sort((a, b) => a.namaBarang.localeCompare(b.namaBarang));
}

export async function getStockDetail(search: string = '', entity?: EntityFilter) {
  const [lots, warehouse] = await Promise.all([getInventoryLots(), getWarehouse()]);

  const filteredWarehouse =
    entity && entity !== 'ALL' ? warehouse.filter((w) => w.entitas === entity) : warehouse;
  const entityRackIds = new Set(filteredWarehouse.map((w) => w.rackId));

  return lots
    .filter(
      (l) =>
        entityRackIds.has(l.nomorRak) &&
        (!search ||
          l.namaBarang.toLowerCase().includes(search.toLowerCase()) ||
          l.nomorRak.toLowerCase().includes(search.toLowerCase()))
    )
    .map((l) => ({
      nomorRak: l.nomorRak,
      namaBarang: l.namaBarang,
      qtySistem: l.qtySistem,
      soh: l.soh,
      variance: l.variance,
      akurasi: l.akurasi,
      statusFefo: l.statusFefo,
      urutanFefo: l.urutanFefo,
      stockPicking: l.stockPicking,
      tanggalInbound: l.tanggalInbound,
      tanggalExpired: l.tanggalExpired,
      expiredLabel: l.expiredLabel,
      daysToExpiry: l.daysToExpiry,
      barcode: l.barcode,
      category: l.category,
      unit: l.unit,
      entitas: l.entitas,
    }))
    .sort(
      (a, b) =>
        a.namaBarang.localeCompare(b.namaBarang) || a.nomorRak.localeCompare(b.nomorRak)
    );
}

// ============================================================================
// INBOUND SUBMISSION (Writes to Ledger)
// ============================================================================

export async function submitInbound(data: {
  entitas: 'BBB' | 'BBT';
  barcode: string;
  namaBarang: string;
  totalQty: number;
  tanggalInbound: string;
  tanggalKadaluarsa: string;
  nomorSJ: string;
  rack1?: string; qtyRack1?: number;
  rack2?: string; qtyRack2?: number;
  rack3?: string; qtyRack3?: number;
  rack4?: string; qtyRack4?: number;
  rack5?: string; qtyRack5?: number;
  rack6?: string; qtyRack6?: number;
  remarks: string;
}) {
  const catalogAll = await getCatalog();
  const skuCandidates = catalogAll.filter(
    (c) => c.namaBarang.trim().toLowerCase() === data.namaBarang.trim().toLowerCase()
  );
  const sku = skuCandidates.find((c) => c.entitas === data.entitas);
  if (!sku) {
    if (skuCandidates.length > 0) {
      throw new Error(
        `SKU "${data.namaBarang}" milik entitas ${skuCandidates[0].entitas}, tidak sesuai dengan entitas inbound ${data.entitas}.`
      );
    }
    throw new Error(`SKU "${data.namaBarang}" tidak ditemukan di Catalog.`);
  }

  const warehouse = await getWarehouse();
  const rackByLowerId = new Map(warehouse.map((w) => [w.rackId.toLowerCase(), w]));
  const racks = [
    { rack: data.rack1, qty: data.qtyRack1 || 0 },
    { rack: data.rack2, qty: data.qtyRack2 || 0 },
    { rack: data.rack3, qty: data.qtyRack3 || 0 },
    { rack: data.rack4, qty: data.qtyRack4 || 0 },
    { rack: data.rack5, qty: data.qtyRack5 || 0 },
    { rack: data.rack6, qty: data.qtyRack6 || 0 },
  ];

  // Reject negative/non-finite quantities and canonicalize + aggregate
  // per rack (case-insensitive) before any write.
  const byRack = new Map<string, { rackId: string; qty: number }>();
  for (const { rack, qty } of racks) {
    if (!Number.isFinite(qty) || qty < 0) {
      throw new Error(`Qty rack tidak valid untuk rack "${rack || '-'}" (harus >= 0)`);
    }
    if (!rack || qty === 0) continue;
    const rec = rackByLowerId.get(rack.toLowerCase());
    if (!rec || rec.entitas !== data.entitas) {
      throw new Error(
        `Rack "${rack}" tidak ditemukan atau tidak milik entitas ${data.entitas} di Physical_Warehouse.`
      );
    }
    const prev = byRack.get(rec.rackId);
    byRack.set(rec.rackId, { rackId: rec.rackId, qty: (prev?.qty || 0) + qty });
  }

  // Capacity check (aggregated; only racks with a configured limit).
  if (byRack.size > 0) {
    const ledgerNow = await getLedger();
    const totals = new Map<string, number>();
    for (const e of ledgerNow) {
      const k = e.rackId.toLowerCase();
      totals.set(k, (totals.get(k) || 0) + e.qtyIn);
    }
    for (const { rackId, qty } of byRack.values()) {
      const rec = rackByLowerId.get(rackId.toLowerCase())!;
      if (rec.maxQty !== null && rec.maxQty !== undefined) {
        const current = totals.get(rackId.toLowerCase()) || 0;
        if (current + qty > rec.maxQty) {
          throw new Error(
            `Rack ${rackId} melebihi batas qty (saat ini ${current}, batas ${rec.maxQty}, inbound ${qty}).`
          );
        }
      }
    }
  }

  let written = 0;
  const timestamp = data.tanggalInbound || new Date().toISOString();
  for (const { rackId, qty } of byRack.values()) {
    await appendLedgerEntry({
      recordId: `REC-${Date.now()}-${written}-${Math.floor(Math.random() * 1e6)}`,
      timestamp,
      skuName: data.namaBarang,
      rackId,
      qtyIn: qty,
      expiredDate: data.tanggalKadaluarsa,
      sjNumber: data.nomorSJ || '',
      remarks: data.remarks || '',
      entitas: data.entitas,
    });
    written++;
  }

  return {
    success: true,
    message: `Data inbound berhasil disimpan (${written} alokasi rack).`,
  };
}

// ============================================================================
// PICKING LIST (Outbound)
// ============================================================================

export interface PickingListRow {
  itemId: string;
  pickingListNo: string;
  roNumber: string;
  customer: string;
  branch: string;
  doNumber: string;
  outletNama: string;
  cluster: string;
  roDate: string;
  rackId: string;
  skuName: string;
  qtyPick: number;
  qtyPicked: number;
  expiredDate: string;
  zone: string;
  sequence: number;
  entitas: string;
  status: string;
  timestamp: string;
}

/**
 * Creates a picking list + its items in a single operation.
 */
export async function createPickingList(header: {
  pickingListNo: string;
  roNumber: string;
  customer: string;
  branch: string;
  roDate: string;
  entitas: 'BBB' | 'BBT';
  /** Nomor DO dari Order Outlet (opsional) + nama outlet tujuan. */
  doNumber?: string;
  outletNama?: string;
  /** Nama cluster (judul picking list, mis. "BBT TRAGA 2"). */
  cluster?: string;
  allocations: Array<{
    rackId: string;
    skuName: string;
    qtyAllocated: number;
    expiredDate: string;
    zone: string;
    sequence: number;
  }>;
}): Promise<void> {
  // Try the full insert (RO details + zone/sequence columns); fall back to
  // the legacy shape when the picking_list_details migration is not applied
  // yet, so outbound keeps working either way.
  const tryInsertHeader = async (withDetails: boolean) => {
    const row: Record<string, unknown> = {
      picking_list_no: header.pickingListNo,
      status: 'PENDING',
      entitas: header.entitas,
    };
    if (withDetails) {
      const outlet = header.outletNama || header.customer || '';
      row.ro_number = header.roNumber || '';
      row.customer = header.customer || outlet || '';
      // Cluster disimpan di kolom branch (kompatibel tanpa migrasi baru).
      row.branch = header.cluster || header.branch || '';
      row.ro_date = header.roDate ? header.roDate.slice(0, 10) : null;
      if (header.doNumber) row.do_number = header.doNumber;
      if (outlet) row.outlet_nama = outlet;
    }
    const { data: pl, error } = await supabaseAdmin
      .from('picking_list')
      .insert(row)
      .select('id')
      .single();
    if (error) throw error;
    return pl;
  };

  let pl: { id: number };
  try {
    pl = await tryInsertHeader(true);
  } catch {
    pl = await tryInsertHeader(false);
  }

  const itemsWithDetails = header.allocations.map((a) => ({
    picking_list_id: pl.id,
    sku_name: a.skuName,
    qty_requested: a.qtyAllocated,
    qty_allocated: a.qtyAllocated,
    qty_picked: 0,
    rack_id: a.rackId,
    expired_date: a.expiredDate ? a.expiredDate.slice(0, 10) : null,
    status: 'PENDING',
    zone: a.zone || '',
    sequence: a.sequence ?? null,
  }));
  const legacyItems = header.allocations.map((a) => ({
    picking_list_id: pl.id,
    sku_name: a.skuName,
    qty_requested: a.qtyAllocated,
    qty_allocated: a.qtyAllocated,
    qty_picked: 0,
    rack_id: a.rackId,
    expired_date: a.expiredDate ? a.expiredDate.slice(0, 10) : null,
    status: 'PENDING',
  }));

  const { error: itemsErr } = await supabaseAdmin
    .from('picking_list_items')
    .insert(itemsWithDetails);
  if (itemsErr) {
    const retry = await supabaseAdmin.from('picking_list_items').insert(legacyItems);
    if (retry.error) throw new Error(`[picking_list_items] ${retry.error.message}`);
  }
}

/**
 * Reads picking-list rows for Excel export, shaped like the legacy
 * Picking_List sheet (each allocation = one row).
 */
export async function getPickingListRows(pickingListNo?: string): Promise<PickingListRow[]> {
  let headerQuery = supabaseAdmin.from('picking_list').select('*');
  if (pickingListNo) headerQuery = headerQuery.eq('picking_list_no', pickingListNo);

  const { data: headers, error: hErr } = await headerQuery;
  if (hErr) throw new Error(`[picking_list] ${hErr.message}`);
  if (!headers || headers.length === 0) return [];

  const headerIds = headers.map((h: any) => h.id);
  const { data: items, error: iErr } = await supabaseAdmin
    .from('picking_list_items')
    .select('*')
    .in('picking_list_id', headerIds);
  if (iErr) throw new Error(`[picking_list_items] ${iErr.message}`);

  const headerMap = new Map(headers.map((h: any) => [h.id, h]));
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const sortedItems = [...(items || [])].sort((a: any, b: any) => {
    const sa =
      a.sequence === null || a.sequence === undefined
        ? Number.MAX_SAFE_INTEGER
        : Number(a.sequence);
    const sb =
      b.sequence === null || b.sequence === undefined
        ? Number.MAX_SAFE_INTEGER
        : Number(b.sequence);
    if (sa !== sb) return sa - sb;
    return collator.compare(String(a.rack_id || ''), String(b.rack_id || ''));
  });
  const rows: PickingListRow[] = sortedItems.map((it: any, idx: number) => {
    const h = headerMap.get(it.picking_list_id) as any;
    const headerCustomer = _str(h?.customer);
    const headerBranch = _str(h?.branch);
    const headerOutlet = _str(h?.outlet_nama);
    const explicitCluster = _str(h?.cluster);
    const cluster =
      explicitCluster ||
      (headerBranch && headerBranch !== headerOutlet && headerBranch !== headerCustomer
        ? headerBranch
        : '');
    return {
      itemId: _str(it.id),
      pickingListNo: _str(h?.picking_list_no),
      roNumber: _str(h?.ro_number),
      customer: headerCustomer,
      branch: headerBranch,
      doNumber: _str(h?.do_number),
      outletNama: headerOutlet,
      cluster,
      roDate: h?.ro_date ? toDateOnly(h.ro_date) : toDateOnly(h?.created_at),
      rackId: _str(it.rack_id),
      skuName: _str(it.sku_name),
      qtyPick: _num(it.qty_allocated),
      qtyPicked: _num(it.qty_picked),
      expiredDate: toDateOnly(it.expired_date),
      zone: _str(it.zone),
      sequence:
        it.sequence === null || it.sequence === undefined ? idx + 1 : _num(it.sequence),
      entitas: _entity(h?.entitas),
      status: _str(it.status),
      timestamp: _str(h?.created_at),
    };
  });

  return rows;
}

// ============================================================================
// BACKWARD COMPATIBILITY & HELPER FUNCTIONS
// ============================================================================

export interface MasterSkuEntry {
  skuName: string;
  category: string;
  unit: string;
  barcode: string;
  locationType: string;
}

export interface MasterRackEntry {
  rack: string;
  skuName: string;
  qty: number;
  locationType: string;
}

export interface MasterMap {
  bySku: Record<string, MasterSkuEntry>;
  racks: MasterRackEntry[];
}

export async function getMasterMap(): Promise<MasterMap> {
  const [catalog, warehouse, ledger] = await Promise.all([
    getCatalog(),
    getWarehouse(),
    getLedger(),
  ]);

  const bySku: Record<string, MasterSkuEntry> = {};
  for (const c of catalog) {
    if (c.status === 'Active') {
      bySku[c.namaBarang.toLowerCase()] = {
        skuName: c.namaBarang,
        category: c.kategori,
        unit: c.satuan,
        barcode: c.barcode || '',
        locationType: '',
      };
    }
  }

  const rackStock = new Map<string, number>();
  for (const l of ledger) {
    rackStock.set(l.rackId, (rackStock.get(l.rackId) || 0) + l.qtyIn);
  }

  const racks: MasterRackEntry[] = [];
  for (const w of warehouse) {
    if (w.status === 'Active') {
      const ledgerEntry = ledger.find((l) => l.rackId === w.rackId && l.qtyIn > 0);
      racks.push({
        rack: w.rackId,
        skuName: ledgerEntry?.skuName || '',
        qty: rackStock.get(w.rackId) || 0,
        locationType: w.jenisLokasi,
      });
    }
  }

  return { bySku, racks };
}

export async function getRackDetailsBySKU(
  skuName: string
): Promise<{ rack: string; qtySistem: number }[]> {
  const [ledger, warehouse] = await Promise.all([getLedger(), getWarehouse()]);

  const key = skuName.toLowerCase();
  const rackStock = new Map<string, number>();

  for (const l of ledger) {
    if (l.skuName.toLowerCase() === key) {
      rackStock.set(l.rackId, (rackStock.get(l.rackId) || 0) + l.qtyIn);
    }
  }

  const seen = new Set<string>();
  const uniqueRacks = warehouse
    .filter((w) => w.status === 'Active')
    .map((w) => w.rackId)
    .filter((r) => r && !seen.has(r) && seen.add(r))
    .sort();

  return uniqueRacks.map((rack) => ({
    rack,
    qtySistem: rackStock.get(rack) || 0,
  }));
}
