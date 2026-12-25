// Extraction des n° de commande (spec R5) : extracteur strict (qui agit) et extracteur large (qui bloque T6).
import { stripQuoted } from '../anonymize.ts';
import { autreCommandeEvoqueeAnnonce } from './lexiques.ts';
import { corrigerFautes, distanceEdition1, jetons, plier } from './texte.ts';

// Ancres repliées (lettres doublées réduites) ; en, es, it, de depuis le 2026-11-10 (« order », « pedido », « ordine »,
// « Bestellung », « Nr. »). Jamais le « no » espagnol ou italien : il est déjà là pour « n° ».
const ANCRES = [
  'comande', 'comandes', 'cde', 'cmd', 'colis', 'no', 'num', 'numero',
  'order', 'orders', 'pedido', 'pedidos', 'ordine', 'ordini', 'bestelung', 'bestelungen', 'bestelnumer', 'nr',
];

export function chiffres(numero: string): string {
  return numero.replace(/\D/g, '');
}

// Deux n° « voisins » au sens d'une faute de frappe (R6, §12 a ; décision 8 de Simon, 2026-11-16) : même longueur, différents, une seule position
// différente, ou deux positions adjacentes dont les chiffres sont échangés. distanceEdition1 ne couvre pas l'échange (deux positions différentes).
export function chiffresVoisins(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  const diff: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
  if (diff.length === 1) return true;
  const [i, j] = diff as [number, number];
  return diff.length === 2 && j === i + 1 && a[i] === b[j] && a[j] === b[i];
}

export function formaterNumero(c: string): string {
  return `#${chiffres(c)}`;
}

// Ancre à une lettre près (« comande » ne devient « commande » que par le repli ; « comnande » par la distance 1).
function reparerAncres(replie: string): string {
  const js = jetons(replie);
  const corriges = corrigerFautes(js, ['comande', 'comandes', 'numero']);
  return corriges.join(' ');
}

// N° fort ou faible porté après une ancre ou un « # » : « 15 873 » se lit 15873 (espace ordinaire, insécable, fine).
// S'y ajoute le n° annoncé par une formule (numerosAnnonces) ; `contexte` : le message entier (objet et corps), lu par la garde d'autre commande
// de l'annonce (par défaut, le texte lui-même).
// ETAT-SANS-NUMERO-1225 : « Voici où en est votre commande #19545 » est écrit par nous, d'après la seule adresse : dans nos messages comme dans une citation, ce n'est jamais un n°
// donné par la cliente (il ancrerait la commande au tour suivant).
export const NOTRE_ETAT = /Voici[\s>]+où[\s>]+en[\s>]+est[\s>]+votre[\s>]+commande/iu;
const NOTRE_ETAT_ET_NUMERO = new RegExp(`${NOTRE_ETAT.source}[\\s>]+#?\\d{4,7}`, 'giu');
export const sansNotreEtat = (texte: string): string => texte.replace(NOTRE_ETAT_ET_NUMERO, ' ');

export function numerosStricts(brut: string, contexteBrut: string = brut): string[] {
  const texte = sansNotreEtat(brut);
  const contexte = sansNotreEtat(contexteBrut);
  const replie = reparerAncres(plier(texte));
  const trouves: string[] = [];
  const ancre = `(?:${ANCRES.join('|')})`;
  const re = new RegExp(`(?:^| )${ancre} ?#? ?(\\d{2} \\d{3}|\\d{5})(?!\\d)`, 'g');
  const reDiese = /(?:^| )#(\d{5})(?!\d)/g;
  for (const m of replie.matchAll(re)) trouves.push(chiffres(m[1]!));
  for (const m of replie.matchAll(reDiese)) trouves.push(chiffres(m[1]!));
  trouves.push(...numerosAnnonces(texte, contexte));
  return [...new Set(trouves)];
}

// --- Formule d'annonce (2026-11-17) ---
// « mon numéro de commande est 15432 », « order number: 15432 », « mi número de pedido es 15432 », « il numero d'ordine è 15432 »,
// « meine Bestellnummer ist 15432 ». Liste fermée, lue sur le texte brut (deux-points et ponctuation conservés) : un nom de la commande
// au singulier, au plus deux mots de liaison (« numéro », « number », « Nr. », « ID »…), puis un verbe d'état au présent ou un deux-points,
// puis le n° à la forme de la boutique (règle de l'ancre : 5 chiffres ou « 12 345 », « # » ou « n° » permis devant). Rien d'autre entre le
// nom et le n° : ni ponctuation de phrase, ni article, ni négation, ni retour à la ligne. Hors citation (stripQuoted). Au doute, rien :
// le n° reste au seul extracteur large, qui interdit d'agir (exception « n° probable non ancré »).
const ESPACE = '[ \\t\\u00a0\\u202f]';
const NOM_ANNONCE = '(?:commande|cde|cmd|order|pedido|ordine|bestellung|bestellnummer)';
const LIAISON_ANNONCE = '(?:number|nummer|num[eé]ro|n[°º]\\.?|no\\.|nr\\.?|id)';
// « è » seul pour l'italien : « e » sans accent est la conjonction « et ».
const VERBE_ANNONCE = '(?:est|is|es|è|ist|lautet)';
const ANNONCE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}-])${NOM_ANNONCE}(?:${ESPACE}+${LIAISON_ANNONCE}){0,2}` +
    `(?:${ESPACE}*:|${ESPACE}+${VERBE_ANNONCE}(?:${ESPACE}*:)?)${ESPACE}*` +
    `(?:(?:#|n[°º]\\.?|no\\.|nr\\.?)${ESPACE}*)?(\\d{2}${ESPACE}\\d{3}|\\d{5})(?![\\p{L}\\p{N}])`,
  'giu',
);
// Ce qui suit le n° et en fait un autre nombre : suite de chiffres (téléphone, décimale, date, fraction), montant ou unité,
// ville sur la même ligne (code postal). Deux expressions : sous le drapeau « i », \p{Lu} prendrait aussi les minuscules.
const SUITE_NOMBRE = new RegExp(
  `^(?:${ESPACE}*[.,/\\-]?\\d|${ESPACE}*(?:[€$£%]|(?:eur|euros?|usd|chf|dollars?|ttc|ht)(?![\\p{L}\\p{N}])))`,
  'iu',
);
const SUITE_VILLE = /^[ \t  ,]*\p{Lu}[\p{L}'’-]+/u;
// Liste ADMISE des mots entre le début de la phrase et le nom (revue adverse du 2026-11-17) : salutation, politesse, déterminant,
// préposition, liaison, conjonction. Tout autre mot (ordinal « 1ère », « primo », « earlier », élision « l'autre », « CP », « PLZ »,
// « zip », composé « Rechnungsnummer », « d'expédition », nom propre…) refuse : au doute, le n° reste au seul extracteur large.
// Repliés comme le texte (« Hallo » devient « halo », « dell' » devient « del »).
export const AVANT_ADMIS = new Set(
  [
    'bonjour', 'bonsoir', 'salut', 'madame', 'monsieur', 'mesdames', 'messieurs', 'hello', 'hi', 'hey', 'hola', 'buenos', 'buenas', 'dias',
    'tardes', 'buongiorno', 'buonasera', 'salve', 'hallo', 'guten', 'tag', 'morgen', 'abend', 'merci', 'thanks', 'thank', 'you', 'gracias',
    'grazie', 'danke', 'voici', 'here', 'is', 'ecco', 'hier', 'ist', 're', 'oui', 'yes', 'alors', 'pour', 'info', 'team', 'sorry', 'desole',
    'desolee',
    'mon', 'ma', 'le', 'la', 'l', 'my', 'the', 'mi', 'el', 'il', 'mio', 'mia', 'mein', 'meine', 'meiner', 'die', 'der',
    'de', 'd', 'du', 'of', 'del', 'dell', 'di',
    'numero', 'number', 'nummer', 'no', 'nr', 'num', 'id',
    'et', 'and', 'y', 'e', 'und',
  ].map(plier),
);
// Liste ADMISE des mots entre le n° et la fin de sa phrase : politesse seule. Aucune conjonction, aucun pronom, aucun « si » ni « mais » :
// sinon « 15644 et c'est l'ancienne », « 15644, je parle de la première » rouvriraient la classe « autre commande » après le n°.
// Ville en minuscule (« la rochelle », « saint-andré »), parenthèse, tiret, deux-points refusent. Une capitale juste après reste
// refusée (SUITE_VILLE) ; « 15432. Je n'ai rien reçu » est admis (le point devant une capitale finit la phrase).
export const SUITE_ADMISE = new Set(
  [
    'merci', 'beaucoup', 'thanks', 'thank', 'you', 'thx', 'svp', 'sil', 'vous', 'plait', 'please', 'cordialement', 'regards', 'kind', 'best',
    'gracias', 'por', 'favor', 'saludos', 'grazie', 'mille', 'per', 'favore', 'cordiali', 'saluti', 'danke', 'bitte', 'schon', 'mit',
    'freundlichen', 'grussen', 'bonne', 'journee', 'soiree', 'have', 'a', 'nice', 'day',
  ].map(plier),
);
// Abréviations après lesquelles un point ne finit pas la phrase (« tracking no. of my order », « Sendungs-Nr. meiner Bestellung »).
const ABREVIATIONS = new Set(
  ['no', 'nr', 'nro', 'n', 'num', 'nb', 'tel', 'ref', 'art', 'st', 'ste', 'mme', 'mr', 'm', 'dr', 'cf', 'ex', 'env', 'etc', 'nos', 'nrs'].map(plier),
);

// Fin de phrase à la position i de lu (« . » « ! » « ? » « ; » ou ligne vide). Un retour à la ligne simple (« \n », « \r\n ») vaut une espace :
// le texte brut d'un e-mail est souvent coupé à 72-78 colonnes au milieu d'une phrase (revue adverse du 2026-11-17, « Il mio primo\nordine è
// 15644 ») ; seule une ligne vide (paragraphe) ou la fin du texte borne la lecture. Un point ne finit la phrase que suivi de la fin du texte, d'une
// ligne vide ou d'un blanc (retour à la ligne simple compris) puis d'une capitale, et s'il ne suit pas une abréviation : au doute, la phrase
// continue (plus de mots à admettre, donc plus de refus).
const BLANC_OU_LIGNE = '(?:[ \\t\\u00a0\\u202f\\r]|\\n)';
const APRES_POINT_FINAL = new RegExp(`^(?:${BLANC_OU_LIGNE}*$|${ESPACE}*\\r?\\n${ESPACE}*\\r?\\n|${BLANC_OU_LIGNE}+\\p{Lu})`, 'u');
// Le « \n » en i ouvre-t-il une ligne vide ? Seuls des blancs horizontaux (et « \r ») le séparent du « \n » suivant. Lu à rebours
// (debutDePhrase), le premier « \n » d'une ligne vide la borne aussi : la phrase y commence, le second « \n » n'est qu'un blanc.
function ouvreLigneVide(lu: string, i: number): boolean {
  for (let k = i + 1; k < lu.length; k++) {
    if (lu[k] === '\n') return true;
    if (!/[ \t\u00a0\u202f\r]/.test(lu[k]!)) return false;
  }
  return false;
}
function finDePhrase(lu: string, i: number): boolean {
  const c = lu[i]!;
  if (c === '\n') return ouvreLigneVide(lu, i);
  if (c === '!' || c === '?' || c === ';') return true;
  if (c !== '.') return false;
  if (!APRES_POINT_FINAL.test(lu.slice(i + 1))) return false;
  const mot = /[\p{L}°º]+$/u.exec(lu.slice(0, i));
  return !(mot && ABREVIATIONS.has(plier(mot[0])));
}

function debutDePhrase(lu: string, debutNom: number): string {
  for (let i = debutNom - 1; i >= 0; i--) if (finDePhrase(lu, i)) return lu.slice(i + 1, debutNom);
  return lu.slice(0, debutNom);
}

// Suite du n° jusqu'à la fin de sa phrase (finDePhrase) : vide, ou une virgule ou un point facultatifs puis des mots tous dans SUITE_ADMISE.
const BLANC_DEBUT = new RegExp(`^${BLANC_OU_LIGNE}+`, 'u');
function suiteAdmise(suite: string): boolean {
  let fin = suite.length;
  for (let i = 0; i < suite.length; i++) {
    if (finDePhrase(suite, i)) {
      fin = i;
      break;
    }
  }
  const phrase = suite.slice(0, fin);
  const r = phrase.replace(BLANC_DEBUT, '').replace(/^[,.]/, '').replace(BLANC_DEBUT, '');
  if (r !== '' && !/^\p{L}/u.test(r)) return false;
  return jetons(plier(phrase)).every((j) => SUITE_ADMISE.has(j));
}

// Mots qui en font un autre n° (suivi, client, facture, téléphone…), une autre commande (ancienne, précédente, autre…) ou une
// négation. Aucun n'est dans AVANT_ADMIS (test) ; garde de surcroît. Repliés comme le texte.
export const AVANT_REFUSE = new Set(
  [
    'suivi', 'tracking', 'seguimiento', 'spedizione', 'tracciamento', 'sendung', 'sendungsnummer', 'colis', 'parcel', 'paquete', 'pacco', 'paket',
    'facture', 'invoice', 'factura', 'fattura', 'rechnung', 'client', 'cliente', 'customer', 'kunde', 'kunden', 'kundennummer',
    'telephone', 'phone', 'tel', 'telefono', 'telefon', 'postal', 'siret', 'retour', 'return', 'devolucion', 'reso', 'rucksendung',
    'ancienne', 'ancien', 'autre', 'precedente', 'premiere', 'derniere', 'deuxieme', 'seconde', 'nouvelle', 'other', 'another', 'previous',
    'old', 'first', 'last', 'new', 'second', 'otra', 'otro', 'anterior', 'primera', 'ultima', 'nueva', 'altro', 'altra', 'vecchio', 'vecchia',
    'prima', 'ultimo', 'nuovo', 'nuova', 'andere', 'anderen', 'alte', 'alten', 'vorherige', 'erste', 'letzte', 'neue',
    'pas', 'non', 'jamais', 'ni', 'not', 'nicht', 'kein', 'keine', 'nest', 'isnt',
  ].map(plier),
);

// Revue adverse du 2026-11-17, tour 2 : le n° annoncé n'est strict que si le message entier (`contexte`, citation comprise : au doute, plus de
// refus) n'évoque pas une autre commande (autreCommandeEvoqueeAnnonce) ; « Ma commande est 15644. C'était ma première, la nouvelle n'est jamais
// arrivée » n'en donne aucun. Un nom de commande composé par un trait d'union (« re-commande », « re-order ») n'est pas une annonce.
export function numerosAnnonces(texte: string, contexte: string = texte): string[] {
  const lu = stripQuoted(texte);
  const out: string[] = [];
  if (autreCommandeEvoqueeAnnonce(contexte) || autreCommandeEvoqueeAnnonce(lu)) return out;
  for (const m of lu.matchAll(ANNONCE_RE)) {
    const fin = m.index! + m[0].length;
    const suite = lu.slice(fin);
    if (SUITE_NOMBRE.test(suite) || SUITE_VILLE.test(suite) || !suiteAdmise(suite)) continue;
    // Tous les mots entre le début de la phrase (ligne comprise) et le nom : liste admise, jamais un mot refusé.
    const avant = jetons(plier(debutDePhrase(lu, m.index!)));
    if (!avant.every((j) => AVANT_ADMIS.has(j) && !AVANT_REFUSE.has(j))) continue;
    out.push(chiffres(m[1]!));
  }
  return out;
}

// Code postal : cinq chiffres suivis d'un nom de ville (majuscule) ou précédés de « code postal » / « CP ».
function estCodePostal(brut: string, debut: number, fin: number): boolean {
  const avant = brut.slice(Math.max(0, debut - 14), debut);
  if (/(code\s+postal|cp)\s*:?\s*$/i.test(avant)) return true;
  return /^[\s,]*[A-ZÀ-Ý][\p{L}'’-]+/u.test(brut.slice(fin));
}

export function codesPostaux(brut: string): string[] {
  const out: string[] = [];
  for (const m of brut.matchAll(/(?<!\d)(\d{5})(?!\d)/g)) {
    const debut = m.index!;
    if (estCodePostal(brut, debut, debut + 5)) out.push(m[1]!);
  }
  return [...new Set(out)];
}

// Extracteur large : tout groupe de 5 chiffres, ou « 12 345 », hors code postal, SIRET et téléphone.
export function numerosLarges(texte: string): string[] {
  const brut = sansNotreEtat(texte);
  const out: string[] = [];
  const re = /(?<!\d)(\d{2} \d{3}|\d{5})(?!\d)/g;
  for (const m of brut.matchAll(re)) {
    const debut = m.index!;
    const fin = debut + m[1]!.length;
    if (estCodePostal(brut, debut, fin)) continue;
    // téléphone ou SIRET : suite de chiffres et d'espaces d'au moins 10 chiffres autour du groupe
    let a = debut;
    while (a > 0 && /[\d ]/.test(brut[a - 1]!)) a--;
    let b = fin;
    while (b < brut.length && /[\d ]/.test(brut[b]!)) b++;
    if (brut.slice(a, b).replace(/\D/g, '').length >= 10) continue;
    out.push(chiffres(m[1]!));
  }
  return [...new Set(out)];
}

// Liste fermée de formules de politesse retirées avant le test « message réduit à un n° » (R3, première puce).
const POLITESSE = [
  'bonjour', 'bonsoir', 'merci beaucoup', 'merci', 'cordialement', 'bonne journee', 'voici', 'le numero',
  'mon numero', 'numero', 'commande', 'no', 'cest', 'est',
].map(plier); // comparées au texte replié : « bonne journée » devient « bone journe »

// COMMANDE-CONVERSATION-1223 : tout n° écrit, ancré ou non (« mes commandes 28746 et 28747 » : l'extracteur strict ne lit que le premier ; « 28746 » seul, en
// réponse à notre question). Sert à savoir s'il n'y en a qu'un, jamais à agir : la commande est ensuite relue et son adresse comparée.
export function numerosEcrits(texte: string): string[] {
  return [...new Set([...numerosStricts(texte), ...numerosLarges(texte)])].map(formaterNumero);
}

export function retirerPolitesse(texte: string, prenomSignature: string | null): string {
  let t = ` ${plier(texte)} `;
  const liste = [...POLITESSE, ...(prenomSignature ? [plier(prenomSignature)] : [])].sort((a, b) => b.length - a.length);
  for (const f of liste) {
    if (f === '') continue;
    t = t.replace(new RegExp(` ${f}(?= )`, 'g'), ' ');
  }
  return t.replace(/ +/g, ' ').trim();
}

// Message réduit à un n° : exactement un n° de cinq chiffres et rien d'autre une fois la politesse retirée.
export function numeroSeul(texte: string, prenomSignature: string | null): string | null {
  const reste = retirerPolitesse(texte, prenomSignature);
  const m = /^#?(\d{5})$/.exec(reste);
  return m ? m[1]! : null;
}

// Tous les n° de cinq chiffres du texte (R3, deuxième puce : « sans ancre exigée »).
export function numerosNus(texte: string): string[] {
  const out: string[] = [];
  for (const m of plier(texte).matchAll(/(?:^| )#?(\d{5})(?= |$)/g)) out.push(m[1]!);
  return out;
}

// --- Références temporelles (R5) ---

export type EvenementRef = 'commande' | 'expedition' | 'livraison';
export interface ReferenceTemporelle {
  evenement: EvenementRef;
  jours: [number, number]; // intervalle « il y a » en jours
  texte: string;
}

const JOURS_SEMAINE = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

function intervalleJourSemaine(cible: number, aujourdhui: number): [number, number] {
  const d = (aujourdhui - cible + 7) % 7;
  return d === 0 ? [0, 7] : [d, d];
}

const NOMBRES: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };

function evenementDuJeton(j: string): EvenementRef | null {
  if (/^(comande|comandes|comandee|passe|passee|passes)$/.test(j)) return 'commande';
  if (/^(expedie|expediee|expedies|parti|partie|part|partis)$/.test(j)) return 'expedition';
  if (/^(livre|livree|livres)$/.test(j)) return 'livraison';
  return null;
}

// Références (jour de la semaine, « ce matin », « hier », « il y a N jours ou semaines », « tout à l'heure »)
// liées à l'événement que leur verbe désigne : le verbe d'événement le plus proche dans une fenêtre de 4 mots.
// Une référence sans verbe d'événement est ignorée.
export function referencesTemporelles(texte: string, jourSemaineMaintenant: number): ReferenceTemporelle[] {
  const js = jetons(plier(texte));
  const refs: { debut: number; fin: number; jours: [number, number]; texte: string }[] = [];
  for (let i = 0; i < js.length; i++) {
    const j = js[i]!;
    const jsIdx = JOURS_SEMAINE.indexOf(j);
    if (jsIdx >= 0) refs.push({ debut: i, fin: i, jours: intervalleJourSemaine(jsIdx, jourSemaineMaintenant), texte: j });
    else if (j === 'hier') refs.push({ debut: i, fin: i, jours: [1, 1], texte: j });
    else if (j === 'ce' && js[i + 1] === 'matin') refs.push({ debut: i, fin: i + 1, jours: [0, 0], texte: 'ce matin' });
    else if (j === 'tout' && js[i + 1] === 'a' && js[i + 2] === 'lheure') refs.push({ debut: i, fin: i + 2, jours: [0, 0], texte: 'tout a l heure' });
    else if (j === 'il' && js[i + 1] === 'y' && js[i + 2] === 'a') {
      const nbTok = js[i + 3];
      const n = nbTok !== undefined ? (/^\d+$/.test(nbTok) ? Number(nbTok) : (NOMBRES[nbTok] ?? null)) : null;
      const unite = js[i + 4];
      if (n !== null && unite && /^(jour|jours|semaine|semaines)$/.test(unite)) {
        const jours = unite.startsWith('semaine') ? n * 7 : n;
        refs.push({ debut: i, fin: i + 4, jours: [jours, jours], texte: `il y a ${nbTok} ${unite}` });
      }
    }
  }
  const resultat: ReferenceTemporelle[] = [];
  for (const r of refs) {
    let meilleur: { ev: EvenementRef; dist: number } | null = null;
    for (let k = 0; k < js.length; k++) {
      if (k >= r.debut && k <= r.fin) continue;
      const dist = k < r.debut ? r.debut - k : k - r.fin;
      if (dist > 4) continue;
      const ev = evenementDuJeton(js[k]!);
      if (ev && (!meilleur || dist < meilleur.dist)) meilleur = { ev, dist };
    }
    if (meilleur) resultat.push({ evenement: meilleur.ev, jours: r.jours, texte: r.texte });
  }
  return resultat;
}

export { distanceEdition1 };

// MODELES-MANQUANTS-1202 (point 3, décision 30 de Simon du 2026-12-02) : référence de commande d'une autre enseigne, écrite juste après une ancre de commande
// (« commande », « order », « achat », suivis au plus de « n° », « numéro », « number » ou « : » ; un « # » appartient à la référence), qui n'a pas la forme d'un n° Brow.X (# et
// 5 chiffres) : lettres et 4 à 9 chiffres mêlés, 6 à 9 chiffres seuls, ou # et 3 à 4 chiffres. Jamais 10 chiffres et plus (téléphone, n° de suivi, SIRET).
// Positive et fermée : sans ancre, aucune référence ; une ancre suivie d'un mot (« commande de 200 € ») n'en donne aucune.
const ANCRE_ETRANGERE = /(?<![\p{L}\d])(?:commande|order|achat)\s*(?:(?:n°|no\.?|nr\.?|num[ée]ro|number)\s*)?:?\s*(#?[A-Za-z0-9][A-Za-z0-9-]*)/giu;
export function referenceEtrangere(texte: string): boolean {
  for (const m of stripQuoted(texte).matchAll(ANCRE_ETRANGERE)) {
    const brut = m[1]!;
    const corps = brut.replace(/^#/, '');
    const nb = corps.replace(/\D/g, '').length;
    if (nb === 0 || nb >= 10) continue;
    if (/[A-Za-z]/.test(corps) ? nb >= 4 : (/^\d{6,9}$/.test(corps) || (brut.startsWith('#') && /^\d{3,4}$/.test(corps)))) return true;
  }
  return false;
}
