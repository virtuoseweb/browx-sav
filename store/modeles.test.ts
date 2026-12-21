// Modèles versionnés (lot L5a) : écriture (refus avant la base, transaction et journal), source du moteur (base, sinon fichier, jamais un
// repli), empreinte de configuration de la version du routeur, migration 0013. Aucune base vive ici : requêtes lues en SQL, fausses
// transactions ; l'unicité de la version active, l'atomicité et le verrou sont joués sur une base locale jetable, hors suite.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { CODES_ENVOYABLES, CODES_MODELE, ErreurModele, FORMAT_CODE_MODELE, FICHIERS_TICKETS, empreinteModele, fichierMessage, lireMd, rendreMessage } from '../core/modeles.ts';
import type { CodeModele } from '../core/modeles.ts';
import { CODES_MODELES_MANQUANTS, CODES_NEGOCIATION } from '../core/route/types.ts';
import type { Sortie } from '../core/route/types.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { creerApresDecision } from '../jobs/brouillons.ts';
import type { DepotBrouillons } from '../jobs/brouillons.ts';
import { creerEcriture, suiviDe } from '../jobs/actions.ts';
import type { DepotEcriture, OutilsEcriture } from '../jobs/actions.ts';
import { versionDuRouteur } from '../jobs/passage.ts';
import type { ContexteDecision } from '../jobs/passage.ts';
import { hacherDemandeur, reglagesDeLignes } from './db.ts';
import type { Db } from './db.ts';
import {
  MOTIF_ENREGISTREMENT, MOTIF_RETOUR_FICHIER, RefusModele, configurationEnTexte, reglagesDeDecision, reglagesDesParcours, valeursRenseignees, contenuActif, empreinteConfiguration, enregistrerModele, renvoiSurManqueOuvert, moteurEnvoiOuvert, brouillonsOuverts,
  motifRetour, requeteHistorique, requeteVersionActive, revenirAuFichier, revenirAVersion,
} from './modeles.ts';
import { FORMAT_CODE_MODELE_BASE } from './schema.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

// postgres() est paresseux : aucune socket ne s'ouvre sans requête.
const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
const sansBase = new Proxy({}, { get: () => () => { throw new Error('la base ne doit pas être touchée'); } }) as unknown as Db;
const refus = (code: string, detail?: string) => (e: unknown) => e instanceof RefusModele && e.code === code && (detail === undefined || e.detail === detail);

const T1 = lireMd(fichierMessage('T1'));
const T1_MODIFIE = T1.replace('Merci pour votre message.', 'Merci beaucoup pour votre message.');

// Fausse base : `active` est la version active relue (null = aucune) ; select lit cette ligne, update et insert sont notés dans l'ordre.
function baseFactice(active: { id: number; contenu: string } | null, versions: { id: number; code: string; contenu: string }[] = []) {
  const ecritures: string[] = [];
  const ligneActive = active === null ? [] : [{ id: active.id, contenu: active.contenu, empreinte: empreinteModele(active.contenu) }];
  const chaine = (lignes: unknown[]) => ({ from: () => ({ where: () => ({ limit: async () => lignes }) }) });
  const tx = {
    execute: async () => {
      ecritures.push('verrou');
      return [];
    },
    select: () => chaine(ligneActive),
    update: () => ({ set: (v: unknown) => ({ where: async () => void ecritures.push(`update:${JSON.stringify(v)}`) }) }),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        // valideeLe : sql`now()` (objet de drizzle) noté « now() » ; la date réelle est prouvée sur base jetable (store/migration-0043.test.ts).
        ecritures.push(`insert:${JSON.stringify({ ...v, contenu: v.contenu === undefined ? undefined : empreinteModele(String(v.contenu)), valideeLe: v.valideeLe === undefined ? undefined : 'now()' })}`);
        return Object.assign(Promise.resolve([]), { returning: async () => [{ id: 42 }] });
      },
    }),
  };
  const base = {
    transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
    select: () => chaine(versions),
  } as unknown as Db;
  return { base, ecritures };
}

describe('modèles versionnés : codes et migration 0013', () => {
  it('forme des codes de la table (0043) = celle du parseur ; chaque code du parseur, catalogue H10 compris, y entre ; la liste fermée reste au code', () => {
    assert.equal(FORMAT_CODE_MODELE_BASE, FORMAT_CODE_MODELE.source);
    for (const c of CODES_MODELE) assert.match(c, new RegExp(FORMAT_CODE_MODELE_BASE), c);
    for (const c of ['T0', 'T1000', 'X1', 't1', 'T01', 'F']) assert.doesNotMatch(c, new RegExp(FORMAT_CODE_MODELE_BASE), c);
    const sql = readFileSync(new URL('./migrations/0043_modeles_versions_codes_forme.sql', import.meta.url), 'utf8');
    // T66 (lot conversation L2) et T150 (SUIVI-LIVRE-1126) sont postérieurs à 0043 et à ses prédécesseurs : leurs listes figées ne les portent pas (la
    // contrainte actuelle est la forme du code, ils y entrent ; aucune migration).
    const SANS_T66 = CODES_ENVOYABLES.filter((c) => !['T66', 'T150', 'T170', 'F8', ...CODES_NEGOCIATION, ...CODES_MODELES_MANQUANTS, 'T38', 'T24'].includes(c));
    // T24 (RELANCE-PIECES-REPONSE-1221) devient code du routeur après ces listes figées : la forme du code l'admet, aucune migration.
    // F8 (relance de la réclamation F1, décision de Brow.X du 2026-11-30) est postérieur aussi : la forme du code l'admet, aucune migration.
    assert.ok(CODES_ENVOYABLES.includes('F8' as never) && new RegExp(FORMAT_CODE_MODELE_BASE).test('F8'));
    assert.ok(CODES_ENVOYABLES.includes('T150' as never) && new RegExp(FORMAT_CODE_MODELE_BASE).test('T150'));
    assert.ok(CODES_ENVOYABLES.includes('T66' as never) && new RegExp(FORMAT_CODE_MODELE_BASE).test('T66'));
    // NEGO-1201 (2026-12-01) : T160 à T165, codes du routeur postérieurs aussi ; la forme du code les admet, aucune migration.
    for (const c of CODES_NEGOCIATION) assert.ok(CODES_ENVOYABLES.includes(c as never) && new RegExp(FORMAT_CODE_MODELE_BASE).test(c), c);
    // FACTURE-1201 (2026-12-01) : T170, code du routeur postérieur aussi ; la forme du code l'admet, aucune migration.
    assert.ok(CODES_ENVOYABLES.includes('T170' as never) && new RegExp(FORMAT_CODE_MODELE_BASE).test('T170'));
    // MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182, codes du routeur postérieurs aussi ; la forme du code les admet, aucune migration.
    for (const c of CODES_MODELES_MANQUANTS) assert.ok(CODES_ENVOYABLES.includes(c as never) && new RegExp(FORMAT_CODE_MODELE_BASE).test(c), c);
    // COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : T38, code du routeur postérieur aussi ; la forme du code l'admet, aucune migration.
    assert.ok(CODES_ENVOYABLES.includes('T38' as never) && new RegExp(FORMAT_CODE_MODELE_BASE).test('T38'));
    const ordres = sql.split('--> statement-breakpoint').map((o) => o.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim());
    assert.deepEqual(ordres, [
      'ALTER TABLE "modeles_versions" DROP CONSTRAINT "modeles_versions_code";',
      `ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" ~ '${FORMAT_CODE_MODELE_BASE}');`,
    ]);
    // Retour arrière écrit : la liste de 0039, celle des codes envoyables.
    assert.ok(sql.includes(`--   ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" in (${SANS_T66.map((c) => `'${c}'`).join(', ')}));`));
  });

  it('0013 additive : une table, une colonne nullable modele_empreinte sur brouillons, envois, tickets et tickets_simules, deux index ; une seule active par code', () => {
    const sql = readFileSync(new URL('./migrations/0013_modeles_versions.sql', import.meta.url), 'utf8');
    const ordres = sql.split('--> statement-breakpoint').map((o) => o.trim().split(/\s+/).slice(0, 4).join(' '));
    assert.deepEqual(ordres, [
      'CREATE TABLE "modeles_versions" (', 'ALTER TABLE "brouillons" ADD', 'ALTER TABLE "envois" ADD', 'ALTER TABLE "tickets" ADD', 'ALTER TABLE "tickets_simules" ADD',
      'CREATE UNIQUE INDEX "modeles_versions_une_active"', 'CREATE INDEX "modeles_versions_code" ON',
    ]);
    for (const t of ['brouillons', 'envois', 'tickets', 'tickets_simules']) assert.match(sql, new RegExp(`ALTER TABLE "${t}" ADD COLUMN "modele_empreinte" text;`));
    assert.match(sql, /CREATE UNIQUE INDEX "modeles_versions_une_active" ON "modeles_versions" USING btree \("code"\) WHERE "modeles_versions"\."active";/);
    assert.doesNotMatch(sql, /\b(DROP|DELETE|UPDATE|RENAME)\b/);
    assert.deepEqual([...sql.matchAll(/^\t"([a-z_]+)" /gm)].map((m) => m[1]), ['id', 'code', 'contenu', 'empreinte', 'auteur', 'cree_le', 'active']);
    // 0013 garde ses 14 codes d'origine (jamais réécrite) ; 0037 élargit la contrainte aux sept messages de T10 à T18.
    for (const c of CODES_ENVOYABLES.filter((x) => !['T10', 'T11', 'T12', 'T13', 'T15', 'T16', 'T18', 'T19', 'T20', 'T21', 'T22', 'T66', 'T150', 'T170', 'F8', ...CODES_NEGOCIATION, ...CODES_MODELES_MANQUANTS, 'T38', 'T24'].includes(x))) assert.ok(sql.includes(`'${c}'`), c);
  });

  it('0037 : retire puis repose la seule contrainte modeles_versions_code, avec tous les codes du parseur ; journal à la suite', () => {
    const sql = readFileSync(new URL('./migrations/0037_modeles_versions_codes_t10_t18.sql', import.meta.url), 'utf8');
    const ordres = sql.split('--> statement-breakpoint').map((o) => o.trim());
    assert.equal(ordres.length, 2);
    assert.equal(ordres[0], 'ALTER TABLE "modeles_versions" DROP CONSTRAINT "modeles_versions_code";');
    // Liste figée de 0037 (T1 à T13, T15, T16, T18, F1 à F5) ; 0039 la réécrit avec T19 à T22 (test suivant).
    const DE_0037 = CODES_ENVOYABLES.filter((c) => !['T19', 'T20', 'T21', 'T22', 'T66', 'T150', 'T170', 'F8', ...CODES_NEGOCIATION, ...CODES_MODELES_MANQUANTS, 'T38', 'T24'].includes(c));
    assert.equal(ordres[1], `ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" in (${DE_0037.map((c) => `'${c}'`).join(', ')}));`);
    assert.doesNotMatch(sql, /\b(DELETE|UPDATE|RENAME|TRUNCATE)\b/);
    const { entries } = JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; tag: string; when: number }[] };
    // 0037 et celle qui la précède (une migration plus récente peut la suivre : 0038, validations_dossier).
    const i = entries.findIndex((x) => x.tag === '0037_modeles_versions_codes_t10_t18');
    const [avant, e] = [entries[i - 1], entries[i]];
    assert.equal(e!.tag, '0037_modeles_versions_codes_t10_t18');
    assert.equal(e!.idx, avant!.idx + 1);
    assert.ok(e!.when > avant!.when);
  });

  it('0039 : retire puis repose la contrainte modeles_versions_code avec T19 à T22 (liste du parseur) ; journal à la suite de 0038, idx et when croissants', () => {
    const sql = readFileSync(new URL('./migrations/0039_modeles_versions_codes_t19_t22.sql', import.meta.url), 'utf8');
    const ordres = sql.split('--> statement-breakpoint').map((o) => o.trim());
    assert.equal(ordres[0], 'ALTER TABLE "modeles_versions" DROP CONSTRAINT "modeles_versions_code";');
    assert.equal(ordres[1]!.split('\n')[0], `ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" in (${CODES_ENVOYABLES.filter((c) => !['T66', 'T150', 'T170', 'F8', ...CODES_NEGOCIATION, ...CODES_MODELES_MANQUANTS, 'T38', 'T24'].includes(c)).map((c) => `'${c}'`).join(', ')}));`);
    for (const c of ['T19', 'T20', 'T21', 'T22']) assert.ok(CODES_ENVOYABLES.includes(c as never) && ordres[1]!.includes(`'${c}'`), c);
    assert.doesNotMatch(sql, /\b(DELETE|UPDATE|RENAME|TRUNCATE)\b/);
    const { entries } = JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; tag: string; when: number }[] };
    const i = entries.findIndex((x) => x.tag === '0039_modeles_versions_codes_t19_t22');
    assert.ok(i > 0);
    assert.equal(entries[i]!.idx, entries[i - 1]!.idx + 1);
    assert.equal(entries[i - 1]!.tag, '0038_validations_dossier');
    assert.ok(entries[i]!.when > entries[i - 1]!.when);
  });

  it('lectures : version active par code exact, historique le plus récent d\'abord', () => {
    const a = requeteVersionActive(db, 'T3').toSQL();
    assert.match(a.sql, /where \("modeles_versions"\."code" = \$1 and "modeles_versions"\."active" = \$2\) limit \$3$/);
    assert.deepEqual(a.params, ['T3', true, 1]);
    const h = requeteHistorique(db, 'F1', 20).toSQL();
    assert.match(h.sql, /where "modeles_versions"\."code" = \$1 order by "modeles_versions"\."id" desc limit \$2$/);
  });
});

describe('enregistrer une version : validée par le parseur avant la base, puis transaction et journal', () => {
  it('refus avant toute base : code inconnu, auteur illisible, contenu que le parseur refuse (détail lisible : code et noms)', async () => {
    const d = { auteur: 'equipe@exemple.test', code: 'T1', contenu: T1_MODIFIE, attendue: empreinteModele(T1) };
    await assert.rejects(enregistrerModele(sansBase, { ...d, code: 'T87' }), refus('code_inconnu')); // T86 existe depuis les flux manquants (2026-11-23)
    await assert.rejects(enregistrerModele(sansBase, { ...d, code: 'T17' }), refus('code_inconnu'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, code: 'modele_T1' }), refus('code_inconnu'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, auteur: 'pas une adresse' }), refus('auteur_invalide'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, contenu: T1.replace('Merci', '{remise} Merci') }), refus('modele_invalide', 'variable_manquante:remise'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, contenu: T1.replace('Merci', 'Écrivez à cliente@exemple.test. Merci') }), refus('modele_invalide', 'donnee_personnelle:adresse_email'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, contenu: T1.replace('Merci', 'Commande #15400. Merci') }), refus('modele_invalide', 'donnee_personnelle:numero_commande'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, contenu: T1.replaceAll('```', '') }), refus('modele_invalide', 'modele_illisible:client-colisee-en-attente.fr.md'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, contenu: '' }), refus('modele_invalide', 'texte_trop_long:contenu'));
  });

  it('première version d\'un code : verrou, nouvelle version active, journal modele_<code> avec avant = empreinte du fichier, après = la nouvelle', async () => {
    const { base, ecritures } = baseFactice(null);
    const r = await enregistrerModele(base, { auteur: ' Equipe@Exemple.test ', code: 'T1', contenu: T1_MODIFIE.replaceAll('\n', '\r\n'), attendue: empreinteModele(T1) });
    assert.deepEqual(r, { issue: 'change', id: 42, avant: empreinteModele(T1), apres: empreinteModele(T1_MODIFIE) });
    assert.deepEqual(ecritures, [
      'verrou',
      // H11 : l'enregistrement vaut validation, par la même personne, au même instant.
      `insert:${JSON.stringify({ code: 'T1', contenu: empreinteModele(T1_MODIFIE), empreinte: empreinteModele(T1_MODIFIE), auteur: 'equipe@exemple.test', active: true, valideePar: 'equipe@exemple.test', valideeLe: 'now()' })}`,
      `insert:${JSON.stringify({ auteur: 'equipe@exemple.test', cle: 'modele_T1', avant: empreinteModele(T1), apres: empreinteModele(T1_MODIFIE), motif: MOTIF_ENREGISTREMENT })}`,
    ]);
  });

  it('une version active existe : elle est désactivée avant l\'insertion de la nouvelle ; contenu identique à l\'effectif : rien n\'est écrit', async () => {
    const { base, ecritures } = baseFactice({ id: 7, contenu: T1_MODIFIE });
    await enregistrerModele(base, { auteur: 'equipe@exemple.test', code: 'T1', contenu: T1, attendue: empreinteModele(T1_MODIFIE) });
    assert.equal(ecritures[1], 'update:{"active":false}');
    assert.match(ecritures[2]!, /^insert:\{"code":"T1"/);
    assert.match(ecritures[3]!, new RegExp(`"avant":"${empreinteModele(T1_MODIFIE)}","apres":"${empreinteModele(T1)}"`));
    const meme = baseFactice({ id: 7, contenu: T1_MODIFIE });
    assert.deepEqual(await enregistrerModele(meme.base, { auteur: 'equipe@exemple.test', code: 'T1', contenu: T1_MODIFIE, attendue: empreinteModele(T1_MODIFIE) }), { issue: 'inchange' });
    assert.deepEqual(meme.ecritures, ['verrou']);
    const fichier = baseFactice(null);
    assert.deepEqual(await enregistrerModele(fichier.base, { auteur: 'equipe@exemple.test', code: 'T1', contenu: T1, attendue: empreinteModele(T1) }), { issue: 'inchange' });
  });

  it('retour à une version : nouvelle version au même contenu, motif retour_version_<id> ; version d\'un autre code ou inconnue : refus', async () => {
    const { base, ecritures } = baseFactice({ id: 9, contenu: T1 }, [{ id: 3, code: 'T1', contenu: T1_MODIFIE }]);
    assert.equal((await revenirAVersion(base, { auteur: 'equipe@exemple.test', code: 'T1', id: 3, attendue: empreinteModele(T1) })).issue, 'change');
    assert.match(ecritures.at(-1)!, new RegExp(`"motif":"${motifRetour(3)}"`));
    assert.match(ecritures.at(-2)!, new RegExp(`"empreinte":"${empreinteModele(T1_MODIFIE)}"`));
    await assert.rejects(revenirAVersion(baseFactice(null, []).base, { auteur: 'equipe@exemple.test', code: 'T1', id: 4, attendue: empreinteModele(T1) }), refus('version_inconnue'));
  });

  it('retour au fichier : la version active est désactivée (aucune copie en base), journalisé ; aucune active : rien n\'est écrit', async () => {
    // Même une copie en base identique au fichier est désactivée : le fichier refait foi, une correction future par Git atteint les clientes.
    for (const contenu of [T1_MODIFIE, T1]) {
      const f = baseFactice({ id: 9, contenu });
      assert.deepEqual(await revenirAuFichier(f.base, { auteur: 'equipe@exemple.test', code: 'T1', attendue: empreinteModele(contenu) }),
        { issue: 'fichier', avant: empreinteModele(contenu), apres: empreinteModele(T1) });
      assert.deepEqual(f.ecritures, [
        'verrou', 'update:{"active":false}',
        `insert:${JSON.stringify({ auteur: 'equipe@exemple.test', cle: 'modele_T1', avant: empreinteModele(contenu), apres: empreinteModele(T1), motif: MOTIF_RETOUR_FICHIER })}`,
      ]);
    }
    const sans = baseFactice(null);
    assert.deepEqual(await revenirAuFichier(sans.base, { auteur: 'equipe@exemple.test', code: 'T1', attendue: empreinteModele(T1) }), { issue: 'inchange' });
    assert.deepEqual(sans.ecritures, ['verrou']);
  });

  it('conflit : la version effective a changé depuis l\'ouverture de la page (empreinte attendue différente ou absente) : refus, rien n\'est écrit', async () => {
    // B a ouvert la page sur le fichier ; A a enregistré T1_MODIFIE depuis ; B enregistre : refusé, la version de A reste active.
    const b = baseFactice({ id: 7, contenu: T1_MODIFIE });
    await assert.rejects(enregistrerModele(b.base, { auteur: 'b@exemple.test', code: 'T1', contenu: `${T1}\nAjout de B.\n`, attendue: empreinteModele(T1) }), refus('version_changee'));
    assert.deepEqual(b.ecritures, ['verrou']);
    // Contenu identique à l'active mais page périmée : le conflit passe avant « inchange ».
    await assert.rejects(enregistrerModele(baseFactice({ id: 7, contenu: T1_MODIFIE }).base, { auteur: 'b@exemple.test', code: 'T1', contenu: T1_MODIFIE, attendue: empreinteModele(T1) }), refus('version_changee'));
    const r = baseFactice({ id: 7, contenu: T1_MODIFIE }, [{ id: 3, code: 'T1', contenu: T1 }]);
    await assert.rejects(revenirAVersion(r.base, { auteur: 'b@exemple.test', code: 'T1', id: 3, attendue: empreinteModele(T1) }), refus('version_changee'));
    await assert.rejects(revenirAuFichier(r.base, { auteur: 'b@exemple.test', code: 'T1', attendue: empreinteModele(T1) }), refus('version_changee'));
    assert.deepEqual(r.ecritures, ['verrou', 'verrou']);
    // Empreinte absente ou mal formée (formulaire ancien) : refus avant la base.
    for (const attendue of ['', 'abc']) {
      await assert.rejects(enregistrerModele(sansBase, { auteur: 'b@exemple.test', code: 'T1', contenu: T1_MODIFIE, attendue }), refus('version_changee'));
    }
  });

  it('donnée personnelle dans la prose du .md (hors du bloc) : refus avant la base, rien n\'est gardé en historique', async () => {
    const d = { auteur: 'equipe@exemple.test', code: 'T1', attendue: empreinteModele(T1) };
    await assert.rejects(enregistrerModele(sansBase, { ...d, contenu: `Note : cliente marie.dupont@exemple.test\n\n${T1}` }), refus('modele_invalide', 'donnee_personnelle:adresse_email'));
    await assert.rejects(enregistrerModele(sansBase, { ...d, contenu: `Note : 0033 6 12 34 56 78\n\n${T1}` }), refus('modele_invalide', 'donnee_personnelle:telephone'));
  });
});

// --- Source du moteur : la version active en base au moment du rendu, sinon le fichier ; jamais un repli ---

const baseLecture = (lignes: { contenu: string; empreinte: string; id: number }[] | Error) => ({
  select: () => ({ from: () => ({ where: () => ({ limit: async () => { if (lignes instanceof Error) throw lignes; return lignes; } }) }) }),
}) as unknown as Db;

describe('contenu actif : base, sinon fichier', () => {
  it('version active en base : son contenu ; aucune : le fichier ; lecture en échec : l\'erreur, jamais le fichier', async () => {
    assert.equal(await contenuActif(baseLecture([{ id: 1, contenu: T1_MODIFIE, empreinte: 'e' }]), 'T1'), T1_MODIFIE);
    assert.equal(await contenuActif(baseLecture([]), 'T1'), T1);
    assert.equal(await contenuActif(baseLecture([]), 'F1'), lireMd(FICHIERS_TICKETS.F1));
    await assert.rejects(contenuActif(baseLecture(new Error('base coupée')), 'T1'), /base coupée/);
  });
});

const FIL: FilGmail = {
  id: 'f1',
  messages: [{
    id: 'm1', labelIds: ['INBOX'], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'message-id': '<m1@exemple.test>' },
    de: { nom: 'Cliente', adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 'Ma commande', texte: 'Bonjour, où est ma commande ?', piecesJointes: false,
  }],
};
const sortieT6 = (): Sortie => ({
  route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', modele: 'x', codeMessage: 'T6', actions: [], urgente: false, motif: 'm', regle: 'r',
  prenom: null, variante: null, envoiAuPlusTot: '2026-11-10T09:30:00.000Z',
  diagnostic: { etape: 'x', sansClassifieur: false, numerosStricts: [], numeroRetenu: null, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null },
});
const contexte = (mode: 'brouillon' | 'envoi'): ContexteDecision => ({
  passageId: 1, mode, filId: 'f1', messageGmail: 'm1', decisionId: 10, rejeu: false, demandeurHache: hacherDemandeur('cliente@exemple.test'),
  entree: null, sortie: sortieT6(), commande: null, expeditions: [],
});
const T6 = lireMd(fichierMessage('T6'));
const T6_BASE = T6.replace(/^(Bonjour,?)$/m, '$1\n\nVersion de Brow.X en base.');
const T6_INVALIDE = T6.replace(/^(Bonjour,?)$/m, '$1\n\n[à compléter]');
const source = (contenus: Partial<Record<CodeModele, string | Error>>) => async (code: CodeModele): Promise<string> => {
  const c = contenus[code];
  if (c instanceof Error) throw c;
  return c ?? lireMd(code.startsWith('F') ? FICHIERS_TICKETS[code as 'F1'] : fichierMessage(code as 'T1'));
};

describe('mode brouillon : le contenu actif est rendu, une version invalide n\'est jamais remplacée par le fichier', () => {
  function brouillons(modeles?: ReturnType<typeof source>) {
    const lignes: Record<string, unknown>[] = [];
    const textes: string[] = [];
    const depot: DepotBrouillons = {
      ajouterBrouillon: async (l) => lignes.push({ ...l }),
      majBrouillon: async (id, maj) => void Object.assign(lignes[id - 1]!, maj),
      ticketSimule: async () => {},
    };
    const apres = creerApresDecision({
      depot, journal: () => {}, modeles,
      outils: { lireFil: async () => FIL, creer: async (d) => (textes.push(d.texte), { id: 'd1', threadId: 'f1' }) },
    });
    return { apres, lignes, textes };
  }

  it('version en base : son texte part au brouillon ; sans source (fichiers) : le texte du fichier', async () => {
    assert.ok(T6_BASE.includes('Version de Brow.X en base.'));
    const b = brouillons(source({ T6: T6_BASE }));
    await b.apres(contexte('brouillon'));
    assert.match(b.textes[0]!, /Version de Brow\.X en base\./);
    // La ligne du brouillon garde l'empreinte du contenu rendu (une version changée en cours de passage reste traçable).
    assert.equal(b.lignes[0]!.modeleEmpreinte, empreinteModele(T6_BASE));
    const f = brouillons();
    await f.apres(contexte('brouillon'));
    assert.doesNotMatch(f.textes[0]!, /Version de Brow\.X en base\./);
    assert.ok(f.textes[0]!.includes(rendreMessage('T6', {}).corps));
    assert.equal(f.lignes[0]!.modeleEmpreinte, empreinteModele(T6));
  });

  it('ticket simulé : l\'empreinte du modèle rendu est gardée ; rendu impossible : null', async () => {
    const simules: Record<string, unknown>[] = [];
    const depot: DepotBrouillons = { ajouterBrouillon: async () => 1, majBrouillon: async () => {}, ticketSimule: async (l) => void simules.push({ ...l }) };
    const F1_BASE = lireMd(FICHIERS_TICKETS.F1).replace('| Sujet | `', '| Sujet | `Brow.X : ');
    const apres = creerApresDecision({ depot, journal: () => {}, modeles: source({ F1: F1_BASE }), outils: { lireFil: async () => FIL, creer: async () => ({ id: 'd', threadId: 'f1' }) } });
    const c = contexte('brouillon');
    const colis = [{ numeroSuivi: 'S1', transporteur: 'CPR_X' }];
    const ctx = { ...c, sortie: { ...c.sortie, codeMessage: null, actions: ['F1', 'F2'] }, expeditions: [{ colis }] } as unknown as ContexteDecision;
    ctx.sortie.diagnostic.numeroRetenu = '#15400';
    await apres(ctx);
    assert.deepEqual(simules.map((l) => [l.codeAction, l.modeleEmpreinte]), [['F1', empreinteModele(F1_BASE)], ['F2', null]]);
  });

  it('version en base invalide : ligne en erreur (modele_illisible:residu), aucun brouillon ; lecture en échec : l\'erreur remonte', async () => {
    const b = brouillons(source({ T6: T6_INVALIDE }));
    await b.apres(contexte('brouillon'));
    assert.deepEqual(b.textes, []);
    assert.deepEqual([b.lignes[0]!.statut, b.lignes[0]!.detail], ['erreur', 'modele_illisible:residu']);
    const c = brouillons(source({ T6: new Error('base coupée') }));
    await assert.rejects(c.apres(contexte('brouillon')), /base coupée/);
    assert.deepEqual(c.textes, []);
  });
});

describe('mode envoi : planification et envoi rendent le contenu actif à l\'instant, empreinte du modèle gardée avec prevu', () => {
  function envoi(modeles: ReturnType<typeof source> | undefined) {
    const lignes: Record<string, unknown>[] = [];
    const exceptions: string[] = [];
    const envoyes: string[] = [];
    const tickets: Record<string, unknown>[] = [];
    const depot = {
      async planifier(l: Record<string, unknown>) {
        lignes.push({ ...l, id: lignes.length + 1, statut: 'planifie', route: 'modele_brow_x', actions: [], variante: null, prenomPresent: false, reports: 0 });
        return lignes.length;
      },
      dus: async () => lignes.filter((l) => l.statut === 'planifie'),
      reglages: async (flux: string) => reglagesDeLignes(flux, [{ cle: 'envoi_actif', valeur: 'oui' }, { cle: 'mode_flux_4', valeur: 'envoi' }]),
      nosDuFil: async () => ({ messageIds: [], gmailIds: [] }),
      reserverTicket: async (l: Record<string, unknown>) => (tickets.push({ ...l }), tickets.length),
      issueTicket: async () => {},
      async marquerPrevu(id: number, empreinte: string, modeleEmpreinte?: string) {
        Object.assign(lignes[id - 1]!, { statut: 'prevu', empreinte, modeleEmpreinte });
        return true;
      },
      issue: async (id: number, issue: Record<string, unknown>) => void Object.assign(lignes[id - 1]!, issue),
      exception: async (e: { motif: string }) => void exceptions.push(e.motif),
      annulerEtException: async (id: number, detail: string, e: { motif: string }) => {
        Object.assign(lignes[id - 1]!, { statut: 'annule', detail });
        exceptions.push(e.motif);
      },
    } as unknown as DepotEcriture;
    const outils: OutilsEcriture = {
      // Lot L5 : relecture d'exécution du ticket F1 (jobs/actions.ts ouvrirTicket) : commande lisible et non traitée, suivi relu égal à celui de la décision.
      lireFil: async () => FIL,
      commandeShopify: async () => ({ prenom: null, creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'FULFILLED' }),
      suivi: async () => suiviDe([{ colis: [{ numeroSuivi: 'S1', transporteur: 'CPR_X' }] }] as never), creerTicket: async () => ({ ticket: '1', logId: null }),
      envoyer: async (d) => (envoyes.push(d.texte), { id: 'g1', threadId: 'f1' }), horloge: () => new Date('2026-11-10T10:00:00Z'), attendre: async () => {},
    };
    return { e: creerEcriture({ depot, outils, boite: 'sav@boite.test', plafond: 60, passageMode: 'envoi', journal: () => {}, modeles }), lignes, exceptions, envoyes, tickets };
  }

  it('ticket F1 réel : la réservation porte l\'empreinte du contenu F1 rendu (base ou fichier)', async () => {
    const F1_BASE = lireMd(FICHIERS_TICKETS.F1).replace('| Sujet | `', '| Sujet | `Brow.X : ');
    const w = envoi(source({ F1: F1_BASE }));
    const c = contexte('envoi');
    const ctx = { ...c, sortie: { ...c.sortie, actions: ['F1'] }, expeditions: [{ colis: [{ numeroSuivi: 'S1', transporteur: 'CPR_X' }] }] } as unknown as ContexteDecision;
    ctx.sortie.diagnostic.numeroRetenu = '#15400';
    await w.e.apresDecision(ctx);
    assert.deepEqual(w.tickets.map((t) => [t.codeAction, t.modeleEmpreinte]), [['F1', empreinteModele(F1_BASE)]]);
  });

  it('version en base enregistrée après la décision : le texte actif à l\'envoi part, son empreinte est posée avec prevu', async () => {
    const actifs: Partial<Record<CodeModele, string>> = {};
    const w = envoi(source(actifs));
    await w.e.apresDecision(contexte('envoi'));
    assert.equal(w.lignes[0]!.statut, 'planifie');
    actifs.T6 = T6_BASE; // Brow.X enregistre une version entre la décision et l'envoi
    await w.e.executerDus();
    assert.equal(w.envoyes.length, 1);
    assert.match(w.envoyes[0]!, /Version de Brow\.X en base\./);
    assert.equal(w.lignes[0]!.modeleEmpreinte, empreinteModele(T6_BASE));
    assert.notEqual(w.lignes[0]!.modeleEmpreinte, empreinteModele(T6));
  });

  it('version en base invalide à la décision : jamais planifiée (envoi_non_planifie_rendu) ; à l\'envoi : annulée avec exception, rien ne part', async () => {
    const a = envoi(source({ T6: T6_INVALIDE }));
    await a.e.apresDecision(contexte('envoi'));
    assert.deepEqual([a.lignes, a.exceptions], [[], ['envoi_non_planifie_rendu']]);
    const actifs: Partial<Record<CodeModele, string>> = {};
    const b = envoi(source(actifs));
    await b.e.apresDecision(contexte('envoi'));
    actifs.T6 = T6_INVALIDE;
    await b.e.executerDus();
    assert.deepEqual(b.envoyes, []);
    assert.deepEqual([b.lignes[0]!.statut, b.lignes[0]!.detail], ['annule', 'rendu:modele_illisible:residu']);
    assert.deepEqual(b.exceptions, ['envoi_annule_rendu:modele_illisible:residu']);
  });

  it('lecture en base en échec à l\'envoi : l\'erreur remonte, rien ne part, la ligne reste planifie (jamais le fichier)', async () => {
    const actifs: Partial<Record<CodeModele, string | Error>> = {};
    const w = envoi(source(actifs));
    await w.e.apresDecision(contexte('envoi'));
    actifs.T6 = new Error('base coupée');
    await assert.rejects(w.e.executerDus(), /base coupée/);
    assert.deepEqual([w.envoyes, w.lignes[0]!.statut], [[], 'planifie']);
  });

  it('branchement réel : jobs/brouillons.ts et jobs/actions.ts passent la source en base (sourceModelesReelle) à leur exécuteur', () => {
    const b = readFileSync(new URL('../jobs/brouillons.ts', import.meta.url), 'utf8');
    assert.match(b, /return creerApresDecision\(\{\n\s+depot: depotReel\(db\), journal, modeles: sourceModelesReelle\(db\),/);
    const a = readFileSync(new URL('../jobs/actions.ts', import.meta.url), 'utf8');
    assert.match(a, /return creerEcriture\(\{\n\s+depot: depotReel\(db, passage\.passageId, passage\.versionRouteur\),[^\n]*\n\s+modeles: sourceModelesReelle\(db\),/);
    assert.match(a, /requeteMarquerPrevu\(tx, id, empreinte, modeleEmpreinte\)/); // dans la transaction de la réservation (CONVERSATION-PRODUCTEUR-ENVOI)
  });
});

describe('version du routeur : modèles effectifs et réglages de mode compris', () => {
  const modeles = (e: string): [string, string][] => CODES_MODELE.map((c) => [c, c === 'T1' ? e : `e-${c}`]);
  const modes: [string, string][] = [['mode_flux_1', ''], ['mode_flux_2', 'envoi']];

  it('un modèle ou un mode changé change l\'empreinte, donc la version ; l\'ordre ne compte pas', () => {
    const a = configurationEnTexte(modeles('a'), modes);
    assert.equal(configurationEnTexte([...modeles('a')].reverse(), [...modes].reverse()), a);
    assert.notEqual(configurationEnTexte(modeles('b'), modes), a);
    assert.notEqual(configurationEnTexte(modeles('a'), [['mode_flux_1', 'brouillon'], ['mode_flux_2', 'envoi']]), a);
    assert.notEqual(versionDuRouteur(undefined, a), versionDuRouteur(undefined, configurationEnTexte(modeles('b'), modes)));
    assert.notEqual(versionDuRouteur(undefined, a), versionDuRouteur());
    assert.match(versionDuRouteur(undefined, a), /^routeur-[0-9a-f]{12}$/);
  });

  it('empreinteConfiguration lit les versions actives et les modes : aucune version = empreintes des fichiers', async () => {
    // Cinq lectures : versions actives, rangs, modes, l'interrupteur de lecture des pièces (absent : ouverte ; valeur inconnue : coupée), puis
    // `manque_prouve_par_lignes` (R10b : absent, `non` ou valeur inconnue : fermé, rien dans l'empreinte ; `oui` : ouvert, une entrée de plus).
    // Sixième lecture (lot V2) : `renvoi_sur_manque_lignes` et `geste_renvoi` en une requête (lignes { cle, valeur }) ; ouvert seulement si le premier vaut
    // `oui` ET que le renvoi n'est pas coupé (position `confirme` ou `auto`) ; absent, coupé, valeur inconnue : fermé, rien dans l'empreinte.
    // Neuvième et dixième lectures (PASSAGE-EMPREINTE-REPONSES) : `reponse_reclamation_en_cours` puis `cloture_sur_remerciement` (deux positions : `auto` ouvre, absent ou `coupe`
    // ferme, valeur inconnue : la lecture lève) ; ouvertes, une entrée de plus chacune, fermées l'empreinte d'avant.
    // Septième et huitième lectures (lot V4) : `moteur_actif` et `moteur_envoi` (lignes { cle, valeur }), puis `brouillons_ouverts` ; ouverts seulement sous `oui` et
    // `envoi` (moteur), ou sous une liste canonique de codes de T19 à T22 ; absents, vides, valeur inconnue : fermés, rien dans l'empreinte.
    // Depuis le 2026-11-22 (Simon), `brouillons_ouverts` absent = T19 à T22 ouverts : une entrée de plus dans toute empreinte où la liste n'est pas posée
    // (`modesVides` la porte ; `modesSeuls` pour une liste posée). Onzième lecture : `validation_textes_requise` (absent ou `non` : rien ; `oui` : une entrée).
    const baseDe = (pieces: unknown[], manque: unknown[] = [], renvoi: unknown[] = [], moteur: unknown[] = [], brouillons: unknown[] = [], reclamation: unknown[] = [], merci: unknown[] = [], validation: unknown[] = []) => {
      const lectures: unknown[][] = [[], [], [], pieces, manque, renvoi, moteur, brouillons, reclamation, merci, validation];
      let i = 0;
      const lire = () => {
        const lignes = lectures[i++] ?? [];
        const fin = Object.assign(Promise.resolve(lignes), { orderBy: async () => lignes, groupBy: async () => lignes });
        return { from: () => ({ where: () => fin }) };
      };
      return { select: lire } as unknown as Db;
    };
    const modelesFichiers = CODES_ENVOYABLES.map((c): [string, string] => [c, empreinteModele(lireMd(c.startsWith('F') ? FICHIERS_TICKETS[c as 'F1'] : fichierMessage(c as 'T1')))]);
    // Flux manquants (2026-11-23) : six flux nouveaux, leurs modes entrent dans l'empreinte.
    const modesSeuls = ['flux_1', 'flux_2', 'flux_3', 'flux_4', 'precision', 'question_produit', 'produit_defectueux', 'partenariat',
      'livraison_avant_achat', 'facture', 'professionnel', 'formation', 'code_promo_fidelite', 'frais_retour',
      'remboursement_annulation'].map((f): [string, string] => [`mode_${f}`, '']);
    const modesVides: [string, string][] = [...modesSeuls, ['brouillons_ouverts', 'T19,T20,T21,T22']];
    const attendu = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte']]);
    assert.equal(await empreinteConfiguration(baseDe([])), attendu);
    assert.equal(await empreinteConfiguration(baseDe([{ valeur: 'oui' }])), attendu, 'oui = absente');
    const coupee = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'coupee']]);
    assert.equal(await empreinteConfiguration(baseDe([{ valeur: 'non' }])), coupee);
    assert.equal(await empreinteConfiguration(baseDe([{ valeur: 'peut-etre' }])), coupee, 'valeur inconnue = coupée, même empreinte');
    assert.notEqual(coupee, attendu);
    // R10b : fermé, l'empreinte d'avant est inchangée ; ouvert, elle change (la version du passage avec elle).
    for (const valeur of ['non', 'peut-etre']) assert.equal(await empreinteConfiguration(baseDe([], [{ valeur }])), attendu, `manque ${valeur} = fermé`);
    const ouverte = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['manque_prouve_par_lignes', 'ouvert']]);
    assert.equal(await empreinteConfiguration(baseDe([], [{ valeur: 'oui' }])), ouverte);
    assert.notEqual(ouverte, attendu);
    // Valeur déjà lue par l'appelant : aucune lecture de plus (une seule lecture par passage).
    assert.equal(await empreinteConfiguration(baseDe([], []), undefined, undefined, true), ouverte);
    assert.equal(await empreinteConfiguration(baseDe([], [{ valeur: 'oui' }]), undefined, undefined, false), attendu);
    // V2 : renvoi sur manque prouvé, fermé : empreinte inchangée ; ouvert avec un renvoi réglé : elle change ; renvoi coupé : fermé (aucune décision ne change).
    const ligne = (cle: string, valeur: string) => ({ cle, valeur });
    for (const renvoi of [[], [ligne('renvoi_sur_manque_lignes', 'non'), ligne('geste_renvoi', 'auto')], [ligne('renvoi_sur_manque_lignes', 'oui')],
      [ligne('renvoi_sur_manque_lignes', 'oui'), ligne('geste_renvoi', 'coupe')], [ligne('renvoi_sur_manque_lignes', 'peut-etre'), ligne('geste_renvoi', 'auto')],
      [ligne('renvoi_sur_manque_lignes', 'oui'), ligne('geste_renvoi', 'peut-etre')], [ligne('geste_renvoi', 'auto')]]) {
      assert.equal(await empreinteConfiguration(baseDe([], [], renvoi)), attendu, JSON.stringify(renvoi));
    }
    // Revue de la vague 3 (plan D-V2) : les trois plafonds du renvoi, posés, sont aussi une condition ; un seul absent, retiré ('aucun') ou illisible : fermé.
    const PLAFONDS = [ligne('renvois_max_par_jour', '3'), ligne('renvois_valeur_max_jour_centimes', '10000'), ligne('renvois_max_par_demandeur_90_jours', '2')];
    const OUVRE = [ligne('renvoi_sur_manque_lignes', 'oui'), ligne('geste_renvoi', 'confirme'), ...PLAFONDS];
    for (const sans of PLAFONDS.map((p) => p.cle)) {
      assert.equal(await empreinteConfiguration(baseDe([], [], OUVRE.filter((l) => l.cle !== sans))), attendu, `sans ${sans}`);
    }
    for (const mauvaise of ['aucun', 'zzz', '0']) assert.equal(await empreinteConfiguration(baseDe([], [], [...OUVRE.filter((l) => l.cle !== 'renvois_max_par_jour'), ligne('renvois_max_par_jour', mauvaise)])), attendu, mauvaise);
    const renvoiOuvert = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['renvoi_sur_manque_lignes', 'ouvert']]);
    for (const position of ['confirme', 'auto']) {
      assert.equal(await empreinteConfiguration(baseDe([], [], [ligne('renvoi_sur_manque_lignes', 'oui'), ligne('geste_renvoi', position), ...PLAFONDS])), renvoiOuvert, position);
    }
    assert.notEqual(renvoiOuvert, attendu);
    assert.equal(await empreinteConfiguration(baseDe([], [], []), undefined, undefined, undefined, true), renvoiOuvert, 'valeur déjà lue par l\'appelant');
    assert.equal(await empreinteConfiguration(baseDe([], [], [ligne('renvoi_sur_manque_lignes', 'oui'), ligne('geste_renvoi', 'auto'), ...PLAFONDS]), undefined, undefined, undefined, false), attendu);
    const lue = (lignes: { cle: string; valeur: string }[]) => renvoiSurManqueOuvert({ select: () => ({ from: () => ({ where: async () => lignes }) }) } as unknown as Db);
    assert.equal(await lue(OUVRE), true);
    assert.equal(await lue([ligne('renvoi_sur_manque_lignes', 'oui'), ligne('geste_renvoi', 'confirme')]), false, 'plafonds absents : fermé');
    assert.equal(await lue([ligne('renvoi_sur_manque_lignes', 'oui')]), false, 'renvoi absent = coupé');
    // V4 : moteur_envoi (avec moteur_actif) et brouillons_ouverts, fermés : empreinte inchangée ; ouverts : elle change, chacun à son tour.
    for (const moteur of [[], [ligne('moteur_envoi', 'envoi')], [ligne('moteur_actif', 'oui')], [ligne('moteur_actif', 'oui'), ligne('moteur_envoi', 'ombre')],
      [ligne('moteur_actif', 'oui'), ligne('moteur_envoi', 'peut-etre')], [ligne('moteur_actif', 'non'), ligne('moteur_envoi', 'envoi')]]) {
      assert.equal(await empreinteConfiguration(baseDe([], [], [], moteur)), attendu, JSON.stringify(moteur));
    }
    // Liste vide (tous fermés), hors forme ou inconnue (lue fermée) : sans entrée de brouillons, l'empreinte d'avant le 2026-11-22.
    const fermes = configurationEnTexte(modelesFichiers, [...modesSeuls, ['lecture_pieces_active', 'ouverte']]);
    assert.notEqual(fermes, attendu, 'absent (tous ouverts) et vide (tous fermés) : deux empreintes');
    // Porte H8 exigée (`validation_textes_requise` = oui) : une entrée ; absent ou `non` : rien.
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], [], [], [{ valeur: 'non' }])), attendu);
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], [], [], [{ valeur: 'oui' }])),
      configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['validation_textes_requise', 'oui']]));
    for (const brouillons of [[{ valeur: '' }], [{ valeur: 'T20,T19' }], [{ valeur: 'T99' }]]) {
      assert.equal(await empreinteConfiguration(baseDe([], [], [], [], brouillons)), fermes, JSON.stringify(brouillons));
    }
    for (const brouillons of [[]]) {
      assert.equal(await empreinteConfiguration(baseDe([], [], [], [], brouillons)), attendu, JSON.stringify(brouillons));
    }
    const moteurOuvert = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['moteur_envoi', 'envoi']]);
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [ligne('moteur_actif', 'oui'), ligne('moteur_envoi', 'envoi')])), moteurOuvert);
    const brouillonsT19T20 = configurationEnTexte(modelesFichiers, [...modesSeuls, ['lecture_pieces_active', 'ouverte'], ['brouillons_ouverts', 'T19,T20']]);
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [{ valeur: 'T19,T20' }])), brouillonsT19T20);
    assert.notEqual(moteurOuvert, attendu);
    assert.notEqual(brouillonsT19T20, attendu);
    assert.notEqual(brouillonsT19T20, configurationEnTexte(modelesFichiers, [...modesSeuls, ['lecture_pieces_active', 'ouverte'], ['brouillons_ouverts', 'T19']]));
    // PASSAGE-EMPREINTE-REPONSES : fermées (absentes, `coupe`) l'empreinte est celle d'avant ; chaque position ouverte la change, l'une sans l'autre, et les deux donnent
    // une quatrième ; la même liste que la version de l'ombre (reglagesDesReponses) ; valeur déjà lue par l'appelant : aucune lecture de plus.
    for (const ferme of [[], [{ valeur: 'coupe' }]]) assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], ferme, ferme)), attendu);
    const reclamationOuverte = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['reponse_reclamation_en_cours', 'auto']]);
    const merciOuvert = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['cloture_sur_remerciement', 'auto']]);
    const lesDeux = configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['reponse_reclamation_en_cours', 'auto'], ['cloture_sur_remerciement', 'auto']]);
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], [{ valeur: 'auto' }])), reclamationOuverte);
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], [], [{ valeur: 'auto' }])), merciOuvert);
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], [{ valeur: 'auto' }], [{ valeur: 'auto' }])), lesDeux);
    assert.equal(new Set([attendu, reclamationOuverte, merciOuvert, lesDeux]).size, 4, 'quatre empreintes distinctes');
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], []), undefined, undefined, undefined, undefined, undefined, undefined, { reponseReclamation: true, clotureFormule: false }), reclamationOuverte, 'valeur déjà lue : aucune lecture');
    await assert.rejects(empreinteConfiguration(baseDe([], [], [], [], [], [{ valeur: 'peut-etre' }])), /valeur inconnue/, 'une position inconnue lève, jamais une position supposée');
    // Valeurs déjà lues par l'appelant : aucune lecture de plus.
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], []), undefined, undefined, undefined, undefined, true), moteurOuvert);
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], []), undefined, undefined, undefined, undefined, undefined, ['T19', 'T20']), brouillonsT19T20);
    const luMoteur = (lignes: { cle: string; valeur: string }[]) => moteurEnvoiOuvert({ select: () => ({ from: () => ({ where: async () => lignes }) }) } as unknown as Db);
    assert.equal(await luMoteur([ligne('moteur_actif', 'oui'), ligne('moteur_envoi', 'envoi')]), true);
    assert.equal(await luMoteur([ligne('moteur_envoi', 'envoi')]), false, 'moteur_actif absent = coupé : moteur_envoi sans effet');
    const luBrouillons = (valeur: string | null) => brouillonsOuverts({ select: () => ({ from: () => ({ where: async () => (valeur === null ? [] : [{ valeur }]) }) }) } as unknown as Db);
    assert.deepEqual([await luBrouillons(null), await luBrouillons('T19,T22'), await luBrouillons('T22,T19'), await luBrouillons('T99'), await luBrouillons('')], [['T19', 'T20', 'T21', 'T22'], ['T19', 'T22'], [], [], []]);
    // Simon, 2026-11-22 : flux coupés, suite après pièces et valeurs renseignées (parcours, lus une fois par le passage) et validation des textes exigée
    // (onzième lecture) entrent dans l'empreinte : couper un flux change la version du passage, le remettre en marche la rend.
    const parcours = (p: Parameters<typeof reglagesDesParcours>[0]) => empreinteConfiguration(baseDe([], [], [], [], []), undefined, undefined, undefined, undefined, undefined, undefined, undefined, p);
    const sansRien = await parcours({ fluxCoupes: [], suitePiecesSansValidation: false, valeursRenseignees: {} });
    assert.equal(sansRien, configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte']]));
    const coupe2 = await parcours({ fluxCoupes: ['flux_2'] });
    assert.equal(coupe2, configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['flux_coupes', 'flux_2']]));
    assert.equal(await parcours({ fluxCoupes: ['flux_3', 'flux_1'] }), configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['flux_coupes', 'flux_1,flux_3']]), 'triés');
    assert.notEqual(await parcours({ suitePiecesSansValidation: true }), sansRien);
    const v1 = await parcours({ valeursRenseignees: { gamme_video: ['Gamme fictive A'] } });
    assert.notEqual(v1, sansRien);
    assert.notEqual(await parcours({ valeursRenseignees: { gamme_video: ['Gamme fictive B'] } }), v1, 'une valeur changée change la version');
    assert.deepEqual(reglagesDeDecision({ manqueParLignes: false, renvoiSurManque: false, brouillonsOuverts: [], reglagesReponses: { reponseReclamation: false, clotureFormule: false }, fluxCoupes: ['flux_2'] }).filter(([k]) => k === 'flux_coupes'), [['flux_coupes', 'flux_2']], 'version de l’ombre');
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], [], [], [{ valeur: 'oui' }])), configurationEnTexte(modelesFichiers, [...modesVides, ['lecture_pieces_active', 'ouverte'], ['validation_textes_requise', 'oui']]), 'validation exigée : une entrée de plus');
    assert.equal(await empreinteConfiguration(baseDe([], [], [], [], [], [], [], [{ valeur: 'non' }])), attendu, 'non = absente');
  });

  it('le passage calcule la version une seule fois, après les migrations, avec la configuration lue en base', () => {
    const p = readFileSync(new URL('../jobs/passage.ts', import.meta.url), 'utf8');
    const main = p.slice(p.indexOf('async function main('));
    assert.equal((main.match(/versionDuRouteur\(/g) ?? []).length, 1);
    // R10B-OMBRE-REGLAGE : tous les réglages de décision (pièces, manque, renvoi, moteur_envoi, brouillons, positions de réponse) sont lus par UNE fonction partagée avec
    // l'ombre, une seule fois, avant la version, et ces mêmes valeurs règlent le passage ; main ne lit plus aucun d'eux directement.
    const lecture = main.indexOf('const reglages = await lireReglagesDuRouteur(base.db);');
    const version = main.indexOf('const versionRouteur = versionDuRouteur(undefined, await empreinteConfiguration(base.db, undefined, piecesOuvertes, manqueParLignes, renvoiSurManque, moteurEnvoi, brouillonsOuverts, reglages.reglagesReponses, reglages));');
    assert.ok(version > main.indexOf('await appliquerMigrations(base.db);'));
    assert.ok(lecture > 0 && lecture < version);
    assert.equal((main.match(/lireReglagesDuRouteur\(/g) ?? []).length, 1);
    for (const direct of ['lecturePiecesOuverte(', 'manqueParLignesOuvert(', 'renvoiSurManqueOuvert(', 'moteurEnvoiOuvert(', 'lireBrouillonsOuverts(', 'deuxPositionsDeValeur(']) {
      assert.equal(main.includes(direct), false, `main ne lit plus ${direct} directement`);
    }
    assert.match(main, /lecturePieces: \{ active: piecesOuvertes,/);
    assert.match(main, /\.\.\.parametresDesReglages\(reglages\), moteur,/);
    // La fonction partagée lit chaque réglage une seule fois.
    const m = readFileSync(new URL('./modeles.ts', import.meta.url), 'utf8');
    const corps = m.slice(m.indexOf('export async function lireReglagesDuRouteur('), m.indexOf('export const reglagesDeDecision'));
    for (const lu of ['lecturePiecesOuverte(db)', 'manqueParLignesOuvert(db)', 'renvoiSurManqueOuvert(db)', 'moteurEnvoiOuvert(db)', 'brouillonsOuverts(db)', 'position(CLE_REPONSE_RECLAMATION)', 'position(CLE_CLOTURE_FORMULE)']) {
      assert.equal(corps.split(lu).length - 1, 1, lu);
    }
  });
});

// ErreurModele reste la seule forme d'un refus du parseur (aucun autre type n'est intercepté par les exécuteurs).
assert.ok(new ErreurModele('donnee_personnelle', ['telephone']).detail === 'donnee_personnelle:telephone');

// Flux manquants (Simon, 2026-11-22) : valeurs renseignées lues pour le routeur (Contexte.valeursRenseignees), par le vrai lecteur sur une base factice :
// seules les valeurs utilisables (valeurUtilisable : relue récemment, ou de l'équipe ; jamais périmée) ; une liste de produits donne leur titre, sinon le handle.
describe('valeurs renseignées lues pour le routeur', () => {
  it('utilisables seulement ; texte ou liste ; titre de produit, sinon handle ; espaces repliés ; vide ignorée', async () => {
    const T = new Date('2026-11-22T10:00:00Z');
    const ligne = (cle: string, valeur: unknown, o: Record<string, unknown> = {}) => ({
      cle, valeur, origine: 'delegation', confiance: 'haute', perimeeLe: null, motifPeremption: null, verifieePar: null, verifieeLe: null, relueLe: new Date('2026-11-21T10:00:00Z'), ...o,
    });
    const lignes = [
      ligne('noms_reconnus_iles', ['Canaries', '  Baléares  ']),
      ligne('gamme_video', [{ titre: 'Gamme   fictive', handle: 'gamme-fictive' }, { titre: null, handle: 'autre-fictive' }]),
      ligne('pays_livres', 'Belgique', { perimeeLe: new Date('2026-11-20T10:00:00Z') }),
      ligne('zone_ancienne', 'Suisse', { relueLe: new Date('2026-09-01T10:00:00Z') }),
      ligne('zone_equipe', 'Suisse', { origine: 'equipe', relueLe: null }),
      ligne('vide', ['   ']),
    ];
    const db = { select: () => ({ from: () => ({ orderBy: async () => lignes }) }) } as unknown as Db;
    assert.deepEqual(await valeursRenseignees(db, T), {
      noms_reconnus_iles: ['Canaries', 'Baléares'], gamme_video: ['Gamme fictive', 'autre-fictive'], zone_equipe: ['Suisse'],
    });
  });
});
