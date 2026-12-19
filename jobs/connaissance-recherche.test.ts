// Job de recherche web (lot K2) par le chemin réel : vrai module, faux client de l'API, base jetable locale (SAV_TEST_DATABASE_URL, migrations
// appliquées). Coupé par défaut ; refus sans domaines et sans plafond ; arrêt à 80 % ; une ligne appels_ia par requête avec ses recherches ;
// budget de l'exécution relu dans les lignes ; erreur fatale qui rend les questions restantes ; informations « À vérifier ». Aucun réseau.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { NOM_OUTIL_RECHERCHE } from '../core/connaissance-recherche.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { noterQuestion } from '../store/connaissance.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import Anthropic from '@anthropic-ai/sdk';
import { domainesDeValeur, rechercherQuestions } from './connaissance-recherche.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date();
const DOMAINES = ['fabricant.exemple.test'];

const reponseTrouvee = (k: number) => ({
  stop_reason: 'tool_use',
  usage: { input_tokens: 10_000, output_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: 2 } },
  content: [
    { type: 'web_search_tool_result', tool_use_id: 's', content: [{ type: 'web_search_result', url: `https://fabricant.exemple.test/${k}`, title: 'Fiche', encrypted_content: 'x' }] },
    { type: 'tool_use', id: 't', name: NOM_OUTIL_RECHERCHE, input: { informations: [{ question: `Question ${k} ?`, reponse: `Réponse numéro ${k}.`, sujet: 'Lotions', sources: [`https://fabricant.exemple.test/${k}`] }], rien_trouve: false } },
  ],
});
function client(reponses: (k: number) => unknown): ClientEnquete & { appels: number } {
  const c = { appels: 0, messages: { create: async () => { c.appels += 1; const r = reponses(c.appels); if (r instanceof Error) throw r; return r; } } };
  return c;
}

describe('job de recherche web sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const regler = (cle: string, valeur: string) => base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = ${valeur}`;
  const questions = async (n: number) => { for (let k = 0; k < n; k++) await noterQuestion(base.db, { question: `Combien de poses avec le produit ${k} ?`, produitId: null, origine: 'equipe' }); };
  before(() => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions cascade`;
    await base.sql`delete from appels_ia`;
    await base.sql`delete from parametres where cle in ('connaissance_recherche_active', 'connaissance_recherches_par_execution', 'plafond_cout_mensuel_usd')`;
  });
  after(async () => { await base?.fermer(); });

  it('coupé par défaut, sans domaines, sans plafond, à 80 % du plafond : aucun appel, aucune question prise', async () => {
    await questions(2);
    const c = client(reponseTrouvee);
    assert.equal((await rechercherQuestions({ db: base.db, client: c, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} })).etat, 'coupe');
    await regler('connaissance_recherche_active', 'oui');
    assert.equal((await rechercherQuestions({ db: base.db, client: c, domaines: [], maintenant: MAINTENANT, journal: () => {} })).etat, 'sans_domaines');
    assert.equal((await rechercherQuestions({ db: base.db, client: c, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} })).etat, 'plafond_aucun');
    await regler('plafond_cout_mensuel_usd', '10');
    await base.sql`insert into appels_ia (usage, modele, jetons_entree, jetons_cache_ecriture, jetons_cache_lecture, jetons_sortie, cout_usd, version_tarif, le)
      values ('tri_B', 'claude-haiku-5-5', 1, 0, 0, 0, 8.5, 't', ${MAINTENANT.toISOString()})`;
    assert.equal((await rechercherQuestions({ db: base.db, client: c, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} })).etat, 'plafond_quatre_vingts');
    assert.equal(c.appels, 0);
    assert.deepEqual((await base.sql`select etat from connaissance_questions`).map((x) => x.etat), ['a_chercher', 'a_chercher']);
  });

  it('plafond ok : questions cherchées dans la limite par exécution, une ligne de coût par requête (recherches comprises), informations À vérifier', async () => {
    await questions(3);
    await regler('connaissance_recherche_active', 'oui');
    await regler('connaissance_recherches_par_execution', '2');
    await regler('plafond_cout_mensuel_usd', '100');
    const c = client(reponseTrouvee);
    const b = await rechercherQuestions({ db: base.db, client: c, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} });
    assert.deepEqual([b.etat, b.cherchees, b.trouvees, b.informations], ['fait', 2, 2, 2]);
    const lignes = await base.sql`select usage, recherches_web, cout_usd::float8 as cout from appels_ia order by id`;
    // Haiku 5.5 (TOUT-HAIKU-1219) : 10 000 × 0,1 $/M + 1 000 × 0,5 $/M + 2 × 0,01 $ = 0,001 + 0,0005 + 0,02 = 0,0215 $
    assert.deepEqual(lignes.map((l) => [l.usage, l.recherches_web, Number(l.cout.toFixed(6))]), [['connaissance', 2, 0.0215], ['connaissance', 2, 0.0215]]);
    assert.ok(Math.abs(b.depenseUsd - 0.043) < 1e-9);
    const infos = await base.sql`select origine, etat, question_id from connaissance_entrees order by id`;
    assert.ok(infos.every((i) => i.origine === 'recherche_web' && i.etat === 'proposee' && i.question_id !== null));
    assert.deepEqual((await base.sql`select etat from connaissance_questions order by id`).map((x) => x.etat), ['trouvee', 'trouvee', 'a_chercher']);
  });

  // Parcours réel du lot K/V (défaut 5) : la recherche ET le magasin lisent les mêmes titres de fiches ; un titre de produit n'est pas une fuite,
  // un nom de personne l'est toujours (refus compté, rien d'écrit).
  it('titre de produit de la boutique dans la réponse : information écrite ; nom de personne : refusée', async () => {
    const { relireFiche } = await import('../store/connaissance.ts');
    await relireFiche(base.db, { produitId: 9101, sujet: 'Teintures', produitTitre: 'Teinture Sourcils Brun', produitEnLigne: true, question: 'Que contient Teinture Sourcils Brun ?',
      reponse: 'Un tube de teinture.', sources: [{ type: 'shopify', url: 'https://browxprofessionnel.com/products/teinture-brun', titre: 'Fiche', lu_le: MAINTENANT.toISOString() }], empreinteFiche: 'f'.repeat(64) });
    await questions(2);
    await regler('connaissance_recherche_active', 'oui');
    await regler('plafond_cout_mensuel_usd', '100');
    const reponses = ['La liste des composants de Teinture Sourcils Brun figure sur l’étiquette.', 'Selon Camille Dupont, la teinture tient six semaines.'];
    const c = client((k) => {
      const r = reponseTrouvee(k) as { content: { input?: { informations: { reponse: string }[] } }[] };
      r.content[1]!.input!.informations[0]!.reponse = reponses[k - 1]!;
      return r;
    });
    const b = await rechercherQuestions({ db: base.db, client: c, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} });
    assert.equal(b.informations, 1);
    assert.equal(b.comptes.connaissance_refus_controle_fuite, 1);
    assert.equal(Object.keys(b.comptes).filter((k) => k.startsWith('connaissance_ecrit_')).length, 0, 'le magasin n\'a rien refusé de ce que la recherche a gardé');
    const web = await base.sql`select reponse from connaissance_entrees where origine = 'recherche_web'`;
    assert.deepEqual(web.map((x) => x.reponse), [reponses[0]]);
  });

  it('budget de l’exécution relu dans les lignes : dépassé, les questions restantes sont rendues sans essai compté', async () => {
    await questions(3);
    await regler('connaissance_recherche_active', 'oui');
    await regler('plafond_cout_mensuel_usd', '100');
    const c = client(reponseTrouvee);
    // Une requête (0,0215 $ au prix de Haiku) dépasse le budget de 0,02 $ : la suivante n'est pas lancée.
    const b = await rechercherQuestions({ db: base.db, client: c, domaines: DOMAINES, maintenant: MAINTENANT, budgetUsd: 0.02, journal: () => {} });
    assert.equal(b.cherchees, 1);
    assert.equal(b.comptes.connaissance_budget_execution, 2);
    assert.deepEqual((await base.sql`select etat, essais from connaissance_questions order by id`).map((x) => [x.etat, x.essais]), [['trouvee', 1], ['a_chercher', 0], ['a_chercher', 0]]);
  });

  it('400 « recherche non activée » : arrêt, état fatale, questions rendues ; rien trouvé : essai compté, sans_resultat après deux essais', async () => {
    await questions(2);
    await regler('connaissance_recherche_active', 'oui');
    await regler('plafond_cout_mensuel_usd', '100');
    const non = new Anthropic.BadRequestError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'web search is not enabled' } }, 'web search is not enabled', new Headers());
    const c = client(() => non);
    assert.equal((await rechercherQuestions({ db: base.db, client: c, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} })).etat, 'fatale');
    assert.equal(c.appels, 1);
    assert.deepEqual((await base.sql`select etat, essais from connaissance_questions order by id`).map((x) => [x.etat, x.essais]), [['a_chercher', 0], ['a_chercher', 0]]);
    const rien = client(() => ({ stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'tool_use', id: 't', name: NOM_OUTIL_RECHERCHE, input: { informations: [], rien_trouve: true } }] }));
    await rechercherQuestions({ db: base.db, client: rien, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} });
    await rechercherQuestions({ db: base.db, client: rien, domaines: DOMAINES, maintenant: MAINTENANT, journal: () => {} });
    assert.deepEqual((await base.sql`select etat from connaissance_questions order by id`).map((x) => x.etat), ['sans_resultat', 'sans_resultat']);
  });
});

describe('domaines permis', () => {
  it('noms d’hôte seuls, liste refusée en bloc si une entrée est douteuse', () => {
    assert.deepEqual(domainesDeValeur('Fabricant.exemple.test, autre.exemple.test'), ['fabricant.exemple.test', 'autre.exemple.test']);
    for (const v of [undefined, '', 'https://a.test', 'a.test/chemin', '*.a.test', 'a.test,localhost']) assert.deepEqual(domainesDeValeur(v), [], String(v));
  });
});
