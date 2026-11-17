// Libellés de la page /modeles (docs/application.md §2, phase 7) : erreurs du parseur de core/modeles.ts rendues lisibles, nom court de
// chaque modèle. Fonctions pures, testées par lib/modeles.spec.ts ; aucune valeur saisie n'est reprise (seulement codes et noms).
import { MODELE_EQUIPE, RECLAMATION_EQUIPE, REFUS_INCONNU, REFUS_MODELE, REFUS_TEXTE_EQUIPE, REPONSES_TYPES, VARIABLES_EQUIPE } from './vocabulaire-equipe.ts';
import { texteSurPourEquipe } from './mots-equipe.ts';
// Module sans fichier ni crypto (seul import de type en tête) : sûr pour le composant client qui importe ce module.
import { MODELES } from '../../core/route/types.ts';
import type { CodeMessage } from '../../core/route/types.ts';

const ERREURS: Record<string, string> = {
  variable_manquante: 'Variable non permise pour ce modèle (ou {prenom} hors de la ligne « Bonjour {prenom}, »)',
  variable_invalide: 'Variable de forme invalide',
  modele_illisible: 'Modèle illisible : il faut exactement un bloc de texte entre deux lignes ```, sans crochet ni accolade hors des variables',
  piece_refusee: 'Pièce jointe refusée',
  piece_alteree: 'Pièce jointe altérée',
  texte_trop_long: 'Texte trop long ou vide',
  donnee_personnelle: 'Donnée personnelle écrite en dur (un modèle sert à toutes les clientes)',
  signature_absente: 'La dernière ligne du texte doit être « L’équipe Brow.X Professionnel ✨ »',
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
};

// --- Lot U7 : vue de l'équipe (docs/ux-equipe.md §3.8 bis) ---
// L'équipe ne voit et ne corrige que le texte envoyé (le seul bloc entre ``` du .md), avec les informations remplies pour chaque cliente en
// marqueurs. Le serveur recolle ce texte dans le .md actif relu (titres, objet, variante sans n° et notes gardés), puis le parseur du moteur
// le valide comme avant. Module pur et sans import de core/ (fichiers, crypto) : l'éditeur, composant client, l'importe.

// Messages aux clientes, les seuls textes de l'équipe (les tickets Futurlog F1 à F5 restent à l'administration) : tous ceux que le routeur peut
// émettre, T1 à T13, T15, T16 et T18, dérivés de MODELES (core/route/types.ts), l'ordre de ses clés. Un code ajouté au routeur est donc ouvert
// ici sans autre ligne ; lib/modeles.spec.ts prouve l'égalité.
export const CODES_EQUIPE: readonly CodeMessage[] = Object.keys(MODELES) as CodeMessage[];
export const estCodeEquipe = (c: string): boolean => (CODES_EQUIPE as readonly string[]).includes(c);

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

// Qui a modifié un texte, dit à l'équipe sans jamais d'adresse : « vous », « Simon » (adresse d'administration), sinon « l'équipe ».
export function auteurPourEquipe(auteur: string, courante: string, auteurAdmin: boolean): string {
  const n = (a: string) => a.trim().toLowerCase();
  if (courante !== '' && n(auteur) === n(courante)) return REPONSES_TYPES.parVous;
  return auteurAdmin ? REPONSES_TYPES.parSimon : REPONSES_TYPES.parEquipe;
}

// Un sujet réglé pour répondre seul (passages planifiés et sujet en `envoi`, store/db.ts modeEffectif) : un texte modifié partirait sans relecture,
// l'enregistrement est réservé à l'administration (arbitrage de la contre-revue U7). Réglage illisible : réservé aussi, par prudence.
export function texteReserveAdmin(r: Record<string, { effective: string | null } | undefined>, flux: string | null): 'envoi' | 'illisible' | null {
  if (flux === null) return 'illisible';
  const [cron, mode] = [r.mode_cron?.effective ?? null, r[`mode_${flux}`]?.effective ?? null];
  if (cron === null || mode === null) return 'illisible';
  return cron === 'envoi' && mode === 'envoi' ? 'envoi' : null;
}

export type Segment = { texte: string } | { variable: string };
// Texte en morceaux : le texte tapé, et les variables `{nom}` du gabarit.
export function segmentsDe(texte: string): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  for (const m of texte.matchAll(/\{([a-z_]+)\}/g)) {
    if (m.index > i) out.push({ texte: texte.slice(i, m.index) });
    out.push({ variable: m[1]! });
    i = m.index + m[0].length;
  }
  if (i < texte.length) out.push({ texte: texte.slice(i) });
  return out;
}
export const texteDe = (s: readonly Segment[]): string => s.map((x) => ('variable' in x ? `{${x.variable}}` : x.texte)).join('');
// Accolade ou crochet tapé dans le texte : refusé avant l'envoi (une variable ne se tape pas, §3.8 bis).
export const signesTapes = (s: readonly Segment[]): boolean => s.some((x) => 'texte' in x && /[{}[\]]|```/.test(x.texte));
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
    if (code === 'reserve_admin') return detail === 'illisible' ? REFUS_TEXTE_EQUIPE.reserveIllisible : REFUS_TEXTE_EQUIPE.reserveAdmin;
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
