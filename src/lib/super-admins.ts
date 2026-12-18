/**
 * Super Admin utama yang dilindungi (tidak dapat dihapus / diubah role-nya).
 * Berlaku di server (API user-service) dan UI Manajemen Pengguna.
 */
export const PRIMARY_SUPER_ADMIN_EMAILS = [
  'roni@vittoria.id',
  'r.mulyawan09@gmail.com',
  'r.mulyawan@gmail.com',
] as const;

export function isPrimarySuperAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return (PRIMARY_SUPER_ADMIN_EMAILS as readonly string[]).includes(clean);
}
