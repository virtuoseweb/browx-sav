// Valeurs proposées (H12 a, lot V) : migration 0051 (fichier et journal sans base), interrupteur de relecture, et magasin par le vrai module sur base
// jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : journal de chaque écriture, conflit de version, parseur sur la phrase réelle, « C'est
// juste » sur une valeur suspendue, retrait non recréé, validation du texte avec une valeur utilisable, rendu réel jamais substitué. Données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { CONFIANCES_VALEUR, MOTIFS_PEREMPTION, ORIGINES_VALEUR } from '../core/valeurs.ts';
import { empreinteModele, lireMd, marqueursDe, texteEnvoye } from '../core/modeles.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { RefusModele, sourceModelesReelle, validerTexteEnVigueur } from './modeles.ts';
import { changerReglage, RefusReglage, sensDuChangement, validerReglage, valeurEffective } from './reglages.ts';
import { TYPES_ALERTE } from './schema.ts';
import {
  corrigerValeur, marquerRelue, poserValeurProposee, RefusValeurProposee, retirerValeur, suspendreValeur, verifierValeur,
} from './valeurs.ts';
import { lireLignesValeurs, lireValeursUtilisables } from './valeurs-lecture.ts';

const SQL = readFileSync(new URL('./migrations/0051_valeurs_proposees.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const instructions = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const listeDe = (contrainte: string, n = 0): string[] => {
  const tous = [...instructions.join('\n').matchAll(new RegExp(`"${contrainte}" CHECK \\(.*?in \\(([^)]*)\\)`, 'g'))];
  return [...(tous[n]?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const PROPOSEES = (JSON.parse(readFileSync(new URL('./valeurs-proposees.json', import.meta.url), 'utf8')) as { valeurs: { cle: string; valeur: unknown; confiance: 'sur' | 'probable'; sources: unknown[] }[] }).valeurs;

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MYRIAM = 'myriam@exemple.test';
const CINDY = 'cindy@exemple.test';
const MAINTENANT = new Date('2026-11-20T08:00:00Z');
const refus = (code: string) => (e: unknown): boolean => { assert.ok(e instanceof RefusValeurProposee, String(e)); assert.equal(e.code, code); return true; };
const proposee = (cle: string) => PROPOSEES.find((p) => p.cle === cle)!;

describe('migration 0051 : fichier et journal', () => {
  it('listes des CHECK égales aux constantes TypeScript ; alertes_type reconstruit depuis TYPES_ALERTE courant', () => {
    assert.deepEqual(listeDe('valeurs_proposees_origine'), [...ORIGINES_VALEUR]);
    assert.deepEqual(listeDe('valeurs_proposees_confiance'), [...CONFIANCES_VALEUR]);
    assert.deepEqual(listeDe('valeurs_proposees_peremption'), [...MOTIFS_PEREMPTION]);
    // 0051 reconstruit la liste de son temps ; 0061 y ajoute `portail_futurlog_en_echec` (store/migration-0061.test.ts).
    assert.deepEqual(listeDe('alertes_type'), TYPES_ALERTE.filter((t) => t !== 'portail_futurlog_en_echec'));
    assert.ok(TYPES_ALERTE.includes('valeur_perimee'));
  });
  it('additive hormis le CHECK remplacé ; aucune colonne interdite ; retour arrière écrit', () => {
    const montee = instructions.join('\n');
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT)\b|DROP (TABLE|COLUMN)/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]), ['alertes_type']);
    assert.doesNotMatch(SQL, /"(texte|corps|body|nom|email|adresse|message_texte|prenom|objet|demandeur)"/);
    assert.equal(retourArriere.filter((l) => l.startsWith('DROP TABLE')).length, 1);
    assert.ok(!retourArriere.join('\n').includes('valeur_perimee\'))'), 'le CHECK reposé est celui d\'avant');
  });
  it('journal : idx 51 à la suite de 0050, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0051_valeurs_proposees');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx], ['0050_connaissance', 51]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
    assert.ok(retourArriere.at(-1)!.includes(String(JOURNAL[i]!.when)));
  });
});

describe('interrupteur valeurs_relecture_active (sans base)', () => {
  it('absent = coupé ; oui ou non seulement ; oui est un départ, non un arrêt', () => {
    assert.equal(valeurEffective('valeurs_relecture_active', null), 'non');
    assert.equal(valeurEffective('valeurs_relecture_active', 'Oui'), 'non');
    assert.equal(validerReglage('valeurs_relecture_active', 'oui'), 'oui');
    assert.throws(() => validerReglage('valeurs_relecture_active', 'vrai'), (e) => e instanceof RefusReglage && e.code === 'valeur_invalide');
    assert.equal(sensDuChangement('valeurs_relecture_active', null, 'oui'), 'depart');
    assert.equal(sensDuChangement('valeurs_relecture_active', 'oui', 'non'), 'arret');
  });
});

describe('valeurs proposées sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate valeurs_proposees, journal_reglages, alertes, modeles_versions, parametres restart identity cascade`; });
  const journal = async () => (await base.sql`select cle, motif, auteur, avant, apres from journal_reglages order by id`).map((l) => [l.cle, l.motif, l.auteur]);

  it('retour arrière rejoué dans une transaction annulée : table retirée, CHECK d\'avant reposé ; 0051 reste en place', async () => {
    await poserValeurProposee(base.db, proposee('contenu_lot'));
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      assert.equal((await tx`select to_regclass('valeurs_proposees') as r`)[0]!.r, null);
      await assert.rejects(tx`insert into alertes (type, detail) values ('valeur_perimee', 'x')`);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from valeurs_proposees`)[0]!.n, 1);
  });

  it('chargement : les 13 posées, relue nulle (rien d\'utilisable), un journal chacune ; rejoué : rien d\'écrasé ; retirée : jamais recréée', async () => {
    for (const p of PROPOSEES) assert.equal(await poserValeurProposee(base.db, p, undefined, MAINTENANT), 'posee', p.cle);
    const lignes = await lireLignesValeurs(base.db);
    assert.equal(lignes.length, 13);
    assert.ok(lignes.every((l) => l.origine === 'delegation' && l.relueLe === null && l.poseePar === 'service'));
    assert.equal((await lireValeursUtilisables(base.db, MAINTENANT)).size, 0);
    assert.equal((await journal()).filter((j) => j[1] === 'proposition').length, 13);
    for (const p of PROPOSEES) assert.equal(await poserValeurProposee(base.db, p, undefined, MAINTENANT), 'existe');
    await corrigerValeur(base.db, { cle: 'organisme_formation', version: 1, valeur: 'Brow Renaissance Academy', auteur: MYRIAM });
    assert.equal(await poserValeurProposee(base.db, proposee('organisme_formation')), 'existe');
    assert.equal((await lireLignesValeurs(base.db)).find((l) => l.cle === 'organisme_formation')!.valeur, 'Brow Renaissance Academy');
    await retirerValeur(base.db, { cle: 'contenu_lot', version: 1, auteur: CINDY });
    assert.equal(await poserValeurProposee(base.db, proposee('contenu_lot')), 'retiree');
    assert.equal((await lireLignesValeurs(base.db)).some((l) => l.cle === 'contenu_lot'), false);
    assert.deepEqual((await journal()).slice(-2), [['valeur_organisme_formation', 'correction', MYRIAM], ['valeur_contenu_lot', 'retrait', CINDY]]);
  });

  it('version_changee : refusée sans rien écrire (vérifier, corriger, retirer) ; deja_presente pour une valeur vide déjà renseignée', async () => {
    await poserValeurProposee(base.db, proposee('contenu_lot'));
    assert.equal(await verifierValeur(base.db, { cle: 'contenu_lot', version: 1, auteur: MYRIAM }), 'verifiee');
    // Chargée sans relecture (rien d'utilisable), confirmée : utilisable, la confirmation vaut une relecture.
    assert.equal((await lireValeursUtilisables(base.db, new Date())).get('contenu_lot'), '2 tubes de 10 ml de la solution Step 1');
    // « C'est juste » une seconde fois sur la version vue : rien n'est réécrit (ni version, ni journal).
    const une = await journal();
    assert.equal(await verifierValeur(base.db, { cle: 'contenu_lot', version: 2, auteur: CINDY }), 'inchange');
    assert.deepEqual(await journal(), une);
    const avant = await journal();
    await assert.rejects(verifierValeur(base.db, { cle: 'contenu_lot', version: 1, auteur: CINDY }), refus('version_changee'));
    await assert.rejects(corrigerValeur(base.db, { cle: 'contenu_lot', version: 1, valeur: '3 tubes', auteur: CINDY }), refus('version_changee'));
    await assert.rejects(retirerValeur(base.db, { cle: 'contenu_lot', version: 1, auteur: CINDY }), refus('version_changee'));
    await assert.rejects(corrigerValeur(base.db, { cle: 'contenu_lot', version: null, valeur: '3 tubes', auteur: CINDY }), refus('deja_presente'));
    assert.deepEqual(await journal(), avant);
    const [l] = await lireLignesValeurs(base.db);
    assert.deepEqual([l!.valeur, l!.version, l!.verifieePar], ['2 tubes de 10 ml de la solution Step 1', 2, MYRIAM]);
  });

  it('parseur sur la phrase réelle : une valeur qui promet une date dans T76 est refusée, sans écriture ; forme refusée avant la base', async () => {
    await assert.rejects(corrigerValeur(base.db, { cle: 'zone_principale', version: null, valeur: 'en Espagne, livré demain', auteur: MYRIAM }),
      (e) => e instanceof RefusValeurProposee && e.code === 'modele_invalide' && e.detail === 'date_promise');
    await assert.rejects(corrigerValeur(base.db, { cle: 'produit_lot', version: null, valeur: ['Duo'], auteur: MYRIAM }), refus('valeur_invalide'));
    await assert.rejects(corrigerValeur(base.db, { cle: 'fichier_certificat', version: null, valeur: 'x', auteur: MYRIAM }), refus('valeur_invalide'));
    await assert.rejects(corrigerValeur(base.db, { cle: 'zone_principale', version: null, valeur: 'en Espagne', auteur: 'pas une adresse' }), refus('auteur_invalide'));
    assert.equal((await lireLignesValeurs(base.db)).length, 0);
    assert.deepEqual(await journal(), []);
    assert.equal(await corrigerValeur(base.db, { cle: 'zone_principale', version: null, valeur: 'en Espagne', auteur: MYRIAM }), 'corrigee');
    // Le chargement du service passe par le même parseur : une proposition qui promet une date n'est jamais posée.
    await assert.rejects(poserValeurProposee(base.db, { cle: 'contenu_lot', valeur: '2 tubes, livrés demain', confiance: 'sur',
      sources: [{ type: 'shopify', url: 'https://browxprofessionnel.com/products/duo', extrait: '2 tubes', lu_le: '2026-11-19' }] }),
      (e) => e instanceof RefusValeurProposee && e.code === 'modele_invalide');
    assert.equal((await lireLignesValeurs(base.db)).some((l) => l.cle === 'contenu_lot'), false);
  });

  it('suspendue puis « C\'est juste » : origine équipe, utilisable sans relecture, la relecture suivante ne la suspend plus ; une alerte par clé', async () => {
    await poserValeurProposee(base.db, proposee('contenu_lot'));
    assert.equal(await suspendreValeur(base.db, 'contenu_lot', 'source_changee', MAINTENANT), 'suspendue');
    assert.equal(await suspendreValeur(base.db, 'contenu_lot', 'source_changee', MAINTENANT), 'deja');
    assert.deepEqual((await base.sql`select type, detail from alertes`).map((a) => [a.type, a.detail]), [['valeur_perimee', 'contenu_lot source_changee']]);
    assert.equal(await verifierValeur(base.db, { cle: 'contenu_lot', version: 2, auteur: MYRIAM }), 'corrigee');
    const [l] = await lireLignesValeurs(base.db);
    assert.deepEqual([l!.origine, l!.confiance, l!.perimeeLe, l!.verifieePar], ['equipe', null, null, MYRIAM]);
    assert.equal(await suspendreValeur(base.db, 'contenu_lot', 'source_changee', MAINTENANT), 'deja');
    assert.equal((await lireValeursUtilisables(base.db, MAINTENANT)).get('contenu_lot'), '2 tubes de 10 ml de la solution Step 1');
    assert.deepEqual((await journal()).map((j) => j[1]), ['proposition', 'peremption', 'correction']);
  });

  it('valider le texte de T78 : refusé sans valeur, validé avec une valeur relue ; refusé quand elle est suspendue', async () => {
    const md = lireMd('client-commande-conforme-lot.fr.md');
    const attendue = empreinteModele(md);
    await assert.rejects(validerTexteEnVigueur(base.db, { auteur: MYRIAM, code: 'T78', attendue }, undefined, MAINTENANT), (e) => e instanceof RefusModele && e.code === 'a_completer');
    await poserValeurProposee(base.db, proposee('contenu_lot'));
    await assert.rejects(validerTexteEnVigueur(base.db, { auteur: MYRIAM, code: 'T78', attendue }, undefined, MAINTENANT), (e) => e instanceof RefusModele && e.code === 'a_completer');
    await marquerRelue(base.db, 'contenu_lot', new Date(MAINTENANT.getTime() - 3600_000));
    await suspendreValeur(base.db, 'contenu_lot', 'source_changee', MAINTENANT);
    await assert.rejects(validerTexteEnVigueur(base.db, { auteur: MYRIAM, code: 'T78', attendue }, undefined, MAINTENANT), (e) => e instanceof RefusModele && e.code === 'a_completer');
    await base.sql`update valeurs_proposees set perimee_le = null, motif_peremption = null`;
    assert.deepEqual(await validerTexteEnVigueur(base.db, { auteur: MYRIAM, code: 'T78', attendue }, undefined, MAINTENANT), { issue: 'validee' });
    // La version validée garde le marqueur ; le rendu réel (sourceModelesReelle) ne substitue rien.
    const [v] = await base.sql`select contenu from modeles_versions where code = 'T78' and active`;
    assert.ok(marqueursDe(texteEnvoye('T78', v!.contenu)).includes('contenu_lot'));
    assert.ok(marqueursDe(texteEnvoye('T78', await sourceModelesReelle(base.db)('T78'))).includes('contenu_lot'));
  });

  it('valeurs_relecture_active : l\'équipe est refusée dans les deux sens ; l\'administration ouvre et coupe', async () => {
    const demande = (role: 'equipe' | 'admin', valeur: string) => changerReglage(base.db, { auteur: MYRIAM, role, cle: 'valeurs_relecture_active', valeur, confirme: true, verifie: false });
    await assert.rejects(demande('equipe', 'oui'), (e) => e instanceof RefusReglage && e.code === 'reserve_admin');
    assert.equal((await demande('admin', 'oui')).issue, 'change');
    await assert.rejects(demande('equipe', 'non'), (e) => e instanceof RefusReglage && e.code === 'reserve_admin');
    assert.equal((await demande('admin', 'non')).issue, 'change');
  });
});
