// Écran de progression d'un passage forcé (PASSAGE-FORCE-1215, Simon, 2026-12-15 : « un écran de chargement qui montre la progression jusqu'à ce
// qu'on puisse utiliser avec les données actualisées »). Lit le passage ouvert après le clic et son étape (0086). Aucun texte de prestataire.
import { desc, sql } from 'drizzle-orm';
import { passages } from '../../store/schema.ts';
import type { Db } from '../../store/db.ts';

export const ETAPES_ECRAN = [
  { cle: 'demarrage', libelle: 'Démarrage du passage' },
  { cle: 'colis', libelle: 'Lecture des colis chez Futurlog' },
  { cle: 'emails', libelle: 'Lecture des nouveaux e-mails' },
  { cle: 'lecture', libelle: 'Lecture et tri des demandes' },
  { cle: 'envois', libelle: 'Préparation des réponses' },
  { cle: 'fini', libelle: 'Données à jour' },
] as const;
export type CleEtape = (typeof ETAPES_ECRAN)[number]['cle'];

export interface Progression { etat: 'attente' | 'en_cours' | 'reussi' | 'echec'; etape: CleEtape | null; debut: Date | null; fin: Date | null }

// `depuis` : l'instant du clic. Le passage peut démarrer jusqu'à quelques minutes après (file d'attente de GitHub) : avant, « attente ».
export function progressionDe(p: { statut: string; etape: string | null; debut: Date; fin: Date | null } | undefined): Progression {
  if (p === undefined) return { etat: 'attente', etape: null, debut: null, fin: null };
  if (p.statut === 'reussi') return { etat: 'reussi', etape: 'fini', debut: p.debut, fin: p.fin };
  if (p.statut === 'echec') return { etat: 'echec', etape: null, debut: p.debut, fin: p.fin };
  const connue = ETAPES_ECRAN.some((e) => e.cle === p.etape);
  return { etat: 'en_cours', etape: connue ? (p.etape as CleEtape) : 'demarrage', debut: p.debut, fin: null };
}

export async function lireProgression(db: Pick<Db, 'select'>, depuis: Date): Promise<Progression> {
  const [p] = await db.select({ statut: passages.statut, etape: passages.etape, debut: passages.debut, fin: passages.fin }).from(passages)
    .where(sql`${passages.debut} >= ${depuis.toISOString()}::timestamptz`).orderBy(desc(passages.debut)).limit(1);
  return progressionDe(p);
}

// Rang de chaque étape à l'écran : faite, en cours, à venir.
export function etatEtape(cle: CleEtape, p: Progression): 'faite' | 'en_cours' | 'a_venir' {
  if (p.etat === 'reussi') return 'faite';
  const i = ETAPES_ECRAN.findIndex((e) => e.cle === cle);
  const courant = p.etape === null ? (p.etat === 'attente' ? 0 : -1) : ETAPES_ECRAN.findIndex((e) => e.cle === p.etape);
  if (courant < 0) return 'a_venir';
  return i < courant ? 'faite' : i === courant ? 'en_cours' : 'a_venir';
}
