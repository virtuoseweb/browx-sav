// Moteur partout (Simon, 2026-11-23, « Oui, moteur partout ») : levées de garde du routeur (core/route.ts lever, Contexte.leveesMoteur) et leur
// passage par le moteur (core/moteur.ts admissibles, deciderMoteur). Chemin réel : router() puis deciderMoteur() avec l'appel commun des classifieurs
// sur un client doublé (aucun appel réseau). Données synthétiques seulement (n°, textes, liens inventés).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { admissibles, budgetMoteurNeuf, choisirModele, deciderMoteur } from './moteur.ts';
import { entreeReprise } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { router } from './route.ts';
import type { Entree, Sortie } from './route.ts';
import { LEVEES_MOTEUR } from './route/types.ts';
import type { CodesPiece, LecturePieces } from './route/pieces.ts';

const TOUTES = [...LEVEES_MOTEUR];
const COLIS = [{ numeroSuivi: 'XY123', url: 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=XY123' }];
const N = { numero: '15432' };
const ouvertes = (l: readonly string[] = TOUTES, plus?: (e: Entree) => void) => (e: Entree): void => { e.contexte.leveesMoteur = l; plus?.(e); };
const suivi = (texte: string, o: OptionsReprise = {}) =>
  entreeReprise(texte, { intention: 'suivi_colis', a: N, b: N, commande: { colisSuivi: COLIS, prenom: 'Camille' }, entree: ouvertes(), ...o });
const annulation = (texte: string, o: OptionsReprise = {}) =>
  entreeReprise(texte, { intention: 'annulation', a: N, b: N, commande: { etat: 40, etatsColis: [40], immobileJO: 1, changementEtatDate: true }, entree: ouvertes(), ...o });
const VETO = 'Bonjour Camille ici, où en est ma commande #15432 ? Je veux l\'annuler si elle n\'est pas partie.';
const T13_HORS_VOCABULAIRE = 'Bonjour, je voudrais annuler ma commande #15432, finalement je préfère attendre la nouvelle collection de printemps.';

// Client doublé : rend le choix donné, citation copiée du texte.
async function decider(entree: Entree, code: string, o: { valides?: Set<string>; envoi?: boolean; ombre?: boolean } = {}): Promise<Sortie> {
  const sortie = router(entree);
  const texte = entree.messages[0]!.texte;
  const client = { messages: { async create() {
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: code, citations: [texte.slice(0, 60)], confiance: 'haute' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
  } } };
  return deciderMoteur({
    sortie, entree, message: { objet: entree.objet, texte }, valides: o.valides ?? new Set(), ombre: o.ombre ?? true, envoi: o.envoi ?? false, budget: budgetMoteurNeuf(),
    choisir: (m, liste) => choisirModele(client as never, m, liste, { maxAttempts: 1, sleep: async () => {} }), compter: () => {},
  });
}
const codesAdmis = (entree: Entree): string[] => admissibles(entree, router(entree).diagnostic.reprise, new Set(), true).map((f) => f.code);

describe('moteur partout : seule la levée change (parité sur la référence d\'avant la tranche 2)', () => {
  const reference: { scenarios: { id: string; entree: Entree; sortie: Sortie }[]; directes: { nom: string; entree: Entree; sortie: Sortie }[] } =
    JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
  const sansReprise = (s: Sortie): unknown => { const j = JSON.parse(JSON.stringify(s)); delete j.diagnostic.reprise; return j; };
  // Moteur ouvert, une reprise d'intention sans flux change déjà le motif d'aujourd'hui (route-parite-moteur.test.ts les écarte) : la base de comparaison
  // est la sortie moteur ouvert SANS levée. Au moins une sortie de la référence reçoit une reprise de levée (le test voit la levée).
  it('levées toutes ouvertes, moteur ouvert : chaque sortie égale celle sans levée, hors diagnostic.reprise', () => {
    let levees = 0;
    for (const c of [...reference.scenarios, ...reference.directes]) {
      const base = router({ ...c.entree, moteurActif: true });
      const s = router({ ...c.entree, moteurActif: true, contexte: { ...c.entree.contexte, leveesMoteur: TOUTES } });
      assert.deepStrictEqual(sansReprise(s), sansReprise(base), (c as { id?: string }).id ?? (c as { nom?: string }).nom);
      if (s.diagnostic.reprise?.levee !== undefined) levees += 1;
      else assert.deepStrictEqual(s.diagnostic.reprise, base.diagnostic.reprise);
    }
    assert.ok(levees > 0, `${levees} levées vues`);
  });
  it('levées ouvertes, moteur coupé ou absent : aucune clé « reprise »', () => {
    for (const c of reference.scenarios) for (const moteur of [false, undefined]) {
      const e: Entree = { ...c.entree, contexte: { ...c.entree.contexte, leveesMoteur: TOUTES } };
      if (moteur === undefined) delete e.moteurActif; else e.moteurActif = moteur;
      assert.ok(!('reprise' in router(e).diagnostic), c.id);
    }
  });
});

describe('levée veto_famille : une seule famille étrangère, hors santé', () => {
  it('suivi en route avec un mot d\'annulation : l\'exception d\'origine sort, la table donne T11 (codeTable), diagnostic du point de levée', () => {
    const s = router(suivi(VETO));
    assert.equal(s.route, 'exception');
    assert.equal(s.motif, 'veto_annulMod');
    assert.equal(s.regle, '§2.1');
    assert.equal(s.diagnostic.etape, 'vetos');
    assert.equal(s.diagnostic.reprise?.codeTable, 'T11');
    assert.equal(s.diagnostic.reprise?.levee, 'veto_famille');
    assert.equal(s.diagnostic.reprise?.exceptionOrigine, 'veto_annulMod');
    assert.equal(s.diagnostic.reprise?.identiteConfirmee, true);
    assert.deepEqual(codesAdmis(suivi(VETO)), ['T11']);
  });
  it('levée fermée (absente, vide, autre levée), moteur coupé : la sortie d\'avant, sans reprise', () => {
    for (const o of [{ entree: ouvertes([]) }, { entree: ouvertes(['vocabulaire_t13']) }, { entree: (e: Entree) => { delete e.contexte.leveesMoteur; } }, { moteur: false }]) {
      const s = router(suivi(VETO, o));
      assert.equal(s.motif, 'veto_annulMod');
      assert.equal(s.diagnostic.reprise, undefined);
    }
  });
  it('exclusions : santé, deux familles, signal de R8 après la levée, second message, urgence R9 : aucune reprise', () => {
    const sante = router(suivi('Bonjour, où en est ma commande #15432 ? J\'ai une allergie, des brûlures et une réaction après la pose.'));
    assert.match(sante.motif, /sante|urgence|veto/);
    assert.equal(sante.diagnostic.reprise, undefined, 'santé');
    const deux = router(suivi('Bonjour, où en est ma commande #15432 ? Le produit est cassé et je veux l\'annuler.'));
    assert.equal(deux.diagnostic.reprise, undefined, 'deux familles');
    const second = router(suivi(VETO, { entree: ouvertes(TOUTES, (e) => { e.fil.messagesSortants = 1; e.fil.etat = 'AUTO'; }) }));
    assert.equal(second.diagnostic.reprise, undefined, 'second message');
    const signal = router(suivi(VETO, { a: { ...N, signaux: ['evenement_transporteur'] }, b: { ...N, signaux: ['evenement_transporteur'] } }));
    assert.equal(signal.motif, 'veto_annulMod', 'le motif d\'origine reste');
    assert.equal(signal.diagnostic.reprise, undefined, 'signal après la levée');
    // État précoce (colis non remis) : une annulation y est encore possible, urgence R9, l'équipe.
    const urgente = router(suivi(VETO, { commande: { etat: 25, etatsColis: [25], colise: false, fulfillment: 'UNFULFILLED', creeeIlYaJO: 0, colisSuivi: COLIS } as never }));
    assert.equal(urgente.diagnostic.reprise, undefined, 'urgence R9');
  });
  it('la table refuse (lien non conforme, identité non confirmée) : l\'exception d\'origine, sans reprise', () => {
    const lien = router(suivi(VETO, { commande: { colisSuivi: [{ numeroSuivi: 'XY', url: 'http://exemple.invalid/x' }] } as never }));
    assert.equal(lien.motif, 'veto_annulMod');
    assert.equal(lien.diagnostic.reprise, undefined);
    const identite = router(suivi(VETO, { commande: { colisSuivi: COLIS, emailIdentique: false } as never }));
    assert.equal(identite.motif, 'veto_annulMod');
    assert.equal(identite.diagnostic.reprise, undefined);
  });
});

describe('levée vocabulaire_t13 : mot hors du vocabulaire fermé, français ou anglais', () => {
  it('annulation d\'une commande en route : intention_annulation_sans_flux, la table donne T13', () => {
    const s = router(annulation(T13_HORS_VOCABULAIRE));
    assert.equal(s.motif, 'intention_annulation_sans_flux');
    assert.equal(s.diagnostic.reprise?.codeTable, 'T13');
    assert.equal(s.diagnostic.reprise?.levee, 'vocabulaire_t13');
    assert.deepEqual(codesAdmis(annulation(T13_HORS_VOCABULAIRE)), ['T13']);
    assert.equal(router(annulation(T13_HORS_VOCABULAIRE, { entree: ouvertes(['veto_famille']) })).diagnostic.reprise, undefined, 'levée fermée');
  });
  it('autre langue (espagnol) : jamais levée', () => {
    const s = router(annulation('Hola, quiero cancelar mi pedido #15432 porque prefiero esperar la nueva colección de primavera.', { a: { ...N, langue: 'es' }, b: { ...N, langue: 'es' } }));
    assert.equal(s.diagnostic.reprise, undefined);
  });
});

describe('levée numero_introuvable : T23, rien de la commande révélé', () => {
  const introuvable = (o: OptionsReprise = {}) => entreeReprise('Bonjour, où en est ma commande #15499 ? Je l\'attends depuis une semaine.',
    { intention: 'suivi_colis', a: { numero: '15499' }, b: { numero: '15499' }, commande: null, entree: ouvertes(), ...o });
  it('n° cité absent de Shopify, aucune commande de l\'expéditrice : reprise, seule T23 admissible', () => {
    const s = router(introuvable());
    assert.equal(s.motif, 'numero_introuvable');
    assert.equal(s.diagnostic.reprise?.numeroIntrouvable, true);
    assert.equal(s.diagnostic.reprise?.levee, 'numero_introuvable');
    assert.deepEqual(codesAdmis(introuvable()), ['T23']);
  });
  it('une commande de l\'expéditrice avant le message, Reply-To différent, levée fermée : T23 jamais', () => {
    const avant = introuvable({ entree: ouvertes(TOUTES, (e) => { e.autresCommandes = [{ numero: '#15000', etat: 90, colise: false, creeeIlYaJours: 20, expedieeIlYaJours: null, livreeIlYaJours: 10, creeeLe: '2026-10-21T09:00:00+02:00' }]; }) });
    assert.ok(!codesAdmis(avant).includes('T23'));
    assert.ok(!codesAdmis(introuvable({ entree: ouvertes(TOUTES, (e) => { e.expediteur.replyToDifferent = true; }) })).includes('T23'));
    assert.equal(router(introuvable({ entree: ouvertes(['veto_famille']) })).diagnostic.reprise, undefined);
  });
});

describe('décision du moteur après une levée : mesure en ombre seulement', () => {
  it('T11 choisi : moteur_choix, clé de la table, route du jour exception, aucune date même envoi ouvert et code validé', async () => {
    const s = await decider(suivi(VETO), 'T11', { valides: new Set(['T11']), envoi: true, ombre: false });
    assert.equal(s.diagnostic.etape, 'moteur_choix');
    assert.equal(s.route, 'modele_brow_x');
    assert.equal(s.motif, 'colis_en_acheminement');
    assert.equal(s.routeAujourdhui, 'exception');
    assert.equal(s.envoiAuPlusTot, null);
    assert.equal(s.prenom, 'Camille');
  });
  it('code hors de la levée (T10, T15) : refusé, l\'exception d\'origine', async () => {
    for (const c of ['T10', 'T15']) {
      const s = await decider(suivi(VETO), c);
      assert.equal(s.motif, 'veto_annulMod', c);
      assert.equal(s.diagnostic.etape, 'moteur_passe', c);
    }
  });
  it('reprise d\'une intention sans flux : jamais une fiche de levée (T13, T23)', () => {
    const e = entreeReprise('Bonjour, avez-vous une boutique physique ?', { entree: ouvertes() });
    const liste = codesAdmis(e);
    for (const c of ['T10', 'T11', 'T12', 'T13', 'T23']) assert.ok(!liste.includes(c), c);
  });
  // Filtre des levées (core/moteur.ts admissibles), prouvé sur des faits rendus par le routeur puis marqués : une fiche sans `levees` n'est jamais
  // admissible après une levée, une fiche de levée jamais sans elle ni sous une autre levée (mutant : filtre retiré).
  it('filtre des levées : fiche ordinaire refusée sous une levée ; fiche de levée refusée sans levée ou sous une autre', () => {
    const e = entreeReprise('Bonjour, avez-vous une boutique physique ?', { entree: ouvertes() });
    const faits = router(e).diagnostic.reprise!;
    const ordinaires = admissibles(e, faits, new Set(), true).map((f) => f.code);
    assert.ok(ordinaires.length > 0, 'témoin : la reprise ordinaire a des fiches');
    assert.deepEqual(admissibles(e, { ...faits, levee: 'veto_famille' }, new Set(), true).map((f) => f.code), []);
    const v = suivi(VETO);
    const fv = router(v).diagnostic.reprise!;
    assert.deepEqual(admissibles(v, fv, new Set(), true).map((f) => f.code), ['T11'], 'témoin');
    const { levee: _l, ...sans } = fv;
    assert.deepEqual(admissibles(v, sans, new Set(), true).map((f) => f.code), []);
    assert.deepEqual(admissibles(v, { ...fv, levee: 'numero_introuvable' }, new Set(), true).map((f) => f.code), []);
  });
});

describe('levée piece_neutre : une reprise derrière une pièce non demandée lue neutre', () => {
  const BOUTIQUE = 'Bonjour ! Avez-vous une boutique physique en France où acheter les produits Brow.X directement sur place ?';
  const piece = (p: Partial<CodesPiece> = {}): CodesPiece => ({
    type_piece: 'capture_ecran', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet',
    code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet',
    nom_concordant: 'sans_objet', ...p,
  });
  const lues = (c: CodesPiece): LecturePieces => ({ lues: [{ rang: 1, format: 'jpeg', codes: c }], nonLue: null });
  const avecPiece = (pieces?: LecturePieces, levees: readonly string[] = TOUTES) => entreeReprise(BOUTIQUE, {
    entree: (e) => { e.contexte.leveesMoteur = levees; e.piecesJointes = 1; e.lecturePieces = true; if (pieces !== undefined) e.pieces = pieces; },
  });
  it('avant lecture : pieces_a_lire, sans reprise ; levée fermée : piece_jointe_inattendue, sans lecture', () => {
    const s = router(avecPiece());
    assert.equal(s.motif, 'pieces_a_lire');
    assert.equal(s.diagnostic.reprise, undefined);
    const ferme = router(avecPiece(undefined, ['veto_famille']));
    assert.equal(ferme.motif, 'piece_jointe_inattendue');
    assert.equal(ferme.diagnostic.reprise, undefined);
  });
  it('lue neutre : piece_jointe_inattendue avec la reprise marquée pieceNeutre ; seuls les codes ouvrables à la pièce', () => {
    const e = avecPiece(lues(piece()));
    const s = router(e);
    assert.equal(s.motif, 'piece_jointe_inattendue');
    assert.equal(s.diagnostic.sousRaisonPieces, 'inattendues_neutres');
    assert.equal(s.diagnostic.reprise?.pieceNeutre, true);
    const liste = codesAdmis(e);
    assert.ok(liste.includes('T21'), liste.join());
    for (const c of liste) assert.ok(['T15', 'T19', 'T20', 'T21', 'T22'].includes(c), c);
  });
  it('code non ouvrable à une pièce (T36, T37) : admissible sans pièce, jamais derrière une pièce neutre (mutant : filtre pieceNeutre retiré)', () => {
    const FORMATION = 'Bonjour, proposez-vous des formations pour apprendre la technique du rehaussement de cils ?';
    const sans = entreeReprise(FORMATION, { entree: ouvertes() });
    // Questions produit (2026-11-23) : T128 (formation proposée) s'ajoute sans pièce ; derrière la pièce neutre, rien de plus.
    assert.deepEqual(codesAdmis(sans), ['T36', 'T37', 'T128'], 'témoin');
    const avec = entreeReprise(FORMATION, { entree: (e) => { e.contexte.leveesMoteur = TOUTES; e.piecesJointes = 1; e.lecturePieces = true; e.pieces = lues(piece()); } });
    assert.equal(router(avec).diagnostic.reprise?.pieceNeutre, true);
    assert.deepEqual(codesAdmis(avec), []);
  });
  it('vetos de la pièce : consigne (consigne_ia), type non neutre, défaut, produit en main, non lue : aucune reprise', () => {
    const consigne = router(avecPiece(lues(piece({ instruction_detectee: true }))));
    assert.equal(consigne.motif, 'consigne_ia');
    assert.equal(consigne.diagnostic.reprise, undefined);
    for (const p of [lues(piece({ type_piece: 'autre' })), lues(piece({ defaut_visible: 'incertain' })), lues(piece({ type_piece: 'photo_produit', produit_visible: true })),
      { lues: [], nonLue: 'taille' } as LecturePieces]) {
      const s = router(avecPiece(p));
      assert.equal(s.motif, 'piece_jointe_inattendue');
      assert.equal(s.diagnostic.reprise, undefined, JSON.stringify(p));
    }
  });
});
