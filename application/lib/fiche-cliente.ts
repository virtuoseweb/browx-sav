// Fiche cliente de l'équipe (docs/ux-equipe.md §3.4 et §3.5, lot U5) : phrases et regroupements purs, testés par lib/fiche-cliente.spec.ts.
// Rien n'est inventé : chaque phrase part d'une donnée lue (Shopify, base) ; une donnée absente donne null, et la page ne dit rien.
// Le rythme d'achat est une estimation (dernière commande + écart moyen, lib/business.ts `activite`), jamais une promesse : « vers le ».
import type { Activite } from './business.ts';
import { FICHE_CLIENTE, SUJET_AUTRE, bilanEtat, sansAnnulees } from './vocabulaire-equipe.ts';
import type { ComptesEtat, Statut } from './demandes-etat.ts';
import { CATEGORIE_FORMULAIRE_EQUIPE } from './vocabulaire-identite.ts';
import { LISTES } from './vocabulaire-listes.ts';
import { cleSujet, sansLectureEnPanne, sujetAffiche } from './demandes.ts';
import { libelleSousCategorie, sujetAffine } from './vocabulaire-categories.ts';
import type { SousCategorieLue } from '../../store/sous-categories-lues.ts';
import { lectureRetenue } from '../../store/categories.ts';

const JOUR_MS = 86_400_000;
const MOIS_JOURS = 30.44;
const PARIS = 'Europe/Paris';

const fmtJourMois = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, day: 'numeric', month: 'long' });
const fmtJourMoisCourt = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, day: 'numeric', month: 'short' });
const fmtMoisAnnee = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, month: 'long', year: 'numeric' });
const fmtAnnee = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, year: 'numeric' });

const fmtJourIso = new Intl.DateTimeFormat('en-CA', { timeZone: PARIS, year: 'numeric', month: '2-digit', day: '2-digit' });

const annee = (d: Date): string => fmtAnnee.format(d);
// Jour calendaire de Paris en jours depuis l'époque : deux instants du même jour à Paris donnent le même nombre.
const jourParis = (d: Date): number => Date.parse(`${fmtJourIso.format(d)}T00:00:00Z`) / JOUR_MS;

// Date lue d'une source externe (Shopify, Futurlog) : null si absente ou illisible. Un Intl.DateTimeFormat sur une date invalide lève une
// RangeError : toute date externe passe par ici avant d'être écrite.
export function dateLue(s: string | null | undefined): Date | null {
  if (s === null || s === undefined || s === '') return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}
// « 1 février » s'écrit « 1er février ».
const premier = (texte: string): string => texte.replace(/^1 /, '1er ');

// « 14 février », ou « 14 février 2025 » si l'année n'est pas celle d'aujourd'hui (heure de Paris).
export function dateLongue(d: Date, maintenant: Date): string {
  const t = premier(fmtJourMois.format(d));
  return annee(d) === annee(maintenant) ? t : `${t} ${annee(d)}`;
}

// « 5 nov. », ou « 20 sept. 2025 » hors de l'année en cours : la date d'une ligne de commande.
export function dateCourte(d: Date, maintenant: Date): string {
  const t = premier(fmtJourMoisCourt.format(d));
  return annee(d) === annee(maintenant) ? t : `${t} ${annee(d)}`;
}

// « mars 2024 ».
export const moisAnnee = (d: Date): string => fmtMoisAnnee.format(d);

const pluriel = (n: number, un: string, plusieurs: string): string => `${n} ${n > 1 ? plusieurs : un}`;

// Durée en mots : jours sous un mois, puis mois (« 12 jours », « 9 mois »).
export function duree(jours: number): string {
  if (jours < 31) return pluriel(Math.max(1, Math.round(jours)), 'jour', 'jours');
  return `${Math.max(1, Math.round(jours / MOIS_JOURS))} mois`;
}

export interface RythmeAchat {
  cadence: string; // « Elle rachète environ tous les 45 jours. »
  prochaine: string; // date passée : « Elle aurait dû recommander vers le 14 février : 9 mois de retard. » ; future : « Prochaine commande attendue vers le 20 novembre. »
  enRetard: boolean;
  retardJours: number; // 0 si la date attendue n'est pas passée
}

// Rythme d'achat à partir d'`activite()`. null : moins de deux commandes non annulées, ou des commandes passées le même jour (écart moyen sous
// un jour : aucun rythme ne s'en déduit ; phraseSansRythme dit lequel). Retard compté en jours CALENDAIRES de Paris : une date attendue hier
// soir est déjà passée ; « attendue » seulement pour aujourd'hui ou plus tard.
export function rythmeAchat(a: Pick<Activite, 'cadenceJours' | 'prochaine'>, maintenant: Date): RythmeAchat | null {
  if (a.cadenceJours === null || a.prochaine === null || a.cadenceJours < 1) return null;
  const j = a.cadenceJours;
  const cadence = j < 1.5 ? FICHE_CLIENTE.rachatChaqueJour : `${FICHE_CLIENTE.rachatTousLes} ${j < 60 ? pluriel(Math.round(j), 'jour', 'jours') : `${Math.round(j / MOIS_JOURS)} mois`}.`;
  const retardJours = Math.round(jourParis(maintenant) - jourParis(a.prochaine));
  if (retardJours >= 1) {
    return { cadence, prochaine: `${FICHE_CLIENTE.auraitDu} ${dateLongue(a.prochaine, maintenant)} : ${duree(retardJours)} de retard.`, enRetard: true, retardJours };
  }
  return { cadence, prochaine: `${FICHE_CLIENTE.attendue} ${dateLongue(a.prochaine, maintenant)}.`, enRetard: false, retardJours: 0 };
}

// Sans rythme : le nombre RÉEL de commandes non annulées (même jour comprises) choisit la phrase ; « une seule » n'est dite que pour une seule.
export function phraseSansRythme(commandes: number): string {
  if (commandes <= 0) return FICHE_CLIENTE.aucunAchat;
  return commandes === 1 ? FICHE_CLIENTE.unSeulAchat : FICHE_CLIENTE.sansRythme;
}

// --- En-tête ---

// « Cliente depuis » : la plus ancienne date connue entre la création du compte Shopify et ses commandes, annulées comprises. Jamais une date
// postérieure à une commande affichée (un compte créé après une commande passée sans compte). Dates illisibles ignorées.
export function clienteDepuis(creeLe: string | null, commandes: readonly { creeeLe: string }[]): Date | null {
  const dates = [creeLe, ...commandes.map((c) => c.creeeLe)].flatMap((x) => dateLue(x) ?? []);
  return dates.length === 0 ? null : new Date(Math.min(...dates.map((d) => d.getTime())));
}

// Nombre et montant de l'en-tête, pris sur la même base, et la base dite. `lues` : les commandes lues dans Shopify, annulées retirées des deux
// (lib/business.ts `ventes`) ; `partiel` : seules les plus récentes sont lues. `compte` : compteurs du compte Shopify, en repli si la lecture
// des commandes échoue. Rien de connu : null.
export type BaseCommandes =
  | { source: 'lues'; nb: number; montant: string | null; annulees: number; partiel: boolean }
  | { source: 'compte'; nb: number | null; montant: string | null; annulees: number; partiel: boolean };
export function phraseCommandes(b: BaseCommandes): string | null {
  if (b.nb === null) return null;
  if (b.nb === 0 && b.source === 'lues' && b.annulees === 0) return FICHE_CLIENTE.aucunAchat;
  const tete = `${pluriel(b.nb, 'commande', 'commandes')}${b.montant === null ? '' : `, ${b.montant} au total`}`;
  if (b.source === 'compte') return `${tete} ${FICHE_CLIENTE.selonCompte}.`;
  if (b.partiel) return `${tete} sur les plus récentes lues.`;
  return `${tete}${sansAnnulees(b.annulees)}.`;
}

// Panier moyen de l'en-tête, sur la même base que la phrase des commandes (commandes lues, annulées retirées ; sinon compteurs du compte).
// Inconnu (aucune commande, montant illisible) : rien, jamais un chiffre inventé. `montant` : déjà formaté, avec sa devise.
export function phrasePanierMoyen(b: { source: 'lues' | 'compte'; montant: string | null; partiel: boolean }): string | null {
  if (b.montant === null) return null;
  const tete = `${LISTES.panierMoyenFiche} : ${b.montant} TTC`;
  if (b.source === 'compte') return `${tete} ${FICHE_CLIENTE.selonCompte}.`;
  return b.partiel ? `${tete} sur les plus récentes lues.` : `${tete}.`;
}

// --- Ce qu'elle achète ---

export interface ProduitAchete { nom: string; commandes: number }
export interface Achats { produits: ProduitAchete[]; commandesLues: number; commandesSansLignes: number; commandesAnnulees: number }

// Produits des commandes lues (libellé Shopify « produit - variante »), comptés en COMMANDES qui les contiennent, jamais en quantités : la
// lecture de la fiche ne rend pas les quantités. Commandes annulées ignorées ; une commande de plus de 50 lignes (lignes null) n'est pas lue.
export function achats(commandes: readonly { annuleeLe: string | null; lignes: string[] | null }[], limite = 6): Achats {
  const par = new Map<string, ProduitAchete>();
  let commandesLues = 0;
  let commandesSansLignes = 0;
  let commandesAnnulees = 0;
  for (const c of commandes) {
    if (c.annuleeLe !== null) {
      commandesAnnulees++;
      continue;
    }
    if (c.lignes === null) {
      commandesSansLignes++;
      continue;
    }
    commandesLues++;
    const vus = new Set<string>();
    for (const l of c.lignes) {
      const nom = l.trim();
      const cle = nom.toLocaleLowerCase('fr');
      if (nom === '' || vus.has(cle)) continue;
      vus.add(cle);
      const p = par.get(cle);
      if (p) p.commandes++;
      else par.set(cle, { nom, commandes: 1 });
    }
  }
  const produits = [...par.values()].sort((a, b) => b.commandes - a.commandes || a.nom.localeCompare(b.nom, 'fr')).slice(0, limite);
  return { produits, commandesLues, commandesSansLignes, commandesAnnulees };
}

// --- Ses demandes ---

// État de ses demandes en une phrase (lib/demandes-etat.ts : quatre statuts, parts disjointes). Plusieurs : « 4 demandes pour 8 commandes : 1 à vous
// de répondre, 1 en cours, 2 réglées. » ; une seule : « 1 demande, réglée. » ; commandes inconnues : la première moitié seule ; aucune demande : la phrase vide.
// « Autre demande » n'est citée que s'il y en a (jamais comptée « en cours »).
export function phraseDemandes(c: ComptesEtat, commandes: number | null): string {
  const total = c.aVous + c.enCours + c.reglees + c.autres;
  if (total === 0) return FICHE_CLIENTE.aucuneDemande;
  const tete = `${pluriel(total, 'demande', 'demandes')}${commandes === null ? '' : ` pour ${pluriel(commandes, 'commande', 'commandes')}`}`;
  if (total > 1) return `${tete} : ${bilanEtat(c)}.`;
  const seul: Statut = c.aVous === 1 ? 'aVous' : c.enCours === 1 ? 'enCours' : c.reglees === 1 ? 'reglee' : 'autre';
  return `${tete}, ${FICHE_CLIENTE.etatUneDemande[seul]}.`;
}

// --- Sujet d'une demande ---

// Sujet en mots de l'équipe (docs/ux-equipe.md, « Sujets ») : la règle unique de lib/demandes.ts (cleSujet, la même que la colonne SQL de la liste
// des Demandes) : le flux de la réponse d'abord, sinon l'intention classée (famille prospect « Question avant achat », les autres par SUJETS) ;
// rien de connu : « Demande ».
// `categorie` : catégorie du formulaire de contact (libellé canonique gardé au passage, lot « identité de la cliente »), en mots d'équipe ; elle ne
// sert que quand ni le flux ni l'intention ne disent mieux (sujet inconnu ou « Autre »). Hors liste : ignorée.
// `sous` : la ligne de sous_categories de la demande (IA ou route d'ombre, store/sous-categories-lues.ts), source (c) du lot « catégorie jamais perdue » :
// la même règle que Demandes (vocabulaire-categories.ts sujetAffine : remplace « Autre », « Question avant achat » et « Demande », jamais un sujet précis).
export function sujetDemandeEquipe(flux: string | null, intention: string | null, categorie: string | null = null, sous: SousCategorieLue | null = null): string {
  const cle = cleSujet(flux, intention);
  const mot = categorie !== null && Object.hasOwn(CATEGORIE_FORMULAIRE_EQUIPE, categorie) ? CATEGORIE_FORMULAIRE_EQUIPE[categorie]! : null;
  const sansSujet = cle === null || sujetAffiche(cle) === SUJET_AUTRE;
  // « Autre demande » (formulaire) n'apprend rien : un détail de la ligne de sous_categories qui dit mieux (« Remerciement ») passe devant, pas l'état « Répondu dans Gmail ».
  const detail = sansSujet && categorie === 'Autre demande' && sous?.sousCategorie !== 'repondu_dans_gmail' ? libelleSousCategorie(sous) : null;
  if (detail !== null) return detail;
  return sujetAffine(mot !== null && sansSujet ? mot : sujetAffiche(cle), sous);
}

// Intention retenue d'une demande : la dernière intention précise d'une de ses décisions du routeur, sinon la dernière lecture de famille prospect,
// sinon la dernière lecture (A sinon B) ; une décision plus récente sans lecture (réponse tapée dans Gmail, `fil_humain`) n'efface rien (store/categories.ts,
// lectureRetenue). Les décisions de l'exécuteur des envois, sans lecture, sont écartées à la lecture : lib/intentions-dossiers.ts. Aucune lecture : null.
export function intentionDeDossier(decisions: readonly { a: string | null; b: string | null; le: Date; motif?: string | null }[]): string | null {
  return lectureRetenue(decisions.map((d, i) => sansLectureEnPanne({ id: i, le: d.le, a: d.a, b: d.b, retenu: null, extraits: [], langue: null, formulaire: null, motif: d.motif ?? null }))).intention;
}

// --- Page par empreinte : ce que la recherche Shopify permet d'affirmer ---

// `cherchee` : au moins un n° de commande valide cité, donc une recherche faite ; `lue` : Shopify a répondu ; `trouve` : client de la commande
// à son adresse (id null : commande sans compte). Sans recherche, la page ne dit pas « non retrouvée ».
export type IssueRecherche = { genre: 'fiche'; id: string } | { genre: 'sans-compte' } | { genre: 'non-retrouvee' } | { genre: 'non-cherchee' } | { genre: 'indisponible' };
export function issueRecherche({ cherchee, lue, trouve }: { cherchee: boolean; lue: boolean; trouve: { id: string | null } | undefined }): IssueRecherche {
  if (!cherchee) return { genre: 'non-cherchee' };
  if (!lue) return { genre: 'indisponible' };
  if (trouve === undefined) return { genre: 'non-retrouvee' };
  return trouve.id === null ? { genre: 'sans-compte' } : { genre: 'fiche', id: trouve.id };
}

// --- Commandes ---

// Futurlog n'est lu que sur les commandes des 60 derniers jours (le passage, store/etats-futurlog.ts).
export const JOURS_SUIVI_FUTURLOG = 60;

// Une seule règle pour la fiche et la page commande : `vue` (Futurlog l'a lue), `annulee`, `hors-suivi` (plus de 60 jours : rien à attendre),
// `attente` (récente, pas encore vue : la seule qui alerte), `inconnu` (commande non lue ou date illisible : rien d'affirmé, pas d'alerte).
export type SuiviFuturlog = 'vue' | 'annulee' | 'hors-suivi' | 'attente' | 'inconnu';
export function suiviFuturlog(c: { creeeLe: string | null; annuleeLe: string | null } | null, vue: boolean, maintenant: Date): SuiviFuturlog {
  if (vue) return 'vue';
  if (c === null) return 'inconnu';
  if (c.annuleeLe !== null) return 'annulee';
  const cree = dateLue(c.creeeLe);
  if (cree === null) return 'inconnu';
  return maintenant.getTime() - cree.getTime() > JOURS_SUIVI_FUTURLOG * JOUR_MS ? 'hors-suivi' : 'attente';
}

// « remis le 10 novembre » : date de remise au transporteur lue chez Futurlog ; illisible : null (rien d'écrit, pas d'exception).
export function remisLe(s: string | null, maintenant: Date): string | null {
  const d = dateLue(s);
  return d === null ? null : `remis le ${dateLongue(d, maintenant)}`;
}

// « Futurlog vérifié il y a 2 h » : âge de la dernière lecture de la commande par le service.
export function fraicheurFuturlog(vuLe: Date, maintenant: Date): string {
  const min = Math.max(0, Math.floor((maintenant.getTime() - vuLe.getTime()) / 60_000));
  const age = min < 1 ? 'à l’instant' : min < 60 ? `il y a ${min} min` : min < 48 * 60 ? `il y a ${Math.floor(min / 60)} h` : `il y a ${duree(min / 1440)}`;
  return `${FICHE_CLIENTE.futurlogVerifie} ${age}`;
}

// Retours d'une commande (statuts Shopify OPEN, REQUESTED, CLOSED, CANCELED, DECLINED), en mots : le plus actif l'emporte ; inconnu : null.
export function retoursEquipe(statuts: readonly string[]): string | null {
  const s = new Set(statuts);
  if (s.has('OPEN') || s.has('REQUESTED')) return FICHE_CLIENTE.retourEnCours;
  if (s.has('CLOSED')) return FICHE_CLIENTE.retourTermine;
  if (s.has('DECLINED')) return FICHE_CLIENTE.retourRefuse;
  if (s.has('CANCELED')) return FICHE_CLIENTE.retourAnnule;
  return null;
}

// Étiquette Shopify des professionnelles (ETIQUETTE_PRO de connectors/shopify.ts, à confirmer par Brow.X), sans casse.
export const estPro = (tags: readonly string[], etiquette: string): boolean => tags.some((t) => t.toLocaleLowerCase('fr') === etiquette.toLocaleLowerCase('fr'));

// Cible de « Voir sa demande en cours » : une demande « À vous de répondre » d'abord (la plus récente d'entre elles), sinon la plus récente des
// autres demandes non réglées. `enCours` : les demandes non réglées avec leur statut (components/crm.tsx statutDemande).
export function demandeEnCours<T extends { majLe: Date; statut: Statut }>(enCours: readonly T[]): T | null {
  const plusRecente = (l: readonly T[]) => l.reduce<T | null>((m, d) => (m === null || d.majLe.getTime() > m.majLe.getTime() ? d : m), null);
  return plusRecente(enCours.filter((d) => d.statut === 'aVous')) ?? plusRecente(enCours);
}

// Libellé d'une source externe (état Futurlog « En transit ») glissé dans une phrase : minuscule initiale, sauf un sigle (« GLS »).
export const minusculeInitialeSure = (t: string): string => (/^[A-ZÀ-Ý]{2}/.test(t) ? t : t.charAt(0).toLocaleLowerCase('fr') + t.slice(1));
