// Cartes des actions du service sur /reglages (H13, lot A ; conception `h12/h13-fonctionnel.md` §3.3). Règle PURE : à partir des réglages tels que
// la page les lit (store/reglages.ts reglagesAffiches) et de quelques faits du jour, chaque carte dit sa position, ce qu'elle fait VRAIMENT
// (core/gestes.ts effetReel : la même porte que l'exécuteur, jamais une phrase recopiée), les positions proposées, et ce qui partirait seul.
// « Automatique » est proposé pour chaque action (H13, fin : l'exécuteur sait toutes les faire seul, jobs/actions.ts) : annulation, changement d'adresse
// (il attend seul la saisie de la nouvelle adresse dans Shopify), renvoi (trois plafonds relus à l'intention), remboursement et réponse tirée de ce
// que le service sait (K8 : plafonds par passage et par jour réglables, plafond mensuel de dépense IA exigé). Un réglage illisible : rien ne part,
// jamais une phrase d'ouverture. Deux phrases : celle de l'administration (effetReel) et celle de l'équipe, sans mot interdit (lib/mots-equipe.ts).
import { CLE_SEPARATEUR, cleFormules } from '../../core/futurlog-mail.ts';
import { effetReel, limitesRenvoiManquantes } from '../../core/gestes.ts';
import type { ActionReglee, CodeEffet, EtatReglages, LimiteRenvoi, PositionGeste } from '../../core/gestes.ts';
import {
  CLES_GESTES, CLES_PLAFONDS_BASE, CLES_PREUVES, CLE_CONSTAT_LU_FUTURLOG, CLE_DISJONCTEUR_GESTES, CLE_GESTE_REMBOURSEMENT, CLE_GESTE_REPONSE_BASE, CLE_REMBOURSEMENT_PERIMETRE, CLE_RENVOI_APRES_PERTE,
  CLES_PLAFONDS_REMBOURSEMENT, perimetreRemboursementDeValeur, plafondBaseDeValeur, SANS_PLAFOND,
} from '../../core/gestes-positions.ts';
import type { PerimetreRemboursement, PlafondRemboursement } from '../../core/gestes-positions.ts';
import { plafondRemboursementLu } from './gestes-ecran.ts';
import { REGLES_EXECUTABLES, versionApiPermise } from '../../core/remboursement.ts';
import type { ReglageAffiche } from '../../store/reglages.ts';

export type ActionCarte = ActionReglee;
export const ACTIONS_CARTES: readonly ActionCarte[] = ['annulation', 'adresse', 'renvoi', 'remboursement', 'reponse_base', 'tva', 'retour'];
export const CLE_ACTION: Readonly<Record<ActionCarte, string>> = {
  annulation: CLES_GESTES.annulation, adresse: CLES_GESTES.adresse, renvoi: CLES_GESTES.renvoi, remboursement: CLE_GESTE_REMBOURSEMENT, reponse_base: CLE_GESTE_REPONSE_BASE,
  tva: CLES_GESTES.tva, retour: CLES_GESTES.retour,
};
// Plafond du jour lu par la porte de chaque action (core/gestes-positions.ts PLAFONDS).
export const CLE_PLAFOND_JOUR: Readonly<Record<ActionCarte, string>> = {
  annulation: 'gestes_max_par_jour', adresse: 'gestes_max_par_jour', renvoi: 'renvois_max_par_jour', remboursement: 'remboursement_auto_max_jour_centimes',
  reponse_base: 'reponse_base_auto_max_jour', tva: 'gestes_max_par_jour', retour: 'gestes_max_par_jour',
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
  // Ce que ferait la position « à confirmer », réglages actuels (panneau de Simon) : la même porte (effetReel), jamais une phrase fixe ; la réponse tirée
  // de la base y est seulement proposée dans une demande (phrase `proposee`).
  effetSiConfirme: string | null;
  complements: string[];
  // Ce que l'équipe doit savoir en plus de sa phrase (écart E4) : l'étape Shopify de l'annulation faite par une personne tant que la preuve manque,
  // lue sur la même valeur que le complément de l'administration.
  complementsEquipe: string[];
  // Remboursement (H13) : périmètre réglé (`remboursement_perimetre`), sa phrase, et le panneau qui passe à l'autre valeur en nommant son effet réel.
  perimetre?: PerimetreCarte;
}
export interface PerimetreCarte {
  cle: string;
  valeur: PerimetreRemboursement | null; // null : illisible en base (l'exécuteur lit alors le défaut étroit)
  parDefaut: boolean;
  phrase: string; // administration : ce que couvre la valeur en vigueur
  autre: PerimetreRemboursement;
  // Panneau de Simon, par valeur visée : ce qu'elle couvre, puis l'effet réel de la carte avec elle, réglages actuels (core/gestes.ts effetReel).
  effets: Readonly<Record<PerimetreRemboursement, string>>;
  // Équipe : ce que couvre la valeur, seulement quand le service rembourse lui-même (effet `apres_clic`, `auto` ou `auto_plafond_atteint`) ; sinon null et
  // la sous-rangée n'est pas rendue pour elle (perimetreVuParLEquipe) : rien ne dirait que le service rembourse quand la carte dit qu'il ne le fait pas.
  equipe: string | null;
}
// Libellés des deux valeurs (contrôle de Simon, état de la sous-rangée) ; mots de l'équipe, sans « montant ferme ».
export const MOTS_PERIMETRE: Readonly<Record<PerimetreRemboursement, string>> = { annulations_du_service: 'Annulations du service', fiches_a_montant: 'Aussi les autres fiches' };
// Ce que couvre chaque valeur, en mots de l'administration : les règles exécutables (core/remboursement.ts REGLES_EXECUTABLES, vérifiée par
// lib/actions-reglages.spec.ts) et la conversation sûre de l'exécuteur (store/remboursements.ts FIL_DE_FICHE).
// Le titre de la sous-rangée (« Fiches remboursées par le service ») n'est pas répété dans la phrase.
export const PHRASES_PERIMETRE: Readonly<Record<PerimetreRemboursement, string>> = {
  annulations_du_service: 'Seulement celles nées d’une annulation qu’il a faite lui-même ; les autres se remboursent à la main dans Shopify.',
  fiches_a_montant: 'Aussi celles qui ne viennent pas d’une de ses annulations, quand le montant se calcule seul depuis Shopify (commande annulée avant l’expédition, ou produit endommagé d’une commande à un seul article) et si la demande tient en une seule conversation avec la cliente, pour lui écrire ; sinon, une personne rembourse dans Shopify.',
};
const PHRASES_PERIMETRE_EQUIPE: Readonly<Record<PerimetreRemboursement, string>> = {
  annulations_du_service: 'Le service rembourse seulement les commandes qu’il a annulées lui-même ; les autres, vous les remboursez dans Shopify.',
  fiches_a_montant: 'Le service rembourse aussi les autres commandes annulées avant l’expédition, et le produit endommagé d’une commande à un seul article, si la demande tient en une seule conversation avec la cliente ; sinon, vous remboursez dans Shopify.',
};
const REMBOURSE_LUI_MEME: readonly CodeCarte[] = ['apres_clic', 'auto', 'auto_plafond_atteint'];
// Sous-rangée du périmètre dans la vue de l'équipe : seulement quand sa phrase existe (le service rembourse lui-même).
export const perimetreVuParLEquipe = (c: CarteAction): boolean => c.perimetre?.equipe !== null && c.perimetre?.equipe !== undefined;
export const REGLES_PERIMETRE_LARGE: readonly string[] = REGLES_EXECUTABLES;

const ILLISIBLE = 'Un réglage est illisible en base : par prudence, rien ne part seul et aucun clic n’agit.';
const PROPOSEE = '« Proposer une réponse » peut insérer une réponse tirée de la base de connaissance. Elle ne part que si une personne clique sur Envoyer.';

// Phrases de l'équipe (vue de /reglages pour Myriam et Cindy) : le même code que l'effet, en mots de l'équipe.
function phraseEquipe(action: ActionCarte, code: CodeCarte, phraseAdmin: string, plafond: number | null, aujourdhui: number, manquants?: readonly LimiteRenvoi[], large = false, sansLimiteJour = false): string {
  const remb = action === 'remboursement';
  switch (code) {
    case 'illisible': return 'Je n’arrive pas à lire un réglage : par prudence, rien n’est fait.';
    case 'arret': return 'Le service est en pause : rien n’est fait, les fiches attendent.';
    case 'coupe': return 'Coupé : le service ne prépare rien pour vous.';
    case 'ombre': return 'Le service observe seulement : il ne vous prépare plus rien de nouveau ; ce qui est déjà préparé attend votre clic.';
    case 'clic_impossible': return 'Préparé pour vous ; votre clic est impossible tant que vos envois sont coupés.';
    case 'apres_clic': return remb ? (large ? 'Préparé pour vous ; quand le montant est sûr, le service rembourse à la tournée suivante après votre validation.'
      : 'Préparé pour vous ; quand l’annulation vient du service, il rembourse à la tournée suivante après votre validation.')
      : action === 'renvoi' ? 'Quand vous dites que Futurlog reconnaît l’erreur, le renvoi est préparé ; le service le crée dans les minutes qui suivent votre clic.'
        : 'Préparé pour vous ; le service agit dans les minutes qui suivent votre clic.';
    case 'a_vous_dans_shopify': return action === 'renvoi'
      ? 'Quand vous dites que Futurlog reconnaît l’erreur, le renvoi est préparé ; après votre clic, vous le créez dans Shopify et donnez son numéro, le service prévient la cliente.'
      : 'Préparé pour vous ; après votre validation, vous remboursez vous-même dans Shopify.';
    case 'auto_envoi_coupe': case 'auto_mode': case 'auto_disjoncteur': return action === 'reponse_base' ? 'Automatique demandé, mais rien ne part seul pour l’instant.'
      : 'Automatique demandé, mais rien ne part seul pour l’instant : les fiches attendent votre clic.';
    case 'auto_version_api': return 'Automatique demandé ; pour l’instant, les remboursements attendent votre validation, puis vous les faites dans Shopify.';
    case 'auto_sans_preuve': if (action === 'annulation') return 'Automatique dès qu’une première annulation aura réussi avec votre clic ; d’ici là, chacune attend votre clic.';
      return action === 'renvoi'
      ? 'Automatique demandé ; tant que Simon n’a pas fait le premier essai, vous créez le renvoi dans Shopify et donnez son numéro.'
      : 'Automatique demandé ; tant que Simon n’a pas fait le premier essai, les remboursements attendent votre validation.';
    case 'auto_sans_plafond_ia': return 'Automatique demandé, mais la limite de dépense du mois n’est pas fixée ou elle est atteinte : la réponse d’attente part comme avant.';
    case 'auto_sans_plafond': return action === 'reponse_base' ? 'Automatique demandé, mais aucune limite par jour n’est fixée pour l’automatique : la réponse d’attente part comme avant.'
      : action === 'renvoi' ? `Automatique demandé, mais ${limitesRenvoiManquantes(manquants)} : les fiches attendent votre clic.`
        : 'Automatique demandé, mais aucune limite par jour n’est fixée : les fiches attendent votre clic.';
    case 'auto_plafond_atteint': return action === 'reponse_base' ? 'Limite du jour atteinte : les questions suivantes reçoivent la réponse d’attente jusqu’à demain.'
      : 'Limite du jour atteinte : les suivantes attendent votre clic jusqu’à demain.';
    case 'auto': return remb ? `Le service rembourse seul ${large ? 'quand le montant est sûr, même si l’annulation ne vient pas de lui' : 'les annulations qu’il a faites'}, ${sansLimiteJour ? 'sans limite par jour' : 'dans une limite par jour'} (aujourd’hui : ${euros(aujourdhui)}).`
      : action === 'adresse' ? `Dès que vous saisissez la nouvelle adresse dans Shopify, le service demande seul le changement à Futurlog, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}).`
        : action === 'renvoi' ? `Quand vous dites que Futurlog reconnaît l’erreur, le service crée seul le renvoi à la tournée suivante, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}) ; au-delà d’une limite, il attend votre clic.`
          : action === 'reponse_base' ? `Le service répond seul aux questions sur un produit, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}) ; sinon, la réponse d’attente part comme avant.`
            : `Le service le fait seul, ${plafond ?? 0} par jour au plus (aujourd’hui : ${aujourdhui}).`;
    case 'proposee': return phraseAdmin;
  }
}
const euros = (c: number): string => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')} €`;
const plafondDe = (v: string | null | undefined): number | null => (v === undefined || v === null || v === 'aucun' ? null : Number(v));
// Plafonds du remboursement : `sans_plafond` (valeur explicite de l'administration) se lit comme tel, jamais comme NaN (lib/gestes-ecran.ts plafondRemboursementLu).
const plafondRembDe = (v: string | null | undefined): PlafondRemboursement => plafondRemboursementLu(v ?? null);
// Périmètre lu comme l'exécuteur (jobs/actions.ts reglagesRemboursement) : illisible = défaut étroit, mais la carte le dit illisible.
const perimetreLu = (v: string | null): PerimetreRemboursement | null => {
  try {
    return perimetreRemboursementDeValeur(v);
  } catch {
    return null;
  }
};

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
    base ? v('disjoncteur_question_produit') : v(CLE_DISJONCTEUR_GESTES), v(CLE_PLAFOND_JOUR[action]), remb ? v(CLE_PLAFOND_UNITE) : '', remb ? v(CLES_PREUVES.refundcreate) : '', remb ? v(CLE_REMBOURSEMENT_PERIMETRE) ?? '' : '',
    ...(renvoi ? [v(CLES_PREUVES.ordercreate), ...CLES_PLAFONDS_RENVOI.map(v), v(CLE_RENVOI_APRES_PERTE)] : []), ...(base ? CLES_PLAFONDS_BASE.map(v) : [])];
  const pb = base ? plafondsBaseLus(v) : null;
  // Renvoi (revue de H13, fin) : les limites qui manquent, nommées par la carte.
  const manquants: LimiteRenvoi[] = renvoi ? ([['jour', CLE_PLAFOND_JOUR.renvoi], ['valeur', CLES_PLAFONDS_RENVOI[0]], ['cliente', CLES_PLAFONDS_RENVOI[1]]] as const)
    .filter(([, k]) => plafondDe(v(k)) === null).map(([l]) => l) : [];
  const perimetre = remb ? perimetreLu(r[CLE_REMBOURSEMENT_PERIMETRE] === undefined ? null : v(CLE_REMBOURSEMENT_PERIMETRE) ?? 'illisible') : null;
  // Lot V3a : le constat lu de Futurlog est ouvert (même condition que le service, store/constats-lus.ts constatLuOuvert) ; il ne concerne que le renvoi et l'adresse.
  // Il ne lit rien tant que le séparateur de l'historique ou la liste de phrases propre à l'action est vide (core/futurlog-mail.ts) : la carte ne promet alors aucun effet.
  const constatLuOuvert = (renvoi || action === 'adresse') && v(CLE_CONSTAT_LU_FUTURLOG) === 'oui' && v('mode_cron') === 'envoi'
    && (v(CLE_SEPARATEUR) ?? '') !== '' && (v(cleFormules(renvoi ? 'erreur_reconnue' : 'adresse_modifiee')) ?? '') !== '';
  const etat = (p: PositionGeste, per: PerimetreRemboursement = perimetre ?? 'annulations_du_service'): EtatReglages => ({
    position: p,
    arret: v('interrupteur_arret') === 'oui',
    envoiActif: v('envoi_actif') === 'oui',
    envoiManuelActif: v('envoi_manuel_actif') === 'oui',
    modeCron: base ? plusBas(v('mode_cron')!, v('mode_question_produit')!) : v('mode_cron') as EtatReglages['modeCron'],
    disjoncteurOuvert: (base ? v('disjoncteur_question_produit') : v(CLE_DISJONCTEUR_GESTES)) === 'ouvert',
    plafondJour: remb ? plafondRembDe(v(CLE_PLAFOND_JOUR[action])) : plafondDe(v(CLE_PLAFOND_JOUR[action])),
    ...(remb ? { plafondUnite: plafondRembDe(v(CLE_PLAFOND_UNITE)), preuve: v(CLES_PREUVES.refundcreate) === 'oui', versionApiPermise: versionApiPermise(faits.versionApi?.valeur ?? null), perimetre: per } : {}),
    ...(action === 'annulation' ? { preuve: v(CLES_PREUVES.ordercancel) === 'oui' } : {}),
    ...(constatLuOuvert ? { constatLu: true } : {}),
    ...(renvoi ? { preuve: v(CLES_PREUVES.ordercreate) === 'oui', plafondsRenvoiComplets: CLES_PLAFONDS_RENVOI.every((k) => plafondDe(v(k)) !== null), plafondsRenvoiManquants: manquants } : {}),
    ...(base && pb !== null ? { plafondsBase: pb, plafondIa: faits.plafondIa ?? null, appelsBaseJour: faits.appelsBaseDuJour ?? 0 } : {}),
    aujourdhui,
  });
  let effet: CarteAction['effet'];
  if (position === null || brut.some((x) => x === null) || (base && pb === null) || (remb && perimetre === null)) effet = { code: 'illisible', phrase: ILLISIBLE };
  else {
    const e = effetReel(action, etat(position));
    if (base && position === 'confirme' && e.code !== 'arret') effet = { code: 'proposee', phrase: PROPOSEE };
    else effet = e;
  }
  const COMPTE_ILLISIBLE = 'Le compte du jour n’a pas pu être lu : le chiffre affiché n’est pas fiable.';
  const compteDouteux = faits.compteIllisible === true && (effet.code === 'auto' || effet.code === 'auto_plafond_atteint');
  if (compteDouteux) effet = { code: effet.code, phrase: `${effet.phrase} ${COMPTE_ILLISIBLE}` };
  const effetSiAuto = effet.code !== 'illisible' ? effetReel(action, etat('auto')).phrase : null;
  const confirme = effet.code !== 'illisible' ? effetReel(action, etat('confirme')) : null;
  const effetSiConfirme = confirme === null ? null : base && confirme.code !== 'arret' ? PROPOSEE : confirme.phrase;
  const complements: string[] = [];
  if (action === 'annulation') {
    complements.push(v(CLES_PREUVES.ordercancel) === 'oui'
      ? 'Annulation dans Shopify : faite par le service, sans rembourser.'
      : 'Annulation dans Shopify : faite par une personne, sans rembourser, tant que le premier appel n’est pas prouvé (Preuves du premier appel, plus bas).');
    complements.push('Réponse de Futurlog : le service lit seul l’annulation dans le suivi ; un refus écrit par Futurlog se note sur la fiche.');
  }
  const complementsEquipe: string[] = [];
  const agit = !['illisible', 'arret', 'coupe', 'ombre'].includes(effet.code);
  if (action === 'annulation' && agit && v(CLES_PREUVES.ordercancel) !== 'oui') {
    complementsEquipe.push('Pour l’instant, l’annulation dans Shopify est faite par une personne, sans rembourser ; le service fait le reste.');
  }
  let carteperimetre: PerimetreCarte | undefined;
  if (remb) {
    complements.push(phraseVersionApi(faits.versionApi));
    const autre: PerimetreRemboursement = perimetre === 'fiches_a_montant' ? 'annulations_du_service' : 'fiches_a_montant';
    const effetDe = (v: PerimetreRemboursement): string => (position === null || effet.code === 'illisible' ? PHRASES_PERIMETRE[v]
      : `${PHRASES_PERIMETRE[v]} Avec les réglages actuels : ${effetReel('remboursement', etat(position, v)).phrase}`);
    carteperimetre = {
      cle: CLE_REMBOURSEMENT_PERIMETRE, valeur: perimetre, parDefaut: r[CLE_REMBOURSEMENT_PERIMETRE]?.brute === null,
      phrase: perimetre === null ? 'Réglage illisible en base ; par prudence, seulement celles nées d’une annulation qu’il a faite.' : `${PHRASES_PERIMETRE[perimetre]} Jamais deux fois.`,
      autre,
      effets: { annulations_du_service: effetDe('annulations_du_service'), fiches_a_montant: effetDe('fiches_a_montant') },
      equipe: perimetre !== null && REMBOURSE_LUI_MEME.includes(effet.code) ? PHRASES_PERIMETRE_EQUIPE[perimetre] : null,
    };
  }
  if (renvoi) {
    complements.push(v(CLE_RENVOI_APRES_PERTE) === 'oui'
      ? 'Renvoi après une perte confirmée par Futurlog : ouvert (réglage « Renvoi après une perte », plus bas).'
      : 'Renvoi après une perte confirmée par Futurlog : fermé ; seul le renvoi après une erreur de préparation est préparé (réglage « Renvoi après une perte », plus bas).');
    complements.push('En automatique, trois limites sont relues juste avant de créer le renvoi : nombre et valeur du jour, renvois de la même cliente sur 90 jours. Au-delà, ou valeur inconnue, la fiche attend un clic.');
    complements.push('Un seul renvoi par commande ; le renvoi part à l’adresse de la commande d’origine, jamais une adresse gardée par le service.');
  }
  if (base) {
    if (pb !== null) complements.push(`Limites de la réponse tirée de la base de connaissance : ${pb.parPassage} par tournée et ${pb.parJour} par jour au plus (réglables plus bas) ; en automatique, la plus basse des limites du jour s’applique.`);
    complements.push('En automatique, seule la première question d’une cliente reçoit une réponse tirée de la base de connaissance, relue juste avant l’envoi ; sinon, ou si un doute reste, la réponse d’attente part et la demande vous revient.');
  }
  const constatLuEquipe = constatLuOuvert && ['apres_clic', 'a_vous_dans_shopify', 'auto'].includes(effet.code)
    ? (renvoi ? ' Le service fait aussi ce constat seul quand Futurlog écrit qu’il reconnaît l’erreur.' : ' Le service fait aussi ce constat seul quand Futurlog écrit que l’adresse est modifiée.') : '';
  const plafondJour = plafondDe(v(CLE_PLAFOND_JOUR[action]));
  const plafondEquipe = pb !== null && plafondJour !== null ? Math.min(plafondJour, pb.parJour) : plafondJour;
  return {
    action, cle, position, parDefaut: lu?.brute === null, effet,
    effetEquipe: compteDouteux ? 'Automatique ; le compte du jour n’a pas pu être lu.' : phraseEquipe(action, effet.code, effet.phrase, plafondEquipe, aujourdhui, manquants, perimetre === 'fiches_a_montant', remb && v(CLE_PLAFOND_JOUR.remboursement) === SANS_PLAFOND) + constatLuEquipe,
    positionsOffertes: offertes, effetSiAuto, effetSiConfirme, complements, complementsEquipe, ...(carteperimetre === undefined ? {} : { perimetre: carteperimetre }),
  };
}

// Phrases de la rangée d'une limite (app/(app)/reglages/rangees.tsx Nombre) : la réponse tirée de la base n'a pas de fiche (revue de H13, fin) ; sans son
// plafond propre à l'automatique, la réponse d'attente part comme avant.
export function phrasesPlafond(cle: string): { sans: string; avec: string; fixer: string; retirer: string; sansLimite?: string; mettreSansLimite?: string } {
  // Limites de la réponse tirée de la base (toujours un nombre, jamais « aucune ») : par tournée, le compteur naît à chaque passage (jobs/actions.ts
  // compteurDeBase) ; par jour, toutes les rédactions du jour de Paris comptent (store/connaissance.ts appelsReponseBaseDuJour).
  if (cle === 'reponse_base_max_par_passage') {
    return {
      sans: '', retirer: '',
      avec: 'En automatique, au-delà, la question reçoit la réponse d’attente et la demande vous revient ; le compte repart à chaque tournée.',
      fixer: 'Le nouveau nombre s’applique dès la tournée suivante.',
    };
  }
  if (cle === 'reponse_base_max_par_jour') {
    return {
      sans: '', retirer: '',
      avec: 'Les essais et « Proposer une réponse » comptent aussi. Au-delà, plus aucune réponse tirée de la base de connaissance n’est écrite ce jour-là : la question reçoit la réponse d’attente ; le compte repart à minuit, heure de Paris.',
      fixer: 'Le nouveau nombre s’applique dès la tournée suivante.',
    };
  }
  if (cle === CLE_PLAFOND_JOUR.reponse_base) {
    return {
      sans: 'Sans plafond, aucune réponse tirée de la base de connaissance ne part seule : la réponse d’attente part comme avant.',
      avec: 'Au-delà, la question reçoit la réponse d’attente ; le compte repart à minuit, heure de Paris.',
      fixer: 'Dans la limite de ce plafond, les réponses tirées de ce que le service sait partent seules, sans action de l’équipe.',
      retirer: 'Plus aucune réponse tirée de la base de connaissance ne part seule : la réponse d’attente partira comme avant.',
    };
  }
  // Plafond par fiche (montant d'un remboursement) ou sur 90 jours (renvois d'une même cliente) : aucun compte du jour, donc pas de « minuit ».
  const avec = cle === CLE_PLAFOND_UNITE ? 'Au-delà de ce montant, la fiche attend un clic.'
    : cle === CLES_PLAFONDS_RENVOI[1] ? 'Au-delà, le renvoi suivant pour la même cliente attend un clic ; le compte porte sur les 90 derniers jours.'
      : 'Au-delà, la fiche suivante attend un clic ; le compte repart à minuit, heure de Paris.';
  const remboursement = CLES_PLAFONDS_REMBOURSEMENT.includes(cle);
  return {
    sans: 'Sans plafond, rien ne part seul : chaque fiche automatique attend un clic.',
    // Valeur explicite « sans plafond » (décision de Simon du 2026-12-01, remboursement d'une commande pas encore colisée) : posée par l'administration seule.
    ...(remboursement ? {
      sansLimite: 'Aucune limite : le service rembourse seul, sans limite de montant, tant que les autres conditions sont réunies.',
      mettreSansLimite: 'Le service rembourse seul sans aucune limite de montant (ni par remboursement ni par jour), dès que les autres conditions sont réunies : commande annulée par lui, pièces vérifiées, position automatique.',
    } : {}),
    avec,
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
  [CLES_PREUVES.orderupdate]: 'Posez-la après votre premier essai d’ajout de numéro de TVA sur une commande de la boutique de développement, relu dans Shopify (attribut ajouté, rien d’autre changé). Sans elle, la fiche attend : personne n’agit à votre place.',
  [CLES_PREUVES.refundcreate]: 'Posez-la après votre premier essai de remboursement sur la boutique de développement, relu dans Shopify (montant et paiement d’origine). Sans elle, une personne rembourse dans Shopify.',
};
export const PREUVE_EFFET: Readonly<Record<string, string>> = {
  [CLES_PREUVES.ordercancel]: 'Le service annule lui-même dans Shopify, sans rembourser, après avoir relu la commande juste avant ; jamais deux fois.',
  [CLES_PREUVES.ordercreate]: 'Le service crée lui-même la commande de renvoi à 0 € dans Shopify, après avoir relu la commande d’origine juste avant ; jamais deux fois, une issue inconnue n’est jamais rejouée.',
  [CLES_PREUVES.orderupdate]: 'Le service ajoute lui-même le numéro de TVA à la commande dans Shopify, après avoir relu ses attributs juste avant ; jamais deux fois, une issue inconnue n’est jamais rejouée.',
  [CLES_PREUVES.refundcreate]: 'Le service rembourse lui-même dans Shopify les fiches de son périmètre (réglage sur la carte du remboursement), selon la position du remboursement, après avoir relu la commande juste avant ; jamais deux fois.',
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
