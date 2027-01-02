// Fiche produit Shopify → information de la base (H12 c, conception `connaissance.md` §4.1). Pur : ni base, ni réseau, ni IA.
// La réponse est bornée à REPONSE_MAX par le code (description coupée à la dernière phrase entière qui tient), jamais par le CHECK.
// Aucun prix ni stock : le connecteur ne les lit pas.
import { createHash } from 'node:crypto';
import { ligneEcrivable, QUESTION_MAX, REPONSE_MAX, SUJET_MAX, TITRE_PRODUIT_MAX, TITRE_SOURCE_MAX, urlHttps } from './connaissance-controle.ts';
import type { Source } from './connaissance-controle.ts';

// Forme lue par connectors/shopify-fiches.ts (recopiée ici pour que core n'importe pas les connecteurs).
export interface FicheSource {
  produitId: number;
  titre: string;
  type: string | null;
  marque: string | null;
  urlEnLigne: string | null;
  description: string;
  utilisation?: string; // rubrique « Utilisation » de la page produit, lignes séparées par « \n »
  variantes: string[];
  declinaisonsTronquees: boolean;
}

export interface InformationDeFiche {
  produitId: number;
  sujet: string;
  produitTitre: string;
  produitEnLigne: boolean;
  question: string;
  reponse: string;
  sources: Source[];
  empreinteFiche: string;
}

const AUTRES = 'et d’autres déclinaisons';
const long = (t: string): number => [...t].length;
const couper = (t: string, n: number): string => [...t].slice(0, n).join('');
const espaces = (t: string): string => t.replace(/\s+/g, ' ').trim();

// Plus longue suite de phrases entières qui tient dans `n` signes ; aucune phrase entière ne tient : chaîne vide (jamais une phrase coupée).
export function phrasesQuiTiennent(texte: string, n: number): string {
  if (long(texte) <= n) return texte;
  const phrases = texte.match(/[^.!?…]+[.!?…]+["»”)]?\s*|[^.!?…]+$/gu) ?? [];
  let r = '';
  for (const p of phrases) {
    if (long(r + p) > n) break;
    r += p;
  }
  return r.trim();
}

// UTILISATION-FICHE-0102 (demande 1001 : temps de pose publiés sur la page du produit, absents de la base) : la rubrique « Utilisation » passe avant la
// description, coupée à une ligne entière (ses lignes n'ont souvent pas de point) ; une première ligne trop longue, à une phrase entière.
export const UTILISATION_MAX = 1200;
export function lignesQuiTiennent(texte: string, n: number): string {
  const lignes: string[] = [];
  for (const l of texte.split('\n')) {
    if (long([...lignes, l].join('\n')) > n) break;
    lignes.push(l);
  }
  return lignes.length > 0 ? lignes.join('\n') : phrasesQuiTiennent(texte.split('\n')[0]!, n);
}

// Liste des déclinaisons dans `n` signes : on retire des titres par la fin et on ajoute « et d'autres déclinaisons » (rien n'est tronqué en silence).
function declinaisons(variantes: readonly string[], tronquees: boolean, n: number): string {
  if (variantes.length === 0) return '';
  for (let k = variantes.length; k >= 1; k--) {
    const partielle = k < variantes.length || tronquees;
    const t = `Déclinaisons : ${variantes.slice(0, k).join(', ')}${partielle ? `, ${AUTRES}` : ''}.`;
    if (long(t) <= n) return t;
  }
  return '';
}

export function informationDeFiche(f: FicheSource, luLe: Date): InformationDeFiche {
  const titre = couper(espaces(f.titre), TITRE_PRODUIT_MAX);
  const marque = f.marque === null ? '' : `Marque : ${espaces(f.marque)}.`;
  const description = espaces(f.description);
  const variantes = f.variantes.map(espaces).filter((v) => v !== '');
  // Ordre de priorité : la marque, les déclinaisons (au plus 600 signes), l'utilisation (au plus UTILISATION_MAX), puis la description dans ce qui reste.
  const decl = declinaisons(variantes, f.declinaisonsTronquees, 600);
  const source = (f.utilisation ?? '').split('\n').map(espaces).filter((l) => l !== '' && ligneEcrivable(l)).join('\n');
  const tenue = source === '' ? '' : lignesQuiTiennent(source, UTILISATION_MAX);
  const utilisation = tenue === '' ? '' : `Utilisation :\n${tenue}\n`;
  const reste = REPONSE_MAX - long(marque) - long(decl) - 2 - (utilisation === '' ? 0 : long(utilisation) + 1);
  const corps = phrasesQuiTiennent(description, Math.max(0, reste));
  const reponse = [marque, utilisation, corps, decl].filter((x) => x !== '').join(' ').replace(/\n +/g, '\n').trim() || `Fiche du produit ${titre}.`;
  const question = `Que contient et à quoi sert ${couper(titre, QUESTION_MAX - 40)} ?`;
  const url = f.urlEnLigne !== null && urlHttps(f.urlEnLigne) ? f.urlEnLigne : null;
  const sources: Source[] = [{ type: 'shopify', url, titre: couper(titre, TITRE_SOURCE_MAX), lu_le: luLe.toISOString() }];
  const empreinteFiche = createHash('sha256')
    .update(JSON.stringify([titre, f.type, f.marque, description, variantes, f.declinaisonsTronquees, url, ...(source === '' ? [] : [source])]))
    .digest('hex');
  return {
    produitId: f.produitId, sujet: couper(f.type === null || f.type.trim() === '' ? 'Produit' : espaces(f.type), SUJET_MAX), produitTitre: titre,
    produitEnLigne: url !== null, question, reponse, sources, empreinteFiche,
  };
}
