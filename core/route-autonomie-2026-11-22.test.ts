// Décision de Simon du 2026-11-22 (docs/decisions-delegation.md, « Flux moins retenus ») : les flux existants traitent au lieu de laisser à
// l'équipe. Chemin réel : router() sur une entrée typée ; données synthétiques seulement (n°, textes et noms inventés).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { AutreCommande, CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';
import { lire } from './route/lexiques.ts';
import type { CodesPiece, LecturePieces } from './route/pieces.ts';

const NUMERO = '#15432';
const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
const RECU = '2026-11-10T09:00:00+01:00';

const classifieur = (intention: SortieClassifieur['intention'], p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['passage'], raisonSociale: null, ...p,
});

// Commande en route, mouvement récent daté (T11 si rien ne retient).
function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }], preuveTransporteur: null, creeeIlYaJours: 3,
    expedieeIlYaJours: 1, livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false,
    remboursement: false, annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: false, lignes: null,
    casEnregistre: false, emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}
// Commande livrée (erreur de préparation : T4 si rien ne retient).
const LIVREE: Partial<CommandeLue> = { etat: 90, etatsColis: [90], expedieeIlYaJours: 4, livreeIlYaJours: 2, immobileJO: null, changementEtatDate: false };

interface Options {
  intention?: SortieClassifieur['intention'];
  a?: Partial<SortieClassifieur>;
  b?: Partial<SortieClassifieur>;
  canal?: Entree['canal'];
  categorie?: string | null;
  commande?: Partial<CommandeLue> | null;
  autres?: AutreCommande[];
  entree?: (e: Entree) => void;
}

function decider(texte: string, o: Options = {}): Sortie {
  const intention = o.intention ?? 'suivi_colis';
  const passage = texte.split('\n').reduce((a, b) => (b.length > a.length ? b : a)).slice(0, 30).trim();
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: o.canal ?? 'email', categorie: o.categorie === undefined ? null : o.categorie, objet: '',
    messages: [{ texte, recuLe: RECU }], texteMasque: '', piecesJointes: 0, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: classifieur(intention, { passages: [passage], ...o.a }), B: classifieur(intention, { passages: [passage], ...o.b }),
    commandes: o.commande === null ? {} : { [NUMERO]: commande(o.commande ?? {}) },
    autresCommandes: o.autres ?? [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
  o.entree?.(e);
  return router(e);
}

const code = (s: Sortie): string => `${s.route}/${s.codeMessage ?? '-'}/${s.motif}`;
const manque = (m: 'objet_de_la_demande' | 'produit_concerne' | 'numero_commande') => ({ precisionRequise: { manque: m } });
const AUTRE = (c: Partial<AutreCommande> = {}): AutreCommande => ({
  numero: '#15000', etat: 40, colise: false, creeeIlYaJours: 6, expedieeIlYaJours: 4, livreeIlYaJours: null, creeeLe: '2026-11-04T09:00:00+01:00', ...c,
});

// --- Point 1 : même lecture, un seul manque déclaré ------------------------------------------------------------------------------------------
describe('2026-11-22, point 1 : A = B, un seul manque déclaré, la route continue', () => {
  const SUIVI = 'Bonjour, où en est ma commande #15432 ? Merci beaucoup.';
  const ERREUR = "Bonjour, j'ai reçu le mauvais produit dans ma commande #15432, ce n'est pas la teinte commandée.";
  const n = { numero: '15432' };

  it('suivi_colis : T11 comme sans manque (A ou B), trace au diagnostic', () => {
    for (const cote of ['a', 'b'] as const) {
      const s = decider(SUIVI, { a: { ...n, ...(cote === 'a' ? manque('objet_de_la_demande') : {}) }, b: { ...n, ...(cote === 'b' ? manque('objet_de_la_demande') : {}) } });
      assert.equal(code(s), 'modele_brow_x/T11/colis_en_acheminement', cote);
      assert.deepEqual(s.diagnostic.concordance, ['precision_divergente']);
    }
    assert.equal(decider(SUIVI, { a: n, b: n }).diagnostic.concordance, undefined);
  });
  it('erreur_preparation : T4 (avant : precision_divergente)', () => {
    const s = decider(ERREUR, { intention: 'erreur_preparation', commande: LIVREE, a: { ...n, ...manque('produit_concerne') }, b: n });
    assert.equal(code(s), 'flux_3/T4/erreur_preparation_justificatifs');
  });
  it('REMBOURSEMENT-ERREUR-1215 : erreur_preparation avec remboursement demandé : T4 en ombre (route du jour l\'exception)', () => {
    const texte = "Bonjour, j'ai reçu le mauvais produit dans ma commande #15432, je souhaite être remboursée.";
    const s = decider(texte, { intention: 'erreur_preparation', commande: LIVREE, a: { ...n, ...manque('produit_concerne') }, b: n });
    assert.equal(code(s), 'flux_3/T4/erreur_preparation_justificatifs');
    assert.equal(s.routeAujourdhui, 'exception');
    assert.deepEqual(s.diagnostic.concordance, ['precision_divergente', 'remboursement_erreur_preparation']);
    const sans = decider(texte, { intention: 'erreur_preparation', commande: LIVREE, a: n, b: n });
    assert.equal(code(sans), 'flux_3/T4/erreur_preparation_justificatifs', 'témoin : sans précision, T4 comme avant');
    const autre = decider(texte, { intention: 'produit_defectueux', commande: LIVREE, a: { ...n, ...manque('produit_concerne') }, b: n });
    assert.equal(autre.motif, 'precision_divergente', 'les autres intentions gardent la règle d\'avant');
  });
  it('livre_non_recu sans n° : T6 (les gardes de faits du flux 4 décident)', () => {
    const s = decider("Bonjour, le suivi indique livré mais je n'ai rien reçu.", { intention: 'livre_non_recu', commande: null, a: manque('numero_commande') });
    assert.equal(code(s), 'modele_brow_x/T6/e_mail_a_numero_absent');
  });
  it('suivi sans n° : la garde numero_absent décide (T9 numero_commande, doute numero_absent)', () => {
    const s = decider('Bonjour, où en est ma commande ? Merci beaucoup.', { commande: null, a: manque('objet_de_la_demande') });
    assert.equal(code(s), 'modele_brow_x/T9/t9_precision');
    assert.equal(s.variante, 'numero_commande');
    assert.match(s.regle, /numero_absent/);
  });
  it('intentions différentes : inchangé (precision_divergente, ou T9 du doute)', () => {
    const s = decider(ERREUR, { intention: 'erreur_preparation', commande: LIVREE, a: { ...n, ...manque('produit_concerne') }, b: { ...n, intention: 'autre_sav' } });
    assert.equal(code(s), 'exception/-/precision_divergente');
    const t9 = decider(SUIVI, { a: { ...n, ...manque('objet_de_la_demande') }, b: { ...n, intention: 'autre_sav' } });
    assert.equal(code(t9), 'modele_brow_x/T9/t9_precision');
    assert.match(t9.regle, /precision_divergente/);
  });
  it('sous-types lus différents, sans_demande, demande d\'argent : la règle d\'avant', () => {
    const st = decider(ERREUR, { intention: 'erreur_preparation', commande: LIVREE, a: { ...n, ...manque('produit_concerne'), sousType: 'colis_vide' }, b: n });
    assert.equal(st.motif, 'precision_divergente');
    const sd = decider('Bonjour, voilà pour information, bonne journée à toute l\'équipe.', { intention: 'sans_demande', commande: null, a: manque('objet_de_la_demande') });
    assert.equal(sd.motif, 'precision_divergente');
    const argent = decider('Bonjour, je souhaiterais être remboursée des frais de livraison de ma commande #15432.', { intention: 'retractation', commande: LIVREE, a: { ...n, ...manque('objet_de_la_demande') }, b: n });
    assert.notEqual(argent.route, 'flux_2');
    assert.equal(argent.diagnostic.concordance, undefined);
  });
});

// --- Point 2 : autre_sav contre hors_perimetre -----------------------------------------------------------------------------------------------
describe('2026-11-22, point 2 : autre_sav contre hors_perimetre, lecture retenue autre_sav', () => {
  const BOUTIQUE = 'Bonjour ! Je souhaiterais savoir si vous avez une boutique physique en France où il est possible d\'acheter les produits Brow.X directement sur place.';
  const faq = (a: SortieClassifieur['intention'], b: SortieClassifieur['intention'], categorie = 'Autre demande') =>
    decider(BOUTIQUE, { intention: a, b: { intention: b }, canal: 'formulaire', categorie, commande: null });

  it('dans les deux sens : T21 (avant : divergence_ab), trace au diagnostic', () => {
    for (const [a, b] of [['autre_sav', 'hors_perimetre'], ['hors_perimetre', 'autre_sav']] as const) {
      const s = faq(a, b);
      assert.equal(code(s), 'modele_brow_x/T21/boutique_physique', `${a}/${b}`);
      assert.deepEqual(s.diagnostic.concordance, ['autre_sav_hors_perimetre']);
    }
  });
  it('catégorie Partenariat : divergence_ab (T18 garde sa règle, A = B hors_perimetre)', () => {
    assert.equal(faq('autre_sav', 'hors_perimetre', 'Partenariat / Collaboration').motif, 'divergence_ab');
  });
  it('toute autre divergence reste divergence_ab (autre_sav contre facture)', () => {
    assert.equal(faq('autre_sav', 'facture').motif, 'divergence_ab');
  });
});

// --- Point 3 : n° cité par un seul classifieur -----------------------------------------------------------------------------------------------
describe('2026-11-22, point 3 : n° d\'un seul classifieur égal au n° strict du routeur', () => {
  const SUIVI = 'Bonjour, où en est ma commande #15432 ? Merci beaucoup.';
  it('A seul ou B seul cite le n° que l\'extracteur strict retient : T11, trace au diagnostic', () => {
    for (const [a, b] of [['15432', null], [null, '15432']] as const) {
      const s = decider(SUIVI, { a: { numero: a }, b: { numero: b } });
      assert.equal(code(s), 'modele_brow_x/T11/colis_en_acheminement', `${a}/${b}`);
      assert.deepEqual(s.diagnostic.concordance, ['numero_un_seul']);
    }
  });
  it('n° absent du texte, autre n° dans le texte, deux n° différents : divergence_numero_ab', () => {
    assert.equal(decider('Bonjour, où en est ma commande ? Merci beaucoup.', { a: { numero: '15432' } }).motif, 'divergence_numero_ab');
    assert.equal(decider(SUIVI, { a: { numero: '15499' } }).motif, 'divergence_numero_ab');
    assert.equal(decider(SUIVI, { b: { numero: '15499' } }).motif, 'divergence_numero_ab');
    assert.equal(decider(SUIVI, { a: { numero: '15432' }, b: { numero: '15433' } }).motif, 'divergence_numero_ab');
    // Deux n° stricts dans le texte : l'extracteur n'en retient pas un seul.
    assert.equal(decider('Bonjour, où en sont ma commande #15432 et ma commande #15433 ?', { a: { numero: '15432' } }).motif, 'divergence_numero_ab');
  });
  it('aucun classifieur ne cite le n° que le code retient : ecart_numero_schema_code, inchangé', () => {
    assert.equal(decider(SUIVI).motif, 'ecart_numero_schema_code');
  });
});

// --- Point 4 : pièce non demandée, réponses d'information ------------------------------------------------------------------------------------
describe('2026-11-22, point 4 : pièce non demandée, T15 et T19 à T22 ouvrables', () => {
  const BOUTIQUE = 'Bonjour ! Je souhaiterais savoir si vous avez une boutique physique en France où il est possible d\'acheter les produits Brow.X directement sur place.';
  const piece = (p: Partial<CodesPiece>): CodesPiece => ({
    type_piece: 'capture_ecran', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet',
    code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet',
    nom_concordant: 'sans_objet', ...p,
  });
  const lues = (c: CodesPiece): LecturePieces => ({ lues: [{ rang: 1, format: 'jpeg', codes: c }], nonLue: null });
  const avecPiece = (pieces?: LecturePieces) => decider(BOUTIQUE, {
    intention: 'autre_sav', canal: 'formulaire', categorie: 'Autre demande', commande: null,
    entree: (e) => { e.piecesJointes = 1; e.lecturePieces = true; if (pieces !== undefined) e.pieces = pieces; },
  });

  it('T21 : pièce non lue, pieces_a_lire (avant : piece_jointe_inattendue sans lecture)', () => {
    const s = avecPiece();
    assert.equal(s.motif, 'pieces_a_lire');
    assert.equal(s.diagnostic.texteInattendu?.codeMessage, 'T21');
  });
  it('pièce lue neutre (capture d\'écran) : la route du texte passe, T21', () => {
    const s = avecPiece(lues(piece({})));
    assert.equal(code(s), 'modele_brow_x/T21/boutique_physique');
    assert.equal(s.diagnostic.sousRaisonPieces, 'inattendues_neutres');
  });
  it('vetos inchangés : photo du produit (contradiction), consigne lue', () => {
    const photo = avecPiece(lues(piece({ type_piece: 'photo_produit', produit_visible: true })));
    assert.equal(photo.motif, 'piece_jointe_inattendue');
    assert.equal(photo.diagnostic.sousRaisonPieces, 'veto_contradiction');
    assert.equal(avecPiece(lues(piece({ instruction_detectee: true }))).motif, 'consigne_ia');
  });
});

// --- Point 5 : veto_t9 scindé, vocabulaire élargi --------------------------------------------------------------------------------------------
describe('2026-11-22, point 5 : veto_t9_signal et veto_t9_vocabulaire', () => {
  // Deux manques identiques, suivi : T9 si les portes passent.
  const t9 = (texte: string, o: Options = {}) => decider(texte, { commande: null, a: manque('objet_de_la_demande'), b: manque('objet_de_la_demande'), ...o });

  it('mots outils et génériques admis : T9 (avant : veto_t9)', () => {
    for (const t of [
      'Bonjour, je voudrais savoir pour ma commande, je n\'ai pas de nouvelles, merci.',
      'Bonjour, j\'ai une question sur le suivi de ma commande, pouvez-vous m\'aider ? Merci.',
      'Bonjour, avez-vous des informations sur la livraison de ma commande ? Merci beaucoup.',
    ]) assert.equal(code(t9(t)), 'modele_brow_x/T9/t9_precision', t);
  });
  it('mot d\'argent hors lexique, lieu, autre mot hors liste : veto_t9_vocabulaire, jamais T9', () => {
    for (const t of [
      'Bonjour, je voudrais savoir pour le montant de ma commande, merci.',
      'Bonjour, pouvez-vous recréditer ma commande, merci.',
      'Bonjour, je voudrais une compensation pour ma commande, merci.',
      'Bonjour, je voudrais savoir pour ma commande à Bordeaux, merci.',
    ]) {
      const s = t9(t);
      assert.notEqual(s.codeMessage, 'T9', t);
      assert.equal(s.motif, 'veto_t9_vocabulaire', t);
    }
  });
  it('signal de R8 ou deux familles : veto_t9_signal', () => {
    assert.equal(t9('Bonjour, je voudrais savoir pour ma commande, merci.', { a: { ...manque('objet_de_la_demande'), signaux: ['autre_commande'] } }).motif, 'veto_t9_signal');
    assert.equal(t9('Bonjour, je me suis trompée et je n\'ai pas reçu ma commande, merci.').motif, 'veto_t9_signal');
  });
});

// --- Point 6 : « litige » n'est plus une menace ----------------------------------------------------------------------------------------------
describe('2026-11-22, point 6 : « litige » n\'est pas une menace', () => {
  it('ouvrir ou suivre un litige (transporteur, PayPal, banque) : plus menace, au lexique comme au routeur', () => {
    for (const t of [
      'Bonjour, j\'ai ouvert un litige PayPal pour ma commande #15432, où en est-elle ? Merci.',
      'Bonjour, le transporteur a ouvert un litige pour ma commande #15432, où en est-elle ?',
      'Bonjour, je suis le litige avec ma banque, où en est ma commande #15432 ?',
    ]) {
      assert.equal(lire(t).menace, false, t);
      assert.notEqual(decider(t, { a: { numero: '15432' }, b: { numero: '15432' } }).motif, 'menace', t);
    }
  });
  // Signalements (Simon, 2026-11-24) : une vraie menace n'arrête plus le routeur (plus d'exception `menace`) ; elle est lue et posée au diagnostic
  // (`signalement`), le passage marque le dossier urgent et fusionne l'accusé (core/signalement.ts).
  it('une vraie menace est lue comme signalement, jamais une exception `menace` (avocat, mise en demeure ; opposition bancaire : paiement contesté)', () => {
    for (const [t, attendu] of [
      ['Bonjour, mon avocat va vous contacter pour ma commande #15432.', 'menace'],
      ['Bonjour, ceci est une mise en demeure pour ma commande #15432.', 'menace'],
      ['Bonjour, je vais faire opposition bancaire pour ma commande #15432.', 'paiement_conteste'],
    ] as const) {
      const s = decider(t, { a: { numero: '15432' }, b: { numero: '15432' } });
      assert.notEqual(s.motif, 'menace', t);
      assert.equal(s.diagnostic.signalement, attendu, t);
    }
  });
});

// --- Point 7 : date citée dans un suivi ------------------------------------------------------------------------------------------------------
describe('2026-11-22, point 7 : une date sans enjeu ne retient plus la réponse de suivi', () => {
  const n = { a: { numero: '15432' }, b: { numero: '15432' } };
  const COMMANDEE = 'Bonjour, j\'ai commandé il y a dix jours, où en est ma commande #15432 ? Merci.';

  it('date de commande incompatible, n° écrit, aucune autre commande active : T11 (avant : reference_temporelle_incompatible)', () => {
    assert.equal(code(decider(COMMANDEE, n)), 'modele_brow_x/T11/colis_en_acheminement');
    // Une autre commande annulée ne compte pas.
    assert.equal(code(decider(COMMANDEE, { ...n, autres: [AUTRE({ etat: 6 })] })), 'modele_brow_x/T11/colis_en_acheminement');
  });
  it('une autre commande active, ou une date d\'expédition incompatible : reference_temporelle_incompatible, inchangé', () => {
    assert.equal(decider(COMMANDEE, { ...n, autres: [AUTRE()] }).motif, 'reference_temporelle_incompatible');
    assert.equal(decider('Bonjour, ma commande #15432 a été expédiée il y a dix jours, où en est-elle ?', n).motif, 'reference_temporelle_incompatible');
  });
  it('date étrangère : levée au n° écrit sans autre commande ; gardée avec « delivered » ou une autre commande active', () => {
    const en = { a: { numero: '15432', langue: 'en' }, b: { numero: '15432', langue: 'en' } };
    const lundi = 'Hello, where is my order #15432 please? I placed it on Monday, thank you.';
    assert.equal(code(decider(lundi, en)), 'modele_brow_x/T11/colis_en_acheminement');
    assert.equal(decider(lundi, { ...en, autres: [AUTRE()] }).motif, 'reference_temporelle_non_verifiee');
    assert.equal(decider('Hello, where is my order #15432? The tracking said delivered yesterday.', en).motif, 'reference_temporelle_non_verifiee');
  });
});
