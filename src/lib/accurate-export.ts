/**
 * Parser file export Excel dari Accurate Online (tanpa API):
 *  - BBB: laporan "Kuantitas Barang per Gudang"
 *         kolom: Nama Barang | Nama Satuan | Kuantitas
 *  - BBT: laporan "Item Quantity per Warehouse"
 *         kolom: Item Name | Quantity
 * Header memuat nama PT di baris atas & tanggal "As of Date." di baris ke-3.
 */
import * as XLSX from 'xlsx';

export type AccurateExportEntity = 'BBB' | 'BBT';

export interface AccurateExportRow {
  skuName: string;
  /** Kunci pencocokan: nama barang huruf kecil tanpa spasi tepi. */
  skuKey: string;
  qty: number;
  unit: string;
}

export interface AccurateExportResult {
  entity: AccurateExportEntity;
  /** Tanggal data (YYYY-MM-DD) dari "As of Date"; '' bila tidak terdeteksi. */
  asOfDate: string;
  fileName: string;
  sheetName: string;
  rows: AccurateExportRow[];
  totalQty: number;
  duplicateRows: number;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januari: 1,
  feb: 2, february: 2, februari: 2,
  mar: 3, march: 3, maret: 3,
  apr: 4, april: 4,
  may: 5, mei: 5,
  jun: 6, june: 6, juni: 6,
  jul: 7, july: 7, juli: 7,
  aug: 8, august: 8, agu: 8, ags: 8, agustus: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, okt: 10, oktober: 10,
  nov: 11, november: 11, nop: 11,
  dec: 12, december: 12, des: 12, desember: 12,
};

export function normalizeSkuKey(name: string): string {
  return String(name ?? '').trim().toLowerCase();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(year: number, month: number, day: number): string {
  if (year < 2000 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return '';
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return '';
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Parse angka qty dari sel Excel (format Indonesia maupun internasional). */
export function parseAccurateQty(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (value === null || value === undefined) return NaN;
  let s = String(value).trim();
  if (!s) return NaN;
  // Ambil bagian angka di depan bila ada teks satuan menempel (mis. "12 Pcs").
  const m = s.match(/-?[\d.,]+/);
  if (!m) return NaN;
  s = m[0];

  if (s.includes('.') && s.includes(',')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // 1.234,56 → format Indonesia
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // 1,234.56 → format internasional
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  } else if (s.includes('.')) {
    if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  }

  const n = parseFloat(s);
  return Number.isFinite(n) ? n : NaN;
}

interface HeaderInfo {
  rowIdx: number;
  nameCol: number;
  qtyCol: number;
  unitCol: number;
  nameHeader: string;
  qtyHeader: string;
}

function findHeader(aoa: unknown[][]): HeaderInfo | null {
  const maxScan = Math.min(aoa.length, 20);
  for (let r = 0; r < maxScan; r++) {
    const row = aoa[r] || [];
    let nameCol = -1;
    let qtyCol = -1;
    let unitCol = -1;
    let nameHeader = '';
    let qtyHeader = '';

    for (let c = 0; c < row.length; c++) {
      const txt = String(row[c] ?? '').trim().toLowerCase();
      if (!txt) continue;

      if (
        nameCol < 0 &&
        (txt === 'nama barang' ||
          txt === 'item name' ||
          txt === 'nama item' ||
          txt === 'nama produk' ||
          txt.startsWith('nama barang'))
      ) {
        nameCol = c;
        nameHeader = txt;
        continue;
      }

      if (
        unitCol < 0 &&
        (txt === 'satuan' ||
          txt === 'unit' ||
          txt === 'nama satuan' ||
          txt === 'uom' ||
          txt.startsWith('nama sa'))
      ) {
        unitCol = c;
        continue;
      }

      if (
        qtyCol < 0 &&
        (txt === 'kuantitas' ||
          txt === 'quantity' ||
          txt === 'qty' ||
          txt === 'jumlah' ||
          txt === 'kuantitas barang' ||
          txt === 'stok' ||
          txt === 'stock' ||
          txt === 'saldo')
      ) {
        qtyCol = c;
        qtyHeader = txt;
      }
    }

    if (nameCol >= 0 && qtyCol >= 0) {
      return { rowIdx: r, nameCol, qtyCol, unitCol, nameHeader, qtyHeader };
    }
  }
  return null;
}

function detectEntity(
  aoa: unknown[][],
  sheetName: string,
  fileName: string,
  header: HeaderInfo
): AccurateExportEntity | null {
  const meta = (
    aoa
      .slice(0, 5)
      .flat()
      .map((v) => String(v ?? ''))
      .join(' ') +
    ' ' +
    sheetName +
    ' ' +
    fileName
  ).toLowerCase();

  const isBBB =
    meta.includes('berkembang bersama') ||
    meta.includes('bangorberkemb') ||
    meta.includes('kuantitas barang per gudang') ||
    /(^|[^a-z])bbb([^a-z]|$)/.test(meta);
  const isBBT =
    meta.includes('berani terukur') ||
    meta.includes('bangorberanit') ||
    meta.includes('item quantity per warehouse') ||
    /(^|[^a-z])bbt([^a-z]|$)/.test(meta);

  if (isBBB && !isBBT) return 'BBB';
  if (isBBT && !isBBB) return 'BBT';

  // Fallback dari judul kolom.
  if (header.nameHeader.includes('barang') || header.qtyHeader.includes('kuantitas')) {
    return 'BBB';
  }
  if (header.nameHeader.includes('item') || header.qtyHeader.includes('quantity')) {
    return 'BBT';
  }
  if (header.unitCol >= 0) return 'BBB';
  return null;
}

function detectAsOfDate(aoa: unknown[][]): string {
  const maxScan = Math.min(aoa.length, 10);
  for (let r = 0; r < maxScan; r++) {
    for (const cell of aoa[r] || []) {
      if (cell instanceof Date && !isNaN(cell.getTime())) {
        const iso = toIsoDate(cell.getFullYear(), cell.getMonth() + 1, cell.getDate());
        if (iso) return iso;
      }
      const s = String(cell ?? '').trim();
      if (!s) continue;

      // "As of Date. 17 Dec 2026" / "17 Desember 2026"
      let m = s.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})\b/);
      if (m) {
        const month = MONTHS[m[2].toLowerCase()];
        if (month) {
          const iso = toIsoDate(Number(m[3]), month, Number(m[1]));
          if (iso) return iso;
        }
      }
      // dd/mm/yyyy atau dd-mm-yyyy
      m = s.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/);
      if (m) {
        const iso = toIsoDate(Number(m[3]), Number(m[2]), Number(m[1]));
        if (iso) return iso;
      }
      // yyyy-mm-dd
      m = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
      if (m) {
        const iso = toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
        if (iso) return iso;
      }
    }
  }
  return '';
}

export function parseAccurateExport(
  buffer: ArrayBuffer,
  fileName = ''
): AccurateExportResult {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });
  } catch {
    throw new Error('File bukan Excel yang valid (.xlsx/.xls).');
  }

  const sheetName = wb.SheetNames[0];
  const ws = sheetName ? wb.Sheets[sheetName] : null;
  if (!ws) throw new Error('Sheet tidak ditemukan di file Excel.');

  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    raw: true,
  });

  const header = findHeader(aoa);
  if (!header) {
    throw new Error(
      'Format tidak dikenali. Gunakan export "Kuantitas Barang per Gudang" (BBB) atau "Item Quantity per Warehouse" (BBT) dari Accurate.'
    );
  }

  const entity = detectEntity(aoa, sheetName, fileName, header);
  if (!entity) {
    throw new Error('Entitas (BBB/BBT) tidak dapat dideteksi dari file ini.');
  }

  const rows: AccurateExportRow[] = [];
  const seen = new Set<string>();
  let duplicateRows = 0;
  let totalQty = 0;

  for (let r = header.rowIdx + 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    const skuName = String(row[header.nameCol] ?? '').trim();
    if (!skuName) continue;
    if (/^(total|sub\s*total|grand\s*total|jumlah)\b/i.test(skuName)) continue;

    const qty = parseAccurateQty(row[header.qtyCol]);
    if (!Number.isFinite(qty)) continue;

    const unit = header.unitCol >= 0 ? String(row[header.unitCol] ?? '').trim() : '';
    const skuKey = normalizeSkuKey(skuName);
    if (seen.has(skuKey)) {
      duplicateRows += 1;
      continue;
    }
    seen.add(skuKey);

    rows.push({ skuName, skuKey, qty, unit });
    totalQty += qty;
  }

  if (!rows.length) {
    throw new Error('Tidak ada baris barang yang terbaca dari file.');
  }

  return {
    entity,
    asOfDate: detectAsOfDate(aoa),
    fileName,
    sheetName,
    rows,
    totalQty,
    duplicateRows,
  };
}
