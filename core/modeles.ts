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
import { FORMAT_LIEN_SUIVI } from './route/lien-suivi.ts';
import { MODELES } from './route/types.ts';
import type { CodeMessage } from './route/types.ts';

// Chemin construit pour que le bundler de l'application (Turbopack) ne le prenne pas pour un fichier à embarquer : dans l'application,
// import.meta.url est celui du bundle, donc elle passe son propre dossier (application/lib/dossier-modeles.ts).
export const DOSSIER_MODELES = new URL(['..', 'templates', ''].join('/'), import.meta.url);

// Constante confirmée par Brow.X le 2026-10-29 (docs/flux-retractation.md §5).
export const LIEN_PORTAIL = 'https://browxprofessionnel.com/pages/portail-de-retour';

export type CodeTicket = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';
export const CODES_TICKET: readonly CodeTicket[] = ['F1', 'F2', 'F3', 'F4', 'F5'];

// F1 réclamation (colis immobile), F2 erreur de préparation, F3 livré non reçu ; F4 et F5 leurs relances (ReplySupportRequest).
export const FICHIERS_TICKETS: Record<CodeTicket, string> = {
  F1: 'futurlog-ticket-reclamation.md',
  F2: 'futurlog-erreur-preparation.md',
  F3: 'futurlog-livre-non-recu.md',
  F4: 'futurlog-erreur-preparation-relance.md',
  F5: 'futurlog-livre-non-recu-relance.md',
};

export const fichierMessage = (code: CodeMessage): string => `${MODELES[code]}.fr.md`;

// Codes des modèles versionnables : tous les messages que le routeur peut émettre (clés de MODELES : T1 à T13, T15, T16, T18) et les tickets
// Futurlog F1 à F5 ; migration 0037 pour la contrainte SQL de modeles_versions. CODES_MESSAGE reste T1 à T9 : les propositions de l'IA, l'enquête et
// le dossier de réponses ne s'appuient que sur eux (contraintes SQL de propositions.choix inchangées) ; T10 à T18 ne sont jamais proposés à l'IA.
export type CodeModele = CodeMessage | CodeTicket;
export const CODES_MESSAGE: readonly CodeMessage[] = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'];
export const CODES_MESSAGE_ROUTEUR = Object.keys(MODELES) as CodeMessage[];
export const CODES_MODELE: readonly CodeModele[] = [...CODES_MESSAGE_ROUTEUR, ...CODES_TICKET];
export const estCodeModele = (c: string): c is CodeModele => (CODES_MODELE as readonly string[]).includes(c);
export const estCodeTicket = (c: string): c is CodeTicket => (CODES_TICKET as readonly string[]).includes(c);
export const fichierDuModele = (code: CodeModele): string => (estCodeTicket(code) ? FICHIERS_TICKETS[code] : fichierMessage(code));

// Source du contenu d'un modèle au moment du rendu : la version active en base (store/modeles.ts, sourceModelesReelle), sinon le fichier.
// Par défaut (tests, outils hors base) : le fichier seul.
export type SourceModeles = (code: CodeModele) => Promise<string>;
export const sourceFichiers: SourceModeles = async (code) => lireMd(fichierDuModele(code));

// Empreinte d'un contenu de modèle (sha256 du .md entier) : celle du fichier ou de la version en base, gardée avec l'envoi.
export const empreinteModele = (contenu: string): string => createHash('sha256').update(contenu, 'utf8').digest('hex');

export type CodeErreurModele =
  | 'variable_manquante' | 'variable_invalide' | 'modele_illisible' | 'piece_refusee' | 'piece_alteree' | 'texte_trop_long'
  | 'donnee_personnelle' | 'signature_absente';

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
  code: CodeMessage | CodeTicket;
  fichier: string; // nom du fichier du code, même pour une version en base
  empreinteModele: string; // empreinte du contenu rendu (fichier ou version en base)
  objet: string | null; // null : réponse dans le fil (« Re: <objet d'origine> ») ou relance Futurlog sans champ objet
  corps: string;
  pieces: PieceJointe[];
}

export type Variables = Record<string, string | null | undefined>;

// --- Pièces jointes (C13) ---

// Empreintes sha256 des fichiers vierges, relevées le 2026-11-10 (attestation de non-détention : le 2026-11-16, calculée sur la copie) : un
// fichier remplacé ou altéré n'est jamais joint.
const EMPREINTES: Record<string, string> = {
  'attestation-non-detention-produits.pdf': '372d2f0f6bb0a8541470898bc0d4c53acd4526413856b9f2ebfc0c590674d80c',
  'attestation-non-conformite-commande.pdf': '0c7cbd89dfdf8799384e71ddf96c88c65f09c679d8f65b472c9ac0a842865332',
  'attestation-non-reception-dpd.pdf': 'fa3065b64b3459369f1b34d034ded8448b97cda5bb925abda2cea6afe0131481',
  'attestation-non-reception-generique.pdf': 'a202a554c47080918f4c24caabb79649e9c859c84f99246d86d24ec7d93df38e',
  'attestation-non-reception-gls.pdf': 'd986f1656b69dc83fd4b9005089f5580ed10743b7c8fd5a4267190d247eb9682',
};

// T4 (décision G5 de Simon, 2026-11-16, tranchée au lot 1) : l'« Attestation sur l'honneur de non détention des produits » que Brow.X a envoyée le
// 2026-11-10 en réponse au point 3 (« Remplacer par le modèle en pièce jointe »), nommée par le texte de T4. Copie de
// docs/sources/brow-x/attestation-non-detention-produits-2026-11-10.pdf dont seules les valeurs d'auteur (/Author et dc:creator du XMP, nom d'une
// personne du prestataire) sont remplacées par des espaces de même longueur : contenu visible, taille et offsets inchangés. Écarts notés pour Brow.X
// (docs/flux-erreur-produit.md §8) : texte de non-réception pour une erreur de produit, en-tête d'exemple pré-rempli. Ni le formulaire GLS (.docx, que
// piece() ne sait pas joindre, et que Brow.X a remplacé) ni notre attestation de non-conformité (qui imprime « Modèle à valider par Brow.X »).
export const ATTESTATION_T4 = 'attestation-non-detention-produits.pdf';

const piece = (nom: string, dossier: URL): PieceJointe => ({ nom, chemin: new URL(`pieces-jointes/${nom}`, dossier), type: 'application/pdf' });

// Table de docs/flux-livre-non-recu.md §5. DPD (formulaire incomplet, point 16), Mondial Relay (pas d'e-mail B, point 10),
// code inconnu ou absent, plusieurs colis : refus, jamais la générique.
export function attestationLivreNonRecu(transporteur: string | null, colis: number, dossier: URL = DOSSIER_MODELES): PieceJointe {
  if (colis !== 1) throw new ErreurModele('piece_refusee', ['colis_multiples']);
  const t = transporteur ?? '';
  if (/^(?:GLS_|GLD_)/.test(t)) return piece('attestation-non-reception-gls.pdf', dossier);
  if (/^(?:DPD_|DPC_)/.test(t)) throw new ErreurModele('piece_refusee', ['attestation_dpd_incomplete']);
  if (/^MRE/.test(t)) throw new ErreurModele('piece_refusee', ['livre_non_recu_mondial_relay']);
  if (/^(?:CPR|UPS|CHR|COL|DHL)/.test(t)) return piece('attestation-non-reception-generique.pdf', dossier);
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
const FORMATS: Record<string, RegExp> = { numero_commande: /^#\d{5}$/, order_number: /^\d{5}$/, lien_suivi: FORMAT_LIEN_SUIVI };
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

// Remplit ensemble l'objet et le corps : les variables manquantes ou invalides sont toutes nommées, dans l'ordre du texte.
function remplir(gabarits: string[], vars: Variables): string[] {
  const enDur = [...new Set(gabarits.flatMap((g) => donneesPersonnelles(g.replace(/\{[a-z_]+\}/g, ' '))))];
  if (enDur.length > 0) throw new ErreurModele('donnee_personnelle', enDur);
  const textes = gabarits.map((g) => (absente(vars.prenom) ? g.replace(/^Bonjour \{prenom\}(,?)$/m, 'Bonjour$1') : g));
  const noms = [...new Set(textes.flatMap((t) => [...t.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!)))];
  const manquantes = noms.filter((n) => absente(vars[n]));
  if (manquantes.length > 0) throw new ErreurModele('variable_manquante', manquantes);
  const invalides = noms.filter((n) => {
    const v = vars[n]!.trim();
    return (FORMATS[n] !== undefined && !FORMATS[n]!.test(v)) || (!LIBRES.has(n) && /[{}[\]\n]/.test(v));
  });
  if (invalides.length > 0) throw new ErreurModele('variable_invalide', invalides);
  // Le modèle lui-même ne garde aucun crochet ni accolade hors des variables (C12).
  if (textes.some((t) => /[{}[\]]/.test(t.replace(/\{[a-z_]+\}/g, '')))) throw new ErreurModele('modele_illisible', ['residu']);
  return textes.map((t) => t.replace(/\{([a-z_]+)\}/g, (_m, n: string) => vars[n]!.trim()));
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
  lien_suivi?: string | null; // T11, T12 : TrackingUrl de Futurlog validée par core/route/lien-suivi.ts, insérée telle quelle
}

export function rendreMessage(code: CodeMessage, v: VariablesMessage, dossier: URL = DOSSIER_MODELES): Rendu {
  return rendreMessageDe(code, lireMd(fichierMessage(code), dossier), v, dossier);
}

// Rendu d'un contenu fourni (fichier lu ou version en base) : fonction pure, hors du choix de la pièce jointe (chemin dans `dossier`).
export function rendreMessageDe(code: CodeMessage, md: string, v: VariablesMessage, dossier: URL = DOSSIER_MODELES): Rendu {
  const fichier = fichierMessage(code);
  let gabarit = blocUnique(md, fichier);
  const vars: Variables = { prenom: v.prenom, numero_commande: v.numero_commande, lien_portail: LIEN_PORTAIL, lien_suivi: v.lien_suivi };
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
  const brut = objetDuModele(md);
  const [corps, objet = null] = remplir(brut === null ? [gabarit] : [gabarit, brut], vars);
  const pieces = code === 'T7' ? [attestationLivreNonRecu(v.transporteur ?? null, v.colis ?? 0, dossier)]
    : code === 'T4' ? [piece(ATTESTATION_T4, dossier)] : [];
  return { code, fichier, empreinteModele: empreinteModele(md), objet, corps, pieces };
}

// --- Tickets Futurlog ---

// Variables des tickets, aux noms des modèles : numero_commande ('#15400'), numero_suivi, transporteur, date_livraison,
// signature_livraison, sku, quantite, produit_et_quantite_commandes, produit_et_quantite_recus, message_client,
// date_premiere_demande, probleme_constate, attendu, numero_ticket.
export function rendreTicket(code: CodeTicket, vars: Variables, dossier: URL = DOSSIER_MODELES): Rendu {
  return rendreTicketDe(code, lireMd(FICHIERS_TICKETS[code], dossier), vars);
}

// Rendu d'un contenu fourni (fichier lu ou version en base) : fonction pure.
export function rendreTicketDe(code: CodeTicket, md: string, vars: Variables): Rendu {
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
      const [objet, corps] = remplir([sujet, `${description}\n\nNuméro de commande : {order_number}\nN° de suivi : {tracking_number}`], v);
      return borner({ code, fichier, empreinteModele: empreinte, objet: objet!, corps: corps!, pieces: [] });
    } catch (e) {
      if (e instanceof ErreurModele && e.code !== 'modele_illisible') throw new ErreurModele(e.code, e.variables.map((n) => noms[n] ?? n));
      throw e;
    }
  }
  const gabarit = blocUnique(md, fichier);
  const brut = objetDuModele(md);
  if (brut === null) throw new ErreurModele('modele_illisible', [fichier]);
  const [objet, corps] = remplir([brut, gabarit], vars) as [string, string];
  // ReplySupportRequest n'a pas de champ objet : il est repris en tête du message (notes des modèles de relance).
  const relance = code === 'F4' || code === 'F5';
  return borner({ code, fichier, empreinteModele: empreinte, objet: relance ? null : objet, corps: relance ? `${objet}\n\n${corps}` : corps, pieces: [] });
}

// --- Validation d'un contenu avant enregistrement (application, page /modeles) ---

// Variables permises par code : celles que le fichier de référence de templates/ emploie déjà (plus {lien_portail}, constante que
// rendreMessageDe fournit à tout message). L'aperçu et la validation ne fournissent qu'elles : une autre est refusée (variable_manquante)
// avant tout enregistrement. T6 sert quand le n° manque : {numero_commande} y est refusé ; F2 n'a pas la date de livraison de F3. Élargir
// une liste : à trancher par Simon. F1 : rendreTicketDe ne remplit que order_number et tracking_number, quelle que soit la liste.
export const VARIABLES_PERMISES: Record<CodeModele, readonly string[]> = {
  T1: ['prenom', 'lien_portail'], T2: ['lien_portail'], T3: ['prenom', 'numero_commande', 'lien_portail'],
  T4: ['prenom', 'numero_commande', 'lien_portail'], T5: ['prenom', 'numero_commande', 'lien_portail'], T6: ['lien_portail'],
  T7: ['numero_commande', 'lien_portail'], T8: ['numero_commande', 'lien_portail'], T9: ['prenom', 'lien_portail'],
  T10: ['prenom', 'numero_commande'], T11: ['prenom', 'numero_commande', 'lien_suivi'], T12: ['prenom', 'numero_commande', 'lien_suivi'],
  T13: ['prenom', 'numero_commande'], T15: ['prenom'], T16: ['prenom', 'numero_commande'], T18: ['prenom'],
  T19: ['prenom', 'numero_commande', 'lien_suivi'], T20: ['prenom'], T21: ['prenom'], T22: ['prenom'],
  F1: ['order_number', 'tracking_number'],
  F2: ['numero_commande', 'sku', 'quantite', 'produit_et_quantite_commandes', 'produit_et_quantite_recus', 'message_client'],
  F3: ['numero_commande', 'numero_suivi', 'transporteur', 'date_livraison', 'signature_livraison'],
  F4: ['numero_commande', 'sku', 'date_premiere_demande', 'probleme_constate', 'attendu'],
  F5: ['numero_commande', 'numero_ticket'],
};

// Variables d'exemple fictives : celles de l'aperçu et de la validation. Toutes synthétiques (aucun client réel).
export const EXEMPLE_MESSAGE: Required<VariablesMessage> = {
  prenom: 'Camille', numero_commande: '#10001', variante: null, transporteur: 'CPR_EXEMPLE', colis: 1,
  lien_suivi: 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=EXEMPLE0001',
};
export const EXEMPLE_TICKET: Variables = {
  numero_commande: '#10001', numero_suivi: 'SUIVI-EXEMPLE', transporteur: 'GLS_EXEMPLE', date_livraison: '2026-11-03',
  signature_livraison: 'sans signature', sku: 'SKU-EXEMPLE', quantite: '2', produit_et_quantite_commandes: '2 × produit A',
  produit_et_quantite_recus: '2 × produit B', message_client: 'Message fictif de la cliente.', date_premiere_demande: '2026-11-02',
  probleme_constate: 'Produit reçu différent', attendu: 'Réexpédition du bon produit', numero_ticket: '000000',
};
export const TAILLE_MAX_MODELE = 20_000;

// Exemples affichés pour un code : ceux de ses variables permises (F1 : n° de commande et de suivi, d'où order_number et tracking_number).
export function exemplesDuCode(code: CodeModele): [string, string][] {
  if (code === 'F1') return [['numero_commande', EXEMPLE_TICKET.numero_commande!], ['numero_suivi', EXEMPLE_TICKET.numero_suivi!]];
  const tout: Variables = estCodeTicket(code) ? EXEMPLE_TICKET
    : { prenom: EXEMPLE_MESSAGE.prenom, numero_commande: EXEMPLE_MESSAGE.numero_commande, lien_portail: LIEN_PORTAIL, lien_suivi: EXEMPLE_MESSAGE.lien_suivi };
  return VARIABLES_PERMISES[code].map((n) => [n, tout[n]!]);
}

// Rendu de l'aperçu, sur les variables d'exemple du code seulement ; T3 aussi dans sa variante sans n°. Lève ErreurModele comme à l'envoi.
// `prenom` : false rend comme pour une cliente sans prénom sûr (R13 d).
export function rendreExemple(code: CodeModele, md: string, variante: string | null = null, dossier: URL = DOSSIER_MODELES, prenom = true): Rendu {
  if (estCodeTicket(code)) {
    const permises = new Set([...VARIABLES_PERMISES[code], ...(code === 'F1' ? ['numero_commande', 'numero_suivi'] : [])]);
    return rendreTicketDe(code, md, Object.fromEntries(Object.entries(EXEMPLE_TICKET).filter(([n]) => permises.has(n))));
  }
  const permises = VARIABLES_PERMISES[code];
  return rendreMessageDe(code, md, {
    ...EXEMPLE_MESSAGE, variante, prenom: prenom ? EXEMPLE_MESSAGE.prenom : null,
    numero_commande: permises.includes('numero_commande') ? EXEMPLE_MESSAGE.numero_commande : null,
    lien_suivi: permises.includes('lien_suivi') ? EXEMPLE_MESSAGE.lien_suivi : null,
  }, dossier);
}

// Contenu refusé s'il dépasse la taille permise, si le .md entier contient une adresse e-mail ou un téléphone, ou si le parseur le refuse
// sur les variables d'exemple du code (variable hors de VARIABLES_PERMISES, bloc absent ou multiple, résidu de crochet, donnée personnelle
// en dur, texte trop long). Un message est aussi rendu sans prénom, et T3 dans ses deux variantes. Un message (pas un ticket) dont la dernière ligne
// non vide du bloc n'est pas SIGNATURE_MODELE est refusé (signature_absente, G2). Arbitrage du lot 1 : contrôle à l'enregistrement, pas au rendu ;
// refuser au rendu transformerait un détail typographique en réponses perdues, alors qu'ici toute nouvelle version est conforme. Conséquence voulue :
// un retour à une ancienne version sans ✨ (store/modeles.ts, revenirAVersion revalide) est refusé. Rend le contenu.
export function validerModele(code: CodeModele, md: string, dossier: URL = DOSSIER_MODELES): string {
  if (md.length === 0 || md.length > TAILLE_MAX_MODELE) throw new ErreurModele('texte_trop_long', ['contenu']);
  const prose = donneesPersonnelles(md.replace(/\{[a-z_]+\}/g, ' ')).filter((n) => n !== 'numero_commande');
  if (prose.length > 0) throw new ErreurModele('donnee_personnelle', prose);
  rendreExemple(code, md, null, dossier);
  if (!estCodeTicket(code)) rendreExemple(code, md, null, dossier, false);
  if (code === 'T3') {
    rendreExemple(code, md, 'sans_numero', dossier);
    rendreExemple(code, md, 'sans_numero', dossier, false);
  }
  if (!estCodeTicket(code) && blocUnique(md, fichierDuModele(code)).split('\n').filter((l) => l.trim() !== '').at(-1) !== SIGNATURE_MODELE)
    throw new ErreurModele('signature_absente');
  return md;
}
