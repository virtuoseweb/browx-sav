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
import type { Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

// Le vrai passage (lecture, routeur, décision), le vrai planificateur et le vrai exécuteur (jobs/actions.ts) sur des faux Gmail, Shopify,
// Futurlog et classifieurs, et un dépôt en mémoire : aucun réseau, aucune base. Le dépôt rejoue les règles de lecture de store/db.ts
// (statuts lus, ligne planifie d'un autre fil comptée comme un envoi) ; leur SQL est prouvé dans store/db.test.ts.
const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const PASSAGE_1 = new Date('2026-11-10T10:00:00Z'); // mardi, 11 h à Paris
const PASSAGE_2 = new Date('2026-11-10T15:00:00Z'); // 16 h

const msg = (p: { id: string; date?: string; texte?: string; de?: string; entetes?: Record<string, string> }): MessageGmail => ({
  id: p.id, labelIds: [], date: Date.parse(p.date ?? '2026-11-10T07:00:00Z'), entetes: { 'message-id': `<${p.id}@exemple.test>`, ...p.entetes },
  de: { nom: 'Cliente Test', adresse: p.de ?? CLIENTE }, repondreA: null, a: [], objet: 'Mon colis',
  texte: p.texte ?? 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu.', piecesJointes: false,
});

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
  const comptes: Record<string, number> = {};
  let horloge = PASSAGE_1;
  let tickets = 0;

  const ok = (s: SortieClassifieur): ResultatClassifieur => ({ ok: true, modele: 'faux', sortie: s, usage });
  const sources: Sources = {
    listerFils: async () => liste,
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [expedition, expedition2],
    commandeParNom: async (nom) => (nom === '#15400' ? commande : nom === '#15401' ? commande2 : null),
    commandesDuClient: async () => [commande],
    classifierA: async () => ok(classif()),
    classifierB: async () => ok(classif()),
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
    // Même règle que requeteEnvoisRecents (SQL prouvé dans store/db.test.ts) : planifie compte par (demandeur ET n° cité), jamais celle du fil.
    envoisRecents: async (hache, commandes, _depuis, filId, citees) => envois
      .filter((e) => (ENVOIS_LUS as readonly string[]).includes(e.statut)
        ? (hache !== null && e.demandeurHache === hache) || commandes.includes(e.commande ?? '')
        : e.statut === 'planifie' && hache !== null && e.demandeurHache === hache && e.filId !== filId
          && (citees.length === 0 || e.commande === null || e.commande === undefined || citees.includes(e.commande)))
      .map((e) => ({ codeMessage: e.codeMessage, statut: e.statut, le: horloge })),
    ticketF1: async () => ({ etat: null, ouvert: false }),
    enregistrer: async (d, etat) => {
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
    reserverTicket: async () => ++tickets,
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
      prenom: async () => null,
      creerTicket: async () => ({ ticket: '1', logId: 1 }),
      horloge: () => horloge,
      attendre: async () => {},
    },
  });
  const tous = modesFluxDeLignes([1, 2, 3, 4].map((n) => ({ cle: `mode_flux_${n}`, valeur: 'envoi' })).concat([{ cle: 'mode_precision', valeur: 'envoi' }]));
  let passageId = 0;
  async function passer(quand: Date, filsDuPassage: string[]) {
    liste = filsDuPassage;
    horloge = quand;
    passageId++;
    const bilan = await executerPassage(sources, stockage, {
      boite: BOITE, maintenant: quand, curseur: '2026-11-09T15:00:00.000Z', passageId, passage: '11h', versionRouteur: 'routeur-test', mode: 'envoi', modesFlux: tous,
      apresDecision: ecriture.apresDecision, journal: () => {},
    });
    Object.assign(comptes, bilan.comptes);
    return bilan;
  }
  return { fils, decisions, etats, envois, exceptions, envoyes, ecriture, passer, comptes, planifie: () => envois.filter((e) => e.statut === 'planifie') };
}

describe('doublon avant le premier envoi : un envoi planifie compte comme un envoi (R4, doublon 7 jours), de bout en bout', () => {
  it('deux fils du même demandeur, décidés dans deux passages successifs avant tout envoi : une seule ligne envoyable, le second fil sort en exception sans réponse', async () => {
    const w = monde(() => nonRecu);
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1' })] };
    await w.passer(PASSAGE_1, ['a']);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.codeMessage, e.statut]), [['a', 'T6', 'planifie']], 'témoin : le premier fil planifie son modèle');
    // Avant tout envoi, le même demandeur écrit dans un autre fil.
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const b = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([b.sortie.route, b.sortie.motif, b.sortie.codeMessage], ['exception', 'relance_apres_envoi', null]);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.statut]), [['a', 'planifie']], 'une seule ligne envoyable pour ce demandeur');
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, w.envoyes[0]!.filId, w.envois[0]!.statut], [1, 'a', 'envoye']);
  });

  it('même demandeur, même commande (T7, n° cité par les deux fils) : une seule ligne envoyable ; le second fil sort en exception relance_apres_envoi, lien avec le premier cas, sans réponse', async () => {
    const w = monde(() => suivi);
    const texte = 'Bonjour, ma commande 15400 est indiquée livré mais je n\'ai rien reçu.';
    const entetes = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    w.fils.a = { id: 'a', messages: [msg({ id: 'a1', texte, entetes })] };
    await w.passer(PASSAGE_1, ['a']);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.codeMessage, e.commande, e.statut]), [['a', 'T7', '#15400', 'planifie']], 'témoin : le premier fil planifie son modèle');
    w.fils.b = { id: 'b', messages: [msg({ id: 'b1', texte, entetes, date: '2026-11-10T09:00:00Z' })] };
    await w.passer(PASSAGE_2, ['b']);
    const second = w.decisions.find((d) => d.filId === 'b')!;
    assert.deepEqual([second.sortie.route, second.sortie.motif, second.sortie.codeMessage, second.sortie.actions], ['exception', 'relance_apres_envoi', null, []]);
    assert.deepEqual(w.envois.map((e) => [e.filId, e.statut]), [['a', 'planifie']]);
    await w.ecriture.executerDus();
    assert.deepEqual(w.envoyes.map((d) => d.filId), ['a']);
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
