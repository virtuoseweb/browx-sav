// Migration 0062 (voie C, Simon, 2026-11-23 : `modeles_appris`, `redactions`, usages `redaction` et `juge_redaction`) : fichier, journal et schéma sans
// base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : la base refuse toute donnée personnelle dans un gabarit, et le dépôt réel
// (store/redactions.ts) tient la ligne unique par simulation, le dédoublonnage, le plafond de 5 par intention, Couper, Corriger, le réemploi et la purge.
// Retour arrière rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { ACTES, ETATS_APPRIS, ISSUES_REDACTION, SOCLES, VERDICTS_JUGE } from '../core/redaction.ts';
import type { LigneRedaction } from '../core/redaction.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { USAGES_IA } from './schema-appels-ia.ts';
import { modelesAppris, redactions } from './schema-redaction.ts';
import {
  appelsRedactionDuJour, corrigerAppris, couperAppris, deposerRedaction, fichesApprises, lireReglagesRedaction, listerAppris, purgerRedactions, reemploiAppris, RefusAppris,
  tablesRedactionPresentes,
} from './redactions.ts';

const SQL = readFileSync(new URL('./migrations/0062_redaction_modeles_appris.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1798200000000;
const listeDe = (contrainte: string): string[] => {
  const m = new RegExp(`CONSTRAINT "${contrainte}" CHECK \\([^)]*in \\(([^)]*)\\)`).exec(montee);
  return m === null ? [] : [...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};

describe('migration 0062 : fichier, journal et schéma', () => {
  it('listes des CHECK égales aux constantes du code', () => {
    assert.deepEqual(listeDe('modeles_appris_etat'), [...ETATS_APPRIS]);
    assert.deepEqual(listeDe('modeles_appris_acte'), [...ACTES]);
    assert.deepEqual(listeDe('modeles_appris_socle'), [...SOCLES]);
    assert.deepEqual(listeDe('redactions_issue'), [...ISSUES_REDACTION]);
    assert.deepEqual(listeDe('redactions_juge'), [...VERDICTS_JUGE]);
    assert.deepEqual(listeDe('appels_ia_usage'), USAGES_IA.filter((u) => u !== 'suite' && u !== 'recours' && u !== 'marketing_contenu' && u !== 'traduction')); // 0087 `traduction` ; 0063 ajoute `suite`, 0064 `recours`, 0072 `marketing_contenu`
  });
  it('additive hormis le CHECK des usages ; aucune insertion dans parametres (absent = ombre active, envoi fermé) ; aucune colonne de texte de cliente', () => {
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT|TRUNCATE)\b|DROP (TABLE|COLUMN)/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]), ['appels_ia_usage']);
    assert.doesNotMatch(SQL, /"(sujet|subject|description|corps|body|texte|nom|email|adresse|objet|message)"/i);
  });
  it('retour arrière écrit : appels retirés, ancien CHECK sans les deux usages, tables retirées, journal en dernier', () => {
    assert.equal(retourArriere.length, 6);
    assert.ok(retourArriere[2]!.includes(`'reponse_base'));`) && !retourArriere[2]!.includes('redaction'));
    assert.deepEqual(retourArriere.slice(3, 5), ['DROP TABLE IF EXISTS "redactions";', 'DROP TABLE IF EXISTS "modeles_appris";']);
    assert.equal(retourArriere.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${QUAND};`);
  });
  it('journal : idx 62 à la suite de 0061, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0062_redaction_modeles_appris');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0061_tickets_portail', 62, QUAND, 62]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
  it('schéma drizzle : mêmes colonnes et mêmes contraintes nommées que la migration', () => {
    for (const [table, nom] of [[modelesAppris, 'modeles_appris'], [redactions, 'redactions']] as const) {
      const t = getTableConfig(table);
      const bloc = new RegExp(`CREATE TABLE IF NOT EXISTS "${nom}" \\(([\\s\\S]*?)\\n\\);`).exec(montee)![1]!;
      assert.deepEqual(t.columns.map((c) => c.name).sort(), [...bloc.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]).sort(), nom);
      assert.deepEqual(t.checks.map((c) => c.name).sort(), [...bloc.matchAll(new RegExp(`CONSTRAINT "(${nom}_\\w+)"`, 'g'))].map((m) => m[1]).sort(), nom);
    }
  });
});

const G = 'Bonjour {prenom},\n\nNos formations au rehaussement de cils sont présentées sur la page Formations de notre site.';
const G_PROCHE = 'Bonjour {prenom},\n\nNos formations au rehaussement des cils sont présentées sur la page Formations de notre site.';
const ligne = (o: Partial<LigneRedaction> = {}): LigneRedaction => ({
  simulation: { filId: 'f1', rang: 1, versionOmbre: 'routeur-ombre' }, intention: 'autre_sav', issue: 'ok', regles: [], acte: 'information', faitsCites: [],
  gabarit: G, juge: 'accepte', jugeCodes: [], ...o,
});
const apprendre = (gabarit = G, intention = 'autre_sav') => ({ intention, acte: 'information' as const, socle: 'sans_commande' as const, gabarit });

describe('migration 0062 et dépôt réel sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate redactions, modeles_appris, appels_ia restart identity cascade`; await base.sql`delete from parametres where cle like 'redaction_%' or cle like 'modeles_appris_%'`; });
  const ANNULER = new Error('annuler');
  const inserer = (gabarit: string) => base.sql`insert into modeles_appris (intention, acte, socle, gabarit, empreinte) values ('autre_sav', 'information', 'sans_commande', ${gabarit}, ${'a'.repeat(64)})`;

  it('tables présentes ; gabarit sûr accepté ; toute donnée personnelle ou variable inconnue refusée par la base (modeles_appris et redactions)', async () => {
    assert.equal(await tablesRedactionPresentes(base.db), true);
    await inserer(G);
    for (const mauvais of [
      'Bonjour {prenom},\n\nÉcrivez à camille@exemple.test.', 'Bonjour {prenom},\n\nAppelez le 0612345678.', 'Bonjour {prenom},\n\nVoir https://exemple.test.',
      'Bonjour {prenom},\n\nVoir www.exemple.test.', 'Bonjour {prenom},\n\nVotre adresse {adresse}.', 'Bonjour Camille,\n\nNos formations sont ouvertes.', '',
      `Bonjour {prenom},\n\n${'a'.repeat(1200)}`,
    ]) {
      await assert.rejects(inserer(mauvais), /modeles_appris_gabarit/, JSON.stringify(mauvais.slice(0, 40)));
      await assert.rejects(base.sql`insert into redactions (fil_id, rang, version_ombre, intention, issue, gabarit, version) values ('f9', 1, 'v', 'autre_sav', 'ok', ${mauvais}, 'redaction-1')`, /redactions_gabarit/);
    }
    // Un gabarit n'est gardé que si tout est passé ; codes seulement dans les tableaux.
    await assert.rejects(base.sql`insert into redactions (fil_id, rang, version_ombre, intention, issue, gabarit, version) values ('f9', 1, 'v', 'autre_sav', 'filtre', ${G}, 'redaction-1')`, /redactions_gabarit/);
    await assert.rejects(base.sql`insert into redactions (fil_id, rang, version_ombre, intention, issue, regles, version) values ('f9', 1, 'v', 'autre_sav', 'filtre', ${['Camille Exemple']}, 'redaction-1')`, /redactions_codes/);
    await assert.rejects(base.sql`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, jetons_cache_ecriture, jetons_cache_lecture, cout_usd, version_tarif) values ('redige', 'x', 1, 1, 0, 0, 0, 'v')`, /appels_ia_usage/);
  });

  it('dépôt : une ligne par simulation ; naissance active ; même gabarit ou proche : renforcé ; une 6e intention pleine : plafond ; coupé : jamais recréé', async () => {
    // Plafond réglé à 5 pour ce test (défaut 20 depuis VOIEC-GARDES-REF7, 2026-11-24).
    await base.sql`insert into parametres (cle, valeur) values ('modeles_appris_max', '5')`;
    assert.deepEqual(await deposerRedaction(base.db, ligne(), apprendre()), { naissance: 'creer', modeleId: 1 });
    // Simulation rejouée : rien de plus n'est écrit, l'id du modèle déjà lié est rendu (la simulation garde sa réponse A1).
    assert.deepEqual(await deposerRedaction(base.db, ligne(), apprendre()), { naissance: 'deja_simulee', modeleId: 1 }, 'la même simulation n\'écrit rien de plus');
    assert.deepEqual(await deposerRedaction(base.db, ligne({ simulation: { filId: 'f2', rang: 1, versionOmbre: 'routeur-ombre' }, gabarit: G_PROCHE }), apprendre(G_PROCHE)), { naissance: 'renforcer', modeleId: 1 });
    const [m] = await base.sql`select etat, occurrences, reemplois, version from modeles_appris`;
    assert.deepEqual({ ...m }, { etat: 'actif', occurrences: 2, reemplois: 0, version: 1 });
    assert.deepEqual((await base.sql`select naissance, modele_appris_id from redactions order by id`).map((r) => [r.naissance, r.modele_appris_id]), [['creer', 1], ['renforcer', 1]]);
    // Sans apprentissage (refus) : une ligne de codes, sans gabarit ni modèle.
    assert.equal(await deposerRedaction(base.db, ligne({ simulation: { filId: 'f3', rang: 1, versionOmbre: 'v' }, issue: 'filtre', gabarit: null, regles: ['email'] }), null), null);
    // Plafond : 4 autres gabarits distincts pour la même intention, puis un 6e refusé.
    const distincts = ['ventes en gros', 'cartes cadeaux', 'catalogue professionnel', 'programme de fidélité', 'conseils de pose'];
    const issues: (string | null)[] = [];
    for (const [i, sujet] of distincts.entries()) {
      const g = `Bonjour {prenom},\n\nPour les ${sujet}, toutes les informations utiles sont réunies sur une page dédiée de notre site.`;
      issues.push((await deposerRedaction(base.db, ligne({ simulation: { filId: `p${i}`, rang: 1, versionOmbre: 'v' }, gabarit: g }), apprendre(g)))?.naissance ?? null);
    }
    // Au plafond, le 6e renforce le modèle non coupé le plus proche (VOIEC-APPRIS-PLAFOND-1124) : aucun modèle de plus, la simulation porte son code.
    assert.deepEqual(issues, ['creer', 'creer', 'creer', 'creer', 'renforcer_plafond']);
    assert.equal((await listerAppris(base.db)).length, 5);
    assert.deepEqual((await base.sql`select naissance, modele_appris_id from redactions where fil_id = 'p4'`).map((r) => [r.naissance, r.modele_appris_id]), [['renforcer_plafond', 3]]);
    assert.deepEqual((await base.sql`select occurrences from modeles_appris where id = 3`).map((r) => r.occurrences), [2]);
    // Couper : le moteur ne le lit plus, un gabarit identique n'est pas recréé et ne compte plus dans le plafond.
    await couperAppris(base.db, { id: 1, auteur: 'myriam@exemple.test' });
    await assert.rejects(couperAppris(base.db, { id: 1, auteur: 'myriam@exemple.test' }), RefusAppris);
    assert.deepEqual(await deposerRedaction(base.db, ligne({ simulation: { filId: 'c1', rang: 1, versionOmbre: 'v' } }), apprendre()), { naissance: 'coupe', modeleId: null });
    assert.deepEqual((await fichesApprises(base.db)).map((f) => f.code), ['A2', 'A3', 'A4', 'A5']);
    assert.equal(await reemploiAppris(base.db, 1), false, 'un modèle coupé ne compte aucun réemploi');
    assert.equal(await reemploiAppris(base.db, 2), true);
  });

  it('Corriger : mêmes contrôles qu\'à la naissance, version vue exigée ; une donnée personnelle ou une promesse refusée', async () => {
    await deposerRedaction(base.db, ligne(), apprendre());
    const neuf = 'Bonjour {prenom},\n\nNos formations sont décrites sur la page Formations de notre site, débutantes comprises.';
    await corrigerAppris(base.db, { id: 1, gabarit: neuf, versionVue: 1, auteur: 'cindy@exemple.test' });
    const [m] = await base.sql`select gabarit, version, modifie_par from modeles_appris where id = 1`;
    assert.deepEqual([m!.gabarit, m!.version, m!.modifie_par], [neuf, 2, 'cindy@exemple.test']);
    await assert.rejects(corrigerAppris(base.db, { id: 1, gabarit: neuf, versionVue: 1, auteur: 'cindy@exemple.test' }), /version_perimee/);
    for (const mauvais of ['Bonjour {prenom},\n\nÉcrivez à camille@exemple.test.', 'Bonjour {prenom},\n\nVotre colis arrivera demain.', 'Nos formations sont ouvertes.',
      'Bonjour {prenom},\n\nNous vous remboursons intégralement.']) {
      await assert.rejects(corrigerAppris(base.db, { id: 1, gabarit: mauvais, versionVue: 2, auteur: 'cindy@exemple.test' }), /texte_refuse/, mauvais);
    }
  });

  it('Corriger un brouillon à marqueurs (VOIEC-APPRIS-ACTIVATION) : marqueur restant = inactif, sans marqueur = actif et lu par le moteur ; accusé de pièce né inactif : reste inactif', async () => {
    const MARQUE = 'Bonjour {prenom},\n\nNos formations durent [à personnaliser : durée de la formation] et sont présentées sur la page Formations de notre site.';
    const ENCORE = 'Bonjour {prenom},\n\nNos formations durent [à personnaliser : nombre de jours] et sont présentées sur la page Formations de notre site.';
    const SANS = 'Bonjour {prenom},\n\nNos formations ont lieu dans notre centre et sont présentées sur la page Formations de notre site.';
    const brouillon = { ...apprendre(MARQUE), etat: 'appris' as const };
    assert.deepEqual(await deposerRedaction(base.db, ligne({ gabarit: MARQUE }), brouillon), { naissance: 'creer', modeleId: 1 });
    assert.deepEqual(await fichesApprises(base.db), [], 'né inactif : jamais au catalogue du moteur');
    assert.equal(await corrigerAppris(base.db, { id: 1, gabarit: ENCORE, versionVue: 1, auteur: 'cindy@exemple.test' }), 'appris');
    assert.deepEqual(await fichesApprises(base.db), []);
    assert.equal(await corrigerAppris(base.db, { id: 1, gabarit: SANS, versionVue: 2, auteur: 'cindy@exemple.test' }), 'actif');
    assert.deepEqual((await base.sql`select etat, version, gabarit from modeles_appris where id = 1`).map((r) => [r.etat, r.version, r.gabarit]), [['actif', 3, SANS]]);
    assert.deepEqual((await fichesApprises(base.db)).map((f) => f.code), ['A1']);
    // Un actif corrigé avec un marqueur redevient inactif (il ne pourrait pas partir).
    assert.equal(await corrigerAppris(base.db, { id: 1, gabarit: ENCORE, versionVue: 3, auteur: 'cindy@exemple.test' }), 'appris');
    assert.deepEqual(await fichesApprises(base.db), []);
    // Accusé de pièce né inactif, par le vrai dépôt : la rédaction a cité `piece_recue` (sa trace en base) ; corrigé sans marqueur : reste inactif.
    // Texte sans accusé reconnu par l'expression du contrôle (« merci pour votre photo ») : seule la trace en base le garde inactif.
    const PIECE = 'Bonjour {prenom},\n\nMerci pour votre photo, notre équipe la vérifie. Les sessions sont présentées sur la page Formations de [à personnaliser : nom du site].';
    const n = await deposerRedaction(base.db, ligne({ simulation: { filId: 'pj', rang: 1, versionOmbre: 'v' }, gabarit: PIECE, faitsCites: ['piece_recue'], intention: 'pieces' }), { ...apprendre(PIECE, 'pieces'), etat: 'appris' as const });
    assert.equal(n?.naissance, 'creer');
    const SANS_PIECE = 'Bonjour {prenom},\n\nNotre équipe vérifie votre demande. Les sessions sont présentées sur la page Formations de notre site.';
    assert.equal(await corrigerAppris(base.db, { id: n!.modeleId!, gabarit: SANS_PIECE, versionVue: 1, auteur: 'cindy@exemple.test' }), 'appris');
    assert.deepEqual((await base.sql`select etat from modeles_appris where id = ${n!.modeleId!}`).map((r) => r.etat), ['appris']);
    // L'écran le sait (listerAppris.pieceNee) : sa ligne ne promet aucun essai ; le brouillon activé n'est pas une pièce.
    assert.deepEqual((await listerAppris(base.db)).map((x) => [x.id, x.etat, x.pieceNee]).sort((a, b) => Number(a[0]) - Number(b[0])), [[1, 'appris', false], [n!.modeleId!, 'appris', true]]);
  });

  it('réglages : absents = ombre active, envoi fermé, 5000 par jour (PLAFONDS-LEVES, 2026-11-24 ; 30 avant) ; seul « non » coupe ; valeur illisible : lève', async () => {
    assert.deepEqual(await lireReglagesRedaction(base.db), { ombre: true, envoi: 'ombre', maxJour: 5000, apprisActifs: true, apprisMax: 20, envoiMaxJour: 20 });
    await base.sql`insert into parametres (cle, valeur) values ('redaction_ombre_active', 'non'), ('redaction_max_jour', '5')`;
    assert.deepEqual(await lireReglagesRedaction(base.db), { ombre: false, envoi: 'ombre', maxJour: 5, apprisActifs: true, apprisMax: 20, envoiMaxJour: 20 });
    await base.sql`insert into parametres (cle, valeur) values ('redaction_envoi', 'peut-etre')`;
    await assert.rejects(lireReglagesRedaction(base.db), /redaction_envoi/);
  });

  it('rédactions du jour (Paris) et purge à 90 jours des seules lignes sans modèle', async () => {
    await base.sql`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, jetons_cache_ecriture, jetons_cache_lecture, cout_usd, version_tarif) values ('redaction', 'claude-sonnet-5-5', 1, 1, 0, 0, 0, 'v'), ('juge_redaction', 'claude-opus-5-5', 1, 1, 0, 0, 0, 'v')`;
    assert.equal(await appelsRedactionDuJour(base.db, new Date()), 1);
    await deposerRedaction(base.db, ligne(), apprendre());
    await deposerRedaction(base.db, ligne({ simulation: { filId: 'v1', rang: 1, versionOmbre: 'v' }, issue: 'non_couverte', gabarit: null }), null);
    await deposerRedaction(base.db, ligne({ simulation: { filId: 'v2', rang: 1, versionOmbre: 'v' }, issue: 'non_couverte', gabarit: null }), null);
    await base.sql`update redactions set cree_le = now() - interval '91 days' where fil_id in ('f1', 'v1')`;
    assert.equal(await purgerRedactions(base.db, new Date()), 1);
    assert.deepEqual((await base.sql`select fil_id from redactions order by fil_id`).map((r) => r.fil_id), ['f1', 'v2']);
  });

  it('retour arrière rejoué dans une transaction annulée : tables retirées, ancien CHECK', async () => {
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere.slice(0, -1)) await tx.unsafe(q);
      const [t] = await tx`select to_regclass('public.redactions') as r, to_regclass('public.modeles_appris') as m`;
      assert.deepEqual([t!.r, t!.m], [null, null]);
      await assert.rejects(tx`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, jetons_cache_ecriture, jetons_cache_lecture, cout_usd, version_tarif) values ('redaction', 'x', 1, 1, 0, 0, 0, 'v')`);
      throw ANNULER;
    }), ANNULER);
    assert.equal(await tablesRedactionPresentes(base.db), true);
  });
});
