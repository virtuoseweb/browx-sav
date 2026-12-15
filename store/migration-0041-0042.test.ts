// Migrations 0041 (usage `moteur` des appels d'IA) et 0042 (validation humaine d'une version de modèle, porte H8), lot 3, tranche 2.
// Fichiers et journal sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : contrainte de forme, usage `moteur`
// accepté, et validerVersion / codesValides par le vrai module (verrou, refus, journal). Données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { MODELE_B } from '../core/classifieurs.ts';
import { lireMd, fichierMessage, empreinteModele } from '../core/modeles.ts';
import { enregistrerAppel } from './appels-ia.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { codesValides, motifValidation, RefusModele, validerVersion } from './modeles.ts';
import * as s from './schema.ts';
import { USAGES_IA } from './schema-appels-ia.ts';

const lire = (nom: string) => readFileSync(new URL(`./migrations/${nom}.sql`, import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const instructions = (f: string) => f.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('migrations 0041 et 0042 : fichiers et journal', () => {
  it('0041 : la liste du CHECK est exactement USAGES_IA (moteur compris)', () => {
    const [, ajout] = instructions(lire('0041_appels_ia_usage_moteur'));
    const liste = [...ajout!.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    // 0050 (base de connaissance) a ajouté « connaissance » et « reponse_base » ; la liste complète est vérifiée par store/migration-0050.test.ts.
    assert.deepEqual(liste, USAGES_IA.filter((u) => u !== 'connaissance' && u !== 'reponse_base' && u !== 'redaction' && u !== 'juge_redaction' && u !== 'suite' && u !== 'recours' && u !== 'marketing_contenu' && u !== 'traduction')); // 0062 : voie C ; 0063 : suites ; 0064 : recours ; 0072 : atelier de contenu
    assert.ok(liste.includes('moteur'));
  });
  it('0042 : additive (colonnes nulles, sans défaut), une contrainte « les deux ou aucune », retour arrière écrit', () => {
    const montee = instructions(lire('0042_modeles_versions_validation'));
    assert.doesNotMatch(montee.join('\n'), /\b(DROP|RENAME|UPDATE|DELETE|INSERT)\b|NOT NULL|DEFAULT/i);
    assert.equal(montee.length, 3);
    assert.equal(lire('0042_modeles_versions_validation').split('\n').filter((l) => /^--\s+ALTER TABLE .*DROP .*IF EXISTS/.test(l)).length, 3);
  });
  it('journal : idx 41 et 42 à la suite de 0040, dates croissantes', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0041_appels_ia_usage_moteur');
    assert.deepEqual(JOURNAL.slice(i - 1, i + 2).map((x) => [x.idx, x.tag]), [
      [40, '0040_simulations_etat_chaine'], [41, '0041_appels_ia_usage_moteur'], [42, '0042_modeles_versions_validation'],
    ]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when && JOURNAL[i + 1]!.when > JOURNAL[i]!.when);
    assert.ok(JOURNAL.at(-1)!.idx >= 42); // 0043 (tranche 3a) suit
  });
});

describe('migrations 0041 et 0042 sur base jetable : usage moteur, validation humaine', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const T21 = lireMd(fichierMessage('T21'));
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('appels_ia accepte l\'usage moteur ; un usage inconnu reste refusé', async () => {
    const jetons = { inputTokens: 10, outputTokens: 5, cacheCreationTokens: 0, cacheReadTokens: 0 };
    assert.equal(await enregistrerAppel(base.db, { usage: 'moteur', modele: MODELE_B, jetons }, () => {}), true);
    const [l] = await base.sql`select usage from appels_ia where usage = 'moteur'`;
    assert.equal(l?.usage, 'moteur');
    await assert.rejects(base.sql`update appels_ia set usage = 'inconnu' where usage = 'moteur'`);
  });

  it('validerVersion : version active non validée -> validée (journal), une seconde fois inchangée ; codesValides ne lit que l\'active validée ; inactive ou inconnue refusée', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    const ligne = { code: 'T21', contenu: T21, empreinte: empreinteModele(T21), auteur: 'equipe@exemple.test' };
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui') on conflict (cle) do update set valeur = 'oui'`; // porte H8 exigée : depuis le 2026-11-22, absente, un texte de templates/ vaut validé (Simon)
    const [ancienne] = await base.db.insert(s.modelesVersions).values({ ...ligne, active: false }).returning();
    const [active] = await base.db.insert(s.modelesVersions).values({ ...ligne, active: true }).returning();
    assert.deepEqual([...await codesValides(base.db)], []);
    assert.deepEqual(await validerVersion(base.db, { auteur: ' Admin@Exemple.test ', code: 'T21', id: active!.id }), { issue: 'validee' });
    const [v] = await base.sql`select validee_par, validee_le from modeles_versions where id = ${active!.id}`;
    assert.equal(v?.validee_par, 'admin@exemple.test');
    assert.ok(v?.validee_le !== null && !Number.isNaN(new Date(v!.validee_le as string).getTime())); // le client brut rend l'instant en texte
    assert.deepEqual([...await codesValides(base.db)], ['T21']);
    assert.deepEqual(await validerVersion(base.db, { auteur: 'admin@exemple.test', code: 'T21', id: active!.id }), { issue: 'inchange' });
    const journal = await base.sql`select auteur, cle, motif from journal_reglages order by id`;
    assert.deepEqual(journal.map((x) => [x.auteur, x.cle, x.motif]), [['admin@exemple.test', 'modele_T21', motifValidation(active!.id)]]);
    await assert.rejects(validerVersion(base.db, { auteur: 'admin@exemple.test', code: 'T21', id: ancienne!.id }), (e) => e instanceof RefusModele && e.code === 'version_inactive');
    await assert.rejects(validerVersion(base.db, { auteur: 'admin@exemple.test', code: 'T21', id: 999999 }), (e) => e instanceof RefusModele && e.code === 'version_inconnue');
    // Validée puis remplacée par une nouvelle version active : le code n'est plus validé (la nouvelle n'a jamais été relue).
    await base.sql`update modeles_versions set active = false where id = ${active!.id}`;
    await base.db.insert(s.modelesVersions).values({ ...ligne, active: true });
    assert.deepEqual([...await codesValides(base.db)], []);
  });

  it('contrainte : adresse sans instant, ou instant sans adresse, refusés', async () => {
    const ligne = { code: 'T22', contenu: 'x', empreinte: 'e', auteur: 'equipe@exemple.test', active: false };
    await assert.rejects(base.db.insert(s.modelesVersions).values({ ...ligne, valideePar: 'a@exemple.test' }));
    await assert.rejects(base.db.insert(s.modelesVersions).values({ ...ligne, valideeLe: new Date() }));
  });
});
