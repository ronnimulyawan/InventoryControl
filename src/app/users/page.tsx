'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Plus,
  Loader2,
  UserPlus,
  Shield,
  Users,
  ChevronDown,
  Save,
  X,
  Trash2,
  Key,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  Download,
  Upload,
} from 'lucide-react';
import { APP_ROLES, ROLE_LABELS_ID, type AppRole } from '@/lib/roles';
import { downloadWorkbook } from '@/lib/download-xlsx';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { isPrimarySuperAdmin } from '@/lib/super-admins';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';

interface User {
  email: string;
  name: string;
  role: AppRole;
  createdAt: string;
  createdBy: string;
  nip?: string;
  avatarUrl?: string;
}

interface Toast {
  id: string;
  type: 'success' | 'error';
  message: string;
}

export default function UsersPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  
  // Add user modal state
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<AppRole>('operator');
  const [newOutletId, setNewOutletId] = useState('');
  const [outletOptions, setOutletOptions] = useState<
    Array<{ id: string; namaOutlet: string; entitas: string; aktif: boolean }>
  >([]);
  // Opsi outlet untuk dropdown akun Outlet — selalu sertakan BBT - Pasar Lama
  // (dibuat otomatis saat akun disimpan bila outletnya belum ada di master).
  const outletSelectOptions = [
    ...outletOptions.filter((o) => o.aktif),
    ...(outletOptions.some(
      (o) => o.namaOutlet.trim().toLowerCase() === 'pasar lama' && o.entitas === 'BBT'
    )
      ? []
      : [{ id: '__pasar_lama__', namaOutlet: 'Pasar Lama', entitas: 'BBT', aktif: true }]),
  ];
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Delete user state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Reset password state
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // Reset operational data (danger zone) state
  const [resetDataOpen, setResetDataOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetDataLoading, setResetDataLoading] = useState(false);
  const [resetDataError, setResetDataError] = useState<string | null>(null);

  // Edit role state
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<AppRole>('operator');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Bulk import pengguna (upload Excel)
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importResult, setImportResult] = useState<{
    total: number;
    created: number;
    failed: Array<{ row: number; email: string; reason: string }>;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const addToast = (type: 'success' | 'error', message: string) => {
    const id = Date.now().toString();
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Fetch users
  const fetchUsers = useCallback(async (silent = false) => {
    try {
      const res = await fetch('/api/users', { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat pengguna');
      const data = await res.json();
      setUsers(data.users || []);
    } catch (error) {
      if (!silent) addToast('error', 'Gagal memuat daftar pengguna');
      console.error('Fetch users error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useRealtimeSync(() => fetchUsers(true), {
    intervalMs: 3000,
    enabled: status === 'authenticated' && session?.user?.role === 'super-admin',
  });

  useEffect(() => {
    if (status === 'authenticated') {
      // Check if user is Super Admin
      if (session?.user?.role !== 'super-admin') {
        router.push('/');
        return;
      }
      fetchUsers();
    } else if (status === 'unauthenticated') {
      router.push('/login');
    }
  }, [session, status, router, fetchUsers]);

  // Handle add user
  useEffect(() => {
    if (!addDialogOpen) return;
    fetch('/api/order-outlet/outlets')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        if (Array.isArray(d)) setOutletOptions(d);
      })
      .catch(() => {});
  }, [addDialogOpen]);

  const handleDownloadUserTemplate = async () => {
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();

      const header = ['Email', 'Nama', 'Password', 'Role', 'Outlet', 'Entitas'];
      const wsData = XLSX.utils.aoa_to_sheet([header]);
      wsData['!cols'] = [
        { wch: 30 },
        { wch: 28 },
        { wch: 18 },
        { wch: 24 },
        { wch: 22 },
        { wch: 12 },
      ];
      XLSX.utils.book_append_sheet(wb, wsData, 'Data Pengguna');

      const roleRows: string[][] = [
        ['Key Role', 'Nama Role (boleh diisi di kolom Role)'],
        ...APP_ROLES.map((r) => [r, ROLE_LABELS_ID[r] || r]),
      ];
      const wsRole = XLSX.utils.aoa_to_sheet(roleRows);
      wsRole['!cols'] = [{ wch: 24 }, { wch: 34 }];
      XLSX.utils.book_append_sheet(wb, wsRole, 'Daftar Role');

      const example = [
        header,
        ['admin.logistik@bangor.id', 'Contoh Admin Logistic', 'password123', 'Admin Logistic', '', ''],
        ['checker1@bangor.id', 'Contoh Packing Checker', 'password123', 'Packing & Checker', '', ''],
        ['outlet.contoh@bangor.id', 'Contoh Akun Outlet', 'password123', 'Outlet', 'Cibadak', 'BBB'],
      ];
      const wsExample = XLSX.utils.aoa_to_sheet(example);
      wsExample['!cols'] = wsData['!cols'];
      XLSX.utils.book_append_sheet(wb, wsExample, 'Contoh Pengisian');

      downloadWorkbook(wb, 'Template-Import-Pengguna.xlsx');
    } catch (e) {
      addToast(
        'error',
        e instanceof Error ? e.message : 'Gagal mengunduh template pengguna'
      );
    }
  };

  const handleImportUsers = async () => {
    if (!importFile) {
      setImportError('Pilih file Excel terlebih dahulu.');
      return;
    }
    setImportLoading(true);
    setImportError(null);
    setImportResult(null);
    try {
      const XLSX = await import('xlsx');
      const buf = await importFile.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheetName = wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];
      if (!ws) throw new Error('File Excel tidak memiliki sheet data.');
      const aoa = XLSX.utils.sheet_to_json(ws, {
        header: 1,
        defval: '',
        raw: false,
      }) as string[][];
      if (aoa.length < 2) {
        throw new Error('Sheet pertama harus berisi header dan minimal satu baris data.');
      }

      const headers = (aoa[0] || []).map((h) => String(h || '').trim().toLowerCase());
      const findCol = (aliases: string[]) =>
        headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));
      const emailIdx = findCol(['email', 'e-mail', 'alamat email']);
      const nameIdx = findCol(['nama', 'name', 'nama lengkap', 'nama pengguna']);
      const passwordIdx = findCol(['password', 'kata sandi', 'pass']);
      const roleIdx = findCol(['role', 'peran', 'jabatan']);
      const outletIdx = findCol(['outlet', 'nama outlet']);
      const entitasIdx = findCol(['entitas', 'entity']);

      if (emailIdx < 0 || nameIdx < 0 || passwordIdx < 0 || roleIdx < 0) {
        throw new Error(
          'Kolom wajib tidak ditemukan. Gunakan template: Email, Nama, Password, Role, Outlet, Entitas.'
        );
      }

      const rows = aoa
        .slice(1)
        .map((r) => ({
          email: String(r?.[emailIdx] ?? '').trim(),
          name: String(r?.[nameIdx] ?? '').trim(),
          password: String(r?.[passwordIdx] ?? ''),
          role: String(r?.[roleIdx] ?? '').trim(),
          outlet: outletIdx >= 0 ? String(r?.[outletIdx] ?? '').trim() : '',
          entitas: entitasIdx >= 0 ? String(r?.[entitasIdx] ?? '').trim() : '',
        }))
        .filter((r) => r.email || r.name || r.password || r.role);

      if (rows.length === 0) {
        throw new Error('Tidak ada baris data pengguna di sheet pertama.');
      }

      const res = await fetch('/api/users/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal mengimpor pengguna');

      setImportResult({
        total: Number(data.total ?? rows.length),
        created: Number(data.created ?? 0),
        failed: Array.isArray(data.failed) ? data.failed : [],
      });
      if ((data.created ?? 0) > 0) fetchUsers();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Gagal mengimpor pengguna');
    } finally {
      setImportLoading(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (newRole === 'outlet' && !newOutletId) {
      setAddError('Pilih outlet untuk akun Outlet terlebih dahulu.');
      return;
    }
    setAddLoading(true);

    try {
      // Bila yang dipilih "BBT - Pasar Lama" tetapi outletnya belum ada di
      // master, buat outletnya dulu lalu ikat akun baru ke outlet tersebut.
      let outletIdToUse: string | null = newRole === 'outlet' ? newOutletId || null : null;
      if (newOutletId === '__pasar_lama__') {
        const oRes = await fetch('/api/order-outlet/outlets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            namaOutlet: 'Pasar Lama',
            entitas: 'BBT',
            alamat: '',
            pic: '',
            nomorHp: '',
          }),
        });
        const oData = await oRes.json().catch(() => ({}));
        if (!oRes.ok) throw new Error(oData.error || 'Gagal membuat outlet Pasar Lama');
        outletIdToUse = oData.id;
      }
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: newEmail.trim(),
          password: newPassword,
          name: newName.trim(),
          role: newRole,
          outletId: outletIdToUse,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuat pengguna');

      addToast('success', 'Pengguna berhasil dibuat');
      setAddDialogOpen(false);
      setNewEmail('');
      setNewPassword('');
      setNewName('');
      setNewRole('operator');
      setNewOutletId('');
      fetchUsers();
    } catch (error) {
      setAddError(error instanceof Error ? error.message : 'Gagal membuat pengguna');
      addToast('error', error instanceof Error ? error.message : 'Gagal membuat pengguna');
    } finally {
      setAddLoading(false);
    }
  };

// Handle edit role
  const handleEditRole = async (email: string, role: string) => {
    const validRole = role as AppRole;
    setEditEmail(email);
    setEditRole(validRole);
    setEditError(null);
    setEditLoading(true);

    try {
      const res = await fetch(`/api/users/${encodeURIComponent(email)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: validRole }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui role');

      addToast('success', 'Role pengguna berhasil diperbarui');
      fetchUsers();
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Gagal memperbarui role');
      addToast('error', error instanceof Error ? error.message : 'Gagal memperbarui role');
    } finally {
      setEditLoading(false);
    }
  };

  // Handle delete user
  const handleDeleteUser = async (email: string) => {
    setDeleteEmail(email);
    setDeleteError(null);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteEmail) return;
    setDeleteLoading(true);
    setDeleteError(null);

    try {
      const res = await fetch(`/api/users/${encodeURIComponent(deleteEmail)}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus pengguna');

      addToast('success', 'Pengguna berhasil dihapus');
      setDeleteDialogOpen(false);
      setDeleteEmail('');
      fetchUsers();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Gagal menghapus pengguna');
      addToast('error', error instanceof Error ? error.message : 'Gagal menghapus pengguna');
    } finally {
      setDeleteLoading(false);
    }
  };

  // Handle reset password
  const handleResetPassword = (email: string) => {
    setResetEmail(email);
    setResetPassword('');
    setResetError(null);
    setResetDialogOpen(true);
  };

  const handleConfirmResetPassword = async () => {
    if (!resetEmail || !resetPassword) return;
    if (resetPassword.length < 6) {
      setResetError('Password minimal 6 karakter');
      return;
    }
    setResetLoading(true);
    setResetError(null);

    try {
      const res = await fetch(`/api/users/${encodeURIComponent(resetEmail)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetPassword }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mereset password');

      addToast('success', 'Password pengguna berhasil diubah');
      setResetDialogOpen(false);
      setResetEmail('');
      setResetPassword('');
    } catch (error) {
      setResetError(error instanceof Error ? error.message : 'Gagal mereset password');
      addToast('error', error instanceof Error ? error.message : 'Gagal mereset password');
    } finally {
      setResetLoading(false);
    }
  };

  // Handle reset all operational data (danger zone)
  const handleResetAllData = async () => {
    setResetDataLoading(true);
    setResetDataError(null);
    try {
      const res = await fetch('/api/admin/reset-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: resetConfirmText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal me-reset data operasional');
      addToast(
        'success',
        `Data operasional dihapus (Ledger ${data.deleted.ledger} baris, Picking List ${data.deleted.pickingList}, Opname ${data.deleted.stockOpname}). Mulai dari awal.`
      );
      setResetDataOpen(false);
      setResetConfirmText('');
    } catch (error) {
      setResetDataError(
        error instanceof Error ? error.message : 'Gagal me-reset data operasional'
      );
      addToast(
        'error',
        error instanceof Error ? error.message : 'Gagal me-reset data operasional'
      );
    } finally {
      setResetDataLoading(false);
    }
  };

  // Role badge component
  const getRoleBadge = (role: string) => {
    const badges = {
      'super-admin': 'bg-purple-100 text-purple-800 border-purple-200',
      'manager': 'bg-blue-100 text-blue-800 border-blue-200',
      'operator': 'bg-green-100 text-green-800 border-green-200',
      'purchasing': 'bg-orange-100 text-orange-800 border-orange-200',
      'admin-warehouse': 'bg-teal-100 text-teal-800 border-teal-200',
      'picker': 'bg-cyan-100 text-cyan-800 border-cyan-200',
      'outlet': 'bg-pink-100 text-pink-800 border-pink-200',
      'admin-logistic': 'bg-indigo-100 text-indigo-800 border-indigo-200',
      'leader-stockkeeper': 'bg-lime-100 text-lime-800 border-lime-200',
      'leader-inbound': 'bg-sky-100 text-sky-800 border-sky-200',
      inbound: 'bg-blue-100 text-blue-800 border-blue-200',
      'telesales-admin': 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200',
      'packing-checker': 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };
    const labels = {
      ...ROLE_LABELS_ID,
    };
    return (
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${badges[role as keyof typeof badges] || badges.operator}`}>
        {labels[role as keyof typeof labels] || role}
      </span>
    );
  };

  // Don't render anything until session is loaded
  if (status === 'loading') {
    return (
      <div className="p-6 max-w-[1600px] mx-auto">
        <div className="flex justify-center items-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  // Redirect non-super-admins (handled in useEffect, but fallback)
  if (!session?.user?.email || session.user.role !== 'super-admin') {
    return null;
  }

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto">
      {/* Toasts */}
      <div className="fixed top-6 right-6 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 p-4 rounded-lg shadow-lg border min-w-[350px] max-w-md ${
              t.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-destructive/10 border-destructive/20 text-destructive'
            }`}
          >
            {t.type === 'success' ? (
              <Shield className="h-5 w-5 flex-shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <X className="h-5 w-5 flex-shrink-0 mt-0.5 text-destructive" />
            )}
            <div className="flex-1">
              <p className="text-sm font-medium">{t.message}</p>
            </div>
            <button onClick={() => removeToast(t.id)} className="ml-2 opacity-50 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Users className="h-6 w-6" /> Manajemen Pengguna
          </h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button type="button" variant="outline" onClick={handleDownloadUserTemplate} className="gap-2">
            <Download className="h-4 w-4" /> Download Template
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setImportDialogOpen(true);
              setImportFile(null);
              setImportResult(null);
              setImportError(null);
            }}
            className="gap-2"
          >
            <Upload className="h-4 w-4" /> Upload Excel
          </Button>
        <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <UserPlus className="mr-2 h-4 w-4" />
              Tambah Pengguna
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Tambah Pengguna Baru</DialogTitle>
              <DialogDescription>
                Isi data pengguna baru. Password minimal 6 karakter. Role menentukan hak akses di sistem.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddUser} className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="new-email">Email <span className="text-destructive">*</span></Label>
                <Input
                  id="new-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="nama@domain.com"
                  required
                  disabled={addLoading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-name">Nama Lengkap <span className="text-destructive">*</span></Label>
                <Input
                  id="new-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nama lengkap pengguna"
                  required
                  disabled={addLoading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password">Password <span className="text-destructive">*</span></Label>
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  required
                  minLength={6}
                  disabled={addLoading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-role">Role <span className="text-destructive">*</span></Label>
                <Select value={newRole} onValueChange={(val) => setNewRole(val as AppRole)} disabled={addLoading}>
                  <SelectTrigger id="new-role">
                    <SelectValue placeholder="Pilih role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="operator">Stockkeeper - Akses operasional (Inbound, Outbound, Opname)</SelectItem>
                    <SelectItem value="packing-checker">Packing &amp; Checker - Akses sama persis seperti Stockkeeper</SelectItem>
                    <SelectItem value="admin-logistic">Admin Logistic - Inbound, Staging, Opname, Outbound, Picking, Request Order, Inventory</SelectItem>
                    <SelectItem value="leader-stockkeeper">Leader Stockkeeper - Inbound, Staging, Opname, Outbound, Picking, Request Order, Inventory</SelectItem>
                    <SelectItem value="leader-inbound">Leader Inbound - Inbound, Staging, Opname, Outbound, Picking, Request Order, Inventory</SelectItem>
                    <SelectItem value="inbound">Inbound - Akses sama persis seperti Leader Inbound</SelectItem>
                    <SelectItem value="telesales-admin">Telesales Admin - Inbound, Staging, Opname, Outbound, Picking, Request Order, Inventory</SelectItem>
                    <SelectItem value="admin-warehouse">Admin Warehouse - Operasional gudang (Inbound, Staging, Inventory, Outbound, Opname, Label)</SelectItem>
                    <SelectItem value="purchasing">Purchasing - Hanya modul Purchasing (PO, vendor, laporan pembelian)</SelectItem>
                    <SelectItem value="picker">Picker - Menyiapkan barang picking & generate packing list</SelectItem>
                    <SelectItem value="outlet">Outlet - Hanya Order Outlet sesuai outletnya</SelectItem>
                    <SelectItem value="manager">Manager - Akses manajemen + laporan</SelectItem>
                    <SelectItem value="super-admin">Super Admin - Akses penuh termasuk manajemen pengguna</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {newRole === 'outlet' && (
                <div className="space-y-2">
                  <Label htmlFor="new-outlet">Outlet (untuk akun Outlet) <span className="text-destructive">*</span></Label>
                  <Select value={newOutletId} onValueChange={setNewOutletId} disabled={addLoading}>
                    <SelectTrigger id="new-outlet">
                      <SelectValue placeholder="Pilih outlet akun ini" />
                    </SelectTrigger>
                    <SelectContent>
                      {outletSelectOptions.map((o) => (
                          <SelectItem key={o.id} value={o.id}>
                            {o.entitas} - {o.namaOutlet}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {addError && (
                <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                  {addError}
                </div>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setAddDialogOpen(false)} disabled={addLoading}>
                  Batal
                </Button>
                <Button type="submit" disabled={addLoading}>
                  {addLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  {addLoading ? 'Menyimpan...' : 'Simpan Pengguna'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {/* Bulk Import Users Dialog */}
      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-primary" /> Upload Massal Pengguna
            </DialogTitle>
            <DialogDescription>
              Unggah file Excel sesuai template untuk membuat banyak akun sekaligus.
              Kolom: <span className="font-mono">Email | Nama | Password | Role | Outlet | Entitas</span>.
              Role boleh diisi nama (mis. Admin Logistic) atau key-nya.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="users-import-file">File Excel (.xlsx / .xls)</Label>
              <Input
                id="users-import-file"
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => {
                  setImportFile(e.target.files?.[0] ?? null);
                  setImportResult(null);
                  setImportError(null);
                }}
                disabled={importLoading}
              />
              <p className="text-xs text-muted-foreground">
                Sheet pertama dibaca sebagai data. Sheet “Daftar Role” & “Contoh Pengisian”
                hanya panduan. Untuk role Outlet, kolom Outlet + Entitas wajib diisi.
              </p>
            </div>
            {importError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                {importError}
              </div>
            )}
            {importResult && (
              <div className="space-y-2">
                <div
                  className={`p-3 border text-sm rounded-lg ${
                    importResult.failed.length === 0
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  Import selesai: <b>{importResult.created}</b> dari {importResult.total} pengguna berhasil dibuat
                  {importResult.failed.length > 0 && `, ${importResult.failed.length} gagal`}.
                </div>
                {importResult.failed.length > 0 && (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-destructive/20 p-2 text-xs text-destructive space-y-1">
                    {importResult.failed.map((f, i) => (
                      <p key={`${f.row}-${f.email}-${i}`}>
                        Baris {f.row} ({f.email || '-'}): {f.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportDialogOpen(false)}
              disabled={importLoading}
            >
              Tutup
            </Button>
            <Button
              type="button"
              onClick={handleImportUsers}
              disabled={!importFile || importLoading}
              className="gap-2"
            >
              {importLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {importLoading ? 'Mengimpor...' : 'Upload & Buat Pengguna'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Hapus Pengguna</DialogTitle>
            <DialogDescription>
              Apakah Anda yakin ingin menghapus pengguna{' '}
              <span className="font-mono">{deleteEmail}</span>? Tindakan ini tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg mb-4">
              {deleteError}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={deleteLoading}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeleteUser}
              disabled={deleteLoading}
            >
              {deleteLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {deleteLoading ? 'Menghapus...' : 'Hapus Pengguna'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset password dialog */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>
              Masukkan password baru untuk pengguna{' '}
              <span className="font-mono">{resetEmail}</span>. Minimal 6 karakter.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label htmlFor="reset-password">Password Baru <span className="text-destructive">*</span></Label>
              <Input
                id="reset-password"
                type="password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                required
                minLength={6}
                disabled={resetLoading}
              />
            </div>
            {resetError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                {resetError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetDialogOpen(false)}
              disabled={resetLoading}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleConfirmResetPassword}
              disabled={resetLoading}
            >
              {resetLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              {resetLoading ? 'Menyimpan...' : 'Simpan Password'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* User List Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            Daftar Pengguna ({users.length})
            <span className="text-sm font-normal text-muted-foreground">Klik role untuk mengubah</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : users.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>Belum ada pengguna. Klik "Tambah Pengguna" untuk memulai.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Nama</TableHead>
                    <TableHead className="w-48">Role</TableHead>
                    <TableHead className="w-48">Dibuat Pada</TableHead>
                    <TableHead className="w-48">Dibuat Oleh</TableHead>
                    <TableHead className="w-64">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => {
                    const protectedAdmin = isPrimarySuperAdmin(user.email);
                    return (
                    <TableRow key={user.email} className="hover:bg-muted/50">
                      <TableCell className="font-mono text-sm">{user.email}</TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          {user.avatarUrl ? (
                            <img src={user.avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover flex-shrink-0" />
                          ) : null}
                          <span>{user.name}</span>
                        </span>
                      </TableCell>
                      <TableCell>
                        <Select
                          value={user.role}
                          onValueChange={(newRole) => handleEditRole(user.email, newRole as AppRole)}
                          disabled={protectedAdmin || (editLoading && editEmail === user.email)}
                        >
                          <SelectTrigger className="w-[180px]" title={protectedAdmin ? 'Super Admin utama dilindungi — role tidak dapat diubah' : undefined}>
                            <SelectValue placeholder={user.role} />
                            <ChevronDown className="h-4 w-4 opacity-50" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="operator">Stockkeeper</SelectItem>
                            <SelectItem value="packing-checker">Packing &amp; Checker</SelectItem>
                            <SelectItem value="admin-logistic">Admin Logistic</SelectItem>
                            <SelectItem value="leader-stockkeeper">Leader Stockkeeper</SelectItem>
                            <SelectItem value="leader-inbound">Leader Inbound</SelectItem>
                            <SelectItem value="inbound">Inbound</SelectItem>
                            <SelectItem value="telesales-admin">Telesales Admin</SelectItem>
                            <SelectItem value="admin-warehouse">Admin Warehouse</SelectItem>
                            <SelectItem value="picker">Picker</SelectItem>
                            <SelectItem value="outlet">Outlet</SelectItem>
                            <SelectItem value="purchasing">Purchasing</SelectItem>
                            <SelectItem value="manager">Manager</SelectItem>
                            <SelectItem value="super-admin">Super Admin</SelectItem>
                          </SelectContent>
                        </Select>
                        {protectedAdmin && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-semibold text-purple-700">
                            <Shield className="h-3 w-3" /> Super Admin utama (dilindungi)
                          </span>
                        )}
                        {editLoading && editEmail === user.email && (
                          <Loader2 className="absolute h-4 w-4 animate-spin text-primary ml-2" />
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {user.createdAt ? format(new Date(user.createdAt), 'dd MMM yyyy HH:mm', { locale: id }) : '-'}
                      </TableCell>
                      <TableCell className="text-sm">{user.createdBy || '-'}</TableCell>
                      <TableCell className="w-64">
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleResetPassword(user.email)}
                            disabled={resetLoading && resetEmail === user.email}
                            title="Reset Password"
                          >
                            {resetLoading && resetEmail === user.email ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Key className="h-3 w-3" />
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleDeleteUser(user.email)}
                            disabled={protectedAdmin || (deleteLoading && deleteEmail === user.email)}
                            title={protectedAdmin ? 'Super Admin utama tidak dapat dihapus' : 'Hapus Pengguna'}
                          >
                            {deleteLoading && deleteEmail === user.email ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 className="h-3 w-3" />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Role Guide */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5" /> Panduan Role & Hak Akses
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg border border-purple-200 bg-purple-50">
              <h4 className="font-semibold text-purple-800 flex items-center gap-2">
                <Shield className="h-4 w-4" /> Super Admin
              </h4>
              <ul className="text-sm text-purple-700 mt-2 space-y-1">
                <li>• Akses penuh ke semua fitur</li>
                <li>• Manajemen pengguna (tambah, hapus, ubah role)</li>
                <li>• Konfigurasi sistem</li>
                <li>• Semua hak Manager & Stockkeeper</li>
              </ul>
            </div>
            <div className="p-4 rounded-lg border border-blue-200 bg-blue-50">
              <h4 className="font-semibold text-blue-800 flex items-center gap-2">
                <Users className="h-4 w-4" /> Manager
              </h4>
              <ul className="text-sm text-blue-700 mt-2 space-y-1">
                <li>• Dashboard & laporan stok</li>
                <li>• Stock Opname (verifikasi)</li>
                <li>• Inbound & Outbound</li>
                <li>• Label rak & QR generator</li>
                <li>• Semua hak Stockkeeper</li>
              </ul>
            </div>
            <div className="p-4 rounded-lg border border-green-200 bg-green-50">
              <h4 className="font-semibold text-green-800 flex items-center gap-2">
                <UserPlus className="h-4 w-4" /> Stockkeeper
              </h4>
              <ul className="text-sm text-green-700 mt-2 space-y-1">
                <li>• Inbound scan (mobile)</li>
                <li>• Outbound & Picking List</li>
                <li>• Stock Opname (input count)</li>
                <li>• Print label rak</li>
              </ul>
            </div>
            <div className="p-4 rounded-lg border border-indigo-200 bg-indigo-50 md:col-span-2">
              <h4 className="font-semibold text-indigo-800 flex items-center gap-2">
                <Shield className="h-4 w-4" /> Role Gudang Tambahan
              </h4>
              <ul className="text-sm text-indigo-700 mt-2 space-y-1">
                <li>• <b>Admin Logistic, Leader Stockkeeper, Leader Inbound, Inbound, Telesales Admin</b> — Inbound, Staging Inbound, Stock Opname, Outbound, Picking List Generator, Picking, Request Order, Inventory</li>
                <li>• <b>Packing &amp; Checker</b> — akses sama persis seperti Stockkeeper</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Danger Zone: Reset Operational Data */}
      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" /> Zona Berbahaya — Reset Data Operasional
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Hapus <span className="font-medium text-foreground">semua Ledger (Inbound &amp; Outbound)</span>,{' '}
            <span className="font-medium text-foreground">Picking List</span> beserta itemnya, dan{' '}
            <span className="font-medium text-foreground">Stock Opname</span> — sehingga Inventory
            kembali nol dan operasional dapat dimulai dari awal. Data master{' '}
            <span className="font-medium text-foreground">tetap dipertahankan</span>: Katalog SKU,
            Rak &amp; batas qty-nya, serta akun Pengguna. Tindakan ini{' '}
            <span className="font-semibold text-destructive">tidak dapat dibatalkan</span>.
          </p>
          <Button
            variant="destructive"
            onClick={() => {
              setResetDataOpen(true);
              setResetConfirmText('');
              setResetDataError(null);
            }}
          >
            <Trash2 className="mr-2 h-4 w-4" /> Reset Semua Data Operasional
          </Button>
        </CardContent>
      </Card>

      {/* Reset confirmation dialog */}
      <Dialog open={resetDataOpen} onOpenChange={setResetDataOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" /> Reset Semua Data?
            </DialogTitle>
            <DialogDescription>
              Semua transaksi Inbound, Outbound (Picking List), dan Stock Opname
              akan dihapus permanen. Untuk melanjutkan, ketik frasa konfirmasi{' '}
              <span className="font-mono font-bold">RESET_SEMUA</span> di bawah ini.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label htmlFor="reset-confirm-text">Frasa Konfirmasi</Label>
              <Input
                id="reset-confirm-text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="RESET_SEMUA"
                disabled={resetDataLoading}
                autoComplete="off"
              />
            </div>
            {resetDataError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                {resetDataError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetDataOpen(false)}
              disabled={resetDataLoading}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleResetAllData}
              disabled={resetConfirmText !== 'RESET_SEMUA' || resetDataLoading}
            >
              {resetDataLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {resetDataLoading ? 'Menghapus...' : 'Ya, Reset Sekarang'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}