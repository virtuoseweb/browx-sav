// Écran de progression d'un passage forcé (PASSAGE-FORCE-1215) : se relit toutes les 5 secondes tant que le passage n'est pas fini (aucun script).
// Pendant ce temps, l'application reste utilisable : les données affichées sont celles du passage précédent.
import Link from 'next/link';
import { EnTete } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { ETAPES_ECRAN, etatEtape, lireProgression } from '../../../lib/progression.ts';
import type { Progression } from '../../../lib/progression.ts';

const TEXTES = {
  titre: 'Actualisation des données',
  attente: 'Le passage démarre. Cela prend en général entre 2 et 10 minutes. Vous pouvez continuer à utiliser l’application pendant ce temps.',
  enCours: 'Le passage est en cours. Vous pouvez continuer à utiliser l’application pendant ce temps.',
  fini: 'Les données sont à jour.',
  echec: 'Le passage s’est arrêté avant la fin. Les données affichées restent celles du passage précédent.',
  refus: 'Le passage n’a pas pu être lancé. Les données affichées restent celles du passage précédent.',
  ambigu: 'Le lancement n’a pas été confirmé. Si rien ne bouge d’ici quelques minutes, relancez.',
  retour: 'Revenir à Aujourd’hui',
  etats: { faite: 'Fait', en_cours: 'En cours', a_venir: 'À venir' },
} as const;

const duree = (debut: Date, fin: Date): string => {
  const s = Math.max(0, Math.round((fin.getTime() - debut.getTime()) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
};

export default async function Actualisation({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const brut = typeof sp.depuis === 'string' ? new Date(sp.depuis) : null;
  const depuis = brut !== null && !Number.isNaN(brut.getTime()) ? brut : null;
  const refus = typeof sp.refus === 'string' || (typeof sp.lancement === 'string' && sp.lancement.startsWith('refus'));
  const ambigu = sp.lancement === 'ambigu';
  const p: Progression | null = depuis === null || refus ? null : await lireProgression(base().db, new Date(depuis.getTime() - 60_000)).catch(() => null);
  const fini = p === null || p.etat === 'reussi' || p.etat === 'echec';
  const maintenant = new Date();
  const phrase = refus ? TEXTES.refus : p === null ? TEXTES.refus : p.etat === 'reussi' ? TEXTES.fini : p.etat === 'echec' ? TEXTES.echec : p.etat === 'attente' ? TEXTES.attente : TEXTES.enCours;
  return (
    <>
      {!fini && <meta httpEquiv="refresh" content="5" />}
      <EnTete titre={TEXTES.titre} phrase={phrase} />
      {ambigu && p?.etat === 'attente' && <p className="caption secondaire">{TEXTES.ambigu}</p>}
      {p !== null && (
        <ol className="liste-etapes" aria-live="polite" data-etat={p.etat}>
          {ETAPES_ECRAN.map((e) => {
            const etat = p.etat === 'echec' ? 'a_venir' : etatEtape(e.cle, p);
            return (
              <li key={e.cle} data-etape={e.cle} data-etat={etat} className={`etape etape-${etat}`}>
                <span className="etape-marque" aria-hidden="true">{etat === 'faite' ? '✓' : etat === 'en_cours' ? '…' : '○'}</span>
                <span className="etape-libelle">{e.libelle}</span>
                <span className="caption secondaire"> · {TEXTES.etats[etat]}</span>
              </li>
            );
          })}
        </ol>
      )}
      {p?.debut && <p className="caption secondaire">Durée : {duree(p.debut, p.fin ?? maintenant)}</p>}
      <p><Link href="/" className={`bouton ${fini ? 'bouton-principal' : 'bouton-secondaire'}`}>{TEXTES.retour}</Link></p>
    </>
  );
}
