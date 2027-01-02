// Clore d'un coup les anciennes demandes (Brow.X, 2026-12-19 : « tous les dossiers jusqu'à présent bien archivés/clôturés »), pour que Aujourd'hui,
// Demandes et Notifications ne montrent plus le passé. Réutilise le geste « C'est réglé » (store/traitement.ts reglerDemandes) : mêmes écritures
// (exceptions marquées traitées, `clos_le` posé), même journal (`demande_reglee`, `exception_traitee`, auteur et heure), aucune migration.
// Cible : les demandes listées (pas un e-mail ignoré) qui ne sont pas déjà Réglées et dont la date affichée (dateDemandeEnBase) est avant `avant`.
// Laissées ouvertes, jamais closes en masse : une réclamation ou un ticket chez Futurlog en cours (la relance tous les 5 jours la suit), un envoi
// prévu ou planifié, un envoi à l'issue incertaine, et (REGLEES-JUSTES-1222) une demande qui attend la réponse de la cliente : elle se ferme seule après 30 jours
// sans message. La clôture du 20 décembre 2026 les avait rangées en « Réglées » (lib/rouvrir-en-attente.ts les remet). Idempotent : une demande close sort de la cible. Rien d'externe : notre base seule.
import { and, asc, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { REGLER_MAX, reglerDemandes } from '../../store/regler-demandes.ts';
import { dossiers } from '../../store/schema.ts';
import { attendFuturlogEnBase, dateDemandeEnBase, envoiIncertainEnBase, exclueEnBase, groupeEnBase, repondueDansGmailEnBase, reponseDepuisEnBase } from './demandes-base.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';

export type RaisonGardee = 'futurlog' | 'envoi_en_cours' | 'envoi_incertain' | 'attente_cliente';
export interface DemandeACLore { id: number; groupe: GroupeDemandes; le: Date; gardee: RaisonGardee | null }
export interface BilanClore {
  avant: string; mode: 'essai' | 'appliquer';
  a_clore: number; par_statut: Partial<Record<GroupeDemandes, number>>; ids: number[];
  gardees: Partial<Record<RaisonGardee, number>>; ids_gardees: number[];
  closes: number; // 0 en essai
}

const envoiEnCoursEnBase = sql<boolean>`exists (select 1 from "envois" "ec" where "ec"."dossier_id" = "dossiers"."id" and "ec"."statut" in ('prevu', 'planifie'))`;
const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));

export async function demandesAClore(db: Pick<Db, 'select'>, avant: Date, maintenant: Date = new Date()): Promise<DemandeACLore[]> {
  // Groupe et date calculés une fois par demande (`offset 0` : la sous-requête n'est jamais recopiée dans les conditions), sinon la lecture prenait 18 s.
  const c = db.select({
    id: dossiers.id, groupe: sql<GroupeDemandes>`${groupeEnBase(maintenant)}`.as('groupe'), le: dateDemandeEnBase.mapWith(enDate).as('le'),
    futurlog: sql<boolean>`${attendFuturlogEnBase}`.as('futurlog'), enCours: sql<boolean>`${envoiEnCoursEnBase}`.as('en_cours'), incertain: sql<boolean>`${envoiIncertainEnBase}`.as('incertain'),
    attendCliente: sql<boolean>`(${reponseDepuisEnBase} or ${repondueDansGmailEnBase})`.as('attend_cliente'),
  }).from(dossiers).where(sql`not ${exclueEnBase} offset 0`).as('c');
  const l = await db.select().from(c)
    .where(and(sql`${c.groupe} <> 'reglees'`, sql`${c.le} < ${avant.toISOString()}::timestamptz`))
    .orderBy(asc(c.id));
  return l.map((x) => ({
    id: x.id, groupe: x.groupe, le: x.le,
    gardee: x.incertain ? 'envoi_incertain' : x.enCours ? 'envoi_en_cours' : x.futurlog ? 'futurlog' : x.groupe === 'attente' || (x.groupe === 'traitees' && x.attendCliente) ? 'attente_cliente' : null,
  }));
}

export async function cloreAnciennes(db: Db, p: { avant: Date; appliquer: boolean; auteur?: string }, maintenant: Date = new Date()): Promise<BilanClore> {
  const liste = await demandesAClore(db, p.avant, maintenant);
  const aClore = liste.filter((d) => d.gardee === null);
  const gardees = liste.filter((d) => d.gardee !== null);
  const compter = <K extends string>(cles: K[]): Partial<Record<K, number>> => cles.reduce<Partial<Record<K, number>>>((a, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {});
  const bilan: BilanClore = {
    avant: p.avant.toISOString(), mode: p.appliquer ? 'appliquer' : 'essai',
    a_clore: aClore.length, par_statut: compter(aClore.map((d) => d.groupe)), ids: aClore.map((d) => d.id),
    gardees: compter(gardees.map((d) => d.gardee!)), ids_gardees: gardees.map((d) => d.id), closes: 0,
  };
  if (!p.appliquer) return bilan;
  if (p.auteur === undefined) throw new Error('auteur requis pour appliquer');
  for (let i = 0; i < bilan.ids.length; i += REGLER_MAX) {
    bilan.closes += await reglerDemandes(db, { auteur: p.auteur, dossierIds: bilan.ids.slice(i, i + REGLER_MAX) });
  }
  return bilan;
}

// « Jusqu'au 19 décembre inclus » : minuit à Paris le lendemain (heure d'hiver ou d'été), ramené à maintenant s'il est dans le futur. null si la date
// est illisible ou dans le futur.
export function finDuJourParis(jour: string, maintenant: Date = new Date()): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return null;
  const debut = new Date(`${jour}T12:00:00Z`);
  if (Number.isNaN(debut.getTime()) || debut.toISOString().slice(0, 10) !== jour) return null;
  const lendemain = new Date(debut.getTime() + 86_400_000).toISOString().slice(0, 10);
  const heure = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (const decalage of ['+01:00', '+02:00']) {
    const d = new Date(`${lendemain}T00:00:00${decalage}`);
    if (heure.format(d) !== '00:00') continue;
    if (d.getTime() - 86_400_000 > maintenant.getTime()) return null; // le jour choisi n'a pas commencé
    return d.getTime() > maintenant.getTime() ? maintenant : d;
  }
  return null;
}
