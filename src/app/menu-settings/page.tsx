import { Metadata } from 'next';
import { Suspense } from 'react';
import MenuSettingsClient from './MenuSettingsClient';

export const metadata: Metadata = {
  title: 'Pengaturan Menu | Inventory Control',
};

export default function MenuSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <p className="text-muted-foreground">Memuat Pengaturan Menu…</p>
        </div>
      }
    >
      <MenuSettingsClient />
    </Suspense>
  );
}
