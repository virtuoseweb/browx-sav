// ACTUALISATION-NAVIGATION-1222, sur une vraie base Postgres jetable (SAV_TEST_DATABASE_URL, locale seulement ; sans elle les tests sautent) :
// l'apprentissage de l'IA et les passages courts ne sont pas une actualisation, ni pour la ligne en haut des pages, ni pour l'écran d'avancement.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { journalReglages, passages } from '../../store/schema.ts';
import { CLE_LANCEMENT } from '../../store/reglages.ts';
import { lireActualisation, lireProgression } from './progression.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T = new Date('2026-12-22T19:00:00Z');
const ilYA = (min: number): Date => new Date(T.getTime() - min * 60_000);

describe('actualisation en cours, sur base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente' }, () => {
  let b: Base;
  before(() => { b = ouvrir(URL_BASE!); });
  after(async () => { await b.fermer(); });
  beforeEach(async () => {
    await b.db.delete(journalReglages);
    await b.db.delete(passages);
  });
  const passage = (v: Partial<typeof passages.$inferInsert>) => b.db.insert(passages).values(v);
  const clic = (min: number, motif = 'accepte') => b.db.insert(journalReglages).values({ auteur: 'equipe@example.test', cle: CLE_LANCEMENT, avant: null, apres: 'courant', motif, le: ilYA(min) });

  it('un vrai passage : en cours, avec son étape', async () => {
    await passage({ debut: ilYA(4), etape: 'emails', planifie: true, mode: 'envoi' });
    assert.deepEqual(await lireActualisation(b.db, T), { etat: 'en_cours', etape: 'emails', debut: ilYA(4) });
  });

  it('l’apprentissage de l’IA et les passages courts : aucune actualisation', async () => {
    const courts: Record<string, number>[] = [{ rejeu: 1, jours: 1, ombre_humain: 1 }, { manuels_seulement: 1 }, { fil_seulement: 1 }, { campagne_seulement: 1 }];
    for (const comptes of courts) {
      await b.db.delete(passages);
      await passage({ debut: ilYA(4), comptes });
      assert.equal(await lireActualisation(b.db, T), null, JSON.stringify(comptes));
    }
  });

  it('l’écran ne revient pas en arrière quand l’apprentissage suit le passage', async () => {
    await passage({ debut: ilYA(20), fin: ilYA(5), statut: 'reussi', etape: 'envois', comptes: { decisions: 3 } });
    await passage({ debut: ilYA(4), comptes: { ombre_humain: 1 } });
    assert.equal((await lireProgression(b.db, ilYA(21))).etat, 'reussi');
  });

  it('demandée : une minute ou deux ; pendant l’apprentissage, en file jusqu’à sa fin ; refusée ou déjà jouée, rien', async () => {
    await clic(2);
    assert.deepEqual(await lireActualisation(b.db, T), { etat: 'demandee', file: false });
    await b.db.delete(journalReglages);
    await clic(10);
    assert.equal(await lireActualisation(b.db, T), null);
    await passage({ debut: ilYA(12), comptes: { ombre_humain: 1 } });
    assert.deepEqual(await lireActualisation(b.db, T), { etat: 'demandee', file: true });
    await passage({ debut: ilYA(5), fin: ilYA(1), statut: 'reussi' });
    assert.equal(await lireActualisation(b.db, T), null);
    await b.db.delete(passages);
    await b.db.delete(journalReglages);
    await clic(2, 'refus_403');
    assert.equal(await lireActualisation(b.db, T), null);
  });
});
