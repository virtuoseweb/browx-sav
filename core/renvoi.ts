// RENVOI-SUIVI-1223 (Brow.X, commandes #19387 et #19541, 2026-12-23) : un renvoi est une commande à part chez Futurlog, au n° de la commande suivi de « BIS »
// (`#19387BIS`, puis `BISBIS`, `BIS2`). La commande d'origine y reste annulée ou figée : le colis que la cliente attend est celui du DERNIER renvoi non annulé.
// Fonctions pures, partagées par le passage, l'exécuteur et l'application.
const ANNULEE = 6; // état « annulée » de Futurlog

export const commandeDeBase = (numero: string): string => numero.replace(/^(#?\d+)BIS[BIS\d]*$/i, '$1');

const LIVREE = 90;

// Rend, pour une commande, la clé à lire dans l'index : son dernier renvoi non annulé (`#19387BIS`), ou la commande elle-même.
export function clesSuivies(index: ReadonlyMap<string, readonly { codeEtat: number | null }[]>): (numero: string) => string {
  const renvois = new Map<string, string>();
  for (const [cle, entrees] of index) {
    const base = commandeDeBase(cle);
    if (base === cle || entrees.every((e) => e.codeEtat === ANNULEE)) continue;
    const deja = renvois.get(base);
    if (deja === undefined || cle.length > deja.length || (cle.length === deja.length && cle > deja)) renvois.set(base, cle);
  }
  return (numero) => renvois.get(numero) ?? numero;
}

// Entrées qui disent l'état d'une commande. Renvoyée alors que son premier colis roule encore (ni annulé ni livré) : les deux entrées, le renvoi d'abord ;
// deux colis en route n'ont pas UN état (`etatFuturlog` rend null), le service n'en dit aucun et une personne répond (production, 2026-12-23 : 4 commandes sur 88).
export function entreesSuivies<E extends { codeEtat: number | null }>(index: ReadonlyMap<string, E[]>): (numero: string) => E[] | undefined {
  const suivie = clesSuivies(index);
  return (numero) => {
    const cle = suivie(numero);
    const entrees = index.get(cle);
    if (cle === numero || entrees === undefined) return entrees;
    const premier = index.get(numero) ?? [];
    return premier.some((e) => e.codeEtat !== ANNULEE && e.codeEtat !== LIVREE) ? [...entrees, ...premier] : entrees;
  };
}
