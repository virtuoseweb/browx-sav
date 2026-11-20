// Règle pure du clic d'une action préparée (lib/gestes-ecran.ts clicPermis, H12 b lot F) et réponse montrée sur la fiche, rendue depuis les vrais
// fichiers de modèles (templates/, core/modeles.ts sourceFichiers). Le clic vaut « texte vu » : permis seulement si la porte de la réponse est ouverte
// (position « à confirmer », pas de pause, envois depuis l'application ouverts) et si le service sait faire l'étape (preuves du lot 0).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clicDeFiche, clicPermis, porteEnCours, rendreReponseGeste, reponseDeFiche } from './gestes-ecran.ts';
import type { ReglagesClic } from './gestes-ecran.ts';
import { sourceFichiers } from '../../core/modeles.ts';

const OUVERT: ReglagesClic = { position: 'confirme', arret: false, envoiManuelActif: true };

describe('clicPermis', () => {
  it('changement d’adresse à confirmer : permis seulement position « à confirmer », sans pause, envois depuis l’application ouverts', () => {
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', OUVERT), { permis: true });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, position: 'coupe' }), { permis: false, motif: 'position_coupee' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, arret: true }), { permis: false, motif: 'arret' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, envoiManuelActif: false }), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', null), { permis: false, motif: 'reglages_illisibles' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, position: null }), { permis: false, motif: 'position_illisible' });
  });
  it('position automatique : jamais un clic tant que la mesure n’est pas levée', () => {
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, position: 'auto' }), { permis: false, motif: 'auto_non_mesure' });
  });
  it('annulation et renvoi : preuves du lot 0 manquantes, clic refusé même position ouverte', () => {
    assert.deepEqual(clicPermis('annulation', 'cancelorder', 'confirmer', OUVERT), { permis: false, motif: 'preuve_manquante' });
    assert.deepEqual(clicPermis('renvoi', 'ordercreate', 'confirmer', OUVERT), { permis: false, motif: 'preuve_manquante' });
    assert.deepEqual(clicPermis('adresse', null, 'confirmer', OUVERT), { permis: false, motif: 'preuve_manquante' });
  });
  it('« Futurlog a fait » sur un changement d’adresse en attente : fermé (la réponse T58 ne peut pas être montrée en entier, transporteur inconnu)', () => {
    assert.deepEqual(clicPermis('adresse', 'attente_constat_f7', 'futurlog_fait', OUVERT), { permis: false, motif: 'reponse_non_montree' });
    assert.deepEqual(clicPermis('adresse', 'attente_constat_f7', 'futurlog_fait', { ...OUVERT, position: 'coupe' }), { permis: false, motif: 'position_coupee' });
  });
});

describe('porteEnCours (fiche confirmée ou constat posé, à l’affichage)', () => {
  it('fiche confirmée (la réponse part à l’exécution) : jamais permise porte fermée', () => {
    assert.deepEqual(porteEnCours('adresse', OUVERT, true), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, envoiManuelActif: false }, true), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, arret: true }, true), { permis: false, motif: 'arret' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'coupe' }, true), { permis: false, motif: 'position_coupee' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'auto' }, true), { permis: false, motif: 'auto_non_mesure' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: null }, true), { permis: false, motif: 'position_illisible' });
    assert.deepEqual(porteEnCours('adresse', null, true), { permis: false, motif: 'reglages_illisibles' });
  });
  it('constat posé (traité avant la porte de la réponse) : seules la pause et la position l’arrêtent, comme jobs/actions.ts avancerUnGeste', () => {
    assert.deepEqual(porteEnCours('adresse', OUVERT, false), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, envoiManuelActif: false }, false), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'auto' }, false), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, arret: true }, false), { permis: false, motif: 'arret' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'coupe' }, false), { permis: false, motif: 'position_coupee' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: null }, false), { permis: false, motif: 'position_illisible' });
    assert.deepEqual(porteEnCours('adresse', null, false), { permis: false, motif: 'reglages_illisibles' });
  });
});

describe('clicDeFiche (branchement de la page sur l’état de la fiche)', () => {
  const f = { type: 'adresse' as const, etape: 'ticket_f7' as const, etat: 'a_confirmer', constat: null as string | null, simule: false };
  const COUPES: ReglagesClic = { ...OUVERT, envoiManuelActif: false };
  it('fiche confirmée, envois depuis l’application coupés : la porte fermée est dite, jamais « Je m’en occupe »', () => {
    assert.deepEqual(clicDeFiche({ ...f, etat: 'confirme' }, COUPES), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(clicDeFiche({ ...f, etat: 'confirme' }, OUVERT), { permis: true });
    assert.deepEqual(clicDeFiche({ ...f, etat: 'confirme' }, null), { permis: false, motif: 'reglages_illisibles' });
  });
  it('constat posé pas encore traité : envois coupés sans effet, pause dite', () => {
    const c = { ...f, etat: 'attente_futurlog', etape: 'attente_constat_f7' as const, constat: 'futurlog_fait' };
    assert.deepEqual(clicDeFiche(c, COUPES), { permis: true });
    assert.deepEqual(clicDeFiche(c, { ...OUVERT, arret: true }), { permis: false, motif: 'arret' });
  });
  it('à confirmer et en attente sans constat : règle du clic ; simulée ou close : rien', () => {
    assert.deepEqual(clicDeFiche(f, COUPES), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(clicDeFiche(f, OUVERT), { permis: true });
    assert.deepEqual(clicDeFiche({ ...f, etat: 'attente_futurlog', etape: 'attente_constat_f7' }, OUVERT), { permis: false, motif: 'reponse_non_montree' });
    assert.equal(clicDeFiche({ ...f, simule: true }, OUVERT), null);
    assert.equal(clicDeFiche({ ...f, etat: 'fait' }, OUVERT), null);
  });
});

describe('réponse montrée sur la fiche', () => {
  it('quelle réponse, et quand elle part', () => {
    const g = { type: 'adresse' as const, voie: 'ticket_f7', etat: 'a_confirmer', constat: null, simule: false };
    assert.equal(reponseDeFiche(g), null);
    assert.deepEqual(reponseDeFiche({ ...g, etat: 'attente_futurlog' }), { code: 'T58', quand: 'constat' });
    assert.deepEqual(reponseDeFiche({ ...g, type: 'annulation', voie: 'ticket_f6' }), { code: 'T54', quand: 'clic' });
    assert.equal(reponseDeFiche({ ...g, etat: 'attente_futurlog', simule: true }), null);
  });
  it('rendue depuis le vrai modèle : T54 et T53 avec la commande et le montant ; T58 sans transporteur : dit, jamais inventé', async () => {
    const t54 = await rendreReponseGeste({ code: 'T54', quand: 'clic' }, '#15432', sourceFichiers);
    assert.equal(t54.etat, 'ok');
    assert.ok(t54.etat === 'ok' && t54.texte.includes('#15432'));
    const t53 = await rendreReponseGeste({ code: 'T53', quand: 'remboursement' }, '#15432', sourceFichiers, '44,10 €');
    assert.ok(t53.etat === 'ok' && t53.texte.includes('44,10'));
    assert.deepEqual(await rendreReponseGeste({ code: 'T58', quand: 'constat' }, '#15432', sourceFichiers), { etat: 'transporteur', quand: 'constat' });
    assert.deepEqual(await rendreReponseGeste({ code: 'T54', quand: 'clic' }, '#15432', async () => { throw new Error('lecture'); }), { etat: 'illisible', quand: 'clic' });
  });
});
