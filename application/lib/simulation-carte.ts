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
import type { EtatEtape, SourceEtat } from './suivi.ts';
import type { CorrectionVue } from './correction-vue.ts';
import { FAMILLE_ETRANGERE, SIGNAL, libelleFlux, libelleIntention } from './libelles.ts';
import { cheminDecision } from '../../core/chemin-decision.ts';
import { decouperBloc, objetDe, segmentsDe } from './modeles.ts';
import { raisonLaissee } from './demandes.ts';
import { explicationDe } from './explications-motifs.ts';
import { INTENTIONS_SANS_PARCOURS } from '../../core/route/types.ts';
import { RAISONS_SIMULEES, estRaisonGenerique, raisonExacte, raisonSimulee } from './vocabulaire-categories.ts';
import { IDENTITE } from './vocabulaire-identite.ts';
import {
  CARTE, ECARTS_EQUIPE, ETAPES_EQUIPE, MOTIFS_REPONSE, PROCESSUS_EQUIPE, TYPES_EQUIPE, libelleReponse, libelleType, libelleVariableCarte, reglesEquipe,
} from './vocabulaire-simulations.ts';

// `libelle` vide : le texte du modèle nomme déjà la variable juste avant (« N° de suivi : {tracking_number} ») ; seul « lu à l'envoi » s'affiche.
export type SegmentRendu = { texte: string } | { variable: string; libelle: string; valeur: string | null };
export interface TexteRendu { objet: SegmentRendu[] | null; corps: SegmentRendu[]; pieces: string[] }
export type GenreGeste = 'reponse' | 'reclamation' | 'relance' | 'simple';
export interface Geste {
  genre: GenreGeste;
  phrase: string;
  titreTexte: string; // « Message tel qu'il serait envoyé à la cliente » ou « Réclamation telle qu'elle serait envoyée à Futurlog »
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
  chemin: string; // CHEMIN-DECISION-1215 : qui a tranché (flux nommé, IA, correction), une phrase
  faits: string[]; // ce que le service a vérifié
  arret: string | null; // où la chaîne s'est arrêtée
  relance: string | null;
  manque: string | null; // laissée : ce qui manque pour que le service réponde seul, en clair (lot L3)
  automatiser: string | null; // POURQUOI-1216 : ce qu'il faudrait changer pour qu'il le fasse seul (lib/explications-motifs.ts)
  nonSimule: string[]; // étapes qu'on ne simule pas honnêtement : la réponse de Futurlog, la solution finale d'un remboursement
  sortie: string; // ce qui est vraiment parti (décision réelle) ou « rien n'est parti » (simulation)
  // Ce qu'a fait l'équipe selon le juge, ce que le service aurait fait, et l'écart : trois lignes alignées.
  comparaison: { equipe: string; service: string; ecart: string; controle: string | null } | null;
  reponseLe: Date | null; // simulation : date de la réponse de l'équipe en face (la carte se place avant elle)
  avis: { mon: AvisVue | null; autres: number };
  // Lot S1 (frise de la page d'une demande) : verdict de l'étape, posé par la page (lib/suivi.ts suiviDesCartes, la même règle que la liste du Suivi).
  // Absent : l'étape se lit « pas encore comparée », jamais rouge par défaut.
  suivi?: { etat: EtatEtape; source: SourceEtat };
  // Lot S2 (boucle de jugement) : la correction et l'exemple de la personne connectée, posés par la page (lib/correction-vue.ts). Absent : rien d'enregistré.
  correction?: CorrectionVue;
}

// Variables lues par la carte : seulement celles que la base garde. Le reste reste « non lu ».
const NUMERO = /^#\d{5}$/;
function valeurDe(nom: string, c: CarteLue): string | null {
  if (nom === 'numero_commande') return c.numeroRetenu !== null && NUMERO.test(c.numeroRetenu) ? c.numeroRetenu : null;
  if (nom === 'order_number') return c.numeroRetenu !== null && NUMERO.test(c.numeroRetenu) ? c.numeroRetenu.slice(1) : null;
  if (nom === 'lien_portail') return LIEN_PORTAIL;
  return null; // prenom, lien_suivi, transporteur, numero_suivi, produit... : lus à l'envoi
}
function segmentsRendus(texte: string, c: CarteLue): SegmentRendu[] {
  const segs = segmentsDe(texte);
  return segs.map((s, i) => {
    // Valeur à renseigner (H10) : jamais dans un texte du routeur (marqueur non déclaré, refusé à l'enregistrement) ; gardée en texte si elle y était.
    if ('marqueur' in s) return { texte: `{A_RENSEIGNER:${s.marqueur}}` };
    if (!('variable' in s)) return s;
    const libelle = libelleVariableCarte(s.variable) ?? CARTE.variableInconnue;
    const avant = i > 0 && 'texte' in segs[i - 1]! ? (segs[i - 1] as { texte: string }).texte.toLocaleLowerCase('fr-FR').trimEnd() : '';
    return { variable: s.variable, libelle: avant.endsWith(`${libelle.toLocaleLowerCase('fr-FR')} :`) ? '' : libelle, valeur: valeurDe(s.variable, c) };
  });
}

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

function rendre(code: string, md: string | null, c: CarteLue): { texte: TexteRendu | null; illisible: boolean; titreTexte: string } {
  const titreTexte = /^F\d$/.test(code) ? CARTE.texteReclamation : CARTE.texteRendu;
  if (md === null) return { texte: null, illisible: true, titreTexte };
  const g = /^F\d$/.test(code) ? gabaritTicket(code, md) : gabaritMessage(code, md, c);
  if (g === null) return { texte: null, illisible: true, titreTexte };
  const pieces = code === 'T4' || code === 'T183' ? [CARTE.piece('attestation de non-détention des produits'), CARTE.piece('attestation de non-conformité de la commande')] : code === 'T7' ? [CARTE.pieceSelonTransporteur] : [];
  return { texte: { objet: g.objet === null ? null : segmentsRendus(g.objet, c), corps: segmentsRendus(g.corps, c), pieces }, illisible: false, titreTexte };
}

// --- Jours ouvrés (H10 c : plus aucune relance de Futurlog à échéance, la carte ne date plus de relance) ---

const JOUR_MS = 86_400_000;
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

// --- Faits et raisons ---

function faitsDe(c: CarteLue): string[] {
  const f: string[] = [];
  const a = c.intentionA === null ? null : libelleIntention(c.intentionA);
  const b = c.intentionB === null ? null : libelleIntention(c.intentionB);
  if (a !== null && b !== null) f.push(a === b ? `Sujet lu par les deux lecteurs : ${a.toLocaleLowerCase('fr-FR')}.` : `Les deux lecteurs ont lu deux sujets : ${a.toLocaleLowerCase('fr-FR')} et ${b.toLocaleLowerCase('fr-FR')}.`);
  if (c.sansClassifieur === true) f.push('Décidé avant toute lecture du message par les lecteurs.');
  if (c.numeroRetenu !== null && NUMERO.test(c.numeroRetenu)) f.push(`N° de commande retenu : ${c.numeroRetenu}.`);
  // Aucun n° dans le message, mais le service a retrouvé UNE commande par l'adresse e-mail (decisions.commandes_retrouvees) : la dire, jamais « aucun n° ».
  else if (c.retrouvePar === 'adresse' && c.commandesRetrouvees?.length === 1 && NUMERO.test(c.commandesRetrouvees[0]!)) f.push(IDENTITE.carteRetrouveeAdresse(c.commandesRetrouvees[0]!));
  else f.push('Aucun n° de commande retenu.');
  if (c.prenomPresent) f.push('Le prénom de la cliente est utilisable dans le message.');
  if (c.identiteConfirmee === true) f.push('Identité de la cliente confirmée.');
  else if (c.identiteConfirmee === false) f.push('Identité de la cliente non confirmée.');
  if (c.clientConnu === true) f.push('Cliente déjà connue du service.');
  for (const s of c.signaux) if (Object.hasOwn(SIGNAL, s)) f.push(`Signal dans le message : ${SIGNAL[s]!.toLocaleLowerCase('fr-FR')}.`);
  for (const s of c.familles) if (Object.hasOwn(FAMILLE_ETRANGERE, s)) f.push(`Le message parle aussi de ${FAMILLE_ETRANGERE[s]}.`);
  return f;
}

// POURQUOI-1216 : arrêtée avant l'étape des sujets, sur un sujet lu par les deux lecteurs qui n'a pas de parcours : même sans cet arrêt, le service
// n'aurait pas répondu seul (dossier 652 : « point relais »). Rien quand la cause est déjà ce manque de parcours, ou quand les lecteurs divergent.
function sujetSansParcours(c: CarteLue): string | null {
  if (c.intentionA === null || c.intentionA !== c.intentionB || /^intention_.+_sans_flux$/.test(c.motif)) return null;
  if (!(INTENTIONS_SANS_PARCOURS as readonly string[]).includes(c.intentionA)) return null;
  const sujet = libelleIntention(c.intentionA);
  return sujet === null ? null : CARTE.sansParcoursAussi(sujet.toLocaleLowerCase('fr-FR'));
}

// POURQUOI-1216 : arrêtée sur une pièce jointe non demandée alors que le texte seul l'aurait aussi laissée : la pièce n'est pas la seule raison, la
// carte dit celle du texte (sa phrase exacte). Rien quand le texte n'a pas d'explication (suite pas encore lue, motif inconnu).
function texteDerrierePiece(c: CarteLue): string | null {
  if (c.motif !== 'piece_jointe_inattendue' || c.texteDerrierePiece == null) return null;
  const e = explicationDe(c.texteDerrierePiece);
  return e === null ? null : CARTE.memeSansPiece(e.arret);
}

// Causes d'une divergence bénigne établie par la table (store/gravite.ts, règles 4, 8, 13, 15) ; les autres (CAUSES_A_REVOIR) restent à revoir.
const CAUSES_BENIGNES_CLASSEES = ['accuse_de_plus', 'etape_de_plus', 'autre_question', 'question_de_plus'] as const;

const GESTES_TICKET = ['F1', 'F2', 'F3'] as const;
const GESTES_RELANCE = ['F4', 'F5'] as const;

// Le libellé d'une réclamation ou d'une relance dit déjà « Futurlog » : la phrase du geste le dit aussi, on garde la seule suite (« colis immobile »).
const sujetFuturlog = (code: keyof typeof TYPES_EQUIPE): string => TYPES_EQUIPE[code].replace(/^[^:]*Futurlog\s*:\s*/u, '').toLocaleLowerCase('fr-FR');

function gestesDe(c: CarteLue, reel: boolean, md: (code: string) => string | null): Geste[] {
  const g: Geste[] = [];
  const reponse = c.codeMessage === null ? null : libelleReponse(c.codeMessage);
  if (c.codeMessage !== null && reponse !== null) {
    g.push({ genre: 'reponse', phrase: CARTE.repondu(reponse.toLocaleLowerCase('fr-FR'), reel), ...rendre(c.codeMessage, md(c.codeMessage), c) });
  }
  for (const a of c.actions) {
    if ((GESTES_TICKET as readonly string[]).includes(a) && Object.hasOwn(TYPES_EQUIPE, a)) {
      g.push({ genre: 'reclamation', phrase: CARTE.reclamation(sujetFuturlog(a as keyof typeof TYPES_EQUIPE), reel), ...rendre(a, md(a), c) });
    } else if ((GESTES_RELANCE as readonly string[]).includes(a) && Object.hasOwn(TYPES_EQUIPE, a)) {
      g.push({ genre: 'relance', phrase: CARTE.relanceFuturlog(sujetFuturlog(a as keyof typeof TYPES_EQUIPE), reel), ...rendre(a, md(a), c) });
    } else if (a === 'rattachement_pieces') g.push({ genre: 'simple', phrase: CARTE.rattacher(reel), titreTexte: CARTE.texteRendu, texte: null, illisible: false });
    else if (a === 'fiche_validation_humaine') g.push({ genre: 'simple', phrase: CARTE.fiche(reel), titreTexte: CARTE.texteRendu, texte: null, illisible: false });
  }
  return g;
}

const avisVue = (a: AvisLu): AvisVue => ({ auteur: a.auteur, verdict: a.verdict, attendu: a.attendu, note: a.note });

// `modeles` : texte (.md) actif de chaque code, tel que la page l'a lu (null : illisible). `moi` : adresse de la personne connectée, en minuscules.
// `dejaLu` : une décision antérieure du même fil a déjà lu le message (lib/demandes.ts, filDejaLu) ; le motif `fil_humain` ne dit alors plus « avant ma lecture ».
// `echantillon` : clés (`simulation-12`) des étapes tirées par l'échantillon de la semaine (echantillonDe, même source que le filtre « À vérifier »). Sans lui, aucune carte n'est marquée.
// `precis` : la raison exacte d'une demande laissée, calculée par la page (mots qui ont bloqué : lib/mots-bloquants.ts) ; elle remplace la raison générique
// et les sections de règle (« Contrôles propres au geste prévu ») qui n'apprennent rien.
export function carteVue(c: CarteLue, modeles: Readonly<Record<string, string | null>>, moi: string, dejaLu = false, echantillon: ReadonlySet<string> = new Set(), precis: string | null = null): CarteVue {
  const reel = c.cible.genre === 'decision';
  const md = (code: string): string | null => (Object.hasOwn(modeles, code) ? modeles[code]! : null);
  const aujourdhui = c.routeAujourdhui;
  const laissee = aujourdhui === 'exception';
  const rien = aujourdhui === 'aucune_action';
  const bloque = laissee && c.route !== 'exception' && c.route !== 'aucune_action'; // prévu par le routage, pas encore permis
  const gestes = laissee && !bloque ? [] : rien ? [] : gestesDe(c, reel && !bloque, md);
  const nom = libelleType(c.codeMessage ?? '');
  const raison = laissee ? raisonLaissee(c.motif, { a: c.intentionA, b: c.intentionB, filDejaLu: dejaLu }) : null;
  const etape = c.etape !== null && Object.hasOwn(ETAPES_EQUIPE, c.etape) ? ETAPES_EQUIPE[c.etape]! : null;
  const tickets = c.actions.some((a) => (GESTES_TICKET as readonly string[]).includes(a));
  const pourquoi: string[] = [];
  if (precis !== null) pourquoi.push(precis);
  else if (raison !== null) pourquoi.push(raison);
  // Carte qui répond : la raison de la réponse (motif), puis les règles citées (§ et R), jamais un code.
  if (!laissee) {
    const exacte = Object.hasOwn(MOTIFS_REPONSE, c.motif) ? MOTIFS_REPONSE[c.motif]! : raisonExacte(c.motif, { a: c.intentionA, b: c.intentionB });
    if (exacte !== null && !estRaisonGenerique(exacte)) pourquoi.push(/[.!?]$/.test(exacte) ? exacte : `${exacte}.`);
  }
  if (bloque) pourquoi.push(`Ce type de réponse n’est pas encore ouvert au service${nom === null ? '' : ` (${nom.toLocaleLowerCase('fr-FR')})`} : il vous l’aurait laissée.`);
  if (precis === null) pourquoi.push(...reglesEquipe(c.regle));
  const ch = cheminDecision({ route: c.route, codeMessage: c.codeMessage, regle: c.regle, etape: c.etape });
  const parQui = ch.par === 'correction' ? CARTE.cheminPar.correction(ch.consigne!) : CARTE.cheminPar[ch.par];
  const chemin = ch.flux === null ? parQui : `${CARTE.cheminFlux(libelleFlux(ch.flux))} ${parQui}`;
  const raisonCle = laissee ? raisonSimulee(c.motif, c.route, c.routeAujourdhui) : null;
  // POURQUOI-1216 : la cause exacte (ce qui a arrêté, ce qui manque, ce qu'il faudrait changer) remplace l'étape et le regroupement, trop larges
  // (« Lecture du sujet par les deux lecteurs », « Les deux lectures ne s'accordent pas » collés à des causes différentes). Sans phrase : l'ancien affichage.
  const explication = laissee && !bloque ? explicationDe(c.motif) : null;
  const sansParcours = laissee && !bloque ? sujetSansParcours(c) : null;
  const derrierePiece = laissee && !bloque ? texteDerrierePiece(c) : null;
  const gestesFuturlog = gestes.some((g) => g.genre === 'reclamation' || g.genre === 'relance');
  // « Non simulé » ne se dit que d'une simulation : une décision réelle dit ce qui a eu lieu.
  const nonSimule = reel ? [] : [
    ...(gestesFuturlog ? [CARTE.nonSimuleFuturlog] : []),
    ...(c.codeMessage === 'T3' || raisonCle === 'remboursement' ? [CARTE.nonSimuleSolution] : []),
  ];
  const aucunGeste = gestes.length === 0;
  const headline = laissee ? CARTE.laissee(reel) : rien || aucunGeste ? CARTE.rien(reel) : gestes[0]!.phrase;
  // Comparaison : un geste préparé mais pas encore ouvert est jugé sur la route prévue ; la phrase d'écart le dit (jamais « la même chose » que « laissée »).
  // Juge v2 (H12 e) : la ligne « Écart » découle de la gravité posée ; un écart v1 « concordant » sous une grave ou une bénigne devient « répondu autrement »
  // (jamais « la même chose » au-dessus de « aurait sans doute fait autrement »).
  const g = c.concordance?.gravite ?? null;
  const differe = g === 'divergence_grave' || g === 'divergence_benigne';
  const ecart = c.concordance === null ? null : differe && c.concordance.ecart === 'concordant' ? 'autre_reponse' as const : c.concordance.ecart;
  const comparaison = c.concordance === null || ecart === null ? null : {
    equipe: c.concordance.processusEquipe !== null && Object.hasOwn(PROCESSUS_EQUIPE, c.concordance.processusEquipe) ? PROCESSUS_EQUIPE[c.concordance.processusEquipe]! : CARTE.equipeInconnue,
    service: bloque && gestes.length > 0 ? `${headline} ${CARTE.siOuvert(gestes[0]!.phrase)}` : headline,
    ecart: bloque && ecart === 'concordant' ? CARTE.concordantSiOuvert : ECARTS_EQUIPE[ecart],
    // Juge v2 (H12 e, lot J5 partiel) : seulement pour la version courante du juge (celle que la mesure compte : sinon l'avis demandé ne compterait nulle part).
    // Une grave sans avis demande un avis ; une bénigne classée le dit ; rien pour une cause à revoir (non classée, équipe qui demande), ni pour les autres.
    controle: !c.concordance.courante ? null
      : g === 'divergence_grave' && c.avis.length === 0 ? CARTE.controleGrave
        : g === 'divergence_benigne' && c.concordance.causeGravite !== null && (CAUSES_BENIGNES_CLASSEES as readonly string[]).includes(c.concordance.causeGravite) ? CARTE.controleBenigne
          // Étape de l'échantillon : une demande ouverte depuis « À vérifier » dit quelle étape juger ; marquée tant qu'aucun avis n'est donné.
          : (g === 'meme_issue' || g === 'issue_compatible') && c.avis.length === 0 && echantillon.has(`${c.cible.genre}-${c.cible.id}`) ? CARTE.controleEchantillon : null,
  };
  const rang = c.cible.genre === 'simulation' ? c.rang : null;
  const mon = c.avis.find((a) => a.auteur === moi);
  const sortie = reel
    ? ([c.agi.envoye ? CARTE.agi.envoye : null, c.agi.ticket ? CARTE.agi.reclamation : null, c.agi.brouillon ? CARTE.agi.brouillon : null] as (string | null)[]).filter((x): x is string => x !== null).join(' ') || CARTE.agi.rien
    : CARTE.rienPart;
  return {
    genre: c.cible.genre, id: c.cible.id, cle: `${c.cible.genre}-${c.cible.id}`, le: c.le,
    titre: reel ? CARTE.titreDecision : CARTE.titreSimulation,
    rang, rangPhrase: rang === null ? null : rang > 1 && c.reponseEquipeLe === null ? CARTE.rangOuvert : CARTE.rang(rang), sansReponsesPrecedentes: !reel && c.contexteEquipeRetire,
    laissee, rien: rien || (!laissee && aucunGeste), headline, gestes: bloque || !laissee ? gestes : [], gestesSiAutorise: bloque,
    pourquoi, chemin, faits: faitsDe(c), arret: laissee ? (explication?.arret ?? etape) : null,
    manque: raisonCle === null ? null : [explication?.manque ?? RAISONS_SIMULEES[raisonCle], derrierePiece, sansParcours].filter((x): x is string => x !== null)
      // Relecture du tour 2 : chaque raison finit sa phrase (« … votre équipe Et même sans cela » se lisait d'un bloc).
      .map((x, i, t) => (t.length > 1 && !/[.!?]$/.test(x) ? `${x}.` : x)).join(' '),
    automatiser: explication?.automatiser ?? null, nonSimule,
    relance: tickets && !laissee && !reel ? CARTE.relance : null,
    sortie, comparaison, reponseLe: reel ? null : c.reponseEquipeLe, avis: { mon: mon === undefined ? null : avisVue(mon), autres: c.avis.filter((a) => a.auteur !== moi).length },
  };
}

// Clés des étapes de l'échantillon de la semaine, d'après les cartes à vérifier de la mesure (store/mesure-juge.ts cartesAVerifier) : une seule source.
export const echantillonDe = (cartes: readonly { cible: { genre: string; id: number }; raison: string }[]): ReadonlySet<string> =>
  new Set(cartes.filter((x) => x.raison === 'echantillon').map((x) => `${x.cible.genre}-${x.cible.id}`));

// --- Retour de l'avis (adresse de la page après la server action) ---

export interface RetourAvis { issue: string | null; refus: string | null; carte: string | null; attendu: string | null }
const ATTENDUS_CARTE: readonly string[] = [...Object.keys(TYPES_EQUIPE)];
// Paramètres de l'adresse, relus : la carte visée (`simulation-12`), l'issue ou le refus, et ce qu'il aurait fallu faire (liste fermée seulement).
export function retourAvis(r: Record<string, string | string[] | undefined>): RetourAvis {
  const un = (k: string): string | null => (typeof r[k] === 'string' ? r[k] as string : null);
  const carte = un('avis_carte');
  const attendu = un('avis_attendu');
  return {
    issue: un('avis'), refus: un('avis_refus'), carte: carte !== null && /^(simulation|decision)-\d{1,10}$/.test(carte) ? carte : null,
    attendu: attendu !== null && ATTENDUS_CARTE.includes(attendu) ? attendu : null,
  };
}
