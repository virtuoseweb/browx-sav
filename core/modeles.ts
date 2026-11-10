// Rendu des modèles Brow.X (templates/) : le texte du bloc de code au caractère près, variables {x} remplacées (C12).
// Rien n'est inventé : une variable absente est une erreur variable_manquante ; seul repli, la ligne de salutation exacte
// « Bonjour {prenom}, » ou « Bonjour {prenom} » devient « Bonjour, » ou « Bonjour » (§4 bis.1, R13 d, docs/routage.md §10
// question 40, flux-retractation.md §5) ; un {prenom} ailleurs reste exigé. Pièces jointes : fichiers vierges de templates/pieces-jointes/,
// empreinte vérifiée à la lecture (C13). Aucun envoi ici : le rendu est une donnée.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MODELES } from './route/types.ts';
import type { CodeMessage } from './route/types.ts';

export const DOSSIER_MODELES = new URL('../templates/', import.meta.url);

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

export type CodeErreurModele =
  | 'variable_manquante' | 'variable_invalide' | 'modele_illisible' | 'piece_refusee' | 'piece_alteree' | 'texte_trop_long';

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
  fichier: string;
  objet: string | null; // null : réponse dans le fil (« Re: <objet d'origine> ») ou relance Futurlog sans champ objet
  corps: string;
  pieces: PieceJointe[];
}

export type Variables = Record<string, string | null | undefined>;

// --- Pièces jointes (C13) ---

// Empreintes sha256 des fichiers vierges, relevées le 2026-11-10 : un fichier remplacé ou altéré n'est jamais joint.
const EMPREINTES: Record<string, string> = {
  'attestation-non-conformite-commande.pdf': '0c7cbd89dfdf8799384e71ddf96c88c65f09c679d8f65b472c9ac0a842865332',
  'attestation-non-reception-dpd.pdf': 'fa3065b64b3459369f1b34d034ded8448b97cda5bb925abda2cea6afe0131481',
  'attestation-non-reception-generique.pdf': 'a202a554c47080918f4c24caabb79649e9c859c84f99246d86d24ec7d93df38e',
  'attestation-non-reception-gls.pdf': 'd986f1656b69dc83fd4b9005089f5580ed10743b7c8fd5a4267190d247eb9682',
};

// T4 : rattachement non confirmé par Brow.X (§10 question 8 ; l'attestation de Brow.X du 2026-11-10 est dans docs/sources/).
// Ce fichier vierge sert au mode brouillon, que l'équipe relit ; T4 reste bloqué à l'envoi (§5.1).
export const ATTESTATION_T4 = 'attestation-non-conformite-commande.pdf';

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

function lireMd(fichier: string, dossier: URL): string {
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
const FORMATS: Record<string, RegExp> = { numero_commande: /^#\d{5}$/, order_number: /^\d{5}$/ };
const LIBRES = new Set(['message_client']); // texte de la cliente cité dans un ticket : crochets et accolades permis

// Remplit ensemble l'objet et le corps : les variables manquantes ou invalides sont toutes nommées, dans l'ordre du texte.
function remplir(gabarits: string[], vars: Variables): string[] {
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
}

export function rendreMessage(code: CodeMessage, v: VariablesMessage, dossier: URL = DOSSIER_MODELES): Rendu {
  const fichier = fichierMessage(code);
  const md = lireMd(fichier, dossier);
  let gabarit = blocUnique(md, fichier);
  const vars: Variables = { prenom: v.prenom, numero_commande: v.numero_commande, lien_portail: LIEN_PORTAIL };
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
  return { code, fichier, objet, corps, pieces };
}

// --- Tickets Futurlog ---

// Variables des tickets, aux noms des modèles : numero_commande ('#15400'), numero_suivi, transporteur, date_livraison,
// signature_livraison, sku, quantite, produit_et_quantite_commandes, produit_et_quantite_recus, message_client,
// date_premiere_demande, probleme_constate, attendu, numero_ticket.
export function rendreTicket(code: CodeTicket, vars: Variables, dossier: URL = DOSSIER_MODELES): Rendu {
  const fichier = FICHIERS_TICKETS[code];
  const md = lireMd(fichier, dossier);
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
      return borner({ code, fichier, objet: objet!, corps: corps!, pieces: [] });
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
  return borner({ code, fichier, objet: relance ? null : objet, corps: relance ? `${objet}\n\n${corps}` : corps, pieces: [] });
}
