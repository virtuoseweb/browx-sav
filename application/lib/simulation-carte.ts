// Carte « Le service aurait… » : le modèle de vue d'une simulation (ou d'une décision réelle du service), en mots d'équipe. Module pur : ni base, ni
// réseau, ni horloge implicite (`maintenant` et `moi` sont des arguments). Il ne lit que les codes et les faits que la base garde (store/revue-simulations.ts,
// CarteLue) et le texte des modèles, relu par la page.
//
// Honnêteté de la carte : ce que la base ne garde pas (prénom de la cliente, lien de suivi, transporteur, colis, état de la commande) n'est jamais
// inventé. Chaque variable non lue reste visible dans le texte rendu (« prénom : lu à l'envoi »), et la carte le dit. Aucun code ne s'affiche à
// l'équipe : une valeur inconnue des tables ne produit aucun mot.
import { LIEN_PORTAIL } from '../../core/modeles.ts';
import { estJourOuvre } from '../../core/route/calendrier.ts';
import type { AvisLu, CarteLue } from '../../store/revue-simulations.ts';
import { FAMILLE_ETRANGERE, SIGNAL, libelleIntention } from './libelles.ts';
import { decouperBloc, objetDe, segmentsDe } from './modeles.ts';
import { raisonLaissee } from './demandes.ts';
import { CARTE, ECARTS_EQUIPE, ETAPES_EQUIPE, TYPES_EQUIPE, libelleType, libelleVariableCarte, reglesEquipe } from './vocabulaire-simulations.ts';

export type SegmentRendu = { texte: string } | { variable: string; libelle: string; valeur: string | null };
export interface TexteRendu { objet: SegmentRendu[] | null; corps: SegmentRendu[]; pieces: string[] }
export type GenreGeste = 'reponse' | 'reclamation' | 'relance' | 'simple';
export interface Geste {
  genre: GenreGeste;
  phrase: string;
  // null : pas de texte (geste simple), ou texte du modèle illisible (`illisible`).
  texte: TexteRendu | null;
  illisible: boolean;
}
export interface AvisVue { auteur: string; verdict: 'juste' | 'a_corriger'; attendu: string | null; note: string | null }

export interface CarteVue {
  genre: 'simulation' | 'decision';
  id: number;
  cle: string; // identifiant de la carte dans la page : `simulation-12`, `decision-7`
  le: Date;
  titre: string; // « Ce que le service aurait fait » (simulation) ou « a décidé » (décision réelle)
  rang: number | null;
  rangPhrase: string | null;
  sansReponsesPrecedentes: boolean;
  laissee: boolean;
  rien: boolean;
  headline: string; // la phrase d'action : répondu, réclamation, laissée, rien
  gestes: Geste[];
  gestesSiAutorise: boolean; // les gestes ne sont pas permis aujourd'hui : ils ne partiraient pas
  pourquoi: string[]; // règles et motif, en mots
  faits: string[]; // ce que le service a vérifié
  arret: string | null; // où la chaîne s'est arrêtée
  relance: string | null;
  sortie: string; // ce qui est vraiment parti (décision réelle) ou « rien n'est parti » (simulation)
  comparaison: string | null; // ce qu'a fait l'équipe, selon le juge
  avis: { mon: AvisVue | null; autres: number };
}

// Variables lues par la carte : seulement celles que la base garde. Le reste reste « non lu ».
const NUMERO = /^#\d{5}$/;
function valeurDe(nom: string, c: CarteLue): string | null {
  if (nom === 'numero_commande') return c.numeroRetenu !== null && NUMERO.test(c.numeroRetenu) ? c.numeroRetenu : null;
  if (nom === 'order_number') return c.numeroRetenu !== null && NUMERO.test(c.numeroRetenu) ? c.numeroRetenu.slice(1) : null;
  if (nom === 'lien_portail') return LIEN_PORTAIL;
  return null; // prenom, lien_suivi, transporteur, numero_suivi, produit... : lus à l'envoi
}
const segmentsRendus = (texte: string, c: CarteLue): SegmentRendu[] =>
  segmentsDe(texte).map((s) => ('variable' in s ? { variable: s.variable, libelle: libelleVariableCarte(s.variable) ?? CARTE.variableInconnue, valeur: valeurDe(s.variable, c) } : s));

// Gabarit du texte envoyé : mêmes règles que core/modeles.ts (bloc unique, variante sans n° de T3, « Bonjour » sans prénom). Un contenu qu'on ne sait
// pas découper n'est pas rendu (jamais un texte supposé).
function gabaritMessage(code: string, md: string, c: CarteLue): { objet: string | null; corps: string } | null {
  const bloc = decouperBloc(md);
  if (bloc === null) return null;
  let corps = bloc.corps;
  if (code === 'T3' && c.variante === 'sans_numero') {
    const phrase = /^Identique, sauf la deuxième phrase : `([^`]+)`/m.exec(md)?.[1];
    const lignes = corps.split('\n');
    const i = lignes.findIndex((l) => l.includes('{numero_commande}'));
    if (phrase === undefined || i < 0) return null;
    lignes[i] = phrase;
    corps = lignes.join('\n');
  }
  const sansPrenom = (t: string): string => (c.prenomPresent ? t : t.replace(/^Bonjour \{prenom\}(,?)$/m, 'Bonjour$1'));
  const objet = objetDe(md);
  return { objet: objet === null ? null : sansPrenom(objet), corps: sansPrenom(corps) };
}

// Ticket Futurlog : F1 est un formulaire (tableau Sujet, Description) ; les autres ont un objet et un bloc ; les relances (F4, F5) reprennent l'objet en
// tête du message (core/modeles.ts rendreTicketDe).
function gabaritTicket(code: string, md: string): { objet: string | null; corps: string } | null {
  if (code === 'F1') {
    const sujet = /^\| Sujet \| `([^`]+)` \|$/m.exec(md)?.[1];
    const description = /^\| Description \| `([^`]+)` \|$/m.exec(md)?.[1];
    if (sujet === undefined || description === undefined) return null;
    return { objet: sujet, corps: `${description}\n\nNuméro de commande : {order_number}\nN° de suivi : {tracking_number}` };
  }
  const bloc = decouperBloc(md);
  const objet = objetDe(md);
  if (bloc === null || objet === null) return null;
  return code === 'F4' || code === 'F5' ? { objet: null, corps: `${objet}\n\n${bloc.corps}` } : { objet, corps: bloc.corps };
}

function rendre(code: string, md: string | null, c: CarteLue): { texte: TexteRendu | null; illisible: boolean } {
  if (md === null) return { texte: null, illisible: true };
  const g = /^F\d$/.test(code) ? gabaritTicket(code, md) : gabaritMessage(code, md, c);
  if (g === null) return { texte: null, illisible: true };
  const pieces = code === 'T4' ? [CARTE.piece('attestation de non-conformité de la commande')] : code === 'T7' ? [CARTE.pieceSelonTransporteur] : [];
  return { texte: { objet: g.objet === null ? null : segmentsRendus(g.objet, c), corps: segmentsRendus(g.corps, c), pieces }, illisible: false };
}

// --- Relance J+4/5 ---

const JOUR_MS = 86_400_000;
const RELANCE_JOURS_OUVRES = 4; // FOLLOWUP_AFTER_BUSINESS_DAYS proposé (docs/flux-ou-est-mon-colis.md §7)
// Le n-ième jour ouvré après `depuis` (jour civil de Paris), d'après le calendrier de Brow.X.
export function ajouterJoursOuvres(depuis: Date, n: number): Date {
  const [a, m, j] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(depuis).split('-').map(Number);
  let jour = Date.UTC(a!, m! - 1, j!);
  let reste = n;
  while (reste > 0) {
    jour += JOUR_MS;
    const d = new Date(jour);
    if (estJourOuvre(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) reste--;
  }
  return new Date(jour + 12 * 3_600_000); // midi UTC : le même jour à Paris, quel que soit l'heure d'été
}
const dateLongue = (d: Date): string => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(d);

// --- Faits et raisons ---

function faitsDe(c: CarteLue): string[] {
  const f: string[] = [];
  const a = c.intentionA === null ? null : libelleIntention(c.intentionA);
  const b = c.intentionB === null ? null : libelleIntention(c.intentionB);
  if (a !== null && b !== null) f.push(a === b ? `Sujet lu par les deux lecteurs : ${a.toLocaleLowerCase('fr-FR')}.` : `Les deux lecteurs ont lu deux sujets : ${a.toLocaleLowerCase('fr-FR')} et ${b.toLocaleLowerCase('fr-FR')}.`);
  if (c.sansClassifieur === true) f.push('Décidé avant toute lecture du message par les lecteurs.');
  if (c.numeroRetenu !== null && NUMERO.test(c.numeroRetenu)) f.push(`N° de commande retenu : ${c.numeroRetenu}.`);
  else f.push('Aucun n° de commande retenu.');
  if (c.prenomPresent) f.push('Le prénom de la cliente est utilisable dans le message.');
  if (c.identiteConfirmee === true) f.push('Identité de la cliente confirmée.');
  else if (c.identiteConfirmee === false) f.push('Identité de la cliente non confirmée.');
  if (c.clientConnu === true) f.push('Cliente déjà connue du service.');
  for (const s of c.signaux) if (Object.hasOwn(SIGNAL, s)) f.push(`Signal dans le message : ${SIGNAL[s]!.toLocaleLowerCase('fr-FR')}.`);
  for (const s of c.familles) if (Object.hasOwn(FAMILLE_ETRANGERE, s)) f.push(`Le message parle aussi de ${FAMILLE_ETRANGERE[s]}.`);
  return f;
}

const GESTES_TICKET = ['F1', 'F2', 'F3'] as const;
const GESTES_RELANCE = ['F4', 'F5'] as const;

// Le libellé d'une réclamation ou d'une relance dit déjà « Futurlog » : la phrase du geste le dit aussi, on garde la seule suite (« colis immobile »).
const sujetFuturlog = (code: keyof typeof TYPES_EQUIPE): string => TYPES_EQUIPE[code].replace(/^[^:]*Futurlog\s*:\s*/u, '').toLocaleLowerCase('fr-FR');

function gestesDe(c: CarteLue, reel: boolean, md: (code: string) => string | null): Geste[] {
  const g: Geste[] = [];
  if (c.codeMessage !== null && Object.hasOwn(TYPES_EQUIPE, c.codeMessage)) {
    g.push({ genre: 'reponse', phrase: CARTE.repondu(TYPES_EQUIPE[c.codeMessage].toLocaleLowerCase('fr-FR'), reel), ...rendre(c.codeMessage, md(c.codeMessage), c) });
  }
  for (const a of c.actions) {
    if ((GESTES_TICKET as readonly string[]).includes(a) && Object.hasOwn(TYPES_EQUIPE, a)) {
      g.push({ genre: 'reclamation', phrase: CARTE.reclamation(sujetFuturlog(a as keyof typeof TYPES_EQUIPE), reel), ...rendre(a, md(a), c) });
    } else if ((GESTES_RELANCE as readonly string[]).includes(a) && Object.hasOwn(TYPES_EQUIPE, a)) {
      g.push({ genre: 'relance', phrase: CARTE.relanceFuturlog(sujetFuturlog(a as keyof typeof TYPES_EQUIPE), reel), ...rendre(a, md(a), c) });
    } else if (a === 'rattachement_pieces') g.push({ genre: 'simple', phrase: CARTE.rattacher(reel), texte: null, illisible: false });
    else if (a === 'fiche_validation_humaine') g.push({ genre: 'simple', phrase: CARTE.fiche(reel), texte: null, illisible: false });
  }
  return g;
}

const avisVue = (a: AvisLu): AvisVue => ({ auteur: a.auteur, verdict: a.verdict, attendu: a.attendu, note: a.note });

// `modeles` : texte (.md) actif de chaque code, tel que la page l'a lu (null : illisible). `moi` : adresse de la personne connectée, en minuscules.
export function carteVue(c: CarteLue, modeles: Readonly<Record<string, string | null>>, moi: string): CarteVue {
  const reel = c.cible.genre === 'decision';
  const md = (code: string): string | null => (Object.hasOwn(modeles, code) ? modeles[code]! : null);
  const aujourdhui = c.routeAujourdhui;
  const laissee = aujourdhui === 'exception';
  const rien = aujourdhui === 'aucune_action';
  const bloque = laissee && c.route !== 'exception' && c.route !== 'aucune_action'; // prévu par le routage, pas encore permis
  const gestes = laissee && !bloque ? [] : rien ? [] : gestesDe(c, reel && !bloque, md);
  const nom = libelleType(c.codeMessage ?? '');
  const raison = laissee ? raisonLaissee(c.motif, { a: c.intentionA, b: c.intentionB }) : null;
  const etape = c.etape !== null && Object.hasOwn(ETAPES_EQUIPE, c.etape) ? ETAPES_EQUIPE[c.etape]! : null;
  const tickets = c.actions.some((a) => (GESTES_TICKET as readonly string[]).includes(a));
  const pourquoi: string[] = [];
  if (raison !== null) pourquoi.push(raison);
  if (bloque) pourquoi.push(`Ce type de réponse n’est pas encore ouvert au service${nom === null ? '' : ` (${nom.toLocaleLowerCase('fr-FR')})`} : il vous l’aurait laissée.`);
  pourquoi.push(...reglesEquipe(c.regle));
  const aucunGeste = gestes.length === 0;
  const headline = laissee ? CARTE.laissee(reel) : rien || aucunGeste ? CARTE.rien(reel) : gestes[0]!.phrase;
  const comparaison = c.concordance === null ? null : ECARTS_EQUIPE[c.concordance.ecart];
  const rang = c.cible.genre === 'simulation' ? c.rang : null;
  const mon = c.avis.find((a) => a.auteur === moi);
  const sortie = reel
    ? ([c.agi.envoye ? CARTE.agi.envoye : null, c.agi.ticket ? CARTE.agi.reclamation : null, c.agi.brouillon ? CARTE.agi.brouillon : null] as (string | null)[]).filter((x): x is string => x !== null).join(' ') || CARTE.agi.rien
    : CARTE.rienPart;
  return {
    genre: c.cible.genre, id: c.cible.id, cle: `${c.cible.genre}-${c.cible.id}`, le: c.le,
    titre: reel ? CARTE.titreDecision : CARTE.titreSimulation,
    rang, rangPhrase: rang === null ? null : CARTE.rang(rang), sansReponsesPrecedentes: !reel && c.contexteEquipeRetire,
    laissee, rien: rien || (!laissee && aucunGeste), headline, gestes: bloque || !laissee ? gestes : [], gestesSiAutorise: bloque,
    pourquoi, faits: faitsDe(c), arret: laissee ? etape : null,
    relance: tickets && !laissee ? CARTE.relance(dateLongue(ajouterJoursOuvres(c.le, RELANCE_JOURS_OUVRES))) : null,
    sortie, comparaison, avis: { mon: mon === undefined ? null : avisVue(mon), autres: c.avis.filter((a) => a.auteur !== moi).length },
  };
}
