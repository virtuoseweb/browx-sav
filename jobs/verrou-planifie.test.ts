// Lot L12 : le passage planifié qui trouve le verrou tenu (un `fil`, une `campagne` ou un `manuels` le tient). Vrai verrou Postgres (pg_try_advisory_lock,
// store/db.ts verrouiller), deux connexions, base jetable (SAV_TEST_DATABASE_URL) ; sans la variable : ignoré. Ce que main enchaîne
// (jobs/passage.ts) : prendreVerrouDuPassage, creneauApresVerrou, puis creneauDejaReussi avant toute ligne `passages`.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deverrouiller, ouvrir, verrouiller } from '../store/db.ts';
import { ATTENTE_VERROU_PLANIFIE, creneauApresVerrou, creneauDejaReussi, creneauParis, prendreVerrouDuPassage } from './passage.ts';

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;

describe('verrou du passage planifié (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let tenant: ReturnType<typeof ouvrir>; // le passage `fil` (ou `campagne`, `manuels`) qui tient le verrou
  let planifie: ReturnType<typeof ouvrir>;
  before(async () => {
    tenant = ouvrir(URL_BASE!);
    planifie = ouvrir(URL_BASE!);
    await planifie.sql`truncate passages restart identity cascade`;
  });
  after(async () => {
    await deverrouiller(tenant.sql).catch(() => false);
    await deverrouiller(planifie.sql).catch(() => false);
    await tenant?.fermer();
    await planifie?.fermer();
  });
  const passages = async () => (await planifie.sql`select count(*)::int as n from passages`)[0]!.n as number;

  it('le verrou se libère pendant l\'attente : le planifié le prend (plus de sortie en code 0 sans passage)', async () => {
    assert.equal(await verrouiller(tenant.sql), true);
    let dodos = 0;
    const r = await prendreVerrouDuPassage('cron', () => verrouiller(planifie.sql), async () => {
      if (++dodos === 2) assert.equal(await deverrouiller(tenant.sql), true); // le passage `fil` se termine
    });
    assert.equal(r, null);
    assert.equal(dodos, 2);
    assert.equal(await verrouiller(tenant.sql), false, 'le planifié tient le verrou');
    assert.equal(await deverrouiller(planifie.sql), true);
  });

  it('toujours tenu au bout de l\'attente : code 1, motif « verrou tenu », aucune ligne `passages` ; idem pour `courant`', async () => {
    assert.equal(await verrouiller(tenant.sql), true);
    let dodos = 0;
    const r = await prendreVerrouDuPassage('cron', () => verrouiller(planifie.sql), async () => { dodos++; });
    assert.deepEqual([r?.code, dodos], [1, ATTENTE_VERROU_PLANIFIE.essais - 1]);
    assert.match(r!.resume!, /verrou tenu/);
    assert.equal((await prendreVerrouDuPassage('courant', () => verrouiller(planifie.sql), async () => {}))?.code, 1);
    assert.equal(await passages(), 0);
    assert.equal(await deverrouiller(tenant.sql), true);
  });

  it('le cron de secours en file derrière un planifié réussi : la garde « créneau déjà réussi » l\'arrête ; un planifié qui a attendu garde son filtre horaire', async () => {
    // Le déclencheur externe a réussi à 11 h 07 (heure de Paris) ; le cron de secours démarre à 11 h 20 après lui (même groupe de concurrence).
    await planifie.sql`insert into passages (debut, fin, statut, mode, planifie) values ('2026-11-12T10:07:00Z', '2026-11-12T10:12:00Z', 'reussi', 'ombre', true)`;
    const secours = new Date('2026-11-12T10:20:00Z');
    assert.equal(creneauParis(secours), '11h');
    assert.equal(await prendreVerrouDuPassage('cron', () => verrouiller(planifie.sql), async () => {}), null);
    assert.equal(creneauApresVerrou(true, '11h', secours), null);
    assert.equal(await creneauDejaReussi(planifie.db, secours), true, 'aucun second passage dans le créneau');
    assert.equal(await passages(), 1, 'aucune ligne `passages` de plus');
    assert.equal(await creneauDejaReussi(planifie.db, new Date('2026-11-12T15:07:00Z')), false, 'le créneau de 16 h reste à faire');
    // Un planifié de 11 h 58 qui obtient le verrou à 12 h 03 : hors de son créneau, il ne passe pas (code 1, nommé).
    assert.equal(creneauApresVerrou(true, '11h', new Date('2026-11-12T11:03:00Z'))?.code, 1);
    assert.equal(await deverrouiller(planifie.sql), true);
  });
});
