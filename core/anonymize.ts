import { estOrdinaire } from './mots-ordinaires.ts';

// Anonymisation locale des textes de la mesure M1 (rejeu en lecture seule).
// Aucune dépendance, aucun accès réseau : ce module ne connaît ni Gmail ni Shopify.
// Le contrôle de fuite (core/leak-check.ts) rejoue des détecteurs plus larges sur le résultat.

// ---------- utilitaires ----------

const ECHAPPER = /[.*+?^${}()|[\]\\]/g;

// Minuscules sans accents, pour comparer des noms.
export function plier(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

// Fabrique un motif insensible à la casse, sans drapeau i (qui rendrait \p{Lu} insensible).
function ci(mot: string): string {
  return [...mot]
    .map((c) => {
      if (c === ' ') return '[ \\t]+';
      if (c.toLowerCase() !== c.toUpperCase() && c.toUpperCase().length === 1) {
        return `[${c.toLowerCase()}${c.toUpperCase()}]`;
      }
      return c.replace(ECHAPPER, '\\$&');
    })
    .join('');
}

const alternance = (mots: string[]): string =>
  [...mots].sort((a, b) => b.length - a.length).map(ci).join('|');

// Vrai seulement si toute la correspondance est une date (heure facultative) : « 34.56.78 » dans un
// numéro à 9 chiffres ne l'exempte pas.
export function ressembleAUneDate(s: string): boolean {
  const heure = '(?:[ T]\\d{1,2}(?:[ :h]\\d{2}){0,2})?';
  const iso = new RegExp(`^(\\d{4})-(\\d{2})-(\\d{2})${heure}$`).exec(s.trim());
  if (iso) return Number(iso[2]) >= 1 && Number(iso[2]) <= 12 && Number(iso[3]) >= 1 && Number(iso[3]) <= 31;
  const loc = new RegExp(`^(\\d{1,2})[./-](\\d{1,2})[./-](\\d{2,4})${heure}$`).exec(s.trim());
  return !!loc && Number(loc[1]) >= 1 && Number(loc[1]) <= 31 && Number(loc[2]) >= 1 && Number(loc[2]) <= 12;
}

// Espaces insécables, fines et de largeur nulle ramenés à l'espace ordinaire (ou retirés).
export function normaliserEspaces(s: string): string {
  return s.replace(/[\uFF01-\uFF5E]/g, (c) => c.normalize('NFKC')).replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[\u2028\u2029]/g, '\n').replace(/\p{Zs}/gu, ' ');
}

// ---------- URL ----------

const DOMAINES_GARDES = ['mondialrelay', 'colisprive', 'ups', 'chronopost', 'laposte', 'dhl', 'gls', 'dpd'];

function domaineGarde(hote: string): string | null {
  const h = hote.toLowerCase().replace(/^www\./, '');
  if (h === 'browxprofessionnel.com' || h.endsWith('.browxprofessionnel.com')) return h;
  for (const etiquette of h.split('.')) {
    if (DOMAINES_GARDES.some((d) => etiquette === d || etiquette.startsWith(`${d}-`))) return h;
  }
  return null;
}

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'\])}]+/giu;

function remplacerUrls(texte: string): string {
  return texte.replace(URL_RE, (m) => {
    const fin = /[.,;:!?]+$/.exec(m)?.[0] ?? '';
    const corps = fin ? m.slice(0, -fin.length) : m;
    const hote = corps.replace(/^https?:\/\//i, '').split(/[/?#:]/)[0].split('@').pop() ?? '';
    const garde = domaineGarde(hote);
    return (garde ? `[URL:${garde}]` : '[URL]') + fin;
  });
}

// ---------- motifs d'identifiants ----------

// « x (at) y.com », « x [at] y.com », « x @ y.com » : ramenés à la forme normale avant masquage.
const AROBASE_MASQUEE_RE = /[ \t]*[([][ \t]*(?:at|arobase)[ \t]*[)\]][ \t]*|(?<=[\p{L}\p{N}._%+\-])[ \t]+@[ \t]+(?=[\p{L}\p{N}\-]+\.)|(?<=[\p{L}\p{N}._%+\-])@[ \t]+(?=[\p{L}\p{N}\-]+\.)|(?<=[\p{L}\p{N}._%+\-])[ \t]+@(?=[\p{L}\p{N}\-]+\.)/giu;

export const EMAIL_RE = /[\p{L}\p{N}._%+\-]+@[\p{L}\p{N}\-]+(?:\.[\p{L}\p{N}\-]+)+/gu;

const IBAN_RE =
  /(?<![\p{L}\p{N}])[A-Za-z]{2}\d{2}(?:[  ]?[A-Za-z0-9]{4}){3,7}(?:[  ]?[A-Za-z0-9]{1,4})?(?![\p{L}\p{N}])/gu;
const nombreDeChiffres = (s: string): number => (s.match(/\d/g) ?? []).length;

const MARQUEURS_COMMANDE = [
  'commande', 'order', 'ordine', 'pedido', 'bestellung', 'cmd', 'numéro', 'numero', 'n°', 'nº', 'no.', 'number', 'n.',
  // Pluriels : « mes commandes 12 345 et 12 346 » fuyait en entier (corpus du 2026-11-16).
  'commandes', 'orders', 'ordini', 'pedidos', 'bestellungen', 'numéros', 'numeros', 'numbers',
];
const SUITES_COMMANDE = ['de commande', "d'ordine", 'd’ordine', 'del pedido', 'number', 'n°', 'nº', 'no.', 'numéro', 'numero'];
const COMMANDE_AVEC_DIESE_RE = /#[ \t]?\d{4,}(?!\d)/g;
// Un n° de commande : 4 à 6 chiffres, ou écrit avec une espace de milliers (« 12 345 »), sans entamer un groupe plus long.
const NUMERO_COMMANDE = '(?:\\d{4,6}(?!\\d)|\\d{2,3}[ \\u00a0\\u202f]\\d{3}(?![ \\u00a0\\u202f]?\\d))';
const NUMERO_COMMANDE_RE = new RegExp(NUMERO_COMMANDE, 'g');
// Après un marqueur, une liste de n° (« 12345 et 12346 », « 12345, 12346 ou 12347 ») est masquée en entier.
const LIAISONS_COMMANDE = '(?:,|;|/|&|et|ou|and|or|y|o|e|und|oder)';
const COMMANDE_CONTEXTE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])((?:${alternance(MARQUEURS_COMMANDE)})(?:\\s+(?:${alternance(SUITES_COMMANDE)}))*)([\\s:#.\\-]{0,6})` +
    `(${NUMERO_COMMANDE}(?:[ \\t]*${LIAISONS_COMMANDE}[ \\t]*(?:n[°º][ \\t]?)?#?[ \\t]?${NUMERO_COMMANDE})*)`,
  'gu',
);

export const TEL_INTERNATIONAL_RE = /(?<![\p{L}\p{N}])(?:\+|00)[ \t]?\d{1,3}(?:[\s.\-()/]{0,4}\d){6,12}(?!\d)/gu;
export const TEL_FR_RE = /(?<![\p{L}\p{N}])0[1-9](?:[ .\-/]?\d{2}){4}(?!\d)/gu;
const TEL_GROUPES_RE = /(?<![\p{L}\p{N}])\d{2,4}(?:[ \t.\-/]{1,4}\d{2,4}){2,5}(?![\p{L}\p{N}])/gu;

const CP_RE = /(?<!\d)\d{5}(?!\d)/g;
export const SUIVI_RE = /(?<![\p{L}\p{N}[])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}(?![\p{L}\p{N}\]])/gu;

// ---------- adresses postales ----------

const TYPES_VOIE_NUMERO_AVANT = [
  'rue', 'avenue', 'av', 'bd', 'boulevard', 'chemin', 'allée', 'allee', 'impasse', 'place', 'route', 'quai', 'square',
  'passage', 'résidence', 'residence', 'lotissement', 'villa', 'esplanade', 'street', 'road', 'calle', 'avenida', 'plaza',
  'via', 'viale', 'corso', 'piazza', 'cours', 'c/', 'avda', 'pza', 'p.zza', 'pzza', 'paseo', 'carrer', 'rua', 'strada',
];
const TYPES_VOIE_NUMERO_APRES = [
  'via', 'viale', 'corso', 'piazza', 'calle', 'avenida', 'plaza', 'paseo', 'carrer', 'rua', 'strada', 'c/', 'avda', 'pza',
  'p.zza', 'pzza', 'rue', 'avenue', 'boulevard', 'chemin', 'impasse', 'allée', 'allee', 'cours', 'quai', 'route', 'bd',
  'straat', 'laan',
];
const MOTS_ARRET_VOIE = [
  'et', 'ou', 'mais', 'je', 'j', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ne', 'n', 'pas', 'a', 'ai', 'as',
  'suis', 'est', 'sont', 'mon', 'ma', 'mes', 'pour', 'que', 'qui', 'merci', 'svp', 'afin', 'car', 'donc', 'si', 'bonjour',
  'and', 'the', 'i', 'we', 'my', 'is', 'are', 'y', 'e', 'o', 'ed', 'un', 'une', 'depuis', 'avec', 'sans', 'dans', 'chez',
];

const PARTICULE = `(?:(?:${alternance(['de', 'du', 'des', 'del', 'della', 'dei', 'di', 'da', 'von', 'der', 'den', 'la', 'le', 'les', 'el', 'los', 'las'])})[ \\t]+|[dDlL]['’][ \\t]?)`;
const MOT_VOIE = "\\p{L}[\\p{L}'’\\-]*";
const NOM_DE_VOIE =
  `(?:(?:${PARTICULE}){1,3}${MOT_VOIE}(?:[ \\t]+(?!(?:${alternance(MOTS_ARRET_VOIE)})(?![\\p{L}]))${MOT_VOIE}){0,3}` +
  `|${MOT_VOIE}(?:[ \\t]+(?:${PARTICULE}){0,3}\\p{Lu}[\\p{L}'’\\-]*){0,3})`;

const ADRESSE_NUMERO_AVANT_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])\\d{1,4}(?:[ \\t]?(?:${ci('bis')}|${ci('ter')})(?![\\p{L}])|[a-cA-C](?![\\p{L}]))?[ \\t]*,?[ \\t]+(?:${alternance(TYPES_VOIE_NUMERO_AVANT)})(?![\\p{L}])\\.?[ \\t]+${NOM_DE_VOIE}`,
  'gu',
);
const ADRESSE_NUMERO_APRES_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${alternance(TYPES_VOIE_NUMERO_APRES)})(?![\\p{L}])\\.?[ \\t]+${NOM_DE_VOIE}[ \\t]*,?[ \\t]*(?:[nN][°º.]?[ \\t]*)?\\d{1,4}(?![\\p{N}])`,
  'gu',
);
const ADRESSE_LIEU_DIT_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${ci('lieu-dit')}|${ci('lieu dit')}|${ci('hameau')})[ \\t]+${NOM_DE_VOIE}`, 'gu');
const CP_VILLE_RE = /(?<!\d)(?:\d{4}|\d{5})(?!\d)[ \t]+\p{Lu}[\p{L}'’\-]+(?:[ \t]+\p{Lu}[\p{L}'’\-]+)?/gu;
const ADRESSE_ALLEMANDE_RE = /[\p{L}-]{2,}(?:stra(?:ß|ss)e|str\.|gasse|weg|platz|allee)[ \t]*\d{1,4}[a-z]?(?![\p{N}])/giu;

// ---------- noms ----------

const MOTS_NON_NOMS = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'van', 'von', 'der', 'den', 'del', 'della', 'di', 'da', 'el', 'los', 'las', 'et',
  'and', 'und', 'madame', 'monsieur', 'mme', 'mlle', 'mr', 'mrs', 'ms', 'dr', 'sig', 'sra', 'signor', 'signora',
  'societe', 'entreprise', 'cabinet', 'atelier', 'boutique', 'studio', 'groupe', 'sarl', 'sas', 'sasu', 'eurl', 'sci',
  'snc', 'srl', 'gmbh', 'ltd', 'llc', 'inc', 'client', 'clients', 'service', 'equipe', 'team', 'support', 'shopify',
  'brow', 'browx', 'professionnel', 'futurlog', 'colissimo', 'mondial', 'relay', 'chronopost', 'dhl', 'gls', 'dpd', 'ups',
  'cliente', 'merci', 'bonjour',
]);

const VARIANTES: Record<string, string> = {
  a: 'aàáâãäåā', c: 'cç', e: 'eèéêëē', i: 'iìíîïī', n: 'nñ', o: 'oòóôõöøō', u: 'uùúûüū', y: 'yýÿ',
};

function motifNom(nom: string): string {
  return [...plier(nom)]
    .map((c) => {
      if (/[\s-]/.test(c)) return '[\\s\\-]+';
      if (c === "'" || c === '’') return "['’]";
      if (VARIANTES[c]) return `[${VARIANTES[c]}]`;
      return c.replace(ECHAPPER, '\\$&');
    })
    .join('')
    .replace(/(\[\\s\\-\]\+)+/g, '[\\s\\-]+');
}

// Noms à chercher : forme complète et morceaux d'au moins 3 lettres, hors mots courants.
export function jetonsDeNoms(noms: string[]): string[] {
  const vus = new Map<string, string>();
  const ajouter = (s: string): void => {
    const t = s.trim().replace(/\.+$/, '');
    const cle = plier(t);
    if (t.length < 3 || /\d/.test(t) || MOTS_NON_NOMS.has(cle) || vus.has(cle)) return;
    vus.set(cle, t);
  };
  for (const brut of noms) {
    if (!brut || /[@[\]]/.test(brut)) continue;
    const propre = brut.replace(/[<>()"“”«»]/g, ' ').replace(/\s+/g, ' ').trim();
    if (/[\s-]/.test(propre)) ajouter(propre);
    for (const morceau of propre.split(/[\s,;]+/)) {
      ajouter(morceau);
      if (morceau.includes('-')) morceau.split('-').forEach(ajouter);
    }
  }
  return [...vus.values()].sort((a, b) => b.length - a.length);
}

// Marqueurs réellement émis (un mot entre crochets qui n'en fait pas partie est un mot du client).
const MARQUEURS_EMIS = '(?:NOM|EMAIL|TEL|IBAN|CP|ADRESSE|SUIVI|COMMANDE|URL(?::[a-z0-9.\\-]+)?)';

export function regexNoms(noms: string[]): RegExp | null {
  const jetons = jetonsDeNoms(noms);
  if (jetons.length === 0) return null;
  return new RegExp(
    `(?<![\\p{L}\\p{N}])(?<!\\[(?=${MARQUEURS_EMIS}\\]))(?:${jetons.map(motifNom).join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  );
}

const SALUTATIONS = [
  'bonjour', 'bonsoir', 'salut', 'coucou', 'hello', 'hi', 'hey', 'dear', 'cher', 'chère', 'chere', 'hola', 'buenos días',
  'buenos dias', 'buenas tardes', 'buenas noches', 'ciao', 'buongiorno', 'buonasera', 'salve', 'gentile', 'egregio', 'caro',
  'cara', 'hallo', 'guten tag', 'guten morgen', 'liebe', 'lieber', 'sehr geehrte', 'sehr geehrter', 'estimada',
  'estimado', 'gentile cliente', 'gentilissima', 'gentilissimo', 'cher client', 'chère cliente', 'chere cliente',
  'estimada cliente', 'estimado cliente', 'spett.le', 'dear customer',
];
const TITRES = [
  'madame', 'monsieur', 'mme', 'mlle', 'mr', 'mrs', 'ms', 'm', 'dr', 'docteur', 'señor', 'senor', 'señora', 'senora', 'sra',
  'sr', 'signor', 'signora', 'sig', 'herr', 'frau',
];
const TITRE = `(?:${alternance(TITRES)})(?![\\p{L}])\\.?`;
const MOT_CAPITALE = "\\p{Lu}[\\p{L}'’\\-]+";
export const FORMULE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${alternance(SALUTATIONS)})((?:[ \\t]+${TITRE})*)[ \\t]+(?!${TITRE}(?![\\p{L}]))(${MOT_CAPITALE}(?:[ \\t]+${MOT_CAPITALE})?)`,
  'gu',
);
const FIN_DE_NOM = '(?=[ \\t]*(?:[,.!:;?]|\\n|$))';
// « Bonjour, Martine », « Hola, María: » : le nom seul avant une ponctuation ou la fin de ligne.
const FORMULE_VIRGULE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${alternance(SALUTATIONS)})((?:[ \\t]+${TITRE})*)[ \\t]*,[ \\t]*(?!${TITRE}(?![\\p{L}]))(${MOT_CAPITALE}(?:[ \\t]+${MOT_CAPITALE})?)${FIN_DE_NOM}`,
  'gmu',
);
// « Bonjour madame testeur, » : titre puis nom en minuscules.
const FORMULE_TITRE_MINUSCULE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${alternance(SALUTATIONS)})((?:[ \\t]+${TITRE})+)[ \\t]+(?!${TITRE}(?![\\p{L}]))(\\p{Ll}[\\p{L}'’\\-]{2,})${FIN_DE_NOM}`,
  'gmu',
);
// « Madame Testeur », « M. Testeur » n'importe où.
const TITRE_NOM_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])${TITRE}[ \\t]+(?!${TITRE}(?![\\p{L}]))(${MOT_CAPITALE}(?:[ \\t]+${MOT_CAPITALE})?)`,
  'gu',
);
const DECLARATIONS = [
  'je suis', "je m'appelle", 'je m’appelle', 'je me nomme', 'mon nom est', "mon nom c'est", 'my name is', 'i am', "i'm",
  'me llamo', 'mi nombre es', 'soy', 'mi chiamo', 'sono', 'mi nome è', 'ich bin', 'ich heiße', 'ma collègue', 'mon collègue',
  'ma collegue', 'mon collegue', 'mon mari', 'ma femme', 'ma fille', 'mon fils', 'ma soeur', 'ma sœur', 'mon frère',
  'mon frere', 'ma mère', 'mon père', 'ma tante', 'mon oncle', 'ma cousine', 'mon cousin', 'ma voisine', 'mon voisin',
  'ma cliente', 'my colleague', 'my wife', 'my husband', 'my sister', 'my brother', 'mi colega', 'mi esposa', 'mi marido',
  'la mia collega', 'mio marito', 'mia moglie', 'meine kollegin', 'mein kollege', 'à l’attention de', "à l'attention de",
  'a l’attention de', "a l'attention de", 'signé', 'signe',
];
const DECLARATION_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${alternance(DECLARATIONS)})[ \\t]+(?:${TITRE}[ \\t]+)?(${MOT_CAPITALE}(?:[ \\t]+${MOT_CAPITALE})?)`,
  'gu',
);

// ---------- historique cité et signature ----------

const FIN_ENTETE_CITATION =
  /((a écrit|a ecrit|wrote|escribió|escribio|ha scritto|geschrieben)\s*:?|\b(schrieb|schreef)\b.{0,100}:)\s*$/i;
const DEBUT_ENTETE_CITATION = /^\s*(le|on|el|il|am|den|op)\b/i;
// Séparateur d'un message transféré ou d'origine, seul sur sa ligne ou suivi sur la même ligne du premier champ de l'en-tête (« -------- Message
// transféré -------- De: … », rendu d'un HTML où le séparateur et l'en-tête partagent un bloc : 2026-11-15, forme P3 c).
const SEPARATEUR_ORIGINAL =
  /^\s*-{2,}\s*(original message|message d['’]origine|message original|mensaje original|messaggio originale|ursprüngliche nachricht|forwarded message|message transféré|message transmis)\s*-{2,}\s*(?:$|\**(?:de|from|von|date|objet|subject|envoy[ée]|sent)\s*\**\s*:)/i;
const DEBUT_ENTETE_OUTLOOK = /^\s*\**(de|from|von|da|desde|van)\s*\**\s*:\s*\S/i;
const CHAMP_ENTETE_OUTLOOK =
  /^\s*\**(envoy[ée]|sent|date|gesendet|enviado|inviato|datum|objet|subject|asunto|oggetto|betreff|à|to|a|para|an)\s*\**\s*:/i;
// Ligne d'un champ d'en-tête (expéditeur compris), avec une valeur ; « Cc » en plus pour la longueur du bloc.
const CHAMP_AVEC_VALEUR =
  /^\s*\**(de|from|von|da|desde|van|envoy[ée]|sent|date|gesendet|enviado|inviato|datum|objet|subject|asunto|oggetto|betreff|à|to|a|para|an|cc|cci|bcc)\s*\**\s*:\s*\S/i;
// Ligne de tirets seule (11 à 60) : un historique seulement si un en-tête « De / From / Envoyé / Date / Objet » la suit (forme P3 d) ; des tirets
// sans en-tête appartiennent au message (séparateur de liste, de signature).
const LIGNE_DE_TIRETS = /^\s*-{11,60}\s*$/;

// Nombre de lignes (1 à 3) d'un en-tête de citation « Le … a écrit : » ouvert à la ligne i, 0 sinon. L'application s'en sert pour lire la date
// et l'expéditeur du message cité (application/lib/conversation.ts) : une seule règle pour « qu'est-ce qu'un en-tête ».
// Un en-tête coupé sur plusieurs lignes porte une date dès sa première ligne (chiffre) : sans elle, une phrase de la cliente qui commence par
// « Le » (« Le colis n'est pas arrivé. ») n'est plus avalée avec l'en-tête qui la suit (2026-11-15) ; ou, sans date, l'adresse de l'expéditeur
// entre chevrons (« On Tuesday, Nom <adresse>\nwrote: »), qu'une phrase de la cliente ne porte pas.
const ADRESSE_ENTRE_CHEVRONS = /<[^<>\s@]+@[^<>\s]+>/;
export function enteteCitationA(lignes: string[], i: number): number {
  if (!DEBUT_ENTETE_CITATION.test(lignes[i] ?? '')) return 0;
  let cumul = '';
  for (let k = 0; k < 3 && i + k < lignes.length; k++) {
    cumul += ` ${lignes[i + k]!.trim()}`;
    if (cumul.length > 320) break;
    if (FIN_ENTETE_CITATION.test(cumul)) return k > 0 && !/\d/.test(lignes[i]!) && !ADRESSE_ENTRE_CHEVRONS.test(lignes[i]!) ? 0 : k + 1;
  }
  return 0;
}

// Une ligne de tirets ouvre un historique quand elle est suivie (une ligne vide au plus) d'un bloc d'au moins deux champs d'en-tête consécutifs
// dont le champ expéditeur (« De / From / Von / Da / Desde / Van »). « Date : … / Objet : … » ou « A : … / Cc : … » sous des tirets, sans
// expéditeur, sont le contenu de la cliente (« Voici ma commande : ---- Date : 12/11 Objet : kit Je voudrais l'annuler ») : ils restent lus.
function tiretsAvantEntete(lignes: string[], i: number): boolean {
  if (!LIGNE_DE_TIRETS.test(lignes[i] ?? '')) return false;
  let j = i + 1;
  if ((lignes[j] ?? '').trim() === '') j++;
  let champs = 0;
  let expediteur = false;
  for (let k = j; k < j + 6 && k < lignes.length && CHAMP_AVEC_VALEUR.test(lignes[k]!); k++) {
    champs++;
    if (DEBUT_ENTETE_OUTLOOK.test(lignes[k]!)) expediteur = true;
  }
  return expediteur && champs >= 2;
}

// En-tête de citation de Mail.ru (2026-11-15, fils réels à veto `ecriture_non_latine`) : « <jour>, <date> г. в <heure> [+03:00] от <nom> <adresse>: »,
// sur une ligne, ou sur deux quand l'adresse est suivie du lien de rédaction de Mail.ru (« <adresse\n( //…)>: »). Forme fermée, comme P3 : une date
// complète (jour, mois, année « г. », heure après « в ») ET l'adresse de l'expéditeur entre chevrons suivie de « : » en fin d'en-tête. Une phrase
// en cyrillique qui commence par une date (« вторник, 11 ноября 2025 г. в 10:12 я вам писала ») n'en est pas un : elle reste lue (et garde le veto).
// Nombre de lignes de l'en-tête (1 ou 2), 0 sinon. Hors de enteteCitationA : l'application n'y lit pas de date (mois russes non lus).
const DEBUT_ENTETE_MAILRU =
  /^\s*\p{Script=Cyrillic}+,\s+\d{1,2}\s+\p{Script=Cyrillic}+\.?\s+\d{4}\s*г\.?\s+в\s+\d{1,2}:\d{2}(?:\s*[+-]\d{2}:?\d{2})?\s+от\s+\S/u;
const FIN_ENTETE_MAILRU = /<[^<>\s@]+@[^<>\s]+(?:\s+\([^()<>]*\))?\s*>\s*:\s*$/;
export function enteteMailRuA(lignes: string[], i: number): number {
  const l = lignes[i] ?? '';
  if (!DEBUT_ENTETE_MAILRU.test(l)) return 0;
  if (FIN_ENTETE_MAILRU.test(l)) return 1;
  const deux = `${l.trim()} ${(lignes[i + 1] ?? '').trim()}`;
  return /<[^<>\s@]+@[^<>\s]+$/.test(l.trim()) && FIN_ENTETE_MAILRU.test(deux) ? 2 : 0;
}

// En-têtes de citation de Gmail en ukrainien et en grec, d'Apple Mail en russe (CITATION-CYRILLIQUE-GRECQUE-1224, demande 888 : une cliente écrit en français
// depuis un téléphone en ukrainien, l'en-tête restait dans son texte et le veto `ecriture_non_latine` écartait sa demande) : « ср, 24 груд. 2026 р. о 10:05
// Nom <adresse> пише: », « Στις … ο χρήστης Nom <adresse> έγραψε: », « 24 дек. 2026 г., в 10:05, adresse написал(а): ». Forme fermée, sur trois lignes au
// plus : commence par un mot ou une date dans cette écriture, porte une année et une heure, et finit par une adresse suivie du verbe et de « : ». Une
// phrase de la cliente, même datée, reste lue (et garde le veto). Hors de enteteCitationA, comme Mail.ru : l'application n'y lit pas de date.
const DEBUT_ENTETE_NON_LATIN = /^\s*(?:[\p{Script=Cyrillic}\p{Script=Greek}]+,?\s.*\d|\d{1,2}\s+\p{Script=Cyrillic}+\.?\s+\d{4})/u;
const FIN_ENTETE_NON_LATIN = /[^<>\s@]+@[^<>\s,]+\s*>?,?\s*(?:пише|пишет|написал\(а\)|написала|написал|έγραψε)\s*:\s*$/u;
const ouvreNonLatin = (l: string): boolean => DEBUT_ENTETE_NON_LATIN.test(l) && /\b\d{4}\b/.test(l) && /\b\d{1,2}:\d{2}\b/.test(l);
// Année et heure dès la première ligne ; une ligne vide ou un autre en-tête arrête la lecture : la phrase de la cliente posée juste avant n'est pas avalée.
export function enteteNonLatinA(lignes: string[], i: number): number {
  if (!ouvreNonLatin(lignes[i] ?? '')) return 0;
  let cumul = '';
  for (let k = 0; k < 3 && i + k < lignes.length; k++) {
    const l = lignes[i + k]!.trim();
    if (l === '' || (k > 0 && ouvreNonLatin(l))) return 0;
    cumul += ` ${l}`;
    if (cumul.length > 320) return 0;
    if (FIN_ENTETE_NON_LATIN.test(cumul)) return k + 1;
  }
  return 0;
}

// Pieds posés par un client de messagerie au bas du message (liste fermée, 2026-11-15 : fils réels à veto `ecriture_non_latine`). Ce n'est pas une
// règle de part de lettres : seule une ligne égale (espaces repliés) à l'une de ces formes l'est ; « Пожалуйста, отмените мой заказ. » n'en est pas.
// PIED-IPHONE-1223 (829, 830) : deux messages en français écrits dans l'objet, corps réduit au pied de l'iPhone en russe, laissés à l'équipe.
const PIEDS_DE_MESSAGERIE = [
  'Отправлено из мобильной Почты Mail.ru', 'Отправлено с iPhone', 'Отправлено с iPad', 'Отправлено с моего iPhone', 'Отправлено с моего iPad',
  'Надіслано з iPhone', 'Надіслано з iPad', 'Надіслано з мого iPhone', 'Надіслано з мого iPad',
];
export const estPiedDeMessagerie = (ligne: string): boolean => PIEDS_DE_MESSAGERIE.includes(ligne.replace(/\s+/g, ' ').trim());

// En-tête « Le … a écrit : », Mail.ru ou non latin ouvert à la ligne i : nombre de lignes et adresse de l'expéditeur, la première écrite entre chevrons (jamais le
// nom d'affichage, qui peut être une autre adresse) ; null si aucun en-tête. jobs/entree.ts y lit si l'original cité est celui de la boutique (P2).
export function enteteDeCitationA(lignes: string[], i: number): { lignes: number; adresse: string | null } | null {
  const n = enteteCitationA(lignes, i) || enteteMailRuA(lignes, i) || enteteNonLatinA(lignes, i);
  if (n === 0) return null;
  const entete = lignes.slice(i, i + n).join(' ');
  // Apple Mail en russe écrit l'adresse sans chevrons, juste avant le verbe.
  const a = /<\s*([^<>\s@()]+@[^<>\s()]+)/.exec(entete) ?? /([^<>\s@(),]+@[^<>\s(),]+)\s*,?\s*(?:написал\(а\)|написала|написал)\s*:\s*$/u.exec(entete);
  return { lignes: n, adresse: a === null ? null : a[1]!.toLowerCase() };
}

// `etendu` : formes reconnues le 2026-11-15 (en-tête Mail.ru) et le 2026-12-24 (en-têtes non latins) ; faux pour relire le texte comme la base (garde de lecture élargie, jobs/entree.ts).
export function debutHistorique(lignes: string[], i: number, etendu = true): boolean {
  const ligne = lignes[i];
  if (SEPARATEUR_ORIGINAL.test(ligne) || /^\s*_{8,}\s*$/.test(ligne) || tiretsAvantEntete(lignes, i)) return true;
  if (/^\s*(begin forwarded message|début du message transféré)\s*:?\s*$/i.test(ligne)) return true;
  if (enteteCitationA(lignes, i) > 0) return true;
  if (etendu && (enteteMailRuA(lignes, i) > 0 || enteteNonLatinA(lignes, i) > 0)) return true;
  if (DEBUT_ENTETE_OUTLOOK.test(ligne)) {
    for (let k = 1; k <= 6 && i + k < lignes.length; k++) {
      if (CHAMP_ENTETE_OUTLOOK.test(lignes[i + k])) return true;
    }
  }
  return false;
}

const nettoyer = (lignes: string[]): string =>
  lignes.map((l) => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();

const versLignes = (texte: string): string[] => texte.replace(/\r\n?/g, '\n').split('\n');

export function stripQuoted(texte: string, etendu = true): string {
  const lignes = versLignes(texte);
  const gardees: string[] = [];
  for (let i = 0; i < lignes.length; i++) {
    if (debutHistorique(lignes, i, etendu)) break;
    if (/^\s*>/.test(lignes[i])) continue;
    gardees.push(lignes[i]);
  }
  return nettoyer(gardees);
}

// Texte écrit SOUS une citation « > » (réponse en bas de message, après notre texte cité) : les lignes qui suivent la dernière ligne citée du bloc d'historique.
// stripQuoted coupe à l'en-tête de l'historique et ne rend jamais ce texte : un « Merci » suivi, plus bas, d'une demande se lisait comme un remerciement seul
// (revue de la vague 3). Vide quand le message n'a pas d'historique cité par « > » (historique d'un autre format : non mesuré, rien n'est supposé).
export function texteSousCitation(texte: string): string {
  const lignes = versLignes(texte);
  const debut = lignes.findIndex((_, i) => debutHistorique(lignes, i));
  if (debut < 0) return '';
  let derniere = -1;
  for (let i = debut; i < lignes.length; i++) if (/^\s*>/.test(lignes[i])) derniere = i;
  return derniere < 0 ? '' : nettoyer(lignes.slice(derniere + 1));
}

// ---------- texte écrit sous un en-tête de la boutique (2026-11-15, forme P1) ----------
// Certains webmails (La Poste : div.gl_quote, puis div.gl_quoted) posent la réponse de la cliente SOUS l'en-tête « De : … / A : … / Envoyé : … /
// Objet : … » du message cité, puis l'original. stripQuoted voit l'en-tête en tête du message et efface tout : le texte lu est vide. On ne
// récupère que ses paragraphes, entre la fin du bloc d'en-tête et le début de l'original, et seulement si l'en-tête désigne la boutique (la
// décision est à l'appelant : estBoutique) : un message d'un tiers transféré reste à l'équipe.
// Début de l'original (2026-11-15, revu) : seule une borne forte est retenue, la première rencontrée :
// - un bloc de lignes indentées par tabulation (text/plain des notifications Shopify) : la ligne et les deux lignes non vides suivantes ;
// - un bloc de notification : une ligne marqueur connue (MARQUEURS_NOTIFICATION, « Commande #NNNN ») immédiatement suivie (ligne non vide
//   suivante) d'un second marqueur distinct ou d'une ligne indentée ; un paragraphe de la cliente qui commence par « Si vous avez des
//   questions » ou « Commande #10002 » n'en est pas un ;
// - le nom d'affichage de l'expéditeur seul sur sa ligne (titre de la notification), immédiatement suivi d'une de ces deux bornes.
// Une ligne citée « > » ou un second en-tête rencontrés avant toute borne forte (réponse humaine du SAV citée, historique) : rien n'est
// récupéré, comme sans borne. On ne sait pas où finit la cliente, et l'original ne doit jamais atteindre les lexiques ni les classifieurs.
const MARQUEURS_NOTIFICATION = [
  'merci pour votre commande', 'merci pour votre achat', 'afficher votre commande', 'voir votre commande', 'resume de la commande',
  'recapitulatif de la commande', 'sous-total', 'informations client', 'adresse d\'expedition', 'adresse de livraison', 'adresse de facturation',
  'mode d\'expedition', 'moyen de paiement', 'si vous avez des questions', 'votre commande est en route', 'votre commande a ete expediee',
  'thank you for your purchase', 'order summary', 'view your order', 'subtotal', 'customer information', 'shipping address', 'shipping method',
];
const COMMANDE_EN_TETE = /^(?:commande|order|pedido|ordine|bestellung)\s*(?:n[°º]\s*)?#?\s*\d{4,}/;
const pliee = (l: string): string => plier(l).replace(/[’`]/g, '\'').replace(/\s+/g, ' ').trim();

export function estMarqueurNotification(ligne: string): boolean {
  const p = pliee(ligne);
  return COMMANDE_EN_TETE.test(p) || MARQUEURS_NOTIFICATION.some((m) => p.startsWith(m));
}

const suivanteNonVide = (lignes: string[], k: number): number | null => {
  for (let j = k + 1; j < lignes.length; j++) if (lignes[j]!.trim() !== '') return j;
  return null;
};
const indentee = (l: string): boolean => /^\t/.test(l);

function borneForte(lignes: string[], k: number): boolean {
  const l = lignes[k]!;
  const s1 = suivanteNonVide(lignes, k);
  if (indentee(l)) {
    const s2 = s1 === null ? null : suivanteNonVide(lignes, s1);
    return s1 !== null && s2 !== null && indentee(lignes[s1]!) && indentee(lignes[s2]!);
  }
  if (!estMarqueurNotification(l) || s1 === null) return false;
  const suivante = lignes[s1]!;
  return indentee(suivante) || (estMarqueurNotification(suivante) && pliee(suivante) !== pliee(l));
}

export interface CitationBoutique {
  entete: number; // première ligne du bloc d'en-tête (séparateur compris)
  finEntete: number; // première ligne après le bloc
  original: number; // première ligne de l'original
  adresse: string; // adresse du champ « De », en minuscules
}

const ADRESSE_DANS = /<\s*([^<>\s@]+@[^<>\s]+?)\s*>|([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,})/u;

// Bloc d'en-tête de type Outlook ouvert à la ligne i (séparateur facultatif, puis au moins deux champs dont « De ») : sa fin, l'adresse et le nom
// d'affichage de l'expéditeur ; null sinon.
function blocEntete(lignes: string[], i: number): { fin: number; adresse: string; nom: string } | null {
  let j = i;
  if (SEPARATEUR_ORIGINAL.test(lignes[j] ?? '') || /^\s*_{8,}\s*$/.test(lignes[j] ?? '') || LIGNE_DE_TIRETS.test(lignes[j] ?? '')) {
    const reste = (lignes[j] ?? '').replace(/^\s*-{2,}[^-]*-{2,}\s*/, '');
    if (!CHAMP_AVEC_VALEUR.test(reste) || reste === lignes[j]) j++;
  }
  let fin = j;
  let de: string | null = null;
  while (fin < lignes.length && fin - j < 8) {
    const l = lignes[fin]!;
    const champ = SEPARATEUR_ORIGINAL.test(l) ? l.replace(/^\s*-{2,}[^-]*-{2,}\s*/, '') : l;
    if (!CHAMP_AVEC_VALEUR.test(champ)) break;
    if (de === null && DEBUT_ENTETE_OUTLOOK.test(champ)) de = champ.replace(/^\s*\**[^:]*:\s*\**\s*/, '');
    fin++;
  }
  if (de === null || fin - j < 2) return null;
  const m = ADRESSE_DANS.exec(de);
  if (!m) return null;
  return { fin, adresse: (m[1] ?? m[2]!).toLowerCase(), nom: de.replace(ADRESSE_DANS, '').replace(/["'<>]/g, '').trim() };
}

// Premier en-tête de citation de type Outlook qui désigne la boutique, et le début de son original ; null si aucun, ou si l'original n'a pas de
// borne lisible. Lignes déjà découpées (\n), espaces déjà normalisés par l'appelant.
export function citationDeLaBoutique(lignes: string[], estBoutique: (adresse: string) => boolean, etendu = true): CitationBoutique | null {
  for (let i = 0; i < lignes.length; i++) {
    const b = blocEntete(lignes, i);
    if (b === null) continue;
    if (!estBoutique(b.adresse)) return null; // premier en-tête : celui d'un tiers, rien n'est récupéré
    const nom = pliee(b.nom);
    for (let k = b.fin; k < lignes.length; k++) {
      const l = lignes[k]!;
      if (l.trim() === '') continue;
      if (borneForte(lignes, k)) return { entete: i, finEntete: b.fin, original: k, adresse: b.adresse };
      if (nom.length >= 3 && pliee(l) === nom) {
        const s = suivanteNonVide(lignes, k);
        if (s !== null && borneForte(lignes, s)) return { entete: i, finEntete: b.fin, original: k, adresse: b.adresse };
      }
      if (/^\s*>/.test(l) || debutHistorique(lignes, k, etendu)) return null;
    }
    return null;
  }
  return null;
}

const FORMULES_AVEC_NOM = [
  'merci', 'merci à vous', 'merci a vous', 'merci infiniment', 'merci bien', 'thanks', 'thank you', 'grazie', 'mille grazie',
  'danke schön', 'cordialement', 'bien cordialement', 'très cordialement', 'tres cordialement', 'cordialement vôtre', 'bien à vous',
  'bien a vous', 'bien à toi', 'sincères salutations', 'salutations distinguées', 'salutations', 'respectueusement',
  'bien amicalement', 'amicalement', 'cdlt', 'slts', 'best regards', 'kind regards', 'regards', 'sincerely',
  'yours sincerely', 'cordialmente', 'saludos cordiales', 'un saludo', 'atentamente', 'distinti saluti',
  'cordiali saluti', 'mit freundlichen grüßen', 'mit freundlichen grussen', 'freundliche grüße', 'viele grüße',
];
const FORMULES_SEULES = [
  'bonne journée', 'bonne journee', 'bonne soirée', 'bonne soiree', 'bonne continuation', 'bonne fin de journée',
  'bonne semaine', 'bon week-end', 'belle journée', "merci d'avance", 'merci d’avance', 'merci beaucoup', 'à bientôt',
  'a bientôt', 'à très bientôt', 'thanks in advance', 'thank you very much', 'have a nice day', 'have a great day',
  'saludos', 'gracias', 'grazie mille', 'buona giornata', 'danke', 'envoyé de mon iphone', 'envoyé de mon ipad',
  'envoyé depuis mon mobile', 'envoyé à partir de', 'envoyé depuis', 'sent from my iphone', 'sent from my ipad',
  'sent from my', 'sent from outlook', 'get outlook for', 'obtenir outlook pour', 'inviato da', 'enviado desde',
  'gesendet von meinem',
];
const ADRESSE_A = '(?:[ \\t]+(?:à|a)[ \\t]+(?:vous|toi|tous|toutes))?';
const FORMULE_AVEC_NOM_RE = new RegExp(`^(?:${alternance(FORMULES_AVEC_NOM)})${ADRESSE_A}`, 'u');
const FORMULE_SEULE_RE = new RegExp(`^(?:${alternance(FORMULES_SEULES)})${ADRESSE_A}`, 'u');
const SUITE_PERMISE_APRES_FORMULE = /^[\s,.!;:\-]*(?:\p{Lu}[\p{L}'’\-]*(?:[ \t]+\p{Lu}[\p{L}'’\-]*){0,2})?[\s.]*$/u;
const SUITE_FORMULE_SEULE = /^[\s,.!;:\-]*$/;

// Retourne l'indice de la ligne de congé (formule de politesse, mobile, « -- »), ou -1.
function indiceSignature(lignes: string[]): number {
  const premiere = lignes.findIndex((l) => l.trim() !== '');
  for (let i = premiere + 1; i < lignes.length; i++) {
    const l = lignes[i].trim();
    if (l === '') continue;
    if (/^--\s?$/.test(l) || /^—{1,3}$/.test(l)) return i;
    const nom = FORMULE_AVEC_NOM_RE.exec(l.toLowerCase().replace(/\s+/g, ' '));
    if (nom && SUITE_PERMISE_APRES_FORMULE.test(l.slice(nom[0].length))) return i;
    const seule = FORMULE_SEULE_RE.exec(l.toLowerCase().replace(/\s+/g, ' '));
    if (seule && (SUITE_FORMULE_SEULE.test(l.slice(seule[0].length)) || /^(envoy|sent|get outlook|obtenir|inviato|enviado|gesendet)/i.test(l))) {
      return i;
    }
  }
  return -1;
}

export function stripSignature(texte: string): string {
  const lignes = versLignes(texte);
  const i = indiceSignature(lignes);
  return nettoyer(i < 0 ? lignes : lignes.slice(0, i));
}

// ---------- collecte des noms connus ----------

export interface SourcesDeNoms {
  from?: Array<string | null | undefined>; // noms affichés des en-têtes (From, Reply-To, To)
  formNom?: string | null;                 // champ « Nom » du formulaire (et équivalents)
  societe?: string | null;                 // raison sociale connue
  texte?: string | null;                   // corps brut, pour la signature avant retrait
}

const FORME_JURIDIQUE_RE = /\b(SARL|SAS|SASU|EURL|SCI|SNC|SA|SRL|SL|GmbH|Ltd|LLC|Inc)\b/;
const LIGNE_DE_NOM_RE = /^\p{Lu}[\p{L}'’\-]*\.?(?:[ \t]+\p{Lu}[\p{L}'’\-]*\.?){0,3}$/u;
const LIGNE_D_ADRESSE_RE = /^\d/;

export function nomsDeSignature(texte: string): string[] {
  const lignes = versLignes(texte);
  const i = indiceSignature(lignes);
  if (i < 0) return [];
  const noms: string[] = [];
  const congé = lignes[i].trim();
  const formule = FORMULE_AVEC_NOM_RE.exec(congé.toLowerCase().replace(/\s+/g, ' '));
  if (formule) {
    const suite = congé.slice(formule[0].length).replace(/^[\s,.!;:\-]+/, '').replace(/[\s.]+$/, '');
    if (suite) noms.push(suite);
  }
  let lignesDeNom = 0;
  let vues = 0;
  for (const brute of lignes.slice(i + 1)) {
    const l = brute.trim();
    if (l === '') continue;
    if (++vues > 6) break;
    if (l.length > 60 || /[@\d]/.test(l) || LIGNE_D_ADRESSE_RE.test(l)) continue;
    if (FORME_JURIDIQUE_RE.test(l)) noms.push(l);
    else if (lignesDeNom < 3 && LIGNE_DE_NOM_RE.test(l)) {
      noms.push(l);
      lignesDeNom++;
    }
  }
  return noms;
}

export function collectNames(sources: SourcesDeNoms): string[] {
  const bruts: string[] = [];
  for (const nom of sources.from ?? []) if (nom && !nom.includes('@')) bruts.push(nom);
  if (sources.formNom) bruts.push(sources.formNom);
  if (sources.societe) bruts.push(sources.societe);
  if (sources.texte) bruts.push(...nomsDeSignature(sources.texte));
  return jetonsDeNoms(bruts);
}

// ---------- anonymisation ----------

export function nomsDesFormules(texte: string): string[] {
  return [
    ...[...texte.matchAll(FORMULE_RE)].map((m) => m[3]),
    ...[...texte.matchAll(FORMULE_VIRGULE_RE)].map((m) => m[3]),
    ...[...texte.matchAll(FORMULE_TITRE_MINUSCULE_RE)].map((m) => m[3]),
    ...[...texte.matchAll(TITRE_NOM_RE)].map((m) => m[1]),
    ...[...texte.matchAll(DECLARATION_RE)].map((m) => m[1]),
  ];
}

export function anonymiserPrecis(texte: string, nomsConnus: string[] = []): string {
  let t = normaliserEspaces(texte).replace(AROBASE_MASQUEE_RE, '@');
  t = remplacerUrls(t);
  t = t.replace(EMAIL_RE, '[EMAIL]');
  t = t.replace(IBAN_RE, (m) => (nombreDeChiffres(m) >= 8 ? '[IBAN]' : m));
  t = t.replace(COMMANDE_AVEC_DIESE_RE, '[COMMANDE]');
  t = t.replace(COMMANDE_CONTEXTE_RE, (_m, marqueur: string, sep: string, liste: string) => `${marqueur}${sep}${liste.replace(NUMERO_COMMANDE_RE, '[COMMANDE]')}`);
  t = t.replace(TEL_INTERNATIONAL_RE, '[TEL]').replace(TEL_FR_RE, '[TEL]');
  t = t.replace(TEL_GROUPES_RE, (m) => {
    const n = nombreDeChiffres(m);
    return n >= 9 && n <= 13 && !ressembleAUneDate(m) ? '[TEL]' : m;
  });
  t = t
    .replace(ADRESSE_NUMERO_AVANT_RE, '[ADRESSE]')
    .replace(ADRESSE_NUMERO_APRES_RE, '[ADRESSE]')
    .replace(ADRESSE_LIEU_DIT_RE, '[ADRESSE]')
    .replace(ADRESSE_ALLEMANDE_RE, '[ADRESSE]');
  t = t.replace(CP_VILLE_RE, '[CP]').replace(CP_RE, '[CP]');
  t = t.replace(SUIVI_RE, '[SUIVI]');

  const regex = regexNoms([...nomsConnus, ...nomsDesFormules(t)]);
  if (regex) t = t.replace(regex, '[NOM]');
  t = t.replace(FORMULE_RE, (_m, salut: string, titres: string) => `${salut}${titres} [NOM]`);
  return t;
}

// ---------- filet de sécurité (dernière étape) ----------
// Les étapes précises ci-dessus connaissent des formes ; le filet masque large, sans liste de noms, et vise un
// sur-ensemble de ce que compte la barrière de fuite (core/leak-check.ts), dont il ne partage aucun détecteur.
// Sa seule dépendance est la liste de mots ordinaires, commune : un mot ordinaire pour l'un l'est pour l'autre.

const MARQUEUR_RE = new RegExp(`\\[${MARQUEURS_EMIS}\\]`, 'g');
const MARQUEURS_UTILES = new Set(['[COMMANDE]', '[SUIVI]']);

const VOIES =
  'rue|avenue|av|bd|boulevard|chemin|all[ée]e|impasse|place|route|quai|square|passage|r[ée]sidence|lotissement|villa|esplanade|street|road|calle|avenida|plaza|via|viale|corso|piazza|paseo|carrer|rua|strada|cours|c/|avda|pza|p\\.zza|pzza|straat|laan';
const VOIES_SURES =
  'rue|avenue|boulevard|chemin|all[ée]e|impasse|quai|street|calle|avenida|plaza|via|viale|corso|piazza|paseo|carrer|rua|strada|c/|avda|pza|p\\.zza|pzza|straat|laan';
const NI_LETTRE = '(?<![\\p{L}\\p{N}])';
const FIN_MOT = '(?![\\p{L}])';

const ADRESSE_LARGE_RE = new RegExp(
  [
    `${NI_LETTRE}\\d{1,4}[a-c]?[ \\t]*,?[ \\t]*(?:bis|ter)?[ \\t]*,?[ \\t]*(?:${VOIES})${FIN_MOT}`,
    `${NI_LETTRE}(?:via|viale|corso|piazza|calle|avenida|plaza|paseo|carrer|rua|strada)${FIN_MOT}\\.?[ \\t]+[^\\n,]{1,60}?[ \\t,]+\\d{1,5}(?![\\p{N}])`,
    '[\\p{L}-]{2,}(?:stra(?:ß|ss)e|str\\.|gasse|weg|platz|allee)[ \\t]*\\d{1,5}',
    `${NI_LETTRE}(?:${VOIES_SURES})${FIN_MOT}\\.?[^\\n.!?]{1,60}?[ \\t,]+(?:n[°º.]?[ \\t]*)?\\d{1,5}(?![\\p{N}])`,
    `${NI_LETTRE}(?:lieu[ -]?dit|hameau)${FIN_MOT}`,
    `${NI_LETTRE}(?:${VOIES})${FIN_MOT}\\.?[^\\n.!?]{0,40}?\\d{4,}(?!\\d)`,
    `(?<!\\d)\\d{4,}(?!\\d)[^\\n.!?]{0,40}?${NI_LETTRE}(?:${VOIES})${FIN_MOT}`,
  ].join('|'),
  'giu',
);

const SEP_POINT = '(?:\\.|[ \\t]+(?:point|dot)[ \\t]+)';
const PARTIE_LOCALE = `(?:\\[NOM\\]|[\\p{L}\\p{N}_%+\\-]+)(?:${SEP_POINT}(?:\\[NOM\\]|[\\p{L}\\p{N}_%+\\-]+))*`;
const SUFFIXES = '(?:com|fr|net|org|eu|be|ch|de|es|it|uk|ca|info|biz|io|co|me|us|nl|pt)';
// « x point y chez z point com », « x at y dot fr » : adresse écrite avec des mots.
const EMAIL_OBFUSQUE_RE = new RegExp(
  `${NI_LETTRE}${PARTIE_LOCALE}[ \\t]+(?:chez|at|arobase)[ \\t]+[\\p{L}\\p{N}\\-]+(?:${SEP_POINT}[\\p{L}\\p{N}\\-]+)*${SEP_POINT}${SUFFIXES}(?![\\p{L}\\p{N}])`,
  'giu',
);

const nbChiffres = (s: string): number => (s.match(/\d/g) ?? []).length;

// Identifiants résiduels : mêmes marqueurs que les étapes précises, motifs plus tolérants.
function masquerIdentifiants(brut: string): string {
  let t = brut;
  for (let passe = 0; passe < 3; passe++) {
    const avant = t;
    t = t
      .replace(EMAIL_OBFUSQUE_RE, '[EMAIL]')
      .replace(/[([][ \t]*(?:at|arobase)[ \t]*[)\]]/giu, '[EMAIL]')
      .replace(/(?<![\p{L}])arobase(?![\p{L}])/giu, '[EMAIL]')
      .replace(/[^\s@]*@\S*/gu, '[EMAIL]')
      .replace(/(?<![\p{L}\p{N}])[A-Za-z]{2}\d{2}[  ]?(?:[A-Za-z0-9][  ]?){11,30}/gu, (m) => (nbChiffres(m) >= 8 ? '[IBAN]' : m))
      .replace(/#[ \t]?\d{4,}/gu, '[COMMANDE]')
      .replace(
        /(?<![\p{L}\p{N}])((?:commande|order|ordine|pedido|bestellung|cmd|num[ée]ro|n[°º])[\s:#.\-]{0,6}(?:(?:de commande|n[°º]|no\.?|num[ée]ro)[\s:#.\-]{0,6})*)\d{4,}/giu,
        '$1[COMMANDE]',
      )
      .replace(/(?<![\p{L}\p{N}])\+?\d(?:[\s.\-()/]{0,4}\d){8,}/gu, (m) => (ressembleAUneDate(m) ? m : '[TEL]'))
      .replace(ADRESSE_LARGE_RE, '[ADRESSE]')
      .replace(/(?<!\d)\d{5}(?!\d)/gu, '[CP]')
      .replace(/(?<![\d,.])\d{4}(?![\d.,])[ \t]+\p{Lu}\p{Ll}[\p{L}'’\-]*/gu, '[CP]')
      .replace(/(?<![\p{L}\p{N}])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}(?![\p{L}\p{N}])/gu, '[SUIVI]');
    if (t === avant) break;
  }
  return t;
}

// Noms captés par les formules (salutation, titre, déclaration) même quand l'étape précise les a laissés
// (nom de moins de 3 lettres, mot de la liste d'exclusion) : le groupe capturé devient [NOM].
const FORMULES_A_MASQUER: Array<[RegExp, number]> = [
  [FORMULE_RE, 3], [FORMULE_VIRGULE_RE, 3], [FORMULE_TITRE_MINUSCULE_RE, 3], [TITRE_NOM_RE, 1], [DECLARATION_RE, 1],
];

function masquerNomsDeFormules(brut: string): { texte: string; masques: number } {
  let t = brut;
  let masques = 0;
  for (let passe = 0; passe < 3; passe++) {
    let change = false;
    for (const [re, groupe] of FORMULES_A_MASQUER) {
      const indicee = new RegExp(re.source, `${re.flags.replace('d', '')}d`);
      let sortie = '';
      let curseur = 0;
      for (const m of t.matchAll(indicee)) {
        const [debut, fin] = (m as RegExpMatchArray & { indices: Array<[number, number]> }).indices[groupe];
        sortie += t.slice(curseur, debut) + '[NOM]';
        curseur = fin;
        masques++;
        change = true;
      }
      t = sortie + t.slice(curseur);
    }
    if (!change) break;
  }
  return { texte: t, masques };
}

interface Mot {
  debut: number; // position dans la ligne
  brut: string;
  coeur: string; // sans ponctuation de bord
  decalage: number; // position du coeur dans brut
  contigu: boolean; // touche un marqueur [NOM] (séparé par des espaces seulement, sans ponctuation de phrase)
}

const COEUR_RE = /^[^\p{L}\p{N}]*(.*?)[^\p{L}\p{N}]*$/su;
const PARTICULE_ELIDEE_RE = /^[dDlL]['’](?=\p{Lu})/u;
// Mots d'une ligne : un marqueur [XXX] sépare deux mots, comme pour la barrière qui le remplace par une espace.
// Une barre oblique sépare aussi (« Clients/Dupont »). « d'Arvor » : la particule élidée reste, le nom est le mot.
function motsDeLigne(ligne: string): Mot[] {
  const mots: Mot[] = [];
  const bornes: Array<[number, number, boolean, boolean]> = [];
  let i = 0;
  let precedentNom = false;
  for (const m of ligne.matchAll(MARQUEUR_RE)) {
    bornes.push([i, m.index, precedentNom, m[0] === '[NOM]']);
    precedentNom = m[0] === '[NOM]';
    i = m.index + m[0].length;
  }
  bornes.push([i, ligne.length, precedentNom, false]);
  for (const [a, b, apresNom, avantNom] of bornes) {
    const segment = [...ligne.slice(a, b).matchAll(/[^ \t/]+/g)];
    segment.forEach((w, n) => {
      const brut = w[0];
      let coeur = COEUR_RE.exec(brut)?.[1] ?? '';
      let decalage = coeur ? brut.indexOf(coeur) : 0;
      const particule = PARTICULE_ELIDEE_RE.exec(coeur);
      if (particule) {
        coeur = coeur.slice(2);
        decalage += 2;
      }
      const contigu = (apresNom && n === 0 && /[\p{L}\p{N}]/u.test(brut))
        || (avantNom && n === segment.length - 1 && /[\p{L}\p{N}]/u.test(brut) && !/[.,;:!?…]$/.test(brut));
      mots.push({ debut: a + w.index, brut, coeur, decalage, contigu });
    });
  }
  return mots;
}

const estCapitale = (m: Mot): boolean => /^\p{Lu}/u.test(m.coeur);
// Non ordinaire pour l'une ou l'autre lecture (celle de la barrière retire seulement certaines ponctuations).
// Un mot composé avec un point (« Brow.X ») est ordinaire si chaque morceau l'est : la barrière ne compte jamais
// un jeton à point interne comme mot capitalisé, ce raccourci ne retire donc rien à ce qu'elle bloque.
const ordinaireComposeAvecPoint = (coeur: string): boolean => {
  if (!coeur.includes('.')) return false;
  const morceaux = coeur.split('.');
  return morceaux.every((x) => x !== '' && estOrdinaire(x));
};
const nonOrdinaire = (m: Mot): boolean =>
  !ordinaireComposeAvecPoint(m.coeur)
  && (!estOrdinaire(m.coeur) || !estOrdinaire(m.brut.replace(/^["«(]+/, '').replace(/[,;:!?"»).]+$/, '')));
const finDePhrase = (brut: string): boolean => /[.!?…][)"»”'’]*$/.test(brut);
const ABREVIATIONS = new Set(['m', 'mme', 'mlle', 'mr', 'mrs', 'ms', 'dr', 'sig', 'sra', 'st', 'ste']);
const A_DES_CARACTERES = /[\p{L}\p{N}]/u;
// « J'ai », « L'adresse », « Pourriez-vous », « Est-ce » : début de phrase ordinaire quand il suit une virgule.
const FORME_DE_PHRASE_RE = /^(?:(?:J|L|D|Qu|C|N|S|M|T)['’]\p{Ll}|\p{L}+(?:-t)?-(?:vous|ce|il|elle|on|nous|ils|elles|je|tu)$)/u;

function debutDePhrase(mots: Mot[], k: number): boolean {
  if (k === 0) return true;
  if (/^\d{1,2}[.)]$/.test(mots[k - 1].brut)) return true; // numérotation
  let j = k - 1;
  while (j >= 0 && !A_DES_CARACTERES.test(mots[j].brut)) j--;
  // Seulement de la ponctuation avant (puce, tiret) : une ligne courte (signature « - Prénom ») n'est pas un début de phrase,
  // une ligne d'au plus trois mots y serait masquée ; une puce suivie d'une vraie phrase reste un début.
  if (j < 0) return A_DES_CARACTERES.test(mots[k].brut) && mots.filter((m) => A_DES_CARACTERES.test(m.brut)).length > 3;
  const p = mots[j];
  if (/^\d{1,2}[.)]$/.test(p.brut) && j === k - 1) return true;
  if (j < k - 1) return finDePhrase(p.brut) && !(/^\p{L}\.$/u.test(p.brut) || ABREVIATIONS.has(p.coeur.toLowerCase()));
  if (!finDePhrase(p.brut)) return false;
  if (/^\p{L}\.$/u.test(p.brut) || ABREVIATIONS.has(p.coeur.toLowerCase())) return false; // « M. Dupont »
  return true;
}

// Mots capitalisés non ordinaires hors début de phrase, paires de tels mots (début de phrase compris),
// mots capitalisés collés à un [NOM], lignes courtes de mots capitalisés : tout devient [NOM].
function masquerNomsDeLigne(ligne: string): { ligne: string; masques: number } {
  const mots = motsDeLigne(ligne);
  if (mots.length === 0) return { ligne, masques: 0 };
  const cap = mots.map((m) => m.coeur !== '' && estCapitale(m) && nonOrdinaire(m));
  const forme = mots.map((m) => FORME_DE_PHRASE_RE.test(m.coeur));
  const paire = (k: number): boolean =>
    (k + 1 < mots.length && cap[k + 1] && !finDePhrase(mots[k].brut)) || (k > 0 && cap[k - 1] && !finDePhrase(mots[k - 1].brut));
  const masque = mots.map((m, k) => {
    if (!cap[k]) return false;
    if (m.contigu) return !forme[k] || paire(k);
    if (!debutDePhrase(mots, k)) return !forme[k] || paire(k);
    return paire(k);
  });
  const avecLettres = mots.filter((m) => A_DES_CARACTERES.test(m.brut));
  if (avecLettres.length >= 1 && avecLettres.length <= 4 && avecLettres.every(estCapitale)) {
    mots.forEach((m, k) => { if (cap[k]) masque[k] = true; });
  }
  let sortie = '';
  let curseur = 0;
  let n = 0;
  mots.forEach((m, k) => {
    if (!masque[k]) return;
    const debut = m.debut + m.decalage;
    sortie += ligne.slice(curseur, debut) + '[NOM]';
    curseur = debut + m.coeur.length;
    n++;
  });
  return { ligne: sortie + ligne.slice(curseur), masques: n };
}

// ---- noms écrits en minuscules après une formule qui présente une personne, pseudos de réseaux ----
const COURANTS = new Set(
  `tres vraiment deja encore toujours jamais rien hier demain urgent desole desolee content contente decu decue deçue
  inquiet inquiete perdu perdue arrive arrivee livre livree recu recue parti partie bloque bloquee cliente client
  pas plus moins bien mal vrai faux normal possible impossible tout toute sorry very really still waiting happy not
  here there already also just only nothing never ever again customer lost late today yesterday tomorrow interested
  interessee interesse allee alle venu venue pret prete certain certaine sure desolé`.split(/\s+/).map((x) => plier(x)),
);
const estCourant = (mot: string): boolean => COURANTS.has(plier(mot));
const MOT_NOM = "[\\p{L}][\\p{L}'’\\-]*";
const JETON_NOM = `(?:\\[NOM\\]|${MOT_NOM})`;
const PRESENTATIONS_FORTES = [
  "je m'appelle", 'je m’appelle', 'je me nomme', 'mon nom est', "mon nom c'est", 'mon nom', 'mon prénom', 'mon prenom',
  'my name is', 'me llamo', 'mi nombre es', 'mi chiamo', 'mi nome è', 'ich heiße', 'ich heisse',
];
const PRESENTATIONS_FAIBLES = [
  ...DECLARATIONS.filter((d) => !PRESENTATIONS_FORTES.includes(d)), "c'est", 'c’est', 'ici',
];
const PRESENTATION_FORTE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${alternance(PRESENTATIONS_FORTES)})(?![\\p{L}])[ \\t]*(?:[:=]|(?:c['’]est|est|is)(?![\\p{L}]))?[ \\t]*(${JETON_NOM}(?:[ \\t]+${JETON_NOM})?)`,
  'gu',
);
const PRESENTATION_FAIBLE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${alternance(PRESENTATIONS_FAIBLES)})(?![\\p{L}])[ \\t]*[:=]?[ \\t]*(${JETON_NOM}[ \\t]+${JETON_NOM})`,
  'gu',
);
const TITRE_MINUSCULE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:madame|mme|monsieur|mlle|mr|mrs|ms|dr|docteur|señora|senora|señor|senor|signora|signor|sig|sra|herr|frau)(?![\\p{L}])\\.?[ \\t]+(${MOT_NOM})`,
  'gu',
);
const PSEUDO_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:instagram|insta|ig|snapchat|snap|tiktok|facebook|pseudo)(?![\\p{L}])[ \\t]*([:=]|(?:c['’]est|est|is)(?![\\p{L}]))?[ \\t]*(@?[\\p{L}\\p{N}][\\p{L}\\p{N}_.]{2,})`,
  'giu',
);

function masquerJetons(groupe: string, exigerTous: boolean): { texte: string; n: number } {
  const jetons = groupe.split(/([ \t]+)/);
  const mots = jetons.filter((x, i) => i % 2 === 0);
  const masquable = (x: string): boolean => x === '[NOM]' || (!estOrdinaire(x) && !estCourant(x));
  if (exigerTous && !mots.every(masquable)) return { texte: groupe, n: 0 };
  let n = 0;
  let arret = false;
  const sortie = jetons.map((x, i) => {
    if (i % 2 === 1 || arret) return x;
    if (x === '[NOM]') return x;
    if (masquable(x)) { n++; return '[NOM]'; }
    arret = true;
    return x;
  });
  return { texte: sortie.join(''), n };
}

function masquerNomsMinuscules(brut: string): { texte: string; masques: number } {
  let masques = 0;
  const remplacer = (re: RegExp, f: (m: RegExpExecArray) => string | null) => {
    brut = brut.replace(re, (...a) => {
      const m = a as unknown as RegExpExecArray;
      return f(m) ?? m[0];
    });
  };
  const dans = (m: RegExpExecArray, groupe: string, nouveau: string): string => {
    const i = m[0].lastIndexOf(groupe);
    return m[0].slice(0, i) + nouveau + m[0].slice(i + groupe.length);
  };
  remplacer(PRESENTATION_FORTE_RE, (m) => {
    const r = masquerJetons(m[1], false);
    masques += r.n;
    return r.n ? dans(m, m[1], r.texte) : null;
  });
  remplacer(PRESENTATION_FAIBLE_RE, (m) => {
    const r = masquerJetons(m[1], true);
    masques += r.n;
    return r.n ? dans(m, m[1], r.texte) : null;
  });
  remplacer(TITRE_MINUSCULE_RE, (m) => {
    if (estOrdinaire(m[1]) || estCourant(m[1])) return null;
    masques++;
    return dans(m, m[1], '[NOM]');
  });
  remplacer(PSEUDO_RE, (m) => {
    const [, separateur, pris] = m as unknown as [string, string | undefined, string];
    const pseudo = pris.replace(/\.+$/, '');
    if (!separateur && !/[_.\d@]/.test(pseudo)) return null;
    if (estOrdinaire(pseudo) || estCourant(pseudo)) return null;
    masques++;
    return dans(m, pseudo, '[NOM]');
  });
  return { texte: brut, masques };
}

// Lignes courtes après la dernière ligne terminée par une ponctuation de fin de phrase (barrière : compterFinDeMessage).
// Une ligne qui porte un marqueur utile ([COMMANDE], [SUIVI]) est réduite à ces marqueurs, sinon elle est retirée.
function retirerFinDeMessage(brut: string): { texte: string; retirees: number; mots: number } {
  const lignes = brut.split('\n');
  const vues = lignes.map((l) => l.replace(MARQUEUR_RE, ' ').trim());
  let dernier = -1;
  vues.forEach((v, i) => { if (v !== '' && /[.!?…:;»")]$/.test(v)) dernier = i; });
  if (dernier < 0) return { texte: brut, retirees: 0, mots: 0 };
  const gardees: string[] = [];
  let retirees = 0;
  let motsRetires = 0;
  lignes.forEach((l, i) => {
    const v = vues[i];
    if (i > dernier && v !== '' && !/^[-*•\d]/.test(v)) {
      const mots = v.split(/[ \t]+/);
      if (mots.length <= 4 && (mots.some((m) => /^\p{Lu}/u.test(m) && !estOrdinaire(m)) || mots.length <= 2)) {
        retirees++;
        motsRetires += mots.length;
        const utiles = (l.match(MARQUEUR_RE) ?? []).filter((m) => MARQUEURS_UTILES.has(m));
        if (utiles.length) gardees.push(utiles.join(' '));
        return;
      }
    }
    gardees.push(l);
  });
  if (!retirees) return { texte: brut, retirees: 0, mots: 0 };
  return { texte: gardees.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, ''), retirees, mots: motsRetires };
}

export interface ResultatFilet {
  texte: string;
  nomsAjoutes: number; // jetons [NOM] ajoutés par le filet
  motsMasques: number; // mots remplacés par [NOM] (hors formules)
  lignesRetirees: number;
  motsRetires: number; // mots des lignes de fin de message retirées
}

// Masquer des mots raccourcit une ligne (elle devient « courte ») et retirer une ligne rapproche deux nombres :
// chaque étape est donc rejouée jusqu'à ce que le texte ne change plus (les étapes ne font que masquer ou retirer).
function masquerNomsDuTexte(brut: string): { texte: string; masques: number } {
  let masques = 0;
  let t = brut;
  for (let passe = 0; passe < 8; passe++) {
    const avant = t;
    t = t
      .split('\n')
      .map((l) => {
        const r = masquerNomsDeLigne(l);
        masques += r.masques;
        return r.ligne;
      })
      .join('\n');
    if (t === avant) break;
  }
  return { texte: t, masques };
}

// libre = true : texte libre (noms, fin de message). libre = 'court' : objet, libellés, catégorie (noms, pas de fin de message).
// libre = false : identifiants seulement.
export type ModeFilet = boolean | 'court';
export function appliquerFilet(texte: string, libre: ModeFilet = true): ResultatFilet {
  let t = normaliserEspaces(texte).replace(/\r\n?/g, '\n').replace(/[\v\f\u0085]/g, ' ');
  let nomsAjoutes = 0;
  let motsMasques = 0;
  let lignesRetirees = 0;
  let motsRetires = 0;
  for (let tour = 0; tour < 8; tour++) {
    const avant = t;
    t = masquerIdentifiants(t);
    const formules = masquerNomsDeFormules(t);
    t = formules.texte;
    nomsAjoutes += formules.masques;
    if (libre) {
      const minuscules = masquerNomsMinuscules(t);
      t = minuscules.texte;
      nomsAjoutes += minuscules.masques;
      motsMasques += minuscules.masques;
      const noms = masquerNomsDuTexte(t);
      t = noms.texte;
      motsMasques += noms.masques;
      nomsAjoutes += noms.masques;
    }
    if (libre === true) {
      const fin = retirerFinDeMessage(t);
      t = fin.texte;
      lignesRetirees += fin.retirees;
      motsRetires += fin.mots;
    }
    if (t === avant) break;
  }
  return { texte: t, nomsAjoutes, motsMasques, lignesRetirees, motsRetires };
}

export function anonymize(texte: string, nomsConnus: string[] = [], libre: ModeFilet = true): string {
  return appliquerFilet(anonymiserPrecis(texte, nomsConnus), libre).texte;
}

// Message d'avant qui portait une pièce jointe (jobs/entree.ts echangesDuFil), lu par la rédaction de l'IA (core/redaction.ts casseADocumenter) : son contenu n'est pas relu.
export const MENTION_PIECE = '(pièce jointe envoyée)';
