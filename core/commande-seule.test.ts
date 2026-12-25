// ETAT-SANS-NUMERO-1225 : la seule commande de l'adresse donne son état, rien d'autre ; au moindre doute, rien. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { etatSansNumero, numeroDeLaCommandeSeule, paragrapheCommandeSeule } from './commande-seule.ts';
import { annonceUneSuite } from './redaction.ts';
import type { CommandeLue, Entree } from './route/types.ts';

const RECU = '2026-12-20T09:00:00Z';
const autre = (p: object = {}) => ({ numero: '#19545', etat: 60, creeeLe: '2026-12-14T09:00:00Z', ...p });
const entree = (p: Record<string, unknown> = {}): Entree => ({
  expediteur: { authentifie: true, replyToDifferent: false }, historiqueLu: true, commandes: {}, autresCommandes: [autre()], numerosConnusBase: [], messages: [{ texte: 'Bonjour, où en est mon colis ?', recuLe: RECU }], ...p,
}) as unknown as Entree;
const lue = (p: Partial<CommandeLue> = {}): CommandeLue => ({
  numero: '#19545', etat: 60, etatsColis: [60], emailIdentique: true, etatRelu: true, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, creeeIlYaJours: 6, ...p,
}) as CommandeLue;

describe('numeroDeLaCommandeSeule', () => {
  it('une seule commande avant son message, une annulée ou une plus récente mises à part', () => {
    assert.equal(numeroDeLaCommandeSeule(entree()), '#19545');
    assert.equal(numeroDeLaCommandeSeule(entree({ autresCommandes: [autre(), autre({ numero: '#19000', etat: 6 }), autre({ numero: '#19900', creeeLe: '2026-12-22T09:00:00Z' })] })), '#19545');
    assert.equal(numeroDeLaCommandeSeule(entree({ numerosConnusBase: ['#19545'] })), '#19545');
  });
  it('au moindre doute : rien', () => {
    for (const p of [
      { expediteur: { authentifie: false, replyToDifferent: false } }, { expediteur: { authentifie: true, replyToDifferent: true } }, { historiqueLu: false }, { autresCommandes: [] },
      { autresCommandes: [autre(), autre({ numero: '#19546' })] }, { autresCommandes: [autre(), autre({ numero: '#19546', creeeLe: null })] }, { autresCommandes: [autre({ numero: null })] },
      { commandes: { '#18000': lue() } }, { numerosConnusBase: ['#18000'] }, { messages: [{ texte: 'Bonjour', recuLe: 'illisible' }] },
    ]) assert.equal(numeroDeLaCommandeSeule(entree(p)), null, JSON.stringify(p));
  });
});

describe('etatSansNumero', () => {
  it('question de suivi ou de point relais, commande récente', () => {
    for (const x of ['suivi_colis', 'point_relais']) assert.equal(etatSansNumero(entree(), lue(), [x]), true, x);
    assert.equal(etatSansNumero(entree(), lue(), ['facture', 'suivi_colis']), true, 'seconde demande');
  });
  it('autre demande, autre adresse, commande traitée, ancienne ou renvoyée : rien', () => {
    for (const x of ['erreur_preparation', 'modification', 'retractation', 'livre_non_recu', 'autre_sav', null]) assert.equal(etatSansNumero(entree(), lue(), [x]), false, String(x));
    for (const p of [{ emailIdentique: false }, { annulee: true }, { remboursement: true }, { retourExistant: true }, { articleRembourse: true }, { renvoi: true }, { etatRelu: false }, { creeeIlYaJours: 90 }, { creeeIlYaJours: null }] as Partial<CommandeLue>[])
      assert.equal(etatSansNumero(entree(), lue(p), ['suivi_colis']), false, JSON.stringify(p));
  });
  it('livrée depuis plus d\'une semaine quand elle écrit, ou date inconnue : elle parle sans doute d\'une autre commande', () => {
    const livree = (livreeConnueLe: string | null) => etatSansNumero(entree(), lue({ etat: 90, etatsColis: [90], livreeConnueLe }), ['suivi_colis']);
    assert.equal(livree('2026-12-18T09:00:00Z'), true);
    assert.equal(livree('2026-12-22T09:00:00Z'), true, 'livrée après son message');
    assert.equal(livree('2026-12-05T09:00:00Z'), false);
    assert.equal(livree(null), false);
    assert.equal(etatSansNumero(entree({ messages: [{ texte: 'Je n’ai rien reçu.', recuLe: RECU }] }), lue({ etat: 90, etatsColis: [90], livreeConnueLe: '2026-12-22T09:00:00Z' }), ['livre_non_recu']), true);
  });
});

describe('texte et suite', () => {
  it('la commande est nommée, la cliente peut nous reprendre', () => {
    assert.equal(paragrapheCommandeSeule('#19545', 'Votre colis est en route.'),
      'Voici où en est votre commande #19545.\n\nVotre colis est en route.\n\nSi votre message concerne une autre commande, répondez-nous avec son numéro.');
  });
  it('« nous vérifions l\'avancement », retiré à l\'envoi puisque l\'état est joint, ne laisse rien à l\'équipe (867) ; une autre promesse, si', () => {
    const g = 'Bonjour {prenom},\n\nMerci pour votre message. Nous vérifions l\'avancement de votre commande pour répondre à votre question.';
    assert.equal(annonceUneSuite({ gabarit: g, faitsCites: ['suivi_joint'] }), false);
    assert.equal(annonceUneSuite({ gabarit: g, faitsCites: [] }), true);
    assert.equal(annonceUneSuite({ gabarit: `${g} Nous étudions votre demande de remboursement des frais de livraison.`, faitsCites: ['suivi_joint'] }), true);
  });
});
