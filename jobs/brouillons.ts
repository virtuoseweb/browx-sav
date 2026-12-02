// Mode brouillon (tests réels pilotés, Simon, 2026-11-10) : implémentation du point d'extension apresDecision de jobs/passage.ts.
// Pour chaque décision dont la route idéale porte un modèle (même bloqué aujourd'hui : on veut tout voir), le modèle est rendu
// (core/modeles.ts) et posé en brouillon Gmail adressé à la boîte SAV elle-même, dans le fil d'origine
// (connectors/gmail-brouillons.ts) ; jamais envoyé. Les tickets F1 à F5 de la route sont seulement rendus et enregistrés
// (tickets_simules) : aucun appel Futurlog, ce module n'importe pas le connecteur du support.
// La ligne `brouillons` est écrite avant drafts.create puis complétée (C16) : jobs/nettoyer.ts ne connaît que la base ;
// une création sans résultat connu garde un détail « creation_… » et un id null.
// Base : identifiants, codes, noms de fichiers et empreinte du corps (HMAC à clé) seulement ; le texte rendu ne va qu'au brouillon.
// Journal : id de fil haché.
// Contenu des modèles (lot L5a) : relu à chaque rendu par la source `modeles` (version active en base, sinon fichier : store/modeles.ts) ;
// une version en base invalide lève ErreurModele comme un fichier invalide, jamais un repli vers le fichier.
import { eq } from 'drizzle-orm';
import {
  CODES_TICKET, ErreurModele, FICHIERS_TICKETS, estCodeNouveau, fichierMessage, lireMd, lirePiece, nomDuTransporteur, numeroDeColis, rendreMessageDe, rendreNouveauDe, rendreTicketDe, sourceFichiers,
} from '../core/modeles.ts';
import type { CodeNouveau } from '../core/catalogue-modeles.ts';
import { nomDuPays } from '../core/route/sources.ts';
import type { CodeTicket, Rendu, SourceModeles, VariablesMessage } from '../core/modeles.ts';
import { composerMessage } from '../core/fusion.ts';
import { lienSuiviConforme } from '../core/route/lien-suivi.ts';
import { dateLivraisonCitable } from '../core/suivi-transporteur.ts';
import type { CodeAction, CodeMessage } from '../core/route/types.ts';
import { corpsDuBrouillon, creerBrouillon, empreinteTexte, sansNosBrouillons } from '../connectors/gmail-brouillons.ts';
import type { DemandeBrouillon } from '../connectors/gmail-brouillons.ts';
import { ErreurGmail, accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { hacherId } from '../eval/extract.ts';
import { erreurCourte } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { sourceModelesReelle } from '../store/modeles.ts';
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
    // T11, T12 : même validateur que le routeur ; une décision rendue sans lien conforme n'existe pas (le routeur l'a refusée).
    lien_suivi: ((l) => (l.ok ? l.lien : null))(lienSuiviConforme(c.commande?.colisSuivi)),
    // MODELES-MANQUANTS-1202 (reste de SUIVI-COLIS-1202) : T150 datée seulement (motif `colis_livre_date_lue`), date de livraison PASSÉE lue chez le
    // transporteur, jugée à l'instant de la décision (dateLivraisonCitable : jamais une date à venir). Sans entrée ni suivi lu : null, le texte sans date.
    livre_le: c.sortie.codeMessage === 'T150' && c.sortie.motif === 'colis_livre_date_lue' && c.entree != null
      ? dateLivraisonCitable(c.commande?.suiviTransporteur, new Date(c.entree.contexte.maintenant)) : null,
    // SUIVI-SANS-LIEN-1202 : T184 à T187 seulement, nom du transporteur (table fermée d'après le code commun à tous les colis) et n° de suivi du colis unique,
    // donnés par Futurlog ; sinon null, la phrase du fichier n'existe pas. Jamais le message, jamais une adresse.
    nom_transporteur: ['T184', 'T185', 'T186', 'T187'].includes(c.sortie.codeMessage ?? '') ? nomDuTransporteur(c.commande?.carrierCode) : null,
    numero_colis: ['T184', 'T185', 'T186', 'T187'].includes(c.sortie.codeMessage ?? '') ? numeroDeColis(c.commande?.colisSuivi) : null,
    // COLIS-BLOQUE-RUPTURE-1202 : T38 seulement, titre du produit du fait « stock du produit » lu en rupture (jamais le message) ; sinon null, aucun texte.
    nom_produit: c.sortie.codeMessage === 'T38' && c.entree?.contexte.stockProduit?.etat === 'rupture' ? c.entree.contexte.stockProduit.titre : null,
  };
}

// Ticket rendu à partir des seules données lues : n° du cas, colis unique de la dernière entrée Futurlog. Les variables
// saisies par l'humain (date et signature de F3, articles de F2, n° du ticket des relances) manquent : variable_manquante.
// `md` : contenu actif du modèle (base ou fichier) ; absent, le fichier.
export function rendreTicketSimule(code: CodeTicket, commande: string, expeditions: ExpeditionFuturlog[], md?: string): { rendu: Rendu } | { erreur: string } {
  const colis = expeditions.at(-1)?.colis ?? [];
  const seul = colis.length === 1 ? colis[0]! : null;
  try {
    const contenu = md ?? lireMd(FICHIERS_TICKETS[code]);
    return { rendu: rendreTicketDe(code, contenu, { numero_commande: commande, numero_suivi: seul?.numeroSuivi, transporteur: seul?.transporteur }) };
  } catch (e) {
    if (e instanceof ErreurModele) return { erreur: e.detail };
    throw e;
  }
}

// F8 (relance du F1, core/relance-futurlog.ts) n'est jamais une action du routeur : il ne passe que par la relance de l'exécuteur.
const estTicket = (a: CodeAction): a is Exclude<CodeTicket, 'F8'> => (CODES_TICKET as readonly string[]).includes(a);

export function creerApresDecision(o: {
  depot: DepotBrouillons;
  outils: OutilsBrouillons;
  plafond?: number;
  journal?: (ligne: string) => void;
  modeles?: SourceModeles; // branchement réel : store/modeles.ts (base, sinon fichier) ; absent : fichiers seuls
}): (c: ContexteDecision) => Promise<void> {
  const journal = o.journal ?? console.log;
  const plafond = o.plafond ?? PLAFOND_BROUILLONS;
  const modeles = o.modeles ?? sourceFichiers;
  let appels = 0;

  // Sortie fusionnée (deux vraies demandes, ou accusé de signalement et réponse de fond : `diagnostic.fusion.codes`, FUSION-ENVOI-COMPOSE) : le texte est
  // la composition des deux modèles (core/fusion.ts composerMessage : une salutation, les deux corps, une formule de fin, une signature). Jamais un seul des
  // deux : une composition impossible (un modèle qui n'est pas signé, un corps vide) est une erreur nommée `fusion_non_composable`, la sortie reste à l'équipe.
  async function rendreFusion(c: ContexteDecision, codes: readonly [CodeMessage, CodeMessage]): Promise<Rendu | null> {
    const variables = variablesMessage(c);
    // Un accusé de signalement (T140 à T143) est un code nouveau du catalogue : même rendu que jobs/actions.ts (prénom et n° de commande, pays de livraison).
    const rendre = async (code: CodeMessage): Promise<Rendu> => estCodeNouveau(code)
      ? rendreNouveauDe(code as unknown as CodeNouveau, await modeles(code as unknown as CodeNouveau), {
        prenom: variables.prenom ?? null, numero_commande: variables.numero_commande ?? null, pays_livraison: nomDuPays(c.commande?.pays),
      })
      : rendreMessageDe(code, await modeles(code), variables);
    const a = await rendre(codes[0]);
    const b = await rendre(codes[1]);
    const corps = composerMessage(a.corps, b.corps);
    if (corps === null) return null;
    const vues = new Set(a.pieces.map((p) => p.nom));
    return {
      ...a, fichier: `${a.fichier} + ${b.fichier}`, empreinteModele: `${a.empreinteModele}+${b.empreinteModele}`, corps,
      pieces: [...a.pieces, ...b.pieces.filter((p) => !vues.has(p.nom))],
    };
  }

  async function brouillon(c: ContexteDecision, code: CodeMessage): Promise<void> {
    const base = { passageId: c.passageId, decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, codeMessage: code, modele: fichierMessage(code) };
    const sans = (statut: StatutBrouillon, detail: string) => o.depot.ajouterBrouillon({ ...base, statut, detail });
    let rendu: Rendu;
    let pieces: DemandeBrouillon['pieces'];
    try {
      // Une lecture en base en échec lève (ce n'est pas une ErreurModele) : jamais le fichier à la place.
      const fusion = c.sortie.diagnostic.fusion?.codes;
      if (fusion === undefined) rendu = rendreMessageDe(code, await modeles(code), variablesMessage(c));
      else {
        const compose = await rendreFusion(c, fusion);
        if (compose === null) {
          await sans('erreur', 'fusion_non_composable');
          return;
        }
        rendu = compose;
      }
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
    // L'empreinte du contenu du modèle rendu (base ou fichier) part aussi : quel texte a été rendu, même si une version change en cours de passage.
    const id = await o.depot.ajouterBrouillon({ ...base, statut: 'erreur', detail: 'creation_en_cours', empreinte, modeleEmpreinte: rendu.empreinteModele });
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

  async function ticket(c: ContexteDecision, code: Exclude<CodeTicket, 'F8'>): Promise<void> {
    const commande = numeroDuCas(c);
    if (commande === null) {
      journal(`fil ${hacherId(c.filId)} : ticket ${code} simulé sans commande, non enregistré`);
      return;
    }
    let r: ReturnType<typeof rendreTicketSimule>;
    try {
      r = rendreTicketSimule(code, commande, c.expeditions, await modeles(code));
    } catch (e) {
      if (!(e instanceof ErreurModele)) throw e; // fichier illisible : comme un rendu impossible ; base en échec : relancée
      r = { erreur: e.detail };
    }
    // modele null : rendu impossible (variable manquante) ; le rapport re-rend le ticket et donne la raison.
    await o.depot.ticketSimule({
      passageId: c.passageId, decisionId: c.decisionId, codeAction: code, commande, modele: 'rendu' in r ? FICHIERS_TICKETS[code] : null,
      pieces: code === 'F2' || code === 'F3' ? c.entree?.piecesJointes ?? 0 : 0, modeleEmpreinte: 'rendu' in r ? r.rendu.empreinteModele : null,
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

// Outils du mode brouillon sur une base réelle (H0.1) : un faux les remplace dans les parcours de bout en bout.
export function brouillonsSurOutils(db: Db, o: OutilsBrouillons, journal?: (ligne: string) => void): (c: ContexteDecision) => Promise<void> {
  return creerApresDecision({
    depot: depotReel(db), journal, modeles: sourceModelesReelle(db),
    outils: o,
  });
}

export async function brouillonsReels(
  db: Db, c: { boite: string; refreshToken: string; clientId: string; clientSecret: string }, journal?: (ligne: string) => void,
): Promise<(c: ContexteDecision) => Promise<void>> {
  const token = await accessToken(c.refreshToken, c.clientId, c.clientSecret);
  const config = { token, boite: c.boite };
  return brouillonsSurOutils(db, { lireFil: (id) => getThread(token, id), creer: (d) => creerBrouillon(config, d) }, journal);
}
