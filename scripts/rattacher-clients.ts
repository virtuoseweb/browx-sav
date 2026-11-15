// Rattrapage de l'identité de la cliente sur les demandes déjà décidées (lot « identité de la cliente », jobs/identite.ts).
// `node --env-file=.env scripts/rattacher-clients.ts [--max N] [--apres ID] [--dry-run]`
// Pour chaque demande dont la décision la plus récente (hors rejeu) n'a pas d'identité : lecture du fil Gmail (le dernier message de la cliente),
// puis de Shopify (commandes de son adresse, client, sinon recherche par le nom lu), puis ÉCRITURE DANS NOTRE BASE SEULEMENT : les colonnes
// d'identité de cette décision (client_shopify_id, commandes_retrouvees, retrouve_par, categorie_formulaire). Aucune écriture Gmail ni Shopify,
// aucun envoi, aucune décision du routeur modifiée.
// Bornes : --max (défaut 50, au plus 500) demandes par exécution, au plus NOMS_MAX_PAR_PASSAGE recherches par le nom, une lecture Gmail et au plus
// quatre lectures Shopify par demande. --apres ID : reprend avant cette décision (la dernière traitée est affichée) ; sans lui, une exécution
// traite les demandes les plus récentes sans identité. Idempotent : une demande déjà rattachée n'est plus choisie ; une demande sans résultat
// n'écrit rien (elle sera revue par une exécution sans --apres, ce qui est voulu : la cliente peut apparaître dans Shopify plus tard).
// --dry-run : lit tout, n'écrit rien, affiche les comptes. Sortie : comptes seulement (jamais un nom, une adresse ni un texte client).
import { and, desc, eq, isNull, like, lt, not } from 'drizzle-orm';
import { accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { ErreurAuthShopify, ErreurShopify, clientParNomExact, clientsDesCommandes, commandesDuClient, obtenirJeton } from '../connectors/shopify.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { categorieCanonique } from '../core/route.ts';
import { NOMS_MAX_PAR_PASSAGE, identifierClient } from '../jobs/identite.ts';
import type { SourcesIdentite } from '../jobs/identite.ts';
import { analyserFil, numerosCites } from '../jobs/entree.ts';
import { ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { decisions } from '../store/schema.ts';

export const MAX_DEFAUT = 50;
export const MAX_ABSOLU = 500;

export interface SourcesRattrapage extends SourcesIdentite {
  lireFil(id: string): Promise<FilGmail>;
  commandesDuClient(email: string, maintenant: Date): Promise<CommandeShopify[]>;
}

export interface Parametres { max: number; apres: number | null; dryRun: boolean; boite: string; maintenant: Date }
export interface Bilan {
  examinees: number; rattachees: number; sansResultat: number; fil_illisible: number; ecartees: number; erreurs: number; derniere: number | null;
}

const estDonnee = (e: unknown): boolean => e instanceof ErreurShopify && !(e instanceof ErreurAuthShopify) && (e.code === 'argument_invalide' || e.code === 'lecture_partielle');

export async function rattacher(db: Db, sources: SourcesRattrapage, p: Parametres, journal: (ligne: string) => void = () => {}): Promise<Bilan> {
  const max = Math.min(Math.max(1, Math.trunc(p.max)), MAX_ABSOLU);
  const bilan: Bilan = { examinees: 0, rattachees: 0, sansResultat: 0, fil_illisible: 0, ecartees: 0, erreurs: 0, derniere: null };
  // Décision la plus récente de chaque fil, hors rejeu, sans identité : une ligne par fil (le fil porte la demande).
  const lignes = await db.selectDistinctOn([decisions.filId], { id: decisions.id, filId: decisions.filId, identite: decisions.retrouvePar, retenu: decisions.numeroRetenu, extraits: decisions.numerosExtraits })
    .from(decisions)
    .where(and(not(like(decisions.versionRouteur, '%\\-rejeu')), p.apres === null ? undefined : lt(decisions.id, p.apres)))
    .orderBy(decisions.filId, desc(decisions.decideLe), desc(decisions.id));
  const candidates = lignes.filter((l) => l.identite === null).sort((a, b) => b.id - a.id).slice(0, max);
  const budgetNoms = { restant: NOMS_MAX_PAR_PASSAGE };
  for (const c of candidates) {
    bilan.examinees++;
    bilan.derniere = c.id;
    try {
      let fil: FilGmail;
      try {
        fil = await sources.lireFil(c.filId);
      } catch {
        bilan.fil_illisible++;
        continue;
      }
      const a = analyserFil(fil, p.boite);
      if (a.type !== 'retenu' || a.fil.demandeur === '') {
        bilan.ecartees++;
        continue;
      }
      const f = a.fil;
      let historique: CommandeShopify[] = [];
      let lue = false;
      try {
        historique = await sources.commandesDuClient(f.demandeur, p.maintenant);
        lue = true;
      } catch (e) {
        if (!estDonnee(e)) throw e;
      }
      // N° cités par la décision : une commande passée avec une autre adresse rattache la demande quand le nom concorde (jobs/identite.ts).
      const cites = [...new Set([...numerosCites(f, null, null), ...(c.retenu === null ? [] : [c.retenu]), ...(c.extraits ?? [])])];
      const identite = await identifierClient(sources, f, historique, lue, cites, (e) => e instanceof ErreurAuthShopify, budgetNoms);
      const categorie = f.canal === 'formulaire' ? categorieCanonique(f.categorie) : null;
      if (identite === null && categorie === null) {
        bilan.sansResultat++;
        continue;
      }
      if (!p.dryRun) {
        await db.update(decisions).set({
          clientShopifyId: identite?.clientShopifyId ?? null, commandesRetrouvees: identite === null ? null : identite.commandesRetrouvees,
          retrouvePar: identite?.retrouvePar ?? null, categorieFormulaire: categorie,
        }).where(and(eq(decisions.id, c.id), isNull(decisions.retrouvePar)));
      }
      bilan.rattachees++;
      journal(`décision ${c.id} : ${identite === null ? 'catégorie seule' : `identité par ${identite.retrouvePar}${identite.clientShopifyId === null ? ' (client incertain)' : ''}`}`);
    } catch {
      bilan.erreurs++; // arrêt de cette demande seulement : le détail (qui peut porter une adresse) n'est jamais affiché
    }
  }
  return bilan;
}

export function lireArguments(argv: string[], env: Record<string, string | undefined>, maintenant: Date): Parametres | string {
  let max = MAX_DEFAUT;
  let apres: number | null = null;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--dry-run') dryRun = true;
    else if (a === '--max' || a === '--apres') {
      const v = argv[++i] ?? '';
      if (!/^\d{1,9}$/.test(v) || (a === '--max' && Number(v) < 1)) return `valeur invalide pour ${a}`;
      if (a === '--max') max = Math.min(Number(v), MAX_ABSOLU);
      else apres = Number(v);
    } else return `argument inconnu : ${a}`;
  }
  const boite = env.SAV_MAILBOX?.trim() ?? '';
  if (boite === '') return 'SAV_MAILBOX absente';
  return { max, apres, dryRun, boite, maintenant };
}

async function main(argv: string[]): Promise<number> {
  const env = process.env;
  const p = lireArguments(argv, env, new Date());
  if (typeof p === 'string') {
    console.error(p);
    return 2;
  }
  const manque = ['DATABASE_URL', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION']
    .filter((n) => (env[n] ?? '') === '');
  if (manque.length > 0) {
    console.error(`variables absentes : ${manque.join(', ')}`);
    return 2;
  }
  const gmail = await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
  const shopify = { handle: env.SHOPIFY_STORE_HANDLE!, clientId: env.SHOPIFY_CLIENT_ID!, clientSecret: env.SHOPIFY_CLIENT_SECRET!, version: env.SHOPIFY_API_VERSION! };
  const { jeton } = await obtenirJeton(shopify);
  const base = ouvrir(env.DATABASE_URL!);
  try {
    const bilan = await rattacher(base.db, {
      lireFil: (id) => getThread(gmail, id),
      commandesDuClient: (email, maintenant) => commandesDuClient(shopify, jeton, email, maintenant),
      clientsDesCommandes: (numeros) => clientsDesCommandes(shopify, jeton, numeros),
      clientParNom: (nom) => clientParNomExact(shopify, jeton, nom),
    }, p, console.log);
    console.log(`${p.dryRun ? 'à blanc : ' : ''}${JSON.stringify(bilan)}`);
    return bilan.erreurs > 0 ? 1 : 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, () => { console.error('échec'); process.exitCode = 1; });
}
