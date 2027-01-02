// RELANCE-PORTAIL-1225 sur Postgres : lecture du relevé, écriture unique, et aucun effet sur le classement de la demande.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { AUTEUR_RELANCE, relancePortail } from '../core/relance-portail.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { demanderRelancePortail, ticketsEnAttente } from './relance-portail.ts';
import { demanderTicketManuel } from './tickets-manuels.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
describe('relance de tous les tickets, sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const depuis = new Date(Date.now() - 60_000);
  const jours = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
  const ticket = (n: string, statut: string, age: number, releve = new Date().toISOString(), auteur = 'futurlog') => base.sql`insert into tickets_portail
    (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, detail_maj_le, dernier_message_le, dernier_auteur, dernier_message_empreinte, releve_le, messages)
    values (${n}, ${statut}, 'x', '#28700', ${jours(age)}, ${jours(age)}, ${jours(age)}, ${jours(age)}, ${auteur}, repeat('a', 64), ${releve}, 1)`;
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate tickets_portail, messages_portail, tickets_manuels, dossiers restart identity cascade`;
  });
  after(async () => { await base?.fermer(); });

  it('lit les tickets que Futurlog doit faire avancer, relevés à ce passage ; une seule relance, sans dossier', async () => {
    await ticket('700001', 'en_cours', 8);
    await ticket('700002', 'attente_nous', 8);
    await ticket('700003', 'resolu', 8);
    await ticket('700004', 'attente_futurlog', 8, jours(1));
    await base.sql`insert into messages_portail (ticket_futurlog, message_id, le, auteur, texte, pieces, lu_le) values ('700001', '1', ${jours(8)}, 'futurlog', 'Je reviens vers vous.', 0, now())`;
    const [t, ...reste] = await ticketsEnAttente(base.db, depuis);
    assert.deepEqual([t!.ticket, t!.dernierTexte, t!.notreDernierLe, t!.enAttente, t!.relances, reste.length], ['700001', 'Je reviens vers vous.', null, false, 0, 0]);
    assert.deepEqual(await Promise.all([demanderRelancePortail(base.db, t!), demanderRelancePortail(base.db, t!)]).then((x) => x.sort()), [false, true]);
    const lignes = await base.sql`select dossier_id, auteur, ticket_cible, statut from tickets_manuels`;
    assert.deepEqual([...lignes].map((l) => ({ ...l })), [{ dossier_id: null, auteur: AUTEUR_RELANCE, ticket_cible: '700001', statut: 'planifie' }]);
    assert.equal((await ticketsEnAttente(base.db, depuis))[0]!.enAttente, true);
    await base.sql`update tickets_manuels set statut = 'envoye', envoye_le = now()`;
    const [apres] = await ticketsEnAttente(base.db, depuis);
    assert.equal(apres!.relances, 1);
    assert.deepEqual(relancePortail(apres!, { active: true, delaiJours: 5, max: 10 }, new Date()).relancer, false);
  });

  it('le message de l\'équipe sur ce ticket compte comme le dernier', async () => {
    await base.sql`delete from tickets_manuels`;
    const [d] = await base.sql`insert into dossiers (etat, ouvert_le, maj_le) values ('AUTO', now(), now()) returning id`;
    assert.equal((await demanderTicketManuel(base.db, { dossierId: d!.id as number, auteur: 'equipe@example.test', ticketCible: '700001', texte: 'Bonjour, des nouvelles ?' })).ok, true);
    await base.sql`update tickets_manuels set statut = 'envoye', envoye_le = now()`;
    const [t] = await ticketsEnAttente(base.db, depuis);
    assert.notEqual(t!.notreDernierLe, null);
    assert.equal(t!.relances, 0, 'un message de l\'équipe n\'est pas une relance automatique');
    assert.equal(await demanderRelancePortail(base.db, t!), false);
  });
});
