// REPONSES-EXEMPLE-IA-1219 (Brow.X, 2026-12-19, 15 h 12 : le service doit prendre en compte « l'ensemble des messages types + base de connaissance »,
// chercher ceux qui sont pertinents, créer sa réponse, et « s'en servir même si pas encore validé par l'équipe »).
// Les réponses que l'équipe enregistre (« Enregistrer comme réponse type », store/reponses-equipe.ts) servent d'EXEMPLES de ton et de structure à la
// seule réponse préparée (core/reponse-prete.ts), posée dans le champ « Répondre » et envoyée au clic d'une personne. Rien d'autre ne les lit.
// Module pur : choix des exemples proches du dernier message de la cliente (même recherche lexicale que core/modeles-proches.ts, sans second mécanisme)
// et masquage. Un exemple n'est jamais « nettoyé » : s'il porte la moindre donnée personnelle lisible (le filet de core/anonymize.ts le change, ou
// donneesPersonnelles la voit), il est écarté en entier et compté.
import { anonymize } from './anonymize.ts';
import { donneesPersonnelles } from './modeles.ts';
import { indexerModeles, modelesProches } from './modeles-proches.ts';
import type { IndexModeles } from './modeles-proches.ts';

export const EXEMPLES_EQUIPE_MAX = 3;
export const EXEMPLE_EQUIPE_CARACTERES_MAX = 500; // par exemple : 3 x 500 = 1 500 caractères au plus remis au rédacteur
export const MESSAGE_RECHERCHE_MAX = 2000;
const EST_EQUIPE = /^E\d+$/; // code d'une réponse de l'équipe dans l'index (E<id>) ; ceux de Brow.X sont T…, F…

export interface ReponseEquipeLue { id: number; titre: string; texte: string }
export interface ReponseTypeBrowX { code: string; nom: string; texte: string }
export interface IndexExemples { index: IndexModeles; lues: number; ecartees: number }

const espaces = (t: string): string => t.replace(/\s+/g, ' ').trim();
// Valeurs permises d'un texte à variables : « {prenom} » n'est pas une donnée personnelle (le texte enregistré est déjà anonymisé).
const sansVariables = (t: string): string => t.replace(/\{[a-z_]+\}/g, ' ');

// Mots à majuscule des textes de confiance (réponses types de Brow.X, base validée, titres de produits ; `motsPermis` de core/reponse-prete.ts) : « TVA »,
// « Teinture Sourcils » ne sont pas des noms de personne et le filet les masquerait à tort. Ils sont ramenés en minuscules avant le contrôle, sauf les
// mots de formule d'appel (« Bonjour Camille », « Merci Léa », « Madame Dupont » restent vus).
const FORMULES = new Set(['Bonjour', 'Bonsoir', 'Salut', 'Merci', 'Madame', 'Monsieur', 'Mesdames', 'Messieurs', 'Cher', 'Chère', 'Chers', 'Chères', 'Cordialement']);
const MOT_CAPITALE = /\p{Lu}[\p{L}'’-]+/gu;
const baisser = (t: string, permis: ReadonlySet<string>): string =>
  permis.size === 0 ? t : t.replace(MOT_CAPITALE, (m) => (permis.has(m) && !FORMULES.has(m) ? m.toLowerCase() : m));

// Une donnée personnelle encore lisible : le texte change sous le filet d'anonymisation (e-mail, téléphone, n° de commande, adresse, nom après une
// formule d'appel…) ou le détecteur de données personnelles du service la voit. Faux positifs assumés : l'exemple manque, rien ne fuit.
export function porteUneDonneePersonnelle(texte: string, permis: ReadonlySet<string> = new Set()): boolean {
  const t = baisser(sansVariables(texte), permis);
  return espaces(anonymize(t)) !== espaces(t) || donneesPersonnelles(t).length > 0;
}

const fenced = (titre: string, texte: string): string => `# ${titre.replace(/\s+/g, ' ').trim()}\n\n\`\`\`\n${texte}\n\`\`\`\n`;

// Index des réponses de l'équipe ET des réponses types de Brow.X : les secondes calibrent les poids des mots (une centaine de textes, comme pour
// les modèles proches) ; seules les premières sont rendues. Les réponses de l'équipe qui portent une donnée personnelle sont écartées avant l'index.
export function indexerExemples(equipe: readonly ReponseEquipeLue[], types: readonly ReponseTypeBrowX[], permis: ReadonlySet<string> = new Set()): IndexExemples {
  const sures = equipe.filter((r) => !porteUneDonneePersonnelle(r.titre, permis) && !porteUneDonneePersonnelle(r.texte, permis));
  const sources = [
    ...types.map((t) => ({ code: t.code, md: fenced(t.nom, t.texte) })),
    ...sures.map((r) => ({ code: `E${r.id}`, md: fenced(r.titre, r.texte) })),
  ];
  const index = indexerModeles(sources);
  return { index, lues: index.modeles.filter((m) => EST_EQUIPE.test(m.code)).length, ecartees: equipe.length - sures.length };
}

// Au plus EXEMPLES_EQUIPE_MAX textes (corps lisible : sans salutation ni signature, variables et liens remplacés par « (valeur) » et « (lien) »), du
// plus proche au moins proche, les plus proches d'abord, chacun borné. Rien d'assez proche : liste vide.
export function exemplesProches(ix: IndexExemples, message: string): string[] {
  const proches = modelesProches(ix.index, message.slice(0, MESSAGE_RECHERCHE_MAX), ix.index.modeles.length)
    .filter((p) => EST_EQUIPE.test(p.code)).slice(0, EXEMPLES_EQUIPE_MAX);
  return proches.map((p) => p.texte.slice(0, EXEMPLE_EQUIPE_CARACTERES_MAX));
}
