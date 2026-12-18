import { supabaseAdmin } from './supabase';
import type { AppRole } from './roles';
import { isPrimarySuperAdmin, PRIMARY_SUPER_ADMIN_EMAILS } from './super-admins';
import bcrypt from 'bcryptjs';

export interface UserRecord {
  email: string;
  name: string;
  role: AppRole;
  createdAt: string;
  createdBy: string;
  /** Nomor induk pegawai (bila sudah diisi pengguna). */
  nip?: string;
  /** Foto profil sebagai data URL gambar terkompresi. */
  avatarUrl?: string;
  /** Outlet terikat untuk role 'outlet' (kolom users.outlet_id). */
  outletId?: string | null;
}

export const SUPER_ADMIN_EMAIL = isPrimarySuperAdmin(process.env.SUPER_ADMIN_EMAIL)
  ? (process.env.SUPER_ADMIN_EMAIL as string)
  : PRIMARY_SUPER_ADMIN_EMAILS[0];
export const DEFAULT_SUPER_ADMIN_PASSWORD =
  process.env.DEFAULT_SUPER_ADMIN_PASSWORD || 'inventory123';

interface RawUserRow {
  email: string;
  passwordHash: string;
  name: string;
  role: AppRole;
  createdAt: string;
  createdBy: string;
  nip: string;
  avatarUrl: string;
  outletId: string | null;
}

/**
 * Ensures the primary Super Admin exists. Idempotent — safe to call on every
 * auth request.
 */
export async function ensureSuperAdmin(): Promise<void> {
  const { data, error } = await supabaseAdmin
    .from('users')
    .select('email')
    .ilike('email', SUPER_ADMIN_EMAIL)
    .maybeSingle();
  if (error) {
    console.error('Error checking super admin:', error.message);
    return;
  }
  if (data) return;

  const hash = await bcrypt.hash(DEFAULT_SUPER_ADMIN_PASSWORD, 10);
  const { error: insErr } = await supabaseAdmin.from('users').insert({
    email: SUPER_ADMIN_EMAIL,
    password_hash: hash,
    name: 'Super Admin',
    role: 'super-admin',
    entity: null,
  });
  if (insErr) console.error('Error seeding super admin:', insErr.message);
}

// Legacy no-op kept for backward compatibility (no sheets to create anymore).
export async function ensureUsersSheet(): Promise<void> {
  await ensureSuperAdmin();
}

async function getAllUsersInternal(): Promise<RawUserRow[]> {
  const baseCols = 'email, password_hash, name, role, created_at';
  // Coba sertakan kolom profil (nip, avatar_url, outlet_id) secara bertahap;
  // bila kolom belum ada (migrasi belum dijalankan), turun ke select dasar.
  let result = await supabaseAdmin
    .from('users')
    .select(`${baseCols}, nip, avatar_url, outlet_id`);
  if (result.error) {
    result = await supabaseAdmin.from('users').select(`${baseCols}, nip, avatar_url`);
  }
  if (result.error) {
    result = await supabaseAdmin.from('users').select(baseCols);
  }
  const { data, error } = result;
  if (error) {
    console.error('Error reading users:', error.message);
    return [];
  }
  return (data || []).map((r: any) => ({
    email: String(r.email || '').trim(),
    passwordHash: String(r.password_hash || '').trim(),
    name: String(r.name || '').trim(),
    role: (String(r.role || 'operator').trim() as any) || 'operator',
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
    createdBy: 'system',
    nip: String(r.nip || '').trim(),
    avatarUrl: String(r.avatar_url || ''),
    outletId: r.outlet_id ? String(r.outlet_id) : null,
  }));
}

/**
 * Public list of users (without password hashes)
 */
export async function getUsers(): Promise<UserRecord[]> {
  await ensureSuperAdmin();
  const raw = await getAllUsersInternal();
  return raw.map((u) => ({
    email: u.email,
    name: u.name,
    role: u.role,
    createdAt: u.createdAt,
    createdBy: u.createdBy,
    nip: u.nip || '',
    avatarUrl: u.avatarUrl || '',
    outletId: u.outletId || null,
  }));
}

/**
 * Authenticates user credentials against the users table.
 */
export async function authenticateUser(
  email: string,
  plainPassword: string
): Promise<{ user: UserRecord } | null> {
  await ensureSuperAdmin();
  const { data, error } = await supabaseAdmin
    .from('users')
    .select('email, password_hash, name, role, created_at')
    .ilike('email', email.toLowerCase().trim())
    .maybeSingle();

  if (error || !data) return null;
  if (!data.password_hash) return null;

  const match = await bcrypt.compare(plainPassword, data.password_hash);
  if (!match) return null;

  return {
    user: {
      email: String(data.email),
      name: String(data.name || data.email),
      role: data.role as UserRecord['role'],
      createdAt: data.created_at ? new Date(data.created_at).toISOString() : '',
      createdBy: 'system',
    },
  };
}

/**
 * Creates a new user (Only Super Admin can do this)
 */
export async function createUser(data: {
  email: string;
  password: string;
  name: string;
  role: AppRole;
  createdBy: string;
  /** Outlet terikat (wajib untuk role 'outlet'). */
  outletId?: string | null;
}): Promise<{ success: boolean; message?: string }> {
  await ensureSuperAdmin();
  const cleanEmail = data.email.toLowerCase().trim();

  const { data: existing } = await supabaseAdmin
    .from('users')
    .select('email')
    .ilike('email', cleanEmail)
    .maybeSingle();
  if (existing) {
    return { success: false, message: 'Email sudah terdaftar.' };
  }

  const hash = await bcrypt.hash(data.password, 10);

  const payload: Record<string, unknown> = {
    email: cleanEmail,
    password_hash: hash,
    name: data.name.trim(),
    role: data.role,
    entity: null,
  };
  if (data.outletId) payload.outlet_id = data.outletId;
  let { error } = await supabaseAdmin.from('users').insert(payload);
  if (error && data.outletId) {
    // Kolom outlet_id belum ada (migrasi belum dijalankan) — buat akun tanpa ikatan outlet.
    delete payload.outlet_id;
    const retry = await supabaseAdmin.from('users').insert(payload);
    error = retry.error;
  }

  if (error) return { success: false, message: error.message };

  return { success: true };
}

/**
 * Deletes a user (Cannot delete the main Super Admin)
 */
export async function deleteUser(email: string): Promise<{ success: boolean; message?: string }> {
  const cleanEmail = email.toLowerCase().trim();
  if (isPrimarySuperAdmin(cleanEmail)) {
    return { success: false, message: 'Super Admin utama tidak dapat dihapus.' };
  }

  const { error } = await supabaseAdmin.from('users').delete().ilike('email', cleanEmail);
  if (error) return { success: false, message: error.message };
  return { success: true };
}

/**
 * Updates a user's role (Super Admin only)
 */
export async function updateUserRole(
  email: string,
  newRole: AppRole
): Promise<{ success: boolean; message?: string }> {
  const cleanEmail = email.toLowerCase().trim();
  if (isPrimarySuperAdmin(cleanEmail)) {
    return { success: false, message: 'Role Super Admin utama tidak dapat diubah.' };
  }

  const { data, error } = await supabaseAdmin
    .from('users')
    .update({ role: newRole, updated_at: new Date().toISOString() })
    .ilike('email', cleanEmail)
    .select('email');
  if (error) return { success: false, message: error.message };
  if (!data || data.length === 0) {
    return { success: false, message: 'Pengguna tidak ditemukan.' };
  }
  return { success: true };
}

/**
 * Resets or updates a user's password
 */
export async function updateUserPassword(
  email: string,
  newPassword: string
): Promise<{ success: boolean; message?: string }> {
  const cleanEmail = email.toLowerCase().trim();
  const hash = await bcrypt.hash(newPassword, 10);

  const { data, error } = await supabaseAdmin
    .from('users')
    .update({ password_hash: hash, updated_at: new Date().toISOString() })
    .ilike('email', cleanEmail)
    .select('email');
  if (error) return { success: false, message: error.message };
  if (!data || data.length === 0) {
    return { success: false, message: 'Pengguna tidak ditemukan.' };
  }
  return { success: true };
}

/**
 * Updates the signed-in user's own profile (name, NIP, avatar photo).
 * Bila kolom profil (nip/avatar_url) belum ada karena migrasi belum
 * dijalankan, pembaruan nama tetap disimpan dan sisanya dilaporkan.
 */
export async function updateOwnProfile(
  email: string,
  patch: { name?: string; nip?: string; avatarUrl?: string }
): Promise<{ success: boolean; message?: string }> {
  const cleanEmail = email.toLowerCase().trim();
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) payload.name = patch.name;
  if (patch.nip !== undefined) payload.nip = patch.nip;
  if (patch.avatarUrl !== undefined) payload.avatar_url = patch.avatarUrl;

  let result = await supabaseAdmin
    .from('users')
    .update(payload)
    .ilike('email', cleanEmail)
    .select('email');
  if (result.error && ('nip' in payload || 'avatar_url' in payload)) {
    // Kolom profil belum tersedia — simpan sebisa mungkin (nama saja).
    const fallback: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.name !== undefined) fallback.name = patch.name;
    const retry = await supabaseAdmin
      .from('users')
      .update(fallback)
      .ilike('email', cleanEmail)
      .select('email');
    if (!retry.error && retry.data && retry.data.length > 0) {
      return {
        success: false,
        message:
          'Nama tersimpan, tetapi NIP/foto belum bisa disimpan. Jalankan migrasi 20261213010000_user_profile_columns.sql di Supabase SQL Editor terlebih dahulu.',
      };
    }
    result = retry;
  }
  if (result.error) return { success: false, message: result.error.message };
  if (!result.data || result.data.length === 0) {
    return { success: false, message: 'Pengguna tidak ditemukan.' };
  }
  return { success: true };
}
