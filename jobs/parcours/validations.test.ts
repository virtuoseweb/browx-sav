// Parcours des validations (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot validations seul) : P3 (erreur de préparation, T4,
// photos, fiche, chemin T64 et chemin T4), P4 complet (pièce servie par le faux Gmail, clic « Valider », F3), P6, P7-AF. Phases D0 puis A (D-H6). Plus aucun todo
// VALIDATIONS (lot « parcours restants », 2026-11-21).
// Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLUX } from '../../store/db.ts';
import * as H from './harnais.test.ts';
import {
  JOUR_MS, MOTIFS_PREVUS_VALIDATIONS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, expedition, monde, phase, photo, poser, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';
import { RefusReglage, changerReglage } from '../../store/reglages.ts';
import { rendreReponseGeste, reponseDeFiche } from '../../application/lib/gestes-ecran.ts';
import { sourceFichiers } from '../../core/modeles.ts';
import { MARQUEUR_ZENDESK } from '../../core/futurlog-mail.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

interface Course { p: Phase; p3: Cas; p6: Cas }
// `manque` : le cas d'un manque prouvé par les lignes, le chemin de T4 une fois `manque_prouve_par_lignes` ouvert par l'administration (R10a, R10b) : GetOrderErrors lu
// sans erreur pour cette commande, deux unités commandées et une seule au colis ; sans lui, les lignes sont complètes (aucun manque prouvé).
async function jouer(h: BaseHarnais, m: Monde, ph: string, n: number, avecP6: boolean, manque = false): Promise<Course> {
  const p = phase(h, m);
  if (manque) m.erreursCommandes = new Set();
  const c3 = `valid-${ph}-3@exemple.test`;
  const t3 = `Bonjour, j'ai reçu un mauvais produit dans ma commande ${n}03.`;
  const p3: Cas = {
    fil: `${ph}b000000000b003`, cliente: c3, id: `v${ph}3`, texte: t3, sortie: classement({ intention: 'erreur_preparation', numero: `${n}03`, passages: [t3] }),
    commande: commande(`#${n}03`, c3), expedition: expedition(`#${n}03`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }),
  };
  if (manque) p3.expedition = { ...p3.expedition!, lignesCommande: [{ codeProduit: 'PF0001', quantite: 2 }] };
  const c6 = `valid-${ph}-6@exemple.test`;
  const t6 = `Bonjour, je voudrais modifier l'adresse de livraison de ma commande ${n}06 : 1 rue Fictive, 75001 Paris.`;
  const p6: Cas = {
    fil: `${ph}b000000000b006`, cliente: c6, id: `v${ph}6`, texte: t6, sortie: classement({ intention: 'modification', numero: `${n}06`, passages: [t6] }),
    commande: commande(`#${n}06`, c6, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }), expedition: { numero: `#${n}06`, etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] },
  };
  poser(m, p3);
  if (avecP6) poser(m, p6);
  await p.passer(11);
  // P3 : la cliente envoie ses photos dans le même fil.
  const t = 'Voici les photos du produit reçu.';
  m.classements.push({ texte: t, sortie: classement({ intention: 'erreur_preparation', numero: `${n}03`, passages: [t] }) });
  const premier = m.fils.get(p3.fil)!.messages[0]!;
  m.ecrireMessage(p3.fil, { ...premier, id: `${p3.id}r`, date: Date.now(), texte: t, piecesJointes: true, entetes: { ...premier.entetes, 'message-id': `<${p3.id}r@exemple.test>` } });
  await p.passer(19);
  await p.passer(11);
  return { p, p3, p6 };
}

// E-mail de suivi d'un ticket par Futurlog (Zendesk, authentifié par Google) : marqueur, puis `corps` (la phrase relevée, le n° du ticket, le séparateur de l'historique).
function ecrireMailFuturlog(m: Monde, fil: string, id: string, ticket: string, corps: string, date: number = Date.now()): void {
  m.ecrireMessage(fil, {
    id, labelIds: ['INBOX'], date, objet: `[Futurlog] Mise à jour de votre demande (${ticket})`, piecesJointes: false, repondreA: null, a: [{ nom: 'SAV', adresse: H.BOITE }],
    entetes: { 'message-id': `<${id}@futurlog.zendesk.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=futurlog.zendesk.com' },
    de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' }, texte: `${MARQUEUR_ZENDESK}\n\n${corps}`,
  });
}

const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`];

// Lot V2 (D-V2) : P3-T64, un manque prouvé par les lignes. Futurlog : deux unités commandées, une seule dans le colis ; R10 lu et faux (aucune erreur) ; Shopify :
// livré (deliveredAt) `livreeJO` jours ouvrés avant le message (null : sans date), pays de livraison `pays`, adresse de la commande identique à celle de l'expéditrice (voie 1) sauf `voie2`.
interface CasManque { n: number; livreeJO: number | null; pays?: string | null; voie2?: boolean; tropManquants?: boolean; demande?: string }
function casManque(m: Monde, c: CasManque): Cas {
  const cliente = `t64-${c.n}@exemple.test`;
  const texte = (c.voie2 === true ? `Bonjour, il manque un produit dans ma commande ${c.n}, code postal 75001.` : `Bonjour, il manque un produit dans ma commande ${c.n}.`) + (c.demande === undefined ? '' : ` ${c.demande}`);
  const cas: Cas = {
    fil: `${String(c.n).padStart(16, 'c')}`, cliente, id: `t64m${c.n}`, texte, sortie: classement({ intention: 'erreur_preparation', numero: String(c.n), passages: [texte] }),
    commande: commande(`#${c.n}`, c.voie2 === true ? `autre-${c.n}@exemple.test` : cliente, { livraisonLe: c.livreeJO === null ? null : ilYaJoursOuvres(c.livreeJO), ...(c.pays === undefined ? { pays: 'FR' } : { pays: c.pays }) }),
    expedition: {
      ...expedition(`#${c.n}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }),
      // Une unité de PF0001 manque ; `tropManquants` : vingt et un codes manquent (au-delà des vingt lignes d'un renvoi, conclureRenvoi les refuse).
      lignesCommande: c.tropManquants === true ? Array.from({ length: 22 }, (_, i) => ({ codeProduit: `PF${String(i + 1).padStart(4, '0')}`, quantite: 1 })) : [{ codeProduit: 'PF0001', quantite: 2 }],
    },
  };
  H.boutiqueGestes(m, `#${c.n}`, { expedition: 'FULFILLED' });
  m.erreursCommandes = new Set(); // GetOrderErrors lu : aucune erreur (R10 fausse)
  poser(m, cas);
  return cas;
}
// Instant (10 h UTC) n jours ouvrés avant le jour de l'horloge du harnais (samedi et dimanche passés ; aucun férié en février).
function ilYaJoursOuvres(n: number): string {
  const d = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), 10));
  for (let i = 0; i < n; ) {
    d.setUTCDate(d.getUTCDate() - 1);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) i++;
  }
  return d.toISOString();
}
const etatT64 = async (h: BaseHarnais, c: Cas, m: Monde) => ({
  d: (await h.sql`select route, code_message, motif from decisions where fil_id = ${c.fil} order by id`).map((x) => `${x.route}:${x.code_message ?? '-'}:${x.motif}`),
  e: (await envoisDu(h, c.fil)).map((x) => x.code_message),
  g: (await h.sql`select type, etat, etape, prepare_par from gestes where commande = ${c.commande!.numero} order by id`).map((x) => `${x.type}:${x.etat}:${x.etape ?? '-'}:${x.prepare_par ?? '-'}`),
  t: (await h.sql`select code_action, statut from tickets where commande = ${c.commande!.numero}`).map((x) => `${x.code_action}:${x.statut}`),
  creer: m.journalAppels.filter((a) => a.outil === 'creerRenvoi' && a.objet === c.commande!.numero).length,
});

describe('parcours des validations sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  describe('D0 : configuration de production, rien posé', () => {
    let d: Course;
    before(async () => {
      d = await jouer(h, monde(h, {}), 'd0', 390, true);
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture ni lecture Shopify des gestes', () => {
      assert.deepEqual(d.p.manquements, []);
      assert.deepEqual(d.p.m.envoyes, []);
      assert.ok(!d.p.m.journalAppels.some((a) => a.outil === 'gesteCommande'));
    });
    it('P3 D : erreur de préparation puis photos, chaque message en exception à traiter, aucune réponse, aucune fiche réelle', async () => {
      const f = await photo(h);
      const x = await h.sql`select id, route from decisions where fil_id = ${d.p3.fil} order by id`;
      assert.equal(x.length, 2);
      for (const y of x) assert.ok(y.route === 'exception' && f.aTraiter.some((a) => a.id === y.id));
      assert.deepEqual(await envoisDu(h, d.p3.fil), []);
      assert.equal((await h.sql`select count(*)::int as n from validations_dossier`)[0]!.n, 0);
    });
    it('P6 D : changement d\'adresse, position coupée : exception visible, aucun geste, aucune adresse en base', async () => {
      const [x] = await h.sql`select id, route, motif from decisions where fil_id = ${d.p6.fil}`;
      assert.deepEqual([x!.route, x!.motif], ['exception', 'intention_modification_sans_flux']);
      assert.ok((await photo(h)).aTraiter.some((a) => a.id === x!.id));
      assert.equal((await h.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
      const fuite = await h.sql`select 1 from decisions d where d::text like '%rue Fictive%' union all select 1 from fils f where f::text like '%rue Fictive%' union all select 1 from dossiers o where o::text like '%rue Fictive%'`;
      assert.equal(fuite.length, 0);
    });
  });

  describe('D0, T64 : mêmes faits que P3-T64, configuration de production', () => {
    let c: Cas;
    let p: Phase;
    let m: Monde;
    before(async () => {
      m = monde(h, { permis: [] }); // aucune écriture permise : tout appel d'écriture est une violation
      p = phase(h, m);
      c = casManque(m, { n: 39300, livreeJO: 1 });
      await p.passer(11);
    });
    it('I : invariants de chaque passage, aucune écriture, aucun appel Shopify des gestes', () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual([m.envoyes, m.tickets], [[], []]);
      assert.ok(!m.journalAppels.some((a) => ['creerRenvoi', 'gesteCommande', 'chercherRenvoi'].includes(a.outil)));
    });
    it('P3-T64 D : réglages absents, le manque n\'ouvre ni renvoi, ni geste, ni réponse ; la demande reste visible à l\'équipe', async () => {
      const e = await etatT64(h, c, m);
      assert.deepEqual([e.g, e.e, e.t, e.creer], [[], [], [], 0]);
      assert.ok(!e.d.some((x) => x.includes('article_manquant_renvoi')), JSON.stringify(e.d));
      const f = await photo(h);
      const x = await h.sql`select id from decisions where fil_id = ${c.fil}`;
      assert.ok(x.length >= 1 && x.every((y) => f.aTraiter.some((a) => a.id === y.id)), `visible à l'équipe : ${JSON.stringify(e.d)}`);
    });
  });

  // Plan révisé (auto-validations.md D-V2, 2026-11-21) : aucune validation par le service (validation_preuves et perte_choix_cliente n'existent pas), aucune photo jugée
  // seule (G4). Le chemin T64 est prouvé plus bas (P3-T64). Ici le chemin de Brow.X : un manque prouvé par les lignes, T4 (renvoi sur manque coupé), les photos de la
  // cliente ouvrent la fiche F2 pour une personne, qui valide par le clic (P3 jusqu'à F2). Sans manque prouvé, R10 garde la demande à l'équipe.
  describe('A : tout automatique, P3 par le chemin T4 (renvoi sur manque coupé)', () => {
    let a: Course;
    let sans: Course;
    let manquantes: string[];
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, {
        ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])), manque_prouve_par_lignes: 'oui', renvoi_sur_manque_lignes: 'non',
        // Le faux Gmail ne sert pas de lecture par l'IA : la pièce demandée est rattachée sans lecture (core/route.ts R2.2), une personne juge sur la fiche.
        lecture_pieces_active: 'non',
      })).manquantes;
      a = await jouer(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'a1', 391, false, true);
      // Variante sans manque : lignes Futurlog complètes, GetOrderErrors sans erreur (R10 levé) ; rien ne prouve un manque.
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      m.erreursCommandes = new Set();
      sans = await jouer(h, m, 'a3', 392, false, false);
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(a.p.manquements, []);
      assert.deepEqual(sans.p.manquements, []);
    });
    const filDe = async (c: Cas) => ({
      e: (await envoisDu(h, c.fil)).map((x) => x.code_message),
      v: (await h.sql`select code_action, auteur, statut from validations_dossier where fil_id = ${c.fil}`).map((x) => `${x.code_action}:${x.auteur}:${x.statut}`),
      t: (await h.sql`select code_action, statut from tickets where commande = ${c.commande!.numero}`).map((x) => `${x.code_action}:${x.statut}`),
      d: (await h.sql`select route, code_message, motif from decisions where fil_id = ${c.fil} order by id`).map((x) => `${x.route}:${x.code_message ?? '-'}:${x.motif}`),
    });
    it('P3 F : un manque prouvé par les lignes, une T4, puis les photos ouvrent la fiche F2 pour une personne ; aucune réponse de plus, aucune validation, aucun ticket', async () => {
      assert.deepEqual(await filDe(a.p3), {
        e: ['T4'], v: [], t: [],
        d: ['flux_3:T4:erreur_preparation_justificatifs', 'flux_3:-:pieces_rattachees'],
      });
      const { fiche } = await ficheEtDossier(a.p3.fil);
      assert.deepEqual(fiche && [fiche.code, fiche.commande], ['F2', a.p3.commande!.numero]);
    });
    it('P3 F, variante sans manque : lignes Futurlog complètes, R10 : aucune T4, la demande reste à l\'équipe avec une exception à traiter, aucune validation ni fiche', async () => {
      const f = await filDe(sans.p3);
      assert.deepEqual([f.e, f.v, f.t], [[], [], []]);
      // Le message des photos suit : la pièce n'est pas demandée (aucune T4), donc inattendue ; chaque décision est une exception visible, jamais une réponse.
      assert.deepEqual(f.d, ['exception:-:commande_incomplete_r10', 'exception:-:piece_jointe_inattendue']);
      const ph = await photo(h);
      const ids = (await h.sql`select id from decisions where fil_id = ${sans.p3.fil}`).map((x) => x.id as number);
      assert.ok(ids.length === 2 && ids.every((id) => ph.aTraiter.some((x) => x.id === id)), 'chaque exception à traiter');
      assert.equal((await ficheEtDossier(sans.p3.fil)).fiche, null);
    });
  });

  describe('A, gestes : renvois, adresse, réponses après un geste', () => {
    const r: Record<string, unknown> = {};
    before(async () => {
      const p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser', 'creerRenvoi'] }));
      const m = p.m;
      // P7 : erreur de préparation, puis constat d'une personne avec les articles (preparerRenvoiAction).
      const c7 = 'valid-a2-7@exemple.test';
      const t7 = 'Bonjour, il manque un produit dans ma commande 39207.';
      const p7: Cas = { fil: 'a2b000000000b007', cliente: c7, id: 'va27', texte: t7, sortie: classement({ intention: 'erreur_preparation', numero: '39207', passages: [t7] }),
        commande: commande('#39207', c7), expedition: expedition('#39207', 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }) };
      // P4b : colis immobile, F1 ; Futurlog confirme la perte, une personne le constate avec les articles.
      const c4 = 'valid-a2-4@exemple.test';
      const t4 = 'Bonjour, où est ma commande 39204 ? Merci';
      const p4: Cas = { fil: 'a2b000000000b004', cliente: c4, id: 'va24', texte: t4, sortie: classement({ intention: 'suivi_colis', numero: '39204', passages: [t4] }),
        commande: commande('#39204', c4), expedition: expedition('#39204', 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) };
      // P5b : annulation, puis « Merci » après T54.
      const c5 = 'valid-a2-5@exemple.test';
      const t5 = 'Bonjour, je souhaite annuler ma commande 39205. Merci';
      const p5: Cas = { fil: 'a2b000000000b005', cliente: c5, id: 'va25', texte: t5, sortie: classement({ intention: 'annulation', numero: '39205', passages: [t5] }),
        commande: commande('#39205', c5, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }), expedition: { numero: '#39205', etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] } };
      // P6 A : changement d'adresse.
      const c6 = 'valid-a2-6@exemple.test';
      const t6 = 'Bonjour, je voudrais modifier l\'adresse de livraison de ma commande 39206 : 2 rue Fictive, 75002 Paris.';
      const p6: Cas = { fil: 'a2b000000000b006', cliente: c6, id: 'va26', texte: t6, sortie: classement({ intention: 'modification', numero: '39206', passages: [t6] }),
        commande: commande('#39206', c6, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }), expedition: { numero: '#39206', etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] } };
      for (const c of [p7, p4, p5, p6]) {
        H.boutiqueGestes(m, c.commande!.numero, c === p7 || c === p4 ? { expedition: 'FULFILLED' } : {});
        poser(m, c);
      }
      const r0 = await p.passer(11);
      r.comptes = (await h.sql`select comptes from passages where id = ${r0.passageId}`)[0]!.comptes;
      const etat = async () => Object.fromEntries(await Promise.all([p7, p4, p5, p6].map(async (c) => [c.commande!.numero, {
        d: (await h.sql`select route, code_message, motif from decisions where fil_id = ${c.fil} order by id`).map((x) => `${x.route}:${x.code_message ?? '-'}:${x.motif}`),
        e: (await envoisDu(h, c.fil)).map((x) => x.code_message), g: (await h.sql`select type, etat, etape, detail from gestes where commande = ${c.commande!.numero} order by id`).map((x) => `${x.type}:${x.etat}:${x.etape ?? '-'}:${x.detail ?? '-'}`),
        t: (await h.sql`select code_action, statut from tickets where commande = ${c.commande!.numero}`).map((x) => `${x.code_action}:${x.statut}`),
      }])));
      r.premier = await etat();
      const dossierDe = async (c: Cas) => (await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.fil}`)[0]!.dossier_id as number;
      r.clic7 = await H.cliquer(h, m, 'preparerRenvoiAction', { dossier: String(await dossierDe(p7)), confirme: 'oui', constat: 'futurlog_reconnait_erreur', sku: 'PF0001', quantite: '1' });
      r.clic4 = await H.cliquer(h, m, 'preparerRenvoiAction', { dossier: String(await dossierDe(p4)), confirme: 'oui', constat: 'perte_confirmee', sku: 'PF0001', quantite: '1' });
      const merci = 'Merci beaucoup !';
      m.classements.push({ texte: merci, sortie: classement({ intention: 'sans_demande', numero: null, passages: [merci] }) });
      const m5 = m.fils.get(p5.fil)!.messages[0]!;
      m.ecrireMessage(p5.fil, { ...m5, id: 'va25r', date: Date.now(), texte: merci, objet: `Re: ${m5.objet}`, entetes: { ...m5.entetes, 'message-id': '<va25r@exemple.test>' } });
      await p.passer(19);
      r.second = await etat();
      m.expeditions.find((x) => x.numero === '#39205')!.codeEtat = 6;
      await p.passer(11);
      await p.passer(19);
      r.troisieme = await etat();
      // Renvois créés : Futurlog les expédie (état 40) ; adresse : la cliente la change dans Shopify, puis Futurlog la confirme (clic de constat).
      for (const n of ['#39207', '#39204']) {
        const renvoi = m.boutique.get(n)!.renvois[0]?.numero;
        if (renvoi !== undefined) m.expeditions.push(expedition(renvoi, 40, { expedieLe: new Date(), urlSuivi: `https://colisprive.com/suivi?n=S${renvoi.slice(1)}` }));
      }
      m.boutique.get('#39206')!.adresse = { ...m.boutique.get('#39206')!.adresse, address1: '2 rue Imaginaire', zip: '99002' };
      await p.passer(11);
      r.quatrieme = await etat();
      const [g6] = await h.sql`select id from gestes where commande = '#39206'`;
      r.clic6 = await H.cliquer(h, m, 'constaterAction', { id: String(g6!.id), constat: 'futurlog_fait', retour: '/remboursements' });
      await p.dispatchs();
      await p.passer(19);
      r.attente = await etat();
      const e6 = m.expeditions.find((x) => x.numero === '#39206')!;
      e6.colis.push({ transporteur: 'CPR_72A', numeroSuivi: 'S39206', urlSuivi: null, dateExpedition: null, etat: null, codeEtat: 30, lignes: null });
      e6.codeEtat = 30;
      await p.passer(11);
      await p.passer(19);
      r.cinquieme = await etat();
      r.annules4 = (await h.sql`select code_message, detail from envois where fil_id = ${p4.fil} and statut = 'annule' order by id`).map((x) => `${x.code_message}:${x.detail}`);
      r.t58 = (await h.sql`select transporteur from envois where fil_id = ${p6.fil} and code_message = 'T58'`).map((x) => x.transporteur);
      r.fuite6 = (await h.sql`select t from (select d::text as t from decisions d union all select f::text from fils f union all select o::text from dossiers o
        union all select k::text from tickets k union all select g::text from gestes g union all select e::text from envois e) x where t like '%rue Fictive%' or t like '%rue Imaginaire%'`).length;
      r.manquements = p.manquements;
      r.geste7 = (await h.sql`select id from gestes where commande = '#39207'`)[0]?.id ?? null;
      const t53 = p.m.envoyes.filter((x) => x.filId === p5.fil).at(-1);
      r.t53 = { enReponseA: t53?.messageIdClient ?? null, objet: t53?.objetOrigine ?? null, annules: (await h.sql`select code_message, detail from envois where fil_id = ${p5.fil} and statut = 'annule'`).map((x) => `${x.code_message}:${x.detail}`) };
      r.merci5 = {
        routeAujourdhui: (await h.sql`select route_aujourdhui from decisions where fil_id = ${p5.fil} and motif = 'cloture_formule'`)[0]?.route_aujourdhui ?? null,
        aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === p5.fil).map((a) => a.motif),
      };
      r.f1 = (await h.sql`select statut, detail from tickets where commande = '#39204' and code_action = 'F1'`).map((x) => ({ statut: x.statut, detail: x.detail }));
      r.reclamation4 = (await h.sql`select c.reclamation_depuis from conversations c join dossiers_fils f on f.dossier_id = c.dossier_id where f.fil_id = ${p4.fil}`)[0]?.reclamation_depuis ?? null;
      r.exceptions4 = (await h.sql`select motif from decisions where fil_id = ${p4.fil} and route = 'exception' order by id`).map((x) => x.motif);
      r.journal = m.journalAppels.filter((x) => ['creerRenvoi', 'annuler', 'rembourser', 'creerTicket', 'envoyer', 'chercherRenvoi'].includes(x.outil)).map((x) => `${x.outil}:${x.objet}`);
    });
    type Etat = Record<string, { d: string[]; e: string[]; g: string[]; t: string[] }>;
    const de = (k: string) => r[k] as Etat;
    const appels = (outil: string, n: string) => (r.journal as string[]).filter((x) => x === `${outil}:${n}`).length;
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(r.manquements, []);
    });
    it('P7 A : erreur de préparation, constat d\'une personne : renvoi relu puis créé une fois, T47, puis T48 à l\'expédition du renvoi, geste fait', () => {
      assert.match(r.clic7 as string, /^ok Le renvoi est préparé : je le crée seul/);
      assert.deepEqual(de('premier')['#39207']!.g, []);
      assert.deepEqual(de('troisieme')['#39207'], { d: ['exception:-:commande_incomplete_r10'], e: ['T47'], g: ['renvoi:confirme:attente_expedition_renvoi:-'], t: [] });
      assert.deepEqual(de('cinquieme')['#39207'], { d: ['exception:-:commande_incomplete_r10'], e: ['T47', 'T48'], g: ['renvoi:fait:-:-'], t: [] });
      assert.equal(appels('creerRenvoi', '#39207'), 1);
      const j = r.journal as string[];
      // Revue de l'intégration : id du geste relu en base, l'appel de relecture doit exister et précéder la création.
      assert.notEqual(r.geste7, null);
      const relu = j.indexOf(`chercherRenvoi:${r.geste7}`);
      assert.ok(relu >= 0, 'chercherRenvoi appelé');
      assert.ok(relu < j.indexOf('creerRenvoi:#39207'), 'chercherRenvoi avant creerRenvoi');
    });
    it('P6 A : la cliente change l\'adresse dans Shopify, F7, constat « Futurlog l\'a fait », T58 avec le transporteur relu, geste fait', () => {
      // Lot V5 : adresse automatique pas encore saisie dans Shopify : la fiche attend avec son marqueur (une exception, une ligne du Journal) ; l'ancien attendu `-` ignorait le marqueur.
      assert.deepEqual(de('troisieme')['#39206']!.g, ['adresse:confirme:ticket_f7:saisie_adresse_attendue']);
      assert.deepEqual(de('troisieme')['#39206']!.t, []);
      assert.deepEqual(de('quatrieme')['#39206']!.g, ['adresse:attente_futurlog:attente_constat_f7:-'], 'le marqueur tombe dès que la fiche avance');
      assert.deepEqual(de('quatrieme')['#39206']!.t, ['F7:cree']);
      assert.equal(r.clic6, '/remboursements?action=constat');
      assert.deepEqual(de('attente')['#39206']!.g, ['adresse:confirme:attente_transporteur:-']);
      assert.deepEqual(de('attente')['#39206']!.e, []);
      assert.deepEqual(de('cinquieme')['#39206'], { d: ['exception:-:intention_modification_sans_flux', 'exception:-:geste_saisie_adresse_attendue'], e: ['T58'], g: ['adresse:fait:-:-'], t: ['F7:leve'] }); // V5-F7-NON-LEVE : adresse_faite, levé dans la transaction de l'issue du geste (jobs/actions.ts)
      assert.equal(appels('creerTicket', '#39206'), 1);
      assert.deepEqual(r.t58, ['CPR_72A']);
      assert.equal(r.fuite6, 0);
    });
    // P4b (lot V5, plan auto-validations §5) : la perte est constatée par une personne ; le renvoi est créé une fois, T47 puis T48 partent dans le fil du T2 (D10 :
    // T2 annonce une suite, `ANNONCES_ROUTEUR`), et T48 lève le ticket F1 de la commande (`renvoi_expedie`) et la réclamation de la conversation. L'ancien attendu
    // (F1 resté `cree`) était faux : D-F2 b (auto-futurlog.md) lève les réclamations au départ de T48.
    it('P4b A : perte confirmée constatée, renvoi créé une fois, T47 puis T48 dans le fil du T2, geste fait, F1 levé (renvoi_expedie) et réclamation levée', async () => {
      assert.match(r.clic4 as string, /^ok Le renvoi est préparé : je le crée seul/);
      assert.equal(appels('creerRenvoi', '#39204'), 1);
      assert.deepEqual(r.annules4, []);
      assert.deepEqual(de('cinquieme')['#39204'], { d: ['flux_1_C:T2:colis_immobile_reclamation'], e: ['T2', 'T47', 'T48'], g: ['renvoi:fait:-:-'], t: ['F1:leve'] });
      assert.deepEqual(de('troisieme')['#39204']!.e, ['T2', 'T47'], 'T47 part au passage du clic, T48 à l\'expédition du renvoi');
      assert.deepEqual(r.f1, [{ statut: 'leve', detail: 'renvoi_expedie' }]);
      assert.equal(r.reclamation4, null, 'la réclamation de la conversation est levée');
      assert.deepEqual(r.exceptions4, [], 'aucune exception « ticket ouvert, e-mail à faire »');
    });
    // P5b (lot V5, plan auto-validations §5) : « Merci » après T54. Le routeur le lit (remerciementSeul sous « Re: ») ; la conversation n'est pas au repos (réclamation F6,
    // T54 d'attente), donc la clôture reste une exception du jour (D-C8). L'exécuteur déplace la cible de T53 sur ce dernier remerciement : T53 part une fois, en réponse
    // à ce message. Écarts au plan écrit : l'ancien attendu (aucune décision pour le « Merci », F6 resté `cree`) était faux ; F6 est levé à l'annulation faite.
    it('P5b A : « Merci » sous « Re: » après T54, T53 part une fois en réponse à ce message, l\'annulation et le remboursement faits une fois, F6 levé', async () => {
      assert.equal(appels('annuler', '#39205'), 1);
      assert.equal(appels('rembourser', '#39205'), 1);
      assert.deepEqual(de('cinquieme')['#39205'], { d: ['exception:-:intention_annulation_sans_flux', 'aucune_action:-:cloture_formule'], e: ['T54', 'T53'], g: ['annulation:fait:-:-'], t: ['F6:leve'] });
      assert.deepEqual(r.t53, { enReponseA: '<va25r@exemple.test>', objet: 'Re: Ma commande', annules: [] });
      assert.deepEqual(r.merci5, { routeAujourdhui: 'exception', aTraiter: [] });
    });
  });

  // Revue de l'intégration (2026-11-21) : P4 complet et P3 jusqu'à F2, par le vrai clic « Valider » (cliquer 'valider', outils Gmail du faux monde,
  // jobs/parcours/harnais.test.ts outilsClic). Rien n'est posé à la main hors horloge et réglages.
  const valeurEmpreinte = async (id: string) => (await import('../../application/lib/pieces-jointes.ts')).valeurEmpreinte(id);
  const ficheEtDossier = async (fil: string) => {
    const { derniereDecisionDuFil, ficheDeDecision } = await import('../../store/validations.ts');
    const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${fil}`;
    return { dossier: d!.dossier_id as number, fiche: ficheDeDecision(await derniereDecisionDuFil(h.db, d!.dossier_id as number, fil)) };
  };
  const repondre = (m: Monde, c: Cas, suffixe: string, texte: string, intention: Parameters<typeof classement>[0]['intention'], numero: string | null, pieces = false) => {
    m.classements.push({ texte, sortie: classement({ intention, numero, passages: [texte] }) });
    const premier = m.fils.get(c.fil)!.messages[0]!;
    m.ecrireMessage(c.fil, { ...premier, id: `${c.id}${suffixe}`, date: Date.now(), texte, piecesJointes: pieces, entetes: { ...premier.entetes, 'message-id': `<${c.id}${suffixe}@exemple.test>` } });
  };
  it('P4 complet : livré non reçu sans n°, T6, réponse avec n°, T7, attestation, fiche F3, clic « Valider », un seul F3 sans e-mail à la cliente (aucune T8), mail de décision de Futurlog en exception visible, pas clos', async () => {
    await h.horloge.aller(new Date('2028-11-07T06:00:00Z'));
    await H.regler(h, { lecture_pieces_active: 'non' });
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const p = phase(h, m);
    const c: Cas = { fil: 'b7b000000000b004', cliente: 'valid-b7-4@exemple.test', id: 'vb74', texte: 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu.', sortie: classement({ intention: 'livre_non_recu', numero: null, passages: ['Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu.'] }) };
    poser(m, c);
    await p.passer(11);
    m.commandes.set('#39404', commande('#39404', c.cliente));
    m.expeditions.push(expedition('#39404', 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
    repondre(m, c, 'r', 'Ma commande est la 39404.', 'livre_non_recu', '39404');
    await p.passer(19);
    repondre(m, c, 'a', 'Voici l\'attestation de non-réception signée.', 'livre_non_recu', null, true);
    await p.passer(11);
    const { dossier, fiche } = await ficheEtDossier(c.fil);
    assert.deepEqual(fiche && [fiche.code, fiche.commande], ['F3', '#39404']);
    const piece = m.fils.get(c.fil)!.messages.at(-1)!;
    const cible = await H.cliquer(h, m, 'valider', {
      dossier: String(dossier), fil: c.fil, confirme: 'oui', vu: await valeurEmpreinte(fiche!.messageVu), cite: '',
      date_livraison: new Date(Date.now() - 2 * JOUR_MS).toISOString().slice(0, 10), signature_livraison: 'sans signature', piece: `${await valeurEmpreinte(piece.id)}/1`,
    });
    assert.equal(cible, `/dossiers/${dossier}?validation=lancee`);
    await p.dispatchs();
    assert.deepEqual([...await h.sql`select code_action, statut from tickets where commande = '#39404'`].map((x) => `${x.code_action}:${x.statut}`), ['F3:cree']);
    assert.deepEqual((await envoisDu(h, c.fil)).map((x) => x.code_message), ['T6', 'T7'], 'aucune T8, aucun e-mail après F3');
    const [tk] = await h.sql`select ticket_futurlog from tickets where commande = '#39404' and code_action = 'F3'`;
    m.ecrireMessage('b7b000000000b00f', {
      ...H.message({ id: 'vb7fd', de: 'support@futurlog.zendesk.com', date: new Date(), objet: `[Futurlog] Ticket ${tk!.ticket_futurlog}`, texte: `##- Veuillez saisir votre réponse au-dessus de cette ligne -##\n\nDécision fictive du transporteur.\nVotre demande (${tk!.ticket_futurlog}) a été mise à jour.\n` }),
      entetes: { 'message-id': '<vb7fd@futurlog.zendesk.com>', 'authentication-results': 'mx.google.com; dmarc=pass (p=REJECT) header.from=futurlog.zendesk.com' },
    });
    await p.passer(19);
    assert.ok((await photo(h)).aTraiter.some((x) => x.filId === c.fil && x.motif === 'mail_futurlog_a_lire'), 'mail de décision à lire');
    assert.equal((await h.sql`select clos_le from dossiers where id = ${dossier}`)[0]!.clos_le, null);
    assert.deepEqual(p.manquements, []);
  });
  // Le chemin de Brow.X jusqu'au ticket F2 : un manque prouvé par les lignes (R10a, R10b), T4, les photos de la cliente (pièce servie par le faux Gmail), la fiche F2, le
  // clic « Valider » d'une personne (action serveur réelle), le passage lancé par le clic : ticket F2 créé une fois, puis T5.
  const jusquAF2 = async (ph: string, n: number, ouverts: Record<string, string> = {}) => {
    await h.horloge.avancer(2 * JOUR_MS);
    await H.regler(h, { manque_prouve_par_lignes: 'oui', renvoi_sur_manque_lignes: 'non', lecture_pieces_active: 'non', ...ouverts });
    const m = monde(h, { permis: ['envoyer', 'creerTicket', 'creerRenvoi'] });
    H.boutiqueGestes(m, `#${n}03`, { expedition: 'FULFILLED' }); // la boutique fictive des gestes : le renvoi relit la commande
    const c = await jouer(h, m, ph, n, false, true);
    assert.deepEqual((await envoisDu(h, c.p3.fil)).map((x) => x.code_message), ['T4']);
    const { dossier, fiche } = await ficheEtDossier(c.p3.fil);
    assert.deepEqual(fiche && fiche.code, 'F2');
    const msgs = m.fils.get(c.p3.fil)!.messages;
    const cible = await H.cliquer(h, m, 'valider', {
      dossier: String(dossier), fil: c.p3.fil, confirme: 'oui', vu: await valeurEmpreinte(fiche!.messageVu), cite: await valeurEmpreinte(msgs[0]!.id),
      sku: 'PF0001', quantite: '1', produit_et_quantite_commandes: '2 x Produit fictif', produit_et_quantite_recus: '1 x Produit fictif', piece: `${await valeurEmpreinte(msgs.at(-1)!.id)}/1`,
    });
    assert.equal(cible, `/dossiers/${dossier}?validation=lancee`);
    await c.p.dispatchs();
    const [t] = await h.sql`select ticket_futurlog from tickets where commande = ${c.p3.commande!.numero} and code_action = 'F2'`;
    return { m, c, ticket: t?.ticket_futurlog as string | undefined };
  };
  it('P3 jusqu\'à F2 : un manque prouvé par les lignes, T4, photos, fiche F2, clic « Valider », un seul F2, T5', async () => {
    await h.horloge.aller(new Date('2029-11-06T06:00:00Z'));
    const { m, c, ticket } = await jusquAF2('b8', 398);
    assert.ok(ticket, 'ticket F2 créé');
    assert.deepEqual([...await h.sql`select code_action, statut from tickets where commande = ${c.p3.commande!.numero}`].map((x) => `${x.code_action}:${x.statut}`), ['F2:cree']);
    assert.deepEqual((await envoisDu(h, c.p3.fil)).map((x) => x.code_message), ['T4', 'T5']);
    assert.equal(m.tickets.filter((x) => x.commande === c.p3.commande!.numero).length, 1, 'un seul appel de création');
    assert.deepEqual(m.journalAppels.filter((x) => x.outil === 'lirePiece').length, 1, 'la pièce est relue avant le ticket');
    assert.deepEqual(c.p.manquements, []);
  });

  // Lot V2 (D-V2, plan auto-validations §5) : P3-T64, un manque prouvé par les lignes mène au renvoi, puis à T64 et T48, sans photo ni T4 ni F2. Par le vrai
  // passage et le faux Shopify des gestes ; réglages par changerReglage (administration, panneau). Jour ouvré d'hiver : mercredi 2030-02-06.
  describe('P3-T64 : renvoi sur manque prouvé', () => {
    const MERCREDI = new Date('2030-02-06T06:00:00Z');
    const OUVERT = { manque_prouve_par_lignes: 'oui', renvoi_sur_manque_lignes: 'oui' };
    const EQUIPE_T64 = 'myriam@exemple.test';
    let manquantes: string[];
    const monter = async (n: number, o: Omit<CasManque, 'n'>) => {
      const m = monde(h, { permis: ['envoyer', 'creerTicket', 'creerRenvoi'] });
      const p = phase(h, m);
      const c = casManque(m, { n, ...o });
      await p.passer(11);
      return { m, p, c };
    };
    const nominal: { m?: Monde; p?: Phase; c?: Cas; avant?: Awaited<ReturnType<typeof etatT64>>; apres?: Awaited<ReturnType<typeof etatT64>>; expedie?: Awaited<ReturnType<typeof etatT64>>; second?: Awaited<ReturnType<typeof etatT64>> } = {};
    before(async () => {
      await h.horloge.aller(MERCREDI);
      manquantes = (await toutAutomatique(h, OUVERT)).manquantes;
      const x = await monter(39301, { livreeJO: 1 });
      Object.assign(nominal, x);
      nominal.avant = await etatT64(h, x.c, x.m);
      // Futurlog expédie le renvoi (état 40, lien conforme) : T48, geste fait ; un passage de plus ne fait rien.
      const renvoi = x.m.boutique.get('#39301')!.renvois[0]?.numero;
      if (renvoi !== undefined) x.m.expeditions.push(expedition(renvoi, 40, { expedieLe: new Date(), urlSuivi: `https://colisprive.com/suivi?n=S${renvoi.slice(1)}` }));
      await x.p.passer(19);
      nominal.expedie = await etatT64(h, x.c, x.m);
      await x.p.passer(11);
      nominal.second = await etatT64(h, x.c, x.m);
      // Variantes qui restent sur T4 (le chemin de Brow.X) : chaque fait manquant seul, tout le reste du nominal inchangé.
      for (const [nom, n, o] of [
        ['sans_date', 39302, { livreeJO: null }], ['trois_jo', 39303, { livreeJO: 3 }], ['hors_ue', 39304, { livreeJO: 1, pays: 'US' }],
        ['voie_2', 39305, { livreeJO: 1, voie2: true }],
        ['rembourser', 39311, { livreeJO: 1, demande: 'Je souhaite être remboursée de cet article, pas de renvoi.' }],
        ['refus_renvoi', 39312, { livreeJO: 1, demande: 'Je ne veux pas de renvoi.' }],
      ] as const) {
        const v = await monter(n, o);
        variantes[nom] = { ...v, etat: await etatT64(h, v.c, v.m) };
      }
      // Réglage fermé (`non`) : mêmes faits que le nominal, T4 et aucun appel.
      await H.regler(h, { renvoi_sur_manque_lignes: 'non' });
      const f = await monter(39306, { livreeJO: 1 });
      variantes.reglage_ferme = { ...f, etat: await etatT64(h, f.c, f.m) };
      // Position `confirme` : la fiche naît à confirmer, montre T64 avant le clic ; rien ne part sans lui ; le clic fait un orderCreate puis part T64.
      await H.regler(h, { renvoi_sur_manque_lignes: 'oui', geste_renvoi: 'confirme' });
      const k = await monter(39307, { livreeJO: 1 });
      confirme.m = k.m;
      confirme.c = k.c;
      confirme.p = k.p;
      confirme.avant = await etatT64(h, k.c, k.m);
      const [fiche] = await h.sql`select id, type, voie, etat, etape, constat, simule, confirme_par, prepare_par, lignes from gestes where commande = '#39307'`;
      confirme.ecran = fiche === undefined ? null : await rendreReponseGeste(reponseDeFiche({
        type: fiche.type, voie: fiche.voie, etat: fiche.etat, constat: fiche.constat, simule: fiche.simule, etape: fiche.etape, confirmePar: fiche.confirme_par, preparePar: fiche.prepare_par,
      })!, '#39307', sourceFichiers, null, fiche.lignes);
      confirme.attente = await etatT64(h, k.c, k.m);
      if (fiche !== undefined) confirme.clic = await H.cliquer(h, k.m, 'confirmerAction', { id: String(fiche.id), confirme: 'oui', retour: '/remboursements' });
      await k.p.dispatchs();
      await k.p.passer(19);
      confirme.apres = await etatT64(h, k.c, k.m);
      // Position automatique, plafonds vides (défaut) : le renvoi sur manque reste fermé (store/modeles.ts renvoiSurManqueOuvert exige les trois plafonds), le chemin de Brow.X (T4) continue.
      // Plafond du jour absent, puis valeur du jour absente : aucune fiche, aucun orderCreate.
      await H.regler(h, { geste_renvoi: 'auto', renvois_max_par_jour: 'aucun' });
      const q1 = await monter(39308, { livreeJO: 1 });
      plafonds.nombre_vide = { ...q1, etat: await etatT64(h, q1.c, q1.m) };
      await H.regler(h, { renvois_max_par_jour: '2', renvois_valeur_max_jour_centimes: 'aucun' });
      const q2 = await monter(39309, { livreeJO: 1 });
      plafonds.valeur_vide = { ...q2, etat: await etatT64(h, q2.c, q2.m) };
      // Renvoi impossible à préparer (vingt et un articles manquent, vingt au plus) : aucune réponse ne part, l'équipe reçoit une exception, jamais un silence.
      await H.regler(h, { renvois_valeur_max_jour_centimes: '20000' });
      const q3 = await monter(39310, { livreeJO: 1, tropManquants: true });
      refus.etat = await etatT64(h, q3.c, q3.m);
      refus.visible = (await photo(h)).aTraiter.some((a) => a.filId === q3.c.fil && a.motif === 'geste_renvoi_manque_lignes_invalides');
      refus.p = q3.p;
    });
    const refus: { etat?: Awaited<ReturnType<typeof etatT64>>; visible?: boolean; p?: Phase } = {};
    it('P3-T64, renvoi impossible à préparer (vingt et un articles manquants) : ni geste, ni orderCreate, ni T4, ni T64 ; exception visible à l\'équipe', () => {
      assert.deepEqual(refus.etat, { d: ['flux_3:-:article_manquant_renvoi', 'exception:-:geste_renvoi_manque_lignes_invalides'], e: [], g: [], t: [], creer: 0 });
      assert.equal(refus.visible, true);
      assert.deepEqual(refus.p!.manquements, []);
    });
    const plafonds: Record<string, { m: Monde; p: Phase; c: Cas; etat: Awaited<ReturnType<typeof etatT64>> }> = {};
    for (const [nom, pourquoi] of [['nombre_vide', 'nombre du jour'], ['valeur_vide', 'valeur du jour']] as const) {
      it(`P3-T64, position automatique, plafond ${pourquoi} vide : le renvoi sur manque reste fermé, T4 comme avant, aucune fiche, aucun orderCreate`, () => {
        const v = plafonds[nom]!;
        assert.deepEqual(v.etat, { d: ['flux_3:T4:erreur_preparation_justificatifs'], e: ['T4'], g: [], t: [], creer: 0 });
        assert.deepEqual(v.p.manquements, []);
        assert.ok(!v.m.journalAppels.some((a) => a.outil === 'creerRenvoi'));
      });
    }
    const confirme: { m?: Monde; p?: Phase; c?: Cas; avant?: Awaited<ReturnType<typeof etatT64>>; attente?: Awaited<ReturnType<typeof etatT64>>; apres?: Awaited<ReturnType<typeof etatT64>>; ecran?: unknown; clic?: string } = {};
    it('P3-T64, position à confirmer : la fiche montre T64 en entier avant le clic, rien ne part ni ne s\'appelle sans lui ; le clic : un orderCreate puis T64', () => {
      assert.deepEqual(confirme.avant, { d: ['flux_3:-:article_manquant_renvoi'], e: [], g: ['renvoi:a_confirmer:ordercreate:service'], t: [], creer: 0 });
      assert.ok((confirme.ecran as { etat: string; texte: string }).etat === 'ok' && (confirme.ecran as { texte: string }).texte.includes('réexpédier l’article manquant'), JSON.stringify(confirme.ecran));
      assert.deepEqual(confirme.attente, confirme.avant);
      assert.match(confirme.clic!, /^\/remboursements\?action=confirme/);
      assert.deepEqual(confirme.apres, { d: ['flux_3:-:article_manquant_renvoi'], e: ['T64'], g: ['renvoi:confirme:attente_expedition_renvoi:service'], t: [], creer: 1 });
      assert.deepEqual(confirme.p!.manquements, []);
    });
    const variantes: Record<string, { m: Monde; p: Phase; c: Cas; etat: Awaited<ReturnType<typeof etatT64>> }> = {};
    const SUR_T4 = (_n: number) => ({ d: ['flux_3:T4:erreur_preparation_justificatifs'], e: ['T4'], g: [], t: [], creer: 0 });
    for (const [nom, n, pourquoi] of [
      ['sans_date', 39302, 'sans date de livraison'], ['trois_jo', 39303, 'livré 3 jours ouvrés avant le message'], ['hors_ue', 39304, 'livré hors de l\'Union'],
      ['voie_2', 39305, 'identité en voie 2 (adresse e-mail différente de la commande)'], ['reglage_ferme', 39306, 'réglage renvoi_sur_manque_lignes fermé'],
      ['rembourser', 39311, 'la cliente demande à être remboursée et refuse le renvoi'], ['refus_renvoi', 39312, 'la cliente refuse le renvoi par écrit'],
    ] as const) {
      it(`P3-T64 variante : ${pourquoi} : T4 comme avant, aucun renvoi, aucun appel d'écriture Shopify`, () => {
        const v = variantes[nom]!;
        assert.deepEqual(v.etat, SUR_T4(n));
        assert.deepEqual(v.p.manquements, []);
        assert.ok(!v.m.journalAppels.some((a) => a.outil === 'creerRenvoi'));
      });
    }
    it('P3-T64 : l\'équipe ne peut pas poser `oui` (administration seule) : refus reserve_admin, le réglage reste fermé', async () => {
      await H.regler(h, { renvoi_sur_manque_lignes: 'non' });
      await assert.rejects(
        changerReglage(h.db, { auteur: EQUIPE_T64, role: 'equipe', cle: 'renvoi_sur_manque_lignes', valeur: 'oui', confirme: true, panneau: true, verifie: true } as Parameters<typeof changerReglage>[1]),
        (e: unknown) => e instanceof RefusReglage && e.code === 'reserve_admin',
      );
      assert.equal((await h.sql`select valeur from parametres where cle = 'renvoi_sur_manque_lignes'`)[0]!.valeur, 'non');
    });
    it('I : invariants de chaque passage, clés connues', () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(nominal.p!.manquements, []);
    });
    it('P3-T64 : décision article_manquant_renvoi, aucun T4 ni F2, un seul orderCreate, T64 dans le fil, geste préparé par le service', () => {
      assert.deepEqual(nominal.avant, {
        d: ['flux_3:-:article_manquant_renvoi'], e: ['T64'], g: ['renvoi:confirme:attente_expedition_renvoi:service'], t: [], creer: 1,
      });
    });
    it('P3-T64 : colis du renvoi à 40, puis T48 ; geste fait ; un second passage ne fait rien', () => {
      assert.deepEqual(nominal.expedie, { d: ['flux_3:-:article_manquant_renvoi'], e: ['T64', 'T48'], g: ['renvoi:fait:-:service'], t: [], creer: 1 });
      assert.deepEqual(nominal.second, nominal.expedie);
      const j = nominal.m!.journalAppels.filter((a) => a.outil === 'creerRenvoi').length;
      assert.equal(j, 1);
    });
    it('P3-T64 : le texte parti est celui de T64 puis de T48, dans le fil de la cliente, sans date promise ni numéro inventé', () => {
      const envoyes = nominal.m!.envoyes.filter((e) => e.filId === nominal.c!.fil);
      assert.equal(envoyes.length, 2);
      assert.match(envoyes[0]!.texte, /réexpédier l’article manquant/);
      assert.match(envoyes[0]!.texte, /numéro de suivi/);
      assert.ok(!/justificatif|photo/i.test(envoyes[0]!.texte), 'aucune demande de photo ni de justificatif');
      assert.match(envoyes[1]!.texte, /colisprive\.com\/suivi\?n=S/);
      assert.ok(envoyes.every((e) => e.destinataire === nominal.c!.cliente), 'adressé à la cliente seule');
    });
  });

  // Lot V3a (D-V3a, plan auto-validations §5) : constats lus dans les e-mails de Futurlog, par le vrai passage, le faux Futurlog et le faux Shopify des gestes ; réglages par
  // changerReglage (administration, panneau). Le ticket F7 est réel (créé par le passage) : P6-AF et ses variantes tournent ici. Le ticket F2 l'est aussi depuis le lot
  // « parcours restants » (pièce servie par le faux Gmail, clic « Valider ») : P7-AF tourne de bout en bout ; le magasin garde sa preuve propre (store/constats-lus.test.ts). Jour ouvré d'hiver : mercredi 2031-02-05.
  describe('P6-AF : constat lu « adresse modifiée » (ticket F7)', () => {
    const FORMULE = 'Futurlog a bien modifie votre adresse de livraison';
    const SEPARATEUR = 'Historique de la demande ci-dessous';
    const RECU = { formules_futurlog_adresse_modifiee: FORMULE, futurlog_separateur_historique: SEPARATEUR };
    let n = 39400;
    interface Af { m: Monde; p: Phase; c: Cas; numero: string; ticket: string; geste: number }
    const etatAdresse = async (a: Af) => ({
      g: (await h.sql`select etat, etape, detail, constat, constat_par from gestes where commande = ${a.numero} order by id`).map((x) => `${x.etat}:${x.etape ?? '-'}:${x.detail ?? '-'}:${x.constat ?? '-'}:${x.constat_par ?? '-'}`),
      e: (await envoisDu(h, a.c.fil)).map((x) => x.code_message),
      mail: (await h.sql`select statut from mails_futurlog where ticket_futurlog = ${a.ticket} order by id`).map((x) => x.statut),
      aLire: (await h.sql`select count(*)::int as n from decisions where motif = 'mail_futurlog_a_lire' and fil_id = ${a.c.fil}`)[0]!.n as number,
      lus: (await h.sql`select motif, route from decisions where message_gmail like 'ticket:%:mail:%' and fil_id = ${a.c.fil} and motif like 'constat_lu_%' order by id`).map((x) => `${x.route}:${x.motif}`),
      appels: a.m.journalAppels.filter((x) => x.outil === 'creerTicket' && x.objet === a.numero).length,
    });
    // Mail de Futurlog : la phrase relevée AVANT le séparateur de l'historique, qui recopie ensuite un texte (jamais lu comme une phrase).
    const mailConstat = (a: Af, id: string, phrase: string, historique = '') => ecrireMailFuturlog(a.m, `${id}a0000000000f00a`, id, a.ticket, `${phrase}\nVotre demande (${a.ticket}) a été mise à jour.\n${SEPARATEUR}\n${historique}`);
    // Monte un dossier de changement d'adresse jusqu'à l'attente de Futurlog : la fiche attend la saisie, la cliente change l'adresse dans Shopify, F7 créé.
    async function monter(): Promise<Af> {
      const numero = `#${++n}`;
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      const p = phase(h, m);
      const cliente = `valid-af-${n}@exemple.test`;
      const texte = `Bonjour, je voudrais modifier l'adresse de livraison de ma commande ${n} : 2 rue Fictive, 75002 Paris.`;
      const c: Cas = { fil: `af${n}000000000b006`, cliente, id: `vaf${n}`, texte, sortie: classement({ intention: 'modification', numero: String(n), passages: [texte] }),
        commande: commande(numero, cliente, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }), expedition: { numero, etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] } };
      H.boutiqueGestes(m, numero, {});
      poser(m, c);
      await p.passer(11);
      await p.passer(19);
      m.boutique.get(numero)!.adresse = { ...m.boutique.get(numero)!.adresse, address1: '2 rue Imaginaire', zip: '99002' };
      await p.passer(11);
      const [t] = await h.sql`select ticket_futurlog from tickets where commande = ${numero} and code_action = 'F7'`;
      assert.ok(t?.ticket_futurlog, `ticket F7 de ${numero}`);
      const [g] = await h.sql`select id from gestes where commande = ${numero}`;
      return { m, p, c, numero, ticket: t.ticket_futurlog as string, geste: g!.id as number };
    }
    const comptes = async (a: Af) => (await h.sql`select comptes from passages order by id desc limit 1`)[0]!.comptes as Record<string, number>;
    before(async () => {
      await h.horloge.aller(new Date('2031-02-05T06:00:00Z'));
    });

    it('ouvert : la phrase avant le séparateur fait le constat à la place d\'une personne (service), T58 part avec le transporteur relu, sans clic ; un second passage ne fait rien', async () => {
      const m = (await toutAutomatique(h, { ...RECU, constat_lu_futurlog: 'oui' })).manquantes;
      assert.deepEqual(m, []);
      const a = await monter();
      assert.deepEqual((await etatAdresse(a)).g, ['attente_futurlog:attente_constat_f7:-:-:-']);
      mailConstat(a, 'af1', FORMULE);
      await a.p.passer(19);
      const apres = await etatAdresse(a);
      assert.deepEqual(apres.mail, ['adresse_modifiee']);
      assert.deepEqual(apres.g, ['confirme:attente_transporteur:-:futurlog_fait:service']);
      assert.deepEqual(apres.lus, ['aucune_action:constat_lu_adresse_constatee']);
      assert.equal(apres.aLire, 0, 'aucune exception : le service a fait le constat');
      assert.deepEqual(apres.e, []);
      const e6 = a.m.expeditions.find((x) => x.numero === a.numero)!;
      e6.colis.push({ transporteur: 'CPR_72A', numeroSuivi: `S${n}`, urlSuivi: null, dateExpedition: null, etat: null, codeEtat: 30, lignes: null });
      e6.codeEtat = 30;
      await a.p.passer(11);
      await a.p.passer(19);
      const fin = await etatAdresse(a);
      assert.deepEqual(fin.g, ['fait:-:-:futurlog_fait:service']);
      assert.deepEqual(fin.e, ['T58']);
      assert.deepEqual((await h.sql`select transporteur from envois where fil_id = ${a.c.fil} and code_message = 'T58'`).map((x) => x.transporteur), ['CPR_72A']);
      assert.equal(fin.appels, 1, 'un seul ticket F7');
      await a.p.passer(11);
      assert.deepEqual(await etatAdresse(a), fin);
      assert.deepEqual(a.p.manquements, []);
    });

    it('réglage coupé : une exception mail_futurlog_a_lire dès le rattachement, le compte constat_lu_aurait_adresse_modifiee, aucun constat, rien au second passage', async () => {
      await toutAutomatique(h, { ...RECU, constat_lu_futurlog: 'non' });
      const a = await monter();
      mailConstat(a, 'af2', FORMULE);
      await a.p.passer(19);
      const apres = await etatAdresse(a);
      assert.deepEqual([apres.mail, apres.aLire, apres.lus], [['adresse_modifiee'], 1, []]);
      assert.deepEqual(apres.g, ['attente_futurlog:attente_constat_f7:-:-:-']);
      assert.equal((await comptes(a))['constat_lu_aurait_adresse_modifiee'], 1);
      await a.p.passer(11);
      await a.p.passer(19);
      assert.deepEqual(await etatAdresse(a), apres);
      assert.deepEqual(a.p.manquements, []);
    });

    it('passage planifié repassé en ombre après le ticket : même issue que coupé (le réglage ouvert ne suffit pas), le mail reste à lire', async () => {
      await toutAutomatique(h, { ...RECU, constat_lu_futurlog: 'oui' });
      const a = await monter();
      await H.regler(h, { mode_cron: 'ombre' });
      mailConstat(a, 'af3', FORMULE);
      await a.p.passer(19);
      const apres = await etatAdresse(a);
      assert.deepEqual([apres.mail, apres.aLire, apres.lus], [['adresse_modifiee'], 1, []]);
      assert.deepEqual(apres.g, ['attente_futurlog:attente_constat_f7:-:-:-']);
      assert.equal((await comptes(a))['constat_lu_aurait_adresse_modifiee'], 1);
      assert.deepEqual(a.p.manquements, []);
    });

    it('ouverture tardive : mail arrivé réglage coupé, réglage ouvert ensuite : aucun constat, la réponse reste à lire (jamais rejouée)', async () => {
      await toutAutomatique(h, { ...RECU, constat_lu_futurlog: 'non' });
      const a = await monter();
      mailConstat(a, 'af4', FORMULE);
      await a.p.passer(19);
      await H.regler(h, { constat_lu_futurlog: 'oui' });
      await a.p.passer(11);
      await a.p.passer(19);
      const apres = await etatAdresse(a);
      assert.deepEqual([apres.mail, apres.aLire, apres.lus], [['adresse_modifiee'], 1, []]);
      assert.deepEqual(apres.g, ['attente_futurlog:attente_constat_f7:-:-:-']);
      assert.deepEqual(a.p.manquements, []);
    });

    it('équipe : le clic « Futurlog l\'a fait » après le constat lu n\'écrit rien de plus (la fiche attend déjà le transporteur), T58 ne part qu\'une fois', async () => {
      await toutAutomatique(h, { ...RECU, constat_lu_futurlog: 'oui' });
      const a = await monter();
      mailConstat(a, 'af5', FORMULE);
      await a.p.passer(19);
      const avant = await etatAdresse(a);
      assert.deepEqual(avant.g, ['confirme:attente_transporteur:-:futurlog_fait:service']);
      const cible = await H.cliquer(h, a.m, 'constaterAction', { id: String(a.geste), constat: 'futurlog_fait', retour: '/remboursements' });
      assert.equal(cible, '/remboursements?action=sans_suite', 'constat déjà posé par le service : le clic n\'est pas pris pour un premier constat');
      assert.deepEqual(await etatAdresse(a), avant);
      assert.deepEqual(a.p.manquements, []);
    });

    it('la même phrase recopiée après le séparateur (historique cité) ne vaut rien : « autre », exception à lire, aucun constat', async () => {
      await toutAutomatique(h, { ...RECU, constat_lu_futurlog: 'oui' });
      const a = await monter();
      mailConstat(a, 'af6', 'Votre demande est en cours de traitement.', `Le client a écrit : ${FORMULE}`);
      await a.p.passer(19);
      const apres = await etatAdresse(a);
      assert.deepEqual([apres.mail, apres.aLire, apres.lus], [['autre'], 1, []]);
      assert.deepEqual(apres.g, ['attente_futurlog:attente_constat_f7:-:-:-']);
      assert.deepEqual(a.p.manquements, []);
    });
  });

  // P7-AF (lot V3a) : constats lus sur un ticket F2 réel, créé par le clic « Valider » d'une personne (jusquAF2) ; la mécanique est aussi prouvée au niveau du magasin
  // (store/constats-lus.test.ts : renvoi préparé par le service du constat, T47 de core/gestes.ts reponseDuRenvoi, clé de consommation, ouverture tardive, clic après le constat).
  const MAIL_F2 = (ticket: string) => `Futurlog reconnait une erreur de preparation\nVotre demande (${ticket}) a été mise à jour.\nHistorique de la demande ci-dessous\n`;
  // Le premier mail rattaché d'un ticket est l'accusé de Futurlog (revue de la vague 3, store/constats-lus.ts) : une phrase de constat sur lui reste à l'équipe ; elle ne se lit que sur un mail postérieur.
  const ACCUSE_F2 = (m: Monde, fil: string, id: string, ticket: string) => ecrireMailFuturlog(m, fil, id, ticket, `Votre demande (${ticket}) a été reçue.\nHistorique de la demande ci-dessous\n`, Date.now() - 60_000);
  const RECU_F2 = { formules_futurlog_erreur_reconnue: 'Futurlog reconnait une erreur de preparation', futurlog_separateur_historique: 'Historique de la demande ci-dessous' };
  const etatF2 = async (m: Monde, c: Course, ticket: string) => ({
    e: (await envoisDu(h, c.p3.fil)).map((x) => x.code_message),
    g: (await h.sql`select type, etat, etape, prepare_par from gestes where commande = ${c.p3.commande!.numero} order by id`).map((x) => `${x.type}:${x.etat}:${x.etape ?? '-'}:${x.prepare_par ?? '-'}`),
    mail: (await h.sql`select statut from mails_futurlog where ticket_futurlog = ${ticket} order by id`).map((x) => x.statut),
    aLire: (await h.sql`select count(*)::int as n from decisions where motif = 'mail_futurlog_a_lire' and message_gmail like ${`ticket:%`} and dossier_id = (select dossier_id from dossiers_fils where fil_id = ${c.p3.fil})`)[0]!.n as number,
    lus: (await h.sql`select motif from decisions where message_gmail like 'ticket:%:mail:%' and fil_id = ${c.p3.fil} and motif like 'constat_lu_%' order by id`).map((x) => x.motif),
    creer: m.journalAppels.filter((x) => x.outil === 'creerRenvoi' && x.objet === c.p3.commande!.numero).length,
  });
  it('P7-AF ouvert, avec F2 : constat lu « erreur reconnue », renvoi préparé par le service du constat, un orderCreate, T47, rien au second passage', async () => {
    await toutAutomatique(h, { ...RECU_F2, constat_lu_futurlog: 'oui', geste_renvoi: 'auto' });
    const { m, c, ticket } = await jusquAF2('e1', 388);
    assert.ok(ticket, 'ticket F2 créé');
    ACCUSE_F2(m, 'e1a0000000000f00a', 'e1x0', ticket);
    ecrireMailFuturlog(m, 'e1a0000000000f00a', 'e1x1', ticket, MAIL_F2(ticket));
    await c.p.passer(19);
    const apres = await etatF2(m, c, ticket);
    assert.deepEqual(apres.mail.at(-1), 'erreur_reconnue');
    assert.equal(apres.mail.length, 2, 'l\'accusé, puis le constat');
    assert.deepEqual(apres.lus, ['constat_lu_renvoi_prepare']);
    assert.deepEqual(apres.e, ['T4', 'T5', 'T47']);
    assert.equal(apres.creer, 1);
    assert.deepEqual(apres.g, ['renvoi:confirme:attente_expedition_renvoi:service_constat_futurlog']);
    await c.p.passer(11);
    await c.p.passer(19);
    assert.deepEqual(await etatF2(m, c, ticket), apres, 'un second passage ne fait rien de plus');
    assert.deepEqual(c.p.manquements, []);
  });
  it('P7-AF coupé, avec F2 : une exception mail_futurlog_a_lire dès le rattachement, aucun renvoi, aucune réponse de plus, rien au second passage', async () => {
    await toutAutomatique(h, { ...RECU_F2, constat_lu_futurlog: 'non' });
    const { m, c, ticket } = await jusquAF2('e2', 389);
    assert.ok(ticket, 'ticket F2 créé');
    ecrireMailFuturlog(m, 'e2a0000000000f00a', 'e2x1', ticket, MAIL_F2(ticket));
    await c.p.passer(19);
    const apres = await etatF2(m, c, ticket);
    assert.deepEqual([apres.mail, apres.lus, apres.aLire, apres.e, apres.g, apres.creer], [['erreur_reconnue'], [], 1, ['T4', 'T5'], [], 0]);
    await c.p.passer(11);
    await c.p.passer(19);
    assert.deepEqual(await etatF2(m, c, ticket), apres);
    assert.deepEqual(c.p.manquements, []);
  });
  it('P7-AF ouverture tardive, avec F2 : mail arrivé coupé, réglage ouvert ensuite, aucun renvoi, la réponse reste à lire (jamais rejouée)', async () => {
    await toutAutomatique(h, { ...RECU_F2, constat_lu_futurlog: 'non' });
    const { m, c, ticket } = await jusquAF2('e3', 387);
    assert.ok(ticket, 'ticket F2 créé');
    ecrireMailFuturlog(m, 'e3a0000000000f00a', 'e3x1', ticket, MAIL_F2(ticket));
    await c.p.passer(19);
    const avant = await etatF2(m, c, ticket);
    await H.regler(h, { constat_lu_futurlog: 'oui' });
    await c.p.passer(11);
    await c.p.passer(19);
    assert.deepEqual(await etatF2(m, c, ticket), avant);
    assert.deepEqual([avant.aLire, avant.creer, avant.g], [1, 0, []]);
    assert.deepEqual(c.p.manquements, []);
  });
  it('P7-AF équipe, avec F2 : le clic « Futurlog reconnaît l\'erreur » après le constat lu est refusé deja_ouvert, la fiche à confirmer reste la seule', async () => {
    await toutAutomatique(h, { ...RECU_F2, constat_lu_futurlog: 'oui', geste_renvoi: 'confirme' });
    const { m, c, ticket } = await jusquAF2('e4', 386);
    assert.ok(ticket, 'ticket F2 créé');
    ACCUSE_F2(m, 'e4a0000000000f00a', 'e4x0', ticket);
    ecrireMailFuturlog(m, 'e4a0000000000f00a', 'e4x1', ticket, MAIL_F2(ticket));
    await c.p.passer(19);
    const avant = await etatF2(m, c, ticket);
    assert.deepEqual([avant.g, avant.creer], [['renvoi:a_confirmer:ordercreate:service_constat_futurlog'], 0]);
    const dossier = (await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.p3.fil}`)[0]!.dossier_id as number;
    const cible = await H.cliquer(h, m, 'preparerRenvoiAction', { dossier: String(dossier), confirme: 'oui', constat: 'futurlog_reconnait_erreur', sku: 'PF0001', quantite: '1' });
    assert.match(cible, /^refus Un renvoi ou une autre action est déjà ouvert/);
    assert.deepEqual(await etatF2(m, c, ticket), avant);
    assert.deepEqual(c.p.manquements, []);
  });
  // Flux 3 jusqu'au bout (revue de la vague 3, B-P3-T48) : après le constat lu, Futurlog expédie le renvoi (état 40, lien conforme) ; T48 une fois, geste fait,
  // F2 levé par T48 (renvoi_expedie), réclamation levée, puis le dossier est clos à J+31 après le message d'une autre cliente. Aucun orderCreate de plus.
  // Part au début d'un hiver neuf : J+31 ne doit pas passer fin mars (creneauSuivant compte en heure d'hiver).
  it('P7-AF ouvert, avec F2, jusqu\'au bout : colis du renvoi à 40, T48 une fois, F2 levé (renvoi_expedie), réclamation levée, dossier clos à J+31', async () => {
    await h.horloge.aller(new Date('2032-11-02T06:00:00Z'));
    await toutAutomatique(h, { ...RECU_F2, constat_lu_futurlog: 'oui', geste_renvoi: 'auto' });
    const { m, c, ticket } = await jusquAF2('e5', 385);
    assert.ok(ticket, 'ticket F2 créé');
    ACCUSE_F2(m, 'e5a0000000000f00a', 'e5x0', ticket);
    ecrireMailFuturlog(m, 'e5a0000000000f00a', 'e5x1', ticket, MAIL_F2(ticket));
    await c.p.passer(19);
    assert.deepEqual((await etatF2(m, c, ticket)).g, ['renvoi:confirme:attente_expedition_renvoi:service_constat_futurlog']);
    const renvoi = m.boutique.get(c.p3.commande!.numero)!.renvois[0]?.numero;
    assert.ok(renvoi, 'le renvoi du constat existe dans la boutique fictive');
    m.expeditions.push(expedition(renvoi, 40, { expedieLe: new Date(), urlSuivi: `https://colisprive.com/suivi?n=S${renvoi.slice(1)}` }));
    await c.p.passer(11);
    const fin = await etatF2(m, c, ticket);
    assert.deepEqual(fin.e, ['T4', 'T5', 'T47', 'T48'], 'T48 une fois');
    assert.deepEqual(fin.g, ['renvoi:fait:-:service_constat_futurlog']);
    assert.equal(fin.creer, 1);
    const [f2] = await h.sql`select statut, detail from tickets where commande = ${c.p3.commande!.numero} and code_action = 'F2'`;
    assert.deepEqual([f2!.statut, f2!.detail], ['leve', 'renvoi_expedie'], 'F2 levé par T48');
    const dossierId = (await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.p3.fil}`)[0]!.dossier_id as number;
    assert.equal((await h.sql`select reclamation_depuis from conversations where dossier_id = ${dossierId}`)[0]!.reclamation_depuis, null, 'réclamation levée');
    await c.p.passer(19);
    assert.deepEqual(await etatF2(m, c, ticket), fin, 'un passage de plus ne rejoue rien');
    await h.horloge.avancer(31 * JOUR_MS);
    const autre = 'Bonjour, où est ma commande 38899 ? Merci';
    poser(m, { fil: 'e5a0000000000f0ff', cliente: 'af-autre@exemple.test', id: 'e5z38899', texte: autre, sortie: classement({ intention: 'suivi_colis', numero: '38899', passages: [autre] }),
      commande: commande('#38899', 'af-autre@exemple.test'), expedition: expedition('#38899', 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
    await c.p.passer(11);
    assert.ok((await h.sql`select clos_le from dossiers where id = ${dossierId}`)[0]!.clos_le !== null, 'dossier clos à J+31');
    assert.deepEqual(c.p.manquements, []);
  });

  it('P7-AF ouvert, avec F2, la phrase de constat est sur l\'accusé (premier mail du ticket, qui peut reprendre le texte de la cliente) : exception constat_lu_impossible, aucun renvoi, rien au second passage', async () => {
    await toutAutomatique(h, { ...RECU_F2, constat_lu_futurlog: 'oui', geste_renvoi: 'auto' });
    const { m, c, ticket } = await jusquAF2('e6', 384);
    assert.ok(ticket, 'ticket F2 créé');
    ecrireMailFuturlog(m, 'e6a0000000000f00a', 'e6x1', ticket, MAIL_F2(ticket));
    await c.p.passer(19);
    const apres = await etatF2(m, c, ticket);
    assert.deepEqual([apres.mail, apres.lus, apres.e, apres.g, apres.creer], [['erreur_reconnue'], ['constat_lu_impossible'], ['T4', 'T5'], [], 0]);
    await c.p.passer(11);
    await c.p.passer(19);
    assert.deepEqual(await etatF2(m, c, ticket), apres);
    assert.deepEqual(c.p.manquements, []);
  });
  bilanFinalDesPhases(MOTIFS_PREVUS_VALIDATIONS);
  aucunTodoDevenuVert();
});
