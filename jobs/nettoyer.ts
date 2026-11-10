// Nettoyage des brouillons de test : `node --env-file=.env jobs/nettoyer.ts [--verifier | --acquitter <id> | --solder <id>]`.
// D'abord users.getProfile : un jeton d'une autre boîte que SAV_MAILBOX arrête tout (aucun DELETE, aucune mise à jour).
// Supprime de Gmail chaque brouillon enregistré (statut cree, non supprimé), après la vérification de propriété de
// connectors/gmail-brouillons.ts (destinataire = la boîte seule, sans copie ni copie cachée, ligne de test en tête, empreinte
// du corps égale à celle de la création), puis le marque supprimé. Un brouillon refusé ou en panne garde sa ligne.
// Brouillon déjà absent : son fil d'origine (fil_id) puis son fil réel (fil_gmail_cree, différent si hors_fil) sont relus ; faute
// d'envoi, toute la boîte est cherchée (in:sent, ligne de test entre guillemets, une recherche par nettoyage) et les fils trouvés
// relus. Un message SENT qui commence par la ligne de test prouve un envoi (statut envoye, journal explicite) : dans ses deux fils,
// ou dans un fil trouvé par la recherche si son empreinte (HMAC du texte) égale celle de la ligne, pour qu'un autre brouillon de
// test envoyé, même acquitté, ne soit pas attribué à celle-ci. Sinon, un message SENT de ses fils daté après cree_le est un envoi
// possible (brouillon retouché, ligne de test retirée, puis envoyé ; une réponse de l'équipe ne s'en distingue pas) : statut
// envoye, détail envoi_possible, à vérifier à la main. Sinon deja_absent.
// Une recherche ou une relecture en échec compte un échec et garde la ligne (jamais deja_absent).
// Un envoi, prouvé ou possible, reste compté (sortie 1, ici et dans --verifier) jusqu'à `--acquitter <id>`, après vérification et
// signalement à Simon : detail 'acquitte', statut envoye inchangé. --verifier ne supprime rien : il compte ce qui reste.
// Les créations sans résultat connu (détail « creation_en_cours » ou « creation_ambigue:… », sans id) sont comptées à
// part : un brouillon a pu être créé sans que la base le sache ; il se cherche à la main dans les brouillons de la boîte (ligne de
// test en tête), puis `--solder <id>` pose le détail creation_verifiee (statut inchangé) et la ligne cesse de compter.
// Ne migre pas : sans la table brouillons, s'arrête sur « lancer node --env-file=.env store/migrer.ts ».
// Code de sortie : 0 si plus rien ne reste et qu'aucun envoi n'attend d'acquittement, 1 sinon.
import { and, eq, isNotNull, isNull, like, ne, sql as sqlBrut } from 'drizzle-orm';
import { ErreurGmail, accessToken, getThread, listThreadIds } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { LIGNE_TEST, empreinteTexte, lireBrouillon, lireProfil, supprimerBrouillon } from '../connectors/gmail-brouillons.ts';
import { exigerCleHachage } from '../core/hachage.ts';
import { hacherId } from '../eval/extract.ts';
import { erreurCourte, exigerTables, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { brouillons } from '../store/schema.ts';

export interface LigneNettoyage {
  id: number;
  brouillonGmailId: string;
  filId: string;
  filGmailCree: string | null; // fil où Gmail a rangé le brouillon (drafts.create) ; null si inconnu
  empreinte: string | null; // HMAC du corps écrit à la création ; null : suppression refusée
  creeLe: Date; // cree_le : un message SENT de ses fils daté après lui est un envoi possible
}

export interface DepotNettoyage {
  aSupprimer(): Promise<LigneNettoyage[]>;
  marquer(id: number, statut: 'supprime' | 'envoye', detail: string | null): Promise<void>; // supprime : supprime_le horodaté
  sansResultat(): Promise<number>; // lignes « creation_… » sans id Gmail, hors creation_verifiee : brouillon peut-être créé
  envoyesNonAcquittes(): Promise<number[]>; // ids des lignes envoye dont detail n'est pas 'acquitte', croissants
  acquitter(id: number): Promise<boolean>; // detail 'acquitte' sur une ligne envoye ; false si aucune ligne envoye n'a cet id
  solder(id: number): Promise<boolean>; // detail 'creation_verifiee' sur une ligne sansResultat ; false si aucune n'a cet id
}

export interface GmailNettoyage {
  boite: string; // SAV_MAILBOX
  profil(): Promise<string>; // users.getProfile : adresse de la boîte du jeton
  supprimer(id: string, empreinte: string | null): Promise<'supprime' | 'absent'>;
  existe(id: string): Promise<boolean>;
  lireFil(filId: string): Promise<FilGmail>;
  chercherEnvoyes(): Promise<string[]>; // ids des fils de la boîte qui répondent à REQUETE_ENVOYES
}

// Recherche Gmail (users.threads.list, q) des brouillons de test envoyés, où qu'ils soient rangés.
export const REQUETE_ENVOYES = `in:sent "${LIGNE_TEST}"`;

export interface BilanNettoyage {
  supprimes: number;
  dejaAbsents: number;
  envoyes: number; // brouillons disparus et retrouvés envoyés dans leur fil : incident
  refuses: number; // brouillons qui ne sont pas des brouillons de test du service
  echecs: number;
  restants: number;
  sansResultat: number;
  nonAcquittes: number[]; // lignes envoye pas encore acquittées, de ce nettoyage ou d'un précédent
}

const estArretGmail = (e: unknown): boolean => e instanceof ErreurGmail && (e.statut === 401 || e.statut === 403);

// Jeton d'une autre boîte : chaque drafts.get y rendrait 404, et toutes les lignes passeraient pour déjà absentes.
async function exigerBoite(g: GmailNettoyage): Promise<void> {
  if ((await g.profil()) !== g.boite.trim().toLowerCase()) {
    throw new Error('jeton Gmail d\'une autre boîte que SAV_MAILBOX : rien n\'est supprimé ni marqué');
  }
}

const estEnvoye = (m: FilGmail['messages'][number]): boolean => m.labelIds.includes('SENT') && !m.labelIds.includes('DRAFT');
// Un brouillon disparu a pu être envoyé (clic sur « Envoyer ») : il est alors dans son fil, libellé SENT, ligne de test en tête.
const envoisDeTest = (fil: FilGmail) => fil.messages.filter((m) => estEnvoye(m) && m.texte.startsWith(LIGNE_TEST));

export async function nettoyer(
  depot: DepotNettoyage, g: GmailNettoyage, journal: (ligne: string) => void = console.log,
): Promise<BilanNettoyage> {
  await exigerBoite(g);
  const b: BilanNettoyage = { supprimes: 0, dejaAbsents: 0, envoyes: 0, refuses: 0, echecs: 0, restants: 0, sansResultat: 0, nonAcquittes: [] };
  // Chaque fil est relu une fois, la boîte cherchée une fois par nettoyage ; un échec mis en cache fait échouer chaque ligne qui en dépend.
  const filsLus = new Map<string, Promise<FilGmail>>();
  const lire = (id: string): Promise<FilGmail> => {
    if (!filsLus.has(id)) filsLus.set(id, g.lireFil(id));
    return filsLus.get(id)!;
  };
  let recherche: Promise<string[]> | null = null;
  const nomFil = (l: LigneNettoyage, id: string): string => (id === l.filId ? `fil ${hacherId(id)}` : `fil réel ${hacherId(id)}, hors du fil d'origine`);
  // Envoi d'un brouillon absent. Preuve : message SENT à ligne de test dans son fil ou son fil réel (hors_fil), ou ailleurs dans la
  // boîte (recherche in:sent) avec l'empreinte de la ligne : un autre brouillon de test envoyé, même acquitté, ne lui est pas attribué.
  // Sinon envoi possible : un message SENT de ses fils daté après cree_le (brouillon retouché, ligne de test retirée, puis envoyé ;
  // une réponse de l'équipe ne s'en distingue pas, d'où la vérification à la main). null : aucun envoi.
  async function envoi(l: LigneNettoyage): Promise<{ preuve: boolean; ou: string } | null> {
    const siens = [...new Set([l.filId, l.filGmailCree].filter((id): id is string => typeof id === 'string'))];
    for (const id of siens) {
      if (envoisDeTest(await lire(id)).length > 0) return { preuve: true, ou: nomFil(l, id) };
    }
    recherche ??= g.chercherEnvoyes();
    for (const id of await recherche) {
      if (siens.includes(id)) continue; // déjà relus ci-dessus
      if (envoisDeTest(await lire(id)).some((m) => l.empreinte !== null && empreinteTexte(m.texte) === l.empreinte)) {
        return { preuve: true, ou: `fil ${hacherId(id)} trouvé par la recherche in:sent de toute la boîte, même empreinte` };
      }
    }
    for (const id of siens) {
      if ((await lire(id)).messages.some((m) => estEnvoye(m) && m.date > l.creeLe.getTime())) return { preuve: false, ou: nomFil(l, id) };
    }
    return null;
  }
  for (const l of await depot.aSupprimer()) {
    try {
      let trouve: { preuve: boolean; ou: string } | null;
      if ((await g.supprimer(l.brouillonGmailId, l.empreinte)) === 'supprime') {
        await depot.marquer(l.id, 'supprime', null);
        b.supprimes++;
      } else if ((trouve = await envoi(l)) !== null) {
        await depot.marquer(l.id, 'envoye', trouve.preuve ? null : 'envoi_possible');
        b.envoyes++;
        journal(trouve.preuve
          ? `ligne ${l.id} : brouillon de test ENVOYÉ depuis la boîte (${trouve.ou}, message SENT qui commence par la ligne de test) : ` +
            `à signaler à Simon, vérifier le destinataire dans les messages envoyés, puis --acquitter ${l.id}`
          : `ligne ${l.id} : envoi possible : vérifier à la main que ce n'est pas notre brouillon (${trouve.ou}, message SENT postérieur à la ` +
            `création, sans la ligne de test) ; si c'en est un, le signaler à Simon ; puis --acquitter ${l.id}`);
      } else {
        await depot.marquer(l.id, 'supprime', 'deja_absent');
        b.dejaAbsents++;
      }
    } catch (e) {
      if (estArretGmail(e)) throw e;
      if (e instanceof ErreurGmail && e.code === 'brouillon_etranger') b.refuses++;
      else b.echecs++;
      journal(`ligne ${l.id} : suppression non faite (${e instanceof ErreurGmail ? e.code : erreurCourte(e)})`);
    }
  }
  b.restants = (await depot.aSupprimer()).length;
  b.sansResultat = await depot.sansResultat();
  b.nonAcquittes = await depot.envoyesNonAcquittes();
  return b;
}

// 0 si plus rien ne reste et qu'aucun envoi n'attend d'acquittement, 1 sinon.
export const sortieNettoyage = (b: BilanNettoyage): 0 | 1 =>
  (b.restants === 0 && b.sansResultat === 0 && b.envoyes === 0 && b.nonAcquittes.length === 0 ? 0 : 1);

export interface Verification {
  restants: number;
  encoreDansGmail: number;
  sansResultat: number;
  nonAcquittes: number[];
}

export async function verifier(depot: DepotNettoyage, g: GmailNettoyage): Promise<Verification> {
  await exigerBoite(g);
  const lignes = await depot.aSupprimer();
  let encoreDansGmail = 0;
  for (const l of lignes) if (await g.existe(l.brouillonGmailId)) encoreDansGmail++;
  return { restants: lignes.length, encoreDansGmail, sansResultat: await depot.sansResultat(), nonAcquittes: await depot.envoyesNonAcquittes() };
}

export const sortieVerification = (v: Verification): 0 | 1 =>
  (v.restants === 0 && v.sansResultat === 0 && v.nonAcquittes.length === 0 ? 0 : 1);

// Envoi signalé à Simon : la ligne garde son statut envoye (trace de l'incident) et cesse de compter.
export async function acquitter(depot: DepotNettoyage, id: number): Promise<void> {
  if (!(await depot.acquitter(id))) throw new Error(`ligne ${id} : aucun brouillon envoye à acquitter`);
}

// Création sans résultat cherchée à la main dans les brouillons de la boîte (rien trouvé, ou retiré à la main) : cesse de compter.
export async function solder(depot: DepotNettoyage, id: number): Promise<void> {
  if (!(await depot.solder(id))) throw new Error(`ligne ${id} : aucune création sans résultat à solder`);
}

const USAGE = 'usage : node --env-file=.env jobs/nettoyer.ts [--verifier | --acquitter <id> | --solder <id>]';

// Id de ligne après `option` ; null si l'option manque. --acquitter et --solder s'excluent.
function lireId(argv: string[], option: '--acquitter' | '--solder'): number | null {
  if (argv.includes('--acquitter') && argv.includes('--solder')) throw new Error(USAGE);
  const i = argv.indexOf(option);
  if (i < 0) return null;
  const v = argv[i + 1];
  if (v === undefined || !/^[1-9]\d*$/.test(v)) throw new Error(USAGE);
  return Number(v);
}

export const lireAcquittement = (argv: string[]): number | null => lireId(argv, '--acquitter');
export const lireSolde = (argv: string[]): number | null => lireId(argv, '--solder');

const listeEnvois = (ids: number[]): string =>
  `envois non acquittés : ${ids.length}${ids.length === 0 ? '' : ` (lignes ${ids.join(', ')} ; une fois signalés à Simon : --acquitter <id>)`}`;

const listeCreations = (ids: number[]): string => `créations sans résultat connu : ${ids.length}` +
  (ids.length === 0 ? '' : ` (lignes ${ids.join(', ')} ; une fois cherchées à la main dans les brouillons de la boîte : --solder <id>)`);

// --- Branchement réel ---

// Requêtes seules (le test lit leur SQL sans base). Non acquittée : detail null, hors_fil ou tout autre que 'acquitte'.
export function requeteNonAcquittes(db: Pick<Db, 'select'>) {
  return db.select({ id: brouillons.id }).from(brouillons)
    .where(and(eq(brouillons.statut, 'envoye'), sqlBrut`${brouillons.detail} is distinct from ${'acquitte'}`))
    .orderBy(brouillons.id);
}

export function requeteAcquitter(db: Pick<Db, 'update'>, id: number) {
  return db.update(brouillons).set({ detail: 'acquitte' })
    .where(and(eq(brouillons.id, id), eq(brouillons.statut, 'envoye')))
    .returning({ id: brouillons.id });
}

// Création sans résultat connu : detail « creation_… », aucun id Gmail, pas encore soldée (creation_verifiee).
const sansResultatSql = () =>
  and(like(brouillons.detail, 'creation\\_%'), isNull(brouillons.brouillonGmailId), ne(brouillons.detail, 'creation_verifiee'));

export function requeteSansResultat(db: Pick<Db, 'select'>) {
  return db.select({ id: brouillons.id }).from(brouillons).where(sansResultatSql());
}

export function requeteSolder(db: Pick<Db, 'update'>, id: number) {
  return db.update(brouillons).set({ detail: 'creation_verifiee' })
    .where(and(eq(brouillons.id, id), sansResultatSql()))
    .returning({ id: brouillons.id });
}

const idsSansResultat = async (db: Db): Promise<number[]> => (await requeteSansResultat(db).orderBy(brouillons.id)).map((l) => l.id);

function depotReel(db: Db): DepotNettoyage {
  return {
    async aSupprimer() {
      const lignes = await db.select({
        id: brouillons.id, brouillonGmailId: brouillons.brouillonGmailId, filId: brouillons.filId, filGmailCree: brouillons.filGmailCree,
        empreinte: brouillons.empreinte, creeLe: brouillons.creeLe,
      }).from(brouillons)
        .where(and(eq(brouillons.statut, 'cree'), isNull(brouillons.supprimeLe), isNotNull(brouillons.brouillonGmailId)))
        .orderBy(brouillons.id);
      return lignes.map((l) => ({ ...l, brouillonGmailId: l.brouillonGmailId! }));
    },
    async marquer(id, statut, detail) {
      await db.update(brouillons)
        .set({ statut, ...(statut === 'supprime' ? { supprimeLe: sqlBrut`now()` } : {}), ...(detail === null ? {} : { detail }) })
        .where(eq(brouillons.id, id));
    },
    sansResultat: async () => (await requeteSansResultat(db)).length,
    envoyesNonAcquittes: async () => (await requeteNonAcquittes(db)).map((l) => l.id),
    acquitter: async (id) => (await requeteAcquitter(db, id)).length > 0,
    solder: async (id) => (await requeteSolder(db, id)).length > 0,
  };
}

// SAV_CLE_HACHAGE : la preuve de propriété recalcule l'empreinte (HMAC) du brouillon relu.
const VARIABLES = ['DATABASE_URL', 'SAV_MAILBOX', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'SAV_CLE_HACHAGE'] as const;

async function main(argv: string[]): Promise<number> {
  const aAcquitter = lireAcquittement(argv);
  const aSolder = lireSolde(argv);
  if (aAcquitter !== null || aSolder !== null) { // base seule : ni Gmail ni clé
    if (!process.env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
    const base = ouvrir(process.env.DATABASE_URL);
    try {
      await exigerTables(base.sql, ['brouillons']);
      const depot = depotReel(base.db);
      if (aAcquitter !== null) {
        await acquitter(depot, aAcquitter);
        console.log(`ligne ${aAcquitter} acquittée (statut envoye inchangé) ; ${listeEnvois(await depot.envoyesNonAcquittes())}`);
      } else {
        await solder(depot, aSolder!);
        console.log(`ligne ${aSolder} soldée (creation_verifiee, statut inchangé) ; ${listeCreations(await idsSansResultat(base.db))}`);
      }
      return 0;
    } finally {
      await base.fermer();
    }
  }
  const manquantes = VARIABLES.filter((k) => !process.env[k]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  exigerCleHachage(); // clé trop courte ou au modèle : arrêt avant tout appel, plutôt qu'un refus par ligne
  const env = process.env as Record<(typeof VARIABLES)[number], string>;
  const token = await accessToken(env.GOOGLE_REFRESH_TOKEN, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  const config = { token, boite: env.SAV_MAILBOX };
  const g: GmailNettoyage = {
    boite: env.SAV_MAILBOX,
    profil: () => lireProfil(config),
    supprimer: (id, empreinte) => supprimerBrouillon(config, id, empreinte),
    existe: async (id) => (await lireBrouillon(config, id)) !== null,
    lireFil: (id) => getThread(token, id),
    chercherEnvoyes: () => listThreadIds(token, REQUETE_ENVOYES),
  };
  const base = ouvrir(env.DATABASE_URL);
  try {
    await exigerTables(base.sql, ['brouillons']);
    const depot = depotReel(base.db);
    if (argv.includes('--verifier')) {
      const v = await verifier(depot, g);
      console.log(`restants en base : ${v.restants} (dont encore dans Gmail : ${v.encoreDansGmail}) ; ` +
        `${listeCreations(await idsSansResultat(base.db))} ; ${listeEnvois(v.nonAcquittes)}`);
      return sortieVerification(v);
    }
    const b = await nettoyer(depot, g);
    console.log(`supprimés : ${b.supprimes} ; déjà absents : ${b.dejaAbsents} ; ENVOYÉS : ${b.envoyes} ; refusés : ${b.refuses} ; ` +
      `en échec : ${b.echecs} ; restants : ${b.restants} ; ${listeCreations(await idsSansResultat(base.db))} ; ${listeEnvois(b.nonAcquittes)}`);
    return sortieNettoyage(b);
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
      const notre = e instanceof Error
        && /^(usage|variables manquantes|tables absentes|jeton Gmail d'une autre boîte|SAV_CLE_HACHAGE absente|ligne \d+ : aucune? (brouillon envoye|création sans résultat))/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
