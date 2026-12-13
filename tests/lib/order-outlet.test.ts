// tests/lib/order-outlet.test.ts
import { generateDoNumber, generatePackingNumber } from '@/lib/order-outlet';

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
    toMatch(pattern: RegExp) {
      if (!pattern.test(String(actual))) {
        throw new Error(`Expected ${JSON.stringify(actual)} to match ${pattern}`);
      }
    },
  };
}

console.log('\n=== Suite: order outlet number generators ===');

it('nomor DO berformat DO-YYMMDD-6digit', () => {
  expect(generateDoNumber(new Date(2026, 11, 13), 0.000001)).toMatch(/^DO-261213-\d{6}$/);
});

it('nomor packing berformat PK-YYMMDD-6digit', () => {
  expect(generatePackingNumber(new Date(2026, 0, 5), 0.5)).toBe('PK-260105-500000');
});

it('suffix nol tetap 6 digit', () => {
  expect(generateDoNumber(new Date(2026, 5, 9), 0)).toBe('DO-260609-000000');
});

console.log(`\n========================================`);
console.log(`Total: ${passedCount + failedCount} | Passed: ${passedCount} | Failed: ${failedCount}`);
console.log(`========================================\n`);

if (failedCount > 0) {
  process.exit(1);
}
