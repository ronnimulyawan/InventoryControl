// src/lib/opname-daily.ts
// Helper murni untuk reset SOH harian pada Stock Opname.
// Hari dihitung mengikuti kalender Asia/Jakarta (00:00–23:59 WIB), sama
// dengan zona waktu operasional gudang.

/** Kunci tanggal kalender (YYYY-MM-DD) di Asia/Jakarta untuk sebuah waktu. */
export function jakartaDateKey(input: Date | string = new Date()): string {
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Normalisasi nilai tanggal_opname dari DB menjadi kunci YYYY-MM-DD.
 * Nilai date-only disimpan apa adanya; timestamp penuh dikonversi ke
 * tanggal Jakarta-nya.
 */
export function normalizeOpnameDate(tanggal: string): string {
  if (!tanggal) return '';
  const s = String(tanggal);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!m) return '';
  return s.includes('T') ? jakartaDateKey(s) : m[1];
}

/**
 * True bila hitungan opname tersimpan berlaku untuk hari yang diminta
 * (default: hari ini, Asia/Jakarta). Hitungan hari sebelumnya dianggap
 * sudah ter-reset (SOH = 0) sampai diinput ulang.
 */
export function isOpnameForDate(
  tanggalOpname: string,
  todayKey: string = jakartaDateKey()
): boolean {
  const key = normalizeOpnameDate(tanggalOpname);
  return key !== '' && key === todayKey;
}
