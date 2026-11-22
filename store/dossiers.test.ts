import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { DossierLu, DepotDossiers, Evenement } from './dossiers.ts';
import {
  JOURS_CLOTURE_DOSSIER, choisirDossier, depotDossiers, dossierCourant, enregistrerEtRattacher, estClos, fluxCompatible, rattacher, requeteCloreInactifs,
  requeteDossiersDuFil, requeteMemeDemandeur,
} from './dossiers.ts';
import type { Db, DecisionEntree } from './db.ts';
import type { Sortie } from '../core/route/types.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const JOUR = 86_400_000;
const t = (jours: number): Date => new Date(Date.UTC(2026, 10, 1, 9) + jours * JOUR);
const H = 'h-cliente';

const dossierLu = (o: Partial<DossierLu> = {}): DossierLu => ({
  id: 1, demandeurHache: H, commande: '#1', flux: 'flux_1', etat: 'AUTO', ouvertLe: t(0), majLe: t(0), closLe: null, ...o,
});
const evenement = (o: Partial<Evenement> = {}): Evenement => ({
  filId: 'f', decisionId: 10, demandeurHache: H, commande: '#1', flux: 'flux_1', etat: 'AUTO', eluFilId: null, ...o,
});
const contexte = (o: Partial<Parameters<typeof choisirDossier>[0]> = {}) => ({ deLaDecision: null, courantDuFil: null, dossierElu: null, memeDemandeur: [], ...o });

describe('clôture : N jours sans message, ou un état CLOS', () => {
  it('30 jours par défaut ; clos dès le 30e jour, ouvert la veille', () => {
    assert.equal(JOURS_CLOTURE_DOSSIER, 30);
    assert.equal(estClos(dossierLu({ majLe: t(0) }), t(29)), false);
    assert.equal(estClos(dossierLu({ majLe: t(0) }), t(30)), true, 'à l\'échéance même : clos');
    assert.equal(estClos(dossierLu({ majLe: t(0) }), t(31)), true);
  });

  it('clos_le posé : clos, quelle que soit la date', () => {
    assert.equal(estClos(dossierLu({ majLe: t(5), closLe: t(5) }), t(6)), true);
    // G13 (H10 c) : une attente de Futurlog n'est jamais close par l'inactivité, même à J+31 ; clos_le seul la ferme.
    assert.equal(estClos(dossierLu({ majLe: t(0), attenteFuturlog: true }), t(31)), false);
    assert.equal(estClos(dossierLu({ majLe: t(0), attenteFuturlog: true, closLe: t(40) }), t(41)), true);    // CLOTURE-GESTE-OUVERT (revue adverse de la vague 7) : un geste réel ouvert du dossier n'est jamais clos par l'inactivité ; clos_le seul le ferme.
    assert.equal(estClos(dossierLu({ majLe: t(0), gesteOuvert: true }), t(31)), false);
    assert.equal(estClos(dossierLu({ majLe: t(0), gesteOuvert: false }), t(31)), true);
    assert.equal(estClos(dossierLu({ majLe: t(0), gesteOuvert: true, closLe: t(40) }), t(41)), true);
  });

  it('flux inconnu (null) d\'un côté ou de l\'autre : compatible ; sinon identiques', () => {
    assert.equal(fluxCompatible(null, 'flux_1'), true);
    assert.equal(fluxCompatible('flux_1', null), true);
    assert.equal(fluxCompatible(null, null), true);
    assert.equal(fluxCompatible('flux_1', 'flux_1'), true);
    assert.equal(fluxCompatible('flux_1', 'flux_4'), false);
  });
});

describe('choisirDossier : la règle de rattachement', () => {
  it('même demandeur, même commande, même flux, dossier non clos : ce dossier', () => {
    const d = dossierLu({ id: 7 });
    const c = choisirDossier(contexte({ memeDemandeur: [d] }), evenement(), t(1));
    assert.deepEqual(c, { type: 'cle', dossier: d });
  });

  it('flux différent : nouveau dossier (une rétractation n\'est pas le suivi de la même commande)', () => {
    const c = choisirDossier(contexte({ memeDemandeur: [dossierLu({ flux: 'flux_4' })] }), evenement({ flux: 'flux_1' }), t(1));
    assert.deepEqual(c, { type: 'nouveau' });
  });

  it('commande différente ou demandeur différent : nouveau dossier', () => {
    assert.deepEqual(choisirDossier(contexte({ memeDemandeur: [dossierLu({ commande: '#2' })] }), evenement(), t(1)), { type: 'nouveau' });
    assert.deepEqual(choisirDossier(contexte({ memeDemandeur: [dossierLu({ demandeurHache: 'autre' })] }), evenement(), t(1)), { type: 'nouveau' });
  });

  it('dossier clos (clos_le ou 30 jours) : nouveau dossier', () => {
    assert.deepEqual(choisirDossier(contexte({ memeDemandeur: [dossierLu({ closLe: t(1) })] }), evenement(), t(2)), { type: 'nouveau' });
    assert.deepEqual(choisirDossier(contexte({ memeDemandeur: [dossierLu({ majLe: t(0) })] }), evenement(), t(31)), { type: 'nouveau' });
    assert.equal(choisirDossier(contexte({ memeDemandeur: [dossierLu({ majLe: t(0) })] }), evenement(), t(29)).type, 'cle');
  });

  it('demandeur inconnu (null) ou commande inconnue (null) : jamais de fusion par clé', () => {
    const sans = dossierLu({ demandeurHache: null });
    assert.deepEqual(choisirDossier(contexte({ memeDemandeur: [sans] }), evenement({ demandeurHache: null }), t(1)), { type: 'nouveau' });
    const sansCommande = dossierLu({ commande: null });
    assert.deepEqual(choisirDossier(contexte({ memeDemandeur: [sansCommande] }), evenement({ commande: null }), t(1)), { type: 'nouveau' });
  });

  it('flux inconnu d\'un côté : le dossier de la commande (R11 f, exception sans flux) ; le flux exact l\'emporte, puis le plus récent', () => {
    const f1 = dossierLu({ id: 1, flux: 'flux_1', majLe: t(3) });
    const f4 = dossierLu({ id: 2, flux: 'flux_4', majLe: t(5) });
    const sansFlux = dossierLu({ id: 3, flux: null, majLe: t(4) });
    // Événement sans flux : tous compatibles, le plus récent gagne.
    assert.equal((choisirDossier(contexte({ memeDemandeur: [f1, f4, sansFlux] }), evenement({ flux: null }), t(6)) as { dossier: DossierLu }).dossier.id, 2);
    // Événement flux_1 : le dossier flux_1 (exact) l'emporte sur le dossier sans flux, plus récent.
    assert.equal((choisirDossier(contexte({ memeDemandeur: [sansFlux, f1] }), evenement({ flux: 'flux_1' }), t(6)) as { dossier: DossierLu }).dossier.id, 1);
    // Sans exact : le dossier sans flux (inconnu = compatible), pas le flux_4.
    assert.equal((choisirDossier(contexte({ memeDemandeur: [f4, sansFlux] }), evenement({ flux: 'flux_1' }), t(6)) as { dossier: DossierLu }).dossier.id, 3);
    // À égalité de date, l'id le plus grand.
    const a = dossierLu({ id: 8, majLe: t(3) });
    const b = dossierLu({ id: 9, majLe: t(3) });
    assert.equal((choisirDossier(contexte({ memeDemandeur: [a, b] }), evenement(), t(6)) as { dossier: DossierLu }).dossier.id, 9);
  });

  it('le fil déjà dans un dossier non clos y reste, même si la clé d\'un autre dossier convient', () => {
    const courant = dossierLu({ id: 4, commande: '#9', flux: 'flux_4' });
    const autre = dossierLu({ id: 5 });
    assert.deepEqual(choisirDossier(contexte({ courantDuFil: courant, memeDemandeur: [autre] }), evenement(), t(1)), { type: 'fil', dossier: courant });
  });

  it('le fil dont le dossier est clos en ouvre un autre ; un « merci » (CLOS) reste dans le dossier clos', () => {
    const clos = dossierLu({ id: 4, closLe: t(1) });
    assert.deepEqual(choisirDossier(contexte({ courantDuFil: clos }), evenement({ etat: 'AUTO' }), t(2)), { type: 'nouveau' });
    assert.deepEqual(choisirDossier(contexte({ courantDuFil: clos }), evenement({ etat: 'CLOS' }), t(2)), { type: 'fil', dossier: clos });
  });

  it('un doublon rejoint le dossier de l\'élu, même clos ; après son propre dossier ouvert, avant la clé', () => {
    const elu = dossierLu({ id: 6, closLe: t(1), commande: '#7' });
    assert.deepEqual(choisirDossier(contexte({ dossierElu: elu, memeDemandeur: [dossierLu({ id: 2 })] }), evenement({ eluFilId: 'elu' }), t(2)), { type: 'elu', dossier: elu });
    const propre = dossierLu({ id: 3 });
    assert.equal(choisirDossier(contexte({ dossierElu: elu, courantDuFil: propre }), evenement({ eluFilId: 'elu' }), t(2)).type, 'fil');
  });

  it('la décision déjà rattachée (même message rejoué) garde son dossier, même clos', () => {
    const clos = dossierLu({ id: 4, closLe: t(1) });
    assert.deepEqual(choisirDossier(contexte({ deLaDecision: clos, courantDuFil: dossierLu({ id: 9 }) }), evenement(), t(2)), { type: 'decision', dossier: clos });
  });
});

// Dépôt espion : chaque appel est consigné, les lectures répondent par le contexte donné.
function espion(c: { decision?: DossierLu; courant?: Record<string, DossierLu>; duFil?: Record<string, DossierLu[]>; memeDemandeur?: DossierLu[] } = {}) {
  const appels: string[] = [];
  const mises: unknown[] = [];
  const depot: DepotDossiers = {
    async cloreInactifs() { appels.push('clore'); },
    async lire(id) { appels.push(`lire:${id}`); return c.decision ?? null; },
    async dossiersDuFil(f) { appels.push(`courant:${f}`); return c.duFil?.[f] ?? (c.courant?.[f] ? [c.courant[f]!] : []); },
    async memeDemandeur(h, cmd) { appels.push(`cle:${h}:${cmd}`); return c.memeDemandeur ?? []; },
    async creer() { appels.push('creer'); return 77; },
    async mettreAJour(id, v) { appels.push(`maj:${id}`); mises.push(v); },
    async lier(d, f) { appels.push(`lier:${d}:${f}`); },
    async attribuer(dec, d) { appels.push(`attribuer:${dec}:${d}`); },
  };
  return { depot, appels, mises };
}

// Base en mémoire sans règle propre : les liens sont rendus tels quels (jamais triés), seul rattacher choisit.
class Memoire implements DepotDossiers {
  ds: DossierLu[] = [];
  liens: [number, string][] = [];
  private n = 1;
  async cloreInactifs(m: Date) { for (const d of this.ds) if (d.closLe === null && d.majLe.getTime() <= m.getTime() - JOURS_CLOTURE_DOSSIER * JOUR) d.closLe = new Date(d.majLe.getTime() + JOURS_CLOTURE_DOSSIER * JOUR); }
  async lire(id: number) { return this.ds.find((d) => d.id === id) ?? null; }
  async dossiersDuFil(f: string) { return this.liens.filter(([, x]) => x === f).map(([d]) => this.ds.find((y) => y.id === d)!); }
  async memeDemandeur(h: string, c: string) { return this.ds.filter((d) => d.demandeurHache === h && d.commande === c && d.closLe === null); }
  async creer(e: Evenement, m: Date) { this.ds.push({ id: this.n, demandeurHache: e.demandeurHache, commande: e.commande, flux: e.flux, etat: e.etat, ouvertLe: m, majLe: m, closLe: null }); return this.n++; }
  async mettreAJour(id: number, v: Partial<DossierLu>) { Object.assign(this.ds.find((x) => x.id === id)!, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined))); }
  async lier(d: number, f: string) { if (!this.liens.some(([a, b]) => a === d && b === f)) this.liens.push([d, f]); }
  async attribuer() {}
}

describe('dossier courant d\'un fil : non clos d\'abord, puis dernier message, puis id (jamais le plus grand id seul)', () => {
  it('un dossier ouvert l\'emporte sur un clos d\'id plus grand ; à clôture égale, le dernier message ; puis l\'id', () => {
    const ouvert = dossierLu({ id: 1, majLe: t(40) });
    const clos = dossierLu({ id: 2, majLe: t(41), closLe: t(41) });
    assert.equal(dossierCourant([ouvert, clos], t(42))!.id, 1);
    assert.equal(dossierCourant([clos, ouvert], t(42))!.id, 1, 'indépendant de l\'ordre des liens');
    const recent = dossierLu({ id: 3, majLe: t(41) });
    const ancien = dossierLu({ id: 4, majLe: t(35) });
    assert.equal(dossierCourant([ancien, recent], t(42))!.id, 3, 'deux ouverts : le dernier message avant l\'id');
    assert.equal(dossierCourant([dossierLu({ id: 5, majLe: t(41) }), dossierLu({ id: 6, majLe: t(41) })], t(42))!.id, 6, 'puis l\'id');
    assert.equal(dossierCourant([dossierLu({ id: 7, majLe: t(1), closLe: t(1) }), dossierLu({ id: 8, majLe: t(2), closLe: t(2) })], t(42))!.id, 8, 'tous clos : le plus récent');
    assert.equal(dossierCourant([], t(1)), null);
  });

  it('un dossier inactif depuis 30 jours est clos même sans clos_le', () => {
    const inactif = dossierLu({ id: 1, majLe: t(0) });
    const ouvert = dossierLu({ id: 0, majLe: t(20) });
    assert.equal(dossierCourant([inactif, ouvert], t(31))!.id, 0);
  });

  // Déroulé de la revue : D1 (fil A, flux_1), D2 (fil F, flux_4) ; D2 clos pour inactivité, F rejoint D1 par la clé ; son message suivant,
  // sans n°, doit rester dans D1 (ouvert) et non ouvrir D3. Le dépôt rend ses liens sans les ordonner : la règle est celle du rattachement.
  it('un fil passé dans un dossier ouvert d\'id plus ancien que son dossier clos y reste (pas de second dossier ouvert)', async () => {
    const m = new Memoire();
    const ev = (filId: string, commande: string | null, flux: string | null, decisionId: number): Evenement => evenement({ filId, commande, flux, decisionId, etat: 'NOUVEAU' });
    const d1 = (await rattacher(m, ev('A', '#1', 'flux_1', 1), null, t(0))).dossierId;
    const d2 = (await rattacher(m, ev('F', '#1', 'flux_4', 2), null, t(1))).dossierId;
    await rattacher(m, ev('A', '#1', 'flux_1', 3), null, t(25));
    const rejoint = await rattacher(m, ev('F', '#1', 'flux_1', 4), null, t(40));
    assert.deepEqual([rejoint.dossierId, rejoint.type], [d1, 'cle'], 'D2 clos par inactivité, F rejoint D1');
    const suivant = await rattacher(m, ev('F', null, null, 5), null, t(41));
    assert.deepEqual([suivant.dossierId, suivant.type], [d1, 'fil']);
    assert.notEqual(d2, d1);
    assert.equal(m.ds.filter((d) => d.closLe === null).length, 1, 'un seul dossier ouvert');
  });
});

describe('rattacher : effets sur le dossier', () => {
  it('la clôture des inactifs passe avant toute lecture ; nouveau dossier : créé, fil lié, décision attribuée', async () => {
    const e = espion();
    const r = await rattacher(e.depot, evenement(), null, t(1));
    assert.deepEqual(r, { dossierId: 77, type: 'nouveau' });
    assert.deepEqual(e.appels, ['clore', 'courant:f', 'cle:h-cliente:#1', 'creer', 'lier:77:f', 'attribuer:10:77']);
  });

  it('sans demandeur ou sans commande : la clé n\'est pas même cherchée', async () => {
    const a = espion();
    await rattacher(a.depot, evenement({ demandeurHache: null }), null, t(1));
    assert.ok(!a.appels.some((x) => x.startsWith('cle:')));
    const b = espion();
    await rattacher(b.depot, evenement({ commande: null }), null, t(1));
    assert.ok(!b.appels.some((x) => x.startsWith('cle:')));
  });

  it('dossier trouvé par la clé : état, date, commande et flux complétés ; jamais écrasés', async () => {
    const e = espion({ memeDemandeur: [dossierLu({ id: 5, commande: '#1', flux: null, etat: 'NOUVEAU' })] });
    const r = await rattacher(e.depot, evenement({ etat: 'AUTO', flux: 'flux_1' }), null, t(3));
    assert.deepEqual(r, { dossierId: 5, type: 'cle' });
    assert.deepEqual(e.mises, [{ etat: 'AUTO', majLe: t(3), commande: '#1', flux: 'flux_1', closLe: null }]);
    const f = espion({ courant: { f: dossierLu({ id: 6, commande: null, flux: 'flux_4' }) } });
    await rattacher(f.depot, evenement({ commande: '#2', flux: 'flux_1' }), null, t(3));
    assert.deepEqual(f.mises, [{ etat: 'AUTO', majLe: t(3), commande: '#2', flux: 'flux_4', closLe: null }], 'commande complétée, flux déjà connu gardé');
  });

  it('un fil à l\'état CLOS clôt son dossier, à la date du passage ; la date de clôture déjà posée est gardée', async () => {
    const e = espion({ courant: { f: dossierLu({ id: 6 }) } });
    await rattacher(e.depot, evenement({ etat: 'CLOS' }), null, t(3));
    assert.deepEqual(e.mises, [{ etat: 'CLOS', majLe: t(3), commande: '#1', flux: 'flux_1', closLe: t(3) }]);
    const g = espion({ courant: { f: dossierLu({ id: 6, closLe: t(1) }) } });
    await rattacher(g.depot, evenement({ etat: 'CLOS' }), null, t(3));
    assert.deepEqual(g.mises, [{ etat: 'CLOS', majLe: t(3), commande: '#1', flux: 'flux_1', closLe: t(1) }]);
  });

  it('nouveau dossier ouvert directement à l\'état CLOS : clos', async () => {
    let vu: Evenement | null = null;
    const e = espion();
    e.depot.creer = async (ev) => { vu = ev; return 1; };
    await rattacher(e.depot, evenement({ etat: 'CLOS' }), null, t(1));
    assert.equal(vu!.etat, 'CLOS');
  });

  it('doublon : rejoint le dossier de l\'élu, n\'en change ni l\'état ni la clôture, seule la date avance', async () => {
    const e = espion({ courant: { elu: dossierLu({ id: 8, etat: 'AUTO', closLe: t(1) }) } });
    const r = await rattacher(e.depot, evenement({ filId: 'dup', etat: 'NOUVEAU', eluFilId: 'elu' }), null, t(2));
    assert.deepEqual(r, { dossierId: 8, type: 'elu' });
    assert.deepEqual(e.mises, [{ majLe: t(2) }]);
    assert.deepEqual(e.appels.slice(-2), ['lier:8:dup', 'attribuer:10:8']);
  });

  it('élu sans dossier (lecture en échec, jamais décidé) : le doublon suit la règle commune', async () => {
    const e = espion();
    const r = await rattacher(e.depot, evenement({ filId: 'dup', eluFilId: 'elu' }), null, t(2));
    assert.equal(r.type, 'nouveau');
    assert.ok(e.appels.includes('courant:elu'));
  });

  it('même décision rejouée : ni état ni date, seulement ce qui manquait', async () => {
    const e = espion({ decision: dossierLu({ id: 9, commande: null, flux: null, etat: 'CLOS', closLe: t(1) }) });
    const r = await rattacher(e.depot, evenement({ etat: 'AUTO' }), 9, t(40));
    assert.deepEqual(r, { dossierId: 9, type: 'decision' });
    assert.deepEqual(e.mises, [{ commande: '#1', flux: 'flux_1' }]);
  });
});

// --- Exécuteur réel par le vrai drizzle : un client postgres factice consigne les requêtes ---
interface Requete { sql: string; params: unknown[]; transaction: boolean }

function fauxPostgres(repondre: (sql: string, params: unknown[]) => unknown[][]) {
  const requetes: Requete[] = [];
  let dansTransaction = false;
  const client = {
    options: { parsers: {} as Record<string, unknown>, serializers: {} as Record<string, unknown> },
    unsafe(sql: string, params: unknown[]) {
      requetes.push({ sql, params, transaction: dansTransaction });
      const lignes = repondre(sql, params);
      return Object.assign(Promise.resolve(lignes), { values: () => Promise.resolve(lignes) });
    },
    async begin(f: (c: unknown) => Promise<unknown>) {
      dansTransaction = true;
      try {
        return await f(client);
      } finally {
        dansTransaction = false;
      }
    },
  };
  return { db: drizzle({ client: client as never }) as unknown as Db, requetes };
}

const sortie: Sortie = {
  route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', modele: 'm', codeMessage: 'T1', actions: [], urgente: false, motif: 'colisee_en_attente', regle: 'r',
  prenom: null, variante: null, envoiAuPlusTot: null,
  diagnostic: { etape: 'x', sansClassifieur: false, numerosStricts: ['#15400'], numeroRetenu: '#15400', numeroFaible: false, familles: [], signaux: [], identiteConfirmee: true },
};
const entree: DecisionEntree = {
  passageId: 3, filId: 'fil1', messageGmail: 'msg1', versionRouteur: 'v1', sortie, A: null, B: null, tokens: null, demandeurHache: H, numerosExtraits: ['#15400'],
};

describe('enregistrerEtRattacher : une transaction, décision puis état du fil puis dossier', () => {
  const repondre = (sql: string): unknown[][] => {
    if (/^insert into "decisions"/.test(sql)) return [[42, null]];
    if (/^insert into "dossiers" /.test(sql)) return [[7]];
    return [];
  };

  it('toutes les écritures dans la même transaction, dans l\'ordre ; le dossier de la décision n\'est pas posé par l\'upsert', async () => {
    const m = fauxPostgres(repondre);
    const id = await enregistrerEtRattacher(m.db, entree, 'AUTO', { maintenant: t(1), eluFilId: null });
    assert.equal(id, 42);
    const ecrits = m.requetes.filter((r) => /^(insert|update)/.test(r.sql));
    assert.ok(ecrits.every((r) => r.transaction), 'tout dans la transaction');
    assert.deepEqual(ecrits.map((r) => /^(?:insert into|update) "(\w+)"/.exec(r.sql)![1]),
      ['fils', 'decisions', 'decisions', 'fils', 'dossiers', 'dossiers', 'dossiers_fils', 'decisions'],
      'fil, décision, client connu (lot L16), état du fil, clôture des inactifs, dossier, lien, dossier de la décision');
    // Lot L16 : client_connu écrit sur la décision dans la même transaction, null quand le passage ne le transmet pas.
    // Lot « identité de la cliente » : la même écriture porte client Shopify, commandes retrouvées, mode de recherche et catégorie du formulaire.
    assert.match(ecrits[2]!.sql, /^update "decisions" set "client_connu" = \$1, "client_shopify_id" = \$2, "commandes_retrouvees" = \$3, "retrouve_par" = \$4, "categorie_formulaire" = \$5 where "decisions"\."id" = \$6$/);
    assert.deepEqual(ecrits[2]!.params, [null, null, null, null, null, 42]);
    const avec = fauxPostgres(repondre);
    await enregistrerEtRattacher(avec.db, entree, 'AUTO', { maintenant: t(1), eluFilId: null, clientConnu: false });
    assert.deepEqual(avec.requetes.find((r) => /^update "decisions" set "client_connu"/.test(r.sql))!.params, [false, null, null, null, null, 42]);
    const ident = fauxPostgres(repondre);
    await enregistrerEtRattacher(ident.db, entree, 'AUTO', {
      maintenant: t(1), eluFilId: null, clientConnu: true, identite: { clientShopifyId: '777', commandesRetrouvees: ['#15300'], retrouvePar: 'adresse' }, categorieFormulaire: 'Retour / Remboursement',
    });
    assert.deepEqual(ident.requetes.find((r) => /^update "decisions" set "client_connu"/.test(r.sql))!.params, [true, '777', '{"#15300"}', 'adresse', 'Retour / Remboursement', 42]);
    const decision = ecrits[1]!;
    assert.doesNotMatch(decision.sql, /dossiers_fils/, 'le dossier ne vient pas du fil : il vient du rattachement');
    assert.match(decision.sql, /returning "id", "dossier_id"$/);
    const lien = ecrits.find((r) => /^insert into "dossiers_fils"/.test(r.sql))!;
    assert.deepEqual(lien.params, [7, 'fil1']);
    const attribue = ecrits.at(-1)!;
    assert.match(attribue.sql, /^update "decisions" set "dossier_id" = \$1 where "decisions"\."id" = \$2$/);
    assert.deepEqual(attribue.params, [7, 42]);
  });

  it('état, demandeur, commande et flux du dossier créé : ceux de la décision, jamais un texte', async () => {
    const m = fauxPostgres(repondre);
    await enregistrerEtRattacher(m.db, entree, 'AUTO', { maintenant: t(1), eluFilId: null });
    const cree = m.requetes.find((r) => /^insert into "dossiers" /.test(r.sql))!;
    assert.deepEqual(cree.params.slice(0, 3), [H, '#15400', 'flux_1']);
    assert.ok(cree.params.includes('AUTO'));
    const dates = [t(1).toISOString(), t(1).toISOString()];
    assert.deepEqual(cree.params.filter((p) => typeof p === 'string' && p !== H && p !== '#15400' && p !== 'flux_1' && p !== 'AUTO'), dates, 'seules les deux dates du passage en plus');
  });

  it('l\'état du dossier est celui que le passage transmet (AUTO), l\'état du fil celui qu\'on lui écrit (NOUVEAU)', async () => {
    const m = fauxPostgres(repondre);
    await enregistrerEtRattacher(m.db, entree, 'NOUVEAU', { maintenant: t(1), eluFilId: null, etatDossier: 'AUTO' });
    const cree = m.requetes.find((r) => /^insert into "dossiers" /.test(r.sql))!;
    assert.ok(cree.params.includes('AUTO') && !cree.params.includes('NOUVEAU'), 'dossier AUTO');
    const etatFil = m.requetes.filter((r) => /^insert into "fils"/.test(r.sql) && /"echecs"/.test(r.sql) && r.params.length > 1).flatMap((r) => r.params);
    assert.ok(etatFil.includes('NOUVEAU') && !etatFil.includes('AUTO'), 'fil NOUVEAU');
    const sans = fauxPostgres(repondre);
    await enregistrerEtRattacher(sans.db, entree, 'NOUVEAU', { maintenant: t(1), eluFilId: null });
    assert.ok(sans.requetes.find((r) => /^insert into "dossiers" /.test(r.sql))!.params.includes('NOUVEAU'), 'sans état transmis : celui du fil');
  });

  it('lecture incrémentale : l\'état du fil écrit avec la décision porte le historyId de la lecture complète (threads.get) (toujours écrit, null sans lui)', async () => {
    const avec = fauxPostgres(repondre);
    await enregistrerEtRattacher(avec.db, entree, 'AUTO', { maintenant: t(1), eluFilId: null, historyId: '98765' });
    const etat = (m: typeof avec) => m.requetes.find((r) => /^insert into "fils"/.test(r.sql) && /"history_id"/.test(r.sql) && /do update set .*"history_id" = \$/.test(r.sql));
    assert.ok(etat(avec), 'la mise à jour de l\'état réécrit history_id');
    assert.ok(etat(avec)!.params.includes('98765'));
    const sans = fauxPostgres(repondre);
    await enregistrerEtRattacher(sans.db, entree, 'AUTO', { maintenant: t(1), eluFilId: null });
    assert.ok(etat(sans)!.params.includes(null) && !etat(sans)!.params.includes('98765'), 'sans historyId : null écrit, jamais l\'ancien gardé');
  });

  it('le dossier d\'une décision déjà rattachée (rejeu du message) est lu et gardé', async () => {
    const m = fauxPostgres((sql) => {
      if (/^insert into "decisions"/.test(sql)) return [[42, 9]];
      if (/^select .* from "dossiers" where "dossiers"\."id" = /.test(sql)) return [[9, H, '#15400', 'flux_1', 'CLOS', t(0).toISOString(), t(0).toISOString(), t(1).toISOString()]];
      return [];
    });
    await enregistrerEtRattacher(m.db, entree, 'AUTO', { maintenant: t(40), eluFilId: null });
    assert.ok(!m.requetes.some((r) => /^insert into "dossiers" /.test(r.sql)), 'aucun nouveau dossier');
    assert.deepEqual(m.requetes.find((r) => /^insert into "dossiers_fils"/.test(r.sql))!.params, [9, 'fil1']);
  });
});

describe('requêtes du dépôt réel', () => {
  const db = drizzle({ client: { options: { parsers: {}, serializers: {} } } as never });

  it('clôture des inactifs : seulement les dossiers ouverts sans réclamation Futurlog ouverte ni fiche de remboursement réelle ouverte (G13, ATTENTE-FUTURLOG-TICKET-CLOTURE : conversation, ou ticket cree, prevu ou ambigu sans « resolue » de son numéro après lui), comparés par la colonne à la limite de N jours, datée de l\'échéance', () => {
    const q = requeteCloreInactifs(db, t(40)).toSQL();
    assert.match(q.sql, /^update "dossiers" set "clos_le" = "dossiers"\."maj_le" \+ make_interval\(days => \$1\) where \("dossiers"\."clos_le" is null and "dossiers"\."maj_le" <= \$2 and not \(exists \(select 1 from "conversations" "cro" where "cro"\."dossier_id" = "dossiers"\."id" and "cro"\."reclamation_depuis" is not null\) or exists \(select 1 from "tickets" "tro" where "tro"\."dossier_id" = "dossiers"\."id" and \("tro"\."statut" in \('cree', 'prevu', 'ambigu'\) and not exists \(select 1 from \(select "mts"\."statut", "mts"\."recu_le" from "mails_futurlog" "mts" where "mts"\."dossier_id" = "tro"\."dossier_id" and "mts"\."ticket_futurlog" = "tro"\."ticket_futurlog" order by "mts"\."recu_le" desc, "mts"\."id" desc limit 1\) "dts" where "dts"\."statut" = 'resolue' and "dts"\."recu_le" > "tro"\."cree_le"\)\)\)\) and not exists \(select 1 from "fiches_remboursement" "fro" where "fro"\."dossier_id" = "dossiers"\."id" and not "fro"\."simulee" and "fro"\."etat" in \('a_valider', 'a_faire_shopify'\)\) and not exists \(select 1 from "gestes" "gro" where "gro"\."dossier_id" = "dossiers"\."id" and not "gro"\."simule" and "gro"\."etat" in \('a_confirmer', 'confirme', 'attente_futurlog', 'ambigu'\)\)\)$/, 'H9 tranche 5 : ni fiche de remboursement réelle ouverte (registre, « Fin d\'attente ») ; vague 7 : ni geste réel ouvert');
    assert.deepEqual(q.params, [30, t(10).toISOString()]);
  });

  it('dossiers d\'un fil : tous ses liens, sans limite ni ordre (le choix est dossierCourant)', () => {
    const q = requeteDossiersDuFil(db, 'fil1').toSQL();
    assert.match(q.sql, /from "dossiers_fils" inner join "dossiers" on "dossiers"\."id" = "dossiers_fils"\."dossier_id" where "dossiers_fils"\."fil_id" = \$1$/);
    assert.deepEqual(q.params, ['fil1']);
  });

  it('dossiers de la clé : même demandeur haché, même commande, jamais un dossier clos', () => {
    const q = requeteMemeDemandeur(db, 'h', '#1').toSQL();
    assert.match(q.sql, /where \("dossiers"\."demandeur_hache" = \$1 and "dossiers"\."commande" = \$2 and "dossiers"\."clos_le" is null\)$/);
    assert.deepEqual(q.params, ['h', '#1']);
  });

  it('création d\'un dossier : daté du passage ; ouvert directement à l\'état CLOS, il est clos à cette date, sinon jamais', async () => {
    const creer = async (etat: 'AUTO' | 'CLOS') => {
      const m = fauxPostgres(() => [[7]]);
      await depotDossiers(m.db).creer(evenement({ etat }), t(3));
      return m.requetes[0]!.params;
    };
    const auto = await creer('AUTO');
    const clos = await creer('CLOS');
    assert.deepEqual(auto.slice(-3), [t(3).toISOString(), t(3).toISOString(), null], 'ouvert le, dernier message, clos le');
    assert.deepEqual(clos.slice(-3), [t(3).toISOString(), t(3).toISOString(), t(3).toISOString()]);
  });

  it('le dépôt réel est construit sur la transaction qu\'on lui donne', async () => {
    const m = fauxPostgres(() => []);
    await depotDossiers(m.db).lier(1, 'f');
    assert.match(m.requetes[0]!.sql, /^insert into "dossiers_fils" \("dossier_id", "fil_id"\) values \(\$1, \$2\) on conflict do nothing$/);
  });
});

describe('garde de source : aucune écriture externe, aucune lecture externe', () => {
  for (const f of ['dossiers.ts', 'vue-client.ts']) {
    it(`${f} n'importe ni connecteur ni job, n'appelle aucune API`, () => {
      const source = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /from '\.\.\/(?:connectors|jobs)\//);
      assert.doesNotMatch(source, /\bfetch\(|\/send|gmail-envoi|futurlog-support|CreateSupportRequest|process\.env/);
    });
  }

  it('la garde reconnaît un import de connecteur et un fetch', () => {
    const garde = (s: string) => /from '\.\.\/(?:connectors|jobs)\//.test(s) || /\bfetch\(|\/send|gmail-envoi|futurlog-support/.test(s);
    assert.ok(garde("import { x } from '../connectors/gmail.ts';"));
    assert.ok(garde("import { x } from '../jobs/actions.ts';"));
    assert.ok(garde('await fetch(url)'));
    assert.ok(!garde("import { x } from './db.ts';"));
  });
});
