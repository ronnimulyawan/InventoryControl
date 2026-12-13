// tests/lib/purchasing.test.ts
import { generatePoNumber, itemReceiptStatus, derivePoStatus } from '@/lib/purchasing';

let passedCount = 0;
let failedCount = 0;

function describe(name: string, fn: () => void) {
  console.log(`\n=== Suite: ${name} ===`);
  fn();
}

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
    toMatch(pattern: RegExp) {
      if (!pattern.test(String(actual))) {
        throw new Error(`Expected ${JSON.stringify(actual)} to match ${pattern}`);
      }
    },
  };
}

describe('generatePoNumber', () => {
  it('format PO-YYMMDD-6digit', () => {
    const po = generatePoNumber(new Date(2026, 11, 13), 0.000001);
    expect(po).toMatch(/^PO-261213-\d{6}$/);
  });

  it('suffix berasal dari nilai acak yang diberikan', () => {
    expect(generatePoNumber(new Date(2026, 0, 5), 0.5)).toBe('PO-260105-500000');
  });
});

describe('itemReceiptStatus', () => {
  it('belum diterima -> BELUM', () => {
    expect(itemReceiptStatus(100, 0)).toBe('BELUM');
  });

  it('kurang -> KURANG', () => {
    expect(itemReceiptStatus(100, 40)).toBe('KURANG');
  });

  it('pas -> PAS', () => {
    expect(itemReceiptStatus(100, 100)).toBe('PAS');
  });

  it('lebih -> LEBIH', () => {
    expect(itemReceiptStatus(100, 120)).toBe('LEBIH');
  });
});

describe('derivePoStatus', () => {
  it('email belum terkirim & belum diterima -> DRAFT', () => {
    expect(derivePoStatus('BELUM', [{ qtyOrder: 10, qtyReceived: 0 }])).toBe('DRAFT');
  });

  it('email terkirim & belum diterima -> TERKIRIM', () => {
    expect(derivePoStatus('TERKIRIM', [{ qtyOrder: 10, qtyReceived: 0 }])).toBe('TERKIRIM');
  });

  it('sebagian diterima -> DITERIMA_SEBAGIAN', () => {
    expect(
      derivePoStatus('TERKIRIM', [
        { qtyOrder: 10, qtyReceived: 10 },
        { qtyOrder: 10, qtyReceived: 3 },
      ])
    ).toBe('DITERIMA_SEBAGIAN');
  });

  it('semua item terpenuhi (termasuk lebih) -> DITERIMA_PENUH', () => {
    expect(
      derivePoStatus('TERKIRIM', [
        { qtyOrder: 10, qtyReceived: 10 },
        { qtyOrder: 10, qtyReceived: 12 },
      ])
    ).toBe('DITERIMA_PENUH');
  });

  it('tanpa item -> bukan DITERIMA_PENUH', () => {
    expect(derivePoStatus('TERKIRIM', [])).toBe('TERKIRIM');
  });
});

console.log(`\n========================================`);
console.log(`Total: ${passedCount + failedCount} | Passed: ${passedCount} | Failed: ${failedCount}`);
console.log(`========================================\n`);

if (failedCount > 0) {
  process.exit(1);
}
