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
//  5. campagnes sans destinataire restant : terminées.
// Journaux : comptes et codes seulement (jamais une adresse, un prénom ni un texte).
import { ErreurGmail, accessToken, estLimiteDeDebitEnvoi, estQuotaJournalier } from '../connectors/gmail.ts';
import { obtenirJeton } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { destinatairesParIds } from '../connectors/shopify-marketing.ts';
import type { DestinataireLu } from '../connectors/shopify-marketing.ts';
import { corpsAvecPied, jetonDesinscription, lienDesinscription, lienUnClic, rendreTexte, urlPubliqueValide } from '../core/marketing.ts';
import { QUOTA_MARKETING_MAX } from '../core/marketing-reglages.ts';
import { erreurCourte, exigerTables, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { evaluer, faitsEnBase, lireCampagne, noterIssue, perimerEnCours, rendreEnAttente, reserverProchain, terminerCampagnesFinies } from '../store/marketing.ts';
import type { CampagneLue, IssueFinale } from '../store/marketing.ts';
import { expedierMarketing } from './actions.ts';
import type { CourrierMarketing } from './actions.ts';

export interface DependancesMarketing {
  lire(ids: string[]): Promise<Map<string, DestinataireLu>>; // Shopify, relu à chaque destinataire
  envoyer(c: CourrierMarketing): Promise<{ id: string }>; // jobs/actions.ts expedierMarketing ; jamais appelé en ombre
  boite: string; // SAV_MAILBOX
  urlPublique: string | null; // MARKETING_URL_PUBLIQUE validée ; absente : l'envoi réel est refusé, l'ombre continue
  maintenant: () => Date;
}

export interface BilanMarketing {
  perimes: number; envoyes: number; simules: number; echecs: number; exclus: Record<string, number>; terminees: number;
  arret: 'arret' | 'coupe' | 'quota' | 'vide' | 'url_publique_absente' | 'shopify_indisponible' | 'gmail_refus' | 'tours';
}

// Refus certain et passager : rien n'est parti, la ligne revient en attente et l'exécution s'arrête (le jeton, la limite de débit ou le quota
// journalier de Google ne se lèveront pas dans la même exécution). Une erreur qui n'est pas une ErreurGmail vient d'avant l'appel (jeton Gmail
// introuvable, variables absentes) : le module d'envoi transforme toute erreur d'après l'appel en ErreurGmail (`envoi_ambigu`).
const refusPassager = (e: unknown): boolean =>
  !(e instanceof ErreurGmail) || estLimiteDeDebitEnvoi(e) || estQuotaJournalier(e) || e.statut === 401 || e.statut === 403;
const codeSur = (c: string): string => (/^[a-z0-9_]{1,60}$/.test(c) ? c : 'inconnu');

export async function executerMarketing(db: Db, d: DependancesMarketing): Promise<BilanMarketing> {
  const b: BilanMarketing = { perimes: 0, envoyes: 0, simules: 0, echecs: 0, exclus: {}, terminees: 0, arret: 'tours' };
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
        const { id } = await d.envoyer(courrier);
        issue = { issue: 'envoye', gmailId: id };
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
  return b;
}

const VARIABLES = ['DATABASE_URL', 'SAV_CLE_HACHAGE', 'SAV_MAILBOX', 'SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'] as const;

async function main(): Promise<number> {
  const env = process.env;
  const manque = VARIABLES.filter((n) => (env[n]?.trim() ?? '') === '');
  if (manque.length > 0) throw new Error(`variables manquantes : ${manque.join(', ')}`);
  const shopify: ConfigShopify = { handle: env.SHOPIFY_STORE_HANDLE!, clientId: env.SHOPIFY_CLIENT_ID!, clientSecret: env.SHOPIFY_CLIENT_SECRET!, version: env.SHOPIFY_API_VERSION! };
  let jetonShopify: Promise<string> | null = null;
  let jetonGmail: Promise<string> | null = null;
  const base = ouvrir(env.DATABASE_URL!);
  try {
    await exigerTables(base.sql, ['marketing_campagnes', 'marketing_destinataires', 'marketing_oppositions', 'parametres', 'dossiers']);
    const b = await executerMarketing(base.db, {
      boite: env.SAV_MAILBOX!.trim(),
      urlPublique: urlPubliqueValide(env.MARKETING_URL_PUBLIQUE),
      maintenant: () => new Date(),
      lire: async (ids) => destinatairesParIds(shopify, await (jetonShopify ??= obtenirJeton(shopify).then((j) => j.jeton)), ids),
      // Jeton Gmail demandé au premier envoi réel seulement : en ombre, aucune variable Google n'est lue.
      envoyer: async (c) => {
        // Toute erreur du jeton devient une Error simple : refus passager, la ligne revient en attente (rien n'est parti).
        jetonGmail ??= (async () => {
          const g = ['GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].filter((n) => (env[n]?.trim() ?? '') === '');
          if (g.length > 0) throw new Error(`jeton Gmail : variables manquantes (${g.join(', ')})`);
          try {
            return await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
          } catch {
            throw new Error('jeton Gmail indisponible');
          }
        })();
        return expedierMarketing({ token: await jetonGmail, boite: env.SAV_MAILBOX!.trim() }, c);
      },
    });
    const exclus = Object.entries(b.exclus).map(([r, n]) => `${r} ${n}`).join(', ') || 'aucune';
    console.log(`marketing : ${b.envoyes} envoyé(s), ${b.simules} simulé(s), ${b.echecs} échec(s), exclusions : ${exclus} ; périmés ${b.perimes}, campagnes terminées ${b.terminees} ; arrêt : ${b.arret}`);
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
