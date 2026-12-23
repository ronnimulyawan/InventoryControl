import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getPickingChecklist, setPickingItemPicked } from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';

const READ_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'];
const WRITE_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'];

async function gate(roles: string[]) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!role || !roles.includes(role)) {
    return {
      error: NextResponse.json(
        { error: 'Forbidden: role Anda tidak memiliki akses ke checklist picking ini' },
        { status: 403 }
      ),
    };
  }
  return { email, role };
}

/** GET — checklist picker untuk satu picking list. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ pickingListNo: string }> }
) {
  const g = await gate(READ_ROLES);
  if ('error' in g) return g.error;
  try {
    const { pickingListNo } = await params;
    const checklist = await getPickingChecklist(decodeURIComponent(pickingListNo));
    if (!checklist) {
      return NextResponse.json({ error: 'Picking list tidak ditemukan' }, { status: 404 });
    }
    return NextResponse.json(checklist);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat checklist picking' },
      { status: 500 }
    );
  }
}

/** PATCH — centang / batal centang satu item oleh picker. Body: { itemId, picked }. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ pickingListNo: string }> }
) {
  const g = await gate(WRITE_ROLES);
  if ('error' in g) return g.error;
  try {
    const { pickingListNo } = await params;
    const body = await request.json().catch(() => ({}));
    const itemId = String(body?.itemId || '');
    if (!itemId) {
      return NextResponse.json({ error: 'itemId wajib diisi' }, { status: 400 });
    }
    const refreshed = await setPickingItemPicked(
      decodeURIComponent(pickingListNo),
      itemId,
      Boolean(body?.picked)
    );
    return NextResponse.json(refreshed);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui checklist' },
      { status: 500 }
    );
  }
}
