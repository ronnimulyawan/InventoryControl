import { Metadata } from 'next';
import { Suspense } from 'react';
import { SmartWorkbench } from '@/components/workbench/SmartWorkbench';

export const metadata: Metadata = {
  title: 'Workbench | Inventory Control',
  description: 'Dashboard personalisasi untuk tugas dan insight inventory Anda.',
};

export default function WorkbenchPage() {
  return (
    <div className="flex flex-col flex-1 p-4 md:p-6 lg:p-8">
      <Suspense fallback={<div className="py-16 text-center text-muted-foreground">Memuat dashboard…</div>}>
        <SmartWorkbench />
      </Suspense>
    </div>
  );
}
