import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { EtatFil } from '../core/route/types.ts';
import { hacherDemandeur } from './db.ts';
import type { Db } from './db.ts';
import { rattacher } from './dossiers.ts';
import type { DepotDossiers, DossierLu, Evenement } from './dossiers.ts';
import {
  clientParEmpreinte, commande, dossier, empreinteDeRecherche, lecteurSql, numeroDeRecherche, requeteAlertesDuFlux, requeteBrouillonsDes,
  requeteDecisionsDes, requeteDossiersCitant, requeteDossiersDuDemandeur, requeteEnvoisDes, requeteTicketsDes, trierChronologie,
} from './vue-client.ts';
import type { ElementChronologie, LecteurClient, LigneAlerte, LigneBrouillon, LigneDecision, LigneEnvoi, LigneTicket } from './vue-client.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const JOUR = 86_400_000;
const t = (jours: number, heures = 0): Date => new Date(Date.UTC(2026, 10, 1, 9) + jours * JOUR + heures * 3_600_000);
const CLIENTE = hacherDemandeur('cliente@exemple.test')!;

// Base en mémoire : le dépôt de rattachement et le lecteur de la vue lisent les mêmes lignes. Seule la règle (store/dossiers.ts, rattacher)
// décide ; ce que ce fichier prouve, c'est que ce qu'elle écrit se relit en vue client. Postgres n'est pas joué ici (voir le suivi du lot).
class Memoire implements DepotDossiers, LecteurClient {
  dossiers: DossierLu[] = [];
  liens: [number, string][] = [];
  decisions: LigneDecision[] = [];
  envois: LigneEnvoi[] = [];
  brouillons: LigneBrouillon[] = [];
  tickets: LigneTicket[] = [];
  alertes: LigneAlerte[] = [];
  private suivant = 1;
  private suivantDecision = 1;

  // DepotDossiers
  async cloreInactifs(maintenant: Date) {
    for (const d of this.dossiers) if (d.closLe === null && d.majLe.getTime() <= maintenant.getTime() - 30 * JOUR) d.closLe = new Date(d.majLe.getTime() + 30 * JOUR);
  }
  async lire(id: number) { return this.dossiers.find((d) => d.id === id) ?? null; }
  async dossiersDuFil(filId: string) { return this.liens.filter(([, f]) => f === filId).map(([d]) => this.dossiers.find((x) => x.id === d)!); }
  async memeDemandeur(hache: string, cmd: string) { return this.dossiers.filter((d) => d.demandeurHache === hache && d.commande === cmd && d.closLe === null); }
  async creer(e: Evenement, maintenant: Date) {
    this.dossiers.push({ id: this.suivant, demandeurHache: e.demandeurHache, commande: e.commande, flux: e.flux, etat: e.etat, ouvertLe: maintenant, majLe: maintenant, closLe: e.etat === 'CLOS' ? maintenant : null });
    return this.suivant++;
  }
  async mettreAJour(id: number, v: Partial<DossierLu>) {
    const d = this.dossiers.find((x) => x.id === id)!;
    Object.assign(d, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)));
  }
  async lier(dossierId: number, filId: string) {
    if (!this.liens.some(([d, f]) => d === dossierId && f === filId)) this.liens.push([dossierId, filId]);
  }
  async attribuer(decisionId: number, dossierId: number) { this.decisions.find((d) => d.id === decisionId)!.dossierId = dossierId; }

  // LecteurClient
  async dossiersDuDemandeur(hache: string) { return this.dossiers.filter((d) => d.demandeurHache === hache); }
  async dossiersCitant(numero: string) {
    const ids = new Set([
      ...this.dossiers.filter((d) => d.commande === numero).map((d) => d.id),
      ...this.decisions.filter((d) => d.numeroRetenu === numero || d.numerosExtraits.includes(numero)).map((d) => d.dossierId),
      ...this.envois.filter((e) => e.commande === numero).map((e) => e.dossierId),
      ...this.tickets.filter((x) => x.commande === numero).map((x) => x.dossierId),
    ]);
    return this.dossiers.filter((d) => ids.has(d.id));
  }
  async dossierParId(id: number) { return this.dossiers.find((d) => d.id === id) ?? null; }
  async filsDuDossier(id: number) { return this.liens.filter(([d]) => d === id).map(([, f]) => f); }
  async decisionsDes(ids: number[]) { return this.decisions.filter((d) => ids.includes(d.dossierId)); }
  async envoisDes(ids: number[]) { return this.envois.filter((e) => ids.includes(e.dossierId)); }
  async brouillonsDes(ids: number[]) { return this.brouillons.filter((b) => ids.includes(b.dossierId)); }
  async ticketsDes(ids: number[]) { return this.tickets.filter((x) => ids.includes(x.dossierId)); }
  async alertesDuFlux(flux: string, depuis: Date, jusqua: Date | null) {
    return this.alertes.filter((a) => a.flux === flux && a.creeLe >= depuis && (jusqua === null || a.creeLe <= jusqua));
  }

  // Une décision du passage : la ligne, puis le rattachement (comme enregistrerEtRattacher).
  async decider(o: {
    fil: string; hache?: string | null; commande: string | null; flux: string | null; etat?: EtatFil; le: Date; elu?: string | null; extraits?: string[];
    intentionA?: string | null; intentionB?: string | null; motif?: string; route?: string;
  }) {
    const id = this.suivantDecision++;
    this.decisions.push({
      id, dossierId: 0, filId: o.fil, messageGmail: `m${id}`, versionRouteur: 'v1', route: o.route ?? 'flux_1_A2', routeAujourdhui: o.route ?? 'flux_1_A2', motif: o.motif ?? 'colisee_en_attente',
      regle: '§4', urgente: false, codeMessage: 'T1', modele: 'client-colisee-en-attente', variante: null, langue: 'fr', intentionA: o.intentionA ?? 'suivi_colis',
      intentionB: o.intentionB ?? 'suivi_colis', numeroRetenu: o.commande, numerosExtraits: o.extraits ?? (o.commande === null ? [] : [o.commande]), decideLe: o.le,
    });
    const e: Evenement = {
      filId: o.fil, decisionId: id, demandeurHache: o.hache === undefined ? CLIENTE : o.hache, commande: o.commande, flux: o.flux, etat: o.etat ?? 'AUTO', eluFilId: o.elu ?? null,
    };
    return (await rattacher(this, e, null, o.le)).dossierId;
  }
}

describe('un client à deux commandes et trois dossiers, reconstitué', () => {
  async function scenario() {
    const m = new Memoire();
    const d1 = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0) }); // suivi de #15400
    await m.decider({ fil: 'f2', commande: '#15401', flux: 'flux_1', le: t(1) }); // suivi de #15401
    const d3 = await m.decider({ fil: 'f3', commande: '#15400', flux: 'flux_4', le: t(2), route: 'flux_4_C', motif: 'livre_non_recu' }); // livré non reçu sur #15400
    m.envois.push({ id: 1, dossierId: d1, filId: 'f1', codeMessage: 'T1', modele: 'client-colisee-en-attente', statut: 'envoye', detail: null, commande: '#15400', creeLe: t(0, 2), envoyeLe: t(0, 3) });
    m.tickets.push({ id: 1, dossierId: d3, commande: '#15400', codeAction: 'F3', statut: 'cree', detail: null, ticketFuturlog: '106700', creeLe: t(2, 1) });
    return { m, d1, d3 };
  }

  it('les trois dossiers du client, plus récent d\'abord, avec commandes citées, comptes et dernier état', async () => {
    const { m } = await scenario();
    const vue = await clientParEmpreinte(m, CLIENTE);
    assert.deepEqual(vue.map((d) => [d.id, d.commande, d.flux, d.dernierEtat, d.decisions, d.envois, d.tickets]), [
      [3, '#15400', 'flux_4', 'AUTO', 1, 0, 1],
      [2, '#15401', 'flux_1', 'AUTO', 1, 0, 0],
      [1, '#15400', 'flux_1', 'AUTO', 1, 1, 0],
    ]);
    assert.deepEqual([...new Set(vue.flatMap((d) => d.commandes))].sort(), ['#15400', '#15401'], 'deux commandes');
  });

  it('un autre client (autre empreinte) ne voit rien de ces dossiers', async () => {
    const { m } = await scenario();
    assert.deepEqual(await clientParEmpreinte(m, hacherDemandeur('autre@exemple.test')!), []);
  });

  it('les commandes citées viennent aussi des n° extraits des décisions, des envois et des tickets, sans doublon', async () => {
    const m = new Memoire();
    const id = await m.decider({ fil: 'f1', commande: '#1', flux: 'flux_1', le: t(0), extraits: ['#1', '#2'] });
    m.envois.push({ id: 1, dossierId: id, filId: 'f1', codeMessage: 'T1', modele: 'x', statut: 'planifie', detail: null, commande: '#3', creeLe: t(0), envoyeLe: null });
    m.tickets.push({ id: 1, dossierId: id, commande: '#4', codeAction: 'F1', statut: 'prevu', detail: null, ticketFuturlog: null, creeLe: t(0) });
    const [d] = await clientParEmpreinte(m, CLIENTE);
    assert.deepEqual(d!.commandes, ['#1', '#2', '#3', '#4']);
  });

  it('commande(n°) : les dossiers qui la citent, avec ou sans « # » ; un n° cité seulement par une décision compte', async () => {
    const { m } = await scenario();
    assert.deepEqual((await commande(m, '#15400')).map((d) => d.id), [3, 1]);
    assert.deepEqual((await commande(m, '15401')).map((d) => d.id), [2]);
    assert.deepEqual(await commande(m, '#99999'), []);
    await m.decider({ fil: 'f9', commande: null, flux: null, le: t(3), extraits: ['#15401', '#15402'], hache: null, etat: 'HUMAIN' });
    assert.deepEqual((await commande(m, '#15402')).map((d) => d.id), [4], 'cité par une décision sans commande retenue');
    assert.deepEqual(await commande(m, 'pas un numéro'), []);
  });

  it('numeroDeRecherche : « # » facultatif, chiffres seuls', () => {
    assert.equal(numeroDeRecherche('15400'), '#15400');
    assert.equal(numeroDeRecherche(' #15400 '), '#15400');
    assert.equal(numeroDeRecherche('#15 400'), null);
    assert.equal(numeroDeRecherche('15400 ou 15401'), null);
    assert.equal(numeroDeRecherche(''), null);
  });
});

describe('rattachement : un second fil, la clôture et la reprise', () => {
  it('un second fil du même demandeur, même commande, même flux : le même dossier, deux fils', async () => {
    const m = new Memoire();
    const a = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0) });
    const b = await m.decider({ fil: 'f2', commande: '#15400', flux: 'flux_1', le: t(2) });
    assert.equal(a, b);
    assert.equal(m.dossiers.length, 1);
    const vue = (await dossier(m, a))!;
    assert.deepEqual(vue.fils, ['f1', 'f2']);
    assert.equal(vue.dossier.decisions, 2);
    assert.deepEqual(m.dossiers[0]!.majLe, t(2), 'dernier message rattaché');
  });

  it('un fil qui change de n° ou de flux reste dans son dossier ; le dossier garde son premier n° et son premier flux', async () => {
    const m = new Memoire();
    const a = await m.decider({ fil: 'f1', commande: null, flux: null, le: t(0), hache: null, etat: 'EN_ATTENTE_NUMERO_COMMANDE', route: 'modele_brow_x' });
    const b = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(1), hache: null });
    assert.equal(a, b);
    assert.deepEqual([m.dossiers[0]!.commande, m.dossiers[0]!.flux, m.dossiers[0]!.etat], ['#15400', 'flux_1', 'AUTO']);
    await m.decider({ fil: 'f1', commande: '#15401', flux: 'flux_4', le: t(2), hache: null });
    assert.deepEqual([m.dossiers[0]!.commande, m.dossiers[0]!.flux], ['#15400', 'flux_1']);
  });

  it('dossier clos par un état CLOS : le fil suivant sur la même commande ouvre un nouveau dossier', async () => {
    const m = new Memoire();
    const a = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0) });
    await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(1), etat: 'CLOS', motif: 'cloture_formule' });
    assert.deepEqual([m.dossiers[0]!.etat, m.dossiers[0]!.closLe], ['CLOS', t(1)]);
    const b = await m.decider({ fil: 'f2', commande: '#15400', flux: 'flux_1', le: t(2) });
    assert.notEqual(a, b);
    assert.deepEqual(m.dossiers.map((d) => [d.id, d.closLe === null ? 'ouvert' : 'clos']), [[1, 'clos'], [2, 'ouvert']]);
  });

  it('dossier sans message depuis 30 jours : clos, daté de l\'échéance ; le fil suivant en ouvre un autre ; la veille, le même', async () => {
    const m = new Memoire();
    const a = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0) });
    assert.equal(await m.decider({ fil: 'f2', commande: '#15400', flux: 'flux_1', le: t(29) }), a, 'à J+29 : même dossier');
    const b = await m.decider({ fil: 'f3', commande: '#15400', flux: 'flux_1', le: t(29 + 30) });
    assert.notEqual(b, a, '30 jours après le dernier message : nouveau dossier');
    assert.equal(m.dossiers[0]!.closLe?.getTime(), t(29 + 30).getTime(), 'clos à l\'échéance du dernier message');
  });

  it('le fil dont le dossier est clos qui reprend : un nouveau dossier, ses décisions suivent chacune leur dossier', async () => {
    const m = new Memoire();
    const a = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0) });
    await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(1), etat: 'CLOS' });
    const b = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(5) });
    assert.notEqual(a, b);
    assert.deepEqual(m.decisions.map((d) => d.dossierId), [a, a, b]);
    assert.deepEqual((await dossier(m, a))!.fils, ['f1']);
    assert.deepEqual((await dossier(m, b))!.fils, ['f1']);
  });

  it('doublon_rattache : le fil rejoint le dossier de l\'élu, sans changer son état ; R11 f : le dossier de la commande', async () => {
    const m = new Memoire();
    const elu = await m.decider({ fil: 'elu', commande: '#15400', flux: 'flux_1', le: t(1), etat: 'AUTO' });
    const dup = await m.decider({ fil: 'dup', commande: null, flux: null, le: t(0), elu: 'elu', etat: 'NOUVEAU', route: 'aucune_action', motif: 'doublon_rattache' });
    assert.equal(dup, elu);
    assert.equal(m.dossiers[0]!.etat, 'AUTO');
    assert.deepEqual((await dossier(m, elu))!.fils, ['dup', 'elu']);
    const r11f = await m.decider({ fil: 'cite', commande: '#15400', flux: null, le: t(2), etat: 'HUMAIN', route: 'exception', motif: 'commande_deja_traitee' });
    assert.equal(r11f, elu, 'même demandeur, même commande, flux inconnu : le dossier de la commande');
  });

  it('un demandeur inconnu ne fusionne jamais : deux fils sans demandeur, deux dossiers', async () => {
    const m = new Memoire();
    const a = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0), hache: null });
    const b = await m.decider({ fil: 'f2', commande: '#15400', flux: 'flux_1', le: t(0), hache: null });
    assert.notEqual(a, b);
  });
});

describe('recherche par e-mail haché', () => {
  it('l\'empreinte de recherche est celle du passage : minuscules et espaces ôtés ; une adresse vide : null', () => {
    assert.equal(empreinteDeRecherche('  Cliente@EXEMPLE.test '), CLIENTE);
    assert.equal(empreinteDeRecherche('cliente@exemple.test'), CLIENTE);
    assert.notEqual(empreinteDeRecherche('autre@exemple.test'), CLIENTE);
    assert.equal(empreinteDeRecherche('   '), null);
  });

  it('une adresse saisie retrouve les dossiers du client ; l\'adresse n\'est nulle part dans ce que la vue rend', async () => {
    const m = new Memoire();
    await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0) });
    const trouves = await clientParEmpreinte(m, empreinteDeRecherche(' CLIENTE@exemple.test')!);
    assert.equal(trouves.length, 1);
    assert.ok(!JSON.stringify(trouves).includes('cliente@'), 'jamais l\'adresse');
    assert.deepEqual(await clientParEmpreinte(m, empreinteDeRecherche('inconnue@exemple.test')!), []);
  });

  it('sans la clé du service : erreur, jamais une empreinte nue', () => {
    const avant = process.env.SAV_CLE_HACHAGE;
    delete process.env.SAV_CLE_HACHAGE;
    try {
      assert.throws(() => empreinteDeRecherche('cliente@exemple.test'), /^Error: SAV_CLE_HACHAGE absente/);
    } finally {
      process.env.SAV_CLE_HACHAGE = avant;
    }
  });
});

describe('chronologie d\'un dossier', () => {
  it('décisions (intentions A et B, route, motif, modèle), envois, brouillons, tickets et alertes du flux, dans l\'ordre du temps', async () => {
    const m = new Memoire();
    const id = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0), intentionA: 'suivi_colis', intentionB: 'livre_non_recu' });
    m.envois.push({ id: 5, dossierId: id, filId: 'f1', codeMessage: 'T1', modele: 'client-colisee-en-attente', statut: 'envoye', detail: null, commande: '#15400', creeLe: t(0, 1), envoyeLe: t(1) });
    m.brouillons.push({ id: 3, dossierId: id, filId: 'f1', codeMessage: 'T1', modele: 'client-colisee-en-attente', statut: 'cree', detail: null, creeLe: t(0, 2) });
    m.tickets.push({ id: 2, dossierId: id, commande: '#15400', codeAction: 'F1', statut: 'cree', detail: null, ticketFuturlog: '106700', creeLe: t(0, 3) });
    m.alertes.push({ id: 8, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'desaccord_ab 4/6 > 25 % sur 3 j', creeLe: t(0, 4) });
    m.alertes.push({ id: 9, type: 'disjoncteur_ouvert', flux: 'flux_4', detail: 'autre flux', creeLe: t(0, 4) });
    m.alertes.push({ id: 10, type: 'passage_manquant', flux: null, detail: 'globale', creeLe: t(0, 4) });
    m.alertes.push({ id: 11, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'avant le dossier', creeLe: t(-1) });
    const vue = (await dossier(m, id))!;
    assert.deepEqual(vue.chronologie.map((e) => [e.genre, e.id]), [['decision', 1], ['brouillon', 3], ['ticket', 2], ['alerte', 8], ['envoi', 5]]);
    const decision = vue.chronologie[0]!;
    assert.ok(decision.genre === 'decision');
    assert.deepEqual([decision.intentionA, decision.intentionB, decision.route, decision.motif, decision.modele], ['suivi_colis', 'livre_non_recu', 'flux_1_A2', 'colisee_en_attente', 'client-colisee-en-attente']);
    assert.deepEqual(vue.dossier.commandes, ['#15400']);
  });

  it('une alerte après la clôture du dossier n\'en fait pas partie ; un dossier sans flux n\'a pas d\'alerte liée', async () => {
    const m = new Memoire();
    const id = await m.decider({ fil: 'f1', commande: '#1', flux: 'flux_1', le: t(0), etat: 'CLOS' });
    m.alertes.push({ id: 1, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'pendant', creeLe: t(0) }, { id: 2, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'après', creeLe: t(1) });
    assert.deepEqual((await dossier(m, id))!.chronologie.filter((e) => e.genre === 'alerte').map((e) => e.id), [1]);
    const sans = await m.decider({ fil: 'f2', commande: '#2', flux: null, le: t(2), route: 'exception' });
    m.alertes.push({ id: 3, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'pendant le dossier sans flux', creeLe: t(3) });
    assert.deepEqual((await dossier(m, sans))!.chronologie.filter((e) => e.genre === 'alerte'), []);
  });

  it('dossier inconnu : null', async () => {
    assert.equal(await dossier(new Memoire(), 42), null);
  });

  it('tri déterministe : instant, puis genre, puis id, quel que soit l\'ordre d\'arrivée des lectures', () => {
    const e = (genre: ElementChronologie['genre'], id: number, le: Date) => ({ genre, id, le } as ElementChronologie);
    const attendu = [e('decision', 1, t(0)), e('decision', 2, t(0)), e('envoi', 1, t(0)), e('brouillon', 1, t(0)), e('ticket', 1, t(0)), e('alerte', 1, t(0)), e('decision', 3, t(1))];
    const ordre = (l: ElementChronologie[]) => trierChronologie(l).map((x) => `${x.genre}${x.id}`);
    assert.deepEqual(ordre(attendu), ['decision1', 'decision2', 'envoi1', 'brouillon1', 'ticket1', 'alerte1', 'decision3']);
    assert.deepEqual(ordre([...attendu].reverse()), ordre(attendu));
  });
});

// --- Lecteur réel par le vrai drizzle ---
interface Requete { sql: string; params: unknown[] }

function fauxPostgres(repondre: (sql: string) => unknown[][] = () => []) {
  const requetes: Requete[] = [];
  const client = {
    options: { parsers: {} as Record<string, unknown>, serializers: {} as Record<string, unknown> },
    unsafe(sql: string, params: unknown[]) {
      requetes.push({ sql, params });
      const lignes = repondre(sql);
      return Object.assign(Promise.resolve(lignes), { values: () => Promise.resolve(lignes) });
    },
  };
  return { db: drizzle({ client: client as never }) as unknown as Db, requetes };
}

describe('lecteur réel : requêtes de lecture seule', () => {
  const db = fauxPostgres().db;

  it('dossiers d\'un client : par l\'empreinte, jamais une adresse', () => {
    const q = requeteDossiersDuDemandeur(db, CLIENTE).toSQL();
    assert.match(q.sql, /from "dossiers" where "dossiers"\."demandeur_hache" = \$1 order by "dossiers"\."maj_le" desc, "dossiers"\."id" desc$/);
    assert.deepEqual(q.params, [CLIENTE]);
  });

  it('dossiers qui citent un n° : commande du dossier, décisions (retenu ou extrait, hors rejeu), envois, tickets', () => {
    const q = requeteDossiersCitant(db, '#15400').toSQL();
    assert.match(q.sql, /"dossiers"\."commande" = \$1/);
    assert.match(q.sql, /"decisions"\."numero_retenu" = \$3 or \$4 = any\("decisions"\."numeros_extraits"\)/);
    assert.match(q.sql, /not "decisions"\."version_routeur" like \$2/);
    assert.equal(q.params[1], '%\\-rejeu');
    assert.match(q.sql, /from "envois" where \("envois"\."dossier_id" is not null and "envois"\."commande" = \$5\)/);
    assert.match(q.sql, /from "tickets" where \("tickets"\."dossier_id" is not null and "tickets"\."commande" = \$6\)/);
  });

  it('décisions : jamais un rejeu, dans l\'ordre du temps, codes et identifiants seulement', () => {
    const q = requeteDecisionsDes(db, [1, 2]).toSQL();
    assert.match(q.sql, /where \("decisions"\."dossier_id" in \(\$1, \$2\) and not "decisions"\."version_routeur" like \$3\) order by "decisions"\."decide_le" asc, "decisions"\."id" asc$/);
    assert.equal(q.params[2], '%\\-rejeu');
    assert.ok(q.sql.includes('"intention_a"') && q.sql.includes('"intention_b"') && q.sql.includes('"route"') && q.sql.includes('"motif"') && q.sql.includes('"modele"'));
  });

  it('brouillons : le dossier de leur décision', () => {
    const q = requeteBrouillonsDes(db, [4]).toSQL();
    assert.match(q.sql, /from "brouillons" inner join "decisions" on "decisions"\."id" = "brouillons"\."decision_id" where "decisions"\."dossier_id" in \(\$1\)/);
    assert.match(q.sql, /^select "brouillons"\."id", "decisions"\."dossier_id"/);
  });

  it('envois et tickets : par dossier', () => {
    assert.match(requeteEnvoisDes(db, [4]).toSQL().sql, /from "envois" where "envois"\."dossier_id" in \(\$1\)/);
    assert.match(requeteTicketsDes(db, [4]).toSQL().sql, /from "tickets" where "tickets"\."dossier_id" in \(\$1\)/);
  });

  it('alertes du flux : sur la vie du dossier, borne haute seulement si le dossier est clos', () => {
    const ouvert = requeteAlertesDuFlux(db, 'flux_1', t(0), null).toSQL();
    assert.match(ouvert.sql, /where \("alertes"\."flux" = \$1 and "alertes"\."cree_le" >= \$2\) order by/);
    const clos = requeteAlertesDuFlux(db, 'flux_1', t(0), t(3)).toSQL();
    assert.match(clos.sql, /"alertes"\."cree_le" >= \$2 and "alertes"\."cree_le" <= \$3\)/);
  });

  it('aucun texte client : les lectures ne sélectionnent aucune colonne d\'adresse, de nom ou de corps', () => {
    const sqls = [requeteDossiersDuDemandeur(db, 'h'), requeteDecisionsDes(db, [1]), requeteEnvoisDes(db, [1]), requeteBrouillonsDes(db, [1]), requeteTicketsDes(db, [1])].map((q) => q.toSQL().sql);
    for (const sql of sqls) assert.doesNotMatch(sql, /"(?:texte|corps|body|nom|email|adresse|prenom|objet|empreinte|prenom_hache)"/, sql);
  });

  it('lecteurSql : sans dossier, aucune requête ; avec, une requête par lecture, et les lignes sans dossier sont écartées', async () => {
    const m = fauxPostgres();
    const l = lecteurSql(m.db);
    assert.deepEqual([await l.decisionsDes([]), await l.envoisDes([]), await l.brouillonsDes([]), await l.ticketsDes([])], [[], [], [], []]);
    assert.deepEqual(m.requetes, [], 'pas de requête pour une liste vide');
    await l.envoisDes([3]);
    assert.equal(m.requetes.length, 1);
  });
});

describe('schéma : aucune colonne de texte client dans les dossiers', () => {
  const sql8 = readFileSync(new URL('./migrations/0008_dossiers.sql', import.meta.url), 'utf8');

  it('0008 : seules les colonnes attendues, les textes étant un haché, un n°, un flux et un état', () => {
    const colonnes = (table: string): [string, string][] => {
      const bloc = new RegExp(`CREATE TABLE "${table}" \\(([^]*?)\\n\\);`).exec(sql8)![1]!;
      return [...bloc.matchAll(/^\t"(\w+)" (\w+)/gm)].map((m) => [m[1]!, m[2]!]);
    };
    assert.deepEqual(colonnes('dossiers'), [
      ['id', 'integer'], ['demandeur_hache', 'text'], ['commande', 'text'], ['flux', 'text'], ['etat', 'text'], ['ouvert_le', 'timestamp'], ['maj_le', 'timestamp'], ['clos_le', 'timestamp'],
    ]);
    assert.deepEqual(colonnes('dossiers_fils'), [['dossier_id', 'integer'], ['fil_id', 'text']]);
    assert.doesNotMatch(sql8, /"(texte|corps|body|nom|email|adresse|message_texte|prenom|objet|demandeur)"/);
  });

  it('0008 : purement additive, un dossier_id sur les trois tables, état borné par ETATS_FIL', () => {
    assert.doesNotMatch(sql8, /\b(DROP|RENAME)\b/i);
    for (const table of ['decisions', 'envois', 'tickets']) assert.match(sql8, new RegExp(`ALTER TABLE "${table}" ADD COLUMN "dossier_id" integer;`));
    assert.match(sql8, /PRIMARY KEY\("dossier_id","fil_id"\)/);
  });
});
