'use client';
// Extrait du dernier message d'une cliente (Aujourd'hui) : deux lignes au plus, entre guillemets. Le fermant suit le dernier mot, collé par
// une espace fine insécable, tant que le texte tient dans les deux lignes. Quand il est coupé (« … »), le fermant de la boîte est caché avec
// le reste : celui posé après la boîte, en fin de dernière ligne, prend le relais. La coupe se mesure au navigateur (largeur réelle) ;
// avant la mesure, rien n'est dit coupé.
import { useEffect, useRef, useState } from 'react';

export function ExtraitCliente({ texte }: { texte: string }) {
  const boite = useRef<HTMLSpanElement>(null);
  const [coupe, setCoupe] = useState(false);
  useEffect(() => {
    const b = boite.current;
    if (b === null) return;
    const mesurer = () => setCoupe(b.scrollHeight > b.clientHeight + 1);
    mesurer();
    const o = new ResizeObserver(mesurer);
    o.observe(b);
    return () => o.disconnect();
  }, [texte]);
  return (
    <p className="aj-extrait" data-coupe={coupe ? '' : undefined}>
      <span aria-hidden="true">«{' '}</span>
      <span ref={boite} className="aj-extrait-texte"><span data-texte-cliente="">{texte}</span><span aria-hidden="true" className="aj-ferme">{' '}»</span></span>
      <span aria-hidden="true" className="aj-ferme-coupe">{' '}»</span>
    </p>
  );
}
