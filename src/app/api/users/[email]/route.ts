import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { updateUserRole, deleteUser, updateUserPassword } from '@/lib/user-service';
import { isAppRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/users/[email]
 * Update a user's role OR reset their password (Super Admin only).
 *
 * Body for role change:  { role: 'super-admin' | 'manager' | 'operator' }
 * Body for password reset: { password: string }   (minimal 6 karakter)
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ email: string }> }
) {
  try {
    const session = await auth();

    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Only Super Admin can manage users
    if (session.user.role !== 'super-admin') {
      return NextResponse.json({ error: 'Forbidden: Super Admin only' }, { status: 403 });
    }

    const { email } = await params;
    const body = await request.json();
    const { role, password } = body;

    // Password reset
    if (password !== undefined) {
      if (!password || password.length < 6) {
        return NextResponse.json(
          { error: 'Password minimal 6 karakter' },
          { status: 400 }
        );
      }

      const result = await updateUserPassword(email, password);

      if (!result.success) {
        return NextResponse.json({ error: result.message }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        message: 'Password pengguna berhasil diubah',
      });
    }

    // Role change
    if (!role) {
      return NextResponse.json(
        { error: 'Role atau password wajib diisi' },
        { status: 400 }
      );
    }

    if (!isAppRole(role)) {
      return NextResponse.json(
        { error: 'Role tidak valid. Pilih: super-admin, manager, operator, purchasing, atau admin-warehouse' },
        { status: 400 }
      );
    }

    const result = await updateUserRole(email, role);

    if (!result.success) {
      return NextResponse.json({ error: result.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, message: 'Role pengguna berhasil diperbarui' });
  } catch (error) {
    console.error('Error updating user:', error);
    return NextResponse.json(
      { error: 'Gagal memperbarui pengguna', detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/users/[email]
 * Delete a user (cannot delete the primary Super Admin).
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ email: string }> }
) {
  try {
    const session = await auth();

    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Only Super Admin can delete users
    if (session.user.role !== 'super-admin') {
      return NextResponse.json({ error: 'Forbidden: Super Admin only' }, { status: 403 });
    }

    const { email } = await params;

    const result = await deleteUser(email);

    if (!result.success) {
      return NextResponse.json({ error: result.message }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: 'Pengguna berhasil dihapus',
    });
  } catch (error) {
    console.error('Error deleting user:', error);
    return NextResponse.json(
      { error: 'Gagal menghapus pengguna', detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
