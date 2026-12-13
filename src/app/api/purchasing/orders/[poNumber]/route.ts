import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { PURCHASING_ROLES } from '@/lib/roles';
import { getPurchaseOrderDetail } from '@/lib/purchasing';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ poNumber: string }> }
) {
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
    const { poNumber } = await params;
    const po = await getPurchaseOrderDetail(decodeURIComponent(poNumber));
    if (!po) return NextResponse.json({ error: 'PO tidak ditemukan' }, { status: 404 });
    return NextResponse.json(po);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat detail PO' },
      { status: 500 }
    );
  }
}
