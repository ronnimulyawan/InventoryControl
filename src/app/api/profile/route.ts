import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getUsers, updateOwnProfile } from '@/lib/user-service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/profile — profil pengguna yang sedang login (Nama, Jabatan/role,
 * NIP, foto). Foto disimpan sebagai data URL terkompresi di kolom
 * avatar_url sehingga dapat dilihat semua pengguna terautentikasi.
 */
export async function GET() {
  try {
    const session = await auth();
    const email = (session?.user as any)?.email as string | undefined;
    if (!email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const users = await getUsers();
    const me = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (!me) {
      return NextResponse.json({ error: 'Pengguna tidak ditemukan' }, { status: 404 });
    }
    return NextResponse.json({
      email: me.email,
      name: me.name,
      role: me.role,
      nip: me.nip || '',
      avatarUrl: me.avatarUrl || '',
    });
  } catch (error) {
    console.error('Profile GET error:', error);
    return NextResponse.json({ error: 'Gagal memuat profil' }, { status: 500 });
  }
}

/**
 * PUT /api/profile — perbarui profil sendiri { name?, nip?, avatarUrl? }.
 * avatarUrl berupa data URL gambar (JPEG hasil kompresi klien, maks ±350 KB).
 */
export async function PUT(request: Request) {
  try {
    const session = await auth();
    const email = (session?.user as any)?.email as string | undefined;
    if (!email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : undefined;
    const nip = typeof body?.nip === 'string' ? body.nip.trim() : undefined;
    const avatarUrl = typeof body?.avatarUrl === 'string' ? body.avatarUrl : undefined;

    if (name !== undefined && (name.length === 0 || name.length > 100)) {
      return NextResponse.json({ error: 'Nama harus 1–100 karakter' }, { status: 400 });
    }
    if (nip !== undefined && nip.length > 50) {
      return NextResponse.json({ error: 'NIP maksimal 50 karakter' }, { status: 400 });
    }
    if (avatarUrl !== undefined) {
      if (avatarUrl.length > 500_000) {
        return NextResponse.json({ error: 'Ukuran foto terlalu besar (maks ±350 KB)' }, { status: 413 });
      }
      if (avatarUrl !== '' && !/^data:image\/(jpeg|png|webp);base64,/.test(avatarUrl)) {
        return NextResponse.json({ error: 'Format foto tidak valid' }, { status: 400 });
      }
    }
    if (name === undefined && nip === undefined && avatarUrl === undefined) {
      return NextResponse.json({ error: 'Tidak ada perubahan' }, { status: 400 });
    }

    const result = await updateOwnProfile(email, { name, nip, avatarUrl });
    if (!result.success) {
      return NextResponse.json(
        { error: result.message || 'Gagal menyimpan profil' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Profile PUT error:', error);
    return NextResponse.json({ error: 'Gagal menyimpan profil' }, { status: 500 });
  }
}
