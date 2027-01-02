// Base de connaissance validée lue d'un coup (COPILOTE-1218, idée 5 de l'audit IA, « ok » de Brow.X du 2026-12-18) : toutes les fiches que l'équipe a
// vérifiées (même règle que la recherche : store/connaissance.ts fichesValidees), rendues en un bloc stable, par id croissant, sans source ni lien.
// Ce bloc va dans la consigne système, derrière un point de cache : un passage le paie une fois, les appels suivants le relisent en cache.
// Lu par le brouillon préparé (core/reponse-prete.ts) et par la retouche (core/retouche.ts) ; jamais par un envoi qui part seul.
// Sans lien ni adresse : une source recopiée ferait refuser le brouillon par le filtre (core/filtre-texte-ia.ts). Le texte des fiches est
// écrit ou validé par l'équipe ; il reste délimité et neutralisé comme une donnée.

export interface FicheValidee { id: number; sujet: string; produitTitre: string | null; question: string; reponse: string }

export const BASE_VALIDEE_MAX_CARACTERES = 120_000; // ≈ 30 000 jetons : borne de coût, les fiches les plus anciennes d'abord au-delà
export const FICHES_VALIDEES_MAX = 800; // BASE-NON-VALIDEE-1221 : fiches « À vérifier » comprises ; la borne de taille décide

const LIEN = /https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.-]+/gi;
const BALISE = /<\s*\/?\s*[a-z_][\w-]*[^>]*>/gi;
const propre = (t: string): string => t.normalize('NFC').replace(LIEN, '[lien retiré]').replace(BALISE, ' ').replace(/[ \t]+/g, ' ').trim();

export function rendreFiche(f: FicheValidee): string {
  const sujet = `${propre(f.sujet)}${f.produitTitre ? ` ; produit : ${propre(f.produitTitre)}` : ''}`;
  return `[F${f.id}] ${sujet}\nQuestion : ${propre(f.question)}\nRéponse : ${propre(f.reponse)}`;
}

// Bloc stable : même liste, même texte, donc même cache. Null quand aucune fiche n'est validée (aucun bloc, aucun point de cache de plus).
// BASE-NON-VALIDEE-1221 : l'ordre reçu est la priorité (vérifiées d'abord, store/connaissance.ts fichesValidees) : sous la borne, une fiche trop longue
// est sautée, pas la suite ; le bloc rendu reste trié par id (même liste, même texte, même cache).
export function blocBaseValidee(fiches: readonly FicheValidee[], max = BASE_VALIDEE_MAX_CARACTERES): { texte: string; ids: number[] } | null {
  const retenues: { id: number; m: string }[] = [];
  let taille = 0;
  for (const f of fiches.slice(0, FICHES_VALIDEES_MAX)) {
    const m = rendreFiche(f);
    if (taille + m.length + 2 > max) continue;
    retenues.push({ id: f.id, m });
    taille += m.length + 2;
  }
  retenues.sort((a, b) => a.id - b.id);
  const morceaux = retenues.map((r) => r.m);
  const ids = retenues.map((r) => r.id);
  if (morceaux.length === 0) return null;
  return {
    texte: [
      '<base_validee>',
      "Fiches de la base de connaissance de Brow.X (fiches de l'équipe et fiches produits de la boutique). Sers-t'en pour répondre aux questions sur les produits, l'utilisation, les commandes et les règles du service. N'invente rien qui n'y figure pas et ne cite jamais le numéro d'une fiche.",
      '',
      morceaux.join('\n\n'),
      '</base_validee>',
    ].join('\n'),
    ids,
  };
}

// Fiches proches de la consigne et du message de la cliente : mots de quatre lettres et plus en commun, les plus proches d'abord. Aucune : aucune fiche envoyée.
export const FICHES_RETOUCHE_MAX = 12;
const MOTS_VIDES = new Set(['bonjour', 'merci', 'votre', 'vous', 'nous', 'avec', 'pour', 'dans', 'cette', 'elle', 'dites', 'dire', 'mais', 'plus', 'tout', 'sont', 'etre', 'avoir', 'fait', 'faire', 'bien', 'leur', 'notre', 'sera', 'peut', 'quand', 'comme', 'cordialement', 'brow', 'commande', 'message', 'reponse', 'produit', 'produits', 'faut', 'etes', 'avez', 'suis', 'elles', 'aussi', 'alors', 'donc']);
const motsUtiles = (t: string): string[] => (t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((m) => !MOTS_VIDES.has(m)).map((m) => m.replace(/(?:es|s|x)$/, ''));
export function fichesProches<F extends { question: string; reponse: string; sujet: string; produitTitre: string | null }>(fiches: readonly F[], consigne: string, message: string, max = FICHES_RETOUCHE_MAX): F[] {
  const deConsigne = new Set(motsUtiles(consigne));
  const duMessage = new Set(motsUtiles(message));
  if (deConsigne.size === 0 && duMessage.size === 0) return [];
  return fiches.map((f, rang) => {
    const titre = new Set(motsUtiles(`${f.question} ${f.sujet} ${f.produitTitre ?? ''}`));
    const corps = new Set(motsUtiles(f.reponse));
    let note = 0;
    for (const m of deConsigne) note += titre.has(m) ? 6 : corps.has(m) ? 2 : 0;
    for (const m of duMessage) note += titre.has(m) ? 2 : corps.has(m) ? 0.5 : 0;
    return { f, note, rang };
  }).filter((x) => x.note >= 2).sort((a, b) => b.note - a.note || a.rang - b.rang).slice(0, max).map((x) => x.f);
}

// FICHES-DU-PRODUIT-0102 (demande 1001) : le bloc stable tient 202 fiches sur 614 (2027-01-02), presque aucune fiche produit : celle du produit dont la cliente parle
// manquait au brouillon. Fiches produits dont le titre partage au moins deux mots avec ses messages, hors du bloc stable. Un mot rare dans le catalogue (une gamme) compte plus
// qu'un mot courant (« cils »), et un titre presque entier plus qu'un titre à peine touché ; la marque, premier mot
// du titre, compte triple quand elle l'a écrite. Titres seuls : le corps des fiches et la question, la même pour toutes, sont du bruit.
export const FICHES_PRODUIT_MAX = 6;
export function fichesDuProduit<F extends FicheValidee>(fiches: readonly F[], messages: string, dejaLues: readonly number[] = [], max = FICHES_PRODUIT_MAX): F[] {
  const dits = new Set(motsUtiles(messages));
  const titres = fiches.filter((f) => f.produitTitre !== null).map((f) => ({ f, mots: [...new Set(motsUtiles(f.produitTitre!))] }));
  const frequence = new Map<string, number>();
  for (const x of titres) for (const m of x.mots) frequence.set(m, (frequence.get(m) ?? 0) + 1);
  const poids = (mots: readonly string[]): number => mots.reduce((n, m) => n + Math.log(1 + titres.length / frequence.get(m)!), 0);
  const lues = new Set(dejaLues);
  return titres.map(({ f, mots }) => {
    const communs = mots.filter((m) => dits.has(m));
    const marque = motsUtiles(/\p{L}+/u.exec(f.produitTitre!)?.[0] ?? '')[0];
    return { f, communs: communs.length, note: communs.length === 0 ? 0 : (marque !== undefined && dits.has(marque) ? 3 : 1) * poids(communs) ** 2 / poids(mots) };
  }).filter((x) => x.communs >= 2 && !lues.has(x.f.id)).sort((a, b) => b.note - a.note || a.f.id - b.f.id).slice(0, max).map((x) => x.f);
}
