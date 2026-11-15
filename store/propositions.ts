// Lot IA-5 : lectures et écritures du proposeur en ombre (core/proposition.ts). Codes et gabarits filtrés seulement : aucun texte client, aucun
// nom, aucune adresse. Seul le passage importe ce module (jobs/passage.ts, enquetesDuPassage) ; le script d'export (scripts/export-propositions.ts)
// n'en lit que les fonctions de lecture. Aucune lecture depuis l'application ni depuis un job d'envoi (core/proposition-isolement.test.ts).
// L'interrupteur `proposition_active` est lu ici dans `parametres` (absent ou toute valeur autre que `oui` = coupé) ; réglable par
// l'administration seule, pour l'ouvrir comme pour le couper (store/reglages.ts).
import { count, sql } from 'drizzle-orm';
import { CLE_PROPOSITION } from '../core/proposition.ts';
import type { ChoixProposition, DepotProposition, DossierAProposer } from '../core/proposition.ts';
import { requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { propositions, propositionsAppels } from './schema.ts';

export async function propositionActive(db: Db): Promise<boolean> {
  const [l] = await requeteParametre(db, CLE_PROPOSITION);
  return l?.valeur === 'oui';
}

// Dossiers éligibles parmi `ids` (enquête à jour dans ce passage). Réservé aux exceptions où personne n'a encore répondu : dernière décision
// du dossier en exception, enquête la plus récente portant sur cette décision, dernier message du fil relevé comme celui de la cliente
// (fils.dernier_auteur, lot E1, écrit par ce passage avant l'enquête), fil non repris par l'équipe (HUMAIN), aucun envoi manuel (hors annulé)
// ni du service sur le fil ou le dossier depuis ce message.
export async function dossiersAProposer(db: Db, ids: readonly number[]): Promise<DossierAProposer[]> {
  if (ids.length === 0) return [];
  const liste = sql.join(ids.map((i) => sql`${i}`), sql`, `);
  const lignes = await db.execute(sql`
    select d.id as dossier_id, x.id as decision_id, x.fil_id, e.empreinte as enquete_empreinte, e.faits, e.etat, e.prochaine_action, e.modele_conseille,
      (select p.empreinte from propositions p where p.dossier_id = d.id order by p.id desc limit 1) as derniere,
      a.empreinte as tentative_empreinte, a.issue as tentative_issue, a.le as tentative_le
    from dossiers d
    join lateral (
      select id, fil_id, route, decide_le from decisions where decisions.dossier_id = d.id order by decide_le desc, id desc limit 1
    ) x on true
    join lateral (select * from enquetes where enquetes.dossier_id = d.id order by version desc limit 1) e on true
    join fils f on f.id = x.fil_id
    left join lateral (
      select empreinte, issue, le from propositions_appels where propositions_appels.dossier_id = d.id and propositions_appels.passage_id is not null
        order by le desc, id desc limit 1
    ) a on true
    where d.id in (${liste}) and d.clos_le is null and x.route = 'exception' and e.decision_id = x.id
      and f.dernier_auteur = 'cliente' and f.etat <> 'HUMAIN'
      and not exists (
        select 1 from envois_manuels m where (m.fil_id = x.fil_id or m.dossier_id = d.id) and m.statut <> 'annule'
          and m.cree_le >= coalesce(f.dernier_message_le, x.decide_le)
      )
      and not exists (
        select 1 from envois v where v.fil_id = x.fil_id and v.statut <> 'annule' and v.cree_le >= coalesce(f.dernier_message_le, x.decide_le)
      )
    order by d.id`);
  return (lignes as unknown as Record<string, unknown>[]).map((l) => ({
    dossierId: Number(l.dossier_id), decisionId: Number(l.decision_id), filId: String(l.fil_id),
    enquete: {
      empreinte: String(l.enquete_empreinte), faits: l.faits as string[], etat: String(l.etat), prochaineAction: String(l.prochaine_action),
      modeleConseille: String(l.modele_conseille),
    },
    derniere: (l.derniere as string | null) ?? null,
    tentative: l.tentative_le == null ? null : { empreinte: String(l.tentative_empreinte), issue: String(l.tentative_issue), le: new Date(l.tentative_le as string).getTime() },
  }));
}

// Appels du jour de Paris (journal `propositions_appels`), refus du filtre et échecs compris.
export async function appelsPropositionDuJour(db: Db, maintenant: Date): Promise<number> {
  const iso = maintenant.toISOString();
  const [l] = await db.select({ n: count() }).from(propositionsAppels)
    .where(sql`${propositionsAppels.le} >= (date_trunc('day', (${iso}::timestamptz) at time zone 'Europe/Paris') at time zone 'Europe/Paris')`);
  return l?.n ?? 0;
}

export function depotPropositionReel(db: Db): DepotProposition {
  return {
    active: () => propositionActive(db),
    dossiersAProposer: (ids) => dossiersAProposer(db, ids),
    appelsDuJour: (maintenant) => appelsPropositionDuJour(db, maintenant),
    async journaliser(a) {
      await db.insert(propositionsAppels).values(a);
    },
    async ecrire(p: { dossierId: number; choix: ChoixProposition; gabarit: string | null; empreinte: string }) {
      await db.insert(propositions).values(p).onConflictDoNothing();
    },
  };
}

// Lot « Répondre » : proposition demandée à la main depuis la page d'une demande (application/lib/proposer-reponse.ts). Même journal que le passage
// (codes seulement, jamais un texte), donc même plafond du jour ; `passage_id` nul. Rien n'est écrit dans `propositions` : le texte n'est pas gardé.
export async function journaliserAppelManuel(db: Db, a: { dossierId: number; issue: string; regles: string[]; tokensEntree: number; tokensSortie: number; empreinte: string; le: Date }): Promise<void> {
  await db.insert(propositionsAppels).values({ ...a, passageId: null });
}

// Comptes du proposeur ajoutés à ceux du passage, déjà clos (jobs/passage.ts, proposerApresVerrou) : fusion jsonb, clés existantes additionnées.
export async function ajouterComptesAuPassage(db: Db, passageId: number, comptes: Record<string, number>): Promise<void> {
  await db.execute(sql`
    update passages set comptes = coalesce(comptes, '{}'::jsonb) || (
      select coalesce(jsonb_object_agg(n.key, coalesce((passages.comptes ->> n.key)::int, 0) + n.value::int), '{}'::jsonb)
      from jsonb_each_text(${JSON.stringify(comptes)}::jsonb) as n
    ) where id = ${passageId}`);
}

// --- Lectures de l'export anonymisé (scripts/export-propositions.ts) ---

// Bornes de l'export en jours de Paris (AAAA-MM-JJ), `jusqua` inclus : de 0 h à Paris le premier jour au lendemain du dernier, 0 h à Paris, exclu.
const periodeParis = (colonne: string, depuis: string, jusqua: string) =>
  sql`${sql.raw(colonne)} >= (${depuis}::date::timestamp at time zone 'Europe/Paris') and ${sql.raw(colonne)} < ((${jusqua}::date + 1)::timestamp at time zone 'Europe/Paris')`;

// Gabarits enregistrés sur la période, sans dossier ni date précise : le choix et le gabarit.
export async function lirePropositions(db: Db, depuis: string, jusqua: string): Promise<{ choix: string; gabarit: string | null }[]> {
  const lignes = await db.execute(sql`select choix, gabarit from propositions where ${periodeParis('cree_le', depuis, jusqua)} order by id`);
  return (lignes as unknown as { choix: string; gabarit: string | null }[]).map((l) => ({ choix: l.choix, gabarit: l.gabarit }));
}

// Comptes du journal sur la période : appels par issue, et refus par règle du filtre.
// Seuls les appels du passage (passage_id renseigné) entrent dans la mesure en ombre ; les appels manuels de l'équipe sont comptés à part.
export async function comptesJournal(db: Db, depuis: string, jusqua: string): Promise<{ issues: Record<string, number>; regles: Record<string, number>; tokensEntree: number; tokensSortie: number; appelsManuels: number }> {
  const borne = sql`${periodeParis('le', depuis, jusqua)} and passage_id is not null`;
  const [m] = await db.execute(sql`select count(*)::int as n from propositions_appels where ${periodeParis('le', depuis, jusqua)} and passage_id is null`) as unknown as { n: number }[];
  const issues = await db.execute(sql`select issue, count(*)::int as n from propositions_appels where ${borne} group by 1 order by 1`);
  const regles = await db.execute(sql`select r as regle, count(*)::int as n from propositions_appels, unnest(regles) as r where ${borne} group by 1 order by 1`);
  const [j] = await db.execute(sql`select coalesce(sum(tokens_entree), 0)::int as e, coalesce(sum(tokens_sortie), 0)::int as s from propositions_appels where ${borne}`) as unknown as { e: number; s: number }[];
  return {
    issues: Object.fromEntries((issues as unknown as { issue: string; n: number }[]).map((l) => [l.issue, l.n])),
    regles: Object.fromEntries((regles as unknown as { regle: string; n: number }[]).map((l) => [l.regle, l.n])),
    tokensEntree: j?.e ?? 0, tokensSortie: j?.s ?? 0, appelsManuels: m?.n ?? 0,
  };
}
