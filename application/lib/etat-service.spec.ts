// État du service et compteurs du menu (lib/etat-service.ts) : valeur illisible, arrêt, disjoncteurs, compteur « ? » ou absent à zéro.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ReglagesLus } from '../../store/tableau.ts';
import { compteurAffiche, marquesEtat } from './etat-service.ts';

const base = (): ReglagesLus => ({
  arret: { valeur: false }, envoiActif: { valeur: false }, plafond: { valeur: 50 }, modeCron: { valeur: 'ombre' },
  flux: [{ flux: 'flux_1', mode: { valeur: 'ombre' }, disjoncteur: { valeur: 'ferme' } }, { flux: 'precision', mode: { valeur: 'ombre' }, disjoncteur: { valeur: 'ferme' } }],
});

describe('état du service', () => {
  it('en marche : trois marques, aucune en famille échec, aucun disjoncteur écrit', () => {
    const m = marquesEtat(base());
    assert.deepEqual(m.map((x) => `${x.nom} : ${x.texte}`), ['Arrêt : non', 'Envoi réel : coupé', 'Mode : ombre']);
    assert.ok(m.every((x) => x.famille !== 'etat-echec'));
  });

  it('arrêt actif : famille échec ; valeur illisible : « illisible » en échec, avec le détail', () => {
    const r = base();
    r.arret = { valeur: true };
    r.envoiActif = { illisible: 'valeur « peut-être »' };
    const [arret, envoi] = marquesEtat(r);
    assert.deepEqual([arret!.texte, arret!.famille], ['oui', 'etat-echec']);
    assert.deepEqual([envoi!.texte, envoi!.famille, envoi!.detail], ['illisible', 'etat-echec', 'valeur « peut-être »']);
  });

  it('disjoncteur ouvert ou illisible : une marque de plus, en famille échec, nommée en clair', () => {
    const r = base();
    r.flux[0]!.disjoncteur = { valeur: 'ouvert' };
    r.flux[1]!.disjoncteur = { illisible: 'deux lignes' };
    const d = marquesEtat(r).slice(3);
    assert.deepEqual(d.map((x) => [x.nom, x.texte, x.famille]), [['Disjoncteur Flux 1', 'ouvert', 'etat-echec'], ['Disjoncteur Précision', 'illisible', 'etat-echec']]);
  });
});

describe('compteurs du menu', () => {
  it('zéro : rien ; lecture en échec ou valeur illisible : « ? » en famille échec, jamais un zéro supposé', () => {
    assert.equal(compteurAffiche({ urgentes: 0, alertes: 0 }, 'urgentes'), null);
    assert.deepEqual(compteurAffiche(null, 'alertes'), { texte: '?', libelle: 'compteur illisible', famille: 'etat-echec' });
    assert.equal(compteurAffiche({ urgentes: Number.NaN, alertes: 0 }, 'urgentes')!.texte, '?');
  });

  it('nombre et phrase accordés, famille échec (urgentes) ou attention (alertes)', () => {
    assert.deepEqual(compteurAffiche({ urgentes: 2, alertes: 0 }, 'urgentes'), { texte: '2', libelle: '2 exceptions urgentes sur 7 jours', famille: 'etat-echec' });
    assert.deepEqual(compteurAffiche({ urgentes: 0, alertes: 1 }, 'alertes'), { texte: '1', libelle: '1 alerte non acquittée', famille: 'etat-attention' });
  });
});
