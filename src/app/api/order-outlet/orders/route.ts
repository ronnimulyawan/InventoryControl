import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getDeliveryOrders, createDeliveryOrder, getOutletIdForEmail } from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';

const READ_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker', 'outlet', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'];
const CREATE_ROLES = ['super-admin', 'outlet'];

async function gate(roles: string[]) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!role || !roles.includes(role)) {
    return {
      error: NextResponse.json({ error: 'Forbidden: role Anda tidak memiliki akses ini' }, { status: 403 }),
    };
  }
  return { email, role };
}

export async function GET(request: Request) {
  const g = await gate(READ_ROLES);
  if ('error' in g) return g.error;
  try {
    const params = new URL(request.url).searchParams;
    let outletId = params.get('outletId') || undefined;
    if (g.role === 'outlet') {
      const own = await getOutletIdForEmail(g.email);
      if (own) outletId = own;
    }
    const orders = await getDeliveryOrders({
      outletId,
      status: params.get('status') || undefined,
      q: params.get('q') || undefined,
      from: params.get('from') || undefined,
      to: params.get('to') || undefined,
      limit: Number(params.get('limit')) || 200,
    });
    return NextResponse.json(orders);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat DO' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const g = await gate(CREATE_ROLES);
  if ('error' in g) return g.error;
  try {
    const body = await request.json().catch(() => ({}));
    let outletId = String(body?.outletId || '');
    if (g.role === 'outlet') {
      const own = await getOutletIdForEmail(g.email);
      if (own) outletId = own; // akun outlet selalu untuk outletnya sendiri
    }
    if (!outletId) {
      return NextResponse.json(
        { error: 'Outlet wajib dipilih (akun outlet belum terikat — hubungi Super Admin)' },
        { status: 400 }
      );
    }
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items = rawItems.map((it: any) => ({
      skuId: String(it?.skuId || ''),
      skuName: String(it?.skuName || ''),
      satuan: String(it?.satuan || 'Pcs'),
      qtyOrder: Number(it?.qtyOrder),
    }));
    if (!items.length) {
      return NextResponse.json({ error: 'Tambahkan minimal satu item order' }, { status: 400 });
    }
    const po = await createDeliveryOrder({
      outletId,
      catatan: String(body?.catatan || ''),
      items,
      dibuatOleh: g.email,
    });
    return NextResponse.json(po, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat DO' },
      { status: 500 }
    );
  }
}
