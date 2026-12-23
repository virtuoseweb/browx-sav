// Lecture des champs des formulaires de litige (LITIGES-FUTURLOG-1222), côté serveur : tout est relu et validé ici, jamais cru du navigateur.
import { montantSaisi } from '../../core/remboursement.ts';
import { FORMAT_TICKET_LITIGE, MONTANT_LITIGE_MAX } from '../../core/litiges.ts';

export const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v.trim() : '';
};

// Vide : pas de montant. Illisible, nul ou démesuré : refusé.
export function montantFacultatif(saisi: string): { ok: true; centimes: number | null } | { ok: false } {
  if (saisi === '') return { ok: true, centimes: null };
  const c = montantSaisi(saisi);
  return c === null || c > MONTANT_LITIGE_MAX ? { ok: false } : { ok: true, centimes: c };
}

// Montant reçu : zéro permis (réglé sans argent).
export const montantRecu = (saisi: string): number | null => (/^0(?:[.,]0{1,2})?\s*€?$/.test(saisi) ? 0 : montantSaisi(saisi));

export function ticketFacultatif(saisi: string): { ok: true; ticket: string | null } | { ok: false } {
  if (saisi === '') return { ok: true, ticket: null };
  return FORMAT_TICKET_LITIGE.test(saisi) ? { ok: true, ticket: saisi } : { ok: false };
}
