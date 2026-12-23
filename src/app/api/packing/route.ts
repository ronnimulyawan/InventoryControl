import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getPackingLists, createPackingFromPicking } from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';

const READ_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'];
const CREATE_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'];

async function gate(roles: string[]) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!role || !roles.includes(role)) {
    return {
      error: NextResponse.json(
        { error: 'Forbidden: role Anda tidak memiliki akses ke Packing List' },
        { status: 403 }
      ),
    };
  }
  return { email, role };
}

export async function GET(request: Request) {
  const g = await gate(READ_ROLES);
  if ('error' in g) return g.error;
  try {
    const limit = Number(new URL(request.url).searchParams.get('limit')) || 200;
    return NextResponse.json(await getPackingLists(limit));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat packing list' },
      { status: 500 }
    );
  }
}

/** POST { pickingListNo } — generate packing list dari item yang dicentang picker. */
export async function POST(request: Request) {
  const g = await gate(CREATE_ROLES);
  if ('error' in g) return g.error;
  try {
    const body = await request.json().catch(() => ({}));
    const pickingListNo = String(body?.pickingListNo || '').trim();
    if (!pickingListNo) {
      return NextResponse.json({ error: 'pickingListNo wajib diisi' }, { status: 400 });
    }
    const packing = await createPackingFromPicking(pickingListNo, g.email);
    return NextResponse.json(packing, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat packing list' },
      { status: 500 }
    );
  }
}
