// COLIS-IMMOBILE-1223 : tickets Futurlog d'une commande, ceux de l'équipe compris, sur base jetable locale (SAV_TEST_DATABASE_URL). Données fictives seulement.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { ticketsDesCommandes } from './tickets-commande.ts';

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
    await base.sql`truncate tickets_portail, tickets_manuels restart identity cascade`;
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
    assert.deepEqual(await etats('#101', '#102', '#103', '#104', '#104'), { '#101': 'ouvert', '#102': 'recent', '#103': 'aucun', '#104': 'aucun' });
  });
  it('nouveau ticket écrit depuis l\'application : compte avant même le relevé, issue inconnue comprise ; échec, annulé ou réponse à un ticket : non', async () => {
    await ecrit('#201', 'planifie', null);
    await ecrit('#202', 'ambigu', null);
    await ecrit('#203', 'echec', null);
    await ecrit('#204', 'annule', null);
    await ecrit('#205', 'envoye', '112977');
    assert.deepEqual(await etats('#201', '#202', '#203', '#204', '#205'), { '#201': 'ouvert', '#202': 'ouvert', '#203': 'aucun', '#204': 'aucun', '#205': 'aucun' });
  });
  it('dernier relevé de plus de 3 heures : un ticket connu reste ouvert, une commande sans ticket devient « inconnu »', async () => {
    await base.sql`update tickets_portail set releve_le = ${il(0.2)}`;
    assert.deepEqual(await etats('#101', '#104'), { '#101': 'ouvert', '#104': 'inconnu' });
  });
});
