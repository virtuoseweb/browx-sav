// Migration 0093 (ETIQ-FICHE-1218, étiquette d'une information choisie par l'équipe) : fichier et journal sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : candidates selon l'étiquette, version écrite, choix gardé après une relecture Shopify, valeurs refusées.
// Données synthétiques.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ETIQUETTES_INFORMATION, MOTIFS_VERSION, etiquetteEffective } from '../core/connaissance-controle.ts';
import {
  candidateDe, candidates, candidatesParIds, creerInformation, etiquetterInformation, historiqueInformation, lireInformation, listerInformations, RefusConnaissance,
  relireFiche, verifierInformation,
} from './connaissance.ts';
import type { FicheLue } from './connaissance.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const SQL = readFileSync(new URL('./migrations/0093_etiquette_information.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const listeDe = (contrainte: string): string[] => {
  const m = new RegExp(`"${contrainte}" CHECK \\((?:"etiquette" is null or )?"\\w+" in \\(([^)]*)\\)`).exec(SQL);
  return [...(m?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MYRIAM = 'myriam@exemple.test';
const LU = '2026-12-18T10:00:00.000Z';
const ZOLA = 'Crème régénérante pour sourcils, apaise les rougeurs et les irritations après une épilation.';
const fiche = (produitId: number, description = ZOLA): FicheLue => ({
  produitId, sujet: 'Sérum', produitTitre: `Crème test ${produitId}`, produitEnLigne: true, question: `Que contient et à quoi sert Crème test ${produitId} ?`,
  reponse: `Marque : Zola. ${description}`, sources: [{ type: 'shopify', url: `https://boutique.exemple.test/products/creme-${produitId}`, titre: `Crème test ${produitId}`, lu_le: LU }],
  empreinteFiche: createHash('sha256').update(description + produitId).digest('hex'),
});

describe('migration 0093 : fichier et journal', () => {
  it('journal à la suite ; listes des CHECK égales aux constantes ; additive', () => {
    const e = JOURNAL.find((x) => x.tag === '0093_etiquette_information');
    assert.equal(e?.idx, 93);
    assert.ok(e!.when > JOURNAL.find((x) => x.idx === 92)!.when);
    assert.deepEqual(listeDe('connaissance_entrees_etiquette'), [...ETIQUETTES_INFORMATION]);
    assert.deepEqual(listeDe('connaissance_versions_etiquette'), [...ETIQUETTES_INFORMATION]);
    assert.deepEqual(listeDe('connaissance_versions_motif'), [...MOTIFS_VERSION]);
    const montee = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n');
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT)\b|DROP (TABLE|COLUMN)/i);
  });

  it('étiquette effective : choix de l’équipe, sinon `sensible`', () => {
    assert.equal(etiquetteEffective({ etiquette: null, sensible: true }), 'equipe');
    assert.equal(etiquetteEffective({ etiquette: null, sensible: false }), 'service');
    assert.equal(etiquetteEffective({ etiquette: 'service', sensible: true }), 'service');
    assert.equal(etiquetteEffective({ etiquette: 'equipe', sensible: false }), 'equipe');
  });
});

describe('étiquette d’une information sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
  });

  const verifiee = async (produitId: number, description?: string) => {
    assert.equal(await relireFiche(base.db, fiche(produitId, description)), 'creee');
    const [e] = (await listerInformations(base.db, { limite: 5, produitId })).lignes;
    return verifierInformation(base.db, { id: e!.id, empreinteVue: e!.empreinte, versionVue: e!.version, auteur: MYRIAM });
  };
  const ids = async (produitIds: number[]) => (await candidates(base.db, { mots: [], produitIds, jeu: 'confirme' })).map((c) => c.id);

  it('fiche santé vérifiée : exclue sans choix ; « service » la rend candidate (confiée au service) ; « équipe » l’exclut de nouveau', async () => {
    const z = await verifiee(1);
    assert.equal(z.sensible, true);
    assert.equal(z.etiquette, null);
    assert.deepEqual(await ids([1]), []);
    const s = await etiquetterInformation(base.db, { id: z.id, empreinteVue: z.empreinte, versionVue: z.version, auteur: MYRIAM, etiquette: 'service' });
    assert.deepEqual([s.etiquette, s.etat, s.version, s.reponse], ['service', 'verifiee', z.version + 1, z.reponse]);
    assert.deepEqual(await ids([1]), [z.id]);
    assert.deepEqual(await candidatesParIds(base.db, [z.id], 'auto'), [z.id]);
    assert.equal(candidateDe((await lireInformation(base.db, z.id))!).confieeAuService, true);
    const q = await etiquetterInformation(base.db, { id: s.id, empreinteVue: s.empreinte, versionVue: s.version, auteur: MYRIAM, etiquette: 'equipe' });
    assert.deepEqual(await ids([1]), []);
    assert.equal(candidateDe(q).confieeAuService, undefined);
    const h = await historiqueInformation(base.db, z.id);
    assert.deepEqual(h.slice(0, 2).map((v) => [v.motif, v.etiquette]), [['etiquette', 'equipe'], ['etiquette', 'service']]);
  });

  it('fiche ordinaire vérifiée : candidate sans choix ; « équipe » l’exclut', async () => {
    const k = await verifiee(2, 'Kit de 10 pads.');
    assert.equal(k.sensible, false);
    assert.deepEqual(await ids([2]), [k.id]);
    await etiquetterInformation(base.db, { id: k.id, empreinteVue: k.empreinte, versionVue: k.version, auteur: MYRIAM, etiquette: 'equipe' });
    assert.deepEqual(await ids([2]), []);
  });

  // BASE-NON-VALIDEE-1221 : une fiche Shopify « À vérifier » est candidate ; la condition gardée ici est « hors ligne ».
  it('« service » ne lève pas les autres conditions : une fiche hors ligne reste hors des candidates', async () => {
    assert.equal(await relireFiche(base.db, { ...fiche(3), produitEnLigne: false }), 'creee');
    const [e] = (await listerInformations(base.db, { limite: 5, produitId: 3 })).lignes;
    await etiquetterInformation(base.db, { id: e!.id, empreinteVue: e!.empreinte, versionVue: e!.version, auteur: MYRIAM, etiquette: 'service' });
    assert.deepEqual(await ids([3]), []);
  });

  it('choix gardé après une relecture Shopify du texte ; geste refusé au service, sur valeur inconnue et sur version périmée', async () => {
    const z = await verifiee(4);
    const s = await etiquetterInformation(base.db, { id: z.id, empreinteVue: z.empreinte, versionVue: z.version, auteur: MYRIAM, etiquette: 'service' });
    assert.equal(await relireFiche(base.db, fiche(4, `${ZOLA} Nouvelle formule.`)), 'relue');
    assert.equal((await lireInformation(base.db, z.id))!.etiquette, 'service');
    await assert.rejects(etiquetterInformation(base.db, { id: z.id, empreinteVue: null, auteur: 'service', etiquette: 'equipe' }),
      (e) => e instanceof RefusConnaissance && e.code === 'auteur_invalide');
    await assert.rejects(etiquetterInformation(base.db, { id: z.id, empreinteVue: null, auteur: MYRIAM, etiquette: 'autre' as 'equipe' }),
      (e) => e instanceof RefusConnaissance);
    await assert.rejects(etiquetterInformation(base.db, { id: z.id, empreinteVue: s.empreinte, versionVue: s.version, auteur: MYRIAM, etiquette: 'equipe' }),
      (e) => e instanceof RefusConnaissance && e.code === 'version_changee');
    await assert.rejects(base.sql`update connaissance_entrees set etiquette = 'autre' where id = ${z.id}`);
  });
});
