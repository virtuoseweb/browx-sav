// Job d'échéance des conversations (lot 3, tranche 3c ; décision H7 : une seule relance ; H10 c : aucune échéance vers Futurlog).
// Joue, pour chaque conversation dont l'échéance est passée (attente de la cliente, non gelée : store/conversations.ts echeancesDues), la règle pure
// core/conversation.ts echeance : relance unique, puis fin d'attente selon le réglage (clore, ou l'équipe reprend), jamais de clôture quand Brow.X garde
// un colis ou de l'argent. Le job n'écrit jamais dans `dossiers` ; une relance due est journalisée (issue `prevu`) dans etapes_conversation, à clé
// unique par échéance (rejouer le job ne double rien). Une attente de Futurlog n'est jamais lue ici. Branché au passage (jobs/passage.ts main, après les
// décisions et les envois dus, jamais en rejeu ni pour un fil ou une campagne) sous l'interrupteur `echeances_actives`, coupé par défaut.
// Lot L4 (h12/auto-conversation.md, D-C6, D-C7, suite P10-ECHEANCE-A-TRAITER), seulement quand le passage se donne (`o.passage` : son id, sa version du
// routeur, la boîte SAV) :
//  - RELANCE RÉELLE, sous le réglage `relance_cliente` (core/gestes-positions.ts, coupé par défaut, `auto` réservé à l'administration) : après une
//    question DU ROUTEUR (T4, T6, T7, T16 : relances T24 et T27), la relance est planifiée dans `envois` (une ligne, copiée de la question envoyée du
//    dossier, jamais vers Futurlog), dans la transaction qui journalise la ligne `prevu`. Son envoi relit tout sous le verrou (store/conversations.ts
//    reserverRelance) ; seul l'envoi parti écrit l'état d'après relance (produireRelance), d'où la seconde échéance et la fin d'attente réglée
//    (`cloture_apres_relance_jours_ouvres`, `fin_attente_sans_reponse`). Les relances des questions du catalogue (T25, T26, T72, T27 après T23)
//    restent journalisées en ombre.
//  - LIGNE À TRAITER : une conversation rendue à l'équipe par l'échéance (sans réponse, relance non validée, garde de fin d'attente) écrit une décision
//    d'exception à la clé `echeance:<dossier>:<échéance>`, que la file « à traiter » montre (store/tableau.ts requeteExceptions). Pas pour une réponse
//    arrivée ailleurs ni un fil HUMAIN : la réponse a sa propre décision, ou l'équipe tient déjà le fil.
// Sans `o.passage` (aujourd'hui : jobs/passage.ts echeancesDuPassage ne le transmet pas encore, lot L5) : ombre seule, comme avant. Une relance d'ombre
// n'écrit rien dans `conversations` (ECHEANCE-OMBRE-ETAT) : elle reste due jusqu'à une réponse ailleurs, un fil HUMAIN ou la seconde échéance qu'elle
// aurait ouverte, où l'équipe reprend (clé `echeance:<date>:fin`, jamais de clôture après une relance jamais partie).
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { cleEvenement, echeance, finApresRelanceSimulee, sujetEnvoi, VERSION_CONVERSATION } from '../core/conversation.ts';
import type { Delais, FaitsEcheance } from '../core/conversation.ts';
import { CLE_RELANCE_CLIENTE, deuxPositionsDeValeur } from '../core/gestes-positions.ts';
import { fichierDuModele } from '../core/modeles.ts';
import type { CodeModele } from '../core/modeles.ts';
import { MODELES } from '../core/route/types.ts';
import type { CodeMessage } from '../core/route/types.ts';
import { nouveauMessageId } from '../connectors/gmail-adresses.ts';
import type { Db } from '../store/db.ts';
import { documentDeLEnvoi } from '../store/document-redaction.ts';
import { ligneDecision, requetePlanifierRelance } from '../store/db.ts';
import { faitsEcheanceEnBase, journaliserEtape, lireConversation, lireDelais, echeancesDues, poserConversation } from '../store/conversations.ts';
import type { ConversationLue } from '../store/conversations.ts';
import { codesValides } from '../store/modeles.ts';
import { decisions, dossiers, dossiersFils, envois, parametres } from '../store/schema.ts';
import { etapesConversation } from '../store/schema-conversations.ts';
import { exceptionHorsRouteur } from './entree.ts';

type Lecteur = Pick<Db, 'select'>;
type Ecrivain = Pick<Db, 'select' | 'insert' | 'update'>;

// Réexport : la règle vit dans store/conversations.ts (lue aussi par la réservation d'une relance, sous le verrou).
export const faitsEnBase = faitsEcheanceEnBase;

// Motif de la ligne à traiter (P10-ECHEANCE-A-TRAITER) ; la raison fine (sans réponse, relance non validée, garde) reste au journal de la conversation.
export const MOTIF_ECHEANCE_EQUIPE = 'echeance_sans_reponse';
const MOTIFS_A_TRAITER = ['attente_sans_reponse', 'relance_non_validee', 'garde_fin_attente'] as const;

export interface PassageEcheances { id: number; versionRouteur: string; boite: string }

// Dernière question envoyée du dossier (code attendu par la conversation) : source de la relance et fil de la ligne à traiter.
async function questionEnvoyee(tx: Lecteur, c: ConversationLue) {
  if (c.etat.modeleAttendu === null) return undefined;
  const [q] = await tx.select({
    decisionId: envois.decisionId, filId: envois.filId, messageGmail: envois.messageGmail, commande: envois.commande, demandeurHache: envois.demandeurHache,
    prenomHache: envois.prenomHache,
  }).from(envois).where(and(eq(envois.dossierId, c.dossierId), or(eq(envois.codeMessage, c.etat.modeleAttendu as CodeMessage), sql`${documentDeLEnvoi} = ${c.etat.modeleAttendu}`), eq(envois.statut, 'envoye')))
    .orderBy(desc(envois.envoyeLe), desc(envois.id)).limit(1);
  return q;
}

// Relance planifiée (D-C6) : une ligne `planifie`, dossier de la conversation, au plus tôt maintenant ; aucune ligne source ou ligne déjà là (une T24
// par fil, contrainte envois_fil_code) : false, la ligne `prevu` reste et l'équipe reprend à la seconde échéance.
async function planifierRelance(tx: Ecrivain, c: ConversationLue, code: string, maintenant: Date, p: PassageEcheances): Promise<boolean> {
  const q = await questionEnvoyee(tx, c);
  if (q === undefined) return false;
  const r = await requetePlanifierRelance(tx, {
    passageId: p.id, decisionId: q.decisionId, filId: q.filId, messageGmail: q.messageGmail, codeMessage: code as CodeMessage, modele: fichierDuModele(code as CodeModele),
    messageId: nouveauMessageId(p.boite), demandeurHache: q.demandeurHache, commande: q.commande, prenomHache: q.prenomHache, auPlusTot: maintenant,
    transporteur: null, colis: null, dossierId: c.dossierId,
  });
  return r.length === 1;
}

// Ligne à traiter (P10-ECHEANCE-A-TRAITER) : décision d'exception hors routeur, sur le fil de la question (sinon un fil du dossier), à la date de la base.
async function ecrireATraiter(tx: Ecrivain, c: ConversationLue, p: PassageEcheances): Promise<boolean> {
  const q = await questionEnvoyee(tx, c);
  const [f] = q !== undefined ? [{ filId: q.filId }] : await tx.select({ filId: dossiersFils.filId }).from(dossiersFils).where(eq(dossiersFils.dossierId, c.dossierId)).orderBy(dossiersFils.filId).limit(1);
  if (f === undefined) return false;
  const [d] = await tx.select({ hache: dossiers.demandeurHache, commande: dossiers.commande }).from(dossiers).where(eq(dossiers.id, c.dossierId));
  const sortie = exceptionHorsRouteur(MOTIF_ECHEANCE_EQUIPE, 'H7, fin d\'attente');
  const ligne = ligneDecision({
    passageId: p.id, filId: f.filId, messageGmail: `echeance:${c.dossierId}:${c.etat.echeanceLe}`, versionRouteur: p.versionRouteur,
    sortie: { ...sortie, diagnostic: { ...sortie.diagnostic, numeroRetenu: d?.commande ?? null } }, A: null, B: null, tokens: null, demandeurHache: d?.hache ?? null, numerosExtraits: [],
  });
  const r = await tx.insert(decisions).values({ ...ligne, dossierId: c.dossierId }).onConflictDoNothing().returning({ id: decisions.id });
  return r.length === 1;
}

export interface BilanEcheances {
  lues: number; relances: number; equipe: number; closes: number; deja: number;
  relancesPlanifiees: number; relancesNonPlanifiees: number; aTraiter: number; // lot L4, seulement avec `o.passage`
}

// `faitsDe` : injectable pour les tests de règle ; par défaut les faits en base (store/conversations.ts faitsEcheanceEnBase).
export async function jouerEcheances(
  db: Db, maintenant: Date,
  o: { delais?: Delais; faitsDe?: (tx: Lecteur, c: ConversationLue, valides: ReadonlySet<string>) => Promise<FaitsEcheance>; passage?: PassageEcheances } = {},
): Promise<BilanEcheances> {
  const delais = o.delais ?? await lireDelais(db);
  const faitsDe = o.faitsDe ?? faitsEnBase;
  const valides = await codesValides(db);
  // Réglage relu à chaque passage ; valeur inconnue : la lecture lève (arrêt, jamais une relance devinée).
  const [rc] = await db.select({ valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [CLE_RELANCE_CLIENTE]));
  const relanceReelle = o.passage !== undefined && deuxPositionsDeValeur(CLE_RELANCE_CLIENTE, rc?.valeur ?? null) === 'auto';
  const bilan: BilanEcheances = { lues: 0, relances: 0, equipe: 0, closes: 0, deja: 0, relancesPlanifiees: 0, relancesNonPlanifiees: 0, aTraiter: 0 };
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
      // ECHEANCE-OMBRE-ETAT : ce job n'envoie rien ; l'état d'après relance (relance comptée, nouvelle échéance) n'est donc PAS écrit ici : la relance
      // vit dans le journal (ligne `prevu` ci-dessus), la conversation garde son échéance, et les passages suivants la retrouvent `deja` (clé unique par
      // échéance). Relance réelle (lot L4) : la ligne planifiée part par l'exécuteur, qui reprend cette ligne `prevu` (store/conversations.ts
      // produireRelance) et écrit seul l'état d'après relance.
      // Une fin d'attente (clore, équipe) ne suppose aucun envoi : elle est écrite. Après une relance d'ombre, jamais de clôture
      // (core/conversation.ts finApresRelanceSimulee) : l'équipe reprend.
      if (r.issue === 'relance') {
        bilan.relances++;
        // Relance réelle (D-C6) : seulement après une question du routeur (T4, T6, T7, T16) ; une question du catalogue garde sa relance en ombre.
        if (relanceReelle && c.etat.modeleAttendu !== null && Object.hasOwn(MODELES, c.etat.modeleAttendu)) {
          if (await planifierRelance(tx, c, r.code, maintenant, o.passage!)) bilan.relancesPlanifiees++; else bilan.relancesNonPlanifiees++;
        }
        return;
      }
      if (!(await poserConversation(tx, c.dossierId, r.etat, c.version))) throw new Error('conversation modifiée sous verrou');
      if (r.issue === 'clore') bilan.closes++; else bilan.equipe++;
      if (r.issue === 'equipe' && o.passage !== undefined && (MOTIFS_A_TRAITER as readonly string[]).includes(r.motif) && await ecrireATraiter(tx, c, o.passage)) bilan.aTraiter++;
    });
  }
  return bilan;
}
