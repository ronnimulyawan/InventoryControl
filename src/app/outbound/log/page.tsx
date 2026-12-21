import { Metadata } from 'next';
import { Suspense } from 'react';
import OutboundLogClient, { OutboundLogFallback } from '../_components/OutboundLogClient';

export const metadata: Metadata = {
  title: 'Log Outbound Activity | AYODONG',
};

export default function OutboundLogPage() {
  return (
    <Suspense fallback={<OutboundLogFallback />}>
      <OutboundLogClient />
    </Suspense>
  );
}
