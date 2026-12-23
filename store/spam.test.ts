// SPAM-REMONTE-1223 : dépôt et réglage. Base jetable locale migrée seulement (SAV_TEST_DATABASE_URL) ; sinon le bloc base est sauté.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CLES_REGLABLES, sensDuChangement, validerReglage, valeurEffective } from './reglages.ts';
import { spamRemonteDeValeur } from './spam-reglage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

describe('réglage spam_remonte', () => {
  it('absent ou oui : ouvert ; toute autre valeur : coupé ; couper : toute l\'équipe, rouvrir : administration', () => {
    assert.deepEqual([null, 'oui', 'non', '', 'OUI'].map(spamRemonteDeValeur), [true, true, false, false, false]);
    assert.ok(CLES_REGLABLES.includes('spam_remonte'));
    assert.equal(valeurEffective('spam_remonte', null), 'oui');
    assert.equal(validerReglage('spam_remonte', 'non'), 'non');
    assert.throws(() => validerReglage('spam_remonte', 'peut-être'));
    assert.deepEqual([sensDuChangement('spam_remonte', null, 'non'), sensDuChangement('spam_remonte', 'non', 'oui')], ['arret', 'depart']);
  });
});

const url = process.env.SAV_TEST_DATABASE_URL;
describe('dépôt du Spam sur base', { skip: !url }, () => {
  it('mémoire, réglage, demandeuse connue (hors exclusion et rejeu), envois par Message-ID', async () => {
    const { ouvrir } = await import('./db.ts');
    const { hacherDemandeur } = await import('./db.ts');
    const { depotSpam, MEMOIRE_SPAM } = await import('./spam.ts');
    const base = ouvrir(url!);
    const s = base.sql;
    try {
      const d = depotSpam(base.db);
      await s`delete from curseurs where cle = ${MEMOIRE_SPAM}`;
      await s`delete from parametres where cle = 'spam_remonte'`;
      assert.equal(await d.ouvert(), true);
      await s`insert into parametres (cle, valeur) values ('spam_remonte', 'non')`;
      assert.equal(await d.ouvert(), false);
      assert.deepEqual(await d.lireMemoire(), {});
      await d.ecrireMemoire({ m1: { f: 'f1', d: 1, e: 'a' } });
      await d.ecrireMemoire({ m1: { f: 'f1', d: 1, e: 'r' } });
      assert.equal((await d.lireMemoire()).m1!.e, 'r');
      const [p] = await s`insert into passages (mode, statut) values ('ombre', 'reussi') returning id`;
      const insere = async (fil: string, adresse: string, motif: string, version: string) => {
        await s`insert into fils (id) values (${fil}) on conflict do nothing`;
        await s`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, demandeur_hache)
          values (${p!.id}, ${fil}, ${fil}, ${version}, 'exception', 'exception', '[]'::jsonb, ${motif}, 'r', false, ${hacherDemandeur(adresse)})`;
      };
      await insere('f1', 'connue@exemple.test', 'fil_humain', 'v1');
      await insere('f2', 'exclue@exemple.test', 'exclusion_notification', 'v1');
      await insere('f3', 'demarche@exemple.test', 'demarchage_commercial', 'v1');
      await insere('f4', 'rejeu@exemple.test', 'fil_humain', 'v1-rejeu');
      await insere('f5', 'hors@exemple.test', 'intention_hors_perimetre', 'v1');
      await s`update decisions set intention_a = 'hors_perimetre', intention_b = 'hors_perimetre' where fil_id = 'f5'`;
      assert.equal(await d.demandeurConnu('hors@exemple.test'), false);
      assert.deepEqual(await Promise.all(['Connue@exemple.test', 'exclue@exemple.test', 'demarche@exemple.test', 'rejeu@exemple.test', 'x@exemple.test'].map((a) => d.demandeurConnu(a))),
        [true, false, false, false, false]);
      assert.equal(await d.messageIdEnvoye(['<a@b>']), false);
      await s`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id) values ('f1', 'membre@exemple.test', 'f1', 'h', 'e', '<a@b>')`;
      assert.equal(await d.messageIdEnvoye(['<z@b>', '<a@b>']), true);
    } finally {
      await base.fermer();
    }
  });
});
