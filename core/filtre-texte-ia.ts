// Filtre de code d'un texte écrit par l'IA (docs/agent-ia.md, briques 3 et 5) : pur, sans réseau ni base. Tiré de core/proposition.ts
// (qui le réexporte) pour que la réponse tirée de la base (core/connaissance-reponse.ts) s'en serve sans que l'ombre atteigne le proposeur
// (garde jobs/ombre-isolement.test.ts, compensation de IA-5).
import { plier } from './anonymize.ts';
import { scan } from './leak-check.ts';

export const MOTS_MAX = 120;
// Formule de fin ajoutée par le code (copie de application/lib/libelles.ts SIGNATURE_EQUIPE, égalité vérifiée par un test) : jamais écrite par
// le modèle, jamais stockée dans le gabarit. Signature ✨ des modèles (core/modeles.ts SIGNATURE_MODELE, décision G2 du 2026-11-16).
export const SIGNATURE_CODE = 'Belle journée à vous,\nL\u2019équipe Brow.X Professionnel \u2728';

// --- Filtre de code ---
// Principe (coordination, 2026-11-13) : en ombre, un refus de trop coûte un point de mesure ; une donnée personnelle ou une promesse en base
// coûte la confiance de Brow.X. Dans le doute, le filtre refuse.

export const REGLES_FILTRE = [
  'vide', 'caracteres', 'variable', 'salutation', 'date_delai', 'remboursement', 'avoir', 'offert', 'geste', 'commercial', 'montant', 'url',
  'email', 'telephone', 'adresse', 'chiffres', 'questions', 'mots', 'signature', 'nom_client', 'fuite',
] as const;
export type RegleFiltre = (typeof REGLES_FILTRE)[number];

const INVISIBLES = /(?![\n\t])\p{Cc}|\p{Cf}|\p{Cs}/u;
const HORS_LATIN = /(?=\p{L})(?!\p{Script=Latin})/u; // homoglyphes : une lettre cyrillique ou grecque dans « remboursement »
const VARIABLES_PERMISES = /\{(prenom|commande)\}/g;
export const SALUTATION = 'Bonjour {prenom},';
const MOIS = 'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre';
const JOURS = 'lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche';
const UNITES = 'h|heures?|jours?|j|semaines?|mois|ans?|annees?|minutes?|min|nuits?';
const UNITES_MOTS = 'heures?|jours?|semaines?|mois|ans|annees?|minutes?|nuits?';
const NOMBRES_LETTRES = [
  'un', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize',
  'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'cent', 'quelques', 'plusieurs', 'prochains?', 'prochaines?', 'derniers?', 'dernieres?',
].join('|');
const NOMBRE = `(?:\\d+|${NOMBRES_LETTRES})(?:[\\s-]+(?:et[\\s-]+)?(?:${NOMBRES_LETTRES})){0,3}`;
// Dates et délais, sur le texte replié (minuscules, sans accents, apostrophes droites). « dans les meilleurs délais » (formule des modèles
// Brow.X, sans durée ni date) reste permis : à valider par Brow.X (docs/agent-ia.md, lot 5).
const DATES_DELAIS: readonly RegExp[] = [
  new RegExp(`\\d+\\s*(?:${UNITES})\\b`),
  new RegExp(`\\b${NOMBRE}\\s+(?:${UNITES_MOTS})\\b`),
  new RegExp(`\\b(?:${MOIS}|${JOURS})\\b`),
  /\b(?:quinzaine|huitaine)\b/,
  /\b(?:semaine|mois|annee|an)\s+prochaine?\b/,
  /\b(?:fin|debut|milieu|courant)\s+(?:de\s+|du\s+|d')?(?:la\s+|l')?(?:semaine|mois|matinee|journee|annee|apres-midi|soiree|week-end)\b/,
  /\bdans\s+(?:la|l')\s*(?:journee|matinee|apres-midi|soiree|semaine)\b/,
  /\b(?:le|avant le|apres le|d'ici le|jusqu'au|au|du|des le|a partir du)\s+(?:1er|\d{1,2})\b/,
  /\b\d{1,2}\s*[/.-]\s*\d{1,2}\b/,
  /\b(?:19|20)\d{2}\b/,
  /\b(?:aujourd'hui|demain|apres-demain|hier|ce soir|ce matin|cette semaine|ce week-end|ce mois|prochainement|bientot|d'ici|sous peu|des que possible|au plus vite|jours? ouvr|delai\s+(?:de|d.environ|maximum|max)\b)/,
];
const COMMERCIAL = /\bgratuit|\bcadeau|\bbons? d'achat|\bcodes? (?:promo|de reduction)|\bcredit|\bvotre argent|\bremise|\breduction|\bpromotion|\bdedommag|\bcompensation|\bindemni/;
const SIGNATURE = /cordialement|amicalement|bien a vous|salutations|au plaisir|belle journee|bonne (?:fin de )?journee|bonne soiree|prenez soin de vous|avec nos remerciements|l'\s*equipe\s+brow|^\s*brow\.?\s*x(?:\s+professionnel)?\s*[,.]?\s*$/m;
// Dernière ligne faite seulement d'une formule de politesse (« Merci ! », « À très bientôt, »).
const FORMULE_FINALE = /^(?:tres |bien )?(?:merci(?: encore| beaucoup)?|a (?:tres )?bientot|bonne (?:fin de )?(?:journee|soiree|semaine)|belle (?:journee|soiree|semaine)|(?:avec )?(?:nos |mes )?(?:sinceres )?(?:salutations|remerciements))(?: a vous)?\s*[,.!]*$/;
const URL = /https?:|www\.|:\/\/|\b[a-z0-9-]+\.(?:com|fr|net|org|io|eu|be|ch|shop|co|info|biz|me|app|link|ly|store)\b/;
const TELEPHONE = /(?:\+|\b00)\s*\d{2}|\b0\d(?:[\s.-]?\d{2}){4}\b/;
const CHIFFRES = /(?:\d[\s.-]?){4}\d/;
const MONTANT = /€|\$|£|\beuros?\b|\d\s*eur\b|\beur\s*\d|\bcentimes?\b|\d+[,.]\d+|%|\bpour\s?cents?\b/;
const VOIES = 'rue|avenue|av|bd|boulevard|chemin|allee|impasse|place|route|quai|square|cours|lieu-dit|lotissement|residence|batiment|bat|appartement|appt|cedex|bp';
const ADRESSE: readonly RegExp[] = [
  new RegExp(`\\b\\d{1,4}\\s*(?:bis|ter)?\\s*,?\\s*(?:${VOIES})\\b`),
  /\b(?:rue|avenue|boulevard|impasse|allee|chemin|quai|square|lotissement|residence)\s+(?:de|du|des|d'|la|le|les|saint|sainte)\b/,
  /\bcedex\b|\bbp\s*\d/,
];
// Particules et articles des noms (« Marie de La Tour », « Le Goff ») : jamais un jeton de nom ; les noms ordinaires (« Blanc ») le restent.
const PARTICULES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'd', 'l', 'van', 'von', 'da', 'di', 'del', 'el', 'dos', 'der', 'den', 'ten', 'ter']);

// Texte normalisé comme le verra la cliente : NFKC (chiffres et signes pleine chasse ramenés), invisibles retirés, apostrophes unifiées.
export function normaliserPourFiltre(t: string): string {
  return t.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[’‘ʼ`´]/g, "'");
}

// Lettres isolées par des espaces ou des points recollées (« r e m b o u r s e r »), sur le texte replié.
export const recoller = (p: string): string =>
  p.replace(/(?<!\p{L})\p{L}(?:[\s._-]\p{L}(?!\p{L})){2,}/gu, (m) => m.replace(/[\s._-]/g, ''));

const echapper = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Jetons de noms réels (prénom, nom, nom d'affichage), repliés, 2 lettres au moins, particules écartées ; aucun nom ordinaire n'est écarté
// (« Blanc » compte). Une valeur qui ressemble à une adresse e-mail n'est pas un nom.
export function jetonsDeNoms(noms: readonly (string | null | undefined)[]): string[] {
  const jetons = new Set<string>();
  for (const n of noms) {
    if (n == null || n.includes('@')) continue;
    for (const j of plier(normaliserPourFiltre(n)).split(/[^\p{L}]+/u)) if ([...j].length >= 2 && !PARTICULES.has(j)) jetons.add(j);
  }
  return [...jetons].sort();
}

// Toutes les règles violées (liste vide : le gabarit passe). `noms` : prénom et nom réels de la cliente, connus au moment du contrôle, jamais
// stockés. Utilisable tel quel à l'affichage et à l'envoi de la phase visible, aussi sur un texte modifié par l'équipe.
export function filtrerGabarit(gabarit: string, noms: readonly (string | null | undefined)[] = []): RegleFiltre[] {
  const r = new Set<RegleFiltre>();
  if (INVISIBLES.test(gabarit.replace(/\r\n?/g, '\n'))) r.add('caracteres');
  const n = normaliserPourFiltre(gabarit);
  if (HORS_LATIN.test(n)) r.add('caracteres');
  if (n.trim() === '') r.add('vide');
  // Seules {prenom} et {commande} ; toute autre accolade (variable inconnue, accolade seule) est refusée.
  if (/[{}]/.test(n.replace(VARIABLES_PERMISES, ''))) r.add('variable');
  // Le gabarit commence littéralement par « Bonjour {prenom}, » : aucun prénom écrit par le modèle à la place de la variable.
  if (!n.trimStart().startsWith(SALUTATION)) r.add('salutation');
  const sans = n.replace(VARIABLES_PERMISES, ' ');
  const p = plier(sans);
  const pc = recoller(p);
  const vu = (m: RegExp): boolean => m.test(p) || m.test(pc);
  if (DATES_DELAIS.some(vu)) r.add('date_delai');
  if (vu(/rembours/)) r.add('remboursement');
  if (vu(/\bavoirs?\b/)) r.add('avoir');
  if (vu(/offert/)) r.add('offert');
  if (vu(/\bgestes?\b/)) r.add('geste');
  if (vu(COMMERCIAL)) r.add('commercial');
  if (vu(MONTANT)) r.add('montant');
  if (vu(URL)) r.add('url');
  if (/@/.test(p)) r.add('email');
  if (TELEPHONE.test(p)) r.add('telephone');
  if (ADRESSE.some(vu)) r.add('adresse');
  if (CHIFFRES.test(p)) r.add('chiffres');
  if ((p.match(/\?/g) ?? []).length > 1) r.add('questions');
  if (n.split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m)).length > MOTS_MAX) r.add('mots');
  const derniere = p.split('\n').map((l) => l.trim()).filter((l) => l !== '').at(-1) ?? '';
  if (vu(SIGNATURE) || FORMULE_FINALE.test(derniere)) r.add('signature');
  if (jetonsDeNoms(noms).some((j) => { const m = new RegExp(`(?<!\\p{L})${echapper(j)}(?!\\p{L})`, 'u'); return m.test(p) || m.test(pc); })) r.add('nom_client');
  // Barrière de fuite (core/leak-check.ts, plus large : nom probable, adresse, code postal…) : au moindre signal, refusé.
  if (Object.values(scan(sans, [], 'court')).some((x) => x > 0)) r.add('fuite');
  return REGLES_FILTRE.filter((x) => r.has(x));
}
