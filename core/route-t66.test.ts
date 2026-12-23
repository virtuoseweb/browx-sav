// Lot conversation L2, T66 « Où en est ma réclamation » (h12/auto-conversation.md D-C4, D-C5, §6 tests 11 à 14 ; série 5, décision 11).
// Chemin réel : jobs/entree.ts analyserFil puis construireEntree, puis router. Données fictives (domaines .test et .example, n° inventés).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { SANS_ETAT_STOCKE, analyserFil, construireEntree, nosEnvois } from '../jobs/entree.ts';
import type { EtatStocke, FilAnalyse, ParametresEntree } from '../jobs/entree.ts';
import { router } from './route.ts';
import type { CommandeLue, ReclamationLue, Sortie, SortieClassifieur } from './route.ts';
import { rendreMessage } from './modeles.ts';

const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const NUMERO = '#15400';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const AR = 'mx.google.com;\r\n dkim=pass header.i=@exemple.test header.s=s1 header.b=AbCd;\r\n spf=pass smtp.mailfrom=cliente@exemple.test;\r\n ' +
  'dmarc=pass (p=NONE) header.from=exemple.test';
const TEXTE = 'Bonjour, avez-vous des nouvelles de ma commande 15400 ? Merci';
const PASSAGE = 'avez-vous des nouvelles de ma commande 15400';

let n = 0;
function msg(p: { id?: string; de?: string; texte?: string; date?: string } = {}): MessageGmail {
  const de = p.de ?? CLIENTE;
  return {
    id: p.id ?? `t66m${++n}`, labelIds: [], date: Date.parse(p.date ?? '2026-11-10T08:00:00Z'), entetes: de === CLIENTE ? { 'authentication-results': AR } : {},
    de: { nom: de === CLIENTE ? 'Camille Fictive' : '', adresse: de }, repondreA: null, a: [], objet: 'Re: Votre commande', texte: p.texte ?? TEXTE, piecesJointes: false,
  };
}
// `memeFil` : notre envoi (reconnu) précède la réponse dans le fil ; sinon, un fil neuf de la cliente.
function filDe(memeFil: boolean, texte = TEXTE): FilAnalyse {
  const f: FilGmail = { id: memeFil ? 'fil-t2' : 'fil-neuf', messages: [...(memeFil ? [msg({ id: 'nous', de: BOITE, date: '2026-11-05T08:00:00Z', texte: 'Notre réponse.' })] : []), msg({ texte })] };
  const a = analyserFil(f, BOITE, nosEnvois({ messageIds: [], gmailIds: ['nous'] }));
  assert.equal(a.type, 'retenu');
  return (a as { fil: FilAnalyse }).fil;
}
const classe = (intention: SortieClassifieur['intention'], p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: '15400', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [],
  passages: [PASSAGE], raisonSociale: null, ...p,
});
function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 9, changementEtatDate: true, colisSuivi: [], preuveTransporteur: true, creeeIlYaJours: 12, creeeIlYaJO: 8, expedieeIlYaJours: 11,
    livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: false, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: 'Camille', ...p,
  };
}
const F1: ReclamationLue = { code: 'F1', mailDepuis: false, t66Envoye: false };

interface Cas extends Partial<Omit<ParametresEntree, 'stocke'>> { stocke?: Partial<EtatStocke>; memeFil?: boolean; texte?: string; reclamation?: ReclamationLue | null; ab?: SortieClassifieur }
function decider(o: Cas = {}): Sortie {
  const { stocke, memeFil = true, texte, reclamation = F1, ab = classe('suivi_colis'), ...reste } = o;
  return router(construireEntree({
    fil: filDe(memeFil, texte), maintenant: MAINTENANT, passage: '11h', rang: 1, A: ab, B: ab, commandes: { [NUMERO]: commande() }, autresCommandes: [],
    doublons: { autresFils: 0, elu: true }, numerosConnusBase: [], ...reste,
    stocke: {
      ...SANS_ETAT_STOCKE, ...(memeFil ? { modeleDejaEnvoye: 'T2' } : {}), ...(reclamation === null ? {} : { reclamations: { [NUMERO]: reclamation } }), ...stocke,
    },
  }));
}
const cle = (s: Sortie): string => `${s.route}>${s.routeAujourdhui}/${s.codeMessage ?? '-'}/${s.motif}`;
const OUVERT = { reponseReclamation: true, clotureFormule: false };

describe('T66 dans le fil de T2 (D-C4)', () => {
  it('F1 ouverte, suivi_colis : flux_1_C, T66, variante F1 ; réglage coupé, route du jour en exception ; ouvert, la route du jour passe', () => {
    const coupe = decider();
    assert.equal(cle(coupe), 'flux_1_C>exception/T66/reclamation_en_cours');
    assert.deepEqual([coupe.variante, coupe.regle, coupe.actions, coupe.prenom], ['F1', 'série 5, T66', [], 'Camille']);
    assert.equal(cle(decider({ reglages: OUVERT })), 'flux_1_C>flux_1_C/T66/reclamation_en_cours');
    // RENVOI-SUIVI-1223 : commande renvoyée depuis, la réclamation parle du premier colis.
    assert.equal(cle(decider({ reglages: OUVERT, commandes: { [NUMERO]: commande({ renvoi: true }) } })), 'exception>exception/-/etat_sans_ligne');
    // Témoin : sans réclamation lue, l'exception d'avant.
    assert.equal(decider({ reclamation: null }).motif, 'reponse_apres_modele');
  });

  it('la route suit le ticket : F2 donne flux_3, F3 donne flux_4 ; le rendu nomme les interlocuteurs du ticket, sans date', () => {
    const f2 = decider({ reclamation: { ...F1, code: 'F2' }, reglages: OUVERT });
    const f3 = decider({ reclamation: { ...F1, code: 'F3' }, reglages: OUVERT });
    assert.deepEqual([cle(f2), f2.variante, cle(f3), f3.variante], ['flux_3>flux_3/T66/reclamation_en_cours', 'F2', 'flux_4>flux_4/T66/reclamation_en_cours', 'F3']);
    const corps = (variante: string) => rendreMessage('T66', { prenom: 'Camille', numero_commande: NUMERO, variante }).corps;
    assert.match(corps('F2'), /\(notre logisticien\)/);
    assert.match(corps('F1'), /\(notre logisticien et le transporteur\)/);
    assert.throws(() => rendreMessage('T66', { prenom: 'Camille', numero_commande: NUMERO, variante: null }), /variable_invalide : interlocuteurs/);
    assert.throws(() => rendreMessage('T66', { prenom: 'Camille', numero_commande: NUMERO, variante: 'F4' }), /variable_invalide : interlocuteurs/);
  });

  it('après T2, une réponse dans le fil d\'un modèle hors réclamation (T1) reste reponse_apres_modele, réclamation lue ou non', () => {
    assert.equal(decider({ stocke: { modeleDejaEnvoye: 'T1' } }).motif, 'reponse_apres_modele');
  });

  it('une réclamation lue pour une autre commande que celle du message : l\'exception d\'avant, après l\'identité', () => {
    const s = decider({ stocke: { reclamations: { '#15401': F1 } } });
    assert.equal(cle(s), 'exception>exception/-/reponse_apres_modele');
  });
});

describe('T66 depuis un autre fil (R4)', () => {
  const recents = (jours: number): Partial<EtatStocke> => ({ historiqueEnvois: [{ modele: 'T2', ilYaJours: jours }] });

  it('T2 à 3 jours : T66, pas relance_apres_envoi ; sans réclamation, relance_apres_envoi', () => {
    assert.equal(cle(decider({ memeFil: false, stocke: recents(3) })), 'flux_1_C>exception/T66/reclamation_en_cours');
    assert.equal(decider({ memeFil: false, stocke: recents(3), reclamation: null }).motif, 'relance_apres_envoi');
  });

  it('T2 à 8 jours : T66, jamais une seconde F1 ; sans réclamation, F1 et T2 de nouveau', () => {
    const s = decider({ memeFil: false, stocke: recents(8) });
    assert.equal(cle(s), 'flux_1_C>exception/T66/reclamation_en_cours');
    assert.deepEqual(s.actions, []);
    const sans = decider({ memeFil: false, stocke: recents(8), reclamation: null });
    assert.deepEqual([sans.codeMessage, sans.actions], ['T2', ['F1']]);
  });
});

describe('T66 : les quatre exceptions de reponseReclamation', () => {
  it('T66 déjà partie : reclamation_deja_repondue', () => {
    assert.equal(decider({ reclamation: { ...F1, t66Envoye: true }, reglages: OUVERT }).motif, 'reclamation_deja_repondue');
  });
  it('mail de fond de Futurlog reçu depuis le ticket : reclamation_mail_futurlog_recu', () => {
    assert.equal(decider({ reclamation: { ...F1, mailDepuis: true }, reglages: OUVERT }).motif, 'reclamation_mail_futurlog_recu');
  });
  it('autre fil, n° connu en base seulement (n° faible) : reclamation_commande_non_ancree ; dans le fil de T2, le n° de la base suffit', () => {
    const texte = 'Bonjour, avez-vous des nouvelles de ma commande ? Merci';
    const ab = classe('suivi_colis', { numero: null, passages: ['avez-vous des nouvelles de ma commande'] });
    assert.equal(decider({ memeFil: false, texte, ab, numerosConnusBase: ['15400'], reglages: OUVERT }).motif, 'reclamation_commande_non_ancree');
    assert.equal(cle(decider({ texte, ab, numerosConnusBase: ['15400'], reglages: OUVERT })), 'flux_1_C>flux_1_C/T66/reclamation_en_cours');
  });
  it('intention hors des demandes d\'avancement (rétractation) : reclamation_ouverte_autre_demande', () => {
    const texte = 'Bonjour, je veux retourner ma commande 15400 et être remboursée, merci.';
    const ab = classe('retractation', { passages: ['je veux retourner ma commande 15400'] });
    assert.equal(decider({ texte, ab, reglages: OUVERT }).motif, 'reclamation_ouverte_autre_demande');
    assert.equal(cle(decider({ texte, ab: classe('livre_non_recu', { passages: ['je veux retourner ma commande 15400'] }), reglages: OUVERT })),
      'flux_1_C>flux_1_C/T66/reclamation_en_cours', 'témoin : livré non reçu est une demande d\'avancement');
  });
});

describe('garde de fin() avec une réclamation lue (défaut 5)', () => {
  it('doublon dans un autre fil : exception au lieu du rattachement silencieux ; sans réclamation, doublon_rattache inchangé', () => {
    const doublon = { autresFils: 1, elu: false };
    assert.equal(cle(decider({ memeFil: false, doublons: doublon })), 'exception>exception/-/reclamation_ouverte_autre_demande');
    assert.equal(cle(decider({ memeFil: false, doublons: doublon, reclamation: null })), 'aucune_action>aucune_action/-/doublon_rattache');
  });

  it('une T9 d\'un autre fil ne part jamais : exception ; sans réclamation, la T9 sort', () => {
    const texte = 'Bonjour, ma commande 15400 est-elle partie ? Merci';
    const p = ['ma commande 15400 est-elle partie'];
    const o = { memeFil: false, texte, A: classe('suivi_colis', { passages: p }), B: classe('retractation', { passages: p }) };
    const sans = router(construireEntree({
      fil: filDe(false, texte), maintenant: MAINTENANT, passage: '11h', rang: 1, A: o.A, B: o.B, commandes: { [NUMERO]: commande() }, autresCommandes: [],
      doublons: { autresFils: 0, elu: true }, numerosConnusBase: [], stocke: SANS_ETAT_STOCKE,
    }));
    assert.equal(sans.codeMessage, 'T9', `témoin : ${sans.motif}`);
    const avec = router(construireEntree({
      fil: filDe(false, texte), maintenant: MAINTENANT, passage: '11h', rang: 1, A: o.A, B: o.B, commandes: { [NUMERO]: commande() }, autresCommandes: [],
      doublons: { autresFils: 0, elu: true }, numerosConnusBase: [], stocke: { ...SANS_ETAT_STOCKE, reclamations: { [NUMERO]: F1 } },
    }));
    assert.equal(cle(avec), 'exception>exception/-/reclamation_ouverte_autre_demande');
  });
});

// Revue du 2026-11-21 : le routeur lit ses propres envois de T66 (sondes S1 et S2), et une réclamation lue ne contourne pas la règle du doublon
// rattaché ni un envoi trop proche (sondes S7 et S7b).
describe('T66 : jamais deux fois, jamais à la place du doublon rattaché', () => {
  it('S1 : T66 déjà partie dans ce fil, réclamation lue sans t66Envoye : reclamation_deja_repondue ; témoin après T2 : T66', () => {
    assert.equal(decider({ stocke: { modeleDejaEnvoye: 'T66' }, reglages: OUVERT }).motif, 'reclamation_deja_repondue');
    assert.equal(cle(decider({ reglages: OUVERT })), 'flux_1_C>flux_1_C/T66/reclamation_en_cours');
  });
  it('S2 : T66 partie d\'un autre fil la veille (historiqueEnvois) : reclamation_deja_repondue ; témoin avec la seule T2 : T66', () => {
    const s = decider({ memeFil: false, stocke: { historiqueEnvois: [{ modele: 'T2', ilYaJours: 6 }, { modele: 'T66', ilYaJours: 1.5 }] }, reglages: OUVERT });
    assert.equal(s.motif, 'reclamation_deja_repondue');
    assert.equal(cle(decider({ memeFil: false, stocke: { historiqueEnvois: [{ modele: 'T2', ilYaJours: 6 }] }, reglages: OUVERT })), 'flux_1_C>flux_1_C/T66/reclamation_en_cours');
  });
  // Avec une réclamation lue, la garde de fin() (défaut 5, plus haut) change le rattachement silencieux en exception visible : jamais une T66.
  it('S7 : T2 encore planifiée (même intention, même commande), message dans un autre fil : jamais T66 ; doublon_rattache sans réclamation', () => {
    const planifiee = { historiqueEnvois: [{ modele: 'T2', ilYaJours: 0.01, planifie: true, intention: 'suivi_colis', commande: NUMERO }] };
    assert.equal(cle(decider({ memeFil: false, stocke: planifiee, reglages: OUVERT })), 'exception>exception/-/reclamation_ouverte_autre_demande');
    assert.equal(cle(decider({ memeFil: false, stocke: planifiee, reglages: OUVERT, reclamation: null })), 'aucune_action>aucune_action/-/doublon_rattache');
    // Ligne décidée trois jours plus tôt, retenue depuis (créneau, report) : encore planifiée, donc jamais une réclamation « en cours » répondue.
    const retenue = { historiqueEnvois: [{ modele: 'T2', ilYaJours: 3, planifie: true, intention: 'suivi_colis', commande: NUMERO }] };
    assert.equal(cle(decider({ memeFil: false, stocke: retenue, reglages: OUVERT })), 'exception>exception/-/reclamation_ouverte_autre_demande');
  });
  it('S7b : T2 partie il y a 15 minutes, ou moins d\'un jour avant le message : relance_apres_envoi ; partie trois jours avant : T66', () => {
    const partie = (j: number) => decider({ memeFil: false, stocke: { historiqueEnvois: [{ modele: 'T2', ilYaJours: j }] }, reglages: OUVERT });
    assert.equal(partie(15 / 1440).motif, 'relance_apres_envoi');
    // Message reçu 2 h avant le passage : une T2 partie 20 h avant le passage l'a précédé de 18 h, sous DELAI_MIN_T66_JOURS.
    assert.equal(partie(20 / 24).motif, 'relance_apres_envoi');
    assert.equal(cle(partie(3)), 'flux_1_C>flux_1_C/T66/reclamation_en_cours');
  });
});

// Revue du 2026-11-21 : sous-gardes de « autre demande » (reponseReclamation). Autre fil, T2 partie trois jours plus tôt, réglage ouvert ; le témoin
// sans l'indice rend T66. La résolution et le signal du classifieur sont lus pour la première fois ici : chacun a son test, qui tue son mutant.
// Famille étrangère, sous-type et annulation ou modification n'atteignent jamais reponseReclamation : le veto du §2.1 (familleEtrangere, où
// annulMod n'est propre à aucune des trois intentions admises) et R8 (les trois SOUS_TYPES_LUS) rendent la décision avant (core/route.ts, étape
// `vetos`). Leurs mutants sont équivalents ; les tests ci-dessous fixent la sortie réelle, jamais T66, pour qu'un déplacement de ces vetos rougisse.
describe('T66 : sous-gardes de reclamation_ouverte_autre_demande', () => {
  const autreFil = (o: Cas = {}): Sortie => decider({ memeFil: false, stocke: { historiqueEnvois: [{ modele: 'T2', ilYaJours: 3 }] }, reglages: OUVERT, ...o });
  const T66 = 'flux_1_C>flux_1_C/T66/reclamation_en_cours';
  it('témoin : autre fil, message d\'avancement, T66', () => {
    assert.equal(cle(autreFil()), T66);
  });
  it('résolution (« en fait je l\'ai bien reçue ») : reclamation_ouverte_autre_demande', () => {
    const texte = 'Bonjour, en fait je l\'ai bien reçue, ma commande 15400. Merci';
    const s = autreFil({ texte, ab: classe('suivi_colis', { passages: ['en fait je l\'ai bien reçue, ma commande 15400'] }) });
    assert.equal(s.motif, 'reclamation_ouverte_autre_demande');
  });
  it('signal du classifieur (verifications_deja_faites) : reclamation_ouverte_autre_demande', () => {
    assert.equal(autreFil({ ab: classe('suivi_colis', { signaux: ['verifications_deja_faites'] }) }).motif, 'reclamation_ouverte_autre_demande');
  });
  it('famille étrangère (produit cassé) : veto du §2.1 avant T66', () => {
    const texte = 'Bonjour, avez-vous des nouvelles de ma commande 15400 ? Le flacon reçu la dernière fois est cassé. Merci';
    const s = autreFil({ texte, ab: classe('suivi_colis', { passages: ['avez-vous des nouvelles de ma commande 15400', 'Le flacon reçu la dernière fois est cassé'] }) });
    assert.equal(cle(s), 'exception>exception/-/veto_defaut');
  });
  it('annulation dans le texte : jamais T66', () => {
    const texte = 'Bonjour, avez-vous des nouvelles de ma commande 15400 ? Sinon je veux l\'annuler. Merci';
    const s = autreFil({ texte, ab: classe('suivi_colis', { passages: ['avez-vous des nouvelles de ma commande 15400', 'Sinon je veux l\'annuler'] }) });
    assert.equal(s.route, 'exception');
    assert.notEqual(s.codeMessage, 'T66');
  });
  it('sous-type du classifieur : R8 avant T66', () => {
    for (const st of ['portail_en_echec', 'colis_vide', 'article_en_trop'])
      assert.equal(cle(autreFil({ ab: classe('suivi_colis', { sousType: st }) })), `exception>exception/-/sous_type_${st}`);
  });
});
