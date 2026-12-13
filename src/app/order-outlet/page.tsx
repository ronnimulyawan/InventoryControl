import { Metadata } from 'next';
import { Suspense } from 'react';
import OrderOutletClient from './OrderOutletClient';

export const metadata: Metadata = {
  title: 'Order Outlet | Inventory Control',
};

export default function OrderOutletPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <p className="text-muted-foreground">Memuat Order Outlet…</p>
        </div>
      }
    >
      <OrderOutletClient />
    </Suspense>
  );
}
