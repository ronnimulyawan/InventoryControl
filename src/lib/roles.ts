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
  'admin-logistic',
  'leader-stockkeeper',
  'leader-inbound',
  'inbound',
  'telesales-admin',
  'packing-checker',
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
  'admin-logistic': 'Admin Logistic',
  'leader-stockkeeper': 'Leader Stockkeeper',
  'leader-inbound': 'Leader Inbound',
  inbound: 'Inbound',
  'telesales-admin': 'Telesales Admin',
  'packing-checker': 'Packing & Checker',
};

export function isAppRole(v: unknown): v is AppRole {
  return typeof v === 'string' && (APP_ROLES as readonly string[]).includes(v);
}

/**
 * Normalisasi input role dari form / Excel: menerima key role (mis.
 * "admin-logistic"), label ("Admin Logistic"), atau variasi penulisan umum.
 */
export function normalizeRoleInput(input: unknown): AppRole | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (isAppRole(lower)) return lower;

  const compact = lower.replace(/[^a-z]/g, '');
  const aliases: Record<string, AppRole> = {
    superadmin: 'super-admin',
    manager: 'manager',
    stockkeeper: 'operator',
    operator: 'operator',
    purchasing: 'purchasing',
    adminwarehouse: 'admin-warehouse',
    adminwarehousegudang: 'admin-warehouse',
    picker: 'picker',
    outlet: 'outlet',
    adminlogistic: 'admin-logistic',
    adminlogistik: 'admin-logistic',
    leaderstockkeeper: 'leader-stockkeeper',
    leaderstock: 'leader-stockkeeper',
    leaderinbound: 'leader-inbound',
    inbound: 'inbound',
    telesalesadmin: 'telesales-admin',
    telesales: 'telesales-admin',
    packingchecker: 'packing-checker',
    packingandchecker: 'packing-checker',
    packingcheckerrole: 'packing-checker',
  };
  return aliases[compact] ?? null;
}

/** Daftar role yang boleh membuka modul Purchasing (PO, vendor, laporan pembelian). */
export const PURCHASING_ROLES: readonly string[] = ['super-admin', 'purchasing'];


/**
 * Role operasional gudang (non-Stockkeeper) yang mendapat akses:
 * Inbound, Staging Inbound, Stock Opname, Outbound, Picking List Generator,
 * Picking, Request Order, Inventory.
 */
export const WAREHOUSE_ADMIN_ROLES: readonly string[] = [
  'super-admin',
  'manager',
  'admin-warehouse',
  'admin-logistic',
  'leader-stockkeeper',
  'leader-inbound',
  'inbound',
  'telesales-admin',
];

/** Role dengan akses yang sama persis seperti Stockkeeper (operator). */
export const STOCKKEEPER_ROLES: readonly string[] = ['operator', 'packing-checker'];
