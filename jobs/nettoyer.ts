// Nettoyage des brouillons de test : `node --env-file=.env jobs/nettoyer.ts [--verifier | --acquitter <id> | --solder <id>]`.
// D'abord users.getProfile : un jeton d'une autre boîte que SAV_MAILBOX arrête tout (aucun DELETE, aucune mise à jour).
// Supprime de Gmail chaque brouillon enregistré (statut cree, non supprimé), après la vérification de propriété de
// connectors/gmail-brouillons.ts (destinataire = la boîte seule, sans copie ni copie cachée, ligne de test en tête, empreinte
// du corps égale à celle de la création), puis le marque supprimé. Un brouillon refusé ou en panne garde sa ligne.
// Brouillon déjà absent : son fil d'origine (fil_id) puis son fil réel (fil_gmail_cree, différent si hors_fil) sont relus ; faute
// d'envoi, toute la boîte est cherchée (in:sent, ligne de test entre guillemets, une recherche par nettoyage) et les fils trouvés
// relus. Un message SENT qui commence par la ligne de test et dont l'empreinte (HMAC du texte) égale celle de la ligne prouve un
// envoi (statut envoye, journal explicite) : dans ses deux fils s'il est daté après cree_le, ou dans un fil trouvé par la recherche.
// Sinon envoi possible (statut envoye, détail envoi_possible, à vérifier à la main) : un message SENT à ligne de test daté après
// cree_le, d'une autre empreinte (brouillon retouché puis envoyé), dans ses fils ou un fil trouvé ; à défaut, un message SENT de
// ses fils daté après cree_le (ligne de test retirée ; une réponse de l'équipe ne s'en distingue pas). Un message rattaché à une
// autre ligne (son empreinte, tous statuts, ou retenu comme preuve exacte pour une autre ligne de ce nettoyage) ne compte jamais ;
// un envoi possible peut alerter plusieurs lignes (sens sûr). Sinon deja_absent.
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
  // Empreintes de toutes les lignes, tous statuts. Facultatif (faux dépôts des sondes) : absent, aucun message n'est rattaché à
  // une autre ligne par son empreinte, ce qui ajoute des envois possibles et n'en retire jamais.
  empreintes?(): Promise<{ id: number; empreinte: string | null }[]>;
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

type Message = FilGmail['messages'][number];
const estEnvoye = (m: Message): boolean => m.labelIds.includes('SENT') && !m.labelIds.includes('DRAFT');
// Un brouillon disparu a pu être envoyé (clic sur « Envoyer ») : il est alors dans son fil, libellé SENT, ligne de test en tête.
const deTest = (m: Message): boolean => estEnvoye(m) && m.texte.startsWith(LIGNE_TEST);
type Envoi = { preuve: boolean; ou: string; message: string; retouche: boolean };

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
  const empreintes = (await depot.empreintes?.()) ?? [];
  const retenus = new Map<string, number>(); // id de message Gmail → ligne à qui ce nettoyage l'a attribué
  const nomFil = (l: LigneNettoyage, id: string): string => (id === l.filId ? `fil ${hacherId(id)}` : `fil réel ${hacherId(id)}, hors du fil d'origine`);
  const nomTrouve = (id: string): string => `fil ${hacherId(id)} trouvé par la recherche in:sent de toute la boîte`;
  // Envoi d'un brouillon absent. Preuve : message SENT à ligne de test d'empreinte égale, dans son fil ou son fil réel (hors_fil)
  // s'il est postérieur à cree_le, ou ailleurs dans la boîte (recherche in:sent). Sinon envoi possible, à vérifier à la main : SENT à
  // ligne de test postérieur d'une autre empreinte (brouillon retouché), puis SENT postérieur de ses fils (ligne de test retirée).
  // Un message rattaché à une autre ligne (empreinte, ou retenu plus tôt dans ce nettoyage) ne compte pas. null : aucun envoi.
  async function envoi(l: LigneNettoyage): Promise<Envoi | null> {
    const apres = (m: Message): boolean => m.date > l.creeLe.getTime();
    const sien = (m: Message): boolean => l.empreinte !== null && empreinteTexte(m.texte) === l.empreinte;
    const ailleurs = (m: Message): boolean => {
      const r = retenus.get(m.id);
      if (r !== undefined && r !== l.id) return true;
      const e = empreinteTexte(m.texte);
      return empreintes.some((x) => x.id !== l.id && x.empreinte === e);
    };
    const chercher = async (ids: string[], nom: (id: string) => string, ok: (m: Message) => boolean, preuve: boolean, retouche: boolean) => {
      for (const id of ids) {
        const m = (await lire(id)).messages.find(ok);
        if (m !== undefined) return { preuve, ou: nom(id), message: m.id, retouche };
      }
      return null;
    };
    const siens = [...new Set([l.filId, l.filGmailCree].filter((id): id is string => typeof id === 'string'))];
    const parSiens = (id: string): string => nomFil(l, id);
    const prouve = await chercher(siens, parSiens, (m) => deTest(m) && apres(m) && sien(m), true, false);
    if (prouve !== null) return prouve;
    recherche ??= g.chercherEnvoyes();
    const trouves = (await recherche).filter((id) => !siens.includes(id)); // ses fils sont déjà relus ci-dessus
    return await chercher(trouves, (id) => `${nomTrouve(id)}, même empreinte`, (m) => deTest(m) && sien(m), true, false)
      ?? await chercher(siens, parSiens, (m) => deTest(m) && apres(m) && !ailleurs(m), false, true)
      ?? await chercher(trouves, nomTrouve, (m) => deTest(m) && apres(m) && !ailleurs(m), false, true)
      ?? await chercher(siens, parSiens, (m) => estEnvoye(m) && apres(m) && !ailleurs(m), false, false);
  }
  for (const l of await depot.aSupprimer()) {
    try {
      let trouve: Envoi | null;
      if ((await g.supprimer(l.brouillonGmailId, l.empreinte)) === 'supprime') {
        await depot.marquer(l.id, 'supprime', null);
        b.supprimes++;
      } else if ((trouve = await envoi(l)) !== null) {
        await depot.marquer(l.id, 'envoye', trouve.preuve ? null : 'envoi_possible');
        // Seule une preuve exacte réserve le message : un envoi possible peut alerter plusieurs lignes (sens sûr), sinon la ligne
        // vraiment envoyée, traitée après, serait soldée deja_absent (cas X5).
        if (trouve.preuve) retenus.set(trouve.message, l.id);
        b.envoyes++;
        journal(trouve.preuve
          ? `ligne ${l.id} : brouillon de test ENVOYÉ depuis la boîte (${trouve.ou}, message SENT qui commence par la ligne de test) : ` +
            `à signaler à Simon, vérifier le destinataire dans les messages envoyés, puis --acquitter ${l.id}`
          : `ligne ${l.id} : envoi possible : vérifier à la main que ce n'est pas notre brouillon (${trouve.ou}, message SENT postérieur à la ` +
            `création, ${trouve.retouche ? 'qui commence par la ligne de test, empreinte différente : brouillon retouché' : 'sans la ligne de test'}) ; ` +
            `si c'en est un, le signaler à Simon ; puis --acquitter ${l.id}`);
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

// Id de ligne après `option` ; null si l'option manque. --verifier, --acquitter et --solder s'excluent.
function lireId(argv: string[], option: '--acquitter' | '--solder'): number | null {
  if (['--verifier', '--acquitter', '--solder'].filter((o) => argv.includes(o)).length > 1) throw new Error(USAGE);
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

// Empreintes de toutes les lignes, tous statuts : un envoi qu'elles rattachent à une autre ligne n'est pas attribué à celle-ci.
export function requeteEmpreintes(db: Pick<Db, 'select'>) {
  return db.select({ id: brouillons.id, empreinte: brouillons.empreinte }).from(brouillons).where(isNotNull(brouillons.empreinte));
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
    empreintes: () => requeteEmpreintes(db),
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
