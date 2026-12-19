// Écran « Parcours » (/parcours, éditeur de flux en blocs, première version, 2026-12-15 ; « flux » est un mot interdit pour l'équipe) : chaque flux montré comme une suite de blocs « Quand », « Le service vérifie »,
// « Il répond », « Il fait ». Tout est construit depuis le code, jamais recopié à la main : la liste des modèles (core/modeles.ts CODES_MODELE), leur
// flux (core/flux.ts FLUX_DU_CODE), leur fiche du registre (core/catalogue-modeles.ts : rôle, variables, attente, feu vert), les noms d'équipe
// (lib/modeles.ts NOM_MODELE, lib/vocabulaire-equipe.ts FLUX_EQUIPE), les actions et leurs positions (core/gestes-positions.ts), les ancres de Réglages
// (app/(app)/reglages/inventaire.ts). L'écran ne crée aucune règle : il montre, et renvoie vers ce qui se règle déjà ailleurs (texte d'un modèle dans
// Réponses types, mode d'un sujet et position d'une action dans Réglages, marche d'un flux sur l'écran des flux pour l'administration).
// Limites de cette version : aucune table code → action dans le code, les actions sont montrées par écran, pas par modèle ;
// les conditions de fait du registre sont en codes techniques, elles ne sont pas montrées à l'équipe.
import { CODES_MODELE, estCodeModele } from '../../core/modeles.ts';
import { FLUX, FLUX_DU_CODE, cleMarche } from '../../core/flux.ts';
import { CLES_POSITION, DEFAUTS_POSITION } from '../../core/gestes-positions.ts';
import { ancreDeCle, entree } from '../app/(app)/reglages/inventaire.ts';
import { NOM_MODELE, estCodeEquipe, ficheDuCatalogue } from './modeles.ts';
import { libelleInformation } from './informations-textes.ts';
import { FLUX_EQUIPE } from './vocabulaire-equipe.ts';
import type { Role } from '../../store/reglages.ts';

export const PHRASE_SANS_REGLE = 'Cet écran montre comment le service traite chaque sujet. On n’y crée aucune règle nouvelle : une règle nouvelle est d’abord observée avant de servir.';

// Les quatre flux du cadrage d'abord, puis les autres sujets dans l'ordre du code, puis les réponses sans sujet réglable.
const ORDRE_CADRAGE = ['flux_1', 'flux_2', 'flux_3', 'flux_4'];
export const ORDRE_FLUX: readonly string[] = [...ORDRE_CADRAGE.filter((f) => FLUX.includes(f)), ...FLUX.filter((f) => !ORDRE_CADRAGE.includes(f))];
export const AUTRES = 'autres';
export const NOM_AUTRES = 'Autres réponses';

const ROLE_FAIT: Readonly<Record<string, string>> = {
  reponse: 'Envoie la réponse.',
  question: 'Pose une question à la cliente.',
  relance: 'Relance une seule fois.',
  accuse: 'Accuse réception de la demande.',
  ticket: 'Ouvre une réclamation chez Futurlog.',
  confirmation: 'Confirme ce qui a été fait.',
  attente: 'Prévient la cliente qu’on attend une suite.',
};
const ATTENTE: Readonly<Record<string, string>> = {
  aucune: 'Puis la demande est réglée.',
  cliente: 'Puis il attend la réponse de la cliente.',
  equipe: 'Puis il attend une personne de l’équipe.',
  evenement: 'Puis il attend un événement de la commande.',
  futurlog: 'Puis il attend la réponse de Futurlog.',
};

export interface BlocModele {
  code: string;
  nom: string;
  quand: string; // ce qui déclenche, en mots d'équipe
  verifie: string[]; // ce que le service lit avant d'écrire (variables relues)
  fait: string[]; // ce qu'il fait ensuite
  lien: string | null; // page d'édition dans Réponses types, null si la personne n'y a pas accès
}

export interface FluxEnBlocs {
  cle: string; // clé du flux (flux_1…) ou AUTRES
  nom: string;
  modeCle: string | null; // clé `mode_<flux>` du sujet, null pour les autres réponses
  reglage: string | null; // lien vers la rangée du sujet dans Réglages
  marche: string | null; // lien vers l'interrupteur marche/arrêt (administration seulement : /canvas est dans l'Espace Simon)
  marcheCle: string | null;
  modeles: BlocModele[];
}

const lienReglage = (cle: string): string | null => {
  const a = ancreDeCle(cle);
  return a === null ? null : `/reglages#r-${a}`;
};

// Flux d'un code : celui de FLUX_DU_CODE ; un code hors de la table va dans « Autres réponses » (aucun flux deviné).
export function fluxDuCode(code: string): string {
  const f = FLUX_DU_CODE[code] ?? null;
  return f !== null && FLUX.includes(f) ? f : AUTRES;
}

export function lienEdition(code: string, role: Role): string | null {
  if (!estCodeModele(code)) return null;
  return role === 'admin' || estCodeEquipe(code) ? `/modeles/${code}` : null;
}

export function blocModele(code: string, role: Role): BlocModele {
  const fiche = ficheDuCatalogue(code);
  // « Ticket » est un mot interdit pour l'équipe (lib/mots-equipe.ts) : le nom des demandes à Futurlog dit « Réclamation ».
  // Code sans nom d'équipe (F8) : un nom générique, jamais le code (mot interdit pour l'équipe).
  const nom = (NOM_MODELE[code] ?? (code.startsWith('F') ? 'Réclamation Futurlog' : 'Réponse sans nom')).replace(/^(?:Ticket|Relance) Futurlog : /, (x) => (x.startsWith('Ticket') ? 'Réclamation Futurlog : ' : 'Relance Futurlog : '));
  // Tour 2 de la flotte (lecture au téléphone) : le sujet est déjà le titre de la section, « Sujet lu : … » le répétait sur chaque carte ;
  // espaces insécables dans les guillemets, sinon « restait seul en fin de ligne à 390 px.
  const quand = `La demande correspond à «\u00a0${nom}\u00a0».`;
  const variables = fiche?.variables ?? [];
  const verifie = variables.length > 0 ? variables.map((v) => libelleInformation(v)) : [];
  const fait: string[] = [];
  if (fiche !== null) {
    fait.push(ROLE_FAIT[fiche.role] ?? 'Envoie la réponse.');
    if (fiche.feuVertEquipe) fait.push('Attend le feu vert d’une personne de l’équipe.');
    const a = ATTENTE[fiche.attenteDe];
    if (a !== undefined) fait.push(a);
  }
  return { code, nom, quand, verifie, fait, lien: lienEdition(code, role) };
}

// Tous les modèles connus du code, rangés par flux. Chaque code de CODES_MODELE apparaît exactement une fois.
export function construireFlux(role: Role): FluxEnBlocs[] {
  const par = new Map<string, BlocModele[]>();
  for (const code of CODES_MODELE) {
    const f = fluxDuCode(code);
    (par.get(f) ?? par.set(f, []).get(f)!).push(blocModele(code, role));
  }
  const sujets = ORDRE_FLUX.map((f): FluxEnBlocs => ({
    cle: f, nom: FLUX_EQUIPE[f] ?? f, modeCle: `mode_${f}`, reglage: lienReglage(`mode_${f}`),
    marche: role === 'admin' ? `/canvas#interrupteur-${f}` : null, marcheCle: cleMarche(f), modeles: par.get(f) ?? [],
  }));
  const autres: FluxEnBlocs = { cle: AUTRES, nom: NOM_AUTRES, modeCle: null, reglage: null, marche: null, marcheCle: null, modeles: par.get(AUTRES) ?? [] };
  return [...sujets.filter((s) => s.modeles.length > 0), ...(autres.modeles.length > 0 ? [autres] : [])];
}

// --- Positions lues (Réglages) ---

export type Lu = Readonly<Record<string, { effective: string | null }>> | null;

const MOTS_MODE: Readonly<Record<string, string>> = { ombre: 'Observe seulement', brouillon: 'Brouillons pour essai', envoi: 'Répond seul' };
const MOTS_POSITION: Readonly<Record<string, string>> = { coupe: 'Coupée', confirme: 'À confirmer', auto: 'Automatique' };
const MOTS_MARCHE: Readonly<Record<string, string>> = { marche: 'En marche', arret: 'Arrêté' };
const ILLISIBLE = 'Illisible';

// Position effective d'une clé : null si la base ne répond pas ou la valeur est illisible (jamais une position supposée).
export function motMode(r: Lu, cle: string): string {
  const v = r?.[cle]?.effective ?? null;
  return v === null ? ILLISIBLE : MOTS_MODE[v] ?? ILLISIBLE;
}
export function motMarche(r: Lu, cle: string): string | null {
  if (r === null || !(cle in r)) return null; // clé hors des réglages lus : rien affiché
  const v = r[cle]?.effective ?? null;
  return v === null ? ILLISIBLE : MOTS_MARCHE[v] ?? ILLISIBLE;
}

export interface ActionVue { cle: string; libelle: string; position: string; defaut: string; lien: string | null }

// Actions du service (H13) : une rangée par clé à trois positions, dans l'ordre de Réglages, avec sa position effective et son lien.
export function actionsDuService(r: Lu): ActionVue[] {
  return CLES_POSITION.map((cle) => {
    const v = r?.[cle]?.effective ?? null;
    return {
      cle,
      libelle: entree(cle)?.libelle ?? cle,
      position: v === null ? ILLISIBLE : MOTS_POSITION[v] ?? ILLISIBLE,
      defaut: MOTS_POSITION[DEFAUTS_POSITION[cle]!] ?? '',
      lien: lienReglage(cle),
    };
  });
}
