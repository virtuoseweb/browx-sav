import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACTIONS_ENQUETE, ETATS_ENQUETE } from '../../core/enquete.ts';
import { enqueteEnMots } from './enquete-equipe.ts';
import type { EnqueteLue } from './enquete-equipe.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { LIGNES_MAX, resumeDemande, resumeVide } from './resume-demande.ts';
import type { EntreesResume } from './resume-demande.ts';

const LU = new Date('2026-12-22T09:20:00Z');
const enquete = (o: Partial<EnqueteLue> = {}) => enqueteEnMots({
  version: 1, decisionId: 7, etat: 'expedie_en_cours', prochaineAction: 'repondre_client', modeleConseille: 'T1', confiance: 95, faits: ['futurlog_expedie_depuis:8_14'], luLe: LU, ...o,
}, { traitee: false, lignesCommande: true });
const entrees = (o: Partial<EntreesResume> = {}): EntreesResume => ({
  groupe: 'aVous', sujet: 'suivi_colis', demande: 'Elle demande où est son colis.', raison: null, texteParle: null, enquete: enquete(), maintenant: new Date('2026-12-22T14:00:00Z'), ...o,
});
const lignes = (o: Partial<EntreesResume> = {}) => Object.values(resumeDemande(entrees(o))).filter((l) => l !== null);

describe('En bref : résumé de la demande (RESUME-ENQUETE-1222)', () => {
  it('trois lignes : sa demande, où ça en est, ce qui reste à faire', () => {
    assert.deepEqual(lignes(), ['Elle demande où est son colis.', 'Colis en chemin · Colis parti il y a 8 à 14 jours, pas encore livré', 'À faire : répondre à la cliente.']);
  });

  it('sans enquête : le bloc d’avant, mot pour mot ; sans rien : vide', () => {
    assert.deepEqual(lignes({ enquete: null, raison: 'Je vous la laisse : photos à regarder.' }), ['Elle demande où est son colis.', 'Je vous la laisse : photos à regarder.']);
    assert.equal(resumeVide(resumeDemande(entrees({ enquete: null, demande: null }))), true);
    assert.equal(resumeVide(resumeDemande(entrees({ enquete: null, demande: null, texteParle: 'Le texte parle de : facture.' }))), false);
    assert.equal(resumeVide(resumeDemande(entrees({ enquete: null, demande: null, raison: 'R' }))), false);
  });

  it('la raison remplace l’action ; jamais plus de trois lignes', () => {
    const l = lignes({ raison: 'Je vous la laisse : photos à regarder.' });
    assert.equal(l.length, 3);
    assert.ok(!l.some((x) => x.startsWith('À faire')));
    assert.equal(lignes({ raison: 'R', texteParle: 'P' }).length, LIGNES_MAX, 'la situation cède la place');
  });

  it('rien de répété ni de contradictoire : état déjà dit, action d’une autre catégorie, demande réglée', () => {
    assert.equal(resumeDemande(entrees({ sujet: 'livre_non_recu', enquete: enquete({ etat: 'livre', faits: [] }) })).situation, null);
    assert.equal(resumeDemande(entrees({ enquete: enquete({ etat: 'indetermine', faits: ['shopify_suivi:present'] }) })).situation, null);
    assert.equal(resumeDemande(entrees({ enquete: enquete({ prochaineAction: 'attendre_transporteur' }) })).action, null);
    assert.equal(resumeDemande(entrees({ groupe: 'attente' })).action, null, '« répondre » est faux une fois la réponse partie');
    assert.equal(resumeDemande(entrees({ groupe: 'futurlog', enquete: enquete({ prochaineAction: 'attendre_futurlog' }) })).action, 'À faire : attendre Futurlog.');
    assert.deepEqual(lignes({ groupe: 'reglees' }), ['Elle demande où est son colis.']);
  });

  it('un état incertain le dit ; vérifié un autre jour, la date suit', () => {
    assert.equal(resumeDemande(entrees({ enquete: enquete({ confiance: 60, faits: [], luLe: new Date('2026-12-20T09:20:00Z') }) })).situation, 'Colis en chemin, à confirmer (vérifié le 20/12)');
  });

  it('chaque état et chaque action : aucun code, aucun mot interdit', () => {
    for (const etat of ETATS_ENQUETE) for (const prochaineAction of ACTIONS_ENQUETE) {
      for (const l of lignes({ enquete: enquete({ etat, prochaineAction }) })) {
        assert.doesNotMatch(l, /_|\bT\d/, l);
        assert.deepEqual(trouverMotsInterdits(l), [], l);
      }
    }
  });
});

describe('En bref quand l\'IA a déjà répondu (`repondueParIA`)', () => {
  const GROUPES = ['aVous', 'futurlog', 'attente', 'traitees', 'reglees', 'autre'] as const;
  const conseil = (prochaineAction: string, repondueParIA: boolean) => enqueteEnMots(
    { version: 1, decisionId: 7, etat: 'expedie_en_cours', prochaineAction, modeleConseille: 'T1', confiance: 95, faits: [], luLe: LU },
    { traitee: false, lignesCommande: true, repondueParIA },
  );
  it('ne demande jamais de répondre ni de reprendre la demande, quel que soit le groupe', () => {
    for (const a of ['repondre_client', 'reprise_equipe']) {
      assert.match(resumeDemande(entrees({ enquete: conseil(a, false) })).action ?? '', /^À faire/, `témoin ${a}`);
      for (const groupe of GROUPES) {
        const r = resumeDemande(entrees({ groupe, enquete: conseil(a, true) }));
        const interdites = [conseil('repondre_client', false)!.action, conseil('reprise_equipe', false)!.action];
        for (const l of Object.values(r)) assert.ok(l === null || !interdites.includes(l), `${a} ${groupe} ${l}`);
      }
    }
  });
});
