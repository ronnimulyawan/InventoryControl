import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getDeliveryOrderDetail, getOutletIdForEmail } from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';

const READ_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker', 'outlet', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'];

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ doNumber: string }> }
) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!role || !READ_ROLES.includes(role)) {
    return NextResponse.json(
      { error: 'Forbidden: role Anda tidak memiliki akses ke detail DO ini' },
      { status: 403 }
    );
  }
  try {
    const { doNumber } = await params;
    const doOrder = await getDeliveryOrderDetail(decodeURIComponent(doNumber));
    if (!doOrder) return NextResponse.json({ error: 'DO tidak ditemukan' }, { status: 404 });
    if (role === 'outlet') {
      const own = await getOutletIdForEmail(email);
      if (own && doOrder.outletId !== own) {
        return NextResponse.json({ error: 'Forbidden: DO ini bukan milik outlet Anda' }, { status: 403 });
      }
    }
    return NextResponse.json(doOrder);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat detail DO' },
      { status: 500 }
    );
  }
}
