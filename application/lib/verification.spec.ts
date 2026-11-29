// Vérification des nœuds du canvas (lib/verification.ts) sur le VRAI fichier suivi docs/preuves/validation-scenarios-2026-11-30.json : une mesure
// modifiée à la main, ou un graphe qui ne porte plus une sortie mesurée, fait échouer ce test.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import figee from '../../docs/preuves/validation-scenarios-2026-11-30.json' with { type: 'json' };
import { NOEUDS, SORTIES, cleDeSortie } from '../../core/route/graphe.ts';
import { PERIODES_CANVAS, TICKETS_DU_FLUX, lienTexteCanvas, origineCanvas, retourCanvas, typeDeTexte } from './canvas.ts';
import { CODES_TICKET } from '../../core/modeles.ts';
import { FLUX } from '../../store/db.ts';
import { bilanDuFlux, bilanGeneral, libelleVerification, scenariosParSortie, verificationDuCode, verificationDuNoeud } from './verification.ts';
import type { ValidationFigee } from './verification.ts';

const mesure: ValidationFigee = figee;
const par = scenariosParSortie(mesure);
const noeud = (id: string) => NOEUDS.find((n) => n.id === id)!;

describe('mesure figée par scénario', () => {
  it('178 scénarios, 2 en écart, 2 non rattachés ; chaque sortie mesurée existe dans le graphe', () => {
    assert.deepEqual(bilanGeneral(mesure), { scenarios: 178, concordants: 176, ecarts: ['r143', 'r176'] });
    assert.deepEqual(mesure.scenarios.filter((s) => s.sortie === null).map((s) => s.id), ['r028', 'r143']);
    const graphe = new Set(SORTIES.map(cleDeSortie));
    for (const cle of par.keys()) assert.ok(graphe.has(cle), `sortie mesurée absente du graphe : ${cle}`);
    for (const s of mesure.scenarios) if (s.sortie !== null) assert.equal(s.sortie[0], s.attendue, s.id);
  });

  it('les quatre flux du cadrage : tous concordants, e-mail A (T6) compris, et plus aucun scénario entré à tort dans un flux (2026-11-30)', () => {
    const b = Object.fromEntries(['flux_1', 'flux_2', 'flux_3', 'flux_4'].map((f) => [f, bilanDuFlux(f, mesure)]));
    assert.deepEqual(b.flux_1, { attendus: 13, concordants: 13, ecarts: [], entresATort: [] });
    assert.deepEqual(b.flux_2, { attendus: 10, concordants: 10, ecarts: [], entresATort: [] });
    assert.deepEqual(b.flux_3, { attendus: 5, concordants: 5, ecarts: [], entresATort: [] });
    // 15 scénarios de route flux_4 et 4 de T6 (route modele_brow_x, flux 4 par son code) ; r016 et r116 partaient à l'équipe avant la correction des
    // signaux de T6 (core/route-flux4-gardes.test.ts).
    assert.deepEqual(b.flux_4, { attendus: 19, concordants: 19, ecarts: [], entresATort: [] }); // r076 : remboursement demandé, à l'équipe
    assert.equal(mesure.scenarios.filter((s) => s.attendue.startsWith('flux_')).length, 43);
    assert.ok(mesure.scenarios.filter((s) => s.attendue.startsWith('flux_')).every((s) => s.obtenue === s.attendue));
    assert.equal(verificationDuCode('T6', mesure).etat, 'verifie');
  });

  it('trois états : vérifié, en écart, non vérifié', () => {
    const t7 = verificationDuCode('T7', mesure);
    assert.equal(t7.etat, 'verifie');
    assert.equal(libelleVerification(t7), `vérifié · ${t7.scenarios} scénarios`);
    assert.equal(verificationDuCode('T8', mesure).etat, 'non_verifie');
    assert.equal(libelleVerification(verificationDuCode('T8', mesure)), 'non vérifié');
    const enEcart = NOEUDS.filter((n) => verificationDuNoeud(n, par).etat === 'ecart');
    assert.ok(enEcart.length > 0, 'au moins un nœud en écart');
    // Chaque scénario en écart rattaché à une sortie retombe sur un nœud en écart.
    const ecarts = new Set(enEcart.flatMap((n) => verificationDuNoeud(n, par).ecarts));
    assert.deepEqual([...ecarts].sort(), ['r176']);
    assert.equal(verificationDuNoeud(noeud('t6'), par).sorties, 1);
  });
});

describe('édition d\'un texte depuis le canvas', () => {
  it('lien : éditeur de la vue du flux, page du texte depuis la vue d\'ensemble', () => {
    assert.equal(lienTexteCanvas('flux_4', '7j', 'T7'), '/canvas?vue=flux_4&periode=7j&texte=T7#texte-T7');
    assert.equal(lienTexteCanvas('ensemble', '7j', 'T7'), '/modeles/T7');
  });
  it('tickets Futurlog : chaque ticket dans un flux connu, une seule fois, retour au canvas permis', () => {
    assert.deepEqual(Object.values(TICKETS_DU_FLUX).flat().sort(), [...CODES_TICKET].sort());
    for (const f of Object.keys(TICKETS_DU_FLUX)) assert.ok(FLUX.includes(f), f);
    assert.deepEqual(['T7', 'F1', 'F2', 'F3', 'F4', 'F5'].map(typeDeTexte), ['reponse', 'ticket', 'ticket', 'ticket', 'relance', 'relance']);
    assert.equal(retourCanvas('canvas:flux_4:7j', 'F3', 'enregistre'), '/canvas?vue=flux_4&periode=7j&texte=F3&enregistre=1#texte-F3');
  });
  it('retour : seulement vers une vue et une période connues, jamais une adresse venue du formulaire', () => {
    for (const p of PERIODES_CANVAS) assert.equal(retourCanvas(origineCanvas('flux_4', p), 'T7', 'enregistre'), `/canvas?vue=flux_4&periode=${p}&texte=T7&enregistre=1#texte-T7`);
    assert.equal(retourCanvas('canvas:flux_2:30j', 'T3', 'identique'), '/canvas?vue=flux_2&periode=30j&texte=T3&identique=1#texte-T3');
    for (const o of ['', 'canvas', 'canvas:flux_4', 'canvas:flux_9:7j', 'canvas:flux_4:1an', 'canvas:ensemble:7j', 'canvas:flux_4:7j:x', 'https://exemple.test', '//exemple.test', 'canvas:flux_4&x=1:7j']) {
      assert.equal(retourCanvas(o, 'T7', 'enregistre'), null, o);
    }
    assert.equal(retourCanvas('canvas:flux_4:7j', 'T7&x=1', 'enregistre'), null);
  });
});
