// Étiquettes de l'équipe par sujet (ETIQUETTES-1215) : trois positions, défaut inchangé, santé jamais automatique, sortie déjà en exception intouchée ;
// main ne pose jamais les étiquettes, seule l'ombre les lit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CLES_ETIQUETTES, SUJETS_ETIQUETTE, appliquerEtiquette, positionDeValeur, positionsDeLignes } from './etiquettes.ts';
import type { PositionEtiquette } from './etiquettes.ts';
import { INTENTIONS } from './route/types.ts';
import type { Sortie } from './route/types.ts';

const sortie = (p: Partial<Sortie> = {}): Sortie => ({
  route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', modele: 'T12', codeMessage: 'T12' as never, actions: ['ticket_reclamation' as never], urgente: true,
  motif: 'suivi_en_cours', regle: '§5 T12', prenom: null, variante: null, envoiAuPlusTot: '2026-12-15T10:00:00Z',
  diagnostic: { etape: 'flux', sansClassifieur: false, numerosStricts: [], numeroRetenu: null, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null },
  ...p,
});
const pos = (o: Record<string, PositionEtiquette>): Map<string, PositionEtiquette> => new Map(Object.entries(o));

describe('étiquettes de l’équipe par sujet', () => {
  it('« le service répond » (défaut) : la même sortie, rien compté', () => {
    const s = sortie();
    const vus: string[] = [];
    assert.equal(appliquerEtiquette(s, 'suivi_colis', null, new Map(), (n) => vus.push(n)), s);
    assert.equal(appliquerEtiquette(s, 'suivi_colis', null, pos({ suivi_colis: 'service', retractation: 'equipe' })), s);
    assert.deepEqual(vus, []);
  });
  it('« à valider » : la demande revient à l’équipe, sans geste ni envoi, urgence gardée', () => {
    const vus: string[] = [];
    const s = appliquerEtiquette(sortie(), 'suivi_colis', null, pos({ suivi_colis: 'a_valider' }), (n) => vus.push(n));
    assert.deepEqual([s.route, s.routeAujourdhui, s.codeMessage, s.modele, s.actions.length, s.envoiAuPlusTot, s.motif, s.regle, s.urgente],
      ['exception', 'exception', null, null, 0, null, 'etiquette_a_valider', 'etiquette suivi_colis', true]);
    assert.deepEqual(vus, ['etiquette_a_valider']);
  });
  it('« l’équipe garde » : motif distinct ; entre A et B, la position la plus prudente l’emporte', () => {
    assert.equal(appliquerEtiquette(sortie(), 'retractation', null, pos({ retractation: 'equipe' })).motif, 'etiquette_equipe');
    const s = appliquerEtiquette(sortie(), 'suivi_colis', 'facture', pos({ suivi_colis: 'a_valider', facture: 'equipe' }));
    assert.deepEqual([s.motif, s.regle], ['etiquette_equipe', 'etiquette facture']);
    assert.equal(appliquerEtiquette(sortie(), 'facture', 'suivi_colis', pos({ suivi_colis: 'a_valider', facture: 'equipe' })).motif, 'etiquette_equipe');
  });
  it('une sortie déjà à l’équipe (santé, fil repris…) ou sans action n’est jamais touchée : rien n’est ouvert', () => {
    const sante = sortie({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: 'veto_sante' });
    assert.equal(appliquerEtiquette(sante, 'produit_defectueux', null, pos({ produit_defectueux: 'a_valider', sante: 'a_valider' })), sante);
    const rien = sortie({ route: 'aucune_action', routeAujourdhui: 'aucune_action' });
    assert.equal(appliquerEtiquette(rien, 'sans_demande', null, pos({ sans_demande: 'equipe' })), rien);
  });
  it('santé : jamais « le service répond » ; absente = l’équipe garde ; une valeur illisible est lue « l’équipe garde »', () => {
    assert.equal(positionDeValeur('sante', null), 'equipe');
    assert.throws(() => positionDeValeur('sante', 'service'));
    assert.equal(positionDeValeur('sante', 'a_valider'), 'a_valider');
    assert.equal(positionDeValeur('suivi_colis', null), 'service');
    assert.throws(() => positionDeValeur('suivi_colis', 'Service'));
    const lues = positionsDeLignes([
      { cle: 'etiquette_sante', valeur: 'service' }, { cle: 'etiquette_facture', valeur: 'n_importe' }, { cle: 'etiquette_retractation', valeur: 'service' },
      { cle: 'etiquette_inconnu', valeur: 'equipe' }, { cle: 'envoi_actif', valeur: 'oui' },
    ]);
    assert.deepEqual([...lues.entries()].sort(), [['facture', 'equipe'], ['sante', 'equipe']]);
  });
  it('un sujet par intention que la File affiche, plus la santé', () => {
    assert.deepEqual(SUJETS_ETIQUETTE, [...INTENTIONS, 'sante']);
    assert.equal(CLES_ETIQUETTES.length, INTENTIONS.length + 1);
  });
  it('main ne pose jamais les étiquettes ; seule l’ombre les lit', () => {
    const source = readFileSync(new URL('../jobs/passage.ts', import.meta.url), 'utf8');
    assert.equal(/\betiquettes\s*[:,}]/.test(source.slice(source.indexOf('async function main('))), false);
    const ombre = readFileSync(new URL('../jobs/ombre-humain.ts', import.meta.url), 'utf8');
    assert.match(ombre, /\{ etiquettes \}/);
    assert.match(ombre, /etiquettes: \(\) => lireEtiquettes\(db\)/);
  });
});
