import { Metadata } from 'next';
import { Suspense } from 'react';
import RequestOrderClient from './RequestOrderClient';

export const metadata: Metadata = {
  title: 'Request Order | Inventory Control',
};

export default function RequestOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <p className="text-muted-foreground">Memuat Request Order…</p>
        </div>
      }
    >
      <RequestOrderClient />
    </Suspense>
  );
}
