// src/lib/stage-racks.ts
// Deteksi rak Stage untuk alur inbound dua tahap (Admin → Stage → Stockkeeper → Rak).
// Nama kanonik untuk penerimaan baru: Stage-11 (BBT) & Stage-12 (BBB).
// Data produksi juga memakai varian "Stage C11"/"Stage C12" — keduanya diakui.

/** Rak Stage kanonik tempat penerimaan Admin baru masuk. */
export const STAGE_RACK_BY_ENTITY = {
  BBT: 'Stage-11',
  BBB: 'Stage-12',
} as const;

export const STAGE_RACK_IDS: readonly string[] = ['Stage-11', 'Stage-12'];

/**
 * Entitas rak Stage dari namanya, atau null bila bukan rak Stage.
 * Mengenali varian: "Stage-11", "Stage 11", "Stage11", "Stage C11", "Stage-C11", dst.
 * Nomor 11 = BBT, nomor 12 = BBB. Rak biasa seperti "C11" TIDAK dianggap Stage.
 */
export function stageEntityForRack(rackId: string): 'BBT' | 'BBB' | null {
  const normalized = String(rackId || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, ' ');
  const m = normalized.match(/^stage ?c? ?(11|12)$/);
  if (!m) return null;
  return m[1] === '11' ? 'BBT' : 'BBB';
}

export function isStageRack(rackId: string): boolean {
  return stageEntityForRack(rackId) !== null;
}
