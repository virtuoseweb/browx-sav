// Réglage « conversations rejouées par passage » (store/ombre-fils.ts) : valeur de départ unique, bornes, illisible, validation par le magasin des
// réglages (valeurs refusées, administration seule), lecture par le job. Sans base : fausses bases de requête.
// Mutants attendus : borne haute 101 ou 99, borne basse 0, absent qui vaut autre chose que la valeur de départ, illisible qui retombe sur la valeur de
// départ, plafond de simulations qui n'est pas le double, réglage absent de CLES_REGLABLES, équipe autorisée à le changer : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Db } from './db.ts';
import {
  CLE_FILS_REJOUES, OMBRE_FILS_DEPART, OMBRE_FILS_MAX, OMBRE_FILS_MIN, lireOmbreFils, ombreFilsDeValeur, simulationsDeFils,
} from './ombre-fils.ts';
import { CLES_REGLABLES, RefusReglage, changerReglage, validerReglage, valeurEffective } from './reglages.ts';

const refus = (code: string) => (e: unknown) => e instanceof RefusReglage && e.code === code;
const baseLue = (valeur: string | null) => ({ select: () => ({ from: () => ({ where: async () => (valeur === null ? [] : [{ valeur }]) }) }) }) as unknown as Db;
const baseQuiLeve = { select: () => { throw new Error('connexion perdue'); } } as unknown as Db;

describe(`réglage ${CLE_FILS_REJOUES}`, () => {
  it('absent = valeur de départ ; bornes 1 à 100 ; tout le reste illisible (lève)', () => {
    assert.equal(ombreFilsDeValeur(null), OMBRE_FILS_DEPART);
    assert.deepEqual([OMBRE_FILS_MIN, OMBRE_FILS_MAX], [1, 100]);
    for (const [v, n] of [['1', 1], ['6', 6], ['70', 70], ['99', 99], ['100', 100]] as const) assert.equal(ombreFilsDeValeur(v), n);
    for (const v of ['0', '101', '-1', '06', '070', '7.5', '70 ', ' 70', 'soixante', '', '1000', 'Infinity', '1e2']) assert.throws(() => ombreFilsDeValeur(v), /valeur invalide/, JSON.stringify(v));
  });

  it('plafond de simulations : deux par conversation, sans constante séparée', () => {
    for (const n of [1, 6, 70, 100]) assert.equal(simulationsDeFils(n), 2 * n);
  });

  it('réglable depuis l\'application : valeur effective, validation du magasin (valeur refusée = valeur_invalide)', () => {
    assert.ok(CLES_REGLABLES.includes(CLE_FILS_REJOUES));
    assert.equal(valeurEffective(CLE_FILS_REJOUES, null), String(OMBRE_FILS_DEPART), 'la page affiche la valeur en vigueur, départ compris');
    assert.equal(valeurEffective(CLE_FILS_REJOUES, '70'), '70');
    assert.throws(() => valeurEffective(CLE_FILS_REJOUES, '0'));
    assert.equal(validerReglage(CLE_FILS_REJOUES, '70'), '70');
    for (const v of ['0', '101', '', '06', '70 ', 'abc', '-5', '7.5']) assert.throws(() => validerReglage(CLE_FILS_REJOUES, v), refus('valeur_invalide'), JSON.stringify(v));
    assert.equal(validerReglage(CLE_FILS_REJOUES, '1'), '1');
    assert.equal(validerReglage(CLE_FILS_REJOUES, '100'), '100');
  });

  it('équipe : refusé dans les deux sens, avant la base ; valeur hors bornes refusée avant le droit', async () => {
    const d = { auteur: 'equipe@exemple.test', role: 'equipe' as const, cle: CLE_FILS_REJOUES, confirme: true, verifie: false };
    const sansEcriture = { transaction: async (cb: (t: unknown) => Promise<unknown>) => cb({
      execute: async () => [], select: () => ({ from: () => ({ where: async () => [{ valeur: '30' }] }) }),
      insert: () => { throw new Error('aucune écriture'); },
    }) } as unknown as Db;
    for (const valeur of ['70', '5']) await assert.rejects(changerReglage(sansEcriture, { ...d, valeur }), refus('reserve_admin'), valeur);
    await assert.rejects(changerReglage(sansEcriture, { ...d, valeur: '101' }), refus('valeur_invalide'));
    await assert.rejects(changerReglage(sansEcriture, { ...d, valeur: '70', confirme: false }), refus('confirmation_requise'));
  });

  it('administration : écrit la valeur et la journalise (avant, après)', async () => {
    const insertions: string[] = [];
    const tx = {
      execute: async () => [], select: () => ({ from: () => ({ where: async () => [] }) }),
      insert: () => ({ values: (v: unknown) => { insertions.push(JSON.stringify(v)); return Object.assign(Promise.resolve([]), { onConflictDoUpdate: async () => [], returning: async () => [{ id: 1 }] }); } }),
    };
    const base = { transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as Db;
    const r = await changerReglage(base, { auteur: 'admin@exemple.test', role: 'admin', cle: CLE_FILS_REJOUES, valeur: '70', confirme: true, verifie: false });
    assert.deepEqual(r, { issue: 'change', avant: null, apres: '70' });
    assert.ok(insertions.some((i) => i.includes(`"cle":"${CLE_FILS_REJOUES}"`) && i.includes('"apres":"70"')));
    // Valeur déjà en vigueur (départ) : aucun changement.
    const memeDepart = await changerReglage(base, { auteur: 'admin@exemple.test', role: 'admin', cle: CLE_FILS_REJOUES, valeur: String(OMBRE_FILS_DEPART), confirme: true, verifie: false });
    assert.deepEqual(memeDepart, { issue: 'inchange' });
  });

  it('lecture par le job : absente = départ, 70 = 70, illisible ou lecture en échec = erreur (jamais un nombre supposé)', async () => {
    assert.equal(await lireOmbreFils(baseLue(null)), OMBRE_FILS_DEPART);
    assert.equal(await lireOmbreFils(baseLue('70')), 70);
    await assert.rejects(lireOmbreFils(baseLue('plein')), /valeur invalide/);
    await assert.rejects(lireOmbreFils(baseLue('101')), /valeur invalide/);
    await assert.rejects(lireOmbreFils(baseQuiLeve), /connexion perdue/);
  });
});
