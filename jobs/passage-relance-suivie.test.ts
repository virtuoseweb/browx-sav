// RELANCE-NOUVEAU-FIL-1219 (R11 a) : une cliente relance dans un fil neuf, sous la citation d'un message envoyé d'une adresse de la boutique, alors que
// l'équipe est la dernière autrice d'un autre fil du même demandeur : le dossier est suivi par une personne, le service ne répond pas (exception
// `relance_dossier_suivi`). Mesure du 2026-12-19 (1 110 fils gardés) : 15 fils, dont 7 recevaient un modèle en simulation. Jamais en rejeu ; sans la
// lecture en base, sans citation ou sans réponse de l'équipe ailleurs, la route est celle d'avant.
// Doublures : Gmail, Shopify, Futurlog, classifieurs (aucun réseau). Données fictives seulement.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import { exclusionDure, filHumain } from '../core/exclusions-dures.ts';
import type { SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation, resumerEnvoisDuFil, resumerTicketsF1 } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import { citeUnMessageDeLaBoutique } from './entree.ts';
import type { PaireObservation } from './entree.ts';
import { JOURS_RELANCE_SUIVIE, executerPassage } from './passage.ts';
import type { Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const DEMANDE = 'Bonjour, où en est ma commande ? Je ne la vois pas arriver. Merci';
const CITATION = (adresse: string): string => `\n\nLe lun. 9 nov. 2026 à 10:12, Service client <${adresse}> a écrit :\n> Bonjour, nous avons relancé le transporteur et revenons vers vous.\n> Le service client`;
const RELANCE = `${DEMANDE}${CITATION(BOITE)}`;
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 0 };

const msg = (texte: string, p: Partial<MessageGmail> = {}): MessageGmail => ({
  id: 'm1', labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  de: { nom: 'Cliente Test', adresse: CLIENTE }, repondreA: null, a: [], objet: 'Re: Ma commande', texte, piecesJointes: false, ...p,
});
const classe: SortieClassifieur = {
  intention: 'suivi_colis', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: { manque: 'numero_commande' },
  instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est ma commande'], raisonSociale: null,
};

async function lancer(o: { messages?: MessageGmail[]; ailleurs?: boolean | null; rejeu?: number } = {}) {
  const fils: Record<string, FilGmail> = { f: { id: 'f', messages: o.messages ?? [msg(RELANCE)] } };
  const classif: ResultatClassifieur = { ok: true, modele: 'faux', sortie: classe, usage };
  const enregistres: DecisionEntree[] = [];
  const lectures: { hache: string; filId: string; depuis: Date }[] = [];
  const sources: Sources = {
    listerFils: async () => Object.keys(fils).map((id) => ({ id, historyId: null })),
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classif,
    classifierB: async () => classif,
  };
  const stockage: Stockage = {
    etatDuFil: async () => null,
    ecrireEtat: async () => {},
    compterEchec: async () => 1,
    numerosDuDemandeur: async () => [],
    autreCasSurCommande: async () => false,
    envoisDuFil: async () => resumerEnvoisDuFil([]),
    envoisRecents: async () => [],
    ticketF1: async () => resumerTicketsF1([]),
    observer: async (vues, instant) => new Map<string, PaireObservation>(vues.map((v) => [v.commande, { ancienne: null, nouvelle: fusionnerObservation(null, v, instant) }])),
    enregistrer: async (d) => { enregistres.push(d); return enregistres.length; },
    ...(o.ailleurs === null ? {} : {
      equipeDerniereAilleurs: async (hache: string, filId: string, depuis: Date) => { lectures.push({ hache, filId, depuis }); return o.ailleurs ?? true; },
    }),
  };
  const bilan = await executerPassage(sources, stockage, {
    boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h', versionRouteur: 'routeur-test', journal: () => {},
    ...(o.rejeu === undefined ? {} : { rejeu: o.rejeu }),
  });
  return { d: enregistres[0]!, bilan, lectures };
}
const cle = (d: DecisionEntree): string => `${d.sortie.route}/${d.sortie.codeMessage ?? '-'}/${d.sortie.motif}`;
const AVANT = 'modele_brow_x/T9/t9_precision';

describe('RELANCE-NOUVEAU-FIL-1219 : citation d\'un message de la boutique', () => {
  it('en-tête « Le … <adresse> a écrit : » de la boutique : lu ; adresse d\'un tiers, aucune citation, adresse dans le corps seul : non', () => {
    assert.equal(citeUnMessageDeLaBoutique(RELANCE, BOITE), true);
    assert.equal(citeUnMessageDeLaBoutique(`${DEMANDE}${CITATION('contact@browx.example')}`, BOITE), true, 'autre adresse du domaine de la boutique');
    assert.equal(citeUnMessageDeLaBoutique(`${DEMANDE}${CITATION('amie@exemple.test')}`, BOITE), false);
    assert.equal(citeUnMessageDeLaBoutique(DEMANDE, BOITE), false);
    assert.equal(citeUnMessageDeLaBoutique(`${DEMANDE}\nJ'ai écrit à ${BOITE} hier, sans réponse.`, BOITE), false);
  });
});

describe('RELANCE-NOUVEAU-FIL-1219 : la relance d\'un dossier suivi dans executerPassage', () => {
  it('fil neuf qui cite la boutique, équipe dernière autrice d\'un autre fil : exception relance_dossier_suivi, aucune réponse', async () => {
    const { d, bilan, lectures } = await lancer();
    assert.equal(cle(d), 'exception/-/relance_dossier_suivi');
    assert.deepEqual([d.sortie.regle, d.sortie.actions], ['R11 a', []]);
    assert.equal(d.entree!.contexte.relanceDossierSuivi, true);
    assert.deepEqual([bilan.comptes?.relance_fil_cite_boutique, bilan.comptes?.relance_fil_equipe_ailleurs], [1, 1]);
    // Une lecture, du demandeur haché (jamais l'adresse), hors de ce fil, sur la fenêtre de la règle.
    assert.equal(lectures.length, 1);
    assert.ok(lectures[0]!.hache.length >= 32 && !lectures[0]!.hache.includes('@'));
    assert.deepEqual([lectures[0]!.filId, lectures[0]!.depuis.toISOString()], ['f', new Date(MAINTENANT.getTime() - JOURS_RELANCE_SUIVIE * 86_400_000).toISOString()]);
    // Le dossier vaut un fil repris : fermé au dernier recours en réel, joué en ombre comme un fil repris.
    assert.equal(filHumain(d.entree!), true);
    assert.equal(exclusionDure({ entree: d.entree!, sortie: d.sortie, texte: DEMANDE, ombre: false }), 'fil_humain');
    assert.notEqual(exclusionDure({ entree: d.entree!, sortie: d.sortie, texte: DEMANDE, ombre: true }), 'fil_humain');
  });

  it('même fil, l\'équipe n\'a écrit dans aucun autre fil : route d\'avant, le cas est compté', async () => {
    const { d, bilan, lectures } = await lancer({ ailleurs: false });
    assert.equal(cle(d), AVANT);
    assert.equal(d.entree!.contexte.relanceDossierSuivi, undefined);
    assert.equal(filHumain(d.entree!), false);
    assert.deepEqual([bilan.comptes?.relance_fil_cite_boutique, bilan.comptes?.relance_fil_equipe_ailleurs, lectures.length], [1, undefined, 1]);
  });

  it('sans citation, citation d\'un tiers, ou stockage sans la lecture : aucune lecture en base, route d\'avant', async () => {
    for (const [nom, o] of [
      ['sans citation', { messages: [msg(DEMANDE)] }],
      ['citation d\'un tiers', { messages: [msg(`${DEMANDE}${CITATION('amie@exemple.test')}`)] }],
    ] as const) {
      const { d, bilan, lectures } = await lancer({ messages: [...o.messages] });
      assert.equal(cle(d), AVANT, nom);
      assert.deepEqual([lectures.length, bilan.comptes?.relance_fil_cite_boutique, d.entree!.contexte.relanceDossierSuivi], [0, undefined, undefined], nom);
    }
    const sans = await lancer({ ailleurs: null });
    assert.equal(cle(sans.d), AVANT);
    assert.deepEqual([sans.bilan.comptes?.relance_fil_cite_boutique, sans.d.entree!.contexte.relanceDossierSuivi], [1, undefined]);
  });

  it('rejeu : jamais lu, jamais posé (l\'état de la base n\'est pas celui du jour du message)', async () => {
    const { d, bilan, lectures } = await lancer({ rejeu: 1 });
    assert.equal(cle(d), AVANT);
    assert.deepEqual([lectures.length, bilan.comptes?.relance_fil_cite_boutique, d.entree!.contexte.relanceDossierSuivi], [0, undefined, undefined]);
  });

  it('l\'équipe a déjà écrit dans CE fil : c\'est le fil repris d\'avant (fil_humain), pas une relance', async () => {
    const equipe = msg('Bonjour, nous avons relancé le transporteur.', { id: 'm0', labelIds: ['SENT'], date: Date.parse('2026-11-09T09:00:00Z'), de: { nom: 'Service client', adresse: BOITE }, a: [{ nom: '', adresse: CLIENTE }] });
    const { d, lectures } = await lancer({ messages: [msg(DEMANDE, { id: 'ma', date: Date.parse('2026-11-08T07:00:00Z'), objet: 'Ma commande' }), equipe, msg(RELANCE)] });
    assert.equal(d.sortie.motif, 'fil_humain');
    assert.equal(lectures.length, 0);
  });
});
