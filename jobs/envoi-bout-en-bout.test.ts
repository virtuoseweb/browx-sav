import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { DemandeEnvoi } from '../connectors/gmail-envoi.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import type { CodeAction, EtatFil, SortieClassifieur } from '../core/route/types.ts';
import { ENVOIS_LUS, fusionnerObservation, hacherDemandeur, modesFluxDeLignes, resumerEnvoisDuFil } from '../store/db.ts';
import type { DecisionEntree, EtatDuFil, LigneEnvoi } from '../store/db.ts';
import type { StatutEnvoi } from '../store/schema.ts';
import { creerEcriture } from './actions.ts';
import type { DepotEcriture, ExceptionEnvoi, LigneDue } from './actions.ts';
import type { PaireObservation } from './entree.ts';
import { executerPassage } from './passage.ts';
import type { DemandeTicket } from '../connectors/futurlog-support.ts';
import type { ValidationLue } from '../store/validations.ts';
import type { Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

// Le vrai passage (lecture, routeur, décision), le vrai planificateur et le vrai exécuteur (jobs/actions.ts) sur des faux Gmail, Shopify,
// Futurlog et classifieurs, et un dépôt en mémoire : aucun réseau, aucune base. Le dépôt rejoue les règles de lecture de store/db.ts
// (statuts lus, ligne planifie d'un autre fil comptée comme un envoi) ; leur SQL est prouvé dans store/db.test.ts.
const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const PASSAGE_1 = new Date('2026-11-10T10:00:00Z'); // mardi, 11 h à Paris
const PASSAGE_2 = new Date('2026-11-10T18:30:00Z'); // 19 h 30

const msg = (p: { id: string; date?: string; texte?: string; de?: string; entetes?: Record<string, string> }): MessageGmail => ({
  id: p.id, labelIds: [], date: Date.parse(p.date ?? '2026-11-10T07:00:00Z'), entetes: { 'message-id': `<${p.id}@exemple.test>`, ...p.entetes },
  de: { nom: 'Cliente Test', adresse: p.de ?? CLIENTE }, repondreA: null, a: [], objet: 'Mon colis',
  texte: p.texte ?? 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu.', piecesJointes: false,
});

const AUTHENTIFIE = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };

const nonRecu: SortieClassifieur = {
  intention: 'livre_non_recu', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [],
  articlesCites: [], passages: ['indiqué livré mais je n\'ai rien reçu'], raisonSociale: null,
};
const suivi: SortieClassifieur = { ...nonRecu, numero: '15400', passages: ['indiqué livré mais je n\'ai rien reçu'] };
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 50 };

const commande: CommandeShopify = {
  numero: '#15400', email: CLIENTE, creeeLe: '2026-11-02T10:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED', remboursement: false, articleRembourse: false,
  statutsRetours: [], codePostal: '75001', raisonSociale: null, prenom: 'Prénom', lignes: ['Produit fictif'],
};
const commande2: CommandeShopify = { ...commande, numero: '#15401' };
const expedition: ExpeditionFuturlog = {
  numero: '#15400', etat: 'Livrée', codeEtat: 90, lignesCommande: null,
  colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 90, lignes: null }],
};

const expedition2: ExpeditionFuturlog = { ...expedition, numero: '#15401', colis: [{ ...expedition.colis[0]!, numeroSuivi: 'S2' }] };

interface Ligne extends LigneEnvoi {
  id: number;
  statut: StatutEnvoi;
  detail: string | null;
  route: string;
  actions: CodeAction[];
  variante: string | null;
  prenomPresent: boolean;
  reports: number;
  empreinte: string | null;
}

function monde(classif: () => SortieClassifieur) {
  const fils: Record<string, FilGmail> = {};
  let liste: string[] = [];
  const decisions: (DecisionEntree & { id: number })[] = [];
  const etats = new Map<string, EtatDuFil>();
  const envois: Ligne[] = [];
  const exceptions: ExceptionEnvoi[] = [];
  const envoyes: DemandeEnvoi[] = [];
  const rattachements: (string | null)[][] = []; // [fil, élu auquel le fil est rattaché] à chaque décision
  const comptes: Record<string, number> = {};
  let horloge = PASSAGE_1;
  let tickets = 0;
  // Migration 0038 : validations du fil (comme store/validations.ts : dejaTicket recalculé sur les tickets créés), pièces relues, tickets créés.
  const validations = new Map<string, Omit<ValidationLue, 'dejaTicket'>>();
  const octets = new Map<string, Uint8Array>();
  const ticketsCrees: DemandeTicket[] = [];
  const ticketsOuverts: { commande: string; code: string }[] = [];
  let appelsClassifieur = 0;

  const ok = (s: SortieClassifieur): ResultatClassifieur => ({ ok: true, modele: 'faux', sortie: s, usage });
  const sources: Sources = {
    listerFils: async () => liste.map((id) => ({ id, historyId: null })),
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [expedition, expedition2],
    commandeParNom: async (nom) => (nom === '#15400' ? commande : nom === '#15401' ? commande2 : null),
    commandesDuClient: async () => [commande],
    classifierA: async () => {
      appelsClassifieur++;
      return ok(classif());
    },
    classifierB: async () => {
      appelsClassifieur++;
      return ok(classif());
    },
  };
  const stockage: Stockage = {
    etatDuFil: async (filId) => etats.get(filId) ?? null,
    ecrireEtat: async (filId, etat, dernierMessage) => void etats.set(filId, { etat, dernierMessage }),
    compterEchec: async () => 1,
    numerosDuDemandeur: async (hache, _depuis, sauf) => [...new Set(decisions.filter((d) => d.demandeurHache === hache && d.messageGmail !== sauf).flatMap((d) => d.numerosExtraits))].sort(),
    autreCasSurCommande: async (filId, numero) => decisions.some((d) => d.filId !== filId && (d.sortie.diagnostic.numeroRetenu === numero || d.numerosExtraits.includes(numero))),
    observer: async (vues, instant) => new Map<string, PaireObservation>(vues.map((v) => [v.commande, { ancienne: null, nouvelle: fusionnerObservation(null, v, instant) }])),
    envoisDuFil: async (filId) => resumerEnvoisDuFil(envois.filter((e) => e.filId === filId && (ENVOIS_LUS as readonly string[]).includes(e.statut))
      .map((e) => ({ codeMessage: e.codeMessage, statut: e.statut, le: horloge, messageId: e.messageId }))),
    // Même règle que requeteEnvoisRecents (SQL prouvé dans store/db.test.ts) : envoi lu = même commande citée (ou sans n°), planifie par
    // (demandeur ET n° cité), jamais celle du fil ; l'intention A est celle de la décision de la ligne.
    envoisRecents: async (hache, commandes, _depuis, filId, citees) => envois
      .filter((e) => (ENVOIS_LUS as readonly string[]).includes(e.statut)
        ? (citees.length === 0 ? (hache !== null && e.demandeurHache === hache) || commandes.includes(e.commande ?? '')
          : citees.includes(e.commande ?? '') || (hache !== null && e.demandeurHache === hache && (e.commande === null || e.commande === undefined)))
        : e.statut === 'planifie' && hache !== null && e.demandeurHache === hache && e.filId !== filId
          && (citees.length === 0 || e.commande === null || e.commande === undefined || citees.includes(e.commande)))
      .map((e) => ({ codeMessage: e.codeMessage, statut: e.statut, le: horloge, commande: e.commande ?? null, filId: e.filId, intention: decisions.find((d) => d.id === e.decisionId)?.A?.intention ?? null })),
    ticketF1: async () => ({ etat: null, ouvert: false }),
    validationDuFil: async (filId) => {
      const v = validations.get(filId);
      return v === undefined ? null : { ...v, dejaTicket: ticketsOuverts.some((t) => t.commande === v.commande && t.code === v.codeAction) };
    },
    blocagesRelance: async () => ({ autos: [], manuels: [], ticketsF1: [] }),
    enregistrer: async (d, etat, rattachement) => {
      rattachements.push([d.filId, rattachement.eluFilId]);
      decisions.push({ ...d, id: decisions.length + 1 });
      if (etat !== null) etats.set(d.filId, { etat: etat as EtatFil, dernierMessage: d.messageGmail });
      return decisions.length;
    },
  };
  const depot: DepotEcriture = {
    async planifier(l) {
      const d = decisions.find((x) => x.id === l.decisionId)!;
      const champs = { ...l, route: d.sortie.route, actions: d.sortie.actions, variante: d.sortie.variante, prenomPresent: d.sortie.prenom !== null, reports: 0, detail: null, empreinte: null };
      const existante = envois.find((e) => e.filId === l.filId && e.codeMessage === l.codeMessage);
      if (!existante) {
        envois.push({ ...champs, id: envois.length + 1, statut: 'planifie' } as Ligne);
        return envois.length;
      }
      if (existante.statut !== 'planifie' && existante.statut !== 'annule') return null;
      Object.assign(existante, champs, { statut: 'planifie' });
      return existante.id;
    },
    dus: async (maintenant) => envois.filter((e) => e.statut === 'planifie' && e.auPlusTot! <= maintenant).map((e) => ({ ...e, auPlusTot: e.auPlusTot! }) as unknown as LigneDue),
    reglages: async () => ({ arret: false, envoiActif: true, modeFlux: 'envoi', disjoncteurOuvert: false }),
    nosDuFil: async (filId) => resumerEnvoisDuFil(envois.filter((e) => e.filId === filId && (ENVOIS_LUS as readonly string[]).includes(e.statut))
      .map((e) => ({ codeMessage: e.codeMessage, statut: e.statut, le: horloge, messageId: e.messageId }))).nos,
    marquerPrevu: async (id, empreinte) => {
      const e = envois.find((x) => x.id === id);
      if (e?.statut !== 'planifie') return false;
      Object.assign(e, { statut: 'prevu', empreinte });
      return true;
    },
    rendrePlanifie: async () => {},
    annuler: async (id, detail) => void Object.assign(envois.find((x) => x.id === id)!, { statut: 'annule', detail }),
    annulerEtException: async (id, detail, e) => {
      exceptions.push(e);
      Object.assign(envois.find((x) => x.id === id)!, { statut: 'annule', detail });
    },
    reporter: async () => 1,
    exception: async (e) => void exceptions.push(e),
    issue: async (id, issue) => void Object.assign(envois.find((x) => x.id === id)!, { statut: issue.statut, detail: issue.detail ?? null }),
    issueEtException: async (id, issue, e) => {
      exceptions.push(e);
      Object.assign(envois.find((x) => x.id === id)!, { statut: issue.statut, detail: issue.detail ?? null });
    },
    aReconcilier: async () => [],
    reserverTicket: async (l) => {
      ticketsOuverts.push({ commande: l.commande, code: l.codeAction });
      return ++tickets;
    },
    validation: async (filId) => (await stockage.validationDuFil!(filId)),
    issueTicket: async () => {},
    ticketsAReconcilier: async () => [],
    ticketsCreesSansEmail: async () => [],
    decisionsSansLigne: async () => [],
    issueTicketEtException: async () => {},
  };
  const ecriture = creerEcriture({
    depot, boite: BOITE, plafond: 60, passageMode: 'envoi', journal: () => {},
    outils: {
      lireFil: async (id) => fils[id]!,
      envoyer: async (d) => {
        envoyes.push(d);
        return { id: `g${envoyes.length}`, threadId: null };
      },
      // Commande #15400 présente et saine dans Shopify : relue juste avant le ticket F2 (revue adverse du 2026-11-17, tour 2) ; toute autre : absente.
      commandeShopify: async (n) => (n === '#15400'
        ? { prenom: null, creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'FULFILLED' }
        : null),
      suivi: async () => null, // suivi Futurlog relu à l'exécution (T10 à T12) : commande absente, toute ligne T10 à T12 serait annulée (etat_change)
      creerTicket: async (d) => {
        ticketsCrees.push(d);
        return { ticket: '1', logId: 1 };
      },
      lirePiece: async (messageId, attachmentId) => octets.get(`${messageId}/${attachmentId}`)!,
      horloge: () => horloge,
      attendre: async () => {},
    },
  });
  const tous = modesFluxDeLignes([1, 2, 3, 4].map((n) => ({ cle: `mode_flux_${n}`, valeur: 'envoi' })).concat([{ cle: 'mode_precision', valeur: 'envoi' }]));
  let passageId = 0;
  // `fil` : passage `fil` (relance d'un seul fil, celle que lance la validation dans l'application), décidé de nouveau.
  async function passer(quand: Date, filsDuPassage: string[], fil: string | null = null) {
    liste = filsDuPassage;
    horloge = quand;
    passageId++;
    const bilan = await executerPassage(sources, stockage, {
      boite: BOITE, maintenant: quand, curseur: '2026-11-09T15:00:00.000Z', passageId, passage: '11h', versionRouteur: 'routeur-test', mode: 'envoi', modesFlux: tous,
      apresDecision: ecriture.apresDecision, journal: () => {}, ...(fil === null ? {} : { fil }),
    });
    Object.assign(comptes, bilan.comptes);
    return bilan;
  }
  return {
    rattachements, fils, decisions, etats, envois, exceptions, envoyes, ecriture, passer, comptes, planifie: () => envois.filter((e) => e.statut === 'planifie'),
    validations, octets, ticketsCrees, appelsClassifieur: () => appelsClassifieur,
  };
}

describe('doublon avant le premier envoi : un envoi planifie compte comme un envoi (R4, doublon 7 jours), de bout en bout', () => {
  it('A1 : deux fils du même demandeur, même intention, décidés dans deux passages successifs avant tout envoi : une seule ligne envoyable, le second fil est un doublon rattaché, sans réponse ni exception', async () => {
    const w = monde(() => nonRecu);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', entetes: AUTHENTIFIE })] };
    await w.passer(PASSAGE_1, ['a']);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.codeMessage, e.statut]), [['a', 'T6', 'planifie']], 'témoin : le premier fil planifie son modèle');
    // Avant tout envoi, le même demandeur écrit dans un autre fil (authentifié : un fil non authentifié ne rattache pas, cas suivant).
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', date: '2026-11-10T09:00:00Z', entetes: AUTHENTIFIE })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.motif, b.sortie.codeMessage, b.sortie.actions], ['aucune_action', 'doublon_rattache', null, []]);
    assert.deepEqual(w.rattachements.find((r) => r[0] === 'b'), ['b', 'a'], 'sans n° : rattaché au dossier du premier fil (élu), pas à un dossier neuf');
    assert.equal(w.comptes.doublon_planifie_rattache, 1, 'la règle est comptée à part de R11 e');
    assert.equal(w.exceptions.length, 0, 'aucune exception pour l\'équipe');
    assert.deepEqual(w.envois.map((e) => [e.filId, e.statut]), [['a', 'planifie']], 'une seule ligne envoyable pour ce demandeur');
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, w.envoyes[0]!.filId, w.envois[0]!.statut], [1, 'a', 'envoye']);
  });

  it('A1 : même demandeur, même commande (T7, n° cité par les deux fils), même intention : une seule ligne envoyable ; le second fil est un doublon rattaché, sans réponse', async () => {
    const w = monde(() => suivi);
    const texte = 'Bonjour, ma commande 15400 est indiquée livré mais je n\'ai rien reçu.';
    const entetes = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', texte, entetes })] };
    await w.passer(PASSAGE_1, ['a']);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.codeMessage, e.commande, e.statut]), [['a', 'T7', '#15400', 'planifie']], 'témoin : le premier fil planifie son modèle');
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', texte, entetes, date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const second = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([second.sortie.route, second.sortie.motif, second.sortie.codeMessage, second.sortie.actions], ['aucune_action', 'doublon_rattache', null, []]);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.statut]), [['a', 'planifie']]);
    await w.ecriture.executerDus();
    assert.deepEqual(w.envoyes.map((d) => d.filId), ['a']);
  });

  it('A1 : le second fil n\'est pas authentifié (R13 b) : jamais un doublon muet, exception relance_apres_envoi (comportement d\'avant)', async () => {
    const w = monde(() => nonRecu);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', entetes: AUTHENTIFIE })] };
    await w.passer(PASSAGE_1, ['a']);
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.motif], ['exception', 'relance_apres_envoi']);
    assert.equal(w.comptes.doublon_planifie_rattache ?? 0, 0);
  });

  it('A1 : le second fil apporte le n° que le premier demande (T6 planifie) : il n\'est pas rattaché en silence, exception relance_apres_envoi', async () => {
    let cite: string | null = null;
    const w = monde(() => ({ ...nonRecu, numero: cite }));
    const entetes = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', entetes })] };
    await w.passer(PASSAGE_1, ['a']);
    assert.deepEqual(w.envois.map((e) => [e.codeMessage, e.commande ?? null]), [['T6', null]], 'témoin : T6 planifie, sans n°');
    cite = '15401';
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', texte: 'Bonjour, ma commande 15401 est indiquée livré mais je n\'ai rien reçu.', entetes, date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.motif], ['exception', 'relance_apres_envoi']);
  });

  it('A1 : un signal de santé dans le second fil : exception urgente, jamais un doublon muet', async () => {
    let signaux: SortieClassifieur['signaux'] = [];
    const w = monde(() => ({ ...nonRecu, signaux }));
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', entetes: AUTHENTIFIE })] };
    await w.passer(PASSAGE_1, ['a']);
    signaux = ['sante'];
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', entetes: AUTHENTIFIE, date: '2026-11-10T09:00:00Z', texte: 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu, et j\'ai fait une réaction allergique.' })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.motif, b.sortie.urgente], ['exception', 'relance_apres_envoi', true]);
  });

  it('même demandeur, deux commandes différentes (#15400 puis #15401) : deux dossiers, chaque fil reçoit sa propre réponse', async () => {
    let cite = '15400';
    const w = monde(() => ({ ...suivi, numero: cite }));
    const entetes = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const texte = (n: string): string => `Bonjour, ma commande ${n} est indiquée livré mais je n'ai rien reçu.`;
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', texte: texte('15400'), entetes })] };
    await w.passer(PASSAGE_1, ['a']);
    cite = '15401';
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', texte: texte('15401'), entetes, date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    assert.deepEqual(w.decisions.map((d) => [d.filId, d.sortie.route === 'exception' ? d.sortie.motif : d.sortie.codeMessage]), [['a', 'T7'], ['b', 'T7']]);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.commande, e.statut]), [['a', '#15400', 'planifie'], ['b', '#15401', 'planifie']]);
  });

  it('contre-épreuve A1 : même commande, intention différente : exception relance_apres_envoi, pas de rattachement', async () => {
    let intention: SortieClassifieur['intention'] = 'livre_non_recu';
    const w = monde(() => ({ ...suivi, intention }));
    const entetes = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const texte = 'Bonjour, ma commande 15400 est indiquée livré mais je n\'ai rien reçu.';
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', texte, entetes })] };
    await w.passer(PASSAGE_1, ['a']);
    // Autre intention (pas suivi_colis : les faits de la commande livrée la lisent livre_non_recu, 2026-12-01) : pas de rattachement.
    intention = 'autre_sav';
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', texte, entetes, date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.motif], ['exception', 'relance_apres_envoi']);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.statut]), [['a', 'planifie']]);
  });

  it('contre-épreuve A1 : l\'envoi du premier fil est déjà PARTI, le client relance sur la même commande : relance_apres_envoi (pas un doublon)', async () => {
    const w = monde(() => suivi);
    const entetes = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const texte = 'Bonjour, ma commande 15400 est indiquée livré mais je n\'ai rien reçu.';
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', texte, entetes })] };
    await w.passer(PASSAGE_1, ['a']);
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, w.envois[0]!.statut], [1, 'envoye'], 'témoin : la réponse est partie');
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', texte, entetes, date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.motif], ['exception', 'relance_apres_envoi']);
  });

  it('A2 : une réponse est partie sur #15400 ; le même client écrit sur #15401 : nouveau dossier, traité normalement (T7), pas une relance', async () => {
    let cite = '15400';
    const w = monde(() => ({ ...suivi, numero: cite }));
    const entetes = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const texte = (n: string): string => `Bonjour, ma commande ${n} est indiquée livré mais je n'ai rien reçu.`;
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', texte: texte('15400'), entetes })] };
    await w.passer(PASSAGE_1, ['a']);
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, w.envois[0]!.statut], [1, 'envoye'], 'témoin : la réponse sur #15400 est partie');
    cite = '15401';
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', texte: texte('15401'), entetes, date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.codeMessage, b.sortie.motif === 'relance_apres_envoi'], ['flux_4', 'T7', false]);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.commande, e.statut]), [['a', '#15400', 'envoye'], ['b', '#15401', 'planifie']]);
  });

  it('une nouvelle décision du même fil avant l\'envoi remplace sa propre ligne planifie : pas une relance', async () => {
    const w = monde(() => nonRecu);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1' })] };
    await w.passer(PASSAGE_1, ['a']);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1' }), msg({ id: 'a2', date: '2026-11-10T09:00:00Z', texte: 'Bonjour, toujours rien reçu de mon colis livré.' })] };
    await w.passer(PASSAGE_2, ['a']);
    assert.deepEqual(w.decisions.map((d) => [d.filId, d.messageGmail, d.sortie.codeMessage]), [['a', 'a1', 'T6'], ['a', 'a2', 'T6']]);
    assert.deepEqual(w.envois.map((e) => [e.messageGmail, e.statut]), [['a2', 'planifie']]);
  });
});

describe('fil qui bouge entre la décision et l\'envoi : le passage suivant reprend le fil', () => {
  it('un vrai message du client annule l\'envoi sans exception ; le passage suivant relit le fil (jamais deja_decide), décide sur le nouveau message et l\'envoi part', async () => {
    const w = monde(() => nonRecu);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1' })] };
    await w.passer(PASSAGE_1, ['a']);
    assert.equal(w.etats.get('a')!.dernierMessage, 'a1');
    // Le client réécrit avant l'envoi : l'exécuteur annule, sans exception.
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1' }), msg({ id: 'a2', date: '2026-11-10T11:00:00Z', texte: 'Bonjour, toujours rien reçu de mon colis livré.' })] };
    await w.ecriture.executerDus();
    assert.deepEqual([w.envois[0]!.statut, w.envois[0]!.detail, w.exceptions.length, w.envoyes.length], ['annule', 'nouveau_message', 0, 0]);
    // Passage suivant : le fil n'est pas figé (le dernier message décidé est a1, le dernier message du fil est a2).
    const bilan = await w.passer(PASSAGE_2, ['a']);
    assert.equal(bilan.comptes.deja_decide, undefined);
    assert.deepEqual(w.decisions.map((d) => d.messageGmail), ['a1', 'a2']);
    assert.deepEqual([w.envois.length, w.envois[0]!.messageGmail, w.envois[0]!.statut], [1, 'a2', 'planifie']);
    await w.ecriture.executerDus();
    assert.deepEqual([w.envois[0]!.statut, w.envoyes.length], ['envoye', 1]);
  });

  it('une réponse automatique arrivée avant l\'envoi ne l\'annule pas : l\'envoi part', async () => {
    const w = monde(() => nonRecu);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1' })] };
    await w.passer(PASSAGE_1, ['a']);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1' }), msg({ id: 'a2', date: '2026-11-10T11:00:00Z', entetes: { 'auto-submitted': 'auto-replied' } })] };
    await w.ecriture.executerDus();
    assert.deepEqual([w.envois[0]!.statut, w.envoyes.length, w.exceptions.length], ['envoye', 1, 0]);
  });
});

// Migration 0038 : la validation de l'équipe, puis le passage `fil` qu'elle lance, par le vrai passage, le vrai routeur et le vrai module d'écriture.
// Limite (revue adverse du 2026-11-17, tasks/todo.md VALIDATION-FICHE-INATTEIGNABLE) : la validation est POSÉE PAR LE DÉCOR (w.validations.set). En
// production, la fiche qui l'écrit ne s'ouvre jamais (aucun fil n'atteint `pieces_rattachees` : états d'attente non alimentés) ; ce test prouve la
// suite à partir d'une validation, pas le chemin depuis la décision du routeur.
describe('validation posée par le décor puis passage `fil` : F2 et T5 (pas depuis une décision du routeur)', () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const valider = (w: ReturnType<typeof monde>, vu: string) => w.validations.set('a', {
    id: 1, dossierId: 1, filId: 'a', codeAction: 'F2', commande: '#15400', auteur: 'membre@exemple.test', messageVu: vu, messageCite: 'a1', creeLe: PASSAGE_1,
    variables: { sku: 'LL1274980', quantite: '1', produit_et_quantite_commandes: '1 × Teinte brune', produit_et_quantite_recus: '1 × Teinte blonde' },
    pieces: [{ message: 'a1', partie: '2', rang: 1, fichier: 'piece-1.jpg', format: 'jpeg', taille: JPEG.byteLength }],
  });
  const filAvecPhoto = (w: ReturnType<typeof monde>) => {
    w.fils.a = { id: 'a', messages: [{
      ...msg({ id: 'a1', entetes: AUTHENTIFIE, texte: 'Bonjour, j\'ai reçu la mauvaise teinte, voici la photo.' }), piecesJointes: true,
      pieces: [{ cle: '2', nom: 'IMG_0001.jpeg', type: 'image/jpeg', taille: JPEG.byteLength, attachmentId: 'x1', enLigne: false, emailJoint: false }],
    }] };
    w.octets.set('a1/x1', JPEG);
  };

  it('le passage `fil` décide VALIDE_HUMAIN sans classifieur, ouvre F2 avec la pièce relue, planifie T5 ; relancé, il ne rouvre rien', async () => {
    const w = monde(() => nonRecu);
    filAvecPhoto(w);
    valider(w, 'a1');
    await w.passer(PASSAGE_1, [], 'a');
    const d = w.decisions.at(-1)!;
    assert.deepEqual([d.sortie.route, d.sortie.motif, d.sortie.codeMessage, d.sortie.actions], ['flux_3', 'dossier_valide_f2_t5', 'T5', ['F2']]);
    assert.equal(w.appelsClassifieur(), 0, 'aucun appel de A ni de B');
    assert.deepEqual(w.ticketsCrees.map((t) => [t.commande, t.pieces.map((p) => p.nom)]), [['#15400', ['piece-1.jpg']]]);
    assert.match(w.ticketsCrees[0]!.message, /Message de la cliente :\n\nBonjour, j'ai reçu la mauvaise teinte, voici la photo\./);
    assert.deepEqual(w.envois.map((e) => [e.codeMessage, e.commande, e.statut]), [['T5', '#15400', 'planifie']]);
    await w.passer(PASSAGE_2, [], 'a');
    const second = w.decisions.at(-1)!;
    assert.deepEqual([second.sortie.route, second.sortie.motif, w.ticketsCrees.length], ['exception', 'dossier_deja_ticket', 1]);
  });

  it('un message de la cliente arrivé après la validation la périme : décidé comme tout fil, aucun ticket', async () => {
    const w = monde(() => nonRecu);
    filAvecPhoto(w);
    valider(w, 'a1');
    w.fils.a!.messages.push(msg({ id: 'a2', entetes: AUTHENTIFIE, date: '2026-11-10T08:00:00Z', texte: 'Finalement je garde le produit, merci.' }));
    await w.passer(PASSAGE_1, [], 'a');
    const d = w.decisions.at(-1)!;
    assert.notEqual(d.sortie.motif, 'dossier_valide_f2_t5');
    assert.deepEqual([w.ticketsCrees.length, d.sortie.actions.includes('F2')], [0, false]);
  });
});
