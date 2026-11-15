// Lot « Lecture du fil » : texte propre et citation, e-mail d'origine de la boutique. Fonctions pures, lues côté serveur (la page prépare le fil).
// Le texte d'un message est brut (jamais du HTML) : la citation se reconnaît à son en-tête (« Le … a écrit : », « On … wrote: », « El … escribió: »,
// « Am … schrieb: », « Il … ha scritto: », même règle que le routeur, core/anonymize.ts) et aux lignes « > ». Pas de bloc gmail_quote : le
// connecteur ne garde que du texte (connectors/gmail.ts). Seule une citation FINALE est séparée (tout ce qui suit son début est cité) : un texte
// non cité écrit après elle reste dans le message, rien n'est caché ni perdu.
import { debutHistorique, enteteCitationA } from '../../core/anonymize.ts';
import type { AuteurMessage, MessageDeLaConversation, MessageLu } from './conversation.ts';

export interface TexteSepare { propre: string; cite: string | null }

const estCitee = (l: string): boolean => /^\s*>/.test(l);
const sansMarque = (l: string): string => l.replace(/^[ \t]*(?:>[ \t]?)+/, '');
const assembler = (ls: string[]): string => ls.map((l) => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();

export function separerCitation(texte: string): TexteSepare {
  const lignes = texte.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lignes.length; i++) {
    if (!estCitee(lignes[i]!) && !debutHistorique(lignes, i)) continue;
    const suffixe = lignes.slice(i);
    const premiere = suffixe.findIndex(estCitee);
    if (premiere >= 0 && suffixe.slice(premiere).some((x) => x.trim() !== '' && !estCitee(x))) continue;
    const propre = assembler(lignes.slice(0, i));
    const cite = assembler(suffixe.map(sansMarque));
    return propre === '' || cite === '' ? { propre: texte, cite: null } : { propre, cite };
  }
  return { propre: texte, cite: null };
}

// Date et expéditeur lus dans la ligne d'en-tête de citation. L'heure est celle de la boîte de la personne qui cite : elle n'est pas convertie.
export interface EnteteCitation { jour: number; mois: number; annee: number | null; heure: number | null; minute: number | null; expediteur: string | null; adresse: string | null }

const MOIS: Record<string, number> = {};
[
  'janv janvier jan january januar ene enero gen gennaio', 'fevr fevrier feb february februar febrero febbraio', 'mar mars march marz marzo',
  'avr avril apr april abr abril aprile', 'mai may mayo mag maggio', 'juin jun june juni junio giu giugno', 'juil juillet jul july juli julio lug luglio',
  'aout aug august ago agosto', 'sept sep september septiembre set sett settembre', 'oct october oktober octubre ott ottobre',
  'nov november noviembre', 'dec december dez dezember dic diciembre dicembre',
].forEach((mots, i) => { for (const m of mots.split(' ')) MOIS[m] = i + 1; });
const MOTIF_MOIS = Object.keys(MOIS).sort((a, b) => b.length - a.length).join('|');
const plie = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const JOUR_MOIS_AN = new RegExp(`(?<!\\d)(\\d{1,2})(?:er|st|nd|rd|th|º)?\\.?\\s+(?:de\\s+)?(${MOTIF_MOIS})\\.?,?\\s+(?:de\\s+)?(\\d{4})(?!\\d)`);
const MOIS_JOUR_AN = new RegExp(`(?<![a-z])(${MOTIF_MOIS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`);
const NUMERIQUE = /(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/;
const HEURE = /(?<!\d)(\d{1,2})[:h](\d{2})(?:\s?([ap])\.?m\.?)?(?!\d)/;

export function lireEntete(ligneEntete: string): EnteteCitation | null {
  const brut = ligneEntete.replace(/\s+/g, ' ').trim();
  const p = plie(brut);
  let jour: number; let mois: number; let annee: number;
  let m = JOUR_MOIS_AN.exec(p);
  if (m) { jour = Number(m[1]); mois = MOIS[m[2]!]!; annee = Number(m[3]); } else if ((m = MOIS_JOUR_AN.exec(p))) {
    jour = Number(m[2]); mois = MOIS[m[1]!]!; annee = Number(m[3]);
  } else if ((m = NUMERIQUE.exec(p))) { jour = Number(m[1]); mois = Number(m[2]); annee = Number(m[3]); } else return null;
  if (jour < 1 || jour > 31 || mois < 1 || mois > 12) return null;
  const h = HEURE.exec(p.slice(m.index + m[0].length));
  let heure: number | null = null; let minute: number | null = null;
  if (h) {
    heure = Number(h[1]); minute = Number(h[2]);
    if (h[3] === 'p' && heure < 12) heure += 12;
    if (h[3] === 'a' && heure === 12) heure = 0;
    if (heure > 23 || minute > 59) { heure = null; minute = null; }
  }
  let expediteur: string | null = null;
  const chevron = brut.indexOf('<');
  if (chevron > 0) {
    const avant = brut.slice(0, chevron);
    const t = [...avant.matchAll(new RegExp(HEURE.source, 'gi'))].pop();
    const nom = (t ? avant.slice((t.index ?? 0) + t[0].length) : avant.slice(avant.lastIndexOf(',') + 1)).replace(/^[\s,"']+|[\s,"']+$/g, '');
    if (nom !== '' && nom.length <= 80) expediteur = nom;
  }
  const a = /<([^<>\s]+@[^<>\s]+)>/.exec(brut);
  return { jour, mois, annee, heure, minute, expediteur, adresse: a === null ? null : a[1]!.toLowerCase() };
}

// En-tête de la citation la plus profonde d'un texte cité (la dernière rencontrée, donc la plus ancienne) ; null : aucun en-tête lisible.
export function enteteLaPlusAncienne(cite: string): EnteteCitation | null {
  const lignes = cite.split('\n').map(sansMarque);
  let trouve: EnteteCitation | null = null;
  for (let i = 0; i < lignes.length; i++) {
    const n = enteteCitationA(lignes, i);
    if (n > 0) trouve = lireEntete(lignes.slice(i, i + n).join(' ')) ?? trouve;
  }
  return trouve;
}

// Nature d'un e-mail de la boutique, par indices fermés ; facture avant expédition avant confirmation.
export type NatureOrigine = 'facture' | 'expedition' | 'confirmation' | 'inconnue';
export function natureOrigine(texte: string): NatureOrigine {
  const p = plie(texte.slice(0, 20_000));
  if (/\b(factura|facture|invoice|rechnung|fattura)\b|template_type(=|%3d)invoice/.test(p)) return 'facture';
  if (/\b(expedi\w*|shipped|shipping confirmation|ha sido enviado|versandt|spedito)\b/.test(p)) return 'expedition';
  if (/confirmation de commande|order confirmation|confirmacion de (tu )?pedido|bestellbestatigung|conferma (dell )?ordine|merci pour (votre|ta) commande|gracias por tu pedido|thank you for your order/.test(p)) return 'confirmation';
  return 'inconnue';
}

// Fil de l'équipe : l'e-mail d'origine quand le premier message de la boîte en cite un (rien ne le précède dans la conversation : ce qu'il cite
// vient d'ailleurs, facture, confirmation ou expédition de la boutique), puis chaque message avec son texte propre et sa citation. Le premier
// message ne repose pas sa citation sous lui : l'élément d'origine la porte en entier (aucun doublon, rien de perdu). L'élément d'origine est
// daté de son en-tête (heure non convertie), jamais après le message qui le cite : il reste le premier du fil.
export type ElementFil<M> =
  | { genre: 'origine'; le: Date; nature: NatureOrigine; entete: EnteteCitation | null; texte: string; par: AuteurMessage['de'] }
  | { genre: 'message'; m: MessageDeLaConversation<M>; propre: string; cite: string | null };

// « E-mail de la boutique » seulement si l'expéditeur cité n'est ni l'un des auteurs du fil ni une adresse connue du dossier (`connue` : la
// demandeuse, notre boîte) : la cliente qui cite son propre e-mail, ou notre message qui cite le sien, n'a pas répondu à la boutique. Les mots
// « facture » ou « expédié » écrits par la cliente ne suffisent pas.
export function filAvecOrigine<M extends MessageLu & { texte: string }>(
  messages: MessageDeLaConversation<M>[], connue: (adresse: string) => boolean = () => false,
): ElementFil<M>[] {
  const out: ElementFil<M>[] = [];
  const auteurs = new Set(messages.map((m) => m.message.adresse.trim().toLowerCase()));
  const participant = (a: string | null): boolean => a !== null && (auteurs.has(a) || connue(a));
  messages.forEach((m, i) => {
    const s = separerCitation(m.message.texte);
    if (i === 0 && s.cite !== null) {
      const entete = enteteLaPlusAncienne(s.cite);
      const date = entete?.annee != null ? Date.UTC(entete.annee, entete.mois - 1, entete.jour, entete.heure ?? 0, entete.minute ?? 0) : null;
      const le = new Date(date !== null && date < m.message.date ? date : m.message.date - 1);
      out.push({ genre: 'origine', le, nature: participant(entete?.adresse ?? null) ? 'inconnue' : natureOrigine(s.cite), entete, texte: s.cite, par: m.auteur.de });
      out.push({ genre: 'message', m, propre: s.propre, cite: null });
    } else out.push({ genre: 'message', m, propre: s.propre, cite: s.cite });
  });
  return out;
}
