// SUITE-AUTRE-OMBRE-1203 : parité du réel. Sur toutes les entrées de fixtures/routage/sorties-reference.json (303 scénarios et plus, directes, remboursement),
// chacune rejouée avec une lecture de suite `autre` de l'IA pour CHAQUE cause : sans la marque d'ombre (réel, jobs/passage.ts main ne la pose jamais), ou avec
// la marque sur une cause douteuse, la sortie est, JSON entier, celle d'une lecture `autre` sans cause, à la seule clé `diagnostic.suite.cause` près (mesure).
// Avec la marque sur une cause levée : la sortie ne change que sur l'exception `reponse_apres_modele` d'une suite, et la route du jour reste l'exception.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { Entree, Sortie } from './route.ts';
import { CAUSES_AUTRE, causeLevee } from './suite.ts';
import type { CauseAutre } from './suite.ts';

interface Cas { id?: string; nom?: string; entree: Entree; sortie: Sortie }
const reference: { scenarios: Cas[]; directes: Cas[]; remboursement: Cas[] } = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
const tous = [...reference.scenarios.map((c) => ({ ...c, nom: c.id! })), ...reference.directes, ...reference.remboursement];
const json = (s: Sortie): any => JSON.parse(JSON.stringify(s));
const sansCause = (s: Sortie): any => {
  const j = json(s);
  if (j.diagnostic.suite !== undefined) delete j.diagnostic.suite.cause;
  return j;
};
const avecLecture = (e: Entree, cause: CauseAutre | null, leveeOmbre: boolean): Entree =>
  ({ ...e, lectureSuite: { type: 'autre', source: 'ia', ...(cause === null ? {} : { cause }), ...(leveeOmbre ? { leveeOmbre: true as const } : {}) } });

describe('SUITE-AUTRE-OMBRE-1203 : réel inchangé', () => {
  it('la référence garde r300 à r310 et leurs sorties', () => {
    assert.equal(reference.scenarios.length, 303);
    const lev = reference.scenarios.filter((c) => c.sortie.diagnostic.suite?.leveeOmbre === true).map((c) => c.id);
    assert.deepEqual(lev, ['r300', 'r301', 'r302', 'r306', 'r308']);
  });
  it('sans marque d\'ombre (réel), quelle que soit la cause : sortie d\'une lecture `autre` sans cause, cause seule ajoutée', () => {
    let suites = 0;
    for (const c of tous) {
      const temoin = router(avecLecture(c.entree, null, false));
      if (temoin.diagnostic.suite !== undefined) suites += 1;
      for (const cause of CAUSES_AUTRE) {
        const s = router(avecLecture(c.entree, cause, false));
        assert.deepStrictEqual(sansCause(s), json(temoin), `${c.nom} ${cause}`);
        assert.equal(s.diagnostic.suite?.leveeOmbre, undefined, `${c.nom} ${cause}`);
        if (s.diagnostic.suite !== undefined) assert.equal(s.diagnostic.suite.cause, cause, `${c.nom} ${cause}`);
      }
    }
    assert.ok(suites >= 17, `entrées qui jouent l'étape suite : ${suites}`);
  });
  it('marque d\'ombre sur une cause douteuse : même sortie que le réel', () => {
    for (const c of tous) for (const cause of CAUSES_AUTRE.filter((x) => !causeLevee(x))) {
      assert.deepStrictEqual(json(router(avecLecture(c.entree, cause, true))), json(router(avecLecture(c.entree, cause, false))), `${c.nom} ${cause}`);
    }
  });
  it('marque d\'ombre sur une cause levée : seule l\'exception reponse_apres_modele d\'une suite change, route du jour toujours l\'exception', () => {
    let levees = 0;
    let repond = 0;
    for (const c of tous) for (const cause of CAUSES_AUTRE.filter(causeLevee)) {
      const reel = router(avecLecture(c.entree, cause, false));
      const ombre = router(avecLecture(c.entree, cause, true));
      if (ombre.diagnostic.suite?.leveeOmbre !== true) {
        assert.deepStrictEqual(json(ombre), json(reel), `${c.nom} ${cause}`);
        continue;
      }
      levees += 1;
      assert.deepEqual([reel.route, reel.motif, reel.diagnostic.etape], ['exception', 'reponse_apres_modele', 'reponse_apres_modele'], `${c.nom} ${cause}`);
      assert.equal(ombre.routeAujourdhui, 'exception', `${c.nom} ${cause}`);
      assert.deepEqual([ombre.diagnostic.suite?.type, ombre.diagnostic.suite?.cause], ['autre', cause], `${c.nom} ${cause}`);
      if (ombre.route !== 'exception') repond += 1;
    }
    assert.ok(levees >= 27 && repond >= 24, `levées ${levees}, dont ${repond} qui répondent`);
  });
  it('pièce jointe ou image en ligne lourde : levée, la garde de la pièce garde le dernier mot (POURQUOI-1216)', () => {
    const r300 = reference.scenarios.find((c) => c.id === 'r300')!.entree;
    for (const e of [{ ...r300, piecesJointes: 1 }, { ...r300, imagesEnLigneKo: [80] }]) {
      const s = router(e);
      assert.equal(s.routeAujourdhui, 'exception');
      // Le texte levé répond (route du texte derrière la pièce) ; pièce jamais lue (lecturePieces absente) : la garde la ferme, sortie pièce non demandée.
      assert.deepEqual([s.route, s.motif, s.diagnostic.texteInattendu?.route], ['exception', 'piece_jointe_inattendue', router(r300).route]);
    }
    assert.equal(router(r300).diagnostic.suite?.leveeOmbre, true, 'témoin : sans pièce, levée');
  });
  it('commande remboursée : relance_hors_lexique levée passe la table état du dossier (suite_relance_rembourse) ; ia_autre et reponse_sans_question rendent l\'équipe comme une nouvelle demande', () => {
    for (const [id, motif] of [['r300', 'commande_deja_traitee'], ['r301', 'suite_relance_rembourse'], ['r302', 'commande_deja_traitee']] as const) {
      const e = reference.scenarios.find((c) => c.id === id)!.entree;
      const commandes = Object.fromEntries(Object.entries(e.commandes).map(([k, c]) => [k, { ...c, remboursement: true }]));
      const s = router({ ...e, commandes } as Entree);
      assert.deepEqual([s.route, s.routeAujourdhui, s.motif, s.diagnostic.suite?.leveeOmbre], ['exception', 'exception', motif, true], id);
      const n = router({ ...e, commandes, lectureSuite: { type: 'nouvelle_demande', source: 'ia' } } as Entree);
      assert.equal(n.motif, 'commande_deja_traitee', `${id} témoin nouvelle demande`);
    }
    assert.equal(reference.scenarios.find((c) => c.id === 'r301')!.entree.lectureSuite?.cause, 'relance_hors_lexique');
  });
});
