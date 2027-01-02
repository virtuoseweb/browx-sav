// Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30, migration 0076) sur Postgres jetable (SAV_TEST_DATABASE_URL, locale ;
// ignoré sans elle). Faits relus en base (réponse par e-mail ou portail, portail lisible, fil repris, réclamation réglée), réservation sous verrou et
// unicité (ticket, piste, rang), issue et exception dans la même transaction, réconciliation, vue du dossier ; puis l'exécuteur réel
// (jobs/actions.ts relancerFuturlog) sur le vrai dépôt (depotRelancesReel, depotReel) avec un client Futurlog injecté. Données fictives.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { CONVERSATION_INITIALE, apresEnvoi } from '../core/conversation.ts';
import type { EtatConversation } from '../core/conversation.ts';
import { creerEcriture, depotRelancesReel, depotReel } from '../jobs/actions.ts';
import type { OutilsEcriture, SuiviRelu } from '../jobs/actions.ts';
import { poserConversation } from './conversations.ts';
import { ouvrir } from './db.ts';
import {
  faitsRelanceDuTicket, issueRelance, lireReglagesRelance, relancesAReconcilier, relancesDesTickets, reserverRelance, ticketsARelancer,
} from './relances-futurlog.ts';
import type { DemandeReservation } from './relances-futurlog.ts';

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);
const FIL = 'b7b7b7b7b7b7b7b7';
const etatDe = (r: ReturnType<typeof apresEnvoi>): EtatConversation => { if ('refus' in r) throw new Error(r.refus); return r.etat; };
// Lundi 30 novembre 2026, 11 h à Paris ; jourA(n) : n jours plus tard (samedis : 5, 12).
const CREE = new Date('2026-11-30T10:00:00Z');
const jourA = (j: number, minutes = 0): Date => new Date(CREE.getTime() + j * 86_400_000 + minutes * 60_000);
const R = { active: true, delaiJours: 4, max: 10 };

describe('relances Futurlog sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: ReturnType<typeof ouvrir>;
  let passage = 0;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate relances_futurlog, tickets_portail, conversations, etapes_conversation, envois, tickets, mails_futurlog, validations_dossier, decisions, dossiers_fils, dossiers, fils, passages, parametres restart identity cascade`;
    passage = await nouveauPassage();
    commandes = 0;
  });
  const nouveauPassage = async (): Promise<number> => (await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`)[0]!.id as number;

  let commandes = 0;
  async function ticket(o: { code?: string; statut?: string; n?: string | null; etatFil?: string } = {}): Promise<{ id: number; dossier: number }> {
    const commande = `#293${String(++commandes).padStart(2, '0')}`;
    await base.sql`insert into fils (id, etat) values (${FIL}, ${o.etatFil ?? 'AUTO'}) on conflict (id) do update set etat = excluded.etat`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values (${commande}, 'AUTO', ${CREE.toISOString()}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${FIL})`;
    await poserConversation(base.db, d!.id as number, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', CREE)), null);
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache)
      values (${passage}, ${FIL}, ${`m${d!.id}`}, 'v', 'flux_1_C', 'flux_1_C', '["F1"]'::jsonb, 'colis_immobile', 'x', false, ${d!.id}, 'empreinte') returning id`;
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog, cree_le)
      values (${passage}, ${x!.id}, ${commande}, ${o.code ?? 'F1'}, ${o.statut ?? 'cree'}, ${d!.id}, ${o.n === undefined ? '400001' : o.n}, ${CREE.toISOString()}::timestamptz) returning id`;
    return { id: t!.id as number, dossier: d!.id as number };
  }
  // Ligne du portail relevée à `releve` ; `aJour` : détail relu à la même date que la liste.
  async function portail(n: string, releve: Date, o: { aJour?: boolean; auteur?: string | null; dernier?: Date | null } = {}): Promise<void> {
    const maj = jourA(0).toISOString();
    const dernier = o.dernier === undefined || o.dernier === null ? null : o.dernier.toISOString();
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, cree_le, maj_le, detail_maj_le, messages, dernier_message_le, dernier_auteur, dernier_message_empreinte, releve_le)
      values (${n}, 'en_cours', 'en_cours', ${CREE.toISOString()}::timestamptz, ${maj}::timestamptz, ${o.aJour === false ? null : maj}::timestamptz, 1,
        ${dernier}::timestamptz, ${dernier === null ? null : (o.auteur ?? null)}, ${dernier === null ? null : 'a'.repeat(64)}, ${releve.toISOString()}::timestamptz)
      on conflict (ticket_futurlog) do update set releve_le = excluded.releve_le, detail_maj_le = excluded.detail_maj_le, dernier_auteur = excluded.dernier_auteur,
        dernier_message_le = excluded.dernier_message_le, dernier_message_empreinte = excluded.dernier_message_empreinte`;
  }
  const demande = (maintenant: Date, o: Partial<DemandeReservation> = {}): DemandeReservation => ({
    mailsLus: true, depuis: maintenant, maintenant, piste: 'reelle', reglages: R, passageId: passage, codeModele: 'F8', modeleEmpreinte: 'e', ...o,
  });

  it('réglages : défauts (ouvert, 5 jours, 10), valeur illisible coupe ; candidats : F1 à F3 `cree` avec n° seulement', async () => {
    assert.deepEqual(await lireReglagesRelance(base.db), { ...R, delaiJours: 5 });
    await base.sql`insert into parametres (cle, valeur) values ('delai_relance_futurlog_jours', 'quatre')`;
    assert.equal((await lireReglagesRelance(base.db)).active, false);
    const bon = await ticket();
    await ticket({ code: 'F6' });
    await ticket({ statut: 'ambigu' });
    await ticket({ n: null, statut: 'prevu' });
    const f3 = await ticket({ code: 'F3' });
    assert.deepEqual(await ticketsARelancer(base.db), [bon.id, f3.id]);
  });

  it('faits : portail lisible seulement relevé à ce passage et à jour ; réponse par e-mail hors accusé ou par le portail ; fil repris ; réclamation réglée', async () => {
    const t = await ticket();
    const c = { mailsLus: true, depuis: jourA(4), maintenant: jourA(4) };
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.sourceLisible, false, 'aucune ligne du portail');
    await portail('400001', jourA(3));
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.sourceLisible, false, 'relevée à un passage d’avant');
    await portail('400001', jourA(4, 1), { aJour: false });
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.sourceLisible, false, 'détail en retard');
    await portail('400001', jourA(4, 1));
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.sourceLisible, true);
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, { ...c, mailsLus: false }))!.sourceLisible, false, 'Gmail lu en partie');
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.reponseLe, null);
    await base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('400001', ${t.dossier}, 'recue', ${jourA(1).toISOString()}::timestamptz, 'mf1')`;
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.reponseLe, null, 'accusé de réception : pas une réponse');
    await base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('400001', ${t.dossier}, 'mise_a_jour', ${jourA(2).toISOString()}::timestamptz, 'mf2')`;
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.reponseLe?.toISOString(), jourA(2).toISOString());
    await portail('400001', jourA(4, 1), { auteur: 'futurlog', dernier: jourA(3) });
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.reponseLe?.toISOString(), jourA(3).toISOString(), 'portail plus récent');
    await portail('400001', jourA(4, 1), { auteur: 'marchand', dernier: jourA(3, 30) });
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.reponseLe?.toISOString(), jourA(2).toISOString(), 'message du marchand : pas une réponse');
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.gele, false);
    await base.sql`update fils set etat = 'HUMAIN' where id = ${FIL}`;
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.gele, true, 'fil repris');
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.reglee, false);
    await base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('400001', ${t.dossier}, 'resolue', ${jourA(3, 5).toISOString()}::timestamptz, 'mf3')`;
    assert.equal((await faitsRelanceDuTicket(base.db, t.id, c))!.reglee, true, '« résolue » reçue');
  });

  it('réservation sous verrou : rang 1 `prevu` ; même rang refusé par la contrainte ; piste simulée à part ; deux réservations simultanées : une seule', async () => {
    const t = await ticket();
    await portail('400001', jourA(4));
    assert.equal((await reserverRelance(base.db, t.id, demande(jourA(3)))).issue, 'refus', 'trop tôt');
    const r = await reserverRelance(base.db, t.id, demande(jourA(4)));
    assert.equal(r.issue, 'reservee');
    assert.equal(r.issue === 'reservee' && r.rang, 1);
    await assert.rejects(base.sql`insert into relances_futurlog (ticket_id, rang, simulee, passage_id, code_modele, statut) values (${t.id}, 1, false, ${passage}, 'F8', 'envoyee')`,
      (e: { code?: string; constraint_name?: string }) => e.code === '23505' && e.constraint_name === 'relances_futurlog_rang');
    await base.sql`insert into relances_futurlog (ticket_id, rang, simulee, passage_id, code_modele, statut) values (${t.id}, 1, true, ${passage}, 'F8', 'simulee')`;
    const u = await ticket({ n: '400002' });
    await portail('400002', jourA(4));
    const deux = await Promise.all([reserverRelance(base.db, u.id, demande(jourA(4))), reserverRelance(base.db, u.id, demande(jourA(4)))]);
    assert.deepEqual(deux.map((x) => x.issue).sort(), ['refus', 'reservee'], 'la seconde relit la première sous le verrou');
    assert.equal((await base.sql`select count(*)::int as n from relances_futurlog where ticket_id = ${u.id}`)[0]!.n, 1);
  });

  it('issue ambiguë avec son exception dans la même transaction ; jamais rejouée ; `prevu` d’un autre passage à réconcilier', async () => {
    const t = await ticket();
    await portail('400001', jourA(4));
    const r = await reserverRelance(base.db, t.id, demande(jourA(4)));
    assert.equal(r.issue, 'reservee');
    assert.deepEqual((await relancesAReconcilier(base.db, passage)).length, 0, 'pas le passage qui l’a posée');
    const autre = await nouveauPassage();
    assert.deepEqual((await relancesAReconcilier(base.db, autre)).map((l) => [l.ticketId, l.rang, l.filId]), [[t.id, 1, FIL]]);
    const depot = depotRelancesReel(base.db, autre, 'v-test');
    await depot.issue(r.issue === 'reservee' ? r.id : 0, { statut: 'ambigu', detail: 'ambigu:intention_sans_resultat', logId: null, le: jourA(4) },
      { cle: `ticket:${t.id}:relance:1`, filId: FIL, motif: 'relance_futurlog_ambigue', regle: 'R', urgente: true, demandeurHache: 'empreinte' });
    const [l] = await base.sql`select statut, detail from relances_futurlog`;
    assert.deepEqual([l!.statut, l!.detail], ['ambigu', 'ambigu:intention_sans_resultat']);
    const [d] = await base.sql`select route, motif, urgente from decisions where message_gmail = ${`ticket:${t.id}:relance:1`}`;
    assert.deepEqual([d!.route, d!.motif, d!.urgente], ['exception', 'relance_futurlog_ambigue', true]);
    await portail('400001', jourA(30));
    const re = await reserverRelance(base.db, t.id, demande(jourA(30)));
    assert.equal(re.issue === 'refus' && re.verdict?.relancer === false && re.verdict.motif, 'relance_ambigue');
    // Une issue ne réécrit qu'une ligne `prevu`.
    await issueRelance(base.db, r.issue === 'reservee' ? r.id : 0, { statut: 'envoyee', detail: null, logId: '1', le: jourA(5) });
    assert.equal((await base.sql`select statut from relances_futurlog`)[0]!.statut, 'ambigu');
    // Exception écrite une seule fois par clé.
    const e = { cle: `ticket:${t.id}:relance_plafond:10`, filId: FIL, motif: 'relance_futurlog_sans_reponse', regle: 'R', urgente: false, demandeurHache: 'empreinte' };
    assert.equal(await depot.exceptionUnique(e), true);
    assert.equal(await depotRelancesReel(base.db, await nouveauPassage(), 'v-autre').exceptionUnique(e), false);
  });

  it('vue du dossier : relancée N fois, dernière et prochaine date ; arrêtée : plus de prochaine', async () => {
    const t = await ticket();
    await base.sql`insert into relances_futurlog (ticket_id, rang, simulee, passage_id, code_modele, statut, cree_le) values
      (${t.id}, 1, false, ${passage}, 'F8', 'envoyee', ${jourA(4).toISOString()}::timestamptz), (${t.id}, 2, false, ${passage}, 'F8', 'envoyee', ${jourA(8).toISOString()}::timestamptz)`;
    const v = (await relancesDesTickets(base.db, [t.id], jourA(9))).get(t.id)!;
    assert.deepEqual([v.reelles, v.simulees, v.derniereLe?.toISOString(), v.prochaineLe?.toISOString(), v.arret], [2, 0, jourA(8).toISOString(), jourA(13).toISOString(), 'trop_tot'],
      'mardi 8 + 4 = samedi 12 : premier passage le dimanche 13 à 11 h (PASSAGE-DIMANCHE-MATIN-1219)');
    await base.sql`insert into parametres (cle, valeur) values ('relance_futurlog_max', '2')`;
    const w = (await relancesDesTickets(base.db, [t.id], jourA(13))).get(t.id)!;
    assert.deepEqual([w.prochaineLe, w.arret], [null, 'plafond']);
  });

  it('exécuteur réel : ombre = ligne simulée sans appel ; envoi ouvert = un appel F8 puis `envoyee` ; passage suivant dans l’heure : rien ; portail illisible : rien', async () => {
    const t = await ticket();
    const appels: { ticket: string; message: string }[] = [];
    const suivi: SuiviRelu = { etats: [30, 30], colise: false, colis: [{ numeroSuivi: 'SUIVI2930', url: null, dateExpedition: '2026-11-20' }] };
    const outils = (maintenant: Date): OutilsEcriture => ({
      horloge: () => maintenant, suivi: async () => suivi,
      repondreTicket: async (ticketN: string, message: string) => { appels.push({ ticket: ticketN, message }); return { logId: 31 }; },
    }) as unknown as OutilsEcriture;
    const passer = async (maintenant: Date, mode: 'ombre' | 'envoi') => {
      const p = await nouveauPassage();
      const e = creerEcriture({ depot: depotReel(base.db, p, 'v-test'), outils: outils(maintenant), boite: 'sav@boite.test', plafond: 50, passageMode: mode, journal: () => {}, relances: depotRelancesReel(base.db, p, 'v-test') });
      await e.relancerFuturlog!({ mailsLus: true, depuis: maintenant });
      return e.comptes;
    };
    // Délai par défaut : 5 jours, le samedi 5 exclu, donc le lundi 7. Réglages par défaut (envoi_actif absent = coupé) : même un passage en envoi ne fait qu'une simulation.
    await portail('400001', jourA(7));
    assert.equal((await passer(jourA(7), 'envoi')).relances_futurlog_simulees, 1);
    assert.equal(appels.length, 0, 'configuration de production : aucun appel');
    assert.deepEqual([...await base.sql`select rang, simulee, statut, code_modele from relances_futurlog`].map((r) => ({ ...r })), [{ rang: 1, simulee: true, statut: 'simulee', code_modele: 'F8' }]);
    await base.sql`insert into parametres (cle, valeur) values ('envoi_actif', 'oui'), ('mode_flux_1', 'envoi')`;
    await portail('400001', jourA(7, 5));
    assert.equal((await passer(jourA(7, 5), 'ombre')).relances_futurlog_simulees, undefined, 'passage en ombre : piste simulée déjà faite à ce rang, trop tôt');
    assert.equal(appels.length, 0);
    assert.equal((await passer(jourA(7, 10), 'envoi')).relances_futurlog_source_illisible, 1, 'portail relevé avant ce passage');
    await portail('400001', jourA(7, 20));
    assert.equal((await passer(jourA(7, 20), 'envoi')).relances_futurlog_envoyees, 1);
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.ticket, '400001');
    assert.match(appels[0]!.message, /^Relance – Réclamation commande #29301 – Ticket 400001\n[\s\S]*n° de suivi : SUIVI2930/);
    const [l] = await base.sql`select statut, log_id, simulee from relances_futurlog where simulee = false`;
    assert.deepEqual([l!.statut, l!.log_id, l!.simulee], ['envoyee', '31', false]);
    await portail('400001', jourA(7, 50));
    assert.equal((await passer(jourA(7, 50), 'envoi')).relances_futurlog_trop_tot, 1, 'deux passages dans la même heure : une seule relance');
    assert.equal(appels.length, 1);
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
    await portail('400001', jourA(9));
    assert.equal((await passer(jourA(9), 'envoi')).relances_futurlog_arret, 1);
    assert.equal(appels.length, 1);
    assert.equal(t.id > 0, true);
  });
});
