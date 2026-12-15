// Lecture gardée (LECTURES-GARDEES-1215) : la page affiche la dernière lecture gardée en base sans attendre le prestataire ; plus vieille que
// FRAICHEUR_LECTURE_MS, elle est relue après la réponse (`differer`) ; absente, elle est lue en direct puis gardée ; le prestataire en échec,
// la version gardée reste affichée. `nettoyer` retire ce qui ne doit jamais aller en base (adresse, code postal) avant d'écrire ET d'afficher.
import { garderLecture, lireLectureGardee } from '../../store/lectures-gardees.ts';
import type { Db } from '../../store/db.ts';
import type { Lecture } from './lecture-directe.ts';

export const FRAICHEUR_LECTURE_MS = 10 * 60_000;
export interface Garde { db: Pick<Db, 'select' | 'insert'>; differer?: (tache: () => Promise<void>) => void }

export async function avecGarde<T>(g: Garde | undefined, cle: string, lire: () => Promise<Lecture<T>>, nettoyer: (v: T) => T = (v) => v): Promise<Lecture<T>> {
  const propre = async (): Promise<Lecture<T>> => { const r = await lire(); return r.etat === 'ok' ? { etat: 'ok', valeur: nettoyer(r.valeur) } : r; };
  if (g === undefined) return propre();
  const gardee = await lireLectureGardee<T>(g.db, cle).catch(() => null);
  if (gardee !== null) {
    if (Date.now() - gardee.luLe.getTime() > FRAICHEUR_LECTURE_MS) {
      (g.differer ?? ((t) => { void t().catch(() => {}); }))(async () => { const r = await propre(); if (r.etat === 'ok') await garderLecture(g.db, cle, r.valeur); });
    }
    return { etat: 'ok', valeur: gardee.valeur };
  }
  const r = await propre();
  if (r.etat === 'ok') await garderLecture(g.db, cle, r.valeur);
  return r;
}

// Ce que la page d'une demande garde de Shopify : jamais le code postal ni la raison sociale (« aucune adresse en base »).
import type { ClientShopify, CommandeAffichee, FicheClientAffichee } from './lecture-directe.ts';
const sansAdresseCommande = (c: CommandeAffichee): CommandeAffichee => ({ ...c, codePostal: null, raisonSociale: null });
export const sansAdresse = (c: ClientShopify): ClientShopify => ({
  ...c,
  fiches: c.fiches.map((f) => ({ ...f, commande: f.commande === null ? null : sansAdresseCommande(f.commande) })),
  historique: c.historique === null ? null : c.historique.map(sansAdresseCommande),
});
export const cleClientDossier = (dossierId: number): string => `shopify:client:${dossierId}`;
export const cleActivite = (clientId: string): string => `shopify:activite:${clientId}`;
export const cleNom = (clientId: string): string => `shopify:nom:${clientId}`;


// Fiche cliente gardée (shopify:fiche:<id>) : e-mail et téléphone gardés, en clair comme les messages (Simon, 2026-12-15 : « 100% sans chargement
// une fois sur l'app ») ; jamais d'adresse postale : ni code postal, ni société, ni pays (invariant « aucune adresse en base »).
export type CommandeGardee = Omit<FicheClientAffichee['commandes'][number], 'pays'>;
export type FicheGardee = Omit<FicheClientAffichee, 'commandes'> & { commandes: CommandeGardee[] };
export const cleFiche = (clientId: string): string => `shopify:fiche:${clientId}`;
export function sansAdresseFiche(f: FicheClientAffichee | FicheGardee): FicheGardee {
  return {
    ...f,
    commandes: f.commandes.map((c) => {
      const { pays: _pays, ...sans } = sansAdresseCommande(c as FicheClientAffichee['commandes'][number]);
      return sans;
    }),
  };
}
const sansAdresseOuNul = (f: FicheGardee | null): FicheGardee | null => (f === null ? null : sansAdresseFiche(f));
export const ficheGardee = (g: Garde | undefined, clientId: string, lire: () => Promise<Lecture<FicheClientAffichee | null>>): Promise<Lecture<FicheGardee | null>> =>
  avecGarde<FicheGardee | null>(g, cleFiche(clientId), async () => { const r = await lire(); return r.etat === 'ok' ? { etat: 'ok', valeur: sansAdresseOuNul(r.valeur) } : r; }, sansAdresseOuNul);
