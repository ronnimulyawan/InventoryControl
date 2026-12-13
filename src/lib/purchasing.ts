// src/lib/purchasing.ts
// Modul Purchasing: vendor, gudang tujuan, purchase order (PO), dan
// perbandingan Actual Order (pesan vs diterima) berbasis ledger.po_number.

import { supabaseAdmin } from './supabase';
import { jakartaDateKey } from './opname-daily';

export const PURCHASING_MIGRATION_HINT =
  'Tabel purchasing belum dibuat. Jalankan migrasi 20261213020000_purchasing.sql di Supabase SQL Editor terlebih dahulu.';

// ============================================================================
// Types & pure helpers
// ============================================================================

export interface Vendor {
  id: string;
  namaVendor: string;
  alamatLengkap: string;
  nomorHp: string;
  email: string;
  penanggungJawab: string;
  aktif: boolean;
}

export interface GudangDest {
  id: string;
  namaGudang: string;
  alamat: string;
  kota: string;
  aktif: boolean;
}

export interface PoItemInput {
  skuId?: string;
  skuName: string;
  satuan?: string;
  qtyOrder: number;
  hargaSatuan: number;
}

export type ReceiptStatus = 'BELUM' | 'KURANG' | 'PAS' | 'LEBIH';
export type PoDerivedStatus = 'DRAFT' | 'TERKIRIM' | 'DITERIMA_SEBAGIAN' | 'DITERIMA_PENUH';
export type PoEmailStatus = 'BELUM' | 'TERKIRIM' | 'GAGAL';

export interface PoItem extends PoItemInput {
  id?: string;
  satuan: string;
  subtotal: number;
  qtyReceived: number;
  selisih: number; // diterima - pesan
  receiptStatus: ReceiptStatus;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  vendorId: string | null;
  vendorNama: string;
  vendorAlamat: string;
  vendorHp: string;
  vendorEmail: string;
  gudangId: string | null;
  gudangNama: string;
  tanggalPo: string;
  catatan: string;
  emailStatus: PoEmailStatus;
  emailSentAt: string | null;
  emailNote: string;
  dibuatOleh: string;
  totalQty: number;
  totalNilai: number;
  totalReceivedQty: number;
  derivedStatus: PoDerivedStatus;
  items: PoItem[];
}

export interface PurchasingReport {
  from: string;
  to: string;
  totalPo: number;
  totalQtyOrder: number;
  totalQtyReceived: number;
  totalNilai: number;
  perVendor: Array<{ nama: string; totalPo: number; totalQty: number; totalNilai: number }>;
  perGudang: Array<{ nama: string; totalPo: number; totalQty: number; totalNilai: number }>;
  perStatus: Record<string, number>;
  itemReceiptCounts: Record<ReceiptStatus, number>;
}

/** Nomor PO otomatis: PO-YYMMDD-<6 digit acak>. */
export function generatePoNumber(now: Date = new Date(), rand: number = Math.random()): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const suffix = String(Math.floor(Math.abs(rand) * 1_000_000)).padStart(6, '0');
  return `PO-${yy}${mm}${dd}-${suffix}`;
}

/** Status penerimaan satu baris item dibandingkan qty yang dipesan. */
export function itemReceiptStatus(qtyOrder: number, qtyReceived: number): ReceiptStatus {
  if (qtyReceived <= 0) return 'BELUM';
  if (qtyReceived < qtyOrder) return 'KURANG';
  if (qtyReceived > qtyOrder) return 'LEBIH';
  return 'PAS';
}

/** Status proses PO keseluruhan (turunan dari email + penerimaan). */
export function derivePoStatus(
  emailStatus: PoEmailStatus,
  items: Array<{ qtyOrder: number; qtyReceived: number }>
): PoDerivedStatus {
  const totalReceived = items.reduce((s, i) => s + i.qtyReceived, 0);
  const allFull = items.length > 0 && items.every((i) => i.qtyReceived >= i.qtyOrder);
  if (allFull) return 'DITERIMA_PENUH';
  if (totalReceived > 0) return 'DITERIMA_SEBAGIAN';
  return emailStatus === 'TERKIRIM' ? 'TERKIRIM' : 'DRAFT';
}

// ============================================================================
// Internal helpers
// ============================================================================

function _str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

function _num(v: unknown): number {
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

function assertOk(error: { message: string } | null, label: string) {
  if (!error) return;
  const msg = error.message || '';
  if (/does not exist|schema cache|could not find the table|relation/i.test(msg)) {
    throw new Error(`[${label}] ${PURCHASING_MIGRATION_HINT}`);
  }
  throw new Error(`[${label}] ${msg}`);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mapVendor(r: any): Vendor {
  return {
    id: _str(r.id),
    namaVendor: _str(r.nama_vendor),
    alamatLengkap: _str(r.alamat_lengkap),
    nomorHp: _str(r.nomor_hp),
    email: _str(r.email),
    penanggungJawab: _str(r.penanggung_jawab),
    aktif: r.aktif !== false,
  };
}

function mapGudang(r: any): GudangDest {
  return {
    id: _str(r.id),
    namaGudang: _str(r.nama_gudang),
    alamat: _str(r.alamat),
    kota: _str(r.kota),
    aktif: r.aktif !== false,
  };
}

// ============================================================================
// Vendors
// ============================================================================

export async function getVendors(activeOnly = true): Promise<Vendor[]> {
  let q = supabaseAdmin.from('vendors').select('*').order('nama_vendor', { ascending: true });
  if (activeOnly) q = q.eq('aktif', true);
  const { data, error } = await q;
  assertOk(error, 'vendors');
  return (data || []).map(mapVendor);
}

export async function createVendor(input: Omit<Vendor, 'id' | 'aktif'>): Promise<Vendor> {
  const { data, error } = await supabaseAdmin
    .from('vendors')
    .insert({
      nama_vendor: input.namaVendor.trim(),
      alamat_lengkap: input.alamatLengkap.trim(),
      nomor_hp: input.nomorHp.trim(),
      email: input.email.trim(),
      penanggung_jawab: input.penanggungJawab.trim(),
      aktif: true,
    })
    .select('*')
    .single();
  assertOk(error, 'vendors');
  return mapVendor(data);
}

export async function updateVendor(
  id: string,
  patch: Partial<Omit<Vendor, 'id'>>
): Promise<Vendor> {
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.namaVendor !== undefined) payload.nama_vendor = patch.namaVendor.trim();
  if (patch.alamatLengkap !== undefined) payload.alamat_lengkap = patch.alamatLengkap.trim();
  if (patch.nomorHp !== undefined) payload.nomor_hp = patch.nomorHp.trim();
  if (patch.email !== undefined) payload.email = patch.email.trim();
  if (patch.penanggungJawab !== undefined) payload.penanggung_jawab = patch.penanggungJawab.trim();
  if (patch.aktif !== undefined) payload.aktif = patch.aktif;
  const { data, error } = await supabaseAdmin
    .from('vendors')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  assertOk(error, 'vendors');
  return mapVendor(data);
}

export async function deleteVendor(id: string): Promise<{ success: boolean; message?: string }> {
  const { count, error: countError } = await supabaseAdmin
    .from('purchase_orders')
    .select('id', { count: 'exact', head: true })
    .eq('vendor_id', id);
  assertOk(countError, 'purchase_orders');
  if ((count || 0) > 0) {
    await updateVendor(id, { aktif: false });
    return { success: true, message: 'Vendor dinonaktifkan (sudah ada PO terkait).' };
  }
  const { error } = await supabaseAdmin.from('vendors').delete().eq('id', id);
  assertOk(error, 'vendors');
  return { success: true };
}

// ============================================================================
// Gudang tujuan (dikelola Super Admin)
// ============================================================================

export async function getGudangList(activeOnly = true): Promise<GudangDest[]> {
  let q = supabaseAdmin
    .from('warehouses_dest')
    .select('*')
    .order('nama_gudang', { ascending: true });
  if (activeOnly) q = q.eq('aktif', true);
  const { data, error } = await q;
  assertOk(error, 'warehouses_dest');
  return (data || []).map(mapGudang);
}

export async function createGudang(input: {
  namaGudang: string;
  alamat?: string;
  kota?: string;
}): Promise<GudangDest> {
  const { data, error } = await supabaseAdmin
    .from('warehouses_dest')
    .insert({
      nama_gudang: input.namaGudang.trim(),
      alamat: (input.alamat || '').trim(),
      kota: (input.kota || '').trim(),
      aktif: true,
    })
    .select('*')
    .single();
  if (error && /duplicate|unique/i.test(error.message)) {
    throw new Error('Nama gudang sudah ada.');
  }
  assertOk(error, 'warehouses_dest');
  return mapGudang(data);
}

export async function updateGudang(
  id: string,
  patch: Partial<Omit<GudangDest, 'id'>>
): Promise<GudangDest> {
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.namaGudang !== undefined) payload.nama_gudang = patch.namaGudang.trim();
  if (patch.alamat !== undefined) payload.alamat = patch.alamat.trim();
  if (patch.kota !== undefined) payload.kota = patch.kota.trim();
  if (patch.aktif !== undefined) payload.aktif = patch.aktif;
  const { data, error } = await supabaseAdmin
    .from('warehouses_dest')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  assertOk(error, 'warehouses_dest');
  return mapGudang(data);
}

export async function deleteGudang(id: string): Promise<{ success: boolean; message?: string }> {
  const { count, error: countError } = await supabaseAdmin
    .from('purchase_orders')
    .select('id', { count: 'exact', head: true })
    .eq('gudang_id', id);
  assertOk(countError, 'purchase_orders');
  if ((count || 0) > 0) {
    await updateGudang(id, { aktif: false });
    return { success: true, message: 'Gudang dinonaktifkan (sudah ada PO terkait).' };
  }
  const { error } = await supabaseAdmin.from('warehouses_dest').delete().eq('id', id);
  assertOk(error, 'warehouses_dest');
  return { success: true };
}

// ============================================================================
// Purchase orders
// ============================================================================

/** Qty diterima per (PO + SKU) dari ledger berpo_number. */
async function receivedByPoSku(poNumbers: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!poNumbers.length) return map;
  const { data, error } = await supabaseAdmin
    .from('ledger')
    .select('po_number, sku_name, qty_in')
    .in('po_number', poNumbers)
    .gt('qty_in', 0);
  if (error || !data) return map; // kolom po_number belum ada → belum ada penerimaan tertaut
  for (const r of data) {
    const key = `${_str(r.po_number)}|${_str(r.sku_name).trim().toLowerCase()}`;
    map.set(key, (map.get(key) || 0) + _num(r.qty_in));
  }
  return map;
}

function enrichOrders(rows: any[], itemRows: any[], received: Map<string, number>): PurchaseOrder[] {
  const itemsByPo = new Map<string, any[]>();
  for (const it of itemRows) {
    const key = _str(it.po_id);
    if (!itemsByPo.has(key)) itemsByPo.set(key, []);
    itemsByPo.get(key)!.push(it);
  }
  return rows.map((r) => {
    const poNumber = _str(r.po_number);
    const items: PoItem[] = (itemsByPo.get(_str(r.id)) || []).map((it: any) => {
      const qtyOrder = _num(it.qty_order);
      const qtyReceived =
        received.get(`${poNumber}|${_str(it.sku_name).trim().toLowerCase()}`) || 0;
      return {
        id: _str(it.id),
        skuId: _str(it.sku_id),
        skuName: _str(it.sku_name),
        satuan: _str(it.satuan) || 'Pcs',
        qtyOrder,
        hargaSatuan: _num(it.harga_satuan),
        subtotal: _num(it.subtotal),
        qtyReceived,
        selisih: qtyReceived - qtyOrder,
        receiptStatus: itemReceiptStatus(qtyOrder, qtyReceived),
      };
    });
    const emailStatus = (_str(r.email_status) || 'BELUM') as PoEmailStatus;
    return {
      id: _str(r.id),
      poNumber,
      vendorId: r.vendor_id ? _str(r.vendor_id) : null,
      vendorNama: _str(r.vendor_nama),
      vendorAlamat: _str(r.vendor_alamat),
      vendorHp: _str(r.vendor_hp),
      vendorEmail: _str(r.vendor_email),
      gudangId: r.gudang_id ? _str(r.gudang_id) : null,
      gudangNama: _str(r.gudang_nama),
      tanggalPo: _str(r.tanggal_po).slice(0, 10),
      catatan: _str(r.catatan),
      emailStatus,
      emailSentAt: r.email_sent_at ? _str(r.email_sent_at) : null,
      emailNote: _str(r.email_note),
      dibuatOleh: _str(r.dibuat_oleh),
      totalQty: _num(r.total_qty),
      totalNilai: _num(r.total_nilai),
      totalReceivedQty: items.reduce((s, i) => s + i.qtyReceived, 0),
      derivedStatus: derivePoStatus(emailStatus, items),
      items,
    };
  });
}

async function fetchOrdersWithItems(
  poRows: any[]
): Promise<PurchaseOrder[]> {
  if (!poRows.length) return [];
  const poIds = poRows.map((r) => r.id);
  const poNumbers = poRows.map((r) => _str(r.po_number));
  const [{ data: itemRows, error: itemError }, received] = await Promise.all([
    supabaseAdmin.from('purchase_order_items').select('*').in('po_id', poIds),
    receivedByPoSku(poNumbers),
  ]);
  assertOk(itemError, 'purchase_order_items');
  return enrichOrders(poRows, itemRows || [], received);
}

export interface PoListFilters {
  from?: string;
  to?: string;
  vendorId?: string;
  gudangId?: string;
  q?: string;
  limit?: number;
}

export async function getPurchaseOrders(filters: PoListFilters = {}): Promise<PurchaseOrder[]> {
  let q = supabaseAdmin
    .from('purchase_orders')
    .select('*')
    .order('created_at', { ascending: false });
  if (filters.from) q = q.gte('tanggal_po', filters.from);
  if (filters.to) q = q.lte('tanggal_po', filters.to);
  if (filters.vendorId) q = q.eq('vendor_id', filters.vendorId);
  if (filters.gudangId) q = q.eq('gudang_id', filters.gudangId);
  if (filters.q) {
    const clean = filters.q.replace(/[%_,()]/g, '').trim();
    if (clean) q = q.or(`po_number.ilike.%${clean}%,vendor_nama.ilike.%${clean}%`);
  }
  const { data, error } = await q.limit(Math.min(Math.max(filters.limit || 200, 1), 1000));
  assertOk(error, 'purchase_orders');
  return fetchOrdersWithItems(data || []);
}

export async function getPurchaseOrderDetail(poNumber: string): Promise<PurchaseOrder | null> {
  const { data, error } = await supabaseAdmin
    .from('purchase_orders')
    .select('*')
    .eq('po_number', poNumber)
    .maybeSingle();
  assertOk(error, 'purchase_orders');
  if (!data) return null;
  const orders = await fetchOrdersWithItems([data]);
  return orders[0] || null;
}

export async function createPurchaseOrder(input: {
  vendorId: string;
  gudangId: string;
  catatan?: string;
  items: PoItemInput[];
  dibuatOleh: string;
  sendEmail: boolean;
}): Promise<PurchaseOrder> {
  if (!input.items.length) throw new Error('Tambahkan minimal satu item PO.');
  for (const it of input.items) {
    if (!it.skuName?.trim()) throw new Error('Nama barang item wajib diisi.');
    if (!Number.isFinite(it.qtyOrder) || it.qtyOrder <= 0) {
      throw new Error(`Qty tidak valid untuk "${it.skuName}" (harus > 0).`);
    }
    if (!Number.isFinite(it.hargaSatuan) || it.hargaSatuan < 0) {
      throw new Error(`Harga tidak valid untuk "${it.skuName}".`);
    }
  }

  const vendors = await getVendors(false);
  const vendor = vendors.find((v) => v.id === input.vendorId);
  if (!vendor || !vendor.aktif) throw new Error('Vendor tidak ditemukan atau tidak aktif.');

  const gudangs = await getGudangList(false);
  const gudang = gudangs.find((g) => g.id === input.gudangId);
  if (!gudang || !gudang.aktif) throw new Error('Gudang tujuan tidak ditemukan atau tidak aktif.');

  const items = input.items.map((it) => ({
    skuId: (it.skuId || '').trim(),
    skuName: it.skuName.trim(),
    satuan: (it.satuan || 'Pcs').trim() || 'Pcs',
    qtyOrder: it.qtyOrder,
    hargaSatuan: it.hargaSatuan,
    subtotal: Math.round(it.qtyOrder * it.hargaSatuan * 100) / 100,
  }));
  const totalQty = items.reduce((s, i) => s + i.qtyOrder, 0);
  const totalNilai = items.reduce((s, i) => s + i.subtotal, 0);

  let po: any = null;
  let lastError: any = null;
  for (let attempt = 0; attempt < 5 && !po; attempt++) {
    const result = await supabaseAdmin
      .from('purchase_orders')
      .insert({
        po_number: generatePoNumber(),
        vendor_id: vendor.id,
        vendor_nama: vendor.namaVendor,
        vendor_alamat: vendor.alamatLengkap,
        vendor_hp: vendor.nomorHp,
        vendor_email: vendor.email,
        gudang_id: gudang.id,
        gudang_nama: gudang.namaGudang,
        tanggal_po: jakartaDateKey(),
        catatan: (input.catatan || '').trim(),
        email_status: 'BELUM',
        dibuat_oleh: input.dibuatOleh,
        total_qty: totalQty,
        total_nilai: totalNilai,
      })
      .select('*')
      .single();
    if (!result.error) po = result.data;
    else {
      lastError = result.error;
      if (!/duplicate|unique/i.test(result.error.message)) break;
    }
  }
  if (!po) {
    assertOk(lastError, 'purchase_orders');
    throw new Error('Gagal membuat nomor PO unik. Coba lagi.');
  }

  const { error: itemError } = await supabaseAdmin.from('purchase_order_items').insert(
    items.map((it) => ({
      po_id: po.id,
      po_number: po.po_number,
      sku_id: it.skuId,
      sku_name: it.skuName,
      satuan: it.satuan,
      qty_order: it.qtyOrder,
      harga_satuan: it.hargaSatuan,
      subtotal: it.subtotal,
    }))
  );
  if (itemError) {
    // Rollback header agar tidak ada PO yatim tanpa item.
    await supabaseAdmin.from('purchase_orders').delete().eq('id', po.id);
    assertOk(itemError, 'purchase_order_items');
    throw new Error(`[purchase_order_items] ${itemError.message}`);
  }

  let detail = await getPurchaseOrderDetail(_str(po.po_number));
  if (!detail) throw new Error('PO berhasil dibuat tetapi gagal dibaca kembali.');

  if (input.sendEmail) {
    const sent = await sendPoEmail(detail);
    const { error: updError } = await supabaseAdmin
      .from('purchase_orders')
      .update({
        email_status: sent.status,
        email_sent_at: sent.status === 'TERKIRIM' ? new Date().toISOString() : null,
        email_note: sent.note,
        updated_at: new Date().toISOString(),
      })
      .eq('id', po.id);
    if (!updError) {
      detail = (await getPurchaseOrderDetail(_str(po.po_number))) || detail;
    }
  }
  return detail;
}

// ============================================================================
// Email PO (Resend REST; tanpa RESEND_API_KEY status tercatat GAGAL)
// ============================================================================

function buildPoEmailHtml(po: PurchaseOrder): string {
  const rows = po.items
    .map(
      (it, i) =>
        `<tr><td style="padding:6px;border:1px solid #ddd">${i + 1}</td>` +
        `<td style="padding:6px;border:1px solid #ddd">${escapeHtml(it.skuName)}</td>` +
        `<td style="padding:6px;border:1px solid #ddd;text-align:right">${it.qtyOrder.toLocaleString('id-ID')}</td>` +
        `<td style="padding:6px;border:1px solid #ddd">${escapeHtml(it.satuan)}</td>` +
        `<td style="padding:6px;border:1px solid #ddd;text-align:right">Rp ${it.hargaSatuan.toLocaleString('id-ID')}</td>` +
        `<td style="padding:6px;border:1px solid #ddd;text-align:right">Rp ${it.subtotal.toLocaleString('id-ID')}</td></tr>`
    )
    .join('');
  return `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:#222">
  <h2 style="margin-bottom:2px">Purchase Order ${escapeHtml(po.poNumber)}</h2>
  <p style="margin-top:0;color:#555">Tanggal: ${escapeHtml(po.tanggalPo)} • Gudang tujuan: ${escapeHtml(po.gudangNama)}</p>
  <p><strong>Kepada:</strong><br>${escapeHtml(po.vendorNama)}<br>${escapeHtml(po.vendorAlamat)}<br>HP: ${escapeHtml(po.vendorHp)}<br>Email: ${escapeHtml(po.vendorEmail)}</p>
  <p>Mohon dipenuhi barang-barang berikut sesuai PO ini:</p>
  <table style="border-collapse:collapse;width:100%">
    <thead><tr>
      <th style="padding:6px;border:1px solid #ddd;text-align:left">No</th>
      <th style="padding:6px;border:1px solid #ddd;text-align:left">Nama Barang</th>
      <th style="padding:6px;border:1px solid #ddd;text-align:right">Qty</th>
      <th style="padding:6px;border:1px solid #ddd;text-align:left">Satuan</th>
      <th style="padding:6px;border:1px solid #ddd;text-align:right">Harga Satuan</th>
      <th style="padding:6px;border:1px solid #ddd;text-align:right">Subtotal</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p style="text-align:right"><strong>Total: Rp ${po.totalNilai.toLocaleString('id-ID')}</strong> (${po.totalQty.toLocaleString('id-ID')} unit)</p>
  ${po.catatan ? `<p>Catatan: ${escapeHtml(po.catatan)}</p>` : ''}
  <p style="color:#555">Dimohon konfirmasi penerimaan PO ini. Terima kasih.</p>
  </body></html>`;
}

export async function sendPoEmail(
  po: PurchaseOrder
): Promise<{ status: 'TERKIRIM' | 'GAGAL'; note: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      status: 'GAGAL',
      note: 'RESEND_API_KEY belum dikonfigurasi — PO belum terkirim otomatis. Unduh/print PO lalu kirim manual.',
    };
  }
  const to = po.vendorEmail.trim();
  if (!to) return { status: 'GAGAL', note: 'Email vendor kosong — PO tidak dapat dikirim.' };
  const from = process.env.PO_EMAIL_FROM || 'Purchasing WMS <purchasing@bangor.co.id>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `Purchase Order ${po.poNumber} — ${po.vendorNama}`,
        html: buildPoEmailHtml(po),
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      return { status: 'GAGAL', note: `Pengiriman gagal (${res.status}): ${text.slice(0, 200)}` };
    }
    return { status: 'TERKIRIM', note: `Terkirim ke ${to}` };
  } catch (e: any) {
    return { status: 'GAGAL', note: `Gagal menghubungi server email: ${e?.message || 'unknown'}` };
  }
}

// ============================================================================
// Report purchasing per periode
// ============================================================================

export async function getPurchasingReport(from: string, to: string): Promise<PurchasingReport> {
  const orders = await getPurchaseOrders({ from, to, limit: 1000 });

  const perVendor = new Map<string, PurchasingReport['perVendor'][number]>();
  const perGudang = new Map<string, PurchasingReport['perGudang'][number]>();
  const perStatus: Record<string, number> = {};
  const itemReceiptCounts: Record<ReceiptStatus, number> = {
    BELUM: 0,
    KURANG: 0,
    PAS: 0,
    LEBIH: 0,
  };

  let totalQtyOrder = 0;
  let totalQtyReceived = 0;
  let totalNilai = 0;

  for (const po of orders) {
    totalQtyOrder += po.totalQty;
    totalQtyReceived += po.totalReceivedQty;
    totalNilai += po.totalNilai;
    perStatus[po.derivedStatus] = (perStatus[po.derivedStatus] || 0) + 1;

    const v = perVendor.get(po.vendorNama) || { nama: po.vendorNama, totalPo: 0, totalQty: 0, totalNilai: 0 };
    v.totalPo += 1;
    v.totalQty += po.totalQty;
    v.totalNilai += po.totalNilai;
    perVendor.set(po.vendorNama, v);

    const g = perGudang.get(po.gudangNama) || { nama: po.gudangNama, totalPo: 0, totalQty: 0, totalNilai: 0 };
    g.totalPo += 1;
    g.totalQty += po.totalQty;
    g.totalNilai += po.totalNilai;
    perGudang.set(po.gudangNama, g);

    for (const it of po.items) itemReceiptCounts[it.receiptStatus] += 1;
  }

  return {
    from,
    to,
    totalPo: orders.length,
    totalQtyOrder,
    totalQtyReceived,
    totalNilai,
    perVendor: [...perVendor.values()].sort((a, b) => b.totalNilai - a.totalNilai),
    perGudang: [...perGudang.values()].sort((a, b) => b.totalNilai - a.totalNilai),
    perStatus,
    itemReceiptCounts,
  };
}
