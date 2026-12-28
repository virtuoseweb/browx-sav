// Libellés de la page /modeles (docs/application.md §2, phase 7) : erreurs du parseur de core/modeles.ts rendues lisibles, nom court de
// chaque modèle. Fonctions pures, testées par lib/modeles.spec.ts ; aucune valeur saisie n'est reprise (seulement codes et noms).
import { MODELE_EQUIPE, RECLAMATION_EQUIPE, REFUS_INCONNU, REFUS_MODELE, REFUS_TEXTE_EQUIPE, REPONSES_TYPES, VALEURS_EQUIPE, VARIABLES_EQUIPE } from './vocabulaire-equipe.ts';
import { texteSurPourEquipe } from './mots-equipe.ts';
// Module sans fichier ni crypto (seul import de type en tête) : sûr pour le composant client qui importe ce module.
import { MODELES } from '../../core/route/types.ts';
import { CODES_NOUVEAUX, MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import type { ModeleCatalogue, ValeurARenseigner } from '../../core/catalogue-modeles.ts';
import type { CodeMessage } from '../../core/route/types.ts';
import { LIEN_MAX, VALEUR_MAX, aConfirmer, valeurUtilisable } from '../../core/valeurs.ts';
import { MARQUEUR_PERSONNALISER } from '../../core/a-personnaliser.ts';
import type { LigneValeur } from '../../core/valeurs.ts';

const ERREURS: Record<string, string> = {
  variable_manquante: 'Variable non permise pour ce modèle (ou {prenom} hors de la ligne « Bonjour {prenom}, »)',
  variable_invalide: 'Variable de forme invalide',
  modele_illisible: 'Modèle illisible : il faut exactement un bloc de texte entre deux lignes ```, sans crochet ni accolade hors des variables',
  piece_refusee: 'Pièce jointe refusée',
  piece_alteree: 'Pièce jointe altérée',
  texte_trop_long: 'Texte trop long ou vide',
  donnee_personnelle: 'Donnée personnelle écrite en dur (un modèle sert à toutes les clientes)',
  signature_absente: 'La dernière ligne du texte doit être « L’équipe Brow.X Professionnel ✨ »',
  valeur_a_renseigner: 'Valeur à renseigner encore présente : le modèle ne part pas tant qu’elle est là',
  marqueur_inconnu: 'Valeur à renseigner non déclarée pour ce modèle',
  valeur_effacee: 'Valeur à renseigner retirée sans valeur (la phrase aurait un trou)',
  lien_non_https: 'Lien hors https',
  balise_html: 'Balise HTML dans le texte envoyé',
  date_promise: 'Date de livraison promise',
};
const NOMS: Record<string, string> = {
  adresse_email: 'adresse e-mail', telephone: 'n° de téléphone', numero_commande: 'n° de commande', residu: 'crochet ou accolade',
  contenu: 'contenu',
};

// Détail repris de l'URL de retour : seulement la forme d'un ErreurModele.detail (code, noms de variables ou de fichier), sinon ignoré.
export const detailLisible = (d: string | undefined): string | null => (d !== undefined && /^[a-z_]{1,40}(?::[a-z0-9_.,-]{1,160})?$/.test(d) ? d : null);

// `detail` : ErreurModele.detail (« code:nom1,nom2 ») ou un code de refus de store/modeles.ts.
export function messageRefus(code: string, detail: string | null): string {
  if (code === 'code_inconnu') return 'Modèle inconnu.';
  if (code === 'auteur_invalide') return 'Adresse de session illisible.';
  if (code === 'version_inconnue') return 'Version introuvable pour ce modèle.';
  if (code === 'confirmation_requise') return 'Refusé : la case de confirmation n\u2019était pas cochée.';
  if (code === 'version_changee') return 'Refusé : ce modèle a changé depuis l\u2019ouverture de la page (autre enregistrement). Rien n\u2019a été écrit : rechargez, puis reprenez votre modification.';
  if (code !== 'modele_invalide' || detail === null) return 'Refusé.';
  const [cle, noms = ''] = detail.split(':');
  const base = ERREURS[cle!] ?? 'Modèle refusé par le parseur';
  const liste = noms.split(',').filter((n) => n !== '' && !n.endsWith('.md')).map((n) => (NOMS[n] ? NOMS[n] : `{${n}}`));
  return `${base}${liste.length > 0 ? ` : ${liste.join(', ')}` : ''}.`;
}

// Noms des réponses types (tous les messages du routeur) et des réclamations Futurlog (F1 à F5) : une seule source, lib/vocabulaire-equipe.ts
// (MODELE_EQUIPE, RECLAMATION_EQUIPE). Un code de MODELES sans nom ferait échouer lib/modeles.spec.ts.
export const NOM_MODELE: Record<string, string> = {
  ...Object.fromEntries(Object.keys(MODELES).map((c) => [c, MODELE_EQUIPE[c] ?? c])),
  F1: `Ticket Futurlog : ${RECLAMATION_EQUIPE.F1}`, F2: `Ticket Futurlog : ${RECLAMATION_EQUIPE.F2}`,
  F3: `Ticket Futurlog : ${RECLAMATION_EQUIPE.F3}`, F4: `Relance Futurlog : ${RECLAMATION_EQUIPE.F4}`, F5: `Relance Futurlog : ${RECLAMATION_EQUIPE.F5}`,
  // Catalogue H10 (tranche 3a) : le nom pour l'équipe vient du catalogue (core/catalogue-modeles.ts) ; tickets F6 et F7 préfixés comme F1 à F3.
  ...Object.fromEntries(MODELES_CATALOGUE.filter((m) => !Object.hasOwn(MODELES, m.code)).map((m) => [m.code, m.role === 'ticket' ? `Ticket Futurlog : ${m.nom}` : m.nom])),
};

// --- Lot U7 : vue de l'équipe (docs/ux-equipe.md §3.8 bis) ---
// L'équipe ne voit et ne corrige que le texte envoyé (le seul bloc entre ``` du .md), avec les informations remplies pour chaque cliente en
// marqueurs. Le serveur recolle ce texte dans le .md actif relu (titres, objet, variante sans n° et notes gardés), puis le parseur du moteur
// le valide comme avant. Module pur et sans import de core/ (fichiers, crypto) : l'éditeur, composant client, l'importe.

// Messages aux clientes, les seuls textes de l'équipe (les tickets Futurlog F1 à F7 restent à l'administration ; garde serveur dans commandes-modeles.ts) : tous ceux que le routeur peut
// émettre, T1 à T13, T15, T16 et T18, dérivés de MODELES (core/route/types.ts), l'ordre de ses clés. Un code ajouté au routeur est donc ouvert
// ici sans autre ligne ; lib/modeles.spec.ts prouve l'égalité.
export const CODES_EQUIPE: readonly CodeMessage[] = Object.keys(MODELES) as CodeMessage[];
// Catalogue H10 (tranche 3a) : les messages aux clientes du catalogue hors routeur (T14, T23 à T85), édités par l'équipe de la même façon. Les tickets F6 et
// F7, comme F1 à F5, restent à l'administration (texte au prestataire, pas à une cliente : décision à confirmer, suite H11-TICKETS).
const PAR_CODE = new Map(MODELES_CATALOGUE.map((m) => [m.code, m]));
export const CODES_CATALOGUE_EQUIPE: readonly string[] = CODES_NOUVEAUX.filter((c) => PAR_CODE.get(c)!.role !== 'ticket');
export const estCodeEquipe = (c: string): boolean => (CODES_EQUIPE as readonly string[]).includes(c) || CODES_CATALOGUE_EQUIPE.includes(c);
export const ficheDuCatalogue = (code: string): ModeleCatalogue | null => PAR_CODE.get(code) ?? null;

// --- Valeurs à renseigner (H10, tranche 3a) ---
// Marqueur {A_RENSEIGNER:nom} : même motif que core/modeles.ts (MARQUEUR_VALEUR), recopié ici pour le composant client (aucun import de core/modeles.ts).
const MARQUEUR = /\{A_RENSEIGNER:([a-z_]+)\}/g;
export const marqueursDuTexte = (texte: string): string[] => [...new Set([...texte.matchAll(MARQUEUR)].map((m) => m[1]!))];
export const descriptionValeur = (code: string, nom: string): string =>
  PAR_CODE.get(code)?.valeurs.find((v) => v.nom === nom)?.description ?? nom.replace(/_/g, ' ');
// Remplace chaque marqueur dont une valeur est saisie (espaces retirés aux bords) ; un marqueur sans valeur reste. La valeur passe ensuite par le parseur.
export function remplirMarqueurs(texte: string, valeurs: Readonly<Record<string, string>>): string {
  return texte.replace(MARQUEUR, (m, nom: string) => {
    const v = (valeurs[nom] ?? '').replace(/\s+/g, ' ').trim();
    return v === '' ? m : v;
  });
}
// Bornes d'une valeur saisie (lien https borné à LIEN_MAX, autre valeur à VALEUR_MAX, sans adresse) : déménagées dans core/valeurs.ts (lot V, H12 a),
// module pur partagé avec le magasin des valeurs proposées ; réexportées ici, comportement inchangé.
export { LIEN_MAX, VALEUR_MAX, valeurLienRefusee, valeurRefusee } from '../../core/valeurs.ts';
export type { RefusValeur } from '../../core/valeurs.ts';

// À compléter (page /modeles, compteur et filtre) : valeurs « texte » encore en marqueur dans le texte actif, les seules que l'équipe peut saisir (revue de
// la tranche 3a). Valeurs de condition et pièces jointes (sans saisie aujourd'hui : tranche 6) : listées à part, « à préciser plus tard, par Simon »,
// jamais comptées. Une valeur partielle (réglage_partiel, condition_partielle) ne bloque pas le modèle : non listée.
// Lot V (H12 a) : une case couverte par une valeur proposée UTILISABLE (core/valeurs.ts valeurUtilisable) n'est plus comptée ; `aVerifier` : clés de ce code
// dont la ligne vient du service et n'a pas reçu « C'est juste » ; `revoir` : clés dont la source a changé (valeur suspendue). Une condition avec ligne
// sort de « À préciser plus tard » : sa valeur se montre avec les autres.
export interface AComplete { texte: ValeurARenseigner[]; condition: ValeurARenseigner[]; aVerifier: string[]; revoir: string[] }
type LigneEtat = Pick<LigneValeur, 'cle' | 'origine' | 'verifieePar' | 'verifieeLe' | 'perimeeLe' | 'relueLe' | 'valeur'>;
export function aCompleter(code: string, texteActif: string, lignes: readonly LigneEtat[] = [], maintenant: Date = new Date()): AComplete {
  const f = PAR_CODE.get(code);
  if (f === undefined) return { texte: [], condition: [], aVerifier: [], revoir: [] };
  const restants = new Set(marqueursDuTexte(texteActif));
  const noms = new Set(f.valeurs.map((v) => v.nom));
  const dessus = lignes.filter((l) => noms.has(l.cle));
  const couvertes = new Set(dessus.filter((l) => typeof l.valeur === 'string' && valeurUtilisable(l, maintenant)).map((l) => l.cle));
  const avecLigne = new Set(dessus.map((l) => l.cle));
  return {
    texte: f.valeurs.filter((v) => v.emplacement === 'texte' && restants.has(v.nom) && !couvertes.has(v.nom)),
    condition: f.valeurs.filter((v) => (v.emplacement === 'condition' || v.emplacement === 'piece_jointe') && !avecLigne.has(v.nom)),
    aVerifier: dessus.filter((l) => aConfirmer(l, maintenant)).map((l) => l.cle),
    revoir: dessus.filter((l) => l.perimeeLe !== null).map((l) => l.cle),
  };
}
export const estACompleter = (a: AComplete): boolean => a.texte.length > 0;
export const estAVerifier = (a: AComplete): boolean => a.aVerifier.length > 0;
export const estARevoir = (a: AComplete): boolean => a.revoir.length > 0;
// Marque d'une ligne du catalogue, la plus urgente d'abord : à revoir, à compléter, valeur proposée.
export type MarqueCatalogue = 'a_revoir' | 'a_completer' | 'proposee' | null;
export const marqueDe = (a: AComplete): MarqueCatalogue => (estARevoir(a) ? 'a_revoir' : estACompleter(a) ? 'a_completer' : estAVerifier(a) ? 'proposee' : null);

// Même règle que blocUnique (core/modeles.ts) : exactement un bloc ; lib/modeles.spec.ts vérifie l'accord sur chaque fichier.
const BLOC = /^```[^\n]*\n([\s\S]*?)\n```$/gm;
export interface Decoupe { avant: string; corps: string; apres: string }
export function decouperBloc(md: string): Decoupe | null {
  const blocs = [...md.matchAll(BLOC)];
  if (blocs.length !== 1) return null;
  const m = blocs[0]!;
  const debut = m.index + m[0].indexOf('\n') + 1;
  const fin = debut + m[1]!.length;
  return { avant: md.slice(0, debut), corps: m[1]!, apres: md.slice(fin) };
}
// Texte de l'équipe recollé dans le .md : fins de ligne normalisées, rien d'autre ; null si le .md n'a pas un seul bloc.
export function remplacerBloc(md: string, corps: string): string | null {
  const d = decouperBloc(md);
  return d === null ? null : `${d.avant}${corps.replace(/\r\n?/g, '\n')}${d.apres}`;
}

// Texte de l'équipe recollé, avec ses gardes (contre-revue U7) : le texte ne peut pas fermer son bloc (aucune suite ``` : un corps forgé écrirait
// sinon hors du texte visible, la variante sans n° de T3 comprise), et le .md recollé garde à l'octet près ce qui entoure le texte de l'actif.
export function recollerTexte(md: string, corps: string): { contenu: string } | { refus: 'texte_cloture' | 'modele_illisible' } {
  if (corps.includes('```')) return { refus: 'texte_cloture' };
  const d = decouperBloc(md);
  const contenu = d === null ? null : remplacerBloc(md, corps);
  const e = contenu === null ? null : decouperBloc(contenu);
  if (d === null || contenu === null || e === null || e.avant !== d.avant || e.apres !== d.apres || e.corps !== corps.replace(/\r\n?/g, '\n')) {
    return { refus: 'modele_illisible' };
  }
  return { contenu };
}

// Contrôle du texte avant le parseur, pour un refus juste : T3 garde son n° de commande sur une seule ligne (la variante sans n° remplace cette
// ligne, core/modeles.ts) ; un second, ou aucun, ferait dire au parseur « mauvaise forme » sans dire quoi.
export function controleTexte(code: string, corps: string): 'texte_cloture' | 'numero_une_fois' | null {
  if (corps.includes('```')) return 'texte_cloture';
  if (code === 'T3' && corps.split('\n').filter((l) => l.includes('{numero_commande}')).length !== 1) return 'numero_une_fois';
  if (code === 'T3' && (corps.match(/\{numero_commande\}/g) ?? []).length !== 1) return 'numero_une_fois';
  return null;
}

// ENREGISTRER-TEXTE-1228 (Brow.X : « j'essaie de modifier la réponse et après je peux rien faire ») : leur texte finit par « L'équipe Service Client » ; il était refusé, comme une
// espace en trop après la signature. La signature de la maison se remet seule : une autre signature « L'équipe… » est remplacée, une absente ajoutée.
export const SIGNATURE_MAISON = 'L\u2019équipe Brow.X Professionnel \u2728'; // SIGNATURE_MODELE de core/modeles.ts, que le navigateur ne peut pas importer (test d'égalité)
export function avecSignature(corps: string): string {
  if (corps.trim() === '') return corps;
  const lignes = corps.trimEnd().split('\n');
  // Signatures connues seulement (« L'équipe vous souhaite une belle journée ! » est une phrase) ; un « PS » après la signature : elle passe à la fin.
  const signe = (l: string): boolean => /^l[’']\s?[ée]quipe(?:\s+(?:du\s+)?(?:service\s+clients?|sav|support|brow\.?\s?x(?:\s+pro(?:fessionnel)?)?))*\s*[✨.!]*$/iu.test(l.trim());
  const i = lignes.findLastIndex(signe);
  const suite = i === -1 ? [] : lignes.slice(i + 1).filter((l) => l.trim() !== '');
  if (i !== -1 && suite.length === 0) return [...lignes.slice(0, i), SIGNATURE_MAISON].join('\n');
  return `${(i === -1 ? lignes : [...lignes.slice(0, i), ...suite]).join('\n').trimEnd()}\n\n${SIGNATURE_MAISON}`;
}

// Qui a modifié un texte, dit à l'équipe sans jamais d'adresse : « vous », « Simon » (adresse d'administration), sinon « l'équipe ».
export function auteurPourEquipe(auteur: string, courante: string, auteurAdmin: boolean): string {
  const n = (a: string) => a.trim().toLowerCase();
  if (courante !== '' && n(auteur) === n(courante)) return REPONSES_TYPES.parVous;
  return auteurAdmin ? REPONSES_TYPES.parSimon : REPONSES_TYPES.parEquipe;
}

export type Segment = { texte: string } | { variable: string } | { marqueur: string };
// Texte en morceaux : le texte tapé, les variables `{nom}` du gabarit et les valeurs à renseigner `{A_RENSEIGNER:nom}` (H10).
export function segmentsDe(texte: string): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  for (const m of texte.matchAll(/\{([a-z_]+)\}|\{A_RENSEIGNER:([a-z_]+)\}/g)) {
    if (m.index > i) out.push({ texte: texte.slice(i, m.index) });
    out.push(m[1] !== undefined ? { variable: m[1] } : { marqueur: m[2]! });
    i = m.index + m[0].length;
  }
  if (i < texte.length) out.push({ texte: texte.slice(i) });
  return out;
}
export const texteDe = (s: readonly Segment[]): string =>
  s.map((x) => ('variable' in x ? `{${x.variable}}` : 'marqueur' in x ? `{A_RENSEIGNER:${x.marqueur}}` : x.texte)).join('');
// Accolade ou crochet tapé dans le texte : refusé avant l'envoi (une variable ne se tape pas, §3.8 bis).
// Seul le marqueur « [à personnaliser : …] » de forme exacte (core/a-personnaliser.ts) est permis : il se garde ou se remplace, jamais il n'est envoyé.
export const signesTapes = (s: readonly Segment[]): boolean => s.some((x) => 'texte' in x && /[{}[\]]|```/.test(x.texte.replace(MARQUEUR_PERSONNALISER, '')));
export const libelleVariable = (nom: string): string => (Object.hasOwn(VARIABLES_EQUIPE, nom) ? VARIABLES_EQUIPE[nom]! : nom.replace(/_/g, ' '));

// Objet de l'e-mail (ligne « Objet : `…` ») ; null : réponse dans la conversation de la cliente (« Re: <objet d'origine> ») ou absent.
export function objetDe(md: string): string | null {
  const o = /^Objet : `([^`]+)`/m.exec(md)?.[1] ?? null;
  return o === null || o.startsWith('Re: <') ? null : o;
}

// Refus d'un texte de l'équipe, en mots (vocabulaire-equipe.ts), jamais le code ni le détail brut. `detail` : « code:noms » du parseur.
// `permises` : variables du code (core/modeles.ts VARIABLES_PERMISES). Le texte passe par la garde des mots, repli REFUS_INCONNU.
export function refusTexteEquipe(code: string, detail: string | null, permises: readonly string[]): string {
  const t = (() => {
    if (code === 'confirmation_requise') return REFUS_TEXTE_EQUIPE.confirmation;
    if (code === 'texte_cloture') return REFUS_TEXTE_EQUIPE.cloture;
    if (code === 'numero_une_fois') return REFUS_TEXTE_EQUIPE.numeroUneFois;
    if (code === 'valeur_lien') return REFUS_TEXTE_EQUIPE.lien;
    if (code === 'valeur_longue') return REFUS_TEXTE_EQUIPE.valeurLongue(VALEUR_MAX, LIEN_MAX);
    if (code === 'valeur_adresse') return REFUS_TEXTE_EQUIPE.valeurAdresse;
    if (code === 'valeur_vide') return REFUS_TEXTE_EQUIPE.valeurVide;
    if (code === 'a_completer') return REFUS_TEXTE_EQUIPE.aCompleterValidation;
    // Revue adverse du lot V : mêmes phrases que la liste « Ce qu'il me manque » (VALEURS_EQUIPE), jamais une seconde formulation.
    if (code === 'valeur_forme') return VALEURS_EQUIPE.retour.valeur_invalide!;
    if (code === 'reponse_retiree') return VALEURS_EQUIPE.reponseRetiree;
    if (code === 'valeur_hors_case') return REFUS_TEXTE_EQUIPE.valeurHorsCase;
    if (code !== 'modele_invalide') return Object.hasOwn(REFUS_MODELE, code) ? REFUS_MODELE[code as keyof typeof REFUS_MODELE] : REFUS_INCONNU;
    const [cle = '', liste = ''] = (detail ?? '').split(':');
    const noms = liste.split(',').filter((n) => n !== '' && !n.endsWith('.md'));
    if (cle === 'texte_trop_long') return REFUS_TEXTE_EQUIPE.videOuLong;
    if (cle === 'donnee_personnelle') {
      const quoi = noms.map((n) => REFUS_TEXTE_EQUIPE.donnees[n]).filter((q): q is string => q !== undefined);
      return quoi.length === 0 ? REFUS_TEXTE_EQUIPE.forme : REFUS_TEXTE_EQUIPE.donnee(quoi.join(' et '));
    }
    if (cle === 'modele_illisible') return noms.includes('residu') ? REFUS_TEXTE_EQUIPE.signes : REFUS_TEXTE_EQUIPE.forme;
    if (cle === 'signature_absente') return REFUS_TEXTE_EQUIPE.signature;
    if (cle === 'marqueur_inconnu') return REFUS_TEXTE_EQUIPE.marqueurInconnu;
    if (cle === 'valeur_effacee') return REFUS_TEXTE_EQUIPE.valeurEffacee;
    if (cle === 'valeur_a_renseigner') return REFUS_TEXTE_EQUIPE.fragment;
    if (cle === 'lien_non_https') return REFUS_TEXTE_EQUIPE.lien;
    if (cle === 'balise_html') return REFUS_TEXTE_EQUIPE.balise;
    if (cle === 'date_promise') return REFUS_TEXTE_EQUIPE.datePromise;
    if (cle === 'variable_manquante') {
      const absentes = noms.filter((n) => !permises.includes(n));
      if (absentes.length === 0) return noms.includes('prenom') ? REFUS_TEXTE_EQUIPE.prenomHorsBonjour : REFUS_TEXTE_EQUIPE.forme;
      const connues = absentes.filter((n) => Object.hasOwn(VARIABLES_EQUIPE, n));
      return connues.length === absentes.length ? REFUS_TEXTE_EQUIPE.nonDisponible(connues.map((n) => `« ${VARIABLES_EQUIPE[n]} »`).join(', ')) : REFUS_TEXTE_EQUIPE.signes;
    }
    return REFUS_TEXTE_EQUIPE.forme;
  })();
  return texteSurPourEquipe(t, REFUS_INCONNU);
}
