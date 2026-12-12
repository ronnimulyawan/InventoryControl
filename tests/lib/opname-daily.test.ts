// tests/lib/opname-daily.test.ts
import { jakartaDateKey, normalizeOpnameDate, isOpnameForDate } from '@/lib/opname-daily';

let passedCount = 0;
let failedCount = 0;

function it(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    failedCount++;
  }
}

function expect(actual: any) {
  return {
    toBe(expected: any) {
      if (actual !== expected) {
        throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
      }
    },
  };
}

console.log('\n=== Suite: opname daily reset (Asia/Jakarta) ===');

it('jakartaDateKey: 2026-12-12T17:30Z sudah 2026-12-13 di Jakarta', () => {
  expect(jakartaDateKey(new Date('2026-12-12T17:30:00Z'))).toBe('2026-12-13');
});

it('jakartaDateKey: 2026-12-12T16:59Z masih 2026-12-12 di Jakarta', () => {
  expect(jakartaDateKey(new Date('2026-12-12T16:59:00Z'))).toBe('2026-12-12');
});

it('normalizeOpnameDate: date-only disimpan apa adanya', () => {
  expect(normalizeOpnameDate('2026-12-12')).toBe('2026-12-12');
});

it('normalizeOpnameDate: timestamp penuh dikonversi ke tanggal Jakarta', () => {
  expect(normalizeOpnameDate('2026-12-12T17:30:00.000Z')).toBe('2026-12-13');
});

it('normalizeOpnameDate: string kosong/tidak valid -> kosong', () => {
  expect(normalizeOpnameDate('')).toBe('');
  expect(normalizeOpnameDate('bukan-tanggal')).toBe('');
});

it('isOpnameForDate: hitungan hari ini berlaku', () => {
  expect(isOpnameForDate('2026-12-13', '2026-12-13')).toBe(true);
});

it('isOpnameForDate: hitungan kemarin sudah ter-reset', () => {
  expect(isOpnameForDate('2026-12-12', '2026-12-13')).toBe(false);
});

it('isOpnameForDate: kosong tidak pernah berlaku', () => {
  expect(isOpnameForDate('', '2026-12-13')).toBe(false);
});

console.log(`\n========================================`);
console.log(`Total: ${passedCount + failedCount} | Passed: ${passedCount} | Failed: ${failedCount}`);
console.log(`========================================\n`);

if (failedCount > 0) {
  process.exit(1);
}
