import { Metadata } from 'next';
import { Suspense } from 'react';
import PickingClient from './PickingClient';

export const metadata: Metadata = {
  title: 'Picking | AYODONG',
};

export default function PickingPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <p className="text-muted-foreground">Memuat Picking…</p>
        </div>
      }
    >
      <PickingClient />
    </Suspense>
  );
}
