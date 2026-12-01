// Suivi d'une réclamation Futurlog (lot A2, h12/auto-futurlog.md D-F2 c) : « Réclamation réglée », constat d'un membre de l'équipe après lecture de la
// réponse de Futurlog (dans Gmail : le corps d'un mail n'est jamais gardé). Même rang que constaterGeste (store/gestes.ts) : tout membre authentifié,
// case de vérification exigée, journal dans la même transaction. Rien n'est écrit dehors : ni Futurlog, ni e-mail. La levée passe par la fonction unique
// store/conversations.ts leverReclamation (garde `reste` : un autre ticket ouvert du dossier garde la réclamation).
import { and, eq, inArray, sql } from 'drizzle-orm';
import { MOTIFS_CONSTAT_LU_EXCEPTION } from '../core/futurlog-mail.ts';
import { CLE_SUIVI_LIVRE, suiviLivreDeValeur } from '../core/gestes-positions.ts';
import type { PositionSuiviLivre } from '../core/gestes-positions.ts';
import { CODES_REGLABLES, ETAT_LIVRE, suiteDuSuivi } from '../core/suivi-reclamation.ts';
import { exceptionHorsRouteur } from '../jobs/entree.ts';
import { leverReclamation, lireConversation } from './conversations.ts';
import { ecrireDecision, requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { RefusReglage, exigerAuteur } from './reglages.ts';
import { decisions, journalReglages, observationsColis, tickets } from './schema.ts';
import { reglerExceptionsDuTicket } from './traitement.ts';
import { gesteDuTicketEnCoursSql } from './gestes.ts';

export const CLE_RECLAMATION_REGLEE = 'reclamation_reglee'; // journal_reglages : avant `cree`, après `leve`, motif `ticket <id>`
// Tickets dont une personne constate la fin (core/suivi-reclamation.ts) : réexport pour les appelants du magasin.
export { CODES_REGLABLES };
// Exceptions écrites sur un ticket (clé `ticket:<id>:…`) que « Réclamation réglée » règle avec lui.
export const MOTIFS_DU_TICKET: readonly string[] = [
  'mail_futurlog_a_lire', 'reclamation_colis_livre', ...MOTIFS_CONSTAT_LU_EXCEPTION,
  // Relances Futurlog (2026-11-30) : réglée par l'équipe, la réclamation emporte ses exceptions de relance.
  'relance_futurlog_ambigue', 'relance_futurlog_refusee', 'relance_futurlog_sans_reponse', 'relance_futurlog_rendu_impossible',
]; // + constats lus que le service n'a pas pu faire (V3a)

// F7-REGLABLE-GESTE-OUVERT (corrections de la vague 5) : un F7 dont le geste d'adresse réel n'est pas conclu (store/gestes.ts gesteDuTicketEnCoursSql) se lève
// avec l'issue de ce geste (jobs/actions.ts) : le clic est refusé (`geste_en_cours`), rien n'est écrit, la réclamation reste ouverte (dossier jamais clos à J+31).
// Corrections de la vague 6 : même règle pour un F6 et son geste d'annulation.
export async function reglerReclamation(db: Db, d: { auteur: string; dossierId: number; ticketId: number; verifie: boolean }): Promise<'leve' | 'plus_ouvert' | 'geste_en_cours'> {
  const auteur = exigerAuteur(d.auteur);
  if (!d.verifie) throw new RefusReglage('verification_requise');
  return db.transaction(async (tx) => {
    // Ticket verrouillé : deux clics ne lèvent et ne journalisent qu'une fois.
    const [t] = await tx.select({ id: tickets.id }).from(tickets)
      .where(and(eq(tickets.id, d.ticketId), eq(tickets.dossierId, d.dossierId), eq(tickets.statut, 'cree'), inArray(tickets.codeAction, [...CODES_REGLABLES]))).for('update');
    if (t === undefined) return 'plus_ouvert';
    // Revue adverse de la vague 7 : la garde du geste se relit dans une instruction À PART, après le verrou. Sous READ COMMITTED, un sous-select de l'instruction
    // qui a attendu le verrou garde l'instantané d'avant l'attente : il ne voyait pas le renvoi préparé par le constat lu qui tenait le ticket (store/constats-lus.ts).
    const [g] = await tx.select({ gesteEnCours: gesteDuTicketEnCoursSql }).from(tickets).where(eq(tickets.id, t.id));
    if (g?.gesteEnCours !== false) return 'geste_en_cours';
    const leves = await leverReclamation(tx, { dossierId: d.dossierId, ids: [t.id], detail: 'constat_equipe', le: new Date() });
    if (leves.length === 0) return 'plus_ouvert';
    await tx.insert(journalReglages).values({ auteur, cle: CLE_RECLAMATION_REGLEE, avant: 'cree', apres: 'leve', motif: `ticket ${t.id}` });
    // Revue de l'intégration (2026-11-21) : les exceptions de ce ticket (réponse de Futurlog à lire, colis livré) sont réglées par ce constat, même transaction.
    await reglerExceptionsDuTicket(tx, { auteur, ticketId: t.id, motifs: MOTIFS_DU_TICKET });
    return 'leve';
  });
}

// --- Colis livré pendant une réclamation (lot B, h12/auto-futurlog.md D-F2 a, §3 `suivi_reclamation_livre`) ---
// Appelé par jobs/actions.ts traiterGestes, à chaque passage non rejeu. Candidats : tickets F1 `cree` d'un dossier dont la commande est relue à 90
// (observations_colis, écrites par le passage), sans exception déjà écrite pour ce ticket. Pour chacun, une transaction, ticket verrouillé : faits
// relus (état et sa date, T2 parti sur la décision du ticket, réponse de Futurlog à lire, conversation gelée, position réglée), puis suiteDuSuivi.
//  - `lever` : leverReclamation (`colis_livre`), sans e-mail ; la date d'inactivité du dossier part de la levée (clos trente jours plus tard) ;
//  - `exception` : `reclamation_colis_livre` sur le fil de la décision du ticket, clé `ticket:<id>:colis_livre` (préfixe de l'exécuteur, une seule fois).
// Rien n'est écrit dehors. Une position illisible vaut `equipe` (jamais une levée sur une valeur douteuse). « T2 parti » : l'envoi T2 de la décision
// qui a ouvert le ticket (planifié avant le ticket, donc jamais comparé à sa date). « À lire » : tout mail de Futurlog du ticket reçu après lui, hors accusé `recue`. Corrections de la vague 6 : sans clause « mail consommé » (celle de
// store/vue-client.ts `mailsALire`) : un constat lu ne vaut que sur F2 ou F7 (core/futurlog-mail.ts statutRetenu), un F1 ne reçoit jamais de décision `aucune_action`.
const cleColisLivre = (ticketId: number): string => `ticket:${ticketId}:colis_livre`;
export async function suivreReclamationsLivrees(db: Db, ctx: { passageId: number; versionRouteur: string }): Promise<{ leves: number; exceptions: number }> {
  const candidats = await db.select({ id: tickets.id }).from(tickets)
    .innerJoin(observationsColis, eq(observationsColis.commande, tickets.commande))
    .where(and(eq(tickets.codeAction, 'F1'), eq(tickets.statut, 'cree'), sql`${tickets.dossierId} is not null`, eq(observationsColis.etat, ETAT_LIVRE),
      sql`not exists (select 1 from ${decisions} x where x.message_gmail = 'ticket:' || ${tickets.id} || ':colis_livre')`))
    .orderBy(tickets.id);
  const compte = { leves: 0, exceptions: 0 };
  for (const { id } of candidats) {
    const suite = await db.transaction(async (tx) => {
      const [t] = await tx.select({
        id: tickets.id, dossierId: tickets.dossierId, creeLe: tickets.creeLe, filId: decisions.filId, demandeurHache: decisions.demandeurHache,
        etat: observationsColis.etat, etatDepuis: observationsColis.etatDepuis,
        t2Envoye: sql<boolean>`exists (select 1 from "envois" e where e.decision_id = ${tickets.decisionId} and e.code_message = 'T2' and e.statut = 'envoye')`,
        mailALire: sql<boolean>`exists (select 1 from "mails_futurlog" m where m.dossier_id = ${tickets.dossierId} and m.ticket_futurlog = ${tickets.ticketFuturlog} and m.statut <> 'recue' and m.recu_le > ${tickets.creeLe})`,
      }).from(tickets).innerJoin(decisions, eq(decisions.id, tickets.decisionId)).innerJoin(observationsColis, eq(observationsColis.commande, tickets.commande))
        .where(and(eq(tickets.id, id), eq(tickets.statut, 'cree'))).for('update', { of: tickets });
      if (t === undefined || t.dossierId === null) return 'rien' as const;
      const [p] = await requeteParametre(tx, CLE_SUIVI_LIVRE);
      let position: PositionSuiviLivre;
      try {
        position = suiviLivreDeValeur(p?.valeur ?? null);
      } catch {
        position = 'equipe';
      }
      const gelee = (await lireConversation(tx, t.dossierId))?.etat.gelee ?? false;
      const s = suiteDuSuivi({ etat: t.etat, etatDepuis: t.etatDepuis, ticketCreeLe: t.creeLe, t2Envoye: t.t2Envoye, mailALire: t.mailALire, gelee, position });
      if (s === 'lever') {
        const leves = await leverReclamation(tx, { dossierId: t.dossierId, ids: [t.id], detail: 'colis_livre', le: new Date() });
        return leves.length === 1 ? s : 'rien' as const;
      }
      if (s === 'exception') {
        await ecrireDecision(tx, {
          passageId: ctx.passageId, filId: t.filId, messageGmail: cleColisLivre(t.id), versionRouteur: ctx.versionRouteur,
          sortie: exceptionHorsRouteur('reclamation_colis_livre', 'Série 5, demande réglée par l\'état'), A: null, B: null, tokens: null, demandeurHache: t.demandeurHache, numerosExtraits: [],
        });
      }
      return s;
    });
    if (suite === 'lever') compte.leves += 1;
    if (suite === 'exception') compte.exceptions += 1;
  }
  return compte;
}
