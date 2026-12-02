// Produits nommés dans un message (base de connaissance, H12 d, 5.1) : identification par les titres des fiches produit (store/connaissance.ts titresProduits).
// Module pur, sans appel de modèle : lu par core/connaissance-reponse.ts (candidates) et par le passage (COLIS-BLOQUE-RUPTURE-1202, fait « stock du produit »),
// qui n'importe jamais la réponse tirée de la base (jobs/passage-connaissance.test.ts).
import { plier } from './anonymize.ts';
import { motsPlies } from './connaissance-controle.ts';

// Produits dont tous les mots significatifs du titre, pliés, figurent dans le texte plié ; le plus long l'emporte ; trois au plus.
export function produitsNommes(texte: string, titres: readonly { produitId: number; titre: string }[]): number[] {
  const mots = new Set(plier(texte.normalize('NFKC')).match(/[\p{L}\p{N}]+/gu) ?? []);
  return titres
    .map((t) => ({ id: t.produitId, sig: motsPlies(t.titre, 50) }))
    .filter((t) => t.sig.length > 0 && t.sig.every((m) => mots.has(m)))
    .sort((a, b) => b.sig.length - a.sig.length || a.id - b.id)
    .map((t) => t.id)
    .filter((id, i, l) => l.indexOf(id) === i)
    .slice(0, 3);
}
