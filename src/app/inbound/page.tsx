'use client';

import { Suspense } from 'react';
import { useSession } from 'next-auth/react';
import InboundForm from './InboundForm';
import InboundHistory from './InboundHistory';
import { useNativeApp } from '@/hooks/useNativeApp';

function InboundPageContent() {
  const { data: session } = useSession();
  const isNativeApp = useNativeApp();
  const role = (session?.user as { role?: string } | undefined)?.role;

  // Di aplikasi Android, selain Super Admin hanya menampilkan form
  // penerimaan barang (tanpa riwayat transaksi barang masuk).
  const hideHistory = isNativeApp && role !== 'super-admin';

  return (
    <>
      <InboundForm />
      {!hideHistory && <InboundHistory />}
    </>
  );
}

export default function InboundPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background px-4 py-6">
          <div className="container mx-auto">
            <p className="text-muted-foreground">Memuat form inbound…</p>
          </div>
        </div>
      }
    >
      <InboundPageContent />
    </Suspense>
  );
}
