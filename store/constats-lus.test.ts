// Lot V3a (h12/auto-validations.md D-V3a) sur Postgres jetable (SAV_TEST_DATABASE_URL, migrations appliquées ; ignoré sans elle) : constats lus dans les e-mails de
// Futurlog. Le rattachement (store/enquetes.ts) et l'application (store/constats-lus.ts) passent par les vrais magasins ; seul l'état de départ (dossier, ticket,
// fiche de validation, réglages) est posé en SQL. Données synthétiques seulement. Les parcours complets (vrai passage, faux connecteurs) : jobs/parcours/validations.test.ts.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir } = await import('./db.ts');
const { lireReglagesFuturlog, rattacherMailFuturlog } = await import('./enquetes.ts');
const { appliquerConstatsLus, constatLuOuvert } = await import('./constats-lus.ts');
const { constaterGeste, preparerRenvoiReel } = await import('./gestes.ts');
const { PREPARE_PAR_CONSTAT_LU, reponseDuRenvoi } = await import('../core/gestes.ts');
const { MOTIFS_CONSTAT_LU } = await import('../core/futurlog-mail.ts');
const { reglerReclamation, suivreReclamationsLivrees } = await import('./suivi-reclamation.ts');
const { requeteTicketsDes } = await import('./vue-client.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const FIL = 'f2f2f2f2f2f2f2f2';
const HACHE = 'h'.repeat(64);
const T0 = new Date('2026-11-13T09:30:00Z').getTime();

describe('lot V3a : constats lus de Futurlog (Postgres jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, mails_futurlog, gestes, validations_dossier, observations_colis restart identity cascade`;
  });

  const regler = (cle: string, valeur: string) => base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = excluded.valeur`;
  const ouvrirLeConstat = async () => { await regler('constat_lu_futurlog', 'oui'); await regler('mode_cron', 'envoi'); };
  // Dossier du ticket (F2 par défaut, F7 sinon), avec la décision du routeur que lit le renvoi (n° retenu et demandeur) et, pour F2, la fiche de validation.
  async function decor(code: 'F1' | 'F2' | 'F7' = 'F2', o: { validation?: boolean; accuse?: boolean } = {}) {
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [d] = await base.sql`insert into dossiers (flux, commande) values ('flux_1', '#14967') returning id`;
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL}, 'NOUVEAU', 'm0')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${FIL})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, numero_retenu)
      values (${p!.id}, ${FIL}, 'm0', 'v', 'exception', 'exception', '[]'::jsonb, 'erreur_produit', 'x', false, ${d!.id}, ${HACHE}, '#14967') returning id`;
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, ticket_futurlog, statut, dossier_id, cree_le)
      values (${p!.id}, ${x!.id}, '#14967', ${code}, '106613', 'cree', ${d!.id}, ${new Date(T0 - 2 * 3600_000).toISOString()}::timestamptz) returning id`;
    if (code === 'F2' && o.validation !== false) {
      await base.sql`insert into validations_dossier (dossier_id, fil_id, code_action, commande, auteur, message_vu, message_cite, variables, pieces)
        values (${d!.id}, ${FIL}, 'F2', '#14967', 'cindy@example.test', 'm0', 'm0',
          ${JSON.stringify({ sku: 'SKU-FICTIF-1', quantite: '2', produit_et_quantite_commandes: 'x', produit_et_quantite_recus: 'y' })}::jsonb,
          ${JSON.stringify([{ message: 'm0', partie: '1', rang: 1, fichier: 'piece-1.jpg', format: 'jpeg', taille: 1000 }])}::jsonb)`;
    }
    // Premier mail rattaché du ticket : l'accusé de Futurlog (statut « recue »), avant tout constat ; `accuse: false` le retire (le constat devient le premier mail).
    if (o.accuse !== false) {
      await base.sql`insert into mails_futurlog (ticket_futurlog, message_gmail, dossier_id, statut, recu_le) values ('106613', 'accuse0', ${d!.id}, 'recue', ${new Date(T0 - 3600_000).toISOString()}::timestamptz)`;
    }
    return { dossierId: d!.id as number, ticketId: t!.id as number, passageId: p!.id as number, decisionId: x!.id as number };
  }
  const ctx = async () => ({ passageId: (await base.sql`select max(id)::int as id from passages`)[0]!.id as number, versionRouteur: 'v-v3a' });
  const mail = (id: string, statut: 'erreur_reconnue' | 'adresse_modifiee' | 'recue' | 'autre', section: 'commentaire' | 'corps' = 'commentaire') =>
    ({ ticket: '106613', statut, section, messageGmail: id, recuLe: T0 });
  const aLire = async () => [...await base.sql`select message_gmail, motif, route from decisions where motif = 'mail_futurlog_a_lire' order by id`];
  const decisionsLues = async () => {
    const l = [...await base.sql`select message_gmail, motif, route from decisions where message_gmail like 'ticket:%' order by id`];
    for (const x of l) assert.ok((MOTIFS_CONSTAT_LU as readonly string[]).includes(x.motif as string) || x.motif === 'mail_futurlog_a_lire', `motif sans libellé : ${x.motif}`);
    return l;
  };
  const motifs = async () => (await decisionsLues()).map((l) => l.motif);
  const nombres = (n: Partial<Record<string, number>> = {}) => ({ renvois: 0, adresses: 0, exceptions: 0, fermes: 0, echecs: 0, ...n });

  it('les phrases des deux constats sont lues avec celles de « reçue » et « résolue » (vides par défaut)', async () => {
    assert.deepEqual((await lireReglagesFuturlog(base.db)).formules, { recue: [], resolue: [], erreur_reconnue: [], adresse_modifiee: [] });
    await regler('formules_futurlog_erreur_reconnue', 'Nous reconnaissons une erreur de préparation');
    await regler('formules_futurlog_adresse_modifiee', 'Adresse modifiée comme demandé');
    const r = await lireReglagesFuturlog(base.db);
    assert.deepEqual([r.formules.erreur_reconnue, r.formules.adresse_modifiee, r.formules.recue], [['Nous reconnaissons une erreur de préparation'], ['Adresse modifiée comme demandé'], []]);
  });

  describe('rattachement : ouvert, rien à lire ; fermé ou en ombre, exception et compte « aurait »', () => {
    it('réglage absent (fermé) : exception mail_futurlog_a_lire, compte constat_lu_aurait_erreur_reconnue, le statut est gardé', async () => {
      await decor();
      const comptes: string[] = [];
      assert.equal(await rattacherMailFuturlog(base.db, mail('c1', 'erreur_reconnue'), { ...(await ctx()), compter: (n) => comptes.push(n) }), 'rattache_equipe');
      assert.equal((await aLire()).length, 1);
      assert.deepEqual(comptes, ['constat_lu_aurait_erreur_reconnue']);
      assert.equal((await base.sql`select statut from mails_futurlog where message_gmail = 'c1'`)[0]!.statut, 'erreur_reconnue');
    });
    it('ouvert (constat_lu_futurlog = oui et mode_cron = envoi) : aucune exception, issue rattache_constat, aucun compte « aurait »', async () => {
      await decor();
      await ouvrirLeConstat();
      const comptes: string[] = [];
      assert.equal(await rattacherMailFuturlog(base.db, mail('c2', 'erreur_reconnue'), { ...(await ctx()), compter: (n) => comptes.push(n) }), 'rattache_constat');
      assert.deepEqual(await aLire(), []);
      assert.deepEqual(comptes, []);
      assert.equal((await base.sql`select statut from mails_futurlog where message_gmail = 'c2'`)[0]!.statut, 'erreur_reconnue');
    });
    it('réglage ouvert mais passage en ombre (mode_cron = ombre) : fermé, exception et compte « aurait »', async () => {
      await decor();
      await regler('constat_lu_futurlog', 'oui');
      await regler('mode_cron', 'ombre');
      const comptes: string[] = [];
      assert.equal(await rattacherMailFuturlog(base.db, mail('c3', 'erreur_reconnue'), { ...(await ctx()), compter: (n) => comptes.push(n) }), 'rattache_equipe');
      assert.equal((await aLire()).length, 1);
      assert.deepEqual(comptes, ['constat_lu_aurait_erreur_reconnue']);
    });
    it('valeur illisible : fermé (jamais une ouverture sur une valeur douteuse)', async () => {
      await decor();
      await regler('constat_lu_futurlog', 'peut-etre');
      await regler('mode_cron', 'envoi');
      assert.equal(await constatLuOuvert(base.db), false);
      assert.equal(await rattacherMailFuturlog(base.db, mail('c4', 'erreur_reconnue'), await ctx()), 'rattache_equipe');
    });
    it('« adresse modifiée » lu sur un ticket F2 reste « autre » (la formule ne vaut que sur son ticket) : exception, aucun compte « aurait »', async () => {
      await decor();
      await ouvrirLeConstat();
      const comptes: string[] = [];
      assert.equal(await rattacherMailFuturlog(base.db, mail('c5', 'adresse_modifiee'), { ...(await ctx()), compter: (n) => comptes.push(n) }), 'rattache_equipe');
      assert.equal((await base.sql`select statut from mails_futurlog where message_gmail = 'c5'`)[0]!.statut, 'autre');
      assert.deepEqual(comptes, []);
    });
  });

  // Corrections de la vague 6 (revue adverse de L1) : un constat lu ne vaut que sur F2 (erreur reconnue) ou F7 (adresse modifiée). Sur un F1, par le vrai
  // rattachement et la vraie application, chaque mail donne une exception à lire, jamais une décision `aucune_action` : la levée par colis livré (qui ne lit que des
  // F1) n'a donc aucun mail « consommé » à écarter, et le mail reste à lire pour elle.
  it('vague 6 : ticket F1, constat ouvert, mails « erreur reconnue » et « adresse modifiée » : exceptions à lire, aucune décision aucune_action ; colis livré : rien levé', async () => {
    const { dossierId, ticketId } = await decor('F1');
    await ouvrirLeConstat();
    await regler('suivi_reclamation_livre', 'lever');
    await rattacherMailFuturlog(base.db, { ...mail('f1a', 'erreur_reconnue'), recuLe: T0 + 60_000 }, await ctx());
    await rattacherMailFuturlog(base.db, { ...mail('f1b', 'adresse_modifiee'), recuLe: T0 + 120_000 }, await ctx());
    await appliquerConstatsLus(base.db, await ctx());
    const lues = await decisionsLues();
    assert.ok(lues.length >= 2, JSON.stringify(lues));
    assert.deepEqual([...new Set(lues.map((l) => l.route))], ['exception'], JSON.stringify(lues));
    assert.equal((await base.sql`select count(*)::int as n from decisions where route = 'aucune_action'`)[0]!.n, 0);
    assert.deepEqual((await requeteTicketsDes(base.db, [dossierId])).map((t) => [t.id, t.mailsALire, t.mailsTraites]), [[ticketId, 2, 0]]);
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, au_plus_tot)
      select passage_id, decision_id, ${FIL}, 'mT2', 'T2', 'T2', '<T2.f1@exemple.test>', 'envoye', dossier_id, now() from tickets where id = ${ticketId}`;
    const vu = new Date(T0 + 3 * 86_400_000).toISOString();
    await base.sql`insert into observations_colis (commande, etat, colise, premiere_vue, derniere_vue, etat_depuis) values ('#14967', 90, true, ${vu}::timestamptz, ${vu}::timestamptz, ${vu}::timestamptz)`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, await ctx()), { leves: 0, exceptions: 0 }, 'réponses de Futurlog à lire : rien');
  });

  describe('application : renvoi (ticket F2)', () => {
    it('ouvert : renvoi préparé par le service du constat (T47, pas T64), lignes de la fiche de validation, mail consommé par une décision aucune_action ; relu : rien de plus', async () => {
      const { dossierId, ticketId } = await decor();
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('r1', 'erreur_reconnue'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ renvois: 1 }));
      const [g] = await base.sql`select type, etat, position, prepare_par, lignes, commande from gestes where dossier_id = ${dossierId}`;
      assert.deepEqual([g!.type, g!.etat, g!.position, g!.prepare_par, g!.commande], ['renvoi', 'a_confirmer', 'confirme', PREPARE_PAR_CONSTAT_LU, '#14967']);
      assert.deepEqual(g!.lignes, [{ sku: 'SKU-FICTIF-1', quantite: 2 }]);
      assert.equal(reponseDuRenvoi({ preparePar: g!.prepare_par as string }), 'T47');
      const [m] = await base.sql`select id from mails_futurlog where message_gmail = 'r1'`;
      assert.deepEqual(await decisionsLues(), [{ message_gmail: `ticket:${ticketId}:mail:${m!.id}`, motif: 'constat_lu_renvoi_prepare', route: 'aucune_action' }]);
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres());
      assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 1);
      // Vague 6 (revue adverse de L1) : la fiche ne dit pas « pas encore répondu » : le mail est compté traité par le service, plus à lire.
      assert.deepEqual((await requeteTicketsDes(base.db, [dossierId])).map((t) => [t.id, t.statut, t.mailsALire, t.mailsTraites]), [[ticketId, 'cree', 0, 1]]);
    });
    it('erreur_reconnue lue sur le PREMIER mail du ticket (l\'accusé qui peut reprendre le texte de la cliente) : exception constat_lu_impossible, aucun renvoi ; sur un mail postérieur : renvoi', async () => {
      const { dossierId, ticketId } = await decor('F2', { accuse: false });
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('p1', 'erreur_reconnue'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.deepEqual(await motifs(), ['constat_lu_impossible']);
      assert.equal((await base.sql`select count(*)::int as n from gestes where dossier_id = ${dossierId}`)[0]!.n, 0, 'aucun renvoi préparé');
      // Un second mail du ticket, postérieur au premier, porte la même phrase : le constat se lit.
      await rattacherMailFuturlog(base.db, { ...mail('p2', 'erreur_reconnue'), recuLe: T0 + 60_000 }, await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ renvois: 1 }));
      const [m] = await base.sql`select id from mails_futurlog where message_gmail = 'p2'`;
      assert.deepEqual((await decisionsLues()).map((l) => [l.message_gmail, l.motif]).at(-1), [`ticket:${ticketId}:mail:${m!.id}`, 'constat_lu_renvoi_prepare']);
    });
    it('position du renvoi à « automatique » : la fiche naît confirmée sans clic (le passage la poursuit)', async () => {
      const { dossierId } = await decor();
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'auto');
      await rattacherMailFuturlog(base.db, mail('r2', 'erreur_reconnue'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ renvois: 1 }));
      const [g] = await base.sql`select etat, position, confirme_par from gestes where dossier_id = ${dossierId}`;
      assert.deepEqual([g!.etat, g!.position], ['confirme', 'auto']);
    });
    it('l\'équipe qui clique après le constat lu reçoit « déjà ouvert » (un seul renvoi par commande)', async () => {
      const { dossierId } = await decor();
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('r3', 'erreur_reconnue'), await ctx());
      await appliquerConstatsLus(base.db, await ctx());
      const clic = await preparerRenvoiReel(base.db, { dossierId, auteur: 'cindy@example.test', constat: 'futurlog_reconnait_erreur', lignes: [{ sku: 'SKU-FICTIF-1', quantite: 2 }] }, new Date(T0));
      assert.equal(clic.ok, false);
      assert.equal(!clic.ok && clic.code, 'deja_ouvert');
    });
    it('un second mail de constat sur le même dossier : exception « déjà ouvert », jamais un second renvoi', async () => {
      await decor();
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('r4a', 'erreur_reconnue'), await ctx());
      await rattacherMailFuturlog(base.db, mail('r4b', 'erreur_reconnue'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ renvois: 1, exceptions: 1 }));
      assert.deepEqual((await motifs()).sort(), ['constat_lu_deja_ouvert', 'constat_lu_renvoi_prepare']);
      assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 1);
    });
    it('renvoi coupé : exception constat_lu_position_coupee, aucune fiche', async () => {
      await decor();
      await ouvrirLeConstat();
      await rattacherMailFuturlog(base.db, mail('r5', 'erreur_reconnue'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.deepEqual(await motifs(), ['constat_lu_position_coupee']);
      assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
    });
    it('« Réclamation réglée » règle aussi l\'exception d\'un constat que le service n\'a pas pu faire (chaque motif d\'exception du lot)', async () => {
      const { dossierId, ticketId } = await decor();
      await ouvrirLeConstat();
      await rattacherMailFuturlog(base.db, mail('r6', 'erreur_reconnue'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.deepEqual(await motifs(), ['constat_lu_position_coupee']);
      const ouvertes = () => base.sql`select count(*)::int as n from decisions d where d.message_gmail like 'ticket:%' and d.route_aujourdhui = 'exception'
        and not exists (select 1 from exceptions_traitees x where x.decision_id = d.id and x.traitee_le >= d.decide_le)`.then((l) => l[0]!.n as number);
      assert.equal(await ouvertes(), 1);
      assert.equal(await reglerReclamation(base.db, { auteur: 'myriam@example.test', dossierId, ticketId, verifie: true }), 'leve');
      assert.equal(await ouvertes(), 0);
    });
    it('sans fiche de validation F2 : exception constat_lu_sans_lignes, aucune fiche', async () => {
      await decor('F2', { validation: false });
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('r6', 'erreur_reconnue'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.deepEqual(await motifs(), ['constat_lu_sans_lignes']);
    });
    it('réclamation déjà levée (ticket F2 plus ouvert) : exception constat_lu_ticket_ferme, aucune fiche', async () => {
      const { ticketId } = await decor();
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('r7', 'erreur_reconnue'), await ctx());
      await base.sql`update tickets set statut = 'leve' where id = ${ticketId}`;
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.deepEqual(await motifs(), ['constat_lu_ticket_ferme']);
      assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
    });
    it('fermé à l\'application (le réglage a été coupé après le rattachement) : exception mail_futurlog_a_lire, compte « fermé », aucune fiche : le mail n\'est jamais perdu', async () => {
      await decor();
      await ouvrirLeConstat();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('r8', 'erreur_reconnue'), await ctx());
      await regler('constat_lu_futurlog', 'non');
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ fermes: 1 }));
      assert.equal((await aLire()).length, 1);
      assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres(), 'relu : le mail est consommé');
    });
    it('ouverture tardive : un mail rattaché pendant la fermeture reste à lire, l\'ouverture ne le rejoue pas', async () => {
      await decor();
      await regler('geste_renvoi', 'confirme');
      await rattacherMailFuturlog(base.db, mail('r9', 'erreur_reconnue'), await ctx());
      await ouvrirLeConstat();
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres());
      assert.equal((await aLire()).length, 1);
      assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
    });
  });

  describe('application : changement d\'adresse (ticket F7)', () => {
    // Fiche d'adresse en attente de Futurlog (état où l'équipe pose son constat), liée au ticket F7.
    async function ficheAdresse(d: { dossierId: number; ticketId: number; decisionId: number }) {
      const [g] = await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, etape, position, confirme_par, confirme_le, ticket_id, empreinte_adresse)
        values (${d.dossierId}, ${d.decisionId}, ${FIL}, 'm0', '#14967', 'adresse', 'ticket_f7', false, 'attente_futurlog', 'attente_constat_f7', 'confirme', 'cindy@example.test', now(), ${d.ticketId}, ${'a'.repeat(64)}) returning id`;
      return g!.id as number;
    }
    it('ouvert : le service constate « Futurlog a fait » à la place d\'une personne (constat_par = service), mail consommé', async () => {
      const d = await decor('F7');
      const id = await ficheAdresse(d);
      await ouvrirLeConstat();
      await regler('geste_adresse', 'confirme');
      await rattacherMailFuturlog(base.db, mail('a1', 'adresse_modifiee'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ adresses: 1 }));
      const [g] = await base.sql`select constat, constat_par from gestes where id = ${id}`;
      assert.deepEqual([g!.constat, g!.constat_par], ['futurlog_fait', 'service']);
      assert.deepEqual(await motifs(), ['constat_lu_adresse_constatee']);
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres());
    });
    it('position de l\'adresse coupée : exception constat_lu_position_coupee, aucun constat', async () => {
      const d = await decor('F7');
      const id = await ficheAdresse(d);
      await ouvrirLeConstat();
      await rattacherMailFuturlog(base.db, mail('a2', 'adresse_modifiee'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.equal((await base.sql`select constat from gestes where id = ${id}`)[0]!.constat, null);
      assert.deepEqual(await motifs(), ['constat_lu_position_coupee']);
    });
    it('constat déjà posé par une personne : exception constat_lu_deja_constate, le constat de la personne reste', async () => {
      const d = await decor('F7');
      const id = await ficheAdresse(d);
      await ouvrirLeConstat();
      await regler('geste_adresse', 'confirme');
      await rattacherMailFuturlog(base.db, mail('a3', 'adresse_modifiee'), await ctx());
      assert.equal((await constaterGeste(base.db, id, 'myriam@example.test', 'futurlog_fait')).ok, true);
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.equal((await base.sql`select constat_par from gestes where id = ${id}`)[0]!.constat_par, 'myriam@example.test');
      assert.deepEqual(await motifs(), ['constat_lu_deja_constate']);
    });
    it('aucune fiche d\'adresse en attente : exception constat_lu_sans_geste', async () => {
      await decor('F7');
      await ouvrirLeConstat();
      await regler('geste_adresse', 'confirme');
      await rattacherMailFuturlog(base.db, mail('a4', 'adresse_modifiee'), await ctx());
      assert.deepEqual(await appliquerConstatsLus(base.db, await ctx()), nombres({ exceptions: 1 }));
      assert.deepEqual(await motifs(), ['constat_lu_sans_geste']);
    });
  });
});
