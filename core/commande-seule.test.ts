// ETAT-SANS-NUMERO-1225 : la seule commande de l'adresse donne son état, rien d'autre ; au moindre doute, rien. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entreeDeLaCommandeDatee, etatDejaDonne, etatSansNumero, faitCommandeSeule, indiceContraire, numeroDeLaCommandeSeule, numeroDuFait, paragrapheCommandeSeule } from './commande-seule.ts';
import { numerosEcrits, numerosStricts } from './route/numero.ts';
import { ticketDuService } from './ticket-service.ts';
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

// Relecture indépendante du 2026-12-25.
describe('indiceContraire', () => {
  const c = { colisSuivi: [{ numeroSuivi: '6A12345678901', url: null }] };
  const dit = (t: string, creeeLe: string | null = '2026-12-14T09:00:00Z') => indiceContraire(t, ['Cliente@Exemple.test', 'sav@boutique.test'], c, creeeLe);
  it('la commande est ailleurs : autre adresse, autre personne, autre commande, autre jour, autre n°', () => {
    for (const t of ['J’ai commandé avec une autre adresse mail.', 'La commande est à marie@exemple.test', 'C’est la commande de mon mari.', 'Commande passée au nom d’une collègue', 'Commande passée au nom de Julie Petit',
      'C’est pour ma sœur.', 'J’écris pour ma cliente.', 'Le colis de ma nièce n’arrive pas.', 'La commande de ma belle-mère', 'Commandé avec mon adresse pro', 'J’ai utilisé une adresse mail différente.', 'Et mon autre commande ?',
      'J’ai passé deux commandes chez vous.', 'Où est ma commande du 2 octobre ?', 'Commandé le 02/10, toujours rien', 'Ma commande 195456 n’arrive pas', 'Commande n° 1954 : où est-elle ?', 'Non, ce n’est pas cette commande.', 'Pas celle-là !',
      'Mon suivi : XY123456789FR', 'Colis n° 1Z 999 AA1 01 2345 6784', 'I used another email address.', 'It is my husband’s order.', 'Es el pedido de mi hermana.'])
      assert.equal(dit(t), true, t);
  });
  it('rien de contraire : les questions de suivi ordinaires passent', () => {
    for (const t of ['Bonjour, où est mon colis ? cliente@exemple.test', 'Mon numéro : 06 12 34 56 78', 'Tél. +33612345678', 'Tél. +34 612 34 56 78', 'Mi teléfono 612345678', 'Suivi 6A12345678901, aucune nouvelle', 'Commandé le 14/12/2026, toujours rien.',
      'Ma commande du 15 décembre n’est pas arrivée.', 'Savez-vous quand il sera livré ?', 'Merci à vous et bonnes fêtes à vos familles', 'Je n’ai aucune nouvelle de mon colis.', 'C’est ma première commande chez vous, quand arrivera-t-elle ?',
      'J’ai besoin de mes produits pour mon activité, merci de votre compréhension.', 'Je n’ai pas reçu ma commande.', 'Cela complique mon organisation avec mes clientes.', 'Envoyé de mon iPhone', 'Merci. Envoyé depuis mon appareil Galaxy', 'Pas de nouvelles de ma livraison à mon domicile.', 'Commande passée en décembre 2026', 'Where is my order?', '¿Dónde está mi pedido?'])
      assert.equal(dit(t), false, t);
    assert.equal(dit('Ma commande du 14 décembre', null), true, 'date de la commande inconnue');
  });
});

describe('n° écrit par nous', () => {
  const notre = `Bonjour,\n\n${paragrapheCommandeSeule('#19545', 'Votre colis est en route.')}`;
  it('jamais lu comme donné par la cliente, même cité ou coupé en fin de ligne', () => {
    for (const t of [notre, notre.replace('votre commande #19545', 'votre\ncommande #19545'), notre.replace(/^/gm, '> ').replace('votre commande #19545', 'votre\n> commande #19545')])
      assert.deepEqual([numerosEcrits(t), numerosStricts(t)], [[], []], t);
    assert.deepEqual(numerosEcrits(`${notre}\n\nNon, c'est la commande 19777`), ['#19777']);
  });
  it('porté par un code de la rédaction ; déjà donné : pas une seconde fois', () => {
    assert.equal(numeroDuFait(['commande_connue', 'suivi_joint', faitCommandeSeule('#19545')]), '#19545');
    for (const f of [null, [], ['suivi_joint'], ['commande_seule_abc']]) assert.equal(numeroDuFait(f), null);
    assert.equal(etatDejaDonne(`Service : ${notre}`), true);
    assert.equal(etatDejaDonne('Équipe : Bonjour, votre commande est partie.'), false);
    assert.equal(etatDejaDonne(undefined), false);
  });
});

describe('texte et suite', () => {
  it('la commande est nommée, la cliente peut nous reprendre', () => {
    assert.equal(paragrapheCommandeSeule('#19545', 'Votre colis est en route.'),
      'Voici où en est votre commande #19545.\n\nVotre colis est en route.\n\nSi votre message concerne une autre commande, répondez-nous avec son numéro.');
  });
  it('« nous vérifions l\'avancement », retiré à l\'envoi puisque l\'état est joint, ne laisse rien à l\'équipe (867) ; une autre promesse, si', () => {
    const g = 'Bonjour {prenom},\n\nMerci pour votre message. Nous vérifions l\'avancement de votre commande pour répondre à votre question.';
    const joint = (gabarit: string, intention = 'suivi_colis') => annonceUneSuite({ gabarit, faitsCites: ['suivi_joint'], intention });
    assert.equal(joint(g), false);
    assert.equal(joint('Bonjour {prenom},\n\nNous vérifions le suivi de votre colis auprès du transporteur.'), false);
    assert.equal(annonceUneSuite({ gabarit: g, faitsCites: [], intention: 'suivi_colis' }), true);
    assert.equal(joint(g, 'point_relais'), true, 'autre question que le suivi');
    for (const t of ['Nous étudions votre demande de remboursement des frais de livraison.', 'Nous vérifions l\'avancement de votre commande et étudions votre demande de changement d\'adresse.',
      'Nous vérifions la situation de votre colis auprès du transporteur afin de trouver une solution.', 'Nous vérifions l\'avancement de votre commande pour répondre à votre demande de remboursement.'])
      assert.equal(joint(`Bonjour {prenom},\n\n${t}`), true, t);
  });
});

describe('aucun ticket Futurlog (TICKET-SERVICE-1225)', () => {
  it('colis immobile : le ticket part avec un n° écrit, jamais pour la commande trouvée par l\'adresse', () => {
    const immobile = { ...lue(), etatsColis: [60], suiviTransporteur: { etape: 'en_transit', dernierEvenementLe: '2026-12-10', dernierEvenementHeure: null } } as unknown as CommandeLue;
    const e = { ...entree({ commandes: { '#19545': immobile } }), contexte: { ticketsFuturlog: { '#19545': 'aucun' } } } as unknown as Entree;
    const ticket = (numero: string | null) => ticketDuService({ entree: e, numero, intentions: ['suivi_colis'], maintenant: new Date('2026-12-22T10:00:00Z') });
    assert.deepEqual(ticket('#19545'), { motif: 'colis', commande: '#19545' });
    assert.equal(ticket(null), null);
  });
});

// COMMANDE-DATEE-1227 (demande 394) : plusieurs commandes à l'adresse, un ancien n° connu en base, et le jour d'achat écrit dans le message.
describe('entreeDeLaCommandeDatee', () => {
  const trois = [autre({ numero: '#19100', etat: 90, creeeLe: '2026-12-01T09:00:00Z' }), autre({ numero: '#19300', creeeLe: '2026-12-10T09:00:00Z' }), autre({ creeeIlYaJours: 6 })];
  const lire = (texte: string, p: Record<string, unknown> = {}) => entreeDeLaCommandeDatee(entree({ autresCommandes: trois, numerosConnusBase: ['#18000'], commandes: { '#18000': lue({ creeeIlYaJours: 19 }) }, messages: [{ texte, recuLe: RECU }], ...p }));
  it('le jour écrit désigne une seule commande : elle seule est vue, l’ancien n° est oublié', () => {
    for (const t of ['Une commande passée sur votre site le 14 décembre, en livraison express.', 'Où en est ma commande du 14 décembre ?', 'J’ai commandé le 14/12 et rien reçu.', 'Ma commande effectuée le 14 décembre sur votre site.']) {
      const e = lire(t);
      assert.deepEqual([e?.autresCommandes.map((a) => a.numero), e?.numerosConnusBase, Object.keys(e?.commandes ?? { x: 1 })], [['#19545'], [], []], t);
      assert.equal(numeroDeLaCommandeSeule(e!), '#19545', t);
    }
  });
  it('minuit à Paris fait foi, pas l’heure universelle', () => {
    assert.equal(lire('Ma commande du 15 décembre', { autresCommandes: [...trois.slice(0, 2), autre({ creeeIlYaJours: 6, creeeLe: '2026-12-14T23:30:00Z' })] })?.autresCommandes[0]?.numero, '#19545');
  });
  it('une date qui n’est pas celle de l’achat, un doute ou aucune commande ce jour-là : rien', () => {
    for (const t of ['Bonjour, où en est mon colis ?', 'Ma commande livrée le 14 décembre est incomplète.', 'Ma commande a été expédiée le 14 décembre.', 'Ma commande devait arriver le 14 décembre.', 'Je n’ai pas commandé le 14 décembre.',
      'Ma commande du 12 décembre', 'Ma commande du 10 décembre et ma commande du 14 décembre', 'Ma commande de 14 produits']) assert.equal(lire(t), null, t);
    const t = 'Ma commande du 14 décembre';
    for (const p of [{ historiqueLu: false }, { autresCommandes: [...trois, autre({ numero: '#19546' })] }, { autresCommandes: [...trois, autre({ numero: '#19000', creeeLe: null })] },
      { commandes: { '#18000': lue({ creeeIlYaJours: 6 }) } }, { commandes: { '#18000': lue({ creeeIlYaJours: null }) } },
      { autresCommandes: [...trois.slice(0, 2), autre({ etat: 6 })] }, { autresCommandes: [autre({ creeeLe: '2025-12-14T09:00:00Z' })] }]) assert.equal(lire(t, p), null, JSON.stringify(p));
  });
  it('les autres gardes restent : expéditrice non authentifiée, aucune commande retenue', () => {
    const e = lire('Ma commande du 14 décembre', { expediteur: { authentifie: false, replyToDifferent: false } });
    assert.equal(numeroDeLaCommandeSeule(e!), null);
  });
});
