// Ticket Futurlog de test, un par appel, avec l'accord de Simon ticket par ticket (AGENTS.md, garde-fous) :
//   node --env-file=.env jobs/ticket-essai.ts --type F1 --commande '#NNNNN' [--confirmer]
// Sans --confirmer : lit Futurlog (GetShipments), affiche ce qui serait envoyé et sort, sans rien écrire.
// Avec --confirmer : intention écrite en base (intentions_action, une par commande et type, retirée sur refus certain), CreateSupportRequest,
// n° du ticket imprimé aussitôt, ligne tickets_test, puis ReplySupportRequest qui demande la fermeture sans traitement, même si
// l'écriture en base a échoué (l'erreur remonte ensuite). Aucun réessai (deux appels, deux tickets). Ne migre pas : sans les tables
// intentions_action et tickets_test, s'arrête sur « lancer node --env-file=.env store/migrer.ts ».
// Seul F1 part par défaut (décision : aucun ticket F3 de test sur une commande cliente). F3 demande en plus --type-reel-autorise
// (et --date-livraison AAAA-MM-JJ --signature avec|sans) ; F2, F4 et F5 ne sont pas pris en charge.
// F3 joint une attestation vierge de templates/pieces-jointes, choisie par transporteur ; jamais une pièce de client.
// Nom : « ticket-test.ts » serait lancé par `node --test` (motif *-test.ts), donc le CLI s'appelle ticket-essai.ts.
// Date et signature de F3 ne viennent d'aucune API : elles sont saisies comme sur la fiche de validation, sans valeur par défaut.
import { and, eq, sql as sqlBrut } from 'drizzle-orm';
import { ErreurModele, attestationLivreNonRecu, lirePiece, rendreTicket } from '../core/modeles.ts';
import { creerTicket, repondreTicket } from '../connectors/futurlog-support.ts';
import type { PieceTicket } from '../connectors/futurlog-support.ts';
import { ErreurFuturlog, indexerParNumero, lireExpeditions } from '../connectors/futurlog.ts';
import type { ConfigFuturlog, ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { FENETRE_JOURS } from '../connectors/shopify.ts';
import { erreurCourte, exigerTables, ouvrir } from '../store/db.ts';
import { intentionsAction, ticketsTest } from '../store/schema.ts';

export const PREFIXE_SUJET = 'TEST SAV automatique · ne pas traiter · ';
export const ENTETE_MESSAGE = 'TICKET DE TEST DU SAV AUTOMATIQUE BROW.X : NE PAS TRAITER. Merci de le fermer sans aucune action.';
export const REPONSE_FERMETURE = 'Ticket de test du SAV automatique : merci de le fermer sans traitement.';
const USAGE = "usage : node jobs/ticket-essai.ts --type F1 --commande '#NNNNN' [--confirmer] ; F3 : --type F3 --type-reel-autorise " +
  '--date-livraison AAAA-MM-JJ --signature avec|sans';

export type TypeTicketTest = 'F1' | 'F3';

export interface ArgumentsTicketTest {
  type: TypeTicketTest;
  commande: string; // '#15400'
  confirmer: boolean;
  dateLivraison: string | null; // F3 seulement
  signature: 'avec' | 'sans' | null; // F3 seulement
}

export function lireArguments(argv: string[]): ArgumentsTicketTest {
  const valeur = (nom: string): string | null => {
    const i = argv.indexOf(nom);
    return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('--') ? argv[i + 1]! : null;
  };
  const type = valeur('--type');
  const commande = valeur('--commande');
  if (type !== 'F1' && type !== 'F3') throw new Error(`argument --type invalide ; ${USAGE}`);
  if (commande === null || !/^#\d{5}$/.test(commande)) throw new Error(`argument --commande invalide ; ${USAGE}`);
  // Refus avant toute lecture, aperçu compris : un F3 est un vrai litige transporteur sur une commande cliente.
  if (type === 'F3' && !argv.includes('--type-reel-autorise')) {
    throw new Error('argument --type F3 refusé sans --type-reel-autorise : seul F1 part par défaut (aucun ticket F3 de test sur une commande cliente)');
  }
  const dateLivraison = valeur('--date-livraison');
  const signature = valeur('--signature');
  if (type === 'F3') {
    if (dateLivraison === null || !/^\d{4}-\d{2}-\d{2}$/.test(dateLivraison)) throw new Error(`argument --date-livraison invalide ; ${USAGE}`);
    if (signature !== 'avec' && signature !== 'sans') throw new Error(`argument --signature invalide ; ${USAGE}`);
  }
  return {
    type, commande, confirmer: argv.includes('--confirmer'),
    dateLivraison: type === 'F3' ? dateLivraison : null, signature: type === 'F3' ? (signature as 'avec' | 'sans') : null,
  };
}

export interface TicketPrepare {
  type: TypeTicketTest;
  commande: string;
  sujet: string;
  message: string;
  pieces: PieceTicket[];
}

// Ticket de test rendu depuis le modèle (core/modeles.ts) et la dernière entrée Futurlog de la commande (colis unique).
export function preparerTicketTest(a: ArgumentsTicketTest, expeditions: ExpeditionFuturlog[]): TicketPrepare {
  const colis = expeditions.at(-1)?.colis ?? [];
  if (colis.length !== 1) throw new Error('commande sans colis unique dans Futurlog : choisir une autre commande');
  const c = colis[0]!;
  const rendu = rendreTicket(a.type, {
    numero_commande: a.commande, numero_suivi: c.numeroSuivi, transporteur: c.transporteur, date_livraison: a.dateLivraison,
    signature_livraison: a.signature === null ? null : `${a.signature} signature`,
  });
  const pieces = a.type === 'F3' ? [attestationLivreNonRecu(c.transporteur, 1)].map((p) => ({ nom: p.nom, contenu: lirePiece(p) })) : [];
  return { type: a.type, commande: a.commande, sujet: `${PREFIXE_SUJET}${rendu.objet}`, message: `${ENTETE_MESSAGE}\n\n${rendu.corps}`, pieces };
}

export interface DependancesTicketTest {
  reserver(commande: string, type: TypeTicketTest): Promise<boolean>; // false : déjà tenté pour (commande, type)
  resultat(commande: string, type: TypeTicketTest, resultat: string): Promise<void>;
  liberer(commande: string, type: TypeTicketTest): Promise<void>; // refus certain : aucun ticket, la réservation tombe
  creer(t: TicketPrepare): Promise<{ ticket: string; logId: number | null }>;
  enregistrer(l: { ticketFuturlog: string; codeAction: TypeTicketTest; commande: string }): Promise<void>;
  repondre(ticket: string, message: string): Promise<{ logId: number | null }>;
  marquer(ticket: string, statut: string): Promise<void>; // réponse envoyée (horodatée) ou statut d'échec
}

export async function executerTicketTest(
  t: TicketPrepare, d: DependancesTicketTest, journal: (ligne: string) => void = console.log,
): Promise<{ ticket: string; logId: number | null; reponse: string }> {
  if (!(await d.reserver(t.commande, t.type))) throw new Error(`ticket de test ${t.type} déjà tenté pour ${t.commande} (intentions_action)`);
  // Écriture en base qui ne doit ni masquer l'erreur d'origine ni empêcher la suite : la première panne est gardée.
  let panneBase: unknown = null;
  const ecrire = async (quoi: string, f: () => Promise<void>): Promise<void> => {
    try {
      await f();
    } catch (e) {
      panneBase ??= e;
      journal(`Écriture en base en échec (${quoi} : ${erreurCourte(e)})`);
    }
  };
  let cree: { ticket: string; logId: number | null };
  try {
    cree = await d.creer(t);
  } catch (e) {
    // Refus certain (erreur métier, droits, 4xx, refus avant l'appel) : aucun ticket, la commande reste utilisable une fois la
    // permission accordée. Issue inconnue (ticket_ambigu, erreur non Futurlog) : la réservation reste, jamais de rejeu.
    if (e instanceof ErreurFuturlog && e.code !== 'ticket_ambigu') await ecrire('liberer', () => d.liberer(t.commande, t.type));
    else {
      const logId = e instanceof ErreurFuturlog && e.logId !== null ? e.logId : 'absent';
      journal(`Création du ticket ${t.type} pour ${t.commande} sans résultat connu (LogId ${logId}) : vérifier dans MyFuturLog, ne pas relancer`);
      await ecrire('resultat', () => d.resultat(t.commande, t.type, `echec:${e instanceof ErreurFuturlog ? e.code : erreurCourte(e)}`.slice(0, 200)));
    }
    throw e;
  }
  // Le n° part à l'écran avant toute écriture en base : si la base tombe, le ticket reste identifiable.
  journal(`Ticket ${cree.ticket} créé (LogId ${cree.logId ?? 'absent'})`);
  await ecrire('resultat', () => d.resultat(t.commande, t.type, `ticket:${cree.ticket}`));
  await ecrire('enregistrer', () => d.enregistrer({ ticketFuturlog: cree.ticket, codeAction: t.type, commande: t.commande }));
  let reponse = 'fermeture_demandee';
  try {
    await d.repondre(cree.ticket, REPONSE_FERMETURE);
  } catch (e) {
    reponse = `reponse_en_echec:${e instanceof ErreurFuturlog ? e.code : erreurCourte(e)}`.slice(0, 200);
  }
  await ecrire('marquer', () => d.marquer(cree.ticket, reponse));
  if (panneBase !== null) {
    journal(`Réponse de fermeture : ${reponse} ; ticket ${cree.ticket} à reporter à la main dans tickets_test`);
    throw panneBase;
  }
  return { ...cree, reponse };
}

// --- Branchement réel ---

const VARIABLES = ['FUTURLOG_API_BASE_URL', 'FUTURLOG_MERCHANT_CODE', 'FUTURLOG_LOGIN', 'FUTURLOG_API_KEY'] as const;

async function main(argv: string[]): Promise<number> {
  const a = lireArguments(argv);
  const manquantes = [...VARIABLES, ...(a.confirmer ? ['DATABASE_URL'] : [])].filter((k) => !process.env[k]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const futurlog: ConfigFuturlog = {
    baseUrl: process.env.FUTURLOG_API_BASE_URL!, merchantCode: process.env.FUTURLOG_MERCHANT_CODE!,
    login: process.env.FUTURLOG_LOGIN!, apiKey: process.env.FUTURLOG_API_KEY!,
  };
  const expeditions = await lireExpeditions(futurlog, new Date(Date.now() - FENETRE_JOURS * 86_400_000));
  const t = preparerTicketTest(a, indexerParNumero(expeditions).get(a.commande) ?? []);
  console.log(`Sujet : ${t.sujet}`);
  console.log(`Commande liée : ${t.commande.slice(1)} (order)`);
  console.log(`Pièces : ${t.pieces.map((p) => `${p.nom} (${p.contenu.byteLength} octets)`).join(', ') || 'aucune'}`);
  console.log(`Message :\n${t.message}`);
  console.log(`Puis réponse dans le ticket : ${REPONSE_FERMETURE}`);
  if (!a.confirmer) {
    console.log('\nRien n\'est envoyé sans --confirmer.');
    return 0;
  }
  const base = ouvrir(process.env.DATABASE_URL!);
  try {
    await exigerTables(base.sql, ['intentions_action', 'tickets_test']);
    const type = (x: TypeTicketTest) => `ticket_test_${x}`;
    const r = await executerTicketTest(t, {
      async reserver(commande, x) {
        return (await base.db.insert(intentionsAction).values({ commande, type: type(x) }).onConflictDoNothing().returning({ id: intentionsAction.id })).length > 0;
      },
      async resultat(commande, x, resultat) {
        await base.db.update(intentionsAction).set({ resultat, resultatLe: sqlBrut`now()` })
          .where(and(eq(intentionsAction.commande, commande), eq(intentionsAction.type, type(x))));
      },
      async liberer(commande, x) {
        await base.db.delete(intentionsAction).where(and(eq(intentionsAction.commande, commande), eq(intentionsAction.type, type(x))));
      },
      creer: (x) => creerTicket(futurlog, { sujet: x.sujet, message: x.message, commande: x.commande, pieces: x.pieces }),
      async enregistrer(l) {
        await base.db.insert(ticketsTest).values(l);
      },
      repondre: (ticket, message) => repondreTicket(futurlog, ticket, message),
      async marquer(ticket, statut) {
        await base.db.update(ticketsTest)
          .set({ statutConstate: statut, ...(statut === 'fermeture_demandee' ? { reponseEnvoyeeLe: sqlBrut`now()` } : {}) })
          .where(eq(ticketsTest.ticketFuturlog, ticket));
      },
    });
    console.log(`Réponse de fermeture du ticket ${r.ticket} : ${r.reponse}`);
    return r.reponse === 'fermeture_demandee' ? 0 : 1;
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
      // Nos messages (arguments, variables, refus avant appel) ; sinon code court, LogId Futurlog s'il existe.
      const notre = e instanceof Error && /^(usage|argument|variables manquantes|tables absentes|commande sans colis|ticket de test)/.test(e.message);
      const logId = e instanceof ErreurFuturlog && e.logId !== null ? ` (LogId ${e.logId})` : '';
      const code = e instanceof ErreurFuturlog ? `ErreurFuturlog:${e.code}` : e instanceof ErreurModele ? e.detail : erreurCourte(e);
      console.error(`Erreur : ${notre ? (e as Error).message : code}${logId}`);
      if (e instanceof ErreurFuturlog && e.code === 'ticket_ambigu') console.error('Issue inconnue : vérifier dans MyFuturLog, ne pas relancer.');
      process.exitCode = 1;
    },
  );
}
