// « Ce que le service sait » (lot K5) : droits et gestes des actions serveur de /connaissance par un APPEL des actions, jamais par une lecture de la
// source. Seules la session (auth.ts), la redirection (next/navigation) et le rafraîchissement (next/cache) sont remplacés ; la garde de rôle
// (roleDe, store/reglages.ts) et le magasin (store/connaissance.ts) sont les vrais. Hors liste : /connexion avant toute lecture de la base. Sur base
// jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : chaque geste écrit, le contrôle d'empreinte refuse un geste sur une version
// périmée, les contrôles d'information sont refaits côté serveur, un produit posté hors de la liste connue est ignoré.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { creerInformation, historiqueInformation, lireInformation, lireQuestion, noterQuestion } from '../../store/connaissance.ts';

const MYRIAM = 'myriam@exemple.test';
const INCONNUE = 'quelquun@exemple.test';
let courante = MYRIAM;
const lectures: string[] = [];
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
process.env.ADRESSES_ADMIN = 'simon@exemple.test';
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__droitsConnaissance = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    lectures.push('base');
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsConnaissance.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/connaissance/commandes-connaissance.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const a = await import('../app/(app)/connaissance/commandes-connaissance.ts');
const formulaire = (champs: Record<string, string | number>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, String(v));
  return f;
};
const issue = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'aucune';
  } catch (e) {
    return e instanceof Redirection ? e.cible : `erreur ${(e as Error).message}`;
  }
};

describe('connaissance : hors liste', () => {
  it('chaque geste renvoie vers /connexion, base jamais lue', async () => {
    courante = INCONNUE;
    lectures.length = 0;
    const f = formulaire({ id: 1, empreinte: 'a'.repeat(64), question: 'Q ?', reponse: 'R.', confirme: 'oui', version: 1 });
    for (const geste of [a.ajouterInformation, a.enregistrerInformation, a.verifierUneInformation, a.ecarterUneInformation, a.retablirUneInformation, a.revenirAUneVersion]) {
      assert.equal(await issue(geste(f)), '/connexion');
    }
    assert.deepEqual(lectures, []);
    courante = MYRIAM;
  });
});

describe('connaissance : gestes sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(() => { reelle = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    courante = MYRIAM;
    await reelle!.sql`truncate reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
  });
  after(async () => {
    if (reelle === null) return;
    await reelle.sql`truncate reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    await reelle.fermer();
    reelle = null;
  });

  it('ajouter : information vérifiée, origine équipe, auteur relu en session ; un produit posté hors de la liste connue est ignoré', async () => {
    const cible = await issue(a.ajouterInformation(formulaire({ question: 'Livrez-vous en Belgique ?', reponse: 'Oui, la livraison est possible en Belgique.', produit: '987654', auteur: 'pirate@exemple.test' })));
    assert.equal(cible, '/connaissance/1?info=creee');
    const e = (await lireInformation(reelle!.db, 1))!;
    assert.deepEqual([e.etat, e.origine, e.creePar, e.produitId, e.verifieePar], ['verifiee', 'equipe', MYRIAM, null, MYRIAM]);
  });

  it('contrôles refaits côté serveur : adresse e-mail dans la réponse, source non https, champs vides ; rien n\'est écrit', async () => {
    assert.equal(await issue(a.ajouterInformation(formulaire({ question: 'Contact ?', reponse: 'Écrivez à quelqu@exemple.test.' }))), '/connaissance/nouvelle?info=controle');
    assert.equal(await issue(a.ajouterInformation(formulaire({ question: 'Q ?', reponse: 'R.', sources: 'http://exemple.test/page' }))), '/connaissance/nouvelle?info=sources');
    assert.equal(await issue(a.ajouterInformation(formulaire({ question: ' ', reponse: 'R.' }))), '/connaissance/nouvelle?info=champs');
    assert.equal((await reelle!.sql`select count(*)::int as n from connaissance_entrees`)[0]!.n, 0);
  });

  it('répondre moi-même : la question passe « trouvée », liée à l\'information ; une question déjà trouvée est refusée', async () => {
    const qid = await noterQuestion(reelle!.db, { question: 'Le kit contient-il une brosse ?', produitId: null, origine: 'ombre' });
    assert.equal(await issue(a.ajouterInformation(formulaire({ question_id: qid, question: 'Le kit contient-il une brosse ?', reponse: 'Oui, une brosse est fournie.' }))), '/connaissance/1?info=creee');
    const q = (await lireQuestion(reelle!.db, qid))!;
    assert.deepEqual([q.etat, q.entreeId], ['trouvee', 1]);
    assert.equal((await lireInformation(reelle!.db, 1))!.questionId, qid);
    assert.equal(await issue(a.ajouterInformation(formulaire({ question_id: qid, question: 'Autre ?', reponse: 'Autre.' }))), '/connaissance?info=question_introuvable');
  });

  it('modifier, vérifier, écarter, rétablir, revenir : chaque geste écrit une version ; empreinte périmée ou absente : rien n\'est écrit', async () => {
    const e = await creerInformation(reelle!.db, { origine: 'recherche_web', sujet: 'Colles', question: 'La colle sèche-t-elle vite ?', reponse: 'Elle sèche en quelques secondes.', sources: [{ type: 'web', url: 'https://fabricant.example/colle', titre: 'Fabricant', lu_le: new Date().toISOString() }], auteur: 'service' });
    assert.equal(e.etat, 'proposee');
    const ancienne = e.empreinte;
    assert.equal(await issue(a.enregistrerInformation(formulaire({ id: e.id, empreinte: ancienne, version_vue: 1, question: e.question, reponse: 'Elle sèche vite.', sources: 'https://fabricant.example/colle' }))), `/connaissance/${e.id}?info=modifiee`);
    const m = (await lireInformation(reelle!.db, e.id))!;
    assert.deepEqual([m.reponse, m.version, m.etat, m.sources[0]!.titre], ['Elle sèche vite.', 2, 'proposee', 'Fabricant']);
    // Double clic sur « Enregistrer » : le second envoi ne dit pas « Quelqu'un vient de modifier », rien n'est réécrit.
    assert.equal(await issue(a.enregistrerInformation(formulaire({ id: e.id, empreinte: ancienne, version_vue: 1, question: e.question, reponse: 'Elle sèche vite.', sources: 'https://fabricant.example/colle' }))), `/connaissance/${e.id}?info=modifiee`);
    assert.equal((await lireInformation(reelle!.db, e.id))!.version, 2);
    // Conflit : l'empreinte vue à l'ouverture n'est plus la bonne.
    assert.equal(await issue(a.enregistrerInformation(formulaire({ id: e.id, empreinte: ancienne, version_vue: 1, question: e.question, reponse: 'Autre texte.' }))), `/connaissance/${e.id}?info=version_changee`);
    assert.equal(await issue(a.verifierUneInformation(formulaire({ id: e.id, empreinte: ancienne, version_vue: 1 }))), `/connaissance/${e.id}?info=version_changee`);
    assert.equal(await issue(a.verifierUneInformation(formulaire({ id: e.id }))), `/connaissance/${e.id}?info=version_changee`, 'empreinte absente : jamais un geste sans contrôle');
    assert.equal(await issue(a.verifierUneInformation(formulaire({ id: e.id, empreinte: m.empreinte }))), `/connaissance/${e.id}?info=version_changee`, 'version absente : jamais un geste sans contrôle');
    assert.equal((await lireInformation(reelle!.db, e.id))!.version, 2);
    assert.equal(await issue(a.verifierUneInformation(formulaire({ id: e.id, empreinte: m.empreinte, version_vue: 2 }))), `/connaissance/${e.id}?info=verifiee`);
    // Page ouverte avant la vérification faite par l'autre personne (version 2) : l'écart est refusé, même texte.
    assert.equal(await issue(a.ecarterUneInformation(formulaire({ id: e.id, empreinte: m.empreinte, version_vue: 2, confirme: 'oui' }))), `/connaissance/${e.id}?info=version_changee`);
    assert.equal(await issue(a.ecarterUneInformation(formulaire({ id: e.id, empreinte: m.empreinte, version_vue: 3 }))), `/connaissance/${e.id}?info=confirmation`);
    assert.equal(await issue(a.ecarterUneInformation(formulaire({ id: e.id, empreinte: m.empreinte, version_vue: 3, confirme: 'oui' }))), `/connaissance/${e.id}?info=ecartee`);
    // Deux personnes : la page de l'autre, ouverte avant l'écart (version 3), ne modifie pas une information écartée entre-temps.
    assert.equal(await issue(a.enregistrerInformation(formulaire({ id: e.id, empreinte: m.empreinte, version_vue: 3, question: e.question, reponse: 'Texte d\'une autre page.' }))), `/connaissance/${e.id}?info=version_changee`);
    assert.equal((await lireInformation(reelle!.db, e.id))!.reponse, 'Elle sèche vite.');
    assert.equal(await issue(a.verifierUneInformation(formulaire({ id: e.id, empreinte: m.empreinte, version_vue: 4 }))), `/connaissance/${e.id}?info=etat_invalide`);
    assert.equal(await issue(a.retablirUneInformation(formulaire({ id: e.id, empreinte: m.empreinte, version_vue: 4 }))), `/connaissance/${e.id}?info=retablie`);
    assert.equal(await issue(a.revenirAUneVersion(formulaire({ id: e.id, version: 1, empreinte: m.empreinte, version_vue: 5 }))), `/connaissance/${e.id}?info=version`);
    const f = (await lireInformation(reelle!.db, e.id))!;
    assert.deepEqual([f.reponse, f.etat, f.version], ['Elle sèche en quelques secondes.', 'proposee', 6]);
    assert.deepEqual((await historiqueInformation(reelle!.db, e.id)).map((v) => [v.version, v.motif, v.auteur]), [
      [6, 'retour_version', MYRIAM], [5, 'retablissement', MYRIAM], [4, 'ecart', MYRIAM], [3, 'verification', MYRIAM], [2, 'modification', MYRIAM], [1, 'creation', 'service'],
    ]);
  });
});
