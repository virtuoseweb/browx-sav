// RENVOI-PROPOSE-1219 : en rejeu, un fil sans n° écrit dont l'expéditrice n'a qu'une commande d'avant son message garde cette commande jusqu'à l'entrée
// du routage final (commandeSeuleDuClient), pour la préparation simulée d'un renvoi ou d'une adresse. Le routeur ne la lit jamais : la route reste celle
// d'avant (COMMANDE-PRESUMEE-1219, présomption mesurée le 2026-12-19 sur 50 conversations, aucune réponse gagnée, retirée). Hors rejeu : rien.
// Doublures : Gmail, Shopify, Futurlog, classifieurs (aucun réseau). Données fictives seulement.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import type { SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation, resumerEnvoisDuFil, resumerTicketsF1 } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import type { PaireObservation } from './entree.ts';
import { executerPassage } from './passage.ts';
import type { Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const N = '#15400';
const SANS_NUMERO = 'Bonjour, où en est ma commande ? Je ne la vois pas arriver. Merci';
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 0 };

const msg = (texte: string): MessageGmail => ({
  id: 'm1', labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  de: { nom: 'Cliente Test', adresse: CLIENTE }, repondreA: null, a: [], objet: 'Ma commande', texte, piecesJointes: false,
});
const classe = (numero: string | null, passage: string): SortieClassifieur => ({
  intention: 'suivi_colis', sousType: null, numero, langue: 'fr', mixed: false, precisionRequise: numero === null ? { manque: 'numero_commande' } : null,
  instructionDetectee: false, signaux: [], articlesCites: [], passages: [passage], raisonSociale: null,
});
const commande = (p: Partial<CommandeShopify> = {}): CommandeShopify => ({
  numero: N, email: CLIENTE, creeeLe: '2026-11-02T10:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED', remboursement: false, articleRembourse: false,
  statutsRetours: [], codePostal: '75001', raisonSociale: null, prenom: 'Prénom', lignes: ['Produit fictif'], ...p,
});
const expedition: ExpeditionFuturlog = {
  numero: N, etat: 'Expédiée', codeEtat: 40, lignesCommande: null,
  colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }],
};

async function lancer(o: { texte?: string; rejeu?: number; historique?: CommandeShopify[] } = {}) {
  const texte = o.texte ?? SANS_NUMERO;
  const ecrit = /15400/.test(texte);
  const fils: Record<string, FilGmail> = { f: { id: 'f', messages: [msg(texte)] } };
  const classif: ResultatClassifieur = { ok: true, modele: 'faux', sortie: classe(ecrit ? '15400' : null, ecrit ? 'où en est ma commande 15400' : 'où en est ma commande'), usage };
  const enregistres: DecisionEntree[] = [];
  const noms: string[] = [];
  const sources: Sources = {
    listerFils: async () => Object.keys(fils).map((id) => ({ id, historyId: null })),
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [expedition],
    commandeParNom: async (nom) => { noms.push(nom); return nom === N ? commande() : null; },
    commandesDuClient: async () => o.historique ?? [commande()],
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
  };
  const bilan = await executerPassage(sources, stockage, {
    boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h', versionRouteur: 'routeur-test', journal: () => {},
    ...(o.rejeu === undefined ? {} : { rejeu: o.rejeu }),
  });
  return { d: enregistres[0]!, bilan, noms };
}
const cle = (d: DecisionEntree): string => `${d.sortie.route}/${d.sortie.codeMessage ?? '-'}/${d.sortie.motif}`;

const ECRIT = 'Bonjour, où en est ma commande 15400 ? Je ne la vois pas arriver. Merci';

describe('RENVOI-PROPOSE-1219 : la seule commande de l\'expéditrice dans executerPassage', () => {
  it('rejeu, n° écrit (témoin) : le flux 1 ouvre la réclamation, aucune commande seule posée', async () => {
    const { d, bilan } = await lancer({ texte: ECRIT, rejeu: 1 });
    assert.equal(cle(d), 'flux_1_C/T2/colis_immobile_reclamation');
    assert.equal(d.entree!.commandeSeuleDuClient, undefined);
    assert.equal(bilan.comptes?.commande_seule_historique_une, undefined);
  });

  it('rejeu, sans n° écrit : la commande seule est sur l\'entrée finale, le routeur ne la lit pas (la route demande toujours le n°)', async () => {
    const { d, bilan, noms } = await lancer({ rejeu: 1 });
    assert.equal(cle(d), 'modele_brow_x/T9/t9_precision');
    assert.equal(d.sortie.diagnostic.numeroRetenu, null);
    assert.deepEqual(Object.keys(d.entree!.commandes), []);
    assert.deepEqual([d.entree!.commandeSeuleDuClient?.numero, d.entree!.commandeSeuleDuClient?.emailIdentique], [N, true]);
    assert.equal(bilan.comptes?.commande_seule_historique_une, 1);
    assert.deepEqual(noms, []); // aucune lecture Shopify de plus : l'historique déjà lu suffit
  });

  it('hors rejeu : aucune commande seule posée, aucun compte', async () => {
    const { d, bilan } = await lancer();
    assert.equal(cle(d), 'modele_brow_x/T9/t9_precision');
    assert.equal(d.entree!.commandeSeuleDuClient, undefined);
    assert.deepEqual([bilan.comptes?.commande_seule_historique_une, bilan.comptes?.commande_seule_historique_aucune], [undefined, undefined]);
  });

  it('rejeu, deux commandes d\'avant le message, une commande créée après, ou aucune : rien n\'est posé, le cas est compté', async () => {
    for (const [historique, compte] of [
      [[commande(), commande({ numero: '#15300', creeeLe: '2026-10-20T10:00:00Z' })], 'plusieurs'],
      [[commande({ creeeLe: '2026-11-10T08:00:00Z' })], 'aucune'],
      [[], 'aucune'],
    ] as const) {
      const { d, bilan } = await lancer({ rejeu: 1, historique: [...historique] });
      assert.equal(d.entree!.commandeSeuleDuClient, undefined, compte);
      assert.equal(d.sortie.diagnostic.numeroRetenu, null);
      assert.equal(bilan.comptes?.[`commande_seule_historique_${compte}`], 1, compte);
    }
  });
});
