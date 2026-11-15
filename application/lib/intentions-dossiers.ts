// Intention classée de chaque demande (lot U5) : lib/fiche-cliente.ts `intentionDeDossier` (décision la plus récente, A sinon B), lue en une requête pour toute
// la liste. Elle donne le sujet d'une demande hors des quatre flux (lib/fiche-cliente.ts `sujetDemandeEquipe`), au lieu de « Demande ».
// DossierResume (store/vue-client.ts) ne la porte pas ; ce lecteur la joint sans toucher au store. Une intention absente reste absente.
import 'server-only';
import { and, inArray } from 'drizzle-orm';
import { decisions } from '../../store/schema.ts';
import { lireSousCategoriesDeDossiers } from '../../store/sous-categories-lues.ts';
import type { SousCategorieLue } from '../../store/sous-categories-lues.ts';
import { SANS_FILTRE, conditionsFile } from '../../store/tableau.ts';
import { base } from './base.ts';
import { intentionDeDossier } from './fiche-cliente.ts';

// `sous` : la ligne de sous_categories du dossier (source (c) du lot « catégorie jamais perdue »), pour que la fiche dise le même sujet que Demandes.
export interface IntentionDeDossier { intention: string | null; sous: SousCategorieLue | null }
export type Intentions = ReadonlyMap<number, IntentionDeDossier>;

export async function intentionsDesDossiers(ids: readonly number[]): Promise<Intentions> {
  const voulus = [...new Set(ids)];
  if (voulus.length === 0) return new Map();
  const lignes = await base().db
    .select({ dossier: decisions.dossierId, a: decisions.intentionA, b: decisions.intentionB, le: decisions.decideLe, motif: decisions.motif })
    .from(decisions)
    .where(and(inArray(decisions.dossierId, voulus), conditionsFile({ ...SANS_FILTRE, routeur: true }))); // routeur seul, hors rejeu (contre-revue U4)
  const par = new Map<number, { a: string | null; b: string | null; le: Date; motif: string }[]>();
  for (const l of lignes) if (l.dossier !== null) par.set(l.dossier, [...(par.get(l.dossier) ?? []), l]);
  const sous = await lireSousCategoriesDeDossiers(base().db, voulus).catch(() => new Map<number, SousCategorieLue>());
  const ids2 = new Set([...par.keys(), ...sous.keys()]);
  return new Map([...ids2].map((id) => [id, { intention: intentionDeDossier(par.get(id) ?? []), sous: sous.get(id) ?? null }]));
}
