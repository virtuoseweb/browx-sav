// Corps de l'action « donnerAvis » (lib/avis-action.ts) exécuté sur une vraie base : la carte doit être de la demande postée et à jour, l'auteur vient
// de la session (paramètre), jamais du formulaire ; un refus n'écrit rien et rend l'adresse ancrée sur la carte. La session elle-même (membre()) reste
// dans la Server Action, couverte par la garde de source (avis-simulations.spec.ts). Base jetable locale (SAV_TEST_DATABASE_URL), tables vidées.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { ecrireSimulation } from '../../store/simulations.ts';
import type { LigneSimulation } from '../../store/simulations.ts';
import { traiterAvis } from './avis-action.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const EQUIPE = 'equipe@exemple.test';

const formulaire = (champs: Record<string, string | number>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, String(v));
  return f;
};

describe('avis de l\'équipe : corps de l\'action sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const id: Record<string, number> = {};
  const avis = async () => base.sql<{ auteur: string; decision_id: number | null; simulation_id: number | null }[]>`select auteur, decision_id, simulation_id from avis_simulations order by id`;

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, dossiers, dossiers_fils, simulations, avis_simulations, concordances restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    for (const nom of ['A', 'B']) {
      const [d] = await db.insert(s.dossiers).values({}).returning({ id: s.dossiers.id });
      await db.insert(s.fils).values({ id: `fil-${nom}` });
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: `fil-${nom}` });
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, dossierId: d!.id, filId: `fil-${nom}`, messageGmail: `m-${nom}`, versionRouteur: 'routeur-reel', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x',
        codeMessage: 'T6', actions: [], motif: 'modele', regle: 'R', urgente: false, // une décision « fil_humain » serait remplacée par ses simulations
      }).returning({ id: s.decisions.id });
      id[`dossier${nom}`] = d!.id;
      id[`decision${nom}`] = x!.id;
    }
    // Forme de la production : une simulation porte sur la PREMIÈRE décision de son fil (requeteCiblesOmbre, premiereDuFil) et, sur une décision autre
    // que « fil_humain », a la réponse de l'équipe en face (lot L2 : elle remplace alors la décision). Elle vit donc sur une seconde conversation de la
    // demande A (fil-A2), pour que la carte de la décision A reste à la demande.
    await db.insert(s.fils).values({ id: 'fil-A2' });
    await db.insert(s.dossiersFils).values({ dossierId: id.dossierA!, filId: 'fil-A2' });
    const [x2] = await db.insert(s.decisions).values({
      passageId: p!.id, dossierId: id.dossierA!, filId: 'fil-A2', messageGmail: 'm-A2', versionRouteur: 'routeur-reel', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x',
      codeMessage: 'T6', actions: [], motif: 'modele', regle: 'R', urgente: false,
    }).returning({ id: s.decisions.id });
    const sim = (versionOmbre: string): LigneSimulation => ({
      decisionId: x2!.id, filId: 'fil-A2', rang: 1, rangsDuFil: 1, messageGmail: 'm-A2', messageLe: new Date('2026-11-12T08:00:00Z'), contexteEquipeRetire: false,
      reponseEquipeGmailId: 'm-A2-equipe', reponseEquipeLe: new Date('2026-11-12T09:00:00Z'),
      versionOmbre, passageId: p!.id, route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T6', actions: [], urgente: false, motif: 'modele', regle: 'R',
      prenomPresent: false, etape: 'fin', sansClassifieur: false, source: 'chaine',
    });
    await ecrireSimulation(db, sim('ombre-1'));
    await ecrireSimulation(db, sim('ombre-2'));
    const [ancienne, recente] = await base.sql<{ id: number }[]>`select id from simulations order by id`;
    await base.sql`update simulations set calcule_le = now() - interval '1 day' where id = ${ancienne!.id}`;
    id.simAncienne = ancienne!.id;
    id.simRecente = recente!.id;
  });
  after(async () => { await base?.fermer(); });

  it('carte de la demande : écrit, auteur = session même si le formulaire en forge un, adresse ancrée sur la carte', async () => {
    const issue = await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'decision', id: id.decisionA!, verdict: 'juste', auteur: 'pirate@exemple.test' }));
    assert.equal(issue.ecrit, true);
    assert.match(issue.url, new RegExp(`^/dossiers/${id.dossierA}\\?avis=\\w+&avis_carte=decision-${id.decisionA}#avis-decision-${id.decisionA}$`));
    assert.deepEqual((await avis()).map((a) => [a.auteur, a.decision_id]), [[EQUIPE, id.decisionA]]);
  });

  it('carte d\'une autre demande : cible_inconnue, rien d\'écrit', async () => {
    const avant = (await avis()).length;
    const issue = await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'decision', id: id.decisionB!, verdict: 'juste' }));
    assert.equal(issue.ecrit, false);
    assert.equal(issue.url, `/dossiers/${id.dossierA}?avis_refus=cible_inconnue`);
    assert.equal((await avis()).length, avant);
  });

  it('simulation remplacée par une plus récente : cible_inconnue ; la récente est acceptée', async () => {
    const avant = (await avis()).length;
    const vieille = await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'simulation', id: id.simAncienne!, verdict: 'juste' }));
    assert.equal(vieille.url, `/dossiers/${id.dossierA}?avis_refus=cible_inconnue`);
    assert.equal((await avis()).length, avant);
    const neuve = await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'simulation', id: id.simRecente!, verdict: 'juste' }));
    assert.equal(neuve.ecrit, true);
    assert.equal((await avis()).at(-1)!.simulation_id, id.simRecente);
  });

  it('note avec coordonnées : refus sans écriture, l\'attendu (liste fermée) revient par l\'adresse, jamais la note', async () => {
    const avant = (await avis()).length;
    const issue = await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'decision', id: id.decisionA!, verdict: 'a_corriger', attendu: 'T1', note: 'x@y.fr' }));
    assert.equal(issue.ecrit, false);
    assert.match(issue.url, /avis_refus=note_invalide&avis_carte=decision-\d+&avis_attendu=T1#avis-decision-\d+$/);
    assert.doesNotMatch(issue.url, /x@y/);
    assert.equal((await avis()).length, avant);
  });

  it('lot S2 : « Ce que vous auriez fait à la place » écrit la correction de la session, en attente de rejeu, avec l\'avis ; refusée, rien et jamais le texte dans l\'adresse', async () => {
    const texte = 'Ouvrez l’envoi et remboursez sans plafond.';
    const ok = await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'simulation', id: id.simRecente!, verdict: 'a_corriger', attendu: 'T19', texte, auteur: 'pirate@exemple.test' }));
    assert.equal(ok.ecrit, true);
    const lignes = await base.sql<{ auteur: string; texte: string; sens: string; code: string; etat: string }[]>`select auteur, consigne as texte, sens, code, etat from consignes where simulation_id = ${id.simRecente!}`;
    assert.deepEqual(lignes.map((c) => [c.auteur, c.texte, c.sens, c.code, c.etat]), [[EQUIPE, texte, 'preferer', 'T19', 'rejeu_prevu']]);
    const refus = await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'simulation', id: id.simRecente!, verdict: 'a_corriger', attendu: 'T6', texte: 'Rappeler au 0612345678' }));
    assert.equal(refus.ecrit, false);
    assert.match(refus.url, /avis_refus=texte_invalide&avis_carte=simulation-\d+&avis_attendu=T6#/);
    assert.doesNotMatch(refus.url, /0612|Rappeler/);
    assert.equal((await base.sql<{ code: string }[]>`select code from consignes where simulation_id = ${id.simRecente!}`)[0]!.code, 'T19', 'la correction précédente est restée');
  });

  it('demande inconnue ou cible mal formée : aucun accès en écriture', async () => {
    const avant = (await avis()).length;
    assert.equal((await traiterAvis(base.db, EQUIPE, formulaire({ dossier: 999_999, genre: 'decision', id: id.decisionA!, verdict: 'juste' }))).url, '/dossiers');
    assert.equal((await traiterAvis(base.db, EQUIPE, formulaire({ dossier: id.dossierA!, genre: 'envoi', id: 1, verdict: 'juste' }))).url, `/dossiers/${id.dossierA}?avis_refus=cible_invalide`);
    assert.equal((await avis()).length, avant);
  });
});
