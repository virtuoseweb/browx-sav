// COLIS-IMMOBILE-1223 : tickets Futurlog d'une commande, ceux de l'équipe compris, sur base jetable locale (SAV_TEST_DATABASE_URL). Données fictives seulement.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir, requeteEcrireParametre } from './db.ts';
import type { Base } from './db.ts';
import { CLE_LISTE_PORTAIL, ticketsDesCommandes } from './tickets-commande.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const JOUR = 86_400_000;

describe('tickets Futurlog d\'une commande sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const t = Date.now();
  const maintenant = new Date(t);
  const il = (jours: number) => new Date(t - jours * JOUR).toISOString();
  let n = 900000;
  const portail = (commande: string, statut: string, majJours: number, releveJours = 0) => base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le)
    values (${String(++n)}, ${statut}, 'x', ${commande}, ${il(majJours)}, ${il(majJours)}, 1, ${il(releveJours)})`;
  const ecrit = (commande: string, statut: string, cible: string | null, jours = 0) => base.sql`insert into tickets_manuels (commande, ticket_cible, sujet, texte, auteur, statut, cree_le)
    values (${commande}, ${cible}, ${cible === null ? 'Sujet' : null}, 'x', 'equipe@exemple.test', ${statut}, ${il(jours)})`;
  const etats = (...c: string[]) => ticketsDesCommandes(base.db, c, maintenant);
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate tickets_portail, tickets_manuels restart identity cascade`;
  });
  after(async () => {
    await base.sql`truncate tickets_portail, tickets_manuels, messages_portail restart identity cascade`;
    await base.sql`delete from parametres where cle = ${CLE_LISTE_PORTAIL}`;
    await base.fermer();
  });

  it('aucun relevé n\'a jamais eu lieu : rien à attendre du portail ; aucune commande : rien', async () => {
    assert.deepEqual(await etats('#1'), { '#1': 'aucun' });
    assert.deepEqual(await etats(), {});
  });
  it('ouvert, résolu depuis peu, résolu depuis longtemps, sans ticket : par commande, relevé frais', async () => {
    await portail('#101', 'attente_futurlog', 20);
    await portail('#102', 'resolu', 2);
    await portail('#103', 'resolu', 30);
    await requeteEcrireParametre(base.db, CLE_LISTE_PORTAIL, maintenant.toISOString());
    assert.deepEqual(await etats('#101', '#102', '#103', '#104', '#104'), { '#101': 'ouvert', '#102': 'recent', '#103': 'ancien', '#104': 'aucun' });
  });
  it('nouveau ticket écrit depuis l\'application : compte avant même le relevé, issue inconnue comprise ; échec, annulé ou réponse à un ticket : non', async () => {
    await ecrit('#201', 'planifie', null);
    await ecrit('#202', 'ambigu', null);
    await ecrit('#203', 'echec', null);
    await ecrit('#204', 'annule', null);
    await ecrit('#205', 'envoye', '112977');
    assert.deepEqual(await etats('#201', '#202', '#203', '#204', '#205'), { '#201': 'ouvert', '#202': 'ouvert', '#203': 'aucun', '#204': 'aucun', '#205': 'aucun' });
  });
  it('ticket sur le renvoi, ou sans commande unique mais dont un message la cite : compte pour la commande', async () => {
    await portail('#301BIS', 'en_cours', 1);
    await portail('#302BIS2', 'resolu', 1);
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, detail_maj_le) values ('990001', 'en_cours', 'x', null, ${il(1)}, ${il(1)}, 1, ${il(0)}, ${il(1)})`;
    await base.sql`insert into messages_portail (ticket_futurlog, message_id, le, auteur, texte) values ('990001', '1', ${il(1)}, 'marchand', 'Bonjour, commandes 30301 et #30302BIS, merci. Réf 303035')`;
    assert.deepEqual(await etats('#301', '#302', '#30301', '#30302', '#30303', '#0303'), { '#301': 'ouvert', '#302': 'recent', '#30301': 'ouvert', '#30302': 'ouvert', '#30303': 'aucun', '#0303': 'aucun' });
  });
  it('ticket ouvert sans commande, détail pas encore lu : il peut porter n\'importe laquelle, « inconnu » ; détail lu ou ticket résolu : non', async () => {
    const muet = (statut: string, detail: string | null) => base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, detail_maj_le)
      values ('990002', ${statut}, 'x', null, ${il(1)}, ${il(1)}, 1, ${il(0)}, ${detail}) on conflict (ticket_futurlog) do update set statut = excluded.statut, detail_maj_le = excluded.detail_maj_le`;
    await muet('en_cours', null);
    assert.deepEqual(await etats('#101', '#104'), { '#101': 'ouvert', '#104': 'inconnu' });
    await muet('resolu', null);
    assert.deepEqual(await etats('#104'), { '#104': 'aucun' });
    await muet('en_cours', il(1));
    assert.deepEqual(await etats('#104'), { '#104': 'aucun' });
  });
  it('dernière liste de plus d\'une heure, ou jamais lue en entier : un ticket connu reste ouvert, une commande sans ticket devient « inconnu »', async () => {
    await requeteEcrireParametre(base.db, CLE_LISTE_PORTAIL, il(0.05));
    assert.deepEqual(await etats('#101', '#104'), { '#101': 'ouvert', '#104': 'inconnu' });
    await base.sql`delete from parametres where cle = ${CLE_LISTE_PORTAIL}`;
    assert.deepEqual(await etats('#101', '#104'), { '#101': 'ouvert', '#104': 'inconnu' });
  });
});
