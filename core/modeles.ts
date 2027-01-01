// Rendu des modèles Brow.X (templates/) : le texte du bloc de code au caractère près, variables {x} remplacées (C12).
// Rien n'est inventé : une variable absente est une erreur variable_manquante ; seul repli, la ligne de salutation exacte
// « Bonjour {prenom}, » ou « Bonjour {prenom} » devient « Bonjour, » ou « Bonjour » (§4 bis.1, R13 d, docs/routage.md §10
// question 40, flux-retractation.md §5) ; un {prenom} ailleurs reste exigé. Pièces jointes : fichiers vierges de templates/pieces-jointes/,
// empreinte vérifiée à la lecture (C13). Aucun envoi ici : le rendu est une donnée.
// Versions en base (docs/application.md phase 7, lot L5a) : le contenu d'un modèle (le .md entier, au format du fichier) peut venir de la
// table modeles_versions (store/modeles.ts) ; rendreMessageDe et rendreTicketDe le rendent tel quel, par le même parseur que le fichier.
// Le parseur refuse aussi une donnée personnelle écrite en dur dans le texte envoyé (adresse e-mail, téléphone, n° de commande).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CODES_NOUVEAUX, MODELES_CATALOGUE } from './catalogue-modeles.ts';
import type { CodeNouveau } from './catalogue-modeles.ts';
import { FORMAT_LIEN_SUIVI } from './route/lien-suivi.ts';
import { MARQUEUR_PERSONNALISER, porteUnMarqueur } from './a-personnaliser.ts';
import { MODELES } from './route/types.ts';
import type { CodeMessage } from './route/types.ts';

// Chemin construit pour que le bundler de l'application (Turbopack) ne le prenne pas pour un fichier à embarquer : dans l'application,
// import.meta.url est celui du bundle, donc elle passe son propre dossier (application/lib/dossier-modeles.ts).
export const DOSSIER_MODELES = new URL(['..', 'templates', ''].join('/'), import.meta.url);

// Constante confirmée par Brow.X le 2026-10-29 (docs/flux-retractation.md §5).
export const LIEN_PORTAIL = 'https://browxprofessionnel.com/pages/portail-de-retour';

export type CodeTicket = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F8';
export const CODES_TICKET: readonly CodeTicket[] = ['F1', 'F2', 'F3', 'F4', 'F5', 'F8'];

// F1 réclamation (colis immobile), F2 erreur de préparation, F3 livré non reçu ; F4, F5 et F8 leurs relances (ReplySupportRequest) : F4 de F2, F5 de F3,
// F8 de F1 (relance tous les 4 jours, décision de Brow.X du 2026-11-30, core/relance-futurlog.ts).
export const FICHIERS_TICKETS: Record<CodeTicket, string> = {
  F1: 'futurlog-ticket-reclamation.md',
  F2: 'futurlog-erreur-preparation.md',
  F3: 'futurlog-livre-non-recu.md',
  F4: 'futurlog-erreur-preparation-relance.md',
  F5: 'futurlog-livre-non-recu-relance.md',
  F8: 'futurlog-ticket-reclamation-relance.md',
};

export const fichierMessage = (code: CodeMessage): string => `${MODELES[code]}.fr.md`;

// Codes des modèles versionnables : tous les messages que le routeur peut émettre (clés de MODELES : T1 à T13, T15, T16, T18) et les tickets
// Futurlog F1 à F5 ; migration 0037 pour la contrainte SQL de modeles_versions. CODES_MESSAGE reste T1 à T9 : les propositions de l'IA, l'enquête et
// le dossier de réponses ne s'appuient que sur eux (contraintes SQL de propositions.choix inchangées) ; T10 à T18 ne sont jamais proposés à l'IA.
// Catalogue H10 (tranche 3a, décisions H9 à H11, core/catalogue-modeles.ts) : codes nouveaux T14, F6, F7, T23 à T85, hors du routeur. Ils sont versionnés,
// éditables et rendus (rendreNouveauDe) ; aucun job ne les rend à l'envoi aujourd'hui (aucune fiche admissible du moteur, core/route/catalogue.ts). Schéma
// des codes : T<n> pour un message à la cliente, F<n> pour un ticket Futurlog, n de 1 à 999 ; la base n'accepte que cette forme (migration 0043), la liste
// fermée vit ici (estCodeModele) : ajouter un modèle = une entrée du catalogue et un fichier, sans migration.
export type { CodeNouveau } from './catalogue-modeles.ts';
export type CodeModele = CodeMessage | CodeTicket | CodeNouveau;
export const CODES_MESSAGE: readonly CodeMessage[] = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'];
export const CODES_MESSAGE_ROUTEUR = Object.keys(MODELES) as CodeMessage[];
// Codes que le passage rend à l'envoi (messages du routeur et tickets F1 à F5) : ceux de l'empreinte de configuration (store/modeles.ts).
export const CODES_ENVOYABLES: readonly (CodeMessage | CodeTicket)[] = [...CODES_MESSAGE_ROUTEUR, ...CODES_TICKET];
export const CODES_MODELE: readonly CodeModele[] = [...CODES_ENVOYABLES, ...CODES_NOUVEAUX];
export const FORMAT_CODE_MODELE = /^[TF][1-9][0-9]{0,2}$/; // forme acceptée par la base (CHECK modeles_versions_code, migration 0043)
export const estCodeModele = (c: string): c is CodeModele => (CODES_MODELE as readonly string[]).includes(c);
export const estCodeTicket = (c: string): c is CodeTicket => (CODES_TICKET as readonly string[]).includes(c);
export const estCodeNouveau = (c: string): c is CodeNouveau => (CODES_NOUVEAUX as readonly string[]).includes(c);
const CATALOGUE_PAR_CODE = new Map(MODELES_CATALOGUE.map((m) => [m.code, m]));
export const ficheCatalogue = (code: string) => CATALOGUE_PAR_CODE.get(code) ?? null;
// Un nouveau code est un ticket quand son rôle l'est (F6, F7) : pas de signature G2, objet propre.
export const estTicketNouveau = (code: CodeNouveau): boolean => CATALOGUE_PAR_CODE.get(code)!.role === 'ticket';
export const fichierDuModele = (code: CodeModele): string =>
  (estCodeTicket(code) ? FICHIERS_TICKETS[code] : estCodeNouveau(code) ? CATALOGUE_PAR_CODE.get(code)!.fichier : fichierMessage(code));
// Valeurs à renseigner déclarées dans le texte d'un code (H10, emplacement « texte ») : les seules que son texte peut porter en marqueur.
export const marqueursDeclares = (code: string): readonly string[] =>
  (CATALOGUE_PAR_CODE.get(code)?.valeurs ?? []).filter((v) => v.emplacement === 'texte').map((v) => v.nom);

// Source du contenu d'un modèle au moment du rendu : la version active en base (store/modeles.ts, sourceModelesReelle), sinon le fichier.
// Par défaut (tests, outils hors base) : le fichier seul.
export type SourceModeles = (code: CodeModele) => Promise<string>;
export const sourceFichiers: SourceModeles = async (code) => lireMd(fichierDuModele(code));

// Empreinte d'un contenu de modèle (sha256 du .md entier) : celle du fichier ou de la version en base, gardée avec l'envoi.
export const empreinteModele = (contenu: string): string => createHash('sha256').update(contenu, 'utf8').digest('hex');

export type CodeErreurModele =
  | 'variable_manquante' | 'variable_invalide' | 'modele_illisible' | 'piece_refusee' | 'piece_alteree' | 'texte_trop_long'
  | 'donnee_personnelle' | 'signature_absente' | 'valeur_a_renseigner' | 'marqueur_inconnu' | 'valeur_effacee' | 'lien_non_https' | 'balise_html' | 'date_promise'
  | 'a_personnaliser';

// Signature des modèles clients (décision G2 de Simon, 2026-11-16, docs/propositions-brow-x.md section G) : dernière ligne non vide du bloc de
// chaque message, U+2728 seul (jamais U+FE0F), apostrophe typographique U+2019. Les tickets Futurlog (prestataire) n'en ont pas.
export const SIGNATURE_MODELE = 'L\u2019équipe Brow.X Professionnel \u2728';

// `variables` : noms des variables en cause, ou motif de refus de la pièce ; jamais une valeur.
export class ErreurModele extends Error {
  code: CodeErreurModele;
  variables: string[];
  constructor(code: CodeErreurModele, variables: string[] = []) {
    super(variables.length > 0 ? `${code} : ${variables.join(', ')}` : code);
    this.name = 'ErreurModele';
    this.code = code;
    this.variables = variables;
  }
  // Détail court pour la base (200 caractères au plus) : code et noms.
  get detail(): string {
    return `${this.code}${this.variables.length > 0 ? `:${this.variables.join(',')}` : ''}`.slice(0, 200);
  }
}

export interface PieceJointe {
  nom: string;
  chemin: URL;
  type: string;
}

export interface Rendu {
  documents?: { nom: string; type: string; contenu: Uint8Array }[]; // fabriqués à l'envoi (facture), en mémoire seulement
  code: CodeModele;
  fichier: string; // nom du fichier du code, même pour une version en base
  empreinteModele: string; // empreinte du contenu rendu (fichier ou version en base)
  objet: string | null; // null : réponse dans le fil (« Re: <objet d'origine> ») ou relance Futurlog sans champ objet
  corps: string;
  pieces: PieceJointe[];
  aRenseigner?: string[]; // aperçu seulement : valeurs à renseigner montrées dans le texte (jamais à l'envoi : valeur_a_renseigner)
}

export type Variables = Record<string, string | null | undefined>;

// --- Pièces jointes (C13) ---

// Empreintes sha256 des fichiers vierges, relevées le 2026-11-10 (attestation de non-détention : le 2026-11-16, calculée sur la copie) : un
// fichier remplacé ou altéré n'est jamais joint.
const EMPREINTES: Record<string, string> = {
  'attestation-non-detention-produits.pdf': '372d2f0f6bb0a8541470898bc0d4c53acd4526413856b9f2ebfc0c590674d80c',
  'attestation-non-conformite-commande.pdf': '8f0cb7feba57bb848905bead3538b8502e0a9fd4b1679cdead499beee40ca145',
  'attestation-non-reception-dpd.pdf': 'fa3065b64b3459369f1b34d034ded8448b97cda5bb925abda2cea6afe0131481',
  'attestation-non-reception-generique.pdf': 'a202a554c47080918f4c24caabb79649e9c859c84f99246d86d24ec7d93df38e',
  'attestation-non-reception-gls.pdf': 'd986f1656b69dc83fd4b9005089f5580ed10743b7c8fd5a4267190d247eb9682',
  // DOCUMENTS-EQUIPE-1228 : guide du produit, joint par l'équipe seulement (application/lib/attestations.ts), jamais par un modèle du service.
  'guide-pure-k.pdf': '456f302547158010ae339276156ddb8b86c0d0254a2e0e7b83b18206adb4bcfc',
};

// T4 joint DEUX attestations (réunion Brow.X du 2026-11-30, confirmé par Simon : « les deux ») : (1) l'« Attestation sur l'honneur de non détention des
// produits » que Brow.X a envoyée le 2026-11-10 (décision G5, 2026-11-16), copie de docs/sources/brow-x/attestation-non-detention-produits-2026-11-10.pdf
// dont seules les valeurs d'auteur (/Author et dc:creator du XMP) sont remplacées par des espaces de même longueur ; écarts notés pour Brow.X
// (docs/flux-erreur-produit.md §8) ; (2) l'attestation de non-conformité de commande, prête sans mention « Modèle à valider ». Ni le formulaire GLS
// (.docx, que piece() ne sait pas joindre, et que Brow.X a remplacé).
export const ATTESTATION_T4 = 'attestation-non-detention-produits.pdf';
export const ATTESTATION_T4_CONFORMITE = 'attestation-non-conformite-commande.pdf';
export const ATTESTATIONS_T4: readonly string[] = [ATTESTATION_T4, ATTESTATION_T4_CONFORMITE];
// PRODUIT-MANQUANT-1228 (Brow.X, 2026-12-28) : un article manque, rien de faux n'a été reçu : l'attestation de non-détention seule, et le texte de Brow.X (T200).
export const ATTESTATIONS_MANQUANT: readonly string[] = [ATTESTATION_T4];

const piece = (nom: string, dossier: URL): PieceJointe => ({ nom, chemin: new URL(`pieces-jointes/${nom}`, dossier), type: 'application/pdf' });

// Attestation vierge jointe par une personne (application/lib/attestations.ts) : seulement un nom dont l'empreinte est enregistrée ci-dessus.
export function pieceAttestation(nom: string, dossier: URL = DOSSIER_MODELES): PieceJointe {
  if (!Object.hasOwn(EMPREINTES, nom)) throw new ErreurModele('piece_refusee', [nom]);
  return piece(nom, dossier);
}

// ATTESTATION-EQUIPE-1228 : pièce relue dans un brouillon de l'équipe : une de nos attestations vierges, octet pour octet.
export const estAttestationVierge = (nom: string, octets: Uint8Array): boolean =>
  Object.hasOwn(EMPREINTES, nom) && createHash('sha256').update(octets).digest('hex') === EMPREINTES[nom];
export const nomDAttestation = (nom: string): boolean => Object.hasOwn(EMPREINTES, nom);

// Table de docs/flux-livre-non-recu.md §5 (réunion Brow.X du 2026-11-30) : GLS son formulaire, DPD le sien (confirmé), Mondial Relay et les autres
// transporteurs connus l'attestation générique (« tous les transporteurs, exception GLS / DPD »). Plusieurs colis : permis seulement si `transporteur`
// est le code commun à tous les colis (null sinon) ; que tous soient livrés est jugé par le routeur, qui seul voit les états. Code inconnu ou absent,
// aucun colis : refus, jamais la générique.
export function attestationLivreNonRecu(transporteur: string | null, colis: number, dossier: URL = DOSSIER_MODELES): PieceJointe {
  if (colis < 1) throw new ErreurModele('piece_refusee', ['colis_multiples']);
  const t = transporteur ?? '';
  if (/^(?:GLS_|GLD_)/.test(t)) return piece('attestation-non-reception-gls.pdf', dossier);
  if (/^(?:DPD_|DPC_)/.test(t)) return piece('attestation-non-reception-dpd.pdf', dossier);
  if (/^(?:MRE|CPR|UPS|CHR|COL|DHL)/.test(t)) return piece('attestation-non-reception-generique.pdf', dossier);
  throw new ErreurModele('piece_refusee', ['transporteur_inconnu']);
}

// Octets de la pièce, après contrôle de l'empreinte enregistrée.
export function lirePiece(p: PieceJointe): Buffer {
  const octets = readFileSync(p.chemin);
  if (createHash('sha256').update(octets).digest('hex') !== EMPREINTES[p.nom]) throw new ErreurModele('piece_alteree', [p.nom]);
  return octets;
}

// --- Lecture des modèles ---

export function lireMd(fichier: string, dossier: URL = DOSSIER_MODELES): string {
  try {
    return readFileSync(new URL(fichier, dossier), 'utf8');
  } catch {
    throw new ErreurModele('modele_illisible', [fichier]);
  }
}

// Le seul bloc de code du fichier ; plusieurs blocs ou aucun : le modèle est ambigu, refusé.
function blocUnique(md: string, fichier: string): string {
  const blocs = [...md.matchAll(/^```[^\n]*\n([\s\S]*?)\n```$/gm)].map((m) => m[1]!);
  if (blocs.length !== 1) throw new ErreurModele('modele_illisible', [fichier]);
  return blocs[0]!;
}

// Ligne « Objet : `...` » ; « Re: <objet d'origine> » donne null (réponse dans le fil).
function objetDuModele(md: string): string | null {
  const o = /^Objet : `([^`]+)`/m.exec(md)?.[1] ?? null;
  return o === null || o.startsWith('Re: <') ? null : o;
}

// --- Remplissage ---

const absente = (v: string | null | undefined): boolean => v === null || v === undefined || v.trim() === '';
// Paragraphe ajouté après la ligne du gabarit qui commence par `debut` (une seule, sinon le modèle est illisible).
function insererApres(gabarit: string, debut: string, phrase: string, fichier: string): string {
  const lignes = gabarit.split('\n');
  if (lignes.filter((l) => l.startsWith(debut)).length !== 1) throw new ErreurModele('modele_illisible', [fichier]);
  lignes.splice(lignes.findIndex((l) => l.startsWith(debut)) + 1, 0, '', phrase);
  return lignes.join('\n');
}
// Tranche 3a (H10) : liens https, montants « n,nn € » (espace ou espace insécable) et n° de renvoi.
const MONTANT = /^\d{1,5},\d{2}[ \u00a0]€$/;
const FORMATS: Record<string, RegExp> = {
  numero_commande: /^#\d{5}$/, order_number: /^\d{5}$/, lien_suivi: FORMAT_LIEN_SUIVI, numero_commande_renvoi: /^#\d{5}$/,
  livre_le: /^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/20\d{2}$/,
  // SUIVI-SANS-LIEN-1202 : nom d'une table fermée (NOM_TRANSPORTEUR) et n° de suivi borné, jamais une adresse.
  nom_transporteur: /^(?:Mondial Relay|Colis Privé|UPS|Chronopost|Colissimo|GLS|DHL|DPD)$/, numero_colis: /^[A-Za-z0-9-]{5,40}$/,
  lien_bordereau: /^https:\/\/[^\s<>"]+$/, montant_rembourse: MONTANT, montant_geste: MONTANT, montant_complement: MONTANT, tarif_reexpedition: MONTANT,
};
const LIBRES = new Set(['message_client']); // texte de la cliente cité dans un ticket : crochets et accolades permis

// Donnée personnelle écrite en dur dans le texte envoyé (gabarits et objet, variables retirées) : un modèle est le même pour toutes les
// clientes. N° de commande : « # » suivi d'un chiffre, ou 5 chiffres de suite (comme le récapitulatif). Téléphone : préfixe +33, 0033 (avec
// ou sans « (0) »), 0 ou aucun, puis 9 chiffres en paires séparées ou non par espace, point ou tiret ; jamais au milieu d'un nombre plus
// long. Adresse e-mail et téléphone sont aussi jugés sur le .md entier avant tout enregistrement (validerModele) ; le n° de commande non,
// les notes de T7, F1 et F2 en citant en exemple (à trancher par Simon : docs/application.md §2, phase 7).
const DONNEES_PERSONNELLES: [string, RegExp][] = [
  ['adresse_email', /[^\s@`<>()]+@[^\s@`<>()]+\.[a-z]{2,}/i],
  ['telephone', /(?<![\d+])(?:(?:\+|00)33[\s.-]?(?:\(0\)[\s.-]?)?|0)?[1-9](?:[\s.-]?\d{2}){4}(?!\d)/],
  ['numero_commande', /#\s?\d|\d{5}/],
];
export function donneesPersonnelles(texte: string): string[] {
  return DONNEES_PERSONNELLES.filter(([, r]) => r.test(texte)).map(([nom]) => nom);
}

// Valeur à renseigner (décision H10 de Simon) : marqueur {A_RENSEIGNER:nom} laissé dans le texte tant que l'équipe ne l'a pas remplacé.
export const MARQUEUR_VALEUR = /\{A_RENSEIGNER:([a-z_]+)\}/g;
export const marqueursDe = (texte: string): string[] => [...new Set([...texte.matchAll(MARQUEUR_VALEUR)].map((m) => m[1]!))];
const FRAGMENT_MARQUEUR = /a_renseigner|à renseigner|[\uFF5B\uFF5D]/i;
// Texte montré à la place d'un marqueur dans l'aperçu, jamais envoyé.
export const montrerMarqueur = (nom: string): string => `« à renseigner : ${nom.replace(/_/g, ' ')} »`;

// Remplit ensemble l'objet et le corps : les variables manquantes ou invalides sont toutes nommées, dans l'ordre du texte.
// Un marqueur de valeur à renseigner refuse le rendu (valeur_a_renseigner, avant toute autre vérification de variable) : un e-mail avec un trou ne part
// jamais (H10). Seuls l'aperçu et la validation avant enregistrement (rendreExemple) passent `apercu` : le marqueur y devient un texte visible, et tout le
// reste est vérifié comme à l'envoi.
function remplir(gabarits: string[], vars: Variables, apercu = false): string[] {
  const enDur = [...new Set(gabarits.flatMap((g) => donneesPersonnelles(g.replace(MARQUEUR_VALEUR, ' ').replace(/\{[a-z_]+\}/g, ' '))))];
  if (enDur.length > 0) throw new ErreurModele('donnee_personnelle', enDur);
  // Fragment de marqueur (sans accolades, accolades pleine chasse, texte d'aperçu recopié) : refusé comme un marqueur, à l'envoi comme à l'aperçu.
  if (gabarits.some((g) => FRAGMENT_MARQUEUR.test(g.replace(MARQUEUR_VALEUR, ' ')))) throw new ErreurModele('valeur_a_renseigner', ['fragment']);
  const marques = [...new Set(gabarits.flatMap(marqueursDe))];
  if (marques.length > 0 && !apercu) throw new ErreurModele('valeur_a_renseigner', marques);
  const textes = gabarits.map((g) => g.replace(MARQUEUR_VALEUR, (_m, n: string) => montrerMarqueur(n)))
    .map((g) => (absente(vars.prenom) ? g.replace(/^Bonjour \{prenom\}(,?)$/m, 'Bonjour$1') : g));
  const noms = [...new Set(textes.flatMap((t) => [...t.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!)))];
  const manquantes = noms.filter((n) => absente(vars[n]));
  if (manquantes.length > 0) throw new ErreurModele('variable_manquante', manquantes);
  const invalides = noms.filter((n) => {
    const v = vars[n]!.trim();
    return (FORMATS[n] !== undefined && !FORMATS[n]!.test(v)) || (!LIBRES.has(n) && /[{}[\]\n]/.test(v));
  });
  if (invalides.length > 0) throw new ErreurModele('variable_invalide', invalides);
  // Le modèle lui-même ne garde aucun crochet ni accolade hors des variables (C12), sauf le marqueur « [à personnaliser : …] » de forme exacte
  // (core/a-personnaliser.ts) : rendu tel quel, il ne bloque ni l'ombre ni la simulation ; l'envoi réel le refuse (refuserAPersonnaliser).
  if (textes.some((t) => /[{}[\]]/.test(t.replace(/\{[a-z_]+\}/g, '').replace(MARQUEUR_PERSONNALISER, '')))) throw new ErreurModele('modele_illisible', ['residu']);
  return textes.map((t) => t.replace(/\{([a-z_]+)\}/g, (_m, n: string) => vars[n]!.trim()));
}

// Garde de l'envoi réel (Simon, 2026-11-23) : un texte rendu qui porte encore un marqueur « à personnaliser » (ou toute forme voisine, porteUnMarqueur)
// n'est jamais envoyé à une cliente. Appelée par jobs/actions.ts à la planification et juste avant l'appel ; jamais par l'ombre ni l'aperçu.
export function refuserAPersonnaliser(r: Pick<Rendu, 'corps' | 'objet'>): void {
  if (porteUnMarqueur(`${r.corps}\n${r.objet ?? ''}`)) throw new ErreurModele('a_personnaliser');
}

function borner(r: Rendu): Rendu {
  const longs = [...(r.objet !== null && r.objet.length > 200 ? ['objet'] : []), ...(r.corps.length > 10_000 ? ['corps'] : [])];
  if (longs.length > 0) throw new ErreurModele('texte_trop_long', longs);
  return r;
}

// --- Messages clients ---

export interface VariablesMessage {
  prenom?: string | null; // sortie.prenom du routeur (R13 d), jamais le prénom Shopify brut
  numero_commande?: string | null; // '#15400'
  variante?: string | null; // T3 : 'sans_numero'
  transporteur?: string | null; // CarrierCode (T7)
  colis?: number; // nombre de colis de la commande (T7)
  lien_suivi?: string | null; // T11, T12 (obligatoire), T1, T2 (paragraphe ajouté si présent) : TrackingUrl de Futurlog validée par core/route/lien-suivi.ts, insérée telle quelle
  // T150 (SUIVI-COLIS-1202) : date de livraison PASSÉE lue chez le transporteur, JJ/MM/AAAA (core/suivi-transporteur.ts dateLivraisonCitable : jamais une
  // date à venir, jamais estimatedDeliveryAt, que Shopify n'est même pas prié de rendre). Absente : le texte d'avant, sans date.
  livre_le?: string | null;
  // T184 à T187 (SUIVI-SANS-LIEN-1202) : nom du transporteur (NOM_TRANSPORTEUR, d'après le code commun à tous les colis) et n° de suivi du colis unique, donnés par
  // Futurlog. Absents : la phrase correspondante du fichier n'existe pas (jamais « le transporteur est  »). Jamais tirés du message ni de l'IA.
  nom_transporteur?: string | null;
  numero_colis?: string | null;
  // T38 (COLIS-BLOQUE-RUPTURE-1202) : titre Shopify du produit en rupture, lu par le code (core/stock-produit.ts), jamais tiré du message ni fourni par l'IA.
  // Absent : variable_manquante, aucun texte.
  nom_produit?: string | null;
}

// SUIVI-SANS-LIEN-1202 : nom du transporteur d'après le code Futurlog commun à tous les colis (docs/capacites-sav.md : `GetCarriers`). Table fermée limitée aux préfixes de
// CARRIER_CONNU (core/route.ts) ; un code hors table, absent ou commun à aucun colis (null) : aucun nom, jamais une devinette ni l'hôte d'une adresse.
const NOM_TRANSPORTEUR: readonly (readonly [RegExp, string])[] = [
  [/^MRE/, 'Mondial Relay'], [/^CPR/, 'Colis Privé'], [/^UPS/, 'UPS'], [/^CHR/, 'Chronopost'], [/^COL/, 'Colissimo'],
  [/^(?:GLS_|GLD_)/, 'GLS'], [/^DHL/, 'DHL'], [/^(?:DPD_|DPC_)/, 'DPD'],
];
export function nomDuTransporteur(code: string | null | undefined): string | null {
  if (code === null || code === undefined) return null;
  return NOM_TRANSPORTEUR.find(([re]) => re.test(code))?.[1] ?? null;
}
// N° de suivi donné par Futurlog pour une commande à UN seul colis (plusieurs : aucun, les n° diffèrent), au format borné de FORMATS.numero_colis ; sinon null.
export function numeroDeColis(colis: readonly { numeroSuivi: string | null }[] | undefined): string | null {
  if (colis === undefined || colis.length !== 1) return null;
  const n = colis[0]!.numeroSuivi?.trim() ?? '';
  return FORMATS.numero_colis!.test(n) ? n : null;
}
// Codes des réponses sans lien ou sans mouvement (SUIVI-SANS-LIEN-1202) : phrases transporteur et n° de suivi optionnelles, lues dans le fichier du modèle.
const CODES_SUIVI_SANS_LIEN: readonly string[] = ['T184', 'T185', 'T186', 'T187'];

export function rendreMessage(code: CodeMessage, v: VariablesMessage, dossier: URL = DOSSIER_MODELES): Rendu {
  return rendreMessageDe(code, lireMd(fichierMessage(code), dossier), v, dossier);
}

// Rendu d'un contenu fourni (fichier lu ou version en base) : fonction pure, hors du choix de la pièce jointe (chemin dans `dossier`).
export function rendreMessageDe(code: CodeMessage, md: string, v: VariablesMessage, dossier: URL = DOSSIER_MODELES): Rendu {
  return rendreMessageInterne(code, md, v, dossier, false);
}
// `apercu` : jamais exporté ; vrai seulement depuis rendreExemple (aperçu et validation avant enregistrement), jamais sur un chemin d'envoi.
function rendreMessageInterne(code: CodeMessage, md: string, v: VariablesMessage, dossier: URL, apercu: boolean): Rendu {
  const fichier = fichierMessage(code);
  let gabarit = blocUnique(md, fichier);
  const vars: Variables = { prenom: v.prenom, numero_commande: v.numero_commande, lien_portail: LIEN_PORTAIL, lien_suivi: v.lien_suivi };
  if (code === 'T38') vars.nom_produit = v.nom_produit; // COLIS-BLOQUE-RUPTURE-1202
  if (code === 'T66') {
    // {interlocuteurs} : type du ticket ouvert, porté par la variante du routeur (F1, F2 ou F3), liste fermée du gabarit. Toute autre variante lève
    // à l'envoi ; l'aperçu sans variante montre celle de F1.
    const t = v.variante ?? (apercu ? 'F1' : null);
    if (t === null || !Object.hasOwn(INTERLOCUTEURS_T66, t)) throw new ErreurModele('variable_invalide', ['interlocuteurs']);
    vars.interlocuteurs = INTERLOCUTEURS_T66[t];
  }
  if (code === 'T3' && v.variante === 'sans_numero') {
    // « Variante sans n° de commande » : la ligne qui porte le n° est remplacée par la phrase donnée dans le fichier.
    const phrase = /^Identique, sauf la deuxième phrase : `([^`]+)`/m.exec(md)?.[1];
    const lignes = gabarit.split('\n');
    const i = lignes.findIndex((l) => l.includes('{numero_commande}'));
    if (phrase === undefined || i < 0 || lignes.filter((l) => l.includes('{numero_commande}')).length !== 1)
      throw new ErreurModele('modele_illisible', [fichier]);
    lignes[i] = phrase;
    gabarit = lignes.join('\n');
    vars.numero_commande = null;
  }
  if ((code === 'T1' || code === 'T2') && !absente(v.lien_suivi)) {
    // Lien de suivi (réunion Brow.X du 2026-11-30 : « se servir du lien tracking pour répondre avec précision ») : le paragraphe ajouté n'existe que si
    // un lien conforme est donné (core/route/lien-suivi.ts, validé par l'appelant, puis par FORMATS.lien_suivi au remplissage) ; sans lien, le texte est
    // celui d'avant, jamais un lien vide. La phrase vient du fichier du modèle (ligne « Avec un lien de suivi conforme… »), pas du code.
    const ajout = /^Avec un lien de suivi conforme, paragraphe ajouté après celui qui commence par `([^`]+)` : `([^`]+)`$/m.exec(md);
    if (ajout !== null) {
      const lignes = gabarit.split('\n');
      const i = lignes.findIndex((l) => l.startsWith(ajout[1]!));
      if (i < 0 || lignes.filter((l) => l.startsWith(ajout[1]!)).length !== 1) throw new ErreurModele('modele_illisible', [fichier]);
      lignes.splice(i + 1, 0, '', ajout[2]!);
      gabarit = lignes.join('\n');
    }
  }
  if ((code === 'T187') && !absente(v.lien_suivi)) {
    // T187 : le paragraphe du lien n'existe que si un lien conforme est donné (même mécanisme que T1 et T2) ; sans lui, aucun lien, aucun paragraphe.
    const ajout = /^Avec un lien de suivi conforme, paragraphe ajouté après celui qui commence par `([^`]+)` : `([^`]+)`$/m.exec(md);
    if (ajout !== null) gabarit = insererApres(gabarit, ajout[1]!, ajout[2]!, fichier);
  }
  if (CODES_SUIVI_SANS_LIEN.includes(code) && (!absente(v.nom_transporteur) || !absente(v.numero_colis))) {
    // SUIVI-SANS-LIEN-1202 : la phrase du transporteur et du n° de suivi vient du fichier du modèle, selon ce que Futurlog donne (les deux, l'un ou l'autre).
    const nom = !absente(v.nom_transporteur);
    const num = !absente(v.numero_colis);
    const deux = /^Avec le transporteur nommé et le numéro de suivi du colis donnés par Futurlog, paragraphe ajouté après celui qui commence par `([^`]+)` : `([^`]+)`$/m.exec(md);
    const seul = nom ? /^Avec le transporteur nommé seul : même paragraphe : `([^`]+)`$/m.exec(md) : /^Avec le numéro de suivi du colis seul : même paragraphe : `([^`]+)`$/m.exec(md);
    const phrase = nom && num ? deux?.[2] : seul?.[1];
    if (deux !== null && phrase !== undefined) {
      gabarit = insererApres(gabarit, deux[1]!, phrase, fichier);
      if (nom) vars.nom_transporteur = v.nom_transporteur;
      if (num) vars.numero_colis = v.numero_colis;
    }
  }
  if (code === 'T150' && !absente(v.livre_le)) {
    // SUIVI-COLIS-1202 : avec une date de livraison lue (passée), la ligne indiquée du fichier est remplacée par la phrase datée du fichier (pas du code).
    // Sans la ligne d'instruction (version enregistrée plus ancienne) : le texte d'avant, sans date.
    const datee = /^Avec une date de livraison lue chez le transporteur, ligne qui commence par `([^`]+)` remplacée par : `([^`]+)`$/m.exec(md);
    if (datee !== null) {
      const lignes = gabarit.split('\n');
      const i = lignes.findIndex((l) => l.startsWith(datee[1]!));
      if (i < 0 || lignes.filter((l) => l.startsWith(datee[1]!)).length !== 1) throw new ErreurModele('modele_illisible', [fichier]);
      lignes[i] = datee[2]!;
      gabarit = lignes.join('\n');
      vars.livre_le = v.livre_le;
    }
  }
  const brut = objetDuModele(md);
  const [corps, objet = null] = remplir(brut === null ? [gabarit] : [gabarit, brut], vars, apercu);
  const pieces = code === 'T7' ? [attestationLivreNonRecu(v.transporteur ?? null, v.colis ?? 0, dossier)]
    : code === 'T4' ? ATTESTATIONS_T4.map((n) => piece(n, dossier)) : code === 'T183' ? ATTESTATIONS_MANQUANT.map((n) => piece(n, dossier)) : [];
  return { code, fichier, empreinteModele: empreinteModele(md), objet, corps, pieces, ...aRenseignerDe(apercu, [gabarit, brut ?? '']) };
}
// T66 : interlocuteurs selon le ticket de la réclamation (templates/client-delai-reclamation.fr.md, section Variables).
export const INTERLOCUTEURS_T66: Readonly<Record<string, string>> = {
  F1: 'notre logisticien et le transporteur', F2: 'notre logisticien', F3: 'notre logisticien et le transporteur',
};
const aRenseignerDe = (apercu: boolean, textes: string[]): { aRenseigner?: string[] } =>
  (apercu ? { aRenseigner: [...new Set(textes.flatMap(marqueursDe))] } : {});

// --- Tickets Futurlog ---

// Variables des tickets, aux noms des modèles : numero_commande ('#15400'), numero_suivi, transporteur, date_livraison,
// signature_livraison, sku, quantite, produit_et_quantite_commandes, produit_et_quantite_recus, message_client,
// date_premiere_demande, probleme_constate, attendu, numero_ticket.
export function rendreTicket(code: CodeTicket, vars: Variables, dossier: URL = DOSSIER_MODELES): Rendu {
  return rendreTicketDe(code, lireMd(FICHIERS_TICKETS[code], dossier), vars);
}

// Rendu d'un contenu fourni (fichier lu ou version en base) : fonction pure.
export function rendreTicketDe(code: CodeTicket, md: string, vars: Variables): Rendu {
  return rendreTicketInterne(code, md, vars, false);
}
function rendreTicketInterne(code: CodeTicket, md: string, vars: Variables, apercu: boolean): Rendu {
  const fichier = FICHIERS_TICKETS[code];
  const empreinte = empreinteModele(md);
  if (code === 'F1') {
    // Formulaire du centre d'aide : Subject = Sujet ; Message = Description, suivie des lignes « Numéro de commande : … » et
    // « N° de suivi : … » (futurlog-ticket-reclamation.md) ; order_number sans « # ».
    const sujet = /^\| Sujet \| `([^`]+)` \|$/m.exec(md)?.[1];
    const description = /^\| Description \| `([^`]+)` \|$/m.exec(md)?.[1];
    if (sujet === undefined || description === undefined) throw new ErreurModele('modele_illisible', [fichier]);
    const v: Variables = { order_number: vars.numero_commande?.replace(/^#/, ''), tracking_number: vars.numero_suivi };
    const noms: Record<string, string> = { order_number: 'numero_commande', tracking_number: 'numero_suivi' };
    try {
      const [objet, corps] = remplir([sujet, `${description}\n\nNuméro de commande : {order_number}\nN° de suivi : {tracking_number}`], v, apercu);
      return borner({ code, fichier, empreinteModele: empreinte, objet: objet!, corps: corps!, pieces: [] });
    } catch (e) {
      if (e instanceof ErreurModele && e.code !== 'modele_illisible') throw new ErreurModele(e.code, e.variables.map((n) => noms[n] ?? n));
      throw e;
    }
  }
  const gabarit = blocUnique(md, fichier);
  const brut = objetDuModele(md);
  if (brut === null) throw new ErreurModele('modele_illisible', [fichier]);
  const [objet, corps] = remplir([brut, gabarit], vars, apercu) as [string, string];
  // ReplySupportRequest n'a pas de champ objet : il est repris en tête du message (notes des modèles de relance).
  const relance = code === 'F4' || code === 'F5' || code === 'F8';
  return borner({ code, fichier, empreinteModele: empreinte, objet: relance ? null : objet, corps: relance ? `${objet}\n\n${corps}` : corps, pieces: [], ...aRenseignerDe(apercu, [brut, gabarit]) });
}

// --- Modèles nouveaux du catalogue H10 (T14, F6, F7, T23 à T85) ---

// Rendu d'un contenu fourni : le bloc unique, l'objet de la ligne « Objet : `…` » (« Re: <…> » ou absent : réponse dans le fil ; un ticket l'exige), les
// variables passées telles quelles (noms du catalogue, formats de FORMATS), aucune pièce jointe (aucune n'est branchée pour ces codes). Un marqueur de
// valeur à renseigner refuse le rendu (valeur_a_renseigner). Aucun job ne l'appelle aujourd'hui : aucun de ces codes n'est admissible au moteur.
export function rendreNouveauDe(code: CodeNouveau, md: string, vars: Variables): Rendu {
  return rendreNouveauInterne(code, md, vars, false);
}
function rendreNouveauInterne(code: CodeNouveau, md: string, vars: Variables, apercu: boolean): Rendu {
  const fichier = fichierDuModele(code);
  const gabarit = blocUnique(md, fichier);
  const brut = objetDuModele(md);
  if (estTicketNouveau(code) && brut === null) throw new ErreurModele('modele_illisible', [fichier]);
  // {lien_portail} : constante fournie au rendu, comme rendreMessageInterne la fournit à T3 (jamais une valeur de l'appelant ni de l'IA).
  const [corps, objet = null] = remplir(brut === null ? [gabarit] : [gabarit, brut], { ...vars, lien_portail: LIEN_PORTAIL }, apercu);
  return borner({ code, fichier, empreinteModele: empreinteModele(md), objet, corps: corps!, pieces: [], ...aRenseignerDe(apercu, [gabarit, brut ?? '']) });
}

// T200 rendu avec son attestation : la réponse type de l'équipe, mot pour mot, à la place de T4 ou d'une réponse de l'IA.
export const rendreArticleManquant = (md: string, prenom: string | null, dossier: URL = DOSSIER_MODELES): Rendu =>
  ({ ...rendreNouveauDe('T200', md, { prenom }), pieces: ATTESTATIONS_MANQUANT.map((n) => piece(n, dossier)) });

// --- Validation d'un contenu avant enregistrement (application, page /modeles) ---

// Variables permises par code : celles que le fichier de référence de templates/ emploie déjà (plus {lien_portail}, constante que
// rendreMessageDe fournit à tout message). L'aperçu et la validation ne fournissent qu'elles : une autre est refusée (variable_manquante)
// avant tout enregistrement. T6 sert quand le n° manque : {numero_commande} y est refusé ; F2 n'a pas la date de livraison de F3. Élargir
// une liste : à trancher par Simon. F1 : rendreTicketDe ne remplit que order_number et tracking_number, quelle que soit la liste.
const VARIABLES_PERMISES_ENVOYABLES: Record<CodeMessage | CodeTicket, readonly string[]> = {
  T1: ['prenom', 'lien_portail'], T2: ['lien_portail'], T3: ['prenom', 'numero_commande', 'lien_portail'],
  T4: ['prenom', 'numero_commande', 'lien_portail'], T5: ['prenom', 'numero_commande', 'lien_portail'], T6: ['lien_portail'],
  T7: ['numero_commande', 'lien_portail'], T8: ['numero_commande', 'lien_portail'], T9: ['prenom', 'lien_portail'],
  T10: ['prenom', 'numero_commande'], T11: ['prenom', 'numero_commande', 'lien_suivi'], T12: ['prenom', 'numero_commande', 'lien_suivi'],
  T13: ['prenom', 'numero_commande'], T15: ['prenom'], T16: ['prenom', 'numero_commande'], T18: ['prenom'],
  T19: ['prenom', 'numero_commande', 'lien_suivi'], T20: ['prenom'], T21: ['prenom'], T22: ['prenom'],
  T66: ['prenom', 'numero_commande', 'interlocuteurs'],
  T150: ['prenom', 'numero_commande', 'lien_suivi'],
  T160: ['prenom'], T161: ['prenom'], T162: ['prenom'], T163: ['prenom'], T164: ['prenom'], T165: ['prenom'], // NEGO-1201
  T170: ['prenom', 'numero_commande'], // FACTURE-1201
  T180: ['prenom', 'numero_commande'], T181: ['prenom', 'numero_commande'], T182: ['prenom'], // MODELES-MANQUANTS-1202
  T183: ['prenom'], // ARTICLE-MANQUANT-SANS-NUMERO-1202
  T184: ['prenom', 'numero_commande'], T185: ['prenom', 'numero_commande'], T186: ['prenom', 'numero_commande'], T187: ['prenom', 'numero_commande'], // SUIVI-SANS-LIEN-1202 (T187 : le paragraphe du lien vient du fichier, comme T1 et T2)
  T24: ['prenom'], // RELANCE-PIECES-REPONSE-1221
  T38: ['prenom', 'nom_produit'], // COLIS-BLOQUE-RUPTURE-1202 : nom_produit = titre Shopify du fait « stock du produit », jamais du message
  F1: ['order_number', 'tracking_number'],
  F2: ['numero_commande', 'sku', 'quantite', 'produit_et_quantite_commandes', 'produit_et_quantite_recus', 'message_client'],
  F3: ['numero_commande', 'numero_suivi', 'transporteur', 'date_livraison', 'signature_livraison'],
  F4: ['numero_commande', 'sku', 'date_premiere_demande', 'probleme_constate', 'attendu'],
  F5: ['numero_commande', 'numero_ticket'],
  F8: ['numero_commande', 'numero_suivi', 'numero_ticket'],
};
// Codes nouveaux (H10) : les variables de leur texte, telles que le catalogue les nomme (core/catalogue-modeles.ts).
export const VARIABLES_PERMISES: Record<CodeModele, readonly string[]> = {
  ...VARIABLES_PERMISES_ENVOYABLES,
  ...(Object.fromEntries(CODES_NOUVEAUX.map((c) => [c, CATALOGUE_PAR_CODE.get(c)!.variables])) as Record<CodeNouveau, readonly string[]>),
};

// Variables d'exemple fictives : celles de l'aperçu et de la validation. Toutes synthétiques (aucun client réel).
export const EXEMPLE_MESSAGE: Required<VariablesMessage> = {
  prenom: 'Camille', numero_commande: '#10001', variante: null, transporteur: 'CPR_EXEMPLE', colis: 1,
  lien_suivi: 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=EXEMPLE0001', livre_le: '03/11/2026',
  nom_produit: 'Produit fictif', nom_transporteur: 'Chronopost', numero_colis: 'EXEMPLE0001',
};
export const EXEMPLE_TICKET: Variables = {
  numero_commande: '#10001', numero_suivi: 'SUIVI-EXEMPLE', transporteur: 'GLS_EXEMPLE', date_livraison: '2026-11-03',
  signature_livraison: 'sans signature', sku: 'SKU-EXEMPLE', quantite: '2', produit_et_quantite_commandes: '2 × produit A',
  produit_et_quantite_recus: '2 × produit B', message_client: 'Message fictif de la cliente.', date_premiere_demande: '2026-11-02',
  probleme_constate: 'Produit reçu différent', attendu: 'Réexpédition du bon produit', numero_ticket: '000000',
};
// Variables des codes nouveaux (H10) : valeurs fictives, aux formats de FORMATS.
export const EXEMPLE_NOUVEAU: Variables = {
  prenom: 'Camille', numero_commande: '#10001', lien_suivi: EXEMPLE_MESSAGE.lien_suivi, order_number: '10001', adresse_livraison: '1 rue de l’Exemple, 75000 Paris',
  nom_formation: 'Formation fictive', nom_produit: 'Produit fictif', objet_remboursement: 'de votre commande', montant_rembourse: '12,90 €',
  date_remboursement: '3 novembre 2026', montant_geste: '5,00 €', code_promo: 'CODE-EXEMPLE', numero_commande_renvoi: '#10002', articles_renvoyes: '1 × produit A',
  pays_livraison: 'la Suisse', articles_manquants: '1 × produit A', tarif_reexpedition: '9,90 €', montant_complement: '4,50 €', transporteur: 'le transporteur',
  commandes_concernees: 'votre commande n° #10001', retour_colis: 'dès le retour du colis à notre entrepôt', lien_bordereau: 'https://exemple.invalid/bordereau',
  interlocuteurs: 'le transporteur et notre logisticien', nom_kit: 'kit fictif', nom_lot: 'lot fictif', lien_portail: LIEN_PORTAIL,
};
export const TAILLE_MAX_MODELE = 20_000;

// Exemples affichés pour un code : ceux de ses variables permises (F1 : n° de commande et de suivi, d'où order_number et tracking_number).
export function exemplesDuCode(code: CodeModele): [string, string][] {
  if (estCodeNouveau(code)) return VARIABLES_PERMISES[code].map((n) => [n, EXEMPLE_NOUVEAU[n]!]);
  if (code === 'F1') return [['numero_commande', EXEMPLE_TICKET.numero_commande!], ['numero_suivi', EXEMPLE_TICKET.numero_suivi!]];
  const tout: Variables = estCodeTicket(code) ? EXEMPLE_TICKET
    : { prenom: EXEMPLE_MESSAGE.prenom, numero_commande: EXEMPLE_MESSAGE.numero_commande, lien_portail: LIEN_PORTAIL, lien_suivi: EXEMPLE_MESSAGE.lien_suivi, interlocuteurs: INTERLOCUTEURS_T66.F1 };
  return VARIABLES_PERMISES[code].map((n) => [n, tout[n]!]);
}

// Rendu de l'aperçu, sur les variables d'exemple du code seulement ; T3 aussi dans sa variante sans n°. Lève ErreurModele comme à l'envoi.
// `prenom` : false rend comme pour une cliente sans prénom sûr (R13 d).
// Les valeurs à renseigner y sont montrées (« à renseigner : … », Rendu.aRenseigner), jamais refusées : c'est le seul rendu qui le permet.
export function rendreExemple(code: CodeModele, md: string, variante: string | null = null, dossier: URL = DOSSIER_MODELES, prenom = true): Rendu {
  if (estCodeNouveau(code)) {
    const permises = new Set(VARIABLES_PERMISES[code]);
    return rendreNouveauInterne(code, md, { ...Object.fromEntries(Object.entries(EXEMPLE_NOUVEAU).filter(([n]) => permises.has(n))), prenom: prenom && permises.has('prenom') ? EXEMPLE_NOUVEAU.prenom : null }, true);
  }
  if (estCodeTicket(code)) {
    const permises = new Set([...VARIABLES_PERMISES[code], ...(code === 'F1' ? ['numero_commande', 'numero_suivi'] : [])]);
    return rendreTicketInterne(code, md, Object.fromEntries(Object.entries(EXEMPLE_TICKET).filter(([n]) => permises.has(n))), true);
  }
  const permises = VARIABLES_PERMISES[code];
  return rendreMessageInterne(code, md, {
    ...EXEMPLE_MESSAGE, variante, prenom: prenom ? EXEMPLE_MESSAGE.prenom : null,
    numero_commande: permises.includes('numero_commande') ? EXEMPLE_MESSAGE.numero_commande : null,
    lien_suivi: permises.includes('lien_suivi') ? EXEMPLE_MESSAGE.lien_suivi : null,
    livre_le: null, // aperçu : le texte de base de T150 (la ligne datée ne sert que pour une date lue chez le transporteur)
    nom_transporteur: null, numero_colis: null, // aperçu : le texte de base de T184 à T187 (les phrases du transporteur ne servent que si Futurlog les donne)
  }, dossier, true);
}

// Texte envoyé d'un modèle : le bloc et l'objet ; F1 (tableau du centre d'aide, sans bloc) : le .md entier. Les sections de documentation du .md (valeurs à
// renseigner, conditions) citent les marqueurs sans être envoyées : seul ce texte compte pour dire un modèle incomplet ou un marqueur inconnu.
export const texteEnvoye = (code: CodeModele, md: string): string =>
  code === 'F1' ? md : `${blocUnique(md, fichierDuModele(code))}\n${objetDuModele(md) ?? ''}`;

// Contenu du texte envoyé (bloc et objet ; revue de la tranche 3a, H11 : l'enregistrement par l'équipe vaut validation, y compris d'un sujet qui répond seul).
// Lien : https seulement (aucun autre schéma, aucune adresse « www. » sans https://). Balise HTML : refusée (l'envoi est en texte brut, elle partirait telle
// quelle). Date de livraison promise (AGENTS.md, « aucune date promise ») : une phrase qui parle de livraison ou de réception ET porte « demain »,
// « aujourd'hui », « ce soir », « garanti », « sous N h/jours » ou « avant le N ». Garde lexicale bornée : un délai estimé (« estimé de 5 à 10 jours
// ouvrés ») reste permis, une tournure non listée passe (suite DATE-PROMISE-LEXIQUE).
const LIEN_NON_HTTPS = /\b(?:http|ftp|javascript|data|file|vbscript):|(?<!https:\/\/)\bwww\./i;
const BALISE_HTML = /<\/?[a-z][^<>]*>/i;
const PHRASE_LIVRAISON = /livr|re[çc]ev|re[çc]u|arriv|achemin/i;
const DATE_PROMISE = /\b(?:demain|ce soir|garanti(?:e|s|es)?|sous \d+ ?(?:h|heures?|jours?)|avant le \d)\b|aujourd[’']hui/i;
function controlerContenu(envoye: string): void {
  if (LIEN_NON_HTTPS.test(envoye)) throw new ErreurModele('lien_non_https');
  if (BALISE_HTML.test(envoye)) throw new ErreurModele('balise_html');
  if (envoye.split(/(?<=[.!?…])\s+|\n/).some((ph) => PHRASE_LIVRAISON.test(ph) && DATE_PROMISE.test(ph))) throw new ErreurModele('date_promise');
}

// Valeur à renseigner effacée sans valeur (revue de la tranche 3a) : un marqueur du texte actif absent du nouveau texte alors qu'une ligne du nouveau texte
// est sa ligne d'origine, marqueur retiré (« Oui, nous livrons . »). Le modèle passerait pour complet et partirait avec un trou. Une ligne supprimée en entier
// ou un marqueur remplacé par une valeur ne sont pas des trous. Rend les noms des marqueurs effacés (vide : rien à refuser).
const normer = (l: string): string => l.replace(/\s+/g, ' ').trim();
const motifLigne = (t: string): string => normer(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{A_RENSEIGNER:[a-z_]+\\\}/g, '.*?');
export function valeursEffacees(code: CodeModele, avant: string, apres: string): string[] {
  const tA = texteEnvoye(code, avant);
  const tB = texteEnvoye(code, apres);
  const restants = new Set(marqueursDe(tB));
  const lignesB = tB.split('\n').map(normer);
  const out = new Set<string>();
  for (const ligne of tA.split('\n')) {
    for (const m of ligne.matchAll(MARQUEUR_VALEUR)) {
      const nom = m[1]!;
      if (restants.has(nom)) continue;
      const p = ligne.slice(0, m.index);
      const q = ligne.slice(m.index + m[0].length);
      if (normer(p) === '' && normer(q) === '') continue; // marqueur seul sur sa ligne : ligne retirée
      const trou = new RegExp(`^${motifLigne(p)}\\s*${motifLigne(q)}$`);
      if (lignesB.some((l) => trou.test(l))) out.add(nom);
    }
  }
  return [...out];
}

// Contenu refusé s'il dépasse la taille permise, si le .md entier contient une adresse e-mail ou un téléphone, ou si le parseur le refuse
// sur les variables d'exemple du code (variable hors de VARIABLES_PERMISES, bloc absent ou multiple, résidu de crochet, donnée personnelle
// en dur, texte trop long). Un message est aussi rendu sans prénom, et T3 dans ses deux variantes. Un message (pas un ticket) dont la dernière ligne
// non vide du bloc n'est pas SIGNATURE_MODELE est refusé (signature_absente, G2). Arbitrage du lot 1 : contrôle à l'enregistrement, pas au rendu ;
// refuser au rendu transformerait un détail typographique en réponses perdues, alors qu'ici toute nouvelle version est conforme. Conséquence voulue :
// un retour à une ancienne version sans ✨ (store/modeles.ts, revenirAVersion revalide) est refusé. Rend le contenu.
// Valeurs à renseigner (H10, tranche 3a) : un contenu qui porte des marqueurs {A_RENSEIGNER:nom} s'enregistre (l'équipe complète à son rythme), pourvu que
// chaque nom soit déclaré pour ce code dans le texte du catalogue (marqueursDeclares) ; un autre nom : marqueur_inconnu. Il ne part jamais tant qu'un
// marqueur reste (remplir, valeur_a_renseigner).
export function validerModele(code: CodeModele, md: string, dossier: URL = DOSSIER_MODELES): string {
  if (md.length === 0 || md.length > TAILLE_MAX_MODELE) throw new ErreurModele('texte_trop_long', ['contenu']);
  const prose = donneesPersonnelles(md.replace(MARQUEUR_VALEUR, ' ').replace(/\{[a-z_]+\}/g, ' ')).filter((n) => n !== 'numero_commande');
  if (prose.length > 0) throw new ErreurModele('donnee_personnelle', prose);
  const envoye = texteEnvoye(code, md);
  const inconnus = marqueursDe(envoye).filter((n) => !marqueursDeclares(code).includes(n));
  if (inconnus.length > 0) throw new ErreurModele('marqueur_inconnu', inconnus);
  controlerContenu(envoye);
  rendreExemple(code, md, null, dossier);
  if (!estCodeTicket(code) && !(estCodeNouveau(code) && estTicketNouveau(code))) rendreExemple(code, md, null, dossier, false);
  if (code === 'T3') {
    rendreExemple(code, md, 'sans_numero', dossier);
    rendreExemple(code, md, 'sans_numero', dossier, false);
  }
  if (!estCodeTicket(code) && !(estCodeNouveau(code) && estTicketNouveau(code)) && blocUnique(md, fichierDuModele(code)).split('\n').filter((l) => l.trim() !== '').at(-1) !== SIGNATURE_MODELE)
    throw new ErreurModele('signature_absente');
  return md;
}
