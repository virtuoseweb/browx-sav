// Voie C, suivi et livraison (SUIVI-REPONSE-IA-1222, NUMERO-CONNU-1222, REMBOURSEMENT-ANNONCE-1222, COMMANDE-CONVERSATION-1223) : fonctions pures de core/redaction.ts.
// Données synthétiques seulement ; la reprise part du vrai router() (core/banc-redaction.ts), les champs visés sont ensuite posés un à un.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commandeReprise, NUMERO } from './banc-reprise.ts';
import { reprise } from './banc-redaction.ts';
import { EN_TETE_AILLEURS, commercialLu, suiviSansReponse, ancrerCommandeEcrite, commandeConnue, commandeDeLaConversation, controlerRedaction, elaguerPhrases, faitsDisponibles, numeroDemande, paragrapheSuivi, promisDesExpedition, redemandeDuDejaDonne, remboursementAnnonce, remboursementAuRetour, remboursementDesEnvoi, remboursementPrevu, remboursementSoumisAUneEtape, sansEtatDuColis, suiviJoignable } from './redaction.ts';
import type { AutreCommande, CommandeLue, Entree, FaitsReprise } from './route/types.ts';

const LIEN = 'https://www.laposte.fr/outils/suivre-vos-envois?code=6A12345678901';
const colisSuivi = [{ numeroSuivi: '6A12345678901', url: LIEN }];
const base = reprise();
const faits = (p: Partial<FaitsReprise> = {}): FaitsReprise => ({
  ...base.sortie.diagnostic.reprise!, intention: 'suivi_colis', numeroRetenu: NUMERO, identiteConfirmee: true, numeroFaible: false, ...p,
});
const entreeAvec = (c: Partial<CommandeLue> = {}): Entree => ({ ...base.entree, commandes: { [NUMERO]: commandeReprise({ colisSuivi, ...c }) } });

describe('SUIVI-CONTREDIT-1230 : un état de colis qui ne répond pas', () => {
  const c = (p: Partial<CommandeLue> = {}): CommandeLue => commandeReprise({ colisSuivi, etat: 60, etatsColis: [60], ...p });
  it('980 : en route chez Futurlog, échec, retard ou tentative manquée chez le transporteur : aucun état', () => {
    const lu = (etape: 'inconnu' | 'tentative_echouee' | 'en_transit') => ({ source: 'shopify' as const, etape, dernierEvenementLe: '2026-12-28T15:39:05Z', livreLe: null });
    for (const etape of ['inconnu', 'tentative_echouee'] as const) assert.equal(suiviSansReponse(c({ suiviTransporteur: lu(etape) }), 'Où est mon colis ?', []), 'transporteur', etape);
    assert.equal(suiviSansReponse(c({ suiviTransporteur: lu('en_transit') }), 'Où est mon colis ?', []), null);
    assert.equal(suiviSansReponse(c({ etat: 70, etatsColis: [70], suiviTransporteur: lu('inconnu') }), 'Où est mon colis ?', []), null, 'au point relais : l\'événement ne le contredit pas');
  });
  it('980 : la cliente dit que son colis repart chez l\'expéditeur, dans les cinq langues', () => {
    for (const t of ['Me han devuelto el paquete al remitente sin ningún motivo.', 'Mon colis a été renvoyé à l\'expéditeur.', 'Il est en retour à l’expéditeur depuis lundi', 'My parcel was returned to the sender', 'Il pacco è tornato al mittente', 'Das Paket ging zurück an den Absender'])
      assert.equal(suiviSansReponse(c(), t, []), 'reparti', t);
    for (const t of ['Bonjour, où est mon colis ?', 'Je n\'ai toujours rien reçu, est-il expédié ?', 'Can I return the product?', '¿Dónde está mi paquete?']) assert.equal(suiviSansReponse(c(), t, []), null, t);
    assert.equal(suiviSansReponse(c(), 'Des nouvelles ?', ['Cliente : UPS dit que le colis est renvoyé à l\'expéditeur.']), 'reparti', 'dit plus haut');
  });
  const EQUIPE = 'Équipe : Bonjour, afin de procéder au renvoi de votre colis via Mondial Relay, nous vous invitons à sélectionner le point de livraison qui vous convient.';
  it('908 : l\'équipe a parlé d\'un renvoi : l\'ancien colis n\'a plus d\'état à dire, même après une réponse du service ; le renvoi lu, si', () => {
    const ech = `Cliente : Ce colis est parti dans une autre ville.\n\n${EQUIPE}\n\nCliente : Voici le point relais choisi.\n\nService : Bonjour, votre colis est disponible.`;
    assert.equal(suiviSansReponse(c({ etat: 70, etatsColis: [70] }), 'Envoyez-le où je vous ai dit !', [ech]), 'renvoi');
    assert.equal(suiviSansReponse(c({ renvoi: true }), 'Où est-il ?', [ech]), null);
    assert.equal(suiviSansReponse(c(), 'Où est mon colis ?', ['Équipe : Bonjour, votre commande est bien partie.']), null);
  });
  it('RELAIS-CONTESTE-1230 : elle refuse le lieu, dans les cinq langues ; une question sur le relais garde l\'état', () => {
    const au = c({ etat: 70, etatsColis: [70] });
    for (const t of ['Je n\'ai jamais indiqué cette adresse.', 'Le colis est dans une autre ville, que faire ?', 'Vous l\'avez envoyé au mauvais point relais.', 'Je ne peux pas m\'y rendre, c\'est à 40 km.',
      'Lo han dejado en un punto al que no puedo ir.', 'No he indicado esa dirección en ningún momento.', 'It was sent to the wrong address.', 'I never selected this pick-up point.', 'Non ho mai scelto questo punto di ritiro', 'Das Paket liegt im falschen Paketshop.'])
      assert.equal(suiviSansReponse(au, t, []), 'conteste', t);
    for (const t of ['Bonjour, mon colis est-il arrivé au point relais ?', 'Jusqu\'à quand puis-je le retirer au point relais ?', '¿En qué punto de recogida está mi paquete?', 'Is my parcel at the pick-up point?', 'J\'ai choisi le point relais de la gare, est-il arrivé ?', 'Je n\'ai pas reçu le code du locker.'])
      assert.equal(suiviSansReponse(au, t, []), null, t);
  });
  it('la même phrase ne se répète pas ; un état qui a changé se dit', () => {
    const dit = 'Service : Bonjour,\n\nVotre colis est en cours d\'acheminement. Vous pouvez suivre son évolution ici : https://exemple.test';
    assert.equal(suiviSansReponse(c(), 'Toujours rien !', [dit]), 'deja_dit');
    assert.equal(suiviSansReponse(c({ etat: 90, etatsColis: [90] }), 'Toujours rien !', [dit]), null);
    assert.equal(suiviSansReponse(c(), 'Toujours rien !', ['Cliente : votre colis est en cours d\'acheminement, me dites-vous']), null, 'elle le cite');
  });
  it('980 : « renvoyé à l\'expéditeur » se dit ; un renvoi ou un retour promis reste refusé', () => {
    for (const t of ['Nous sommes désolés que votre colis ait été renvoyé à l\'expéditeur.', 'Votre colis est en retour à l’expéditeur, nous vérifions pourquoi.', 'Nous vérifions pourquoi il a été retourné à l\'expéditeur.']) assert.equal(commercialLu(t), false, t);
    for (const t of ['Votre colis vous sera renvoyé.', 'Nous vous renvoyons votre colis.', 'Votre colis a été renvoyé à votre adresse.', 'Votre colis renvoyé à l\'expéditeur vous sera échangé.', 'Le retour est gratuit.']) assert.equal(commercialLu(t), true, t);
  });
  it('une autre conversation ne compte que si elle cite cette commande', () => {
    assert.equal(suiviSansReponse(c(), 'Où est mon colis ?', [`${EN_TETE_AILLEURS}\n\n${EQUIPE}`]), null);
    assert.equal(suiviSansReponse(c(), 'Où est mon colis ?', [`${EN_TETE_AILLEURS}\n\nCliente : ma commande ${NUMERO}\n\n${EQUIPE}`]), 'renvoi');
  });
});

describe('suiviJoignable', () => {
  it('suivi_colis et point_relais, commande ancrée, lien conforme : vrai', () => {
    for (const intention of ['suivi_colis', 'point_relais'] as const) assert.equal(suiviJoignable(entreeAvec(), faits({ intention })), true, intention);
  });
  it('en seconde demande aussi ; autre intention sans seconde demande de suivi : faux', () => {
    for (const d of ['suivi_colis', 'point_relais']) assert.equal(suiviJoignable(entreeAvec(), faits({ intention: 'facture' }), d), true, d);
    assert.equal(suiviJoignable(entreeAvec(), faits({ intention: 'facture' })), false);
    // LIVREE-APRES-1225 : « je n'ai rien reçu » écrit avant la livraison : l'état d'aujourd'hui ; après, c'est l'attestation qui répond.
    const avant = (livreeConnueLe: string | null) => { const e = entreeAvec({ etat: 90, etatsColis: [90], livreeConnueLe }); return { ...e, messages: [{ ...e.messages[0]!, texte: 'Je n’ai rien reçu.', recuLe: '2026-12-15T07:00:00Z' }] }; };
    assert.equal(suiviJoignable(avant('2026-12-17T10:00:00Z'), faits({ intention: 'livre_non_recu' })), true);
    assert.equal(suiviJoignable(avant('2026-12-14T10:00:00Z'), faits({ intention: 'livre_non_recu' })), false);
    assert.equal(suiviJoignable(avant(null), faits({ intention: 'livre_non_recu' })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ intention: 'facture' }), 'autre_sav'), false);
  });
  it('sans lien conforme : faux (aucun colis suivi, lien absent, hôte hors liste)', () => {
    assert.equal(suiviJoignable(entreeAvec({ colisSuivi: [] }), faits()), false);
    assert.equal(suiviJoignable(entreeAvec({ colisSuivi: [{ numeroSuivi: '6A12345678901', url: null }] }), faits()), false);
    assert.equal(suiviJoignable(entreeAvec({ colisSuivi: [{ numeroSuivi: '6A12345678901', url: 'https://suivi.example.test/6A12345678901' }] }), faits()), false);
  });
  it('commande non ancrée : faux (n° faible, identité non confirmée, aucun n°), commande absente aussi', () => {
    assert.equal(suiviJoignable(entreeAvec(), faits({ numeroFaible: true })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ identiteConfirmee: false })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ identiteConfirmee: null })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ numeroRetenu: null })), false);
    assert.equal(suiviJoignable({ ...base.entree, commandes: {} }, faits()), false);
  });
  it('commande annulée (6) ou état que rien ne sait dire : faux', () => {
    assert.equal(suiviJoignable(entreeAvec({ etat: 6, etatsColis: [40] }), faits()), false);
    assert.equal(suiviJoignable(entreeAvec({ etat: 30, etatsColis: [30] }), faits()), false);
  });
});

describe('paragrapheSuivi', () => {
  it('en route (40, 55, 60) : acheminement et lien', () => {
    assert.equal(paragrapheSuivi([40, 55, 60], LIEN), `Votre colis est en cours d’acheminement. Vous pouvez suivre son évolution ici : ${LIEN}`);
  });
  it('point relais (70)', () => {
    assert.equal(paragrapheSuivi([70, 70], LIEN), `Votre colis est disponible dans votre point relais. Vous pouvez consulter les informations de retrait ici : ${LIEN}`);
  });
  it('livré (90), avec l\'invitation à répondre', () => {
    assert.equal(paragrapheSuivi([90, 90], LIEN), `Votre colis est indiqué comme livré par le transporteur. Vous pouvez consulter le détail de la livraison ici : ${LIEN}\n\nSi vous ne l’avez pas, répondez simplement à ce message.`);
  });
  it('mixte : le lien seul, sans état', () => {
    for (const etats of [[40, 40, 70], [70, 70, 90], [40, 40, 90]]) assert.equal(paragrapheSuivi(etats, LIEN), `Vous pouvez suivre votre commande ici : ${LIEN}`, String(etats));
  });
  it('rien à dire : préparation, annulée, aucun colis, aucun état', () => {
    assert.equal(paragrapheSuivi([30, 30], LIEN), null);
    assert.equal(paragrapheSuivi([40, 40, 35], LIEN), null, 'un colis encore à l\'entrepôt');
    assert.equal(paragrapheSuivi([6, 40], LIEN), null, 'commande annulée');
    assert.equal(paragrapheSuivi([40], LIEN), null, 'aucun colis');
    assert.equal(paragrapheSuivi([], LIEN), null);
  });
});

describe('sansEtatDuColis', () => {
  const SALUT = 'Bonjour {prenom},';
  it('retire les phrases d\'état et « nous vérifions le suivi », garde le reste', () => {
    const g = `${SALUT}\n\nNous comprenons votre attente. Votre commande a été expédiée. Nous vérifions le suivi auprès du transporteur. Nous restons à votre écoute.`;
    assert.equal(sansEtatDuColis(g), `${SALUT}\n\nNous comprenons votre attente. Nous restons à votre écoute.`);
    assert.equal(sansEtatDuColis(`${SALUT}\n\nVotre colis a été livré.\n\nMerci pour votre patience.`), `${SALUT}\n\nMerci pour votre patience.`, 'pas de blanc triple');
  });
  it('retire les autres formes de « nous regardons où en est votre colis »', () => {
    for (const ph of ['Nous vérifions l\'acheminement de votre colis.', 'Nous vérifions auprès du transporteur.', 'Nous suivons votre colis de près.', 'Nous vérifions où en est votre livraison.', 'Nous regardons l\'état de votre livraison.'])
      assert.equal(sansEtatDuColis(`${SALUT}\n\n${ph} Merci pour votre patience.`), `${SALUT}\n\nMerci pour votre patience.`, ph);
  });
  it('garde la réponse à une autre demande qui parle de livraison ou de colis', () => {
    for (const ph of ['Nous vérifions votre demande de modification de livraison.', 'Nous vérifions que votre colis est complet.', 'Nous étudions votre demande de remplacement du colis.']) {
      const g = `${SALUT}\n\n${ph}`;
      assert.equal(sansEtatDuColis(g), g, ph);
    }
  });
  it('garde les questions, même sur le suivi ou l\'état', () => {
    const g = `${SALUT}\n\nAvez-vous consulté le suivi de votre colis ? Votre colis a-t-il été livré chez un voisin ?`;
    assert.equal(sansEtatDuColis(g), g);
  });
});

describe('commandeConnue', () => {
  const recu = '2026-11-10T09:00:00+01:00';
  const autre = (p: Partial<AutreCommande> = {}): AutreCommande => ({ numero: '#15400', etat: 40, colise: false, creeeLe: '2026-11-05T09:00:00+01:00', ...p } as AutreCommande);
  const entree = (autres: AutreCommande[], p: Partial<Entree> = {}): Entree => ({ ...base.entree, messages: [{ texte: 'Où est ma commande ?', recuLe: recu }], autresCommandes: autres, ...p });
  const f = (p: Partial<FaitsReprise> = {}): FaitsReprise => ({ ...base.sortie.diagnostic.reprise!, numeroRetenu: null, numerosStricts: 0, numerosNonAncres: 0, ...p });
  it('une seule commande antérieure au message : vrai', () => {
    assert.equal(commandeConnue(entree([autre()]), f()), true);
    assert.equal(commandeConnue(entree([autre(), autre({ numero: '#15401', etat: 6 })]), f()), true, 'une annulée ne compte pas');
    assert.equal(commandeConnue(entree([autre(), autre({ numero: '#15402', creeeLe: '2026-11-11T09:00:00+01:00' })]), f()), true, 'passée après le message : ignorée');
  });
  it('zéro ou deux : faux', () => {
    assert.equal(commandeConnue(entree([]), f()), false);
    assert.equal(commandeConnue(entree([autre(), autre({ numero: '#15401' })]), f()), false);
  });
  it('seule commande annulée, sans numéro, sans date, ou passée après le message : faux', () => {
    assert.equal(commandeConnue(entree([autre({ etat: 6 })]), f()), false);
    assert.equal(commandeConnue(entree([autre({ numero: null })]), f()), false);
    assert.equal(commandeConnue(entree([autre({ creeeLe: null })]), f()), false);
    assert.equal(commandeConnue(entree([autre({ creeeLe: '2026-11-11T09:00:00+01:00' })]), f()), false);
  });
  it('historique non lu, numéro déjà cité ou retenu : faux', () => {
    assert.equal(commandeConnue(entree([autre()], { historiqueLu: false }), f()), false);
    assert.equal(commandeConnue(entree([autre()]), f({ numeroRetenu: NUMERO })), false);
    assert.equal(commandeConnue(entree([autre()]), f({ numerosStricts: 1 })), false);
    assert.equal(commandeConnue(entree([autre()]), f({ numerosNonAncres: 1 })), false);
  });
});

// PREPAREE-PUIS-PARTIE-1228 (909).
describe('commande partie, dite préparée', () => {
  const lire = (corps: string, fait: 'commande_expediee' | 'commande_en_preparation' = 'commande_expediee') => controlerRedaction({ corps, acte: 'information', faitsCites: [fait], disponibles: [fait], noms: [] }).issue;
  it('« préparée » passe quand le texte dit aussi, à raison, que la commande est partie', () => {
    assert.equal(lire('Votre commande est déjà préparée et ne peut plus être modifiée, car elle a été expédiée.'), 'ok');
  });
  it('« préparée » sans dire qu\'elle est partie, « en préparation », « pas encore préparée » ou un départ non prouvé : refusé', () => {
    for (const t of ['Votre commande est déjà préparée et fermée, nous ne pouvons plus la modifier.', 'Votre commande a été expédiée, elle est en préparation.', 'Votre commande a été expédiée, elle n\'est pas encore préparée.', 'Votre commande est préparée mais pas encore expédiée.']) assert.equal(lire(t), 'etat_non_etaye', t);
    assert.equal(lire('Votre commande est préparée et elle a été expédiée.', 'commande_en_preparation'), 'etat_non_etaye');
  });
});

describe('remboursementAnnonce', () => {
  const equipe = (t: string): string => `Équipe : ${t}`;
  const cliente = (t: string): string => `Cliente : ${t}`;
  const fil = (...m: string[]): string => m.join('\n\n');
  const FERME = 'Nous procédons au remboursement de votre commande.';
  const CONDITION = 'Si le colis revient, nous procédons au remboursement de votre commande.';
  it('annonce ferme de l\'équipe : vrai', () => {
    assert.equal(remboursementAnnonce(fil(cliente('Où en est mon colis ?'), equipe(FERME))), true);
    assert.equal(remboursementAnnonce(equipe('Votre remboursement est en cours.')), true);
  });
  it('annonce conditionnelle, niée ou partielle : faux', () => {
    assert.equal(remboursementAnnonce(equipe(CONDITION)), false);
    assert.equal(remboursementAnnonce(equipe('Nous ne procédons pas au remboursement de votre commande.')), false);
    assert.equal(remboursementAnnonce(equipe('Nous procédons au remboursement partiel de votre commande.')), false);
  });
  it('la dernière parole de l\'équipe sur le remboursement l\'emporte, dans les deux sens', () => {
    assert.equal(remboursementAnnonce(fil(equipe(FERME), cliente('Merci'), equipe(CONDITION))), false);
    assert.equal(remboursementAnnonce(fil(equipe(CONDITION), cliente('Il est revenu'), equipe(FERME))), true);
    assert.equal(remboursementAnnonce(fil(equipe(FERME), equipe('Bonne journée à vous.'))), true, 'un message sans remboursement ne retire rien');
  });
  it('absence d\'échanges, d\'annonce ou de parole de l\'équipe : faux', () => {
    assert.equal(remboursementAnnonce(undefined), false);
    assert.equal(remboursementAnnonce(''), false);
    assert.equal(remboursementAnnonce(equipe('Bonne journée à vous.')), false);
    assert.equal(remboursementAnnonce(cliente(FERME)), false, 'la cliente ne l\'annonce pas pour nous');
  });
});

// PROMESSE-EQUIPE-1224 (dossier 890).
describe('remboursementPrevu', () => {
  const equipe = (t: string): string => `Équipe : ${t}`;
  const PROMESSE = 'Dès que les articles auront été expédiés\nde votre côté, nous procéderons au remboursement total de votre commande.';
  it('remboursement promis après une étape : vrai', () => {
    for (const t of [PROMESSE, 'Dès réception de votre réponse, nous procéderons au remboursement des produits non désirés.', 'Une fois le colis arrivé, vous serez intégralement remboursée.',
      'Le remboursement de votre commande sera effectué après réception des produits.', 'Lorsque le retour sera enregistré, nous vous rembourserons.']) assert.equal(remboursementPrevu(equipe(t)), true, t);
    assert.equal(remboursementPrevu(`${equipe(PROMESSE)}\n\nCliente : J'ai tout renvoyé hier.`), true);
    // REMBOURSEE-DES-QUE-1228 (909)
    assert.equal(remboursementPrevu(equipe('Vous pourrez être remboursée dès que le colis sera revenu dans nos locaux.')), true);
    assert.equal(remboursementDesEnvoi(equipe('Vous pourrez être remboursée dès que le colis sera revenu dans nos locaux.')), false);
    assert.equal(remboursementAuRetour(equipe('Vous pourrez être remboursée dès que le colis sera revenu dans nos locaux.')), true);
    for (const t of ['Une fois votre colis renvoyé et revenu chez nous, vous serez remboursée.', 'Dès réception de votre retour, nous procéderons au remboursement.', 'Si le colis revient, nous procéderons au remboursement après contrôle.']) assert.equal(remboursementAuRetour(equipe(t)), false, t);
    for (const t of ['Vous pourrez être remboursée.', 'Vous ne pourrez être remboursée qu\'après accord.', 'Si le colis revient, vous pourrez être remboursée après contrôle.', 'Vous pourriez être remboursée une fois le colis revenu.', 'Nous pourrons vous rembourser dès que le colis sera revenu.', 'Vous pourrez être partiellement remboursée après contrôle.']) assert.equal(remboursementPrevu(equipe(t)), false, t);
  });
  it('ni étape, ni promesse, ni équipe : faux', () => {
    for (const t of ['Nous procédons au remboursement de votre commande.', 'Si le colis revient, nous procéderons au remboursement après contrôle.', 'Nous ne procéderons pas au remboursement après ouverture.',
      'Après vérification, nous étudierons votre demande de remboursement.', 'Après contrôle, un remboursement partiel sera effectué.', 'Bonne journée à vous.']) assert.equal(remboursementPrevu(equipe(t)), false, t);
    assert.equal(remboursementPrevu(`Cliente : ${PROMESSE}`), false);
    assert.equal(remboursementPrevu(undefined), false);
    assert.equal(remboursementPrevu(`${equipe(PROMESSE)}\n\n${equipe('Finalement, le remboursement est refusé.')}`), false, 'la dernière parole de l\'équipe l\'emporte');
  });
  it('promis dès l\'expédition : ni réception ni contrôle dans la phrase ; le soumettre à une étape de plus se voit', () => {
    for (const t of [PROMESSE, 'Une fois votre colis renvoyé, vous serez remboursée.']) assert.equal(promisDesExpedition(t), true, t);
    for (const t of ['Dès réception de votre envoi, nous procéderons au remboursement.', 'Une fois le colis renvoyé et contrôlé, vous serez remboursée.', 'Nous vous remboursons.', 'Après accord, nous vous rembourserons.']) assert.equal(promisDesExpedition(t), false, t);
    for (const t of ['Dès que votre retour sera arrivé dans notre entrepôt, nous procéderons au remboursement.', 'Nous vérifions la réception de votre colis. Dès que nous l\'aurons confirmée, nous vous rembourserons.', 'Nous procédons au remboursement dès que le retour est confirmé.']) assert.equal(remboursementSoumisAUneEtape(t), true, t);
    for (const t of ['Nous vérifions votre envoi pour donner suite au remboursement prévu.', 'Nous vérifions la réception de votre colis.', 'Nous revenons vers vous dès que le remboursement est effectué.', 'Nous vérifions votre envoi. Nous procédons au remboursement dès que cette vérification est faite.', 'Vous avez expédié vos produits : le remboursement prévu suit.']) assert.equal(remboursementSoumisAUneEtape(t), false, t);
  });
  it('remettre à l\'étude un remboursement promis est refusé ; vérifier l\'envoi passe', () => {
    for (const fait of ['remboursement_prevu', 'remboursement_au_retour', 'remboursement_des_envoi'] as const) {
      for (const t of ['Nous vérifions votre retour et nous étudions votre demande de remboursement.', 'Votre remboursement est à l\'étude.', 'Nous examinons votre demande de remboursement.']) {
        assert.deepEqual(redemandeDuDejaDonne(t, new Set([fait])), ['remboursement_deja_prevu'], t);
        assert.deepEqual(redemandeDuDejaDonne(t, new Set()), [], t);
      }
      const juste = 'Merci pour votre message et votre justificatif. Nous vérifions votre envoi pour donner suite au remboursement prévu.';
      assert.deepEqual(controlerRedaction({ corps: juste, acte: 'information', faitsCites: [fait], disponibles: [fait], noms: [] }), { issue: 'ok', regles: [], gabarit: `Bonjour {prenom},\n\n${juste}` });
    }
  });
  it('une étape n\'est refusée que si l\'équipe a promis dès l\'expédition ; promise après réception, la rappeler est juste', () => {
    for (const t of ['Votre remboursement est prévu une fois le retour reçu et contrôlé dans notre entrepôt.', 'Votre remboursement reste prévu, une fois les produits contrôlés à notre entrepôt.',
      'Nous vérifions la réception de votre retour pour donner suite au remboursement prévu.']) {
      assert.deepEqual(redemandeDuDejaDonne(t, new Set(['remboursement_des_envoi'])), ['remboursement_deja_prevu'], t);
      assert.deepEqual(redemandeDuDejaDonne(t, new Set(['remboursement_prevu'])), [], t);
    }
    assert.equal(remboursementDesEnvoi(`${equipe(PROMESSE)}\n\nCliente : J'ai tout renvoyé hier.`), true);
    assert.equal(remboursementDesEnvoi(equipe('Dès réception de votre retour, nous procéderons au remboursement.')), false);
    assert.equal(remboursementDesEnvoi(`${equipe(PROMESSE)}\n\n${equipe('Nous vous rembourserons après réception du colis.')}`), false, 'la dernière parole de l\'équipe l\'emporte');
    assert.equal(remboursementDesEnvoi(undefined), false);
  });
  it('retirer la phrase fautive ne laisse pas un texte muet sur le remboursement', () => {
    const debut = 'Merci pour votre message et pour le justificatif de dépôt de vos produits, que nous prenons en compte.';
    const elaguer = (corps: string) => elaguerPhrases({ corps, acte: 'information', faitsCites: ['remboursement_des_envoi'], disponibles: ['remboursement_des_envoi'], noms: [] }, 'filtre');
    const FAUTIVE = 'Votre remboursement est prévu une fois le retour reçu et contrôlé.', JUSTE = 'Nous vérifions votre envoi pour donner suite au remboursement prévu.';
    assert.equal(elaguer(`${debut} ${FAUTIVE}`), null);
    assert.equal(elaguer(`${debut} ${FAUTIVE} ${JUSTE}`)?.corps, `${debut} ${JUSTE}`);
  });
});

describe('numeroDemande', () => {
  it('formes qui demandent le numéro', () => {
    for (const t of [
      'Pouvez-vous nous indiquer votre numéro de commande ?', 'Merci de nous envoyer le n° de votre commande.', 'Quelle est la référence de la commande ?',
      'Votre numéro de commande nous serait utile.', 'Merci de préciser les numéros des commandes concernées.', 'Indiquez le no de commande.',
    ]) assert.equal(numeroDemande(t), true, t);
  });
  it('formes voisines qui ne le demandent pas', () => {
    for (const t of [
      'Votre commande est bien prise en compte.', 'Votre numéro de suivi figure ci-dessous.', 'Merci pour votre commande.',
      'La référence du produit est dans votre commande.', 'Nous vous appelons au numéro indiqué.',
      'Votre commande n° {commande} est bien prise en compte.', 'Nous avons retrouvé la commande n° {commande}.',
      'Nous avons bien votre numéro de commande.', 'Nous avons bien noté la référence de votre commande.', 'Inutile de nous redonner votre numéro de commande.',
      'Vous n\'avez pas besoin de nous renvoyer le numéro de commande.',
    ]) assert.equal(numeroDemande(t), false, t);
  });
  it('dire ce que nous avons n\'excuse pas une demande du numéro, dans la phrase ou à côté', () => {
    for (const t of [
      'Nous avons bien votre message, mais il nous manque votre numéro de commande.', 'Nous avons besoin de votre numéro de commande.',
      'Nous avons bien votre numéro de téléphone. Quel est votre numéro de commande ?', 'Nous n\'avons pas votre numéro de commande.',
    ]) assert.equal(numeroDemande(t), true, t);
  });
});

describe('commandeDeLaConversation', () => {
  const autre = (p: Partial<AutreCommande> = {}): AutreCommande => ({ numero: '#15400', etat: 90, colise: false, creeeIlYaJours: 60, ...p } as AutreCommande);
  const e = (p: Partial<Entree> = {}, c: Partial<CommandeLue> = {}): Entree => ({
    ...base.entree, objet: 'Re: Question', messages: [{ texte: 'Bonjour, avez-vous des nouvelles ?', recuLe: '2026-11-10T09:00:00+01:00' }], historiqueLu: true, autresCommandes: [],
    expediteur: { ...base.entree.expediteur, authentifie: true, replyToDifferent: false }, commandes: { [NUMERO]: commandeReprise(c) }, ...p,
  });
  const messages = [{ texte: `Bonjour, où en est ma commande ${NUMERO} ?`, recuLe: '2026-11-10T09:00:00+01:00' }];
  it('un seul n° écrit plus haut, même adresse : retenu ; écrit dans le message, il prime', () => {
    assert.deepEqual(commandeDeLaConversation(e(), [NUMERO, NUMERO]), { numero: NUMERO, source: 'conversation' });
    assert.deepEqual(commandeDeLaConversation(e({ messages }), ['#10001']), { numero: NUMERO, source: 'message' });
  });
  it('aucun ou plusieurs n° : rien', () => {
    assert.equal(commandeDeLaConversation(e()), null);
    assert.equal(commandeDeLaConversation(e(), [NUMERO, '#10001']), null);
    assert.equal(commandeDeLaConversation(e({ messages: [{ ...messages[0]!, texte: `Mes commandes ${NUMERO} et #10001` }] }), [NUMERO]), null);
    assert.equal(commandeDeLaConversation(e({ messages: [{ ...messages[0]!, texte: 'Et pour la 10001 ?' }] }), [NUMERO]), null, 'autre n° sans « commande » devant');
  });
  it('autre adresse, expéditrice non authentifiée, réponse vers une autre adresse, commande non lue : rien', () => {
    assert.equal(commandeDeLaConversation(e({}, { emailIdentique: false }), [NUMERO]), null);
    for (const x of [{ authentifie: false }, { replyToDifferent: true }]) assert.equal(commandeDeLaConversation(e({ expediteur: { ...e().expediteur, ...x } }), [NUMERO]), null);
    assert.equal(commandeDeLaConversation(e({ commandes: {} }), [NUMERO]), null);
  });
  it('n° dans l\'objet seulement : mêmes gardes que plus haut dans le fil (réponse à la notification d\'une ancienne commande)', () => {
    const objet = `Re: Commande ${NUMERO} confirmée`;
    assert.deepEqual(commandeDeLaConversation(e({ objet })), { numero: NUMERO, source: 'conversation' });
    assert.equal(commandeDeLaConversation(e({ objet, autresCommandes: [autre({ creeeIlYaJours: 1 })] })), null, 'une commande plus récente');
    assert.equal(commandeDeLaConversation(e({ objet, historiqueLu: false })), null);
    assert.equal(commandeDeLaConversation(e({ objet }), ['#10001']), null, 'un autre n° plus haut');
    assert.deepEqual(commandeDeLaConversation(e({ objet, messages }), ['#10001']), { numero: NUMERO, source: 'message' }, 'écrit dans le message');
  });
  it('n° d\'avant, autre commande active aussi récente ou de date inconnue, historique non lu : rien ; plus ancienne ou annulée : retenu', () => {
    for (const a of [{ creeeIlYaJours: 1 }, { creeeIlYaJours: 3 }, { creeeIlYaJours: null }]) assert.equal(commandeDeLaConversation(e({ autresCommandes: [autre(a)] }), [NUMERO]), null, JSON.stringify(a));
    assert.equal(commandeDeLaConversation(e({ historiqueLu: false }), [NUMERO]), null);
    assert.equal(commandeDeLaConversation(e({}, { creeeIlYaJours: null }), [NUMERO]), null);
    assert.ok(commandeDeLaConversation(e({ autresCommandes: [autre(), autre({ creeeIlYaJours: 1, etat: 6 })] }), [NUMERO]));
    assert.ok(commandeDeLaConversation(e({ messages, autresCommandes: [autre({ creeeIlYaJours: 1 })] })), 'écrit dans le message : elle parle de celle-là');
  });
});

describe('ancrerCommandeEcrite', () => {
  const sans = faits({ numeroRetenu: null, identiteConfirmee: null, exceptionOrigine: 'fil_humain' });
  it('aucun n° retenu, ou le même en faible : posé', () => {
    for (const f of [sans, { ...sans, numeroRetenu: NUMERO, numeroFaible: true }]) {
      const x = ancrerCommandeEcrite(f, NUMERO);
      assert.deepEqual([x.numeroRetenu, x.numeroFaible, x.identiteConfirmee], [NUMERO, false, true]);
    }
  });
  it('refus du routeur gardé : identité infirmée, n° douteux, autre n° ; rien à poser : inchangé', () => {
    for (const f of [{ ...sans, identiteConfirmee: false }, { ...sans, exceptionOrigine: 'pas_la_plus_recente' }, { ...sans, numeroRetenu: '#10001', numeroFaible: true }, faits()]) assert.equal(ancrerCommandeEcrite(f, NUMERO), f);
    assert.equal(ancrerCommandeEcrite(sans, null), sans);
  });
});

describe('commande_remboursee', () => {
  const recu = '2026-11-10T09:00:00+01:00';
  const FAIT = { remboursement: true, statutFinancier: 'REFUNDED', rembourseLe: '2026-11-06T10:00:00Z' };
  const lus = (c: Partial<CommandeLue>, p: Partial<Entree> = {}) => faitsDisponibles({
    ...entreeAvec(c), messages: [{ texte: 'Quand vais-je être remboursée ?', recuLe: recu }], expediteur: { ...base.entree.expediteur, authentifie: true, replyToDifferent: false }, ...p,
  }, faits());
  it('entièrement remboursée depuis 14 jours au plus : donné', () => {
    assert.ok(lus(FAIT).includes('commande_remboursee'));
    assert.ok(lus({ ...FAIT, rembourseLe: '2026-11-11T10:00:00Z' }).includes('commande_remboursee'), 'remboursée après son message');
  });
  it('partiel, ancien, sans date, autre adresse, expéditrice non authentifiée : jamais', () => {
    for (const c of [{ statutFinancier: 'PARTIALLY_REFUNDED' }, { rembourseLe: '2026-10-20T10:00:00Z' }, { rembourseLe: null }, { rembourseLe: undefined }, { remboursement: false }, { emailIdentique: false }]) {
      assert.equal(lus({ ...FAIT, ...c } as Partial<CommandeLue>).includes('commande_remboursee'), false, JSON.stringify(c));
    }
    assert.equal(lus(FAIT, { expediteur: { ...base.entree.expediteur, authentifie: false } }).includes('commande_remboursee'), false);
  });
  it('commande absente de la lecture de Futurlog (état 0) : jamais dite en préparation', () => {
    assert.equal(lus({ etat: 0, etatsColis: [], expedieeIlYaJours: null }).includes('commande_en_preparation'), false);
    assert.ok(lus({ etat: 25, etatsColis: [25], expedieeIlYaJours: null }).includes('commande_en_preparation'));
  });
  const PHRASE = 'Le remboursement de votre commande a bien été effectué de notre côté. Il apparaît sur votre compte selon les délais de votre banque.';
  const controle = (corps: string, faitsCites: string[], disponibles: string[]) => controlerRedaction({ corps, acte: 'information', faitsCites, disponibles, noms: [] } as Parameters<typeof controlerRedaction>[0]);
  it('la phrase passe avec le fait lu et cité ; sans lui, ou avec un montant ou un délai, refusée', () => {
    const oui = controle(PHRASE, ['commande_remboursee'], ['commande_identifiee', 'commande_remboursee']);
    assert.equal(oui.issue, 'ok', JSON.stringify(oui));
    assert.notEqual(controle(PHRASE, [], ['commande_identifiee', 'commande_remboursee']).issue, 'ok', 'non cité');
    assert.notEqual(controle(PHRASE, ['commande_remboursee'], ['commande_identifiee']).issue, 'ok', 'non lu');
    for (const t of ['Le remboursement de votre commande n° {commande} est validé.', 'Nous avons bien effectué votre remboursement.', 'Nous avons procédé au remboursement.', 'Le remboursement pour cette commande sera effectué.']) {
      assert.deepEqual([controle(t, ['commande_identifiee'], ['commande_identifiee']).issue], ['engagement'], t);
    }
    assert.equal(controle('Nous vérifions le remboursement de votre commande.', [], []).issue, 'ok', 'une vérification reste permise');
    for (const suite of [' Vous recevrez 43,90 €.', ' Il arrivera sous 5 jours.', ' Nous vous remboursons aussi les frais de livraison.']) {
      assert.notEqual(controle(PHRASE + suite, ['commande_remboursee'], ['commande_remboursee']).issue, 'ok', suite);
    }
  });
});
