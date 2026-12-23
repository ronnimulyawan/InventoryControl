'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  FileText,
  ClipboardList,
  PackagePlus,
  History,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface OutboundTab {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: string[];
  exact?: boolean;
}

const TABS: OutboundTab[] = [
  {
    href: '/outbound',
    label: 'Picking List Generator',
    icon: FileText,
    roles: ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'],
    exact: true,
  },
  {
    href: '/outbound/picking',
    label: 'Picking',
    icon: ClipboardList,
    roles: ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'],
  },
  {
    href: '/outbound/request-order',
    label: 'Request Order',
    icon: PackagePlus,
    roles: ['super-admin', 'manager', 'admin-warehouse', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'],
  },
  {
    href: '/outbound/log',
    label: 'Log Outbound Activity',
    icon: History,
    roles: ['super-admin', 'manager', 'operator', 'packing-checker', 'admin-warehouse', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'],
  },
];

export default function OutboundTabs() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const role = (session?.user as any)?.role as string | undefined;

  const tabs = TABS.filter((t) => !role || t.roles.includes(role));
  if (tabs.length === 0) return null;

  return (
    <div className="print:hidden border-b border-border bg-background/95 backdrop-blur-sm sticky top-0 z-30">
      <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-2.5">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Outbound
          </span>
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
          {tabs.map((tab) => {
            const active = tab.exact
              ? pathname === tab.href
              : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-muted/40 text-muted-foreground border-border hover:bg-accent hover:text-foreground'
                )}
              >
                <tab.icon className="h-3.5 w-3.5" />
                {tab.label}
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
