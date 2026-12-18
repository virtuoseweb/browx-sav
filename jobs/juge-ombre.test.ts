// Juge de l'ombre planifié (H12 e, lot J1g) : ordre des portes (réglage, plafond) avant toute fabrique, budget et écriture, étape du workflow. Doublures
// seulement : aucun appel à Claude ni à Gmail, aucune base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JUGE_MAX_PAR_EXECUTION, jugerOmbre, main } from './juge-ombre.ts';
import { ouvrir } from '../store/db.ts';
import type { DepsJugeOmbre } from './juge-ombre.ts';
import type { DepsJuge } from '../scripts/juge-concordance.ts';
import type { EtatPlafond } from '../store/appels-ia.ts';

function faux(juge: () => Promise<boolean>, plafond: () => Promise<EtatPlafond | null>, arret: () => Promise<boolean> = async () => false) {
  const appels: string[] = [];
  const journal: string[] = [];
  let maxVu: number | null = null;
  const deps: DepsJuge = {
    boite: 'sav@exemple.test', modeles: [], gabarits: [], versionJuge: 'jv2',
    lignes: async () => { appels.push('lignes'); return []; },
    lireFil: async () => { throw new Error('jamais lu'); },
    juger: async (_e, o) => { maxVu = o?.maxAttempts ?? null; throw new Error('jamais jugé'); },
    journaliserCouts: async () => { appels.push('couts'); },
  };
  const d: DepsJugeOmbre = {
    arret: async () => { appels.push('arret'); return arret(); },
    juge: async () => { appels.push('juge'); return juge(); },
    plafond,
    fabrique: async () => { appels.push('fabrique'); return { deps, fermer: async () => { appels.push('fermer'); } }; },
    journal: (l) => journal.push(l),
  };
  return { d, appels, journal, maxVu: () => maxVu };
}

describe('juge de l\'ombre planifié', () => {
  it('coupé, ou lecture du réglage en échec : rien n\'est fabriqué (ni jeton Gmail, ni client Claude), code 0', async () => {
    for (const juge of [async () => false, async () => { throw new Error('base'); }]) {
      const f = faux(juge, async () => 'ok');
      assert.deepEqual(await jugerOmbre(f.d), { issue: 'coupe', rc: 0 });
      assert.deepEqual(f.appels, ['arret', 'juge']);
    }
  });
  it('COPILOTE-1218 : envois tels quels lus après l\'arrêt, même juge coupé ; jamais sous l\'arrêt ; un échec ne lève pas', async () => {
    const f = faux(async () => false, async () => 'ok');
    f.d.telsQuels = async () => { f.appels.push('tels_quels'); return { tel_quel_juste: 2 }; };
    assert.deepEqual(await jugerOmbre(f.d), { issue: 'coupe', rc: 0 });
    assert.deepEqual(f.appels, ['arret', 'tels_quels', 'juge']);
    assert.ok(f.journal.some((l) => l.includes('tel_quel_juste')));
    const g = faux(async () => true, async () => 'ok', async () => true);
    g.d.telsQuels = async () => { g.appels.push('tels_quels'); return {}; };
    await jugerOmbre(g.d);
    assert.ok(!g.appels.includes('tels_quels'));
    const h = faux(async () => false, async () => 'ok');
    h.d.telsQuels = async () => { throw new Error('base'); };
    assert.deepEqual(await jugerOmbre(h.d), { issue: 'coupe', rc: 0 });
    assert.ok(h.journal.some((l) => l.includes('tel_quel_en_echec')));
  });
  it('plafond absent, atteint ou illisible : rien n\'est fabriqué, code 0 ; `ok` et `quatre_vingts` laissent juger', async () => {
    for (const plafond of [async () => 'aucun' as const, async () => 'atteint' as const, async () => null, async () => { throw new Error('base'); }]) {
      const f = faux(async () => true, plafond);
      assert.deepEqual(await jugerOmbre(f.d), { issue: 'plafond', rc: 0 });
      assert.deepEqual(f.appels, ['arret', 'juge']);
    }
    for (const etat of ['ok', 'quatre_vingts'] as const) {
      const f = faux(async () => true, async () => etat);
      assert.deepEqual(await jugerOmbre(f.d), { issue: 'juge', rc: 0 });
      assert.deepEqual(f.appels, ['arret', 'juge', 'fabrique', 'lignes', 'couts', 'fermer']);
      assert.ok(f.journal.some((l) => /^Juge de l'ombre : lues=0 /.test(l) && / ecrites=0 /.test(l)), 'écriture demandée : compteurs d\'écriture');
    }
  });
  it('interrupteur d\'arrêt actif, ou sa lecture en échec : lu en premier, ni le réglage du juge ni la fabrique ne sont lus, code 0', async () => {
    for (const arret of [async () => true, async () => { throw new Error('valeur inconnue'); }]) {
      const f = faux(async () => true, async () => 'ok', arret);
      assert.deepEqual(await jugerOmbre(f.d), { issue: 'arret', rc: 0 });
      assert.deepEqual(f.appels, ['arret']);
      assert.ok(f.journal.some((l) => /interrupteur d'arrêt/.test(l)));
    }
  });
  it('budget : 100 requêtes au plus par exécution, écriture demandée', async () => {
    assert.equal(JUGE_MAX_PAR_EXECUTION, 100);
    const src = readFileSync(new URL('./juge-ombre.ts', import.meta.url), 'utf8');
    assert.match(src, /evaluer\(deps, \{ max: JUGE_MAX_PAR_EXECUTION, ecrire: true, recentesDabord: true \}\)/);
  });
  it('workflow : étape « Juge de l\'ombre » dans le job ombre, après « Ombre fil_humain », sans if: always(), commande node jobs/juge-ombre.ts', () => {
    const yml = readFileSync(new URL('../.github/workflows/passage.yml', import.meta.url), 'utf8');
    const debut = yml.indexOf('\n  ombre:\n');
    const fin = yml.indexOf('\n  ventes:\n', debut);
    const job = yml.slice(debut, fin < 0 ? undefined : fin);
    const iOmbre = job.indexOf('      - name: Ombre fil_humain');
    const iJuge = job.indexOf('      - name: Juge de l\'ombre');
    assert.ok(iOmbre > 0 && iJuge > iOmbre, 'après l\'ombre, dans le même job');
    const etape = job.slice(iJuge).split('\n      - ')[0]!;
    assert.ok(etape.split('\n').includes('        run: node jobs/juge-ombre.ts'));
    assert.doesNotMatch(etape, /if:/);
    for (const v of ['DATABASE_URL', 'ANTHROPIC_API_KEY', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SAV_MAILBOX']) assert.match(etape, new RegExp(`\\n {10}${v}: \\$\\{\\{ secrets\\.${v} \\}\\}`), v);
    const [, t] = /timeout-minutes: (\d+)/.exec(etape)!;
    const [, tJob] = /\n {4}timeout-minutes: (\d+)\n/.exec(job)!;
    const [, tOmbre] = /- name: Ombre fil_humain\n {8}timeout-minutes: (\d+) /.exec(job)!;
    assert.ok(Number(tJob) > Number(t) + Number(tOmbre), 'le job tient les deux étapes');
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

// Vrai chemin (main, lectures réelles en base jetable), sans aucune clé : avec l'arrêt, sortie 0 avant toute fabrique ; sans l'arrêt, le même environnement
// atteint la fabrique et s'arrête sur les variables manquantes (témoin : aucun appel réseau n'est possible sans clé).
describe('juge de l\'ombre planifié, vrai chemin sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  it('interrupteur d\'arrêt à oui : rc 0 sans fabrique ; à non : la fabrique est atteinte (variables manquantes)', async () => {
    const base = ouvrir(URL_BASE!);
    try {
      await base.sql`delete from parametres where cle in ('interrupteur_arret', 'juge_actif', 'plafond_cout_mensuel_usd')`;
      await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui'), ('juge_actif', 'oui'), ('plafond_cout_mensuel_usd', '50')`;
      const env = { DATABASE_URL: URL_BASE };
      assert.equal(await main(env), 0);
      await base.sql`update parametres set valeur = 'non' where cle = 'interrupteur_arret'`;
      await assert.rejects(main(env), /^Error: variables manquantes : /);
    } finally {
      await base.sql`delete from parametres where cle in ('interrupteur_arret', 'juge_actif', 'plafond_cout_mensuel_usd')`;
      await base.fermer();
    }
  });
});
