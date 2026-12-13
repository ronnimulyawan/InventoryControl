'use client';

import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Entity, ENTITY_COLORS, ENTITY_OPTIONS } from '@/lib/constants';

export function useEntity(): {
  entity: Entity;
  setEntity: (e: Entity) => void;
  badge: { bg: string; text: string; border: string; badge: string };
  options: typeof ENTITY_OPTIONS;
} {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [entity, setEntityState] = useState<Entity>('BBB');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
    const ent = searchParams.get('ent')?.toUpperCase();
    if (ent === 'BBB' || ent === 'BBT' || ent === 'ALL') {
      setEntityState(ent);
    } else {
      // Default dari localStorage atau BBB. WebView aplikasi bisa menolak
      // akses storage — jangan sampai itu membatalkan perubahan entitas.
      let saved: string | null = null;
      try {
        saved = localStorage.getItem('selectedEntity');
      } catch {
        saved = null;
      }
      setEntityState(saved === 'BBT' || saved === 'ALL' ? saved : 'BBB');
    }
  }, [searchParams]);

  const setEntity = (newEntity: Entity) => {
    setEntityState(newEntity);
    try {
      localStorage.setItem('selectedEntity', newEntity);
    } catch {
      // Storage tidak tersedia (mis. WebView) — URL tetap diperbarui di bawah.
    }
    const params = new URLSearchParams(searchParams.toString());
    if (newEntity === 'ALL') {
      params.delete('ent');
    } else {
      params.set('ent', newEntity);
    }
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  };

  // Return badge config and options for dropdown
  return {
    entity,
    setEntity,
    badge: ENTITY_COLORS[entity],
    options: ENTITY_OPTIONS,
  };
}