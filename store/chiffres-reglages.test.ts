// Réglage « minutes par demande » de la section SAV de « Mes chiffres » (lot S, spec §H.6) : valeur lue sans base, écriture sur une vraie base Postgres jetable
// (SAV_TEST_DATABASE_URL locale, déjà migrée par node store/migrer.ts ; sans elle, la partie base est sautée). Données synthétiques, tables vidées au début.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { asc } from 'drizzle-orm';
import { CLE_MINUTES_SAV, MINUTES_MAX, MINUTES_MIN, MINUTES_PAR_DEFAUT, ecrireMinutesParDemande, lireMinutesParDemande, minutesDeValeur } from './chiffres-reglages.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { CLES_REGLABLES, RefusReglage, valeurEffective } from './reglages.ts';
import { journalReglages, parametres } from './schema.ts';

const AUTEUR = 'equipe@example.test';

describe('minutesDeValeur : entier de 1 à 60, sinon 4', () => {
  const TABLE: [string | null, number][] = [
    [null, 4], ['', 4], ['0', 4], ['1', 1], ['4', 4], ['10', 10], ['59', 59], ['60', 60], ['61', 4], ['99', 4], ['4.5', 4], ['007', 4], ['09', 4], [' 5', 4], ['5 ', 4],
    ['-3', 4], ['abc', 4], ['1e1', 4], ['٥', 4],
  ];
  for (const [brute, attendu] of TABLE) it(`${JSON.stringify(brute)} donne ${attendu}`, () => assert.equal(minutesDeValeur(brute), attendu));
  it('constantes du contrat', () => {
    assert.deepEqual([CLE_MINUTES_SAV, MINUTES_PAR_DEFAUT, MINUTES_MIN, MINUTES_MAX], ['chiffres_minutes_par_demande', 4, 1, 60]);
  });
  it('la clé n\'est pas un réglage de l\'équipe au sens du service : absente de CLES_REGLABLES, valeurEffective la refuse', () => {
    assert.equal((CLES_REGLABLES as readonly string[]).includes(CLE_MINUTES_SAV), false);
    assert.throws(() => valeurEffective(CLE_MINUTES_SAV, '5'));
  });
});

describe('écriture sous verrou, journal et transaction (garde de source)', () => {
  const source = readFileSync(new URL('./chiffres-reglages.ts', import.meta.url), 'utf8');
  it('une transaction, le verrou de la clé, puis l\'écriture du paramètre et du journal', () => {
    const ordre = ['db.transaction(', 'pg_advisory_xact_lock', "browx-sav:reglage:${CLE_MINUTES_SAV}", 'requeteParametre(tx', 'requeteEcrireParametre(tx', 'tx.insert(journalReglages)'];
    let depuis = 0;
    for (const m of ordre) { const i = source.indexOf(m, depuis); assert.ok(i >= 0, `${m} manque ou est hors ordre`); depuis = i; }
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let base: Base;
let autre: Base;

const journal = () => base.db.select().from(journalReglages).orderBy(asc(journalReglages.id));
const ligne = () => base.db.select().from(parametres);
const vider = () => base.sql`truncate parametres, journal_reglages restart identity cascade`;

describe('minutes par demande sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => { base = ouvrir(URL_BASE!); autre = ouvrir(URL_BASE!); await vider(); });
  after(async () => { await base.fermer(); await autre.fermer(); });

  it('absent : 4 ; une valeur illisible en base : 4', async () => {
    await vider();
    assert.equal(await lireMinutesParDemande(base.db), 4);
    await base.sql`insert into parametres (cle, valeur) values (${CLE_MINUTES_SAV}, '99')`;
    assert.equal(await lireMinutesParDemande(base.db), 4);
    await base.sql`update parametres set valeur = '12' where cle = ${CLE_MINUTES_SAV}`;
    assert.equal(await lireMinutesParDemande(base.db), 12);
  });

  it('bornes : 1 et 60 passent, 0, 61, 4.5, 007, vide, espace, texte sont refusés sans rien écrire', async () => {
    await vider();
    for (const mauvaise of ['0', '61', '4.5', '007', '', ' 5', 'abc', '-1', '1e1']) {
      await assert.rejects(() => ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: mauvaise }), (e: unknown) => e instanceof Error && e.message === 'minutes_invalides', `refus de ${JSON.stringify(mauvaise)}`);
    }
    assert.equal((await ligne()).length, 0);
    assert.equal((await journal()).length, 0);
    assert.deepEqual(await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '1' }), { avant: 4, apres: 1 });
    assert.deepEqual(await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '60' }), { avant: 1, apres: 60 });
    assert.equal(await lireMinutesParDemande(base.db), 60);
  });

  it('une écriture : la valeur et une ligne de journal (auteur, avant, après, motif nul), une seule fois (MS16)', async () => {
    await vider();
    const r = await ecrireMinutesParDemande(base.db, { auteur: 'Equipe@Example.test', valeur: '10' });
    assert.deepEqual(r, { avant: 4, apres: 10 });
    const l = await journal();
    assert.equal(l.length, 1);
    assert.deepEqual([l[0]!.cle, l[0]!.auteur, l[0]!.avant, l[0]!.apres, l[0]!.motif], [CLE_MINUTES_SAV, AUTEUR, null, '10', null]);
    assert.deepEqual((await ligne()).map((p) => [p.cle, p.valeur]), [[CLE_MINUTES_SAV, '10']]);
    assert.equal(await lireMinutesParDemande(base.db), 10);
    await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '20' });
    const l2 = await journal();
    assert.deepEqual(l2.map((x) => [x.avant, x.apres]), [[null, '10'], ['10', '20']]);
  });

  it('idempotence : la même valeur ne journalise rien', async () => {
    await vider();
    await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '7' });
    assert.deepEqual(await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '7' }), { avant: 7, apres: 7 });
    assert.equal((await journal()).length, 1);
    // la valeur par défaut posée sur un réglage absent ne change rien non plus
    await vider();
    assert.deepEqual(await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '4' }), { avant: 4, apres: 4 });
    assert.equal((await journal()).length, 0);
    assert.equal((await ligne()).length, 0);
  });

  it('une valeur illisible en base est remplacée, même par la valeur par défaut', async () => {
    await vider();
    await base.sql`insert into parametres (cle, valeur) values (${CLE_MINUTES_SAV}, '99')`;
    assert.deepEqual(await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '4' }), { avant: 4, apres: 4 });
    assert.deepEqual((await ligne()).map((p) => p.valeur), ['4']);
    assert.equal((await journal()).length, 1);
  });

  it('un auteur illisible est refusé avant toute écriture', async () => {
    await vider();
    await assert.rejects(() => ecrireMinutesParDemande(base.db, { auteur: 'pas une adresse', valeur: '9' }), (e: unknown) => e instanceof RefusReglage && e.code === 'auteur_invalide');
    assert.equal((await ligne()).length, 0);
  });

  it('ne touche aucun autre paramètre du service', async () => {
    await vider();
    await base.sql`insert into parametres (cle, valeur) values ('mode_cron', 'ombre'), ('envoi_actif', 'non')`;
    await ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: '15' });
    assert.deepEqual((await ligne()).map((p) => [p.cle, p.valeur]).sort(), [['chiffres_minutes_par_demande', '15'], ['envoi_actif', 'non'], ['mode_cron', 'ombre']]);
  });

  it('deux écritures simultanées sur deux connexions : deux lignes cohérentes, l\'avant de la seconde est l\'après de la première', async () => {
    for (let i = 0; i < 8; i++) {
      await vider();
      const [x, y] = [String(11 + i), String(31 + i)];
      await Promise.all([ecrireMinutesParDemande(base.db, { auteur: AUTEUR, valeur: x }), ecrireMinutesParDemande(autre.db, { auteur: AUTEUR, valeur: y })]);
      const l = await journal();
      assert.equal(l.length, 2, `tour ${i}`);
      assert.equal(l[0]!.avant, null);
      assert.equal(l[1]!.avant, l[0]!.apres, `tour ${i} : avant de la seconde ≠ après de la première`);
      assert.deepEqual([l[0]!.apres, l[1]!.apres].sort(), [x, y].sort());
      assert.equal((await ligne())[0]!.valeur, l[1]!.apres);
    }
  });
});
