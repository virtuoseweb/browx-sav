// RELANCE-NOUVEAU-FIL-1219 sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : l'équipe est la dernière autrice d'un AUTRE fil du
// même demandeur, par un message postérieur à la borne. Données fictives : demandeurs hachés inventés, aucun texte.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { equipeDerniereAilleurs, ouvrir } from './db.ts';
import type { Base } from './db.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-12-14T09:00:00Z');
const jour = (j: number): Date => new Date(T0.getTime() + j * 86_400_000);
const H = 'a'.repeat(64);
const AUTRE = 'b'.repeat(64);

describe('équipe dernière autrice d\'un autre fil du demandeur, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passage: number;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate dossiers_fils, dossiers, fils, decisions, passages restart identity cascade`;
    passage = (await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`)[0]!.id as number;
  });

  async function fil(id: string, hache: string | null, auteur: 'equipe' | 'cliente' | 'service' | null, le: Date | null): Promise<void> {
    await base.sql`insert into fils (id, etat, dernier_auteur, dernier_message_le) values (${id}, 'HUMAIN', ${auteur}, ${le === null ? null : le.toISOString()}::timestamptz)`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, demandeur_hache, decide_le)
      values (${passage}, ${id}, ${`${id}-m1`}, 'v', 'exception', 'exception', '[]'::jsonb, 'fil_humain', 'R11 a', false, ${hache}, ${jour(0).toISOString()}::timestamptz)`;
  }
  const lu = (hache: string, filId: string, depuis: Date): Promise<boolean> => equipeDerniereAilleurs(base.db, hache, filId, depuis);

  it('un autre fil du même demandeur, équipe dernière autrice après la borne : vrai', async () => {
    await fil('fil-ancien', H, 'equipe', jour(-3));
    await fil('fil-neuf', H, 'cliente', jour(0));
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), true);
  });

  it('le fil lui-même, un autre demandeur, la cliente ou le service en dernier, une date d\'avant la borne ou absente : faux', async () => {
    await fil('fil-neuf', H, 'equipe', jour(-1)); // le fil lui-même ne compte pas
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), false, 'le fil lui-même');
    await fil('fil-autre-demandeur', AUTRE, 'equipe', jour(-1));
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), false, 'autre demandeur');
    await fil('fil-cliente', H, 'cliente', jour(-1));
    await fil('fil-service', H, 'service', jour(-1));
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), false, 'cliente ou service en dernier');
    await fil('fil-vieux', H, 'equipe', jour(-31));
    await fil('fil-sans-date', H, 'equipe', null);
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), false, 'avant la borne, ou date absente');
    await fil('fil-sans-demandeur', null, 'equipe', jour(-1));
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), false, 'demandeur illisible');
  });

  it('plusieurs décisions du même fil : une seule ligne suffit, la borne est stricte', async () => {
    await fil('fil-ancien', H, 'equipe', jour(-30));
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), false, 'à la borne exacte : faux');
    await base.sql`update fils set dernier_message_le = ${jour(-29).toISOString()}::timestamptz where id = 'fil-ancien'`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, demandeur_hache, decide_le)
      values (${passage}, 'fil-ancien', 'fil-ancien-m2', 'v', 'exception', 'exception', '[]'::jsonb, 'fil_humain', 'R11 a', false, ${H}, ${jour(0).toISOString()}::timestamptz)`;
    assert.equal(await lu(H, 'fil-neuf', jour(-30)), true);
  });
});
