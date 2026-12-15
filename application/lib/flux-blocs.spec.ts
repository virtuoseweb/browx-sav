// Écran « Parcours » (flux en blocs) : construction depuis le code. Mutants attendus : un code retiré ou doublé au regroupement, un lien d'édition vers un
// code inconnu ou vers une page refusée à l'équipe, une ancre de Réglages qui ne se résout pas, un flux deviné pour un code hors table : chacun rougit ici.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CODES_MODELE, estCodeModele } from '../../core/modeles.ts';
import { MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import { FLUX_DU_CODE } from '../../core/flux.ts';
import { CLES_POSITION } from '../../core/gestes-positions.ts';
import { cleDeAncre } from '../app/(app)/reglages/inventaire.ts';
import { CLES_REGLABLES } from '../../store/reglages.ts';
import { AUTRES, actionsDuService, construireFlux, lienEdition, motMode } from './flux-blocs.ts';
import { estCodeEquipe } from './modeles.ts';

const ancreDe = (lien: string): string => {
  const m = /^\/reglages#r-(.+)$/.exec(lien);
  assert.ok(m !== null, lien);
  return m[1]!;
};

for (const role of ['equipe', 'admin'] as const) {
  describe(`construction des blocs (${role})`, () => {
    const flux = construireFlux(role);
    const codes = flux.flatMap((f) => f.modeles.map((m) => m.code));
    it('chaque modèle du code apparaît exactement une fois, catalogue du registre compris', () => {
      assert.equal(codes.length, new Set(codes).size, 'code en double');
      assert.deepEqual([...codes].sort(), [...CODES_MODELE].sort());
      for (const m of MODELES_CATALOGUE) assert.ok(codes.includes(m.code), m.code);
    });
    it('les quatre flux du cadrage viennent d’abord, « Autres réponses » en dernier', () => {
      assert.deepEqual(flux.slice(0, 4).map((f) => f.cle), ['flux_1', 'flux_2', 'flux_3', 'flux_4']);
      assert.equal(flux.at(-1)!.cle, AUTRES);
    });
    it('un code est rangé dans le flux de FLUX_DU_CODE, sinon dans « Autres réponses » (aucun flux deviné)', () => {
      for (const f of flux) for (const m of f.modeles) assert.equal(f.cle, FLUX_DU_CODE[m.code] ?? AUTRES, m.code);
    });
    it('chaque lien d’édition mène à une page qui existe et que la personne peut ouvrir', () => {
      let liens = 0;
      for (const f of flux) for (const m of f.modeles) {
        if (m.lien === null) { assert.ok(role === 'equipe' && !estCodeEquipe(m.code), m.code); continue; }
        liens++;
        assert.equal(m.lien, `/modeles/${m.code}`);
        assert.ok(estCodeModele(m.code), m.code);
        if (role === 'equipe') assert.ok(estCodeEquipe(m.code), `${m.code} : /modeles/[code] renverrait l’équipe vers la liste`);
      }
      assert.ok(liens > 50, String(liens));
    });
    it('le réglage de chaque sujet se résout vers une rangée de Réglages ; la marche n’est reliée que pour l’administration', () => {
      for (const f of flux.filter((x) => x.cle !== AUTRES)) {
        assert.ok(f.reglage !== null, f.cle);
        assert.equal(cleDeAncre(ancreDe(f.reglage)), `mode_${f.cle}`);
        assert.equal(f.marche, role === 'admin' ? `/canvas#interrupteur-${f.cle}` : null);
      }
    });
  });
}

describe('lien d’édition', () => {
  it('ticket Futurlog : aucun lien pour l’équipe, lien pour l’administration ; code inconnu : aucun', () => {
    assert.equal(estCodeEquipe('F6'), false);
    assert.equal(lienEdition('F6', 'equipe'), null);
    assert.equal(lienEdition('F6', 'admin'), '/modeles/F6');
    assert.equal(lienEdition('T999', 'admin'), null);
  });
});

describe('positions lues', () => {
  it('chaque clé que l’écran lit est rendue par reglagesAffiches (CLES_REGLABLES) : la fixture du rendu est ce que la page reçoit', () => {
    for (const f of construireFlux('admin')) {
      if (f.modeCle !== null) assert.ok(CLES_REGLABLES.includes(f.modeCle), f.modeCle);
      if (f.marcheCle !== null) assert.ok(CLES_REGLABLES.includes(f.marcheCle), f.marcheCle);
    }
    for (const cle of CLES_POSITION) assert.ok(CLES_REGLABLES.includes(cle), cle);
  });
  it('actions : une rangée par clé à trois positions, ancre résolue, position lue ou « Illisible »', () => {
    const lues = actionsDuService({ geste_annulation: { effective: 'auto' }, geste_adresse: { effective: null } });
    assert.deepEqual(lues.map((a) => a.cle), [...CLES_POSITION]);
    for (const a of lues) assert.equal(cleDeAncre(ancreDe(a.lien!)), a.cle);
    assert.equal(lues.find((a) => a.cle === 'geste_annulation')!.position, 'Automatique');
    assert.equal(lues.find((a) => a.cle === 'geste_adresse')!.position, 'Illisible');
    assert.ok(actionsDuService(null).every((a) => a.position === 'Illisible'), 'base illisible : jamais une position supposée');
  });
  it('mode d’un sujet : mot d’équipe, ou « Illisible »', () => {
    assert.equal(motMode({ mode_flux_1: { effective: 'envoi' } }, 'mode_flux_1'), 'Répond seul');
    assert.equal(motMode(null, 'mode_flux_1'), 'Illisible');
  });
});
