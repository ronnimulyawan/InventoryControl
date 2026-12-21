// src/lib/order-outlet.ts
// Order Outlet: master outlet, Delivery Order (DO) dari outlet, checklist
// picker pada picking list, dan Packing List hasil generate picker.

import { supabaseAdmin } from './supabase';
import { getCatalog } from './db';

export const ORDER_OUTLET_MIGRATION_HINT =
  'Tabel order outlet belum dibuat. Jalankan migrasi 20261213030000_order_outlet.sql di Supabase SQL Editor terlebih dahulu.';

// ============================================================================
// Types & pure helpers
// ============================================================================

export interface Outlet {
  id: string;
  namaOutlet: string;
  entitas: 'BBB' | 'BBT';
  alamat: string;
  pic: string;
  nomorHp: string;
  aktif: boolean;
}

export type DoStatus = 'MENUNGGU' | 'DIPROSES' | 'SELESAI';

export interface DoItem {
  id?: string;
  skuId: string;
  skuName: string;
  satuan: string;
  qtyOrder: number;
}

export interface DeliveryOrder {
  id: string;
  doNumber: string;
  outletId: string | null;
  outletNama: string;
  entitas: string;
  status: DoStatus;
  catatan: string;
  dibuatOleh: string;
  totalQty: number;
  createdAt: string;
  items: DoItem[];
}

export interface PickingCheckItem {
  itemId: string;
  rackId: string;
  skuName: string;
  satuan: string;
  qtyAllocated: number;
  qtyPicked: number;
  status: string;
  expiredDate: string;
  zone: string;
  sequence: number;
  picked: boolean;
}

export interface PickingChecklist {
  pickingListNo: string;
  doNumber: string;
  outletNama: string;
  roNumber: string;
  customer: string;
  branch: string;
  /** Nama cluster (judul picking list), jika ada. */
  cluster: string;
  entitas: string;
  headerStatus: string;
  items: PickingCheckItem[];
}

export interface PackingItem {
  skuName: string;
  satuan: string;
  qtyPicked: number;
  rackId: string;
  expiredDate: string;
}

export interface PackingList {
  id: string;
  packingNumber: string;
  doNumber: string;
  pickingListNo: string;
  outletId: string | null;
  outletNama: string;
  /** Nama cluster tujuan (dari picking list). */
  cluster: string;
  entitas: string;
  status: 'SIAP_KIRIM' | 'TERKIRIM';
  dibuatOleh: string;
  totalQty: number;
  videoUrl?: string;
  createdAt: string;
  items: PackingItem[];
}

function prefixedNumber(prefix: string, now: Date, rand: number): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const suffix = String(Math.floor(Math.abs(rand) * 1_000_000)).padStart(6, '0');
  return `${prefix}-${yy}${mm}${dd}-${suffix}`;
}

export function generateDoNumber(now: Date = new Date(), rand: number = Math.random()): string {
  return prefixedNumber('DO', now, rand);
}

export function generatePackingNumber(now: Date = new Date(), rand: number = Math.random()): string {
  return prefixedNumber('PK', now, rand);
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
    throw new Error(`[${label}] ${ORDER_OUTLET_MIGRATION_HINT}`);
  }
  throw new Error(`[${label}] ${msg}`);
}

function mapOutlet(r: any): Outlet {
  return {
    id: _str(r.id),
    namaOutlet: _str(r.nama_outlet),
    entitas: (_str(r.entitas).toUpperCase() === 'BBT' ? 'BBT' : 'BBB') as 'BBB' | 'BBT',
    alamat: _str(r.alamat),
    pic: _str(r.pic),
    nomorHp: _str(r.nomor_hp),
    aktif: r.aktif !== false,
  };
}

// ============================================================================
// Outlets (Master Data)
// ============================================================================

export async function getOutlets(activeOnly = true): Promise<Outlet[]> {
  let q = supabaseAdmin.from('outlets').select('*').order('nama_outlet', { ascending: true });
  if (activeOnly) q = q.eq('aktif', true);
  const { data, error } = await q;
  assertOk(error, 'outlets');
  return (data || []).map(mapOutlet);
}

export async function createOutlet(input: Omit<Outlet, 'id' | 'aktif'>): Promise<Outlet> {
  const { data, error } = await supabaseAdmin
    .from('outlets')
    .insert({
      nama_outlet: input.namaOutlet.trim(),
      entitas: input.entitas,
      alamat: input.alamat.trim(),
      pic: input.pic.trim(),
      nomor_hp: input.nomorHp.trim(),
      aktif: true,
    })
    .select('*')
    .single();
  if (error && /duplicate|unique/i.test(error.message)) {
    throw new Error('Outlet dengan nama & entitas yang sama sudah ada.');
  }
  assertOk(error, 'outlets');
  return mapOutlet(data);
}

export async function updateOutlet(
  id: string,
  patch: Partial<Omit<Outlet, 'id'>>
): Promise<Outlet> {
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.namaOutlet !== undefined) payload.nama_outlet = patch.namaOutlet.trim();
  if (patch.entitas !== undefined) payload.entitas = patch.entitas;
  if (patch.alamat !== undefined) payload.alamat = patch.alamat.trim();
  if (patch.pic !== undefined) payload.pic = patch.pic.trim();
  if (patch.nomorHp !== undefined) payload.nomor_hp = patch.nomorHp.trim();
  if (patch.aktif !== undefined) payload.aktif = patch.aktif;
  const { data, error } = await supabaseAdmin
    .from('outlets')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  assertOk(error, 'outlets');
  return mapOutlet(data);
}

export async function deleteOutlet(id: string): Promise<{ success: boolean; message?: string }> {
  const { count, error: countError } = await supabaseAdmin
    .from('delivery_orders')
    .select('id', { count: 'exact', head: true })
    .eq('outlet_id', id);
  assertOk(countError, 'delivery_orders');
  if ((count || 0) > 0) {
    await updateOutlet(id, { aktif: false });
    return { success: true, message: 'Outlet dinonaktifkan (sudah ada DO terkait).' };
  }
  const { error } = await supabaseAdmin.from('outlets').delete().eq('id', id);
  assertOk(error, 'outlets');
  return { success: true };
}

export interface OutletImportRow {
  namaOutlet: string;
  entitas: string;
  alamat?: string;
  pic?: string;
  nomorHp?: string;
}

/** Import massal outlet dari Excel Master Data (upsert per nama+entitas). */
export async function importOutlets(
  rows: OutletImportRow[]
): Promise<{ created: number; updated: number; skipped: number; errors: string[] }> {
  const existing = await getOutlets(false);
  const byKey = new Map(existing.map((o) => [`${o.namaOutlet.toLowerCase()}|${o.entitas}`, o]));
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const nama = (row.namaOutlet || '').trim();
    const ent = (row.entitas || '').trim().toUpperCase();
    if (!nama || (ent !== 'BBB' && ent !== 'BBT')) {
      skipped++;
      errors.push(`Baris ${i + 2}: nama/entitas tidak valid.`);
      continue;
    }
    const key = `${nama.toLowerCase()}|${ent}`;
    try {
      const found = byKey.get(key);
      if (found) {
        await updateOutlet(found.id, {
          alamat: row.alamat,
          pic: row.pic,
          nomorHp: row.nomorHp,
          aktif: true,
        });
        updated++;
      } else {
        await createOutlet({
          namaOutlet: nama,
          entitas: ent as 'BBB' | 'BBT',
          alamat: row.alamat || '',
          pic: row.pic || '',
          nomorHp: row.nomorHp || '',
        });
        created++;
      }
    } catch (e: any) {
      skipped++;
      errors.push(`Baris ${i + 2}: ${e?.message || 'gagal'}`);
    }
  }
  return { created, updated, skipped, errors };
}

/** Outlet milik akun pengguna (kolom users.outlet_id), null bila belum terikat. */
export async function getOutletIdForEmail(email: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('users')
    .select('outlet_id')
    .ilike('email', email.trim())
    .maybeSingle();
  if (error || !data) return null;
  return (data as any).outlet_id ? String((data as any).outlet_id) : null;
}

// ============================================================================
// Delivery Orders (request outlet)
// ============================================================================

function mapDoItems(rows: any[]): DoItem[] {
  return rows.map((r) => ({
    id: _str(r.id),
    skuId: _str(r.sku_id),
    skuName: _str(r.sku_name),
    satuan: _str(r.satuan) || 'Pcs',
    qtyOrder: _num(r.qty_order),
  }));
}

function enrichDos(rows: any[], itemRows: any[]): DeliveryOrder[] {
  const byDo = new Map<string, any[]>();
  for (const it of itemRows) {
    const key = _str(it.do_id);
    if (!byDo.has(key)) byDo.set(key, []);
    byDo.get(key)!.push(it);
  }
  return rows.map((r) => ({
    id: _str(r.id),
    doNumber: _str(r.do_number),
    outletId: r.outlet_id ? _str(r.outlet_id) : null,
    outletNama: _str(r.outlet_nama),
    entitas: _str(r.entitas).toUpperCase() || 'BBB',
    status: (_str(r.status) || 'MENUNGGU') as DoStatus,
    catatan: _str(r.catatan),
    dibuatOleh: _str(r.dibuat_oleh),
    totalQty: _num(r.total_qty),
    createdAt: r.created_at ? _str(r.created_at) : '',
    items: mapDoItems(byDo.get(_str(r.id)) || []),
  }));
}

async function fetchDosWithItems(rows: any[]): Promise<DeliveryOrder[]> {
  if (!rows.length) return [];
  const { data: itemRows, error } = await supabaseAdmin
    .from('delivery_order_items')
    .select('*')
    .in('do_id', rows.map((r) => r.id));
  assertOk(error, 'delivery_order_items');
  return enrichDos(rows, itemRows || []);
}

export interface DoListFilters {
  outletId?: string;
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export async function getDeliveryOrders(filters: DoListFilters = {}): Promise<DeliveryOrder[]> {
  let q = supabaseAdmin
    .from('delivery_orders')
    .select('*')
    .order('created_at', { ascending: false });
  if (filters.outletId) q = q.eq('outlet_id', filters.outletId);
  if (filters.status) q = q.eq('status', filters.status);
  if (filters.from) q = q.gte('created_at', `${filters.from}T00:00:00.000Z`);
  if (filters.to) q = q.lte('created_at', `${filters.to}T23:59:59.999Z`);
  if (filters.q) {
    const clean = filters.q.replace(/[%_,()]/g, '').trim();
    if (clean) q = q.or(`do_number.ilike.%${clean}%,outlet_nama.ilike.%${clean}%`);
  }
  const { data, error } = await q.limit(Math.min(Math.max(filters.limit || 200, 1), 1000));
  assertOk(error, 'delivery_orders');
  return fetchDosWithItems(data || []);
}

export async function getDeliveryOrderDetail(doNumber: string): Promise<DeliveryOrder | null> {
  const { data, error } = await supabaseAdmin
    .from('delivery_orders')
    .select('*')
    .eq('do_number', doNumber)
    .maybeSingle();
  assertOk(error, 'delivery_orders');
  if (!data) return null;
  const orders = await fetchDosWithItems([data]);
  return orders[0] || null;
}

export async function createDeliveryOrder(input: {
  outletId: string;
  catatan?: string;
  items: Array<{ skuId?: string; skuName: string; satuan?: string; qtyOrder: number }>;
  dibuatOleh: string;
}): Promise<DeliveryOrder> {
  if (!input.items.length) throw new Error('Tambahkan minimal satu item order.');
  for (const it of input.items) {
    if (!it.skuName?.trim()) throw new Error('Nama barang item wajib diisi.');
    if (!Number.isFinite(it.qtyOrder) || it.qtyOrder <= 0) {
      throw new Error(`Qty tidak valid untuk "${it.skuName}" (harus > 0).`);
    }
  }
  const outlets = await getOutlets(false);
  const outlet = outlets.find((o) => o.id === input.outletId);
  if (!outlet || !outlet.aktif) throw new Error('Outlet tidak ditemukan atau tidak aktif.');

  const items = input.items.map((it) => ({
    skuId: (it.skuId || '').trim(),
    skuName: it.skuName.trim(),
    satuan: (it.satuan || 'Pcs').trim() || 'Pcs',
    qtyOrder: it.qtyOrder,
  }));
  const totalQty = items.reduce((s, i) => s + i.qtyOrder, 0);

  let doRow: any = null;
  let lastError: any = null;
  for (let attempt = 0; attempt < 5 && !doRow; attempt++) {
    const result = await supabaseAdmin
      .from('delivery_orders')
      .insert({
        do_number: generateDoNumber(),
        outlet_id: outlet.id,
        outlet_nama: outlet.namaOutlet,
        entitas: outlet.entitas,
        status: 'MENUNGGU',
        catatan: (input.catatan || '').trim(),
        dibuat_oleh: input.dibuatOleh,
        total_qty: totalQty,
      })
      .select('*')
      .single();
    if (!result.error) doRow = result.data;
    else {
      lastError = result.error;
      if (!/duplicate|unique/i.test(result.error.message)) break;
    }
  }
  if (!doRow) {
    assertOk(lastError, 'delivery_orders');
    throw new Error('Gagal membuat nomor DO unik. Coba lagi.');
  }

  const { error: itemError } = await supabaseAdmin.from('delivery_order_items').insert(
    items.map((it) => ({
      do_id: doRow.id,
      do_number: doRow.do_number,
      sku_id: it.skuId,
      sku_name: it.skuName,
      satuan: it.satuan,
      qty_order: it.qtyOrder,
    }))
  );
  if (itemError) {
    await supabaseAdmin.from('delivery_orders').delete().eq('id', doRow.id);
    assertOk(itemError, 'delivery_order_items');
    throw new Error(`[delivery_order_items] ${itemError.message}`);
  }

  const detail = await getDeliveryOrderDetail(_str(doRow.do_number));
  if (!detail) throw new Error('DO berhasil dibuat tetapi gagal dibaca kembali.');
  return detail;
}

/** Perbarui status DO (best-effort untuk dipanggil dari alur outbound). */
export async function updateDoStatus(doNumber: string, status: DoStatus): Promise<boolean> {
  try {
    const { error } = await supabaseAdmin
      .from('delivery_orders')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('do_number', doNumber);
    return !error;
  } catch {
    return false;
  }
}

// ============================================================================
// Checklist picker pada picking list (qty_picked + status item)
// ============================================================================

export async function getPickingChecklist(
  pickingListNo: string
): Promise<PickingChecklist | null> {
  const { data: header, error: hErr } = await supabaseAdmin
    .from('picking_list')
    .select('*')
    .eq('picking_list_no', pickingListNo)
    .maybeSingle();
  if (hErr) throw new Error(`[picking_list] ${hErr.message}`);
  if (!header) return null;

  const { data: itemRows, error: iErr } = await supabaseAdmin
    .from('picking_list_items')
    .select('*')
    .eq('picking_list_id', (header as any).id);
  if (iErr) throw new Error(`[picking_list_items] ${iErr.message}`);

  const entitas = _str((header as any).entitas).toUpperCase() || 'BBB';
  let catalog: Awaited<ReturnType<typeof getCatalog>> = [];
  try {
    catalog = await getCatalog();
  } catch {
    catalog = [];
  }
  const satuanByKey = new Map(
    catalog.map((c) => [`${c.namaBarang.trim().toLowerCase()}|${c.entitas}`, c.satuan || 'Pcs'])
  );
  const satuanByName = new Map<string, string>();
  for (const c of catalog) {
    const k = c.namaBarang.trim().toLowerCase();
    if (!satuanByName.has(k)) satuanByName.set(k, c.satuan || 'Pcs');
  }

  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const items: PickingCheckItem[] = [...(itemRows || [])]
    .sort((a: any, b: any) => {
      const sa = a.sequence === null || a.sequence === undefined ? Number.MAX_SAFE_INTEGER : Number(a.sequence);
      const sb = b.sequence === null || b.sequence === undefined ? Number.MAX_SAFE_INTEGER : Number(b.sequence);
      if (sa !== sb) return sa - sb;
      return collator.compare(String(a.rack_id || ''), String(b.rack_id || ''));
    })
    .map((it: any) => {
      const skuLower = _str(it.sku_name).trim().toLowerCase();
      const qtyAllocated = _num(it.qty_allocated);
      const qtyPicked = _num(it.qty_picked);
      return {
        itemId: _str(it.id),
        rackId: _str(it.rack_id),
        skuName: _str(it.sku_name),
        satuan: satuanByKey.get(`${skuLower}|${entitas}`) || satuanByName.get(skuLower) || 'Pcs',
        qtyAllocated,
        qtyPicked,
        status: _str(it.status) || 'PENDING',
        expiredDate: it.expired_date ? _str(it.expired_date).slice(0, 10) : '',
        zone: _str(it.zone),
        sequence: it.sequence === null || it.sequence === undefined ? 0 : _num(it.sequence),
        picked: qtyPicked > 0,
      };
    });

  const headerCustomer = _str((header as any).customer);
  const headerBranch = _str((header as any).branch);
  const headerOutlet = _str((header as any).outlet_nama);
  const explicitCluster = _str((header as any).cluster);
  const cluster =
    explicitCluster ||
    (headerBranch &&
    headerBranch !== headerOutlet &&
    headerBranch !== headerCustomer
      ? headerBranch
      : '');

  return {
    pickingListNo,
    doNumber: _str((header as any).do_number),
    outletNama: headerOutlet || headerCustomer || '',
    roNumber: _str((header as any).ro_number),
    customer: headerCustomer,
    branch: headerBranch,
    cluster,
    entitas,
    headerStatus: _str((header as any).status) || 'PENDING',
    items,
  };
}

export async function setPickingItemPicked(
  pickingListNo: string,
  itemId: string,
  picked: boolean
): Promise<PickingChecklist> {
  const checklist = await getPickingChecklist(pickingListNo);
  if (!checklist) throw new Error(`Picking list ${pickingListNo} tidak ditemukan.`);
  const item = checklist.items.find((i) => i.itemId === itemId);
  if (!item) throw new Error('Item picking tidak ditemukan.');

  const { error } = await supabaseAdmin
    .from('picking_list_items')
    .update({
      qty_picked: picked ? item.qtyAllocated : 0,
      status: picked ? 'PICKED' : 'PENDING',
      updated_at: new Date().toISOString(),
    })
    .eq('id', itemId);
  if (error) throw new Error(`[picking_list_items] ${error.message}`);

  // Header: PENDING -> PICKING begitu ada item yang dicentang.
  if (picked && checklist.headerStatus === 'PENDING') {
    await supabaseAdmin
      .from('picking_list')
      .update({ status: 'PICKING', updated_at: new Date().toISOString() })
      .eq('picking_list_no', pickingListNo);
  }

  const refreshed = await getPickingChecklist(pickingListNo);
  if (!refreshed) throw new Error(`Picking list ${pickingListNo} tidak ditemukan.`);
  return refreshed;
}

// ============================================================================
// Packing list (hasil generate picker)
// ============================================================================

function mapPacking(r: any, itemRows: any[], plMeta?: any): PackingList {
  const rawOutlet = _str(r.outlet_nama);
  const metaOutlet = _str(plMeta?.outlet_nama) || _str(plMeta?.customer);
  const outletNama =
    rawOutlet && rawOutlet !== '-'
      ? rawOutlet
      : metaOutlet || rawOutlet || '-';
  const branch = _str(plMeta?.branch);
  const customer = _str(plMeta?.customer);
  const metaOutletRaw = _str(plMeta?.outlet_nama);
  const explicitCluster = _str(plMeta?.cluster);
  const cluster =
    explicitCluster ||
    (branch && branch !== outletNama && branch !== customer && branch !== metaOutletRaw
      ? branch
      : '');
  return {
    id: _str(r.id),
    packingNumber: _str(r.packing_number),
    doNumber: _str(r.do_number),
    pickingListNo: _str(r.picking_list_no),
    outletId: r.outlet_id ? _str(r.outlet_id) : null,
    outletNama,
    cluster,
    entitas: _str(r.entitas).toUpperCase() || 'BBB',
    status: (_str(r.status) === 'TERKIRIM' ? 'TERKIRIM' : 'SIAP_KIRIM') as PackingList['status'],
    dibuatOleh: _str(r.dibuat_oleh),
    totalQty: _num(r.total_qty),
    videoUrl: r.video_url ? _str(r.video_url) : undefined,
    createdAt: r.created_at ? _str(r.created_at) : '',
    items: itemRows.map((it: any) => ({
      skuName: _str(it.sku_name),
      satuan: _str(it.satuan) || 'Pcs',
      qtyPicked: _num(it.qty_picked),
      rackId: _str(it.rack_id),
      expiredDate: it.expired_date ? _str(it.expired_date).slice(0, 10) : '',
    })),
  };
}

async function fetchPackingsWithItems(rows: any[]): Promise<PackingList[]> {
  if (!rows.length) return [];
  const { data: itemRows, error } = await supabaseAdmin
    .from('packing_list_items')
    .select('*')
    .in('packing_id', rows.map((r) => r.id));
  assertOk(error, 'packing_list_items');
  const byPacking = new Map<string, any[]>();
  for (const it of itemRows || []) {
    const key = _str(it.packing_id);
    if (!byPacking.has(key)) byPacking.set(key, []);
    byPacking.get(key)!.push(it);
  }

  // Ambil metadata picking list (outlet & cluster) untuk melengkapi data lama
  // yang outlet_nama-nya kosong.
  const pickingNos = [...new Set(rows.map((r) => _str(r.picking_list_no)).filter(Boolean))];
  const plByNo = new Map<string, any>();
  if (pickingNos.length) {
    // Coba kolom paling lengkap dulu, lalu turun bertahap agar tetap jalan
    // bila sebagian migrasi (cluster / picking_list_details / order_outlet)
    // belum diterapkan di database.
    const selectVariants = [
      'picking_list_no, customer, branch, outlet_nama, cluster',
      'picking_list_no, customer, branch, outlet_nama',
      'picking_list_no, outlet_nama, do_number',
      'picking_list_no',
    ];
    let plRows: any[] = [];
    let lastErr: any = null;
    for (const cols of selectVariants) {
      const res = await supabaseAdmin
        .from('picking_list')
        .select(cols)
        .in('picking_list_no', pickingNos);
      if (!res.error) {
        plRows = res.data || [];
        lastErr = null;
        break;
      }
      lastErr = res.error;
    }
    assertOk(lastErr, 'picking_list');
    for (const pl of plRows) plByNo.set(_str(pl.picking_list_no), pl);
  }

  return rows.map((r) =>
    mapPacking(
      r,
      byPacking.get(_str(r.id)) || [],
      plByNo.get(_str(r.picking_list_no))
    )
  );
}

export async function getPackingLists(limit = 200): Promise<PackingList[]> {
  const { data, error } = await supabaseAdmin
    .from('packing_lists')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 1000));
  assertOk(error, 'packing_lists');
  return fetchPackingsWithItems(data || []);
}

export async function getPackingDetail(packingNumber: string): Promise<PackingList | null> {
  const { data, error } = await supabaseAdmin
    .from('packing_lists')
    .select('*')
    .eq('packing_number', packingNumber)
    .maybeSingle();
  assertOk(error, 'packing_lists');
  if (!data) return null;
  const list = await fetchPackingsWithItems([data]);
  return list[0] || null;
}

export async function createPackingFromPicking(
  pickingListNo: string,
  dibuatOleh: string
): Promise<PackingList> {
  const checklist = await getPickingChecklist(pickingListNo);
  if (!checklist) throw new Error(`Picking list ${pickingListNo} tidak ditemukan.`);
  const pickedItems = checklist.items.filter((i) => i.picked && i.qtyPicked > 0);
  if (!pickedItems.length) {
    throw new Error('Belum ada item yang dicentang picker. Centang item yang sudah disiapkan terlebih dahulu.');
  }

  // Kaitkan ke DO bila picking berasal dari DO (kolom do_number / ro_number DO-).
  const doCandidate =
    checklist.doNumber || (/^DO-/.test(checklist.roNumber) ? checklist.roNumber : '');
  let doOrder: DeliveryOrder | null = null;
  if (doCandidate) {
    try {
      doOrder = await getDeliveryOrderDetail(doCandidate);
    } catch {
      doOrder = null;
    }
  }
  const outletNama =
    doOrder?.outletNama ||
    checklist.outletNama ||
    checklist.customer ||
    '-';

  const totalQty = pickedItems.reduce((s, i) => s + i.qtyPicked, 0);

  let packingRow: any = null;
  let lastError: any = null;
  for (let attempt = 0; attempt < 5 && !packingRow; attempt++) {
    const result = await supabaseAdmin
      .from('packing_lists')
      .insert({
        packing_number: generatePackingNumber(),
        do_number: doOrder?.doNumber || doCandidate || '',
        picking_list_no: pickingListNo,
        outlet_id: doOrder?.outletId || null,
        outlet_nama: outletNama,
        entitas: checklist.entitas,
        status: 'SIAP_KIRIM',
        dibuat_oleh: dibuatOleh,
        total_qty: totalQty,
      })
      .select('*')
      .single();
    if (!result.error) packingRow = result.data;
    else {
      lastError = result.error;
      if (!/duplicate|unique/i.test(result.error.message)) break;
    }
  }
  if (!packingRow) {
    assertOk(lastError, 'packing_lists');
    throw new Error('Gagal membuat nomor packing unik. Coba lagi.');
  }

  const { error: itemError } = await supabaseAdmin.from('packing_list_items').insert(
    pickedItems.map((i) => ({
      packing_id: packingRow.id,
      packing_number: packingRow.packing_number,
      sku_name: i.skuName,
      satuan: i.satuan,
      qty_picked: i.qtyPicked,
      rack_id: i.rackId,
      expired_date: i.expiredDate ? i.expiredDate.slice(0, 10) : null,
    }))
  );
  if (itemError) {
    await supabaseAdmin.from('packing_lists').delete().eq('id', packingRow.id);
    assertOk(itemError, 'packing_list_items');
    throw new Error(`[packing_list_items] ${itemError.message}`);
  }

  // Picking selesai + DO selesai (best-effort untuk status header).
  try {
    await supabaseAdmin
      .from('picking_list')
      .update({ status: 'CONFIRMED', updated_at: new Date().toISOString() })
      .eq('picking_list_no', pickingListNo);
  } catch {
    // abaikan — packing tetap terbit
  }
  if (doOrder) {
    await updateDoStatus(doOrder.doNumber, 'SELESAI');
  }

  const detail = await getPackingDetail(_str(packingRow.packing_number));
  if (!detail) throw new Error('Packing list berhasil dibuat tetapi gagal dibaca kembali.');
  return detail;
}

export async function setPackingStatus(
  packingNumber: string,
  status: PackingList['status']
): Promise<PackingList> {
  const { data, error } = await supabaseAdmin
    .from('packing_lists')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('packing_number', packingNumber)
    .select('*')
    .single();
  assertOk(error, 'packing_lists');
  const list = await fetchPackingsWithItems([data]);
  if (!list[0]) throw new Error('Packing list tidak ditemukan.');
  return list[0];
}

export async function setPackingVideo(
  packingNumber: string,
  videoUrl: string
): Promise<PackingList> {
  const { data, error } = await supabaseAdmin
    .from('packing_lists')
    .update({ video_url: videoUrl, updated_at: new Date().toISOString() })
    .eq('packing_number', packingNumber)
    .select('*')
    .single();
  assertOk(error, 'packing_lists');
  const list = await fetchPackingsWithItems([data]);
  if (!list[0]) throw new Error('Packing list tidak ditemukan.');
  return list[0];
}
