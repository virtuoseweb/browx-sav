// R6 : commande retrouvée par un n° ancré (décision 8 de Simon, 2026-11-16, docs/propositions-brow-x.md section G ; docs/routage.md R6, §12 a et b).
// Chemin réel : router() sur une entrée typée ; jobs/entree.ts autreCommande() pour la date de création lue. Données synthétiques seulement
// (n°, liens et dates fictifs).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { autreCommande, lireTexteMessage } from '../jobs/entree.ts';
import { router } from './route.ts';
import { chiffresVoisins } from './route/numero.ts';
import type { AutreCommande, CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';

const N = '#15432';
const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
const QUESTION = 'Bonjour, est-ce que ma commande est partie ? Merci de me tenir au courant.';
const ECRITE = 'Bonjour, est-ce que ma commande n°15432 est partie ? Merci de me tenir au courant.';
const RECU = '2026-11-10T09:00:00+01:00';
const cl = (p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention: 'suivi_colis', sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['Merci de me tenir au courant'], raisonSociale: null, ...p,
});
// Commande retenue : en préparation (état 1), lue complète, créée la veille (1 jour calendaire, 1 jour ouvré : garde T10 du lot 3).
const cmd = (p: Partial<CommandeLue> = {}): CommandeLue => ({
  numero: N, etat: 1, etatsColis: [], carrierCode: null, colise: false, ageColisageMinJO: null, ageColisageMaxJO: null, immobileJO: null,
  changementEtatDate: false, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 1, creeeIlYaJO: 1, expedieeIlYaJours: null, livreeIlYaJours: null,
  etatRelu: true, ecartParcelOrderLines: null, fulfillment: 'UNFULFILLED', retourExistant: false, remboursement: false, annulee: false,
  articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false, emailIdentique: true,
  codePostal: null, raisonSociale: null, prenom: null, ...p,
});
const autre = (p: Partial<AutreCommande>): AutreCommande => ({
  numero: '#15100', etat: 40, colise: false, creeeIlYaJours: 20, expedieeIlYaJours: 18, livreeIlYaJours: null, ...p,
});
const ANCIENNE = autre({}); // plus ancienne, en route (40) : concurrente plausible d'un suivi
const RECENTE = autre({ numero: '#15500', etat: 1, creeeIlYaJours: 0, expedieeIlYaJours: null }); // plus récente que la retenue

function entree(objet: string, texte: string, autres: AutreCommande[], c: Partial<CommandeLue> = {}): Entree {
  return {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet, messages: [{ texte, recuLe: RECU }], texteMasque: '', piecesJointes: 0, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: cl(), B: cl(), commandes: { [N]: cmd(c) }, autresCommandes: autres, numerosConnusBase: [], historiqueEnvois: [],
    doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
}
const NOTIF = 'Re: Commande #15432 confirmée';
const repond = (s: Sortie, code: string): void => {
  assert.equal(s.route === 'exception' ? `${s.motif} ${s.regle}` : s.codeMessage, code);
  assert.notEqual(s.route, 'exception');
};
const laisse = (s: Sortie, motif: string, regle: string): void => {
  assert.equal(s.route, 'exception', `${s.motif} ${s.regle}`);
  assert.equal(s.motif, motif);
  assert.equal(s.regle, regle);
};
const R6 = 'commande_concurrente_plausible';
const VOISINS = 'R6, §12 a (chiffres voisins)';
const PLEIN = 'R6 (F1, T1 : veto plein)';

describe('chiffresVoisins : faute de frappe d\'un n° (§12 a)', () => {
  it('un chiffre, ou deux chiffres adjacents échangés : voisins ; le reste non', () => {
    assert.equal(chiffresVoisins('15432', '15433'), true);
    assert.equal(chiffresVoisins('15432', '15423'), true);
    assert.equal(chiffresVoisins('15432', '14532'), true);
    assert.equal(chiffresVoisins('18412', '18421'), true);
    assert.equal(chiffresVoisins('15432', '15432'), false); // identiques
    assert.equal(chiffresVoisins('15432', '12435'), false); // échange non adjacent
    assert.equal(chiffresVoisins('15432', '15342'), true); // échange adjacent au milieu
    assert.equal(chiffresVoisins('15432', '15100'), false); // trois chiffres
    assert.equal(chiffresVoisins('15432', '1543'), false); // longueurs différentes
    assert.equal(chiffresVoisins('15432', '15422'), true); // un chiffre (pas un échange)
    assert.equal(chiffresVoisins('15432', '15324'), false); // deux positions adjacentes différentes, sans échange
  });
});

describe('jobs/entree.ts autreCommande : la date de création Shopify est transmise (R6, commande postérieure)', () => {
  it('creeeLe repris tel quel, illisible compris', () => {
    const s = {
      numero: '#15500', email: 'cliente@exemple.invalid', creeeLe: '2026-11-10T09:30:00Z', annuleeLe: null, statutExpedition: 'UNFULFILLED',
      remboursement: false, articleRembourse: false, statutsRetours: [], codePostal: null, raisonSociale: null, prenom: null, lignes: [],
    } as Parameters<typeof autreCommande>[0];
    const m = new Date('2026-11-10T10:00:00Z');
    assert.equal(autreCommande(s, undefined, m).creeeLe, '2026-11-10T09:30:00Z');
    assert.equal(autreCommande({ ...s, creeeLe: 'pas une date' }, undefined, m).creeeLe, 'pas une date');
  });
});

describe('R6, n° ancré : le service répond (T10, T11, T12)', () => {
  it('exemple 8 : réponse à la notification de la boutique, autre commande plus ancienne en cours : T10', () =>
    repond(router(entree(NOTIF, QUESTION, [ANCIENNE])), 'T10'));
  it('n° écrit dans le corps, autres commandes en cours non voisines (plus ancienne et plus récente) : T10', () =>
    repond(router(entree('', ECRITE, [ANCIENNE, RECENTE])), 'T10'));
  it('n° écrit dans un objet sans préfixe de réponse : T10', () => repond(router(entree('Commande 15432', QUESTION, [ANCIENNE])), 'T10'));
  it('formulaire : le champ n° arrive en tête de l\'unité (« Commande : … », jobs/entree.ts texteDuMessage) : n° écrit, T10', () => {
    const e = entree('', `Commande : 15432\n${QUESTION}`, [ANCIENNE]);
    e.canal = 'formulaire'; e.categorie = 'Livraison / Suivi de colis';
    repond(router(e), 'T10');
  });
  it('n° donné seul en réponse à T9 (variante numero_commande) : T10', () => {
    const e = entree('', '15432', [ANCIENNE]);
    e.fil.etat = 'EN_ATTENTE_PRECISION'; e.fil.modeleDejaEnvoye = 'T9'; e.fil.messagesSortants = 1; e.fil.precisionVariante = 'numero_commande';
    e.fil.messageOrigine = QUESTION;
    repond(router(e), 'T10');
  });
  it('n° écrit, colis en route (40, mouvement récent) : T11', () => {
    const e = entree('', ECRITE, [ANCIENNE], {
      etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED', immobileJO: 1, changementEtatDate: true, expedieeIlYaJours: 1,
      creeeIlYaJours: 3, creeeIlYaJO: 2, colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }],
    });
    repond(router(e), 'T11');
  });
  it('notification, autre commande du même jour au n° plus petit : T10', () =>
    repond(router(entree(NOTIF, QUESTION, [autre({ numero: '#15431', etat: 1, creeeIlYaJours: 1, expedieeIlYaJours: null })])), 'T10'));
  it('notification, toutes les concurrentes plus anciennes (deux) : T10', () =>
    repond(router(entree(NOTIF, QUESTION, [ANCIENNE, autre({ numero: '#15200', etat: 1, creeeIlYaJours: 5, expedieeIlYaJours: null })])), 'T10'));
  it('notification, commande plus récente créée APRÈS le message : écartée, T10', () =>
    repond(router(entree(NOTIF, QUESTION, [{ ...RECENTE, creeeLe: '2026-11-10T10:30:00+01:00' }])), 'T10'));
});

describe('lexique autre_commande : la fidélité n\'est pas une seconde commande', () => {
  for (const t of ['c\'est ma première commande chez vous']) {
    it(`« ${t} », n° écrit : T10`, () =>
      repond(router(entree('', `Bonjour, ${t}. Est-ce que ma commande n°15432 est partie ? Merci de me tenir au courant.`, [ANCIENNE])), 'T10'));
  }
  // Revue adverse (2026-11-17), lexique élargi : un ordinal (« deuxième ») ou un pluriel (« plusieurs commandes ») évoque une autre commande ;
  // le filet garde l'exception, n° écrit compris (avant : T10). Coût assumé : la fidélité ainsi écrite va à l'équipe.
  for (const t of ['c\'est ma deuxième commande', 'j\'ai déjà passé plusieurs commandes sans souci']) {
    it(`« ${t} », n° écrit : exception R6 (avant la revue adverse : T10)`, () =>
      laisse(router(entree('', `Bonjour, ${t}. Est-ce que ma commande n°15432 est partie ? Merci de me tenir au courant.`, [ANCIENNE])), R6, 'R6'));
  }
});


describe('R6, point relais (T12)', () => {
  const c = {
    etat: 70, etatsColis: [70], carrierCode: 'MRE_STD', fulfillment: 'FULFILLED' as const, expedieeIlYaJours: 3, creeeIlYaJours: 5, creeeIlYaJO: 4,
    colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }],
  };
  const pr = (autres: AutreCommande[]): Entree => {
    const e = entree('', ECRITE, autres, c);
    e.A = cl({ intention: 'point_relais' }); e.B = e.A;
    return e;
  };
  it('n° écrit, plus ancienne commande en cours : T12', () => repond(router(pr([ANCIENNE])), 'T12'));
  it('témoin : sans n° écrit (n° de la base), la même concurrente garde l\'exception', () => {
    const e = pr([ANCIENNE]);
    e.messages = [{ texte: 'Bonjour, mon colis est-il arrivé au point relais ? Merci de me tenir au courant.', recuLe: RECU }];
    e.A = cl({ intention: 'point_relais', numero: null }); e.B = e.A; e.numerosConnusBase = ['15432'];
    assert.equal(router(e).route, 'exception');
  });
  // Toute exception d'un point relais avant la ligne 70 garde le motif d'avant le branchement de T12 (pointRelaisAGarder, core/route.ts).
  it('n° écrit, voisine : exception (motif d\'avant T12, existant)', () =>
    laisse(router(pr([autre({ numero: '#15423', etat: 90 })])), 'intention_point_relais_sans_flux', '§3.1'));
});

describe('R6, doute réel : la demande reste à l\'équipe', () => {
  it('notification, commande plus récente créée avant le message', () =>
    laisse(router(entree(NOTIF, QUESTION, [{ ...RECENTE, creeeLe: '2026-11-10T08:00:00+01:00' }])), R6, 'R6'));
  it('notification, commande plus récente sans date de création lue (creeeLe absent) : comptée', () =>
    laisse(router(entree(NOTIF, QUESTION, [RECENTE])), R6, 'R6'));
  it('notification, commande plus récente, date de création illisible : comptée', () =>
    laisse(router(entree(NOTIF, QUESTION, [{ ...RECENTE, creeeLe: 'pas une date' }])), R6, 'R6'));
  it('notification, même jour, n° plus grand', () =>
    laisse(router(entree(NOTIF, QUESTION, [autre({ numero: '#15440', etat: 1, creeeIlYaJours: 1, expedieeIlYaJours: null })])), R6, 'R6'));
  it('notification, une concurrente plus ancienne et une plus récente : R6', () =>
    laisse(router(entree(NOTIF, QUESTION, [ANCIENNE, RECENTE])), R6, 'R6'));
  it('notification, date de la concurrente inconnue', () =>
    laisse(router(entree(NOTIF, QUESTION, [autre({ creeeIlYaJours: null })])), R6, 'R6'));
  it('notification, date de la commande retenue inconnue', () =>
    laisse(router(entree(NOTIF, QUESTION, [ANCIENNE], { creeeIlYaJours: null })), R6, 'R6'));
  it('notification, concurrente plus ancienne sans n°', () =>
    laisse(router(entree(NOTIF, QUESTION, [autre({ numero: null })])), R6, 'R6'));
  it('objet « Re: » non reconnu comme notification : ni écrit ni notification', () =>
    laisse(router(entree('Re: Expédition de la commande #15432', QUESTION, [ANCIENNE])), R6, 'R6'));
  it('n° de la base (R4) : R6 entier', () => {
    const e = entree('', QUESTION, [ANCIENNE]);
    e.A = cl({ numero: null }); e.B = cl({ numero: null }); e.numerosConnusBase = ['15432'];
    laisse(router(e), R6, 'R6');
  });
  it('n° écrit, concurrente sans n°', () => laisse(router(entree('', ECRITE, [autre({ numero: null })])), R6, 'R6'));
  it('n° écrit, autre commande à deux chiffres échangés, livrée (r020)', () =>
    laisse(router(entree('', ECRITE, [autre({ numero: '#15423', etat: 90 })])), R6, VOISINS));
  it('n° écrit, autre commande à un chiffre près, en préparation', () =>
    laisse(router(entree('', ECRITE, [autre({ numero: '#15433', etat: 1, creeeIlYaJours: 1 })])), R6, VOISINS));
  it('n° écrit, voisine annulée : ignorée, T10', () =>
    repond(router(entree('', ECRITE, [autre({ numero: '#15433', etat: 6, creeeIlYaJours: 1 })])), 'T10'));
  it('n° écrit, ligne C (F1 puis T2) : veto plein ; témoin sans concurrente : F1', () => {
    const c = { etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED' as const, immobileJO: 5, expedieeIlYaJours: 7, creeeIlYaJours: 9 };
    laisse(router(entree('', ECRITE, [ANCIENNE], c)), R6, PLEIN);
    assert.deepEqual(router(entree('', ECRITE, [], c)).actions, ['F1']);
  });
  it('n° écrit, colisée récente (T1) : veto plein ; témoin sans concurrente : T1', () => {
    const c = { etat: 30, colise: true, ageColisageMaxJO: 1, etatsColis: [30] };
    laisse(router(entree('', ECRITE, [ANCIENNE], c)), R6, PLEIN);
    assert.equal(router(entree('', ECRITE, [], c)).codeMessage, 'T1');
  });
  it('rétractation, n° écrit, autre commande livrée récente : R6 entier (hors suivi)', () => {
    const e = entree('', 'Bonjour, je souhaite retourner ma commande n°15432, elle ne me convient pas.', [autre({ etat: 90, expedieeIlYaJours: 5 })], {
      etat: 90, etatsColis: [90], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED', expedieeIlYaJours: 4, creeeIlYaJours: 6,
    });
    e.A = cl({ intention: 'retractation', passages: ['je souhaite retourner ma commande'] }); e.B = e.A;
    laisse(router(e), R6, 'R6');
  });
  it('toute intention : rétractation, autre commande expédiée créée après le message, écartée ; même sortie que sans concurrente', () => {
    const r = (autres: AutreCommande[]): Sortie => {
      const e = entree('', 'Bonjour, je souhaite retourner ma commande n°15432, elle ne me convient pas.', autres, {
        etat: 90, etatsColis: [90], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED', expedieeIlYaJours: 4, creeeIlYaJours: 6,
      });
      e.A = cl({ intention: 'retractation', passages: ['je souhaite retourner ma commande'] }); e.B = e.A;
      return router(e);
    };
    const temoin = r([]);
    assert.notEqual(temoin.motif, R6);
    const s = r([autre({ numero: '#15500', etat: 40, creeeIlYaJours: 0, expedieeIlYaJours: 0, creeeLe: '2026-11-10T10:00:00+01:00' })]);
    assert.equal(r([autre({ numero: '#15500', etat: 40, creeeIlYaJours: 0, expedieeIlYaJours: 0 })]).motif, R6); // date non lue : comptée
    assert.deepEqual([s.route, s.motif, s.regle, s.codeMessage], [temoin.route, temoin.motif, temoin.regle, temoin.codeMessage]);
  });
  for (const t of ['où en sont mes deux commandes', 'où en sont mes 2 commandes', 'les 2 commandes sont-elles parties']) {
    it(`« ${t} » avec un n° écrit : signal autre_commande (R6 ne le couvre plus)`, () => {
      const s = router(entree('', `Bonjour, ${t} ? La n°15432 surtout. Merci de me tenir au courant.`, [ANCIENNE]));
      assert.equal(s.route, 'exception');
      assert.equal(s.motif, 'signal_autre_commande');
    });
  }
});

// Revue du lot 4 (2026-11-16), défaut 1 : la citation de la boutique gardée dans le texte lu (signature sous la citation sans « -- », réponse
// écrite sous la citation) ne rend pas « écrit » le n° de la notification. Chemin réel : lireTexteMessage (jobs/entree.ts) puis router().
describe('R6, n° de la citation gardée par lireTexteMessage : jamais écrit par la cliente', () => {
  const BOITE = 'contact@exemple.invalid';
  const NOTIF_EXP = 'Re: Votre commande #15432 a été expédiée';
  const ENTETE = `Le lun. 10 nov. 2026 à 08:30, Brow.X Professionnel <${BOITE}> a écrit :`;
  const CITE = '> Votre commande #15432 a été expédiée\n> Suivez votre colis avec le lien ci-dessous.';
  const Q = 'Bonjour, ma commande est-elle bien en route ? Merci de me tenir au courant.';
  const QN = 'Bonjour, ma commande n°15432 est-elle bien en route ? Merci de me tenir au courant.';
  const lu = (brut: string): string => lireTexteMessage({ texte: brut, texteMasque: '', masques: [] }, BOITE).texte;
  const signature = (q: string): string => lu(`${q}\n\n${ENTETE}\n${CITE}\n\nCordialement\nCamille`);
  const dessous = (q: string): string => lu(`${ENTETE}\n${CITE}\n\n${q}`);
  // Commande retenue en route (T11) ou en préparation (T10) ; RECENTE : plus récente, créée avant le message.
  const enRoute = {
    etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED' as const, immobileJO: 1, changementEtatDate: true, expedieeIlYaJours: 1,
    creeeIlYaJours: 4, creeeIlYaJO: 3, colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }],
  };
  const recente = { ...RECENTE, creeeIlYaJours: 1, creeeLe: '2026-11-09T10:00:00+01:00' };
  it('les deux formes gardent bien la citation dans le texte lu (sinon ce bloc ne prouve rien)', () => {
    assert.match(signature(Q), /> Votre commande #15432/);
    assert.match(dessous(Q), /> Votre commande #15432/);
  });
  for (const [nom, c, code] of [['T11', enRoute, 'T11'], ['T10', {}, 'T10']] as const) {
    it(`${nom} : témoin texte propre, plus récente : R6 ; plus ancienne seulement : ${code}`, () => {
      laisse(router(entree(NOTIF_EXP, Q, [recente], c)), R6, 'R6');
      repond(router(entree(NOTIF_EXP, Q, [ANCIENNE], c)), code);
    });
    it(`${nom} : signature sous la citation, plus récente : R6`, () => laisse(router(entree(NOTIF_EXP, signature(Q), [recente], c)), R6, 'R6'));
    it(`${nom} : réponse sous la citation, plus récente : R6`, () => laisse(router(entree(NOTIF_EXP, dessous(Q), [recente], c)), R6, 'R6'));
    it(`${nom} : citation gardée, plus ancienne seulement : la notification reste ancrée, ${code}`, () =>
      repond(router(entree(NOTIF_EXP, signature(Q), [ANCIENNE], c)), code));
    it(`${nom} : n° écrit AU-DESSUS de la citation, même plus récente : écrit, ${code}`, () =>
      repond(router(entree(NOTIF_EXP, signature(QN), [recente], c)), code));
  }
  it('n° écrit SOUS la citation, plus récente : non ancré (échec fermé), R6 ; plus ancienne seulement : ancré par la notification, T11', () => {
    assert.match(dessous(QN), /n°15432 est-elle/);
    laisse(router(entree(NOTIF_EXP, dessous(QN), [recente], enRoute)), R6, 'R6');
    repond(router(entree(NOTIF_EXP, dessous(QN), [ANCIENNE], enRoute)), 'T11');
  });
  it('objet sans notification, n° seulement dans la citation gardée : R6 (ni écrit ni notification)', () =>
    laisse(router(entree('Re: Question', signature(Q), [ANCIENNE])), R6, 'R6'));
});

// Revue du lot 4 (2026-11-16), défaut 2 : une autre commande ou plusieurs envois nommés sans leur n° gardent la demande à l'équipe (signal
// autre_commande, R8). Témoin pour chaque phrase : la même demande sans la mention répond.
describe('lexique autre_commande : autre commande ou plusieurs envois, n° écrit', () => {
  const FR = 'Merci de me tenir au courant';
  const cas: [string, string, string, string][] = [
    ['fr', 'Bonjour, ma commande précédente n\'est pas arrivée non plus, et la n°15432 est-elle partie ?', 'Bonjour, la commande n°15432 est-elle partie ?', FR],
    ['fr', 'Bonjour, ma première commande n\'est toujours pas arrivée, et la n°15432 ?', 'Bonjour, et la commande n°15432 ?', FR],
    ['fr', 'Bonjour, et l\'ancienne commande ? La n°15432 est-elle partie ?', 'Bonjour, la commande n°15432 est-elle partie ?', FR],
    ['fr', 'Bonjour, ma précédente commande n\'est pas arrivée, et la n°15432 ?', 'Bonjour, et la commande n°15432 ?', FR],
    ['fr', 'Bonjour, mes anciennes commandes sont arrivées, mais la n°15432 est-elle partie ?', 'Bonjour, la commande n°15432 est-elle partie ?', FR],
    ['fr', 'Bonjour, les deux colis sont-ils partis ? commande n°15432', 'Bonjour, est-il parti ? commande n°15432', FR],
    ['fr', 'Bonjour, où en sont mes colis ? La commande n°15432 surtout.', 'Bonjour, où en est la commande n°15432 ?', FR],
    ['fr', 'Bonjour, mes deux colis sont-ils partis ? commande n°15432', 'Bonjour, est-il parti ? commande n°15432', FR],
    ['en', 'Hello, where are my two orders? Order 15432 especially.', 'Hello, where is order 15432?', 'Thanks for keeping me posted'],
    ['en', 'Hello, I placed two orders, has order 15432 shipped?', 'Hello, has order 15432 shipped?', 'Thanks for keeping me posted'],
    ['es', 'Hola, hice dos pedidos, ¿ha salido el pedido 15432?', 'Hola, ¿ha salido el pedido 15432?', 'Gracias por mantenerme informada'],
    ['it', 'Buongiorno, ho fatto due ordini, è partito il mio ordine 15432?', 'Buongiorno, è partito il mio ordine 15432?', 'Grazie mille, resto in attesa di una risposta'],
    ['de', 'Hallo, ich habe zwei Bestellungen aufgegeben, ist die Bestellung 15432 versandt?', 'Hallo, ist die Bestellung 15432 versandt?', 'Danke, dass Sie mich auf dem Laufenden halten'],
  ];
  for (const [langue, phrase, temoin, passage] of cas) {
    const r = (t: string): Sortie => {
      const e = entree('', `${t} ${passage}.`, [ANCIENNE]);
      e.A = cl({ langue, passages: [passage] }); e.B = e.A;
      return router(e);
    };
    it(`« ${phrase} » : signal autre_commande ; témoin « ${temoin} » : T10`, () => {
      laisse(r(phrase), 'signal_autre_commande', 'R8');
      repond(r(temoin), 'T10');
    });
  }
  // Le n° seul est demandé : la mention de deux commandes n'en désigne pas une autre en attente. Restent T10 (inchangé).
  for (const t of [
    'c\'est ma première commande, est-ce que la n°15432 est partie ?', 'ma première commande chez vous, la n°15432, est-elle partie ?',
    'je n\'ai pas reçu ma première commande, la n°15432 est-elle partie ?', // négation AVANT « première commande » : une première cliente
  ]) {
    it(`« ${t} » : T10`, () => repond(router(entree('', `Bonjour, ${t} Merci de me tenir au courant.`, [ANCIENNE])), 'T10'));
  }
});

// Plus ancienne et terminée (livrée) : n'est pas une concurrente d'un suivi (plausible(), état < 90).
const TERMINEE = autre({ etat: 90, livreeIlYaJours: 12 });

// Sondes de la revue finale (2026-11-17, p1) : ces 31 messages (n° écrit, autre commande, plusieurs commandes évoquées) recevaient T11 à
// d4001b3 (levée de R6). Le filet `plusieursCommandesEvoquees` (lexique élargi, cinq langues) les garde à l'équipe, n° écrit compris, que
// l'autre commande soit en route, terminée ou absente des données.
describe('R6, n° écrit et plusieurs commandes évoquées hors lexique : jamais T11 (revue finale)', () => {
  const EN_ROUTE = {
    etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED' as const, immobileJO: 1, changementEtatDate: true, expedieeIlYaJours: 1,
    creeeIlYaJours: 3, creeeIlYaJO: 2, colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }],
  };
  const T = 'Bonjour, ma commande n°15432 est-elle partie ? ';
  const cas: [string, string][] = [
    ['fr', T + 'Merci.'],
    ['fr', T + 'J\'ai passé deux commandes cette semaine.'],
    ['fr', T + 'Je n\'ai pas de nouvelles de ma seconde commande.'],
    ['fr', T + 'Et l\'autre, elle est partie ?'],
    ['fr', T + 'J\'ai commandé deux fois.'],
    ['fr', T + 'Je n\'ai reçu aucun des colis.'],
    ['fr', T + 'Les commandes ne sont pas arrivées.'],
    ['fr', T + 'J\'attends 2 colis.'],
    ['fr', T + 'J\'attends deux paquets.'],
    ['fr', T + 'J\'attends mes deu commande.'],
    ['fr', T + 'Et celle de ma sœur, passée le même jour ?'],
    ['fr', T + 'Ma 2e commande non plus n\'est pas là.'],
    ['fr', T + 'Je ne parle pas de celle de lundi, l\'autre.'],
    ['fr', T + 'Et ma comande d\'avant ?'],
    ['en', 'Hello, has my order #15432 shipped? I am waiting for both parcels.'],
    ['en', 'Hello, has my order #15432 shipped? And my second order?'],
    ['en', 'Hello, has my order #15432 shipped? I am waiting for 2 packages.'],
    ['en', 'Hello, has my order #15432 shipped? What about the other one?'],
    ['en', 'Hello, has my order #15432 shipped? I also ordered last week, not that one.'],
    ['es', 'Hola, ¿mi pedido #15432 ha salido? Espero mis dos paquetes.'],
    ['es', 'Hola, ¿mi pedido #15432 ha salido? ¿Y el otro?'],
    ['it', 'Buongiorno, il mio ordine #15432 è partito? Aspetto due pacchi.'],
    ['it', 'Buongiorno, il mio ordine #15432 è partito? E il mio secondo ordine?'],
    ['it', 'Buongiorno, il mio ordine #15432 è partito? E l\'altro?'],
    ['de', 'Hallo, ist meine Bestellung #15432 versandt? Ich warte auf zwei Pakete.'],
    ['de', 'Hallo, ist meine Bestellung #15432 versandt? Und die andere?'],
    // Revue adverse (2026-11-17) : tournures de l'attaque.
    ['fr', T + 'Et l\'autre, je ne l\'ai jamais reçue.'],
    ['fr', T + 'J\'ai passé deux commandes, aucune reçue.'],
    ['en', 'Hello, has my order #15432 shipped? The other one never arrived.'],
    ['es', 'Hola, ¿mi pedido #15432 ha salido? El otro nunca llegó.'],
    ['it', 'Buongiorno, il mio ordine #15432 è partito? L\'altro non è mai arrivato.'],
  ];
  // Revue adverse (2026-11-17) : ces tournures n'étaient jouées qu'avec une concurrente ACTIVE (ANCIENNE) : le décor portait la preuve. L'autre
  // commande terminée (livrée), ou absente des données (passée sous une autre adresse), les laissait partir en T11. Les trois décors sont joués.
  for (const [langue, texte] of cas) {
    // Le premier message (une seule commande) n'est joué qu'avec la concurrente active : son témoin terminé est plus bas (T11).
    if (texte === T + 'Merci.') continue; // témoin plus bas
    const decors = [['en route', [ANCIENNE]], ['terminée', [TERMINEE]], ['absente des données', []]] as const;
    for (const [decor, autres] of decors) {
      it(`${langue} « ${texte} », autre commande ${decor} : exception, jamais T11`, () => {
        const e = entree('', texte, [...autres], EN_ROUTE);
        e.A = cl({ langue, passages: [texte.slice(0, 20)] }); e.B = e.A;
        const s = router(e);
        assert.equal(s.route, 'exception', `${s.motif} ${s.regle}`);
        assert.notEqual(s.codeMessage, 'T11');
      });
    }
  }
  it('témoin : le premier message seul (n° écrit), autre commande livrée ou en route : T11 (levée de R6, décision 8)', () => {
    const r = (autres: AutreCommande[]): Sortie => {
      const e = entree('', T + 'Merci.', autres, EN_ROUTE);
      e.A = cl({ passages: ['ma commande n°15432'] }); e.B = e.A;
      return router(e);
    };
    repond(r([TERMINEE]), 'T11');
    repond(r([ANCIENNE]), 'T11');
  });
  it('notification d\'expédition et « ma seconde commande », l\'autre en route : R6', () => {
    const e = entree('Re: Votre commande #15432 a été expédiée', 'Bonjour, elle arrive quand ? Et ma seconde commande ?', [ANCIENNE], EN_ROUTE);
    e.A = cl({ passages: ['elle arrive quand'] }); e.B = e.A;
    laisse(router(e), R6, 'R6');
  });
});

// Cas de Simon (décision 8, 2026-11-16, rétablie par l'orchestrateur le 2026-11-17) : la cliente répond à l'e-mail d'expédition de la boutique
// pour demander si sa commande est partie ; une autre de ses commandes, plus ancienne, est encore en cours : le service répond sur la commande
// de la notification. La même réponse qui évoque l'autre commande reste à l'équipe (filet).
describe('cas de Simon : réponse à la notification, autre commande plus ancienne en cours', () => {
  const EN_ROUTE_S = {
    etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED' as const, immobileJO: 1, changementEtatDate: true, expedieeIlYaJours: 1,
    creeeIlYaJours: 3, creeeIlYaJO: 2, colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }],
  };
  const OBJET_EXP = 'Re: Votre commande #15432 a été expédiée';
  const jouer = (texte: string, c: Partial<CommandeLue> = {}): Sortie => {
    const e = entree(OBJET_EXP, texte, [ANCIENNE], c);
    e.A = cl({ passages: [texte.slice(9, 30)] }); e.B = e.A;
    return router(e);
  };
  it('« ma commande est-elle partie ? » : T10 (en préparation) ou T11 (en route)', () => {
    repond(jouer('Bonjour, ma commande est-elle partie ? Merci.'), 'T10');
    repond(jouer('Bonjour, ma commande est-elle partie ? Merci.', EN_ROUTE_S), 'T11');
    repond(router(entree(NOTIF, QUESTION, [ANCIENNE])), 'T10');
  });
  it('« et ma seconde commande ? » : exception R6, dans les deux états', () => {
    laisse(jouer('Bonjour, ma commande est-elle partie ? Et ma seconde commande ?'), R6, 'R6');
    laisse(jouer('Bonjour, ma commande est-elle partie ? Et ma seconde commande ?', EN_ROUTE_S), R6, 'R6');
  });
  it('témoins de la levée : concurrente PLUS RÉCENTE que la commande de la notification : R6 ; F1 et T1 gardent le veto plein', () => {
    laisse(router(entree(OBJET_EXP, QUESTION, [RECENTE], EN_ROUTE_S)), R6, 'R6');
  });
});

// Arbitrage du 2026-11-17 : la porte « vocabulaire fermé » du suivi est retirée ; une phrase banale, une signature inconnue, un jour ou un
// pictogramme ne ferment plus le suivi. Limite R6-TEXTE-SEUL (tasks/todo.md) : une autre commande évoquée hors lexique, n° écrit, peut répondre.
describe('arbitrage du 2026-11-17 : le texte banal d\'un suivi répond', () => {
  const EN_ROUTE_A = {
    etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', fulfillment: 'FULFILLED' as const, immobileJO: 1, changementEtatDate: true, expedieeIlYaJours: 1,
    creeeIlYaJours: 3, creeeIlYaJO: 2, colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }],
  };
  for (const t of [
    'Bonjour, ma commande n°15432 est-elle partie ? Merci, Nadia Fictive',
    'Bonjour, ma commande n°15432 est-elle partie depuis lundi ? Bonne journée, Hugo Bernard',
    'Bonjour, ma commande n°15432 est bloquée depuis plusieurs jours ? Merci 🙏',
  ]) {
    it(`« ${t} » : T10 et T11, seule commande ou autre en cours (n° écrit)`, () => {
      for (const autres of [[], [ANCIENNE]]) {
        const r = (c: Partial<CommandeLue>): Sortie => {
          const e = entree('', t, autres, c);
          e.A = cl({ passages: [t.slice(9, 30)] }); e.B = e.A;
          return router(e);
        };
        repond(r({}), 'T10');
        repond(r(EN_ROUTE_A), 'T11');
      }
    });
  }
});
