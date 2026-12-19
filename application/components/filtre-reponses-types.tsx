'use client';
// Page « Réponses types » (plus de 300 lignes) : une recherche en tête filtre toutes les listes de la page (réponses par sujet, autres réponses,
// informations à renseigner, réponses de l'équipe) et cache les groupes vides ; un sommaire mène à chaque partie. Un lien vers une partie repliée
// (#titre-manques) l'ouvre. Rien n'est écrit : la page reste lisible sans JavaScript.
import { useEffect, useRef, useState } from 'react';

const LIGNES = 'li[data-reponse], li[data-reponse-equipe], li[data-valeur-vide]';
const plier = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function FiltreReponsesTypes({ parties }: { parties: readonly { ancre: string; libelle: string }[] }) {
  const [q, setQ] = useState('');
  const [vues, setVues] = useState<number | null>(null);
  const ici = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ouvrir = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const t = id === '' ? null : document.getElementById(id);
      const d = t?.closest('section')?.querySelector<HTMLDetailsElement>('details.rt-replie');
      if (d != null && !d.open) d.open = true;
    };
    ouvrir();
    window.addEventListener('hashchange', ouvrir);
    return () => window.removeEventListener('hashchange', ouvrir);
  }, []);
  useEffect(() => {
    const racine = ici.current?.closest('main') ?? document.body;
    const mots = plier(q).split(/\s+/).filter((m) => m !== '');
    let n = 0;
    for (const li of racine.querySelectorAll<HTMLElement>(LIGNES)) {
      const ok = mots.every((m) => plier(li.textContent ?? '').includes(m));
      li.hidden = !ok;
      if (ok) n++;
    }
    for (const g of racine.querySelectorAll<HTMLElement>('section.rt-groupe, section.rt-catalogue')) {
      if (g.querySelector(LIGNES) === null) continue;
      g.hidden = mots.length > 0 && g.querySelector(`${LIGNES.split(', ').map((s) => `${s}:not([hidden])`).join(', ')}`) === null;
      if (mots.length > 0) g.querySelectorAll<HTMLDetailsElement>('details.rt-replie').forEach((d) => { d.open = true; });
    }
    setVues(mots.length > 0 ? n : null);
  }, [q]);
  return (
    <div ref={ici} className="rt-filtre carte" data-filtre-reponses>
      <input type="search" className="champ" placeholder="Chercher une réponse type par son nom" aria-label="Chercher une réponse type"
        value={q} onChange={(e) => setQ(e.target.value)} data-chercher-reponse />
      {vues !== null
        ? <p className="caption secondaire marge-nulle" role="status">{vues === 0 ? 'Aucune réponse ne correspond.' : `${vues} résultat${vues > 1 ? 's' : ''}.`}</p>
        : <nav className="rt-sommaire" aria-label="Parties de la page">{parties.map((p) => <a key={p.ancre} href={`#${p.ancre}`}>{p.libelle}</a>)}</nav>}
    </div>
  );
}
