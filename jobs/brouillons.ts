// Mode brouillon (tests réels pilotés, Simon, 2026-11-10) : implémentation du point d'extension apresDecision de jobs/passage.ts.
// Pour chaque décision dont la route idéale porte un modèle (même bloqué aujourd'hui : on veut tout voir), le modèle est rendu
// (core/modeles.ts) et posé en brouillon Gmail adressé à la boîte SAV elle-même, dans le fil d'origine
// (connectors/gmail-brouillons.ts) ; jamais envoyé. Les tickets F1 à F5 de la route sont seulement rendus et enregistrés
// (tickets_simules) : aucun appel Futurlog, ce module n'importe pas le connecteur du support.
// La ligne `brouillons` est écrite avant drafts.create puis complétée (C16) : jobs/nettoyer.ts ne connaît que la base ;
// une création sans résultat connu garde un détail « creation_… » et un id null.
// Base : identifiants, codes, noms de fichiers et empreinte du corps (HMAC à clé) seulement ; le texte rendu ne va qu'au brouillon.
// Journal : id de fil haché.
import { eq } from 'drizzle-orm';
import { CODES_TICKET, ErreurModele, FICHIERS_TICKETS, fichierMessage, lirePiece, rendreMessage, rendreTicket } from '../core/modeles.ts';
import type { CodeTicket, Rendu, VariablesMessage } from '../core/modeles.ts';
import type { CodeAction, CodeMessage } from '../core/route/types.ts';
import { corpsDuBrouillon, creerBrouillon, empreinteTexte, sansNosBrouillons } from '../connectors/gmail-brouillons.ts';
import type { DemandeBrouillon } from '../connectors/gmail-brouillons.ts';
import { ErreurGmail, accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { hacherId } from '../eval/extract.ts';
import { erreurCourte } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { brouillons, ticketsSimules } from '../store/schema.ts';
import type { StatutBrouillon } from '../store/schema.ts';
import type { ContexteDecision } from './passage.ts';

export { sansNosBrouillons };

// Appels drafts.create par passage au plus ; au-delà, une ligne « plafond_atteint » sans appel.
export const PLAFOND_BROUILLONS = 80;

export type LigneBrouillon = typeof brouillons.$inferInsert;
export interface MajBrouillon {
  statut: StatutBrouillon;
  brouillonGmailId?: string | null;
  filGmailCree?: string | null;
  detail?: string | null;
}

export interface DepotBrouillons {
  ajouterBrouillon(l: LigneBrouillon): Promise<number>;
  majBrouillon(id: number, maj: MajBrouillon): Promise<void>;
  ticketSimule(l: typeof ticketsSimules.$inferInsert): Promise<void>;
}

export interface OutilsBrouillons {
  lireFil(filId: string): Promise<FilGmail>; // relecture du fil : Message-ID et objet du dernier message client
  creer(d: DemandeBrouillon): Promise<{ id: string; threadId: string | null }>;
}

// N° du cas : celui retenu par le routeur, sinon celui du dossier (F2, F3 d'un dossier validé).
export const numeroDuCas = (c: ContexteDecision): string | null => c.sortie.diagnostic.numeroRetenu ?? c.entree?.fil.numeroDossier ?? null;

export function variablesMessage(c: ContexteDecision): VariablesMessage {
  return {
    prenom: c.sortie.prenom, // règle du prénom du routeur (R13 d) ; jamais le prénom Shopify brut
    numero_commande: numeroDuCas(c),
    variante: c.sortie.variante,
    transporteur: c.commande?.carrierCode ?? null,
    colis: c.commande?.etatsColis.length ?? 0,
  };
}

// Ticket rendu à partir des seules données lues : n° du cas, colis unique de la dernière entrée Futurlog. Les variables
// saisies par l'humain (date et signature de F3, articles de F2, n° du ticket des relances) manquent : variable_manquante.
export function rendreTicketSimule(code: CodeTicket, commande: string, expeditions: ExpeditionFuturlog[]): { rendu: Rendu } | { erreur: string } {
  const colis = expeditions.at(-1)?.colis ?? [];
  const seul = colis.length === 1 ? colis[0]! : null;
  try {
    return { rendu: rendreTicket(code, { numero_commande: commande, numero_suivi: seul?.numeroSuivi, transporteur: seul?.transporteur }) };
  } catch (e) {
    if (e instanceof ErreurModele) return { erreur: e.detail };
    throw e;
  }
}

const estTicket = (a: CodeAction): a is CodeTicket => (CODES_TICKET as readonly string[]).includes(a);

export function creerApresDecision(o: {
  depot: DepotBrouillons;
  outils: OutilsBrouillons;
  plafond?: number;
  journal?: (ligne: string) => void;
}): (c: ContexteDecision) => Promise<void> {
  const journal = o.journal ?? console.log;
  const plafond = o.plafond ?? PLAFOND_BROUILLONS;
  let appels = 0;

  async function brouillon(c: ContexteDecision, code: CodeMessage): Promise<void> {
    const base = { passageId: c.passageId, decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, codeMessage: code, modele: fichierMessage(code) };
    const sans = (statut: StatutBrouillon, detail: string) => o.depot.ajouterBrouillon({ ...base, statut, detail });
    let rendu: Rendu;
    let pieces: DemandeBrouillon['pieces'];
    try {
      rendu = rendreMessage(code, variablesMessage(c));
      pieces = rendu.pieces.map((p) => ({ nom: p.nom, type: p.type, contenu: lirePiece(p) }));
    } catch (e) {
      if (!(e instanceof ErreurModele)) throw e;
      await sans(e.code === 'variable_manquante' ? 'variable_manquante' : 'erreur', e.detail);
      return;
    }
    if (appels >= plafond) {
      await sans('erreur', 'plafond_atteint');
      return;
    }
    let fil: FilGmail;
    try {
      fil = await o.outils.lireFil(c.filId);
    } catch (e) {
      if (e instanceof ErreurGmail && (e.statut === 401 || e.statut === 403)) throw e;
      await sans('erreur', `lecture_fil:${e instanceof ErreurGmail ? e.code : erreurCourte(e)}`);
      return;
    }
    const message = fil.messages.find((m) => m.id === c.messageGmail);
    const messageId = message?.entetes['message-id']?.trim();
    if (!message || !messageId) {
      await sans('erreur', 'message_introuvable');
      return;
    }
    // Reste ainsi si la création n'a pas de résultat connu. L'empreinte du corps (jamais le texte) part avec la ligne :
    // jobs/nettoyer.ts l'exige avant toute suppression.
    const empreinte = empreinteTexte(corpsDuBrouillon(code, rendu.fichier, rendu.corps));
    const id = await o.depot.ajouterBrouillon({ ...base, statut: 'erreur', detail: 'creation_en_cours', empreinte });
    appels++;
    try {
      const r = await o.outils.creer({
        filId: c.filId, messageIdClient: messageId, objetOrigine: message.objet, code, fichier: rendu.fichier, texte: rendu.corps, pieces,
      });
      // Fil réel du brouillon gardé : un brouillon hors_fil envoyé ne se retrouve que là (jobs/nettoyer.ts).
      await o.depot.majBrouillon(id, {
        statut: 'cree', brouillonGmailId: r.id, filGmailCree: r.threadId, detail: r.threadId === c.filId ? null : 'hors_fil',
      });
    } catch (e) {
      // Coupure, réponse sans id, 5xx ou erreur inconnue : le brouillon existe peut-être (creation_ambigue, compté par
      // jobs/nettoyer.ts). Un 4xx ou un refus avant l'appel est sûr : aucun brouillon.
      const ambigu = !(e instanceof ErreurGmail) || e.code === 'creation_ambigue' || e.statut >= 500;
      const detail = `${ambigu ? 'creation_ambigue' : 'gmail'}:${e instanceof ErreurGmail ? e.code : erreurCourte(e)}`.slice(0, 200);
      await o.depot.majBrouillon(id, { statut: 'erreur', detail });
      journal(`fil ${hacherId(c.filId)} : brouillon ${code} en échec (${detail})`);
      if (e instanceof ErreurGmail && (e.statut === 401 || e.statut === 403)) throw e; // accès refusé : arrêt du passage
    }
  }

  async function ticket(c: ContexteDecision, code: CodeTicket): Promise<void> {
    const commande = numeroDuCas(c);
    if (commande === null) {
      journal(`fil ${hacherId(c.filId)} : ticket ${code} simulé sans commande, non enregistré`);
      return;
    }
    const r = rendreTicketSimule(code, commande, c.expeditions);
    // modele null : rendu impossible (variable manquante) ; le rapport re-rend le ticket et donne la raison.
    await o.depot.ticketSimule({
      passageId: c.passageId, decisionId: c.decisionId, codeAction: code, commande, modele: 'rendu' in r ? FICHIERS_TICKETS[code] : null,
      pieces: code === 'F2' || code === 'F3' ? c.entree?.piecesJointes ?? 0 : 0,
    });
  }

  return async (c) => {
    if (c.mode !== 'brouillon') return;
    if (c.sortie.codeMessage !== null) await brouillon(c, c.sortie.codeMessage);
    for (const a of c.sortie.actions) if (estTicket(a)) await ticket(c, a);
  };
}

// --- Branchement réel ---

export function depotReel(db: Db): DepotBrouillons {
  return {
    async ajouterBrouillon(l) {
      const [r] = await db.insert(brouillons).values(l).returning({ id: brouillons.id });
      return r!.id;
    },
    async majBrouillon(id, maj) {
      await db.update(brouillons).set(maj).where(eq(brouillons.id, id));
    },
    async ticketSimule(l) {
      await db.insert(ticketsSimules).values(l);
    },
  };
}

export async function brouillonsReels(
  db: Db, c: { boite: string; refreshToken: string; clientId: string; clientSecret: string }, journal?: (ligne: string) => void,
): Promise<(c: ContexteDecision) => Promise<void>> {
  const token = await accessToken(c.refreshToken, c.clientId, c.clientSecret);
  const config = { token, boite: c.boite };
  return creerApresDecision({
    depot: depotReel(db), journal,
    outils: { lireFil: (id) => getThread(token, id), creer: (d) => creerBrouillon(config, d) },
  });
}
