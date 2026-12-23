// COLIS-IMMOBILE-1223 (Brow.X, 2026-12-23, commande #19541 : « Créer automatiquement un ticket auprès de Futurlog […] Répondre automatiquement à la cliente ») :
// colis immobile chez le transporteur, réclamation F1 puis T2 en réel, seulement si aucun ticket Futurlog ne porte déjà la commande.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { CommandeLue, Entree, Signal, Sortie, SortieClassifieur, TicketsCommande } from './route/types.ts';

const NUMERO = '#19541';
// Décor de la production : mardi 22 décembre 2026 à 0 h 58 (Paris), dernier événement Colis Privé le jeudi 17, état Futurlog « pris en charge » vu depuis le 20.
const MAINTENANT = '2026-12-21T22:58:00Z';
const TEXTE = 'Bonjour, je vous contacte au sujet de ma commande #19541. Le colis envoyé via Colis Privé est bloqué depuis le 17 décembre au stade « pris en charge », sans aucune mise à jour depuis. Merci';
const SUIVI = { source: 'colis_prive', etape: 'pris_en_charge', dernierEvenementLe: '2026-12-17', livreLe: null } as const;

const lecture = (signaux: Signal[]): SortieClassifieur => ({
  intention: 'suivi_colis', sousType: null, numero: '19541', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux, articlesCites: [],
  passages: ['Le colis envoyé via Colis Privé est bloqué depuis le 17 décembre'], raisonSociale: null,
});

interface Options { texte?: string; signaux?: Signal[]; tickets?: TicketsCommande | null; commande?: Partial<CommandeLue>; maintenant?: string }
function decider(o: Options = {}): Sortie {
  const texte = o.texte ?? TEXTE;
  const passage = texte === TEXTE ? {} : { passages: [texte] };
  const commande: CommandeLue = {
    numero: NUMERO, etat: 55, etatsColis: [55], carrierCode: 'CPR_72A', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null, immobileJO: 1, changementEtatDate: true,
    colisSuivi: [{ numeroSuivi: 'AB1234567845', url: 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=AB1234567845' }], preuveTransporteur: null, creeeIlYaJours: 6,
    expedieeIlYaJours: 4, livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false, annulee: false,
    articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false, emailIdentique: true, codePostal: null,
    raisonSociale: null, prenom: 'Camille', suiviTransporteur: SUIVI, ...o.commande,
  };
  const recuLe = '2026-12-21T22:01:00Z';
  const e: Entree = {
    contexte: {
      maintenant: o.maintenant ?? MAINTENANT, mode: 'a', passage: null, fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null, ticketF1: null, rebondNotreEnvoi: false,
      ticketF1Ouvert: false, ...(o.tickets === null ? {} : { ticketsFuturlog: { [NUMERO]: o.tickets ?? 'aucun' } }),
    },
    canal: 'email', categorie: null, objet: '', messages: [{ texte, recuLe }], texteMasque: '', piecesJointes: 0, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null, validationHumaine: false,
      messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false, envoiAmbigu: null,
    },
    A: { ...lecture(o.signaux ?? ['evenement_transporteur']), ...passage }, B: { ...lecture(o.signaux ?? ['evenement_transporteur']), ...passage },
    commandes: { [NUMERO]: commande }, autresCommandes: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
  } as unknown as Entree;
  return router(e);
}
const cle = (s: Sortie): string => `${s.route}/${s.routeAujourdhui}/${s.codeMessage ?? '-'}/${s.motif}/${s.actions.join(',')}`;
const F1_T2 = 'flux_1_C/flux_1_C/T2/colis_immobile_suivi_lu/F1';
const sansTicket = (s: Sortie, motif: string, quoi?: string): void => {
  assert.equal(s.routeAujourdhui, 'exception', quoi ?? motif);
  assert.equal(s.motif, motif, quoi);
};

describe('COLIS-IMMOBILE-1223 : le cas de la #19541', () => {
  it('bloqué depuis le 17 chez Colis Privé, aucun ticket : F1 puis T2 en réel, malgré le signal lu par A et B seuls', () => {
    const s = decider();
    assert.equal(cle(s), F1_T2);
    assert.ok(s.diagnostic.concordance?.includes('signal_evenement_colis_immobile'));
  });
  it('sans signal : la même sortie, avant nos bornes tirées de Futurlog (immobileJO à 1, 0 ou inconnu)', () => {
    for (const immobileJO of [0, 1, 4, null]) assert.equal(cle(decider({ signaux: [], commande: { immobileJO } })), F1_T2, String(immobileJO));
  });
  it('un ticket Futurlog existe déjà (ouvert, ou réglé depuis peu) : jamais un second', () => {
    for (const tickets of ['ouvert', 'recent'] as const) {
      const s = decider({ tickets });
      assert.equal(cle(s), 'exception/exception/-/ticket_futurlog_existant/', tickets);
    }
  });
  it('un ticket réglé depuis plus de sept jours n\'empêche pas la réclamation du colis immobile, en réel', () => {
    assert.equal(cle(decider({ tickets: 'ancien' })), F1_T2);
  });
  it('tickets non relus (portail en panne) : aucune réclamation', () => {
    assert.equal(cle(decider({ tickets: 'inconnu' })), 'exception/exception/-/tickets_futurlog_non_relus/');
  });
  it('tickets jamais lus (rejeu) : le routeur d\'avant, le signal bloque', () => {
    assert.equal(cle(decider({ tickets: null })), 'exception/exception/-/signal_evenement_transporteur/');
    assert.equal(decider({ tickets: null, signaux: [], commande: { immobileJO: 4 }, maintenant: '2026-12-23T10:00:00Z' }).routeAujourdhui, 'exception');
  });
});

describe('COLIS-IMMOBILE-1223 : ce qui n\'ouvre pas de réclamation', () => {
  it('un seul jour ouvré sans mouvement, ou un événement du jour', () => {
    assert.notEqual(decider({ signaux: [], maintenant: '2026-12-18T18:00:00Z' }).codeMessage, 'T2');
    assert.notEqual(decider({ signaux: [], commande: { suiviTransporteur: { ...SUIVI, dernierEvenementLe: '2026-12-21' } } }).codeMessage, 'T2');
  });
  it('deux jours ouvrés sans mouvement, mais la cliente ne dit pas que le colis est bloqué : le délai de la ligne C ne change pas', () => {
    const texte = 'Bonjour, où en est ma commande #19541 ? Merci';
    assert.notEqual(decider({ signaux: [], texte }).codeMessage, 'T2');
    assert.equal(decider({ signaux: [], texte, maintenant: '2026-12-22T18:00:00Z' }).codeMessage, 'T2'); // trois jours ouvrés
  });
  it('avis de passage, retour à l\'expéditeur, bureau de poste : le signal bloque toujours', () => {
    for (const mots of ['avis de passage', 'retour à l\'expéditeur', 'bureau de poste'])
      sansTicket(decider({ texte: `Bonjour, ma commande #19541 est bloquée, le suivi dit ${mots}. Merci` }), 'signal_evenement_transporteur', mots);
  });
  it('tentative échouée, point relais ou livré lus chez le transporteur : l\'exception du signal', () => {
    for (const etape of ['tentative_echouee', 'point_relais', 'livre', 'inconnu'] as const)
      sansTicket(decider({ commande: { suiviTransporteur: { ...SUIVI, etape } } }), 'signal_evenement_transporteur', etape);
  });
  it('plusieurs colis dont un seul se lit, ou aucun colis : aucune réclamation', () => {
    for (const etatsColis of [[55, 55], []]) {
      sansTicket(decider({ commande: { etatsColis } }), 'signal_evenement_transporteur');
      assert.notDeepEqual(decider({ signaux: [], commande: { etatsColis, immobileJO: 4 } }).actions, ['F1']);
    }
  });
  it('RENVOI-SUIVI-1223 : commande déjà renvoyée, son colis bloqué lui aussi : jamais une réclamation seule', () => {
    sansTicket(decider({ commande: { renvoi: true } }), 'etat_sans_ligne');
    sansTicket(decider({ signaux: [], commande: { renvoi: true, etat: 40, etatsColis: [40], immobileJO: 4, suiviTransporteur: null } }), 'etat_sans_ligne');
  });
  it('remboursement demandé en même temps : une personne (l\'IA peut répondre), jamais « une réclamation est ouverte » seul', () => {
    sansTicket(decider({ texte: `${TEXTE} Je demande le remboursement.` }), 'etat_sans_ligne');
  });
  it('colis pas encore enlevé par le transporteur : à l\'essai seulement', () => {
    const s = decider({ signaux: [], commande: { etat: 40, etatsColis: [40], immobileJO: 4, suiviTransporteur: { ...SUIVI, etape: 'preparation' } } });
    assert.equal(s.routeAujourdhui, 'exception', cle(s));
  });
  it('autre commande ou santé avec le signal : l\'exception d\'avant', () => {
    assert.equal(decider({ signaux: ['evenement_transporteur', 'autre_commande'] }).routeAujourdhui, 'exception');
    assert.equal(decider({ signaux: ['evenement_transporteur', 'sante'] }).routeAujourdhui, 'exception');
  });
  it('« expédié » depuis longtemps chez Futurlog, mouvement du jour chez le transporteur : aucune réclamation', () => {
    const c = { etat: 40, etatsColis: [40], immobileJO: 4 };
    assert.equal(cle(decider({ signaux: [], commande: { ...c, suiviTransporteur: { ...SUIVI, etape: 'en_transit', dernierEvenementLe: '2026-12-21' } } })), 'exception/exception/-/mouvement_recent_cas_b/');
    assert.equal(cle(decider({ signaux: [], commande: { ...c, suiviTransporteur: null } })), 'flux_1_C/flux_1_C/T2/colis_immobile_reclamation/F1');
  });
  it('la ligne C d\'avant respecte aussi les tickets de l\'équipe', () => {
    const c = { etat: 40, etatsColis: [40], immobileJO: 4, suiviTransporteur: null };
    assert.equal(decider({ signaux: [], commande: c, tickets: 'ouvert' }).motif, 'ticket_futurlog_existant');
  });
});
