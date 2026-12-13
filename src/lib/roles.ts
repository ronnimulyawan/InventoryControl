// src/lib/roles.ts
// Definisi role aplikasi terpusat.

export const APP_ROLES = [
  'super-admin',
  'manager',
  'operator',
  'purchasing',
  'admin-warehouse',
  'picker',
  'outlet',
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export const ROLE_LABELS_ID: Record<string, string> = {
  'super-admin': 'Super Admin',
  manager: 'Manager',
  operator: 'Stockkeeper',
  purchasing: 'Purchasing',
  'admin-warehouse': 'Admin Warehouse',
  picker: 'Picker',
  outlet: 'Outlet',
};

export function isAppRole(v: unknown): v is AppRole {
  return typeof v === 'string' && (APP_ROLES as readonly string[]).includes(v);
}

/** Role yang boleh membuka modul Purchasing (PO, vendor, laporan pembelian). */
export const PURCHASING_ROLES: readonly string[] = ['super-admin', 'purchasing'];
