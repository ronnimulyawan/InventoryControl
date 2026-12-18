'use client';

import { Suspense, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Lock, Mail, AlertCircle, Loader2 } from 'lucide-react';

const ERROR_MESSAGES: Record<string, string> = {
  Configuration:
    'Konfigurasi server tidak lengkap. Hubungi Super Admin (NEXTAUTH_SECRET belum diatur).',
  CredentialsSignin: 'Email atau kata sandi salah.',
  AccessDenied: 'Akun ini tidak memiliki akses. Hubungi Super Admin.',
  Verification: 'Tautan verifikasi tidak valid atau sudah kedaluwarsa.',
  Default: 'Terjadi kesalahan sistem saat login.',
};

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get('callbackUrl') || '/';
  const urlError = searchParams.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(
    urlError ? ERROR_MESSAGES[urlError] || ERROR_MESSAGES.Default : null
  );
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    // With redirect: true, signIn will navigate away on success,
    // or redirect to login with error parameter on failure
    await signIn('credentials', {
      email,
      password,
      redirect: true,
      callbackUrl,
    });
    // This code is never reached due to redirect
    setLoading(false);
  };

  return (
    <Card className="relative z-10 w-full max-w-md border-white/20 bg-white/10 text-white shadow-2xl backdrop-blur-xl">
      <CardHeader className="space-y-2 text-center pb-6">
        <div className="flex justify-center mb-2">
          <img
            src="/logo-ayodong.png"
            alt="AYODONG"
            className="h-16 w-16 rounded-2xl shadow-lg"
          />
        </div>
        <CardTitle className="text-2xl font-bold tracking-tight text-white">AYODONG</CardTitle>
        <CardDescription className="text-sm text-slate-300">
          Masuk ke sistem kontrol stok dan inbound gudang
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && (
          <div className="mb-4 p-3 rounded-md bg-red-500/15 border border-red-400/30 flex items-center gap-2 text-sm text-red-200">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email" className="text-slate-200">Email Gudang</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-3 h-4 w-4 text-slate-300" />
              <Input
                id="email"
                type="email"
                placeholder="nama@inventory.id"
                className="pl-9 bg-white/10 border-white/25 text-white placeholder:text-slate-400 focus-visible:ring-lime-300"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="password" className="text-slate-200">Kata Sandi</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-300" />
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                className="pl-9 bg-white/10 border-white/25 text-white placeholder:text-slate-400 focus-visible:ring-lime-300"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </div>

          <Button type="submit" className="w-full font-semibold mt-2 bg-[#C6E300] text-black shadow-lg shadow-lime-500/25 hover:bg-[#d8f026]" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Memverifikasi...
              </>
            ) : (
              'Masuk'
            )}
          </Button>
        </form>

        <div className="mt-6 text-center text-xs text-slate-400">
          Akses terbatas. Hubungi Super Admin (<span className="font-mono">roni@vittoria.id</span> / <span className="font-mono">r.mulyawan09@gmail.com</span>) jika memerlukan izin akses.
        </div>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden p-4"
      style={{
        background: 'linear-gradient(135deg, #2b1055 0%, #3b1470 45%, #1d0b38 100%)',
      }}
    >
      <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-fuchsia-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-20 h-[28rem] w-[28rem] rounded-full bg-indigo-500/25 blur-3xl" />
      <div className="pointer-events-none absolute right-1/4 top-1/4 h-56 w-56 rounded-full bg-lime-400/10 blur-3xl" />
      <Suspense fallback={<Loader2 className="h-8 w-8 animate-spin text-lime-300" />}>
        <LoginForm />
      </Suspense>
    </div>
  );
}