// Écran de progression d'un passage forcé (PASSAGE-FORCE-1215, Simon, 2026-12-15 : « un écran de chargement qui montre la progression jusqu'à ce
// qu'on puisse utiliser avec les données actualisées »). Lit le passage ouvert après le clic et son étape (0086). Aucun texte de prestataire.
import { and, desc, eq, sql } from 'drizzle-orm';
import { journalReglages, passages } from '../../store/schema.ts';
import { CLE_LANCEMENT } from '../../store/reglages.ts';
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

// Un passage qui relit les données (ACTUALISATION-NAVIGATION-1222) : ni l'apprentissage de l'IA qui suit chaque passage (`ombre_humain`, 5 à 20 minutes,
// aucune étape notée), ni un passage court (`manuels`, `fil`, `campagne`). Tous portent leur marqueur dès l'ouverture. Sans ce tri, l'écran annonçait
// une actualisation arrêtée au démarrage alors que les données étaient déjà à jour, et « Données à jour » revenait en arrière.
const marque = (cle: string) => sql`${passages.comptes} ->> ${cle} is not null`;
export const actualise = sql`not coalesce(${marque('ombre_humain')} or ${marque('manuels_seulement')} or ${marque('fil_seulement')} or ${marque('campagne_seulement')}, false)`;

export async function lireProgression(db: Pick<Db, 'select'>, depuis: Date): Promise<Progression> {
  const [p] = await db.select({ statut: passages.statut, etape: passages.etape, debut: passages.debut, fin: passages.fin }).from(passages)
    .where(and(actualise, sql`${passages.debut} >= ${depuis.toISOString()}::timestamptz`)).orderBy(desc(passages.debut)).limit(1);
  return progressionDe(p);
}

// L'actualisation du moment, pour la ligne en haut des pages et le bouton « Tout actualiser » : en cours (depuis moins d'une heure), demandée mais pas
// encore démarrée, ou aucune. GitHub ne joue qu'un passage à la fois : demandée pendant l'apprentissage de l'IA, elle attend sa fin (`file`).
export type Actualisation = { etat: 'en_cours'; etape: CleEtape; debut: Date } | { etat: 'demandee'; file: boolean };
export const ATTENTE_MS = 5 * 60_000;
export const ATTENTE_FILE_MS = 45 * 60_000;

export async function lireActualisation(db: Pick<Db, 'select'>, maintenant: Date): Promise<Actualisation | null> {
  const ilYA = (ms: number) => sql`${new Date(maintenant.getTime() - ms).toISOString()}::timestamptz`;
  const [p] = await db.select({ etape: passages.etape, debut: passages.debut }).from(passages)
    .where(and(eq(passages.statut, 'en_cours'), actualise, sql`${passages.debut} >= ${ilYA(3_600_000)}`)).orderBy(desc(passages.debut)).limit(1);
  if (p !== undefined) return { etat: 'en_cours', etape: progressionDe({ statut: 'en_cours', etape: p.etape, debut: p.debut, fin: null }).etape ?? 'demarrage', debut: p.debut };
  const [l] = await db.select({ le: journalReglages.le }).from(journalReglages)
    .where(and(eq(journalReglages.cle, CLE_LANCEMENT), eq(journalReglages.apres, 'courant'), sql`${journalReglages.motif} not like 'refus%'`, sql`${journalReglages.le} >= ${ilYA(ATTENTE_FILE_MS)}`))
    .orderBy(desc(journalReglages.le)).limit(1);
  if (l === undefined) return null;
  const le = sql`${l.le.toISOString()}::timestamptz`;
  const [demarre] = await db.select({ id: passages.id }).from(passages).where(and(actualise, sql`${passages.debut} >= ${le}`)).limit(1);
  if (demarre !== undefined) return null;
  const [fond] = await db.select({ id: passages.id }).from(passages).where(and(marque('ombre_humain'), sql`${passages.debut} >= ${ilYA(3_600_000)}`, sql`(${passages.fin} is null or ${passages.fin} >= ${le})`)).limit(1);
  if (fond !== undefined) return { etat: 'demandee', file: true };
  return maintenant.getTime() - l.le.getTime() < ATTENTE_MS ? { etat: 'demandee', file: false } : null;
}

// Rang de chaque étape à l'écran : faite, en cours, à venir.
export function etatEtape(cle: CleEtape, p: Progression): 'faite' | 'en_cours' | 'a_venir' {
  if (p.etat === 'reussi') return 'faite';
  const i = ETAPES_ECRAN.findIndex((e) => e.cle === cle);
  const courant = p.etape === null ? (p.etat === 'attente' ? 0 : -1) : ETAPES_ECRAN.findIndex((e) => e.cle === p.etape);
  if (courant < 0) return 'a_venir';
  return i < courant ? 'faite' : i === courant ? 'en_cours' : 'a_venir';
}
