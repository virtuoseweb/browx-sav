// E-mails automatiques d'un évènement de commande Shopify (EMAILS-AUTO-1222 ; remplace jobs/factures.ts) : `node jobs/emails-auto.ts`, lancé après
// chaque passage (job `emails_auto` de .github/workflows/passage.yml). Les textes et leur ouverture viennent de l'écran « E-mails automatiques ».
//  1. aucun e-mail ouvert, interrupteur d'arrêt ou hors des heures d'envoi : rien n'est lu dehors ni envoyé ;
//  2. commandes modifiées depuis la plus ancienne échéance utile ; un évènement compte seulement s'il est postérieur à l'ouverture de l'e-mail ;
//  3. pour chaque envoi dû, sans ligne en base : réservation AVANT l'appel, commande relue dans Shopify (l'évènement doit tenir encore), PDF fabriqué en
//     mémoire, un seul envoi (jobs/actions.ts). Issue inconnue : `echec`, jamais rejouée, dite dans « Aujourd'hui ». Refus passager : réservation
//     rendue, arrêt. Une valeur absente (lien de suivi pas encore connu) : rien n'est gardé, repris à la tournée suivante.
// Journaux : comptes et codes seulement (jamais une adresse, un nom ni un n° de commande).
import { ErreurGmail, accessToken, estLimiteDeDebitEnvoi, estQuotaJournalier } from '../connectors/gmail.ts';
import { obtenirJeton } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { commandeAvecContact, commandesModifiees } from '../connectors/shopify-evenements.ts';
import type { CommandeRelueEvenement } from '../connectors/shopify-evenements.ts';
import { commandePourDocument } from '../connectors/shopify-facture.ts';
import { JOURS_RATTRAPES, echeance, htmlEmail, occurrencesDe, rendreEmail, sansMontant, valeursDe } from '../core/emails-auto.ts';
import type { CommandeEvenement } from '../core/emails-auto.ts';
import { construireDocument } from '../core/facture.ts';
import type { CommandeDocument } from '../core/facture.ts';
import { dessinerDocument } from '../core/facture-pdf.ts';
import { envoiPermis } from '../core/route/calendrier.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { cleEnvoi, demandeOuverte, remboursementAnnonce, emailsOuverts, envoisDejaTraites, lireEmail, noterEnvoi, perimerEnvois, rendreEnvoi, reserverEnvoi } from '../store/emails-auto.ts';
import type { CleEnvoi } from '../store/emails-auto.ts';
import { modeFactures } from '../store/factures.ts';
import { estAdresseBrowX } from './entree.ts';
import { expedierAuto } from './actions.ts';
import type { CourrierAuto } from './actions.ts';

export const ENVOIS_PAR_EXECUTION = 200; // garde-fou ; le reste part à la tournée suivante
export const PEREMPTION_MS = 30 * 60_000;
const JOUR = 86_400_000;

export interface DependancesEmails {
  lister(depuis: Date): Promise<{ commandes: CommandeEvenement[]; complet: boolean }>;
  relire(numero: string): Promise<CommandeRelueEvenement | null>;
  lireDocument(numero: string): Promise<CommandeDocument | null>;
  envoyer(c: CourrierAuto): Promise<{ id: string; threadId?: string | null }>;
  boite: string;
  maintenant: () => Date;
}
export interface BilanEmails {
  arret: 'coupe' | 'interrupteur' | 'hors_heures' | 'fini' | 'plafond' | 'shopify_indisponible' | 'envoi_refuse';
  envoyes: number; echecs: number; sansObjet: number; enAttente: number; perimes: number; listeComplete: boolean;
}

// Même règle que le module Marketing : refus certain et passager, ou erreur d'avant l'appel (jeton introuvable).
const refusPassager = (e: unknown): boolean =>
  !(e instanceof ErreurGmail) || estLimiteDeDebitEnvoi(e) || estQuotaJournalier(e) || e.statut === 401 || e.statut === 403;
const codeSur = (c: string): string => (/^[a-zA-Z0-9_]{1,60}$/.test(c) ? c : 'inconnu');

export async function envoyerEmailsAuto(db: Db, d: DependancesEmails): Promise<BilanEmails> {
  const b: BilanEmails = { arret: 'fini', envoyes: 0, echecs: 0, sansObjet: 0, enAttente: 0, perimes: 0, listeComplete: true };
  const debut = d.maintenant();
  b.perimes = await perimerEnvois(db, new Date(debut.getTime() - PEREMPTION_MS));
  const emails = await emailsOuverts(db);
  if (emails.length === 0) return { ...b, arret: 'coupe' };
  if (await lireInterrupteur(db)) return { ...b, arret: 'interrupteur' };
  if (!envoiPermis(debut, new Date(0))) return { ...b, arret: 'hors_heures' };
  // Une commande est modifiée au plus tôt à la date de son évènement : la plus ancienne échéance encore utile borne la lecture.
  const depuis = new Date(Math.min(...emails.map((e) => Math.max(e.actifDepuis.getTime(), debut.getTime() - (e.delaiJours + JOURS_RATTRAPES) * JOUR))));
  let commandes: CommandeEvenement[];
  try {
    const l = await d.lister(depuis);
    commandes = [...new Map(l.commandes.map((c) => [c.numero, c])).values()];
    b.listeComplete = l.complet;
  } catch {
    return { ...b, arret: 'shopify_indisponible' };
  }
  const deja = await envoisDejaTraites(db, emails.map((e) => e.id));
  const mode = await modeFactures(db);
  for (const ouvert of emails) {
    for (const c of commandes) {
      for (const o of occurrencesDe(ouvert.evenement, c)) {
        const cle: CleEnvoi = { emailId: ouvert.id, commande: c.numero, occurrence: o.cle };
        if (deja.has(cleEnvoi(cle)) || echeance(o.le, ouvert.delaiJours, ouvert.actifDepuis, debut) !== 'due') continue;
        if (b.envoyes + b.echecs >= ENVOIS_PAR_EXECUTION) return { ...b, arret: 'plafond' };
        // Relus avant chaque envoi : l'équipe peut couper, corriger le texte ou arrêter le service pendant l'exécution.
        if (!envoiPermis(d.maintenant(), new Date(0))) return { ...b, arret: 'hors_heures' };
        if (await lireInterrupteur(db)) return { ...b, arret: 'interrupteur' };
        const email = await lireEmail(db, ouvert.id);
        if (email === null || email.actifDepuis === null || email.evenement !== ouvert.evenement || echeance(o.le, email.delaiJours, email.actifDepuis, debut) !== 'due') continue;
        if (!(await reserverEnvoi(db, cle, email.piece))) continue;
        const sansObjet = async (detail: string): Promise<void> => {
          await noterEnvoi(db, cle, { etat: 'sans_objet', detail });
          b.sansObjet++;
        };
        let courrier: CourrierAuto;
        try {
          const relue = await d.relire(c.numero);
          const actuelle = relue === null ? undefined : occurrencesDe(email.evenement, relue.commande).find((x) => x.cle === o.cle);
          if (relue === null || actuelle === undefined) { // la commande a changé depuis la liste : rien n'est gardé, relue à la tournée suivante
            await rendreEnvoi(db, cle);
            b.enAttente++;
            continue;
          }
          if (sansMontant(email.evenement, email.piece, relue.commande.total)) { await sansObjet('sans_montant'); continue; }
          if (relue.email === null) { await sansObjet('sans_adresse'); continue; }
          if (estAdresseBrowX(relue.email, d.boite)) { await sansObjet('adresse_brow_x'); continue; }
          if (email.evenement === 'commande_livree' && await demandeOuverte(db, c.numero, debut)) { await sansObjet('demande_en_cours'); continue; }
          if (email.evenement === 'commande_remboursee' && actuelle.rembourse !== null && await remboursementAnnonce(db, c.numero, actuelle.rembourse, actuelle.le)) { await sansObjet('deja_annonce'); continue; }
          const v = valeursDe(relue.commande, actuelle, relue.prenom);
          const sujet = rendreEmail(email.sujet, v);
          const texte = rendreEmail(email.contenu, v);
          if (sujet.manque.length + texte.manque.length > 0) {
            await rendreEnvoi(db, cle);
            b.enAttente++;
            continue;
          }
          let piece: CourrierAuto['piece'] = null;
          if (email.piece !== null) {
            const commande = await d.lireDocument(c.numero);
            if (commande === null) { await sansObjet('introuvable'); continue; }
            const doc = construireDocument(commande, email.piece, { mode, rang: email.piece === 'avoir' ? actuelle.rang ?? undefined : undefined, maintenant: d.maintenant() });
            piece = { nom: doc.nomFichier, type: 'application/pdf', contenu: Buffer.from(await dessinerDocument(doc)) };
          }
          courrier = { destinataire: relue.email, sujet: sujet.texte, texte: texte.texte, html: htmlEmail(texte.texte, v.lien_suivi ?? null), piece };
        } catch {
          await rendreEnvoi(db, cle); // rien n'est parti : relue à la tournée suivante
          return { ...b, arret: 'shopify_indisponible' };
        }
        try {
          const { id, threadId } = await d.envoyer(courrier);
          await noterEnvoi(db, cle, { etat: 'envoye', messageId: id, filId: threadId ?? null });
          b.envoyes++;
        } catch (e) {
          if (refusPassager(e)) {
            await rendreEnvoi(db, cle);
            return { ...b, arret: 'envoi_refuse' };
          }
          await noterEnvoi(db, cle, { etat: 'echec', detail: e instanceof ErreurGmail && e.code === 'envoi_ambigu' ? 'issue_inconnue' : `refus_${codeSur((e as ErreurGmail).code)}` });
          b.echecs++;
        }
      }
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
    await exigerTables(base.sql, ['emails_auto', 'emails_auto_envois', 'parametres']);
    const b = await envoyerEmailsAuto(base.db, {
      boite, maintenant: () => new Date(),
      lister: async (depuis) => commandesModifiees(shopify, await jetonShop(), depuis),
      relire: async (numero) => commandeAvecContact(shopify, await jetonShop(), numero),
      lireDocument: async (numero) => commandePourDocument(shopify, await jetonShop(), numero),
      envoyer: async (c) => expedierAuto({ token: await jetonGmail(), boite }, c),
    });
    console.log(`e-mails automatiques : ${b.envoyes} envoyé(s), ${b.echecs} échec(s), ${b.sansObjet} sans objet, ${b.enAttente} en attente, ${b.perimes} périmé(s)${b.listeComplete ? '' : ' ; liste des commandes tronquée'} ; arrêt : ${b.arret}`);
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
