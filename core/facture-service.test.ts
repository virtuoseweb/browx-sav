import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { correctionComplete, documentPourLAdresse, documentsAEnvoyer, documentsDesFaits, faitsDesDocuments, lireDemandeDeFacture, paragrapheFacture, sansNumeroFiscal } from './facture-service.ts';
import { numerosEcrits } from './route/numero.ts';
import type { CommandeDocument } from './facture.ts';
import type { Entree } from './route/types.ts';

const F = ['facture', 'facture'];
const lu = (t: string) => lireDemandeDeFacture(t, F, numerosEcrits(t));
describe('FACTURE-SERVICE-0101 : la demande', () => {
  it('facture simple, corrigée ou justificatif de remboursement, en plusieurs langues', () => {
    for (const t of ['Bonjour, pouvez-vous m\'envoyer la facture de ma commande 19123 ? Merci', 'Hello, I have not received an invoice for order 19123. Could you send it?', 'Necesito la factura del pedido 19123, gracias', 'Ich bräuchte bitte eine Rechnung']) assert.equal(lu(t), 'facture', t);
    for (const t of ['Pouvez-vous refaire la facture au nom de ma société Exemple Beauté, 3 rue des Lilas, 31000 Toulouse', 'Necesito la factura con el NIF B12345678', 'No he recibido la factura, los datos: Ana Prueba 12345678Z 28001']) assert.equal(lu(t), 'corrigee', t);
    assert.equal(lu('Quiero la factura por favor, necesito: Ana Prueba, Calle Mayor 3, 28001 Madrid'), 'corrigee', 'code postal seul');
    assert.equal(lireDemandeDeFacture('Je voudrais la facture de la commande 28001', F, ['#28001']), 'facture');
    assert.equal(lu('Je voudrais un justificatif de remboursement pour ma comptabilité'), 'avoir');
  });
  it('au moindre doute, la demande suit la rédaction ordinaire', () => {
    for (const t of ['La facture pour la douane s\'il vous plaît', 'Envoyez-moi toutes mes factures', 'Ma facture sans TVA, je suis exonérée', 'La facture, et où est mon colis ?', 'Je voudrais une facture et un remboursement',
      'Avant de commander, aurai-je une facture ?', 'La facture au nom de [votre société]', 'Refaire la facture et annuler la commande', 'Bonjour, merci', 'Ci-joint la facture de ma commande, il est noté deux flacons, merci de vérifier', 'J\'ai reçu la facture']) assert.equal(lu(t), null, t);
    assert.equal(lireDemandeDeFacture('Ma facture svp', ['facture', 'modification']), null, 'une lecture dit autre chose');
  });
});

const lecture = { intention: 'facture', intentionSeconde: null, signaux: [], instructionDetectee: false };
const entree = (over: Record<string, unknown> = {}): Entree => ({
  expediteur: { authentifie: true, replyToDifferent: false }, fil: { messagesSortants: 0 }, messages: [{ texte: 'x' }], A: lecture, B: lecture, commandes: { '#19123': { emailIdentique: true, remboursement: false }, '#19124': { emailIdentique: false, remboursement: false } }, ...over,
} as unknown as Entree);
describe('la commande', () => {
  const de = (over: Partial<Parameters<typeof documentsAEnvoyer>[0]> = {}) => documentsAEnvoyer({ entree: entree(), texte: 'La facture de ma commande svp', intentions: F, ecrites: ['#19123'], retenue: null, seule: null, suite: false, ...over });
  it('écrite et à son adresse, ou la seule de son adresse', () => {
    assert.deepEqual(de(), { famille: 'facture', commandes: ['#19123'] });
    assert.deepEqual(de({ ecrites: [], seule: '#19125' }), { famille: 'facture', commandes: ['#19125'] });
  });
  it('aucune commande, une autre adresse, une seule inconnue parmi plusieurs, expéditrice non sûre, seconde demande : rien', () => {
    assert.deepEqual(de({ ecrites: [] }), { non: 'sans_commande' });
    assert.deepEqual(de({ ecrites: ['#19124'] }), { non: 'autre_adresse' });
    assert.deepEqual(de({ ecrites: ['#19123', '#19124'] }), { non: 'autre_adresse' });
    assert.deepEqual(de({ entree: entree({ expediteur: { authentifie: false, replyToDifferent: false } }) }), { non: 'expediteur' });
    assert.deepEqual(de({ entree: entree({ expediteur: { authentifie: true, replyToDifferent: true } }) }), { non: 'expediteur' });
    assert.deepEqual(de({ entree: entree({ A: { ...lecture, intentionSeconde: 'suivi_colis' } }) }), { non: 'lecture' });
    assert.deepEqual(de({ texte: 'Un justificatif de remboursement svp' }), { non: 'jamais_remboursee' });
  });
  it('après un premier échange ou en plusieurs messages, une correction se perdrait : l\'équipe ; la note de crédit part', () => {
    const non = { non: 'plusieurs_messages' };
    assert.deepEqual(de({ suite: true }), non);
    assert.deepEqual(de({ entree: entree({ fil: { messagesSortants: 1 } }) }), non);
    assert.deepEqual(de({ entree: entree({ messages: [{ texte: 'a' }, { texte: 'b' }] }) }), non);
    assert.deepEqual(de({ suite: true, texte: 'Un justificatif de remboursement svp', entree: entree({ commandes: { '#19123': { emailIdentique: true, remboursement: true } } }) }), { famille: 'avoir', commandes: ['#19123'] });
  });
  it('les faits gardés rendent la même chose, sans aucune donnée', () => {
    const d = { famille: 'corrigee' as const, commandes: ['#19123'] };
    assert.deepEqual(documentsDesFaits(faitsDesDocuments(d)), d);
    assert.ok(faitsDesDocuments({ famille: 'facture', commandes: ['#1', '#2', '#3', '#4', '#5'].map((x) => `#1912${x[1]}`) }).length <= 6);
    assert.equal(documentsDesFaits(['commande_identifiee']), null);
  });
});

describe('sansNumeroFiscal', () => {
  it('retire un n° fiscal, garde un n° de commande', () => {
    for (const t of ['12345678Z', 'B12345678', 'FR12 345 678 901', '123 456 789 00012']) assert.equal(sansNumeroFiscal(`NIF ${t} gracias`).replace(/ +/g, ' '), 'NIF gracias', t);
    assert.equal(sansNumeroFiscal('pedido 19123, 28001'), 'pedido 19123, 28001');
  });
});

describe('à l\'envoi', () => {
  const c = (over: Partial<CommandeDocument> = {}) => ({ client: { nom: null, email: 'Ana@Exemple.test', telephone: null }, total: 1000, remboursements: [], ...over }) as unknown as CommandeDocument;
  it('le document ne part qu\'à l\'adresse de sa commande ; une note de crédit demande un remboursement', () => {
    assert.equal(documentPourLAdresse(c(), 'ana@exemple.test', 'facture'), true);
    assert.equal(documentPourLAdresse(c(), 'autre@exemple.test', 'facture'), false);
    assert.equal(documentPourLAdresse(c({ client: { nom: null, email: null, telephone: null } }), '', 'facture'), false);
    assert.equal(documentPourLAdresse(null, 'ana@exemple.test', 'facture'), false);
    assert.equal(documentPourLAdresse(c(), 'ana@exemple.test', 'avoir'), false);
  });
  it('une correction à moitié relevée revient à l\'équipe', () => {
    assert.equal(correctionComplete('Mettez Exemple SAS, 31000 Toulouse', { societe: 'Exemple SAS', adresse: '31000 Toulouse' }, []), true);
    assert.equal(correctionComplete('Mettez Exemple SAS, 31000 Toulouse', { societe: 'Exemple SAS' }, []), false, 'adresse perdue');
    assert.equal(correctionComplete('Mon NIF est B12345678', { nom: 'Ana' }, []), false, 'n° fiscal perdu');
    assert.equal(correctionComplete('Corrigez ma facture 19123', { nom: null }, ['#19123']), false);
    assert.equal(correctionComplete('Commande 19123, au nom de Exemple SAS', { societe: 'Exemple SAS' }, ['#19123']), true);
  });
  it('un nom demandé mais non relevé revient à l\'équipe', () => {
    assert.equal(correctionComplete('Au nom de ma société, TVA FR12345678901', { tva: 'FR12345678901' }, []), false);
  });
  it('textes : le n°, aucun délai, aucune promesse', () => {
    assert.match(paragrapheFacture({ famille: 'facture', commandes: ['#19123', '#19125'] }), /les factures de vos commandes n° 19123 et 19125/);
    assert.match(paragrapheFacture({ famille: 'corrigee', commandes: ['#19123'] }), /refaite avec les informations/);
  });
});
