// tests/lib/stage-racks.test.ts
import { stageEntityForRack, isStageRack } from '@/lib/stage-racks';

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

console.log('\n=== Suite: stage rack detection ===');

it('kanonik: Stage-11 = BBT, Stage-12 = BBB', () => {
  expect(stageEntityForRack('Stage-11')).toBe('BBT');
  expect(stageEntityForRack('Stage-12')).toBe('BBB');
});

it('varian produksi: Stage C11 = BBT, Stage C12 = BBB', () => {
  expect(stageEntityForRack('Stage C11')).toBe('BBT');
  expect(stageEntityForRack('Stage C12')).toBe('BBB');
});

it('varian lain: Stage11, STAGE C12, stage-c11 diakui', () => {
  expect(stageEntityForRack('Stage11')).toBe('BBT');
  expect(stageEntityForRack('STAGE C12')).toBe('BBB');
  expect(stageEntityForRack('stage-c11')).toBe('BBT');
  expect(stageEntityForRack('  Stage 12  ')).toBe('BBB');
});

it('rak biasa BUKAN stage: C11, R01, Stage 1, Stage 13', () => {
  expect(isStageRack('C11')).toBe(false);
  expect(isStageRack('R01')).toBe(false);
  expect(isStageRack('Stage 1')).toBe(false);
  expect(isStageRack('Stage 13')).toBe(false);
  expect(isStageRack('')).toBe(false);
});

console.log(`\n========================================`);
console.log(`Total: ${passedCount + failedCount} | Passed: ${passedCount} | Failed: ${failedCount}`);
console.log(`========================================\n`);

if (failedCount > 0) {
  process.exit(1);
}
