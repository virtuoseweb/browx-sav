// Fiches générales (core/connaissance-generales.ts) : chaque fiche passe telle quelle les gardes de la réponse tirée de la base (vrai redigerDepuisBase,
// seul le client Claude est doublé), le contrôle d'une information d'origine équipe, et n'est pas sensible ; marqueurs exacts, aucun chiffre hors URL.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { marqueursAPersonnaliser, porteUnMarqueur } from './a-personnaliser.ts';
import { FICHES_GENERALES } from './connaissance-generales.ts';
import { controlerInformation, informationSensible } from './connaissance-controle.ts';
import { redigerDepuisBase, type CandidateBase } from './connaissance-reponse.ts';

const phrasesDe = (t: string): string[] => t.split(/(?<=[\p{Ll}\]»)][.])\s+/u);
const client = (phrases: string[], id: number) => ({ messages: { async create() {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ couverte: true, phrases: phrases.map((p) => ({ contenu: p, informations: [id] })), question_reformulee: 'q', citations: ['une question de cliente'], confiance: 'haute' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
} } });

describe('fiches générales de la base', () => {
  it('81 fiches, questions uniques, thèmes du brief tous couverts', () => {
    assert.equal(FICHES_GENERALES.length, 81);
    assert.equal(new Set(FICHES_GENERALES.map((f) => f.question)).size, 81);
    const sujets = FICHES_GENERALES.map((f) => f.sujet.toLowerCase()).join(' | ');
    for (const t of ['facture', 'modification de commande', 'non retiré', 'livraison', 'utilisation', 'formation', 'professionnel', 'partenariat', 'code']) assert.ok(sujets.includes(t), t);
  });

  it('chaque fiche est rendue par la vraie réponse de la base (issue ok, aucune règle levée), contrôlée équipe sans erreur, jamais sensible', async () => {
    for (const [i, f] of FICHES_GENERALES.entries()) {
      const cand: CandidateBase = { id: i + 1, question: f.question, reponse: f.reponse, sujet: f.sujet, produitTitre: null, sources: f.sources as never, empreinte: `e${i}` };
      const r = await redigerDepuisBase(client(phrasesDe(f.reponse), i + 1) as never, { objet: 'Question', texte: 'Bonjour, une question de cliente ici.', candidates: [cand], titresCatalogue: [], noms: [] });
      assert.equal(r.issue, 'ok', `${i + 1} ${f.question} : ${JSON.stringify(r.regles)}`);
      assert.deepEqual(controlerInformation('equipe', f.question, f.reponse, f.sources as never, f.sujet), [], f.question);
      assert.equal(informationSensible(f.question, f.reponse), false, f.question);
    }
  });

  it('valeurs inconnues : marqueurs exacts « [à personnaliser : …] », quatre en tout, aucune forme tapée à la main', () => {
    const tous = FICHES_GENERALES.flatMap((f) => marqueursAPersonnaliser(f.reponse));
    assert.deepEqual(tous, [
      '[à personnaliser : frais de réexpédition en point relais et à domicile]', '[à personnaliser : page des frais de livraison]',
      '[à personnaliser : lien de connexion à la plateforme de formation]', '[à personnaliser : durée d’accès à la formation en ligne]',
    ]);
    for (const f of FICHES_GENERALES) assert.equal(porteUnMarqueur(f.reponse.replace(/\[à personnaliser : [^[\]\n]+\]/g, '')), false, f.question);
  });

  it('aucun chiffre hors URL dans les fiches tirées des pratiques (ni montant, ni délai, ni date) ; un chiffre exige une page publique citée ; aucun code promo offert', () => {
    for (const f of FICHES_GENERALES) {
      const publique = f.sources.every((x) => x.type === 'web' && x.url !== null && x.url.startsWith('https://browxprofessionnel.com/policies/'));
      if (!publique) assert.doesNotMatch(f.reponse.replace(/https:\/\/\S+/g, ''), /\p{Nd}|[€%$]/u, f.question);
      assert.doesNotMatch(f.reponse, /\p{Nd}{5}|@/u, f.question);
      assert.doesNotMatch(f.reponse, /voici (?:un|votre) code|code [A-Z0-9]{4,}/u, f.question);
    }
  });
});
