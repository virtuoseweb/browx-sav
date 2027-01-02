// REPONSES-GESTES-1225 (Simon, 2026-12-25 : « construis les réponses types et associe les actions prises depuis à confirmer à des tickets ou à des réponses clients ») : à chaque geste
// conseillé, la réponse type qui le dit à la cliente, posée dans « Répondre » d'À confirmer, et l'endroit où le faire. Texte de Réponses types (modifiable par l'équipe), rempli avec
// le n° de commande ; rien ne part sans le clic d'une personne. Le remboursement a son propre formulaire (lib/reponse-remboursement.ts).
import type { Db } from '../../store/db.ts';
import { contenuActif } from '../../store/modeles.ts';
import { DOSSIER_MODELES_APP } from './dossier-modeles.ts';
import { NOM_MODELE } from './modeles.ts';

export const REPONSE_DU_GESTE: Readonly<Record<string, string>> = { facture: 'T197', renvoi: 'T196', modification_adresse: 'T198', annulation: 'T199', ticket_transporteur: 'T2' };
export interface ReponseType { code: string; nom: string; texte: string }

const SUJET_GESTE: Readonly<Record<string, string>> = { facture: 'facture', annulation: 'annulation', modification: 'modification_adresse' };
// Le geste à dire en premier : celui que le passage a conseillé, sinon celui du sujet ; null : aucun texte posé, la personne écrit.
// FACTURE-PREPAREE-1228 (#19988) : les deux lectures se partageaient entre « facture » et « modification » ; l'étiquette « facture » suffit quand rien d'autre n'est conseillé.
export function gesteADire(d: { gestes: readonly string[]; sujet: string | null; etiquettes?: readonly string[] }): string | null {
  const conseille = d.gestes.find((g) => Object.hasOwn(REPONSE_DU_GESTE, g));
  if (conseille !== undefined) return conseille;
  if (d.gestes.length > 0) return null;
  if (d.etiquettes?.includes('facture') === true) return 'facture';
  return d.sujet === null ? null : SUJET_GESTE[d.sujet] ?? null;
}

// Commande dont la facture se prépare d'avance (FACTURE-PREPAREE-1228) : la seule de la demande, et Shopify dit qu'elle est la sienne. Une facture porte un nom et une adresse :
// un n° mal recopié désigne une autre personne, une lecture manquante ne dit rien ; dans le doute, rien n'est coché.
export function commandeAFacturer(d: { attend: boolean; etiquettes: readonly string[]; numeros: readonly string[]; retrouvee: string | null; fiches: readonly { numero: string; duClient: boolean }[] | null }): string | null {
  const [numero, autre] = d.numeros;
  if (!d.attend || !d.etiquettes.includes('facture') || numero === undefined || autre !== undefined || d.retrouvee === 'adresse') return null;
  return d.fiches?.some((f) => f.numero === numero && f.duClient) === true ? numero : null;
}

// Bloc de texte du modèle, sans prénom (jamais deviné) et avec le n° de commande ; inconnu, sa mention est retirée. Une autre variable reste visible et bloque l'envoi.
export function texteDuModele(md: string, commande: string | null): string | null {
  const blocs = [...md.matchAll(/^```[^\n]*\n([\s\S]*?)\n```$/gm)].map((m) => m[1]!);
  if (blocs.length !== 1) return null;
  const t = blocs[0]!.replace(/[ \u00a0]\{prenom\}/g, '');
  return (commande === null ? t.replace(/[ \u00a0]n°[ \u00a0]\{numero_commande\}/g, '') : t.replaceAll('{numero_commande}', commande)).trim();
}

export async function lireReponsesGestes(db: Pick<Db, 'select'>): Promise<Map<string, string>> {
  const codes = [...new Set(Object.values(REPONSE_DU_GESTE))];
  const lus = await Promise.all(codes.map((c) => contenuActif(db, c as never, DOSSIER_MODELES_APP).then((md) => [c, md] as const, () => null)));
  return new Map(lus.filter((x): x is readonly [string, string] => x !== null));
}
export function reponsesProposees(modeles: ReadonlyMap<string, string>, commande: string | null): ReponseType[] {
  return [...modeles].flatMap(([code, md]) => {
    const texte = texteDuModele(md, commande);
    return texte === null ? [] : [{ code, nom: (NOM_MODELE as Readonly<Record<string, string>>)[code] ?? code, texte }];
  });
}
