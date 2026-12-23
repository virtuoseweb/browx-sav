// Réclamations Futurlog des campagnes `message` (L9, voie B, décision de Brow.X du 2026-12-15) : jobs/actions.ts reclamationsCampagnes, par le vrai
// creerEcriture (noyau commun des réclamations, noyauTicket) sur un dépôt en mémoire qui rejoue les contraintes de store/campagnes-reclamations.ts
// (intention à faire une fois, unique (commande, F1) hors `echec`). Le passage `manuels` est ouvert en ombre : chaque test le garde en `passageMode: 'ombre'`,
// la porte réelle est `mode_cron` = envoi ET le flux 1 ouvert. La preuve sur Postgres réel est dans store/campagnes-reclamations.test.ts.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import type { DemandeTicket } from '../connectors/futurlog-support.ts';
import type { IntentionReclamation } from '../store/campagnes-reclamations.ts';
import type { IssueTicket, ReglagesEcriture } from '../store/db.ts';
import type { ExpeditionGardee, IssueReclamationCampagne, ModePassage, StatutTicket } from '../store/schema.ts';
import { creerEcriture, expeditionsDeReference, suiviDe } from './actions.ts';
import type { DepotEcriture, DepotReclamationsCampagne, ExceptionEnvoi, OutilsEcriture, SuiviRelu } from './actions.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const FIL = (n: number): string => `18c2a3b4d5e6f7b${n}`;
// État gardé au clic : un colis expédié (40), transporteur et n° de suivi fictifs.
const REFERENCE: ExpeditionGardee[] = [{ etat: 'Expédiée', codeEtat: 40, colis: [{ transporteur: 'COL_EXP', numeroSuivi: 'X0001', etat: 'Expédié', codeEtat: 40, dateExpedition: '2026-12-10' }] }];
const etatsDe = (ref: ExpeditionGardee[], commande: string): SuiviRelu => suiviDe(expeditionsDeReference(commande, ref))!;

interface Monde {
  params: Map<string, string>;
  intentions: (IntentionReclamation & { issue: IssueReclamationCampagne | null; ticketId: number | null })[];
  tickets: { id: number; commande: string; statut: StatutTicket; detail: string | null }[];
  exceptions: ExceptionEnvoi[];
  appels: string[];
  suivis: Map<string, SuiviRelu | Error>;
  commandes: Map<string, { annulee?: boolean } | null>;
  surTicket: (d: DemandeTicket) => { ticket: string; logId: number | null };
}

function monde(): Monde {
  return {
    params: new Map(), intentions: [], tickets: [], exceptions: [], appels: [], suivis: new Map(), commandes: new Map(),
    surTicket: () => ({ ticket: '106700', logId: 9 }),
  };
}

function intention(m: Monde, p: { id: number; campagne?: number; fil: number; commande: string; reference?: ExpeditionGardee[] | null }): void {
  m.intentions.push({ id: p.id, campagneId: p.campagne ?? 7, filId: FIL(p.fil), dossierId: p.fil, commande: p.commande, reference: p.reference === undefined ? REFERENCE : p.reference, demandeurHache: null, issue: null, ticketId: null });
  m.commandes.set(p.commande, {});
  m.suivis.set(p.commande, etatsDe(REFERENCE, p.commande));
}

// Porte réelle : mode_cron = envoi, envoi actif, flux 1 en envoi, disjoncteur fermé (reglagesOuverts).
function ouvrir(m: Monde): void {
  for (const [k, v] of [['mode_cron', 'envoi'], ['envoi_actif', 'oui'], ['mode_flux_1', 'envoi']] as const) m.params.set(k, v);
}

function ecriture(m: Monde) {
  const reglages = async (): Promise<ReglagesEcriture> => ({
    arret: m.params.get('interrupteur_arret') === 'arret', envoiActif: m.params.get('envoi_actif') === 'oui', modeFlux: (m.params.get('mode_flux_1') ?? 'ombre') as ModePassage,
    disjoncteurOuvert: false,
  });
  // Mêmes contraintes que store/campagnes-reclamations.ts (prouvées sur base dans store/campagnes-reclamations.test.ts) et store/db.ts requeteReserverTicket.
  const campagnes: DepotReclamationsCampagne = {
    modeCron: async () => (m.params.get('mode_cron') ?? 'ombre') as ModePassage,
    aFaire: async () => m.intentions.filter((i) => i.issue === null),
    dejaOuverte: async (commande) => m.tickets.some((t) => t.commande === commande && t.statut !== 'echec'),
    async reserver(i) {
      const l = m.intentions.find((x) => x.id === i.id)!;
      if (l.issue !== null) return 'pris';
      if (m.tickets.some((t) => t.commande === i.commande && t.statut !== 'echec')) {
        l.issue = 'deja_ouverte';
        return 'deja_ouverte';
      }
      const reprise = m.tickets.find((t) => t.commande === i.commande);
      const id = reprise?.id ?? m.tickets.length + 1;
      if (reprise) Object.assign(reprise, { statut: 'prevu', detail: null });
      else m.tickets.push({ id, commande: i.commande, statut: 'prevu', detail: null });
      Object.assign(l, { issue: 'reservee', ticketId: id });
      return id;
    },
    async issue(id, issue) {
      const l = m.intentions.find((x) => x.id === id)!;
      if (l.issue !== null) return false;
      l.issue = issue;
      return true;
    },
  };
  const depot = {
    reglages,
    async exception(e: ExceptionEnvoi) {
      m.exceptions.push(e);
    },
    async issueTicket(id: number, issue: IssueTicket) {
      const t = m.tickets.find((x) => x.id === id);
      if (t?.statut === 'prevu') Object.assign(t, { statut: issue.statut, detail: issue.detail ?? null });
    },
    async issueTicketEtException(id: number, issue: IssueTicket, e: ExceptionEnvoi) {
      m.exceptions.push(e);
      const t = m.tickets.find((x) => x.id === id);
      if (t?.statut === 'prevu') Object.assign(t, { statut: issue.statut, detail: issue.detail ?? null });
    },
  } as unknown as DepotEcriture;
  const outils = {
    async commandeShopify(c: string) {
      m.appels.push(`shopify:${c}`);
      const f = m.commandes.get(c);
      return f === null || f === undefined ? null : { prenom: null, creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'FULFILLED', ...f };
    },
    async suivi(c: string) {
      m.appels.push(`suivi:${c}`);
      const v = m.suivis.get(c);
      if (v instanceof Error) throw v;
      return v ?? null;
    },
    async creerTicket(d: DemandeTicket) {
      // Invariant C16 : la ligne `prevu` est écrite AVANT l'appel.
      assert.equal(m.tickets.find((t) => t.commande === d.commande)?.statut, 'prevu', 'la ligne ticket est prevu AVANT l\'appel');
      m.appels.push(`creerTicket:${d.commande}`);
      return m.surTicket(d);
    },
    horloge: () => new Date('2026-12-15T10:00:00Z'),
    attendre: async () => {},
  } as unknown as OutilsEcriture;
  return creerEcriture({ depot, outils, boite: 'sav@boite.test', plafond: 10, passageMode: 'ombre', journal: () => {}, campagnes });
}

const appelsFuturlog = (m: Monde): string[] => m.appels.filter((a) => a.startsWith('creerTicket'));

describe('réclamations des campagnes `message` (L9, voie B) : porte, une réclamation par commande, relecture, issue ambiguë', () => {
  it('configuration par défaut (mode_cron absent, flux 1 en ombre) : `simulee`, comptée, aucune lecture ni appel ; passage manuels en ombre et cron en ombre : idem', async () => {
    const m = monde();
    intention(m, { id: 1, fil: 1, commande: '#15401' });
    const e = ecriture(m);
    await e.reclamationsCampagnes!();
    assert.deepEqual(m.intentions.map((i) => i.issue), ['simulee']);
    assert.deepEqual(m.appels, [], 'ni Shopify, ni Futurlog, ni appel');
    assert.equal(e.comptes.campagne_reclamation_simulee, 1);
    // mode_cron = envoi, mais le flux 1 n'est pas ouvert (envoi_actif absent) : simulée aussi.
    const m2 = monde();
    intention(m2, { id: 1, fil: 1, commande: '#15401' });
    m2.params.set('mode_cron', 'envoi');
    m2.params.set('mode_flux_1', 'envoi');
    await ecriture(m2).reclamationsCampagnes!();
    assert.deepEqual([m2.intentions[0]!.issue, appelsFuturlog(m2)], ['simulee', []]);
    // Flux 1 ouvert, mode_cron en ombre : simulée (la piste du passage `manuels`, toujours ombre, n'ouvre rien non plus).
    const m3 = monde();
    intention(m3, { id: 1, fil: 1, commande: '#15401' });
    ouvrir(m3);
    m3.params.set('mode_cron', 'ombre');
    await ecriture(m3).reclamationsCampagnes!();
    assert.deepEqual([m3.intentions[0]!.issue, appelsFuturlog(m3)], ['simulee', []]);
  });

  it('ouverte (passage en ombre, mode_cron = envoi, flux 1 ouvert) : relecture puis UN appel par commande, même rejoué deux fois ou ciblé par deux campagnes', async () => {
    const m = monde();
    intention(m, { id: 1, fil: 1, commande: '#15401' });
    intention(m, { id: 2, fil: 2, commande: '#15402' });
    intention(m, { id: 3, campagne: 8, fil: 3, commande: '#15401' }); // même commande, autre campagne
    ouvrir(m);
    const e = ecriture(m);
    await e.reclamationsCampagnes!();
    await e.reclamationsCampagnes!(); // rejoué : rien de plus
    await ecriture(m).reclamationsCampagnes!(); // passage suivant : rien de plus
    assert.deepEqual(appelsFuturlog(m), ['creerTicket:#15401', 'creerTicket:#15402']);
    assert.deepEqual(m.appels.slice(0, 3), ['shopify:#15401', 'suivi:#15401', 'creerTicket:#15401'], 'relecture Shopify puis Futurlog AVANT l\'appel');
    assert.deepEqual(m.tickets.map((t) => [t.commande, t.statut]), [['#15401', 'cree'], ['#15402', 'cree']]);
    assert.deepEqual(m.intentions.map((i) => i.issue), ['reservee', 'reservee', 'deja_ouverte']);
    assert.equal(e.comptes.campagne_reclamation_ticket_cree, 2);
    assert.deepEqual(m.exceptions, []);
  });

  it('réclamation déjà ouverte pour la commande (F1 hors `echec`, quelle que soit son origine) : `deja_ouverte`, aucune lecture ni appel ; un `echec` antérieur est repris', async () => {
    const m = monde();
    intention(m, { id: 1, fil: 1, commande: '#15401' });
    intention(m, { id: 2, fil: 2, commande: '#15402' });
    m.tickets.push({ id: 1, commande: '#15401', statut: 'cree', detail: null }, { id: 2, commande: '#15402', statut: 'echec', detail: 'refus:x' });
    ouvrir(m);
    await ecriture(m).reclamationsCampagnes!();
    assert.deepEqual(m.intentions.map((i) => [i.issue, i.ticketId]), [['deja_ouverte', null], ['reservee', 2]]);
    assert.deepEqual(appelsFuturlog(m), ['creerTicket:#15402']);
    assert.ok(!m.appels.includes('shopify:#15401'));
  });

  it('état changé depuis le clic, référence absente, commande déjà traitée, suivi illisible : aucune réservation, aucun appel, issue nommée', async () => {
    const m = monde();
    intention(m, { id: 1, fil: 1, commande: '#15401' });
    intention(m, { id: 2, fil: 2, commande: '#15402', reference: null });
    intention(m, { id: 3, fil: 3, commande: '#15403' });
    intention(m, { id: 4, fil: 4, commande: '#15404' });
    m.suivis.set('#15401', etatsDe([{ ...REFERENCE[0]!, colis: [{ ...REFERENCE[0]!.colis[0]!, codeEtat: 90 }] }], '#15401')); // livré depuis le clic
    m.commandes.set('#15403', { annulee: true });
    m.suivis.set('#15404', new ErreurFuturlog(503, 'indisponible', 'reseau', null));
    intention(m, { id: 5, fil: 5, commande: '#15405' });
    m.suivis.set('#15405', { ...etatsDe(REFERENCE, '#15405')!, renvoi: true }); // renvoyée depuis le clic (RENVOI-SUIVI-1223)
    ouvrir(m);
    await ecriture(m).reclamationsCampagnes!();
    assert.deepEqual(m.intentions.map((i) => i.issue), ['etat_change', 'etat_change', 'commande_deja_traitee', 'suivi_illisible', 'etat_change']);
    assert.deepEqual(appelsFuturlog(m), []);
    assert.deepEqual(m.tickets, []);
  });

  it('issue ambiguë : ticket `ambigu`, exception urgente à la clé de la cible, jamais rejouée ; refus sûr : `echec`, exception non urgente', async () => {
    const m = monde();
    intention(m, { id: 1, fil: 1, commande: '#15401' });
    intention(m, { id: 2, campagne: 9, fil: 2, commande: '#15402' });
    m.surTicket = (d) => {
      if (d.commande === '#15401') throw new Error('coupure réseau');
      throw new ErreurFuturlog(400, 'refusé', 'demande_refusee', 12);
    };
    ouvrir(m);
    await ecriture(m).reclamationsCampagnes!();
    await ecriture(m).reclamationsCampagnes!(); // passage suivant
    assert.deepEqual(appelsFuturlog(m), ['creerTicket:#15401', 'creerTicket:#15402'], 'une tentative chacune, jamais rejouée');
    assert.deepEqual(m.tickets.map((t) => [t.commande, t.statut]), [['#15401', 'ambigu'], ['#15402', 'echec']]);
    assert.deepEqual(m.exceptions.map((x) => [x.cle, x.motif, x.urgente]), [
      [`campagne:7:${FIL(1)}`, 'ecriture_futurlog_ambigue', true],
      [`campagne:9:${FIL(2)}`, 'ticket_refuse', false],
    ]);
  });

  it('interrupteur levé : rien n\'est consommé (ni simulée, ni appel) ; porte refermée entre la relecture et la réservation : l\'intention reste à faire', async () => {
    const m = monde();
    intention(m, { id: 1, fil: 1, commande: '#15401' });
    ouvrir(m);
    m.params.set('interrupteur_arret', 'arret');
    const e = ecriture(m);
    await e.reclamationsCampagnes!();
    assert.deepEqual([m.intentions[0]!.issue, m.appels, e.comptes.campagne_reclamation_arret], [null, [], 1]);
    m.params.delete('interrupteur_arret');
    // Le mode du cron repasse en ombre pendant la relecture : aucune réservation.
    const suivi = m.suivis.get('#15401')!;
    m.suivis.set('#15401', suivi);
    const avant = m.params.get('mode_cron');
    let lus = 0;
    const e2 = ecriture(m);
    const original = m.params.get.bind(m.params);
    m.params.get = (k: string) => (k === 'mode_cron' && ++lus > 1 ? 'ombre' : original(k));
    await e2.reclamationsCampagnes!();
    m.params.get = original;
    assert.equal(avant, 'envoi');
    assert.deepEqual([m.intentions[0]!.issue, appelsFuturlog(m), e2.comptes.campagne_reclamation_porte_changee], [null, [], 1]);
  });
});
