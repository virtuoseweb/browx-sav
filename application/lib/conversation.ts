// Dossier lu comme une conversation (docs/design.md §7, chronologie de dossier) : la chronologie de la base regroupée par tour. Un tour =
// un message reçu (messageGmail), ses décisions et leurs effets (envoi, brouillon, ticket, rattachés par decisionId). Tout ce qui arrive
// ensuite jusqu'au message suivant (alerte, message de l'équipe, campagne, effet dont la décision n'est pas lue, message Gmail sans décision)
// entre dans le tour, à son heure : le rail ne remonte jamais le temps (lib/conversation.spec.ts, monotonie). Le message de la boîte SAV qui
// porte une réponse envoyée (automatique ou de l'équipe) est rattaché à cet envoi, jamais montré une seconde fois. Fonction pure : chaque
// élément de la chronologie, et chaque message lu, apparaît exactement une fois.
import { suiteApres } from '../../store/exception-suite.ts';
import type { ElementChronologie } from '../../store/vue-client.ts';

export type DecisionLue = Extract<ElementChronologie, { genre: 'decision' }>;
export type Effet = Extract<ElementChronologie, { genre: 'envoi' | 'brouillon' | 'ticket' }>;
export type HorsTour = Exclude<ElementChronologie, DecisionLue>;

// Message Gmail lu, réduit à ce que le regroupement consulte (lib/lecture-directe.ts, MessageAffiche, plus le fil qui le porte).
export interface MessageLu { id: string; date: number; filId: string; adresse: string; brouillon: boolean; automatique?: boolean }

// Étape d'un tour, à son heure. `rattache` : effet d'une décision du tour (décalé sous elle) ; `origine` : heure de sa décision quand une
// autre décision s'intercale (relance du flux), écrite à côté de l'effet ; `message` : corps de la réponse envoyée, lu dans Gmail.
export type Etape<M> =
  | { genre: 'decision'; le: Date; decision: DecisionLue; relance: boolean }
  | { genre: 'element'; le: Date; element: HorsTour; rattache: boolean; origine: Date | null; message: M | null }
  | { genre: 'message'; le: Date; message: M };

// `le` : heure du message reçu quand Gmail est lu (`recu`), sinon celle de la première décision (le message est alors « reçu avant »).
export interface Tour<M> {
  genre: 'tour'; le: Date; recu: Date | null; messageGmail: string; filId: string; message: M | null; decisions: DecisionLue[]; etapes: Etape<M>[];
}
// Entrées du rail : les tours, et ce qui précède le premier tour.
export type Entree<M> = Tour<M> | Etape<M>;

// Écart toléré entre l'heure Gmail d'un message envoyé et l'heure notée en base (posée après le retour de l'API, quelques secondes plus tard).
export const FENETRE_RATTACHEMENT_MS = 10 * 60_000;

const estEffet = (e: ElementChronologie): e is Effet => e.genre === 'envoi' || e.genre === 'brouillon' || e.genre === 'ticket';
const cle = (e: HorsTour): string => `${e.genre}-${e.id}`;
const RANG = { decision: 0, element: 1, message: 2 } as const;

// Ordre du temps ; à heure égale, la décision avant ses effets, les effets avant les messages ; puis l'ordre d'entrée (stable).
function trier<T extends { le: Date; genre: keyof typeof RANG }>(xs: T[]): T[] {
  return xs.map((x, i) => ({ x, i })).sort((a, b) => a.x.le.getTime() - b.x.le.getTime() || RANG[a.x.genre] - RANG[b.x.genre] || a.i - b.i).map(({ x }) => x);
}

// `messages` : null tant que Gmail n'est pas lu (ou s'il est indisponible) ; les tours se dessinent alors sans corps.
// `boite` : adresse de la boîte SAV en minuscules (ses messages sont les nôtres), ou null.
export function conversation<M extends MessageLu>(chronologie: ElementChronologie[], messages: M[] | null, boite: string | null = null): Entree<M>[] {
  const tours = new Map<string, Tour<M>>();
  const tourDe = new Map<number, Tour<M>>();
  const decisions = chronologie.filter((e): e is DecisionLue => e.genre === 'decision').sort((a, b) => a.le.getTime() - b.le.getTime() || a.id - b.id);
  for (const d of decisions) {
    let t = tours.get(d.messageGmail);
    if (t === undefined) {
      t = { genre: 'tour', le: d.le, recu: null, messageGmail: d.messageGmail, filId: d.filId, message: null, decisions: [], etapes: [] };
      tours.set(d.messageGmail, t);
    }
    t.etapes.push({ genre: 'decision', le: d.le, decision: d, relance: t.decisions.length > 0 });
    t.decisions.push(d);
    tourDe.set(d.id, t);
  }

  // Messages : celui de chaque tour, puis les nôtres rattachés à l'envoi le plus proche du même fil ; le reste reste seul.
  const restants: M[] = [];
  for (const m of [...(messages ?? [])].sort((a, b) => a.date - b.date)) {
    const t = tours.get(m.id);
    if (t !== undefined && t.message === null) {
      t.message = m;
      t.recu = new Date(m.date);
      t.le = t.recu;
    } else restants.push(m);
  }
  const envoyes = chronologie.filter((e): e is Extract<HorsTour, { genre: 'envoi' | 'envoi_manuel' }> =>
    (e.genre === 'envoi' || e.genre === 'envoi_manuel') && e.statut === 'envoye');
  const corps = new Map<string, M>();
  const seuls: M[] = [];
  for (const m of restants) {
    const nous = boite !== null && !m.brouillon && m.adresse.toLowerCase() === boite;
    let choisi: (typeof envoyes)[number] | null = null;
    if (nous) {
      for (const e of envoyes) {
        const ecart = Math.abs(e.le.getTime() - m.date);
        if (e.filId !== m.filId || corps.has(cle(e)) || ecart > FENETRE_RATTACHEMENT_MS) continue;
        if (choisi === null || ecart < Math.abs(choisi.le.getTime() - m.date)) choisi = e;
      }
    }
    if (choisi === null) seuls.push(m);
    else corps.set(cle(choisi), m);
  }

  // Éléments hors décision : effets rattachés dans leur tour ; le reste, et les messages seuls, à placer à leur heure.
  const libres: Etape<M>[] = [];
  for (const e of chronologie) {
    if (e.genre === 'decision') continue;
    const t = estEffet(e) ? tourDe.get(e.decisionId) : undefined;
    const etape: Etape<M> = { genre: 'element', le: e.le, element: e, rattache: t !== undefined, origine: null, message: corps.get(cle(e)) ?? null };
    if (t !== undefined) t.etapes.push(etape);
    else libres.push(etape);
  }
  for (const m of seuls) libres.push({ genre: 'message', le: new Date(m.date), message: m });

  // Une étape libre entre dans le dernier tour commencé avant elle ; avant le premier tour, elle reste au rang du rail.
  const ordre = [...tours.values()].map((t, i) => ({ t, i })).sort((a, b) => a.t.le.getTime() - b.t.le.getTime() || a.i - b.i).map(({ t }) => t);
  const tete: Etape<M>[] = [];
  for (const x of libres) {
    let hote: Tour<M> | null = null;
    for (const t of ordre) if (t.le.getTime() <= x.le.getTime()) hote = t;
    (hote === null ? tete : hote.etapes).push(x);
  }
  for (const t of ordre) {
    t.etapes = trier(t.etapes);
    let courante: number | null = null;
    for (const x of t.etapes) {
      if (x.genre === 'decision') courante = x.decision.id;
      else if (x.genre === 'element' && x.rattache && estEffet(x.element) && x.element.decisionId !== courante) {
        x.origine = t.decisions.find((d) => d.id === (x.element as Effet).decisionId)?.le ?? null;
      }
    }
  }
  const entrees: Entree<M>[] = [...trier(tete), ...ordre];
  return entrees.map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.le.getTime() - b.e.le.getTime() || Number(a.e.genre === 'tour') - Number(b.e.genre === 'tour') || a.i - b.i).map(({ e }) => e);
}

// Heures écrites sur le rail, dans l'ordre du rendu (nœud « Message reçu » quand l'heure est connue, « Classé » de chaque décision, chaque
// élément, chaque message seul) : la page les rend telles quelles, le test vérifie qu'elles ne reculent jamais.
export function heuresDuRail<M>(es: Entree<M>[]): Date[] {
  const etape = (x: Etape<M>): Date[] => [x.le];
  return es.flatMap((e) => (e.genre === 'tour' ? [...(e.recu ? [e.recu] : []), ...e.etapes.flatMap(etape)] : etape(e)));
}

// Nœud et libellé d'un message Gmail sans décision ni envoi rattaché. Un brouillon n'est jamais « envoyé » ; un message de la boîte SAV
// sans envoi du service a été écrit dans Gmail par l'équipe.
export type Noeud = 'message' | 'systeme' | 'effet' | 'humain' | 'alerte' | 'echec';
export function libelleMessageSeul(m: Pick<MessageLu, 'adresse' | 'brouillon'>, boite: string | null): { noeud: Noeud; libelle: string } {
  if (m.brouillon) return { noeud: 'systeme', libelle: 'Brouillon Gmail, non envoyé' };
  if (boite !== null && m.adresse.toLowerCase() === boite) return { noeud: 'humain', libelle: 'Message de la boîte SAV, écrit dans Gmail' };
  return { noeud: 'message', libelle: 'Message sans décision' };
}

// Ce qui reste à faire (en-tête du dossier) : CHAQUE décision du dossier dont la route du jour est l'exception (comme la liste et les compteurs,
// store/tableau.ts : routeAujourdhui, pas route, et pas seulement la dernière décision) sans suite depuis (ni réponse automatique, ni message de
// l'équipe, hors annulés et refusés : store/exception-suite.ts, la même règle). Dans l'ordre du temps ; [] : rien n'attend l'équipe de ce côté.
// `id` : la décision, pour le geste « Marquer traitée » (store/traitement.ts, marque lue à part). Test d'équivalence sur base :
// lib/exceptions-traitees.spec.ts (plusieurs décisions, exception puis aucune_action, clôture silencieuse, décision bloquée).
export function exceptionsATraiter(chronologie: ElementChronologie[]): { id: number; le: Date; urgente: boolean }[] {
  const effets = chronologie.flatMap((e) => (e.genre === 'envoi' || e.genre === 'envoi_manuel' ? [{ le: e.le, statut: e.statut }] : []));
  // DEJA-REPONDU-1223 : une re-décision du même message garde l'instant de sa première lecture (store/tableau.ts premiereLecture).
  const lues = new Map<string, Date>();
  for (const e of chronologie) if (e.genre === 'decision' && !(lues.get(e.messageGmail)! <= e.le)) lues.set(e.messageGmail, e.le);
  return chronologie
    .filter((e): e is DecisionLue => e.genre === 'decision' && e.routeAujourdhui === 'exception' && !suiteApres(lues.get(e.messageGmail) ?? e.le, effets))
    .sort((a, b) => a.le.getTime() - b.le.getTime() || a.id - b.id)
    .map((d) => ({ id: d.id, le: d.le, urgente: d.urgente }));
}

// Aperçu replié d'un message : sans lignes vides ni formule d'appel seule en tête (« Bonjour, »), pour que les lignes visibles portent la
// demande. Le texte entier reste derrière « Lire la suite ».
const APPEL = /^(bonjour|bonsoir|hello|salut|coucou|madame|monsieur|cher|chère)\b[^.?!]{0,40}[,!.]?$/i;
export function apercuMessage(texte: string): string {
  const lignes = texte.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  if (lignes.length > 1 && APPEL.test(lignes[0]!)) lignes.shift();
  return lignes.join('\n');
}
// Replié au-delà de 4 lignes non vides ou de 240 caractères d'aperçu.
export const estLong = (texte: string): boolean => {
  const a = apercuMessage(texte);
  return a.length > 240 || a.split('\n').length > 4;
};

// --- Lot U4 : la conversation vue par l'équipe (docs/ux-equipe.md §3.3) ---
// Messages de la cliente et nos réponses, du plus ancien au plus récent, sans décision, classification ni identifiant. Un brouillon n'est pas
// un message (il n'est pas parti) ; notre message est rattaché, par la même règle que `conversation`, à l'envoi du service (`envoi`) ou de
// l'équipe (`envoi_manuel`) le plus proche sur le même fil ; sans envoi, il a été écrit dans Gmail. Chaque message lu apparaît une fois.
export type AuteurMessage = { de: 'cliente' } | { de: 'nous'; par: 'service' | 'equipe' | 'gmail' | 'accuse' };
export interface MessageDeLaConversation<M> { message: M; auteur: AuteurMessage }

// `estNous` : qui écrit pour Brow.X (la page passe estAdresseBrowX, jobs/entree.ts : la boîte SAV et son domaine ; ce module, lu aussi côté client,
// n'importe pas le moteur) ; à défaut, la boîte seule.
// Message de l'équipe qu'on peut garder comme réponse type : écrit par l'équipe depuis l'application ou depuis Gmail, jamais la cliente, un tiers
// ni une réponse automatique du service, ni l'accusé de réception automatique de la boîte (`accuse`).
export const reponseDeLEquipe = (a: AuteurMessage): boolean => a.de === 'nous' && (a.par === 'equipe' || a.par === 'gmail');

export function messagesEquipe<M extends MessageLu>(chronologie: ElementChronologie[], messages: M[], boite: string | null, estNous?: (adresse: string) => boolean): MessageDeLaConversation<M>[] {
  const envoyes = chronologie.filter((e): e is Extract<HorsTour, { genre: 'envoi' | 'envoi_manuel' }> =>
    (e.genre === 'envoi' || e.genre === 'envoi_manuel') && e.statut === 'envoye');
  const pris = new Set<string>();
  return [...messages].filter((m) => !m.brouillon).sort((a, b) => a.date - b.date).map((m) => {
    const nous = estNous !== undefined ? estNous(m.adresse) : boite !== null && m.adresse.toLowerCase() === boite;
    if (!nous) return { message: m, auteur: { de: 'cliente' } };
    // ACCUSE-AUTOMATIQUE-1222 : l'accusé de la boîte n'est écrit par personne ; jamais rattaché à un envoi (il prendrait la place du vrai).
    if (m.automatique === true) return { message: m, auteur: { de: 'nous', par: 'accuse' } };
    let choisi: (typeof envoyes)[number] | null = null;
    for (const e of envoyes) {
      const ecart = Math.abs(e.le.getTime() - m.date);
      if (e.filId !== m.filId || pris.has(cle(e)) || ecart > FENETRE_RATTACHEMENT_MS) continue;
      if (choisi === null || ecart < Math.abs(choisi.le.getTime() - m.date)) choisi = e;
    }
    if (choisi !== null) pris.add(cle(choisi));
    return { message: m, auteur: { de: 'nous', par: choisi === null ? 'gmail' : choisi.genre === 'envoi' ? 'service' : 'equipe' } };
  });
}
