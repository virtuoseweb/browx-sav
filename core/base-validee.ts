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
