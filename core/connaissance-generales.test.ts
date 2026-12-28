// Fiches générales (core/connaissance-generales.ts) : chaque fiche passe telle quelle les gardes de la réponse tirée de la base (vrai redigerDepuisBase,
// seul le client Claude est doublé), le contrôle d'une information d'origine équipe, et n'est pas sensible ; marqueurs exacts, aucun chiffre hors URL.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { marqueursAPersonnaliser, porteUnMarqueur } from './a-personnaliser.ts';
import { ecrirePays, FICHES_GENERALES } from './connaissance-generales.ts';
import { cleRecherche, controlerInformation, informationSensible, motsPlies } from './connaissance-controle.ts';
import { PAYS_LIVRES } from './pays-livres.ts';
import { redigerDepuisBase, type CandidateBase } from './connaissance-reponse.ts';

const phrasesDe = (t: string): string[] => t.split(/(?<=[\p{Ll}\]»)][.])\s+/u);
const client = (phrases: string[], id: number) => ({ messages: { async create() {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ couverte: true, phrases: phrases.map((p) => ({ contenu: p, informations: [id] })), question_reformulee: 'q', citations: ['une question de cliente'], confiance: 'haute' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
} } });

describe('fiches générales de la base', () => {
  // REPONSES-BROWX-1215 (2026-12-15) : deux fiches de plus (produits pH, comparaison de deux marques), 93 au total.
  // REPONSES-MANQUANTES-1221 (2026-12-21) : sept fiches de plus, 100 au total.
  // GUIDE-PURE-K-1228 : cinq fiches tirées du guide, 105.
  it('105 fiches, questions uniques, thèmes du brief tous couverts', () => {
    assert.equal(FICHES_GENERALES.length, 105);
    assert.equal(new Set(FICHES_GENERALES.map((f) => f.question)).size, 105);
    const sujets = FICHES_GENERALES.map((f) => f.sujet.toLowerCase()).join(' | ');
    for (const t of ['facture', 'modification de commande', 'non retiré', 'livraison', 'utilisation', 'formation', 'professionnel', 'partenariat', 'code']) assert.ok(sujets.includes(t), t);
  });

  const ARGENT_1221 = new Set([
    'Mon colis n’est jamais arrivé : puis-je annuler ma commande et être remboursée ?',
    'Puis-je changer un produit de ma commande ou en ajouter un avant son expédition ?',
    'Un produit de ma commande est en rupture de stock : ma commande part-elle sans lui ?',
  ]);
  it('chaque fiche est rendue par la vraie réponse de la base (issue ok, aucune règle levée), contrôlée équipe sans erreur, jamais sensible', async () => {
    for (const [i, f] of FICHES_GENERALES.entries()) {
      const cand: CandidateBase = { id: i + 1, question: f.question, reponse: f.reponse, sujet: f.sujet, produitTitre: null, sources: f.sources as never, empreinte: `e${i}` };
      const r = await redigerDepuisBase(client(phrasesDe(f.reponse), i + 1) as never, { objet: 'Question', texte: 'Bonjour, une question de cliente ici.', candidates: [cand], titresCatalogue: [], noms: [] });
      // REPONSES-MANQUANTES-1221 : une fiche qui parle de remboursement ou d'échange sert au brouillon, à « Dites-lui » et à la voie C (la demande d'argent
      // y est nommée, jamais tranchée) ; la réponse seule de la base la refuse (garde « commercial ») : le geste reste à l'équipe.
      if (ARGENT_1221.has(f.question)) { assert.deepEqual([r.issue, r.regles], ['filtre', ['commercial']], f.question); continue; }
      assert.equal(r.issue, 'ok', `${i + 1} ${f.question} : ${JSON.stringify(r.regles)}`);
      assert.deepEqual(controlerInformation('equipe', f.question, f.reponse, f.sources as never, f.sujet), [], f.question);
      assert.equal(informationSensible(f.question, f.reponse), false, f.question);
    }
  });

  it('valeurs inconnues : aucun marqueur « [à personnaliser : …] » restant (FICHES-COMPLETEES-1221), aucune forme tapée à la main', () => {
    assert.deepEqual(FICHES_GENERALES.flatMap((f) => marqueursAPersonnaliser(f.reponse)), []);
    for (const f of FICHES_GENERALES) assert.equal(porteUnMarqueur(f.reponse), false, f.question);
  });

  it('aucun chiffre hors URL dans les fiches tirées des pratiques (ni montant, ni délai, ni date) ; un chiffre exige une page publique citée ; aucun code promo offert', () => {
    for (const f of FICHES_GENERALES) {
      const publique = f.sources.every((x) => x.type === 'web' && x.url !== null && x.url.startsWith('https://browxprofessionnel.com/policies/'));
      // REVENDEURS-1228 : le minimum de redistribution, dit par Brow.X, est le seul montant admis, dans les seules fiches qui portent cette source.
      const revendeurs = f.sources.some((x) => x.titre === 'Conditions de redistribution, Brow.X, 2026-12-28');
      const lu = f.reponse.replace(/https:\/\/\S+/g, '');
      if (!publique) assert.doesNotMatch(revendeurs ? lu.replace('un minimum de commande de 1 000 €', '').replace('le minimum de commande est de 1 000 €', '') : lu, /\p{Nd}|[€%$]/u, f.question);
      assert.doesNotMatch(f.reponse, /\p{Nd}{5}|@/u, f.question);
      assert.doesNotMatch(f.reponse, /voici (?:un|votre) code|code [A-Z0-9]{4,}/u, f.question);
    }
  });
});

// Décisions 36 à 38 de Simon (2026-12-02) : zones de livraison, formations, composition, livraison et paiement, rupture, distribution.
describe('fiches de la revue du 2026-12-02', () => {
  const zones = FICHES_GENERALES.filter((f) => f.sujet === 'Livraison, pays livrés');
  const cles = zones.map((f) => cleRecherche(f.sujet, null, f.question, f.reponse));
  const trouvee = (question: string): boolean => {
    const mots = motsPlies(question, 50);
    return mots.length > 0 && cles.some((c) => mots.every((m) => (c.match(/[\p{L}\p{N}]+/gu) ?? ([] as string[])).includes(m)));
  };

  it('la liste de Simon : 234 pays, sans doublon, chacun écrit dans exactement une fiche de zones, aucun frais ni délai', () => {
    assert.equal(PAYS_LIVRES.length, 234);
    assert.equal(new Set(PAYS_LIVRES).size, 234);
    for (const pays of PAYS_LIVRES) assert.equal(zones.filter((f) => f.reponse.includes(`${ecrirePays(pays)}, `) || f.reponse.includes(`${ecrirePays(pays)}.`) || f.reponse.includes(`: ${ecrirePays(pays)}`)).length >= 1, true, pays);
    for (const f of zones) assert.doesNotMatch(f.reponse, /\p{Nd}|[€$%]|délai|frais|jour/u, f.question);
  });

  it('la question « livrez-vous en <pays> ? » trouve une fiche de zones, pour chacun des 234 pays (seule entorse : « mineures », mot sensible, retiré du nom)', () => {
    for (const pays of PAYS_LIVRES) assert.equal(trouvee(`Livrez-vous en ${pays.replace(/^Îles mineures éloignées/, 'Îles éloignées')} ?`), true, pays);
    assert.equal(trouvee('Livrez-vous en Atlantide ?'), false);
    assert.equal(trouvee('Livrez-vous au Costa Rica ?'), true);
  });

  it('les cinq autres fiches : sujet, lien ou source attendus, jamais de délai exact ni de numéro de téléphone', () => {
    const f = (sujet: string) => FICHES_GENERALES.find((x) => x.sujet === sujet)!;
    const formations = f('Formations de la boutique et partenaire de formation');
    assert.match(formations.reponse, /collections\/formation-beaute-du-regard/);
    assert.match(formations.reponse, /browrenaissanceacademy\.com\/fr/);
    assert.match(formations.reponse, /ni conseil ni suivi personnalisé par téléphone/);
    assert.match(f('Composition des produits').reponse, /fiche produit/);
    assert.match(f('Composition des produits').reponse, /demander lequel/);
    assert.match(f('Livraison et paiement, informations visibles sur le site').reponse, /moyens de paiement/);
    assert.match(f('Livraison et paiement, informations visibles sur le site').reponse, /aucun délai exact/);
    assert.match(f('Produit en rupture de stock, retour').reponse, /alerte de retour en stock/);
    // REPONSES-BROWX-1215 : formulation des « Réponses validées par Brow.X, 2026-12-15 » (fil 1) ; minimum de commande ajouté le 2026-12-28 (REVENDEURS-1228).
    assert.equal(f('Distribution, gammes ouvertes').reponse, 'Pour étudier une demande de distribution, l’équipe demande le compte Instagram et l’adresse du site internet. La distribution est ouverte dans tous les pays, pour tous les produits de la marque Brow.X Professionnel et pour l’ensemble de la gamme PURE K seulement, avec un minimum de commande de 1 000 €.');
    assert.deepEqual(f('Distribution, gammes ouvertes').sources.map((s) => s.lu_le), ['2026-12-28', '2026-12-15', '2026-12-02']);
    assert.match(f('Produits pH, neutralisation').reponse, /PURE K RESET pH Balance/);
    assert.match(f('Comparaison de deux marques').reponse, /durée de conservation/);
    for (const s of ['Facture', 'Utilisation des produits, assistance', 'Professionnel, tarifs', 'Professionnel, revente', 'Distribution, gammes ouvertes', 'Produits pH, neutralisation', 'Comparaison de deux marques'])
      assert.ok(FICHES_GENERALES.some((x) => x.sujet === s && x.sources.some((y) => y.titre === 'Réponses validées par Brow.X, 2026-12-15')), s);
  });
});
