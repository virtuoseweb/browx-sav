// Constats lus dans les e-mails de Futurlog (lot V3a, h12/auto-validations.md D-V3a). Quand Futurlog écrit, dans le dernier commentaire d'un e-mail de son outil de tickets,
// une phrase relevée par l'administration (core/futurlog-mail.ts : `erreur_reconnue` sur un ticket F2, `adresse_modifiee` sur un ticket F7), le service fait le constat à la place
// d'une personne :
//  - `erreur_reconnue` : renvoi préparé (store/gestes.ts preparerRenvoiReel, constat « Futurlog reconnaît l'erreur », lignes de la fiche de validation F2), à la position réglée
//    du renvoi (`confirme` : fiche à confirmer ; `auto` : fiche confirmée sans clic ; `coupe` : refusé, exception). Préparé par `PREPARE_PAR_CONSTAT_LU`, distinct de `service` (T47 et non T64) ;
//  - `adresse_modifiee` : constat « Futurlog a fait » posé par le service sur la fiche d'adresse en attente, à la place du clic ; la réponse (T58) passe ensuite ses propres portes.
// Ouvert seulement si `constat_lu_futurlog` vaut `oui` ET `mode_cron` vaut `envoi` (administration seule, panneau, journal) ; absent, `non`, illisible ou en ombre : fermé. Fermé : le mail
// va à l'équipe (exception `mail_futurlog_a_lire`) et le compte `constat_lu_aurait_<statut>` mesure ce que le réglage aurait fait.
// Chaque mail est consommé UNE fois, par une décision de clé `ticket:<id du ticket>:mail:<id du mail>` (préfixe de l'exécuteur, store/tableau.ts PREFIXES_EXECUTEUR), écrite dans la
// même transaction que l'effet : `aucune_action` (constat fait) ou exception (rien n'a pu être fait, l'équipe lit le mail). Jamais rejoué ; un mail rattaché pendant la fermeture porte déjà
// son exception à la même clé : l'ouverture ne le rejoue pas. Rien n'est écrit dehors : ni Futurlog, ni Shopify, ni e-mail.
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { CLES_GESTES, CLE_CONSTAT_LU_FUTURLOG, constatLuDeValeur, positionDeValeur } from '../core/gestes-positions.ts';
import { PREPARE_PAR_CONSTAT_LU } from '../core/gestes.ts';
import { STATUTS_CONSTAT } from '../core/futurlog-mail.ts';
import { aucuneActionHorsRouteur, exceptionHorsRouteur } from '../jobs/entree.ts';
import { ecrireDecision, modeDeValeur } from './db.ts';
import type { Db } from './db.ts';
import { AUTEUR_SERVICE, constaterGeste, preparerRenvoiReel } from './gestes.ts';
import { gestes } from './schema-gestes.ts';
import { decisions, mailsFuturlog, parametres, tickets, validationsDossier } from './schema.ts';

// Le constat lu est ouvert : réglage à `oui` et passage planifié en `envoi` (la préparation réelle ne naît jamais en ombre). Valeur illisible : fermé.
export async function constatLuOuvert(db: Pick<Db, 'select'>): Promise<boolean> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [CLE_CONSTAT_LU_FUTURLOG, 'mode_cron']));
  const brute = (c: string): string | null => lignes.find((l) => l.cle === c)?.valeur ?? null;
  try {
    return constatLuDeValeur(brute(CLE_CONSTAT_LU_FUTURLOG)) && modeDeValeur('mode_cron', brute('mode_cron')) === 'envoi';
  } catch {
    return false;
  }
}

function motifDuRefus(code: string): string {
  if (code === 'position_coupee') return 'constat_lu_position_coupee';
  if (code === 'deja_ouvert' || code === 'deja_traite') return 'constat_lu_deja_ouvert';
  if (code === 'sans_lignes' || code === 'lignes_invalides') return 'constat_lu_sans_lignes';
  return 'constat_lu_impossible';
}

export interface BilanConstatsLus { renvois: number; adresses: number; exceptions: number; fermes: number; echecs: number }
type Issue = 'renvoi' | 'adresse' | 'exception' | 'ferme' | 'rien';
const REGLE = 'Série 5, constat lu de Futurlog';
const LIMITE = 50; // mails traités par passage ; les suivants au passage d'après (jamais perdus : pas de décision, ils restent à faire)

export async function appliquerConstatsLus(db: Db, ctx: { passageId: number; versionRouteur: string }): Promise<BilanConstatsLus> {
  const bilan: BilanConstatsLus = { renvois: 0, adresses: 0, exceptions: 0, fermes: 0, echecs: 0 };
  // Mails de constat dont le ticket (le plus récent du dossier pour ce n°, comme store/enquetes.ts rattacherMailFuturlog) n'a pas encore la décision de consommation.
  const candidats = await db.select({ mailId: mailsFuturlog.id, statut: mailsFuturlog.statut, ticketId: tickets.id })
    .from(mailsFuturlog)
    .innerJoin(tickets, and(
      eq(tickets.ticketFuturlog, mailsFuturlog.ticketFuturlog), eq(tickets.dossierId, mailsFuturlog.dossierId),
      sql`${tickets.id} = (select max(x.id) from "tickets" x where x.ticket_futurlog = ${mailsFuturlog.ticketFuturlog} and x.dossier_id = ${mailsFuturlog.dossierId})`,
    ))
    .where(and(
      inArray(mailsFuturlog.statut, [...STATUTS_CONSTAT]),
      sql`not exists (select 1 from "decisions" d where d.message_gmail = 'ticket:' || ${tickets.id} || ':mail:' || ${mailsFuturlog.id})`,
    ))
    .orderBy(asc(mailsFuturlog.id)).limit(LIMITE);
  for (const c of candidats) {
    try {
      const issue = await db.transaction((tx) => appliquerUn(tx as unknown as Db, ctx, c));
      if (issue === 'renvoi') bilan.renvois += 1;
      else if (issue === 'adresse') bilan.adresses += 1;
      else if (issue === 'exception') bilan.exceptions += 1;
      else if (issue === 'ferme') bilan.fermes += 1;
    } catch {
      bilan.echecs += 1; // la transaction est annulée : le mail reste à faire, relu au passage suivant
    }
  }
  return bilan;
}

async function appliquerUn(tx: Db, ctx: { passageId: number; versionRouteur: string }, c: { mailId: number; statut: string; ticketId: number }): Promise<Issue> {
  // Ticket verrouillé : deux passages ne consomment pas le même mail. Décision de consommation relue sous le verrou.
  const [t] = await tx.select({
    id: tickets.id, dossierId: tickets.dossierId, codeAction: tickets.codeAction, statut: tickets.statut, filId: decisions.filId, demandeurHache: decisions.demandeurHache,
    ticketFuturlog: tickets.ticketFuturlog,
  }).from(tickets).innerJoin(decisions, eq(decisions.id, tickets.decisionId)).where(eq(tickets.id, c.ticketId)).for('update', { of: tickets });
  if (t === undefined || t.dossierId === null) return 'rien';
  const cle = `ticket:${t.id}:mail:${c.mailId}`;
  const [dejaFait] = await tx.select({ id: decisions.id }).from(decisions).where(eq(decisions.messageGmail, cle)).limit(1);
  if (dejaFait !== undefined) return 'rien';
  const trace = (sortie: ReturnType<typeof exceptionHorsRouteur>) => ecrireDecision(tx, {
    passageId: ctx.passageId, filId: t.filId, messageGmail: cle, versionRouteur: ctx.versionRouteur, sortie, A: null, B: null, tokens: null, demandeurHache: t.demandeurHache, numerosExtraits: [],
  });
  const exception = async (motif: string): Promise<Issue> => { await trace(exceptionHorsRouteur(motif, REGLE)); return 'exception'; };

  // Réglage coupé depuis le rattachement : le mail n'est pas perdu, il va à l'équipe.
  if (!(await constatLuOuvert(tx))) {
    await trace(exceptionHorsRouteur('mail_futurlog_a_lire', 'Série 5, réponse de Futurlog'));
    return 'ferme';
  }
  const maintenant = new Date();

  if (c.statut === 'erreur_reconnue') {
    if (t.codeAction !== 'F2') return exception('constat_lu_impossible');
    if (t.statut !== 'cree') return exception('constat_lu_ticket_ferme');
    // Le premier mail rattaché du ticket est l'accusé de Futurlog : s'il reprend la description du ticket (le gabarit F2 recopie le message de la cliente), une phrase
    // de la cliente passerait pour une phrase de Futurlog. Seul un mail postérieur au premier peut constater une erreur ; le premier va à l'équipe (revue de la vague 3,
    // disposition réelle de Zendesk non relevée : suite V3-ACCUSE-ZENDESK-A-RELEVER).
    const [premier] = await tx.select({ id: mailsFuturlog.id }).from(mailsFuturlog)
      .where(and(eq(mailsFuturlog.ticketFuturlog, t.ticketFuturlog ?? ''), eq(mailsFuturlog.dossierId, t.dossierId)))
      .orderBy(asc(mailsFuturlog.recuLe), asc(mailsFuturlog.id)).limit(1);
    if (premier === undefined || premier.id === c.mailId) return exception('constat_lu_impossible');
    const [v] = await tx.select({ variables: validationsDossier.variables }).from(validationsDossier)
      .where(and(eq(validationsDossier.dossierId, t.dossierId), eq(validationsDossier.codeAction, 'F2'), eq(validationsDossier.statut, 'validee')))
      .orderBy(sql`${validationsDossier.id} desc`).limit(1);
    if (v === undefined) return exception('constat_lu_sans_lignes');
    const r = await preparerRenvoiReel(tx, {
      dossierId: t.dossierId, auteur: PREPARE_PAR_CONSTAT_LU, constat: 'futurlog_reconnait_erreur', lignes: [{ sku: v.variables.sku ?? '', quantite: Number(v.variables.quantite) }],
    }, maintenant);
    if (!r.ok) return exception(motifDuRefus(r.code));
    await trace(aucuneActionHorsRouteur('constat_lu_renvoi_prepare', REGLE));
    return 'renvoi';
  }

  if (c.statut === 'adresse_modifiee') {
    if (t.codeAction !== 'F7') return exception('constat_lu_impossible');
    const [g] = await tx.select({ id: gestes.id, etat: gestes.etat, constat: gestes.constat }).from(gestes)
      .where(and(eq(gestes.ticketId, t.id), eq(gestes.type, 'adresse'), eq(gestes.simule, false))).orderBy(sql`${gestes.id} desc`).limit(1);
    if (g === undefined) return exception('constat_lu_sans_geste');
    if (g.constat !== null) return exception('constat_lu_deja_constate');
    if (g.etat !== 'attente_futurlog') return exception('constat_lu_sans_geste');
    const [p] = await tx.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLES_GESTES.adresse));
    let position: string;
    try {
      position = positionDeValeur(CLES_GESTES.adresse, p?.valeur ?? null);
    } catch {
      return exception('constat_lu_impossible');
    }
    if (position === 'coupe') return exception('constat_lu_position_coupee');
    const r = await constaterGeste(tx, g.id, AUTEUR_SERVICE, 'futurlog_fait', maintenant);
    if (!r.ok) return exception(r.code === 'deja' ? 'constat_lu_deja_constate' : 'constat_lu_sans_geste');
    await trace(aucuneActionHorsRouteur('constat_lu_adresse_constatee', REGLE));
    return 'adresse';
  }
  return 'rien';
}
