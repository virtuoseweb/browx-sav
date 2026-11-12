import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { FLUX } from './db.ts';
import type { Db } from './db.ts';
import {
  CLES_REGLABLES, CLE_LEVEE_MANUEL, CLE_RELANCE_FIL, MODES_LANCEMENT, MOTIF_VERIFICATIONS, RefusReglage, changerReglage, empreinteFil, journaliserLancement, journaliserLancementManuel,
  journaliserRelanceFil, leverBlocageManuel, noterIssueLancement, requeteJournal, requeteReglagesReglables,
  roleDe, sensDuChangement, validerReglage, valeurEffective,
} from './reglages.ts';

// postgres() est paresseux : aucune socket ne s'ouvre sans requête. La transaction est jouée sur une base locale jetable, hors suite.
const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
// Base qui lève à tout appel : un refus doit tomber avant la base.
const sansBase = new Proxy({}, { get: () => () => { throw new Error('la base ne doit pas être touchée'); } }) as unknown as Db;

const refus = (code: string) => (e: unknown) => e instanceof RefusReglage && e.code === code;

describe('réglages de l\'application : clés et valeurs', () => {
  it('clés réglables : les cinq simples (envoi_manuel_actif compris, L6), puis mode et disjoncteur de chaque flux (precision compris) ; jamais mode_cron', () => {
    assert.deepEqual(CLES_REGLABLES, [
      'interrupteur_arret', 'envoi_actif', 'envoi_manuel_actif', 'alertes_actives', 'plafond_envois_passage', ...FLUX.map((f) => `mode_${f}`), ...FLUX.map((f) => `disjoncteur_${f}`),
    ]);
    assert.ok(FLUX.includes('precision') && FLUX.includes('flux_4'));
    assert.ok(!CLES_REGLABLES.includes('mode_cron'));
  });

  it('valeur effective par les fonctions du moteur : absent = position sûre', () => {
    assert.equal(valeurEffective('interrupteur_arret', null), 'non');
    assert.equal(valeurEffective('envoi_actif', null), 'non');
    assert.equal(valeurEffective('alertes_actives', null), 'non');
    assert.equal(valeurEffective('envoi_manuel_actif', null), 'non');
    assert.equal(valeurEffective('envoi_manuel_actif', 'oui'), 'oui');
    assert.equal(valeurEffective('plafond_envois_passage', null), '60');
    assert.equal(valeurEffective('mode_flux_1', null), 'ombre');
    assert.equal(valeurEffective('disjoncteur_precision', null), 'ferme');
    for (const [cle, v] of [['interrupteur_arret', 'Oui'], ['envoi_actif', 'true'], ['envoi_manuel_actif', 'Oui'], ['mode_flux_2', 'envoyer'], ['disjoncteur_flux_3', 'oui'], ['plafond_envois_passage', '0']]) {
      assert.throws(() => valeurEffective(cle!, v!), cle);
    }
  });

  it('valeurs acceptées exactement ; toute autre forme refusée (valeur_invalide), clé hors liste refusée (cle_inconnue)', () => {
    for (const [cle, v] of [
      ['interrupteur_arret', 'oui'], ['interrupteur_arret', 'non'], ['envoi_actif', 'oui'], ['envoi_manuel_actif', 'oui'], ['envoi_manuel_actif', 'non'], ['alertes_actives', 'non'], ['plafond_envois_passage', '1'],
      ['plafond_envois_passage', '9999'], ['mode_flux_4', 'envoi'], ['mode_precision', 'brouillon'], ['disjoncteur_flux_1', 'ouvert'],
    ] as const) assert.equal(validerReglage(cle, v), v);
    for (const [cle, v] of [
      ['interrupteur_arret', ''], ['interrupteur_arret', 'OUI'], ['envoi_actif', ' oui'], ['plafond_envois_passage', '060'], ['plafond_envois_passage', '0'],
      ['plafond_envois_passage', '10000'], ['plafond_envois_passage', '1.5'], ['mode_flux_1', 'planifie'], ['disjoncteur_flux_1', 'ferme '],
    ] as const) assert.throws(() => validerReglage(cle, v), refus('valeur_invalide'), `${cle}=${v}`);
    for (const cle of ['mode_cron', 'alertes_destinataires', 'mode_flux_9', 'disjoncteur_flux_', 'mode_', 'parametres']) {
      assert.throws(() => validerReglage(cle, 'oui'), refus('cle_inconnue'), cle);
    }
  });
});

describe('sens de sûreté : ce qui arrête est permis à tous, ce qui peut faire partir des envois est réservé', () => {
  it('table exhaustive des valeurs cibles', () => {
    const cas: [string, string | null, string, 'arret' | 'depart'][] = [
      ['interrupteur_arret', null, 'oui', 'arret'], ['interrupteur_arret', 'oui', 'non', 'depart'],
      ['envoi_actif', 'oui', 'non', 'arret'], ['envoi_actif', null, 'oui', 'depart'],
      ['envoi_manuel_actif', 'oui', 'non', 'arret'], ['envoi_manuel_actif', null, 'oui', 'depart'],
      ['alertes_actives', 'oui', 'non', 'arret'], ['alertes_actives', null, 'oui', 'depart'],
      ['plafond_envois_passage', null, '59', 'arret'], ['plafond_envois_passage', null, '61', 'depart'], ['plafond_envois_passage', '10', '9', 'arret'],
      ['plafond_envois_passage', '10', '11', 'depart'], ['plafond_envois_passage', 'illisible', '1', 'depart'],
    ];
    for (const f of FLUX) {
      cas.push([`mode_${f}`, 'envoi', 'ombre', 'arret'], [`mode_${f}`, null, 'brouillon', 'depart'], [`mode_${f}`, null, 'envoi', 'depart']);
      cas.push([`mode_${f}`, 'envoi', 'brouillon', 'depart']); // lecture littérale : un mode à brouillon reste réservé
      cas.push([`disjoncteur_${f}`, null, 'ouvert', 'arret'], [`disjoncteur_${f}`, 'ouvert', 'ferme', 'depart']);
    }
    for (const [cle, avant, apres, sens] of cas) assert.equal(sensDuChangement(cle, avant, apres), sens, `${cle} ${avant} → ${apres}`);
    for (const cle of CLES_REGLABLES) assert.ok(cas.some((c) => c[0] === cle), `${cle} couverte`);
  });

  it('refus avant toute écriture : sans confirmation, auteur illisible, valeur ou clé inconnue (aucune base touchée)', async () => {
    const d = { auteur: 'equipe@exemple.test', role: 'admin' as const, cle: 'interrupteur_arret', valeur: 'oui', confirme: true, verifie: false };
    await assert.rejects(changerReglage(sansBase, { ...d, confirme: false }), refus('confirmation_requise'));
    await assert.rejects(changerReglage(sansBase, { ...d, auteur: 'pas une adresse' }), refus('auteur_invalide'));
    await assert.rejects(changerReglage(sansBase, { ...d, valeur: 'peut-etre' }), refus('valeur_invalide'));
    await assert.rejects(changerReglage(sansBase, { ...d, cle: 'mode_cron', valeur: 'envoi' }), refus('cle_inconnue'));
  });

  it('le rôle et la case §8.4 sont jugés dans la transaction, après la relecture de l\'avant sous verrou (texte du module)', () => {
    const source = readFileSync(new URL('./reglages.ts', import.meta.url), 'utf8');
    const corps = source.slice(source.indexOf('export async function changerReglage('), source.indexOf('// --- Passage lancé'));
    const ordre = ['db.transaction(', 'pg_advisory_xact_lock', 'requeteParametre(tx', "=== 'depart') && d.role !== 'admin'", "throw new RefusReglage('verification_requise')",
      'requeteEcrireParametre(tx', 'requeteEcrireAlerte(tx', 'tx.insert(journalReglages)'];
    const positions = ordre.map((m) => corps.indexOf(m));
    assert.ok(positions.every((p) => p > 0), JSON.stringify(positions));
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  });
});

// Fausse base transactionnelle : l'avant relu est `avant` (null = absent), chaque insertion est notée. Elle joue le vrai changerReglage
// jusqu'aux refus jugés dans la transaction (rôle, case §8.4), que les refus « avant la base » ci-dessus n'atteignent pas.
function baseFactice(avant: string | null) {
  const insertions: string[] = [];
  const tx = {
    execute: async () => [],
    select: () => ({ from: () => ({ where: async () => (avant === null ? [] : [{ valeur: avant }]) }) }),
    insert: () => ({
      values: (v: unknown) => {
        insertions.push(JSON.stringify(v));
        return Object.assign(Promise.resolve([]), { onConflictDoUpdate: async () => [], returning: async () => [{ id: 1 }] });
      },
    }),
  };
  const base = { transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as Db;
  return { base, insertions };
}

describe('changerReglage dans la transaction : rôle et case §8.4 (comportement)', () => {
  const d = { auteur: 'equipe@exemple.test', role: 'equipe' as const, confirme: true, verifie: true };
  const departs: [string, string | null, string][] = [
    ['interrupteur_arret', 'oui', 'non'], ['envoi_actif', 'non', 'oui'], ['envoi_manuel_actif', null, 'oui'], ['alertes_actives', null, 'oui'], ['plafond_envois_passage', '10', '11'],
    ['plafond_envois_passage', null, '61'],
  ];
  for (const f of FLUX) {
    departs.push([`mode_${f}`, null, 'brouillon'], [`mode_${f}`, 'ombre', 'envoi'], [`mode_${f}`, 'envoi', 'brouillon'], [`disjoncteur_${f}`, 'ouvert', 'ferme']);
  }

  it('équipe : tout départ est refusé (reserve_admin) sans aucune écriture', async () => {
    for (const [cle, avant, valeur] of departs) {
      const { base, insertions } = baseFactice(avant);
      await assert.rejects(changerReglage(base, { ...d, cle, valeur }), refus('reserve_admin'), `${cle} ${avant} → ${valeur}`);
      assert.deepEqual(insertions, [], cle);
    }
  });

  it('équipe : un arrêt est écrit avec sa ligne de journal ; admin : un départ aussi', async () => {
    for (const [cle, avant, valeur, role] of [
      ['interrupteur_arret', null, 'oui', 'equipe'], ['envoi_manuel_actif', 'oui', 'non', 'equipe'], ['mode_flux_1', 'envoi', 'ombre', 'equipe'], ['disjoncteur_flux_2', null, 'ouvert', 'equipe'],
      ['plafond_envois_passage', null, '59', 'equipe'], ['envoi_actif', null, 'oui', 'admin'], ['envoi_manuel_actif', null, 'oui', 'admin'], ['mode_flux_3', null, 'envoi', 'admin'],
    ] as const) {
      const { base, insertions } = baseFactice(avant);
      assert.deepEqual(await changerReglage(base, { ...d, role, cle, valeur }), { issue: 'change', avant, apres: valeur }, cle);
      assert.ok(insertions.some((i) => i.includes('"auteur":"equipe@exemple.test"') && i.includes(`"cle":"${cle}"`)), `${cle} journalisé`);
    }
  });

  it('admin : fermer un disjoncteur sans la case §8.4 est refusé (verification_requise) sans écriture ; avec, le motif est journalisé', async () => {
    for (const f of FLUX) {
      const sans = baseFactice('ouvert');
      await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle: `disjoncteur_${f}`, valeur: 'ferme', verifie: false }), refus('verification_requise'), f);
      assert.deepEqual(sans.insertions, [], f);
      const avec = baseFactice('ouvert');
      await changerReglage(avec.base, { ...d, role: 'admin', cle: `disjoncteur_${f}`, valeur: 'ferme', verifie: true });
      assert.ok(avec.insertions.some((i) => i.includes(`"motif":"${MOTIF_VERIFICATIONS}"`)), f);
    }
  });

  it('valeur illisible en base : l\'équipe ne la remplace pas, même par un arrêt (la corriger peut lever l\'arrêt global), sauf par l\'interrupteur à oui', async () => {
    for (const [cle, avant, valeur] of [
      ['mode_flux_2', 'Envoi', 'ombre'], ['envoi_actif', 'Oui', 'non'], ['envoi_manuel_actif', 'Oui', 'non'], ['alertes_actives', 'true', 'non'], ['disjoncteur_flux_1', 'oui', 'ouvert'],
      ['plafond_envois_passage', '0', '1'], ['interrupteur_arret', 'Oui', 'non'],
    ] as const) {
      const equipe = baseFactice(avant);
      await assert.rejects(changerReglage(equipe.base, { ...d, cle, valeur }), refus('reserve_admin'), `${cle} ${avant} → ${valeur}`);
      assert.deepEqual(equipe.insertions, [], cle);
      const admin = baseFactice(avant);
      assert.equal((await changerReglage(admin.base, { ...d, role: 'admin', cle, valeur })).issue, 'change', `admin ${cle}`);
    }
    assert.equal((await changerReglage(baseFactice('Oui').base, { ...d, cle: 'interrupteur_arret', valeur: 'oui' })).issue, 'change');
  });
});

describe('rôle (ADRESSES_ADMIN)', () => {
  it('admin : autorisée ET dans ADRESSES_ADMIN, casse et espaces ignorés ; non autorisée : aucun rôle ; liste absente ou vide : personne', () => {
    const admins = ' Simon@Exemple.test ,autre@exemple.test';
    assert.equal(roleDe('SIMON@exemple.test ', true, admins), 'admin');
    assert.equal(roleDe('equipe@exemple.test', true, admins), 'equipe');
    assert.equal(roleDe('simon@exemple.test', false, admins), null);
    for (const v of [undefined, '', ' , ,']) assert.equal(roleDe('simon@exemple.test', true, v), 'equipe', String(v));
    assert.equal(roleDe('', true, ','), 'equipe');
  });
});

describe('passage lancé : journal', () => {
  it('admin seulement, le seul mode courant (lot L7a : jamais ombre, brouillon, envoi, planifie, manuels ni fil), avant toute base', async () => {
    assert.deepEqual([...MODES_LANCEMENT], ['courant']);
    await assert.rejects(journaliserLancement(sansBase, { auteur: 'equipe@exemple.test', role: 'equipe', mode: 'courant' }), refus('reserve_admin'));
    for (const mode of ['ombre', 'brouillon', 'envoi', 'planifie', 'manuels', 'fil']) {
      await assert.rejects(journaliserLancement(sansBase, { auteur: 'admin@exemple.test', role: 'admin', mode }), refus('valeur_invalide'), mode);
    }
    await assert.rejects(noterIssueLancement(sansBase, 1, 'refus_HTTP 401' as 'ambigu'), refus('valeur_invalide'));
  });

  it('lancement par l\'envoi manuel (lot L6) : auteur invalide refusé avant la base ; ligne journalisée avant = envoi_manuel, après = manuels, motif demande', async () => {
    await assert.rejects(journaliserLancementManuel(sansBase, { auteur: 'pas une adresse' }), refus('auteur_invalide'));
    await assert.rejects(journaliserLancementManuel(sansBase, { auteur: `${'a'.repeat(200)}@exemple.test` }), refus('auteur_invalide'));
    const lignes: Record<string, unknown>[] = [];
    const fausse = { insert: () => ({ values: (v: Record<string, unknown>) => { lignes.push(v); return { returning: async () => [{ id: 42 }] }; } }) } as unknown as Db;
    assert.equal(await journaliserLancementManuel(fausse, { auteur: ' Membre@Exemple.test ' }), 42);
    assert.equal(lignes.length, 1);
    assert.deepEqual([lignes[0]!.auteur, lignes[0]!.avant, lignes[0]!.apres, lignes[0]!.motif], ['membre@exemple.test', 'envoi_manuel', 'manuels', 'demande']);
  });

  it('lot L7a, relance d\'un fil : admin seulement, fil de 16 caractères hexadécimaux, avant toute base ; journal avant = empreinte du fil (jamais l\'id ni une adresse), après = fil', async () => {
    const ID = '18c2a3b4d5e6f708';
    await assert.rejects(journaliserRelanceFil(sansBase, { auteur: 'equipe@exemple.test', role: 'equipe', filId: ID }), refus('reserve_admin'));
    for (const filId of ['', '18C2A3B4D5E6F708', '18c2a3b4d5e6f70', `${ID}0`, 'cliente@exemple.test']) {
      await assert.rejects(journaliserRelanceFil(sansBase, { auteur: 'admin@exemple.test', role: 'admin', filId }), refus('valeur_invalide'), filId);
    }
    const lignes: Record<string, unknown>[] = [];
    const fausse = { insert: () => ({ values: (v: Record<string, unknown>) => { lignes.push(v); return { returning: async () => [{ id: 9 }] }; } }) } as unknown as Db;
    assert.equal(await journaliserRelanceFil(fausse, { auteur: 'Admin@Exemple.test', role: 'admin', filId: ID }), 9);
    assert.deepEqual(lignes, [{ auteur: 'admin@exemple.test', cle: CLE_RELANCE_FIL, avant: empreinteFil(ID), apres: 'fil', motif: 'demande' }]);
    assert.match(String(lignes[0]!.avant), /^[0-9a-f]{16}$/);
    assert.notEqual(lignes[0]!.avant, ID);
  });

  it('lot L7a, levée d\'un envoi manuel incertain : admin seulement, vérification déclarée exigée, refus avant toute base', async () => {
    await assert.rejects(leverBlocageManuel(sansBase, { auteur: 'equipe@exemple.test', role: 'equipe', id: 1, dossierId: 1, verifie: true }), refus('reserve_admin'));
    await assert.rejects(leverBlocageManuel(sansBase, { auteur: 'admin@exemple.test', role: 'admin', id: 1, dossierId: 1, verifie: false }), refus('verification_requise'));
    assert.equal(CLE_LEVEE_MANUEL, 'envoi_manuel_leve');
  });

  it('lectures : réglages par clés exactes, journal le plus récent d\'abord', () => {
    const q = requeteReglagesReglables(db).toSQL();
    assert.deepEqual(q.params, [...CLES_REGLABLES]);
    assert.match(requeteJournal(db, 50).toSQL().sql, /from "journal_reglages" order by "journal_reglages"\."id" desc limit \$1$/);
  });
});

describe('migration 0012 : additive', () => {
  it('deux tables neuves et un index, rien de modifié ni de supprimé ; aucune colonne de donnée personnelle', () => {
    const sql = readFileSync(new URL('./migrations/0012_reglages_et_futurlog.sql', import.meta.url), 'utf8');
    const ordres = sql.split('--> statement-breakpoint').map((o) => o.trim().split(/\s+/).slice(0, 3).join(' '));
    assert.deepEqual(ordres, ['CREATE TABLE "etats_futurlog"', 'CREATE TABLE "journal_reglages"', 'CREATE INDEX "journal_reglages_le"']);
    assert.doesNotMatch(sql, /\b(ALTER|DROP|DELETE|UPDATE)\b/);
    assert.deepEqual([...sql.matchAll(/^\s+"([a-z_]+)" /gm)].map((m) => m[1]), ['commande', 'expeditions', 'vu_le', 'id', 'le', 'auteur', 'cle', 'avant', 'apres', 'motif']);
  });
});
