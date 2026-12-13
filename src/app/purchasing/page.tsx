import { Metadata } from 'next';
import { Suspense } from 'react';
import PurchasingClient from './PurchasingClient';

export const metadata: Metadata = {
  title: 'Purchasing | Inventory Control',
  description: 'Request PO, daftar PO, actual order, dan report pembelian vendor.',
};

export default function PurchasingPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <p className="text-muted-foreground">Memuat Purchasing…</p>
        </div>
      }
    >
      <PurchasingClient />
    </Suspense>
  );
}
