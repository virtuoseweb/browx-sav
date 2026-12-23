// Relevé des tickets Futurlog au portail MyFuturLog, appelé par le passage (jobs/passage.ts executerPassage, juste après les lectures Futurlog), dans
// les modes planifié, courant, ombre, brouillon et envoi ; jamais en `manuels`, `fil`, `campagne` ni en rejeu. Actif par défaut (Simon, 2026-11-23) :
// seul `portail_futurlog_actif` à « non » (ou illisible) le coupe, ni connexion ni appel. Sans identifiant ou sans mot de passe dans l'environnement :
// aucun appel, aucune alerte, un compte `portail_sans_identifiants` (les tests et la CI n'ont pas ces variables). Marchand absent : découvert
// après la connexion (connectors/futurlog-portail.ts decouvrirMarchand). Le relevé ne décide rien et n'envoie rien : il écrit `tickets_portail`
// (store/tickets-portail.ts), que lisent la fiche du dossier et le signal « Futurlog a répondu » des réclamations (store/db.ts mailDepuis).
// Une panne (connexion refusée, forme inattendue, délai, session expirée) ne fait JAMAIS échouer le passage : compte `portail_futurlog_echec_<code>`
// et alerte interne `portail_futurlog_en_echec`. Au plus une connexion par passage ; au plus BORNES_PORTAIL.pages pages de liste et
// BORNES_PORTAIL.details détails (seulement les tickets dont UpdatedAt a changé depuis le dernier détail lu, ou jamais lus en détail) ; le reste
// est compté reporté et se rattrape aux passages suivants. Arrêt à BORNES_PORTAIL.pages sur une page pleine : `portail_futurlog_pages_restantes_inconnues`.
// Journal : comptes et codes seulement.
import { ErreurPortail, URL_PORTAIL_DEFAUT, decouvrirMarchand, lireTicket, listerTickets, ouvrirSession } from '../connectors/futurlog-portail.ts';
import type { ConfigPortail, DernierMessagePortail } from '../connectors/futurlog-portail.ts';
import { garderMessagesPortail, ticketsARattraper } from '../store/messages-portail.ts';
import { requeteEcrireParametre, requeteParametre } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { CLE_PORTAIL_FUTURLOG, valeurEffective } from '../store/reglages.ts';
import { CLE_LISTE_PORTAIL, listePortailLue } from '../store/tickets-commande.ts';
import { alerterPortail, detailsLus, ecrireListe, marquerReleves, rattachementDuTicket, rattachementsDesTickets, relevesStables, requeteEcrireReleve } from '../store/tickets-portail.ts';

// 60 pages de 10 : le portail rend au moins 500 tickets (mesure du 2026-11-23, TotalRequests en annonçait 49). Les détails restent plafonnés par passage.
export const BORNES_PORTAIL = { pages: 60, details: 30 } as const;
// « Actualiser » sur une demande (passage `fil`) : le portail rend les tickets les plus récemment créés d'abord ; quatre pages en couvrent une quarantaine (COLIS-IMMOBILE-1223).
export const BORNES_PORTAIL_FIL = { pages: 4, details: 10 } as const;
const PANNES_DE_SUITE_MAX = 3;
// Variables du portail passées au job du passage (.github/workflows/passage.yml), hors de la liste exigée par lireConfig.
export const VARIABLES_PORTAIL = ['FUTURLOG_PORTAIL_URL', 'FUTURLOG_PORTAIL_LOGIN', 'FUTURLOG_PORTAIL_MOT_DE_PASSE', 'FUTURLOG_PORTAIL_MARCHAND_ID'] as const;

// Variables du portail, lues à part de la configuration du passage (jobs/passage.ts lireConfig) : leur absence n'arrête jamais un passage.
// Absente, vide ou au modèle (REMPLACER_) : non lue. Sans identifiant ou sans mot de passe : null. Marchand facultatif (découvert à la connexion).
export function configPortailDeEnv(env: Record<string, string | undefined>, f?: typeof fetch): ConfigPortail | null {
  const lu = (k: string): string | null => {
    const v = env[k]?.trim();
    return !v || v.startsWith('REMPLACER_') ? null : v;
  };
  const login = lu('FUTURLOG_PORTAIL_LOGIN');
  const motDePasse = lu('FUTURLOG_PORTAIL_MOT_DE_PASSE');
  const marchandId = lu('FUTURLOG_PORTAIL_MARCHAND_ID');
  if (login === null || motDePasse === null) return null;
  return { baseUrl: lu('FUTURLOG_PORTAIL_URL') ?? URL_PORTAIL_DEFAUT, login, motDePasse, marchandId, codeMarchand: lu('FUTURLOG_MERCHANT_CODE'), ...(f ? { fetch: f, pause: async () => {} } : {}) }; // fetch injecté (tests) : aucune attente entre deux essais
}

export async function portailOuvert(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await requeteParametre(db, CLE_PORTAIL_FUTURLOG);
  return valeurEffective(CLE_PORTAIL_FUTURLOG, l?.valeur ?? null) === 'oui';
}

const LISTE_REMONTE_MS = 30 * 24 * 3600_000; // production, 2026-12-23 : 183 tickets créés en 30 jours, un passage en lit 600

const codeDe = (e: unknown): string => (e instanceof ErreurPortail ? e.code : 'interne');

// Un relevé. Rend ses comptes (vide si coupé). Ne lève jamais.
export async function releverPortail(
  db: Db, config: ConfigPortail | null, maintenant: Date, journal: (l: string) => void = console.log, bornes: { pages: number; details: number } = BORNES_PORTAIL,
): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  const compter = (cle: string, n = 1): void => {
    comptes[cle] = (comptes[cle] ?? 0) + n;
  };
  const panne = async (code: string): Promise<void> => {
    compter(`portail_futurlog_echec_${code}`);
    try {
      if (await alerterPortail(db, code, maintenant)) compter('portail_futurlog_alerte');
    } catch {
      compter('portail_futurlog_alerte_en_echec');
    }
    journal(`portail Futurlog : relevé en échec (${code})`);
  };
  try {
    if (!(await portailOuvert(db))) return comptes;
  } catch {
    await panne('reglage_illisible');
    return comptes;
  }
  if (config === null) {
    compter('portail_sans_identifiants'); // ni appel, ni alerte : l'absence d'identifiants n'est pas une panne
    return comptes;
  }
  try {
    const session = await ouvrirSession(config);
    compter('portail_futurlog_connexion');
    if (config.marchandId === null) {
      config = { ...config, marchandId: await decouvrirMarchand(config, session) };
      compter('portail_futurlog_marchand_decouvert');
    }
    // Durées par étape (ms), dans les comptes du passage : la lenteur se lit au journal au lieu de se deviner (réunion du 21/12).
    let top = Date.now();
    const duree = (cle: string): void => { compter(cle, Date.now() - top); top = Date.now(); };
    const liste = await listerTickets(config, session, bornes.pages);
    duree('portail_futurlog_ms_liste');
    compter('portail_futurlog_listes', liste.tickets.length);
    if (liste.suiteInconnue) compter('portail_futurlog_pages_restantes_inconnues');
    if (liste.pageEnPanne !== null) {
      compter('portail_futurlog_liste_interrompue');
      journal(`portail Futurlog : liste arrêtée à la page ${liste.pageEnPanne} (en panne), ${liste.tickets.length} tickets gardés`);
    }
    // N° de commande lu au titre faute de référence liée, ou titre en désaccord avec la référence (connectors/futurlog-portail.ts ticketDe) : comptes seulement.
    const duTitre = liste.tickets.filter((t) => t.commandeDuTitre === 'titre').length;
    const ecarts = liste.tickets.filter((t) => t.commandeDuTitre === 'ecart').length;
    if (duTitre > 0) compter('portail_futurlog_commande_du_titre', duTitre);
    if (ecarts > 0) compter('portail_futurlog_ecart_titre', ecarts);
    const lus = await detailsLus(db, liste.tickets.map((t) => t.ticket));
    // FIL-FUTURLOG-1218 : un ticket rattaché sans aucun message gardé (relevé avant 0094) est relu, en priorité, pour reconstituer son fil.
    const rattraper = await ticketsARattraper(db);
    const aRelireDe = (t: (typeof liste.tickets)[number]): boolean => {
      const garde = lus.get(t.ticket);
      return rattraper.has(t.ticket) || garde === undefined || garde === null || garde.getTime() !== t.majLe.getTime();
    };
    const ordre = [...liste.tickets.filter((t) => rattraper.has(t.ticket)), ...liste.tickets.filter((t) => !rattraper.has(t.ticket))];
    const stables = await relevesStables(db, liste.tickets.map((t) => t.ticket));
    const inchanges: string[] = [];
    let msDetails = 0;
    const compterRattachement = (r: { dossierId: number | null }): void => compter(r.dossierId === null ? 'portail_futurlog_non_rattaches' : 'portail_futurlog_rattaches');
    // ACTUALISATION-1223 : toute la liste s'écrit ensemble, et d'abord : un détail en panne ne retient plus aucun ticket (relecture du 2026-12-23 : un ticket ouvert le matin
    // par l'équipe, non écrit après une coupure, laissait le service en ouvrir un second). `detail_maj_le` ne change qu'avec le détail : il reste à relire.
    // Mesure en production (22 et 23 décembre 2026) : environ 520 tickets sans demande rattachée, écrits un par un, prenaient de 264 à 345 s par passage.
    const aLire: typeof ordre = [];
    const sansDetail: typeof ordre = [];
    for (const t of ordre) {
      const aRelire = aRelireDe(t);
      const s = stables.get(t.ticket);
      if (!aRelire && s !== undefined && s.majLe.getTime() === t.majLe.getTime() && s.statut === t.statut && s.messages === t.messages) {
        inchanges.push(t.ticket);
        continue;
      }
      if (aRelire && aLire.length < bornes.details) aLire.push(t);
      else {
        if (aRelire) compter('portail_futurlog_reportes');
        sansDetail.push(t);
      }
    }
    const rattachements = await rattachementsDesTickets(db, [...sansDetail, ...aLire], maintenant);
    await ecrireListe(db, [...sansDetail, ...aLire], rattachements, maintenant);
    // La liste fait foi (store/tickets-commande.ts) si elle a été lue jusqu'au bout, ou si les pages lues remontent avant la liste précédente (tickets créés depuis tous
    // vus : le portail rend les plus récents d'abord). Première liste, ou pages arrêtées (panne, borne de 60) : elle doit remonter à LISTE_REMONTE_MS.
    const precedente = await listePortailLue(db);
    const jusqua = precedente?.getTime() ?? maintenant.getTime() - LISTE_REMONTE_MS;
    if ((liste.pageEnPanne === null && !liste.suiteInconnue) || liste.tickets.some((t) => t.creeLe.getTime() < jusqua)) {
      await requeteEcrireParametre(db, CLE_LISTE_PORTAIL, maintenant.toISOString());
    }
    for (const t of sansDetail) compterRattachement(rattachements.get(t.ticket)!);
    let pannesDeSuite = 0;
    for (const t of aLire) {
      const debutTicket = Date.now();
      let dernier: DernierMessagePortail | null | undefined; // undefined : détail illisible
      // ALERTES-1219 : le détail illisible d'UN ticket n'arrête plus le relevé des autres (production, 17 et 18 décembre 2026 : tous les tickets
      // rangés après lui restaient sans relevé). Le ticket est écrit avec les champs de la liste, son détail reste à relire, l'alerte part en fin
      // de relevé. PORTAIL-PAGE-EN-PANNE-1223 : de même pour un détail en HTTP 5xx après ses trois essais ; trois tickets de suite en panne, c'est le portail, le relevé
      // s'arrête. Toute autre panne (session, réseau, délai) touche tous les tickets : elle arrête, comme avant.
      const d = await lireTicket(config, session, t.ticket).catch((e: unknown) => {
        if (!(e instanceof ErreurPortail)) throw e;
        if (/^HTTP_5\d\d$/.test(e.code)) {
          if (++pannesDeSuite >= PANNES_DE_SUITE_MAX) throw e;
        } else if (e.code !== 'forme_inattendue') throw e;
        compter('portail_futurlog_detail_illisible');
        journal(`portail Futurlog : détail illisible (ticket ${t.ticket}) : ${e.code} à ${(e.lieu ?? 'lieu_inconnu').slice(0, 600)}`);
        return null;
      });
      if (d !== null) {
        pannesDeSuite = 0;
        dernier = d.dernierMessage;
        compter('portail_futurlog_details');
        compter('portail_futurlog_messages_gardes', await garderMessagesPortail(db, t.ticket, d.echanges));
        if (d.curseurAnciens !== null) compter('portail_futurlog_fil_incomplet');
        if (rattraper.has(t.ticket)) compter('portail_futurlog_rattrapes');
        // Message public sans auteur lisible (connectors/futurlog-portail.ts pageDeMessages) : écarté, compté ; `dernier` : c'était le plus récent du ticket.
        if (d.auteursInconnus > 0) compter('portail_futurlog_auteur_inconnu', d.auteursInconnus);
        if (d.dernierInconnu) compter('portail_futurlog_dernier_auteur_inconnu');
        // Le détail fait foi : ses champs remplacent ceux de la liste (lus un instant plus tard).
        Object.assign(t, { statut: d.statut, statutBrut: d.statutBrut, commande: d.commande, creeLe: d.creeLe, majLe: d.majLe, messages: d.messages });
      }
      msDetails += Date.now() - debutTicket;
      const r = await rattachementDuTicket(db, t, maintenant);
      await requeteEcrireReleve(db, t, dernier, r, maintenant);
      compterRattachement(r);
    }
    await marquerReleves(db, inchanges, maintenant);
    if (inchanges.length > 0) compter('portail_futurlog_inchanges', inchanges.length);
    compter('portail_futurlog_ms_details', msDetails);
    duree('portail_futurlog_ms_ecritures');
    compter('portail_futurlog_ms_ecritures', -msDetails); // écritures seules (détails retirés)
    journal(`portail Futurlog : ${JSON.stringify(comptes)}`);
    if ((comptes.portail_futurlog_detail_illisible ?? 0) > 0) await panne('detail_illisible');
  } catch (e) {
    // Les tickets déjà écrits le restent ; aucune reconnexion dans ce passage. Forme inattendue : le lieu (noms de champs et types, aucune valeur)
    // et les comptes déjà faits vont au journal pour corriger le connecteur.
    if (e instanceof ErreurPortail && e.lieu !== null) journal(`portail Futurlog : ${e.code === 'forme_inattendue' ? 'forme inattendue' : e.code} à ${e.lieu.slice(0, 600)} ; comptes ${JSON.stringify(comptes)}`);
    await panne(codeDe(e));
  }
  return comptes;
}
