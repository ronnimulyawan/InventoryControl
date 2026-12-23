'use client';

import { Suspense, useEffect, useState } from 'react';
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

  // Halaman login di aplikasi tidak boleh bisa digeser naik/turun.
  useEffect(() => {
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      // With redirect: true, signIn will navigate away on success,
      // or redirect to login with error parameter on failure.
      await signIn('credentials', {
        email,
        password,
        redirect: true,
        callbackUrl,
      });
    } catch {
      setLoading(false);
    }
  };

  return (
    <Card
      className={`login-card-enter relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-purple-200/15 bg-[#160a2b]/55 text-white shadow-[0_24px_80px_-24px_rgba(139,92,246,0.65)] ring-1 ring-inset ring-white/[0.04] backdrop-blur-2xl transition-all duration-300 ease-out ${
        loading
          ? 'translate-y-1 scale-[0.97] opacity-80'
          : 'translate-y-0 scale-100 opacity-100'
      }`}
    >
      <CardHeader className="space-y-1.5 pb-4 text-center">
        <div className="relative mb-2 flex justify-center">
          <span
            aria-hidden="true"
            className="login-logo-glow pointer-events-none absolute h-16 w-16 rounded-2xl bg-purple-500/60 blur-xl"
          />
          <img
            src="/logo-ayodong.png"
            alt="AYODONG"
            className="relative h-14 w-14 rounded-2xl shadow-[0_8px_24px_-8px_rgba(168,85,247,0.8)] ring-1 ring-purple-300/25 drop-shadow-[0_0_16px_rgba(168,85,247,0.85)]"
          />
        </div>
        <CardTitle className="text-2xl font-bold tracking-tight text-white">AYODONG</CardTitle>
        <CardDescription className="login-tagline-enter text-sm text-purple-200/60">
          Warehouse Management System
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && (
          <div className="login-error-shake mb-3 flex items-center gap-2 rounded-md border border-red-400/25 bg-red-500/10 p-2.5 text-sm text-red-200">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-purple-100/80">
              Email Gudang
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-3 h-4 w-4 text-purple-200/50" />
              <Input
                id="email"
                type="email"
                placeholder="nama@inventory.id"
                className="border-white/10 bg-white/[0.04] pl-9 text-white placeholder:text-purple-200/30 focus-visible:border-purple-400/50 focus-visible:ring-purple-400/60"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-purple-100/80">
              Kata Sandi
            </Label>
            <div className="relative">
              <Lock className="absolute left-3 top-3 h-4 w-4 text-purple-200/50" />
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                className="border-white/10 bg-white/[0.04] pl-9 text-white placeholder:text-purple-200/30 focus-visible:border-purple-400/50 focus-visible:ring-purple-400/60"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
              />
            </div>
          </div>

          <Button
            type="submit"
            className="mt-2 w-full rounded-xl border border-violet-300/20 bg-gradient-to-r from-violet-600 via-purple-600 to-fuchsia-700 py-5 font-semibold text-white shadow-[0_10px_30px_-8px_rgba(168,85,247,0.8)] transition-all duration-200 hover:from-violet-500 hover:via-purple-500 hover:to-fuchsia-600 active:scale-[0.96] active:shadow-[0_4px_14px_-6px_rgba(168,85,247,0.8)] disabled:cursor-wait disabled:opacity-75"
            disabled={loading}
          >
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

        <div className="login-tagline-enter mt-4 text-center text-[11px] leading-relaxed text-purple-200/45">
          Akses terbatas, info pemilik APK di{' '}
          <span className="font-mono text-purple-200/70">ronnimulyawan.rm@gmail.com</span>
        </div>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div
      className="fixed inset-0 z-0 flex touch-none items-center justify-center overflow-hidden p-4"
      style={{
        background:
          'radial-gradient(60rem 40rem at 15% -10%, rgba(139, 92, 246, 0.22), transparent 55%), radial-gradient(52rem 36rem at 90% 110%, rgba(192, 38, 211, 0.16), transparent 55%), linear-gradient(145deg, #06030d 0%, #120726 42%, #1d0a33 72%, #07030f 100%)',
        overscrollBehavior: 'none',
      }}
    >
      <div className="login-glow-a pointer-events-none absolute -left-28 -top-28 h-[22rem] w-[22rem] rounded-full bg-purple-600/25 blur-3xl" />
      <div className="login-glow-b pointer-events-none absolute -bottom-32 -right-24 h-[26rem] w-[26rem] rounded-full bg-fuchsia-600/20 blur-3xl" />
      <div className="pointer-events-none absolute left-1/3 top-1/2 h-64 w-64 rounded-full bg-violet-500/10 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,rgba(0,0,0,0.35)_100%)]" />
      <Suspense fallback={<Loader2 className="h-8 w-8 animate-spin text-purple-300" />}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
