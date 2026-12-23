import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getPackingDetail, setPackingStatus, setPackingVideo } from '@/lib/order-outlet';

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
        { error: 'Forbidden: role Anda tidak memiliki akses ke Packing List' },
        { status: 403 }
      ),
    };
  }
  return { email, role };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ packingNumber: string }> }
) {
  const g = await gate(READ_ROLES);
  if ('error' in g) return g.error;
  try {
    const { packingNumber } = await params;
    const packing = await getPackingDetail(decodeURIComponent(packingNumber));
    if (!packing) {
      return NextResponse.json({ error: 'Packing list tidak ditemukan' }, { status: 404 });
    }
    return NextResponse.json(packing);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat detail packing' },
      { status: 500 }
    );
  }
}

/** PATCH { status: 'SIAP_KIRIM' | 'TERKIRIM' } */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ packingNumber: string }> }
) {
  const g = await gate(WRITE_ROLES);
  if ('error' in g) return g.error;
  try {
    const { packingNumber } = await params;
    const body = await request.json().catch(() => ({}));
    const status = String(body?.status || '');
    const videoUrl = body?.videoUrl ? String(body.videoUrl) : '';
    if (videoUrl) {
      const updated = await setPackingVideo(decodeURIComponent(packingNumber), videoUrl);
      if (status === 'TERKIRIM') {
        // require video before shipping
        if (!updated.videoUrl) {
          return NextResponse.json({ error: 'Video packing wajib diunggah sebelum submit.' }, { status: 400 });
        }
        return NextResponse.json(await setPackingStatus(decodeURIComponent(packingNumber), 'TERKIRIM'));
      }
      return NextResponse.json(updated);
    }
    if (status !== 'SIAP_KIRIM' && status !== 'TERKIRIM') {
      return NextResponse.json({ error: 'Status tidak valid' }, { status: 400 });
    }
    if (status === 'TERKIRIM') {
      const detail = await getPackingDetail(decodeURIComponent(packingNumber));
      if (!detail?.videoUrl) {
        return NextResponse.json({ error: 'Video packing wajib diunggah sebelum submit.' }, { status: 400 });
      }
    }
    return NextResponse.json(
      await setPackingStatus(decodeURIComponent(packingNumber), status)
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui packing list' },
      { status: 500 }
    );
  }
}
