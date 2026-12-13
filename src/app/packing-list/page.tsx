import { Metadata } from 'next';
import { Suspense } from 'react';
import PackingListClient from './PackingListClient';

export const metadata: Metadata = {
  title: 'Packing List | Inventory Control',
};

export default function PackingListPage() {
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
