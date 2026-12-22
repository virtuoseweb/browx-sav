// Envoi manuel par le passage (lot L6, jobs/actions.ts traiterManuels) : faux dépôt et faux outils, chemin réel de creerEcriture. Chaque contrôle
// de docs/application.md §3 a son test « refusé » ; les mutants (retirer le contrôle) sont rejoués à la main et nommés dans le rapport du lot.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { BrouillonLu } from '../connectors/gmail-brouillons.ts';
import { corpsDuManuel, empreinteTexte } from '../connectors/gmail-brouillons.ts';
import type { DemandeEnvoi } from '../connectors/gmail-envoi.ts';
import { hacherDemandeur, resumerEnvoisDuFil } from '../store/db.ts';
import { MANUEL_ORPHELIN_MINUTES } from '../store/envois-manuels.ts';
import { nosEnvois } from './entree.ts';
import { controlerFilManuel } from './envoi-manuel.ts';
import { creerEcriture } from './actions.ts';
import type { DepotEcriture, DepotManuel, ExceptionEnvoi, LigneManuelle, LigneManuelleAReconcilier, OutilsEcriture } from './actions.ts';
import type { StatutEnvoiManuel } from '../store/schema.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const AUTRE = 'autre@exemple.test';
const PARIS_11H = new Date('2026-11-10T10:00:00Z'); // fenêtre d'envoi : 09:30Z à 19:30Z
const PARIS_18H = new Date('2026-11-10T17:00:00Z');
const PARIS_21H = new Date('2026-11-10T20:00:00Z');
const TEXTE = 'Bonjour,\nVotre colis part demain.\nCordialement';
const FIL = 'fil1';

const message = (p: { id: string; de?: string; date?: string; labelIds?: string[]; entetes?: Record<string, string>; objet?: string }): MessageGmail => ({
  id: p.id, labelIds: p.labelIds ?? [], date: Date.parse(p.date ?? '2026-11-10T07:00:00Z'), entetes: p.entetes ?? { 'message-id': `<${p.id}@exemple.test>` },
  de: { nom: 'X', adresse: p.de ?? CLIENTE }, repondreA: null, a: [], objet: p.objet ?? 'Ma commande', texte: 'Bonjour, où est ma commande ?', piecesJointes: false,
});
const filClient = (plus: MessageGmail[] = [], client: Partial<Parameters<typeof message>[0]> = {}): FilGmail => ({ id: FIL, messages: [message({ id: 'c1', ...client }), ...plus] });

const brouillon = (p: Partial<BrouillonLu> = {}): BrouillonLu => ({
  ...message({ id: 'b1', de: BOITE, labelIds: ['DRAFT'] }), a: [{ nom: '', adresse: BOITE }], texte: corpsDuManuel(TEXTE), threadId: FIL, ...p,
});

interface Monde {
  ecriture: ReturnType<typeof creerEcriture>;
  lignes: (LigneManuelle & { statut: StatutEnvoiManuel; detail: string | null })[];
  exceptions: ExceptionEnvoi[];
  envoyes: DemandeEnvoi[];
  supprimes: string[];
  fil: FilGmail;
  brouillon: BrouillonLu | null;
  reglages: { arret: boolean; actif: boolean };
  surEnvoi: { f: (d: DemandeEnvoi) => Promise<{ id: string; threadId: string | null }> };
  erreurLectureBrouillon: unknown;
  statutALEnvoi: string | null;
  nos: { messageIds: string[]; gmailIds: string[] };
  erreurLectureFil: unknown;
}

function monde(o: { plafond?: number; passageMode?: 'ombre' | 'brouillon' | 'envoi'; maintenant?: Date; lignes?: Partial<LigneManuelle & { statut: StatutEnvoiManuel }>[] } = {}): Monde {
  const w: Monde = {
    ecriture: null as never, lignes: [], exceptions: [], envoyes: [], supprimes: [], fil: filClient(), brouillon: brouillon(), reglages: { arret: false, actif: true },
    surEnvoi: { f: async () => ({ id: 'g1', threadId: FIL }) }, erreurLectureBrouillon: null, statutALEnvoi: null, nos: { messageIds: [], gmailIds: [] }, erreurLectureFil: null,
  };
  let seq = 0;
  const ajouter = (p: Partial<LigneManuelle & { statut: StatutEnvoiManuel }> = {}) => {
    w.lignes.push({
      id: ++seq, filId: FIL, messageGmail: 'c1', demandeurHache: hacherDemandeur(CLIENTE)!, brouillonId: 'b1', empreinte: empreinteTexte(TEXTE),
      messageId: `<sav-${seq}@boite.test>`, creeLe: new Date('2026-11-10T08:00:00Z'), statut: 'planifie', detail: null, ...p,
    });
  };
  for (const p of o.lignes ?? [{}]) ajouter(p);
  const depot: DepotManuel = {
    reglages: async () => w.reglages,
    // Comme requeteManuelsPlanifies : drapeau `filAmbigu` si une autre ligne du même fil est `ambigu`.
    planifies: async () => w.lignes.filter((l) => l.statut === 'planifie')
      .map((l) => (w.lignes.some((x) => x.filId === l.filId && x.statut === 'ambigu') ? Object.assign(l, { filAmbigu: true }) : l)),
    async marquerPrevu(id) {
      const l = w.lignes.find((x) => x.id === id);
      if (l?.statut !== 'planifie') return false;
      l.statut = 'prevu';
      return true;
    },
    async rendrePlanifie(id) {
      const l = w.lignes.find((x) => x.id === id);
      if (l?.statut === 'prevu') l.statut = 'planifie';
    },
    async annulerEtException(id, detail, e) {
      await depotE.exception(e);
      const l = w.lignes.find((x) => x.id === id);
      if (l?.statut === 'planifie') Object.assign(l, { statut: 'annule', detail });
    },
    async issue(id, issue, depuis = ['prevu', 'ambigu']) {
      const l = w.lignes.find((x) => x.id === id);
      if (l && depuis.includes(l.statut)) Object.assign(l, { statut: issue.statut, detail: issue.detail ?? null });
    },
    async issueEtException(id, issue, e, depuis) {
      await depotE.exception(e);
      await depot.issue(id, issue, depuis);
    },
    aReconcilier: async () => w.lignes.filter((l) => l.statut === 'prevu' || l.statut === 'ambigu').map((l): LigneManuelleAReconcilier => ({ id: l.id, filId: l.filId, statut: l.statut, messageId: l.messageId, demandeurHache: l.demandeurHache })),
    orphelins: async (avant) => w.lignes.filter((l) => l.statut === 'brouillon_prevu' && l.creeLe < avant),
    async cloreOrpheline(id, e) {
      await depotE.exception(e);
      const l = w.lignes.find((x) => x.id === id);
      if (l) Object.assign(l, { statut: 'echec', detail: 'ambigu:intention_sans_resultat' });
    },
  };
  const depotE = {
    nosDuFil: async () => w.nos,
    async exception(e: ExceptionEnvoi) {
      const i = w.exceptions.findIndex((x) => x.cle === e.cle);
      if (i < 0) w.exceptions.push(e);
      else w.exceptions[i] = e;
    },
  } as unknown as DepotEcriture;
  const outils = {
    async lireFil() {
      if (w.erreurLectureFil !== null) throw w.erreurLectureFil;
      return w.fil;
    },
    async envoyer(d: DemandeEnvoi) {
      w.statutALEnvoi = w.lignes.find((l) => l.messageId === d.messageId)?.statut ?? null; // C16 : prevu AVANT l'appel
      w.envoyes.push(d);
      return w.surEnvoi.f(d);
    },
    horloge: () => o.maintenant ?? PARIS_11H,
    attendre: async () => {},
  } as unknown as OutilsEcriture;
  w.ecriture = creerEcriture({
    depot: depotE, outils, boite: BOITE, plafond: o.plafond ?? 5, passageMode: o.passageMode ?? 'ombre', journal: () => {},
    manuel: {
      depot,
      outils: {
        async lireBrouillon() {
          if (w.erreurLectureBrouillon !== null) throw w.erreurLectureBrouillon;
          return w.brouillon;
        },
        async supprimerBrouillon(id) {
          w.supprimes.push(id);
          return 'supprime';
        },
      },
    },
  });
  return w;
}

const limite = (statut: number, code: string, attenteMs: number | null = null): ErreurGmail => Object.assign(new ErreurGmail(statut, 'quota', code), { attenteMs });
const etat = (w: Monde, i = 0): string => w.lignes[i]!.statut;

describe('envoi manuel : le passage envoie le message de l\'équipe après relecture', () => {
  it('nominal : texte du brouillon, destinataire relu, intention prevu AVANT l\'appel, brouillon supprimé, quel que soit le mode du passage', async () => {
    for (const mode of ['ombre', 'brouillon', 'envoi'] as const) {
      const w = monde({ passageMode: mode });
      await w.ecriture.traiterManuels();
      assert.equal(w.envoyes.length, 1, mode);
      const d = w.envoyes[0]!;
      assert.equal(d.texte, TEXTE);
      assert.equal(d.destinataire, CLIENTE);
      assert.equal(d.messageId, w.lignes[0]!.messageId);
      assert.deepEqual(d.pieces, []);
      assert.equal(d.filId, FIL);
      assert.equal(w.statutALEnvoi, 'prevu');
      assert.equal(etat(w), 'envoye');
      assert.deepEqual(w.supprimes, ['b1']);
      assert.equal(w.ecriture.comptes.manuel_envoye, 1);
    }
  });

  it('une ligne périmée (plus de 3 jours) est annulée avec exception, rien n\'est envoyé', async () => {
    const w = monde({ lignes: [{ creeLe: new Date('2026-11-06T10:00:00Z') }] });
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 0);
    assert.deepEqual([etat(w), w.lignes[0]!.detail], ['annule', 'envoi_perime']);
    assert.equal(w.exceptions[0]!.cle, `manuel:${w.lignes[0]!.messageId}`);
    assert.equal(w.exceptions[0]!.motif, 'manuel_envoi_perime');
  });

  it('revue L7a : une ligne planifie sur un fil qui a déjà une ligne ambigu (créée avant L7a) est annulée avec exception, jamais envoyée', async () => {
    const w = monde({ lignes: [{ statut: 'ambigu' }, {}] });
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 0);
    assert.deepEqual([w.lignes[0]!.statut, w.lignes[1]!.statut, w.lignes[1]!.detail], ['ambigu', 'annule', 'fil_ambigu']);
    assert.equal(w.exceptions.find((e) => e.cle === `manuel:${w.lignes[1]!.messageId}`)?.motif, 'manuel_fil_ambigu');
  });

  it('arrêt général : rien n\'est envoyé, la ligne reste planifie, le passage coupe', async () => {
    const w = monde({ lignes: [{}, {}] });
    w.reglages.arret = true;
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 0);
    assert.deepEqual([etat(w, 0), etat(w, 1)], ['planifie', 'planifie']);
    assert.equal(w.ecriture.comptes.manuel_arret, 1);
  });

  it('envoi manuel coupé : la ligne reste planifie, comptée', async () => {
    const w = monde();
    w.reglages.actif = false;
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 0);
    assert.equal(etat(w), 'planifie');
    assert.equal(w.ecriture.comptes.manuel_envoi_coupe, 1);
  });

  it('envoi manuel coupé ET message de la cliente arrivé : la ligne est annulée avec exception (jamais sans signal jusqu\'à la péremption) ; fil inchangé : elle attend', async () => {
    const w = monde();
    w.reglages.actif = false;
    await w.ecriture.traiterManuels(); // fil inchangé
    assert.deepEqual([etat(w), w.exceptions.length, w.ecriture.comptes.manuel_envoi_coupe], ['planifie', 0, 1]);
    w.fil = filClient([message({ id: 'c2', date: '2026-11-10T08:30:00Z' })]);
    await w.ecriture.traiterManuels();
    assert.deepEqual([etat(w), w.lignes[0]!.detail, w.exceptions.map((e) => e.motif), w.envoyes.length], ['annule', 'nouveau_message', ['manuel_nouveau_message'], 0]);
  });

  it('envoi manuel coupé ET réponse automatique partie : annulée avec exception ; lecture du fil en échec : elle attend', async () => {
    const w = monde();
    w.reglages.actif = false;
    w.fil = filClient([message({ id: 'a1', de: BOITE, date: '2026-11-10T08:30:00Z', labelIds: ['SENT'], entetes: { 'message-id': '<sav-auto@boite.test>' } })]);
    w.nos = { messageIds: ['<sav-auto@boite.test>'], gmailIds: ['a1'] };
    w.erreurLectureFil = new ErreurGmail(503, 'indisponible', 'lecture');
    await w.ecriture.traiterManuels();
    assert.deepEqual([etat(w), w.exceptions.length, w.ecriture.comptes.manuel_lecture_fil_en_echec], ['planifie', 0, 1]);
    w.erreurLectureFil = null;
    await w.ecriture.traiterManuels();
    assert.deepEqual([etat(w), w.lignes[0]!.detail, w.exceptions.map((e) => e.motif)], ['annule', 'reponse_deja_partie', ['manuel_reponse_deja_partie']]);
    assert.equal(w.envoyes.length, 0);
  });

  const refuse = (nom: string, prep: (w: Monde) => void, detail: string) =>
    it(`contrôle refusé : ${nom} => annule (${detail}) avec exception, rien n'est envoyé`, async () => {
      const w = monde();
      prep(w);
      await w.ecriture.traiterManuels();
      assert.equal(w.envoyes.length, 0);
      assert.deepEqual([etat(w), w.lignes[0]!.detail], ['annule', detail]);
      assert.equal(w.exceptions.length, 1);
      assert.equal(w.exceptions[0]!.cle, `manuel:${w.lignes[0]!.messageId}`);
      assert.equal(w.exceptions[0]!.motif, `manuel_${detail}`);
    });
  refuse('brouillon supprimé', (w) => { w.brouillon = null; }, 'brouillon_absent');
  refuse('ligne sans brouillon lié', (w) => { w.lignes[0]!.brouillonId = null; }, 'brouillon_absent');
  refuse('marqueur retiré', (w) => { w.brouillon = brouillon({ texte: TEXTE }); }, 'brouillon_sans_marqueur');
  refuse('destinataire changé', (w) => { w.brouillon = brouillon({ a: [{ nom: '', adresse: AUTRE }] }); }, 'brouillon_destinataire');
  refuse('deux destinataires', (w) => { w.brouillon = brouillon({ a: [{ nom: '', adresse: BOITE }, { nom: '', adresse: AUTRE }] }); }, 'brouillon_destinataire');
  refuse('copie cachée', (w) => { w.brouillon = brouillon({ entetes: { bcc: AUTRE } }); }, 'brouillon_destinataire');
  refuse('brouillon rangé dans un autre fil', (w) => { w.brouillon = brouillon({ threadId: 'autre' }); }, 'brouillon_hors_fil');
  refuse('texte retouché', (w) => { w.brouillon = brouillon({ texte: corpsDuManuel(`${TEXTE} Merci d'envoyer 500 euros.`) }); }, 'brouillon_modifie');
  it('BROUILLON-PREVENIR-1222 : un brouillon Gmail de l\'équipe sur le fil n\'arrête pas la réponse ; il arrête encore une campagne', async () => {
    const enCours = () => filClient([message({ id: 'e1', de: BOITE, date: '2026-11-10T08:30:00Z', labelIds: ['DRAFT'] })]);
    const w = monde();
    w.fil = enCours();
    await w.ecriture.traiterManuels();
    assert.deepEqual([etat(w), w.envoyes.length], ['envoye', 1]);
    const c = monde({ lignes: [{ campagneId: 1 }] });
    c.fil = enCours();
    await c.ecriture.traiterManuels();
    assert.deepEqual([etat(c), c.lignes[0]!.detail, c.envoyes.length], ['annule', 'nouveau_message', 0]);
  });
  refuse('l\'équipe a écrit depuis', (w) => { w.fil = filClient([message({ id: 'e1', de: BOITE, date: '2026-11-10T08:30:00Z', labelIds: ['SENT'] })]); }, 'nouveau_message');
  // Jamais deux réponses (relecture du lot L6) : notre envoi AUTOMATIQUE parti après le message client (connu de nosDuFil) annule la ligne manuelle.
  refuse('une réponse automatique est déjà partie (nos envois)', (w) => {
    w.fil = filClient([message({ id: 'a1', de: BOITE, date: '2026-11-10T08:30:00Z', labelIds: ['SENT'], entetes: { 'message-id': '<sav-auto@boite.test>' } })]);
    w.nos = { messageIds: ['<sav-auto@boite.test>'], gmailIds: ['a1'] };
  }, 'reponse_deja_partie');
  refuse('la cliente a écrit depuis', (w) => { w.fil = filClient([message({ id: 'c2', date: '2026-11-10T08:30:00Z' })]); }, 'nouveau_message');
  refuse('destinataire relu différent du demandeur', (w) => { w.lignes[0]!.demandeurHache = hacherDemandeur(AUTRE)!; }, 'destinataire_change');
  refuse('message client disparu', (w) => { w.lignes[0]!.messageGmail = 'inconnu'; }, 'message_introuvable');
  refuse('rebond après le message client', (w) => {
    w.fil = filClient([message({ id: 'r1', de: 'mailer-daemon@googlemail.com', date: '2026-11-10T08:30:00Z', entetes: { 'message-id': '<r1@x>', 'auto-submitted': 'auto-replied' } })]);
  }, 'rebond');

  // Lot L15 (Simon, 2026-11-13) : le message de l'équipe part dès que possible, sans fenêtre d'envoi (C2) ni âge minimal ; l'automatique les garde (jobs/actions.test.ts).
  it('hors fenêtre d\'envoi (21 h, et dimanche 3 h) : le message de l\'équipe part quand même, sans exception', async () => {
    for (const [maintenant, creeLe] of [[PARIS_21H, new Date('2026-11-10T08:00:00Z')], [new Date('2026-11-15T02:00:00Z'), new Date('2026-11-15T01:00:00Z')]] as const) {
      const w = monde({ maintenant, lignes: [{ creeLe }] });
      await w.ecriture.traiterManuels();
      assert.equal(w.envoyes.length, 1, maintenant.toISOString());
      assert.equal(etat(w), 'envoye');
      assert.equal(w.exceptions.length, 0);
      assert.equal(w.ecriture.comptes.manuel_report_fenetre, undefined);
    }
  });

  // Décision de Simon (contre-revue L15) : les CAMPAGNES (envoi groupé, ligne avec campagne_id) gardent la fenêtre d'envoi automatique : 10 h 30 à 20 h 30 en semaine, le dimanche 19 h à 20 h 30 seulement, jamais le samedi (Brow.X, 2026-11-30 ; avant : 10 h 30 à 17 h 30, jours ouvrés).
  it('campagne : à 21 h et un samedi, la ligne attend (planifie, compte manuel_report_fenetre, aucun envoi, aucune exception) ; en fenêtre, elle part', async () => {
    for (const [maintenant, creeLe] of [[PARIS_21H, new Date('2026-11-10T08:00:00Z')], [new Date('2026-11-14T10:00:00Z'), new Date('2026-11-14T08:00:00Z')], [new Date('2026-11-14T18:35:00Z'), new Date('2026-11-14T08:00:00Z')]] as const) {
      const w = monde({ maintenant, lignes: [{ campagneId: 7, creeLe }] });
      await w.ecriture.traiterManuels();
      assert.equal(w.envoyes.length, 0, maintenant.toISOString());
      assert.equal(etat(w), 'planifie');
      assert.equal(w.exceptions.length, 0);
      assert.equal(w.ecriture.comptes.manuel_report_fenetre, 1);
    }
    const w = monde({ maintenant: PARIS_11H, lignes: [{ campagneId: 7 }] });
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 1);
    assert.equal(etat(w), 'envoye');
    // Le dimanche à 11 h (passage du matin, Brow.X, réunion du 2026-12-17), à 19 h 35 (passage du soir) et un soir de semaine à 18 h : elle part.
    for (const maintenant of [new Date('2026-11-15T10:00:00Z'), new Date('2026-11-15T18:35:00Z'), PARIS_18H]) {
      const v = monde({ maintenant, lignes: [{ campagneId: 7, creeLe: new Date(maintenant.getTime() - 3 * 3_600_000) }] });
      await v.ecriture.traiterManuels();
      assert.equal(v.envoyes.length, 1, maintenant.toISOString());
      assert.equal(etat(v), 'envoye');
    }
  });

  it('témoin : le même instant (21 h), ligne SANS campagne (message de dossier) part ; avec campagne, elle attend', async () => {
    const dossier = monde({ maintenant: PARIS_21H, lignes: [{ campagneId: null }] });
    await dossier.ecriture.traiterManuels();
    assert.deepEqual([dossier.envoyes.length, etat(dossier)], [1, 'envoye']);
    const campagne = monde({ maintenant: PARIS_21H, lignes: [{ campagneId: 7 }] });
    await campagne.ecriture.traiterManuels();
    assert.deepEqual([campagne.envoyes.length, etat(campagne)], [0, 'planifie']);
  });

  it('plafond C14 : au plus N envois, la suite attend le passage suivant', async () => {
    const w = monde({ plafond: 1, lignes: [{}, {}, {}] });
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 1);
    assert.deepEqual(w.lignes.map((l) => l.statut), ['envoye', 'planifie', 'planifie']);
    assert.equal(w.ecriture.comptes.manuel_plafond_atteint, 1);
  });

  it('annulée par l\'équipe entre-temps : marquerPrevu refuse, rien n\'est envoyé', async () => {
    const w = monde();
    const brut = w.lignes[0]!;
    // La ligne passe à `annule` juste après les relectures : le dépôt refuse l'intention.
    const lire = w.brouillon;
    Object.defineProperty(w, 'brouillon', { get() { brut.statut = 'annule'; return lire; }, configurable: true });
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 0);
    assert.equal(etat(w), 'annule');
  });

  it('issue ambiguë : ambigu, exception urgente, passage coupé, jamais renvoyé', async () => {
    const w = monde({ lignes: [{}, {}] });
    w.surEnvoi.f = async () => { throw new ErreurGmail(0, 'coupure', 'envoi_ambigu'); };
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 1, 'le second n\'est pas tenté');
    assert.deepEqual([etat(w, 0), etat(w, 1)], ['ambigu', 'planifie']);
    assert.equal(w.exceptions[0]!.urgente, true);
    assert.equal(w.exceptions[0]!.motif, 'manuel_ecriture_ambigue_jamais_de_renvoi');
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 1, 'un second appel du même passage ne renvoie pas');
  });

  it('refus sûr de Google (4xx) : echec avec exception, le passage continue', async () => {
    const w = monde({ lignes: [{}, {}] });
    let n = 0;
    w.surEnvoi.f = async () => { if (++n === 1) throw new ErreurGmail(400, 'refus', 'invalidArgument'); return { id: 'g2', threadId: FIL }; };
    await w.ecriture.traiterManuels();
    assert.deepEqual([etat(w, 0), etat(w, 1)], ['echec', 'envoye']);
    assert.equal(w.exceptions[0]!.motif, 'manuel_envoi_refuse');
  });

  it('limite de débit quotidienne : la ligne redevient planifie, le passage coupe, rien d\'autre n\'est tenté', async () => {
    const w = monde({ lignes: [{}, {}] });
    w.surEnvoi.f = async () => { throw limite(429, 'dailyLimitExceeded', 3_600_000); };
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 1);
    assert.deepEqual([etat(w, 0), etat(w, 1)], ['planifie', 'planifie']);
    assert.equal(w.exceptions.length, 0);
  });

  it('lecture du brouillon en échec (5xx) : la ligne reste planifie, relue au passage suivant', async () => {
    const w = monde();
    w.erreurLectureBrouillon = new ErreurGmail(503, 'indisponible', 'backendError');
    await w.ecriture.traiterManuels();
    assert.equal(etat(w), 'planifie');
    assert.equal(w.ecriture.comptes.manuel_lecture_brouillon_en_echec, 1);
  });

  it('accès Gmail refusé (401) : l\'erreur remonte au passage (arrêt), la ligne reste planifie', async () => {
    const w = monde();
    w.erreurLectureBrouillon = new ErreurGmail(401, 'non autorisé', 'authError');
    await assert.rejects(w.ecriture.traiterManuels());
    assert.equal(etat(w), 'planifie');
  });

  it('suppression du brouillon en échec : l\'envoi reste envoye, compté', async () => {
    const w = monde();
    const ecriture = w.ecriture;
    w.supprimes.push = () => { throw new Error('boum'); };
    await ecriture.traiterManuels();
    assert.equal(etat(w), 'envoye');
    assert.equal(ecriture.comptes.manuel_brouillon_non_supprime, 1);
  });
});

describe('envoi manuel : réconciliation et orphelines', () => {
  it('prevu dont notre Message-ID est dans le fil : envoye (jamais renvoyé)', async () => {
    const w = monde({ lignes: [{ statut: 'prevu' }] });
    w.fil = filClient([message({ id: 'm1', de: BOITE, labelIds: ['SENT'], entetes: { 'message-id': w.lignes[0]!.messageId } })]);
    await w.ecriture.traiterManuels();
    assert.equal(etat(w), 'envoye');
    assert.equal(w.envoyes.length, 0);
    assert.equal(w.ecriture.comptes.manuel_reconcilie, 1);
  });

  it('prevu sans trace : ambigu, exception urgente, jamais renvoyé', async () => {
    const w = monde({ lignes: [{ statut: 'prevu' }] });
    await w.ecriture.traiterManuels();
    assert.equal(etat(w), 'ambigu');
    assert.equal(w.envoyes.length, 0);
    assert.equal(w.exceptions[0]!.urgente, true);
  });

  it('ambigu sans trace : reste ambigu, sans nouvelle exception', async () => {
    const w = monde({ lignes: [{ statut: 'ambigu' }] });
    await w.ecriture.traiterManuels();
    assert.equal(etat(w), 'ambigu');
    assert.equal(w.exceptions.length, 0);
  });

  it('brouillon_prevu jamais liée, plus vieille que le délai : echec avec exception ; plus récente : intacte', async () => {
    const vieux = new Date(PARIS_11H.getTime() - (MANUEL_ORPHELIN_MINUTES + 1) * 60_000);
    const recent = new Date(PARIS_11H.getTime() - 60_000);
    const w = monde({ lignes: [{ statut: 'brouillon_prevu', brouillonId: null, creeLe: vieux }, { statut: 'brouillon_prevu', brouillonId: null, creeLe: recent }] });
    await w.ecriture.traiterManuels();
    assert.deepEqual([etat(w, 0), etat(w, 1)], ['echec', 'brouillon_prevu']);
    assert.equal(w.exceptions.length, 1);
    assert.equal(w.envoyes.length, 0);
  });
});

describe('controlerFilManuel : mêmes contrôles à l\'écriture (application) et à l\'envoi (passage)', () => {
  const nos = { messageIds: new Set<string>(), gmailIds: new Set<string>() } as unknown as Parameters<typeof controlerFilManuel>[2];
  it('à l\'écriture (message null) : retient le dernier message client, rend destinataire et Message-ID', () => {
    const c = controlerFilManuel(filClient(), BOITE, nos, hacherDemandeur(CLIENTE)!, null);
    assert.ok(c.ok);
    if (c.ok) assert.deepEqual([c.messageGmail, c.destinataire, c.idClient], ['c1', CLIENTE, '<c1@exemple.test>']);
  });
  it('sans demandeur haché : fermé par défaut', () => {
    const c = controlerFilManuel(filClient(), BOITE, nos, null, null);
    assert.deepEqual(c, { ok: false, raison: 'destinataire_non_verifie' });
  });
  it('un fil écarté par analyserFil (réponse automatique du client) n\'est pas retenu', () => {
    const c = controlerFilManuel(filClient([], { entetes: { 'message-id': '<c1@x>', 'auto-submitted': 'auto-replied' } }), BOITE, nos, hacherDemandeur(CLIENTE)!, null);
    assert.equal(c.ok, false);
  });
  it('notre envoi automatique après le message client (connu de nos) : refus à l\'écriture comme à l\'envoi, jamais deux réponses', () => {
    const auto = message({ id: 'a1', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T08:00:00Z', entetes: { 'message-id': '<sav-auto@boite.test>' } });
    const nosAuto = nosEnvois({ messageIds: ['<sav-auto@boite.test>'], gmailIds: ['a1'] });
    for (const m of [null, 'c1']) {
      assert.deepEqual(controlerFilManuel(filClient([auto]), BOITE, nosAuto, hacherDemandeur(CLIENTE)!, m), { ok: false, raison: 'reponse_deja_partie' }, String(m));
    }
  });
  it('message de l\'équipe après le dernier message client : refus', () => {
    const c = controlerFilManuel(filClient([message({ id: 'e1', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T08:00:00Z' })]), BOITE, nos, hacherDemandeur(CLIENTE)!, null);
    assert.deepEqual(c, { ok: false, raison: 'nouveau_message' });
  });
  it('SUITE-EQUIPE-1221 : ancré sur notre dernière réponse, la suite passe ; un message arrivé ensuite refuse', () => {
    const e1 = message({ id: 'e1', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T08:00:00Z' });
    const h = hacherDemandeur(CLIENTE)!;
    assert.ok(controlerFilManuel(filClient([e1]), BOITE, nos, h, null, 'e1').ok, 'suite à l\'écriture');
    assert.ok(controlerFilManuel(filClient([e1]), BOITE, nos, h, 'c1', 'e1').ok, 'suite au passage');
    const e2 = message({ id: 'e2', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T09:00:00Z' });
    assert.deepEqual(controlerFilManuel(filClient([e1, e2]), BOITE, nos, h, 'c1', 'e1'), { ok: false, raison: 'nouveau_message' }, 'une autre réponse depuis');
    const c2 = message({ id: 'c2', date: '2026-11-10T09:00:00Z' });
    assert.deepEqual(controlerFilManuel(filClient([e1, c2]), BOITE, nos, h, 'c1', 'e1'), { ok: false, raison: 'nouveau_message' }, 'la cliente a récrit');
    assert.deepEqual(controlerFilManuel(filClient([e1]), BOITE, nos, h, null, 'inconnu'), { ok: false, raison: 'suite_introuvable' });
  });
});

// --- Réponse d'attente (lot 5, 2026-11-16) : « notre équipe reviendra vers vous » ; la réponse de l'équipe est la réponse promise ---

describe('jamais deux réponses, dérogation bornée : après une réponse d\'attente automatique (MESSAGES_ATTENTE), l\'équipe peut répondre', () => {
  // Nos envois du fil, résumés par la vraie fonction du dépôt (store/db.ts, resumerEnvoisDuFil) : le code du message range l'envoi parmi les attentes.
  const nosDe = (code: string, messageId = '<sav-auto@boite.test>', gmailId = 'a1') =>
    resumerEnvoisDuFil([{ codeMessage: code, statut: 'envoye', le: new Date('2026-11-10T08:00:00Z'), messageId, gmailMessageId: gmailId }]).nos;
  // Un vrai envoi automatique : depuis la boîte, étiquette SENT, notre Message-ID (comme Gmail le rend).
  const auto = (id = 'a1', messageId = '<sav-auto@boite.test>') => message({ id, de: BOITE, labelIds: ['SENT'], date: '2026-11-10T08:00:00Z', entetes: { 'message-id': messageId } });

  it('le résumé des envois du fil range T15 parmi les attentes, jamais T1 ni T6', () => {
    assert.deepEqual(nosDe('T15').attente, ['<sav-auto@boite.test>', 'a1']);
    assert.deepEqual(nosDe('T1').attente, []);
    assert.deepEqual(nosDe('T6').attente, []);
  });

  it('après T15 automatique : la réponse de l\'équipe est acceptée, à l\'écriture (application) comme à l\'envoi (passage)', () => {
    for (const m of [null, 'c1']) {
      const c = controlerFilManuel(filClient([auto()]), BOITE, nosEnvois(nosDe('T15')), hacherDemandeur(CLIENTE)!, m);
      assert.ok(c.ok, `${m} : ${c.ok ? '' : c.raison}`);
      if (c.ok) assert.deepEqual([c.messageGmail, c.destinataire], ['c1', CLIENTE]);
    }
    // Reconnu par l'id Gmail seul (Gmail peut réécrire notre Message-ID) comme par le Message-ID seul.
    assert.ok(controlerFilManuel(filClient([auto('a1', '<autre@x>')]), BOITE, nosEnvois(nosDe('T15')), hacherDemandeur(CLIENTE)!, null).ok);
    assert.ok(controlerFilManuel(filClient([auto('zz')]), BOITE, nosEnvois(nosDe('T15')), hacherDemandeur(CLIENTE)!, null).ok);
  });

  it('après T1 (ou T6) automatique : refusée, reponse_deja_partie', () => {
    for (const code of ['T1', 'T6'])
      for (const m of [null, 'c1'])
        assert.deepEqual(controlerFilManuel(filClient([auto()]), BOITE, nosEnvois(nosDe(code)), hacherDemandeur(CLIENTE)!, m), { ok: false, raison: 'reponse_deja_partie' }, `${code} ${m}`);
  });

  it('après T15 puis un envoi de l\'équipe : un second envoi est refusé', () => {
    const equipe = message({ id: 'e1', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T08:30:00Z', entetes: { 'message-id': '<sav-manuel@boite.test>' } });
    for (const m of [null, 'c1'])
      assert.deepEqual(controlerFilManuel(filClient([auto(), equipe]), BOITE, nosEnvois(nosDe('T15')), hacherDemandeur(CLIENTE)!, m), { ok: false, raison: 'nouveau_message' }, String(m));
    // Un autre envoi automatique après T15 (connu de nos, pas une attente) refuse de même.
    const nos = nosEnvois({ messageIds: ['<sav-auto@boite.test>', '<sav-t1@boite.test>'], gmailIds: ['a1', 'a2'], attente: ['<sav-auto@boite.test>', 'a1'] });
    assert.deepEqual(controlerFilManuel(filClient([auto(), auto('a2', '<sav-t1@boite.test>')]), BOITE, nos, hacherDemandeur(CLIENTE)!, null), { ok: false, raison: 'reponse_deja_partie' });
  });

  it('passage : la ligne de l\'équipe planifiée après un T15 parti est envoyée (nosDuFil porte l\'attente)', async () => {
    const w = monde();
    w.fil = filClient([auto()]);
    w.nos = nosDe('T15');
    await w.ecriture.traiterManuels();
    assert.equal(w.envoyes.length, 1);
    assert.equal(w.lignes[0]!.statut, 'envoye');
    const v = monde();
    v.fil = filClient([auto()]);
    v.nos = nosDe('T1');
    await v.ecriture.traiterManuels();
    assert.equal(v.envoyes.length, 0);
    assert.equal(v.lignes[0]!.detail, 'reponse_deja_partie');
  });
});

// --- Après F3 (lot C, suivi C-ENVOI-MANUEL-F3, vérifié au lot L2 du 2026-11-22) ---
// Livré non reçu : T6 (n° de commande demandé), T7 (attestation demandée), la cliente envoie l'attestation, le ticket F3 part SANS e-mail à la cliente (aucune T8 automatique,
// docs/application.md §3) ; la décision de Futurlog arrive plus tard dans un autre fil et l'équipe écrit T8 elle-même. Le passage doit envoyer ce message manuel : nos T6 et T7 sont
// AVANT le dernier message de la cliente, ce ne sont pas des « réponses déjà parties » à lui. Le décor reprend l'état du fil que le parcours « P4 complet »
// (jobs/parcours/validations.test.ts) prouve en base, avec le vrai résumé des envois du fil (resumerEnvoisDuFil) et le vrai contrôle (controlerFilManuel).
describe('envoi manuel de T8 après F3 : T6 et T7 sont avant le message de la cliente, aucune T8 automatique', () => {
  const sav = (id: string, messageId: string, date: string) => message({ id, de: BOITE, labelIds: ['SENT'], date, entetes: { 'message-id': messageId } });
  const nosT6T7 = () => resumerEnvoisDuFil([
    { codeMessage: 'T6', statut: 'envoye', le: new Date('2026-11-10T06:30:00Z'), messageId: '<sav-t6@boite.test>', gmailMessageId: 'a6' },
    { codeMessage: 'T7', statut: 'envoye', le: new Date('2026-11-10T07:30:00Z'), messageId: '<sav-t7@boite.test>', gmailMessageId: 'a7' },
  ]).nos;
  const filApresF3 = (plus: MessageGmail[] = []): FilGmail => ({
    id: FIL,
    messages: [
      message({ id: 'c0', date: '2026-11-10T06:00:00Z' }), sav('a6', '<sav-t6@boite.test>', '2026-11-10T06:30:00Z'),
      message({ id: 'c1', date: '2026-11-10T07:00:00Z' }), sav('a7', '<sav-t7@boite.test>', '2026-11-10T07:30:00Z'),
      { ...message({ id: 'c2', date: '2026-11-10T08:00:00Z' }), piecesJointes: true }, ...plus,
    ],
  });

  it('contrôle : le dernier message de la cliente est retenu, T6 et T7 d\'avant ne comptent pas comme réponse partie', () => {
    for (const m of [null, 'c2']) {
      const c = controlerFilManuel(filApresF3(), BOITE, nosEnvois(nosT6T7()), hacherDemandeur(CLIENTE)!, m);
      assert.ok(c.ok, `${m} : ${c.ok ? '' : c.raison}`);
      if (c.ok) assert.deepEqual([c.messageGmail, c.destinataire], ['c2', CLIENTE]);
    }
  });

  it('passage : la ligne manuelle (T8 écrite par l\'équipe) sur le dernier message de la cliente est envoyée, intention prevu avant l\'appel, brouillon supprimé', async () => {
    const w = monde({ lignes: [{ messageGmail: 'c2' }] });
    w.fil = filApresF3();
    w.nos = nosT6T7();
    await w.ecriture.traiterManuels();
    assert.deepEqual([w.envoyes.length, w.envoyes[0]?.destinataire, w.statutALEnvoi, etat(w), w.supprimes, w.exceptions.length], [1, CLIENTE, 'prevu', 'envoye', ['b1'], 0]);
  });

  it('refus : une T8 automatique est déjà partie après l\'attestation, ou l\'équipe a déjà répondu : rien n\'est envoyé, exception nommée', async () => {
    for (const [nom, plus, nos, detail] of [
      ['T8 automatique partie', [sav('a8', '<sav-t8@boite.test>', '2026-11-10T08:30:00Z')], resumerEnvoisDuFil([
        { codeMessage: 'T6', statut: 'envoye', le: new Date('2026-11-10T06:30:00Z'), messageId: '<sav-t6@boite.test>', gmailMessageId: 'a6' },
        { codeMessage: 'T7', statut: 'envoye', le: new Date('2026-11-10T07:30:00Z'), messageId: '<sav-t7@boite.test>', gmailMessageId: 'a7' },
        { codeMessage: 'T8', statut: 'envoye', le: new Date('2026-11-10T08:30:00Z'), messageId: '<sav-t8@boite.test>', gmailMessageId: 'a8' },
      ]).nos, 'reponse_deja_partie'],
      ['l\'équipe a déjà répondu', [sav('e1', '<sav-manuel@boite.test>', '2026-11-10T08:30:00Z')], nosT6T7(), 'nouveau_message'],
    ] as const) {
      const w = monde({ lignes: [{ messageGmail: 'c2' }] });
      w.fil = filApresF3([...plus]);
      w.nos = nos;
      await w.ecriture.traiterManuels();
      assert.deepEqual([w.envoyes.length, etat(w), w.lignes[0]!.detail, w.exceptions.length], [0, 'annule', detail, 1], nom);
    }
  });
});
