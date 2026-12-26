import { Metadata } from 'next';
import { Suspense } from 'react';
import QtyStockActualClient from './QtyStockActualClient';

export const metadata: Metadata = {
  title: 'Qty Stock Actual | AYODONG',
  description: 'Perbandingan Qty Accurate dan SOH hasil Stock Opname per item.',
};

export default function QtyStockActualPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <p className="text-muted-foreground">Memuat Qty Stock Actual…</p>
        </div>
      }
    >
      <QtyStockActualClient />
    </Suspense>
  );
}
