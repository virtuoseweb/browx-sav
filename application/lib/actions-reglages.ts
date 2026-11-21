// Cartes des actions du service sur /reglages (H13, lot A ; conception `h12/h13-fonctionnel.md` §3.3). Règle PURE : à partir des réglages tels que
// la page les lit (store/reglages.ts reglagesAffiches) et de quelques faits du jour, chaque carte dit sa position, ce qu'elle fait VRAIMENT
// (core/gestes.ts effetReel : la même porte que l'exécuteur, jamais une phrase recopiée), les positions proposées, et ce qui partirait seul.
// « Automatique » est proposé pour chaque action (H13, fin : l'exécuteur sait toutes les faire seul, jobs/actions.ts) : annulation, changement d'adresse
// (il attend seul la saisie de la nouvelle adresse dans Shopify), renvoi (trois plafonds relus à l'intention), remboursement et réponse tirée de ce
// que le service sait (K8 : plafonds par passage et par jour réglables, plafond mensuel de dépense IA exigé). Un réglage illisible : rien ne part,
// jamais une phrase d'ouverture. Deux phrases : celle de l'administration (effetReel) et celle de l'équipe, sans mot interdit (lib/mots-equipe.ts).
import { effetReel, limitesRenvoiManquantes } from '../../core/gestes.ts';
import type { ActionReglee, CodeEffet, EtatReglages, LimiteRenvoi, PositionGeste } from '../../core/gestes.ts';
import {
  CLES_GESTES, CLES_PLAFONDS_BASE, CLES_PREUVES, CLE_DISJONCTEUR_GESTES, CLE_GESTE_REMBOURSEMENT, CLE_GESTE_REPONSE_BASE, CLE_RENVOI_APRES_PERTE, plafondBaseDeValeur,
} from '../../core/gestes-positions.ts';
import { versionApiPermise } from '../../core/remboursement.ts';
import type { ReglageAffiche } from '../../store/reglages.ts';

export type ActionCarte = ActionReglee;
export const ACTIONS_CARTES: readonly ActionCarte[] = ['annulation', 'adresse', 'renvoi', 'remboursement', 'reponse_base'];
export const CLE_ACTION: Readonly<Record<ActionCarte, string>> = {
  annulation: CLES_GESTES.annulation, adresse: CLES_GESTES.adresse, renvoi: CLES_GESTES.renvoi, remboursement: CLE_GESTE_REMBOURSEMENT, reponse_base: CLE_GESTE_REPONSE_BASE,
};
// Plafond du jour lu par la porte de chaque action (core/gestes-positions.ts PLAFONDS).
export const CLE_PLAFOND_JOUR: Readonly<Record<ActionCarte, string>> = {
  annulation: 'gestes_max_par_jour', adresse: 'gestes_max_par_jour', renvoi: 'renvois_max_par_jour', remboursement: 'remboursement_auto_max_jour_centimes',
  reponse_base: 'reponse_base_auto_max_jour',
};
export const CLE_PLAFOND_UNITE = 'remboursement_auto_max_centimes';
// Renvoi (H13, fin) : deux plafonds de plus, relus à l'intention avec celui du jour (store/gestes.ts reserverIntentionRenvoi).
export const CLES_PLAFONDS_RENVOI = ['renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'] as const;

export interface FaitsReglages {
  // Déjà fait aujourd'hui par le service : nombre d'actions automatiques préparées (annulation et adresse partagent leur plafond), centimes remboursés.
  aujourdhui: Partial<Record<ActionCarte, number>>;
  // Version de l'API Shopify écrite par le dernier passage (passages.version_api_shopify) ; null : aucun passage ne l'a écrite.
  versionApi: { valeur: string | null; le: Date | null } | null;
  // Lecture des comptes du jour en échec (lib/gestes-page.ts faitsReglages) : la carte le dit, jamais un zéro inventé.
  compteIllisible?: boolean;
  // État du plafond mensuel de dépense IA (store/appels-ia.ts lireCouts) : la réponse tirée de la base ne part seule que sous un plafond fixé et non
  // atteint ; null ou absent : illisible, rien ne part seul (même porte que le passage, jobs/actions.ts tenterBase).
  plafondIa?: EtatReglages['plafondIa'];
  // Appels de rédaction de la réponse tirée de la base du jour, tout chemin (store/connaissance.ts appelsReponseBaseDuJour) : la porte de l'exécuteur les
  // compte contre la limite du jour (revue de H13, fin).
  appelsBaseDuJour?: number;
}
export type CodeCarte = CodeEffet | 'illisible' | 'proposee';
export interface CarteAction {
  action: ActionCarte;
  cle: string;
  position: PositionGeste | null; // null : illisible en base
  parDefaut: boolean; // clé absente : défaut de core/gestes-positions.ts
  effet: { code: CodeCarte; phrase: string };
  effetEquipe: string;
  positionsOffertes: PositionGeste[];
  effetSiAuto: string | null; // ce qui partirait seul en position automatique, réglages actuels (panneau)
  complements: string[];
}

const ILLISIBLE = 'Un réglage est illisible en base : par prudence, rien ne part seul et aucun clic n’agit.';

// Phrases de l'équipe (vue de /reglages pour Myriam et Cindy) : le même code que l'effet, en mots de l'équipe.
function phraseEquipe(action: ActionCarte, code: CodeCarte, phraseAdmin: string, plafond: number | null, aujourdhui: number, manquants?: readonly LimiteRenvoi[]): string {
  const remb = action === 'remboursement';
  switch (code) {
    case 'illisible': return 'Je n’arrive pas à lire un réglage : par prudence, rien n’est fait.';
    case 'arret': return 'Le service est en pause : rien n’est fait, les fiches attendent.';
    case 'coupe': return 'Coupé : le service ne prépare rien pour vous.';
    case 'ombre': return 'Le service observe seulement : il ne vous prépare plus rien de nouveau ; ce qui est déjà préparé attend votre clic.';
    case 'clic_impossible': return 'Préparé pour vous ; votre clic est impossible tant que vos envois sont coupés.';
    case 'apres_clic': return remb ? 'Préparé pour vous ; quand l’annulation vient du service, il rembourse au prochain créneau après votre validation.'
      : action === 'renvoi' ? 'Quand vous dites que Futurlog reconnaît l’erreur, le renvoi est préparé ; le service le crée dans les minutes qui suivent votre clic.'
        : 'Préparé pour vous ; le service agit dans les minutes qui suivent votre clic.';
    case 'a_vous_dans_shopify': return action === 'renvoi'
      ? 'Quand vous dites que Futurlog reconnaît l’erreur, le renvoi est préparé ; après votre clic, vous le créez dans Shopify et donnez son numéro, le service prévient la cliente.'
      : 'Préparé pour vous ; après votre validation, vous remboursez vous-même dans Shopify.';
    case 'auto_envoi_coupe': case 'auto_mode': case 'auto_disjoncteur': return action === 'reponse_base' ? 'Automatique demandé, mais rien ne part seul pour l’instant.'
      : 'Automatique demandé, mais rien ne part seul pour l’instant : les fiches attendent votre clic.';
    case 'auto_version_api': return 'Automatique demandé ; pour l’instant, les remboursements attendent votre validation, puis vous les faites dans Shopify.';
    case 'auto_sans_preuve': return action === 'renvoi'
      ? 'Automatique demandé ; tant que Simon n’a pas fait le premier essai, vous créez le renvoi dans Shopify et donnez son numéro.'
      : 'Automatique demandé ; tant que Simon n’a pas fait le premier essai, les remboursements attendent votre validation.';
    case 'auto_sans_plafond_ia': return 'Automatique demandé, mais la limite de dépense du mois n’est pas fixée ou elle est atteinte : la réponse d’attente part comme avant.';
    case 'auto_sans_plafond': return action === 'reponse_base' ? 'Automatique demandé, mais aucune limite par jour n’est fixée pour l’automatique : la réponse d’attente part comme avant.'
      : action === 'renvoi' ? `Automatique demandé, mais ${limitesRenvoiManquantes(manquants)} : les fiches attendent votre clic.`
        : 'Automatique demandé, mais aucune limite par jour n’est fixée : les fiches attendent votre clic.';
    case 'auto_plafond_atteint': return action === 'reponse_base' ? 'Limite du jour atteinte : les questions suivantes reçoivent la réponse d’attente jusqu’à demain.'
      : 'Limite du jour atteinte : les suivantes attendent votre clic jusqu’à demain.';
    case 'auto': return remb ? `Le service rembourse seul les annulations qu’il a faites, dans une limite par jour (aujourd’hui : ${euros(aujourdhui)}).`
      : action === 'adresse' ? `Dès que vous saisissez la nouvelle adresse dans Shopify, le service demande seul le changement à Futurlog, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}).`
        : action === 'renvoi' ? `Quand vous dites que Futurlog reconnaît l’erreur, le service crée seul le renvoi au créneau suivant, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}) ; au-delà d’une limite, il attend votre clic.`
          : action === 'reponse_base' ? `Le service répond seul aux questions sur un produit, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}) ; sinon, la réponse d’attente part comme avant.`
            : `Le service le fait seul, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}).`;
    case 'proposee': return phraseAdmin;
  }
}
const euros = (c: number): string => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')} €`;
const plafondDe = (v: string | null | undefined): number | null => (v === undefined || v === null || v === 'aucun' ? null : Number(v));

// Mode effectif du flux « Question produit » : le plus bas du passage planifié et du mode du flux (store/db.ts modeEffectif).
const ORDRE = ['ombre', 'brouillon', 'envoi'] as const;
const plusBas = (a: string, b: string): EtatReglages['modeCron'] => ORDRE[Math.min(ORDRE.indexOf(a as never), ORDRE.indexOf(b as never))]!;

export function carteAction(action: ActionCarte, r: Readonly<Record<string, ReglageAffiche>>, faits: FaitsReglages): CarteAction {
  const cle = CLE_ACTION[action];
  const lu = r[cle];
  const position = (lu?.effective ?? null) as PositionGeste | null;
  const base = action === 'reponse_base';
  const remb = action === 'remboursement';
  const renvoi = action === 'renvoi';
  const v = (k: string): string | null => r[k]?.effective ?? null;
  const offertes: PositionGeste[] = ['coupe', 'confirme', 'auto'];
  const aujourdhui = faits.aujourdhui[action] ?? 0;
  const brut = [v('interrupteur_arret'), v('envoi_actif'), v('envoi_manuel_actif'), v('mode_cron'), base ? v('mode_question_produit') : '',
    base ? v('disjoncteur_question_produit') : v(CLE_DISJONCTEUR_GESTES), v(CLE_PLAFOND_JOUR[action]), remb ? v(CLE_PLAFOND_UNITE) : '', remb ? v(CLES_PREUVES.refundcreate) : '',
    ...(renvoi ? [v(CLES_PREUVES.ordercreate), ...CLES_PLAFONDS_RENVOI.map(v), v(CLE_RENVOI_APRES_PERTE)] : []), ...(base ? CLES_PLAFONDS_BASE.map(v) : [])];
  const pb = base ? plafondsBaseLus(v) : null;
  // Renvoi (revue de H13, fin) : les limites qui manquent, nommées par la carte.
  const manquants: LimiteRenvoi[] = renvoi ? ([['jour', CLE_PLAFOND_JOUR.renvoi], ['valeur', CLES_PLAFONDS_RENVOI[0]], ['cliente', CLES_PLAFONDS_RENVOI[1]]] as const)
    .filter(([, k]) => plafondDe(v(k)) === null).map(([l]) => l) : [];
  const etat = (p: PositionGeste): EtatReglages => ({
    position: p,
    arret: v('interrupteur_arret') === 'oui',
    envoiActif: v('envoi_actif') === 'oui',
    envoiManuelActif: v('envoi_manuel_actif') === 'oui',
    modeCron: base ? plusBas(v('mode_cron')!, v('mode_question_produit')!) : v('mode_cron') as EtatReglages['modeCron'],
    disjoncteurOuvert: (base ? v('disjoncteur_question_produit') : v(CLE_DISJONCTEUR_GESTES)) === 'ouvert',
    plafondJour: plafondDe(v(CLE_PLAFOND_JOUR[action])),
    ...(remb ? { plafondUnite: plafondDe(v(CLE_PLAFOND_UNITE)), preuve: v(CLES_PREUVES.refundcreate) === 'oui', versionApiPermise: versionApiPermise(faits.versionApi?.valeur ?? null) } : {}),
    ...(renvoi ? { preuve: v(CLES_PREUVES.ordercreate) === 'oui', plafondsRenvoiComplets: CLES_PLAFONDS_RENVOI.every((k) => plafondDe(v(k)) !== null), plafondsRenvoiManquants: manquants } : {}),
    ...(base && pb !== null ? { plafondsBase: pb, plafondIa: faits.plafondIa ?? null, appelsBaseJour: faits.appelsBaseDuJour ?? 0 } : {}),
    aujourdhui,
  });
  let effet: CarteAction['effet'];
  if (position === null || brut.some((x) => x === null) || (base && pb === null)) effet = { code: 'illisible', phrase: ILLISIBLE };
  else {
    const e = effetReel(action, etat(position));
    if (base && position === 'confirme' && e.code !== 'arret') effet = { code: 'proposee', phrase: '« Proposer une réponse » peut insérer une réponse tirée de ce que le service sait. Elle ne part que si une personne clique sur Envoyer.' };
    else effet = e;
  }
  const COMPTE_ILLISIBLE = 'Le compte du jour n’a pas pu être lu : le chiffre affiché n’est pas fiable.';
  const compteDouteux = faits.compteIllisible === true && (effet.code === 'auto' || effet.code === 'auto_plafond_atteint');
  if (compteDouteux) effet = { code: effet.code, phrase: `${effet.phrase} ${COMPTE_ILLISIBLE}` };
  const effetSiAuto = effet.code !== 'illisible' ? effetReel(action, etat('auto')).phrase : null;
  const complements: string[] = [];
  if (action === 'annulation') {
    complements.push(v(CLES_PREUVES.ordercancel) === 'oui'
      ? 'Annulation dans Shopify : faite par le service, sans rembourser.'
      : 'Annulation dans Shopify : faite par une personne, sans rembourser, tant que le premier appel n’est pas prouvé (Preuves du premier appel, plus bas).');
    complements.push('Réponse de Futurlog : le service lit seul l’annulation dans le suivi ; un refus écrit par Futurlog se note sur la fiche.');
  }
  if (remb) {
    complements.push('Le service ne rembourse que les fiches nées d’une annulation qu’il a faite lui-même, jamais deux fois ; les autres fiches se remboursent à la main dans Shopify.');
    complements.push(phraseVersionApi(faits.versionApi));
  }
  if (renvoi) {
    complements.push(v(CLE_RENVOI_APRES_PERTE) === 'oui'
      ? 'Renvoi après une perte confirmée par Futurlog : ouvert (réglage « Renvoi après une perte », plus bas).'
      : 'Renvoi après une perte confirmée par Futurlog : fermé ; seul le renvoi après une erreur de préparation est préparé (réglage « Renvoi après une perte », plus bas).');
    complements.push('En automatique, trois limites sont relues juste avant de créer le renvoi : nombre et valeur du jour, renvois de la même cliente sur 90 jours. Au-delà, ou valeur inconnue, la fiche attend un clic.');
    complements.push('Un seul renvoi par commande ; le renvoi part à l’adresse de la commande d’origine, jamais une adresse gardée par le service.');
  }
  if (base) {
    if (pb !== null) complements.push(`Limites de la réponse tirée de ce que le service sait : ${pb.parPassage} par créneau et ${pb.parJour} par jour au plus (réglables plus bas) ; en automatique, la plus basse des limites du jour s’applique.`);
    complements.push('En automatique, seule la première question d’une cliente reçoit une réponse tirée de ce que le service sait, relue juste avant l’envoi ; sinon, ou si un doute reste, la réponse d’attente part et la demande vous revient.');
  }
  const plafondJour = plafondDe(v(CLE_PLAFOND_JOUR[action]));
  const plafondEquipe = pb !== null && plafondJour !== null ? Math.min(plafondJour, pb.parJour) : plafondJour;
  return {
    action, cle, position, parDefaut: lu?.brute === null, effet,
    effetEquipe: compteDouteux ? 'Automatique ; le compte du jour n’a pas pu être lu.' : phraseEquipe(action, effet.code, effet.phrase, plafondEquipe, aujourdhui, manquants),
    positionsOffertes: offertes, effetSiAuto, complements,
  };
}

// Phrases de la carte d'un plafond (cartes-actions.tsx CartePlafond) : la réponse tirée de la base n'a pas de fiche (revue de H13, fin) ; sans son
// plafond propre à l'automatique, la réponse d'attente part comme avant.
export function phrasesPlafond(cle: string): { sans: string; avec: string; fixer: string; retirer: string } {
  if (cle === CLE_PLAFOND_JOUR.reponse_base) {
    return {
      sans: 'Sans plafond, aucune réponse tirée de ce que le service sait ne part seule : la réponse d’attente part comme avant.',
      avec: 'Au-delà, la question reçoit la réponse d’attente ; le compte repart à minuit, heure de Paris.',
      fixer: 'Dans la limite de ce plafond, les réponses tirées de ce que le service sait partent seules, sans action de l’équipe.',
      retirer: 'Plus aucune réponse tirée de ce que le service sait ne part seule : la réponse d’attente partira comme avant.',
    };
  }
  return {
    sans: 'Sans plafond, rien ne part seul : chaque fiche automatique attend un clic.',
    avec: 'Au-delà, la fiche suivante attend un clic ; le compte repart à minuit, heure de Paris.',
    fixer: 'Dans la limite de ce plafond, les actions en position automatique partent seules, sans clic de l’équipe.',
    retirer: 'Plus rien ne part seul pour cette action : chaque fiche automatique attendra un clic.',
  };
}

// Plafonds de la réponse tirée de la base (H13, fin, §4) : lus par la même règle que le passage (core/gestes-positions.ts plafondBaseDeValeur) ;
// une valeur hors bornes rend null, la carte dit alors « illisible », jamais un plafond supposé.
function plafondsBaseLus(v: (k: string) => string | null): { parPassage: number; parJour: number } | null {
  try {
    const [p, j] = CLES_PLAFONDS_BASE.map((k) => plafondBaseDeValeur(k, v(k)));
    return { parPassage: p!, parJour: j! };
  } catch {
    return null;
  }
}
// Ce que dit chaque preuve : Simon la pose lui-même après SON premier appel réel, fait sur la boutique de développement et relu dans Shopify.
export const PREUVE_TEXTE: Readonly<Record<string, string>> = {
  [CLES_PREUVES.ordercancel]: 'Posez-la après votre premier essai d’annulation sans remboursement sur la boutique de développement, relu dans Shopify (commande annulée, rien remboursé). Sans elle, une personne annule dans Shopify.',
  [CLES_PREUVES.ordercreate]: 'Posez-la après votre premier essai de commande de renvoi à 0 € sur la boutique de développement, relu dans Shopify (même cliente, articles, montant nul). Sans elle, une personne crée le renvoi dans Shopify et donne son numéro.',
  [CLES_PREUVES.refundcreate]: 'Posez-la après votre premier essai de remboursement sur la boutique de développement, relu dans Shopify (montant et paiement d’origine). Sans elle, une personne rembourse dans Shopify.',
};
export const PREUVE_EFFET: Readonly<Record<string, string>> = {
  [CLES_PREUVES.ordercancel]: 'Le service annule lui-même dans Shopify, sans rembourser, après avoir relu la commande juste avant ; jamais deux fois.',
  [CLES_PREUVES.ordercreate]: 'Le service crée lui-même la commande de renvoi à 0 € dans Shopify, après avoir relu la commande d’origine juste avant ; jamais deux fois, une issue inconnue n’est jamais rejouée.',
  [CLES_PREUVES.refundcreate]: 'Le service rembourse lui-même dans Shopify les fiches nées de ses annulations, selon la position du remboursement, après avoir relu la commande juste avant ; jamais deux fois.',
};

// Version de l'API Shopify : celle que le dernier passage a écrite (correction 7), jamais une variable de l'application.
export function phraseVersionApi(v: FaitsReglages['versionApi']): string {
  const date = v?.le ? ` (passage du ${new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(v.le)})` : '';
  if (v === null || v.valeur === null) return 'Version de l’API Shopify : aucun passage ne l’a encore écrite, donc aucun remboursement par le service.';
  if (!versionApiPermise(v.valeur)) return `Version de l’API Shopify : ${v.valeur}${date}, antérieure à 2026-01 : aucun remboursement par le service.`;
  return `Version de l’API Shopify : ${v.valeur}${date}.`;
}

// Montant saisi en euros sur /reglages (« 50 », « 50,5 », « 50,50 », « 1 000 ») → centimes en texte pour le magasin (plafonds `*_centimes`). Une saisie
// illisible (lettres, trois décimales, négatif) rend une chaîne vide : le magasin la refuse (valeur_invalide), jamais un arrondi silencieux.
export function eurosEnCentimes(saisie: string): string {
  const s = saisie.replace(/[\s  ]/g, '').replace(',', '.');
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(s);
  if (m === null) return '';
  return String(Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0')));
}

// Rangée « Réponses tirées de ce que le service sait » de la vue de l'équipe (/reglages) : la position effective lue telle quelle. Automatique (H13,
// fin) se dit comme telle et se coupe, comme « à confirmer » ; une valeur inconnue ou illisible se lit coupée, sans bouton.
export function rangeeReponseBase(geste: string | null): { etat: 'auto' | 'confirme' | 'coupe' | 'illisible'; coupable: boolean } {
  if (geste === 'auto' || geste === 'confirme') return { etat: geste, coupable: true };
  return { etat: geste === 'coupe' ? 'coupe' : 'illisible', coupable: false };
}
