import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { router } from '../core/route.ts';
import type { SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation } from '../store/db.ts';
import {
  analyserFil, autreCommande, calculerDoublons, commandeLue, construireEntree, deuxJoursOuvresAvant, ecartLignes, estAdresseBrowX,
  etatFuturlog, joursOuvresEntre, numerosCites, texteUnite,
} from './entree.ts';
import type { FilAnalyse, LecturesCommande } from './entree.ts';

// Données fictives seulement : domaines réservés (.test, .example), aucun client réel.
const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';

let n = 0;
function msg(p: Partial<MessageGmail> & { de?: string; date?: string }): MessageGmail {
  const adresse = p.de ?? CLIENTE;
  return {
    id: p.id ?? `m${++n}`,
    labelIds: [],
    date: Date.parse(p.date ?? '2026-11-09T09:00:00Z'),
    entetes: p.entetes ?? {},
    de: { nom: p.de === undefined ? 'Cliente Test' : '', adresse },
    repondreA: p.repondreA ?? null,
    a: [],
    objet: p.objet ?? 'Ma commande',
    texte: p.texte ?? 'Bonjour, où en est ma commande 15400 ? Merci.',
    piecesJointes: p.piecesJointes ?? false,
  };
}
const fil = (...messages: MessageGmail[]): FilGmail => ({ id: 'fil-1', messages });
const retenu = (f: FilGmail): FilAnalyse => {
  const a = analyserFil(f, BOITE);
  assert.equal(a.type, 'retenu');
  return (a as { fil: FilAnalyse }).fil;
};

const FORMULAIRE = [
  'Nom: Prénom Fictif',
  'E-mail: cliente@exemple.test',
  'Numéro de commande: 15400',
  'Quel est le sujet de votre demande ?: Livraison / Suivi de colis',
  'Message: Bonjour, ma commande est-elle partie ?',
].join('\n');

describe('analyserFil : exclusions et écarts', () => {
  it('écarte un fil vide, notre propre adresse, un rebond, une réponse automatique', () => {
    assert.deepEqual(analyserFil({ id: 'x', messages: [] }, BOITE), { type: 'ecarte', raison: 'vide' });
    assert.deepEqual(analyserFil(fil(msg({ de: BOITE })), BOITE), { type: 'ecarte', raison: 'propre_adresse' });
    assert.deepEqual(analyserFil(fil(msg({ de: 'mailer-daemon@googlemail.com', objet: 'Delivery Status Notification (Failure)' })), BOITE), {
      type: 'ecarte', raison: 'rebond',
    });
    assert.deepEqual(analyserFil(fil(msg({ entetes: { 'auto-submitted': 'auto-replied' } })), BOITE), { type: 'ecarte', raison: 'reponse_automatique' });
  });

  it('une réponse automatique après la demande ne forme pas l\'unité', () => {
    const f = retenu(fil(msg({ id: 'd' }), msg({ id: 'auto', entetes: { 'x-autoreply': 'yes' }, date: '2026-11-09T10:00:00Z' })));
    assert.equal(f.dernierMessage, 'd');
    assert.equal(f.messages.length, 1);
  });

  it('transmet les exclusions du routeur : notification, futurlog, liste, [SPAM]', () => {
    assert.equal(retenu(fil(msg({ de: 'no-reply@transporteur.example' }))).exclusion, 'notification');
    assert.equal(retenu(fil(msg({ de: 'support@futurlog.example' }))).exclusion, 'futurlog');
    assert.equal(retenu(fil(msg({ entetes: { 'list-unsubscribe': '<mailto:x@liste.example>' } }))).exclusion, 'liste_diffusion');
    assert.equal(retenu(fil(msg({ objet: '[SPAM] Gagnez' }))).exclusion, 'spam');
    assert.equal(retenu(fil(msg({}))).exclusion, null);
  });

  it('une exclusion décide sans classifieur (aucune action)', () => {
    const s = router(construireEntree(base(retenu(fil(msg({ de: 'no-reply@transporteur.example' }))))));
    assert.equal(s.route, 'aucune_action');
    assert.equal(s.motif, 'exclusion_notification');
    assert.equal(s.diagnostic.sansClassifieur, true);
  });
});

describe('analyserFil : unité classée (R1) et fil HUMAIN', () => {
  it('unité = messages du client après le dernier message de l\'équipe', () => {
    const f = retenu(fil(
      msg({ id: 'c1', texte: 'Premier message ancien sans rapport.' }),
      msg({ id: 'e1', de: BOITE, date: '2026-11-09T10:00:00Z' }),
      msg({ id: 'c2', texte: 'Deuxième message du client.', date: '2026-11-09T11:00:00Z' }),
      msg({ id: 'c3', texte: 'Troisième message du client.', date: '2026-11-09T12:00:00Z' }),
    ));
    assert.deepEqual(f.messages.map((m) => m.texte), ['Deuxième message du client.', 'Troisième message du client.']);
    assert.equal(f.dernierMessage, 'c3');
    assert.equal(f.humain, true);
    assert.equal(f.messagesSortants, 1);
    assert.equal(f.canal, 'reponse_dans_fil');
    assert.equal(texteUnite(f), 'Deuxième message du client.\n\nTroisième message du client.');
  });

  it('équipe qui a répondu après le dernier message du client : HUMAIN, exception fil_humain sans classifieur', () => {
    const f = retenu(fil(msg({ id: 'c1' }), msg({ id: 'e1', de: BOITE, date: '2026-11-09T10:00:00Z' })));
    assert.equal(f.humain, true);
    assert.equal(f.dernierMessage, 'c1');
    assert.equal(f.messagesSortants, 0);
    const s = router(construireEntree(base(f)));
    assert.equal(s.motif, 'fil_humain');
    assert.equal(s.diagnostic.sansClassifieur, true);
  });

  it('fil sans message de l\'équipe : NOUVEAU', () => {
    const f = retenu(fil(msg({})));
    assert.equal(f.humain, false);
    assert.equal(construireEntree(base(f)).fil.etat, 'NOUVEAU');
    assert.equal(f.canal, 'email');
  });

  it('adresse Brow.X : boîte SAV et son domaine, jamais un domaine de webmail', () => {
    assert.equal(estAdresseBrowX('SAV@browx.example', BOITE), true);
    assert.equal(estAdresseBrowX('commercial@browx.example', BOITE), true);
    assert.equal(estAdresseBrowX(CLIENTE, BOITE), false);
    assert.equal(estAdresseBrowX('quelquun@gmail.com', 'sav.browx@gmail.com'), false);
    assert.equal(retenu(fil(msg({}), msg({ de: 'commercial@browx.example', date: '2026-11-09T10:00:00Z' }))).humain, true);
  });

  it('pièces jointes et Reply-To d\'un e-mail libre', () => {
    const f = retenu(fil(msg({ piecesJointes: true, repondreA: { nom: '', adresse: 'autre@exemple.test' } })));
    assert.equal(f.piecesJointes, 1);
    assert.equal(f.expediteur.replyToDifferent, true);
    assert.equal(f.expediteur.nomAffichage, 'Cliente Test');
    assert.equal(f.demandeur, CLIENTE);
  });
});

describe('analyserFil : formulaire Shopify', () => {
  const form = (texte: string): MessageGmail =>
    msg({ de: 'mailer@shopify.com', objet: 'Nouveau message de client le 09/11/2026', texte, repondreA: { nom: '', adresse: CLIENTE } });

  it('canal formulaire, objet vide, n° du champ remis dans le texte, identité par le Reply-To', () => {
    const f = retenu(fil(form(FORMULAIRE)));
    assert.equal(f.canal, 'formulaire');
    assert.equal(f.objet, '');
    assert.equal(f.categorie, 'Livraison / Suivi de colis');
    assert.equal(f.messages[0]!.texte, 'Commande : 15400\nBonjour, ma commande est-elle partie ?');
    assert.equal(f.demandeur, CLIENTE);
    assert.equal(f.expediteur.replyToDifferent, false);
    assert.equal(f.expediteur.nomAffichage, null);
    assert.equal(f.exclusion, null);
    assert.deepEqual(numerosCites(f, null, null), ['#15400']);
    assert.equal(texteUnite(f).includes('Prénom Fictif'), false);
  });

  it('formulaire illisible : jamais le corps brut, texte vide, exception', () => {
    const f = retenu(fil(form('Nom: Prénom Fictif\nTéléphone: 0600000000')));
    assert.equal(f.formulaireIllisible, true);
    assert.equal(texteUnite(f), '');
    assert.equal(router(construireEntree(base(f))).route, 'exception');
  });
});

describe('numerosCites', () => {
  const A = (numero: string | null): SortieClassifieur => ({ ...suivi, numero });
  it('extracteur strict, plus les n° de A et B, bornés à trois', () => {
    const f = retenu(fil(msg({ texte: 'Commande 15400, et aussi la commande 15401 et la #15402 et la #15403' })));
    assert.equal(numerosCites(f, null, null).length, 3);
    const g = retenu(fil(msg({ texte: 'Bonjour, mon colis ?' })));
    assert.deepEqual(numerosCites(g, A('#15999'), A('15999')), ['#15999']);
    assert.deepEqual(numerosCites(g, A('123'), null), []);
  });
});

describe('calendrier', () => {
  it('jours ouvrés : week-end et 11 novembre exclus', () => {
    const mardi10 = Date.UTC(2026, 10, 10) / 86_400_000;
    assert.equal(joursOuvresEntre(mardi10, new Date('2026-11-12T10:00:00Z')), 1); // mercredi 11 férié, jeudi 12
    assert.equal(joursOuvresEntre(mardi10, new Date('2026-11-16T10:00:00Z')), 3); // jeudi, vendredi, lundi
    assert.equal(joursOuvresEntre(mardi10, new Date('2026-11-10T22:30:00Z')), 0); // 23 h 30 à Paris : même jour
  });

  it('premier passage : deux jours ouvrés en arrière', () => {
    // Lundi 16 novembre 11 h : vendredi 13 puis jeudi 12 (le mercredi 11 est férié).
    assert.equal(deuxJoursOuvresAvant(new Date('2026-11-16T10:00:00Z')).toISOString(), '2026-11-12T10:00:00.000Z');
  });
});

// --- Commandes ---

const shopify = (p: Partial<CommandeShopify> = {}): CommandeShopify => ({
  numero: '#15400', email: CLIENTE, creeeLe: '2026-11-02T10:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED',
  remboursement: false, articleRembourse: false, statutsRetours: [], codePostal: '75001', raisonSociale: null, prenom: 'Prénom',
  lignes: ['Produit fictif'], ...p,
});
const expedition = (p: Partial<ExpeditionFuturlog> = {}, colis: Partial<ExpeditionFuturlog['colis'][number]> = {}): ExpeditionFuturlog => ({
  numero: '#15400', etat: 'Expédiée', codeEtat: 40, lignesCommande: [{ codeProduit: 'P1', quantite: 2 }],
  colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'SUIVI1', urlSuivi: null, dateExpedition: '2026-11-03', etat: 'Expédié', codeEtat: 40, lignes: [{ codeProduit: 'P1', quantite: 2 }], ...colis }],
  ...p,
});
const MAINTENANT = new Date('2026-11-10T10:00:00Z'); // mardi 11 h à Paris

const lectures = (p: Partial<LecturesCommande> = {}): LecturesCommande => ({
  numero: '#15400', shopify: shopify(), expeditions: [expedition()], observation: null, demandeur: CLIENTE, autresLues: true,
  casEnregistre: false, maintenant: MAINTENANT, ...p,
});

describe('commandeLue : valeurs prudentes', () => {
  it('champs non lus en ombre : valeur qui mène à une exception', () => {
    const c = commandeLue(lectures());
    assert.equal(c.commandeIncomplete, true);
    assert.equal(c.articleRecuEgalLigneCommandee, true);
    assert.equal(c.preuveTransporteur, null);
    assert.equal(c.livreeIlYaJours, null);
    assert.equal(c.etatRelu, true);
    assert.equal(c.emailIdentique, true);
    assert.equal(c.ecartParcelOrderLines, false);
    assert.equal(c.carrierCode, 'CPR_STD');
    assert.equal(c.creeeIlYaJours, 8);
    assert.equal(c.expedieeIlYaJours, 7);
  });

  it('état non relu : aucune expédition, plusieurs entrées, code illisible ou historique du demandeur incomplet', () => {
    assert.equal(commandeLue(lectures({ expeditions: undefined })).etatRelu, false);
    assert.equal(commandeLue(lectures({ expeditions: [expedition(), expedition()] })).etatRelu, false);
    assert.equal(commandeLue(lectures({ expeditions: [expedition({}, { codeEtat: null })] })).etatRelu, false);
    assert.equal(commandeLue(lectures({ autresLues: false })).etatRelu, false);
    assert.equal(commandeLue(lectures({ expeditions: undefined })).etat, 0);
  });

  it('fulfillment hors FULFILLED et UNFULFILLED : PARTIALLY_FULFILLED ; un retour annulé compte', () => {
    assert.equal(commandeLue(lectures({ shopify: shopify({ statutExpedition: 'ON_HOLD' }) })).fulfillment, 'PARTIALLY_FULFILLED');
    assert.equal(commandeLue(lectures({ shopify: shopify({ statutExpedition: 'UNFULFILLED' }) })).fulfillment, 'UNFULFILLED');
    assert.equal(commandeLue(lectures({ shopify: shopify({ statutsRetours: ['CANCELED'] }) })).retourExistant, true);
    assert.equal(commandeLue(lectures({ shopify: shopify({ email: 'autre@exemple.test' }) })).emailIdentique, false);
    assert.equal(commandeLue(lectures({ demandeur: '', shopify: shopify({ email: null }) })).emailIdentique, false);
  });

  it('état 40 : immobilité depuis la ShippingDate ; 55 à la première vue : historique insuffisant', () => {
    assert.equal(commandeLue(lectures()).immobileJO, 5); // 4, 5, 6, 9, 10 novembre
    const e55 = expedition({ codeEtat: 55 }, { codeEtat: 55 });
    const vue = { commande: '#15400', etat: 55, colise: true };
    const premiere = { ancienne: null, nouvelle: fusionnerObservation(null, vue, MAINTENANT) };
    assert.equal(commandeLue(lectures({ expeditions: [e55], observation: premiere })).immobileJO, null);
    const ancienne = fusionnerObservation(null, vue, new Date('2026-11-04T09:00:00Z'));
    const suivante = { ancienne, nouvelle: fusionnerObservation(ancienne, vue, MAINTENANT) };
    assert.equal(commandeLue(lectures({ expeditions: [e55], observation: suivante })).immobileJO, 4);
  });

  it('colisage : âge minimal depuis la première vue colisée, âge maximal au seul passage du changement', () => {
    const e30 = expedition({ codeEtat: 30 }, { codeEtat: 30, dateExpedition: null });
    const colisee = { commande: '#15400', etat: 30, colise: true };
    const premiere = { ancienne: null, nouvelle: fusionnerObservation(null, colisee, MAINTENANT) };
    const c1 = commandeLue(lectures({ expeditions: [e30], observation: premiere, shopify: shopify({ statutExpedition: 'UNFULFILLED' }) }));
    assert.equal(c1.colise, true);
    assert.equal(c1.ageColisageMinJO, 0);
    assert.equal(c1.ageColisageMaxJO, null);
    const veille = fusionnerObservation(null, { commande: '#15400', etat: 25, colise: false }, new Date('2026-11-09T15:00:00Z'));
    const changement = { ancienne: veille, nouvelle: fusionnerObservation(veille, colisee, MAINTENANT) };
    assert.equal(commandeLue(lectures({ expeditions: [e30], observation: changement })).ageColisageMaxJO, 1);
  });

  it('écart ParcelLines et OrderLines', () => {
    assert.equal(ecartLignes(expedition()), false);
    assert.equal(ecartLignes(expedition({}, { lignes: [{ codeProduit: 'P1', quantite: 1 }] })), true);
    assert.equal(ecartLignes(expedition({}, { lignes: null })), null);
    assert.equal(ecartLignes(expedition({ lignesCommande: [{ codeProduit: null, quantite: 2 }] })), null);
    assert.equal(ecartLignes(expedition({ colis: [] })), null);
  });

  it('état Futurlog : minimum des colis, annulée prioritaire', () => {
    const deux = expedition({ codeEtat: 40 }, {});
    deux.colis.push({ ...deux.colis[0]!, codeEtat: 90 });
    assert.deepEqual(etatFuturlog([deux]), { etat: 40, etatsColis: [40, 90], colise: true });
    assert.equal(etatFuturlog([expedition({ codeEtat: 6 })])!.etat, 6);
    assert.equal(etatFuturlog([expedition({ codeEtat: 25, colis: [] })])!.colise, false);
  });

  it('autre commande inconnue de Futurlog : état 1 (plausible et lu pour l\'urgence)', () => {
    assert.equal(autreCommande(shopify({ numero: '#15300' }), undefined, MAINTENANT).etat, 1);
    assert.equal(autreCommande(shopify({ numero: '#15300', annuleeLe: '2026-11-03T00:00:00Z' }), undefined, MAINTENANT).etat, 6);
    assert.equal(autreCommande(shopify(), [expedition()], MAINTENANT).etat, 40);
  });
});

describe('calculerDoublons', () => {
  it('même demandeur et même intention : un seul élu, le plus récent', () => {
    const d = calculerDoublons([
      { filId: 'a', demandeur: CLIENTE, intention: 'suivi_colis', recuLe: 1 },
      { filId: 'b', demandeur: CLIENTE, intention: 'suivi_colis', recuLe: 2 },
      { filId: 'c', demandeur: CLIENTE, intention: 'retractation', recuLe: 3 },
      { filId: 'd', demandeur: '', intention: 'suivi_colis', recuLe: 4 },
      { filId: 'e', demandeur: CLIENTE, intention: null, recuLe: 5 },
    ]);
    assert.deepEqual(d.get('a'), { autresFils: 1, elu: false });
    assert.deepEqual(d.get('b'), { autresFils: 1, elu: true });
    assert.deepEqual(d.get('c'), { autresFils: 0, elu: true });
    assert.deepEqual(d.get('d'), { autresFils: 0, elu: true });
    assert.deepEqual(d.get('e'), { autresFils: 0, elu: true });
  });
});

// --- Entree complète, jouée par le routeur ---

const suivi: SortieClassifieur = {
  intention: 'suivi_colis', sousType: null, numero: '15400', langue: 'fr', mixed: false, precisionRequise: null,
  instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est ma commande 15400'], raisonSociale: null,
};

function base(f: FilAnalyse) {
  return {
    fil: f, maintenant: MAINTENANT, passage: '11h' as const, rang: 1, A: null, B: null, commandes: {}, autresCommandes: [],
    doublons: { autresFils: 0, elu: true },
  };
}

describe('construireEntree : Entree prudente', () => {
  it('valeurs par défaut de l\'ombre', () => {
    const e = construireEntree(base(retenu(fil(msg({})))));
    assert.equal(e.expediteur.authentifie, false);
    assert.equal(e.expediteur.adresseBrowX, false);
    assert.equal(e.corroboration, false);
    assert.deepEqual(e.numerosConnusBase, []);
    assert.deepEqual(e.historiqueEnvois, []);
    assert.equal(e.texteMasque, '');
    assert.equal(e.contexte.mode, 'a');
    assert.equal(e.contexte.ticketF1, null);
    assert.equal(e.contexte.plafondParPassage, null);
    assert.equal(e.fil.modeleDejaEnvoye, null);
    assert.equal(e.fil.envoiAmbigu, null);
  });

  it('suivi clair, commande expédiée depuis 5 jours ouvrés : sans preuve d\'identité, exception et non réclamation', () => {
    const f = retenu(fil(msg({})));
    const commandes = { '#15400': commandeLue(lectures()) };
    const s = router(construireEntree({ ...base(f), A: suivi, B: suivi, commandes }));
    assert.equal(s.route, 'exception');
    assert.equal(s.motif, 'identite_non_confirmee');
    assert.deepEqual(s.actions, []);
  });

  it('même cas, historique du demandeur non lu : état non relu', () => {
    const f = retenu(fil(msg({})));
    const commandes = { '#15400': commandeLue(lectures({ autresLues: false })) };
    assert.equal(router(construireEntree({ ...base(f), A: suivi, B: suivi, commandes })).motif, 'etat_non_relu');
  });

  it('A et B absents : exception classification_absente', () => {
    const f = retenu(fil(msg({})));
    assert.equal(router(construireEntree(base(f))).motif, 'classification_absente');
  });
});
