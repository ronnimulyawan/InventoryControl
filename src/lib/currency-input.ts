/**
 * Parse input uang format Indonesia (mendukung pemisah ribuan titik/koma)
 * menjadi angka murni.
 *
 * Contoh:
 *  "50.000"       -> 50000
 *  "1.250.000"    -> 1250000
 *  "1.250.000,50" -> 1250000.5
 *  "1250000.50"   -> 1250000.5
 *  "50000"        -> 50000
 */
export function parseCurrencyInput(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (raw === null || raw === undefined) return 0;

  let s = String(raw).trim().replace(/[^\d.,-]/g, '');
  if (!s) return 0;

  const negative = s.startsWith('-');
  s = s.replace(/-/g, '');

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  if (lastComma > lastDot) {
    // Format Indonesia: titik = ribuan, koma = desimal
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma) {
    // Koma adalah pemisah ribuan, titik desimal.
    s = s.replace(/,/g, '');
    // Titik terakhir: kalau kelompoknya 3 digit -> pemisah ribuan,
    // selain itu (1-2 digit) -> desimal.
    const parts = s.split('.');
    const last = parts[parts.length - 1];
    if (parts.length > 2 || last.length === 3) {
      s = parts.join('');
    }
  } else {
    s = s.replace(/,/g, '');
  }

  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return negative ? -n : n;
}

/**
 * Bersihkan noise floating-point hasil formula Excel (mis. 50000.0000004985)
 * menjadi maksimal 2 angka desimal: 50000.
 */
export function normalizeUnitCost(value: number | string | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

/** Format angka untuk ditampilkan di input (50.000 / 1.250.000,5). */
export function formatCurrencyInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '0';
  return Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}
