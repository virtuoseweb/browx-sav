'use client';
// Retour d'un changement de /reglages : le focus se pose dessus au chargement, pour qu'un lecteur d'écran l'entende et que la frappe reprenne là.
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export function RetourFocus({ className, role, code, children }: { className: string; role: 'alert' | 'status'; code?: string; children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <p ref={ref} className={className} role={role} tabIndex={-1} data-retour={code}>{children}</p>;
}
