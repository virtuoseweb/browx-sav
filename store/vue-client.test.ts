import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { EtatFil } from '../core/route/types.ts';
import { hacherDemandeur } from './db.ts';
import type { Db } from './db.ts';
import { rattacher } from './dossiers.ts';
import { requeteEnvoisManuelsDes } from './envois-manuels.ts';
import type { DepotDossiers, DossierLu, Evenement } from './dossiers.ts';
import {
  LIMITE_LISTE, clientParEmpreinte, commande, pageDeListe, dossier, empreinteDeRecherche, estOuvert, filtreDossiers, lecteurSql, listeDossiers, numeroDeRecherche,
  rechercher, clientParEmpreintes, requeteDossiersDesDemandeurs, requeteResumeParEmpreintes, resumeParEmpreintes, requeteAlertesDuFlux, requeteBrouillonsDes, requeteDecisionsDes, requeteDerniersClients, requeteDossiersCitant, requeteDossiersDuDemandeur,
  requeteDossiersDuTicket, requeteEnvoisDes, requeteFluxConnus, requeteListeDossiers, requeteTicketsDes, ticketDeRecherche, trierChronologie,
} from './vue-client.ts';
import type {
  ClientActif, ElementChronologie, FiltreDossiers, LecteurClient, LigneAlerte, LigneBrouillon, LigneDecision, LigneEnvoi, LigneEnvoiManuelLue, LigneTicket,
} from './vue-client.ts';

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
  suivantDecision = 1; // réglable par un test (ids de décision distincts des ids de dossier)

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
  async dossiersDesDemandeurs(haches: string[]) { return this.dossiers.filter((d) => d.demandeurHache !== null && haches.includes(d.demandeurHache)); }
  async resumeParEmpreintes(empreintes: string[]) {
    return this.dossiers.filter((d) => d.demandeurHache !== null && empreintes.includes(d.demandeurHache)).map((d) => ({
      empreinte: d.demandeurHache!, dossierId: d.id, flux: d.flux, majLe: d.majLe, closLe: d.closLe,
      commandes: [...new Set([d.commande, ...this.decisions.filter((x) => x.dossierId === d.id).flatMap((x) => [x.numeroRetenu, ...x.numerosExtraits])].filter((c): c is string => c !== null))].sort(),
    }));
  }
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
  manuels: LigneEnvoiManuelLue[] = [];
  async envoisManuelsDes(ids: number[]) { return this.manuels.filter((m) => ids.includes(m.dossierId)); }
  async ticketsDes(ids: number[]) { return this.tickets.filter((x) => ids.includes(x.dossierId)); }
  async alertesDuFlux(flux: string, depuis: Date, jusqua: Date | null) {
    return this.alertes.filter((a) => a.flux === flux && a.creeLe >= depuis && (jusqua === null || a.creeLe <= jusqua));
  }
  async dossiersDuTicket(ticket: string) {
    const ids = new Set(this.tickets.filter((x) => x.ticketFuturlog === ticket).map((x) => x.dossierId));
    return this.dossiers.filter((d) => ids.has(d.id));
  }
  // Ordre de stockage inversé, exprès : l'ordre rendu doit venir de la vue (ouvertsDabord), pas de la lecture.
  async listeDossiers(f: FiltreDossiers, _maintenant: Date, limite: number, decalage: number) {
    return this.dossiers.filter((d) => (f.flux === null || d.flux === f.flux) && (f.etat === null || f.etat === 'ouverts' || f.etat === 'clos' || d.etat === f.etat)).reverse()
      .slice(decalage, decalage + limite);
  }
  async derniersClients(): Promise<ClientActif[]> { return []; }
  async fluxConnus() { return [...new Set(this.dossiers.flatMap((d) => (d.flux === null ? [] : [d.flux])))].sort(); }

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
    m.envois.push({ id: 1, dossierId: d1, decisionId: 1, filId: 'f1', codeMessage: 'T1', modele: 'client-colisee-en-attente', statut: 'envoye', detail: null, commande: '#15400', creeLe: t(0, 2), envoyeLe: t(0, 3) });
    m.tickets.push({ id: 1, dossierId: d3, decisionId: 1, commande: '#15400', codeAction: 'F3', statut: 'cree', detail: null, ticketFuturlog: '106700', creeLe: t(2, 1) });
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
    m.envois.push({ id: 1, dossierId: id, decisionId: 1, filId: 'f1', codeMessage: 'T1', modele: 'x', statut: 'planifie', detail: null, commande: '#3', creeLe: t(0), envoyeLe: null });
    m.tickets.push({ id: 1, dossierId: id, decisionId: 1, commande: '#4', codeAction: 'F1', statut: 'prevu', detail: null, ticketFuturlog: null, creeLe: t(0) });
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

describe('recherche de la barre du haut : adresse, n° de commande, n° de ticket', () => {
  async function scenario() {
    const m = new Memoire();
    const d1 = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0) });
    await m.decider({ fil: 'f2', commande: '#15401', flux: 'flux_1', le: t(1) });
    const d3 = await m.decider({ fil: 'f3', commande: '#15400', flux: 'flux_4', le: t(2), route: 'flux_4_C', motif: 'livre_non_recu' });
    const autre = hacherDemandeur('autre@exemple.test')!;
    const d4 = await m.decider({ fil: 'f4', commande: '#15400', flux: 'flux_1', le: t(3), hache: autre }); // même commande, autre demandeur
    m.tickets.push({ id: 1, dossierId: d3, decisionId: 1, commande: '#15400', codeAction: 'F3', statut: 'cree', detail: null, ticketFuturlog: '106700', creeLe: t(2, 1) });
    return { m, d1, d3, d4, autre };
  }

  // Toute écriture de console pendant `f` est capturée : la recherche ne journalise rien.
  async function sansJournal<T>(f: () => Promise<T>): Promise<{ r: T; ecrits: string[] }> {
    const ecrits: string[] = [];
    const noms = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
    const avant = noms.map((n) => console[n]);
    for (const n of noms) console[n] = (...a: unknown[]) => void ecrits.push(a.map(String).join(' '));
    try {
      return { r: await f(), ecrits };
    } finally {
      noms.forEach((n, i) => { console[n] = avant[i]!; });
    }
  }

  it('une adresse : le client par son empreinte et ses dossiers ; ni l\'adresse ni sa partie locale dans le résultat, rien en console', async () => {
    const { m } = await scenario();
    const saisie = '  Cliente@EXEMPLE.test ';
    const { r, ecrits } = await sansJournal(() => rechercher(m, saisie));
    assert.deepEqual(r.clients, [{ empreinte: CLIENTE, dossiers: 3 }]);
    assert.deepEqual(r.dossiers.map((d) => d.id), [3, 2, 1]);
    assert.ok(r.dossiers.every((d) => d.client === CLIENTE));
    assert.equal(r.commande, null);
    assert.equal(r.ticket, null);
    const rendu = JSON.stringify(r).toLowerCase();
    for (const morceau of ['cliente@', 'exemple.test', '@']) assert.ok(!rendu.includes(morceau), `jamais « ${morceau} » dans le résultat`);
    assert.deepEqual(ecrits, [], 'aucune journalisation');
  });

  it('une adresse inconnue : aucun client, aucun dossier ; une adresse vide : rien', async () => {
    const { m } = await scenario();
    assert.deepEqual(await rechercher(m, 'inconnue@exemple.test'), { clients: [], dossiers: [], commande: null, ticket: null });
    assert.deepEqual(await rechercher(m, '   '), { clients: [], dossiers: [], commande: null, ticket: null });
  });

  it('un n° de commande, avec ou sans « # » : les dossiers qui la citent et leurs deux demandeurs ; pas de ticket', async () => {
    const { m, autre } = await scenario();
    for (const saisie of ['#15400', '15400', ' # 15400 ']) {
      const r = await rechercher(m, saisie);
      assert.equal(r.commande, '#15400', saisie);
      assert.equal(r.ticket, null);
      assert.deepEqual(r.dossiers.map((d) => d.id), [4, 3, 1], saisie);
      assert.deepEqual(r.clients, [{ empreinte: autre, dossiers: 1 }, { empreinte: CLIENTE, dossiers: 2 }], saisie);
    }
  });

  it('un n° de ticket Futurlog : le dossier qui le porte ; le n° reste aussi proposé comme commande, sans deviner', async () => {
    const { m, d3 } = await scenario();
    const r = await rechercher(m, '106700');
    assert.equal(r.ticket, '106700');
    assert.equal(r.commande, '#106700');
    assert.deepEqual(r.dossiers.map((d) => d.id), [d3]);
    const lettres = await rechercher(m, 'AB-12');
    assert.deepEqual([lettres.commande, lettres.ticket, lettres.dossiers], [null, null, []], 'un ticket inconnu : rien');
  });

  it('un dossier trouvé par la commande et par le ticket n\'apparaît qu\'une fois', async () => {
    const { m, d1 } = await scenario();
    m.tickets.push({ id: 2, dossierId: d1, decisionId: 1, commande: '#15400', codeAction: 'F1', statut: 'cree', detail: null, ticketFuturlog: '15400', creeLe: t(0, 4) });
    const r = await rechercher(m, '15400');
    assert.equal(r.ticket, '15400');
    assert.deepEqual(r.dossiers.map((d) => d.id), [4, 3, 1]);
  });

  it('ticketDeRecherche : lettres, chiffres et tirets, « # » facultatif', () => {
    assert.equal(ticketDeRecherche(' #106700 '), '106700');
    assert.equal(ticketDeRecherche('AB-12'), 'AB-12');
    assert.equal(ticketDeRecherche('106 700'), null);
    assert.equal(ticketDeRecherche('a@b'), null);
    assert.equal(ticketDeRecherche(''), null);
  });
});

describe('liste des dossiers et derniers clients', () => {
  it('ouverts d\'abord (ni clos, ni muets depuis 30 jours), puis plus récent d\'abord, quel que soit l\'ordre de lecture', async () => {
    const m = new Memoire();
    const maintenant = t(60);
    const ancien = await m.decider({ fil: 'f1', commande: '#1', flux: 'flux_1', le: t(0) }); // muet depuis 60 jours : clos
    const clos = await m.decider({ fil: 'f2', commande: '#2', flux: 'flux_1', le: t(58), etat: 'CLOS' });
    const ouvertAncien = await m.decider({ fil: 'f3', commande: '#3', flux: 'flux_4', le: t(40) });
    const ouvertRecent = await m.decider({ fil: 'f4', commande: '#4', flux: 'flux_1', le: t(55) });
    const { dossiers: liste, suivante } = await listeDossiers(m, { flux: null, etat: null }, maintenant, 1);
    assert.deepEqual(liste.map((d) => d.id), [ouvertRecent, ouvertAncien, clos, ancien]);
    assert.deepEqual(liste.map((d) => estOuvert(d, maintenant)), [true, true, false, false]);
    assert.equal(suivante, false);
    assert.deepEqual((await listeDossiers(m, { flux: 'flux_4', etat: null }, maintenant, 1)).dossiers.map((d) => d.id), [ouvertAncien]);
    assert.equal(LIMITE_LISTE, 200);
  });

  it(`pagination : ${LIMITE_LISTE} dossiers par page, une page suivante annoncée seulement s'il en reste ; aucun dossier perdu`, async () => {
    const m = new Memoire();
    const ids: number[] = [];
    const ajouter = async (i: number) => ids.push(await m.decider({ fil: `f${i}`, hache: hacherDemandeur(`c${i}@example.test`), commande: `#${i}`, flux: 'flux_1', le: t(0, i) }));
    for (let i = 0; i < LIMITE_LISTE; i++) await ajouter(i);
    assert.equal((await listeDossiers(m, { flux: null, etat: null }, t(60), 1)).suivante, false, 'exactement une page : pas de suivante');
    await ajouter(LIMITE_LISTE);
    const p1 = await listeDossiers(m, { flux: null, etat: null }, t(60), 1);
    const p2 = await listeDossiers(m, { flux: null, etat: null }, t(60), 2);
    assert.deepEqual([p1.dossiers.length, p1.suivante, p2.dossiers.length, p2.suivante], [LIMITE_LISTE, true, 1, false]);
    assert.deepEqual([...p1.dossiers, ...p2.dossiers].map((d) => d.id).sort((a, b) => a - b), ids);
    assert.deepEqual(await listeDossiers(m, { flux: null, etat: null }, t(60), 3), { dossiers: [], suivante: false });
  });

  it('pageDeListe : entier de 1 à 10 000, sinon 1', () => {
    assert.equal(pageDeListe('2'), 2);
    assert.equal(pageDeListe(' 15 '), 15);
    for (const v of [undefined, '', '0', '-1', '1.5', 'deux', '10001', ['2', '3']]) assert.equal(pageDeListe(v), 1, String(v));
  });

  it('filtreDossiers : flux en forme de clé, état parmi ouverts, clos et les états du fil ; le reste n\'est pas un filtre', () => {
    assert.deepEqual(filtreDossiers({ flux: 'flux_1', etat: 'ouverts' }), { flux: 'flux_1', etat: 'ouverts' });
    assert.deepEqual(filtreDossiers({ flux: ' flux_4 ', etat: 'HUMAIN' }), { flux: 'flux_4', etat: 'HUMAIN' });
    assert.deepEqual(filtreDossiers({ flux: "x' or 1=1", etat: 'humain' }), { flux: null, etat: null });
    assert.deepEqual(filtreDossiers({ flux: ['flux_1', 'flux_4'], etat: '' }), { flux: null, etat: null });
    assert.deepEqual(filtreDossiers({}), { flux: null, etat: null });
  });
});

describe('chronologie d\'un dossier', () => {
  it('décisions (intentions A et B, route, motif, modèle), envois, brouillons, tickets et alertes du flux, dans l\'ordre du temps', async () => {
    const m = new Memoire();
    m.suivantDecision = 7; // id de décision distinct de l'id du dossier (1) : une lecture qui confondrait les deux échoue
    const id = await m.decider({ fil: 'f1', commande: '#15400', flux: 'flux_1', le: t(0), intentionA: 'suivi_colis', intentionB: 'livre_non_recu' });
    assert.equal(id, 1);
    m.envois.push({ id: 5, dossierId: id, decisionId: 7, filId: 'f1', codeMessage: 'T1', modele: 'client-colisee-en-attente', statut: 'envoye', detail: null, commande: '#15400', creeLe: t(0, 1), envoyeLe: t(1) });
    m.brouillons.push({ id: 3, dossierId: id, decisionId: 7, filId: 'f1', codeMessage: 'T1', modele: 'client-colisee-en-attente', statut: 'cree', detail: null, creeLe: t(0, 2) });
    m.tickets.push({ id: 2, dossierId: id, decisionId: 7, commande: '#15400', codeAction: 'F1', statut: 'cree', detail: null, ticketFuturlog: '106700', creeLe: t(0, 3) });
    m.alertes.push({ id: 8, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'desaccord_ab 4/6 > 25 % sur 3 j', creeLe: t(0, 4) });
    m.alertes.push({ id: 9, type: 'disjoncteur_ouvert', flux: 'flux_4', detail: 'autre flux', creeLe: t(0, 4) });
    m.alertes.push({ id: 10, type: 'passage_manquant', flux: null, detail: 'globale', creeLe: t(0, 4) });
    m.alertes.push({ id: 11, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'avant le dossier', creeLe: t(-1) });
    m.manuels.push({ id: 7, dossierId: id, filId: 'f1', messageGmail: 'm1', auteur: 'equipe@example.test', statut: 'annule', detail: null, annulePar: 'equipe@example.test', creeLe: t(1, 1), envoyeLe: null });
    const vue = (await dossier(m, id))!;
    assert.deepEqual(vue.chronologie.map((e) => [e.genre, e.id]), [['decision', 7], ['brouillon', 3], ['ticket', 2], ['alerte', 8], ['envoi', 5], ['envoi_manuel', 7]]);
    // Lot L8b : chaque effet porte sa décision (tour de la conversation), l'envoi manuel le message de la cliente auquel il répond.
    assert.deepEqual(vue.chronologie.flatMap((e) => ('decisionId' in e ? [[e.genre, e.decisionId]] : [])), [['brouillon', 7], ['ticket', 7], ['envoi', 7]]);
    const manuel = vue.chronologie.at(-1)!;
    assert.ok(manuel.genre === 'envoi_manuel' && manuel.messageGmail === 'm1');
    assert.equal((vue.chronologie[0] as { messageGmail?: string }).messageGmail, 'm7');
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

  it('effets et envois manuels : la décision de chaque effet et le message auquel répond l\'envoi manuel (lot L8b), lectures seules', () => {
    assert.match(requeteEnvoisDes(db, [4]).toSQL().sql, /^select "id", "dossier_id", "decision_id", /);
    assert.match(requeteTicketsDes(db, [4]).toSQL().sql, /^select "id", "dossier_id", "decision_id", /);
    assert.match(requeteBrouillonsDes(db, [4]).toSQL().sql, /^select "brouillons"\."id", "decisions"\."dossier_id", "brouillons"\."decision_id", /);
    const manuels = requeteEnvoisManuelsDes(db, [4]).toSQL().sql;
    assert.match(manuels, /^select "id", "dossier_id", "fil_id", "message_gmail", "auteur", /);
    assert.doesNotMatch(manuels, /empreinte|"message_id"|demandeur_hache|brouillon_id|texte/);
  });

  it('alertes du flux : sur la vie du dossier, borne haute seulement si le dossier est clos', () => {
    const ouvert = requeteAlertesDuFlux(db, 'flux_1', t(0), null).toSQL();
    assert.match(ouvert.sql, /where \("alertes"\."flux" = \$1 and "alertes"\."cree_le" >= \$2\) order by/);
    const clos = requeteAlertesDuFlux(db, 'flux_1', t(0), t(3)).toSQL();
    assert.match(clos.sql, /"alertes"\."cree_le" >= \$2 and "alertes"\."cree_le" <= \$3\)/);
  });

  it('dossiers d\'un ticket : par le n° Futurlog des tickets rattachés', () => {
    const q = requeteDossiersDuTicket(db, '106700').toSQL();
    assert.match(q.sql, /where "dossiers"\."id" in \(select "dossier_id" from "tickets" where \("tickets"\."dossier_id" is not null and "tickets"\."ticket_futurlog" = \$1\)\)/);
    assert.deepEqual(q.params, ['106700']);
  });

  it('liste des dossiers : ouverts d\'abord par la règle d\'estClos (closEnSql : clos_le nul et message de moins de 30 jours, ou réclamation Futurlog ouverte, G13-LECTURES), filtres, limite', () => {
    const maintenant = t(60);
    const borne = new Date(maintenant.getTime() - 30 * JOUR);
    const sans = requeteListeDossiers(db, { flux: null, etat: null }, maintenant, 201, 400).toSQL();
    assert.match(sans.sql, /from "dossiers" order by not \("dossiers"\."clos_le" is not null or \("dossiers"\."maj_le" <= \$1::timestamptz and not \(exists \(select 1 from "conversations" "cro" where "cro"\."dossier_id" = "dossiers"\."id" .+?\)\)\)\) desc, "dossiers"\."maj_le" desc, "dossiers"\."id" desc limit \$2 offset \$3$/);
    assert.deepEqual(sans.params, [borne.toISOString(), 201, 400]);
    const ouverts = requeteListeDossiers(db, { flux: 'flux_1', etat: 'ouverts' }, maintenant, 200, 0).toSQL();
    assert.match(ouverts.sql, /where \("dossiers"\."flux" = \$1 and not \("dossiers"\."clos_le" is not null or \("dossiers"\."maj_le" <= \$2::timestamptz and not \(exists \(select 1 from "conversations" "cro" where "cro"\."dossier_id" = "dossiers"\."id" .+?\)\)\)\)\) order by/);
    assert.deepEqual(ouverts.params.slice(0, 2), ['flux_1', borne.toISOString()]);
    const clos = requeteListeDossiers(db, { flux: null, etat: 'clos' }, maintenant, 200, 0).toSQL();
    assert.match(clos.sql, /where \("dossiers"\."clos_le" is not null or \("dossiers"\."maj_le" <= \$1::timestamptz and not \(exists .+?\)\)\)\) order by/);
    const etat = requeteListeDossiers(db, { flux: null, etat: 'HUMAIN' }, maintenant, 200, 0).toSQL();
    assert.match(etat.sql, /where "dossiers"\."etat" = \$1 order by/);
    assert.equal(etat.params[0], 'HUMAIN');
  });

  it('derniers clients : par empreinte non nulle, dossiers et ouverts comptés, dernier message d\'abord', () => {
    const maintenant = t(60);
    const q = requeteDerniersClients(db, maintenant, 20).toSQL();
    assert.match(q.sql, /^select "demandeur_hache", count\(\*\), count\(\*\) filter \(where not \("dossiers"\."clos_le" is not null or \("dossiers"\."maj_le" <= \$1::timestamptz and not \(exists \(select 1 from "conversations" "cro" where "cro"\."dossier_id" = "dossiers"\."id" .+?\)\)\)\)\), max\("maj_le"\) from "dossiers" where "dossiers"\."demandeur_hache" is not null group by "dossiers"\."demandeur_hache" order by max\("dossiers"\."maj_le"\) desc limit \$2$/);
    assert.deepEqual(q.params, [new Date(maintenant.getTime() - 30 * JOUR).toISOString(), 20]);
    assert.match(requeteFluxConnus(db).toSQL().sql, /^select "flux" from "dossiers" where "dossiers"\."flux" is not null group by "dossiers"\."flux" order by "dossiers"\."flux" asc$/);
  });

  it('aucun texte client : les lectures ne sélectionnent aucune colonne d\'adresse, de nom ou de corps', () => {
    const sqls = [
      requeteDossiersDuDemandeur(db, 'h'), requeteEnvoisManuelsDes(db, [1]), requeteDecisionsDes(db, [1]), requeteEnvoisDes(db, [1]), requeteBrouillonsDes(db, [1]), requeteTicketsDes(db, [1]),
      requeteDossiersDuTicket(db, '1'), requeteListeDossiers(db, { flux: null, etat: null }, t(0), 1, 0), requeteDerniersClients(db, t(0), 1), requeteFluxConnus(db),
    ].map((q) => q.toSQL().sql);
    for (const sql of sqls) assert.doesNotMatch(sql, /"(?:texte|corps|body|nom|email|adresse|prenom|objet|empreinte|prenom_hache)"/, sql);
  });

  it('lecteurSql : sans dossier, aucune requête ; avec, une requête par lecture, et les lignes sans dossier sont écartées', async () => {
    const m = fauxPostgres();
    const l = lecteurSql(m.db);
    assert.deepEqual([await l.decisionsDes([]), await l.envoisDes([]), await l.brouillonsDes([]), await l.envoisManuelsDes([]), await l.ticketsDes([])], [[], [], [], [], []]);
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

describe('CRM : un client, plusieurs adresses (lot L7b)', () => {
  const AUTRE = hacherDemandeur('cliente.pro@exemple.test')!;
  const TIERS = hacherDemandeur('tiers@exemple.test')!;

  async function base() {
    const m = new Memoire();
    const a = await m.decider({ fil: 'fa1', hache: CLIENTE, commande: '#15400', flux: 'flux_1', le: t(0) });
    const b = await m.decider({ fil: 'fb1', hache: AUTRE, commande: '#15401', flux: 'flux_2', le: t(5), extraits: ['#15401', '#15300'] });
    const c = await m.decider({ fil: 'fc1', hache: TIERS, commande: '#99999', flux: 'flux_1', le: t(6) });
    return { m, a, b, c };
  }

  it('deux adresses d\'un même client Shopify réunissent leurs dossiers ; un tiers reste à part', async () => {
    const { m, a, b, c } = await base();
    const r = await clientParEmpreintes(m, [CLIENTE, AUTRE]);
    assert.deepEqual(r.map((d) => d.id).sort(), [a, b].sort());
    assert.ok(!r.some((d) => d.id === c));
    assert.deepEqual(await clientParEmpreintes(m, []), [], 'aucune empreinte : aucun dossier');
    const seule = await clientParEmpreintes(m, [CLIENTE]);
    assert.deepEqual(seule.map((d) => d.id), [a], 'une seule adresse ne voit que ses dossiers (la jointure par les deux adresses est le gain)');
  });

  it('résumé par empreinte : comptes, ouverts, dernier dossier, flux et commandes citées triés ; une empreinte sans dossier n\'a pas de ligne', async () => {
    const { m, b } = await base();
    const maintenant = t(10);
    const r = await resumeParEmpreintes(m, [CLIENTE, AUTRE, 'f'.repeat(64), AUTRE], maintenant);
    assert.deepEqual([...r.keys()].sort(), [CLIENTE, AUTRE].sort());
    assert.deepEqual(r.get(AUTRE), { empreinte: AUTRE, dossiers: 1, ouverts: 1, dernier: t(5), dernierDossierId: b, flux: ['flux_2'], commandes: ['#15300', '#15401'] });
    // Deux dossiers d'une même adresse : le dernier dossier est celui du dernier message, quel que soit l'ordre de lecture.
    const recent = await m.decider({ fil: 'fa2', hache: CLIENTE, commande: '#15402', flux: 'flux_4', le: t(8) });
    const deux = (await resumeParEmpreintes(m, [CLIENTE], maintenant)).get(CLIENTE)!;
    assert.deepEqual([deux.dossiers, deux.dernierDossierId, deux.dernier, deux.flux, deux.commandes], [2, recent, t(8), ['flux_1', 'flux_4'], ['#15400', '#15402']]);
    const loin = await resumeParEmpreintes(m, [CLIENTE], t(100));
    assert.equal(loin.get(CLIENTE)!.ouverts, 0, 'un dossier muet depuis plus de 30 jours est clos');
    assert.equal(loin.get(CLIENTE)!.dossiers, 2);
  });

  it('une seule lecture pour toute une page, aucune pour une page vide', async () => {
    const { m } = await base();
    let lectures = 0;
    const compte = Object.create(m, { resumeParEmpreintes: { value: (e: string[]) => { lectures++; return m.resumeParEmpreintes(e); } } }) as LecteurClient;
    await resumeParEmpreintes(compte, [CLIENTE, AUTRE, TIERS], t(1));
    assert.equal(lectures, 1);
    await resumeParEmpreintes(compte, [], t(1));
    assert.equal(lectures, 1);
  });

  it('SQL : dossiers de plusieurs empreintes en une requête ; résumé = un select corrélé des commandes citées (hors rejeu), aucune colonne de texte client', () => {
    const db = fauxPostgres().db;
    const q = requeteDossiersDesDemandeurs(db, [CLIENTE, AUTRE]).toSQL();
    assert.match(q.sql, /where "dossiers"\."demandeur_hache" in \(\$1, \$2\) order by "dossiers"\."maj_le" desc, "dossiers"\."id" desc$/);
    assert.deepEqual(q.params, [CLIENTE, AUTRE]);
    const r = requeteResumeParEmpreintes(db, [CLIENTE, AUTRE]).toSQL();
    assert.equal((r.sql.match(/\bselect\b/g) ?? []).length >= 6, true);
    assert.match(r.sql, /"decisions"\."numero_retenu" from "decisions" where "decisions"\."dossier_id" = "dossiers"\."id" and not "decisions"\."version_routeur" like/);
    assert.match(r.sql, /unnest\("decisions"\."numeros_extraits"\)/);
    assert.match(r.sql, /"envois"\."commande" from "envois" where "envois"\."dossier_id" = "dossiers"\."id"/);
    assert.match(r.sql, /"tickets"\."commande" from "tickets" where "tickets"\."dossier_id" = "dossiers"\."id"/);
    assert.match(r.sql, /where "dossiers"\."demandeur_hache" in \(\$\d+, \$\d+\)/);
    assert.doesNotMatch(r.sql, /"(?:texte|corps|body|nom|email|adresse|prenom|objet|empreinte|prenom_hache)"/);
  });

  it('lecteurSql : sans empreinte, aucune requête', async () => {
    const m = fauxPostgres();
    const l = lecteurSql(m.db);
    assert.deepEqual([await l.dossiersDesDemandeurs([]), await l.resumeParEmpreintes([])], [[], []]);
    assert.deepEqual(m.requetes, []);
  });
});
