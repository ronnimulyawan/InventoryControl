import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { PURCHASING_ROLES } from '@/lib/roles';
import { getPurchaseOrders, createPurchaseOrder, type PoItemInput } from '@/lib/purchasing';

export const dynamic = 'force-dynamic';

async function requirePurchasing() {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!role || !PURCHASING_ROLES.includes(role)) {
    return {
      error: NextResponse.json(
        { error: 'Forbidden: hanya Super Admin dan Purchasing yang dapat membuka modul ini' },
        { status: 403 }
      ),
    };
  }
  return { email, role };
}

export async function GET(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  try {
    const params = new URL(request.url).searchParams;
    const orders = await getPurchaseOrders({
      from: params.get('from') || undefined,
      to: params.get('to') || undefined,
      vendorId: params.get('vendorId') || undefined,
      gudangId: params.get('gudangId') || undefined,
      q: params.get('q') || undefined,
      limit: Number(params.get('limit')) || 200,
    });
    const status = params.get('status') || '';
    const filtered = status
      ? orders.filter((o) => o.derivedStatus === status)
      : orders;
    return NextResponse.json(filtered);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat daftar PO' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  try {
    const body = await request.json().catch(() => ({}));
    const vendorId = String(body?.vendorId || '');
    const gudangId = String(body?.gudangId || '');
    if (!vendorId) return NextResponse.json({ error: 'Vendor penerima PO wajib dipilih' }, { status: 400 });
    if (!gudangId) return NextResponse.json({ error: 'Gudang tujuan wajib dipilih' }, { status: 400 });

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items: PoItemInput[] = rawItems.map((it: any) => ({
      skuId: String(it?.skuId || ''),
      skuName: String(it?.skuName || ''),
      satuan: String(it?.satuan || 'Pcs'),
      qtyOrder: Number(it?.qtyOrder),
      hargaSatuan: Number(it?.hargaSatuan),
    }));
    if (!items.length) {
      return NextResponse.json({ error: 'Tambahkan minimal satu item PO' }, { status: 400 });
    }

    const po = await createPurchaseOrder({
      vendorId,
      gudangId,
      catatan: String(body?.catatan || ''),
      items,
      dibuatOleh: gate.email,
      sendEmail: body?.sendEmail !== false,
    });
    return NextResponse.json(po, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat PO' },
      { status: 500 }
    );
  }
}
