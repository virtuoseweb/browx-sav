// Rattrapage de la date et de l'auteur du dernier message des conversations déjà lues (lot « Demandes justes »).
// `node --env-file=.env scripts/rattraper-dates-messages.ts [--a-blanc | --ecrire] [--max N]`
// Pourquoi : `fils.dernier_message_le` (la date Gmail du dernier message, lot E1) n'est écrit que pour les conversations relues depuis ce lot ; les autres
// montrent encore l'heure où le service a lu le message. Le script relit ces conversations chez Gmail (LECTURE SEULE : internalDate, expéditeur et
// destinataires en mémoire pour reconnaître l'auteur ; aucun texte lu n'est gardé, aucune étiquette, aucun envoi) et dit l'auteur du dernier message avec
// la même fonction que le passage (jobs/entree.ts auteurDuDernierMessage, les envois connus par store/dernier-auteur.ts nosEnvoisDuFil).
// LIMITE : getThread (connectors/gmail.ts) lit en format=full, corps compris, en mémoire seulement ; un format `metadata` demande une évolution du connecteur
// (hors de ce lot), non faite : les fonctions d'auteur n'ont besoin que des en-têtes et de la date.
// Cible : les conversations d'une demande ouverte (ni close, ni sans message depuis JOURS_CLOTURE_DOSSIER jours) dont `dernier_message_le` est vide, les
// plus récentes d'abord, au plus --max (défaut 200, au plus 1000), une lecture Gmail chacune.
// --a-blanc (PAR DÉFAUT) : n'écrit rien, affiche des comptes. --ecrire : écrit `dernier_auteur`, `dernier_message_le` et `dernier_auteur_releve_le`
// (now()) de ces seules conversations, par ecrireDernierAuteur (store/dernier-auteur.ts) ; rien d'autre n'est touché (ni décision, ni état du fil, ni envoi).
// ATTENTION : le relevé est daté de maintenant, donc « frais » face aux décisions déjà prises ; une conversation dont le dernier message est de l'équipe
// peut faire sortir sa demande de « À vous de répondre » (règle repondueDansGmail). Le compte `sortiraient_de_a_vous` le dit avant d'écrire (pris avant la
// première écriture, donc le même à blanc et en écriture) : plafond, et `onglets_avant` / `onglets_apres` donnent les comptes par onglet de part et d'autre,
// car la règle exige aussi que cette réponse suive la dernière décision lue et qu'aucun autre fil de la demande n'ait un message plus récent de la cliente.
// Sortie : des comptes seulement (jamais un nom, une adresse, un n° de commande, un texte client). Idempotent : une conversation écrite sort de la cible.
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { auteurDuDernierMessage, nosEnvois } from '../jobs/entree.ts';
import { ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { ecrireDernierAuteur, nosEnvoisDuFil } from '../store/dernier-auteur.ts';
import { JOURS_CLOTURE_DOSSIER } from '../store/dossiers.ts';
import { AUTEURS_MESSAGE, dossiers, dossiersFils, fils } from '../store/schema.ts';
import type { AuteurMessage } from '../store/schema.ts';
import type { GroupeDemandes } from '../application/lib/vocabulaire-equipe.ts';

export const MAX_DEFAUT = 200;
export const MAX_ABSOLU = 1000;
const JOUR_MS = 86_400_000;

export interface SourcesDates { lireFil(id: string): Promise<FilGmail> }
export interface Parametres { ecrire: boolean; max: number; boite: string }
export interface Bilan {
  mode: 'a_blanc' | 'ecrire';
  cibles: number; // conversations d'une demande ouverte sans date de dernier message
  examinees: number; fil_illisible: number; sans_date: number; erreurs: number;
  auteurs: Record<AuteurMessage, number>;
  datees: number; // dont la date Gmail est trouvée
  ecrites: number; // 0 en --a-blanc
  sortiraient_de_a_vous: number; // dernier message de l'équipe, demande « À vous de répondre » AVANT toute écriture (plafond, le même chiffre à blanc et en écriture)
  onglets_avant: Record<GroupeDemandes, number>; // comptes des onglets des Demandes avant toute écriture
  onglets_apres: Record<GroupeDemandes, number> | null; // après l'écriture ; null à blanc (rien n'a bougé)
}

export async function rattraperDates(db: Db, sources: SourcesDates, p: Parametres, maintenant: Date = new Date()): Promise<Bilan> {
  const max = Math.min(Math.max(1, Math.trunc(p.max)), MAX_ABSOLU);
  const bilan: Bilan = {
    mode: p.ecrire ? 'ecrire' : 'a_blanc', cibles: 0, examinees: 0, fil_illisible: 0, sans_date: 0, erreurs: 0,
    auteurs: Object.fromEntries(AUTEURS_MESSAGE.map((a) => [a, 0])) as Record<AuteurMessage, number>, datees: 0, ecrites: 0, sortiraient_de_a_vous: 0,
    onglets_avant: { aVous: 0, aConfirmer: 0, futurlog: 0, attente: 0, traitees: 0, reglees: 0, autre: 0 }, onglets_apres: null,
  };
  const { aVousDeRepondreEnBase, compterDemandes } = await import('../application/lib/demandes-base.ts');
  bilan.onglets_avant = await compterDemandes(db, null, maintenant);
  const ouverte = and(
    isNull(fils.dernierMessageLe), isNull(dossiers.closLe), gt(dossiers.majLe, new Date(maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR_MS)),
  );
  const cibles = await db.selectDistinctOn([fils.id], { id: fils.id, maj: dossiers.majLe, dossier: dossiers.id }).from(fils)
    .innerJoin(dossiersFils, eq(dossiersFils.filId, fils.id)).innerJoin(dossiers, eq(dossiers.id, dossiersFils.dossierId))
    .where(ouverte).orderBy(fils.id, desc(dossiers.majLe));
  bilan.cibles = cibles.length;
  const choisies = [...cibles].sort((a, b) => b.maj.getTime() - a.maj.getTime() || (a.id < b.id ? -1 : 1)).slice(0, max);
  const equipe: number[] = [];
  const releves: { id: string; auteur: AuteurMessage; le: Date }[] = [];
  for (const c of choisies) {
    bilan.examinees++;
    try {
      let fil: FilGmail;
      try { fil = await sources.lireFil(c.id); } catch { bilan.fil_illisible++; continue; }
      const r = auteurDuDernierMessage(fil, p.boite, nosEnvois(await nosEnvoisDuFil(db, c.id)));
      bilan.auteurs[r.auteur]++;
      if (r.le === null) { bilan.sans_date++; continue; } // jamais une date inventée : la conversation reste telle quelle
      bilan.datees++;
      if (r.auteur === 'equipe') equipe.push(c.dossier);
      releves.push({ id: c.id, auteur: r.auteur, le: r.le });
    } catch {
      bilan.erreurs++; // arrêt de cette conversation seulement : le détail (qui peut porter une adresse) n'est jamais affiché
    }
  }
  // Le compte se prend AVANT la première écriture : après, les demandes déjà sorties ne seraient plus « À vous » et le compte rendrait celles qui restent.
  if (equipe.length > 0) {
    const [l] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers).where(and(inArray(dossiers.id, [...new Set(equipe)]), aVousDeRepondreEnBase(maintenant)));
    bilan.sortiraient_de_a_vous = l?.n ?? 0;
  }
  if (p.ecrire) {
    for (const r of releves) {
      try {
        await ecrireDernierAuteur(db, r.id, r.auteur, r.le);
        bilan.ecrites++;
      } catch {
        bilan.erreurs++;
      }
    }
    bilan.onglets_apres = await compterDemandes(db, null, maintenant);
  }
  return bilan;
}

export function lireArguments(argv: string[], env: Record<string, string | undefined>): Parametres | string {
  let ecrire = false;
  let aBlanc = false;
  let max = MAX_DEFAUT;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--ecrire') ecrire = true;
    else if (a === '--a-blanc') aBlanc = true;
    else if (a === '--max') {
      const v = argv[++i] ?? '';
      if (!/^\d{1,9}$/.test(v) || Number(v) < 1) return 'valeur invalide pour --max';
      max = Math.min(Number(v), MAX_ABSOLU);
    } else return `argument inconnu : ${a}`;
  }
  if (ecrire && aBlanc) return '--a-blanc et --ecrire s’excluent';
  const boite = env.SAV_MAILBOX?.trim() ?? '';
  if (boite === '') return 'SAV_MAILBOX absente';
  return { ecrire, max, boite };
}

async function main(argv: string[]): Promise<number> {
  const env = process.env;
  const p = lireArguments(argv, env);
  if (typeof p === 'string') {
    console.error(p);
    return 2;
  }
  const manque = ['DATABASE_URL', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].filter((n) => (env[n] ?? '') === '');
  if (manque.length > 0) {
    console.error(`variables absentes : ${manque.join(', ')}`);
    return 2;
  }
  const gmail = await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
  const base = ouvrir(env.DATABASE_URL!);
  try {
    const bilan = await rattraperDates(base.db, { lireFil: (id) => getThread(gmail, id) }, p);
    console.log(`${p.ecrire ? '' : 'à blanc : '}${JSON.stringify(bilan)}`);
    return bilan.erreurs > 0 ? 1 : 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, () => { console.error('échec'); process.exitCode = 1; });
}
