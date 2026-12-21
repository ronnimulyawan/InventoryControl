import { Metadata } from 'next';
import { Suspense } from 'react';
import PackingListClient from '@/app/packing-list/PackingListClient';

export const metadata: Metadata = {
  title: 'Packing List | AYODONG',
};

export default function OutboundPackingPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <p className="text-muted-foreground">Memuat Packing List…</p>
        </div>
      }
    >
      <PackingListClient />
    </Suspense>
  );
}
