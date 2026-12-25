// Lectures de la synthèse d'une tournée (SYNTHESE-TOURNEE-1224), en lecture seule. Une tournée est un passage du service (ni « une
// seule demande », ni manuel : passageDuService) terminé, qui a décidé d'au moins une demande hors
// rejeu : les passages techniques (nuit, rattrapages sans demande) n'en sont pas.
import { and, asc, desc, eq, inArray, not, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { decisions, dossiers, envois, passages, tickets } from '../../store/schema.ts';
import { redactions } from '../../store/schema-redaction.ts';
import { decisionDeLExecuteur, passageDuService } from '../../store/tableau.ts';
import { fichesOuvertes } from '../../store/remboursements.ts';
import { gestesOuverts } from '../../store/gestes.ts';
import { lireFiches } from '../../store/journal-jour.ts';
import { futurlogARepondu, groupesDesDemandes, sujetsDesDossiers } from './demandes-base.ts';
import { sujetAffiche } from './demandes.ts';
import { fichesEnAttenteDeLaCliente } from './remboursements-attente.ts';
import { montant } from './aujourdhui.ts';
import { composerSynthese, sujetRetenu } from './synthese.ts';
import type { DemandeLue, SyntheseComposee } from './synthese.ts';
import { GESTE, RECLAMATION_EQUIPE } from './vocabulaire-equipe.ts';
import { CLIENTE_A_REECRIT, estRaisonGenerique, raisonExacte, sujetAffine } from './vocabulaire-categories.ts';
import { lireSousCategoriesDeDossiers } from '../../store/sous-categories-lues.ts';
import { SYNTHESE } from './vocabulaire-synthese.ts';

type Lecteur = Pick<Db, 'select' | 'selectDistinctOn'>;
export interface Tournee { id: number; debut: Date; echec: boolean }
export interface Validation { cle: string; genre: 'remboursement' | 'action' | 'reclamation'; texte: string; commande: string | null; dossier: number; href: string; depuis: Date }

const HORS_REJEU = sql.raw(`"d"."version_routeur" not like '%-rejeu'`);
const estTournee = and(passageDuService, not(eq(passages.statut, 'en_cours')), sql`exists (select 1 from "decisions" "d" where "d"."passage_id" = ${passages.id} and "d"."dossier_id" is not null and ${HORS_REJEU})`);
const colonnes = { id: passages.id, debut: passages.debut, statut: passages.statut };
const enTournee = (l: { id: number; debut: Date; statut: string } | undefined): Tournee | null => (l === undefined ? null : { id: l.id, debut: l.debut, echec: l.statut === 'echec' });

export async function derniereTournee(db: Lecteur): Promise<Tournee | null> {
  return enTournee((await db.select(colonnes).from(passages).where(estTournee).orderBy(desc(passages.id)).limit(1))[0]);
}
// La tournée demandée (null : inconnue) et ses voisines.
export async function tourneeEtVoisines(db: Lecteur, id: number): Promise<{ tournee: Tournee | null; precedente: number | null; suivante: number | null }> {
  const [t] = await db.select(colonnes).from(passages).where(and(eq(passages.id, id), estTournee)).limit(1);
  const [p] = await db.select({ id: passages.id }).from(passages).where(and(sql`${passages.id} < ${id}`, estTournee)).orderBy(desc(passages.id)).limit(1);
  const [n] = await db.select({ id: passages.id }).from(passages).where(and(sql`${passages.id} > ${id}`, estTournee)).orderBy(asc(passages.id)).limit(1);
  return { tournee: enTournee(t), precedente: p?.id ?? null, suivante: n?.id ?? null };
}

export async function lireSynthese(db: Lecteur, passageId: number, maintenant: Date): Promise<SyntheseComposee> {
  const decs = await db.select({
    id: decisions.id, dossier: decisions.dossierId, motif: decisions.motif, urgente: decisions.urgente,
    a: decisions.intentionA, b: decisions.intentionB, langue: decisions.langue, executeur: sql<boolean>`${decisionDeLExecuteur}`,
  }).from(decisions).where(and(eq(decisions.passageId, passageId), sql`${decisions.dossierId} is not null`, sql`${decisions.versionRouteur} not like '%-rejeu'`)).orderBy(asc(decisions.id));
  const ids = [...new Set(decs.map((d) => d.dossier!))];
  if (ids.length === 0) return composerSynthese([]);
  const [groupes, sujets, sous, partis, futurlog, fiches, gestes, ouverts] = await Promise.all([
    groupesDesDemandes(db, ids, maintenant),
    sujetsDesDossiers(db, ids),
    lireSousCategoriesDeDossiers(db as Db, ids).catch(() => new Map()),
    db.select({ dossier: envois.dossierId, statut: envois.statut, code: envois.codeMessage, gabarit: redactions.gabarit }).from(envois).leftJoin(redactions, eq(redactions.id, envois.redactionId))
      .where(and(eq(envois.passageId, passageId), inArray(envois.statut, ['envoye', 'planifie', 'prevu', 'ambigu']), inArray(envois.dossierId, ids))).orderBy(asc(envois.id)),
    db.select({ id: dossiers.id }).from(dossiers).where(and(inArray(dossiers.id, ids), futurlogARepondu)),
    fichesOuvertes(db as Db, false),
    gestesOuverts(db as Db, false),
    db.select({ dossier: tickets.dossierId, code: tickets.codeAction, statut: tickets.statut }).from(tickets)
      .where(and(eq(tickets.passageId, passageId), inArray(tickets.statut, ['cree', 'ambigu']), inArray(tickets.dossierId, ids))).orderBy(asc(tickets.id)),
  ]);
  const reponses = new Map(partis.filter((e) => e.statut === 'envoye').map((e) => [e.dossier!, { code: e.code as string, gabarit: e.gabarit }]));
  const repondu = new Set(futurlog.map((x) => x.id));
  const aValider = new Set(fiches.filter((f) => f.etat === 'a_valider').map((f) => f.dossierId));
  const aConfirmer = new Set(gestes.filter((g) => g.etat === 'a_confirmer').map((g) => g.dossierId));
  return composerSynthese(ids.map((id): DemandeLue => {
    const siennes = decs.filter((d) => d.dossier === id);
    const routeur = siennes.filter((d) => !d.executeur).at(-1) ?? siennes.at(-1)!;
    const g = groupes.get(id);
    const siens = partis.filter((e) => e.dossier === id);
    const envoi = reponses.has(id) ? null : siens.some((e) => e.statut === 'ambigu') ? 'incertaine' : siens.length > 0 ? 'prevue' : null;
    const ticket = ouverts.filter((t) => t.dossier === id).at(-1);
    const sousCategorie = sous.get(id);
    const duDossier = sujets.get(id) ?? null;
    const cle = sujetRetenu(duDossier, routeur.a, routeur.b, sousCategorie?.sousCategorie ?? null);
    // Une réponse retenue au dernier moment (décision de l'exécuteur) dit mieux pourquoi rien n'est parti que la lecture du message.
    const retenue = siennes.filter((d) => d.executeur).map((d) => raisonExacte(d.motif)).filter((m) => !estRaisonGenerique(m)).at(-1) ?? null;
    const raison = retenue ?? (routeur.motif === 'fil_humain' && g?.groupe === 'aVous' ? CLIENTE_A_REECRIT : raisonExacte(routeur.motif, { a: routeur.a, b: routeur.b, langue: routeur.langue }));
    return {
      dossier: id, cle, sujet: cle === duDossier ? sujetAffine(sujetAffiche(cle), sousCategorie, true) : sujetAffiche(cle), groupe: g?.groupe ?? 'autre',
      ignoree: g?.exclue === true || siennes.every((d) => d.motif.startsWith('exclusion_')),
      urgente: siennes.some((d) => d.urgente), raison: estRaisonGenerique(raison) ? null : raison,
      reponse: reponses.get(id) ?? null, envoi, ticket: ticket === undefined ? null : { code: ticket.code, incertain: ticket.statut === 'ambigu' },
      suiteAnnoncee: siennes.some((d) => d.motif === 'reponse_attente_suite_equipe'), futurlogARepondu: repondu.has(id), fiche: aValider.has(id), geste: aConfirmer.has(id),
    };
  }));
}

// Tout ce qui attend l'accord d'une personne, en ce moment : remboursements (à valider, puis validés et à faire), actions préparées, réclamations Futurlog.
// Un remboursement qui attend la réponse de la cliente n'y est pas (même règle que le compteur du menu).
export async function lireValidations(db: Db, maintenant: Date): Promise<Validation[]> {
  const [fiches, gestes, reclamations] = await Promise.all([fichesOuvertes(db, false), gestesOuverts(db, false), lireFiches(db)]);
  const attente = await fichesEnAttenteDeLaCliente(db, fiches.map((f) => f.id), maintenant);
  const somme = (c: number | null): string | null => (c === null ? null : montant(c, 'EUR'));
  return [
    ...fiches.filter((f) => !attente.has(f.id)).map((f): Validation => ({
      cle: `r${f.id}`, genre: 'remboursement', commande: f.commande, dossier: f.dossierId, href: '/remboursements', depuis: f.creeLe,
      texte: f.etat === 'a_valider' ? SYNTHESE.remboursement(somme(f.montantProposeCentimes)) : SYNTHESE.remboursementAFaire(somme(f.montantProposeCentimes)),
    })),
    ...gestes.filter((g) => g.etat === 'a_confirmer').map((g): Validation => ({
      cle: `g${g.id}`, genre: 'action', commande: g.commande, dossier: g.dossierId, href: '/remboursements', depuis: g.creeLe, texte: SYNTHESE.action(GESTE.type[g.type]),
    })),
    ...reclamations.map((r): Validation => ({
      cle: `f${r.dossierId}${r.code}`, genre: 'reclamation', commande: null, dossier: r.dossierId, href: `/dossiers/${r.dossierId}`, depuis: r.depuis,
      texte: SYNTHESE.reclamation(RECLAMATION_EQUIPE[r.code] ?? r.code),
    })),
  ];
}
