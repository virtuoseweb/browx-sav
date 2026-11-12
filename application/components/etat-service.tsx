// État de sûreté du service, à droite de la barre du haut (docs/design.md §7) : interrupteur d'arrêt, envoi réel, mode des passages
// planifiés et disjoncteurs ouverts, lus par reglages() (store/tableau.ts). Marques et compteurs calculés par lib/etat-service.ts
// (testé) ; le tout mène à /reglages. Composant serveur ; la lecture est mise en cache pour la requête, car la barre et le menu du
// téléphone l'affichent tous deux.
import Link from 'next/link';
import { cache } from 'react';
import { reglages, requeteComptesAlertes, requeteComptesExceptions } from '../../store/tableau.ts';
import type { ReglagesLus } from '../../store/tableau.ts';
import { base } from '../lib/base.ts';
import { Marqueur } from '../lib/affichage.tsx';
import { compteurAffiche, marquesEtat } from '../lib/etat-service.ts';
import type { Compteurs } from '../lib/etat-service.ts';

const lire = cache(async (): Promise<ReglagesLus | null> => {
  try {
    return await reglages(base().db);
  } catch {
    return null;
  }
});

export async function EtatService() {
  const r = await lire();
  if (r === null) {
    return <Link href="/reglages" className="etat-service" data-etat="illisible"><Marqueur famille="etat-echec">État illisible</Marqueur></Link>;
  }
  const arret = 'valeur' in r.arret && r.arret.valeur;
  return (
    <Link
      href="/reglages" className="etat-service" data-etat={arret ? 'arret' : 'marche'}
      title="État du service : interrupteur d'arrêt, envoi réel, mode des passages planifiés, disjoncteurs ouverts. Ouvrir les réglages."
    >
      <span className="masque">État du service :</span>
      {marquesEtat(r).map((m) => (
        <Marqueur key={m.cle} famille={m.famille} titre={m.detail}>
          <span data-marque={m.cle}>{m.nom} : {m.texte}</span>
        </Marqueur>
      ))}
    </Link>
  );
}

// Compteurs du menu : exceptions urgentes sur 7 jours, alertes non acquittées (texte et famille : lib/etat-service.ts).
export const compteurs = cache(async (): Promise<Compteurs> => {
  try {
    const { db } = base();
    const [[e], [a]] = [await requeteComptesExceptions(db, new Date(Date.now() - 7 * 86_400_000)), await requeteComptesAlertes(db)];
    return { urgentes: e?.urgentes ?? 0, alertes: a?.nonAcquittees ?? 0 };
  } catch {
    return null;
  }
});

export async function Compteur({ de }: { de: 'urgentes' | 'alertes' }) {
  const c = compteurAffiche(await compteurs(), de);
  if (c === null) return null;
  return (
    <span className={`compteur ${c.famille}`} title={c.libelle}>
      <span aria-hidden="true">{c.texte}</span><span className="masque">{c.libelle}</span>
    </span>
  );
}
