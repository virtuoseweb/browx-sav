// Clôture des demandes satisfaites, à la fin d'un passage réel (CLOTURE-SATISFAITE-1225, core/cloture-satisfaite.ts). Base et IA seulement : aucun envoi, aucune lecture de Gmail.
// Candidates, en code : demande ouverte où nous avons répondu en dernier depuis JOURS_SILENCE jours, ou dont le dernier message n'est qu'un merci après notre réponse. Jamais celle qui
// attend l'équipe (« À vous », « À confirmer ») ou Futurlog, ni avec une réclamation, un remboursement, un geste ou un envoi en cours. Puis l'IA relit la conversation entière : seule une
// fiche sans réserve clôt (« C'est réglé », signé `service`, réversible par « Rouvrir ») ; un nouveau message de la cliente ressort la demande. Un même état n'est jugé qu'une fois.
import { and, sql } from 'drizzle-orm';
import { stripQuoted } from '../core/anonymize.ts';
import { jugerCloture, MODELE_CLOTURE, peutClore } from '../core/cloture-satisfaite.ts';
import type { ClassifierClient, ClassifyOptions } from '../core/classify.ts';
import { enregistrerAppel, lireCouts } from '../store/appels-ia.ts';
import type { Db } from '../store/db.ts';
import { closEnSql } from '../store/dossiers.ts';
import { lireFilsGardes } from '../store/fils-gardes.ts';
import { garderLecture, lireLecturesGardees } from '../store/lectures-gardees.ts';
import { reglerDemandes } from '../store/regler-demandes.ts';
import { dossiers } from '../store/schema.ts';
import { envoiIncertainEnBase, exclueEnBase, attendFuturlogEnBase, groupeEnBase, merciEnDernierEnBase, repondueLeEnBase } from '../application/lib/demandes-base.ts';
import { ficheRemboursementOuverteDe, gesteReelOuvertDe, reclamationOuverteDe } from '../store/dossiers.ts';
import { echangesDuFil, nosEnvois } from './entree.ts';

export const JOURS_SILENCE = 7;
export const CLOTURES_MAX = 40; // demandes relues par passage, les plus anciennes d'abord
const JOUR = 86_400_000;
export interface CandidateCloture { id: number; merci: boolean; repondueLe: Date | null; rembourse: boolean }

export async function candidatesACloturer(db: Pick<Db, 'select'>, maintenant: Date, max = 500): Promise<CandidateCloture[]> {
  const borne = new Date(maintenant.getTime() - JOURS_SILENCE * JOUR).toISOString();
  const id = dossiers.id;
  const l = await db.select({
    id, merci: sql<boolean>`${merciEnDernierEnBase}`.mapWith(Boolean), repondueLe: repondueLeEnBase.mapWith((v: unknown) => (v == null ? null : new Date(String(v)))),
    rembourse: sql<boolean>`exists (select 1 from "fiches_remboursement" "frs" where "frs"."dossier_id" = "dossiers"."id" and "frs"."etat" = 'faite' and not "frs"."simulee")`.mapWith(Boolean),
  }).from(dossiers).where(and(
    sql`not ${closEnSql(maintenant)}`, sql`not ${exclueEnBase}`, sql`not ${envoiIncertainEnBase}`, sql`not ${attendFuturlogEnBase}`,
    sql`not ${reclamationOuverteDe(id)}`, sql`not ${ficheRemboursementOuverteDe(id)}`, sql`not ${gesteReelOuvertDe(id)}`,
    sql`${groupeEnBase(maintenant)} in ('attente', 'traitees')`,
    sql`(${merciEnDernierEnBase} or ${repondueLeEnBase} < ${borne}::timestamptz)`,
  )).orderBy(sql`${repondueLeEnBase} asc nulls last`, id).limit(max);
  return l;
}

const cle = (id: number): string => `cloture:avis:${id}`;
export async function cloreSatisfaites(db: Db, client: ClassifierClient, boite: string, maintenant = new Date(), o: { max?: number; appel?: ClassifyOptions; sec?: boolean } = {}): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  const compter = (k: string): void => { comptes[k] = (comptes[k] ?? 0) + 1; };
  if ((await lireCouts(db, maintenant)).etat === 'atteint') return { cloture_plafond_ia: 1 };
  const candidates = await candidatesACloturer(db, maintenant);
  if (candidates.length === 0) return comptes;
  const liens = [...await db.execute<{ dossier_id: number; fil_id: string }>(sql`select dossier_id, fil_id from dossiers_fils where dossier_id in (${sql.join(candidates.map((c) => sql`${c.id}`), sql`, `)})`)];
  const gardes = await lireFilsGardes(db, liens.map((l) => l.fil_id));
  const juges = await lireLecturesGardees<{ dernier: string }>(db, candidates.map((c) => cle(c.id)));
  let lues = 0;
  for (const c of candidates) {
    if (lues >= (o.max ?? CLOTURES_MAX)) break;
    const messages = liens.filter((l) => l.dossier_id === c.id).flatMap((l) => gardes.get(l.fil_id)?.fil.messages ?? []).filter((m) => !m.labelIds.includes('DRAFT')).sort((a, b) => a.date - b.date);
    const dernier = messages.at(-1);
    if (dernier === undefined) { compter('cloture_sans_conversation'); continue; }
    if (juges.get(cle(c.id))?.valeur.dernier === dernier.id) continue; // rien de neuf depuis le dernier jugement
    const echanges = echangesDuFil({ messages }, boite, nosEnvois(null), Number.POSITIVE_INFINITY, stripQuoted);
    if (echanges === null) { compter('cloture_sans_conversation'); continue; }
    lues++;
    const r = await jugerCloture(client, { echanges, silenceJours: c.merci ? null : Math.floor((maintenant.getTime() - dernier.date) / JOUR), remboursementFait: c.rembourse }, o.appel);
    if (o.sec !== true) await enregistrerAppel(db, { usage: 'suite', modele: MODELE_CLOTURE, jetons: r.usage }).catch(() => false);
    if (!r.ok) { compter('cloture_en_echec'); continue; } // panne : rejugée au passage suivant
    const clore = peutClore(r.sortie);
    compter(clore ? (c.merci ? 'cloture_satisfaite_merci' : 'cloture_satisfaite_silence') : `cloture_non_${r.sortie.verdict === 'satisfaite' ? 'sans_reserve' : r.sortie.verdict}`);
    if (o.sec === true) continue;
    if (clore) await reglerDemandes(db, { auteur: 'service', dossierIds: [c.id] });
    await garderLecture(db, cle(c.id), { dernier: dernier.id, verdict: r.sortie.verdict }, maintenant);
  }
  return comptes;
}
