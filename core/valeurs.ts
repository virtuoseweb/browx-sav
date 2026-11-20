// Valeurs proposées (H12 a, amendement de H10 b ; conception hors dépôt `h12/valeurs.md`, registre docs/decisions-delegation.md §Valeurs proposées).
// Une valeur à renseigner du catalogue H10 (core/catalogue-modeles.ts) peut recevoir une valeur proposée par le service, marquée « proposée, à vérifier
// par l'équipe », ou une valeur écrite par l'équipe. Le marqueur {A_RENSEIGNER:nom} reste dans le texte du modèle : la valeur est substituée ici, en un
// seul point (appliquerValeurs), seulement dans le texte envoyé (bloc et objet) et seulement pour une valeur d'emplacement `texte` pour CE code.
// Module pur : aucun fichier, aucun réseau, aucune base (le composant client de /modeles et le magasin l'importent tous deux).
// Aucun chemin d'envoi ne l'appelle dans ce lot (suite VALEURS-BRANCHEMENT-RENDU) : core/valeurs.test.ts garde qu'aucun code envoyable ni aucune fiche
// admissible ne déclare de valeur du texte, et qu'aucun module d'envoi n'importe ce module.
import { MODELES_CATALOGUE } from './catalogue-modeles.ts';

// --- Bornes d'une valeur saisie (déménagées de application/lib/modeles.ts, comportement inchangé ; la lib les réexporte) ---
// Le type d'une valeur ne se lit que par son nom (préfixe lien_) : un lien est borné à LIEN_MAX signes et doit être https ; toute autre valeur à
// VALEUR_MAX signes, sans adresse ni schéma (https://, www., javascript:…).
export const VALEUR_MAX = 120;
export const LIEN_MAX = 300;
const LIEN_HTTPS = /^https:\/\/[^\s<>"{}[\]]+$/;
// Adresse internet hors d'un champ de lien : tout « schéma:// », « www. », un schéma connu même sans « // » (« https:x.fr », « tel: »), ou un domaine nu
// (« brow-x.fr/promo » : une messagerie le rend souvent cliquable). Domaine nu : étiquettes puis une extension courante, jamais un nombre (« 1.5 »).
export const ADRESSE = /[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?:https?|ftp|javascript|data|mailto|file|vbscript|tel|sms):/i;
// Domaine nu en minuscules seulement : « commande.De plus » (point sans espace avant une majuscule) n'est pas une adresse.
export const DOMAINE_NU = /\b[a-z0-9-]*[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:fr|com|net|org|eu|be|ch|lu|de|es|it|nl|uk|io|co|shop|store|info|biz|app|dev|test)\b/;
export function valeurLienRefusee(valeurs: Readonly<Record<string, string>>): string | null {
  return Object.entries(valeurs).find(([nom, v]) => nom.startsWith('lien_') && v.trim() !== '' && !LIEN_HTTPS.test(v.trim()))?.[0] ?? null;
}
export type RefusValeur = 'valeur_lien' | 'valeur_longue' | 'valeur_adresse';
export function valeurRefusee(valeurs: Readonly<Record<string, string>>): RefusValeur | null {
  const remplies = Object.entries(valeurs).map(([nom, v]) => [nom, v.replace(/\s+/g, ' ').trim()] as const).filter(([, v]) => v !== '');
  if (remplies.some(([nom, v]) => v.length > (nom.startsWith('lien_') ? LIEN_MAX : VALEUR_MAX))) return 'valeur_longue';
  if (valeurLienRefusee(valeurs) !== null) return 'valeur_lien';
  if (remplies.some(([nom, v]) => !nom.startsWith('lien_') && (ADRESSE.test(v) || DOMAINE_NU.test(v)))) return 'valeur_adresse';
  return null;
}

// --- Forme d'une valeur, fixée par nom (table fermée sur les noms du catalogue ; core/valeurs.test.ts prouve l'égalité) ---
// texte : une chaîne ; produits : des fiches de la boutique ({ handle, titre, url }) ; textes : des chaînes (intitulés, noms reconnus) ;
// fichier : une pièce jointe, sans saisie dans ce lot (suite VALEURS-PIECES-JOINTES).
export type FormeValeur = 'texte' | 'produits' | 'textes' | 'fichier';
const PRODUITS = ['produit_formation', 'produit_kit_certificat', 'gamme_video', 'produit_kit_decouverte', 'produit_lot', 'produit_pads_coquillage',
  'produit_pads_naturel', 'gamme_pads_tailles', 'produit_rehaussement_coreen', 'produit_brow_lift'];
const TEXTES = ['titres_livraison_express', 'noms_reconnus_zone_livree', 'noms_reconnus_zone_principale', 'noms_reconnus_iles'];
const FICHIERS = ['fichier_certificat', 'fichier_notification'];
const NOMS_CATALOGUE = [...new Set(MODELES_CATALOGUE.flatMap((m) => m.valeurs.map((v) => v.nom)))];
export const FORME_VALEUR: Readonly<Record<string, FormeValeur>> = Object.fromEntries(NOMS_CATALOGUE.map((n) => [n,
  PRODUITS.includes(n) ? 'produits' : TEXTES.includes(n) ? 'textes' : FICHIERS.includes(n) ? 'fichier' : 'texte'] as const));
export const estNomValeur = (cle: string): boolean => Object.hasOwn(FORME_VALEUR, cle);

// Montant écrit dans un texte (T76 : frais de livraison, décision V-T76 du registre) : même forme que MONTANT de core/modeles.ts (« 14,99 € »).
const MONTANT = /^\d{1,5},\d{2}[  ]€$/;
export const estMontant = (cle: string): boolean => cle.startsWith('tarif');

// Vérification obligatoire avant tout usage (registre, décision 2 de H12 a) : consignes chimiques (T82 temps de pose et consigne d'application, T83)
// et tout montant. Une valeur de cette liste n'est utilisable qu'après « C'est juste » ou si l'équipe l'a écrite.
export const VERIFICATION_OBLIGATOIRE: readonly string[] = ['produit_rehaussement_coreen', 'produit_brow_lift', ...NOMS_CATALOGUE.filter(estMontant)];

// Codes dont une ligne de valeur concerne la page : tous ceux du catalogue qui déclarent ce nom, quel que soit l'emplacement.
export const codesDeValeur = (cle: string): string[] => MODELES_CATALOGUE.filter((m) => m.valeurs.some((v) => v.nom === cle)).map((m) => m.code);
export const emplacementDe = (code: string, cle: string) => MODELES_CATALOGUE.find((m) => m.code === code)?.valeurs.find((v) => v.nom === cle)?.emplacement ?? null;
// Noms d'emplacement `texte` pour un code (même règle que marqueursDeclares de core/modeles.ts, recopiée sans import de fichier).
export const valeursDuTexte = (code: string): string[] =>
  (MODELES_CATALOGUE.find((m) => m.code === code)?.valeurs ?? []).filter((v) => v.emplacement === 'texte').map((v) => v.nom);

// --- Une ligne de valeur (table valeurs_proposees, store/schema-valeurs.ts) ---
export const ORIGINES_VALEUR = ['delegation', 'equipe'] as const;
export type OrigineValeur = (typeof ORIGINES_VALEUR)[number];
export const CONFIANCES_VALEUR = ['sur', 'probable'] as const;
export const MOTIFS_PEREMPTION = ['source_changee', 'source_absente'] as const;
export type MotifPeremption = (typeof MOTIFS_PEREMPTION)[number];
export const TYPES_SOURCE_VALEUR = ['shopify', 'web', 'equipe'] as const;
// Motifs du journal (journal_reglages, clé valeur_<cle>).
export const MOTIFS_JOURNAL_VALEUR = ['proposition', 'verification', 'correction', 'peremption', 'retrait'] as const;
export const cleJournalValeur = (cle: string): string => `valeur_${cle}`;

export interface ProduitValeur { handle: string; titre: string | null; url: string }
export type ValeurStockee = string | string[] | ProduitValeur[];
export interface SourceValeur { type: (typeof TYPES_SOURCE_VALEUR)[number]; url: string | null; extrait: string | null; lu_le: string | null }
export interface LigneValeur {
  cle: string;
  valeur: ValeurStockee;
  origine: OrigineValeur;
  confiance: (typeof CONFIANCES_VALEUR)[number] | null;
  sources: SourceValeur[];
  poseePar: string;
  poseeLe: Date;
  verifieePar: string | null;
  verifieeLe: Date | null;
  relueLe: Date | null;
  perimeeLe: Date | null;
  motifPeremption: MotifPeremption | null;
  version: number;
}

// --- Règle d'usage ---
// Fraîcheur d'une valeur du service : relue au plus tard il y a 7 jours (registre, décision 5 de H12 a, recommandation suivie). Relecture coupée ou en
// panne : la valeur cesse d'être utilisable, le modèle redevient « à renseigner » (jamais une valeur qui vieillit en silence).
export const FRAICHEUR_VALEUR_MS = 7 * 24 * 3600 * 1000;
// Règle distincte de la relecture (décision V12, corrigée après la revue adverse du lot V) : « C'est juste » ne vaut PAS une relecture (relue_le
// n'est posée que par la relecture, jobs/valeurs-relecture.ts) ; une valeur du service confirmée par l'équipe sert 7 jours après la confirmation, puis
// redevient « à vérifier » (aConfirmer), visible sur sa rangée avec « C'est juste », jamais en silence.
type Usage = Pick<LigneValeur, 'cle' | 'origine' | 'relueLe' | 'perimeeLe' | 'verifieePar' | 'verifieeLe'>;
const recente = (d: Date | null, maintenant: Date): boolean => d !== null && d.getTime() >= maintenant.getTime() - FRAICHEUR_VALEUR_MS;
export function valeurUtilisable(l: Usage, maintenant: Date): boolean {
  if (l.perimeeLe !== null) return false;
  if (VERIFICATION_OBLIGATOIRE.includes(l.cle) && l.origine !== 'equipe' && l.verifieePar === null) return false;
  if (l.origine === 'equipe') return true;
  return recente(l.relueLe, maintenant) || (l.verifieePar !== null && recente(l.verifieeLe, maintenant));
}
// Valeur du service à (re)confirmer par l'équipe : jamais confirmée, ou confirmée mais plus utilisable (confirmation de plus de 7 jours sans relecture
// récente). Un seul prédicat pour la page d'une réponse, le catalogue (lib/modeles.ts aCompleter) et le Journal du jour (store/journal-jour.ts).
export const aConfirmer = (l: Usage, maintenant: Date): boolean =>
  l.origine === 'delegation' && l.perimeeLe === null && (l.verifieePar === null || !valeurUtilisable(l, maintenant));

// Texte substitué d'une valeur : seule la forme `texte` se lit dans une phrase.
export const texteDeValeur = (v: ValeurStockee): string | null => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : null);

// --- Substitution (un seul point) ---
// Remplace {A_RENSEIGNER:cle} par sa valeur : seulement dans le bloc envoyé (exactement un bloc ```) et la ligne d'objet, seulement pour une clé
// d'emplacement `texte` pour ce code. Sections de documentation du .md, valeur de condition et clé d'un autre code : intactes.
const MARQUEUR = /\{A_RENSEIGNER:([a-z_]+)\}/g;
const BLOC = /^```[^\n]*\n([\s\S]*?)\n```$/gm;
export function appliquerValeurs(code: string, md: string, valeurs: ReadonlyMap<string, string>): string {
  const permis = new Set(valeursDuTexte(code));
  const remplacer = (t: string) => t.replace(MARQUEUR, (m, cle: string) => {
    const v = permis.has(cle) ? valeurs.get(cle) : undefined;
    const propre = v === undefined ? '' : v.replace(/\s+/g, ' ').trim();
    return propre === '' ? m : propre;
  });
  const blocs = [...md.matchAll(BLOC)];
  let out = md;
  if (blocs.length === 1) {
    const b = blocs[0]!;
    const debut = b.index + b[0].indexOf('\n') + 1;
    const fin = debut + b[1]!.length;
    out = `${md.slice(0, debut)}${remplacer(b[1]!)}${md.slice(fin)}`;
  }
  return out.replace(/^(Objet : `)([^`]+)(`)/m, (_m, a: string, o: string, z: string) => `${a}${remplacer(o)}${z}`);
}

// --- Contrôle d'une valeur avant écriture (refait par le magasin quelle que soit la saisie) ---
export type RefusFormeValeur = RefusValeur | 'cle_inconnue' | 'forme_invalide' | 'non_saisissable' | 'valeur_vide' | 'valeur_montant' | 'donnee_personnelle';
const HANDLE = /^[a-z0-9-]{1,255}$/;
export const URL_PRODUIT = (handle: string): string => `https://browxprofessionnel.com/products/${handle}`;
// Donnée personnelle dans une valeur : adresse e-mail, n° de commande (« # » suivi d'un chiffre ou 5 chiffres), téléphone (même motif que core/modeles.ts).
const PERSONNELLE = /[^\s@]+@[^\s@]+\.[a-z]{2,}|#\s?\d|\d{5}|(?<![\d+])(?:(?:\+|00)33[\s.-]?|0)[1-9](?:[\s.-]?\d{2}){4}(?!\d)/i;
const propre = (v: string): string => v.replace(/\s+/g, ' ').trim();
function texteRefuse(cle: string, v: string): RefusFormeValeur | null {
  if (v === '') return 'valeur_vide';
  const r = valeurRefusee({ [cle]: v });
  if (r !== null) return r;
  if (PERSONNELLE.test(v)) return 'donnee_personnelle';
  if (estMontant(cle) && !MONTANT.test(v)) return 'valeur_montant';
  if (/[{}[\]`<>]/.test(v)) return 'forme_invalide';
  return null;
}
export function controlerValeur(cle: string, brute: unknown): { valeur: ValeurStockee } | { refus: RefusFormeValeur } {
  if (!estNomValeur(cle)) return { refus: 'cle_inconnue' };
  const forme = FORME_VALEUR[cle]!;
  if (forme === 'fichier') return { refus: 'non_saisissable' };
  if (forme === 'texte') {
    if (typeof brute !== 'string') return { refus: 'forme_invalide' };
    const v = propre(brute);
    const r = texteRefuse(cle, v);
    return r === null ? { valeur: v } : { refus: r };
  }
  if (!Array.isArray(brute)) return { refus: 'forme_invalide' };
  if (forme === 'textes') {
    if (brute.length === 0) return { refus: 'valeur_vide' };
    if (brute.length > 50 || brute.some((x) => typeof x !== 'string')) return { refus: 'forme_invalide' };
    const v = (brute as string[]).map(propre);
    for (const x of v) { const r = texteRefuse(cle, x); if (r !== null) return { refus: r }; }
    return { valeur: v };
  }
  if (brute.length === 0) return { refus: 'valeur_vide' };
  if (brute.length > 20) return { refus: 'forme_invalide' };
  const out: ProduitValeur[] = [];
  for (const x of brute) {
    if (typeof x !== 'object' || x === null || Array.isArray(x)) return { refus: 'forme_invalide' };
    const { handle, titre, url } = x as Record<string, unknown>;
    if (typeof handle !== 'string' || !HANDLE.test(handle) || url !== URL_PRODUIT(handle)) return { refus: 'forme_invalide' };
    if (titre !== null && (typeof titre !== 'string' || propre(titre) === '' || propre(titre).length > 200 || /[<>{}]/.test(titre))) return { refus: 'forme_invalide' };
    out.push({ handle, titre: titre === null ? null : propre(titre as string), url });
  }
  return { valeur: out };
}

// Lien de fiche saisi par l'équipe (une ligne par produit) : la fiche de la boutique seulement ; le titre n'est pas lu (aucune lecture Shopify ici).
export function produitDeLien(ligne: string): ProduitValeur | null {
  const m = /^https:\/\/browxprofessionnel\.com\/products\/([a-z0-9-]{1,255})\/?$/.exec(ligne.trim());
  return m === null ? null : { handle: m[1]!, titre: null, url: URL_PRODUIT(m[1]!) };
}

// Sources d'une valeur : 0 à 5, url https ou nulle, extrait de 300 signes au plus ; au moins une source relisible (shopify ou web) pour le service.
export function sourcesRefusees(sources: unknown, origine: OrigineValeur): boolean {
  if (!Array.isArray(sources) || sources.length > 5) return true;
  for (const s of sources) {
    if (typeof s !== 'object' || s === null) return true;
    const { type, url, extrait, lu_le } = s as Record<string, unknown>;
    if (!(TYPES_SOURCE_VALEUR as readonly unknown[]).includes(type)) return true;
    if (url !== null && (typeof url !== 'string' || !LIEN_HTTPS.test(url) || url.length > LIEN_MAX)) return true;
    if (extrait !== null && (typeof extrait !== 'string' || extrait.length > 300)) return true;
    if (lu_le !== null && (typeof lu_le !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(lu_le))) return true;
  }
  return origine === 'delegation' && !sources.some((s) => (s as SourceValeur).type !== 'equipe' && (s as SourceValeur).url !== null && (s as SourceValeur).extrait !== null);
}

// --- Valeurs vides : ce qu'il manque au service pour répondre seul ---
// Nombre de demandes passées (corpus anonymisé h9, 89 dossiers, hors dépôt) où la valeur aurait manqué : compté hors dépôt le 2026-11-19 depuis les
// références de dossier de `h12/valeurs.json` (une référence par dossier distinct). Sert seulement à trier la liste de l'équipe ; aucun numéro gardé.
// tarif_livraison_zone : la demande de T76 (même dossier que le tarif des îles), vide depuis la revue adverse du lot V (V9).
export const DEMANDES_BLOQUEES: Readonly<Record<string, number>> = {
  noms_reconnus_zone_livree: 1, zone_livree: 1, lien_formation: 1, fichier_certificat: 1, lien_organisme_formation: 1, lien_video_protocole: 1,
  fichier_notification: 1, marque_conforme: 1, nom_notification: 1, tarifs_hors_france: 0, gammes_distribution_ouvertes: 1, nom_des_iles: 1,
  noms_reconnus_iles: 1, noms_reconnus_zone_principale: 1, zone_principale: 1, tarif_livraison_zone: 1, tarif_livraison_iles: 1, effet_courbure: 1, gamme_pads_naturel: 1,
  lien_pads_naturel: 1, produit_pads_naturel: 1, gamme_pads_tailles: 1, tailles_suivantes: 1, marque_non_distribuee: 1,
};

// Réponses retirées (registre, décision V-T85) : leur texte n'est pas vrai pour toute valeur que l'équipe pourrait saisir. Aucune saisie de valeur
// (commandes-valeurs.ts), aucun enregistrement, aperçu ni validation par l'équipe (commandes-modeles.ts, page sans éditeur) ; core/route/catalogue.test.ts
// interdit qu'elles entrent au CATALOGUE du moteur (elles n'y étaient déjà pas). La réécriture revient à Simon (T85-MARQUES-VENDUES).
export const REPONSES_RETIREES: Readonly<Record<string, string>> = {
  T85: 'la boutique vend des marques que le texte dirait « non commercialisées » (MY LAMINATION, cas 23) ; à réécrire produit par produit, avec la liste des marques vendues relue',
};

// Valeurs vides, dans l'ordre : demandes bloquées décroissantes, puis ordre du catalogue. `cles` : clés qui ont déjà une ligne (jamais vides).
// `marqueursActifs` (code → marqueurs encore présents dans son texte actif) : une valeur du texte que l'équipe a déjà écrite dans le texte de chaque
// réponse qui la déclare n'est plus vide (revue adverse du lot V) ; un code absent de la carte garde son marqueur.
export function valeursVides(cles: ReadonlySet<string>, marqueursActifs: ReadonlyMap<string, ReadonlySet<string>> = new Map()): { cle: string; codes: string[]; demandes: number; saisissable: boolean }[] {
  const ecriteDansLeTexte = (cle: string): boolean => {
    const codes = codesDeValeur(cle);
    return codes.length > 0 && codes.every((c) => emplacementDe(c, cle) === 'texte' && marqueursActifs.has(c) && !marqueursActifs.get(c)!.has(cle));
  };
  return NOMS_CATALOGUE.filter((n) => !cles.has(n) && !ecriteDansLeTexte(n)).map((cle, rang) => {
    const codes = codesDeValeur(cle);
    return { cle, codes, demandes: DEMANDES_BLOQUEES[cle] ?? 0, rang, saisissable: FORME_VALEUR[cle] !== 'fichier' && !codes.every((c) => Object.hasOwn(REPONSES_RETIREES, c)) };
  }).sort((a, b) => b.demandes - a.demandes || a.rang - b.rang).map(({ rang: _r, ...x }) => x);
}

// --- Mesure stricte : « prêt avec valeur proposée » (conception §6.1) ---
// Un modèle l'est si et seulement si sa fiche est admissible au moteur, son texte actif validé (porte H8), aucune case de son texte n'est vide, et au moins
// une case n'est couverte que par une valeur du service non vérifiée. Une valeur de condition sans prédicat ne rend jamais un modèle prêt (la fiche n'est
// pas admissible). Vaut 0 sur le vrai catalogue : aucune fiche admissible ne déclare de valeur du texte (garde de core/valeurs.test.ts).
export interface EntreePret { code: string; admissible: boolean; valide: boolean; marqueurs: readonly string[] }
export function pretsAvecValeurProposee(entrees: readonly EntreePret[], lignes: readonly LigneValeur[], maintenant: Date): string[] {
  const par = new Map(lignes.map((l) => [l.cle, l]));
  return entrees.filter((e) => {
    if (!e.admissible || !e.valide || e.marqueurs.length === 0) return false;
    const couvrantes = e.marqueurs.map((m) => par.get(m));
    if (couvrantes.some((l) => l === undefined || texteDeValeur(l.valeur) === null || !valeurUtilisable(l, maintenant))) return false;
    return couvrantes.some((l) => l!.origine === 'delegation' && l!.verifieePar === null);
  }).map((e) => e.code);
}
