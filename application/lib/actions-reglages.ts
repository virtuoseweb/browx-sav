// Cartes des actions du service sur /reglages (H13, lot A ; conception `h12/h13-fonctionnel.md` §3.3). Règle PURE : à partir des réglages tels que
// la page les lit (store/reglages.ts reglagesAffiches) et de quelques faits du jour, chaque carte dit sa position, ce qu'elle fait VRAIMENT
// (core/gestes.ts effetReel : la même porte que l'exécuteur, jamais une phrase recopiée), les positions proposées, et ce qui partirait seul.
// « Automatique » est proposé pour toute action que l'exécuteur sait faire seule de bout en bout (jobs/actions.ts) : annulation, changement d'adresse
// (revue de H13 : il attend seul la saisie de la nouvelle adresse dans Shopify) et remboursement. Le renvoi et la réponse tirée de ce que le service sait
// ne le sont pas encore : le MAGASIN refuse `auto` pour eux (core/gestes-positions.ts AUTOMATIQUE_NON_DISPONIBLE, une seule source, suites
// H13-RENVOI-EXECUTEUR, H13-K8-AUTONOME de tasks/todo.md) et la carte le dit, sans bouton. Un réglage illisible : rien ne part, jamais une phrase
// d'ouverture. Deux phrases : celle de l'administration (effetReel) et celle de l'équipe, sans mot interdit (lib/mots-equipe.ts).
import { effetReel } from '../../core/gestes.ts';
import type { ActionReglee, CodeEffet, EtatReglages, PositionGeste } from '../../core/gestes.ts';
import { AUTOMATIQUE_NON_DISPONIBLE, CLES_GESTES, CLES_PREUVES, CLE_DISJONCTEUR_GESTES, CLE_GESTE_REMBOURSEMENT, CLE_GESTE_REPONSE_BASE, PLAFOND_BASE_JOUR, PLAFOND_BASE_PASSAGE } from '../../core/gestes-positions.ts';
import { versionApiPermise } from '../../core/remboursement.ts';
import type { ReglageAffiche } from '../../store/reglages.ts';

export type ActionCarte = ActionReglee;
export const ACTIONS_CARTES: readonly ActionCarte[] = ['annulation', 'adresse', 'renvoi', 'remboursement', 'reponse_base'];
export const CLE_ACTION: Readonly<Record<ActionCarte, string>> = {
  annulation: CLES_GESTES.annulation, adresse: CLES_GESTES.adresse, renvoi: CLES_GESTES.renvoi, remboursement: CLE_GESTE_REMBOURSEMENT, reponse_base: CLE_GESTE_REPONSE_BASE,
};
// Ce que l'exécuteur sait faire seul aujourd'hui : lu du magasin (même source que le refus de changerReglage), jamais une constante d'écran.
export const autoDisponible = (a: ActionCarte): boolean => AUTOMATIQUE_NON_DISPONIBLE[CLE_ACTION[a]] === undefined;
// Plafond du jour lu par la porte de chaque action (core/gestes-positions.ts PLAFONDS).
export const CLE_PLAFOND_JOUR: Readonly<Record<ActionCarte, string>> = {
  annulation: 'gestes_max_par_jour', adresse: 'gestes_max_par_jour', renvoi: 'renvois_max_par_jour', remboursement: 'remboursement_auto_max_jour_centimes',
  reponse_base: 'reponse_base_auto_max_jour',
};
export const CLE_PLAFOND_UNITE = 'remboursement_auto_max_centimes';

export interface FaitsReglages {
  // Déjà fait aujourd'hui par le service : nombre d'actions automatiques préparées (annulation et adresse partagent leur plafond), centimes remboursés.
  aujourdhui: Partial<Record<ActionCarte, number>>;
  // Version de l'API Shopify écrite par le dernier passage (passages.version_api_shopify) ; null : aucun passage ne l'a écrite.
  versionApi: { valeur: string | null; le: Date | null } | null;
  // Lecture des comptes du jour en échec (lib/gestes-page.ts faitsReglages) : la carte le dit, jamais un zéro inventé.
  compteIllisible?: boolean;
}
export type CodeCarte = CodeEffet | 'illisible' | 'auto_indisponible' | 'renvoi_non_prepare' | 'proposee';
export interface CarteAction {
  action: ActionCarte;
  cle: string;
  position: PositionGeste | null; // null : illisible en base
  parDefaut: boolean; // clé absente : défaut de core/gestes-positions.ts
  effet: { code: CodeCarte; phrase: string };
  effetEquipe: string;
  positionsOffertes: PositionGeste[];
  autoIndisponible: string | null; // pourquoi « Automatique » n'est pas proposé
  effetSiAuto: string | null; // ce qui partirait seul en position automatique, réglages actuels (panneau)
  complements: string[];
}

const ILLISIBLE = 'Un réglage est illisible en base : par prudence, rien ne part seul et aucun clic n’agit.';

// Phrases de l'équipe (vue de /reglages pour Myriam et Cindy) : le même code que l'effet, en mots de l'équipe.
function phraseEquipe(action: ActionCarte, code: CodeCarte, phraseAdmin: string, plafond: number | null, aujourdhui: number): string {
  const remb = action === 'remboursement';
  switch (code) {
    case 'illisible': return 'Je n’arrive pas à lire un réglage : par prudence, rien n’est fait.';
    case 'arret': return 'Le service est en pause : rien n’est fait, les fiches attendent.';
    case 'coupe': return 'Coupé : le service ne prépare rien pour vous.';
    case 'ombre': return 'Le service observe seulement : il ne vous prépare plus rien de nouveau ; ce qui est déjà préparé attend votre clic.';
    case 'clic_impossible': return 'Préparé pour vous ; votre clic est impossible tant que vos envois sont coupés.';
    case 'apres_clic': return remb ? 'Préparé pour vous ; quand l’annulation vient du service, il rembourse au prochain créneau après votre validation.' : 'Préparé pour vous ; le service agit dans les minutes qui suivent votre clic.';
    case 'a_vous_dans_shopify': return 'Préparé pour vous ; après votre validation, vous remboursez vous-même dans Shopify.';
    case 'auto_envoi_coupe': case 'auto_mode': case 'auto_disjoncteur': return 'Automatique demandé, mais rien ne part seul pour l’instant : les fiches attendent votre clic.';
    case 'auto_version_api': return 'Automatique demandé ; pour l’instant, les remboursements attendent votre validation, puis vous les faites dans Shopify.';
    case 'auto_sans_preuve': return 'Automatique demandé ; tant que Simon n’a pas fait le premier essai, les remboursements attendent votre validation.';
    case 'auto_sans_plafond': return 'Automatique demandé, mais aucune limite par jour n’est fixée : les fiches attendent votre clic.';
    case 'auto_plafond_atteint': return 'Limite du jour atteinte : les suivantes attendent votre clic jusqu’à demain.';
    case 'auto': return remb ? `Le service rembourse seul les annulations qu’il a faites, dans une limite par jour (aujourd’hui : ${euros(aujourdhui)}).`
      : action === 'adresse' ? `Dès que vous saisissez la nouvelle adresse dans Shopify, le service demande seul le changement à Futurlog, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}).`
        : `Le service le fait seul, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}).`;
    case 'auto_indisponible': return 'Automatique pas encore disponible pour cette action : rien ne part seul.';
    case 'renvoi_non_prepare': return 'Le service ne prépare encore aucun renvoi : faites-les vous-même, comme d’habitude.';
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
  const v = (k: string): string | null => r[k]?.effective ?? null;
  const auto = autoDisponible(action);
  const offertes: PositionGeste[] = auto ? ['coupe', 'confirme', 'auto'] : ['coupe', 'confirme'];
  const aujourdhui = faits.aujourdhui[action] ?? 0;
  const brut = [v('interrupteur_arret'), v('envoi_actif'), v('envoi_manuel_actif'), v('mode_cron'), base ? v('mode_question_produit') : '',
    base ? v('disjoncteur_question_produit') : v(CLE_DISJONCTEUR_GESTES), v(CLE_PLAFOND_JOUR[action]), remb ? v(CLE_PLAFOND_UNITE) : '', remb ? v(CLES_PREUVES.refundcreate) : ''];
  const etat = (p: PositionGeste): EtatReglages => ({
    position: p,
    arret: v('interrupteur_arret') === 'oui',
    envoiActif: v('envoi_actif') === 'oui',
    envoiManuelActif: v('envoi_manuel_actif') === 'oui',
    modeCron: base ? plusBas(v('mode_cron')!, v('mode_question_produit')!) : v('mode_cron') as EtatReglages['modeCron'],
    disjoncteurOuvert: (base ? v('disjoncteur_question_produit') : v(CLE_DISJONCTEUR_GESTES)) === 'ouvert',
    plafondJour: plafondDe(v(CLE_PLAFOND_JOUR[action])),
    ...(remb ? { plafondUnite: plafondDe(v(CLE_PLAFOND_UNITE)), preuve: v(CLES_PREUVES.refundcreate) === 'oui', versionApiPermise: versionApiPermise(faits.versionApi?.valeur ?? null) } : {}),
    aujourdhui,
  });
  let effet: CarteAction['effet'];
  if (position === null || brut.some((x) => x === null)) effet = { code: 'illisible', phrase: ILLISIBLE };
  else {
    const e = effetReel(action, etat(position));
    if (position === 'auto' && !auto && e.code !== 'arret') effet = { code: 'auto_indisponible', phrase: 'Automatique demandé, mais pas encore disponible pour cette action : rien ne part seul. Remettez « À confirmer » ou coupez.' };
    else if (action === 'renvoi' && position === 'confirme' && e.code !== 'arret') effet = { code: 'renvoi_non_prepare', phrase: 'À confirmer : le service ne prépare encore aucune fiche de renvoi ; les renvois se font à la main.' };
    else if (base && position === 'confirme' && e.code !== 'arret') effet = { code: 'proposee', phrase: '« Proposer une réponse » peut insérer une réponse tirée de ce que le service sait. Elle ne part que si une personne clique sur Envoyer.' };
    else effet = e;
  }
  const COMPTE_ILLISIBLE = 'Le compte du jour n’a pas pu être lu : le chiffre affiché n’est pas fiable.';
  const compteDouteux = faits.compteIllisible === true && (effet.code === 'auto' || effet.code === 'auto_plafond_atteint');
  if (compteDouteux) effet = { code: effet.code, phrase: `${effet.phrase} ${COMPTE_ILLISIBLE}` };
  const effetSiAuto = auto && effet.code !== 'illisible' ? effetReel(action, etat('auto')).phrase : null;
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
  if (base) complements.push(`Plafonds fixes de la réponse tirée de ce que le service sait : ${PLAFOND_BASE_PASSAGE} par passage et ${PLAFOND_BASE_JOUR} par jour au plus.`);
  return {
    action, cle, position, parDefaut: lu?.brute === null, effet,
    effetEquipe: compteDouteux ? 'Automatique ; le compte du jour n’a pas pu être lu.' : phraseEquipe(action, effet.code, effet.phrase, plafondDe(v(CLE_PLAFOND_JOUR[action])), aujourdhui),
    positionsOffertes: offertes, autoIndisponible: AUTOMATIQUE_NON_DISPONIBLE[cle] ?? null, effetSiAuto, complements,
  };
}

// Revue de H13 : plafonds et preuves SANS EFFET aujourd'hui (leur action n'a pas d'automatique disponible, ou aucun exécuteur ne fait l'appel) : la
// page ne dessine pas leur panneau et le dit (jamais « les actions partent seules » pour un réglage que rien ne lit).
const ACTION_DU_PLAFOND: Readonly<Record<string, string>> = {
  gestes_max_par_jour: CLES_GESTES.annulation, renvois_max_par_jour: CLES_GESTES.renvoi, renvois_valeur_max_jour_centimes: CLES_GESTES.renvoi,
  renvois_max_par_demandeur_90_jours: CLES_GESTES.renvoi, remboursement_auto_max_centimes: CLE_GESTE_REMBOURSEMENT,
  remboursement_auto_max_jour_centimes: CLE_GESTE_REMBOURSEMENT, reponse_base_auto_max_jour: CLE_GESTE_REPONSE_BASE,
};
export const plafondSansEffet = (cle: string): boolean => AUTOMATIQUE_NON_DISPONIBLE[ACTION_DU_PLAFOND[cle] ?? ''] !== undefined;
export const SANS_EFFET_PLAFOND = 'Sans effet aujourd’hui : la position automatique de cette action n’est pas encore disponible, rien ne lit ce plafond.';
// Preuve d'orderCreate : aucun exécuteur ne crée encore de commande de renvoi (suite H13-RENVOI-EXECUTEUR).
export const preuveSansEffet = (cle: string): boolean => cle === CLES_PREUVES.ordercreate;
export const SANS_EFFET_PREUVE = 'Sans effet aujourd’hui : le service ne crée encore aucune commande de renvoi, aucun appel n’en dépend.';
// Ce que dit chaque preuve : Simon la pose lui-même après SON premier appel réel, fait sur la boutique de développement et relu dans Shopify.
export const PREUVE_TEXTE: Readonly<Record<string, string>> = {
  [CLES_PREUVES.ordercancel]: 'Posez-la après votre premier essai d’annulation sans remboursement sur la boutique de développement, relu dans Shopify (commande annulée, rien remboursé). Sans elle, une personne annule dans Shopify.',
  [CLES_PREUVES.ordercreate]: 'Posez-la après votre premier essai de commande de renvoi à 0 € sur la boutique de développement, relu dans Shopify.',
  [CLES_PREUVES.refundcreate]: 'Posez-la après votre premier essai de remboursement sur la boutique de développement, relu dans Shopify (montant et paiement d’origine). Sans elle, une personne rembourse dans Shopify.',
};
export const PREUVE_EFFET: Readonly<Record<string, string>> = {
  [CLES_PREUVES.ordercancel]: 'Le service annule lui-même dans Shopify, sans rembourser, après avoir relu la commande juste avant ; jamais deux fois.',
  [CLES_PREUVES.ordercreate]: SANS_EFFET_PREUVE,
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
