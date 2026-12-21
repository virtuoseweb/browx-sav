// Facture envoyée à la cliente quand sa commande est expédiée (FACTURE-AUTO-1221, réunion du 21/12) : `node jobs/factures.ts`, lancé après chaque passage
// (job `factures` de .github/workflows/passage.yml). Remplace l'e-mail de Simple Invoice. À chaque exécution :
//  1. réglage `factures_envoi_auto` (absent = coupé), interrupteur d'arrêt et heures d'envoi : fermés, rien n'est lu ni envoyé ;
//  2. commandes entièrement expédiées (FULFILLED) DEPUIS l'ouverture du réglage, 7 jours au plus en arrière (core/facture-envoi.ts raisonSansFacture) ;
//  3. pour chacune, sans ligne en base : réservation AVANT l'appel, relecture dans Shopify, PDF fabriqué en mémoire (le même que « Voir la facture »),
//     un seul envoi (jobs/actions.ts). Issue inconnue : `echec`, jamais rejouée, dite dans « Aujourd'hui ». Refus passager : réservation rendue, arrêt.
// Journaux : comptes et codes seulement (jamais une adresse, un nom ni un n° de commande).
import { ErreurGmail, accessToken, estLimiteDeDebitEnvoi, estQuotaJournalier } from '../connectors/gmail.ts';
import { obtenirJeton } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { commandePourDocument, commandesTraitees } from '../connectors/shopify-facture.ts';
import { construireDocument } from '../core/facture.ts';
import type { CommandeDocument } from '../core/facture.ts';
import { dessinerDocument } from '../core/facture-pdf.ts';
import { objetFacture, raisonSansFacture, texteFacture } from '../core/facture-envoi.ts';
import type { CommandeTraitee } from '../core/facture-envoi.ts';
import { envoiPermis } from '../core/route/calendrier.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { modeFactures } from '../store/factures.ts';
import { facturesDejaTraitees, facturesOuvertesDepuis, noterFacture, perimerFactures, rendreFacture, reserverFacture } from '../store/factures-envoyees.ts';
import { estAdresseBrowX } from './entree.ts';
import { expedierFacture } from './actions.ts';
import type { CourrierFacture } from './actions.ts';

export const JOURS_RATTRAPES = 7;
export const FACTURES_PAR_EXECUTION = 200; // garde-fou ; le reste part à la tournée suivante
export const PEREMPTION_MS = 30 * 60_000;

export interface DependancesFactures {
  lister(depuis: Date): Promise<{ commandes: CommandeTraitee[]; complet: boolean }>;
  lire(numero: string): Promise<CommandeDocument | null>;
  envoyer(c: CourrierFacture): Promise<{ id: string; threadId?: string | null }>;
  boite: string;
  maintenant: () => Date;
}
export interface BilanFactures {
  arret: 'coupe' | 'interrupteur' | 'hors_heures' | 'fini' | 'plafond' | 'shopify_indisponible' | 'gmail_refus';
  envoyees: number; echecs: number; sansObjet: number; perimees: number;
}

// Même règle que le module Marketing : refus certain et passager, ou erreur d'avant l'appel (jeton introuvable).
const refusPassager = (e: unknown): boolean =>
  !(e instanceof ErreurGmail) || estLimiteDeDebitEnvoi(e) || estQuotaJournalier(e) || e.statut === 401 || e.statut === 403;
const codeSur = (c: string): string => (/^[a-zA-Z0-9_]{1,60}$/.test(c) ? c : 'inconnu');

export async function envoyerFactures(db: Db, d: DependancesFactures): Promise<BilanFactures> {
  const b: BilanFactures = { arret: 'fini', envoyees: 0, echecs: 0, sansObjet: 0, perimees: 0 };
  const debut = d.maintenant();
  const ouvertDepuis = await facturesOuvertesDepuis(db);
  if (ouvertDepuis === null) return { ...b, arret: 'coupe' };
  if (await lireInterrupteur(db)) return { ...b, arret: 'interrupteur' };
  b.perimees = await perimerFactures(db, new Date(debut.getTime() - PEREMPTION_MS));
  if (!envoiPermis(debut, new Date(0))) return { ...b, arret: 'hors_heures' };
  let commandes: CommandeTraitee[];
  try {
    commandes = (await d.lister(new Date(Math.max(ouvertDepuis.getTime(), debut.getTime() - JOURS_RATTRAPES * 86_400_000)))).commandes;
  } catch {
    return { ...b, arret: 'shopify_indisponible' };
  }
  const uniques = [...new Map(commandes.map((c) => [c.numero, c])).values()];
  const deja = await facturesDejaTraitees(db, uniques.map((c) => c.numero));
  const mode = await modeFactures(db);
  for (const c of uniques) {
    if (deja.has(c.numero)) continue;
    const raison = raisonSansFacture(c, ouvertDepuis);
    if (raison === 'pas_traitee' || raison === 'avant_ouverture') continue;
    if (b.envoyees + b.echecs >= FACTURES_PAR_EXECUTION) return { ...b, arret: 'plafond' };
    // Relus avant chaque envoi : l'équipe peut couper ou arrêter le service pendant l'exécution.
    if (!envoiPermis(d.maintenant(), new Date(0))) return { ...b, arret: 'hors_heures' };
    if ((await facturesOuvertesDepuis(db)) === null) return { ...b, arret: 'coupe' };
    if (await lireInterrupteur(db)) return { ...b, arret: 'interrupteur' };
    if (!(await reserverFacture(db, c.numero))) continue;
    if (raison !== null) {
      await noterFacture(db, c.numero, { etat: 'sans_objet', detail: raison });
      b.sansObjet++;
      continue;
    }
    let commande: CommandeDocument | null;
    let courrier: CourrierFacture;
    try {
      commande = await d.lire(c.numero);
      const email = commande?.client.email ?? null;
      if (commande === null || email === null || estAdresseBrowX(email, d.boite)) {
        await noterFacture(db, c.numero, { etat: 'sans_objet', detail: commande === null ? 'introuvable' : email === null ? 'sans_adresse' : 'adresse_brow_x' });
        b.sansObjet++;
        continue;
      }
      const doc = construireDocument(commande, 'facture', { mode, maintenant: d.maintenant() });
      courrier = {
        destinataire: email, sujet: objetFacture(c.numero), texte: texteFacture(c.numero),
        piece: { nom: doc.nomFichier, type: 'application/pdf', contenu: await dessinerDocument(doc) },
      };
    } catch {
      await rendreFacture(db, c.numero); // rien n'est parti : relue à la tournée suivante
      return { ...b, arret: 'shopify_indisponible' };
    }
    try {
      const { id, threadId } = await d.envoyer(courrier);
      await noterFacture(db, c.numero, { etat: 'envoyee', gmailId: id, filId: threadId ?? null });
      b.envoyees++;
    } catch (e) {
      if (refusPassager(e)) {
        await rendreFacture(db, c.numero);
        return { ...b, arret: 'gmail_refus' };
      }
      await noterFacture(db, c.numero, { etat: 'echec', detail: e instanceof ErreurGmail && e.code === 'envoi_ambigu' ? 'issue_inconnue' : `refus_${codeSur((e as ErreurGmail).code)}` });
      b.echecs++;
    }
  }
  return b;
}

const VARIABLES = ['DATABASE_URL', 'SAV_MAILBOX', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'] as const;

async function main(): Promise<number> {
  const env = process.env;
  const manque = VARIABLES.filter((n) => (env[n]?.trim() ?? '') === '');
  if (manque.length > 0) throw new Error(`variables manquantes : ${manque.join(', ')}`);
  const shopify: ConfigShopify = { handle: env.SHOPIFY_STORE_HANDLE!, clientId: env.SHOPIFY_CLIENT_ID!, clientSecret: env.SHOPIFY_CLIENT_SECRET!, version: env.SHOPIFY_API_VERSION! };
  let shop: Promise<string> | null = null;
  let google: Promise<string> | null = null;
  const jetonShop = (): Promise<string> => (shop ??= obtenirJeton(shopify).then((j) => j.jeton));
  // Toute erreur du jeton devient une Error simple : refus passager, rien n'est parti.
  const jetonGmail = (): Promise<string> => (google ??= accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!).catch(() => { throw new Error('jeton Gmail indisponible'); }));
  const boite = env.SAV_MAILBOX!.trim();
  const base = ouvrir(env.DATABASE_URL!);
  try {
    await exigerTables(base.sql, ['factures_envoyees', 'parametres']);
    const b = await envoyerFactures(base.db, {
      boite, maintenant: () => new Date(),
      lister: async (depuis) => commandesTraitees(shopify, await jetonShop(), depuis),
      lire: async (numero) => commandePourDocument(shopify, await jetonShop(), numero),
      envoyer: async (c) => expedierFacture({ token: await jetonGmail(), boite }, c),
    });
    console.log(`factures : ${b.envoyees} envoyée(s), ${b.echecs} échec(s), ${b.sansObjet} sans objet, ${b.perimees} périmée(s) ; arrêt : ${b.arret}`);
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
