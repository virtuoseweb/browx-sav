// Étiquettes d'une demande (ETIQUETTES-1225, lib/etiquettes.ts) : le sujet, puis tout ce dont la cliente parle aussi. Composant serveur. Dans une liste, la lecture (une pour la page)
// arrive après la ligne : le sujet s'affiche tout de suite. « Autre » cède la place dès qu'une étiquette dit mieux.
import { Suspense } from 'react';
import { etiquetteAffichee } from '../lib/etiquettes.ts';
import { DEMANDE, ETIQUETTES, SUJET_AUTRE } from '../lib/vocabulaire-equipe.ts';

export type EtiquettesLues = Promise<ReadonlyMap<number, readonly string[]>>;

export function Etiquettes({ cles }: { cles: readonly string[] }) {
  if (cles.length === 0) return null;
  return (
    <span className="et-liste" data-etiquettes={cles.join(' ')}>
      <span className="masque">{ETIQUETTES.parleAussi} </span>
      {cles.map((c) => <span key={c} className={`marqueur ${c === 'sante' ? 'etat-attention' : 'etat-ombre'}`} data-etiquette={c}>{etiquetteAffichee(c)}</span>)}
    </span>
  );
}

const vague = (libelle: string): boolean => libelle === SUJET_AUTRE || libelle === DEMANDE.sujetInconnu;
export function libelleOuEtiquette(libelle: string, cles: readonly string[]): string {
  const precises = cles.filter((c) => etiquetteAffichee(c) !== SUJET_AUTRE);
  const dite = precises.find((c) => c !== 'sante') ?? precises[0];
  return vague(libelle) && dite !== undefined ? etiquetteAffichee(dite) : libelle;
}
export function SujetEtEtiquettes({ sujet, libelle, cles }: { sujet: string | null; libelle: string; cles: readonly string[] }) {
  const autres = cles.filter((c) => c !== sujet && etiquetteAffichee(c) !== SUJET_AUTRE);
  return <>{autres.length > 0 && vague(libelle) ? null : libelle}<Etiquettes cles={autres} /></>;
}

async function Lues({ lues, id, ...p }: { lues: EtiquettesLues; id: number; sujet: string | null; libelle: string }) {
  return <SujetEtEtiquettes {...p} cles={(await lues.catch(() => null))?.get(id) ?? []} />;
}
export function SujetDeLigne({ lues, libelle, ...p }: { lues: EtiquettesLues | undefined; id: number; sujet: string | null; libelle: string }) {
  return lues === undefined ? <>{libelle}</> : <Suspense fallback={libelle}><Lues lues={lues} libelle={libelle} {...p} /></Suspense>;
}
