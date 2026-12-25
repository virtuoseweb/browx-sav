// Échanges avec Futurlog intercalés dans la conversation de la demande (HISTORIQUE-FUTURLOG-1222, réunion du 21/12 : « tout l'historique au même
// endroit, dans l'ordre ») : les messages des tickets relevés au portail et ceux écrits depuis l'application, à leur date, entre ceux de la cliente.
// Fonctions pures. Texte de Futurlog non fiable : affiché en texte seul, jamais lu par le routeur ni par un envoi.
import type { TicketDuDossier } from '../../store/messages-portail.ts';
import type { TicketManuelLu } from '../../store/tickets-manuels.ts';

// Lecture partagée par la conversation et « Échanges avec Futurlog » ; `tickets` null : lecture en échec (dite dans « Échanges avec Futurlog »).
export interface EchangesLus { tickets: TicketDuDossier[] | null; manuels: TicketManuelLu[] }

export interface MessageFuturlogDuFil {
  cle: string; le: Date;
  sens: 'futurlog' | 'aFuturlog';
  ticket: string | null; commande: string | null; sujet: string | null; texte: string; pieces: number;
  statut: TicketManuelLu['statut'] | null; // message écrit depuis l'application, pas encore relevé au portail ; null : relevé au portail
}

// Messages écrits depuis l'application vers ce ticket (hors retirés).
export const manuelsDuTicket = (ticket: string, manuels: readonly TicketManuelLu[]): TicketManuelLu[] =>
  manuels.filter((m) => m.statut !== 'annule' && (m.ticketCible === ticket || (m.ticketCible === null && m.ticketFuturlog === ticket)));

// Nos messages déjà relevés au portail y figurent : seuls ceux qui n'y sont pas encore (en attente, ou envoyés depuis le dernier relevé) s'ajoutent.
export const pasEncoreReleves = (t: Pick<TicketDuDossier, 'releveLe'>, manuels: readonly TicketManuelLu[]): TicketManuelLu[] =>
  manuels.filter((m) => m.statut !== 'envoye' || (m.envoyeLe !== null && m.envoyeLe > t.releveLe));

// Nouveaux tickets écrits depuis le dossier, pas encore rattachés par le relevé.
export function nouveauxTickets(tickets: readonly TicketDuDossier[] | null, manuels: readonly TicketManuelLu[]): TicketManuelLu[] {
  const connus = new Set((tickets ?? []).map((t) => t.ticket));
  return manuels.filter((m) => m.ticketCible === null && (m.ticketFuturlog === null || !connus.has(m.ticketFuturlog)) && m.statut !== 'annule');
}

const duManuel = (m: TicketManuelLu): MessageFuturlogDuFil => ({
  cle: `m${m.id}`, le: m.envoyeLe ?? m.creeLe, sens: 'aFuturlog', ticket: m.ticketCible ?? m.ticketFuturlog, commande: m.commande, sujet: m.sujet, texte: m.texte, pieces: m.pieces, statut: m.statut,
});

// Tous les messages échangés avec Futurlog, du plus ancien au plus récent, chacun une fois. Un message retiré ou refusé n'est jamais parti : il n'est
// pas dans l'historique (le refus reste dit dans « Échanges avec Futurlog »). Tickets illisibles : nos messages vers un ticket restent montrés.
export function messagesFuturlogDuFil({ tickets, manuels }: EchangesLus): MessageFuturlogDuFil[] {
  const partis = manuels.filter((m) => m.statut !== 'annule' && m.statut !== 'echec');
  const vus = new Set<string>();
  const connus = new Set((tickets ?? []).map((t) => t.ticket));
  return [
    ...(tickets ?? []).flatMap((t) => [
      ...t.messages.map((m): MessageFuturlogDuFil => ({
        cle: `p${m.id}`, le: m.le, sens: m.auteur === 'futurlog' ? 'futurlog' : 'aFuturlog', ticket: t.ticket, commande: t.commande, sujet: null, texte: m.texte, pieces: m.pieces, statut: null,
      })),
      ...pasEncoreReleves(t, manuelsDuTicket(t.ticket, partis)).map(duManuel),
    ]),
    ...partis.filter((m) => { const t = m.ticketCible ?? m.ticketFuturlog; return t === null || !connus.has(t); }).map(duManuel),
  ].filter((m) => !vus.has(m.cle) && vus.add(m.cle) !== undefined).sort((a, b) => a.le.getTime() - b.le.getTime());
}

// Image collée dans un ticket Futurlog, restée en texte brut (`![](https://futurlog.zendesk.com/attachments/…)`) : dite en mots à l'affichage, sans lien
// ni appel extérieur. Le texte gardé en base n'est pas touché ; une parenthèse dans le nom du fichier est permise, une ligne au plus.
const IMAGE_FUTURLOG = /!\[[^\]\n]*\]\(\s*https?:\/\/futurlog\.zendesk\.com\/attachments\/(?:[^()\n]|\([^()\n]*\))*\)/gi;
export const MENTION_IMAGE_FUTURLOG = '[image jointe dans le ticket]';
export const sansImagesFuturlog = (texte: string): string => texte.replace(IMAGE_FUTURLOG, MENTION_IMAGE_FUTURLOG);
// Ses gabarits arrivent en Markdown : le gras (`**…**`, sur une ligne) s'affichait en étoiles. Texte seul, rien n'est interprété.
export const texteFuturlog = (texte: string): string => sansImagesFuturlog(texte).replace(/\*\*([^*\n]*)\*\*/g, (_, x: string) => x.trim());

export type Intercale<A, B> = { de: 'conversation'; x: A } | { de: 'futurlog'; x: B };

// Fusion des deux listes, chacune déjà dans l'ordre du temps : l'ordre de la conversation ne change jamais ; `premier` (l'e-mail d'origine cité)
// reste en tête ; à la même heure, la conversation d'abord.
export function intercaler<A extends { le: Date; premier?: boolean }, B extends { le: Date }>(conversation: readonly A[], futurlog: readonly B[]): Intercale<A, B>[] {
  const out: Intercale<A, B>[] = [];
  let j = 0;
  for (const x of conversation) {
    while (x.premier !== true && j < futurlog.length && futurlog[j]!.le.getTime() < x.le.getTime()) out.push({ de: 'futurlog', x: futurlog[j++]! });
    out.push({ de: 'conversation', x });
  }
  while (j < futurlog.length) out.push({ de: 'futurlog', x: futurlog[j++]! });
  return out;
}
