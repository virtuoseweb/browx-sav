// Agrégat quotidien des ventes (lot ventes-produits) : `node --env-file=.env jobs/ventes.ts [--rattrapage <jours ≤ 90>] [--sonde]`, lancé par le job `ventes`
// de .github/workflows/passage.yml après le passage (cron, `planifie` et `courant` seulement, `continue-on-error`).
// Script à part, pas une étape du passage : son échec, sa durée et son verrou restent hors du passage et de la veille ; aucune ligne dans `passages`.
//
// Lecture Shopify INCRÉMENTALE, en lecture seule (documents `query`, aucune donnée personnelle) :
//   1. commandes mises à jour depuis `ventes:maj` − 10 min (marge du retard d'index Shopify), triées par mise à jour : à chaque page, UNE transaction
//      marque `a_refaire` les jours de Paris touchés (date de création de la commande), puis avance `ventes:maj` au dernier updatedAt lu (jamais en arrière) ;
//      lecture finie : `ventes:maj` = instant de départ du lancement ;
//   2. jours manquants des 60 derniers jours : marqués à refaire (un jour sans commande est calculé vide, il ne reste pas « absent ») ;
//   3. chaque jour `a_refaire`, les plus récents d'abord : tout le jour (created_at de minuit à minuit de Paris, toutes les lignes) ; lu en entier, il REMPLACE
//      le jour dans les deux tables et lève `a_refaire` (une transaction) ; sinon rien n'est écrit. Remplacer le jour entier rend le calcul idempotent.
// Interrupteur RGPD VENTES_DETAIL (detailAutorise, valeur exacte « oui ») : coupé, le jour et les produits sont écrits comme toujours mais AUCUNE ligne de commande,
// detail_le reste nul et aucune clé de cliente n'est calculée (finalité « pilotage commercial » pas encore validée par Brow.X ; état actuel : coupé).
// Limite connue, dite aussi dans docs/architecture.md : une commande SUPPRIMÉE n'apparaît plus dans la lecture `updated_at:>=` ; son jour n'est donc pas marqué
// à refaire et l'agrégat la garde (commande et montant) jusqu'à ce que ce jour soit recalculé (une autre commande du même jour change) ou rattrapé (--rattrapage).
// Remboursements et annulations : ils font avancer updatedAt de la commande (hypothèse à sonder : --sonde, échantillon des 60 derniers jours trié par création),
// donc le jour de création de la commande est refait ;
// `totalPriceSet` est le montant TTC d'origine, une annulée est exclue des commandes, du total et des quantités (comptée à part), `totalRefundedSet` est gardé à part.
// Reprise après coupure : chaque page et chaque jour sont durables seuls ; relancer reprend à `ventes:maj` et aux jours encore `a_refaire`.
// Bornes : 4 minutes, 200 pages, réserve de points du seau (partagé avec l'application). Le délai est un signal passé à TOUS les appels Shopify (échange du jeton
// compris) : un appel bloqué est coupé au budget, pas seulement entre deux pages. Borne atteinte : sortie 0, le reste repart au lancement suivant.
// Seuls les jours de la fenêtre suivie (aujourd'hui − 60 à aujourd'hui) sont marqués et recalculés, hors rattrapage : une vieille commande mise à jour ne coûte rien.
// Crons doublés : sortie immédiate si `ventes:maj` a moins de 60 minutes et qu'aucun jour n'est à refaire. Samedi : aucun lancement (le job suit les passages, dimanche à vendredi).
// Premier lancement sans état : `ventes:maj` = instant de départ, les 60 derniers jours à refaire.
// Rattrapage manuel (`--rattrapage 90` au plus) : marque les N derniers jours à refaire puis les recalcule, budget 15 minutes, sans toucher à `ventes:maj`.
// Sans la portée read_all_orders, Shopify omet en silence les commandes de plus de 60 jours : le jour resterait « vide » à tort. Il reste donc à refaire (jamais écrit)
// et le journal le dit. La page exige le jour aujourd'hui − 60 (D − 59) : sans cette portée, il ne peut pas être lu, la page reste sur la lecture directe, et le lancement
// sort en erreur (1) pour que ce ne soit pas un succès silencieux. La portée est une précondition du lot (docs/capacites-sav.md).
// Code de sortie : 0 (y compris borne atteinte, interrupteur d'arrêt, autre lancement en cours, rien à faire) ; 1 configuration, base ou Shopify en échec, ou jour exigé
// par la page illisible faute de portée (hors rattrapage).
// Mes chiffres (§D.6) : chaque jour recalculé écrit aussi son niveau commande et ligne (deux clés hachées, aucune donnée personnelle en clair) ; le catalogue est
// relu avant le recalcul (au plus une fois par 24 h, non bloquant) pour le coût des lignes. SAV_CLE_HACHAGE est exigée avant toute lecture. Une rotation de la
// clé change toutes les clés : les clientes ne se rapprochent plus d'une période à l'autre jusqu'à la réécriture complète (jobs/ventes-histo.ts --reecrire).
// « Actualiser » (jobs/ventes-actualiser.ts) passe `forcer` (pas de règle d'une heure) et `joursForces` (les N derniers jours sont relus même sans commande modifiée).
import { ErreurAuthShopify, ErreurQuotaShopify, ErreurShopify, capaciteDuSeau, commandesDuJour, commandesMisesAJour, obtenirJeton, porteeLecture, sonderMisesAJour } from '../connectors/shopify.ts';
import type { ConfigShopify, JetonShopify } from '../connectors/shopify.ts';
import { exigerCleHachage } from '../core/hachage.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import {
  JOURS_SUIVIS, avancerMaj, deverrouillerVentes, ecrireJour, hacheurDeLEnvironnement, joursARefaire, lireCoutsVariantes, lireMaj, marquerJours, marquerJoursManquants, verrouillerVentes,
} from '../store/ventes.ts';
import { agregerJour, bornesDuJour, detailAutorise, jourDeParis, jourPlus, joursDe, MARGE_MAJ_MS } from '../store/ventes-calcul.ts';
import type { Hacheur } from '../store/ventes-calcul.ts';
import { rafraichirCatalogue } from './ventes-catalogue.ts';
import { ecrireResume } from './resume.ts';

export const BUDGET_MS = 4 * 60_000;
export const PAGES_MAX = 200;
export const BUDGET_RATTRAPAGE_MS = 15 * 60_000;
export const PAGES_MAX_RATTRAPAGE = 1_000;
export const RATTRAPAGE_JOURS_MAX = 90;
export const FRAICHEUR_MS = 60 * 60_000; // un second cron dans l'heure ne refait rien
export const ATTENTE_RESERVE_MAX_MS = 20_000; // un job peut attendre que le seau remonte plus longtemps qu'une page d'affichage
const JOURS_SANS_PORTEE = 59; // aujourd'hui − 60 et avant : read_all_orders nécessaire (la fenêtre de 60 jours de Shopify court de l'instant, pas du jour civil)

export interface OptionsVentes {
  db: Db;
  config: ConfigShopify;
  maintenant: Date; // instant de départ du lancement
  rattrapageJours?: number; // 1 à 90
  budgetMs?: number;
  signal?: AbortSignal; // annulation de l'appelant (Actualiser) : coupe la lecture comme la borne de temps
  pagesMax?: number;
  jeton?: JetonShopify; // sinon échangé à la première lecture
  journal?: (ligne: string) => void;
  // Niveau commande (RGPD, VENTES_DETAIL) : `detail: true` seulement si detailAutorise(env) l'a décidé ; absent ou faux, aucune ligne de commande n'est écrite, detail_le reste
  // nul et aucune clé n'est calculée. Le hacheur (hacheurDeLEnvironnement en production) n'est exigé et appelé que pour le détail.
  detail?: boolean;
  hacheur?: Hacheur;
  forcer?: boolean; // ignore la règle « second lancement dans l'heure » (Actualiser)
  joursForces?: number; // 1 à 7 : les N derniers jours (aujourd'hui compris) sont marqués à refaire avant la lecture
}

export interface BilanVentes {
  etat: 'ok' | 'borne' | 'rapide'; // rapide : second cron dans l'heure ; borne : temps, pages ou points atteints
  amorce: boolean;
  pagesMisesAJour: number;
  commandesTouchees: number;
  joursMarques: number;
  joursRecalcules: string[];
  joursRestants: string[]; // encore `a_refaire` à la fin
  joursSansPortee: string[]; // à refaire mais trop anciens sans read_all_orders
  majLe: Date | null;
}

const vide = (): BilanVentes => ({ etat: 'ok', amorce: false, pagesMisesAJour: 0, commandesTouchees: 0, joursMarques: 0, joursRecalcules: [], joursRestants: [], joursSansPortee: [], majLe: null });

export async function lancerVentes(o: OptionsVentes): Promise<BilanVentes> {
  // L'obligation ne repose pas que sur le type : sans hacheur, des jours seraient écrits avec detail_le posé et des clés nulles, que le remplissage saute ensuite.
  // Elle ne vaut que pour le détail : coupé, rien n'est haché.
  const detail = o.detail === true;
  const hacheur = detail ? o.hacheur : undefined;
  if (detail && (typeof (o as { hacheur?: Partial<Hacheur> }).hacheur?.commande !== 'function' || typeof (o as { hacheur?: Partial<Hacheur> }).hacheur?.client !== 'function')) throw new Error('lancerVentes : hacheur obligatoire (hacheurDeLEnvironnement en production)');
  const journal = o.journal ?? ((l: string) => console.log(l));
  const rattrapage = o.rattrapageJours;
  if (rattrapage !== undefined && (!Number.isInteger(rattrapage) || rattrapage < 1 || rattrapage > RATTRAPAGE_JOURS_MAX)) throw new Error(`--rattrapage : un nombre de jours de 1 à ${RATTRAPAGE_JOURS_MAX}`);
  if (o.joursForces !== undefined && (!Number.isInteger(o.joursForces) || o.joursForces < 1 || o.joursForces > 7)) throw new Error('joursForces : un nombre de jours de 1 à 7');
  const depart = o.maintenant;
  const budget = o.budgetMs ?? (rattrapage === undefined ? BUDGET_MS : BUDGET_RATTRAPAGE_MS);
  const echeance = Date.now() + budget;
  const portee = { signal: o.signal ? AbortSignal.any([AbortSignal.timeout(budget), o.signal]) : AbortSignal.timeout(budget), echeance };
  let pagesRestantes = o.pagesMax ?? (rattrapage === undefined ? PAGES_MAX : PAGES_MAX_RATTRAPAGE);
  const continuer = (): boolean => Date.now() < echeance && pagesRestantes > 0;
  const bilan = vide();
  let jeton = o.jeton;
  const jetonShopify = async (): Promise<JetonShopify> => (jeton ??= await obtenirJeton(o.config));
  const aujourdhui = jourDeParis(depart);
  const debutFenetre = jourPlus(aujourdhui, 1 - JOURS_SUIVIS);

  try {
    return await porteeLecture.run(portee, corps);
  } catch (e) {
    // Quota Shopify ou borne de temps coupant un appel en vol : pas une panne, la reprise se fait au lancement suivant (rien n'est perdu, chaque page et chaque jour
    // sont durables seuls).
    const coupe = e instanceof ErreurShopify && portee.signal.aborted;
    if (e instanceof ErreurQuotaShopify || coupe) {
      journal(coupe ? 'ventes : borne de temps atteinte, le reste repart au lancement suivant' : 'ventes : quota Shopify atteint, le reste repart au lancement suivant');
      bilan.etat = 'borne';
      bilan.joursRestants = await joursARefaire(o.db);
      bilan.majLe = await lireMaj(o.db);
      return bilan;
    }
    throw e;
  }

  async function corps(): Promise<BilanVentes> {
    const maj = await lireMaj(o.db);
    if (o.joursForces !== undefined) await marquerJours(o.db, joursDe(jourPlus(aujourdhui, 1 - o.joursForces), aujourdhui));
    if (rattrapage !== undefined) {
      const jours = joursDe(jourPlus(aujourdhui, 1 - rattrapage), aujourdhui);
      await marquerJours(o.db, jours);
      bilan.joursMarques = jours.length;
    } else if (maj === null) {
      // Premier lancement : tout est à lire, rien ne l'est. Le curseur et le marquage des 60 jours sont posés ensemble.
      await o.db.transaction(async (tx) => {
        await marquerJours(tx, joursDe(jourPlus(aujourdhui, 1 - JOURS_SUIVIS), aujourdhui));
        await avancerMaj(tx, depart);
      });
      bilan.amorce = true;
      bilan.joursMarques = JOURS_SUIVIS;
    } else {
      if (!o.forcer && depart.getTime() - maj.getTime() < FRAICHEUR_MS && (await joursARefaire(o.db, debutFenetre)).length === 0) {
        bilan.etat = 'rapide';
        bilan.majLe = maj;
        return bilan;
      }
      const jt = await jetonShopify();
      const lecture = await commandesMisesAJour(o.config, jt.jeton, new Date(maj.getTime() - MARGE_MAJ_MS), {
        pagesMax: pagesRestantes, continuer, attenteReserveMaxMs: ATTENTE_RESERVE_MAX_MS,
        async surPage(page) {
          bilan.pagesMisesAJour++;
          pagesRestantes--;
          bilan.commandesTouchees += page.length;
          const jours = [...new Set(page.map((c) => jourDeParis(c.creeeLe)))].filter((j) => j >= debutFenetre);
          const dernier = page.reduce((m, c) => Math.max(m, c.misAJourLe.getTime()), 0);
          // Une transaction : les jours touchés d'abord, puis le curseur. Une coupure entre les deux ne perd rien (le curseur n'a pas avancé).
          await o.db.transaction(async (tx) => {
            await marquerJours(tx, jours);
            if (dernier > 0) await avancerMaj(tx, new Date(dernier));
          });
          bilan.joursMarques += jours.length;
        },
      });
      if (lecture.complet) await avancerMaj(o.db, depart);
      else bilan.etat = 'borne';
    }

    // Les jours des 60 derniers jours sans ligne sont créés « à refaire » : un jour sans commande se calcule vide, il ne reste pas absent.
    if (rattrapage === undefined && !bilan.amorce) bilan.joursMarques += await marquerJoursManquants(o.db, depart);

    // Recalcul des jours à refaire, les plus récents d'abord.
    let capacite: number | null | undefined;
    const aRefaire = await joursARefaire(o.db, rattrapage === undefined ? debutFenetre : undefined);
    const limiteSansPortee = jourPlus(aujourdhui, -JOURS_SANS_PORTEE);
    // Catalogue relu d'abord (au plus une fois par 24 h, non bloquant) : le coût d'achat des lignes en dépend. Seulement s'il y a des jours à calculer.
    let couts: Awaited<ReturnType<typeof lireCoutsVariantes>> = null;
    if (aRefaire.length > 0 && continuer()) {
      const jt = await jetonShopify();
      await rafraichirCatalogue({ db: o.db, config: o.config, jeton: jt.jeton, maintenant: depart, signal: portee.signal, journal });
      couts = await lireCoutsVariantes(o.db);
    }
    for (const jour of aRefaire) {
      if (!continuer()) {
        bilan.etat = 'borne';
        break;
      }
      const jt = await jetonShopify();
      if (jour < limiteSansPortee && !jt.portees.includes('read_all_orders')) {
        bilan.joursSansPortee.push(jour);
        continue;
      }
      if (capacite === undefined) capacite = (await capaciteDuSeau(o.config, jt.jeton)).maximum;
      const { debut, fin } = bornesDuJour(jour);
      const lu = await commandesDuJour(o.config, jt.jeton, debut, fin, { pagesMax: pagesRestantes, continuer, capacite, attenteReserveMaxMs: ATTENTE_RESERVE_MAX_MS });
      pagesRestantes -= lu.pages;
      if (!lu.complet) {
        // Jour pas lu en entier : rien n'est écrit, il reste à refaire (un jour trop gros pour le budget se traite par le rattrapage).
        bilan.etat = 'borne';
        break;
      }
      await ecrireJour(o.db, jour, agregerJour(lu.commandes, hacheur, couts), depart, { detail });
      bilan.joursRecalcules.push(jour);
    }
    bilan.joursRestants = await joursARefaire(o.db);
    bilan.majLe = await lireMaj(o.db);
    return bilan;
  }
}

// Sortie 1 si le jour exigé par la page ne peut pas être lu faute de portée (hors rattrapage, où des jours anciens sans portée sont attendus).
export const codeDeSortie = (b: BilanVentes, rattrapage: boolean): number => (!rattrapage && b.joursSansPortee.length > 0 ? 1 : 0);

export function resumerBilan(b: BilanVentes): string[] {
  if (b.etat === 'rapide') return ['Ventes : lancé il y a moins d’une heure et rien à refaire, aucune lecture.'];
  const lignes = [
    b.amorce ? 'Ventes : premier lancement, les 60 derniers jours sont à calculer.' : `Ventes : ${b.commandesTouchees} commandes touchées sur ${b.pagesMisesAJour} pages.`,
    `Jours marqués : ${b.joursMarques}. Jours recalculés : ${b.joursRecalcules.length}. Jours encore à refaire : ${b.joursRestants.length}.`,
  ];
  if (b.joursSansPortee.length > 0) lignes.push(`${b.joursSansPortee.length} jour${b.joursSansPortee.length > 1 ? 's' : ''} de plus de 59 jours ne sont pas lus : la portée read_all_orders manque au jeton, la page reste sur la lecture directe.`);
  if (b.etat === 'borne') lignes.push('Borne de temps, de pages ou de points atteinte : le reste repart au lancement suivant.');
  if (b.majLe !== null) lignes.push(`Chiffres à jour au ${b.majLe.toISOString()}.`);
  return lignes;
}

const VARIABLES = ['DATABASE_URL', 'SAV_CLE_HACHAGE', 'SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'] as const;

export function lireArguments(argv: string[]): { rattrapage?: number; sonde: boolean } {
  const sonde = argv.includes('--sonde');
  const i = argv.indexOf('--rattrapage');
  if (i === -1) return { sonde };
  const v = argv[i + 1] ?? '';
  if (!/^\d{1,3}$/.test(v) || Number(v) < 1 || Number(v) > RATTRAPAGE_JOURS_MAX) throw new Error(`--rattrapage : un nombre de jours de 1 à ${RATTRAPAGE_JOURS_MAX}`);
  return { rattrapage: Number(v), sonde };
}

// La décision du pas CLI (celui du cron) : une seule lecture de l'environnement, exportée pour être prouvée ; le hacheur n'existe que si le détail est autorisé.
export function optionsDuCli(env: Record<string, string | undefined>): { detail: boolean; hacheur?: Hacheur } {
  const detail = detailAutorise(env); // VENTES_DETAIL = « oui » exactement ; sinon agrégats seuls, aucune ligne de commande, aucune clé calculée
  return detail ? { detail, hacheur: hacheurDeLEnvironnement() } : { detail };
}

async function main(argv: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  const { rattrapage, sonde } = lireArguments(argv);
  const manquantes = VARIABLES.filter((n) => !env[n]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const config: ConfigShopify = { handle: env.SHOPIFY_STORE_HANDLE!, clientId: env.SHOPIFY_CLIENT_ID!, clientSecret: env.SHOPIFY_CLIENT_SECRET!, version: env.SHOPIFY_API_VERSION! };
  if (sonde) {
    // Lecture seule : capacité du seau et hypothèse « remboursement et annulation font avancer updatedAt ». Aucune base.
    const jt = await obtenirJeton(config);
    const c = await capaciteDuSeau(config, jt.jeton);
    const s = await sonderMisesAJour(config, jt.jeton);
    for (const l of [
      `capacité du seau : ${c.maximum ?? 'inconnue'} points, ${c.cout.disponible ?? 'inconnus'} disponibles, restauration ${c.cout.restauration ?? 'inconnue'} par seconde`,
      `portée read_all_orders : ${jt.portees.includes('read_all_orders') ? 'accordée' : 'ABSENTE'}`,
      `remboursées : ${s.remboursees.lues} lues, ${s.remboursees.evenements} avec une date de remboursement, ${s.remboursees.enRetard} dont updatedAt précède le remboursement`,
      `annulées : ${s.annulees.lues} lues, ${s.annulees.evenements} avec une date d'annulation, ${s.annulees.enRetard} dont updatedAt précède l'annulation`,
    ]) console.log(l);
    // Échantillon vide (aucun remboursement ni aucune annulation lus dans les 60 jours) : l'hypothèse n'est pas vérifiée, ce n'est pas un feu vert.
    if (s.remboursees.evenements + s.annulees.evenements === 0) console.log('échantillon sans remboursement ni annulation : hypothèse non vérifiée, à relancer plus tard');
    return s.remboursees.enRetard + s.annulees.enRetard > 0 || s.remboursees.evenements + s.annulees.evenements === 0 ? 1 : 0;
  }
  exigerCleHachage(); // clé absente, trop courte ou au modèle : sortie 1 avant toute lecture
  const base = ouvrir(env.DATABASE_URL!);
  // postgres.js (Sql) n'est pas assignable au type structurel `Requete` : même appel que passage.ts, typé ici pour que l'application puisse importer ce job en test
  const sql = base.sql as unknown as Parameters<typeof exigerTables>[0];
  try {
    await exigerTables(sql, ['ventes_jours', 'ventes_jours_produits', 'ventes_commandes', 'ventes_commandes_lignes', 'catalogue_produits', 'catalogue_variantes', 'curseurs', 'parametres']);
    if (await lireInterrupteur(base.db)) {
      console.log('interrupteur d’arrêt actif : aucune lecture');
      return 0;
    }
    if (!(await verrouillerVentes(sql))) {
      console.log('un autre lancement des ventes tourne : rien à faire');
      return 0;
    }
    try {
      const options = optionsDuCli(env);
      if (!options.detail) console.log('détail des commandes non écrit (VENTES_DETAIL)');
      const bilan = await lancerVentes({ db: base.db, config, maintenant: new Date(), rattrapageJours: rattrapage, ...options });
      const lignes = resumerBilan(bilan);
      for (const l of lignes) console.log(l);
      ecrireResume(`## Ventes\n\n${lignes.map((l) => `- ${l}`).join('\n')}\n`);
      return codeDeSortie(bilan, rattrapage !== undefined);
    } finally {
      await deverrouillerVentes(sql);
    }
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
      const notre = e instanceof Error && /^(variables manquantes|tables absentes|--rattrapage|SAV_CLE_HACHAGE)/.test(e.message);
      const auth = e instanceof ErreurAuthShopify ? ' (accès Shopify refusé)' : '';
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}${auth}`);
      process.exitCode = 1;
    },
  );
}
