import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { PURCHASING_ROLES } from '@/lib/roles';
import { getPurchasingReport } from '@/lib/purchasing';
import { jakartaDateKey } from '@/lib/opname-daily';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!role || !PURCHASING_ROLES.includes(role)) {
    return NextResponse.json(
      { error: 'Forbidden: hanya Super Admin dan Purchasing yang dapat membuka modul ini' },
      { status: 403 }
    );
  }
  try {
    const params = new URL(request.url).searchParams;
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const today = jakartaDateKey();
    const toRaw = params.get('to') || '';
    const fromRaw = params.get('from') || '';
    const to = dateRe.test(toRaw) ? toRaw : today;
    const from = dateRe.test(fromRaw) ? fromRaw : `${to.slice(0, 7)}-01`;
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    return NextResponse.json(await getPurchasingReport(lo, hi));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat report purchasing' },
      { status: 500 }
    );
  }
}
