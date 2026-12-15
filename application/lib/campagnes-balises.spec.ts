// Campagnes SAV, 2026-12-15 : balises par cliente (`{prenom}`, `{numero_commande}`, `{numero_suivi}`) et suggestions. Le remplissage passe par le VRAI
// chemin de l'envoi manuel (preparerEnvoiManuel, outilsEnvoiManuelReels, fetch simulé : aucun appel réseau) ; les valeurs viennent de lectures
// injectées (lireValeursCampagne) ou d'un faux dépôt. Rien n'est écrit : le texte rempli n'est jamais gardé.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessais } from '../../connectors/gmail.ts';
import { empreinteTexte } from '../../connectors/gmail-brouillons.ts';
import { MOTIFS_DU_GRAPHE } from '../../core/route/graphe.ts';
import { CRITERES_VIDES, validerCriteres } from '../../store/campagnes.ts';
import type { GroupeSuggere, LigneApercu } from '../../store/campagnes.ts';
import { hacherDemandeur } from '../../store/db.ts';
import { CIBLES_MAX, creerCampagne, lienDeSuggestion, suggestions, traiterCibleMessage, validerGabarit } from './campagnes.ts';
import type { CampagneLue, DepotCampagne, DepotCible, DepotSuggestions } from './campagnes.ts';
import { outilsEnvoiManuelReels } from './envoi-manuel.ts';
import type { DepotEnvoiManuel } from './envoi-manuel.ts';
import { dernierMessageDeLaCliente, lireValeursCampagne } from './valeurs-campagne.ts';
import type { LecturesValeurs } from './valeurs-campagne.ts';
import type { Valeurs } from './variables-reponse.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const ADMIN = 'admin@exemple.test';
const GABARIT = 'Bonjour {prenom},\nVotre commande {numero_commande} (suivi {numero_suivi}) a du retard.';
const ENV = { GOOGLE_REFRESH_TOKEN: 'rt', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', SAV_MAILBOX: BOITE };

describe('gabarit : seules {prenom}, {numero_commande}, {numero_suivi} sont permises', () => {
  it('les trois balises passent, avec leur liste ; l\'empreinte de la campagne est celle du gabarit', async () => {
    const g = validerGabarit(GABARIT);
    assert.deepEqual(g.ok && g.balises, ['prenom', 'numero_commande', 'numero_suivi']);
    const crees: { empreinte: string | null }[] = [];
    const d: DepotCampagne = {
      async reglages() { return { arret: false, actif: true }; },
      async apercu() { return [ligne(1), ligne(2)]; },
      async creer(n) { crees.push(n); return { id: 12, journalId: 40 }; },
    };
    const r = await creerCampagne(d, { role: 'admin', auteur: ADMIN, type: 'message', criteres: CRITERES_VIDES, confirme: true, nombre: 2, texte: GABARIT });
    assert.equal(r.ok, true);
    assert.equal(crees[0]!.empreinte, empreinteTexte(GABARIT));
    assert.notEqual(crees[0]!.empreinte, empreinteTexte(GABARIT.replace('{prenom}', 'Camille')), 'jamais l\'empreinte d\'un texte rempli');
    assert.doesNotMatch(JSON.stringify(crees), /retard|Bonjour|prenom\}/);
  });

  for (const [nom, texte] of [
    ['autre balise', 'Bonjour {nom}, merci.'], ['adresse', 'Bonjour {prenom}, nous écrivons à {adresse}.'], ['téléphone', '{telephone}'], ['lien de suivi', '{lien_suivi}'],
    ['accolade ouvrante seule', 'Bonjour {prenom, merci.'], ['accolade fermante seule', 'Bonjour prenom}, merci.'], ['balise en majuscules', 'Bonjour {PRENOM}, merci.'],
    ['balise avec espace', 'Bonjour { prenom }, merci.'], ['accolades vides', 'Bonjour {}, merci.'], ['accolade doublée', 'Bonjour {{prenom}}, merci.'],
  ] as const) {
    it(`refus à la création : ${nom} (balise_interdite), rien écrit`, async () => {
      assert.deepEqual(validerGabarit(texte), { ok: false, code: 'balise_interdite' });
      let ecrit = 0;
      const d: DepotCampagne = { async reglages() { return { arret: false, actif: true }; }, async apercu() { return [ligne(1), ligne(2)]; }, async creer() { ecrit++; return { id: 1, journalId: 1 }; } };
      assert.deepEqual(await creerCampagne(d, { role: 'admin', auteur: ADMIN, type: 'message', criteres: CRITERES_VIDES, confirme: true, nombre: 2, texte }), { ok: false, code: 'balise_interdite' });
      assert.equal(ecrit, 0);
    });
  }

  it('les autres refus du texte restent ceux de l\'envoi manuel (vide, caractères invisibles) avec une balise présente', () => {
    assert.deepEqual(validerGabarit('  '), { ok: false, code: 'texte_vide' });
    assert.deepEqual(validerGabarit('{prenom}‮'), { ok: false, code: 'texte_caracteres' });
    assert.deepEqual(validerGabarit(`${'a'.repeat(5001)}{prenom}`), { ok: false, code: 'texte_trop_long' });
  });
});

const ligne = (n: number, o: Partial<LigneApercu> = {}): LigneApercu => ({
  dossierId: n, avecDemandeur: true, flux: 'flux_1', commande: null, majLe: new Date('2026-11-10T10:00:00Z'), closLe: null, filId: `f${n}`, nbFils: 1,
  route: 'exception', motif: 'm', routeAujourdhui: 'exception', autos: [], manuels: [], ticketsF1: [], groupeDemandeur: n, ...o,
});

// --- Une cible par le vrai chemin de l'envoi manuel ---

interface Appel { url: string; init: RequestInit }
const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const fil = () => ({
  id: 'f1', historyId: '9', messages: [{
    id: 'c1', labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-10T07:00:00Z')),
    payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Mon colis' }, { name: 'Message-ID', value: '<c1@exemple.test>' }], body: { data: b64('Où est mon colis ?') } },
  }],
});
const reseauReel = globalThis.fetch;
let appels: Appel[] = [];
const simuleGmail = (): void => {
  appels = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = { url: String(url), init: init ?? {} };
    appels.push(a);
    if (/oauth2\.googleapis\.com\/token$/.test(a.url)) return json({ access_token: 'at' });
    if (/\/threads\/f1\?/.test(a.url)) return json(fil());
    if (/\/drafts$/.test(a.url)) return json({ id: 'd1', message: { threadId: 'f1' } });
    throw new Error(`appel inattendu : ${a.url}`);
  }) as typeof fetch;
};
beforeEach(() => {
  reessais.max = 0;
  globalThis.fetch = (async () => { throw new Error('réseau interdit dans les tests'); }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = reseauReel; });

interface LigneManuelle { filId: string; empreinte: string; texte: string }
function depotManuel(): DepotEnvoiManuel & { lignes: LigneManuelle[] } {
  const lignes: LigneManuelle[] = [];
  return {
    lignes,
    async reglages() { return { arret: false, actif: true }; },
    async dossier(id) { return id === 7 ? { demandeurHache: hacherDemandeur(CLIENTE), fils: ['f1'] } : null; },
    async nos() { return { messageIds: [], gmailIds: [] }; },
    async autoEnAttente() { return false; },
    async enAttente() { return false; },
    async reserver(l) { lignes.push({ filId: l.filId, empreinte: l.empreinte, texte: '' }); return lignes.length; },
    async lier() { return true; },
    async echecCreation() {},
    async ligne() { return null; },
    async annuler() { return null; },
  };
}

type Lues = (dossierId: number, filId: string, maintenant: Date, balises: readonly string[]) => Promise<Valeurs | null>;
function depotCible(valeurs: Lues | undefined): DepotCible & { issues: Map<string, string | null>; lues: string[] } {
  const issues = new Map<string, string | null>([['f1', null]]);
  const lues: string[] = [];
  const c: CampagneLue = { id: 12, type: 'message', empreinte: empreinteTexte(GABARIT), statut: 'en_cours' };
  const d: DepotCible & { issues: Map<string, string | null>; lues: string[] } = {
    issues, lues,
    async campagne() { return c; },
    async prendre(_id, filId) { if (issues.get(filId) !== null) return null; issues.set(filId, 'en_cours'); return { dossierId: 7 }; },
    async manuelExistant() { return null; },
    async ecrireIssue(_id, filId, issue) { issues.set(filId, issue); },
    async liberer(_id, filId) { issues.set(filId, null); },
    async terminer() { return false; },
  };
  if (valeurs !== undefined) d.valeurs = async (...a) => { lues.push(`${a[0]}:${a[1]}:${a[3].join(',')}`); return valeurs(...a); };
  return d;
}
const q = { role: 'admin' as const, auteur: ADMIN, campagneId: 12, filId: 'f1', texte: GABARIT, maintenant: new Date('2026-11-10T10:00:00Z') };
// Texte du brouillon : le corps MIME (base64) décodé.
const brouillon = (): string => {
  const creation = appels.find((a) => /\/drafts$/.test(a.url))!;
  const mime = Buffer.from((JSON.parse(String(creation.init.body)) as { message: { raw: string } }).message.raw, 'base64url').toString('utf8');
  return Buffer.from(mime.split(/\r?\n\r?\n/).slice(1).join('\n\n').replace(/\s+/g, ''), 'base64').toString('utf8');
};
const PLEINES: Valeurs = { prenom: 'Camille', numero_commande: '15400', numero_suivi: '6A123' };

describe('traiterCibleMessage : le gabarit est rempli cible par cible, juste avant l\'envoi manuel', () => {
  it('chemin réel : le brouillon porte le texte rempli, la ligne envois_manuels l\'empreinte du TEXTE REMPLI, la campagne celle du gabarit ; valeurs lues pour cette cible', async () => {
    simuleGmail();
    const c = depotCible(async () => PLEINES);
    const m = depotManuel();
    assert.deepEqual(await traiterCibleMessage(c, m, outilsEnvoiManuelReels(ENV), q), { ok: true, issue: 'planifie' });
    assert.deepEqual(c.lues, ['7:f1:prenom,numero_commande,numero_suivi']);
    const rempli = 'Bonjour Camille,\nVotre commande 15400 (suivi 6A123) a du retard.';
    assert.ok(brouillon().endsWith(rempli), `texte rempli dans le brouillon : ${brouillon()}`);
    assert.doesNotMatch(brouillon(), /\{prenom\}|\{numero_commande\}|\{numero_suivi\}/);
    assert.equal(m.lignes[0]!.empreinte, empreinteTexte(rempli));
    assert.notEqual(m.lignes[0]!.empreinte, empreinteTexte(GABARIT));
    assert.equal(c.issues.get('f1'), 'planifie');
  });

  it('balise restée vide (une seule valeur manque) : la cible est refusée `refus_variable_restante`, aucun brouillon, aucune valeur dans l\'issue', async () => {
    for (const manque of ['prenom', 'numero_commande', 'numero_suivi'] as const) {
      simuleGmail();
      const c = depotCible(async () => ({ ...PLEINES, [manque]: null }));
      const m = depotManuel();
      const r = await traiterCibleMessage(c, m, outilsEnvoiManuelReels(ENV), q);
      assert.deepEqual(r, { ok: true, issue: 'refus_variable_restante' }, manque);
      assert.equal(c.issues.get('f1'), 'refus_variable_restante');
      assert.equal(appels.length, 0, `${manque} : aucun appel Gmail`);
      assert.equal(m.lignes.length, 0);
    }
    simuleGmail();
    const c = depotCible(async () => ({ ...PLEINES, prenom: '   ' }));
    assert.deepEqual(await traiterCibleMessage(c, depotManuel(), outilsEnvoiManuelReels(ENV), q), { ok: true, issue: 'refus_variable_restante' }, 'valeur blanche');
    const c2 = depotCible(async () => ({ ...PLEINES, prenom: 'Ca{mille' }));
    assert.deepEqual(await traiterCibleMessage(c2, depotManuel(), outilsEnvoiManuelReels(ENV), q), { ok: true, issue: 'refus_variable_restante' }, 'valeur à accolade');
  });

  it('un dépôt sans lecture des valeurs : toute balise reste vide, la cible est refusée (fermé)', async () => {
    simuleGmail();
    assert.deepEqual(await traiterCibleMessage(depotCible(undefined), depotManuel(), outilsEnvoiManuelReels(ENV), q), { ok: true, issue: 'refus_variable_restante' });
    assert.equal(appels.length, 0);
  });

  it('lecture indisponible (null) : la cible redevient à traiter, la boucle s\'arrête, rien n\'est refusé à tort', async () => {
    simuleGmail();
    const c = depotCible(async () => null);
    assert.deepEqual(await traiterCibleMessage(c, depotManuel(), outilsEnvoiManuelReels(ENV), q), { ok: false, code: 'interrompue', passager: 'valeurs_indisponibles' });
    assert.equal(c.issues.get('f1'), null);
    assert.equal(appels.length, 0);
  });

  it('texte posté différent du gabarit confirmé, ou rempli côté navigateur : texte_different, aucune lecture ni prise', async () => {
    for (const texte of [GABARIT.replace('{prenom}', 'Camille'), `${GABARIT} Merci.`, GABARIT.replace('{prenom}', '{nom}')]) {
      const c = depotCible(async () => PLEINES);
      assert.deepEqual(await traiterCibleMessage(c, depotManuel(), outilsEnvoiManuelReels(ENV), { ...q, texte }), { ok: false, code: 'texte_different' });
      assert.deepEqual(c.lues, []);
      assert.equal(c.issues.get('f1'), null);
    }
  });

  it('gabarit sans balise : aucune lecture de valeurs (même chemin qu\'avant)', async () => {
    simuleGmail();
    const texte = 'Bonjour,\nLe transporteur annonce un retard.';
    const c = depotCible(async () => { throw new Error('ne doit pas être lu'); });
    c.campagne = async () => ({ id: 12, type: 'message', empreinte: empreinteTexte(texte), statut: 'en_cours' });
    assert.deepEqual(await traiterCibleMessage(c, depotManuel(), outilsEnvoiManuelReels(ENV), { ...q, texte }), { ok: true, issue: 'planifie' });
    assert.deepEqual(c.lues, []);
  });
});

// --- Valeurs lues avec les règles de la page d'une demande ---

const lecturesFixes = (o: Partial<{
  demande: { client: string | null; commandes: string[] } | null; retrouvees: string[]; suivis: (string | null)[]; shopify: string | null | 'indisponible'; gmail: string | 'indisponible' | null;
}> = {}): LecturesValeurs & { appels: string[] } => {
  const a: string[] = [];
  const o2 = { demande: { client: hacherDemandeur(CLIENTE), commandes: ['15400'] }, retrouvees: [], suivis: ['6A123'], shopify: 'Camille Martin', gmail: null, ...o };
  return {
    appels: a, boite: BOITE,
    async demande() { return o2.demande; },
    async retrouvees() { a.push('retrouvees'); return o2.retrouvees; },
    async suivis(c) { a.push(`suivis:${c.join('+')}`); return o2.suivis; },
    async clientShopify() {
      a.push('shopify');
      return o2.shopify === 'indisponible' ? { etat: 'indisponible', raison: 'delai', code: null } : { etat: 'ok', valeur: { fiches: [], client: { id: '1', nom: o2.shopify, tags: [], commandes: 1 }, historique: null } };
    },
    async fils() {
      a.push('gmail');
      return o2.gmail === 'indisponible' ? { etat: 'indisponible', raison: 'delai', code: null }
        : { etat: 'ok', valeur: { fils: o2.gmail === null ? [] : [{ id: 'f1', messages: [{ id: 'm', date: 1, de: o2.gmail, adresse: CLIENTE, objet: '', texte: '', brouillon: false, piecesJointes: false }] }], manquants: [], nonLus: 0 } };
    },
  };
};
const TOUTES = ['prenom', 'numero_commande', 'numero_suivi'] as const;
const maintenant = new Date('2026-11-10T10:00:00Z');

describe('lireValeursCampagne : mêmes règles que la page d\'une demande (valeursDeLaDemande)', () => {
  it('une commande, un suivi, nom Shopify : trois valeurs, prénom = premier mot ; aucune autre clé rendue (jamais adresse, téléphone ni lien)', async () => {
    const v = await lireValeursCampagne(lecturesFixes(), 7, 'f1', maintenant, TOUTES);
    assert.deepEqual(v, { prenom: 'Camille', numero_commande: '15400', numero_suivi: '6A123' });
  });

  it('plusieurs commandes citées : numero_commande vide (laquelle ?) ; plusieurs suivis distincts : vide ; le même suivi deux fois : une valeur', async () => {
    assert.equal((await lireValeursCampagne(lecturesFixes({ demande: { client: 'x', commandes: ['15400', '15401'] } }), 7, 'f1', maintenant, TOUTES))!.numero_commande, null);
    assert.equal((await lireValeursCampagne(lecturesFixes({ suivis: ['6A1', '6A2'] }), 7, 'f1', maintenant, TOUTES))!.numero_suivi, null);
    assert.equal((await lireValeursCampagne(lecturesFixes({ suivis: ['6A1', '6A1', null] }), 7, 'f1', maintenant, TOUTES))!.numero_suivi, '6A1');
    assert.equal((await lireValeursCampagne(lecturesFixes({ suivis: [] }), 7, 'f1', maintenant, TOUTES))!.numero_suivi, null);
  });

  it('sans n° cité : les commandes retrouvées par l\'identité (deux au plus, donc deux = vide) ; une seule = sa valeur', async () => {
    const l1 = lecturesFixes({ demande: { client: 'x', commandes: [] }, retrouvees: ['15500'] });
    assert.equal((await lireValeursCampagne(l1, 7, 'f1', maintenant, TOUTES))!.numero_commande, '15500');
    assert.ok(l1.appels.includes('suivis:15500'));
    const l2 = lecturesFixes({ demande: { client: 'x', commandes: [] }, retrouvees: ['15500', '15499', '15498'] });
    assert.equal((await lireValeursCampagne(l2, 7, 'f1', maintenant, TOUTES))!.numero_commande, null);
    assert.ok(l2.appels.includes('suivis:15500+15499'));
  });

  it('nom : Shopify prime et Gmail n\'est pas lu ; sans nom Shopify, le nom du dernier message de la cliente ; une adresse n\'est jamais un prénom', async () => {
    const l1 = lecturesFixes();
    assert.equal((await lireValeursCampagne(l1, 7, 'f1', maintenant, ['prenom']))!.prenom, 'Camille');
    assert.ok(!l1.appels.includes('gmail'));
    const l2 = lecturesFixes({ shopify: null, gmail: 'Léa Durand' });
    assert.equal((await lireValeursCampagne(l2, 7, 'f1', maintenant, ['prenom']))!.prenom, 'Léa');
    assert.equal((await lireValeursCampagne(lecturesFixes({ shopify: null, gmail: CLIENTE }), 7, 'f1', maintenant, ['prenom']))!.prenom, null);
    assert.equal((await lireValeursCampagne(lecturesFixes({ shopify: null, gmail: null }), 7, 'f1', maintenant, ['prenom']))!.prenom, null, 'aucun nom : vide, la cible sera refusée');
  });

  it('lecture indisponible : null seulement si le prénom manque faute de source lue ; une autre source qui répond suffit', async () => {
    assert.equal(await lireValeursCampagne(lecturesFixes({ shopify: 'indisponible', gmail: null }), 7, 'f1', maintenant, ['prenom']), null);
    assert.equal(await lireValeursCampagne(lecturesFixes({ shopify: null, gmail: 'indisponible' }), 7, 'f1', maintenant, ['prenom']), null);
    assert.equal((await lireValeursCampagne(lecturesFixes({ shopify: 'indisponible', gmail: 'Léa Durand' }), 7, 'f1', maintenant, ['prenom']))!.prenom, 'Léa');
    assert.equal((await lireValeursCampagne(lecturesFixes({ shopify: 'indisponible', gmail: 'indisponible' }), 7, 'f1', maintenant, ['numero_commande']))!.numero_commande, '15400', 'balise sans rapport avec la lecture en échec');
  });

  it('seules les sources utiles sont lues (aucun suivi ni nom sans la balise) ; dossier inconnu : valeurs vides', async () => {
    const l = lecturesFixes();
    await lireValeursCampagne(l, 7, 'f1', maintenant, ['numero_commande']);
    assert.deepEqual(l.appels, []);
    assert.deepEqual(await lireValeursCampagne(lecturesFixes({ demande: null }), 7, 'f1', maintenant, TOUTES), {});
  });

  it('dernier message de la cliente : ni un brouillon, ni un message de Brow.X, ni celui d\'une autre adresse que le demandeur', () => {
    const m = (de: string, adresse: string, date: number, brouillon = false) => ({ id: String(date), date, de, adresse, objet: '', texte: '', brouillon, piecesJointes: false });
    const lus = { fils: [{ id: 'f1', messages: [m('Équipe', BOITE, 5), m('Brouillon', CLIENTE, 4, true), m('Autre', 'autre@exemple.test', 3), m('Camille', CLIENTE, 2), m('Camille Vieux', CLIENTE, 1)] }], manquants: [], nonLus: 0 };
    assert.equal(dernierMessageDeLaCliente(lus, BOITE, hacherDemandeur(CLIENTE))!.de, 'Camille');
    assert.equal(dernierMessageDeLaCliente({ fils: [], manquants: [], nonLus: 0 }, BOITE, null), null);
  });
});

// --- Suggestions ---

const MOTIF = MOTIFS_DU_GRAPHE[0]!;
const groupe = (o: Partial<GroupeSuggere> = {}): GroupeSuggere => ({ flux: 'flux_1', route: 'exception', motif: MOTIF, nombre: 2, ...o });

function depotSuggestions(groupes: GroupeSuggere[], lignesParMotif: Record<string, LigneApercu[]>, o: { groupesEnEchec?: boolean } = {}): DepotSuggestions & { criteresLus: string[] } {
  const criteresLus: string[] = [];
  return {
    criteresLus,
    async groupes() { if (o.groupesEnEchec) throw new Error('base'); return groupes; },
    async apercu(c) { criteresLus.push(JSON.stringify(c)); return lignesParMotif[c.motif ?? ''] ?? []; },
  };
}

describe('suggestions : groupes de demandes ouvertes, nombre rejoué par l\'aperçu, lien = critères', () => {
  it('garde les groupes d\'au moins deux cibles, au plus CIBLES_MAX ; le nombre est celui de l\'aperçu (une cliente déjà ciblée ne compte pas) ; tri décroissant', async () => {
    const motifs = MOTIFS_DU_GRAPHE.slice(0, 5);
    const lignes = (n: number, o: Partial<LigneApercu> = {}) => Array.from({ length: n }, (_, i) => ligne(i + 1, o));
    const d = depotSuggestions(
      motifs.map((m, i) => groupe({ motif: m, nombre: 10 - i })),
      {
        [motifs[0]!]: lignes(3), // 3 cibles
        [motifs[1]!]: lignes(2, { groupeDemandeur: 1 }), // même cliente : 1 cible, écarté
        [motifs[2]!]: lignes(CIBLES_MAX + 1), // trop de cibles : écarté
        [motifs[3]!]: lignes(5), // 5 cibles
        [motifs[4]!]: lignes(2, { autos: ['planifie'] }), // bloquées : aucune cible
      },
    );
    const s = await suggestions(d, maintenant);
    assert.deepEqual(s.map((x) => [x.criteres.motif, x.cibles]), [[motifs[3], 5], [motifs[0], 3]]);
    assert.deepEqual(s[0]!.criteres, { ...CRITERES_VIDES, flux: 'flux_1', etat: 'ouvert', route: 'exception', motif: motifs[3]!, exception: 'oui' });
  });

  it('sélection trop large (plus de 100 demandes) : écartée, jamais tronquée en silence ; lecture des groupes en échec : aucune suggestion, pas d\'erreur', async () => {
    const d = depotSuggestions([groupe()], { [MOTIF]: Array.from({ length: 101 }, (_, i) => ligne(i + 1)) });
    assert.deepEqual(await suggestions(d, maintenant), []);
    assert.deepEqual(await suggestions(depotSuggestions([groupe()], {}, { groupesEnEchec: true }), maintenant), []);
  });

  it('au plus cinq suggestions', async () => {
    const motifs = MOTIFS_DU_GRAPHE.slice(0, 7);
    const lignes = Object.fromEntries(motifs.map((m) => [m, [ligne(1), ligne(2)]]));
    assert.equal((await suggestions(depotSuggestions(motifs.map((m) => groupe({ motif: m })), lignes), maintenant)).length, 5);
  });

  it('le lien rend exactement les critères du groupe : validerCriteres(paramètres du lien) = critères de la suggestion, avec voir=1', async () => {
    const s = (await suggestions(depotSuggestions([groupe()], { [MOTIF]: [ligne(1), ligne(2)] }), maintenant))[0]!;
    const lien = lienDeSuggestion(s.criteres);
    assert.match(lien, /^\/campagnes\/nouvelle\?/);
    const p = new URL(lien, 'http://x.test').searchParams;
    assert.equal(p.get('voir'), '1');
    assert.deepEqual(validerCriteres(Object.fromEntries(p)), s.criteres);
  });
});
