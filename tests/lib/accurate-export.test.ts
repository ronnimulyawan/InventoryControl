// tests/lib/accurate-export.test.ts
// Tes parser file export Excel Accurate (tanpa API):
//  - BBB: Kuantitas Barang per Gudang (Nama Barang | Nama Satuan | Kuantitas)
//  - BBT: Item Quantity per Warehouse (Item Name | Quantity)
import * as XLSX from 'xlsx';
import { parseAccurateExport, parseAccurateQty } from '@/lib/accurate-export';

let passed = 0;
let failed = 0;

function it(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err instanceof Error ? err.message : err}`);
    failed++;
  }
}

function expect(actual: unknown, expected: unknown, label = '') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label ? label + ': ' : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function makeWorkbook(aoa: (string | number)[][]): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return out as ArrayBuffer;
}

console.log('=== Suite: accurate-export.ts ===');

it('parse qty format Indonesia & internasional', () => {
  expect(parseAccurateQty('2.060'), 2060);
  expect(parseAccurateQty('1.234,5'), 1234.5);
  expect(parseAccurateQty('12,5'), 12.5);
  expect(parseAccurateQty('12 Pcs'), 12);
  expect(parseAccurateQty(104500), 104500);
});

it('membaca export BBB (Kuantitas Barang per Gudang)', () => {
  const buf = makeWorkbook([
    ['', 'PT Bangor Berkembang Bersama', '', '', ''],
    ['', 'Kuantitas Barang per Gudang', '', '', ''],
    ['', 'As of Date. 17 Dec 2026', '', '', ''],
    ['', 'Branch : Vittoria', '', '', ''],
    ['', '', 'Nama Barang', 'Nama Sa', 'Kuantitas'],
    ['', '', 'Apron', 'Pcs', 67],
    ['', '', 'BBQ Sauce', 'Pack', 270],
    ['', '', 'Total', '', 337],
  ]);
  const res = parseAccurateExport(buf, 'kuantitas_barang_per_gudang_ptbangorberkemb_261218.xlsx');
  expect(res.entity, 'BBB');
  expect(res.asOfDate, '2026-12-17');
  expect(res.rows.length, 2);
  expect(res.rows[0], { skuName: 'Apron', skuKey: 'apron', qty: 67, unit: 'Pcs' });
  expect(res.totalQty, 337);
});

it('membaca export BBT (Item Quantity per Warehouse)', () => {
  const buf = makeWorkbook([
    ['', 'PT Bangor Berani Terukur', '', '', ''],
    ['', 'Item Quantity per Warehouse', '', '', ''],
    ['', 'As of Date. 17 Des 2026', '', '', ''],
    ['', '', 'Item Name', 'Quantity', ''],
    ['', '', 'BBQ Sauce', 100],
    ['', '', 'Beef Patty Large', '15.960'],
  ]);
  const res = parseAccurateExport(buf, 'item_quantity_per_warehouse_ptbangorberanit_261218.xlsx');
  expect(res.entity, 'BBT');
  expect(res.asOfDate, '2026-12-17');
  expect(res.rows.length, 2);
  expect(res.rows[1], { skuName: 'Beef Patty Large', skuKey: 'beef patty large', qty: 15960, unit: '' });
  expect(res.totalQty, 16060);
});

it('melewati baris duplikat & menolak file format asing', () => {
  const dup = makeWorkbook([
    ['', 'PT Bangor Berani Terukur'],
    ['', 'Item Quantity per Warehouse'],
    ['', 'As of Date. 1 Jan 2027'],
    [],
    ['', '', 'Item Name', 'Quantity'],
    ['', '', 'BBQ Sauce', 10],
    ['', '', 'bbq sauce', 5],
  ]);
  const res = parseAccurateExport(dup, 'item_quantity.xlsx');
  expect(res.rows.length, 1);
  expect(res.duplicateRows, 1);

  const weird = makeWorkbook([['hello', 'world'], ['foo', 'bar']]);
  let threw = false;
  try {
    parseAccurateExport(weird, 'random.xlsx');
  } catch {
    threw = true;
  }
  expect(threw, true);
});

console.log(`\nTotal: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
if (failed > 0) process.exit(1);
