// Migration 0050 (base de connaissance, lot K0) : fichier et journal sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) :
// retour arrière, coût de la recherche web, magasin par le vrai module (versions dans la même transaction, conflit d'empreinte, `sensible` recalculé,
// fiches Shopify, file des questions sous concurrence, candidates), réglages. Données synthétiques, aucune donnée de cliente.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  CHEMINS_REPONSE, ETATS_INFORMATION, ETATS_QUESTION, ISSUES_REPONSE_BASE, JEUX_REPONSE, MOTIFS_VERSION, ORIGINES_INFORMATION, ORIGINES_QUESTION,
} from '../core/connaissance-controle.ts';
import { MODELE_B } from '../core/classifieurs.ts';
import { enregistrerAppel } from './appels-ia.ts';
import {
  candidates, creerInformation, ecarterInformation, ecrireReponseBase, finirQuestion, historiqueInformation, lireInformation, lireReglagesConnaissance,
  listerInformations, marquerProduitsRetires, modifierInformation, noterQuestion, prendreQuestions, questionsEnAttente, RefusConnaissance, relireFiche,
  retablirInformation, revenirAVersion, verifierInformation, candidatesParIds, informationsRelues, lireReponseBase, reponsePreteDuDossier,
} from './connaissance.ts';
import type { FicheLue } from './connaissance.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { changerReglage, RefusReglage, sensDuChangement, validerReglage, valeurEffective } from './reglages.ts';
import { ORIGINES_ENVOI_MANUEL } from './schema.ts';
import { USAGES_IA } from './schema-appels-ia.ts';

const SQL = readFileSync(new URL('./migrations/0050_connaissance.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const instructions = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const listeDe = (contrainte: string): string[] => {
  const m = new RegExp(`"${contrainte}" CHECK \\([^)]*?in \\(([^)]*)\\)`).exec(instructions.join('\n'));
  return [...(m?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};
// H13 : 0053 pose une clé étrangère envois.reponse_base_id vers reponses_base ; son retour arrière passe d'abord (ordre inverse des migrations).
const retourArriere53 = readFileSync(new URL('./migrations/0053_h13_actions.sql', import.meta.url), 'utf8').split('\n')
  .filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP TABLE|DROP INDEX|CREATE UNIQUE INDEX) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|UPDATE|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MYRIAM = 'myriam@exemple.test';
const LU = '2026-11-19T10:00:00.000Z';

describe('migration 0050 : fichier et journal', () => {
  it('listes des CHECK égales aux constantes TypeScript', () => {
    assert.deepEqual(listeDe('appels_ia_usage'), USAGES_IA.filter((u) => u !== 'redaction' && u !== 'juge_redaction' && u !== 'suite' && u !== 'recours' && u !== 'marketing_contenu' && u !== 'traduction')); // 0062 ajoute les deux usages de la voie C, 0063 `suite`, 0064 `recours`, 0072 `marketing_contenu`
    assert.deepEqual(listeDe('envois_manuels_origine'), [...ORIGINES_ENVOI_MANUEL]);
    assert.deepEqual(listeDe('connaissance_entrees_etat'), [...ETATS_INFORMATION]);
    assert.deepEqual(listeDe('connaissance_entrees_origine'), [...ORIGINES_INFORMATION]);
    assert.deepEqual(listeDe('connaissance_versions_motif'), MOTIFS_VERSION.filter((m) => m !== 'etiquette')); // 0093 ajoute `etiquette`
    assert.deepEqual(listeDe('connaissance_questions_etat'), [...ETATS_QUESTION]);
    assert.deepEqual(listeDe('connaissance_questions_origine'), [...ORIGINES_QUESTION]);
    assert.deepEqual(listeDe('reponses_base_chemin'), [...CHEMINS_REPONSE]);
    assert.deepEqual(listeDe('reponses_base_jeu'), [...JEUX_REPONSE]);
    assert.deepEqual(listeDe('reponses_base_issue'), [...ISSUES_REPONSE_BASE]);
  });

  it('additive hormis les deux CHECK remplacés ; aucune colonne interdite ; retour arrière écrit', () => {
    const montee = instructions.join('\n');
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT)\b|DROP (TABLE|COLUMN)/i);
    const drops = [...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(drops, ['appels_ia_recherches_web', 'appels_ia_usage', 'envois_manuels_origine']);
    assert.doesNotMatch(SQL, /"(texte|corps|body|nom|email|adresse|message_texte|prenom|objet|demandeur)"/);
    assert.equal(retourArriere.filter((l) => l.startsWith('DROP TABLE')).length, 4);
  });

  it('journal : idx 50 à la suite de 0049, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0050_connaissance');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx], ['0049_fiches_remboursement_relecture', 50]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
});

describe('réglages de la base de connaissance (sans base)', () => {
  it('absents = coupés ; geste_reponse_base : coupe, confirme, auto (H13 : plus de refus « non construit ») ; valeur inconnue refusée', () => {
    assert.equal(valeurEffective('geste_reponse_base', null), 'coupe');
    assert.equal(valeurEffective('connaissance_recherche_active', null), 'non');
    assert.equal(valeurEffective('connaissance_recherches_par_execution', null), '20');
    assert.equal(validerReglage('geste_reponse_base', 'confirme'), 'confirme');
    assert.equal(validerReglage('geste_reponse_base', 'auto'), 'auto');
    assert.throws(() => validerReglage('geste_reponse_base', 'Confirme'), (e) => e instanceof RefusReglage && e.code === 'valeur_invalide');
    assert.throws(() => validerReglage('connaissance_recherches_par_execution', '0'), (e) => e instanceof RefusReglage && e.code === 'valeur_invalide');
    assert.equal(validerReglage('connaissance_recherches_par_execution', '100'), '100');
  });
  it('sens : l\'équipe coupe le geste, l\'administration le monte ; connaissance_* : départ à oui', () => {
    assert.equal(sensDuChangement('geste_reponse_base', 'confirme', 'coupe'), 'arret');
    assert.equal(sensDuChangement('geste_reponse_base', null, 'confirme'), 'depart');
    assert.equal(sensDuChangement('connaissance_recherche_active', null, 'oui'), 'depart');
    assert.equal(sensDuChangement('connaissance_ombre_active', 'oui', 'non'), 'arret');
  });
});

const fiche = (produitId: number, description = 'Kit de rehaussement de cils, 10 pads.', enLigne = true): FicheLue => ({
  produitId, sujet: 'Rehaussement', produitTitre: `Kit test ${produitId}`, produitEnLigne: enLigne, question: `Que contient et à quoi sert Kit test ${produitId} ?`,
  reponse: `Marque : Brow.X. ${description}`, sources: [{ type: 'shopify', url: `https://boutique.exemple.test/products/kit-${produitId}`, titre: `Kit test ${produitId}`, lu_le: LU }],
  empreinteFiche: (description + produitId).split('').reduce((h, c) => h + c.charCodeAt(0).toString(16), '').padEnd(64, '0').slice(0, 64),
});

describe('base de connaissance sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let autre: Base;
  before(async () => { base = ouvrir(URL_BASE!); autre = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); await autre?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions, appels_ia, journal_reglages, parametres restart identity cascade`;
  });

  it('retour arrière rejoué dans une transaction annulée : tables et colonne retirées ; 0050 reste en place', async () => {
    await creerInformation(base.db, { origine: 'equipe', sujet: 'Kits', question: 'Combien de pads ?', reponse: 'Dix pads.', sources: [], auteur: MYRIAM });
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of [...retourArriere53, ...retourArriere]) await tx.unsafe(q);
      for (const t of ['connaissance_entrees', 'connaissance_versions', 'connaissance_questions', 'reponses_base']) {
        assert.equal((await tx`select to_regclass(${t}) as r`)[0]!.r, null, t);
      }
      assert.equal((await tx`select count(*)::int as n from information_schema.columns where table_name = 'appels_ia' and column_name = 'recherches_web'`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from connaissance_entrees`)[0]!.n, 1);
  });

  it('coût : 0 jeton et 2 recherches = 0,02 $ ; jetons plus 2 recherches = coût des jetons + 0,02 $ ; usage hors liste refusé', async () => {
    const zero = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
    assert.equal(await enregistrerAppel(base.db, { usage: 'connaissance', modele: MODELE_B, jetons: zero, recherchesWeb: 2 }, () => {}), true);
    const jetons = { inputTokens: 1_000_000, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
    assert.equal(await enregistrerAppel(base.db, { usage: 'connaissance', modele: MODELE_B, jetons, recherchesWeb: 2 }, () => {}), true);
    assert.equal(await enregistrerAppel(base.db, { usage: 'reponse_base', modele: MODELE_B, jetons }, () => {}), true);
    const l = await base.sql`select usage, cout_usd::float8 as c, recherches_web as r from appels_ia order by id`;
    assert.deepEqual(l.map((x) => [x.usage, x.c, x.r]), [['connaissance', 0.02, 2], ['connaissance', 0.12, 2], ['reponse_base', 0.1, 0]]); // MODELE_B = Haiku 5.5 (TOUT-HAIKU-1219) : 1 million d'entrée = 0,10 $
    await assert.rejects(base.sql`update appels_ia set usage = 'inconnu'`);
  });

  it('création, modification, vérification, écart, rétablissement, retour : une version par geste, dans la même transaction', async () => {
    const e = await creerInformation(base.db, { origine: 'equipe', sujet: 'Kits', question: 'Combien de pads ?', reponse: 'Dix pads.', sources: [], auteur: MYRIAM });
    assert.equal(e.etat, 'proposee');
    const m = await modifierInformation(base.db, { id: e.id, empreinteVue: e.empreinte, sujet: 'Kits', question: 'Combien de pads dans le kit ?', reponse: 'Le kit contient dix pads.', sources: [], auteur: MYRIAM });
    const v = await verifierInformation(base.db, { id: m.id, empreinteVue: m.empreinte, auteur: MYRIAM });
    assert.equal(v.etat, 'verifiee');
    assert.equal(v.verifieePar, MYRIAM);
    const x = await ecarterInformation(base.db, { id: v.id, empreinteVue: v.empreinte, auteur: MYRIAM });
    const r = await retablirInformation(base.db, { id: x.id, empreinteVue: x.empreinte, auteur: MYRIAM });
    assert.equal(r.etat, 'proposee');
    const retour = await revenirAVersion(base.db, { id: r.id, version: 1, empreinteVue: r.empreinte, auteur: MYRIAM });
    assert.equal(retour.reponse, 'Dix pads.');
    const h = await historiqueInformation(base.db, e.id);
    assert.deepEqual(h.map((y) => [y.version, y.motif]), [[6, 'retour_version'], [5, 'retablissement'], [4, 'ecart'], [3, 'verification'], [2, 'modification'], [1, 'creation']]);
  });

  it('conflit d\'empreinte : quelqu\'un a modifié entre-temps, rien n\'est écrit', async () => {
    const e = await creerInformation(base.db, { origine: 'equipe', sujet: 'Kits', question: 'Combien de pads ?', reponse: 'Dix pads.', sources: [], auteur: MYRIAM });
    await modifierInformation(base.db, { id: e.id, empreinteVue: e.empreinte, sujet: 'Kits', question: 'Combien ?', reponse: 'Dix.', sources: [], auteur: MYRIAM });
    await assert.rejects(modifierInformation(base.db, { id: e.id, empreinteVue: e.empreinte, sujet: 'Kits', question: 'Autre ?', reponse: 'Autre.', sources: [], auteur: MYRIAM }),
      (err) => err instanceof RefusConnaissance && err.code === 'version_changee');
    assert.equal((await lireInformation(base.db, e.id))!.question, 'Combien ?');
    assert.equal((await historiqueInformation(base.db, e.id)).length, 2);
  });

  it('`sensible` recalculé quelle que soit la saisie ; contrôle refait côté serveur ; recherche web toujours À vérifier', async () => {
    const s = await creerInformation(base.db, { origine: 'equipe', sujet: 'Cils', question: 'Que faire ?', reponse: 'En cas d\'irritation, rincez à l\'eau.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    assert.equal(s.sensible, true);
    const i = await creerInformation(base.db, { origine: 'equipe', sujet: 'Kits', question: 'Que contient le kit ?', reponse: 'Ingrédients : eau, glycérine.', sources: [], auteur: MYRIAM });
    assert.equal(i.sensible, false);
    await assert.rejects(creerInformation(base.db, { origine: 'equipe', sujet: 'Kits', question: 'Commande #15432 ?', reponse: 'Oui.', sources: [], auteur: MYRIAM }),
      (err) => err instanceof RefusConnaissance && err.refus.includes('donnee_personnelle'));
    const w = await creerInformation(base.db, { origine: 'recherche_web', sujet: 'Cils', question: 'Durée de tenue ?', reponse: 'Six semaines.', etat: 'verifiee',
      sources: [{ type: 'web', url: 'https://marque.exemple.test/a', titre: 'Marque', lu_le: LU }], auteur: 'service' });
    assert.equal(w.etat, 'proposee');
  });

  it('fiches : nouvelle, inchangée, relue (vérifiée remise À vérifier), changée après l\'équipe (texte gardé), écartée jamais rétablie, retirée', async () => {
    assert.equal(await relireFiche(base.db, fiche(1)), 'creee');
    assert.equal(await relireFiche(base.db, fiche(1)), 'inchangee');
    const [e1] = (await listerInformations(base.db, { limite: 10, produitId: 1 })).lignes;
    await verifierInformation(base.db, { id: e1!.id, empreinteVue: null, auteur: MYRIAM });
    assert.equal(await relireFiche(base.db, fiche(1, 'Kit de 12 pads.')), 'relue');
    const apres = (await lireInformation(base.db, e1!.id))!;
    assert.equal(apres.etat, 'proposee');
    assert.equal(apres.verifieePar, null);
    assert.equal((await historiqueInformation(base.db, e1!.id))[0]!.motif, 'fiche_relue');

    assert.equal(await relireFiche(base.db, fiche(2)), 'creee');
    const [e2] = (await listerInformations(base.db, { limite: 10, produitId: 2 })).lignes;
    await modifierInformation(base.db, { id: e2!.id, empreinteVue: e2!.empreinte, sujet: 'Rehaussement', question: e2!.question, reponse: 'Texte de l\'équipe.', sources: e2!.sources, auteur: MYRIAM });
    assert.equal(await relireFiche(base.db, fiche(2, 'Nouveau texte.')), 'changee_apres_equipe');
    const g = (await lireInformation(base.db, e2!.id))!;
    assert.equal(g.reponse, 'Texte de l\'équipe.');
    assert.notEqual(g.ficheChangeeLe, null);

    assert.equal(await relireFiche(base.db, fiche(3)), 'creee');
    const [e3] = (await listerInformations(base.db, { limite: 10, produitId: 3 })).lignes;
    await ecarterInformation(base.db, { id: e3!.id, empreinteVue: null, auteur: MYRIAM });
    assert.equal(await relireFiche(base.db, fiche(3, 'Changé.')), 'ecartee_changee');
    assert.equal((await lireInformation(base.db, e3!.id))!.etat, 'ecartee');

    assert.equal(await marquerProduitsRetires(base.db, [1, 2], new Date()), 1);
    assert.notEqual((await lireInformation(base.db, e3!.id))!.produitRetireLe, null);
    assert.equal(await relireFiche(base.db, fiche(4, 'Description avec 12345 chiffres.')), 'refusee');
  });

  it('candidates : vérifiées seules (jeu confirme et auto) ; une fiche Shopify « À vérifier » jamais, jamais sensible, écartée, web À vérifier, retirée ni hors ligne', async () => {
    await relireFiche(base.db, fiche(10, 'Kit coréen de rehaussement.'));
    await relireFiche(base.db, fiche(11, 'Kit coréen hors ligne.', false));
    const web = await creerInformation(base.db, { origine: 'recherche_web', sujet: 'Cils', question: 'Kit coréen tenue ?', reponse: 'Kit coréen : six semaines.',
      sources: [{ type: 'web', url: 'https://marque.exemple.test/a', titre: 'Marque', lu_le: LU }], auteur: 'service' });
    const sens = await creerInformation(base.db, { origine: 'equipe', sujet: 'Cils', question: 'Kit coréen et irritation ?', reponse: 'En cas d\'irritation, rincez.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    const ok = await creerInformation(base.db, { origine: 'equipe', sujet: 'Cils', question: 'Kit coréen : combien de pads ?', reponse: 'Kit coréen : dix pads.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    const c = await candidates(base.db, { mots: ['kit', 'coreen'], produitIds: [], jeu: 'confirme' });
    const ids = c.map((x) => x.id).sort();
    assert.ok(ids.includes(ok.id));
    assert.ok(!ids.includes(web.id) && !ids.includes(sens.id));
    assert.equal(c.filter((x) => x.produitId === 11).length, 0);
    // BASE-NON-VALIDEE-1221 (Brow.X, 2026-12-19 et réunion du 2026-12-21) : une fiche Shopify « À vérifier » est candidate.
    assert.equal(c.filter((x) => x.produitId === 10).length, 1, 'fiche Shopify « À vérifier » : candidate');
    const [f10] = (await listerInformations(base.db, { produitId: 10, limite: 5 })).lignes;
    const auto = await candidates(base.db, { mots: ['kit', 'coreen'], produitIds: [10], jeu: 'auto' });
    assert.deepEqual(auto.map((x) => x.id).sort((a, b) => a - b), [ok.id, f10!.id].sort((a, b) => a - b));
    // Vérifiée par l'équipe, elle reste candidate (confirme et auto).
    await verifierInformation(base.db, { id: f10!.id, empreinteVue: f10!.empreinte, auteur: MYRIAM });
    for (const jeu of ['confirme', 'auto'] as const) {
      const v = await candidates(base.db, { mots: ['kit', 'coreen'], produitIds: [10], jeu });
      assert.deepEqual(v.map((x) => x.id).sort((a, b) => a - b), [ok.id, f10!.id].sort((a, b) => a - b), jeu);
    }
  });

  it('candidates relues par id (réponse déjà prête) : même règle que la recherche ; À vérifier (web ou fiche Shopify), rétablie ou sensible jamais', async () => {
    const web = await creerInformation(base.db, { origine: 'recherche_web', sujet: 'Cils', question: 'Brosse fournie ?', reponse: 'Une brosse est fournie.',
      sources: [{ type: 'web', url: 'https://marque.exemple.test/b', titre: 'Marque', lu_le: LU }], auteur: 'service' });
    const sens = await creerInformation(base.db, { origine: 'equipe', sujet: 'Cils', question: 'Brosse et irritation ?', reponse: 'En cas d\'irritation, rincez.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    const ok = await creerInformation(base.db, { origine: 'equipe', sujet: 'Cils', question: 'Brosse lavable ?', reponse: 'La brosse se lave.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    const rendue = await creerInformation(base.db, { origine: 'equipe', sujet: 'Cils', question: 'Brosse rangée ?', reponse: 'Rangez la brosse.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    const e1 = await ecarterInformation(base.db, { id: rendue.id, empreinteVue: rendue.empreinte, auteur: MYRIAM });
    await retablirInformation(base.db, { id: rendue.id, empreinteVue: e1.empreinte, auteur: MYRIAM });
    await relireFiche(base.db, fiche(12, 'Brosse en nylon.'));
    const [f] = (await listerInformations(base.db, { produitId: 12, limite: 5 })).lignes;
    const ids = [web.id, sens.id, ok.id, rendue.id, f!.id];
    // BASE-NON-VALIDEE-1221 : « À vérifier » d'une fiche Shopify ou d'une fiche rétablie par une personne : candidate ; web « À vérifier » et sensible : jamais.
    const attendues = [ok.id, rendue.id, f!.id].sort((a, b) => a - b);
    assert.deepEqual((await candidatesParIds(base.db, ids, 'confirme')).sort((a, b) => a - b), attendues);
    assert.deepEqual((await candidatesParIds(base.db, ids, 'auto')).sort((a, b) => a - b), attendues);
    assert.deepEqual(await candidatesParIds(base.db, [], 'confirme'), []);
    const relues = await informationsRelues(base.db, ids, 'confirme');
    assert.deepEqual(relues.filter((x) => x.candidate).map((x) => x.id).sort((a, b) => a - b), attendues);
    assert.equal(relues.find((x) => x.id === web.id)?.candidate, false);
    // Vérifiée par l'équipe, la même fiche Shopify reste candidate (confirme et auto).
    await verifierInformation(base.db, { id: f!.id, empreinteVue: f!.empreinte, auteur: MYRIAM });
    for (const jeu of ['confirme', 'auto'] as const) assert.deepEqual((await candidatesParIds(base.db, ids, jeu)).sort((a, b) => a - b), attendues, jeu);
    assert.equal(relues.find((x) => x.id === web.id)?.etat, 'proposee');
  });

  it('file : question dédoublonnée ; prise sous concurrence (deux connexions) sans doublon ; en cours depuis plus d\'une heure reprise ; deux essais puis sans résultat', async () => {
    const a = await noterQuestion(base.db, { question: 'Combien de pads dans le kit ?', produitId: null, origine: 'ombre' });
    assert.equal(await noterQuestion(base.db, { question: 'combien de PADS dans le kit ?', produitId: null, origine: 'passage' }), a);
    for (let i = 0; i < 5; i++) await noterQuestion(base.db, { question: `Question type ${'abcdefg'[i]} ?`, produitId: null, origine: 'equipe' });
    const t0 = new Date();
    const [p1, p2] = await Promise.all([prendreQuestions(base.db, 4, t0), prendreQuestions(autre.db, 4, t0)]);
    const pris = [...p1, ...p2].map((q) => q.id);
    assert.equal(new Set(pris).size, pris.length);
    assert.equal(pris.length, 6);
    assert.deepEqual(await prendreQuestions(base.db, 4, t0), []);
    const plusTard = new Date(t0.getTime() + 2 * 3_600_000);
    assert.equal((await prendreQuestions(base.db, 10, plusTard)).length, 6);
    await finirQuestion(base.db, { id: a, issue: 'rien_trouve' });
    let q = (await questionsEnAttente(base.db, 20)).find((x) => x.id === a)!;
    assert.deepEqual([q.etat, q.essais], ['a_chercher', 1]);
    await finirQuestion(base.db, { id: a, issue: 'rien_trouve' });
    q = (await questionsEnAttente(base.db, 20)).find((x) => x.id === a)!;
    assert.deepEqual([q.etat, q.essais], ['sans_resultat', 2]);
  });

  it('prise concurrente réelle : la première transaction tient ses lignes, la seconde les saute (SKIP LOCKED)', async () => {
    for (let i = 0; i < 3; i++) await noterQuestion(base.db, { question: `Concurrence ${'xyz'[i]} ?`, produitId: null, origine: 'equipe' });
    let libere!: () => void;
    const tenue = new Promise<void>((r) => { libere = r; });
    const premiere = base.sql.begin(async (tx) => {
      await tx`select id from connaissance_questions where etat = 'a_chercher' order by id limit 2 for update skip locked`;
      await tenue;
    });
    await new Promise((r) => setTimeout(r, 100));
    const seconde = await prendreQuestions(autre.db, 3, new Date());
    libere();
    await premiere;
    assert.equal(seconde.length, 1);
  });

  it('réponses de la base : une ligne par simulation (clé du fil) ; gabarit refusé hors issue ok ; demandes distinctes comptées', async () => {
    const q = await noterQuestion(base.db, { question: 'Tenue du kit ?', produitId: null, origine: 'ombre' });
    const sim = { filId: 'f'.repeat(16), rang: 1, versionOmbre: 'v1' };
    const a = await ecrireReponseBase(base.db, { chemin: 'ombre', jeu: 'confirme', issue: 'non_couverte', simulation: sim, questionId: q });
    assert.equal(await ecrireReponseBase(base.db, { chemin: 'ombre', jeu: 'confirme', issue: 'non_couverte', simulation: sim, questionId: q }), a);
    await ecrireReponseBase(base.db, { chemin: 'ombre', jeu: 'confirme', issue: 'non_couverte', simulation: { ...sim, versionOmbre: 'v2' }, questionId: q });
    assert.equal((await questionsEnAttente(base.db, 5)).find((x) => x.id === q)!.demandes, 1);
    await assert.rejects(base.sql`insert into reponses_base (simulee, chemin, jeu, issue, gabarit, version, fil_id, rang, version_ombre) values (true, 'ombre', 'confirme', 'filtre', 'Bonjour', 'x', 'g', 1, 'v')`);
    await assert.rejects(base.sql`insert into reponses_base (simulee, chemin, jeu, issue, version) values (false, 'passage', 'confirme', 'ok', 'x')`);
  });

  it('revue adverse : une tentative réelle par ligne ; un second clic ok après un refus est gardé et devient la réponse prête', async () => {
    const [d] = await base.sql`insert into dossiers default values returning id` as unknown as { id: number }[];
    const E = 'c'.repeat(64);
    const G = 'Bonjour {prenom},\n\nLe kit permet environ 20 poses.';
    const a1 = await ecrireReponseBase(base.db, { chemin: 'application', jeu: 'confirme', issue: 'non_couverte', dossierId: d!.id, entrees: [1], empreinteEntrees: E });
    const a2 = await ecrireReponseBase(base.db, { chemin: 'application', jeu: 'confirme', issue: 'ok', dossierId: d!.id, gabarit: G, entrees: [1], empreinteEntrees: E });
    assert.notEqual(a1, a2);
    assert.deepEqual([(await lireReponseBase(base.db, a2))!.issue, (await lireReponseBase(base.db, a2))!.gabarit], ['ok', G]);
    assert.equal((await reponsePreteDuDossier(base.db, d!.id))!.id, a2);
    const G2 = 'Bonjour {prenom},\n\nLe flacon contient 15 ml.';
    const a3 = await ecrireReponseBase(base.db, { chemin: 'application', jeu: 'confirme', issue: 'ok', dossierId: d!.id, gabarit: G2, entrees: [1], empreinteEntrees: E });
    assert.equal((await lireReponseBase(base.db, a3))!.gabarit, G2);
    await base.sql`update reponses_base set version = 'ancienne' where id = ${a3}`;
    assert.equal((await reponsePreteDuDossier(base.db, d!.id))!.id, a2, 'une ligne d\'une autre version n\'est jamais reposée');
  });

  it('revue adverse : fiche écartée, changée dans Shopify, puis rétablie : l\'ancien texte n\'est plus candidat, la relecture suivante reprend le texte publié', async () => {
    const f = (reponse: string, emp: string): FicheLue => ({ ...fiche(42, reponse), empreinteFiche: emp });
    assert.equal(await relireFiche(base.db, f('Le kit permet 20 poses.', 'a'.repeat(64))), 'creee');
    const [e] = (await listerInformations(base.db, { produitId: 42, limite: 5 })).lignes;
    const x = await ecarterInformation(base.db, { id: e!.id, empreinteVue: e!.empreinte, auteur: MYRIAM });
    assert.equal(await relireFiche(base.db, f('Le kit permet 10 poses.', 'b'.repeat(64))), 'ecartee_changee');
    await retablirInformation(base.db, { id: x.id, empreinteVue: x.empreinte, auteur: MYRIAM });
    assert.deepEqual(await candidatesParIds(base.db, [e!.id], 'confirme'), []);
    assert.equal(await relireFiche(base.db, f('Le kit permet 10 poses.', 'b'.repeat(64))), 'relue');
    const relue = (await lireInformation(base.db, e!.id))!;
    assert.deepEqual([relue.reponse.endsWith('Le kit permet 10 poses.'), relue.ficheChangeeLe], [true, null]);
    assert.deepEqual(await candidatesParIds(base.db, [e!.id], 'confirme'), [e!.id], 'relue, texte publié, « À vérifier » : candidate (BASE-NON-VALIDEE-1221)');
    const [relueVue] = (await listerInformations(base.db, { produitId: 42, limite: 5 })).lignes;
    await verifierInformation(base.db, { id: e!.id, empreinteVue: relueVue!.empreinte, auteur: MYRIAM });
    assert.deepEqual(await candidatesParIds(base.db, [e!.id], 'confirme'), [e!.id], 'vérifiée par l\'équipe : candidate');
  });

  it('revue adverse : deux personnes, un changement d\'état entre-temps refuse la modification ; double clic : aucun doublon, aucun faux conflit', async () => {
    const e = await creerInformation(base.db, { origine: 'equipe', sujet: 'Kits', question: 'Combien de pads ?', reponse: 'Dix pads.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    await ecarterInformation(base.db, { id: e.id, empreinteVue: e.empreinte, versionVue: e.version, auteur: 'cindy@exemple.test' });
    await assert.rejects(modifierInformation(base.db, { id: e.id, empreinteVue: e.empreinte, versionVue: e.version, sujet: 'Kits', question: 'Combien ?', reponse: 'Dix.', sources: [], auteur: MYRIAM }),
      (err) => err instanceof RefusConnaissance && err.code === 'version_changee');
    assert.equal((await lireInformation(base.db, e.id))!.question, 'Combien de pads ?');
    const n = { origine: 'equipe' as const, sujet: 'Kits', question: 'Combien de brosses ?', reponse: 'Deux brosses.', sources: [], auteur: MYRIAM, etat: 'verifiee' as const };
    const c1 = await creerInformation(base.db, n);
    const c2 = await creerInformation(base.db, n);
    assert.equal(c2.id, c1.id);
    const m = { id: c1.id, empreinteVue: c1.empreinte, versionVue: c1.version, sujet: 'Kits', question: 'Combien de brosses ?', reponse: 'Trois brosses.', sources: [], auteur: MYRIAM };
    const m1 = await modifierInformation(base.db, m);
    const m2 = await modifierInformation(base.db, m);
    assert.deepEqual([m2.version, m2.reponse], [m1.version, 'Trois brosses.']);
    assert.equal((await historiqueInformation(base.db, c1.id)).length, 2);
    // Même texte, produit changé par la même personne : ce n'est pas un double clic, le produit est écrit.
    const p1 = await modifierInformation(base.db, { ...m, empreinteVue: m1.empreinte, versionVue: m1.version, produitId: 12, produitTitre: 'Kit test 12' });
    assert.deepEqual([p1.produitId, p1.version], [12, m1.version + 1]);
  });

  it('revue adverse : la recherche de l\'écran trouve un début de mot, un singulier ou un pluriel', async () => {
    const e = await creerInformation(base.db, { origine: 'equipe', sujet: 'Cils', question: 'Combien de temps tient un rehaussement de cils ?', reponse: 'Six semaines environ.', sources: [], auteur: MYRIAM, etat: 'verifiee' });
    for (const mot of ['cils', 'cil', 'rehauss', 'rehaussements']) {
      assert.deepEqual((await listerInformations(base.db, { limite: 5 }, [mot])).lignes.map((l) => l.id), [e.id], mot);
    }
  });

  it('réglages par le vrai module : l\'équipe coupe le geste, ne le monte pas ; connaissance_* réservés à l\'administration dans les deux sens', async () => {
    const d = { auteur: MYRIAM, confirme: true, verifie: false };
    await changerReglage(base.db, { ...d, role: 'admin', cle: 'geste_reponse_base', valeur: 'confirme' });
    assert.equal((await changerReglage(base.db, { ...d, role: 'equipe', cle: 'geste_reponse_base', valeur: 'coupe' })).issue, 'change');
    await assert.rejects(changerReglage(base.db, { ...d, role: 'equipe', cle: 'geste_reponse_base', valeur: 'confirme' }), (e) => e instanceof RefusReglage && e.code === 'reserve_admin');
    await changerReglage(base.db, { ...d, role: 'admin', cle: 'connaissance_ombre_active', valeur: 'oui' });
    await assert.rejects(changerReglage(base.db, { ...d, role: 'equipe', cle: 'connaissance_ombre_active', valeur: 'non' }), (e) => e instanceof RefusReglage && e.code === 'reserve_admin');
    // H13, fin : automatique écrit en administration avec le panneau (le passage la produit à la place de T15) ; sans panneau, refusé.
    await assert.rejects(changerReglage(base.db, { ...d, role: 'admin', cle: 'geste_reponse_base', valeur: 'auto' }), (e) => e instanceof RefusReglage && e.code === 'panneau_requis');
    assert.equal((await changerReglage(base.db, { ...d, role: 'admin', cle: 'geste_reponse_base', valeur: 'auto', panneau: true })).issue, 'change');
    assert.equal((await lireReglagesConnaissance(base.db)).geste, 'auto');
    assert.equal((await changerReglage(base.db, { ...d, role: 'equipe', cle: 'geste_reponse_base', valeur: 'coupe' })).issue, 'change', 'l\'équipe coupe');
    const r = await lireReglagesConnaissance(base.db);
    assert.deepEqual(r, { fiches: false, recherche: false, recherchesParExecution: 20, ombre: true, geste: 'coupe' });
    await base.sql`insert into parametres (cle, valeur) values ('connaissance_fiches_actives', 'Oui') on conflict (cle) do update set valeur = excluded.valeur`;
    await assert.rejects(lireReglagesConnaissance(base.db));
  });
});
