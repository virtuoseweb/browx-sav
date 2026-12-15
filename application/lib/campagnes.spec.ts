// Campagnes SAV (lot L9) : faux dépôts, faux Gmail (fetch global simulé, aucun appel réseau). Une cible `message` passe par le VRAI chemin de
// l'envoi manuel du lot L6 (preparerEnvoiManuel, outilsEnvoiManuelReels) : mêmes refus, brouillon marqué, jamais d'envoi, jamais le texte en base.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessais } from '../../connectors/gmail.ts';
import { empreinteTexte } from '../../connectors/gmail-brouillons.ts';
import { CRITERES_VIDES } from '../../store/campagnes.ts';
import type { LigneApercu, NouvelleCampagne } from '../../store/campagnes.ts';
import { hacherDemandeur } from '../../store/db.ts';
import { APERCU_MAX, CIBLES_MAX, REFUS_PASSAGERS, apercuDe, controlerRelanceCampagne, creerCampagne, exclusionDe, terminerCampagne, traiterCibleMessage } from './campagnes.ts';
import type { CampagneLue, DepotCampagne, DepotCible, DepotRelanceCampagne } from './campagnes.ts';
import { corpsDispatch, lancerPassage } from './declencheur.ts';
import { outilsEnvoiManuelReels } from './envoi-manuel.ts';
import type { DepotEnvoiManuel } from './envoi-manuel.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const ADMIN = 'admin@exemple.test';
const TEXTE = 'Bonjour,\nLe transporteur annonce un retard.';
const ENV = { GOOGLE_REFRESH_TOKEN: 'rt', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', SAV_MAILBOX: BOITE };

const ligne = (n: number, o: Partial<LigneApercu> = {}): LigneApercu => ({
  dossierId: n, avecDemandeur: true, flux: 'flux_1', commande: null, majLe: new Date('2026-11-10T10:00:00Z'), closLe: null, filId: `f${n}`, nbFils: 1,
  route: 'exception', motif: 'm', routeAujourdhui: 'exception', autos: [], manuels: [], ticketsF1: [], groupeDemandeur: n, ...o,
});

describe('aperçu : exclusions (règle de la relance d\'un fil) et plafond', () => {
  it('chaque blocage exclut avec son motif ; sans fil ni demandeur exclus d\'abord ; plusieurs fils : la cible est le fil retenu par la requête', () => {
    assert.equal(exclusionDe(ligne(1)), null);
    assert.equal(exclusionDe(ligne(1, { filId: null })), 'sans_fil');
    assert.equal(exclusionDe(ligne(1, { avecDemandeur: false, autos: ['planifie'] })), 'sans_demandeur');
    assert.equal(exclusionDe(ligne(1, { autos: ['ambigu'] })), 'envoi_automatique_en_attente');
    assert.equal(exclusionDe(ligne(1, { manuels: ['planifie'] })), 'message_manuel_en_attente');
    assert.equal(exclusionDe(ligne(1, { manuels: ['ambigu'] })), 'message_manuel_incertain');
    assert.equal(exclusionDe(ligne(1, { ticketsF1: ['prevu'] })), 'ticket_f1_en_cours');
    const a = apercuDe([ligne(1, { nbFils: 3 }), ligne(2, { manuels: ['prevu'] })]);
    assert.deepEqual(a.cibles, [{ dossierId: 1, filId: 'f1' }]);
    assert.equal(a.trop, false);
  });

  it('une cible par fil et une par demandeur : le premier dans l\'ordre de la requête (le plus récent), les suivants exclus et nommés, même si le premier est bloqué', () => {
    const a = apercuDe([
      ligne(6, { filId: 'fa', groupeDemandeur: 1 }), ligne(5, { filId: 'fa', groupeDemandeur: 1, closLe: new Date('2026-10-01T00:00:00Z') }), // même fil, deux dossiers
      ligne(8, { filId: 'fb', groupeDemandeur: 2 }), ligne(7, { filId: 'fc', groupeDemandeur: 2 }), // même cliente, deux fils
      ligne(10, { filId: 'fd', groupeDemandeur: 3, autos: ['planifie'] }), ligne(9, { filId: 'fe', groupeDemandeur: 3 }), // premier bloqué : la cliente attend déjà une réponse
    ]);
    assert.deepEqual(a.lignes.map((l) => [l.dossierId, l.exclusion]), [
      [6, null], [5, 'fil_deja_cible'], [8, null], [7, 'meme_demandeur'], [10, 'envoi_automatique_en_attente'], [9, 'meme_demandeur'],
    ]);
    assert.deepEqual(a.cibles, [{ dossierId: 6, filId: 'fa' }, { dossierId: 8, filId: 'fb' }]);
    assert.equal(new Set(a.cibles.map((c) => c.filId)).size, a.cibles.length, 'jamais deux cibles sur un fil (clé de campagnes_cibles)');
  });

  it('au-delà de APERCU_MAX lignes : trop large (jamais tronqué en silence)', () => {
    const a = apercuDe(Array.from({ length: APERCU_MAX + 1 }, (_, i) => ligne(i + 1)));
    assert.equal(a.trop, true);
    assert.equal(a.lignes.length, APERCU_MAX);
  });
});

function depotCampagne(lus: LigneApercu[], o: { arret?: boolean; actif?: boolean; illisible?: boolean } = {}): DepotCampagne & { crees: NouvelleCampagne[] } {
  const crees: NouvelleCampagne[] = [];
  return {
    crees,
    async reglages() { if (o.illisible) throw new Error('valeur inconnue'); return { arret: o.arret ?? false, actif: o.actif ?? true }; },
    async apercu() { return lus; },
    async creer(n) { crees.push(n); return { id: 12, journalId: 40 }; },
  };
}
const demande = { role: 'admin' as const, auteur: ADMIN, type: 'message', criteres: CRITERES_VIDES, confirme: true, nombre: 2, texte: TEXTE };

describe('creerCampagne : droits, case et nombre revérifiés côté serveur, plafond 50', () => {
  it('admin, case cochée, nombre = sélection recalculée : campagne écrite avec l\'empreinte de L6, jamais le texte', async () => {
    const d = depotCampagne([ligne(1), ligne(2), ligne(3, { autos: ['planifie'] })]);
    assert.deepEqual(await creerCampagne(d, demande), { ok: true, id: 12, type: 'message', cibles: 2, journalId: 40 });
    assert.deepEqual(d.crees[0]!.cibles, [{ dossierId: 1, filId: 'f1' }, { dossierId: 2, filId: 'f2' }]);
    assert.equal(d.crees[0]!.empreinte, empreinteTexte(TEXTE));
    assert.doesNotMatch(JSON.stringify(d.crees), /retard/);
  });

  const refus: [string, Partial<typeof demande>, object, string][] = [
    ['équipe', { role: 'equipe' as never }, {}, 'reserve_admin'],
    ['case non cochée', { confirme: false }, {}, 'confirmation_requise'],
    ['nombre différent', { nombre: 3 }, {}, 'selection_changee'],
    ['nombre absent', { nombre: null as never }, {}, 'selection_changee'],
    ['type inconnu', { type: 'masse' }, {}, 'type_inconnu'],
    ['texte vide', { texte: '  ' }, {}, 'texte_vide'],
    ['texte invisible', { texte: 'a‮b' }, {}, 'texte_caracteres'],
    ['arrêt général', {}, { arret: true }, 'arret_actif'],
    ['envoi manuel coupé', {}, { actif: false }, 'envoi_manuel_coupe'],
    ['réglages illisibles : fermé', {}, { illisible: true }, 'arret_actif'],
    ['auteur invalide', { auteur: 'pas une adresse' }, {}, 'auteur_invalide'],
  ];
  for (const [nom, q, o, code] of refus) {
    it(`refus : ${nom} (${code}), rien écrit`, async () => {
      const d = depotCampagne([ligne(1), ligne(2)], o);
      assert.deepEqual(await creerCampagne(d, { ...demande, ...q }), { ok: false, code });
      assert.equal(d.crees.length, 0);
    });
  }

  it('voie B : la case « réclamation Futurlog » est gardée sur une campagne `message`, jamais sur une `relance`', async () => {
    const d = depotCampagne([ligne(1), ligne(2)]);
    await creerCampagne(d, { ...demande, reclamation: true });
    await creerCampagne(d, demande);
    const r = depotCampagne([ligne(1)]);
    await creerCampagne(r, { ...demande, type: 'relance', texte: null, nombre: 1, reclamation: true });
    assert.deepEqual([d.crees[0]!.reclamation, d.crees[1]!.reclamation, r.crees[0]!.reclamation], [true, false, false]);
  });

  it('relance : sans texte ni empreinte, envoi manuel coupé indifférent ; arrêt toujours refusé', async () => {
    const d = depotCampagne([ligne(1)], { actif: false });
    assert.deepEqual(await creerCampagne(d, { ...demande, type: 'relance', texte: null, nombre: 1 }), { ok: true, id: 12, type: 'relance', cibles: 1, journalId: 40 });
    assert.equal(d.crees[0]!.empreinte, null);
    assert.deepEqual(await creerCampagne(depotCampagne([ligne(1)], { arret: true }), { ...demande, type: 'relance', texte: null, nombre: 1 }), { ok: false, code: 'arret_actif' });
  });

  it('plafond : 50 cibles acceptées, 51 refusées ; aucune cible ; sélection trop large', async () => {
    const n = (k: number) => Array.from({ length: k }, (_, i) => ligne(i + 1));
    assert.equal((await creerCampagne(depotCampagne(n(CIBLES_MAX)), { ...demande, nombre: CIBLES_MAX })).ok, true);
    assert.deepEqual(await creerCampagne(depotCampagne(n(CIBLES_MAX + 1)), { ...demande, nombre: CIBLES_MAX + 1 }), { ok: false, code: 'plus_de_50_cibles' });
    assert.deepEqual(await creerCampagne(depotCampagne([ligne(1, { manuels: ['ambigu'] })]), { ...demande, nombre: 0 }), { ok: false, code: 'aucune_cible' });
    assert.deepEqual(await creerCampagne(depotCampagne(n(APERCU_MAX + 1)), { ...demande, nombre: 1 }), { ok: false, code: 'selection_trop_large' });
  });
});

// --- Une cible `message` par le vrai chemin de L6 ---

interface Appel { url: string; init: RequestInit }
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const filGmail = (extra: object[] = []) => ({
  id: 'f1', historyId: '9', messages: [
    { id: 'c1', labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-10T07:00:00Z')),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Mon colis' }, { name: 'Message-ID', value: '<c1@exemple.test>' }], body: { data: b64('Où est mon colis ?') } } },
    ...extra,
  ],
});
const reseauReel = globalThis.fetch;
let appels: Appel[] = [];
const simule = (routes: [RegExp, (a: Appel) => Response][]): void => {
  appels = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = { url: String(url), init: init ?? {} };
    appels.push(a);
    const r = routes.find(([m]) => m.test(a.url));
    if (!r) throw new Error(`appel inattendu : ${a.url}`);
    return r[1](a);
  }) as typeof fetch;
};
beforeEach(() => {
  reessais.max = 0;
  globalThis.fetch = (async () => { throw new Error('réseau interdit dans les tests'); }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = reseauReel; });
const routesOk = (fil = filGmail()): [RegExp, (a: Appel) => Response][] => [
  [/oauth2\.googleapis\.com\/token$/, () => json({ access_token: 'at' })],
  [/\/threads\/f1\?/, () => json(fil)],
  [/\/drafts$/, () => json({ id: 'd1', message: { threadId: 'f1' } })],
];

interface LigneManuelle { filId: string; statut: string; empreinte: string; campagneId: number | null }
function depotManuel(o: { actif?: boolean; arret?: boolean; autoEnAttente?: boolean } = {}): DepotEnvoiManuel & { lignes: LigneManuelle[] } {
  const lignes: LigneManuelle[] = [];
  return {
    lignes,
    async reglages() { return { arret: o.arret ?? false, actif: o.actif ?? true }; },
    async dossier(id) { return id === 7 ? { demandeurHache: hacherDemandeur(CLIENTE), fils: ['f1'] } : null; },
    async nos() { return { messageIds: [], gmailIds: [] }; },
    async autoEnAttente() { return o.autoEnAttente ?? false; },
    async enAttente(filId) { return lignes.some((l) => l.filId === filId && ['brouillon_prevu', 'planifie', 'prevu'].includes(l.statut)); },
    async reserver(l) {
      if (lignes.some((x) => x.filId === l.filId && ['brouillon_prevu', 'planifie', 'prevu'].includes(x.statut))) return null;
      lignes.push({ filId: l.filId, statut: 'brouillon_prevu', empreinte: l.empreinte, campagneId: l.campagneId ?? null });
      return lignes.length;
    },
    async lier(id) { lignes[id - 1]!.statut = 'planifie'; return true; },
    async echecCreation(id) { lignes[id - 1]!.statut = 'echec'; },
    async ligne() { return null; },
    async annuler() { return null; },
  };
}

function depotCible(c: CampagneLue | null, o: { existant?: string | null } = {}): DepotCible & { issues: Map<string, string | null>; journal: string[]; reclamations: string[] } {
  const issues = new Map<string, string | null>([['f1', null]]);
  const journal: string[] = [];
  const reclamations: string[] = [];
  return {
    issues, journal, reclamations,
    async ecrireReclamation(id, filId, dossierId) { reclamations.push(`${id}:${filId}:${dossierId}`); },
    async campagne(id) { journal.push(`campagne:${id}`); return c; },
    async prendre(_id, filId) {
      if (!issues.has(filId) || issues.get(filId) !== null) return null;
      issues.set(filId, 'en_cours');
      journal.push(`prendre:${filId}`);
      return { dossierId: 7 };
    },
    async manuelExistant() { return o.existant ?? null; },
    async ecrireIssue(_id, filId, issue) { issues.set(filId, issue); },
    async liberer(_id, filId) { issues.set(filId, null); },
    // Comme requeteTerminer : seulement si plus aucune cible n'est à traiter ou en cours.
    async terminer() {
      if (c?.statut !== 'en_cours' || [...issues.values()].some((i) => i === null || i === 'en_cours')) return false;
      c.statut = 'terminee';
      return true;
    },
  };
}
const CAMPAGNE = (): CampagneLue => ({ id: 12, type: 'message', empreinte: empreinteTexte(TEXTE), statut: 'en_cours' });
const qCible = { role: 'admin' as const, auteur: ADMIN, campagneId: 12, filId: 'f1', texte: TEXTE, maintenant: new Date('2026-11-10T10:00:00Z') };

describe('traiterCibleMessage : le travail de l\'envoi manuel de L6, cible par cible', () => {
  it('chemin réel (fetch simulé) : prise, brouillon marqué To = la boîte, ligne avec campagne_id et l\'empreinte de la campagne ; aucun envoi', async () => {
    simule(routesOk());
    const c = depotCible(CAMPAGNE());
    const m = depotManuel();
    assert.deepEqual(await traiterCibleMessage(c, m, outilsEnvoiManuelReels(ENV), qCible), { ok: true, issue: 'planifie' });
    assert.deepEqual(m.lignes, [{ filId: 'f1', statut: 'planifie', empreinte: empreinteTexte(TEXTE), campagneId: 12 }]);
    assert.equal(c.issues.get('f1'), 'planifie');
    assert.ok(appels.every((a) => /oauth2\.googleapis\.com\/token$|\/threads\/f1\?|\/drafts$/.test(a.url)), appels.map((a) => a.url).join(' '));
    const creation = appels.find((a) => /\/drafts$/.test(a.url))!;
    const brut = Buffer.from((JSON.parse(String(creation.init.body)) as { message: { raw: string } }).message.raw, 'base64url').toString('utf8');
    assert.match(brut, /^To: .*sav@boite\.test/m);
    assert.doesNotMatch(brut, /cliente@exemple\.test/);
    // Seconde fois : la cible est prise, rien n'est rappelé.
    const avant = appels.length;
    assert.deepEqual(await traiterCibleMessage(c, m, outilsEnvoiManuelReels(ENV), qCible), { ok: false, code: 'cible_deja_traitee' });
    assert.equal(appels.length, avant);
  });

  it('jamais deux réponses (mêmes refus que L6) : envoi automatique en attente, notre réponse déjà partie, message de l\'équipe parti ; aucun brouillon', async () => {
    simule(routesOk());
    const m1 = depotManuel({ autoEnAttente: true });
    assert.deepEqual(await traiterCibleMessage(depotCible(CAMPAGNE()), m1, outilsEnvoiManuelReels(ENV), qCible), { ok: true, issue: 'refus_reponse_automatique_en_attente' });
    // Un message de l'équipe (un envoi manuel déjà parti, SENT) après celui de la cliente : refus du contrôle du fil, comme L6.
    const parti = { id: 's1', labelIds: ['SENT'], internalDate: String(Date.parse('2026-11-10T08:00:00Z')),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'To', value: CLIENTE }, { name: 'Subject', value: 'Re: Mon colis' }, { name: 'Message-ID', value: '<s1@boite.test>' }], body: { data: b64('Réponse') } } };
    simule(routesOk(filGmail([parti])));
    const m2 = depotManuel();
    const r = await traiterCibleMessage(depotCible(CAMPAGNE()), m2, outilsEnvoiManuelReels(ENV), qCible);
    assert.deepEqual(r, { ok: true, issue: 'refus_fil_refuse:nouveau_message' });
    assert.equal(appels.some((a) => /\/drafts$/.test(a.url)), false);
    assert.deepEqual([m1.lignes, m2.lignes], [[], []]);
  });

  it('gardes avant toute prise : équipe, campagne inconnue ou relance, terminée, texte différent de celui confirmé', async () => {
    for (const [c, q, code] of [
      [CAMPAGNE(), { role: 'equipe' as const }, 'reserve_admin'],
      [null, {}, 'campagne_inconnue'],
      [{ ...CAMPAGNE(), type: 'relance' as const, empreinte: null }, {}, 'campagne_inconnue'],
      [{ ...CAMPAGNE(), statut: 'terminee' }, {}, 'campagne_terminee'],
      [CAMPAGNE(), { texte: `${TEXTE} Merci.` }, 'texte_different'],
      [CAMPAGNE(), { texte: '' }, 'texte_different'],
    ] as const) {
      const d = depotCible(c);
      assert.deepEqual(await traiterCibleMessage(d, depotManuel(), outilsEnvoiManuelReels(ENV), { ...qCible, ...q }), { ok: false, code }, code);
      assert.equal(d.journal.some((j) => j.startsWith('prendre')), false, `${code} : aucune prise`);
    }
  });

  it('refus passager (arrêt, envoi manuel coupé, configuration ou Gmail absents) : la cible redevient à traiter, la boucle s\'arrête', async () => {
    const d = depotCible(CAMPAGNE());
    assert.deepEqual(await traiterCibleMessage(d, depotManuel({ arret: true }), outilsEnvoiManuelReels(ENV), qCible), { ok: false, code: 'interrompue', passager: 'arret_actif' });
    assert.equal(d.issues.get('f1'), null);
    assert.deepEqual(await traiterCibleMessage(d, depotManuel(), null, qCible), { ok: false, code: 'interrompue', passager: 'configuration_absente' });
    assert.deepEqual([...REFUS_PASSAGERS].sort(), ['arret_actif', 'configuration_absente', 'envoi_manuel_coupe', 'gmail_indisponible']);
  });

  it('voie B : case cochée et message planifié (ou déjà né d\'un clic coupé) : UNE intention de réclamation par cible ; case non cochée, message refusé ou annulé : aucune', async () => {
    simule(routesOk());
    const avec = depotCible({ ...CAMPAGNE(), reclamation: true });
    assert.deepEqual(await traiterCibleMessage(avec, depotManuel(), outilsEnvoiManuelReels(ENV), qCible), { ok: true, issue: 'planifie' });
    assert.deepEqual(avec.reclamations, ['12:f1:7']);
    simule(routesOk());
    const sans = depotCible(CAMPAGNE());
    await traiterCibleMessage(sans, depotManuel(), outilsEnvoiManuelReels(ENV), qCible);
    assert.deepEqual(sans.reclamations, []);
    simule(routesOk());
    const refusee = depotCible({ ...CAMPAGNE(), reclamation: true });
    assert.deepEqual(await traiterCibleMessage(refusee, depotManuel({ autoEnAttente: true }), outilsEnvoiManuelReels(ENV), qCible), { ok: true, issue: 'refus_reponse_automatique_en_attente' });
    assert.deepEqual(refusee.reclamations, []);
    for (const [existant, n] of [['planifie', 1], ['envoye', 1], ['annule', 0], ['echec', 0]] as const) {
      const r = depotCible({ ...CAMPAGNE(), reclamation: true }, { existant });
      await traiterCibleMessage(r, depotManuel(), outilsEnvoiManuelReels(ENV), qCible);
      assert.equal(r.reclamations.length, n, existant);
    }
  });

  it('reprise : une ligne d\'envoi manuel déjà née de la cible fait l\'issue, sans nouvel appel', async () => {
    simule(routesOk());
    const d = depotCible(CAMPAGNE(), { existant: 'planifie' });
    assert.deepEqual(await traiterCibleMessage(d, depotManuel(), outilsEnvoiManuelReels(ENV), qCible), { ok: true, issue: 'manuel_planifie' });
    assert.equal(appels.length, 0);
  });

  it('fin : `terminee` une seule fois, un seul passage manuels lancé ; équipe refusée ; refus nommé tant qu\'une cible reste à traiter ou en cours', async () => {
    const d = depotCible(CAMPAGNE());
    assert.deepEqual(await terminerCampagne(d, { role: 'equipe', campagneId: 12 }), { ok: false, code: 'reserve_admin' });
    assert.deepEqual(await terminerCampagne(d, { role: 'admin', campagneId: 12 }), { ok: false, code: 'cibles_restantes' }, 'f1 à traiter');
    d.issues.set('f1', 'en_cours');
    assert.deepEqual(await terminerCampagne(d, { role: 'admin', campagneId: 12 }), { ok: false, code: 'cibles_restantes' }, 'f1 en cours (onglet fermé)');
    d.issues.set('f1', 'planifie');
    assert.deepEqual(await terminerCampagne(d, { role: 'admin', campagneId: 12 }), { ok: true, lancer: true });
    assert.deepEqual(await terminerCampagne(d, { role: 'admin', campagneId: 12 }), { ok: true, lancer: false });
  });
});

describe('relance du passage d\'une campagne `relance` depuis l\'application', () => {
  const depot = (c: CampagneLue | null, restantes: number, arret = false): DepotRelanceCampagne => ({
    async campagne() { return c; }, async ciblesARelancer() { return restantes; }, async reglages() { return { arret, actif: true }; },
  });
  const RELANCE = (): CampagneLue => ({ id: 13, type: 'relance', empreinte: null, statut: 'en_cours' });
  it('admin, campagne `relance` en cours avec des cibles sans issue : permis ; sinon refus nommé', async () => {
    assert.deepEqual(await controlerRelanceCampagne(depot(RELANCE(), 2), { role: 'admin', campagneId: 13 }), { ok: true, restantes: 2 });
    for (const [d, role, code] of [
      [depot(RELANCE(), 2), 'equipe', 'reserve_admin'],
      [depot(null, 2), 'admin', 'campagne_inconnue'],
      [depot(CAMPAGNE(), 2), 'admin', 'campagne_inconnue'],
      [depot({ ...RELANCE(), statut: 'terminee' }, 2), 'admin', 'campagne_terminee'],
      [depot(RELANCE(), 2, true), 'admin', 'arret_actif'],
      [depot(RELANCE(), 0), 'admin', 'aucune_cible'],
    ] as const) {
      assert.deepEqual(await controlerRelanceCampagne(d, { role, campagneId: 13 }), { ok: false, code }, code);
    }
  });
});

describe('déclencheur : passage `campagne`', () => {
  it('corps avec l\'entrée campagne ; identifiant invalide ou absent : refus sûr, aucun appel', async () => {
    assert.equal(corpsDispatch({ mode: 'campagne', campagne: 12 }), JSON.stringify({ ref: 'main', inputs: { mode: 'campagne', force: 'true', campagne: '12' } }));
    let n = 0;
    const f = (async () => (n++, new Response(null, { status: 204 }))) as unknown as typeof fetch;
    assert.equal(await lancerPassage('jeton', { mode: 'campagne', campagne: 12 }, f), 'accepte');
    for (const c of [0, -1, 1.5, Number.NaN, 1e10]) assert.equal(await lancerPassage('jeton', { mode: 'campagne', campagne: c }, f), 'refus_campagne_invalide', String(c));
    assert.equal(await lancerPassage('jeton', 'campagne', f), 'refus_campagne_invalide');
    assert.equal(n, 1);
  });
});
