// Route d'ombre « première lecture » (docs/architecture.md, « Route d'ombre fil_humain ») : pour chaque fil dont la PREMIÈRE décision réelle est
// exception/fil_humain (R11 a), la route que le routeur aurait prise si le fil s'arrêtait avant la réponse de l'équipe, écrite dans routes_ombre.
// executerPassage en bibliothèque, en rejeu (couperAvantReponse, ni état du fil, ni R4, ni R11 f, ni envois lus), SANS apresDecision, enquêtes,
// envois manuels ni fil : le Stockage n'offre qu'observer (lecture seule) et enregistrer (routes_ombre) ; toute autre méthode lève. Un appel par
// cible (lot de 1) : doublons et citations croisées ne dépendent jamais de la composition du lot ; Futurlog n'est lu qu'une fois par exécution.
// Aucune influence sur la décision réelle, les envois, l'écran, le disjoncteur ni le curseur. Interrupteur ombre_humain_active absent ou ≠ 'oui' :
// ni verrou, ni écriture, ni appel externe. Verrou du passage tenu seulement le temps d'ouvrir la ligne `passages` (marqueur `rejeu` posé à
// l'ouverture) : le calcul tourne sans lui, pour ne jamais retarder un passage `manuels`, `fil` ou `campagne` de l'équipe.
import { exigerCleHachage } from '../core/hachage.ts';
import { hacherId } from '../eval/extract.ts';
import {
  clorePassage, demarrerPassage, deverrouiller, erreurCourte, fluxDeDecision, fusionnerObservation, lireInterrupteur, ouvrir, verrouiller,
} from '../store/db.ts';
import type { Base, BilanPassage, Observation } from '../store/db.ts';
import {
  OMBRE_JOURS_CHAINE, deverrouillerOmbre, ecrireOmbre, empreinteOmbre, lireInterrupteurOmbre, lireObservations, noterEssais, requeteCiblesOmbre,
  tableOmbrePresente, verrouillerOmbre,
} from '../store/ombre-humain.ts';
import type { LigneOmbre } from '../store/ombre-humain.ts';
import { ecrireIntentionOmbre } from '../store/sous-categories.ts';
import type { SourceOmbre } from '../store/schema-ombre.ts';
import { couperAvantReponse } from './entree.ts';
import type { PaireObservation } from './entree.ts';
import { creneauParis, executerPassage, lireConfig, sourcesReelles, versionDuRouteur } from './passage.ts';
import type { Sources, Stockage } from './passage.ts';

export const OMBRE_MAX = 6; // fils par exécution : au plus ≈ 12 appels de classifieur
export const OMBRE_JOURS = OMBRE_JOURS_CHAINE; // fenêtre de la chaîne : un échec passager est retenté (au plus ESSAIS_OMBRE_MAX fois) tant que la décision y reste
export const RATTRAPAGE_MAX_JOURS = 30;
export const RATTRAPAGE_MAX_FILS = 50; // ≤ 100 appels de classifieur
export const MARQUEUR_OMBRE = { rejeu: 1, jours: 1, ombre_humain: 1 } as const;
const ETATS_UNIQUES = new Set(['commandes_futurlog', 'etats_futurlog_en_echec']);

export interface CibleOmbre {
  decisionId: number;
  filId: string;
  messageGmail: string;
  versionRouteur: string;
}
export interface ReponseEquipe {
  id: string | null;
  le: Date | null;
}
export interface OptionsOmbre {
  jours: number;
  max: number;
  source: SourceOmbre;
}

// --- Options (chaîne par défaut ; rattrapage manuel, jamais au cron ni sur GitHub) ---

const entier = (v: string | undefined, min: number, max: number, nom: string): number => {
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < min || Number(v) > max) throw new Error(`ombre : ${nom} hors bornes (${min} à ${max})`);
  return Number(v);
};
function valeur(argv: string[], nom: string): string | undefined {
  const i = argv.findIndex((a) => a === nom || a.startsWith(`${nom}=`));
  if (i < 0) return undefined;
  return argv[i]!.includes('=') ? argv[i]!.slice(nom.length + 1) : argv[i + 1] ?? '';
}
export function lireOptionsOmbre(argv: string[], env: Record<string, string | undefined>): OptionsOmbre {
  const rattrapage = valeur(argv, '--rattrapage');
  if (rattrapage === undefined) {
    const depuis = valeur(argv, '--depuis-jours');
    return { jours: depuis === undefined ? OMBRE_JOURS : entier(depuis, 1, OMBRE_JOURS, '--depuis-jours'), max: OMBRE_MAX, source: 'chaine' };
  }
  if (env.GITHUB_EVENT_NAME === 'schedule' || env.GITHUB_ACTIONS === 'true') throw new Error('ombre : rattrapage refusé hors lancement manuel local');
  return { jours: entier(rattrapage, 1, RATTRAPAGE_MAX_JOURS, '--rattrapage'), max: entier(valeur(argv, '--max'), 1, RATTRAPAGE_MAX_FILS, '--max'), source: 'rattrapage' };
}

// --- Sources et stockage de l'ombre ---

// Futurlog lu une seule fois par exécution, quel que soit le nombre de cibles (une lecture des 60 jours par appel d'executerPassage sinon).
export function lectureFuturlogUnique(base: Sources): Sources {
  let lu: ReturnType<Sources['lireExpeditions']> | null = null;
  return { ...base, lireExpeditions: (depuis) => (lu ??= base.lireExpeditions(depuis)) };
}

// Les seules cibles, sans liste Gmail ; à chaque lecture, le premier message de l'équipe après la demande (identifiant et date, jamais le texte).
export function sourcesOmbre(base: Sources, cibles: readonly CibleOmbre[], boite: string, reponses: Map<string, ReponseEquipe>): Sources {
  return {
    ...base,
    listerFils: async () => cibles.map((c) => ({ id: c.filId, historyId: null })),
    async lireFil(id) {
      const lu = await base.lireFil(id);
      const coupe = couperAvantReponse(lu, boite);
      const m = coupe.messages.length < lu.messages.length ? lu.messages[coupe.messages.length] : undefined;
      reponses.set(id, m === undefined ? { id: null, le: null } : { id: m.id.length <= 100 ? m.id : null, le: new Date(m.date) });
      return lu;
    },
  };
}

export interface EcrivainOmbre {
  lireObservations(commandes: string[]): Promise<Observation[]>;
  ecrire(ligne: LigneOmbre): Promise<boolean>;
}
export interface ContexteOmbre {
  cibles: readonly CibleOmbre[];
  versionOmbre: string;
  source: SourceOmbre;
  reponses: ReadonlyMap<string, ReponseEquipe>;
  ecrites: { n: number };
}

const interdit = (nom: string) => async (): Promise<never> => {
  throw new Error(`ombre : ${nom} interdit`);
};

// observer : lecture et fusion seulement, rien n'est écrit dans observations_colis. enregistrer : une ligne routes_ombre, jamais `decisions`.
export function stockageOmbre(e: EcrivainOmbre, c: ContexteOmbre): Stockage {
  const parFil = new Map(c.cibles.map((x) => [x.filId, x]));
  return {
    etatDuFil: interdit('etatDuFil'), ecrireEtat: interdit('ecrireEtat'), compterEchec: interdit('compterEchec'),
    numerosDuDemandeur: interdit('numerosDuDemandeur'), autreCasSurCommande: interdit('autreCasSurCommande'), envoisDuFil: interdit('envoisDuFil'),
    envoisRecents: interdit('envoisRecents'), ticketF1: interdit('ticketF1'),
    async observer(vues, instant) {
      const anciennes = new Map((await e.lireObservations(vues.map((v) => v.commande))).map((o) => [o.commande, o]));
      const paires = new Map<string, PaireObservation>();
      for (const v of vues) {
        const ancienne = anciennes.get(v.commande) ?? null;
        paires.set(v.commande, { ancienne, nouvelle: fusionnerObservation(ancienne, v, instant) });
      }
      return paires;
    },
    async enregistrer(d) {
      const cible = parFil.get(d.filId);
      if (cible === undefined) throw new Error('ombre : fil hors des cibles');
      const reponse = c.reponses.get(d.filId) ?? { id: null, le: null };
      const neuve = await e.ecrire({
        decisionId: cible.decisionId, filId: d.filId, messageGmail: d.messageGmail, memeMessage: d.messageGmail === cible.messageGmail,
        versionDecision: cible.versionRouteur, versionOmbre: c.versionOmbre, passageId: d.passageId, route: d.sortie.route,
        routeAujourdhui: d.sortie.routeAujourdhui, codeMessage: d.sortie.codeMessage, motif: d.sortie.motif, regle: d.sortie.regle,
        flux: fluxDeDecision(d.sortie), intentionA: d.A?.intention ?? null, intentionB: d.B?.intention ?? null,
        tokensEntree: d.tokens?.entree ?? null, tokensSortie: d.tokens?.sortie ?? null, sansClassifieur: d.tokens === null,
        reponseEquipeGmailId: reponse.id, reponseEquipeLe: reponse.le, source: c.source,
      });
      if (neuve) c.ecrites.n += 1;
      return cible.decisionId;
    },
  };
}

// --- Exécution ---

export interface DepsOmbre extends EcrivainOmbre {
  boite: string;
  arretActif(): Promise<boolean>;
  tablePresente(): Promise<boolean>;
  ombreOuverte(): Promise<boolean>;
  cibles(o: { jours: number; limite: number }): Promise<CibleOmbre[]>;
  version(): Promise<string>;
  noterEssais(decisionIds: number[]): Promise<void>;
  verrouillerOmbre(): Promise<boolean>;
  deverrouillerOmbre(): Promise<boolean>;
  verrouiller(): Promise<boolean>;
  deverrouiller(): Promise<boolean>;
  demarrer(comptes: Record<string, number>): Promise<number>;
  clore(id: number, bilan: BilanPassage): Promise<void>;
  sources(): Promise<Sources>;
  maintenant(): Date;
  journal(ligne: string): void;
}
export interface IssueOmbre {
  issue: 'arret' | 'table_absente' | 'coupe' | 'ombre_en_cours' | 'aucune_cible' | 'verrou_tenu' | 'fait' | 'echec';
  passageId: number | null;
  comptes: Record<string, number>;
}

export async function executerOmbre(d: DepsOmbre, o: OptionsOmbre): Promise<IssueOmbre> {
  const sortie = (issue: IssueOmbre['issue'], journal: string): IssueOmbre => {
    d.journal(`ombre fil_humain : ${journal}`);
    return { issue, passageId: null, comptes: {} };
  };
  // Chemin coupé : lectures seules, avant tout verrou, toute écriture et tout appel externe.
  if (await d.arretActif()) return sortie('arret', "interrupteur d'arrêt actif, rien");
  if (!(await d.tablePresente())) return sortie('table_absente', 'table routes_ombre absente (migration 0023 pas encore appliquée), rien');
  if (!(await d.ombreOuverte())) return sortie('coupe', 'interrupteur ombre_humain_active coupé, rien');
  if (!(await d.verrouillerOmbre())) return sortie('ombre_en_cours', 'une autre exécution de l\'ombre est en cours, rien');
  try {
    return await executerOmbreVerrouillee(d, o, sortie);
  } finally {
    await d.deverrouillerOmbre().catch(() => false);
  }
}

async function executerOmbreVerrouillee(d: DepsOmbre, o: OptionsOmbre, sortie: (issue: IssueOmbre['issue'], journal: string) => IssueOmbre): Promise<IssueOmbre> {
  const cibles = (await d.cibles({ jours: o.jours, limite: o.max })).slice(0, o.max);
  if (cibles.length === 0) return sortie('aucune_cible', 'aucune cible');
  const versionOmbre = await d.version();
  // Verrou le temps d'ouvrir la ligne (demarrerPassage passe en échec les passages `en_cours` : sûr seulement sous le verrou), puis rendu.
  if (!(await d.verrouiller())) return sortie('verrou_tenu', 'un passage tient le verrou, rien (retenté au prochain lancement)');
  let passageId: number;
  try {
    passageId = await d.demarrer({ ...MARQUEUR_OMBRE });
  } finally {
    await d.deverrouiller().catch(() => false);
  }
  const reponses = new Map<string, ReponseEquipe>();
  const ecrites = { n: 0 };
  const comptes: Record<string, number> = {};
  let bilan: BilanPassage;
  try {
    const maintenant = d.maintenant();
    const base = lectureFuturlogUnique(await d.sources());
    const stockage = stockageOmbre(d, { cibles, versionOmbre, source: o.source, reponses, ecrites });
    let reussi = true;
    for (const cible of cibles) {
      await d.noterEssais([cible.decisionId]); // juste avant son calcul : un plantage la compte, une cible jamais atteinte ne compte rien
      const r = await executerPassage(sourcesOmbre(base, [cible], d.boite, reponses), stockage, {
        boite: d.boite, maintenant, curseur: null, passageId, passage: creneauParis(maintenant), versionRouteur: versionOmbre, mode: 'ombre',
        modesFlux: {}, rejeu: 1, plafond: 1, journal: d.journal,
      });
      reussi &&= r.reussi;
      // Comptes cumulés, sauf les valeurs d'état de la lecture Futurlog unique (même lecture à chaque appel) : gardées une fois.
      for (const [cle, n] of Object.entries(r.comptes)) comptes[cle] = ETATS_UNIQUES.has(cle) ? Math.max(comptes[cle] ?? 0, n) : (comptes[cle] ?? 0) + n;
    }
    bilan = { statut: reussi ? 'reussi' : 'echec', comptes: { ...comptes, ...MARQUEUR_OMBRE, cibles: cibles.length, lignes_ombre: ecrites.n } };
  } catch (e) {
    bilan = { statut: 'echec', comptes: { ...comptes, ...MARQUEUR_OMBRE, cibles: cibles.length, lignes_ombre: ecrites.n }, erreur: e };
    d.journal(`ombre fil_humain : passage ${passageId} en échec (${erreurCourte(e)})`);
  }
  try {
    await d.clore(passageId, bilan);
  } catch (e) {
    // Un passage réel démarré entre-temps a pu clore la ligne en `interrompu` : les lignes d'ombre restent valides.
    d.journal(`ombre fil_humain : clôture du passage ${passageId} impossible (${erreurCourte(e)})`);
  }
  d.journal(`ombre fil_humain : passage ${passageId}, ${cibles.length} cible(s), ${ecrites.n} ligne(s) : ${cibles.map((c) => hacherId(c.filId)).join(' ')}`);
  return { issue: bilan.statut === 'reussi' ? 'fait' : 'echec', passageId, comptes: bilan.comptes ?? {} };
}

// Branchements réels sur une base ouverte ; `sources` injectable (tests sur base jetable, doublures des systèmes externes).
export function depsReelles(base: Base, boite: string, sources: () => Promise<Sources>, journal: (l: string) => void = console.log): DepsOmbre {
  const { db, sql } = base;
  return {
    boite,
    arretActif: () => lireInterrupteur(db),
    tablePresente: () => tableOmbrePresente(db),
    ombreOuverte: () => lireInterrupteurOmbre(db),
    cibles: (o) => requeteCiblesOmbre(db, o),
    version: async () => versionDuRouteur(undefined, await empreinteOmbre(db)),
    noterEssais: (ids) => noterEssais(db, ids),
    verrouillerOmbre: () => verrouillerOmbre(db),
    deverrouillerOmbre: () => deverrouillerOmbre(db),
    verrouiller: () => verrouiller(sql),
    deverrouiller: () => deverrouiller(sql),
    demarrer: (comptes) => demarrerPassage(db, 'ombre', false, comptes),
    clore: (id, bilan) => clorePassage(db, id, bilan),
    sources,
    lireObservations: (commandes) => lireObservations(db, commandes),
    ecrire: async (ligne) => {
      const neuve = await ecrireOmbre(db, ligne);
      // Sous-catégorie de « Autre » (migration 0024) : l'application ne lit jamais routes_ombre, l'intention de la route d'ombre lui est recopiée en
      // code. Au mieux : la table peut ne pas exister encore (le pas d'ombre ne migre jamais), la ligne d'ombre reste écrite.
      if (neuve) await ecrireIntentionOmbre(db, ligne.decisionId, ligne.intentionA ?? ligne.intentionB ?? null).catch(() => false);
      return neuve;
    },
    maintenant: () => new Date(),
    journal,
  };
}

async function main(argv: string[]): Promise<number> {
  const options = lireOptionsOmbre(argv, process.env);
  const config = lireConfig(process.env);
  exigerCleHachage();
  const base = ouvrir(config.DATABASE_URL);
  try {
    const r = await executerOmbre(depsReelles(base, config.SAV_MAILBOX, () => sourcesReelles(config)), options);
    if (r.passageId !== null) console.log(`comptes : ${JSON.stringify(r.comptes)}`);
    return 0;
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
      const notre = e instanceof Error && /^(variables manquantes|ombre : |[a-z_0-9]+ : valeur inconnue$)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
