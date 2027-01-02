// Demandes de l'équipe (lot U4, docs/ux-equipe.md §3.2 et §3.3) : fonctions pures, sans base ni réseau, testées par lib/demandes.spec.ts.
// La liste et la page d'une demande lisent la base (lib/demandes-base.ts, la page) puis passent les valeurs lues ici : vue du contrôle
// segmenté, sujet, nom court de la cliente, dates à l'heure de Paris, phrase « En bref », raison du passage de main. Les mots viennent de
// lib/vocabulaire-equipe.ts ; une valeur absente ne produit pas de phrase (rien de supposé).
import {
  DEMANDE, DEMANDES, EN_BREF, REPONSE_GMAIL, ETATS_DEMANDE, ETAT_UNE_DEMANDE, EXPEDITION_EQUIPE, FLUX_EQUIPE, GROUPES_DEMANDES, PHRASES, REFUS_CAUSE, REPONSE_EQUIPE, REFUS_INCONNU, REFUS_MAIN, REFUS_MANUEL, REFUS_REGLAGE, REFUS_TRAITEMENT_EQUIPE, SUJETS, SUJET_AUTRE,
  JOURNAL_BROUILLON_SERVICE, JOURNAL_ENVOI_SERVICE, SERVICE_A_REPONDU, SIMULE, STATUT_TICKET_EQUIPE, SUJET_QUESTION_AVANT_ACHAT, TRANSPORTEUR_INCONNU, TRAITEMENT, transporteurEquipe,
} from './vocabulaire-equipe.ts';
import { IDENTITE } from './vocabulaire-identite.ts';
import { minusculeInitiale } from './libelles.ts';
import { phraseAurait, traitementEnMots } from './traitement-service.ts';
import type { TraitementEnMots } from './traitement-service.ts';
import type { TraitementLu } from './demandes-base.ts';
import type { ExpeditionGardee } from '../../store/schema.ts';
import type { ElementChronologie } from '../../store/vue-client.ts';
import { raisonExacte } from './vocabulaire-categories.ts';
import type { LectureDuMessage } from './vocabulaire-categories.ts';
import { FAMILLE_INTENTION, lectureRetenue } from '../../store/categories.ts';
import type { DecisionLue } from '../../store/categories.ts';
import { lireMessageTraitementEquipe } from './filtres.ts';
import { texteSurPourEquipe } from './mots-equipe.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';

type Recherche = Record<string, string | string[] | undefined>;
const seule = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

// --- Vue (contrôle segmenté) : `?vue=a-vous|attente|traitees|reglees|autres|simule`, défaut « a-vous » ---
// `service` (ancien lien, « Le service s'en occupe » : le reste) mène à « Traitées par le service », jamais en silence à « À vous de répondre ».

// Lot L3 : « Simulé » est une vue À PART, non exclusive : elle n'a pas de groupe (GroupeDemandes, groupeEnBase, STATUT_DE_GROUPE n'en savent rien : une
// demande n'a toujours qu'un groupe), son propre compte et sa propre lecture (lib/simule-base.ts).
export const VUES_GROUPES = ['a-vous', 'a-confirmer', 'futurlog', 'attente', 'traitees', 'reglees', 'autres'] as const;
export const VUE_SIMULE = 'simule';
export const VUES = [...VUES_GROUPES, VUE_SIMULE] as const;
export type Vue = (typeof VUES)[number];
export type VueGroupe = (typeof VUES_GROUPES)[number];
export const GROUPE_DE_VUE: Record<VueGroupe, GroupeDemandes> = { 'a-vous': 'aVous', 'a-confirmer': 'aConfirmer', futurlog: 'futurlog', attente: 'attente', traitees: 'traitees', reglees: 'reglees', autres: 'autre' };
export const VUE_DE_GROUPE: Record<GroupeDemandes, VueGroupe> = { aVous: 'a-vous', aConfirmer: 'a-confirmer', futurlog: 'futurlog', attente: 'attente', traitees: 'traitees', reglees: 'reglees', autre: 'autres' };
export const VUE_PAR_DEFAUT: Vue = 'a-vous';
export const estVueGroupe = (v: Vue): v is VueGroupe => v !== VUE_SIMULE;
export const libelleVue = (v: Vue): string => (v === 'traitees' ? SERVICE_A_REPONDU.libelle : estVueGroupe(v) ? GROUPES_DEMANDES[GROUPE_DE_VUE[v]] : SIMULE.libelle);
const ANCIENNES_VUES: Readonly<Record<string, Vue>> = { service: 'traitees' };

export function lireVue(r: Recherche): Vue {
  const v = seule(r.vue) ?? '';
  if (Object.hasOwn(ANCIENNES_VUES, v)) return ANCIENNES_VUES[v]!;
  return (VUES as readonly string[]).includes(v) ? (v as Vue) : VUE_PAR_DEFAUT;
}

// --- Sujet : la liste fermée de l'en-tête (§ « Sujets ») ---

// Clé de sujet : une intention (Intention), `question_avant_achat` (famille prospect) ou `autre`. Les intentions qui disent « Autre » (autre
// SAV, hors périmètre sans accord, sans demande) se réunissent sous `autre` pour le filtre.
export const SUJET_QUESTION = 'question_avant_achat';
export const SUJET_AUTRE_CLE = 'autre';
// Ordre du filtre : celui de la liste de l'en-tête.
export const SUJETS_FILTRE: readonly string[] = [
  'suivi_colis', 'livre_non_recu', 'retractation', 'erreur_preparation', 'produit_defectueux', 'annulation', 'modification', 'facture',
  'point_relais', 'suivi_retour', 'precision', SUJET_QUESTION, SUJET_AUTRE_CLE,
];
// Intentions rangées sous « Autre » (leur mot d'équipe est « Autre »).
export const INTENTIONS_AUTRE: readonly string[] = Object.entries(SUJETS).filter(([, mot]) => mot === SUJET_AUTRE).map(([i]) => i);

export function lireSujet(r: Recherche): string | null {
  const s = seule(r.sujet);
  return SUJETS_FILTRE.includes(s ?? '') ? s! : null;
}

export function libelleSujet(cle: string): string {
  if (cle === SUJET_QUESTION) return SUJET_QUESTION_AVANT_ACHAT;
  if (cle === 'precision') return FLUX_EQUIPE.precision!;
  if (cle === SUJET_AUTRE_CLE) return SUJET_AUTRE;
  return Object.hasOwn(SUJETS, cle) ? SUJETS[cle as keyof typeof SUJETS] : SUJET_AUTRE;
}

// Sujet d'une demande : UNE règle pour la liste, la page (U4) et la fiche cliente (U5, lib/fiche-cliente.ts sujetDemandeEquipe), la même que la
// colonne SQL de lib/demandes-base.ts (sujetEnBase, concordance sur base : lib/demandes-base.spec.ts). Le flux de la réponse d'abord (FLUX_SUJET) ;
// sinon l'intention retenue de la dernière décision du routeur (A, à défaut B) : famille prospect, `question_avant_achat` ; une intention de la
// liste, elle-même ; rien de connu, null (« Demande »). Rend une clé ou null.
export const FLUX_SUJET: Readonly<Record<string, string>> = {
  flux_1: 'suivi_colis', flux_2: 'retractation', flux_3: 'erreur_preparation', flux_4: 'livre_non_recu', precision: 'precision',
  // Lot 1 (2026-11-16) : question produit = question avant achat ; partenariat = hors périmètre (rangé sous « Autre », filtre compris).
  question_produit: SUJET_QUESTION, produit_defectueux: 'produit_defectueux', partenariat: 'hors_perimetre',
  // Flux manquants (2026-11-23) : avant achat (livraison, professionnelle, formation, code promo, frais de retour) = question avant achat ; facture = facture.
  livraison_avant_achat: SUJET_QUESTION, facture: 'facture', professionnel: SUJET_QUESTION, formation: SUJET_QUESTION, code_promo_fidelite: SUJET_QUESTION,
  frais_retour: SUJET_QUESTION,
  // Argent, annulation et retour (2026-11-23) : remboursement_annulation absent exprès, le sujet est l'intention retenue (annulation, rétractation, suivi d'un retour).
};
export const intentionRetenue = (a: string | null, b: string | null): string | null => a ?? b;
export function cleSujet(flux: string | null, intention: string | null): string | null {
  if (flux !== null && Object.hasOwn(FLUX_SUJET, flux)) return FLUX_SUJET[flux]!;
  if (intention !== null && Object.hasOwn(FAMILLE_INTENTION, intention) && FAMILLE_INTENTION[intention as keyof typeof FAMILLE_INTENTION] === 'prospect') return SUJET_QUESTION;
  return intention !== null && Object.hasOwn(SUJETS, intention) ? intention : null;
}
// Clé de sujet d'un dossier d'après toutes ses décisions du routeur (store/categories.ts lectureRetenue : intention précise, prospect, formulaire,
// lecture vague) : une décision `fil_humain` plus récente n'efface rien. Même résultat que la colonne SQL sujetEnBase (lib/demandes-base.spec.ts).
export const cleSujetDuDossier = (flux: string | null, decisions: readonly DecisionLue[]): string | null => cleSujet(flux, lectureRetenue(decisions.map(sansLectureEnPanne)).intention);

// Lot L0 : une décision `classification_absente` (la lecture automatique est tombée en panne) n'a lu que la moitié du message (B seule, A absente) : sa lecture
// n'est jamais retenue comme sujet, la catégorie du formulaire passe alors devant. Même règle en SQL : lib/demandes-base.ts, lectureSql ; concordance sur base :
// lib/demandes-base.spec.ts. La décision reste, avec son formulaire, son n° et sa langue : seules ses lectures A et B tombent.
export const MOTIF_LECTURE_EN_PANNE = 'classification_absente';
export const sansLectureEnPanne = <T extends { motif?: string | null; a: string | null; b: string | null }>(d: T): T => (d.motif === MOTIF_LECTURE_EN_PANNE ? { ...d, a: null, b: null } : d);

// Lot L0 : une décision antérieure du MÊME fil a déjà lu un message (motif `fil_humain` : « répondu avant ma lecture » serait faux, la cliente a écrit après la
// réponse de l'équipe). Une décision de l'exécuteur des envois (message `envoi:…`, `manuel:…`), une décision sans lecture du fil (`fil:…`, `lecture_impossible`)
// et une autre décision `fil_humain` n'ont rien lu : leur identifiant Gmail porte un « : » ou leur motif les désigne. Plus ancienne = date de décision puis identifiant.
export function filDejaLu(d: { id: number; le: Date; filId: string }, toutes: readonly { id: number; le: Date; filId: string; motif: string; messageGmail?: string }[]): boolean {
  return toutes.some((x) => x.filId === d.filId && x.id !== d.id && (x.le.getTime() < d.le.getTime() || (x.le.getTime() === d.le.getTime() && x.id < d.id))
    && x.motif !== 'fil_humain' && x.motif !== 'lecture_impossible' && !(x.messageGmail ?? '').includes(':'));
}
export const sujetAffiche = (cle: string | null): string => (cle === null ? DEMANDE.sujetInconnu : libelleSujet(cle));
// Clé du filtre d'une clé de sujet : « Autre » réunit les intentions sans sujet propre et l'absence de sujet.
export const cleFiltre = (cle: string | null): string => (cle === null || INTENTIONS_AUTRE.includes(cle) || !SUJETS_FILTRE.includes(cle) ? SUJET_AUTRE_CLE : cle);
// Sujet en minuscule initiale, dans un titre (« Camille E., suivi de colis »).
export const sujetDansTitre = (sujet: string): string => sujet.charAt(0).toLocaleLowerCase('fr-FR') + sujet.slice(1);

// État d'une demande en mots, le même dans la liste et sur sa page : le groupe, au singulier pour une seule demande (« Réglée ») ; une demande
// prise par « Je m'en occupe » dit « Vous vous en occupez ». Jamais l'état brut du fil (« Pas encore lu » pour une demande déjà triée).
export function etatEnMots(groupe: GroupeDemandes, prise: boolean): string {
  if (groupe === 'reglees') return ETATS_DEMANDE.CLOS;
  if ((groupe === 'futurlog' || groupe === 'attente' || groupe === 'traitees' || groupe === 'autre') && prise) return ETATS_DEMANDE.HUMAIN;
  return ETAT_UNE_DEMANDE[groupe];
}

// Lot L0 : la ligne sous le titre quand l'équipe a répondu dans Gmail, UNE seule définition (lib/demandes-base.ts : même fait que la liste, `clienteApresHumain` et
// repondueDansGmailEnBase). `tousHumains` : chaque conversation de la demande est reprise par l'équipe (HUMAIN) ; `clienteApresHumain` : l'une d'elles, HUMAIN, se
// termine par un message de la cliente ; la phrase « à vous de répondre » ne s'écrit que si la demande est rangée « À vous de répondre » (groupe : réglée ou traitée, elle se tairait). Une demande prise par « Je m'en occupe » n'a pas de ligne ici (sa phrase est « Vous vous en occupez »).
export type LigneGmail = { marque: 'cliente-apres' | 'reponse-gmail' | 'gmail'; texte: string };
export function ligneGmail(f: { priseParVous: boolean; tousHumains: boolean; groupe: GroupeDemandes; clienteApresHumain: boolean; reponseGmail: string | null }): LigneGmail | null {
  if (f.priseParVous) return f.reponseGmail === null ? null : { marque: 'reponse-gmail', texte: REPONSE_GMAIL.ligne(f.reponseGmail) };
  if (f.clienteApresHumain && f.groupe === 'aVous') return { marque: 'cliente-apres', texte: REPONSE_GMAIL.clienteApres };
  if (f.reponseGmail !== null) return { marque: 'reponse-gmail', texte: f.tousHumains ? REPONSE_GMAIL.ligneHumain(f.reponseGmail) : REPONSE_GMAIL.ligne(f.reponseGmail) };
  return f.tousHumains ? { marque: 'gmail', texte: REFUS_MAIN.pas_prise_par_equipe } : null;
}

export function enBref(cle: string | null): string | null {
  return cle !== null && Object.hasOwn(EN_BREF, cle) ? EN_BREF[cle]! : null;
}

// Raison en milieu de phrase : initiale en minuscule, mais un nom propre garde sa capitale (« Futurlog a répondu »). Règle générale, sans liste : « Je vous la laisse : … »
// n'a qu'un deux-points, donc tout mot d'équipe qui en porte déjà un (« Réclamation en cours : point d'avancement », « Livré non reçu : il manque… », espace
// ordinaire ou insécable avant) le voit remplacé par une virgule. Un motif neuf n'oublie jamais la règle.
const raisonEnPhrase = (m: string): string => minusculeInitiale(m).replace(/[\s\u00a0\u202f]*:[\s\u00a0\u202f]+/g, ', ');
// Raison du passage de main, en minuscule initiale (« Je vous la laisse : photos à regarder. ») : le mot d'équipe du motif ; rien pour un motif
// inconnu ou générique (« Demande à lire » n'apprend rien de plus que la ligne elle-même).
export function raisonLaissee(motif: string, lecture: LectureDuMessage = {}): string | null {
  const m = raisonExacte(motif, lecture);
  if (m === null || m === PHRASES.motifALire) return null;
  return DEMANDE.laissee(raisonEnPhrase(m));
}

// --- Nom court : « Camille Exemple » → « Camille E. » ; un nom d'un seul mot reste entier ; une adresse n'est jamais un nom ---

export function nomCourt(nom: string | null | undefined): string | null {
  const t = (nom ?? '').trim().replace(/^["']|["']$/g, '').trim();
  if (t === '' || t.includes('@')) return null;
  const mots = t.split(/\s+/);
  if (mots.length === 1) return mots[0]!;
  // Un nom de salon ou d'institut (« Salon Lumière ») se lit mieux entier : plus de deux mots ou une majuscule de raison sociale, on garde.
  if (/^(salon|institut|spa|studio|atelier|beauty|maison)$/i.test(mots[0]!)) return t;
  const dernier = mots[mots.length - 1]!;
  return `${mots[0]} ${dernier.charAt(0).toLocaleUpperCase('fr-FR')}.`;
}

// --- Dates, à l'heure de Paris ---

const FUSEAU = 'Europe/Paris';
const fmtCle = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHeure = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit' });
const fmtJour = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: 'numeric', month: 'long' });
const fmtJourCourt = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: 'numeric', month: 'short' });
const fmtAnnee = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, year: 'numeric' });

function jourParis(d: Date): number {
  const [a, m, j] = fmtCle.format(d).split('-').map(Number);
  return Math.round(Date.UTC(a!, m! - 1, j!) / 86_400_000);
}
// « 18 h 12 », « 8 h 05 »
export const heure = (d: Date): string => fmtHeure.format(d).replace(':', ' h ').replace(/^0(\d)/, '$1');
// « 2 novembre » ; une autre année : « 2 novembre 2025 »
export function jour(d: Date, maintenant: Date): string {
  const j = fmtJour.format(d).replace(/^1 /, '1er '); // « 1er novembre », jamais « 1 novembre »
  return fmtAnnee.format(d) === fmtAnnee.format(maintenant) ? j : `${j} ${fmtAnnee.format(d)}`;
}
// Date d'une source sans heure (« 2026-11-08 ») : le jour, sans passer par un fuseau. null pour une forme inconnue.
export function jourIso(iso: string | null, maintenant: Date): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (m === null) return null;
  return jour(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)), maintenant);
}

// Phrase : « aujourd'hui à 8 h 05 », « hier à 18 h 12 », « le 10 novembre à 9 h 40 ».
export function quand(d: Date, maintenant: Date): string {
  const ecart = jourParis(maintenant) - jourParis(d);
  if (ecart === 0) return `aujourd’hui à ${heure(d)}`;
  if (ecart === 1) return `hier à ${heure(d)}`;
  return `le ${jour(d, maintenant)} à ${heure(d)}`;
}
// Ligne de liste : « aujourd'hui, 8 h 05 », « hier, 18 h 12 », « 10 nov., 9 h 40 ».
export function quandCourt(d: Date, maintenant: Date): string {
  const ecart = jourParis(maintenant) - jourParis(d);
  if (ecart === 0) return `aujourd’hui, ${heure(d)}`;
  if (ecart === 1) return `hier, ${heure(d)}`;
  const j = fmtJourCourt.format(d).replace(/^1 /, '1er ');
  return fmtAnnee.format(d) === fmtAnnee.format(maintenant) ? `${j}, ${heure(d)}` : `${j} ${fmtAnnee.format(d)}`;
}
// Date d'une demande dans une ligne (lot « Demandes justes ») : celle du dernier message de la cliente chez Gmail, ou, à défaut, l'heure de lecture du service
// dite « lu » : une date ne se fait jamais passer pour l'autre. Une seule règle pour la liste, la vue par cliente, la page et l'accueil.
export type SourceDateDemande = 'gmail' | 'lecture';
// `repondueLe` (onglet « En attente de la cliente ») : la date de notre dernière réponse, dite « répondu » ; absente : la règle ci-dessus, inchangée.
export const dateAffichee = (d: Date, source: SourceDateDemande, maintenant: Date, repondueLe: Date | null = null): string =>
  (repondueLe !== null ? DEMANDES.date.repondu(quandCourt(repondueLe, maintenant)) : source === 'gmail' ? quandCourt(d, maintenant) : DEMANDES.date.lu(quandCourt(d, maintenant)));
export const titreDate = (source: SourceDateDemande, repondueLe: Date | null = null): string =>
  (repondueLe !== null ? DEMANDES.date.infobulleRepondu : source === 'gmail' ? DEMANDES.date.infobulleGmail : DEMANDES.date.infobulleLu);
// « à l'instant », « il y a 25 min », « il y a 2 h », « il y a 3 jours »
export function ilYa(d: Date, maintenant: Date): string {
  const min = Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / 60_000));
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  if (min < 48 * 60) return `il y a ${Math.floor(min / 60)} h`;
  return `il y a ${Math.floor(min / 1440)} jours`;
}
// Jours calendaires entiers écoulés (0 le jour même).
export const joursEcoules = (d: Date, maintenant: Date): number => Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / 86_400_000));

// --- Refus et retours des gestes : codes de l'URL, listes fermées ---

// `main_<code>` (commandes-main.ts) : le code du magasin sans son préfixe.
export const codeRefus = (refus: string): string => refus.replace(/^main_/, '');

// Cause d'un refus d'envoi, tirée du détail rendu par lib/envoi-manuel.ts : une catégorie fermée posée dans l'URL (`cause`), jamais le détail
// lui-même. « La cliente a écrit entre-temps » n'est dit que pour un message d'elle arrivé après ce que la page montrait.
export const CAUSES_REFUS = ['nouveau_message', 'repondu_gmail', 'deja_repondu', 'destinataire', 'rebond', 'autre', 'incertain', 'en_cours'] as const;
export type CauseRefus = (typeof CAUSES_REFUS)[number];
export function causeRefusEnvoi(code: string, detail: string | null): CauseRefus | null {
  if (code === 'fil_refuse') {
    if (detail === 'nouveau_message_cliente') return 'nouveau_message';
    if (detail === 'nouveau_message') return 'repondu_gmail';
    if (detail === 'reponse_deja_partie') return 'deja_repondu';
    if (detail?.startsWith('destinataire_')) return 'destinataire';
    if (detail === 'rebond') return 'rebond';
    return 'autre';
  }
  if (code === 'reponse_en_cours_autre_fil' && detail === 'incertain') return 'incertain';
  if (code === 'plus_annulable' && detail === 'en_cours') return 'en_cours';
  return null;
}

// Refus d'un geste de la page (envoi, prise de main, réglé), dans les mots de l'équipe. `main_<code>` : prise de main seulement. Une cause connue
// (causeRefusEnvoi) précise le refus ; un code d'une autre action (relance, levée : administration) ou inconnu donne la phrase générique ; toute
// phrase passe par la garde des mots interdits.
const parmi = (table: Readonly<Record<string, string | null>>, code: string): string | null => (Object.hasOwn(table, code) ? table[code] ?? null : null);
export function texteRefus(refus: string, cause?: string): string {
  const precise = cause !== undefined && (CAUSES_REFUS as readonly string[]).includes(cause) && causeAdmise(refus, cause as CauseRefus) ? REFUS_CAUSE[cause as CauseRefus] : null;
  const texte = precise ?? (refus.startsWith('main_')
    ? parmi(REFUS_MAIN, codeRefus(refus))
    : refus === 'fil_refuse' ? REFUS_CAUSE.autre
    : parmi(REFUS_TRAITEMENT_EQUIPE, refus) ?? parmi(REFUS_MANUEL, refus) ?? parmi(REFUS_REGLAGE, refus));
  return texteSurPourEquipe(texte ?? REFUS_INCONNU, REFUS_INCONNU);
}
const causeAdmise = (refus: string, cause: CauseRefus): boolean =>
  refus === 'fil_refuse' ? !['incertain', 'en_cours'].includes(cause) : refus === 'reponse_en_cours_autre_fil' ? cause === 'incertain' : refus === 'plus_annulable' && cause === 'en_cours';

// Notification de la page d'une demande après un geste (paramètres d'URL posés par les actions). Rien n'est affirmé sur la seule adresse : chaque
// succès exige l'état relu en base. « Envoi en cours » : un envoi `planifie` (son id porte « Annuler », jamais un id de l'URL) ; « Envoi annulé » :
// le dernier message de l'équipe est annulé ; prise et retour : l'état de la main ; « C'est réglé » : plus aucune décision ouverte et une marquée ;
// « Pas réglé » : une décision ouverte. Un lien partagé ou un retour arrière ne remontre donc pas un faux succès.
// `reglee` : un ticket de la demande est levé par « Réclamation réglée » (tickets.detail `constat_equipe`), relu en base.
export interface FaitsNotification { planifie: number | null; mainPrise: boolean; mainRendue: boolean; annule: boolean; ouvertes: number; marquees: number; reglee?: boolean }
export interface NotificationDemande { texte: string; erreur: boolean; annuler: number | null }
export function notificationDemande(r: Recherche, f: FaitsNotification): NotificationDemande | null {
  const sure = (texte: string, erreur = false, annuler: number | null = null): NotificationDemande => ({ texte: texteSurPourEquipe(texte, REFUS_INCONNU), erreur, annuler });
  const refus = seule(r.refus);
  if (refus !== undefined && refus !== '') return sure(texteRefus(refus, seule(r.cause)), true);
  const manuel = seule(r.manuel);
  if (manuel === 'planifie' || manuel === 'attente_planifie') {
    if (f.planifie === null) return null;
    return sure(manuel === 'planifie' ? DEMANDE.envoiEnCours : DEMANDE.envoiEnCoursTournee, false, f.planifie);
  }
  if (manuel === 'annule') return f.annule ? sure(seule(r.deja) === '1' ? DEMANDE.dejaAnnule : DEMANDE.envoiAnnule) : null;
  if (manuel === 'reclamation_reglee') return f.reglee === true ? sure(DEMANDE.reclamationReglee) : null;
  const main = seule(r.main);
  if (main === 'prise' && f.mainPrise) return sure(DEMANDE.mainPrise);
  if (main === 'rendue' && f.mainRendue) return sure(PHRASES.mainRendue);
  if (seule(r.traitee) === 'fait' && (f.ouvertes > 0 || f.marquees === 0)) return null;
  if (seule(r.rouverte) === 'fait' && f.ouvertes === 0) return null;
  const traitement = lireMessageTraitementEquipe(r);
  return traitement === null ? null : sure(traitement.texte, traitement.famille === 'etat-echec');
}

// --- « Ce que j'ai vérifié » (§3.3) : seulement les faits qui ont une source, commande par commande citée ---

// Mêmes bornes que les colis immobiles de l'accueil (lib/lecture-directe.ts, colisImmobiles) : états en route 40, 55, 60 ; une observation que le
// service n'a pas revue depuis 3 jours ne dit plus rien ; immobile à partir de 5 jours. Recopiées ici pour garder ce fichier sans base : la
// concordance est vérifiée par lib/demandes.spec.ts.
export const ETATS_EN_ROUTE_DEMANDE: readonly number[] = [40, 55, 60];
export const ETAT_COLISE_DEMANDE = 35; // jobs/entree.ts etatFuturlog : colisée, pas encore remise au transporteur
export const FRAICHEUR_JOURS_DEMANDE = 3;
export const SEUIL_IMMOBILE_DEMANDE = 5;
// État 40 figé : au-delà de 15 jours sans nouvelle étape, « suivi interrompu » et non « immobile » (SEUIL_SUIVI_INTERROMPU_JOURS). Un enlèvement à
// l'entrepôt (tous les colis en ENL_*) n'a aucun suivi : aucun fait de mouvement (PREFIXE_ENLEVEMENT).
export const SEUIL_SUIVI_INTERROMPU_DEMANDE = 15;
export const PREFIXE_ENLEVEMENT_DEMANDE = 'ENL_';

export type SourceFait = 'shopify' | 'futurlog' | 'service';
export interface Fait { texte: string; source: SourceFait; alerte?: boolean }
export interface FaitsCommande { commande: string; faits: Fait[] }
export interface EntreesVerifiees {
  numeros: string[];
  // null : Shopify non lu (indisponible, ou demande sans cliente identifiée) ; la page le dit à part.
  shopify: { numero: string; commande: { creeeLe: string; annuleeLe: string | null; statutExpedition: string } | null; duClient: boolean }[] | null;
  futurlog: { commande: string; expeditions: ExpeditionGardee[]; vuLe: Date; renvoi?: string }[]; // renvoi : store/etats-futurlog.ts
  observations: { commande: string; etat: number; etatDepuis: Date; derniereVue: Date; livreeVue?: Date | null }[];
  tickets: { commande: string; statut: string; le: Date }[];
  // Lot « identité de la cliente » : les n° ne sont pas cités, ils ont été retrouvés (decisions.commandes_retrouvees) par l'adresse e-mail de la
  // cliente ou, à confirmer, par son nom. Le fait Shopify le dit, et la commande retrouvée par le nom n'est pas jugée « d'une autre adresse ».
  // 'commande' : le n° cité porte une autre adresse mais le nom concorde (jobs/identite.ts) ; la commande citée est la sienne.
  // Autres chemins (lot « faits de la demande ») : 'suivi', 'email_cite', 'telephone' ; la commande retrouvée ainsi n'est pas jugée « d'une autre adresse ».
  retrouvee?: 'adresse' | 'nom' | 'commande' | 'suivi' | 'email_cite' | 'telephone' | null;
}

export function faitsVerifies(e: EntreesVerifiees, maintenant: Date): FaitsCommande[] {
  return e.numeros.map((numero) => {
    const faits: Fait[] = [];
    const fiche = e.shopify?.find((f) => f.numero === numero);
    if (fiche !== undefined) {
      if (fiche.commande === null) return { commande: numero, faits: [{ texte: DEMANDE.commandeIntrouvable(numero), source: 'shopify' as const, alerte: true }] };
      // La commande d'une autre adresse : rien d'autre n'en est dit (ce n'est pas la sienne).
      // Rattachée par le n° cité et le même nom (retrouvee = 'commande') : c'est la sienne, passée avec une autre adresse.
      if (!fiche.duClient && (e.retrouvee == null || e.retrouvee === 'adresse')) return { commande: numero, faits: [{ texte: DEMANDE.commandeAutreAdresse(numero), source: 'shopify' as const, alerte: true }] };
      const c = fiche.commande;
      // Date avec heure (Shopify, created_at) : son jour à Paris ; sans heure, le jour tel quel.
      const le = /T\d/.test(c.creeeLe) && !Number.isNaN(Date.parse(c.creeeLe)) ? jour(new Date(c.creeeLe), maintenant) : jourIso(c.creeeLe, maintenant);
      const etat = c.annuleeLe !== null ? DEMANDE.annulee : Object.hasOwn(EXPEDITION_EQUIPE, c.statutExpedition) ? EXPEDITION_EQUIPE[c.statutExpedition]! : null;
      if (le !== null) {
        const texte = !fiche.duClient && e.retrouvee === 'commande' ? IDENTITE.autreAdresseMemeNom(numero, le, etat)
          : e.retrouvee === 'adresse' ? IDENTITE.retrouveeAdresse(numero, le, etat) : e.retrouvee === 'nom' ? IDENTITE.retrouveeNom(numero, le, etat)
          : e.retrouvee === 'suivi' ? IDENTITE.retrouveeSuivi(numero, le, etat) : e.retrouvee === 'email_cite' ? IDENTITE.retrouveeEmailCite(numero, le, etat)
          : e.retrouvee === 'telephone' ? IDENTITE.retrouveeTelephone(numero, le, etat)
          : etat === null ? DEMANDE.commandeSansEtat(numero, le) : DEMANDE.commande(numero, le, etat);
        faits.push({ texte, source: 'shopify' });
      }
    }
    const f = e.futurlog.find((x) => x.commande === numero);
    const dates: number[] = [];
    if (f?.renvoi !== undefined) faits.push({ texte: DEMANDE.renvoi(f.renvoi), source: 'futurlog' });
    if (f !== undefined) {
      const vues = new Set<string>();
      for (const c of f.expeditions.flatMap((x) => x.colis)) {
        const j = jourIso(c.dateExpedition, maintenant);
        if (j === null) continue;
        dates.push(Date.parse(c.dateExpedition!));
        const nom = transporteurEquipe(c.transporteur);
        const texte = nom === TRANSPORTEUR_INCONNU ? DEMANDE.remiseSansNom(j) : DEMANDE.remise(nom, j);
        if (!vues.has(texte)) { vues.add(texte); faits.push({ texte, source: 'futurlog' }); }
      }
    }
    const o = e.observations.find((x) => x.commande === numero);
    const colisDeLaCommande = f === undefined ? [] : f.expeditions.flatMap((x) => x.colis);
    const enlevement = colisDeLaCommande.length > 0 && colisDeLaCommande.every((c) => typeof c.transporteur === 'string' && c.transporteur.trim().toUpperCase().startsWith(PREFIXE_ENLEVEMENT_DEMANDE));
    if (o !== undefined && !enlevement && ETATS_EN_ROUTE_DEMANDE.includes(o.etat) && o.derniereVue.getTime() >= maintenant.getTime() - FRAICHEUR_JOURS_DEMANDE * 86_400_000) {
      const valides = dates.filter((t) => !Number.isNaN(t));
      const depuis = o.etat === 40 && valides.length > 0 ? new Date(Math.max(...valides)) : o.etatDepuis;
      const j = joursEcoules(depuis, maintenant);
      if (o.etat === 40 && j > SEUIL_SUIVI_INTERROMPU_DEMANDE) faits.push({ texte: DEMANDE.suiviInterrompu(j), source: 'futurlog', alerte: true });
      else faits.push(j >= SEUIL_IMMOBILE_DEMANDE ? { texte: DEMANDE.immobile(j), source: 'futurlog', alerte: true } : { texte: DEMANDE.mouvement(j), source: 'futurlog' });
    }
    // Règle de Brow.X (2026-12-16 et réunion du 21/12) : colisée chez Futurlog, la commande ne se modifie plus, même si Shopify la dit encore « pas expédiée ».
    if (o !== undefined && o.etat === ETAT_COLISE_DEMANDE) faits.push({ texte: DEMANDE.colisPrepare, source: 'futurlog', alerte: true });
    // Livré chez Futurlog (état 90) : dit en clair, avec le jour où le service l'a vu livré (sinon le jour de l'état), à côté de l'état Shopify.
    if (o !== undefined && o.etat === 90) faits.push({ texte: DEMANDE.livreFuturlog(jour(o.livreeVue ?? o.etatDepuis, maintenant)), source: 'futurlog' });
    for (const t of e.tickets.filter((x) => x.commande === numero).sort((a, b) => a.le.getTime() - b.le.getTime())) {
      const etat = Object.hasOwn(STATUT_TICKET_EQUIPE, t.statut) ? STATUT_TICKET_EQUIPE[t.statut as keyof typeof STATUT_TICKET_EQUIPE] : null;
      if (etat !== null) faits.push({ texte: DEMANDE.ticket(etat, jour(t.le, maintenant)), source: 'service', alerte: t.statut === 'echec' || t.statut === 'ambigu' });
    }
    faits.push(f === undefined ? { texte: PHRASES.futurlogAbsent, source: 'futurlog' } : { texte: DEMANDE.futurlogVu(ilYa(f.vuLe, maintenant)), source: 'futurlog' });
    return { commande: numero, faits };
  });
}

// --- « Ce que le service a fait » : la chronologie en mots, du plus ancien au plus récent ---
// Lecture et tri du message, demande laissée à l'équipe (avec sa raison quand le motif en a une), réponses, brouillons d'essai, réponses de l'équipe,
// marque « C'est réglé ». Les réclamations Futurlog sont dans « Ce que j'ai vérifié » ; alertes et opérations groupées restent à l'administration.
// Code d'envoi de la voie C (`REDACTION`, `REDACTION:<id>` pour une reprise) : copie de core/redaction.ts estCodeRedaction, que cette page ne charge pas.
const estCodeRedaction = (code: string | null): boolean => code !== null && (code === 'REDACTION' || code.startsWith('REDACTION:'));
export interface ActionService { texte: string; le: Date; alerte: boolean }
// Ce que la page lit en plus de la chronologie pour dire vrai (lot « Demandes justes ») : codes d'action de chaque décision, dernière ligne d'ombre, date de la
// réponse tapée dans Gmail et dernière décision du routeur (celle que cette réponse couvre), jamais un texte de cliente.
export interface ContexteJournal {
  maintenant: Date;
  actionsDesDecisions?: ReadonlyMap<number, readonly string[]>;
  ombre?: { decision: number; routeAujourdhui: string; codeMessage: string | null; motif: string } | null;
  reponseGmailLe?: Date | null;
  derniereDecision?: number | null;
}
export function actionsDuService(chronologie: ElementChronologie[], marques: { le: Date }[], ctx?: ContexteJournal): ActionService[] {
  const mot = <T extends string>(table: Record<T, string>, statut: string): string | null => (Object.hasOwn(table, statut) ? table[statut as T] : null);
  const actions: ActionService[] = [];
  const maintenant = ctx?.maintenant ?? new Date();
  // Une décision n'a « rien fait » que si aucun envoi, brouillon ni réclamation ne porte son identifiant : sinon la ligne de cet élément parle.
  const executee = (id: number): boolean => chronologie.some((x) => (x.genre === 'envoi' || x.genre === 'brouillon' || x.genre === 'ticket') && x.decisionId === id);
  // RESUME-REPONSE-IA-1222 (dossiers 817 et 765) : aucune règle ne répondait, ou l'équipe tenait déjà la conversation, puis l'IA a répondu à la même décision :
  // « la demande vous attend » serait faux. Un envoi annulé ou en échec ne compte pas (rien n'est parti, la demande attend vraiment l'équipe).
  const reponduParIA = (id: number): boolean => chronologie.some((x) => x.genre === 'envoi' && x.decisionId === id && estCodeRedaction(x.codeMessage) && ['envoye', 'prevu', 'planifie'].includes(x.statut));
  for (const e of chronologie) {
    let texte: string | null = null;
    let alerte = false;
    if (e.genre === 'decision') {
      const acts = ctx?.actionsDesDecisions?.get(e.id) ?? [];
      if (e.routeAujourdhui === 'exception') {
        const dejaLu = filDejaLu(e, chronologie.flatMap((x) => (x.genre === 'decision' ? [x] : [])));
        const m = raisonExacte(e.motif, { a: e.intentionA, b: e.intentionB, langue: e.langue, filDejaLu: dejaLu });
        // Vous aviez déjà répondu dans Gmail avant que le service lise le message : il n'a rien laissé, il n'avait rien à faire.
        // Le motif `fil_humain` le dit à lui seul (l'équipe avait déjà répondu à la lecture) : l'heure s'ajoute quand elle est connue, pour toute décision de ce motif.
        if (reponduParIA(e.id)) texte = DEMANDE.redigeeParIA;
        else if (e.motif === 'fil_humain' && dejaLu) texte = REPONSE_GMAIL.motifClienteApres; // la cliente a écrit après la réponse : « rien de laissé » serait faux
        else if (e.motif === 'fil_humain') {
          const h = ctx?.reponseGmailLe;
          const connue = h != null && ctx?.derniereDecision === e.id && h.getTime() <= e.le.getTime();
          texte = TRAITEMENT.rienDejaRepondu(connue ? quand(h, maintenant) : null);
        } else if (ctx?.reponseGmailLe != null && ctx.derniereDecision === e.id && ctx.reponseGmailLe.getTime() <= e.le.getTime()) texte = TRAITEMENT.rienDejaRepondu(quand(ctx.reponseGmailLe, maintenant));
        else texte = m === null || m === PHRASES.motifALire ? DEMANDE.laisseePourVous : DEMANDE.laisseePourVousRaison(raisonEnPhrase(m));
      } else {
        const aurait = executee(e.id) ? null : phraseAurait(e.routeAujourdhui, e.codeMessage, acts);
        texte = aurait === null ? DEMANDE.lu : TRAITEMENT.luEtTrieAurait(aurait);
      }
    } else if (e.genre === 'envoi') {
      texte = mot(JOURNAL_ENVOI_SERVICE, e.statut);
      alerte = e.statut === 'ambigu' || e.statut === 'echec';
    } else if (e.genre === 'brouillon') texte = mot(JOURNAL_BROUILLON_SERVICE, e.statut);
    else if (e.genre === 'envoi_manuel') {
      texte = mot(REPONSE_EQUIPE, e.statut);
      alerte = e.statut === 'ambigu' || e.statut === 'echec';
    }
    // Une ligne du journal est une phrase entière, point final compris (relecture du tour 2).
    if (texte !== null) actions.push({ texte: /[.!?]$/.test(texte) ? texte : `${texte}.`, le: e.le, alerte });
  }
  // Ce que le routeur aurait fait avant la réponse de l'équipe : une ligne à l'heure de la décision qu'elle recalcule.
  const o = ctx?.ombre ?? null;
  const dOmbre = o === null ? undefined : chronologie.find((x) => x.genre === 'decision' && x.id === o.decision);
  if (o !== null && dOmbre !== undefined) {
    const aurait = choisitRoute(o.routeAujourdhui)
      ? phraseAurait(o.routeAujourdhui, o.codeMessage)
      : TRAITEMENT.auraitLaisse(((m) => (m === null || m === PHRASES.motifALire ? null : m.charAt(0).toLocaleLowerCase('fr-FR') + m.slice(1)))(raisonExacte(o.motif, {})));
    if (aurait !== null) actions.push({ texte: TRAITEMENT.sansVotreReponse(aurait), le: dOmbre.le, alerte: false });
  }
  for (const m of marques) actions.push({ texte: DEMANDE.marqueeReglee, le: m.le, alerte: false });
  return actions.sort((a, b) => a.le.getTime() - b.le.getTime());
}
// Ce que le service a fait ou aurait fait d'une demande, comparé à ce que l'équipe a fait : deux phrases (ou rien) pour la liste « Traitées par le service ».
export function traitementDemande(t: TraitementLu, maintenant: Date): TraitementEnMots {
  const m = t.ombre === null ? null : raisonExacte(t.ombre.motif, {});
  const raison = m === null || m === PHRASES.motifALire ? null : m.charAt(0).toLocaleLowerCase('fr-FR') + m.slice(1);
  return traitementEnMots(t, (d) => quand(d, maintenant), raison);
}
const choisitRoute = (route: string): boolean => route !== 'exception' && route !== 'aucune_action';
