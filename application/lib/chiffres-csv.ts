// Export CSV de « Mes chiffres » (§K.1 de la spécification) : agrégats seulement, jamais une donnée de cliente. Format lisible par un tableur français :
// UTF-8 avec BOM, séparateur `;`, décimale `,`, dates AAAA-MM-JJ, en-têtes français, fins de ligne CRLF, 5 000 lignes au plus.
// Les cellules sont typées : un nombre reste un nombre (un écart de −12,50 n'est pas du texte) ; seule une cellule TEXTE qui commence par =, +, -, @,
// une tabulation ou un retour est précédée d'une apostrophe, pour qu'un tableur ne l'exécute pas comme une formule.
export const LIGNES_CSV_MAX = 5000;

export interface MontantCsv { centimes: number }
export type CelluleCsv = string | number | MontantCsv | null;

export const montantCsv = (centimes: number): MontantCsv => ({ centimes });

const decimale = (texte: string): string => texte.replace('.', ',');

function nombreCsv(n: number): string {
  return Number.isFinite(n) ? decimale(String(n)) : '';
}

function montant(c: number): string {
  const signe = c < 0 ? '-' : '';
  const a = Math.abs(Math.round(c));
  return `${signe}${Math.floor(a / 100)},${String(a % 100).padStart(2, '0')}`;
}

function texteCsv(t: string): string {
  const protege = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[;"\r\n]/.test(protege) ? `"${protege.replace(/"/g, '""')}"` : protege;
}

function cellule(c: CelluleCsv): string {
  if (c === null) return '';
  if (typeof c === 'number') return nombreCsv(c);
  if (typeof c === 'string') return texteCsv(c);
  return montant(c.centimes);
}

export function versCsv(entetes: readonly string[], lignes: readonly (readonly CelluleCsv[])[]): string {
  const rangs = [entetes.map(texteCsv).join(';'), ...lignes.slice(0, LIGNES_CSV_MAX).map((l) => l.map(cellule).join(';'))];
  return `﻿${rangs.join('\r\n')}`;
}

export const nomFichierCsv = (page: string, plage: { de: string; a: string }): string => `mes-chiffres-${page}-${plage.de}-${plage.a}.csv`;

export function reponseCsv(texte: string, nom: string): Response {
  return new Response(texte, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${nom}"`, 'cache-control': 'no-store' },
  });
}
