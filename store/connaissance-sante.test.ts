// Fiches santé validées (SANTE-1201) sur Postgres réel jetable (SAV_TEST_DATABASE_URL ; ignoré sans elle, base migrée par store/migrer.ts) : semis par le
// vrai semerFichesGenerales, drapeau « santé validée » relu sur la ligne (empreinte du dépôt, origine équipe, écrite par le service, jamais modifiée),
// fiches inactives (marqueur H10 b), chemin ordinaire sans aucune fiche santé, ligne `ok` d'une fiche réaction acceptée par les CHECK. Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import { candidates, candidatesSante, creerInformation, depotBase, modifierInformation, semerFichesGenerales, toutesGeneralesAdmissibles, verifierInformation } from './connaissance.ts';
import { CANDIDATES_MAX } from '../core/connaissance-controle.ts';
import { FICHES_GENERALES } from '../core/connaissance-generales.ts';
import { EMPREINTES_SANTE, FICHES_SANTE, FICHES_SANTE_ACTIVES } from '../core/connaissance-sante.ts';
import { SALUTATION } from '../core/filtre-texte-ia.ts';

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const EQUIPE = 'equipe@exemple.test';
const F03 = FICHES_SANTE.find((f) => f.code === 'F03')!;
const F06 = FICHES_SANTE.find((f) => f.code === 'F06')!;

describe('fiches santé validées (base réelle)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    await semerFichesGenerales(base.db, FICHES_GENERALES);
    assert.deepEqual(await semerFichesGenerales(base.db, FICHES_SANTE), { creees: 18, existantes: 0 });
  });
  // Décision du 2026-12-15 : seule une fiche « Vérifiée » est candidate ; les fiches semées sont d'abord « À vérifier ».
  const validerSemees = async () => { await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = ${EQUIPE}, verifiee_le = now() where cree_par = 'service' and origine = 'equipe'`; };
  const ligneDe = async (question: string) => (await base.sql`select id, empreinte, sensible, etat from connaissance_entrees where question = ${question} order by id`)[0]!;

  it('semis : 18 fiches « À vérifier », idempotent ; le chemin ordinaire n’en montre aucune, même non sensible', async () => {
    assert.deepEqual(await semerFichesGenerales(base.db, FICHES_SANTE), { creees: 0, existantes: 18 });
    const [n] = await base.sql`select count(*)::int as n, count(*) filter (where sensible)::int as s from connaissance_entrees where empreinte = any(${[...EMPREINTES_SANTE]})`;
    assert.equal(n!.n, 18);
    assert.ok(n!.s > 0 && n!.s < 18, `sensibles : ${n!.s}`);
    for (const d of [{ jeu: 'confirme' as const, ombre: true }, { jeu: 'confirme' as const }, { jeu: 'auto' as const }]) {
      const l = await candidates(base.db, { mots: ['peremption', 'grossesse', 'allergie', 'ouverture'], produitIds: [], limite: CANDIDATES_MAX, ...d });
      assert.equal(l.filter((c) => EMPREINTES_SANTE.includes(c.empreinte)).length, 0, JSON.stringify(d));
    }
    // KB-PERTINENCE-1202 : sans mot utile, `candidates` ne montre plus aucune fiche générale ; l'ensemble admissible se lit à part.
    assert.equal((await candidates(base.db, { mots: [], produitIds: [], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX })).filter((c) => c.generale === true).length, 0);
    // BASE-NON-VALIDEE-1221 : les fiches générales du dépôt sont admissibles « À vérifier » ; les fiches santé jamais par ce chemin.
    assert.equal((await toutesGeneralesAdmissibles(base.db, { jeu: 'confirme', ombre: true })).length, FICHES_GENERALES.length, '« À vérifier » du dépôt : admissibles');
    await validerSemees();
    assert.equal((await toutesGeneralesAdmissibles(base.db, { jeu: 'confirme', ombre: true })).length, FICHES_GENERALES.length, 'vérifiées : toutes admissibles');
    // Vérifiées, les fiches santé non sensibles restent hors du chemin ordinaire.
    for (const d of [{ jeu: 'confirme' as const, ombre: true }, { jeu: 'confirme' as const }, { jeu: 'auto' as const }]) {
      const l = await candidates(base.db, { mots: ['peremption', 'grossesse', 'allergie', 'ouverture'], produitIds: [], limite: CANDIDATES_MAX, ...d });
      assert.equal(l.filter((c) => EMPREINTES_SANTE.includes(c.empreinte)).length, 0, `vérifiées : ${JSON.stringify(d)}`);
    }
  });

  it('chemin santé : « À vérifier » jamais utilisée (ombre ou non) ; les 15 actives vérifiées, aucune inactive (jeu confirme et auto)', async () => {
    assert.equal((await candidatesSante(base.db, { jeu: 'confirme', ombre: true })).length, 0, 'ombre : « À vérifier » jamais utilisée');
    assert.equal((await depotBase(base.db, async () => true).candidatesSante!({ jeu: 'confirme', ombre: true })).length, 0);
    // Une seule vérifiée (F06) : seule elle est candidate, en ombre comme hors ombre.
    const f06 = await ligneDe(F06.question);
    await verifierInformation(base.db, { id: f06.id, empreinteVue: f06.empreinte, auteur: EQUIPE });
    for (const d of [{ jeu: 'confirme' as const }, { jeu: 'auto' as const }, { jeu: 'confirme' as const, ombre: true }, { jeu: 'auto' as const, ombre: true }]) {
      assert.deepEqual((await candidatesSante(base.db, d)).map((c) => c.id), [f06.id], JSON.stringify(d));
    }
    await validerSemees();
    const l = await candidatesSante(base.db, { jeu: 'confirme', ombre: true });
    assert.deepEqual(l.map((c) => c.question).sort(), FICHES_SANTE_ACTIVES.map((f) => f.question).sort());
    assert.equal((await candidatesSante(base.db, { jeu: 'confirme' })).length, 15);
    assert.equal((await candidatesSante(base.db, { jeu: 'auto' })).length, 15);
    // Le dépôt réel l'expose au chemin santé.
    assert.equal((await depotBase(base.db, async () => true).candidatesSante!({ jeu: 'confirme', ombre: true })).length, 15);
  });

  it('jamais validée : texte modifié par l’équipe, même texte écrit par l’équipe, par une fiche Shopify ou par la recherche web', async () => {
    await validerSemees();
    const f03 = await ligneDe(F03.question);
    await modifierInformation(base.db, { id: f03.id, empreinteVue: f03.empreinte, sujet: F03.sujet, question: F03.question, reponse: `${F03.reponse} Merci.`, sources: F03.sources as never, auteur: EQUIPE });
    // Même texte, même empreinte, écrit par l'équipe : jamais validée (auteur).
    await creerInformation(base.db, { origine: 'equipe', sujet: 'Santé', question: F06.question, reponse: F06.reponse, sources: F06.sources as never, auteur: EQUIPE, etat: 'verifiee' });
    // Sujet seul changé par l'équipe : empreinte inchangée, mais modifiée par l'équipe : plus validée.
    const f17 = await ligneDe(FICHES_SANTE.find((f) => f.code === 'F17')!.question);
    await modifierInformation(base.db, { id: f17.id, empreinteVue: f17.empreinte, sujet: 'Aspect changé', question: FICHES_SANTE.find((f) => f.code === 'F17')!.question, reponse: FICHES_SANTE.find((f) => f.code === 'F17')!.reponse, sources: FICHES_SANTE.find((f) => f.code === 'F17')!.sources as never, auteur: EQUIPE });
    const [apres] = await base.sql`select empreinte from connaissance_entrees where id = ${f17.id}`;
    assert.equal(apres!.empreinte, f17.empreinte, 'empreinte inchangée');
    await creerInformation(base.db, { origine: 'fiche_shopify', sujet: 'Santé', produitId: 77, produitTitre: 'Gel', produitEnLigne: true, empreinteFiche: 'f'.repeat(64), question: F03.question, reponse: F03.reponse, sources: F03.sources as never, auteur: EQUIPE, etat: 'verifiee' });
    await creerInformation(base.db, { origine: 'recherche_web', sujet: 'Santé', question: F03.question, reponse: F03.reponse, sources: F03.sources as never, auteur: 'service' });
    const l = await candidatesSante(base.db, { jeu: 'confirme', ombre: true });
    assert.equal(l.length, 13);
    assert.ok(!l.some((c) => c.question === F03.question || c.id === f17.id));
    assert.equal(l.filter((c) => c.question === F06.question).length, 1, 'la copie de l’équipe n’entre pas');
  });

  it('ligne `ok` du chemin santé : le texte fixe d’une fiche réaction passe les CHECK de reponses_base', async () => {
    const f03 = await ligneDe(F03.question);
    const id = await depotBase(base.db, async () => true).ecrire({
      chemin: 'ombre', jeu: 'confirme', issue: 'ok', gabarit: `${SALUTATION}\n\n${F03.reponse}`, entrees: [f03.id], empreinteEntrees: 'a'.repeat(64),
      regles: ['fiche_sante', 'prudence_reaction'], simulation: { filId: 'sante', rang: 1, versionOmbre: 'v' },
    });
    const [r] = await base.sql`select issue, regles, gabarit from reponses_base where id = ${id}`;
    assert.equal(r!.issue, 'ok');
    assert.deepEqual(r!.regles, ['fiche_sante', 'prudence_reaction']);
    assert.ok(String(r!.gabarit).endsWith('Gardez le produit et son emballage.'));
  });
});
