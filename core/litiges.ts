// Litiges Futurlog (LITIGES-FUTURLOG-1222, demande de Brow.X du 2026-12-22) : ce que le logisticien doit à Brow.X quand un problème de livraison est
// de sa faute, ce qui a été réclamé et ce qui a été réglé. Règles PURES, sans import : listes fermées, transitions, cause proposée d'après le code
// d'action d'un ticket, candidats à vérifier (dérivées à l'affichage, jamais écrites), totaux et texte à copier. Le service propose, une personne dit
// que la faute est celle de Futurlog. Rien n'est envoyé à Futurlog d'ici.

export const CAUSES_LITIGE = ['colis_perdu', 'livre_non_recu', 'colis_abime', 'erreur_preparation', 'produit_manquant', 'autre'] as const;
export type CauseLitige = (typeof CAUSES_LITIGE)[number];

export const ETATS_LITIGE = ['a_reclamer', 'reclame', 'accepte', 'refuse', 'regle', 'sans_suite'] as const;
export type EtatLitige = (typeof ETATS_LITIGE)[number];

// Transitions fermées. `refuse` peut être réclamé à nouveau (l'unicité commande et cause interdirait sinon d'y revenir). `regle` et `sans_suite` sont finals.
export const TRANSITIONS_LITIGE: Readonly<Record<EtatLitige, readonly EtatLitige[]>> = {
  a_reclamer: ['reclame', 'sans_suite'],
  reclame: ['accepte', 'refuse', 'regle', 'sans_suite'],
  accepte: ['regle', 'sans_suite'],
  refuse: ['reclame', 'sans_suite'],
  regle: [],
  sans_suite: [],
};
export const ETATS_CLOS: readonly EtatLitige[] = ['refuse', 'regle', 'sans_suite'];

export const estCause = (v: string): v is CauseLitige => (CAUSES_LITIGE as readonly string[]).includes(v);
export const estEtat = (v: string): v is EtatLitige => (ETATS_LITIGE as readonly string[]).includes(v);
export const transitionPermise = (de: EtatLitige, vers: EtatLitige): boolean => TRANSITIONS_LITIGE[de].includes(vers);

export const FORMAT_COMMANDE_LITIGE = /^#[A-Z0-9-]{1,20}$/;
export const FORMAT_TICKET_LITIGE = /^[0-9]{1,12}$/;
export const MONTANT_LITIGE_MAX = 100_000_000; // un million d'euros : au-delà, une saisie fausse

// Codes d'action qui sont des RÉCLAMATIONS (core/suivi-reclamation.ts) et la cause que chacun dit : F1 le colis (où est-il), F2 l'erreur de préparation,
// F3 le colis livré non reçu. F6 (annulation), F7 (adresse) et F9 (retour) sont des demandes, jamais des réclamations.
const CAUSE_DU_CODE: Readonly<Record<string, CauseLitige>> = { F1: 'colis_perdu', F2: 'erreur_preparation', F3: 'livre_non_recu' };

export interface ReclamationLue {
  commande: string;
  code: string | null; // null : ticket lu au portail sans ticket du service, rien ne dit la cause
  ticket: string | null;
  dossierId: number | null;
  le: Date;
}
export interface CoutLu {
  commande: string;
  genre: 'remboursement' | 'renvoi';
  centimes: number | null; // renvoi : toujours null (aucun montant remboursé)
  dossierId: number | null;
}
export interface Proposition {
  commande: string;
  cause: CauseLitige;
  montantCentimes: number | null; // montant remboursé, seulement s'il est connu en entier
  ticket: string | null;
  dossierId: number | null;
  rembourse: boolean;
  renvoye: boolean;
  le: Date; // réclamation la plus récente
}

// Une commande est proposée si elle a une réclamation ET un coût pour Brow.X ET aucun litige (quelle qu'en soit la cause).
export function deriverPropositions(f: { reclamations: readonly ReclamationLue[]; couts: readonly CoutLu[]; litigees: ReadonlySet<string> }): Proposition[] {
  const couts = new Map<string, CoutLu[]>();
  for (const c of f.couts) couts.set(c.commande, [...(couts.get(c.commande) ?? []), c]);
  const reclamations = new Map<string, ReclamationLue[]>();
  for (const r of f.reclamations) {
    if (r.code !== null && !Object.hasOwn(CAUSE_DU_CODE, r.code)) continue;
    reclamations.set(r.commande, [...(reclamations.get(r.commande) ?? []), r]);
  }
  const sorties: Proposition[] = [];
  for (const [commande, rs] of reclamations) {
    const cs = couts.get(commande);
    if (cs === undefined || f.litigees.has(commande) || !FORMAT_COMMANDE_LITIGE.test(commande)) continue;
    // Même instant : le n° Futurlog le plus grand est le plus récent (l'ordre rendu par la base n'est pas garanti).
    const recentes = [...rs].sort((a, b) => b.le.getTime() - a.le.getTime() || Number(b.ticket ?? 0) - Number(a.ticket ?? 0));
    const codee = recentes.find((r) => r.code !== null);
    const rembourses = cs.filter((c) => c.genre === 'remboursement');
    const somme = rembourses.reduce<number | null>((t, c) => (t === null || c.centimes === null ? null : t + c.centimes), 0);
    const ordre = codee === undefined ? recentes : [codee, ...recentes];
    const ticket = ordre.map((r) => r.ticket).find((t) => t !== null && FORMAT_TICKET_LITIGE.test(t)) ?? null;
    sorties.push({
      commande,
      cause: codee === undefined ? 'autre' : CAUSE_DU_CODE[codee.code!]!,
      montantCentimes: somme !== null && somme > 0 && somme <= MONTANT_LITIGE_MAX ? somme : null,
      ticket,
      dossierId: ordre.map((r) => r.dossierId).find((d) => d !== null) ?? cs.map((c) => c.dossierId).find((d) => d !== null) ?? null,
      rembourse: rembourses.length > 0,
      renvoye: cs.some((c) => c.genre === 'renvoi'),
      le: recentes[0]!.le,
    });
  }
  return sorties.sort((a, b) => b.le.getTime() - a.le.getTime() || a.commande.localeCompare(b.commande));
}

export interface LitigePourTotal { etat: EtatLitige; montantCentimes: number | null; montantRegleCentimes: number | null }
export interface Totaux {
  nombre: number;
  aReclamerCentimes: number;
  reclameCentimes: number; // réclamé ou accepté : l'argent n'est pas encore là
  regleCentimes: number; // montant réglé saisi
  sansMontant: number; // litiges à réclamer ou en attente dont le montant n'est pas noté : les totaux ne les comptent pas
}
export function totauxLitiges(litiges: readonly LitigePourTotal[]): Totaux {
  const t: Totaux = { nombre: litiges.length, aReclamerCentimes: 0, reclameCentimes: 0, regleCentimes: 0, sansMontant: 0 };
  for (const l of litiges) {
    if (l.etat === 'regle') t.regleCentimes += l.montantRegleCentimes ?? 0;
    if (l.etat !== 'a_reclamer' && l.etat !== 'reclame' && l.etat !== 'accepte') continue;
    if (l.montantCentimes === null) t.sansMontant += 1;
    else if (l.etat === 'a_reclamer') t.aReclamerCentimes += l.montantCentimes;
    else t.reclameCentimes += l.montantCentimes;
  }
  return t;
}
