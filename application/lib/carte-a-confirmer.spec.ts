// Carte de « À confirmer » (lib/carte-a-confirmer.ts) : ce que la cliente et Futurlog ont écrit, ce que le service a promis, les faits, la décision et son bouton. Textes fictifs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MessageGmail } from '../../connectors/gmail.ts';
import { GESTES_CONSEILLES } from '../../core/reponse-prete.ts';
import { decider, extrait, faitsDeLaCarte, messageDeFuturlog, messageDeLaCliente, parGroupe, promesse } from './carte-a-confirmer.ts';
import type { EntreesDecision, EntreesFaits } from './carte-a-confirmer.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { A_CONFIRMER } from './vocabulaire-equipe.ts';
import { A_DECIDER } from './vocabulaire-synthese.ts';

const BOITE = 'sav@example.test';
const M = new Date('2026-12-25T21:00:00Z');
const jours = (n: number): Date => new Date(M.getTime() - n * 86_400_000);
const message = (p: Partial<MessageGmail>): MessageGmail => ({
  id: 'm', labelIds: ['INBOX'], date: 1, entetes: {}, de: { nom: 'Cliente Exemple', adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 'Ma commande', texte: '', piecesJointes: false, ...p,
});
const formulaire = (objet: string, texte: string): MessageGmail => message({ de: { nom: 'Boutique', adresse: 'mailer@shopify.com' }, repondreA: { nom: 'Cliente', adresse: 'cliente@exemple.test' }, objet, texte });
const lire = (m: MessageGmail): string | null => messageDeLaCliente(m, BOITE);
const SANS_COORDONNEES = /@|\d{2}[ .]\d{2}[ .]\d{2}|\+\d|\d{9}/;

describe('ce que la cliente a écrit', () => {
  it('formulaire français, anglais et espagnol : le seul message, sans en-tête, e-mail ni téléphone', () => {
    const cas: [string, string, string][] = [
      ['Nouveau message de client le 20 décembre', 'Vous avez reçu un nouveau message du formulaire de contact de votre boutique en ligne.\n\nIndicatif de pays:\nFR\n\nNom:\nCliente Exemple\n\nE-mail:\ncliente@exemple.test\n\nTelephone:\n06 00 00 00 11\n\nNuméro De Commande #:\n#15400\n\nQuel Est Le Sujet De Votre Demande ?:\nProduit manquant ou erreur de commande\n\nMessage:\nBonjour, il me manque un flacon. Rappelez-moi au 06 00 00 00 11.', 'Il me manque un flacon. Rappelez-moi au [téléphone].'],
      ['New customer message on December 20', 'You received a new message from your online store\'s contact form.\n\nCountry Code:\nGB\n\nName:\nClient Sample\n\nEmail:\nclient@example.test\n\nPhone:\n+44 7700 900123\n\nBody:\nHi, I typed the wrong pick-up point. Write to client@example.test', 'I typed the wrong pick-up point. Write to [e-mail]'],
      ['Nuevo mensaje de cliente', 'Has recibido un nuevo mensaje del formulario de contacto de tu tienda online.\n\nCódigo de país:\nES\n\nNombre:\nClienta Ejemplo\n\nCorreo electrónico:\nclienta@ejemplo.test\n\nTeléfono:\n+34 600 000 011\n\nMensaje:\nHola, el bote llegó roto. Mi teléfono es 600 000 011.', 'El bote llegó roto. Mi teléfono es [téléphone].'],
    ];
    for (const [objet, corps, attendu] of cas) {
      assert.equal(lire(formulaire(objet, corps)), attendu);
      assert.doesNotMatch(lire(formulaire(objet, corps))!, SANS_COORDONNEES);
    }
  });
  it('formulaire illisible, transféré sans ses champs, ou message de Futurlog : rien, jamais le corps brut', () => {
    assert.equal(lire(formulaire('Nouveau message de client', 'Vous avez reçu un nouveau message.\n\nNom:\nCliente Exemple\n\nTelephone:\n06 00 00 00 11')), null);
    assert.equal(lire(message({ texte: 'Vous avez reçu un nouveau message du formulaire de contact de votre boutique en ligne.\nNom : Cliente Exemple' })), null);
    assert.equal(lire(message({ de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' }, texte: 'Le colis est perdu.' })), null);
  });
  it('réponse au-dessus d’un formulaire cité : ce qu’elle vient d’écrire, jamais l’ancien champ Message ; parler du formulaire n’efface rien', () => {
    const cite = 'Nom:\nCliente Exemple\n\nE-mail:\ncliente@exemple.test\n\nMessage:\nMon premier message.';
    assert.equal(lire(message({ texte: `Toujours pas de réponse ?\n\nDe : Boutique <sav@example.test>\nEnvoyé : mardi 22 décembre 2026 10:00\nÀ : Cliente <cliente@exemple.test>\nObjet : Nouveau message de client\n\n${cite}` })), 'Toujours pas de réponse ?');
    assert.equal(lire(message({ texte: 'Hi, I already wrote through your contact form last week.' })), 'I already wrote through your contact form last week.');
    assert.equal(lire(message({ texte: `Vous avez reçu un nouveau message du formulaire de contact de votre boutique en ligne.\n\n${cite}` })), 'Mon premier message.');
  });
  it('e-mail libre : ni salutation, ni citation, ni pied de messagerie, ni signature téléphonique ; un n° de commande ou de suivi reste', () => {
    assert.equal(lire(message({ texte: 'Bonjour,\nJe n’ai rien reçu pour la commande #15400.\nCliente\n06 00 00 00 12\n\nEnvoyé depuis Yahoo Mail pour iPhone\n\nLe 20 déc. 2026 à 10:00, Boutique <sav@example.test> a écrit :\n> Votre commande est partie.' })), 'Je n’ai rien reçu pour la commande #15400. Cliente');
    assert.equal(lire(message({ texte: 'Suivi 6A12345678901, où est-il ?' })), 'Suivi 6A12345678901, où est-il ?');
    assert.equal(lire(message({ texte: 'Il me faut la facture. Bien cordialement, Cliente Exemple' })), 'Il me faut la facture.');
    for (const vide of ['', 'Bonjour,', '06 00 00 00 12']) assert.equal(lire(message({ texte: vide })), null, vide);
  });
});

describe('ce que Futurlog a écrit', () => {
  it('sans salutation, signature, Markdown ni lien d’image', () => {
    assert.equal(messageDeFuturlog('Bonjour Myriam,\n\n**Nous avons contrôlé le stock** : l’erreur vient de nous.\n\n- Souhaitez-vous un [renvoi](https://exemple.test/x) ?\n\nBien cordialement,\nEquipe Supply Chain et Support Client'),
      'Nous avons contrôlé le stock : l’erreur vient de nous. Souhaitez-vous un renvoi ?');
    assert.equal(messageDeFuturlog('Bonjour,\n\nBien cordialement,\nEquipe Supply Chain'), null);
  });
  it('« Bonjour » suivi d’une phrase : la phrase reste entière', () => {
    assert.equal(messageDeFuturlog('Bonjour le colis est retrouvé.'), 'Bonjour le colis est retrouvé.');
  });
});

describe('extraits et promesse', () => {
  it('coupé à une phrase ou à un mot ; le texte entier n’est gardé que s’il manque quelque chose', () => {
    assert.deepEqual(extrait('Court.'), { court: 'Court.', entier: null });
    const long = `${'Une phrase de taille moyenne pour voir. '.repeat(8)}Fin.`;
    assert.match(extrait(long).court, /pour voir\.$/);
    assert.equal(extrait(long).entier, long);
    const mots = 'mot '.repeat(90).trim();
    assert.match(extrait(mots).court, /mot…$/);
  });
  it('les phrases qui annoncent une suite, sans les politesses ; sinon le début de la réponse', () => {
    const texte = 'Nous vous remercions pour votre message. Votre commande est importante. Nous vérifions la réception de votre retour. Nous restons à votre disposition.';
    assert.deepEqual(promesse(texte), { court: 'Nous vérifions la réception de votre retour.', entier: texte, promis: true });
    assert.deepEqual(promesse('Voici votre facture.'), { court: 'Voici votre facture.', entier: null, promis: false });
  });
});

describe('faits de la carte', () => {
  const vide: EntreesFaits = { commande: '#15400', commandeLe: null, produits: [], observation: null, etat: null, retours: [], reclamation: null, tickets: [], ecritLe: null, dejaFait: [], photos: 0 };
  const observation = (etat: number, depuis: number, vue = 0) => ({ commande: '#15400', etat, etatDepuis: jours(depuis), derniereVue: jours(vue), livreeVue: null });
  it('rien de connu, avec ou sans commande : aucun fait, aucune phrase d’absence', () => {
    assert.deepEqual(faitsDeLaCarte(vide, M), []);
    assert.deepEqual(faitsDeLaCarte({ ...vide, commande: null }, M), []);
  });
  it('produits, colis, retour, réclamation, déjà fait, photos : une étiquette chacun, ce qui presse d’abord', () => {
    const f = faitsDeLaCarte({
      ...vide, commandeLe: jours(12), produits: [{ titre: 'Teinture brun', quantite: 2 }, { titre: 'Pinceau', quantite: 1 }], observation: observation(55, 8),
      retours: [{ annonceLe: jours(4), revenuLe: jours(2) }], reclamation: { ticket: '482913', creeLe: jours(3), resolue: false, citee: false }, dejaFait: [{ texte: 'Renvoi créé', le: jours(1) }], photos: 2,
    }, M);
    assert.deepEqual(f.map((x) => x.texte), ['Pas de mouvement depuis 8 jours', 'Commande du 13 décembre', '2\u00a0× Teinture brun, 1\u00a0× Pinceau', 'Retour revenu à l’entrepôt le 23 décembre', 'Réclamation n°\u00a0482913, ouverte le 22 décembre', 'Renvoi créé le 24 décembre', '2 photos ou vidéos reçues']);
    assert.deepEqual(f.filter((x) => x.alerte).map((x) => x.cle), ['colis']);
  });
  it('livré : la livraison seule ; en préparation : dit ; état trop ancien : tu', () => {
    const texte = (e: Partial<EntreesFaits>) => faitsDeLaCarte({ ...vide, ...e }, M).map((x) => x.texte);
    assert.deepEqual(texte({ observation: observation(90, 3), etat: { commande: '#15400', vuLe: M, expeditions: [{ etat: null, codeEtat: 90, colis: [{ transporteur: 'COL_EXP', numeroSuivi: 'X', etat: null, codeEtat: 90, dateExpedition: '2026-12-20' }] }] } }), ['Colis livré selon Futurlog, vu le 22 décembre']);
    assert.deepEqual(texte({ observation: observation(25, 1) }), ['Commande en préparation chez Futurlog']);
    assert.deepEqual(texte({ observation: observation(25, 9, 8) }), []);
  });
  it('au-delà de trois produits, le reste est compté', () => {
    const produits = ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq'].map((titre) => ({ titre, quantite: 2 }));
    assert.match(faitsDeLaCarte({ ...vide, produits }, M)[0]!.texte, /Trois et 4 autres articles$/);
  });
});

describe('la décision et son bouton', () => {
  const base: EntreesDecision = { quoi: 'geste', preuve: null, sansPiece: false, futurlog: null, mailFuturlog: false, commande: '#15400', gestes: [], sujet: null, montantRembourse: null, rembourse: false, reponse: {}, filId: 'fil', lienShopify: true };
  const d = (p: Partial<EntreesDecision>) => { const x = decider({ ...base, ...p }); return [x.phrase, x.principal, x.groupe]; };
  const D = A_CONFIRMER.decision;
  it('Futurlog a écrit : preuves, question, nouvelle, accusé ; avant tout geste conseillé', () => {
    const f = (texte: string | null) => ({ quoi: 'futurlog' as const, futurlog: { texte } });
    assert.deepEqual(d({ ...f('Avez-vous une photo du colis ?'), preuve: 'photos' }), [D.photos, 'futurlog', 'futurlog']);
    assert.deepEqual(d({ ...f('Avez-vous une photo du colis ?'), preuve: 'photos', sansPiece: true }), [D.demanderPhotos, 'repondre', 'futurlog']);
    assert.deepEqual(d({ ...f('Une attestation.'), preuve: 'attestation' }), [D.attestation, 'futurlog', 'futurlog']);
    assert.deepEqual(d(f('Souhaitez-vous un renvoi ?')), [D.questionFuturlog, 'futurlog', 'futurlog']);
    assert.deepEqual(d(f('Le colis a été retrouvé et remis en livraison ce matin.')), [D.futurlog.nouvelle, 'futurlog', 'futurlog']);
    assert.deepEqual(d(f('Je fais la demande et je reviens vers vous.')), [D.futurlog.accuse, 'futurlog', 'futurlog']);
    assert.deepEqual(d(f('Le colis est perdu.')), [D.futurlog.equipe, 'futurlog', 'futurlog']);
    assert.deepEqual(d(f('Le colis est pris en charge par le transporteur.')), [D.futurlog.interne, 'futurlog', 'futurlog']);
    assert.deepEqual(d(f(null)), [D.lireFuturlog, 'futurlog', 'futurlog']);
    assert.deepEqual(d({ ...f('Souhaitez-vous un renvoi ?'), quoi: 'geste', gestes: ['remboursement'] })[1], 'futurlog');
    for (const futurlog of [null, { texte: 'Le colis repart.' }]) assert.deepEqual(d({ mailFuturlog: true, futurlog }), [D.mailFuturlog, 'ouvrir', 'futurlog']);
  });
  it('gestes conseillés : le premier à faire donne le bouton', () => {
    assert.deepEqual(d({ gestes: ['remboursement'] }), [D.rembourserOuNon, 'rembourser', 'argent']);
    assert.deepEqual(d({ gestes: ['remboursement'], commande: null, lienShopify: false }), [D.rembourserOuNon, 'repondre', 'argent']);
    assert.deepEqual(d({ gestes: ['remboursement', 'renvoi'] }), ['Choisir : rembourser la cliente ou renvoyer le produit', 'rembourser', 'argent']);
    assert.deepEqual(d({ gestes: ['ticket_transporteur', 'renvoi'] }), ['À faire : ouvrir ou relancer la réclamation chez Futurlog et renvoyer le produit', 'reclamation', 'colis']);
    assert.deepEqual(d({ gestes: ['modification_adresse'] }), ['Changer l’adresse ou le point relais', 'shopify', 'colis']);
    assert.deepEqual(d({ gestes: ['modification_adresse'], lienShopify: false })[1], 'repondre');
    assert.deepEqual(d({ gestes: ['facture'] }), ['Envoyer la facture', 'repondre', 'suite']);
  });
  it('remboursement déjà fait : le dire ; sujet seul, rien du tout, sans conversation', () => {
    assert.deepEqual(d({ rembourse: true, montantRembourse: '29,90 €' }), ['Dire à la cliente que ses 29,90 € sont remboursés', 'repondre', 'argent']);
    assert.deepEqual(d({ sujet: 'suivi_retour' }), ['Vérifier le retour, puis décider du remboursement', 'repondre', 'argent']);
    assert.deepEqual(d({}), [D.tenir, 'repondre', 'suite']);
    assert.deepEqual(d({ reponse: null, filId: null }), [D.lire, 'ouvrir', 'suite']);
  });
  it('aucune phrase ne porte un mot interdit, un tiret cadratin ni un point final ; chaque geste conseillé a la sienne', () => {
    const phrases = [
      ...GESTES_CONSEILLES.flatMap((g) => [d({ gestes: [g] })[0]!, d({ gestes: [g, 'remboursement', 'renvoi'] })[0]!]), ...Object.keys(A_DECIDER).map((sujet) => d({ sujet })[0]!),
      ...Object.values(D.futurlog), D.photos, D.attestation, D.demanderPhotos, D.demanderAttestation, D.mailFuturlog, D.tenir, D.lire, D.direRemboursement(null),
    ];
    for (const p of phrases) {
      assert.deepEqual(trouverMotsInterdits(p), [], p);
      assert.doesNotMatch(p, /\u2014|\.$|undefined/, p);
    }
  });
  it('groupes : ordre fixe, vides absents, la plus longue attente d’abord', () => {
    const x = [{ id: 1, g: 'suite', depuis: jours(1) }, { id: 2, g: 'futurlog', depuis: jours(1) }, { id: 3, g: 'futurlog', depuis: jours(5) }] as const;
    assert.deepEqual(parGroupe(x, (y) => y.g).map((y) => [y.groupe, y.demandes.map((z) => z.id)]), [['futurlog', [3, 2]], ['suite', [1]]]);
  });
});
