// Extraction des n° de commande (spec R5) : extracteur strict (qui agit) et extracteur large (qui bloque T6).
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
export function numerosStricts(texte: string): string[] {
  const replie = reparerAncres(plier(texte));
  const trouves: string[] = [];
  const ancre = `(?:${ANCRES.join('|')})`;
  const re = new RegExp(`(?:^| )${ancre} ?#? ?(\\d{2} \\d{3}|\\d{5})(?!\\d)`, 'g');
  const reDiese = /(?:^| )#(\d{5})(?!\d)/g;
  for (const m of replie.matchAll(re)) trouves.push(chiffres(m[1]!));
  for (const m of replie.matchAll(reDiese)) trouves.push(chiffres(m[1]!));
  return [...new Set(trouves)];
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
export function numerosLarges(brut: string): string[] {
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
