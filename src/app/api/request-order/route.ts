import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getDeliveryOrders } from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';

const ADMIN_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'];

/** GET /api/request-order — daftar DO untuk Admin gudang (generate picking). */
export async function GET(request: Request) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!role || !ADMIN_ROLES.includes(role)) {
    return NextResponse.json(
      { error: 'Forbidden: hanya Admin Gudang/Manager/Super Admin yang dapat membuka Request Order' },
      { status: 403 }
    );
  }
  try {
    const params = new URL(request.url).searchParams;
    const orders = await getDeliveryOrders({
      status: params.get('status') || undefined,
      q: params.get('q') || undefined,
      from: params.get('from') || undefined,
      to: params.get('to') || undefined,
      outletId: params.get('outletId') || undefined,
      limit: Number(params.get('limit')) || 200,
    });
    return NextResponse.json(orders);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat Request Order' },
      { status: 500 }
    );
  }
}
