import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { importOutlets } from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';

/** POST /api/order-outlet/outlets/import — import massal outlet dari Excel (Master Data). */
export async function POST(request: Request) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (role !== 'super-admin') {
    return NextResponse.json(
      { error: 'Forbidden: hanya Super Admin yang dapat mengimpor outlet' },
      { status: 403 }
    );
  }
  try {
    const body = await request.json().catch(() => ({}));
    const rows = Array.isArray(body?.rows) ? body.rows : [];
    if (!rows.length) {
      return NextResponse.json({ error: 'Tidak ada baris outlet untuk diimpor' }, { status: 400 });
    }
    const result = await importOutlets(
      rows.map((r: any) => ({
        namaOutlet: String(r?.namaOutlet || ''),
        entitas: String(r?.entitas || ''),
        alamat: r?.alamat !== undefined ? String(r.alamat) : undefined,
        pic: r?.pic !== undefined ? String(r.pic) : undefined,
        nomorHp: r?.nomorHp !== undefined ? String(r.nomorHp) : undefined,
      }))
    );
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal mengimpor outlet' },
      { status: 500 }
    );
  }
}
