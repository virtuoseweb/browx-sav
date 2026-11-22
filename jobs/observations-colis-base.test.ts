// Upsert groupé du passage (jobs/passage.ts stockageReel.observer) sur base jetable locale (SAV_TEST_DATABASE_URL) : etat_avant_vu_le posé au changement d'état,
// conservé tant que l'état ne change pas, nul à la première vue, relu de la base au passage suivant ; mêmes valeurs que store/db.ts observerColis (voie unitaire).
// Données synthétiques seulement.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { observerColis, ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { stockageReel } from './passage.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const t = (jour: number, heure = 9) => new Date(Date.UTC(2026, 10, jour, heure));

describe('observations de colis : upsert groupé sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate observations_colis`; });
  const date = (x: unknown): Date | null => (x === null || x === undefined ? null : new Date(x as string));
  const ligne = async (commande: string) => {
    const [r] = await base.sql`select etat, derniere_vue, etat_depuis, etat_avant_vu_le from observations_colis where commande = ${commande}`;
    return { etat: r!.etat as number, derniere_vue: date(r!.derniere_vue), etat_depuis: date(r!.etat_depuis), etat_avant_vu_le: date(r!.etat_avant_vu_le) };
  };
  const vue = (commande: string, etat: number) => ({ commande, etat, colise: true });

  it('première vue : nulle ; maintien : conservée ; changement : ancienne dernière vue ; retour : dernière vue de l\'état quitté', async () => {
    const st = stockageReel(base.db);
    await st.observer([vue('#15401', 60)], t(2));
    assert.equal((await ligne('#15401')).etat_avant_vu_le, null);
    await st.observer([vue('#15401', 60)], t(3));
    assert.equal((await ligne('#15401')).etat_avant_vu_le, null);
    const paires = await st.observer([vue('#15401', 90)], t(6));
    let l = await ligne('#15401');
    assert.deepEqual([l.etat_avant_vu_le, l.etat_depuis], [t(3), t(6)]);
    assert.deepEqual([paires.get('#15401')!.nouvelle.etatAvantVuLe, paires.get('#15401')!.ancienne!.etatAvantVuLe], [t(3), null]);
    await st.observer([vue('#15401', 90)], t(7));
    l = await ligne('#15401');
    assert.deepEqual([l.etat_avant_vu_le, l.derniere_vue], [t(3), t(7)], 'conservée au passage suivant');
    await st.observer([vue('#15401', 60)], t(8));
    assert.deepEqual((await ligne('#15401')).etat_avant_vu_le, t(7));
  });
  it('plusieurs commandes dans un même lot : chacune sa borne ; une ligne d\'avant la migration (nulle) le reste', async () => {
    const st = stockageReel(base.db);
    await base.sql`insert into observations_colis (commande, etat, colise, premiere_vue, derniere_vue, etat_depuis) values ('#15403', 90, false, ${t(1).toISOString()}::timestamptz, ${t(2).toISOString()}::timestamptz, ${t(1).toISOString()}::timestamptz)`;
    await st.observer([vue('#15402', 60), vue('#15404', 40), vue('#15403', 90)], t(3));
    await st.observer([vue('#15402', 90), vue('#15404', 40), vue('#15403', 90)], t(5));
    assert.deepEqual([(await ligne('#15402')).etat_avant_vu_le, (await ligne('#15404')).etat_avant_vu_le, (await ligne('#15403')).etat_avant_vu_le], [t(3), null, null]);
  });
  // Revue adverse : livree_vue_le, première vue en 90, persistée par l'upsert groupé et jamais réécrite au retour 90, autre, 90.
  it('livree_vue_le : posée à la première entrée en 90, conservée en sortie de 90 et au retour, relue de la base', async () => {
    const st = stockageReel(base.db);
    const livree = async (commande: string) => date((await base.sql`select livree_vue_le from observations_colis where commande = ${commande}`)[0]!.livree_vue_le);
    await st.observer([vue('#15407', 60)], t(2));
    assert.equal(await livree('#15407'), null);
    await st.observer([vue('#15407', 90)], t(3));
    assert.deepEqual(await livree('#15407'), t(3));
    await st.observer([vue('#15407', 60)], t(4));
    assert.deepEqual(await livree('#15407'), t(3), 'sortie de 90 : conservée');
    const paires = await st.observer([vue('#15407', 90)], t(5));
    const l = await ligne('#15407');
    assert.deepEqual([await livree('#15407'), l.etat_depuis, l.etat_avant_vu_le], [t(3), t(5), t(4)], 'retour en 90 : jamais réécrite');
    assert.deepEqual(paires.get('#15407')!.nouvelle.livreeVueLe, t(3));
  });
  it('même résultat par la voie unitaire (store/db.ts observerColis)', async () => {
    const st = stockageReel(base.db);
    await st.observer([vue('#15405', 60)], t(2));
    await st.observer([vue('#15405', 90)], t(4));
    const groupe = (await ligne('#15405')).etat_avant_vu_le;
    await observerColis(base.db, vue('#15406', 60), t(2));
    await observerColis(base.db, vue('#15406', 90), t(4));
    assert.deepEqual([groupe, (await ligne('#15406')).etat_avant_vu_le], [t(2), t(2)]);
  });
});
