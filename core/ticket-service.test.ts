// TICKET-SERVICE-1225, COLIS-FERME-1225, ATTENTE-REPETEE-1225, DEJA-DIT-1225, GESTES-REELS-1225 : noms, numéros et textes inventés.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { annulationReserveeAUnePersonne, gesteAConfirmerDeDecision } from './preparation.ts';
import { EN_TETE_AILLEURS, GABARIT_PIECES_RECUES, attenteRepetee, piecesDemandees, controlerRedaction, faitsDisponibles, relaisAChoisir, sansDejaDit, suiteDuService } from './redaction.ts';
import type { FaitRedaction } from './redaction.ts';
import { IMMOBILE_N_JO, NON_ENLEVE_N_JO } from './route.ts';
import type { CommandeLue, Entree, FaitsReprise, Sortie } from './route/types.ts';
import { SEUILS_COLIS, captureRelaisDemandee, renvoiParRelaisPropose, texteTicketService, ticketDuService } from './ticket-service.ts';
import { reprise } from './banc-redaction.ts';
import { commandeReprise, NUMERO as N } from './banc-reprise.ts';

const base = reprise();
const faits = (): FaitsReprise => ({ ...base.sortie.diagnostic.reprise!, intention: 'modification', numeroRetenu: N, identiteConfirmee: true, numeroFaible: false });
const entreeAvec = (c: Partial<CommandeLue>): Entree => ({ ...base.entree, commandes: { [N]: commandeReprise(c) } });
const DEMANDE = 'Cliente : Je n\'ai pas pu choisir mon point relais.\n\nService : Pourriez-vous nous envoyer une capture d\'écran du point choisi sur le site de Mondial Relay ? Nous ne disposons pas de service téléphonique : nous suivons votre demande ici, par e-mail.';
const T = new Date('2026-11-13T10:00:00Z'); // vendredi
const e = (c: Partial<CommandeLue>, p: Partial<Entree> = {}): Entree => {
  const x = entreeAvec({ etat: 30, etatsColis: [], colise: false, expedieeIlYaJours: null, fulfillment: 'UNFULFILLED', carrierCode: 'MRE_24R', etatRelu: true, emailIdentique: true, ...c });
  return { ...x, expediteur: { ...x.expediteur, authentifie: true, replyToDifferent: false }, ...p };
};
const lue = (codes: Record<string, unknown> = {}, format = 'png') => ({ rang: 1, format, codes: { type_piece: 'capture_ecran', instruction_detectee: false, ...codes } });
const pieces = (lues: unknown[], nonLue: string | null = null) => ({ lues, nonLue }) as unknown as Entree['pieces'];
const relais = (c: Partial<CommandeLue> = {}, o: { echanges?: string; pieces?: Entree['pieces']; entree?: Partial<Entree> } = {}) =>
  ticketDuService({ entree: { ...e(c, o.entree), ...(('pieces' in o) ? { pieces: o.pieces } : { pieces: pieces([lue()]) }) } as Entree, numero: N, intentions: ['sans_demande'], echanges: o.echanges ?? DEMANDE, maintenant: T });

describe('ticket du service : point relais', () => {
  it('capture demandée puis reçue, colis pas fermé : ticket', () => {
    assert.equal(captureRelaisDemandee(DEMANDE), true);
    assert.deepEqual(relais(), { motif: 'relais', commande: N });
  });
  it('colis fermé, parti, autre transporteur, sans pièce, capture non demandée, identité douteuse, ticket existant : rien', () => {
    for (const c of [{ colise: true }, { etat: 40 }, { expedieeIlYaJours: 1 }, { carrierCode: 'DPD_CLA' }, { annulee: true }, { remboursement: true }, { emailIdentique: false }, { renvoi: true }] as Partial<CommandeLue>[]) assert.equal(relais(c), null, JSON.stringify(c));
    for (const p of [undefined, pieces([]), pieces([], 'format'), pieces([lue()], 'taille'), pieces([lue(), lue()]), pieces([lue({ type_piece: 'photo_produit' })]), pieces([lue({}, 'webp')]), pieces([lue({ instruction_detectee: true })])])
      assert.equal(relais({}, { pieces: p }), null, JSON.stringify(p));
    assert.equal(relais({}, { echanges: 'Équipe : Pourriez-vous nous envoyer une photo du produit ?' }), null);
    assert.equal(relais({}, { echanges: `${DEMANDE}\n\nÉquipe : C'est noté, merci.` }), null, 'notre dernier message ne la demande plus');
    const x = e({});
    for (const t of ['ouvert', 'recent', 'inconnu'] as const) assert.equal(relais({}, { entree: { contexte: { ...x.contexte, ticketsFuturlog: { [N]: t } } } }), null, t);
  });
  it('RELAIS-AVANT-COLISAGE-1225 : transporteur encore inconnu de Futurlog : le mode de livraison Shopify suffit, son absence non', () => {
    assert.deepEqual(relais({ carrierCode: null, livraisonRelais: true }), { motif: 'relais', commande: N });
    assert.equal(relais({ carrierCode: null }), null);
    assert.equal(relais({ carrierCode: 'DPD_CLA', livraisonRelais: true }), null);
    assert.equal(relaisAChoisir('Je voudrais changer de point relais', ['modification'], ['commande_en_preparation'], { carrierCode: null, livraisonRelais: true }), true);
  });
  it('texte fixe, avec le n° seul', () => {
    const t = texteTicketService({ motif: 'relais', commande: N });
    assert.equal(t.sujet, `${N.slice(1)} - Changement de point relais`);
    assert.match(t.texte, /capture jointe/);
  });
});

describe('PREUVES-FUTURLOG-1225 : ticket avec les preuves de la cliente', () => {
  const photo = (codes = {}, format = 'jpeg') => lue({ type_piece: 'photo_produit', produit_visible: true, ...codes }, format);
  const preuve = (o: { texte?: string; c?: Partial<CommandeLue>; p?: ReturnType<typeof photo>[]; i?: string[]; etat?: string } = {}) => {
    const x = e({ etat: 90, etatsColis: [90], livreeIlYaJours: 1, expedieeIlYaJours: 4, fulfillment: 'FULFILLED', ...o.c });
    return ticketDuService({ entree: { ...x, messages: [{ texte: o.texte ?? 'Bonjour, il manque un article dans mon colis, photo jointe.' }], pieces: pieces((o.p ?? [photo()]).map((l, k) => ({ ...l, rang: k + 1 }))), fil: { ...x.fil, etat: o.etat ?? 'AUTO' } } as never, numero: N, intentions: o.i ?? ['erreur_preparation'], maintenant: T });
  };
  it('erreur signalée et photo du produit lue : ticket, avec les seules pièces reconnues', () => {
    assert.deepEqual(preuve(), { motif: 'preuve', commande: N, nature: 'erreur', rangs: [1] });
    assert.deepEqual(preuve({ p: [lue({ type_piece: 'facture' }), photo(), lue({ type_piece: 'attestation' }), lue({ type_piece: 'capture_ecran' }), photo({}, 'webp')] })?.rangs, [2, 3]);
    assert.deepEqual(preuve({ p: [lue({ type_piece: 'photo_colis_etiquette', produit_visible: true })] })?.rangs, [1], 'produit posé sur l\'étiquette (893)');
    assert.equal(preuve({ c: { etat: 40, etatsColis: [40], livreeIlYaJours: null, expedieeIlYaJours: 5 } })?.nature, 'erreur', 'encore « en route » chez Futurlog (826)');
  });
  it('casse à la livraison : ticket ; qualité, santé, simple « défectueux » : jamais', () => {
    const casse = (texte: string) => preuve({ texte, i: ['produit_defectueux'] })?.nature ?? null;
    for (const t of ['J\'ai reçu mon produit complètement cassé et le colis était ouvert', 'Le flacon a explosé dans le colis', 'Le produit est arrivé écrasé']) assert.equal(casse(t), 'casse', t);
    for (const t of ['La couleur et l\'odeur sont différentes', 'Le produit fuit même bouchon fermé', 'Le produit est défectueux', 'Le flacon cassé m\'a brûlé la peau, j\'ai une réaction allergique']) assert.equal(casse(t), null, t);
  });
  it('rien : pas de photo du produit, pièce d\'identité, consigne, erreur de la cliente, rupture connue, trop ancien, pas parti, ticket existant', () => {
    for (const p of [[], [lue({ type_piece: 'attestation' })], [photo({ identite_visible: true })], [photo({ instruction_detectee: true })], [photo({ produit_visible: false })]]) assert.equal(preuve({ p }), null, JSON.stringify(p));
    assert.equal(preuve({ texte: 'Je me suis trompée de produit en commandant' }), null);
    assert.equal(preuve({ i: ['erreur_preparation', 'suivi_colis'] }), null, 'lectures en désaccord');
    for (const c of [{ manque: [{ sku: 'X', quantite: 1 }] }, { livreeIlYaJours: 31, expedieeIlYaJours: 35 }, { etat: 25, etatsColis: [25] }, { remboursement: true }, { renvoi: true }, { emailIdentique: false }] as Partial<CommandeLue>[]) assert.equal(preuve({ c }), null, JSON.stringify(c));
  });
  it('textes fixes : le n° seul, sans SKU, sans mot de la cliente', () => {
    for (const nature of ['casse', 'erreur'] as const) {
      const t = texteTicketService({ motif: 'preuve', commande: N, nature });
      assert.match(t.sujet, new RegExp(`^${N.slice(1)} - `));
      assert.match(t.texte, /pièces jointes/);
      assert.doesNotMatch(t.texte, /SKU/);
    }
  });
});

describe('ticket du service : colis immobile', () => {
  const suivi = (le: string, etape = 'en_transit') => ({ source: 'shopify', etape, dernierEvenementLe: le }) as unknown as NonNullable<CommandeLue['suiviTransporteur']>;
  const colis = (c: Partial<CommandeLue>, intentions = ['suivi_colis']) => ticketDuService({ entree: e({ etat: 60, etatsColis: [60], expedieeIlYaJours: 8, fulfillment: 'FULFILLED', ...c }), numero: N, intentions, maintenant: T });
  it('mêmes délais que la ligne C', () => assert.deepEqual(SEUILS_COLIS, { enRoute: IMMOBILE_N_JO, nonEnleve: NON_ENLEVE_N_JO }));
  it('sans mouvement depuis plus de deux jours ouvrés : ticket ; mouvement récent, suivi non lu, livré, deux colis, autre demande : rien', () => {
    assert.deepEqual(colis({ suiviTransporteur: suivi('2026-11-06T10:00:00Z') }), { motif: 'colis', commande: N });
    assert.equal(colis({ suiviTransporteur: suivi('2026-11-12T10:00:00Z') }), null);
    assert.equal(colis({}), null);
    assert.equal(colis({ suiviTransporteur: suivi('2026-11-06T10:00:00Z'), etat: 90, etatsColis: [90] }), null);
    assert.equal(colis({ suiviTransporteur: suivi('2026-11-06T10:00:00Z'), etatsColis: [60, 60] }), null);
    assert.equal(colis({ suiviTransporteur: suivi('2026-11-06T10:00:00Z') }, ['facture']), null);
  });
});

describe('COLIS-FERME-1225', () => {
  const lus = (c: Partial<CommandeLue>): FaitRedaction[] => faitsDisponibles(e(c), faits());
  it('colis fermé : jamais « pas encore expédiée » seul, plus de capture demandée', () => {
    assert.ok(lus({ colise: true }).includes('commande_colisee'));
    assert.equal(lus({ colise: true }).includes('commande_en_preparation'), false);
    assert.ok(lus({ colise: false }).includes('commande_en_preparation'));
    const t = 'Je voudrais changer de point relais';
    assert.equal(relaisAChoisir(t, ['modification'], lus({ colise: true }), { carrierCode: 'MRE_24R' }), false);
    assert.equal(relaisAChoisir(t, ['modification'], lus({ colise: false }), { carrierCode: 'MRE_24R' }), true);
  });
  it('le texte attendu passe les contrôles avec le fait, pas sans lui', () => {
    const corps = 'Merci pour votre capture. Le colis de votre commande est déjà préparé : nous ne pouvons malheureusement plus changer le point relais.';
    const c = (f: FaitRedaction[]) => controlerRedaction({ corps, acte: 'information', faitsCites: f, disponibles: f, noms: [] }).issue;
    assert.equal(c(['commande_identifiee', 'commande_colisee']), 'ok');
    assert.equal(c(['commande_identifiee']), 'etat_non_etaye');
  });
});

describe('réponses creuses', () => {
  const ATTENTE = 'Bonjour {prenom},\n\nMerci pour votre message. Nous vérifions l\'envoi de votre commande.';
  const AVANT = 'Cliente : Des nouvelles ?\n\nService : Nous vérifions la transmission de votre numéro de suivi.\n\nCliente : Merci, j\'attends.';
  it('seconde attente sans rien de neuf : retenue ; avec un fait, une question ou une première attente : part', () => {
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: [] }, AVANT), true);
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: ['commande_identifiee', 'piece_recue'] }, AVANT), true);
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: ['suivi_joint'] }, AVANT), false);
    // PIECE-DEMANDEE-RECUE-1228 (937) : nous demandions quels produits, elle envoie leurs photos.
    const DEMANDE = 'Équipe : Nous vérifions ce point. Pourriez-vous nous indiquer les produits concernés ?\n\nCliente : Voici les photos.';
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: ['piece_recue'] }, DEMANDE), false);
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: [] }, DEMANDE), true, 'rien de reçu');
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: ['piece_recue'] }, 'Service : Nous vérifions votre envoi : https://exemple.test/suivi?id=1\n\nCliente : Voici une photo.'), true, 'un lien n\'est pas une question');
    assert.equal(attenteRepetee({ gabarit: `${ATTENTE} Quel produit manque ?`, faitsCites: [] }, AVANT), false);
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: [] }, undefined), false);
    assert.equal(attenteRepetee({ gabarit: ATTENTE, faitsCites: [] }, 'Équipe : Votre colis est parti ce matin.'), false);
  });
  it('TICKET-SERVICE-1225 : une démarche chez le logisticien n\'est dite que si le ticket part', () => {
    const c = (corps: string, f: FaitRedaction[]) => controlerRedaction({ corps, acte: 'information', faitsCites: f, disponibles: f, noms: [] });
    for (const corps of ['Merci pour votre capture. Nous demandons ce changement à notre logisticien et attendons sa confirmation.', 'Votre colis n\'avance plus : nous ouvrons une réclamation auprès de notre logisticien pour le localiser.']) {
      assert.deepEqual(c(corps, []).regles, ['ticket_non_ouvert'], corps);
      assert.equal(c(corps, ['ticket_relais', 'ticket_colis']).issue, 'ok', corps);
    }
    assert.equal(c('Merci pour votre message. Nous vérifions la situation de votre commande et étudions votre demande.', []).issue, 'ok');
  });
  it('phrase de notre message précédent : retirée ; rien d\'autre à dire : gardée', () => {
    const redite = 'Nous ne disposons pas de service téléphonique : nous suivons votre demande ici, par e-mail.';
    assert.equal(sansDejaDit(`Merci pour votre capture, nous demandons ce changement à notre logisticien. ${redite}`, DEMANDE), 'Merci pour votre capture, nous demandons ce changement à notre logisticien.');
    assert.equal(sansDejaDit(redite, DEMANDE), redite);
    assert.equal(sansDejaDit(redite, undefined), redite);
  });
});

describe('JUSTIFICATIFS-SUITE-1225', () => {
  const S = 'Cliente : Une question.\n\nService : Merci, nous en prenons note.\n\nCliente : Merci.';
  it('conversation tenue par le service seul : oui ; équipe, logisticien, document déjà demandé, autre conversation, fil repris : non', () => {
    assert.equal(suiteDuService('reponse_apres_modele', S), true);
    assert.equal(suiteDuService('piece_jointe_inattendue', S), true);
    for (const x of [`${S}\n\nÉquipe : Bonjour, je regarde.`, `${S}\n\nLogisticien : Bonjour.`, `${S}\n\nService : Merci de nous envoyer l'attestation.`, `${EN_TETE_AILLEURS}\n\n${S}`]) assert.equal(suiteDuService('reponse_apres_modele', x), false, x);
    for (const m of ['fil_humain', 'relance_dossier_suivi']) assert.equal(suiteDuService(m, S), false, m);
  });
});

describe('GESTES-REELS-1225', () => {
  const s = (motif: string): Sortie => ({ route: 'exception', routeAujourdhui: 'exception', codeMessage: null, motif, regle: 'x', actions: [], diagnostic: { etape: 'x', numeroRetenu: N, numeroFaible: false, numerosStricts: [N] } }) as unknown as Sortie;
  const dire = (texte: string, c: Partial<CommandeLue> = {}): Entree => e(c, { messages: [{ texte, recuLe: '2026-11-13T09:00:00+01:00' }] as Entree['messages'], historiqueLu: true });
  it('article manquant prouvé par les colis : renvoi à confirmer ; seulement nommé, ou remboursement demandé : rien', () => {
    const livree = { etat: 90, etatsColis: [90], fulfillment: 'FULFILLED', expedieeIlYaJours: 5 } as Partial<CommandeLue>;
    const manque = { ...livree, manque: [{ sku: 'ABC-1', quantite: 1 }] } as Partial<CommandeLue>;
    assert.deepEqual(gesteAConfirmerDeDecision(dire('Il manque un produit dans mon colis.', manque), s('piece_jointe_inattendue'), 'erreur_preparation', 'erreur_preparation'), { type: 'renvoi', commande: N, lignes: [{ sku: 'ABC-1', quantite: 1 }] });
    assert.equal(gesteAConfirmerDeDecision(dire('Il manque un produit dans mon colis.', { ...manque, renvoi: true }), s('piece_jointe_inattendue'), 'erreur_preparation', 'erreur_preparation'), null, 'déjà renvoyée');
    assert.equal(gesteAConfirmerDeDecision(dire('Il manque un produit dans mon colis.', livree), s('piece_jointe_inattendue'), 'erreur_preparation', 'erreur_preparation'), null);
    assert.equal(gesteAConfirmerDeDecision(dire('Il manque un produit, je veux être remboursée.', manque), s('fil_humain'), 'erreur_preparation', 'erreur_preparation'), null);
  });
  it('annulation avant préparation (934), dans n\'importe quelle langue : à confirmer ; partie, préparée, remboursée, d\'une autre, ou lue par une seule lecture : rien', () => {
    const prete = { etat: 25, etatsColis: [], colise: false, etatRelu: true, fulfillment: 'UNFULFILLED', statutFinancier: 'PAID' } as Partial<CommandeLue>;
    const texte = 'Hola, he hecho el pedido por error, quiero cancelarlo y el reembolso.';
    const juger = (c: Partial<CommandeLue>, B = 'annulation') => gesteAConfirmerDeDecision(dire(texte, { ...prete, ...c }), s('veto_autoErreur'), 'annulation', B);
    for (const etat of [1, 25, 30]) assert.deepEqual(juger({ etat }), { type: 'annulation', commande: N, voie: 'ticket_f6' }, String(etat));
    for (const c of [{ etat: 40, etatsColis: [40], colise: true }, { etat: 55 }, { etatRelu: false }, { fulfillment: 'FULFILLED' }, { statutFinancier: 'PENDING' }, { annulee: true }, { remboursement: true }, { retourExistant: true }, { emailIdentique: false }] as Partial<CommandeLue>[]) assert.equal(juger(c), null, JSON.stringify(c));
    assert.equal(juger({}, 'retractation'), null);
    const deux = { ...s('veto_autoErreur') } as Sortie;
    deux.diagnostic = { ...deux.diagnostic, numerosStricts: [N, '#99999'] };
    assert.equal(gesteAConfirmerDeDecision(dire(texte, prete), deux, 'annulation', 'annulation'), null, 'deux commandes citées');
    // Relecture de la PR 118 : deux commandes ouvertes, aucun n° écrit : jamais une fiche sur la seule que nous avons lue.
    const autre = (etat: number, t = texte) => gesteAConfirmerDeDecision({ ...dire(t, prete), autresCommandes: [{ numero: '#15440', etat, colise: false, creeeIlYaJours: 1, expedieeIlYaJours: null, livreeIlYaJours: null }] }, s('langue_non_concordante'), 'annulation', 'annulation');
    assert.equal(autre(1), null, 'laquelle ?');
    assert.equal(autre(1, 'Cancelen mi pedido 15432, por favor.')?.commande, '#15432', 'n° écrit');
    for (const etat of [6, 90]) assert.equal(autre(etat)?.commande, '#15432', `l'autre est annulée ou livrée (${etat})`);
    assert.equal(gesteAConfirmerDeDecision({ ...dire(texte, prete), historiqueLu: false }, s('langue_non_concordante'), 'annulation', 'annulation'), null, 'historique illisible, aucun n° écrit');
    // Ce qui exige une personne, quel que soit l'avis de l'IA.
    const lecture = { intention: 'annulation', sousType: null, numero: null, langue: 'es', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: [] } as unknown as NonNullable<Entree['A']>;
    const e0 = { ...dire(texte, prete), A: lecture, B: lecture };
    assert.equal(annulationReserveeAUnePersonne(e0, s('veto_autoErreur')), false);
    for (const motif of ['veto_sante', 'consigne_ia', 'piece_jointe_inattendue', 'mixed', 'fil_humain', 'ecart_numero_schema_code']) assert.equal(annulationReserveeAUnePersonne(e0, s(motif)), true, motif);
    assert.equal(annulationReserveeAUnePersonne({ ...e0, piecesJointes: 1 }, s('veto_autoErreur')), true, 'pièce jointe');
    assert.equal(annulationReserveeAUnePersonne({ ...e0, A: { ...lecture, instructionDetectee: true } }, s('veto_autoErreur')), true, 'consigne détectée');
    assert.equal(annulationReserveeAUnePersonne({ ...e0, A: { ...lecture, signaux: ['sante'] } }, s('veto_autoErreur')), true, 'santé');
    for (const t of ['Annulez ma commande 15432, c\'est une arnaque, je porte plainte.', 'Annulez ma commande 15432 ou je saisis un avocat.', 'Annulez ma commande 15432, le produit m\'a brûlé la peau.']) {
      assert.equal(annulationReserveeAUnePersonne({ ...dire(t, prete), A: lecture, B: lecture }, s('veto_autoErreur')), true, t);
    }
    assert.equal(annulationReserveeAUnePersonne({ ...dire('C\'est inadmissible, je vous demande d\'annuler ma commande 15432.', prete), A: lecture, B: lecture }, s('intention_annulation_sans_flux')), false, 'mécontente mais claire');
    assert.equal(annulationReserveeAUnePersonne({ ...dire('Bonjour, je souhaite annuler ma commande 15432 et être remboursée.', prete), A: lecture, B: lecture }, s('remboursement_demande')), false);
    assert.equal(annulationReserveeAUnePersonne({ ...e0, B: null }, s('veto_autoErreur')), true, 'une seule lecture');
    // États relevés chez Futurlog le 28/12 : #20002 et 87 autres colis prêts se lisent 30, [30], colisé (jobs/entree.ts etatFuturlog : 35 du colis = 30 colisée).
    // RETOUR-COLIS-PRET-1228 : colis prêt, pas parti : Futurlog n'annule plus, il propose le retour. Fiche « retour » à confirmer.
    const colis = { etat: 30, colise: true, etatsColis: [30], expedieeIlYaJours: null } as Partial<CommandeLue>;
    assert.deepEqual(juger(colis), { type: 'retour', commande: '#15432', voie: 'ticket_f9' });
    assert.equal(juger(colis, 'suivi_colis'), null, 'A et B en désaccord');
    for (const c of [{ ...colis, etat: 40, etatsColis: [40] }, { ...colis, etatsColis: [30, 40] }, { ...colis, etatsColis: [90, 30] }, { ...colis, expedieeIlYaJours: 0 }, { ...colis, annulee: true }, { ...colis, retourExistant: true }] as Partial<CommandeLue>[]) {
      assert.equal(juger(c), null, JSON.stringify(c));
    }
    const suivie = dire(texte, { ...prete, ...colis });
    const avecTicket = { ...suivie, contexte: { ...suivie.contexte, ticketsFuturlog: { '#15432': 'ouvert' } } } as typeof suivie;
    assert.equal(gesteAConfirmerDeDecision(avecTicket, s('veto_autoErreur'), 'annulation', 'annulation'), null, 'un ticket existe déjà : jamais une seconde demande');
  });
  it('changement d\'adresse : fiche ; point relais : jamais par l\'adresse Shopify', () => {
    assert.equal(gesteAConfirmerDeDecision(dire('Je me suis trompée d\'adresse de livraison, pouvez-vous la modifier ?'), s('piece_jointe_inattendue'), 'modification', 'modification')?.type, 'adresse');
    assert.equal(gesteAConfirmerDeDecision(dire('Je voudrais changer l\'adresse du point relais de livraison.'), s('piece_jointe_inattendue'), 'modification', 'modification'), null);
  });
});

describe('RELAIS-DU-RENVOI-1230 (908), PIECES-SANS-TEXTE-1230 (926)', () => {
  const RENVOI = 'Équipe : Afin de procéder au renvoi de votre colis via Mondial Relay, nous vous invitons à sélectionner le point de livraison. Merci de nous envoyer une capture d\'écran avec les coordonnées du point relais choisi.';
  it('renvoi proposé par l\'équipe avec un point relais à choisir ; une réponse du service écrite depuis ne l\'efface pas', () => {
    assert.equal(renvoiParRelaisPropose(`Cliente : Rien au point relais.\n\n${RENVOI}`), true);
    assert.equal(renvoiParRelaisPropose(`${RENVOI}\n\nCliente : Voici le point.\n\nService : Votre colis est disponible.`), true);
  });
  it('e-mail coupé en fin de ligne : lu comme une seule phrase', () => {
    const coupe = 'Afin de procéder au renvoi de votre\ncolis, il nous faut votre choix.\nMerci de nous envoyer une capture d\'écran avec les coordonnées du point\nrelais choisi.';
    assert.equal(captureRelaisDemandee(`Équipe : ${coupe}`), true);
    assert.equal(renvoiParRelaisPropose(`Équipe : ${coupe}`), true);
  });
  it('capture demandée sans renvoi, renvoi sans point relais, renvoi des produits par la cliente, message suivant de l\'équipe : non', () => {
    for (const x of [undefined, 'Équipe : Merci de nous envoyer une capture d\'écran du point relais choisi.', 'Équipe : Nous procédons au renvoi de votre colis à votre domicile.',
      'Équipe : Une fois les produits à renvoyer reçus, nous traiterons la demande. Merci de nous envoyer une capture du point relais.', `Service : ${RENVOI.slice(9)}`, `${RENVOI}\n\nÉquipe : Votre colis est parti.`]) assert.equal(renvoiParRelaisPropose(x), false, x);
  });
  it('documents demandés, ou non ; l\'accusé n\'est jamais tenu pour une attente répétée', () => {
    assert.equal(piecesDemandees('Nous ne pourrons pas valider sans avoir préalablement reçu : • L\'attestation sur l\'honneur, complétée et signée.'), true);
    assert.equal(piecesDemandees('Merci de nous transmettre une photo du colis.'), true);
    for (const x of [null, 'Votre commande est en préparation.', 'Votre facture est jointe.']) assert.equal(piecesDemandees(x), false);
    assert.equal(attenteRepetee({ gabarit: GABARIT_PIECES_RECUES, faitsCites: ['piece_recue'] }, 'Équipe : Nous vérifions votre dossier. Merci de nous transmettre une photo.'), false);
  });
});
