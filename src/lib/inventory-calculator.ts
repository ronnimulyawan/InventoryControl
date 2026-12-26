// src/lib/inventory-calculator.ts
import { CatalogEntry, LedgerEntry, InventoryLot } from './db';
import { calculateForecast } from './forecast';

export interface CalculatorResult {
  skuName: string;
  entitas: 'BBB' | 'BBT';
  currentStock: number; // sum of qty > 0 lots
  unitCost: number;
  avgDailyUsage: number; // from last 30 days outbound ledger
  doi: number; // currentStock / avgDailyUsage (999 sentinel if no usage)
  leadTimeDays: number;
  safetyStockDays: number;
  coverageDays: number; // doi - leadTimeDays
  status: 'KRITIS' | 'AMAN' | 'OVERSTOCK';
  safetyStockQty: number; // avgDailyUsage * safetyStockDays
  ropQty: number; // avgDailyUsage * leadTimeDays + safetyStockQty
  saranOrderQty: number; // max(0, ropQty - currentStock)
  inventoryValue: number; // currentStock * unitCost
  forecast30d: number; // weighted forecast next 30 days
  forecastPerDay: number;
  forecastStatus: 'OK' | 'LOW_DATA';
  forecastMethod: string; // e.g. 'WMA-5m'
  activeFlag?: boolean;
}

export interface CalculatorInput {
  lots: InventoryLot[];
  catalog: CatalogEntry[];
  ledger: LedgerEntry[];
  entity: 'BBB' | 'BBT' | 'ALL';
}

type Entitas = 'BBB' | 'BBT';

const DEFAULT_LEAD_TIME_DAYS = 3;
const DEFAULT_SAFETY_STOCK_DAYS = 3;
const MONTHS_IN_FORECAST_HISTORY = 12;
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

function normalizeName(name: unknown): string {
  return String(name ?? '').trim().toLowerCase();
}

function toEntity(value: unknown): Entitas {
  return String(value ?? '').trim().toUpperCase() === 'BBT' ? 'BBT' : 'BBB';
}

function jakartaYearMonth(date: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  return { year, month };
}

function jakartaMonthStartMs(year: number, month: number): number {
  return Date.UTC(year, month - 1, 1) - JAKARTA_OFFSET_MS;
}

/**
 * Rentang bulan kalender lengkap terakhir (Asia/Jakarta), urut lama → baru.
 * Bulan berjalan yang belum selesai tidak diikutkan agar demand bulan ini
 * tidak diremehkan (sesuai spesifikasi forecast).
 */
function buildCompleteMonthRanges(
  count: number,
  now: Date
): Array<{ startMs: number; endMs: number }> {
  const { year, month } = jakartaYearMonth(now);
  const ranges: Array<{ startMs: number; endMs: number }> = [];

  for (let i = count; i >= 1; i--) {
    const total = year * 12 + (month - 1) - i;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;

    const nextTotal = total + 1;
    const ny = Math.floor(nextTotal / 12);
    const nm = (nextTotal % 12) + 1;

    ranges.push({
      startMs: jakartaMonthStartMs(y, m),
      endMs: jakartaMonthStartMs(ny, nm) - 1,
    });
  }

  return ranges;
}

export function calculateInventoryMetrics(input: CalculatorInput): CalculatorResult[] {
  const { lots, catalog, ledger, entity } = input;

  // ------------------------------------------------------------------------
  // Peta rak -> entitas. Sama seperti menu Inventory / Stock Opname, entitas
  // sebuah transaksi ditentukan dari rak fisiknya (physical_warehouse),
  // bukan dari kolom ledger.entitas yang bisa saja keliru pada data lama.
  // ------------------------------------------------------------------------
  const rackEntity = new Map<string, Entitas>();
  for (const lot of lots) {
    const rackKey = String(lot.nomorRak ?? '').trim().toLowerCase();
    if (!rackKey) continue;
    if (!rackEntity.has(rackKey)) rackEntity.set(rackKey, toEntity(lot.entitas));
  }
  const entryEntity = (entry: LedgerEntry): Entitas => {
    const rackKey = String(entry.rackId ?? '').trim().toLowerCase();
    return rackEntity.get(rackKey) ?? toEntity(entry.entitas);
  };

  // ------------------------------------------------------------------------
  // Stok aktual per SKU + entitas — agregat lot dengan qty > 0, sumber data
  // yang sama dengan menu Inventory (getInventoryLots / getStockAsOf).
  // ------------------------------------------------------------------------
  const stockByKey = new Map<string, number>();
  const inventorySku = new Map<string, { skuName: string; entitas: Entitas }>();

  for (const lot of lots) {
    const name = String(lot.namaBarang ?? '').trim();
    if (!name || name === '-') continue;
    if (!(Number(lot.qtySistem) > 0)) continue;

    const entitas = toEntity(lot.entitas);
    const key = `${normalizeName(name)}|${entitas}`;

    stockByKey.set(key, (stockByKey.get(key) || 0) + Number(lot.qtySistem));
    if (!inventorySku.has(key)) inventorySku.set(key, { skuName: name, entitas });
  }

  // ------------------------------------------------------------------------
  // Pre-agregasi pemakaian (outbound / qty_in negatif) sekali jalan:
  //  - total 30 hari terakhir (untuk avgDailyUsage / DOI / ROP)
  //  - total per bulan kalender lengkap 12 bulan terakhir (untuk forecast)
  // ------------------------------------------------------------------------
  const now = new Date();
  const nowMs = now.getTime();
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const monthRanges = buildCompleteMonthRanges(MONTHS_IN_FORECAST_HISTORY, now);

  const outbound30 = new Map<string, number>();
  const monthlyOutbound = new Map<string, number[]>();

  for (const entry of ledger) {
    const qty = Number(entry.qtyIn);
    if (!Number.isFinite(qty) || qty >= 0) continue; // hanya outbound
    const nameKey = normalizeName(entry.skuName);
    if (!nameKey) continue;

    const entitas = entryEntity(entry);
    const key = `${nameKey}|${entitas}`;

    const t = new Date(entry.timestamp).getTime();
    if (!Number.isFinite(t)) continue;

    if (t >= thirtyDaysAgoMs && t <= nowMs) {
      outbound30.set(key, (outbound30.get(key) || 0) + Math.abs(qty));
    }

    for (let i = 0; i < monthRanges.length; i++) {
      const range = monthRanges[i];
      if (t >= range.startMs && t <= range.endMs) {
        let arr = monthlyOutbound.get(key);
        if (!arr) {
          arr = new Array<number>(monthRanges.length).fill(0);
          monthlyOutbound.set(key, arr);
        }
        arr[i] += Math.abs(qty);
        break;
      }
    }
  }

  const buildResult = (
    skuName: string,
    entitas: Entitas,
    options: {
      unitCost: number;
      leadTimeDays: number;
      safetyStockDays: number;
      activeFlag?: boolean;
    }
  ): CalculatorResult => {
    const key = `${normalizeName(skuName)}|${entitas}`;

    const currentStock = stockByKey.get(key) || 0;
    const unitCost = Number.isFinite(options.unitCost) ? options.unitCost : 0;

    const totalOutbound30 = outbound30.get(key) || 0;
    const avgDailyUsage = totalOutbound30 / 30;

    // 999 sentinel = tidak ada pemakaian tercatat; menjaga JSON tetap finite.
    const doi = avgDailyUsage > 0 ? currentStock / avgDailyUsage : 999;

    const leadTimeDays = Number.isFinite(options.leadTimeDays)
      ? options.leadTimeDays
      : DEFAULT_LEAD_TIME_DAYS;
    const safetyStockDays = Number.isFinite(options.safetyStockDays)
      ? options.safetyStockDays
      : DEFAULT_SAFETY_STOCK_DAYS;

    const coverageDays = doi - leadTimeDays;

    // Stok kosong (0) selalu KRITIS — termasuk SKU yang belum punya riwayat
    // pemakaian sekalipun; jangan sampai stok habis berstatus AMAN.
    let status: 'KRITIS' | 'AMAN' | 'OVERSTOCK';
    if (currentStock <= 0) {
      status = 'KRITIS';
    } else if (avgDailyUsage <= 0) {
      // Ada stok tapi belum ada pemakaian tercatat: DOI tak terhingga → AMAN.
      status = 'AMAN';
    } else if (coverageDays < 0) {
      status = 'KRITIS';
    } else if (leadTimeDays > 0 && coverageDays > leadTimeDays * 3) {
      status = 'OVERSTOCK';
    } else {
      status = 'AMAN';
    }

    const safetyStockQty = avgDailyUsage * safetyStockDays;
    const ropQty = avgDailyUsage * leadTimeDays + safetyStockQty;
    const saranOrderQty = Math.max(0, ropQty - currentStock);
    const inventoryValue = currentStock * unitCost;

    const monthlyHistory =
      monthlyOutbound.get(key) || new Array<number>(monthRanges.length).fill(0);
    const forecast = calculateForecast(monthlyHistory);

    return {
      skuName,
      entitas,
      currentStock,
      unitCost,
      avgDailyUsage,
      doi,
      leadTimeDays,
      safetyStockDays,
      coverageDays,
      status,
      safetyStockQty,
      ropQty,
      saranOrderQty,
      inventoryValue,
      forecast30d: forecast.forecast30d,
      forecastPerDay: forecast.forecastPerDay,
      forecastStatus: forecast.forecastStatus,
      forecastMethod: forecast.forecastMethod,
      activeFlag: options.activeFlag ?? true,
    };
  };

  const results: CalculatorResult[] = [];
  const seenKeys = new Set<string>();

  // 1) Satu baris per SKU di Catalog (entitas sesuai filter).
  const filteredCatalog = catalog.filter(
    (item) => entity === 'ALL' || item.entitas === entity
  );
  for (const catalogEntry of filteredCatalog) {
    const skuName = catalogEntry.namaBarang;
    const entitas = toEntity(catalogEntry.entitas);
    const key = `${normalizeName(skuName)}|${entitas}`;
    seenKeys.add(key);

    results.push(
      buildResult(skuName, entitas, {
        unitCost: catalogEntry.unitCost || 0,
        leadTimeDays: catalogEntry.leadTimeDays,
        safetyStockDays: catalogEntry.safetyStockDays,
        activeFlag: catalogEntry.activeFlag ?? true,
      })
    );
  }

  // 2) SKU yang benar-benar ada di stok Inventory tapi belum terdaftar di
  // Catalog tetap ditampilkan (harga 0, LT & safety stock default) agar
  // stok aktual tidak tersembunyi dari kalkulator.
  for (const [key, info] of inventorySku.entries()) {
    if (seenKeys.has(key)) continue;
    if (entity !== 'ALL' && info.entitas !== entity) continue;

    results.push(
      buildResult(info.skuName, info.entitas, {
        unitCost: 0,
        leadTimeDays: DEFAULT_LEAD_TIME_DAYS,
        safetyStockDays: DEFAULT_SAFETY_STOCK_DAYS,
        activeFlag: true,
      })
    );
  }

  return results;
}
