// Job d'échéance des conversations (lot 3, tranche 3c ; décision H7 : une seule relance ; H10 c : aucune échéance vers Futurlog).
// Joue, pour chaque conversation dont l'échéance est passée (attente de la cliente, non gelée : store/conversations.ts echeancesDues), la règle pure
// core/conversation.ts echeance : relance unique, puis fin d'attente selon le réglage (clore, ou l'équipe reprend), jamais de clôture quand Brow.X garde
// un colis ou de l'argent. EN OMBRE : le job n'écrit JAMAIS dans `envois` ni dans `dossiers` ; une relance due est seulement journalisée (issue `prevu`)
// dans etapes_conversation, à clé unique par échéance (rejouer le job ne double rien). Une attente de Futurlog n'est jamais lue ici. Branché au passage
// (jobs/passage.ts main, après les décisions et les envois dus, jamais en rejeu ni pour un fil ou une campagne) sous l'interrupteur `echeances_actives`,
// coupé par défaut (store/conversations.ts echeancesOuvertes). L'envoi réel d'une relance reste une suite (tasks/todo.md ECHEANCE-RELANCE-ENVOI) ;
// d'ici là une relance due n'écrit rien dans `conversations` (ECHEANCE-OMBRE-ETAT) : elle reste due jusqu'à une réponse ailleurs, un fil HUMAIN ou la
// seconde échéance qu'elle aurait ouverte, où l'équipe reprend (clé `echeance:<date>:fin`, jamais de clôture après une relance jamais partie).
import { and, eq, gt, inArray, notInArray, or, sql } from 'drizzle-orm';
import { cleEvenement, echeance, finApresRelanceSimulee, sujetEnvoi, VERSION_CONVERSATION } from '../core/conversation.ts';
import type { Delais, FaitsEcheance } from '../core/conversation.ts';
import type { Db } from '../store/db.ts';
import { journaliserEtape, lireConversation, lireDelais, echeancesDues, poserConversation } from '../store/conversations.ts';
import type { ConversationLue } from '../store/conversations.ts';
import { codesValides } from '../store/modeles.ts';
import { dossiers, dossiersFils, envois, envoisManuels, fils, tickets } from '../store/schema.ts';
import { etapesConversation } from '../store/schema-conversations.ts';
import { RELANCE_DE } from '../core/conversation.ts';

type Lecteur = Pick<Db, 'select'>;

// Faits lus en base pour une conversation échue. `garde` : une réclamation Futurlog créée sur le dossier, ou une commande rattachée au dossier : l'état
// de la commande (payée ni livrée, ni remboursée…) n'est pas encore lu ici, donc une commande connue vaut garde (jamais de clôture sur une supposition ;
// suite GARDE-FAITS-COMMANDE). Seul un dossier sans commande ni réclamation peut être clos à la fin d'attente.
export async function faitsEnBase(db: Lecteur, c: ConversationLue, valides: ReadonlySet<string>): Promise<FaitsEcheance> {
  const demande = c.etat.demandeLe === null ? null : new Date(c.etat.demandeLe);
  const filsDuDossier = db.select({ filId: dossiersFils.filId }).from(dossiersFils).where(eq(dossiersFils.dossierId, c.dossierId));
  const [d] = await db.select({ hache: dossiers.demandeurHache, commande: dossiers.commande }).from(dossiers).where(eq(dossiers.id, c.dossierId));
  // Tous les fils du même demandeur, tous dossiers confondus (conception §4, échéance, point 2) ; demandeur inconnu : les fils du dossier.
  const memeDemandeur = d?.hache === null || d === undefined
    ? filsDuDossier
    : db.select({ filId: dossiersFils.filId }).from(dossiersFils).innerJoin(dossiers, eq(dossiers.id, dossiersFils.dossierId)).where(eq(dossiers.demandeurHache, d.hache));
  // G7 : un fil HUMAIN du même demandeur (l'équipe tient l'échange, ici ou dans un autre dossier) : aucune relance.
  const [humain] = await db.select({ id: fils.id }).from(fils).where(and(inArray(fils.id, memeDemandeur), eq(fils.etat, 'HUMAIN'))).limit(1);
  // G6 : un message après la demande sur un fil du même demandeur, QUEL QU'EN SOIT L'AUTEUR (la cliente, l'équipe dans Gmail, le service ailleurs) annule
  // la relance. Seule exception : le dernier message du service sur un fil DE CE DOSSIER, qui peut être la question elle-même (envoyée juste après
  // demandeLe par un futur producteur d'envoi) ; sans elle, chaque relance s'annulerait d'elle-même. Auteur inconnu : compté comme une réponse.
  const [rep] = demande === null ? [] : await db.select({ id: fils.id }).from(fils)
    .where(and(inArray(fils.id, memeDemandeur), gt(fils.dernierMessageLe, demande),
      or(sql`${fils.dernierAuteur} is distinct from 'service'`, notInArray(fils.id, filsDuDossier)))).limit(1);
  // G6-ENVOIS-LUS : un e-mail du service ou de l'équipe vers le même demandeur après la demande, parti ou en vol (planifié, prévu, ambigu), annule aussi la
  // relance, même si le fil n'est pas encore relu (fils.dernier_message_le en retard d'un passage). Lus : `envois` (réponses types) et `envois_manuels`
  // (messages de l'équipe, brouillon compris). Seule exception : l'envoi de la question attendue elle-même (son code, sur ce dossier).
  const [auto] = demande === null ? [] : await db.select({ id: envois.id }).from(envois)
    .where(and(inArray(envois.filId, memeDemandeur), inArray(envois.statut, ['planifie', 'prevu', 'envoye', 'ambigu']), sql`coalesce(${envois.envoyeLe}, ${envois.creeLe}) > ${demande.toISOString()}::timestamptz`,
      or(sql`${envois.codeMessage} is distinct from ${c.etat.modeleAttendu}::text`, sql`${envois.dossierId} is distinct from ${c.dossierId}::integer`))).limit(1);
  const [manuel] = demande === null ? [] : await db.select({ id: envoisManuels.id }).from(envoisManuels)
    .where(and(inArray(envoisManuels.filId, memeDemandeur), inArray(envoisManuels.statut, ['brouillon_prevu', 'planifie', 'prevu', 'envoye', 'ambigu']),
      sql`coalesce(${envoisManuels.envoyeLe}, ${envoisManuels.creeLe}) > ${demande.toISOString()}::timestamptz`)).limit(1);
  const [ticket] = await db.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.dossierId, c.dossierId), eq(tickets.statut, 'cree'))).limit(1);
  const code = c.etat.modeleAttendu === null ? undefined : RELANCE_DE[c.etat.modeleAttendu];
  return {
    reponseDepuis: rep !== undefined || auto !== undefined || manuel !== undefined,
    filHumain: humain !== undefined,
    relanceValidee: code !== undefined && valides.has(code),
    garde: ticket !== undefined || (d?.commande ?? null) !== null,
  };
}

export interface BilanEcheances { lues: number; relances: number; equipe: number; closes: number; deja: number }

// `faitsDe` : injectable pour les tests de règle ; par défaut les faits en base ci-dessus.
export async function jouerEcheances(
  db: Db, maintenant: Date,
  o: { delais?: Delais; faitsDe?: (tx: Lecteur, c: ConversationLue, valides: ReadonlySet<string>) => Promise<FaitsEcheance> } = {},
): Promise<BilanEcheances> {
  const delais = o.delais ?? await lireDelais(db);
  const faitsDe = o.faitsDe ?? faitsEnBase;
  const valides = await codesValides(db);
  const bilan: BilanEcheances = { lues: 0, relances: 0, equipe: 0, closes: 0, deja: 0 };
  for (const due of await echeancesDues(db, maintenant)) {
    bilan.lues++;
    await db.transaction(async (tx) => {
      // Relue dans la transaction, ligne verrouillée : la règle est jouée sur l'état relu (un gel ou une réponse arrivés entre la liste et ici l'emportent).
      await tx.execute(sql`select 1 from conversations where dossier_id = ${due.dossierId} for update`);
      const c = await lireConversation(tx, due.dossierId);
      if (c === null) return;
      const faits = await faitsDe(tx, c, valides);
      const cle = cleEvenement('echeance', c.etat.echeanceLe!);
      // ECHEANCE-OMBRE-ETAT : une relance de cette échéance déjà journalisée `prevu` (jamais partie, état inchangé) ; sa suite se joue sur une clé
      // distincte (`<clé>:fin`), sans quoi une réponse ailleurs, un fil HUMAIN ou la seconde échéance buteraient sur la ligne `prevu` et le dossier
      // ne serait jamais rendu à l'équipe.
      const [prevue] = await tx.select({ id: etapesConversation.id }).from(etapesConversation)
        .where(and(eq(etapesConversation.dossierId, c.dossierId), eq(etapesConversation.evenement, cle), eq(etapesConversation.issue, 'prevu'))).limit(1);
      const r = prevue === undefined ? echeance(c.etat, maintenant, faits, delais) : finApresRelanceSimulee(c.etat, maintenant, faits, delais);
      if (r.issue === 'aucune') { if (prevue !== undefined) bilan.deja++; return; }
      const evenement = prevue === undefined ? cle : cleEvenement('echeance', `${c.etat.echeanceLe!}:fin`);
      const neuve = await journaliserEtape(tx, {
        // Une relance porte le sujet de son échéance (sujetEnvoi sans message de la cliente) : l'index de 0045 la compte comme un envoi prévu.
        dossierId: c.dossierId, evenement, sujet: r.issue === 'relance' ? sujetEnvoi(null, evenement) : null, source: 'echeance', etapeAvant: c.etat.etape, etapeApres: r.etat.etape,
        codeModele: r.issue === 'relance' ? r.code : null, issue: r.issue === 'relance' ? 'prevu' : r.issue === 'clore' ? 'clos' : 'equipe', versionMoteur: VERSION_CONVERSATION,
      });
      if (!neuve) { bilan.deja++; return; }
      // ECHEANCE-OMBRE-ETAT : une relance n'est jamais partie (aucun envoi réel par ce job) ; l'état d'après relance (relance comptée, nouvelle
      // échéance) n'est donc PAS écrit dans `conversations` : la relance simulée vit dans le journal seul (ligne `prevu` ci-dessus), la conversation
      // garde son échéance, et les passages suivants la retrouvent `deja` (clé unique par échéance). Le jour où l'envoi d'une relance sera ouvert
      // (ECHEANCE-RELANCE-ENVOI), la relance reste due et son producteur reprend cette ligne `prevu` (comme produireEnvoi une ligne réservée).
      // Une fin d'attente (clore, équipe) ne suppose aucun envoi : elle est écrite. Après une relance d'ombre, jamais de clôture
      // (core/conversation.ts finApresRelanceSimulee) : l'équipe reprend.
      if (r.issue === 'relance') { bilan.relances++; return; }
      if (!(await poserConversation(tx, c.dossierId, r.etat, c.version))) throw new Error('conversation modifiée sous verrou');
      if (r.issue === 'clore') bilan.closes++; else bilan.equipe++;
    });
  }
  return bilan;
}
