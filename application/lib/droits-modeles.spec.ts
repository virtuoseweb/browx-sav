// Revue de la tranche 3a (H11) : droits des actions serveur de /modeles par un APPEL des actions (enregistrer, revenir, validerTexte, enregistrerTexte),
// jamais par une lecture de la source. Seules la session (auth.ts), la redirection (next/navigation) et la base (lib/base.ts) sont remplacées ; la
// garde de rôle, roleDe (store/reglages.ts) et estCodeEquipe sont les vrais. Une action serveur se poste sans la page : rôle « equipe » sur un ticket
// Futurlog (F2, F6) = renvoi vers /modeles avant toute lecture de la base ; sur une réponse aux clientes (T33), l'action va jusqu'au magasin.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';

const EQUIPE = 'cindy@exemple.test';
const ADMIN = 'simon@exemple.test';
let courante = EQUIPE;
const lectures: string[] = [];
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
process.env.ADRESSES_ADMIN = ADMIN;
// Doublures posées par un crochet de résolution, pour les seuls imports de l'action : session, redirection, base. Tout le reste est le vrai module.
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__droitsModeles = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: () => true,
  redirect: (cible: string) => { throw new Redirection(cible); },
  base: () => { lectures.push('base'); throw new Error('base lue'); },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsModeles.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true }; // comme lib/enregistrer-reponse-rendu.spec.ts
    if (context.parentURL?.includes('/modeles/commandes-modeles.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

{
  const actions = await import('../app/(app)/modeles/commandes-modeles.ts');
  const formulaire = (champs: Record<string, string>): FormData => {
    const f = new FormData();
    for (const [k, v] of Object.entries(champs)) f.set(k, v);
    return f;
  };
  const issue = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
      return 'aucune';
    } catch (e) {
      return e instanceof Redirection ? `redirection ${e.cible}` : `erreur ${(e as Error).message}`;
    }
  };
  const ATTENDUE = 'a'.repeat(64);

  describe('rôle equipe', () => {
    it('enregistrer (fichier entier) sur F2 et F6 : renvoyé vers /modeles, base jamais lue', async () => {
      courante = EQUIPE;
      for (const code of ['F2', 'F6']) {
        lectures.length = 0;
        assert.equal(await issue(actions.enregistrer(formulaire({ code, confirme: 'oui', contenu: 'x', attendue: ATTENDUE }))), 'redirection /modeles', code);
        assert.deepEqual(lectures, [], code);
      }
    });
    it('revenir et valider sur F6 : renvoyés vers /modeles, base jamais lue', async () => {
      courante = EQUIPE;
      lectures.length = 0;
      assert.equal(await issue(actions.revenir(formulaire({ code: 'F6', version: 'fichier', attendue: ATTENDUE }))), 'redirection /modeles');
      assert.equal(await issue(actions.validerTexte(formulaire({ code: 'F6', attendue: ATTENDUE }))), 'redirection /modeles');
      assert.deepEqual(lectures, []);
    });
    it('T33 (réponse aux clientes, H11) : permis, l\'action va jusqu\'à la base ; un lien saisi hors https est refusé avant', async () => {
      courante = EQUIPE;
      lectures.length = 0;
      assert.equal(await issue(actions.revenir(formulaire({ code: 'T33', version: 'fichier', attendue: ATTENDUE }))), 'erreur base lue');
      assert.deepEqual(lectures, ['base']);
      lectures.length = 0;
      const r = await actions.enregistrerTexte({ refus: null }, formulaire({
        code: 'T34', confirme: 'oui', attendue: ATTENDUE, corps: 'Bonjour {prenom},\n\n{A_RENSEIGNER:lien_formation}\n\nL’équipe Brow.X Professionnel ✨', valeur_lien_formation: 'www.exemple.invalid',
      }));
      assert.match(r.refus ?? '', /https:\/\//);
      assert.deepEqual(lectures, [], 'refusé avant la base');
    });
  });
  // Parcours réel de /modeles (2026-11-18), défauts 1 et 2 : 3000 signes dans une valeur « pays » enregistrés (T76), et une adresse https acceptée comme
  // pays (T33). Refus par le vrai appel de l'action, avant toute lecture de la base.
  describe('valeurs à renseigner : longueur et forme (rôle equipe)', () => {
    const corps = (marqueur: string) => `Bonjour {prenom},\n\nNous livrons {A_RENSEIGNER:${marqueur}}.\n\nL’équipe Brow.X Professionnel ✨`;
    it('T76 : une valeur de 3000 signes est refusée avant la base, en mots', async () => {
      courante = EQUIPE;
      lectures.length = 0;
      const r = await actions.enregistrerTexte({ refus: null }, formulaire({ code: 'T76', confirme: 'oui', attendue: ATTENDUE, corps: corps('zone_principale'), valeur_zone_principale: 'x'.repeat(3000) }));
      assert.match(r.refus ?? '', /trop longue/);
      assert.deepEqual(lectures, [], 'refusé avant la base');
    });
    it('T33 : une adresse internet dans une valeur qui n\'est pas un lien est refusée avant la base (https, www, javascript:, schéma sans « // », domaine nu)', async () => {
      courante = EQUIPE;
      for (const v of ['https://exemple.test/x', 'www.exemple.test', 'javascript:alert(1)', 'en ftp://x', 'https:exemple.fr', 'brow-x.fr/promo', 'voir exemple.com', 'tel:0600000000']) {
        lectures.length = 0;
        const r = await actions.enregistrerTexte({ refus: null }, formulaire({ code: 'T33', confirme: 'oui', attendue: ATTENDUE, corps: corps('zone_livree'), valeur_zone_livree: v }));
        assert.match(r.refus ?? '', /adresse internet/, v);
        assert.deepEqual(lectures, [], v);
      }
    });
    it('T33 : une valeur ordinaire de longueur raisonnable va jusqu\'à la base', async () => {
      courante = EQUIPE;
      lectures.length = 0;
      assert.equal(await issue(actions.enregistrerTexte({ refus: null }, formulaire({ code: 'T33', confirme: 'oui', attendue: ATTENDUE, corps: corps('zone_livree'), valeur_zone_livree: 'en Belgique' }))), 'erreur base lue');
      assert.deepEqual(lectures, ['base']);
      lectures.length = 0;
      assert.equal(await issue(actions.enregistrerTexte({ refus: null }, formulaire({ code: 'T33', confirme: 'oui', attendue: ATTENDUE, corps: corps('zone_livree'), valeur_zone_livree: 'en Belgique.De plus, en Suisse' }))), 'erreur base lue', 'faute de frappe, pas une adresse');
      assert.deepEqual(lectures, ['base']);
    });
  });
  // « Valider ce texte tel quel » seulement là où la porte H8 s'en sert (validationUtile) : ailleurs, la copie du fichier figerait le texte.
  describe('validation du texte en vigueur (rôle equipe)', () => {
    it('T1 (routeur, sans porte H8) : renvoyé vers sa page, base jamais lue ; T21 (fiche du moteur) et T33 (catalogue) : jusqu\'à la base', async () => {
      courante = EQUIPE;
      lectures.length = 0;
      assert.equal(await issue(actions.validerTexte(formulaire({ code: 'T1', attendue: ATTENDUE }))), 'redirection /modeles/T1');
      assert.deepEqual(lectures, []);
      for (const code of ['T21', 'T33']) {
        lectures.length = 0;
        assert.equal(await issue(actions.validerTexte(formulaire({ code, attendue: ATTENDUE }))), 'erreur base lue', code);
        assert.deepEqual(lectures, ['base'], code);
      }
    });
  });
  describe('administration', () => {
    it('F6 : permis, l\'action va jusqu\'à la base', async () => {
      courante = ADMIN;
      lectures.length = 0;
      assert.equal(await issue(actions.revenir(formulaire({ code: 'F6', version: 'fichier', attendue: ATTENDUE }))), 'erreur base lue');
      assert.deepEqual(lectures, ['base']);
    });
  });
}
