// Base de connaissance (H12 c et d, conception `connaissance.md` §3) : listes fermées, contrôles d'entrée et calculs purs, sans base ni réseau.
// Un seul endroit pour les contrôles refaits côté serveur à chaque écriture d'une information (fiche Shopify, recherche web, équipe) et pour la
// liste `SENSIBLE_BASE`. Rien d'ici n'importe l'application : `controler` (application/lib/reponses-equipe.ts) reste à l'application, ses refus
// `lien`, `mots` et `promesse` écarteraient les fiches qui citent une durée, un volume ou un lien de fiche.
// `sensible` (information jamais utilisée pour une réponse générée) se calcule ici, par le lexique de santé du routeur seul, quelle que soit la saisie.
import { createHash } from 'node:crypto';
import { plier } from './anonymize.ts';
import { scan } from './leak-check.ts';
import { donneesPersonnelles } from './modeles.ts';
import { lire } from './route/lexiques.ts';

export const ETATS_INFORMATION = ['proposee', 'verifiee', 'ecartee'] as const;
export type EtatInformation = (typeof ETATS_INFORMATION)[number];
export const ORIGINES_INFORMATION = ['fiche_shopify', 'recherche_web', 'equipe'] as const;
export type OrigineInformation = (typeof ORIGINES_INFORMATION)[number];
export const MOTIFS_VERSION = ['creation', 'modification', 'verification', 'ecart', 'retablissement', 'fiche_relue', 'retour_version', 'etiquette'] as const;
export type MotifVersion = (typeof MOTIFS_VERSION)[number];
// Étiquette d'une information choisie par l'équipe (ETIQ-FICHE-1218, décision du 2026-12-15 à 12 h 33 : « c'est à l'équipe de statuer elle-même […] donc
// pas de blocage comme santé ») : `service` (le service peut s'en servir, même si le lexique de santé la marque `sensible`), `equipe` (jamais lue par le
// service). Absente (null) : la lecture automatique, `sensible` décide. Jamais recalculée par une écriture du service (relecture Shopify, semis).
export const ETIQUETTES_INFORMATION = ['service', 'equipe'] as const;
export type EtiquetteInformation = (typeof ETIQUETTES_INFORMATION)[number];
export const etiquetteEffective = (e: { etiquette: EtiquetteInformation | null; sensible: boolean }): EtiquetteInformation =>
  e.etiquette ?? (e.sensible ? 'equipe' : 'service');
export const TYPES_SOURCE = ['shopify', 'web', 'equipe'] as const;
export type TypeSource = (typeof TYPES_SOURCE)[number];

export const ETATS_QUESTION = ['a_chercher', 'en_cours', 'trouvee', 'sans_resultat', 'ecartee'] as const;
export type EtatQuestion = (typeof ETATS_QUESTION)[number];
export const ORIGINES_QUESTION = ['ombre', 'passage', 'application', 'equipe'] as const;
export type OrigineQuestion = (typeof ORIGINES_QUESTION)[number];

export const CHEMINS_REPONSE = ['ombre', 'passage', 'application'] as const;
export type CheminReponse = (typeof CHEMINS_REPONSE)[number];
// Jeu de candidates utilisé (§5.4) : `confirme` = vérifiées et fiches Shopify À vérifier jamais modifiées ; `auto` = vérifiées seules (K8, non construit).
export const JEUX_REPONSE = ['confirme', 'auto'] as const;
export type JeuReponse = (typeof JEUX_REPONSE)[number];
export const ISSUES_REPONSE_BASE = [
  'ok', 'sans_candidate', 'non_couverte', 'hors_base', 'citation', 'ancrage', 'sante', 'temps_de_pose', 'date_livraison', 'filtre', 'refus',
  'hors_schema', 'api', 'delai', 'plafond',
] as const;
export type IssueReponseBase = (typeof ISSUES_REPONSE_BASE)[number];
// Entre dans la version de l'ombre : changer le prompt, une garde ou la sélection relance la mesure.
// reponse-base-2 (KB-CANDIDATES-1126) : fiches générales toutes candidates en bloc stable, réponse partielle à un message à plusieurs questions.
// reponse-base-3 (SANTE-1201) : chemin santé, fiches santé validées à texte fixe, et fiches santé hors du chemin ordinaire.
// reponse-base-4 (BASE-COUVERTURE-1201) : en ombre, prompt de couverture assoupli (acte demandé en plus, confiance, marqueur), texte à marqueur
// refusé ; sortie de l'API lue plus largement (confiance, citations, question reformulée) ; branche de refus gardée dans `regles`.
// reponse-base-5 (KB-PERTINENCE-1202, décision 43) : fiches générales classées par pertinence (GENERALES_CLASSEES_MAX), plus envoyées toutes ;
// recherche en configuration `french` (racines : pluriels).
export const VERSION_REPONSE_BASE = 'reponse-base-5';
// Candidates montrées à l'IA (KB-PERTINENCE-1202) : CANDIDATES_MAX classées (produits nommés, recherche plein texte), plus GENERALES_CLASSEES_MAX fiches
// générales (origine `equipe`, sans produit) classées par pertinence. GENERALES_MAX n'est plus une sélection : c'est le plafond des fiches générales lues
// entières (voie C, correcteur du rejeu) et, avec CANDIDATES_MAX, la borne de la colonne reponses_base.entrees (ENTREES_MAX, migration 0074).
export const CANDIDATES_MAX = 8;
export const GENERALES_CLASSEES_MAX = 15;
export const GENERALES_MAX = 120;
export const ENTREES_MAX = CANDIDATES_MAX + GENERALES_MAX;

export const QUESTION_MAX = 300;
export const REPONSE_MAX = 2000;
export const SUJET_MAX = 120;
export const TITRE_PRODUIT_MAX = 300;
export const TITRE_SOURCE_MAX = 200;
export const SOURCES_MAX = 5;
export const QUESTION_FILE_MAX = 200;
export const GABARIT_BASE_MAX = 1200;
export const AUTEUR_MAX = 200;
export const AUTEUR_SERVICE = 'service';

export interface Source { type: TypeSource; url: string | null; titre: string; lu_le: string }

// Liste fermée (conception §3.4, décision 10 : à faire relire par l'équipe). Elle ne marque PAS les informations (presque toutes les descriptions
// listent leurs ingrédients) : elle joue sur le message de la cliente et sur chaque phrase générée. « composition » n'y figure pas (question
// ordinaire de la composition d'un kit). Mots entiers pliés ; `*` = suffixe libre.
export const SENSIBLE_BASE: readonly string[] = [
  'grossesse*', 'enceinte*', 'allait*', 'ingredient*', 'substance*', 'formol', 'formaldehyde*', 'cysteamine*', 'thioglycolate*', 'peau sensible',
  'peaux sensibles', 'chimio*', 'lentille*', 'mineure*', 'mineur', 'test cutane*', 'tests cutanes',
  // Revue adverse du lot K : affirmations de santé qu'une phrase générée ne doit jamais porter, et questions qui relèvent de l'équipe.
  'hypoallerg*', 'dermatolog*', 'sans danger', 'sans risque*', 'sans test*', 'test prealable', 'tests prealables', 'toutes les peaux',
  'tous types de peau*', 'tout type de peau*', 'peau reactive', 'peaux reactives', 'non irritant*', 'non toxique*',
];
// Âge chiffré (« ma fille de 15 ans ») : la question va à l'équipe.
const AGE_RE = /(?<![\p{N}])\d{1,2}\s*ans(?![\p{L}])|(?<![\p{L}])(?:douze|treize|quatorze|quinze|seize|dix-sept|dix-huit)\s+ans(?![\p{L}])/u;
const SENSIBLE_RE = SENSIBLE_BASE.map((m) => new RegExp(`(?<![\\p{L}\\p{N}])${m.replace(/\*$/, '').replace(/ /g, '\\s+')}${m.endsWith('*') ? '\\p{L}*' : ''}(?![\\p{L}\\p{N}])`, 'u'));

// Vrai si le texte cite un mot de SENSIBLE_BASE (grossesse, ingrédient, substance…), sur le texte plié.
export const sensibleBase = (texte: string): boolean => {
  const p = plier(texte.normalize('NFKC'));
  return SENSIBLE_RE.some((r) => r.test(p)) || AGE_RE.test(p);
};

// Mots sensibles lus dans un texte (indices dans SENSIBLE_BASE, -1 pour l'âge chiffré) : une phrase tirée d'une information confiée au service par
// l'équipe (ETIQ-FICHE-1218) ne peut citer que des mots sensibles que cette information porte déjà.
export const sensiblesLus = (texte: string): Set<number> => {
  const p = plier(texte.normalize('NFKC'));
  const lus = new Set<number>(SENSIBLE_RE.flatMap((r, i) => (r.test(p) ? [i] : [])));
  if (AGE_RE.test(p)) lus.add(-1);
  return lus;
};

// Famille santé du lexique du routeur (irritation, réaction, allergie…), lue aussi sur le texte aux apostrophes séparées : le lexique ne lit pas
// « d'irritation » (jeton collé à l'article), ce qui laisserait passer « en cas d'irritation ». Plus prudent que le routeur, jamais moins.
export const santeLue = (texte: string): boolean => lire(texte).familles.sante || lire(texte.replace(/['’ʼ]/g, ' ')).familles.sante;

// `sensible` d'une information : famille santé seule, recalculée à chaque écriture.
export const informationSensible = (question: string, reponse: string): boolean => santeLue(`${question}\n${reponse}`);

const longueur = (t: string): number => [...t].length;
const net = (t: string): string => t.normalize('NFC').replace(/\r\n?/g, '\n').trim();
const AUTEUR_RE = /^(?:service|[^\s@<>",;]+@[^\s@<>",;]+)$/;

// « Bonjour Prénom » écrit en dur (même expression que `controler`, application/lib/reponses-equipe.ts ; égalité vérifiée par un test).
export const PRENOM_EN_DUR = /^\s*(?:[Bb]onjour|[Bb]onsoir|[Ss]alut|[Cc]h[eè]re?)[ \t]+(?!Madame\b|Monsieur\b|Mesdames\b|Messieurs\b|\{)\p{Lu}[\p{L}'’-]+/u;

export type RefusInformation =
  | 'question_longueur' | 'reponse_longueur' | 'sujet_longueur' | 'donnee_personnelle' | 'fuite' | 'source_url' | 'sources' | 'accolades'
  | 'prenom' | 'auteur';

export const urlHttps = (u: string): boolean => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && x.hostname.includes('.') && x.username === '' && x.password === '';
  } catch {
    return false;
  }
};

// Sources : 0 à 5, titre 1 à 200, lien https ou absent. Une source sans lien n'est permise que pour une saisie de l'équipe ou une fiche non publiée.
export function sourcesValides(sources: readonly Source[], origine: OrigineInformation): boolean {
  if (!Array.isArray(sources) || sources.length > SOURCES_MAX) return false;
  return sources.every((s) => (TYPES_SOURCE as readonly string[]).includes(s.type) && typeof s.titre === 'string' && longueur(s.titre.trim()) >= 1
    && longueur(s.titre) <= TITRE_SOURCE_MAX && (s.url === null ? origine !== 'recherche_web' : urlHttps(s.url)) && !Number.isNaN(Date.parse(s.lu_le)));
}

// Parcours réel du lot K/V (défaut 5) : le contrôle de fuite d'une information de recherche web prenait un titre de produit en casse de titre
// (« Teinture Sourcils Brun ») pour un nom de personne. Une suite de mots en majuscule initiale dont CHAQUE mot appartient aux titres des fiches de la
// boutique (pliés, `motsDeTitres`) est lue en minuscules par le contrôle ; un mot hors de ces titres (un prénom collé à un produit) garde la suite
// entière telle quelle. Le texte enregistré n'est jamais modifié.
export function motsDeTitres(titres: Iterable<string | null>): Set<string> {
  const mots = new Set<string>();
  for (const t of titres) if (t !== null) for (const m of motsPlies(t, 50)) mots.add(m);
  return mots;
}
const SUITE_CAPITALES = /\p{Lu}[\p{L}'’-]*(?:[ \t]+\p{Lu}[\p{L}'’-]*)*/gu;
export function sansTitresProduits(texte: string, mots: ReadonlySet<string>): string {
  if (mots.size === 0) return texte;
  return texte.replace(SUITE_CAPITALES, (suite) => (suite.split(/[ \t]+/).every((m) => { const p = plier(m.normalize('NFKC')).replace(/['’-]/g, ''); return mots.has(p) || MOTS_VIDES.has(p); })
    ? suite.toLowerCase() : suite));
}

// Une ligne que `controlerInformation` refuserait (téléphone, arobase…) est laissée de côté par la fiche, qui reste écrivable (core/connaissance-fiche.ts).
export const ligneEcrivable = (ligne: string): boolean => !/@/.test(ligne) && donneesPersonnelles(ligne).length === 0;

// Contrôles refaits côté serveur à chaque écriture (§3.4) ; liste vide : écrivable. Seuls des codes : aucun texte n'est journalisé.
// `motsProduits` : mots des titres des fiches de la boutique (motsDeTitres), les mêmes pour la recherche (core/connaissance-recherche.ts) et le magasin.
export function controlerInformation(origine: OrigineInformation, question: string, reponse: string, sources: readonly Source[], sujet = 'x',
  motsProduits: ReadonlySet<string> = new Set()): RefusInformation[] {
  const r = new Set<RefusInformation>();
  const q = net(question);
  const rep = net(reponse);
  if (longueur(q) < 1 || longueur(q) > QUESTION_MAX) r.add('question_longueur');
  if (longueur(rep) < 1 || longueur(rep) > REPONSE_MAX) r.add('reponse_longueur');
  if (longueur(net(sujet)) < 1 || longueur(net(sujet)) > SUJET_MAX) r.add('sujet_longueur');
  const tout = `${q}\n${rep}`;
  if (donneesPersonnelles(tout).length > 0 || /@/.test(tout)) r.add('donnee_personnelle');
  if (!sourcesValides(sources, origine)) r.add(origine === 'recherche_web' ? 'source_url' : 'sources');
  if (origine === 'recherche_web' && Object.values(scan(sansTitresProduits(tout, motsProduits), [], 'court')).some((n) => n > 0)) r.add('fuite');
  if (origine === 'equipe') {
    if (/[{}]/.test(tout)) r.add('accolades');
    if (PRENOM_EN_DUR.test(rep)) r.add('prenom');
  }
  return [...r];
}

export const exigerAuteurConnaissance = (auteur: string): string | null => {
  const a = auteur.trim().toLowerCase();
  return AUTEUR_RE.test(a) && a.length <= AUTEUR_MAX ? a : null;
};

const sha = (t: string): string => createHash('sha256').update(t).digest('hex');
export const empreinteInformation = (question: string, reponse: string, sources: readonly Source[]): string =>
  sha(JSON.stringify([net(question), net(reponse), sources.map((s) => [s.type, s.url, s.titre])]));
export const cleRecherche = (sujet: string, produitTitre: string | null, question: string, reponse: string): string =>
  plier([sujet, produitTitre ?? '', question, reponse].join(' ').normalize('NFKC')).replace(/\s+/g, ' ').trim();
// Empreinte d'une question de la file : plier(question) et produit (dédoublonnage).
export const empreinteQuestion = (question: string, produitId: number | null): string => sha(`${plier(net(question)).replace(/\s+/g, ' ')}|${produitId ?? ''}`);

// Mots vides retirés avant la recherche plein texte (français et anglais courants) ; lettres et chiffres seuls.
const MOTS_VIDES = new Set([
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'de', 'du', 'd', 'et', 'ou', 'a', 'au', 'aux', 'en', 'dans', 'pour', 'par', 'sur', 'avec', 'sans', 'est',
  'sont', 'ce', 'cet', 'cette', 'ces', 'que', 'qui', 'quoi', 'quel', 'quelle', 'quels', 'quelles', 'je', 'j', 'tu', 'il', 'elle', 'nous', 'vous', 'ils',
  'elles', 'on', 'me', 'm', 'te', 't', 'se', 's', 'y', 'ne', 'n', 'pas', 'plus', 'bonjour', 'bonsoir', 'merci', 'madame', 'monsieur', 'svp', 'stp',
  'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'votre', 'vos', 'notre', 'nos', 'leur', 'leurs', 'si', 'comment', 'pourquoi', 'quand',
  'ai', 'as', 'avez', 'avons', 'peut', 'peux', 'pouvez', 'faire', 'fait', 'etre', 'avoir', 'c', 'qu', 'the', 'and', 'or', 'of', 'to', 'is', 'it',
  'hello', 'please', 'thanks', 'cordialement', 'bien', 'tres', 'aussi', 'savoir', 'voudrais', 'souhaiterais', 'aimerais', 'question',
]);
export function motsPlies(texte: string, max = 12): string[] {
  const mots = plier(texte.normalize('NFKC')).match(/[\p{L}\p{N}]+/gu) ?? [];
  const vus: string[] = [];
  for (const m of mots) {
    if (m.length < 2 || MOTS_VIDES.has(m) || vus.includes(m)) continue;
    vus.push(m);
    if (vus.length >= max) break;
  }
  return vus;
}
