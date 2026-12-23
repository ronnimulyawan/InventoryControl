import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { createUser } from '@/lib/user-service';
import { normalizeRoleInput, ROLE_LABELS_ID, type AppRole } from '@/lib/roles';
import { getOutlets, createOutlet } from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/users/import  (Super Admin only)
 * Body: { rows: Array<{ email, name, password, role, outlet?, entitas? }> }
 *
 * Membuat akun pengguna secara massal. Role boleh berupa key atau label.
 * Untuk role "outlet", kolom Outlet + Entitas wajib diisi; outlet akan
 * dicari (nama+entitas) atau dibuat otomatis bila belum ada.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (session.user.role !== 'super-admin') {
      return NextResponse.json({ error: 'Forbidden: Super Admin only' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    if (rawRows.length === 0) {
      return NextResponse.json({ error: 'Tidak ada baris pengguna untuk diimpor' }, { status: 400 });
    }
    if (rawRows.length > 1000) {
      return NextResponse.json({ error: 'Maksimal 1000 pengguna per upload' }, { status: 400 });
    }

    let outlets: Awaited<ReturnType<typeof getOutlets>> = [];
    try {
      outlets = await getOutlets(false);
    } catch {
      outlets = [];
    }
    const outletByKey = new Map(
      outlets.map((o) => [`${o.namaOutlet.trim().toLowerCase()}|${o.entitas}`, o])
    );

    const failed: Array<{ row: number; email: string; reason: string }> = [];
    let created = 0;

    const processRow = async (raw: any, idx: number) => {
      const excelRow = idx + 2; // baris 1 = header
      const email = String(raw?.email ?? raw?.Email ?? '').trim().toLowerCase();
      const name = String(raw?.name ?? raw?.nama ?? raw?.Nama ?? '').trim();
      const password = String(raw?.password ?? raw?.Password ?? '');
      const roleInput = raw?.role ?? raw?.Role ?? '';
      const outletName = String(raw?.outlet ?? raw?.Outlet ?? '').trim();
      const entitasRaw = String(raw?.entitas ?? raw?.Entitas ?? '').trim().toUpperCase();

      if (!email) {
        failed.push({ row: excelRow, email, reason: 'Email wajib diisi' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        failed.push({ row: excelRow, email, reason: 'Format email tidak valid' });
        return;
      }
      if (!name) {
        failed.push({ row: excelRow, email, reason: 'Nama wajib diisi' });
        return;
      }
      if (!password || password.length < 6) {
        failed.push({ row: excelRow, email, reason: 'Password minimal 6 karakter' });
        return;
      }
      const role: AppRole | null = normalizeRoleInput(roleInput);
      if (!role) {
        failed.push({
          row: excelRow,
          email,
          reason: `Role tidak valid. Contoh: ${Object.values(ROLE_LABELS_ID).join(', ')}`,
        });
        return;
      }

      let outletId: string | null = null;
      if (role === 'outlet') {
        if (!outletName) {
          failed.push({
            row: excelRow,
            email,
            reason: 'Role Outlet wajib mengisi kolom Outlet',
          });
          return;
        }
        if (entitasRaw !== 'BBB' && entitasRaw !== 'BBT') {
          failed.push({
            row: excelRow,
            email,
            reason: 'Untuk role Outlet, kolom Entitas harus BBB atau BBT',
          });
          return;
        }
        const key = `${outletName.toLowerCase()}|${entitasRaw}`;
        let outlet = outletByKey.get(key);
        if (!outlet) {
          try {
            outlet = await createOutlet({
              namaOutlet: outletName,
              entitas: entitasRaw,
              alamat: '',
              pic: '',
              nomorHp: '',
            });
            outletByKey.set(key, outlet);
          } catch (err) {
            failed.push({
              row: excelRow,
              email,
              reason: err instanceof Error ? err.message : 'Gagal membuat outlet',
            });
            return;
          }
        }
        outletId = outlet.id;
      }

      const result = await createUser({
        email,
        password,
        name,
        role,
        createdBy: session.user?.email || 'unknown',
        outletId,
      });
      if (!result.success) {
        failed.push({ row: excelRow, email, reason: result.message || 'Gagal membuat pengguna' });
        return;
      }
      created++;
    };

    // Proses per batch kecil agar hashing password tidak membebani server.
    const BATCH = 5;
    for (let i = 0; i < rawRows.length; i += BATCH) {
      const chunk = rawRows.slice(i, i + BATCH);
      await Promise.all(chunk.map((row: any, j: number) => processRow(row, i + j)));
    }

    failed.sort((a, b) => a.row - b.row);
    return NextResponse.json({
      success: failed.length === 0,
      total: rawRows.length,
      created,
      failed,
    });
  } catch (error) {
    console.error('Bulk import users error:', error);
    return NextResponse.json(
      {
        error: 'Gagal mengimpor pengguna',
        detail: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
