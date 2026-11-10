// Nettoyage des brouillons de test : `node --env-file=.env jobs/nettoyer.ts [--verifier]`.
// Supprime de Gmail chaque brouillon enregistré (statut cree, non supprimé), après la vérification de propriété de
// connectors/gmail-brouillons.ts (destinataire = la boîte seule, corps qui commence par la ligne de test), puis le marque
// supprimé. Un brouillon refusé ou en panne garde sa ligne. --verifier ne supprime rien : il compte ce qui reste.
// Les créations sans résultat connu (détail « creation_en_cours » ou « creation_ambigue:… », sans id) sont comptées à
// part : un brouillon a pu être créé sans que la base le sache ; il se cherche à la main dans les brouillons de la boîte (ligne de test en tête).
// Code de sortie : 0 si plus rien ne reste, 1 sinon.
import { and, eq, isNotNull, isNull, like, sql as sqlBrut } from 'drizzle-orm';
import { ErreurGmail, accessToken } from '../connectors/gmail.ts';
import { lireBrouillon, supprimerBrouillon } from '../connectors/gmail-brouillons.ts';
import { erreurCourte, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { appliquerMigrations } from '../store/migrer.ts';
import { brouillons } from '../store/schema.ts';

export interface DepotNettoyage {
  aSupprimer(): Promise<{ id: number; brouillonGmailId: string }[]>;
  marquer(id: number, detail: string | null): Promise<void>; // statut supprime, supprime_le
  sansResultat(): Promise<number>; // lignes « creation_… » sans id Gmail : brouillon peut-être créé
}

export interface BilanNettoyage {
  supprimes: number;
  dejaAbsents: number;
  refuses: number; // brouillons qui ne sont pas des brouillons de test du service
  echecs: number;
  restants: number;
  sansResultat: number;
}

const estArretGmail = (e: unknown): boolean => e instanceof ErreurGmail && (e.statut === 401 || e.statut === 403);

export async function nettoyer(
  depot: DepotNettoyage, supprimer: (id: string) => Promise<'supprime' | 'absent'>, journal: (ligne: string) => void = console.log,
): Promise<BilanNettoyage> {
  const b: BilanNettoyage = { supprimes: 0, dejaAbsents: 0, refuses: 0, echecs: 0, restants: 0, sansResultat: 0 };
  for (const l of await depot.aSupprimer()) {
    try {
      const r = await supprimer(l.brouillonGmailId);
      await depot.marquer(l.id, r === 'absent' ? 'deja_absent' : null);
      if (r === 'absent') b.dejaAbsents++;
      else b.supprimes++;
    } catch (e) {
      if (estArretGmail(e)) throw e;
      if (e instanceof ErreurGmail && e.code === 'brouillon_etranger') b.refuses++;
      else b.echecs++;
      journal(`ligne ${l.id} : suppression non faite (${e instanceof ErreurGmail ? e.code : erreurCourte(e)})`);
    }
  }
  b.restants = (await depot.aSupprimer()).length;
  b.sansResultat = await depot.sansResultat();
  return b;
}

export async function verifier(
  depot: DepotNettoyage, existe: (id: string) => Promise<boolean>,
): Promise<{ restants: number; encoreDansGmail: number; sansResultat: number }> {
  const lignes = await depot.aSupprimer();
  let encoreDansGmail = 0;
  for (const l of lignes) if (await existe(l.brouillonGmailId)) encoreDansGmail++;
  return { restants: lignes.length, encoreDansGmail, sansResultat: await depot.sansResultat() };
}

// --- Branchement réel ---

function depotReel(db: Db): DepotNettoyage {
  return {
    async aSupprimer() {
      const lignes = await db.select({ id: brouillons.id, brouillonGmailId: brouillons.brouillonGmailId }).from(brouillons)
        .where(and(eq(brouillons.statut, 'cree'), isNull(brouillons.supprimeLe), isNotNull(brouillons.brouillonGmailId)))
        .orderBy(brouillons.id);
      return lignes.map((l) => ({ id: l.id, brouillonGmailId: l.brouillonGmailId! }));
    },
    async marquer(id, detail) {
      await db.update(brouillons).set({ statut: 'supprime', supprimeLe: sqlBrut`now()`, ...(detail === null ? {} : { detail }) }).where(eq(brouillons.id, id));
    },
    async sansResultat() {
      const lignes = await db.select({ id: brouillons.id }).from(brouillons)
        .where(and(like(brouillons.detail, 'creation\\_%'), isNull(brouillons.brouillonGmailId)));
      return lignes.length;
    },
  };
}

const VARIABLES = ['DATABASE_URL', 'SAV_MAILBOX', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'] as const;

async function main(argv: string[]): Promise<number> {
  const manquantes = VARIABLES.filter((k) => !process.env[k]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const env = process.env as Record<(typeof VARIABLES)[number], string>;
  const token = await accessToken(env.GOOGLE_REFRESH_TOKEN, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  const gmail = { token, boite: env.SAV_MAILBOX };
  const base = ouvrir(env.DATABASE_URL);
  try {
    await appliquerMigrations(base.db);
    const depot = depotReel(base.db);
    if (argv.includes('--verifier')) {
      const v = await verifier(depot, async (id) => (await lireBrouillon(gmail, id)) !== null);
      console.log(`restants en base : ${v.restants} (dont encore dans Gmail : ${v.encoreDansGmail}) ; créations sans résultat connu : ${v.sansResultat}`);
      return v.restants === 0 && v.sansResultat === 0 ? 0 : 1;
    }
    const b = await nettoyer(depot, (id) => supprimerBrouillon(gmail, id));
    console.log(`supprimés : ${b.supprimes} ; déjà absents : ${b.dejaAbsents} ; refusés : ${b.refuses} ; en échec : ${b.echecs} ; ` +
      `restants : ${b.restants} ; créations sans résultat connu : ${b.sansResultat}`);
    return b.restants === 0 && b.sansResultat === 0 ? 0 : 1;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      const notre = e instanceof Error && e.message.startsWith('variables manquantes');
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
