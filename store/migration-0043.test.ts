// Migration 0043 et tranche 3a (catalogue H10, décisions H9 à H11) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : la contrainte
// n'accepte que la forme des codes, chaque code du catalogue y entre par le vrai module (enregistrerModele) ; l'enregistrement vaut validation (H11) ; une
// version non validée n'est jamais choisie (codesValides) ; un texte qui garde une valeur à renseigner s'enregistre et reste incomplet (codesIncomplets) ;
// retour arrière de 0043 rejoué puis annulé. Données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { MODELES_CATALOGUE } from '../core/catalogue-modeles.ts';
import { CODES_MODELE, empreinteModele, fichierDuModele, lireMd } from '../core/modeles.ts';
import type { CodeModele } from '../core/modeles.ts';
import { admissibles } from '../core/moteur.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import {
  MOTIF_VALIDATION_FICHIER, RefusModele, codesIncomplets, codesValides, enregistrerModele, motifValidation, revenirAuFichier, revenirAVersion, validerTexteEnVigueur,
} from './modeles.ts';
import * as s from './schema.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const SQL_0043 = readFileSync(new URL('./migrations/0043_modeles_versions_codes_forme.sql', import.meta.url), 'utf8');
const retourArriere = SQL_0043.split('\n').filter((l) => /^--\s+ALTER TABLE/.test(l)).map((l) => l.replace(/^--\s+/, ''));
const EQUIPE = 'cindy@exemple.test';
const zone = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'LIVRAISON_ZONE_OUI')!;
const ZONE = zone.code as CodeModele;

describe('migration 0043 et catalogue H10 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('retour arrière écrit : rejoué dans une transaction annulée, il repose la liste fermée (un code nouveau refusé), puis 0043 la remplace de nouveau', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    assert.equal(retourArriere.length, 2);
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      await assert.rejects(tx`insert into modeles_versions (code, contenu, empreinte, auteur) values ('T23', 'x', ${'a'.repeat(64)}, 'a@exemple.test')`);
      throw ANNULER;
    }), (e) => e === ANNULER);
    const [c] = await base.sql`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'modeles_versions_code'`;
    assert.match(String(c?.d), /~ '\^\[TF\]\[1-9\]\[0-9\]\{0,2\}\$'/);
  });

  it('forme seule : les 140 codes entrent ; X1, T0, T1000 refusés par la base ; T199 accepté par la base mais refusé par le magasin (liste fermée au code)', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    for (const code of CODES_MODELE) {
      await base.sql`insert into modeles_versions (code, contenu, empreinte, auteur) values (${code}, 'x', ${'a'.repeat(64)}, 'a@exemple.test')`;
    }
    const [{ n }] = await base.sql`select count(*)::int as n from modeles_versions` as unknown as [{ n: number }];
    assert.equal(n, 140); // SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187 ; ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183 ; F9-TICKET-RETOUR-1202 (2026-12-02) : F9 ; MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182 ; n° de TVA T170 (FACTURE-1201, 2026-12-01) ; négociation T160 à T165 (2026-12-01 soir) ; F8, relance F1 (2026-12-01) ; T150 (2026-11-26) ; signalements (2026-11-24) : T140 à T143 ; 102, puis neuf des questions produit (T120 à T128) et sept de l'argent (T110 à T116), 2026-11-23
    for (const code of ['X1', 'T0', 'T1000', 't1', 'F']) {
      await assert.rejects(base.sql`insert into modeles_versions (code, contenu, empreinte, auteur) values (${code}, 'x', ${'a'.repeat(64)}, 'a@exemple.test')`, code);
    }
    await assert.rejects(enregistrerModele(base.db, { auteur: EQUIPE, code: 'T199', contenu: 'x', attendue: 'a'.repeat(64) }), (e) => e instanceof RefusModele && e.code === 'code_inconnu');
  });

  it('H11 : un enregistrement par l\'équipe est validé (validee_par = auteur, instant posé) ; journal modele_<code> ; le code devient choisissable', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui') on conflict (cle) do update set valeur = 'oui'`; // porte H8 exigée : depuis le 2026-11-22, absente, un texte de templates/ vaut validé (Simon)
    const t21 = lireMd(fichierDuModele('T21'));
    const nouveau = t21.replace('Merci pour votre message', 'Merci beaucoup pour votre message');
    const r = await enregistrerModele(base.db, { auteur: ' Cindy@Exemple.test ', code: 'T21', contenu: nouveau, attendue: empreinteModele(t21) });
    assert.equal(r.issue, 'change');
    const [v] = await base.sql`select validee_par, validee_le, active from modeles_versions where code = 'T21'`;
    assert.deepEqual([v?.validee_par, v?.active], [EQUIPE, true]);
    assert.ok(!Number.isNaN(new Date(v!.validee_le as string).getTime()));
    assert.deepEqual([...await codesValides(base.db)], ['T21']);
    const journal = await base.sql`select auteur, cle, motif from journal_reglages order by id`;
    assert.deepEqual(journal.map((x) => [x.auteur, x.cle, x.motif]), [[EQUIPE, 'modele_T21', 'enregistrement']]);
    // Retour à la version précédente (le fichier) : plus aucune version active, donc plus aucun code validé.
    await revenirAuFichier(base.db, { auteur: EQUIPE, code: 'T21', attendue: empreinteModele(nouveau) });
    assert.deepEqual([...await codesValides(base.db)], []);
  });

  it('une version non validée n\'est jamais choisie : codesValides l\'ignore, et le moteur hors ombre ne la rend pas admissible', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    // Porte H8 non exigée (clé absente, décision de Simon du 2026-11-22) : tout texte de templates/ vaut validé, codes nouveaux compris ; exigée : seule l'active validée.
    await base.sql`delete from parametres where cle = 'validation_textes_requise'`;
    const parDefaut = await codesValides(base.db);
    assert.ok(['T1', 'T21', 'T27', 'T66', 'T33', 'T71'].every((c) => parDefaut.has(c)), JSON.stringify([...parDefaut]));
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'zzz')`;
    assert.deepEqual([...await codesValides(base.db)], [], 'valeur illisible : exigée (jamais une porte supposée ouverte)');
    await base.sql`delete from parametres where cle = 'validation_textes_requise'`;
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui') on conflict (cle) do update set valeur = 'oui'`; // porte H8 exigée : depuis le 2026-11-22, absente, un texte de templates/ vaut validé (Simon)
    const t21 = lireMd(fichierDuModele('T21'));
    await base.db.insert(s.modelesVersions).values({ code: 'T21', contenu: t21, empreinte: empreinteModele(t21), auteur: EQUIPE, active: true });
    const valides = await codesValides(base.db);
    assert.deepEqual([...valides], []);
    // Faits de reprise minimaux qui rendent T21 admissible en ombre (mêmes conditions que core/moteur.test.ts) : hors ombre, la liste est vide.
    const faits = {
      exceptionOrigine: 'hors_perimetre', intention: 'autre_sav', familles: [], signaux: [], sousType: null, numeroRetenu: null, numeroFaible: false, numerosStricts: 0,
      numerosNonAncres: 0, citationPresente: false, objetDeReponse: false, commandeAvantMessage: false, remboursement: false, identiteConfirmee: false, vetosTexte: [],
      paysTiersListe: false,
    } as never;
    const entree = { expediteur: { authentifie: true, replyToDifferent: false }, fil: { etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null }, historiqueLu: true } as never;
    assert.ok(admissibles(entree, faits, valides, true).some((f) => f.code === 'T21'));
    assert.deepEqual(admissibles(entree, faits, valides, false), []);
    // Validée par l'écran « Valider » : choisissable hors ombre.
    assert.deepEqual(await validerTexteEnVigueur(base.db, { auteur: EQUIPE, code: 'T21', attendue: empreinteModele(t21) }), { issue: 'validee' });
    assert.deepEqual(admissibles(entree, faits, await codesValides(base.db), false).map((f) => f.code), ['T21']);
  });

  it('valeur à renseigner : le texte qui garde son marqueur s\'enregistre (validé) et reste incomplet ; rempli par l\'équipe, il ne l\'est plus', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    const md = lireMd(zone.fichier);
    assert.deepEqual([...await codesIncomplets(base.db, [ZONE, 'T21'])], [ZONE]);
    const garde = md.replace('Nous restons à votre disposition', 'Nous restons bien à votre disposition');
    assert.equal((await enregistrerModele(base.db, { auteur: EQUIPE, code: ZONE, contenu: garde, attendue: empreinteModele(md) })).issue, 'change');
    assert.deepEqual([...await codesIncomplets(base.db, [ZONE])], [ZONE]);
    const rempli = garde.replace('{A_RENSEIGNER:zone_livree}', 'en Belgique');
    const r = await enregistrerModele(base.db, { auteur: EQUIPE, code: ZONE, contenu: rempli, attendue: empreinteModele(garde) });
    assert.equal(r.issue, 'change');
    assert.deepEqual([...await codesIncomplets(base.db, [ZONE])], []);
    // Retour à la version précédente : le marqueur revient, le modèle redevient incomplet.
    const [precedente] = await base.sql`select id from modeles_versions where code = ${ZONE} and not active order by id desc limit 1`;
    await revenirAVersion(base.db, { auteur: EQUIPE, code: ZONE, id: Number(precedente!.id), attendue: empreinteModele(rempli) });
    assert.deepEqual([...await codesIncomplets(base.db, [ZONE])], [ZONE]);
    // Un marqueur non déclaré pour ce code : refusé avant la base.
    await assert.rejects(enregistrerModele(base.db, { auteur: EQUIPE, code: ZONE, contenu: garde.replace('Oui,', '{A_RENSEIGNER:autre} Oui,'), attendue: empreinteModele(garde) }),
      (e) => e instanceof RefusModele && e.code === 'modele_invalide' && e.detail === 'marqueur_inconnu:autre');
  });

  // Revue de la tranche 3a : une valeur à renseigner retirée sans valeur laisserait un trou (« Oui, nous livrons . ») et le modèle passerait pour complet.
  it('valeur effacée sans valeur : refusée par le magasin (valeur_effacee), depuis le fichier comme depuis une version en base ; rien n\'est écrit', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    const md = lireMd(zone.fichier);
    const trou = md.replace('{A_RENSEIGNER:zone_livree}', '');
    await assert.rejects(enregistrerModele(base.db, { auteur: EQUIPE, code: ZONE, contenu: trou, attendue: empreinteModele(md) }),
      (e) => e instanceof RefusModele && e.code === 'modele_invalide' && e.detail === 'valeur_effacee:zone_livree');
    const garde = md.replace('Nous restons à votre disposition', 'Nous restons bien à votre disposition');
    await enregistrerModele(base.db, { auteur: EQUIPE, code: ZONE, contenu: garde, attendue: empreinteModele(md) });
    await assert.rejects(enregistrerModele(base.db, { auteur: EQUIPE, code: ZONE, contenu: garde.replace(' {A_RENSEIGNER:zone_livree}', ''), attendue: empreinteModele(garde) }),
      (e) => e instanceof RefusModele && e.detail === 'valeur_effacee:zone_livree');
    assert.equal((await base.sql`select count(*)::int as n from modeles_versions`)[0]!.n, 1, 'seule la version gardée est écrite');
    assert.deepEqual([...await codesIncomplets(base.db, [ZONE])], [ZONE], 'toujours à compléter');
  });

  it('écran « Valider » : le fichier en vigueur devient une version active validée, journalisée (validation_fichier) ; une version active non validée est validée', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    // Code du catalogue sans valeur à renseigner (commande introuvable) : le fichier se valide tel quel.
    const sans = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'COMMANDE_INTROUVABLE')!;
    assert.equal(sans.valeurs.length, 0);
    const SANS = sans.code as CodeModele;
    const md = lireMd(sans.fichier);
    assert.deepEqual(await validerTexteEnVigueur(base.db, { auteur: EQUIPE, code: SANS, attendue: empreinteModele(md) }), { issue: 'validee' });
    const [v] = await base.sql`select contenu, validee_par, active, id from modeles_versions where code = ${SANS}`;
    assert.deepEqual([v?.contenu, v?.validee_par, v?.active], [md, EQUIPE, true]);
    assert.deepEqual(await validerTexteEnVigueur(base.db, { auteur: EQUIPE, code: SANS, attendue: empreinteModele(md) }), { issue: 'inchange' });
    // Version active non validée (enregistrée avant H11) : validée en place.
    await base.sql`update modeles_versions set validee_par = null, validee_le = null where id = ${v!.id}`;
    assert.deepEqual(await validerTexteEnVigueur(base.db, { auteur: 'myriam@exemple.test', code: SANS, attendue: empreinteModele(md) }), { issue: 'validee' });
    const journal = await base.sql`select motif from journal_reglages order by id`;
    assert.deepEqual(journal.map((x) => x.motif), [MOTIF_VALIDATION_FICHIER, motifValidation(Number(v!.id))]);
    // Page périmée : refus, rien n'est écrit.
    await assert.rejects(validerTexteEnVigueur(base.db, { auteur: EQUIPE, code: SANS, attendue: 'b'.repeat(64) }), (e) => e instanceof RefusModele && e.code === 'version_changee');
  });

  it('parcours réel (défaut 3) : un texte qui garde une case « À renseigner » ne se valide pas tel quel (a_completer), du fichier comme d\'une version en base ; rien n\'est écrit', async () => {
    await base.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    const md = lireMd(zone.fichier);
    await assert.rejects(validerTexteEnVigueur(base.db, { auteur: EQUIPE, code: ZONE, attendue: empreinteModele(md) }), (e) => e instanceof RefusModele && e.code === 'a_completer');
    assert.equal((await base.sql`select count(*)::int as n from modeles_versions`)[0]!.n, 0);
    // Version en base encore incomplète et non validée : refusée aussi.
    await base.sql`insert into modeles_versions (code, contenu, empreinte, auteur, active) values (${ZONE}, ${md}, ${empreinteModele(md)}, ${EQUIPE}, true)`;
    await assert.rejects(validerTexteEnVigueur(base.db, { auteur: EQUIPE, code: ZONE, attendue: empreinteModele(md) }), (e) => e instanceof RefusModele && e.code === 'a_completer');
    const [v] = await base.sql`select validee_par from modeles_versions where code = ${ZONE}`;
    assert.equal(v?.validee_par, null);
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n, 0);
  });
});
