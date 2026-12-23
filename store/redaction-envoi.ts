// Envoi de la voie C (REDACTION-ENVOI-1220, décision de Brow.X du 2026-12-20 : « en fall back avec escalation », migration 0100) : lectures et planification
// de la ligne `REDACTION`, à part de store/redactions.ts (le dépôt de la rédaction n'écrit jamais dans `envois`, garde de jobs/ombre-redaction.test.ts).
//  - la ligne `redactions` par son id (relue à la planification et juste avant l'envoi) ou par la clé de sa simulation (passage réel) ;
//  - `redaction_envoi` et `redaction_envoi_max_jour` relus (illisibles : fermé, aucun envoi) ;
//  - planification sous verrou du jour, comme store/connaissance.ts planifierLigneBase : `plafond` au-delà du plafond du jour, null si la rédaction a
//    déjà sa ligne ou que le fil a déjà une ligne `REDACTION` non reprenable.
import { and, eq, sql } from 'drizzle-orm';
import { CODE_REDACTION, FICHIER_REDACTION } from '../core/redaction.ts';
import type { LigneRedactionLue } from '../core/redaction.ts';
import { blocGenerales } from '../core/connaissance-reponse.ts';
import { fichesGeneralesConnues } from './connaissance.ts';
import { requetePlanifierEnvoi, violationUnique } from './db.ts';
import type { Db, LigneEnvoi } from './db.ts';
import { lireReglagesRedaction } from './redactions.ts';
import { redactions } from './schema-redaction.ts';

const VERROU_REDACTION_JOUR = 'browx-sav:redaction-envoi-jour';
const colonnes = { id: redactions.id, filId: redactions.filId, issue: redactions.issue, juge: redactions.juge, jugeCodes: redactions.jugeCodes, gabarit: redactions.gabarit, versionOmbre: redactions.versionOmbre, faitsCites: redactions.faitsCites };

export async function lireRedactionParId(db: Pick<Db, 'select'>, id: number): Promise<LigneRedactionLue | null> {
  const [l] = await db.select(colonnes).from(redactions).where(eq(redactions.id, id));
  return l ?? null;
}

export async function lireRedactionDeSimulation(db: Pick<Db, 'select'>, s: { filId: string; rang: number; versionOmbre: string }): Promise<LigneRedactionLue | null> {
  const [l] = await db.select(colonnes).from(redactions)
    .where(and(eq(redactions.filId, s.filId), eq(redactions.rang, s.rang), eq(redactions.versionOmbre, s.versionOmbre)));
  return l ?? null;
}

// Position et plafond relus à chaque usage ; une valeur illisible ferme l'envoi (jamais une position supposée ouverte).
export async function reglagesRedactionEnvoi(db: Pick<Db, 'select'>): Promise<{ ouvert: boolean; maxJour: number }> {
  try {
    const r = await lireReglagesRedaction(db);
    return { ouvert: r.envoi === 'envoi', maxJour: r.envoiMaxJour };
  } catch {
    return { ouvert: false, maxJour: 0 };
  }
}

// Lignes `REDACTION` créées aujourd'hui (Paris), tout statut : le plafond compte ce qui a été planifié, parti ou non.
export async function redactionsPlanifieesDuJour(db: Pick<Db, 'execute'>, maintenant: Date): Promise<number> {
  const [n] = await db.execute(sql`select count(*)::int as n from envois where (code_message = ${CODE_REDACTION} or code_message like ${`${CODE_REDACTION}:%`})
    and cree_le >= date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris'`) as unknown as { n: number }[];
  return n?.n ?? 0;
}

// `code` : `REDACTION`, ou `REDACTION:<id>` pour une reprise (core/redaction.ts codeRedactionDe).
export async function planifierLigneRedaction(db: Db, l: Omit<LigneEnvoi, 'codeMessage' | 'modele'> & { redactionId: number }, plafondJour: number, maintenant: Date, code: string = CODE_REDACTION): Promise<number | 'plafond' | null> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${VERROU_REDACTION_JOUR}))`);
      if ((await redactionsPlanifieesDuJour(tx, maintenant)) >= plafondJour) return 'plafond' as const;
      const [r] = await requetePlanifierEnvoi(tx, { ...l, codeMessage: code as LigneEnvoi['codeMessage'], modele: FICHIER_REDACTION });
      return r?.id ?? null;
    });
  } catch (e) {
    if (violationUnique(e, 'envois_redaction_unique')) return null;
    throw e;
  }
}

// Fiches générales de la base remises au rédacteur et au juge du passage réel, comme en ombre (jobs/ombre-humain.ts) ; lecture en échec ou aucune fiche :
// sans ce bloc (le juge refuse alors ce qui n'est pas étayé : la demande reste à l'équipe).
export async function blocFichesRedaction(db: Db): Promise<string | undefined> {
  const fiches = await fichesGeneralesConnues(db).catch(() => []);
  return fiches.length > 0 ? blocGenerales(fiches) : undefined;
}

// SUITE-FUTURLOG-1222 (Brow.X, 2026-12-22 : « si entre temps on a eu une réponse Futurlog qui devrait donner suite à une demande client […] on le fait ») :
// pour un e-mail de Futurlog rattaché à l'équipe (exception `mail_futurlog_a_lire` de clé `ticket:<id>:mail:<id du mail>`, store/enquetes.ts), le fil de la
// cliente du ticket, son demandeur haché, la commande du ticket et la décision de l'exception. Null : mail inconnu ou sans exception (constat, accusé).
// `premier` : aucun autre e-mail de ce ticket avant lui (le premier recopie souvent notre demande : jamais suivi seul).
export interface CibleSuiteFuturlog { filId: string; demandeurHache: string | null; commande: string | null; decisionId: number; mailId: number; premier: boolean }
export async function cibleSuiteFuturlog(db: Pick<Db, 'execute'>, messageGmailMail: string): Promise<CibleSuiteFuturlog | null> {
  const [l] = await db.execute(sql`select d.id as "decisionId", d.fil_id as "filId", d.demandeur_hache as "demandeurHache", t.commande as commande, m.id as "mailId",
      not exists (select 1 from mails_futurlog p where p.ticket_futurlog = m.ticket_futurlog and p.dossier_id = m.dossier_id and p.id < m.id) as premier
    from mails_futurlog m
    join tickets t on t.ticket_futurlog = m.ticket_futurlog and t.dossier_id = m.dossier_id
    join decisions d on d.message_gmail = 'ticket:' || t.id || ':mail:' || m.id
    where m.message_gmail = ${messageGmailMail} and d.motif = 'mail_futurlog_a_lire'
    order by t.id desc limit 1`) as unknown as CibleSuiteFuturlog[];
  return l ?? null;
}
