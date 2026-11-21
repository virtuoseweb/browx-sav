// Parcours des validations (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot validations seul) : P3 (erreur de préparation, T4,
// photos, fiche), P6 en défaut (changement d'adresse coupé). Phases D0 puis A (D-H6). D et I hors todo ; F en todo VALIDATIONS. Les courses qui
// exigent le faux Shopify des gestes et les clics : P7 et P6 en A verts, P4b et P5b en todo VALIDATIONS, ruptures nommées.
// Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLUX } from '../../store/db.ts';
import * as H from './harnais.test.ts';
import {
  JOUR_MS, aFaire, aucunTodoDevenuVert, baseDuHarnais, classement, commande, expedition, monde, phase, photo, poser, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

interface Course { p: Phase; p3: Cas; p6: Cas }
async function jouer(h: BaseHarnais, m: Monde, ph: string, n: number, avecP6: boolean, manqueUnique = false): Promise<Course> {
  const p = phase(h, m);
  const c3 = `valid-${ph}-3@exemple.test`;
  const t3 = `Bonjour, j'ai reçu un mauvais produit dans ma commande ${n}03.`;
  const p3: Cas = {
    fil: `${ph}b000000000b003`, cliente: c3, id: `v${ph}3`, texte: t3, sortie: classement({ intention: 'erreur_preparation', numero: `${n}03`, passages: [t3] }),
    commande: commande(`#${n}03`, c3), expedition: expedition(`#${n}03`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }),
  };
  // Variante service : la commande compte deux articles, le colis un seul (manque unique lu dans les lignes Futurlog).
  if (manqueUnique) p3.expedition = { ...p3.expedition!, lignesCommande: [{ codeProduit: 'PF0001', quantite: 1 }, { codeProduit: 'PF0002', quantite: 1 }] };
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
  await p.passer(16);
  await p.passer(11);
  return { p, p3, p6 };
}

const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`];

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

  describe('A : tout automatique, avec les clés du lot validations', () => {
    let a: Course;
    let service: Course;
    let manquantes: string[];
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, {
        ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])), validation_preuves: 'service', constat_lu_futurlog: 'oui', perte_choix_cliente: 'oui',
      })).manquantes;
      a = await jouer(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'a1', 391, false);
      service = await jouer(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'a3', 393, false, true);
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(a.p.manquements, []);
    });
    aFaire('VALIDATIONS', 'P3 F : une T4, puis les photos ouvrent une fiche de validation, aucune réponse de plus (ruptures, dans l\'ordre : 1, clés du lot validations V1 absentes, validation_preuves, constat_lu_futurlog et perte_choix_cliente refusées cle_inconnue ; 2, commande_incomplete_r10, jobs/entree.ts:884-885 ; 3, r10 levé à la main, sonde du 2026-11-21 avec les lignes Futurlog de la fixture : T4 part, puis les photos restent piece_jointe_inattendue, jobs/passage.ts ne rendant pas l\'attente T4 au routeur, stocke.conversation, L5-PASSAGE-STOCKE, livré depuis par le lot L5 : rupture 3 à resonder une fois la 1 levée, VALIDATIONS-P3-RESONDER)', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual((await envoisDu(h, a.p3.fil)).map((x) => x.code_message), ['T4']);
      assert.equal((await h.sql`select count(*)::int as n from validations_dossier v join dossiers_fils f on f.dossier_id = v.dossier_id where f.fil_id = ${a.p3.fil}`)[0]!.n, 1);
    });
    const filDe = async (c: Cas) => ({
      e: (await envoisDu(h, c.fil)).map((x) => x.code_message),
      v: (await h.sql`select code_action, auteur, statut from validations_dossier where fil_id = ${c.fil}`).map((x) => `${x.code_action}:${x.auteur}:${x.statut}`),
      t: (await h.sql`select code_action, statut from tickets where commande = ${c.commande!.numero}`).map((x) => `${x.code_action}:${x.statut}`),
    });
    aFaire('VALIDATIONS', 'P3 F, variante service : manque unique dans les lignes Futurlog, pièces conformes, aucune validation cliquée : fiche validée par le service, F2 levé, T4, T5, T47, T48 (ruptures : les trois de P3 F ; sonde du 2026-11-21 : commande_incomplete_r10 puis piece_jointe_inattendue, aucune réponse)', async () => {
      assert.deepEqual(await filDe(service.p3), { e: ['T4', 'T5', 'T47', 'T48'], v: ['F2:service:validee'], t: ['F2:leve'] });
    });
    aFaire('VALIDATIONS', 'P3 F, variante sans manque : lignes Futurlog complètes, T4 puis fiche humaine à traiter, aucune validation du service, aucune autre réponse (ruptures : les trois de P3 F ; sonde du 2026-11-21 : commande_incomplete_r10 puis piece_jointe_inattendue, aucune T4)', async () => {
      const f = await filDe(a.p3);
      assert.deepEqual([f.e, f.v.filter((x) => x.includes(':service:'))], [['T4'], []]);
      assert.ok((await photo(h)).aTraiter.some((x) => x.filId === a.p3.fil));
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
      r.clic7 = await H.cliquer(h, m, 'preparerRenvoiAction', { dossier: String(await dossierDe(p7)), confirme: 'oui', constat: 'futurlog_reconnait_erreur', sku_1: 'PF0001', quantite_1: '1' });
      r.clic4 = await H.cliquer(h, m, 'preparerRenvoiAction', { dossier: String(await dossierDe(p4)), confirme: 'oui', constat: 'perte_confirmee', sku_1: 'PF0001', quantite_1: '1' });
      const merci = 'Merci beaucoup !';
      m.classements.push({ texte: merci, sortie: classement({ intention: 'sans_demande', numero: null, passages: [merci] }) });
      const m5 = m.fils.get(p5.fil)!.messages[0]!;
      m.ecrireMessage(p5.fil, { ...m5, id: 'va25r', date: Date.now(), texte: merci, entetes: { ...m5.entetes, 'message-id': '<va25r@exemple.test>' } });
      await p.passer(16);
      r.second = await etat();
      m.expeditions.find((x) => x.numero === '#39205')!.codeEtat = 6;
      await p.passer(11);
      await p.passer(16);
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
      await p.passer(16);
      r.attente = await etat();
      const e6 = m.expeditions.find((x) => x.numero === '#39206')!;
      e6.colis.push({ transporteur: 'CPR_72A', numeroSuivi: 'S39206', urlSuivi: null, dateExpedition: null, etat: null, codeEtat: 30, lignes: null });
      e6.codeEtat = 30;
      await p.passer(11);
      await p.passer(16);
      r.cinquieme = await etat();
      r.annules4 = (await h.sql`select code_message, detail from envois where fil_id = ${p4.fil} and statut = 'annule' order by id`).map((x) => `${x.code_message}:${x.detail}`);
      r.t58 = (await h.sql`select transporteur from envois where fil_id = ${p6.fil} and code_message = 'T58'`).map((x) => x.transporteur);
      r.fuite6 = (await h.sql`select t from (select d::text as t from decisions d union all select f::text from fils f union all select o::text from dossiers o
        union all select k::text from tickets k union all select g::text from gestes g union all select e::text from envois e) x where t like '%rue Fictive%' or t like '%rue Imaginaire%'`).length;
      r.manquements = p.manquements;
      r.geste7 = (await h.sql`select id from gestes where commande = '#39207'`)[0]?.id ?? null;
      r.journal = m.journalAppels.filter((x) => ['creerRenvoi', 'annuler', 'rembourser', 'creerTicket', 'envoyer', 'chercherRenvoi'].includes(x.outil)).map((x) => `${x.outil}:${x.objet}`);
    });
    type Etat = Record<string, { d: string[]; e: string[]; g: string[]; t: string[] }>;
    const de = (k: string) => r[k] as Etat;
    const appels = (outil: string, n: string) => (r.journal as string[]).filter((x) => x === `${outil}:${n}`).length;
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(r.manquements, []);
    });
    it('P7 A : erreur de préparation, constat d\'une personne : renvoi relu puis créé une fois, T47, puis T48 à l\'expédition du renvoi, geste fait', () => {
      assert.match(r.clic7 as string, /^\/dossiers\/\d+\?action=renvoi_prepare_auto$/);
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
      assert.deepEqual(de('troisieme')['#39206']!.g, ['adresse:confirme:ticket_f7:-']);
      assert.deepEqual(de('troisieme')['#39206']!.t, []);
      assert.deepEqual(de('quatrieme')['#39206']!.g, ['adresse:attente_futurlog:attente_constat_f7:-']);
      assert.deepEqual(de('quatrieme')['#39206']!.t, ['F7:cree']);
      assert.equal(r.clic6, '/remboursements?action=constat');
      assert.deepEqual(de('attente')['#39206']!.g, ['adresse:confirme:attente_transporteur:-']);
      assert.deepEqual(de('attente')['#39206']!.e, []);
      assert.deepEqual(de('cinquieme')['#39206'], { d: ['exception:-:intention_modification_sans_flux'], e: ['T58'], g: ['adresse:fait:-:-'], t: ['F7:cree'] });
      assert.equal(appels('creerTicket', '#39206'), 1);
      assert.deepEqual(r.t58, ['CPR_72A']);
      assert.equal(r.fuite6, 0);
    });
    aFaire('VALIDATIONS', 'P4b F : perte confirmée constatée, renvoi créé une fois, T47 puis T48 dans le fil du T2, geste fait (ruptures : 1, T47 et T48 annulées conversation_sujet_pris, le sujet du dossier étant déjà pris par le T2 de la même décision ; 2, d\'où une exception ticket_ouvert_email_a_faire à chaque ligne annulée, le ticket F1 étant sur la décision)', async () => {
      assert.match(r.clic4 as string, /^\/dossiers\/\d+\?action=renvoi_prepare_auto$/);
      assert.equal(appels('creerRenvoi', '#39204'), 1);
      assert.deepEqual(r.annules4, []);
      assert.deepEqual(de('cinquieme')['#39204'], { d: ['flux_1_C:T2:colis_immobile_reclamation'], e: ['T2', 'T47', 'T48'], g: ['renvoi:fait:-:-'], t: ['F1:cree'] });
    });
    aFaire('VALIDATIONS', 'P5b F : « Merci » après T54 ne reçoit aucune réponse ni exception, l\'annulation et le remboursement faits une fois, T53 part (ruptures : 1, le « Merci » sans demande lève reponse_apres_modele, core/route.ts:856 ; 2, T53 annulée envoi_annule_nouveau_message, le nouveau message de la cliente coupant la réponse du geste ; V5)', async () => {
      assert.equal(appels('annuler', '#39205'), 1);
      assert.equal(appels('rembourser', '#39205'), 1);
      assert.deepEqual(de('cinquieme')['#39205'], { d: ['exception:-:intention_annulation_sans_flux'], e: ['T54', 'T53'], g: ['annulation:fait:-:-'], t: ['F6:cree'] });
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
  aFaire('VALIDATIONS', 'P4 complet : livré non reçu sans n°, T6, réponse avec n°, T7, attestation, fiche F3, clic « Valider », un seul F3 sans e-mail à la cliente (aucune T8), mail de décision de Futurlog en exception visible, pas clos (ruptures, dans l\'ordre : 1, le faux Gmail du harnais ne sert aucune pièce, MessageGmail.pieces absent et lirePieceGmail indisponible, le clic est refusé piece_introuvable, L5-LECTURE-PIECES-HARNAIS ; 2, mail de décision sur F3 jamais joué tant que 1 tient)', async () => {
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
    await p.passer(16);
    repondre(m, c, 'a', 'Voici l\'attestation de non-réception signée.', 'livre_non_recu', null, true);
    await p.passer(11);
    const { dossier, fiche } = await ficheEtDossier(c.fil);
    assert.deepEqual(fiche && [fiche.code, fiche.commande], ['F3', '#39404']);
    const piece = m.fils.get(c.fil)!.messages.at(-1)!;
    const cible = await H.cliquer(h, m, 'valider', {
      dossier: String(dossier), fil: c.fil, confirme: 'oui', vu: await valeurEmpreinte(fiche!.messageVu), cite: '',
      date_livraison: new Date(Date.now() - 2 * JOUR_MS).toISOString().slice(0, 10), signature_livraison: 'sans signature', piece: `${await valeurEmpreinte(piece.id)}/r`,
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
    await p.passer(16);
    assert.ok((await photo(h)).aTraiter.some((x) => x.filId === c.fil && x.motif === 'mail_futurlog_a_lire'), 'mail de décision à lire');
    assert.equal((await h.sql`select clos_le from dossiers where id = ${dossier}`)[0]!.clos_le, null);
    assert.deepEqual(p.manquements, []);
  });
  aFaire('VALIDATIONS', 'P3 jusqu\'à F2 : erreur de préparation, T4, photos, fiche F2, clic « Valider », un seul F2, T5 (ruptures, dans l\'ordre : 1, commande_incomplete_r10, jobs/entree.ts commandeLue pose commandeIncomplete et articleRecuEgalLigneCommandee en dur, aucune T4 ni fiche ; 2, le faux Gmail du harnais ne sert aucune pièce, le clic serait refusé piece_introuvable, L5-LECTURE-PIECES-HARNAIS)', async () => {
    await h.horloge.aller(new Date('2029-11-06T06:00:00Z'));
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const c = await jouer(h, m, 'b8', 398, false);
    assert.deepEqual((await envoisDu(h, c.p3.fil)).map((x) => x.code_message), ['T4']);
    const { dossier, fiche } = await ficheEtDossier(c.p3.fil);
    assert.deepEqual(fiche && fiche.code, 'F2');
    const msgs = m.fils.get(c.p3.fil)!.messages;
    const cible = await H.cliquer(h, m, 'valider', {
      dossier: String(dossier), fil: c.p3.fil, confirme: 'oui', vu: await valeurEmpreinte(fiche!.messageVu), cite: await valeurEmpreinte(msgs[0]!.id),
      sku: 'PF0001', quantite: '1', piece: `${await valeurEmpreinte(msgs.at(-1)!.id)}/r`,
    });
    assert.equal(cible, `/dossiers/${dossier}?validation=lancee`);
    await c.p.dispatchs();
    assert.deepEqual([...await h.sql`select code_action from tickets where commande = ${c.p3.commande!.numero}`].map((x) => x.code_action), ['F2']);
    assert.deepEqual((await envoisDu(h, c.p3.fil)).map((x) => x.code_message), ['T4', 'T5']);
    assert.deepEqual(c.p.manquements, []);
  });

  aucunTodoDevenuVert();
});
