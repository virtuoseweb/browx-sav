// File d'envoi du module Marketing (lot M1, Simon, 2026-11-24 : « outil d'envoi gmail avec quota 30 / jour » ; docs/application.md §3 ter).
// Point d'entrée séparé du passage SAV (jobs/passage.ts n'est pas touché) : `node jobs/marketing.ts`, lancé à la main (workflow marketing.yml,
// lancement manuel seulement ; la planification horaire sera décidée par Simon).
// À chaque exécution :
//  1. les lignes `en_cours` d'une exécution morte deviennent `echec` (issue inconnue, jamais rejouée seule) ;
//  2. une ligne à la fois : réservation sous le verrou du jour (store/marketing.ts reserverProchain : arrêt général et module relus, quota du jour de
//     Paris compté, ligne `en_cours` AVANT l'appel), relecture de la cliente dans Shopify (adresse, prénom, consentement), exclusions refaites au
//     moment de l'envoi (non abonnée, opposition, dossier SAV ouvert, fréquence, adresse invalide ou de la boîte SAV) ;
//  3. mode `ombre` (défaut) : `simule`, AUCUN appel Gmail ; mode `envoi` : e-mail par la boîte Gmail connectée (jobs/actions.ts, seul passage vers le
//     module d'envoi), pied et en-têtes de désinscription compris ;
//  4. issue : envoye, simule, exclu_<raison>, echec (issue inconnue après l'appel : coupure, 5xx ; ou refus certain définitif), ou retour en attente pour
//     un refus certain et passager (limite de débit, jeton refusé, Shopify indisponible), qui arrête l'exécution ;
//  5. campagnes sans destinataire restant : terminées ;
//  6. lot M3, module ouvert et service hors pause : réponses des clientes relevées dans le fil Gmail de chaque e-mail parti que le passage a vu changer
//     (core/marketing-reponses.ts : marque « réponse à la campagne », désinscription demandée en réponse), puis ventes attribuées (core/marketing-attribution.ts)
//     sur les jours de Paris à relire, au plus JOURS_ATTRIBUTION_PAR_EXECUTION par exécution, par la lecture des commandes d'un jour des ventes
//     (connectors/shopify.ts commandesDuJour, lecture seule ; l'identifiant de la cliente reste en mémoire, seuls des agrégats sont écrits). Une lecture
//     en échec arrête l'étape et le dit dans le bilan ; elle ne touche ni la file ni l'autre étape. Le traitement SAV des fils ne change pas.
// Journaux : comptes et codes seulement (jamais une adresse, un prénom ni un texte).
import { ErreurGmail, accessToken, estLimiteDeDebitEnvoi, estQuotaJournalier, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { commandesDuJour, obtenirJeton } from '../connectors/shopify.ts';
import type { CommandeDuJour, ConfigShopify } from '../connectors/shopify.ts';
import { destinatairesParIds } from '../connectors/shopify-marketing.ts';
import type { DestinataireLu } from '../connectors/shopify-marketing.ts';
import { corpsAvecPied, jetonDesinscription, lienDesinscription, lienUnClic, rendreTexte, urlPubliqueValide } from '../core/marketing.ts';
import { QUOTA_MARKETING_MAX } from '../core/marketing-reglages.ts';
import { attribuer, clientDuGid } from '../core/marketing-attribution.ts';
import { demandeDesinscription, reponsesDeLaCliente } from '../core/marketing-reponses.ts';
import { normaliserEspaces, stripQuoted, texteSousCitation } from '../core/anonymize.ts';
import { estRebond, estReponseAutomatique } from '../eval/extract.ts';
import { deNotreCoteBrut } from './entree.ts';
import { erreurCourte, exigerTables, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import {
  envoisPourAttribution, evaluer, faitsEnBase, filsARelever, joursAAttribuer, lireCampagne, lireReglagesMarketing, noterIssue, noterReponses, perimerEnCours,
  remplacerJourAttribue, rendreEnAttente, reserverProchain, terminerCampagnesFinies,
} from '../store/marketing.ts';
import type { CampagneLue, IssueFinale } from '../store/marketing.ts';
import { bornesDuJour } from '../store/ventes-calcul.ts';
import { expedierMarketing } from './actions.ts';
import type { CourrierMarketing } from './actions.ts';

export interface DependancesMarketing {
  lire(ids: string[]): Promise<Map<string, DestinataireLu>>; // Shopify, relu à chaque destinataire
  envoyer(c: CourrierMarketing): Promise<{ id: string; threadId?: string | null }>; // jobs/actions.ts expedierMarketing ; jamais appelé en ombre
  lireFil(id: string): Promise<FilGmail>; // lot M3 : Gmail threads.get, lecture seule ; seulement pour un fil d'e-mail parti que le passage a vu changer
  lireJour(debut: Date, fin: Date): Promise<{ commandes: CommandeDuJour[]; complet: boolean }>; // lot M3 : commandes d'un jour de Paris (lecture seule)
  boite: string; // SAV_MAILBOX
  urlPublique: string | null; // MARKETING_URL_PUBLIQUE validée ; absente : l'envoi réel est refusé, l'ombre continue
  maintenant: () => Date;
}

export interface BilanMarketing {
  perimes: number; envoyes: number; simules: number; echecs: number; exclus: Record<string, number>; terminees: number;
  arret: 'arret' | 'coupe' | 'quota' | 'vide' | 'url_publique_absente' | 'shopify_indisponible' | 'gmail_refus' | 'tours';
  // Lot M3 : null quand l'étape n'a pas tourné (module coupé, service en pause).
  reponses: { fils: number; nouvelles: number; desinscriptions: number; erreur: 'gmail_indisponible' | null } | null;
  ventes: { jours: number; restants: number; erreur: 'shopify_indisponible' | 'lecture_partielle' | null } | null;
}

// Refus certain et passager : rien n'est parti, la ligne revient en attente et l'exécution s'arrête (le jeton, la limite de débit ou le quota
// journalier de Google ne se lèveront pas dans la même exécution). Une erreur qui n'est pas une ErreurGmail vient d'avant l'appel (jeton Gmail
// introuvable, variables absentes) : le module d'envoi transforme toute erreur d'après l'appel en ErreurGmail (`envoi_ambigu`).
const refusPassager = (e: unknown): boolean =>
  !(e instanceof ErreurGmail) || estLimiteDeDebitEnvoi(e) || estQuotaJournalier(e) || e.statut === 401 || e.statut === 403;
const codeSur = (c: string): string => (/^[a-z0-9_]{1,60}$/.test(c) ? c : 'inconnu');

export async function executerMarketing(db: Db, d: DependancesMarketing): Promise<BilanMarketing> {
  const b: BilanMarketing = { perimes: 0, envoyes: 0, simules: 0, echecs: 0, exclus: {}, terminees: 0, arret: 'tours', reponses: null, ventes: null };
  b.perimes = await perimerEnCours(db, d.maintenant());
  const campagnes = new Map<number, CampagneLue>();
  // Borne de sûreté : jamais plus d'envois par exécution que le quota maximal, plus autant d'exclusions (une exclusion ne consomme pas le quota).
  for (let tour = 0; tour < QUOTA_MARKETING_MAX * 20; tour++) {
    const maintenant = d.maintenant();
    const r = await reserverProchain(db, maintenant);
    if (r.etat !== 'ok') {
      b.arret = r.etat;
      break;
    }
    const l = r.ligne;
    if (l.envoi === 'envoi' && d.urlPublique === null) {
      await rendreEnAttente(db, l.id);
      b.arret = 'url_publique_absente';
      break;
    }
    let c = campagnes.get(l.campagneId);
    if (c === undefined) {
      c = (await lireCampagne(db, l.campagneId))!;
      campagnes.set(l.campagneId, c);
    }
    let fiche: DestinataireLu | null;
    try {
      fiche = (await d.lire([l.client])).get(l.client) ?? null;
    } catch {
      await rendreEnAttente(db, l.id);
      b.arret = 'shopify_indisponible';
      break;
    }
    const premiere = evaluer(fiche, d.boite, { opposees: new Set(), dossiersOuverts: new Set(), recentes: new Set() });
    const faits = await faitsEnBase(db, premiere.empreinte === null ? [] : [premiere.empreinte], maintenant, l.frequenceJours, l.id);
    const e = evaluer(fiche, d.boite, faits);
    let issue: IssueFinale;
    if (e.raison !== null) {
      issue = { issue: `exclu_${e.raison}` };
      b.exclus[e.raison] = (b.exclus[e.raison] ?? 0) + 1;
    } else if (l.envoi === 'ombre') {
      issue = { issue: 'simule' };
      b.simules++;
    } else {
      const jeton = jetonDesinscription(l.id);
      const courrier: CourrierMarketing = {
        destinataire: fiche!.email!,
        sujet: rendreTexte(c.sujet, fiche!.prenom),
        texte: corpsAvecPied(rendreTexte(c.contenu, fiche!.prenom), lienDesinscription(d.urlPublique!, jeton)),
        desinscription: lienUnClic(d.urlPublique!, jeton),
      };
      try {
        const { id, threadId } = await d.envoyer(courrier);
        issue = { issue: 'envoye', gmailId: id, filId: threadId ?? null };
        b.envoyes++;
      } catch (err) {
        if (refusPassager(err)) {
          await rendreEnAttente(db, l.id);
          b.arret = 'gmail_refus';
          break;
        }
        // Issue inconnue (coupure, 5xx, réponse illisible) ou refus certain définitif : `echec`, jamais rejoué seul.
        issue = { issue: 'echec', detail: err instanceof ErreurGmail && err.code === 'envoi_ambigu' ? 'issue_inconnue' : `refus_${codeSur(err instanceof ErreurGmail ? err.code : 'inconnu')}` };
        b.echecs++;
      }
    }
    await noterIssue(db, l.id, issue, e.empreinte, d.maintenant());
  }
  b.terminees = await terminerCampagnesFinies(db);
  const r = await lireReglagesMarketing(db);
  if (r.actif && !r.arret) {
    b.reponses = await releverReponses(db, d);
    b.ventes = await attribuerVentes(db, d, r.attributionJours);
  }
  return b;
}

// Réponses des clientes (lot M3) : un fil à la fois ; Gmail indisponible arrête l'étape, le fil sera relu à l'exécution suivante (rien n'est noté).
export async function releverReponses(db: Db, d: Pick<DependancesMarketing, 'lireFil' | 'boite'>): Promise<NonNullable<BilanMarketing['reponses']>> {
  const r: NonNullable<BilanMarketing['reponses']> = { fils: 0, nouvelles: 0, desinscriptions: 0, erreur: null };
  for (const f of await filsARelever(db)) {
    let fil: FilGmail;
    try {
      fil = await d.lireFil(f.filId);
    } catch {
      r.erreur = 'gmail_indisponible';
      break;
    }
    const messages = fil.messages.map((m) => ({
      id: m.id, le: m.date, brouillon: m.labelIds.includes('DRAFT'), deNous: deNotreCoteBrut(m, d.boite), automatique: estReponseAutomatique(m) || estRebond(m), texte: m.texte,
    }));
    const reponses = reponsesDeLaCliente(messages, f.envoyeLe.getTime()).map((m) => ({
      gmailMessage: m.id, recuLe: new Date(m.le),
      // Partie écrite seulement : citation de notre e-mail retirée (son pied dit « Pour ne plus les recevoir »), texte écrit sous la citation gardé.
      desinscription: demandeDesinscription(`${stripQuoted(normaliserEspaces(m.texte))}\n${texteSousCitation(normaliserEspaces(m.texte))}`),
    }));
    const n = await noterReponses(db, f, reponses);
    r.fils++;
    r.nouvelles += n.nouvelles;
    r.desinscriptions += n.desinscriptions;
  }
  return r;
}

// Ventes attribuées (lot M3) : jour par jour, lu en entier ou rien n'est écrit ; Shopify indisponible ou lecture partielle arrête l'étape.
export async function attribuerVentes(db: Db, d: Pick<DependancesMarketing, 'lireJour' | 'maintenant'>, fenetreJours: number): Promise<NonNullable<BilanMarketing['ventes']>> {
  const { jours, restants } = await joursAAttribuer(db, d.maintenant(), fenetreJours);
  const r: NonNullable<BilanMarketing['ventes']> = { jours: 0, restants, erreur: null };
  for (const jour of jours) {
    const { debut, fin } = bornesDuJour(jour);
    let lu: Awaited<ReturnType<DependancesMarketing['lireJour']>>;
    try {
      lu = await d.lireJour(debut, fin);
    } catch {
      r.erreur = 'shopify_indisponible';
      break;
    }
    if (!lu.complet) {
      r.erreur = 'lecture_partielle';
      break;
    }
    const commandes = lu.commandes.map((c) => ({ client: clientDuGid(c.clientId), creeeLe: new Date(c.creeeLe), annulee: c.annuleeLe !== null, total: c.total, rembourse: c.rembourse }));
    const clients = [...new Set(commandes.flatMap((c) => (c.client === null ? [] : [c.client])))];
    const envois = await envoisPourAttribution(db, clients, debut, fin, fenetreJours);
    await remplacerJourAttribue(db, jour, attribuer(commandes, envois, fenetreJours), d.maintenant(), fenetreJours);
    r.jours++;
  }
  r.restants += jours.length - r.jours;
  return r;
}

const BUDGET_ATTRIBUTION_MS = 4 * 60_000; // lecture des commandes des jours à attribuer, à partir du début de l'exécution
const PAGES_PAR_JOUR_ATTRIBUTION = 60;
const VARIABLES = ['DATABASE_URL', 'SAV_CLE_HACHAGE', 'SAV_MAILBOX', 'SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'] as const;

async function main(): Promise<number> {
  const env = process.env;
  const manque = VARIABLES.filter((n) => (env[n]?.trim() ?? '') === '');
  if (manque.length > 0) throw new Error(`variables manquantes : ${manque.join(', ')}`);
  const shopify: ConfigShopify = { handle: env.SHOPIFY_STORE_HANDLE!, clientId: env.SHOPIFY_CLIENT_ID!, clientSecret: env.SHOPIFY_CLIENT_SECRET!, version: env.SHOPIFY_API_VERSION! };
  let jetonShopify: Promise<string> | null = null;
  let jetonGmailLu: Promise<string> | null = null;
  const base = ouvrir(env.DATABASE_URL!);
  try {
    await exigerTables(base.sql, ['marketing_campagnes', 'marketing_destinataires', 'marketing_oppositions', 'marketing_reponses', 'marketing_attributions', 'marketing_attributions_jours', 'parametres', 'dossiers', 'fils']);
    // Jeton Gmail demandé au premier besoin seulement (envoi réel, ou fil d'un e-mail parti à relire) : en ombre, aucune variable Google n'est lue.
    // Toute erreur du jeton devient une Error simple : pour l'envoi, refus passager (la ligne revient en attente, rien n'est parti).
    const jetonGmail = (): Promise<string> => (jetonGmailLu ??= (async () => {
      const g = ['GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].filter((n) => (env[n]?.trim() ?? '') === '');
      if (g.length > 0) throw new Error(`jeton Gmail : variables manquantes (${g.join(', ')})`);
      try {
        return await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
      } catch {
        throw new Error('jeton Gmail indisponible');
      }
    })());
    const jetonShop = (): Promise<string> => (jetonShopify ??= obtenirJeton(shopify).then((j) => j.jeton));
    const finAttribution = Date.now() + BUDGET_ATTRIBUTION_MS;
    const b = await executerMarketing(base.db, {
      boite: env.SAV_MAILBOX!.trim(),
      urlPublique: urlPubliqueValide(env.MARKETING_URL_PUBLIQUE),
      maintenant: () => new Date(),
      lire: async (ids) => destinatairesParIds(shopify, await jetonShop(), ids),
      envoyer: async (c) => expedierMarketing({ token: await jetonGmail(), boite: env.SAV_MAILBOX!.trim() }, c),
      lireFil: async (id) => getThread(await jetonGmail(), id),
      lireJour: async (debut, fin) => commandesDuJour(shopify, await jetonShop(), debut, fin, { pagesMax: PAGES_PAR_JOUR_ATTRIBUTION, continuer: () => Date.now() < finAttribution }),
    });
    const exclus = Object.entries(b.exclus).map(([r, n]) => `${r} ${n}`).join(', ') || 'aucune';
    console.log(`marketing : ${b.envoyes} envoyé(s), ${b.simules} simulé(s), ${b.echecs} échec(s), exclusions : ${exclus} ; périmés ${b.perimes}, campagnes terminées ${b.terminees} ; arrêt : ${b.arret}`);
    if (b.reponses !== null) console.log(`marketing, réponses : ${b.reponses.fils} fil(s) relu(s), ${b.reponses.nouvelles} réponse(s) nouvelle(s), ${b.reponses.desinscriptions} désinscription(s)${b.reponses.erreur === null ? '' : ` ; arrêt : ${b.reponses.erreur}`}`);
    if (b.ventes !== null) console.log(`marketing, ventes attribuées : ${b.ventes.jours} jour(s) relu(s), ${b.ventes.restants} restant(s)${b.ventes.erreur === null ? '' : ` ; arrêt : ${b.ventes.erreur}`}`);
    return 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes|tables absentes)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
