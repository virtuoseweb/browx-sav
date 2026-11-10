// Construction de l'Entree du routeur pour un fil Gmail, en mode ombre (docs/routage.md §2, R1, R4, R11, R13, R14).
// Fonctions pures : aucune lecture réseau ni base ici, jobs/passage.ts leur passe ce qu'il a lu.
//
// Règle : une valeur qu'on ne sait pas lire en ombre prend la valeur PRUDENTE, celle qui mène à une exception plutôt
// qu'à une action. En ombre rien ne part, mais la décision mesurée doit être celle qu'aurait prise le service en autonomie :
// une valeur optimiste ferait passer pour sûre une action que le service n'aurait pas pu prouver.
//
// Champ de l'Entree             Source, ou valeur par défaut
// contexte.maintenant           instant du passage
// contexte.mode                 'a' : mode du lancement (§4 bis.2)
// contexte.passage              créneau de Paris du passage ; null pour un passage forcé hors créneau (le brouillon T1 refuse null)
// contexte.fermetureDeclaree    false : sans effet depuis D14 (R15 b)
// contexte.rangDansPassage      rang du fil dans le passage
// contexte.plafondParPassage    null : la valeur C14 n'est pas fixée ; le plafond de coût de jobs/passage.ts ne reporte aucun envoi
// contexte.ticketF1             null : aucune écriture Futurlog en ombre
// contexte.rebondNotreEnvoi     false : aucun envoi en ombre, un rebond est toujours celui d'un autre et le fil est écarté avant
// contexte.ticketF1Ouvert       false : aucun ticket en ombre
// canal                         formulaire si le premier message de l'unité vient du formulaire Shopify ; reponse_dans_fil si
//                               l'équipe a écrit avant l'unité ; sinon email
// categorie                     champ catégorie du formulaire (eval/extract.ts, parserFormulaire), sinon null
// objet                         objet du premier message de l'unité ; '' pour un formulaire (R12 a : objet de formulaire exclu)
// messages                      unité classée (R1) : messages du client après le dernier message de l'équipe qui les précède,
//                               historique cité et signature retirés ; pour un formulaire, champ n° de commande puis message
// texteMasque                   '' : NON LU. Dérogation à la règle : connectors/gmail.ts ne garde pas le HTML quand un text/plain
//                               existe, et la valeur prudente (non vide) enverrait chaque fil en exception texte_masque, sans
//                               rien mesurer. La consigne à l'IA reste lue par le lexique et par instruction_detectee de A et B.
//                               À lever avant l'autonomie (R2.1).
// piecesJointes                 messages de l'unité qui portent une pièce (connectors/gmail.ts)
// imagesEnLigneKo               [] : taille non lue ; le routeur désactive CLOS pour cette raison (R12 d, CLOS_ACTIF)
// exclusion                     [SPAM] dans l'objet, puis eval/extract.ts (futurlog, notification, liste de diffusion)
// expediteur.adresseBrowX       false : un message d'une adresse Brow.X compte comme message de l'équipe, jamais dans l'unité (R11 b)
// expediteur.authentifie        false (prudent) : Authentication-Results n'est pas lu (R13 a, question 21) ; aucune voie 1 d'identité
// expediteur.replyToDifferent   e-mail libre : Reply-To présent et différent du From ; formulaire : false (le Reply-To est l'identité)
// expediteur.nomAffichage       nom du From d'un e-mail libre ; null pour un formulaire (expéditeur shopify.com)
// fil.etat                      HUMAIN si l'équipe a écrit dans le fil, avant ou après l'unité (§2 étape 2 : en ombre, tout message
//                               sortant est celui d'un humain, nos envois n'existent pas) ; sinon NOUVEAU
// fil.messagesSortants          messages de l'équipe avant l'unité
// fil (autres champs)           null ou false : aucun envoi, dossier, validation ni brouillon en ombre (valeurs vraies, pas supposées)
// A, B                          sorties des classifieurs ; null si en échec (exception classification_absente)
// commandes                     n° cités : Shopify par nom et Futurlog relu dans le passage (commandeLue, table plus bas)
// autresCommandes               Shopify, même e-mail sur 60 jours, état Futurlog du passage (autreCommande)
// numerosConnusBase             [] : la base ne garde pas l'adresse du demandeur (minimisation) ; R4 non lu, limite de l'ombre
// historiqueEnvois              [] : aucun envoi automatique en ombre
// doublons                      fils du même demandeur et de même intention A dans le passage (R4, R11 e), calculerDoublons
// corroboration                 false (prudent) : R13 c non lu
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog, LigneFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { normaliserEspaces, stripQuoted, stripSignature } from '../core/anonymize.ts';
import { estJourOuvre, partiesParis } from '../core/route/calendrier.ts';
import { chiffres, formaterNumero, numerosStricts } from '../core/route/numero.ts';
import type {
  AutreCommande, Canal, CommandeLue, Entree, Exclusion, Expediteur, Message, SortieClassifieur,
} from '../core/route/types.ts';
import { estFormulaire, estRebond, estReponseAutomatique, exclusionDuMessage, parserFormulaire } from '../eval/extract.ts';
import type { Observation, VueColis } from '../store/db.ts';

const JOUR_MS = 86_400_000;
const NUMEROS_MAX = 3; // au-delà de deux n°, le routeur sort déjà en exception deux_numeros : inutile de tout lire

// --- Adresses de l'équipe ---

// Webmails : leur domaine n'est jamais celui de Brow.X, même si la boîte SAV y était hébergée.
const WEBMAILS = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.fr', 'live.fr', 'yahoo.fr', 'yahoo.com', 'orange.fr', 'free.fr']);

const domaine = (adresse: string): string => adresse.slice(adresse.lastIndexOf('@') + 1);

// R11 b : la liste des adresses Brow.X n'est pas recueillie (question 22) ; lecture prudente, tout le domaine de la boîte SAV.
export function estAdresseBrowX(adresse: string, boite: string): boolean {
  const a = adresse.toLowerCase();
  const b = boite.toLowerCase();
  return a === b || (!WEBMAILS.has(domaine(b)) && domaine(a) === domaine(b));
}

// --- Analyse du fil ---

export type Ecart = 'vide' | 'propre_adresse' | 'rebond' | 'reponse_automatique';

export interface FilAnalyse {
  filId: string;
  dernierMessage: string; // id Gmail du dernier message de l'unité : clé de la décision
  recuLe: number; // ms du dernier message de l'unité
  canal: Canal;
  categorie: string | null;
  objet: string;
  messages: Message[];
  piecesJointes: number;
  exclusion: Exclusion | null;
  formulaireIllisible: boolean;
  demandeur: string; // Reply-To du formulaire, From sinon (R4) ; en mémoire seulement, jamais journalisé
  expediteur: Expediteur;
  humain: boolean;
  messagesSortants: number;
}

export type AnalyseFil = { type: 'ecarte'; raison: Ecart } | { type: 'retenu'; fil: FilAnalyse };

const nettoyer = (brut: string): string => stripSignature(stripQuoted(normaliserEspaces(brut)));

// Texte d'un message de l'unité. Formulaire : le champ n° est remis devant le message pour que le routeur et A et B le lisent
// (le routeur ne lit le n° que dans le texte). Formulaire illisible : texte vide, jamais le corps brut (nom, téléphone).
function texteDuMessage(m: MessageGmail): { texte: string; illisible: boolean } {
  if (!estFormulaire(m)) return { texte: nettoyer(m.texte), illisible: false };
  const f = parserFormulaire(m.texte);
  if (!f) return { texte: '', illisible: true };
  return { texte: nettoyer(`${f.commande ? `Commande : ${f.commande}\n` : ''}${f.message}`), illisible: false };
}

const EXCLUSIONS_TRANSMISES: readonly string[] = ['futurlog', 'notification', 'liste_diffusion'];

export function analyserFil(fil: FilGmail, boite: string): AnalyseFil {
  const ms = fil.messages;
  if (ms.length === 0) return { type: 'ecarte', raison: 'vide' };
  const equipe = ms.map((m) => estAdresseBrowX(m.de.adresse, boite));
  if (equipe.every(Boolean)) return { type: 'ecarte', raison: 'propre_adresse' };
  // Rebonds et réponses automatiques ne sont pas des demandes : ils ne forment jamais l'unité.
  const clients = ms.map((m, i) => !equipe[i] && !estRebond(m) && !estReponseAutomatique(m));
  const c = clients.lastIndexOf(true);
  if (c < 0) return { type: 'ecarte', raison: ms.some((m, i) => !equipe[i] && estRebond(m)) ? 'rebond' : 'reponse_automatique' };
  // R1 : messages du client postérieurs au dernier message de l'équipe qui précède le dernier message du client. Une réponse
  // de l'équipe après lui n'efface pas la demande : elle rend le fil HUMAIN (la décision mesurée reste enregistrée).
  const t = equipe.lastIndexOf(true, c);
  const unite = ms.map((m, i) => ({ m, i })).filter(({ i }) => i > t && i <= c && clients[i]).map(({ m }) => m);
  const premier = unite[0]!;
  const formulaire = estFormulaire(premier);
  const textes = unite.map(texteDuMessage);
  const objet = formulaire ? '' : normaliserEspaces(premier.objet).trim();
  const categorie = formulaire ? (parserFormulaire(premier.texte)?.categorie ?? null) : null;
  const brute = exclusionDuMessage(premier);
  const exclusion: Exclusion | null = /\[spam\]/i.test(premier.objet)
    ? 'spam'
    : brute !== null && EXCLUSIONS_TRANSMISES.includes(brute) ? (brute as Exclusion) : null;
  const demandeur = (formulaire ? premier.repondreA?.adresse ?? '' : premier.de.adresse).toLowerCase();
  return {
    type: 'retenu',
    fil: {
      filId: fil.id,
      dernierMessage: ms[c]!.id,
      recuLe: ms[c]!.date,
      canal: formulaire ? 'formulaire' : t >= 0 ? 'reponse_dans_fil' : 'email',
      categorie,
      objet,
      messages: unite.map((m, k) => ({ texte: textes[k]!.texte, recuLe: new Date(m.date).toISOString() })),
      piecesJointes: unite.filter((m) => m.piecesJointes).length,
      exclusion,
      formulaireIllisible: textes.some((x) => x.illisible),
      demandeur,
      expediteur: {
        adresseBrowX: false,
        authentifie: false,
        replyToDifferent: !formulaire && premier.repondreA !== null && premier.repondreA.adresse !== premier.de.adresse,
        nomAffichage: formulaire ? null : premier.de.nom || null,
      },
      humain: equipe.some(Boolean),
      messagesSortants: equipe.slice(0, c).filter(Boolean).length,
    },
  };
}

// Texte envoyé à A et B : l'unité classée, messages séparés par une ligne vide (une preuve reste une sous-chaîne d'un message).
export const texteUnite = (f: FilAnalyse): string => f.messages.map((m) => m.texte).join('\n\n');

// N° à lire : extracteur strict du routeur sur l'objet et l'unité, plus les n° cités par A et B ('#15400').
export function numerosCites(f: FilAnalyse, A: SortieClassifieur | null, B: SortieClassifieur | null): string[] {
  const n = new Set(numerosStricts([f.objet, texteUnite(f)].join('\n')));
  for (const s of [A, B]) {
    const c = s?.numero ? chiffres(s.numero) : '';
    if (/^\d{5}$/.test(c)) n.add(c);
  }
  return [...n].slice(0, NUMEROS_MAX).map(formaterNumero);
}

// --- Calendrier ---

// Date de Paris d'un instant, en jours entiers depuis l'époque (minuit UTC de la date de Paris).
function jourParis(instant: Date): number {
  const p = partiesParis(instant);
  return Date.UTC(p.annee, p.mois - 1, p.jour) / JOUR_MS;
}

// ShippingDate (yyyy-MM-dd, date de Paris supposée) ou instant ISO.
function jourDe(valeur: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (d) return Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])) / JOUR_MS;
  const t = Date.parse(valeur);
  return Number.isNaN(t) ? null : jourParis(new Date(t));
}

// Jours ouvrés d tels que jour(depuis) < d <= jour(maintenant), à l'heure de Paris (calendrier de core/route/calendrier.ts).
export function joursOuvresEntre(depuis: number, maintenant: Date): number {
  let n = 0;
  for (let j = depuis + 1; j <= jourParis(maintenant); j++) {
    const d = new Date(j * JOUR_MS);
    if (estJourOuvre(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) n++;
  }
  return n;
}

const joursOuvresDepuis = (instant: Date, maintenant: Date): number => joursOuvresEntre(jourParis(instant), maintenant);

function joursDepuis(valeur: string | null, maintenant: Date): number | null {
  const j = valeur === null ? null : jourDe(valeur);
  return j === null ? null : Math.max(0, jourParis(maintenant) - j);
}

// Premier passage : deux jours ouvrés en arrière, à la même heure.
export function deuxJoursOuvresAvant(maintenant: Date): Date {
  let d = maintenant;
  for (let ouvres = 0; ouvres < 2; ) {
    d = new Date(d.getTime() - JOUR_MS);
    const p = partiesParis(d);
    if (estJourOuvre(p.annee, p.mois, p.jour)) ouvres++;
  }
  return d;
}

// --- Futurlog ---

export interface EtatFuturlog {
  etat: number; // état minimal des colis, sinon celui de la commande ; 6 = annulée
  etatsColis: number[];
  colise: boolean;
}

// Une seule expédition lisible par n° : deux entrées (reliquat, recouvrement) ne disent pas laquelle fait foi (question 19).
export function etatFuturlog(expeditions: ExpeditionFuturlog[] | undefined): EtatFuturlog | null {
  if (!expeditions || expeditions.length !== 1) return null;
  const e = expeditions[0]!;
  const codes = e.colis.map((c) => c.codeEtat);
  if (e.codeEtat === null || codes.some((c) => c === null)) return null;
  const etatsColis = codes as number[];
  return {
    etat: e.codeEtat === 6 || etatsColis.length === 0 ? e.codeEtat : Math.min(...etatsColis),
    etatsColis,
    // Colisé (flux-ou-est-mon-colis.md, A2) : au moins un colis, et chaque colis porte déjà son n° de suivi.
    colise: e.colis.length > 0 && e.colis.every((c) => c.numeroSuivi !== null),
  };
}

export function vueDeExpeditions(numero: string, expeditions: ExpeditionFuturlog[] | undefined): VueColis | null {
  const e = etatFuturlog(expeditions);
  return e === null ? null : { commande: numero, etat: e.etat, colise: e.colise };
}

// Somme des ParcelLines de tous les colis comparée aux OrderLines, par code produit ; null si une liste n'est pas lue.
export function ecartLignes(e: ExpeditionFuturlog): boolean | null {
  if (e.colis.length === 0 || e.lignesCommande === null || e.colis.some((c) => c.lignes === null)) return null;
  const sommer = (lignes: LigneFuturlog[], total: Map<string, number>): boolean => {
    for (const l of lignes) {
      if (l.codeProduit === null || l.quantite === null) return false;
      total.set(l.codeProduit, (total.get(l.codeProduit) ?? 0) + l.quantite);
    }
    return true;
  };
  const colis = new Map<string, number>();
  const commande = new Map<string, number>();
  if (!e.colis.every((c) => sommer(c.lignes!, colis)) || !sommer(e.lignesCommande, commande)) return null;
  if (colis.size !== commande.size) return true;
  return [...commande].some(([code, q]) => colis.get(code) !== q);
}

// La ShippingDate la plus récente des colis : l'immobilité la plus courte, donc la plus prudente.
function derniereExpedition(e: ExpeditionFuturlog): string | null {
  const dates = e.colis.map((c) => c.dateExpedition).filter((d): d is string => d !== null && jourDe(d) !== null);
  return dates.length === 0 ? null : dates.reduce((a, b) => (jourDe(a)! >= jourDe(b)! ? a : b));
}

function transporteurCommun(e: ExpeditionFuturlog): string | null {
  const codes = new Set(e.colis.map((c) => c.transporteur));
  return codes.size === 1 ? [...codes][0]! : null;
}

// --- Commandes ---

// Observation de la commande au passage : avant fusion (null à la première vue) et après (store/db.ts, fusionnerObservation).
export interface PaireObservation {
  ancienne: Observation | null;
  nouvelle: Observation;
}

const FULFILLMENTS: readonly string[] = ['FULFILLED', 'UNFULFILLED'];

export interface LecturesCommande {
  numero: string; // '#15400', clé de Entree.commandes
  shopify: CommandeShopify;
  expeditions: ExpeditionFuturlog[] | undefined; // entrées Futurlog de ce n° dans la relecture du passage
  observation: PaireObservation | null;
  demandeur: string;
  autresLues: boolean; // l'historique Shopify du demandeur a été lu en entier (R6)
  casEnregistre: boolean; // un autre fil a une décision sur ce n° depuis 60 jours (R11 f), lu en base
  maintenant: Date;
}

// Table des champs de CommandeLue (même règle : non lu = valeur prudente).
// numero                     n° cité, normalisé
// etat, etatsColis           Futurlog relu dans le passage (etatFuturlog) ; 0 si illisible, avec etatRelu = false
// carrierCode                CarrierCode commun à tous les colis, sinon null
// colise                     Futurlog : au moins un colis, tous avec n° de suivi
// ageColisageMinJO           jours ouvrés depuis la première vue colisée (borne basse vraie) ; null si non colisée
// ageColisageMaxJO           jours ouvrés depuis la dernière vue non colisée, connue au seul passage qui voit le colisage ;
//                            sinon null (historique_colisage_insuffisant) : la base ne garde pas la dernière vue non colisée
// immobileJO                 état 40 : jours ouvrés depuis la ShippingDate la plus récente (§3.1) ; autres états : depuis
//                            etatDepuis si un passage antérieur a vu la commande (borne basse), null à la première vue
// preuveTransporteur         null : TrackingUrl non lu (R14 b, question 26), donc 55 et 60 vont en exception
// creeeIlYaJours             Shopify createdAt, jours calendaires
// expedieeIlYaJours          ShippingDate la plus récente, jours calendaires ; null sans date
// livreeIlYaJours            null : Futurlog ne date pas la livraison
// etatRelu                   une seule expédition lisible pour ce n° dans la relecture du passage (R14 a), historique du
//                            demandeur lu en entier (sinon lecture incomplète, §2 étape 6)
// ecartParcelOrderLines      ecartLignes ; null si une liste n'est pas lue
// fulfillment                FULFILLED et UNFULFILLED tels quels ; toute autre valeur (11 dans Shopify) devient PARTIALLY_FULFILLED,
//                            qui n'ouvre ni T1 (exige UNFULFILLED) ni T4 (exige FULFILLED)
// retourExistant             un retour Shopify, quel que soit son statut (prudent)
// remboursement, articleRembourse, lignes, codePostal, raisonSociale, prenom : Shopify
// annulee                    Shopify cancelledAt, ou état Futurlog 6
// commandeIncomplete         true (prudent) : « incomplète ou stock insuffisant » non lu (R10)
// articleRecuEgalLigneCommandee  true (prudent) : l'article reçu n'est pas extrait par A et B (R10)
// casEnregistre              lu en base (R11 f)
// emailIdentique             e-mail de la commande égal à l'adresse du demandeur
export function commandeLue(l: LecturesCommande): CommandeLue {
  const exp = l.expeditions?.length === 1 ? l.expeditions[0]! : null;
  const f = etatFuturlog(l.expeditions);
  const obs = l.observation;
  const colise = f?.colise ?? false;
  const shipping = exp ? derniereExpedition(exp) : null;
  let ageMin: number | null = null;
  let ageMax: number | null = null;
  let immobile: number | null = null;
  if (f !== null && obs !== null) {
    if (colise && obs.nouvelle.coliseDepuis !== null) ageMin = joursOuvresDepuis(obs.nouvelle.coliseDepuis, l.maintenant);
    if (colise && obs.ancienne !== null && !obs.ancienne.colise) ageMax = joursOuvresDepuis(obs.ancienne.derniereVue, l.maintenant);
    if (f.etat !== 40 && obs.ancienne !== null) immobile = joursOuvresDepuis(obs.nouvelle.etatDepuis, l.maintenant);
  }
  if (f?.etat === 40 && shipping !== null) immobile = joursOuvresEntre(jourDe(shipping)!, l.maintenant);
  const s = l.shopify;
  return {
    numero: l.numero,
    etat: f?.etat ?? 0,
    etatsColis: f?.etatsColis ?? [],
    carrierCode: exp ? transporteurCommun(exp) : null,
    colise,
    ageColisageMinJO: ageMin,
    ageColisageMaxJO: ageMax,
    immobileJO: immobile,
    preuveTransporteur: null,
    creeeIlYaJours: joursDepuis(s.creeeLe, l.maintenant),
    expedieeIlYaJours: joursDepuis(shipping, l.maintenant),
    livreeIlYaJours: null,
    etatRelu: f !== null && l.autresLues,
    ecartParcelOrderLines: exp ? ecartLignes(exp) : null,
    fulfillment: FULFILLMENTS.includes(s.statutExpedition) ? (s.statutExpedition as 'FULFILLED' | 'UNFULFILLED') : 'PARTIALLY_FULFILLED',
    retourExistant: s.statutsRetours.length > 0,
    remboursement: s.remboursement,
    annulee: s.annuleeLe !== null || f?.etat === 6,
    articleRembourse: s.articleRembourse,
    commandeIncomplete: true,
    articleRecuEgalLigneCommandee: true,
    lignes: s.lignes,
    casEnregistre: l.casEnregistre,
    emailIdentique: s.email !== null && l.demandeur !== '' && s.email === l.demandeur,
    codePostal: s.codePostal,
    raisonSociale: s.raisonSociale,
    prenom: s.prenom,
  };
}

// Autre commande du demandeur (R6, R9). Inconnue de Futurlog : état 1 (pas encore expédiée, non colisée), ce qui la garde
// plausible pour un suivi et déclenche la lecture d'urgence de R9 plutôt que de l'oublier.
export function autreCommande(s: CommandeShopify, expeditions: ExpeditionFuturlog[] | undefined, maintenant: Date): AutreCommande {
  const f = etatFuturlog(expeditions);
  const exp = expeditions?.length === 1 ? expeditions[0]! : null;
  return {
    numero: s.numero,
    etat: s.annuleeLe !== null ? 6 : (f?.etat ?? 1),
    colise: f?.colise ?? false,
    creeeIlYaJours: joursDepuis(s.creeeLe, maintenant),
    expedieeIlYaJours: exp ? joursDepuis(derniereExpedition(exp), maintenant) : null,
    livreeIlYaJours: null,
  };
}

// --- Doublons du passage (R4, R11 e) ---

export interface CandidatDoublon {
  filId: string;
  demandeur: string;
  intention: string | null; // intention de A ; null (A en échec) : jamais groupé
  recuLe: number;
}

// Même demandeur et même intention dans le passage : l'élu est le plus récent par dernier message (à égalité, l'id le plus grand).
export function calculerDoublons(candidats: CandidatDoublon[]): Map<string, Entree['doublons']> {
  const sortie = new Map<string, Entree['doublons']>();
  for (const c of candidats) {
    const groupe = candidats.filter(
      (o) => c.demandeur !== '' && c.intention !== null && o.demandeur === c.demandeur && o.intention === c.intention,
    );
    const elu = groupe.reduce((a, b) => (b.recuLe > a.recuLe || (b.recuLe === a.recuLe && b.filId > a.filId) ? b : a), c);
    sortie.set(c.filId, { autresFils: Math.max(0, groupe.length - 1), elu: elu.filId === c.filId });
  }
  return sortie;
}

// --- Entree ---

export interface ParametresEntree {
  fil: FilAnalyse;
  maintenant: Date;
  passage: '11h' | '16h' | null;
  rang: number;
  A: SortieClassifieur | null;
  B: SortieClassifieur | null;
  commandes: Record<string, CommandeLue>;
  autresCommandes: AutreCommande[];
  doublons: Entree['doublons'];
}

export function construireEntree(p: ParametresEntree): Entree {
  const f = p.fil;
  return {
    contexte: {
      maintenant: p.maintenant.toISOString(),
      mode: 'a',
      passage: p.passage,
      fermetureDeclaree: false,
      rangDansPassage: p.rang,
      plafondParPassage: null,
      ticketF1: null,
      rebondNotreEnvoi: false,
      ticketF1Ouvert: false,
    },
    canal: f.canal,
    categorie: f.categorie,
    objet: f.objet,
    messages: f.messages,
    texteMasque: '',
    piecesJointes: f.piecesJointes,
    imagesEnLigneKo: [],
    exclusion: f.exclusion,
    expediteur: f.expediteur,
    fil: {
      etat: f.humain ? 'HUMAIN' : 'NOUVEAU',
      messagesSortants: f.messagesSortants,
      modeleDejaEnvoye: null,
      messageOrigine: null,
      precisionVariante: null,
      numeroDossier: null,
      dossier: null,
      validationHumaine: false,
      messageHumainPosterieurAValidation: false,
      dossierDejaTicket: false,
      t6Envoye: false,
      reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: p.A,
    B: p.B,
    commandes: p.commandes,
    autresCommandes: p.autresCommandes,
    numerosConnusBase: [],
    historiqueEnvois: [],
    doublons: p.doublons,
    corroboration: false,
  };
}
