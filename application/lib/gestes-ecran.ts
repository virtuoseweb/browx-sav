// Actions préparées par le service (H12 b, lot F) : règle PURE du clic, partagée par la fiche (components/fiche-geste.tsx : le bouton n'est dessiné que
// si le clic est permis, sinon la phrase dit pourquoi) et par les actions serveur (app/(app)/remboursements/commandes-geste.ts : même règle relue juste
// avant d'écrire). Un clic compte comme « texte vu » (core/gestes.ts porteReponseGeste) : il n'est permis que si la porte de la réponse qu'il fera partir
// est ouverte À CET INSTANT et si l'étape a une suite (`sans_suite` sinon). H13 : aucune preuve ne ferme plus un clic (une étape Shopify sans sa preuve
// du premier appel est faite par une personne plus loin), aucun constat n'est fermé par le code. Sinon rien n'est écrit. Une fiche DÉJÀ confirmée dont la porte se ferme ensuite (pause, envois depuis l'application coupés) attend sa réouverture, puis l'exécuteur
// relit tout avant d'agir ; coupée, elle revient à confirmer si rien n'a commencé (jobs/actions.ts avancerUnGeste). La fiche le dit (porteEnCours), jamais
// « Je m'en occupe » porte fermée. Refuser, « Plus lieu d'être », « trop tard » et « Je reprends la main » ne font rien partir : toujours permis.
import { articlesManquants, articlesRenvoyes, etapeSuivante, porteReponseGeste, reponseDuRenvoi } from '../../core/gestes.ts';
import type { EtapeGeste, LigneRenvoi, MotifPorte, PositionGeste, ReglagesPorte, TypeGeste } from '../../core/gestes.ts';
import { ErreurModele, rendreMessageDe, rendreNouveauDe } from '../../core/modeles.ts';
import { cheminRemboursement, ficheDansLePerimetre, plafondRemboursement, REGLE_EQUIPE, REGLES_DU_SERVICE, REGLES_EXECUTABLES, versionApiPermise } from '../../core/remboursement.ts';
import type { RegleRemboursement } from '../../core/remboursement.ts';
import { CLES_PREUVES, CLE_REMBOURSEMENT_PERIMETRE, perimetreRemboursementDeValeur, SANS_PLAFOND } from '../../core/gestes-positions.ts';
import type { PerimetreRemboursement, PlafondRemboursement } from '../../core/gestes-positions.ts';

export interface ReglagesClic {
  position: PositionGeste | null; // null : réglage illisible en base
  arret: boolean;
  envoiManuelActif: boolean;
  // H13 : faits de la porte automatique (envoi_actif, mode_cron, disjoncteur_gestes, plafond du jour). Absents ou illisibles : jamais supposée ouverte.
  envoiActif?: boolean;
  modeCron?: 'ombre' | 'brouillon' | 'envoi' | null;
  disjoncteurGestes?: boolean;
  plafondJour?: number | null;
  // Renvoi (H13, fin) : les deux autres plafonds relus à l'intention (valeur du jour, cliente sur 90 jours) ; faux : la porte automatique est fermée.
  plafondsRenvoiComplets?: boolean;
}
export type MotifClic = MotifPorte | 'position_illisible' | 'reglages_illisibles' | 'sans_suite';
// `confirmer` : la fiche est déjà à l'état « confirmé » sans clic (née en automatique) et attend un clic (correction 16) : bouton « confirmer ».
export type ClicPermis = { permis: true; confirmer?: true } | { permis: false; motif: MotifClic };
// Réglages d'une fiche lus par la page et par l'action serveur (store/reglages.ts reglagesAffiches, store/db.ts reglagesEnvoiManuel) : une valeur
// illisible ne devient jamais une ouverture (position null, mode null, arrêt de sûreté ouvert, plafond null).
export function reglagesClicDe(
  type: TypeGeste, r: Readonly<Record<string, { effective: string | null } | undefined>>, m: { arret: boolean; actif: boolean },
): ReglagesClic {
  const v = (k: string): string | null => r[k]?.effective ?? null;
  const plafond = v(type === 'renvoi' ? 'renvois_max_par_jour' : 'gestes_max_par_jour');
  const mode = v('mode_cron');
  return {
    position: v(`geste_${type}`) as PositionGeste | null, arret: m.arret, envoiManuelActif: m.actif, envoiActif: v('envoi_actif') === 'oui',
    modeCron: mode === 'ombre' || mode === 'brouillon' || mode === 'envoi' ? mode : null, disjoncteurGestes: v('disjoncteur_gestes') !== 'ferme',
    plafondJour: plafond === null || plafond === 'aucun' ? null : Number(plafond),
    ...(type === 'renvoi' ? { plafondsRenvoiComplets: ['renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'].every((k) => { const x = v(k); return x !== null && x !== 'aucun'; }) } : {}),
  };
}
// Qui rembourse une fiche (H13 §5.2, jobs/actions.ts rembourserUne) : le service seulement pour une fiche dans le périmètre réglé
// (`remboursement_perimetre`, core/remboursement.ts ficheDansLePerimetre : par défaut née d'une annulation qu'il a faite, `gesteId`), dont la réponse
// à la cliente a une conversation sûre (`filConnu`, store/remboursements.ts filsConnusDesFiches), règle exécutable, preuve du premier remboursement
// posée et version d'API permise ; « au clic » quand « Je valide » ouvre la porte
// « à confirmer » (envois depuis l'application ouverts, sans pause) ; « seul » en automatique, porte automatique ouverte et deux plafonds posés.
// Sinon une personne rembourse dans Shopify. La fiche le dit AVANT le clic : « Je valide » ne doit jamais faire partir de l'argent sans le nommer.
// `rendue` (revue de H13) : le service a relu la commande juste avant de rembourser et refusé (montant changé, plusieurs paiements, déjà remboursé…) ;
// la fiche porte ce code (`detail`, store/remboursements.ts rendreFicheAUnePersonne) et revient à une personne pour toujours : « Je l'ai fait » rendu.
export type ModeRemboursement = 'personne' | 'rendue' | 'service_au_clic' | 'service_seul';
export const parLeService = (m: ModeRemboursement): boolean => m === 'service_au_clic' || m === 'service_seul';
// Vérification de H13 (constats 1 et 2) : même règle que l'exécuteur (core/remboursement.ts cheminRemboursement et plafondRemboursement). `seul`
// seulement si le service passera : porte automatique ouverte et montant dans les deux plafonds (seule la somme du jour peut le faire attendre
// demain) ; une fiche validée garde la porte automatique quand « à confirmer » est fermée ; sinon « Je l'ai fait » reste à une personne.
// `montantProposeCentimes` absent (undefined) : suite d'une annulation, montant pas encore connu, seuls les plafonds posés comptent.
// `filConnu` absent : celui d'une fiche liée à une annulation du service (gesteId posé), comme avant le réglage du périmètre.
export function perimetreAffiche(r: Readonly<Record<string, { effective: string | null } | undefined>>): PerimetreRemboursement {
  try {
    return perimetreRemboursementDeValeur(r[CLE_REMBOURSEMENT_PERIMETRE]?.effective ?? null);
  } catch {
    return 'annulations_du_service'; // illisible : le défaut étroit, comme l'exécuteur
  }
}
export function modeRemboursement(
  f: { gesteId: number | null; regle: string; detail?: string | null; montantProposeCentimes?: number | null; valideePar?: string | null; filConnu?: boolean },
  r: Readonly<Record<string, { effective: string | null } | undefined>>, m: { arret: boolean; actif: boolean }, versionApi: string | null,
): ModeRemboursement {
  const v = (k: string): string | null => r[k]?.effective ?? null;
  if ((f.detail ?? null) !== null) return 'rendue';
  const lie = f.gesteId !== null;
  // Demande de l'équipe (REMBOURSEMENT-EQUIPE-1219) : aucune réponse à la cliente, donc aucune conversation exigée ; au clic seulement (plus bas).
  const equipe = f.regle === REGLE_EQUIPE;
  if (!ficheDansLePerimetre(perimetreAffiche(r), f) || !(equipe || (f.filConnu ?? lie))) return 'personne';
  if (!REGLES_DU_SERVICE.includes(f.regle as RegleRemboursement) || !versionApiPermise(versionApi)) return 'personne';
  if (f.montantProposeCentimes === null) return 'personne'; // montant absent : l'exécuteur la rend à une personne
  // Premier clic vaut preuve (Simon, 2026-11-23) : sans preuve posée, « Je valide » fait le premier remboursement (position « à confirmer ») ; le service ne
  // rembourse seul (automatique, sans clic) qu'avec la preuve posée (core/remboursement.ts remboursementPermis).
  const preuve = v('preuve_refundcreate') === 'oui';
  const position = v('geste_remboursement');
  if (position !== 'coupe' && position !== 'confirme' && position !== 'auto') return 'personne';
  const mode = v('mode_cron');
  const porte: ReglagesPorte = {
    arret: m.arret, envoiManuelActif: m.actif, envoiActif: v('envoi_actif') === 'oui', modePassage: mode === 'envoi' || mode === 'brouillon' || mode === 'ombre' ? mode : 'ombre',
    disjoncteurOuvert: v('disjoncteur_gestes') !== 'ferme',
  };
  const plafond = (k: string): PlafondRemboursement => plafondRemboursementLu(v(k));
  const plafonds = { parRemboursementCentimes: plafond('remboursement_auto_max_centimes'), parJourCentimes: plafond('remboursement_auto_max_jour_centimes') };
  const dansLesPlafonds = f.montantProposeCentimes === undefined
    ? plafonds.parRemboursementCentimes !== null && plafonds.parJourCentimes !== null
    : plafondRemboursement(f.montantProposeCentimes, plafonds, 0) === null;
  const vu = (f.valideePar ?? null) !== null;
  // Demande de l'équipe : jamais seule, seulement par « Je valide » en position « à confirmer » (core/remboursement.ts remboursementPermis).
  if (equipe) {
    const clic = cheminRemboursement(position, true, porte);
    return position === 'confirme' && clic.ouverte && clic.position === 'confirme' ? 'service_au_clic' : 'personne';
  }
  const seul = cheminRemboursement(position, false, porte);
  if (preuve && !vu && seul.ouverte && seul.position === 'auto' && dansLesPlafonds) return 'service_seul';
  const clic = cheminRemboursement(position, true, porte);
  if (clic.ouverte && clic.position === 'confirme') return 'service_au_clic';
  if (preuve && clic.ouverte && clic.position === 'auto' && dansLesPlafonds) return 'service_seul';
  return 'personne';
}
// PD-REMBOURSEMENT-AUTO (2026-11-23) : la fiche dit « bloqué : limite non fixée » quand la position est automatique, que la fiche serait remboursée
// par le service (règle exécutable, preuve, version d'API, périmètre, conversation sûre, montant ferme), mais qu'une des deux limites (par remboursement,
// par jour) manque : un plafond absent n'est jamais l'infini (core/remboursement.ts plafondRemboursement, `plafond_vide`), le service ne rembourse
// pas seul. Même lecture des réglages que modeRemboursement. La fiche rendue (`rendue`) dit déjà pourquoi.
// Plafond du remboursement automatique lu sur la valeur effective du réglage : nombre, `sans_plafond` (valeur explicite, core/gestes-positions.ts), ou null
// (absent, `aucun`, illisible : rien d'automatique). Jamais NaN.
export function plafondRemboursementLu(x: string | null): PlafondRemboursement {
  if (x === SANS_PLAFOND) return SANS_PLAFOND;
  return x === null || !/^\d+$/.test(x) ? null : Number(x);
}
export function plafondNonFixe(
  f: { gesteId: number | null; regle: string; detail?: string | null; montantProposeCentimes?: number | null; filConnu?: boolean },
  r: Readonly<Record<string, { effective: string | null } | undefined>>, versionApi: string | null,
): boolean {
  const v = (k: string): string | null => r[k]?.effective ?? null;
  if ((f.detail ?? null) !== null || v('geste_remboursement') !== 'auto') return false;
  if (!ficheDansLePerimetre(perimetreAffiche(r), f) || !(f.filConnu ?? f.gesteId !== null)) return false;
  if (!REGLES_EXECUTABLES.includes(f.regle as RegleRemboursement) || v('preuve_refundcreate') !== 'oui' || !versionApiPermise(versionApi)) return false;
  if (f.montantProposeCentimes === null) return false;
  const fixe = (k: string): boolean => plafondRemboursementLu(v(k)) !== null;
  return !fixe('remboursement_auto_max_centimes') || !fixe('remboursement_auto_max_jour_centimes');
}
// Revue H13 (M12) : « Ce que je vais faire » d'une annulation suit les réglages lus à l'affichage : qui annule dans Shopify, et qui rembourse (position du
// remboursement, même règle que la fiche de remboursement). Premier clic vaut preuve (Simon, 2026-11-23) : une fiche cliquée est annulée par le service même
// sans preuve posée, et une annulation sans clic n'existe qu'une fois la preuve posée (jobs/actions.ts positionAnnulation) : c'est toujours le service qui annule dans Shopify.
export interface SuiteAnnulation { annulation: 'service' | 'personne'; remboursement: 'coupe' | Exclude<ModeRemboursement, 'rendue'> }
export function suiteAnnulation(
  r: Readonly<Record<string, { effective: string | null } | undefined>>, m: { arret: boolean; actif: boolean }, versionApi: string | null,
): SuiteAnnulation {
  const position = r.geste_remboursement?.effective ?? null;
  const mode = modeRemboursement({ gesteId: 0, regle: 'annulation_avant_expedition' }, r, m, versionApi);
  return {
    annulation: 'service', // ANNULATION-AUTO-1228 : sans preuve, chaque annulation attend un clic, et le clic fait agir le service
    remboursement: position === null || position === 'coupe' ? 'coupe' : mode === 'rendue' ? 'personne' : mode,
  };
}

// Premières étapes d'une action : rien n'a encore été demandé ni appelé (store/gestes.ts confirmerGeste n'accepte que celles-là sans clic).
const ETAPES_INITIALES: readonly (EtapeGeste | null)[] = ['ticket_f6', 'ticket_f7', 'ordercreate'];
// Porte automatique à l'affichage, avec les mêmes réglages que l'exécuteur (core/gestes.ts porteReponseGeste, jobs/actions.ts : plafond absent = la fiche
// attend un clic). Un fait absent ferme.
export function porteAutoOuverte(r: ReglagesClic): boolean {
  if (r.position !== 'auto' || r.plafondJour === undefined || r.plafondJour === null || r.modeCron === undefined || r.modeCron === null) return false;
  if (r.plafondsRenvoiComplets === false) return false; // renvoi : l'exécuteur refuserait (plafond_vide) et rendrait la fiche à confirmer
  return porteReponseGeste('auto', { arret: r.arret, envoiManuelActif: r.envoiManuelActif, envoiActif: r.envoiActif === true, modePassage: r.modeCron, disjoncteurOuvert: r.disjoncteurGestes !== false }, true).ouverte;
}

// `confirmer` : clic sur une fiche à confirmer (étape = première étape du geste) ; `futurlog_fait` : constat qui fait partir la suite (T58, ou
// l'annulation dans Shopify après F6). `etape` : étape lue sur la fiche.
// Clic d'une personne : position « confirmé » relue (le passage lancé par le clic est `manuels`, la porte automatique n'y joue pas : l'écran passe
// `envoiActif: false` et le disjoncteur fermé, qui ne comptent que pour l'automatique).
export function clicPermis(_type: TypeGeste, etape: EtapeGeste | null, clic: 'confirmer' | 'futurlog_fait', r: ReglagesClic | null): ClicPermis {
  if (r === null) return { permis: false, motif: 'reglages_illisibles' };
  if (r.position === null) return { permis: false, motif: 'position_illisible' };
  // H13 : le clic d'une personne vaut « à confirmer », même en position automatique (jobs/actions.ts porteDe juge pareil une fiche cliquée).
  const porte = porteReponseGeste(r.position === 'auto' ? 'confirme' : r.position, { arret: r.arret, envoiManuelActif: r.envoiManuelActif, envoiActif: false, modePassage: 'manuels', disjoncteurOuvert: false }, true);
  if (!porte.ouverte) return { permis: false, motif: porte.motif };
  if (etape === null) return { permis: false, motif: 'sans_suite' };
  if (clic === 'futurlog_fait') {
    try {
      etapeSuivante(etape, 'futurlog_fait');
    } catch {
      return { permis: false, motif: 'sans_suite' }; // étape sans constat : rien à faire partir
    }
  }
  return { permis: true };
}

// Porte d'une fiche déjà confirmée (`confirme`) ou d'un constat posé et pas encore traité, À L'AFFICHAGE, sans les preuves (le clic est déjà donné) :
// ce que l'exécuteur relira au passage. `envoiManuel` : faux pour un constat (jobs/actions.ts avancerUnGeste le traite avant la porte de la réponse,
// seuls la pause et la position l'arrêtent).
export function porteEnCours(_type: TypeGeste, r: ReglagesClic | null, envoiManuel: boolean): ClicPermis {
  if (r === null) return { permis: false, motif: 'reglages_illisibles' };
  if (r.position === null) return { permis: false, motif: 'position_illisible' };
  if (r.position === 'coupe') return { permis: false, motif: 'position_coupee' };
  if (r.arret) return { permis: false, motif: 'arret' };
  if (!envoiManuel) return { permis: true };
  const porte = porteReponseGeste(r.position === 'auto' ? 'confirme' : r.position, { arret: r.arret, envoiManuelActif: r.envoiManuelActif, envoiActif: false, modePassage: 'manuels', disjoncteurOuvert: false }, true);
  return porte.ouverte ? { permis: true } : { permis: false, motif: porte.motif };
}

// Ce que la fiche dit selon son état (lib/gestes-page.ts) : à confirmer → règle du clic ; en attente sans constat → constat « Futurlog a fait » ;
// confirmée → porte de la réponse à l'affichage ; constat posé pas encore traité → pause et position seulement ; simulée ou close → rien.
export function clicDeFiche(
  g: { type: TypeGeste; etape: EtapeGeste | null; etat: string; constat: string | null; simule: boolean; confirmePar?: string | null; ticketId?: number | null },
  r: ReglagesClic | null,
): ClicPermis | null {
  if (g.simule) return null;
  if (g.etat === 'a_confirmer') return clicPermis(g.type, g.etape, 'confirmer', r);
  if (g.etat === 'attente_futurlog' && g.constat === null) return clicPermis(g.type, g.etape, 'futurlog_fait', r);
  // Correction 16 : fiche née en automatique, rien commencé, porte automatique fermée à l'instant (ou position redescendue) : le bouton dépend de la
  // porte relue, pas de l'état ; il passe par la porte « à confirmer » (S-3).
  if (g.etat === 'confirme' && g.confirmePar === null && (g.ticketId ?? null) === null && g.constat === null && ETAPES_INITIALES.includes(g.etape)
    && r !== null && !porteAutoOuverte(r)) {
    const c = clicPermis(g.type, g.etape, 'confirmer', r);
    return c.permis ? { permis: true, confirmer: true } : c;
  }
  // Fiche automatique sans clic, porte automatique ouverte : le service s'en occupe seul, quels que soient les envois depuis l'application.
  if (g.etat === 'confirme' && g.confirmePar === null && r !== null && porteAutoOuverte(r)) return { permis: true };
  if (g.etat === 'confirme') return porteEnCours(g.type, r, true);
  if (g.etat === 'attente_futurlog') return porteEnCours(g.type, r, false);
  return null;
}

// Réponse à la cliente que la fiche montre AVANT le clic qui la fait partir (le clic vaut « texte vu »). Annulation : T54 au clic ; T53 est montrée
// sur la fiche de remboursement et part seule quand le remboursement est relu dans Shopify (lot X, lib/gestes-page.ts reponsesT53) ; renvoi : T47 au
// clic (T64 pour le renvoi préparé par le service, lot V2) ; changement d'adresse : T58, montrée pendant l'attente de Futurlog, rendue quand le transporteur est connu (jobs/actions.ts relireTransporteur).
export type QuandPart = 'clic' | 'constat' | 'remboursement';
export interface ReponseAttendue { code: 'T54' | 'T58' | 'T47' | 'T64' | 'T53' | 'T63' | 'T170' | 'T180'; quand: QuandPart }
export function reponseDeFiche(
  g: { type: TypeGeste; voie: string; etat: string; constat: string | null; simule: boolean; etape?: EtapeGeste | null; confirmePar?: string | null; preparePar?: string | null },
): ReponseAttendue | null {
  if (g.simule) return null;
  // H13 : fiche née en automatique, sans clic, à l'étape initiale : son clic (correction 16) fera partir la même réponse ; montrée avant lui.
  const autoSansClic = g.etat === 'confirme' && g.confirmePar === null && g.etape !== undefined && ETAPES_INITIALES.includes(g.etape);
  if (autoSansClic && g.voie === 'ticket_f6') return { code: 'T54', quand: 'clic' };
  if (autoSansClic && g.voie === 'ordercreate') return { code: reponseDuRenvoi({ preparePar: g.preparePar ?? null }), quand: 'clic' };
  if (g.etat === 'a_confirmer' && g.voie === 'ticket_f6') return { code: 'T54', quand: 'clic' };
  // Retour du colis et n° de TVA : la fiche annonçait « la réponse prête ci-dessous » sans la montrer ; le clic fait pourtant partir ce texte.
  if (g.etat === 'a_confirmer' && g.voie === 'ticket_f9') return { code: 'T180', quand: 'clic' };
  if (g.etat === 'a_confirmer' && g.voie === 'orderupdate') return { code: 'T170', quand: 'clic' };
  if (g.etat === 'a_confirmer' && g.voie === 'ordercreate') return { code: reponseDuRenvoi({ preparePar: g.preparePar ?? null }), quand: 'clic' };
  if (g.etat === 'attente_futurlog' && g.constat === null && g.type === 'adresse') return { code: 'T58', quand: 'constat' };
  return null;
}

// Texte rendu comme l'exécuteur le rendra (jobs/actions.ts : version active du modèle, n° de commande, transporteur relu), sans le prénom (gardé
// haché seulement ; ajouté à l'envoi quand il est sûr). `transporteur` : T58 sans transporteur connu à l'état 1 (suite H12-T58-TRANSPORTEUR).
// T47 (H13, fin) : `articles_renvoyes` est la phrase fixe que l'exécuteur rendra (core/gestes.ts articlesRenvoyes) ; le n° du renvoi n'existe qu'après sa
// création : l'aperçu le dit à sa place (NUMERO_RENVOI_A_VENIR), seul écart au texte qui partira.
export const NUMERO_RENVOI_A_VENIR = '[n° donné par Shopify à la création]';
const TEMOIN_RENVOI = '#00000';
export type ReponseRendue = { etat: 'ok'; texte: string; quand: QuandPart } | { etat: 'transporteur' | 'illisible'; quand: QuandPart };
export async function rendreReponseGeste(
  r: ReponseAttendue, commande: string, source: (code: ReponseAttendue['code']) => Promise<string>, montant: string | null = null,
  lignes: readonly LigneRenvoi[] | null = null,
): Promise<ReponseRendue> {
  try {
    const md = await source(r.code);
    // Codes du routeur : même rendu que l'envoi (jobs/actions.ts, rendreMessageDe).
    if (r.code === 'T170' || r.code === 'T180') return { etat: 'ok', texte: rendreMessageDe(r.code, md, { prenom: null, numero_commande: commande, variante: null, transporteur: null, colis: 0, lien_suivi: null }).corps, quand: r.quand };
    // Le format du n° est vérifié par le rendu (#xxxxx) : un n° témoin au bon format, remplacé ensuite par la mention à venir (jamais un faux n° affiché).
    const avecLignes = lignes !== null && lignes.length > 0;
    // T64 (lot V2) : la réponse du renvoi préparé par le service ne porte pas le n° du renvoi, seulement la phrase fixe des articles manquants.
    const renvoi = r.code === 'T47' && avecLignes ? { numero_commande_renvoi: TEMOIN_RENVOI, articles_renvoyes: articlesRenvoyes(lignes) }
      : r.code === 'T64' && avecLignes ? { articles_manquants: articlesManquants(lignes) } : {};
    const rendu = rendreNouveauDe(r.code, md, { prenom: null, numero_commande: commande, transporteur: null, montant_rembourse: montant, ...renvoi }).corps;
    const texte = r.code === 'T47' ? rendu.split(TEMOIN_RENVOI).join(NUMERO_RENVOI_A_VENIR) : rendu;
    return { etat: 'ok', texte, quand: r.quand };
  } catch (e) {
    if (e instanceof ErreurModele && r.code === 'T58' && e.code === 'variable_manquante') return { etat: 'transporteur', quand: r.quand };
    return { etat: 'illisible', quand: r.quand };
  }
}
