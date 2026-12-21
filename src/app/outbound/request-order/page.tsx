import { Metadata } from 'next';
import { Suspense } from 'react';
import RequestOrderClient from '@/app/request-order/RequestOrderClient';

export const metadata: Metadata = {
  title: 'Request Order | AYODONG',
};

export default function OutboundRequestOrderPage() {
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
