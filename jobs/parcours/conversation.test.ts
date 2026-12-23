// Parcours de conversation (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot conversation seul) : P1b, P3b, P4 jusqu'à la fiche,
// P11, P3b par le chemin des lignes (T4 puis fiche F2, R10a et R10b), P3-relance et P12 (panne Gmail au milieu d'un passage, reprise au suivant, rapport). Phases D0
// puis A (D-H6). Par parcours : D, la fin en défaut, I, les invariants, F, la fin en tout automatique ; plus aucun todo CONVERSATION (lot « parcours restants »,
// 2026-11-21). Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLUX } from '../../store/db.ts';
import { derniereDecisionDuFil, ficheDeDecision } from '../../store/validations.ts';
import { depotDossiers, estClos } from '../../store/dossiers.ts';
import { verifierSansDonneeClient } from '../../store/journal-jour.ts';
import { creerInformation } from '../../store/connaissance.ts';
import { codesValides, revenirAuFichier, validerTexteEnVigueur } from '../../store/modeles.ts';
import { empreinteModele, fichierDuModele, lireMd } from '../../core/modeles.ts';
import { changerReglage } from '../../store/reglages.ts';
import { MARQUEUR_ZENDESK } from '../../core/futurlog-mail.ts';
import {
  BOITE, JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, expedition, formulaire, invariants, monde, passer, phase, photo, poser, rapportDuJour, regler, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

type Intention = Parameters<typeof classement>[0]['intention'];
function cas(ph: string, k: string, numero: string | null, intention: Intention, texte: string, etat: number | null = null): Cas {
  const cliente = `conv-${ph}-${k}@exemple.test`;
  return {
    fil: `${ph}c000000000${k}`, cliente, id: `c${ph}${k}`, texte, sortie: classement({ intention, numero, passages: [texte] }),
    commande: numero === null ? undefined : commande(`#${numero}`, cliente),
    expedition: numero === null || etat === null ? undefined : expedition(`#${numero}`, etat, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
}

// Réponse de la cliente dans le même fil, classée par le faux Claude.
// `objet` : objet de la réponse si elle diffère de celui du premier message (une vraie réponse porte « Re: » ; L2-MERCI-SOUS-RE, lot V5).
function repondre(m: Monde, c: Cas, suffixe: string, texte: string, intention: Intention, numero: string | null, pieces = false, objet?: string): void {
  m.classements.push({ texte, sortie: classement({ intention, numero, passages: [texte] }) });
  const premier = m.fils.get(c.fil)!.messages[0]!;
  m.ecrireMessage(c.fil, { ...premier, id: `${c.id}${suffixe}`, date: Date.now(), texte, piecesJointes: pieces, ...(objet === undefined ? {} : { objet }), entetes: { ...premier.entetes, 'message-id': `<${c.id}${suffixe}@exemple.test>` } });
}

interface Course { p: Phase; c: Record<string, Cas> }
// `manque` : P3b par le chemin des lignes (R10a, R10b) : GetOrderErrors lu sans erreur, deux unités commandées et une au colis ; sans lui R10 garde la demande à l'équipe.
async function jouer(h: BaseHarnais, m: Monde, ph: string, n: number, manque = false): Promise<Course> {
  const p = phase(h, m);
  if (manque) m.erreursCommandes = new Set();
  const c = {
    p1b: cas(ph, '01b0', `${n}11`, 'suivi_colis', `Bonjour, où est ma commande ${n}11 ? Merci`, 40),
    p3b: { ...cas(ph, '03b0', `${n}13`, 'erreur_preparation', `Bonjour, la commande ${n}13 contient un mauvais produit, voici les photos.`, 90),
      expedition: { ...expedition(`#${n}13`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }), ...(manque ? { lignesCommande: [{ codeProduit: 'PF0001', quantite: 2 }] } : {}) } },
    p4: cas(ph, '0040', null, 'livre_non_recu', 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu.'),
    p11: cas(ph, '0110', `${n}14`, 'suivi_colis', `Bonjour, où est ma commande ${n}14 ? Merci`, 40),
    // P11 après un modèle d'information (plan : « après BASE ou T1 ») : colis à 40 expédié la veille, en route, lien de suivi conforme : T11. T1 attend un
    // colis pas encore enlevé ; T11 est le modèle d'information du même flux qu'un colis en route reçoit, sans attente ensuite.
    p11i: { ...cas(ph, '011a', `${n}15`, 'suivi_colis', `Bonjour, où est ma commande ${n}15 ? Merci`), expedition: expedition(`#${n}15`, 40, { expedieLe: new Date(Date.now() - JOUR_MS), urlSuivi: `https://colisprive.com/suivi?num=S${n}15` }) },
    // P11 sans objet (lot L5) : même cas que p11i dans un fil sans objet, pour isoler la limite L2-MERCI-SOUS-RE (l'objet entre dans l'unité lue).
    p11v: { ...cas(ph, '011b', `${n}16`, 'suivi_colis', `Bonjour, où est ma commande ${n}16 ? Merci`), objet: '', expedition: expedition(`#${n}16`, 40, { expedieLe: new Date(Date.now() - JOUR_MS), urlSuivi: `https://colisprive.com/suivi?num=S${n}16` }) },
  };
  for (const k of ['p1b', 'p4', 'p11', 'p11i', 'p11v'] as const) poser(m, c[k]);
  poser(m, c.p3b);
  m.joindrePiece(c.p3b.fil, c.p3b.id);
  await p.passer(11);
  // Le texte de la cliente ne cite aucun n° : le classifieur n'en rend aucun (revue du lot L5 : un n° rendu sans être dans le texte est un écart R5).
  repondre(m, c.p1b, 'r', 'Merci, avez-vous des nouvelles de mon colis ?', 'suivi_colis', null);
  const n4 = `${n}04`;
  m.commandes.set(`#${n4}`, commande(`#${n4}`, c.p4.cliente));
  m.expeditions.push(expedition(`#${n4}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
  repondre(m, c.p4, 'r', `Ma commande est la ${n4}.`, 'livre_non_recu', n4);
  await p.passer(19);
  // « Merci » isolés dans leur passage, après les envois des autres parcours (DISJONCTEUR-MERCI : un « merci » classé en preuve invalide ouvre le
  // disjoncteur global, ce qui reporterait les envois du même passage).
  repondre(m, c.p11, 'r', 'Merci beaucoup', 'sans_demande', null);
  repondre(m, c.p11i, 'r', 'Merci beaucoup', 'sans_demande', null, false, `Re: ${m.fils.get(c.p11i.fil)!.messages[0]!.objet}`);
  repondre(m, c.p11v, 'r', 'Merci beaucoup', 'sans_demande', null);
  await p.passer(11);
  // Une autre cliente écrit (sans commande, aucun ticket) : le rattachement fait courir cloreInactifs, seul chemin de clos_le par l'inactivité.
  const t = 'Bonjour, une question sur ma livraison, je n\'ai pas mon numéro sous la main.';
  poser(m, { fil: `${ph}c00000000099d`, cliente: `conv-${ph}-autre@exemple.test`, id: `c${ph}d`, texte: t, sortie: classement({ intention: 'suivi_colis', numero: null, passages: [t] }) });
  await p.passer(19);
  return { p, c };
}

const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`];
const decisionsDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select id, route, code_message, motif from decisions where fil_id = ${fil} order by id`];
const ficheDu = async (h: BaseHarnais, fil: string) => {
  const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${fil}`;
  return d === undefined ? null : ficheDeDecision(await derniereDecisionDuFil(h.db, d.dossier_id as number, fil));
};
const closLe = async (h: BaseHarnais, fil: string) => (await h.sql`select o.clos_le from dossiers o join dossiers_fils f on f.dossier_id = o.id where f.fil_id = ${fil}`)[0]?.clos_le ?? null;

describe('parcours de conversation sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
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
      d = await jouer(h, monde(h, {}), 'd0', 280);
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture', () => {
      assert.deepEqual(d.p.manquements, []);
      assert.deepEqual(d.p.m.envoyes, []);
      assert.deepEqual(d.p.m.tickets, []);
    });
    it('D : chaque message de chaque parcours est décidé une fois, en ombre ; aucune ligne d\'envoi ; chaque exception à traiter', async () => {
      const f = await photo(h);
      for (const c of Object.values(d.c)) {
        const x = await decisionsDu(h, c.fil);
        assert.equal(x.length, c === d.c.p3b ? 1 : 2, c.fil);
        assert.deepEqual(await envoisDu(h, c.fil), []);
        for (const y of x) if (y.route === 'exception') assert.ok(f.aTraiter.some((a) => a.id === y.id), `${c.fil} ${y.motif}`);
      }
    });
    // T6 n'est jamais partie : la conversation n'attend donc pas de n° (pas de reprise du flux 4, `repriseFlux4` faux), et le n° donné en réponse, que le classifieur
    // rend sans que le code le lise dans le texte, est un écart R5 : exception visible chez l'équipe, rien de plus.
    it('P4 D : livré non reçu sans n° : T6 décidée en ombre, la réponse avec n° est une exception visible (ecart_numero_schema_code) ; aucune ligne d\'envoi, aucun ticket, aucun geste', async () => {
      const x = await decisionsDu(h, d.c.p4.fil);
      assert.deepEqual(x.map((y) => [y.route, y.code_message, y.motif]), [['modele_brow_x', 'T6', 'e_mail_a_numero_absent'], ['exception', null, 'ecart_numero_schema_code']]);
      assert.ok((await photo(h)).aTraiter.some((a) => a.id === x[1]!.id), 'visible chez l\'équipe');
      assert.deepEqual(await envoisDu(h, d.c.p4.fil), []);
      assert.deepEqual(d.p.m.tickets.filter((t) => t.commande === `#${280}04`), []);
      assert.ok(!d.p.m.journalAppels.some((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser', 'creerRenvoi', 'gesteCommande'].includes(x.outil)));
    });
  });

  // Revue de l'intégration (2026-11-21) : tout automatique SANS les clés du lot conversation (`cloture_sur_remerciement`, `relance_cliente` absentes,
  // défaut coupé). P11 sans objet : le « merci » après T11 ne clôt rien, l'équipe le voit. T6 sans réponse, texte T27 validé par le verbe de l'écran :
  // aucune T27 ne part, la seconde échéance rend la demande à l'équipe avec une ligne à traiter.
  describe('A0 : tout automatique, clés du lot conversation absentes (défauts coupés)', () => {
    let p: Phase;
    let v: Cas;
    let t6: Cas;
    let manquantes: string[];
    let routeDuMerci: unknown;
    let aTraiterDuMerci: boolean;
    let envoisT6: unknown[];
    let conversationT6: Record<string, unknown> | undefined;
    let aTraiterT6: string[];
    let p1b: Cas;
    let decisionsP1b: Record<string, unknown>[];
    let envoisP1b: unknown[];
    let ticketsP1b: number;
    let brouillonsP1b: string[];
    let aTraiterP1b: string[];
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])))).manquantes;
      // `brouillon` permis : coupée, T66 devient un brouillon Gmail pour l'équipe (jobs/brouillons.ts, suite BROUILLON-T66-COUPEE), jamais un envoi.
      const m = monde(h, { permis: ['envoyer', 'creerTicket', 'brouillon'] });
      p = phase(h, m);
      p1b = cas('a0', '01b0', '27911', 'suivi_colis', 'Bonjour, où est ma commande 27911 ? Merci', 40);
      poser(m, p1b);
      v = { ...cas('a0', '011b', '27916', 'suivi_colis', 'Bonjour, où est ma commande 27916 ? Merci'), objet: '', expedition: expedition('#27916', 40, { expedieLe: new Date(Date.now() - JOUR_MS), urlSuivi: 'https://colisprive.com/suivi?num=S27916' }) };
      t6 = cas('a0', '0270', null, 'livre_non_recu', 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu chez moi.');
      poser(m, v);
      poser(m, t6);
      await p.passer(11);
      // P1b au défaut (revue de la vague 3) : réclamation F1 ouverte, la cliente répond ; reponse_reclamation_en_cours absent = coupé.
      repondre(m, p1b, 'r', 'Merci, avez-vous des nouvelles de mon colis ?', 'suivi_colis', null);
      repondre(m, v, 'r', 'Merci beaucoup', 'sans_demande', null);
      await p.passer(19);
      decisionsP1b = [...await h.sql`select id, route, route_aujourdhui, code_message, motif from decisions where fil_id = ${p1b.fil} order by id`];
      envoisP1b = (await envoisDu(h, p1b.fil)).map((y) => y.code_message);
      brouillonsP1b = m.journalAppels.filter((a) => a.outil === 'brouillon').map((a) => a.objet);
      ticketsP1b = m.tickets.filter((t) => t.commande === p1b.commande!.numero).length;
      aTraiterP1b = (await photo(h)).aTraiter.filter((t) => t.filId === p1b.fil).map((t) => t.motif);
      const x = await decisionsDu(h, v.fil);
      routeDuMerci = (await h.sql`select route_aujourdhui from decisions where id = ${x.at(-1)!.id}`)[0]!.route_aujourdhui;
      aTraiterDuMerci = (await photo(h)).aTraiter.some((t) => t.id === x.at(-1)!.id);
      await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T27', attendue: empreinteModele(lireMd(fichierDuModele('T27'))) });
      for (let i = 0; i < 2; i++) {
        await h.horloge.avancer(7 * JOUR_MS);
        await p.passer(11);
        await p.passer(19);
      }
      envoisT6 = (await envoisDu(h, t6.fil)).map((x) => [x.code_message, x.statut]);
      const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${t6.fil}`;
      conversationT6 = (await h.sql`select etape, attente_de from conversations where dossier_id = ${d!.dossier_id}`)[0];
      aTraiterT6 = (await photo(h)).aTraiter.filter((t) => t.filId === t6.fil).map((t) => t.motif);
      // Un « merci » compté en preuve invalide peut ouvrir un disjoncteur : l'administration le referme par son réglage avant la phase suivante.
      const ouverts = [...await h.sql`select cle from parametres where cle like 'disjoncteur%' and valeur = 'ouvert'`].map((y) => y.cle as string);
      await regler(h, Object.fromEntries(ouverts.map((k) => [k, 'ferme'])));
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(p.manquements, []);
    });
    it('P11 sans objet, défaut coupé : « merci » après T11 à traiter, route du jour autre qu\'aucune_action, aucune clôture', async () => {
      assert.deepEqual((await envoisDu(h, v.fil)).map((y) => y.code_message), ['T11']);
      assert.notEqual(routeDuMerci, 'aucune_action');
      assert.equal(aTraiterDuMerci, true);
      assert.equal(await closLe(h, v.fil), null);
    });
    it('P1b au défaut (reponse_reclamation_en_cours absent) : T66 décidée sur la réclamation F1, route du jour en exception, aucun envoi de T66, aucun ticket neuf, à traiter', () => {
      assert.deepEqual(decisionsP1b.map((y) => [y.code_message, y.motif]), [['T2', 'colis_immobile_reclamation'], ['T66', 'reclamation_en_cours']], JSON.stringify(decisionsP1b));
      assert.equal(decisionsP1b[1]!.route_aujourdhui, 'exception', 'route du jour : coupée par le défaut');
      assert.deepEqual(envoisP1b, ['T2'], 'seule T2 est partie');
      assert.equal(ticketsP1b, 1, 'aucun ticket neuf');
      assert.deepEqual(brouillonsP1b, [p1b.fil], 'T66 coupée : un brouillon pour l\'équipe, sur ce seul fil');
      assert.ok(aTraiterP1b.length > 0, JSON.stringify(aTraiterP1b));
    });
    it('relance_cliente au défaut : T6 sans réponse, aucune T27 aux deux échéances, la demande revient à l\'équipe, à traiter', () => {
      assert.deepEqual(envoisT6, [['T6', 'envoye']]);
      assert.equal(p.m.envoyes.filter((e) => e.filId === t6.fil).length, 1);
      assert.equal(conversationT6?.etape, 'equipe');
      assert.deepEqual(aTraiterT6, ['echeance_sans_reponse']);
    });
  });

  describe('A : tout automatique, avec les clés du lot conversation', () => {
    let a: Course;
    let manquantes: string[];
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, {
        ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])),
        relance_cliente: 'auto', reponse_reclamation_en_cours: 'auto', cloture_sur_remerciement: 'auto', manque_prouve_par_lignes: 'oui', renvoi_sur_manque_lignes: 'non',
        // Le faux Gmail ne sert aucune lecture par l'IA : la pièce est rattachée sans lecture (core/route.ts R2.2), une personne juge sur la fiche.
        lecture_pieces_active: 'non',
      })).manquantes;
      // Le texte de T66 se valide par le verbe de l'écran avant la réponse : porteT66 refuse l'envoi sans lui (reponse_reclamation_non_validee), jamais une porte contournée.
      await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T66', attendue: empreinteModele(lireMd(fichierDuModele('T66'))) });
      a = await jouer(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'a1', 281, true);
      // P4, suite : l'attestation en pièce jointe après T7. Le faux Gmail du harnais ne sert aucune pièce (attachments.get) : la lecture des pièces par
      // l'IA est coupée par son réglage, la pièce demandée est rattachée sans lecture (core/route.ts R2.2), comme avant G4.
      await regler(h, { lecture_pieces_active: 'non' });
      repondre(a.p.m, a.c.p4, 'a', 'Voici l\'attestation de non-réception signée.', 'livre_non_recu', null, true);
      await a.p.passer(19);
    });
    it('I : invariants de chaque passage (jamais deux réponses, réservation avant chaque appel, aucun appel dehors)', () => {
      assert.deepEqual(a.p.manquements, []);
    });
    // P1b (lots L5, V4) : le passage lit la réclamation ouverte et les réglages ; le routeur décide T66, route du jour ouverte par reponse_reclamation_en_cours.
    // Le texte de T66 n'est plus fermé en dur (V4 : MESSAGES_OMBRE_SEULE retiré, H13) : la position réglée suffit, T66 part sous le même réglage que les autres routes
    // du jour ; la porte de T66 est relue à l'appel (jobs/actions.ts porteT66). Le texte reste à faire valider par Brow.X (L2-T66-TEXTE, suivi), sans fermer l'envoi ; elle exige aussi le texte de T66 validé (le test le valide par le verbe de l'écran).
    it('P1b D : réponse sous T2, T66 décidée sur la réclamation F1 lue, route du jour ouverte : T66 envoyée, aucune exception, aucun ticket neuf', async () => {
      assert.deepEqual(manquantes, []);
      const x = await decisionsDu(h, a.c.p1b.fil);
      assert.deepEqual(x.map((y) => [y.route, y.code_message, y.motif]), [
        ['flux_1_C', 'T2', 'colis_immobile_reclamation'], ['flux_1_C', 'T66', 'reclamation_en_cours'],
      ]);
      assert.equal((await h.sql`select route_aujourdhui from decisions where id = ${x[1]!.id}`)[0]!.route_aujourdhui, 'flux_1_C', 'route du jour ouverte : réglage transmis');
      assert.ok(!(await photo(h)).aTraiter.some((t) => t.id === x[1]!.id), 'rien à traiter : T66 envoyée');
    });
    it('P1b F : réponse de la cliente après T2, une T66 par réclamation, aucun ticket neuf, pas clos', async () => {
      assert.deepEqual((await envoisDu(h, a.c.p1b.fil)).map((x) => x.code_message), ['T2', 'T66']);
      assert.equal(a.p.m.tickets.filter((t) => t.commande === a.c.p1b.commande!.numero).length, 1);
      assert.equal(await closLe(h, a.c.p1b.fil), null);
    });
    it('P3b F : photos dès le premier message, un manque prouvé par les lignes : fiche de validation ouverte directement, aucune réponse, aucune T4', async () => {
      // Fiche ouverte : ce que l'écran du dossier lit (store/validations.ts ficheDeDecision sur la dernière décision du fil) ; aucune validation tant qu'une
      // personne n'a pas cliqué.
      const f = await ficheDu(h, a.c.p3b.fil);
      assert.deepEqual(f && [f.code, f.commande], ['F2', a.c.p3b.commande!.numero]);
      assert.deepEqual(await envoisDu(h, a.c.p3b.fil), []);
      assert.deepEqual((await decisionsDu(h, a.c.p3b.fil)).map((x) => [x.route, x.code_message, x.motif]), [['flux_3', null, 'pieces_rattachees']]);
      assert.equal((await h.sql`select count(*)::int as n from validations_dossier where fil_id = ${a.c.p3b.fil}`)[0]!.n, 0, 'aucune validation sans le clic d\'une personne');
      assert.deepEqual(a.p.m.tickets.filter((t) => t.commande === a.c.p3b.commande!.numero), []);
    });
    // P4 (lot L5, L5-PASSAGE-STOCKE) : la conversation en attente du n° (T6) est rendue au routeur (EN_ATTENTE_NUMERO_COMMANDE), le n° donné en réponse
    // est lu, la reprise (D-C2) laisse partir T7 ; l'attestation qui suit ouvre la fiche F3 (ATTESTATION_ATTENDUE, pieces_rattachees), sans T8.
    it('P4 F : livré non reçu sans n°, une T6, puis la réponse avec n° reçoit une T7, aucune T8', async () => {
      assert.deepEqual((await envoisDu(h, a.c.p4.fil)).map((x) => [x.code_message, x.statut]), [['T6', 'envoye'], ['T7', 'envoye']]);
    });
    it('P4 suite : l\'attestation après T7 ouvre la fiche de validation F3 (flux 4, pieces_rattachees, n° du dossier), aucune réponse', async () => {
      const x = await decisionsDu(h, a.c.p4.fil);
      assert.deepEqual(x.at(-1) && [x.at(-1)!.route, x.at(-1)!.code_message, x.at(-1)!.motif], ['flux_4', null, 'pieces_rattachees']);
      const f = await ficheDu(h, a.c.p4.fil);
      assert.deepEqual(f && [f.code, f.commande], ['F3', `#${281}04`]);
      assert.deepEqual((await envoisDu(h, a.c.p4.fil)).map((y) => y.code_message), ['T6', 'T7']);
    });
    // P11 après T2 (revue du lot L5) : le passage lit désormais la réclamation F1 du dossier ; sous T2 avec une réclamation lue, le routeur lit la
    // suite (série 5) et un « merci » de deux mots sort en preuve_invalide (passage de moins de 3 mots), toujours sans réponse ni clôture. Il compte
    // dans le disjoncteur global (L5-MERCI-RECLAMATION, core/route.ts). La porte du réglage et la garde « au repos » : P11 sans objet, plus bas.
    it('P11 après T2 : « merci » seul, cloture_sur_remerciement=auto, réclamation F1 lue : exception à traiter, aucune réponse, dossier non clos', async () => {
      assert.deepEqual(manquantes, []);
      const x = await decisionsDu(h, a.c.p11.fil);
      assert.deepEqual(x.map((y) => [y.route, y.code_message, y.motif]), [['flux_1_C', 'T2', 'colis_immobile_reclamation'], ['exception', null, 'preuve_invalide']]);
      assert.ok((await photo(h)).aTraiter.some((t) => t.id === x[1]!.id), 'à traiter');
      assert.deepEqual((await envoisDu(h, a.c.p11.fil)).map((y) => y.code_message), ['T2']);
      assert.equal(await closLe(h, a.c.p11.fil), null);
    });
    it('P11 après T11 : la T11 est partie avant le « merci »', async () => {
      assert.deepEqual((await envoisDu(h, a.c.p11i.fil)).map((y) => [y.code_message, y.statut]), [['T11', 'envoye']]);
    });
    // P11 F (lot V5, L2-MERCI-SOUS-RE) : la réponse de la cliente porte l'objet « Re: Ma commande » comme dans une vraie boîte ; le routeur juge son corps seul sous un
    // objet de réponse (remerciementSeul) et clôt par aucune_action, aucune exception ; le dossier se clôt par l'inactivité à J+31, jamais par CLOS.
    it('P11 F : « merci » seul sous « Re: Ma commande » après T11, cloture_sur_remerciement=auto : aucune réponse, aucune exception, dossier clos par l\'inactivité', async () => {
      const x = await decisionsDu(h, a.c.p11i.fil);
      assert.deepEqual(x.map((y) => [y.code_message, y.motif]), [['T11', 'colis_en_acheminement'], [null, 'cloture_formule']]);
      assert.equal(x[1]!.route, 'aucune_action');
      assert.equal((await h.sql`select route_aujourdhui from decisions where id = ${x[1]!.id}`)[0]!.route_aujourdhui, 'aucune_action');
      assert.ok(!(await photo(h)).aTraiter.some((t) => t.filId === a.c.p11i.fil), 'aucune exception');
      assert.deepEqual((await envoisDu(h, a.c.p11i.fil)).map((y) => y.code_message), ['T11']);
      assert.equal(await closLe(h, a.c.p11i.fil), null, 'CLOS n\'écrit jamais clos_le (D-C8) : le dossier se clôt par l\'inactivité, plus bas');
    });
    // P11 sans objet (lot L5) : même parcours, fil sans objet (rien d'autre que le « merci » dans l'unité, la limite L2-MERCI-SOUS-RE isolée). Le
    // passage transmet le réglage et la conversation au repos (T11 n'attend rien) : aucune action, aucune exception ; le dossier se clôt ensuite par
    // l'inactivité (J+31, au rattachement d'une autre demande), jamais par CLOS.
    it('P11 sans objet : « merci » seul après T11, aucune action, aucune exception, dossier clos par l\'inactivité à J+31', async () => {
      const x = await decisionsDu(h, a.c.p11v.fil);
      assert.deepEqual(x.map((y) => [y.code_message, y.motif]), [['T11', 'colis_en_acheminement'], [null, 'cloture_formule']]);
      assert.equal(x[1]!.route, 'aucune_action');
      assert.equal((await h.sql`select route_aujourdhui from decisions where id = ${x[1]!.id}`)[0]!.route_aujourdhui, 'aucune_action');
      assert.ok(!(await photo(h)).aTraiter.some((t) => t.filId === a.c.p11v.fil), 'aucune exception');
      assert.deepEqual((await envoisDu(h, a.c.p11v.fil)).map((y) => y.code_message), ['T11']);
      assert.equal(await closLe(h, a.c.p11v.fil), null, 'pas encore inactif');
      await h.horloge.avancer(31 * JOUR_MS);
      const t = 'Bonjour, une autre question sur ma livraison, sans numéro pour le moment.';
      poser(a.p.m, { fil: 'a1c00000000099e', cliente: 'conv-a1-autre2@exemple.test', id: 'ca1e', texte: t, sortie: classement({ intention: 'suivi_colis', numero: null, passages: [t] }) });
      await a.p.passer(11);
      assert.notEqual(await closLe(h, a.c.p11v.fil), null, 'clos par l\'inactivité');
      assert.notEqual(await closLe(h, a.c.p11i.fil), null, 'P11 F : le dossier au « Re: » est clos de même, à J+31');
      assert.deepEqual(a.p.manquements, []);
    });
  });

  // Relance T27 (lot L5, L4-BRANCHEMENT-PASSAGE) : T6 sans réponse, l'échéance de J+4 ouvrés planifie la T27 (relance_cliente=auto, réglage de
  // l'administration) à la fin d'un passage, le passage suivant l'envoie par l'exécuteur, une seule fois. Porte H8 posée par le verbe de l'écran
  // « Valider » (store/modeles.ts validerTexteEnVigueur), jamais par une ligne écrite à la main.
  describe('A : relance T27 envoyée par l\'exécuteur', () => {
    let p: Phase;
    let c: Cas;
    let r: Cas;
    let q: Cas;
    let q2: Cas;
    let conversationC: Record<string, unknown>;
    let closAvant: unknown;
    let closApres: { closLe: Date | null; clos: boolean };
    before(async () => {
      // Le disjoncteur global, ouvert par les « merci » de A (L5-MERCI-RECLAMATION), ne se referme jamais seul : l'administration le referme par
      // son réglage, comme sur la page Réglages.
      const ouverts = [...await h.sql`select cle from parametres where cle like 'disjoncteur%' and valeur = 'ouvert'`].map((x) => x.cle as string);
      assert.deepEqual((await regler(h, Object.fromEntries(ouverts.map((k) => [k, 'ferme'])))).manquantes, []);
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      c = cas('b2', '0270', null, 'livre_non_recu', 'Bonjour, mon colis est indiqué livré mais je n\'ai toujours rien reçu.');
      // r : même attente, la cliente répond avec son n° entre la planification et l'envoi (défaut 2) : la réponse est décidée avant la relance.
      r = cas('b2', '0271', null, 'livre_non_recu', 'Bonjour, colis indiqué livré, je n\'ai rien reçu à la maison.');
      // q : même attente ; la cliente écrit dans un AUTRE fil, avec son n°, entre la planification et l'envoi (défaut 2 : la relance attend les décisions
      // du passage, jobs/passage.ts debutDePassage relances: false).
      q = cas('b2', '0272', null, 'livre_non_recu', 'Bonjour, mon colis est marqué livré mais je ne l\'ai pas eu.');
      poser(m, c);
      poser(m, r);
      poser(m, q);
      await p.passer(11);
      await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T27', attendue: empreinteModele(lireMd(fichierDuModele('T27'))) });
      await h.horloge.avancer(7 * JOUR_MS);
      await p.passer(11); // fin du passage : l'échéance planifie les T27
      const n = '28205';
      m.commandes.set(`#${n}`, commande(`#${n}`, r.cliente));
      m.expeditions.push(expedition(`#${n}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
      repondre(m, r, 'r', `Ma commande est la ${n}.`, 'livre_non_recu', n);
      const n2 = '28207';
      const t2 = `Bonjour, je reviens vers vous pour ma commande ${n2}, toujours rien reçu.`;
      q2 = { ...cas('b2', '0273', n2, 'livre_non_recu', t2), cliente: q.cliente, commande: commande(`#${n2}`, q.cliente) };
      m.expeditions.push(expedition(`#${n2}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
      poser(m, q2);
      await p.passer(19); // l'exécuteur envoie la T27 de c, après la décision de la réponse de r
      await h.horloge.avancer(7 * JOUR_MS);
      await p.passer(11);
      await p.passer(19);
      // État final (§7, P4 T6 sans réponse) : la conversation est close après la seconde échéance ; à J+31, une autre cliente écrit (cloreInactifs).
      const [dc] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.fil}`;
      conversationC = { ...(await h.sql`select etape, attente_de, echeance_le from conversations where dossier_id = ${dc!.dossier_id}`)[0] };
      closAvant = await closLe(h, c.fil);
      await h.horloge.avancer(31 * JOUR_MS);
      const t = 'Bonjour, une question sur ma livraison, je n\'ai pas mon numéro.';
      poser(m, { fil: 'b2c00000000099f', cliente: 'conv-b2-autre@exemple.test', id: 'cb2f', texte: t, sortie: classement({ intention: 'suivi_colis', numero: null, passages: [t] }) });
      await p.passer(11);
      const [d] = await depotDossiers(h.db).dossiersDuFil(c.fil);
      closApres = { closLe: d?.closLe ?? null, clos: d !== undefined && estClos(d, new Date()) };
    });
    it('T6 puis une seule T27, envoyée par l\'exécuteur, aucune seconde relance, invariants tenus', async () => {
      assert.deepEqual((await envoisDu(h, c.fil)).map((x) => [x.code_message, x.statut]), [['T6', 'envoye'], ['T27', 'envoye']]);
      assert.equal(p.m.envoyes.filter((e) => e.filId === c.fil).length, 2);
      assert.deepEqual(p.manquements, []);
    });
    it('après la seconde échéance sans réponse, la conversation est close ; à J+31, au message d\'une autre cliente, clos_le posé et estClos vrai', () => {
      assert.deepEqual([conversationC.etape, conversationC.attente_de, conversationC.echeance_le], ['close', 'aucune', null]);
      assert.equal(closAvant, null, 'pas encore inactif');
      assert.notEqual(closApres.closLe, null);
      assert.equal(closApres.clos, true);
    });
    it('la cliente écrit dans un autre fil entre la planification et l\'envoi : la T27 ne part pas', async () => {
      assert.deepEqual((await envoisDu(h, q.fil)).map((x) => [x.code_message, x.statut]), [['T6', 'envoye']]);
    });
    it('réponse de la cliente entre la planification et l\'envoi : T7 sur la réponse, la T27 ne part pas ; la relance unique de T7 (T24) part ensuite', async () => {
      // Depuis le 2026-11-22 (Simon : textes de templates/ utilisés tels quels), T24 n'attend plus une validation : la relance unique de la question T7 part.
      assert.deepEqual((await envoisDu(h, r.fil)).map((x) => [x.code_message, x.statut]), [['T6', 'envoye'], ['T7', 'envoye'], ['T24', 'envoye']]);
    });
  });

  // Revue de l'intégration (2026-11-21) : une T27 planifiée ne part pas si l'administration coupe les échéances (`echeances_actives` = non) avant l'envoi :
  // porteRelance relit ce réglage à l'appel, comme `relance_cliente` ; la ligne est annulée avec une exception à traiter.
  describe('A : relance planifiée, échéances coupées avant l\'envoi', () => {
    let p: Phase;
    let c: Cas;
    let planifiees: unknown[];
    let coupe: unknown;
    before(async () => {
      // creneauSuivant compte en heure d'hiver (A2-HEURE-ETE-HARNAIS) : les blocs d'avant ont mené l'horloge près de fin mars ; l'hiver suivant.
      await h.horloge.aller(new Date('2027-11-02T06:00:00Z'));
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      c = cas('b5', '0270', null, 'livre_non_recu', 'Bonjour, colis indiqué livré, toujours rien reçu dans ma boîte.');
      poser(m, c);
      await p.passer(11);
      await h.horloge.avancer(7 * JOUR_MS);
      await p.passer(11);
      planifiees = [...await h.sql`select code_message, statut from envois where fil_id = ${c.fil} order by id`].map((x) => [x.code_message, x.statut]);
      assert.deepEqual((await regler(h, { echeances_actives: 'non' })).manquantes, []);
      coupe = (await h.sql`select valeur from parametres where cle = 'echeances_actives'`)[0]?.valeur;
      await p.passer(19);
      await regler(h, { echeances_actives: 'oui' });
    });
    it('T27 planifiée puis échéances coupées : aucun envoi de T27, ligne annulée, exception à traiter, invariants tenus', async () => {
      assert.deepEqual(planifiees, [['T6', 'envoye'], ['T27', 'planifie']]);
      assert.equal(coupe, 'non');
      assert.deepEqual([...await h.sql`select code_message, statut from envois where fil_id = ${c.fil} order by id`].map((x) => [x.code_message, x.statut]), [['T6', 'envoye'], ['T27', 'annule']]);
      assert.equal(p.m.envoyes.filter((e) => e.filId === c.fil).length, 1);
      assert.ok((await photo(h)).aTraiter.some((t) => t.filId === c.fil), 'exception à traiter');
      assert.deepEqual(p.manquements, []);
    });
  });

  // Constat de la vérification de la vague 2 (L5-PORTE-RELANCE-NON-PROUVEE) : les deux autres portes de porteRelance, relues à l'appel. T27 planifiée
  // (relance_cliente = auto, texte validé), puis (1) l'administration coupe `relance_cliente`, (2) l'équipe retire le texte validé (« retour au fichier ») ;
  // dans les deux cas la ligne est annulée avec une exception à traiter, rien ne part, et la ligne n'est jamais rejouée au passage suivant.
  for (const [titre, ph, jour, couper, motif] of [
    ['relance_cliente coupée', 'b7', '2027-12-07T06:00:00Z', async () => { assert.deepEqual((await regler(h, { relance_cliente: 'coupe' })).manquantes, []); }, 'relance_coupee'],
    // Porte H8 exigée d'abord (validation_textes_requise = oui) : depuis le 2026-11-22, sans elle, un texte de templates/ vaut validé (Simon) et le retour
    // au fichier ne retient rien ; levée à la remise en état.
    ['texte de relance dévalidé', 'b8', '2028-01-11T06:00:00Z', async () => { await regler(h, { validation_textes_requise: 'oui' }); await revenirAuFichier(h.db, { auteur: 'equipe@exemple.test', code: 'T27', attendue: empreinteModele(lireMd(fichierDuModele('T27'))) }); }, 'relance_non_validee'],
  ] as const) {
    describe(`A : relance planifiée, ${titre} avant l'envoi`, () => {
      let p: Phase;
      let c: Cas;
      let planifiees: unknown[];
      let valeurAvant: unknown;
      let valideesAvant: string[];
      let valideesApres: string[];
      let apresUnPassage: unknown[];
      let motifsApresUn: string[];
      before(async () => {
        await h.horloge.aller(new Date(jour));
        const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
        p = phase(h, m);
        c = cas(ph, '0280', null, 'livre_non_recu', 'Bonjour, colis indiqué livré, toujours rien reçu dans ma boîte.');
        poser(m, c);
        await p.passer(11);
        await h.horloge.avancer(7 * JOUR_MS);
        await p.passer(11);
        planifiees = [...await h.sql`select code_message, statut from envois where fil_id = ${c.fil} order by id`].map((x) => [x.code_message, x.statut]);
        valeurAvant = (await h.sql`select valeur from parametres where cle = 'relance_cliente'`)[0]?.valeur;
        valideesAvant = [...await codesValides(h.db)];
        await couper();
        valideesApres = [...await codesValides(h.db)];
        await p.passer(19);
        apresUnPassage = [...await h.sql`select code_message, statut from envois where fil_id = ${c.fil} order by id`].map((x) => [x.code_message, x.statut]);
        motifsApresUn = (await photo(h)).aTraiter.filter((t) => t.filId === c.fil).map((t) => t.motif);
        await h.horloge.avancer(JOUR_MS);
        await p.passer(19);
        // Remise en état pour les blocs suivants.
        await regler(h, { relance_cliente: 'auto' });
        await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T27', attendue: empreinteModele(lireMd(fichierDuModele('T27'))) });
        await regler(h, { validation_textes_requise: 'non' });
      });
      it(`T27 planifiée puis ${titre} : aucun envoi de T27, ligne annulée, exception à traiter, jamais rejouée, invariants tenus`, async () => {
        assert.deepEqual(planifiees, [['T6', 'envoye'], ['T27', 'planifie']]);
        assert.equal(valeurAvant, 'auto');
        assert.ok(valideesAvant.includes('T27'), 'T27 validée avant');
        if (ph === 'b8') assert.equal(valideesApres.includes('T27'), false, 'T27 plus validée');
        assert.deepEqual(apresUnPassage, [['T6', 'envoye'], ['T27', 'annule']]);
        assert.deepEqual([...await h.sql`select code_message, statut from envois where fil_id = ${c.fil} order by id`].map((x) => [x.code_message, x.statut]), [['T6', 'envoye'], ['T27', 'annule']]);
        assert.equal(p.m.envoyes.filter((e) => e.filId === c.fil).length, 1);
        assert.deepEqual(motifsApresUn, [`envoi_annule_${motif}`]);
        // Jamais de second essai : à la seconde échéance, l'équipe reprend (echeance_sans_reponse), aucune T27 ne part.
        assert.deepEqual((await photo(h)).aTraiter.filter((t) => t.filId === c.fil).map((t) => t.motif).sort(), ['echeance_sans_reponse', `envoi_annule_${motif}`]);
        assert.deepEqual(p.manquements, []);
      });
    });
  }

  // Parcours manquant (vague 2) : T7 (question sur les pièces) envoyée, aucune réponse : une seule relance T24 à l'échéance (texte validé par le verbe de
  // l'écran), puis, sans réponse, retour à l'équipe (motif de fin d'attente) avec une ligne à traiter ; jamais de seconde relance.
  describe('A : T7 envoyée, aucune réponse, T24 de relance, puis retour à l\'équipe', () => {
    let p: Phase;
    let c: Cas;
    let apresT24: unknown[];
    let conversation: Record<string, unknown>;
    before(async () => {
      await h.horloge.aller(new Date('2028-02-08T06:00:00Z'));
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      c = cas('b9', '0290', null, 'livre_non_recu', 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu.');
      poser(m, c);
      await p.passer(11); // T6 : la question du n°
      m.commandes.set('#28290', commande('#28290', c.cliente));
      m.expeditions.push(expedition('#28290', 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
      repondre(m, c, 'r', 'Ma commande est la 28290.', 'livre_non_recu', '28290');
      await p.passer(19); // T7 sur la réponse
      await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T24', attendue: empreinteModele(lireMd(fichierDuModele('T24'))) });
      await h.horloge.avancer(7 * JOUR_MS);
      await p.passer(11);
      await p.passer(19);
      apresT24 = [...await envoisDu(h, c.fil)].map((x) => [x.code_message, x.statut]);
      await h.horloge.avancer(7 * JOUR_MS);
      await p.passer(11);
      await p.passer(19);
      const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.fil}`;
      conversation = { ...(await h.sql`select etape, attente_de, echeance_le from conversations where dossier_id = ${d!.dossier_id}`)[0] };
    });
    it('T6, T7, une seule T24, puis la demande revient à l\'équipe avec une ligne à traiter, invariants tenus', async () => {
      assert.deepEqual(apresT24, [['T6', 'envoye'], ['T7', 'envoye'], ['T24', 'envoye']]);
      assert.deepEqual((await envoisDu(h, c.fil)).map((x) => [x.code_message, x.statut]), [['T6', 'envoye'], ['T7', 'envoye'], ['T24', 'envoye']]);
      assert.equal(p.m.envoyes.filter((e) => e.filId === c.fil).length, 3);
      assert.equal(conversation.etape, 'equipe');
      assert.deepEqual((await photo(h)).aTraiter.filter((x) => x.filId === c.fil).map((x) => x.motif), ['echeance_sans_reponse']);
      assert.deepEqual(p.manquements, []);
    });
  });

  // Relecture d'exécution du ticket F1 (lot L5, invariant 10) : la commande est annulée dans Shopify pendant la classification, après la lecture de
  // l'analyse ; juste avant la réservation du ticket, la commande est relue : aucun ticket, aucune T2, exception à traiter.
  describe('A : ticket F1, commande annulée entre l\'analyse et l\'appel', () => {
    let p: Phase;
    let c: Cas;
    before(async () => {
      c = cas('b3', '0f10', '28206', 'suivi_colis', 'Bonjour, où est ma commande 28206 ? Merci', 40);
      let m: Monde | undefined;
      m = monde(h, {
        permis: ['envoyer', 'creerTicket'],
        classer(e) {
          m!.commandes.set(c.commande!.numero, commande(c.commande!.numero, c.cliente, { annuleeLe: new Date().toISOString() }));
          return [...m!.classements].reverse().find((x) => e.texte.includes(x.texte))?.sortie ?? null;
        },
      });
      p = phase(h, m);
      poser(m, c);
      await p.passer(11);
    });
    it('aucun ticket, aucune réponse, exception ticket_commande_deja_traitee à traiter, invariants tenus', async () => {
      assert.deepEqual(p.m.tickets.filter((t) => t.commande === c.commande!.numero), []);
      assert.deepEqual(await envoisDu(h, c.fil), []);
      assert.ok((await photo(h)).aTraiter.some((t) => t.filId === c.fil && t.motif === 'ticket_commande_deja_traitee'), 'à traiter');
      assert.deepEqual(p.manquements, []);
    });
  });

  // P3-relance (lot L5 : la porte H8 se pose par le verbe de l'écran, validerTexteEnVigueur, et l'exécuteur envoie la relance) et P12 : verts depuis le lot « parcours
  // restants » (R10a et R10b livrés ; faux Gmail à panne injectable).
  it('P3-relance : T4 puis aucune réponse, une seule T24 à J+4 ouvrés, jamais de seconde relance, puis retour à l\'équipe (garde_fin_attente) avec une ligne echeance_sans_reponse à traiter', async () => {
    await regler(h, { manque_prouve_par_lignes: 'oui', renvoi_sur_manque_lignes: 'non', relance_cliente: 'auto' });
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    m.erreursCommandes = new Set(); // GetOrderErrors lu sans erreur : R10 levé
    const p = phase(h, m);
    // Un manque prouvé par les lignes (deux unités commandées, une au colis) : le chemin de T4.
    const c = { ...cas('b4', '03c0', '28208', 'erreur_preparation', 'Bonjour, la commande 28208 contient un mauvais produit.', 90),
      expedition: { ...expedition('#28208', 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }), lignesCommande: [{ codeProduit: 'PF0001', quantite: 2 }] } };
    poser(m, c);
    await p.passer(11);
    await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T24', attendue: empreinteModele(lireMd(fichierDuModele('T24'))) });
    await h.horloge.avancer(7 * JOUR_MS);
    await p.passer(11);
    await p.passer(19);
    await h.horloge.avancer(7 * JOUR_MS);
    await p.passer(11);
    await p.passer(19);
    assert.deepEqual((await envoisDu(h, c.fil)).map((x) => [x.code_message, x.statut]), [['T4', 'envoye'], ['T24', 'envoye']]);
    // Fin attendue (§7) : sans réponse après T24, la demande revient à l'équipe (garde de fin d'attente), une ligne à traiter sur le fil.
    const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.fil}`;
    assert.equal((await h.sql`select etape from conversations where dossier_id = ${d!.dossier_id}`)[0]?.etape, 'equipe');
    assert.deepEqual((await photo(h)).aTraiter.filter((x) => x.filId === c.fil).map((x) => x.motif), ['echeance_sans_reponse']);
    assert.deepEqual(p.manquements, []);
  });
  // P12 (revue de l'intégration, 2026-11-21) : la course entière. Trois fils (deux suivis de colis, une question produit que la base couvre) ; le faux Gmail tombe en
  // panne au second fil au milieu du passage ; le passage est en échec, le curseur Gmail ne bouge pas ; la reprise lit les trois fils sans doublon ni étape perdue ; la
  // semaine qui suit n'écrit rien de plus ; le rapport quotidien passe verifierSansDonneeClient et nomme la BASE « Réponse tirée de la base ».
  it('P12 : planifié sur une semaine, faux Gmail en erreur au second fil puis reprise : passage en échec, curseur inchangé, aucun doublon ni étape perdue, rapport sans donnée cliente, BASE nommée', async () => {
    await h.horloge.aller(new Date('2028-11-07T06:00:00Z'));
    const ouverts = [...await h.sql`select cle from parametres where cle like 'disjoncteur%' and valeur = 'ouvert'`].map((y) => y.cle as string);
    assert.deepEqual((await regler(h, Object.fromEntries(ouverts.map((k) => [k, 'ferme'])))).manquantes, []);
    assert.deepEqual((await toutAutomatique(h, Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])))).manquantes, []);
    const PHRASE = 'Le coffret fictif contient un miroir de poche.';
    const info = await creerInformation(h.db, { origine: 'equipe', sujet: 'Coffret', question: 'Le coffret contient-il un miroir ?', reponse: PHRASE, sources: [], auteur: 'equipe@browx.example', etat: 'verifiee' });
    const m = monde(h, {
      permis: ['envoyer', 'creerTicket', 'claude'],
      claude: () => ({ couverte: true, phrases: [{ contenu: PHRASE, informations: [info.id] }], question_reformulee: 'Miroir dans le coffret ?', citations: ['Ce coffret contient-il un miroir'], confiance: 'haute' }),
    });
    const p = phase(h, m);
    const a = cas('b6', '0a12', '28212', 'suivi_colis', 'Bonjour, où est ma commande 28212 ? Merci', 40);
    const b = cas('b6', '0a13', '28213', 'suivi_colis', 'Bonjour, où est ma commande 28213 ? Merci', 40);
    const q = cas('b6', '0a14', null, 'autre_sav', 'Ce coffret contient-il un miroir ?');
    poser(m, a);
    poser(m, b);
    m.classements.push({ texte: q.texte, sortie: q.sortie });
    m.ecrireMessage(q.fil, formulaire({ id: q.id, cliente: q.cliente, date: new Date(), categorie: 'Question sur un produit', texte: q.texte }));
    const curseur = async () => (await h.sql`select valeur from curseurs where cle = 'gmail'`)[0]?.valeur ?? null;
    const comptes = async () => ({
      decisions: (await h.sql`select count(*)::int as n from decisions where fil_id = any(${[a.fil, b.fil, q.fil]})`)[0]!.n as number,
      envois: (await h.sql`select count(*)::int as n from envois where fil_id = any(${[a.fil, b.fil, q.fil]}) and statut <> 'annule'`)[0]!.n as number,
      tickets: (await h.sql`select count(*)::int as n from tickets where commande = any(${[a.commande!.numero, b.commande!.numero]})`)[0]!.n as number,
    });
    const avant = await curseur();
    // Mardi : la panne frappe le fil b pendant la lecture de l'analyse.
    m.pannes.add(b.fil);
    const r1 = await p.passer(11);
    assert.equal((await h.sql`select statut from passages where id = ${r1.passageId}`)[0]?.statut, 'echec');
    assert.notEqual(r1.code, 0, 'le passage sort en échec');
    assert.equal(await curseur(), avant, 'curseur inchangé après l\'échec');
    assert.deepEqual(m.violations, [], 'la panne n\'est pas un appel non permis');
    // Reprise : la panne est levée, les trois fils sont lus une fois, rien n'est doublé.
    m.pannes.delete(b.fil);
    await p.passer(19);
    const repris = await comptes();
    for (const c of [a, b]) assert.deepEqual((await envoisDu(h, c.fil)).map((x) => x.code_message), ['T2'], `une seule réponse sur ${c.fil}`);
    assert.deepEqual((await envoisDu(h, q.fil)).map((x) => x.code_message), ['BASE'], 'la question produit reçoit la réponse tirée de la base, jamais T15 en plus');
    assert.equal(m.envoyes.length, 3, 'aucun doublon à la reprise');
    assert.deepEqual(m.tickets.map((t) => t.commande).sort(), [a.commande!.numero, b.commande!.numero].sort(), 'un seul ticket F1 par commande');
    assert.deepEqual(repris, { decisions: 3, envois: 3, tickets: 2 }, 'aucune étape perdue : une décision, une réponse par message, un ticket par colis immobile');
    assert.notEqual(await curseur(), avant, 'le curseur avance à la reprise');
    // Rapport du jour, à 20 h 15 à Paris (19 h 15 UTC en novembre) : comptes seulement, la BASE nommée.
    await h.horloge.aller(new Date('2028-11-07T19:15:00Z'));
    const r = await rapportDuJour(h);
    verifierSansDonneeClient(r.texte);
    assert.match(r.texte, /Réponse tirée de la base/);
    assert.equal(r.omises, 0, 'aucune ligne omise par le filtre de données client');
    for (const donnee of [a.cliente, b.cliente, q.cliente, '28212', '28213']) assert.ok(!r.texte.includes(donnee), `le rapport ne porte pas ${donnee}`);
    // La semaine : un passage par jour ouvré, aucune entrée neuve ; rien n'est écrit de plus (aucune relance, aucun doublon).
    for (let i = 0; i < 3; i++) {
      await p.passer(11);
      await p.passer(19);
    }
    assert.deepEqual(await comptes(), repris, 'la semaine ne fait rien de plus');
    assert.equal(m.envoyes.length, 3);
    assert.ok(!(await photo(h)).aTraiter.some((x) => [a.fil, b.fil, q.fil].includes(x.filId)), 'aucune exception à traiter sur ces fils');
    assert.deepEqual(p.manquements.filter((x) => !x.includes('passage_en_echec')), []);
    assert.equal(p.manquements.filter((x) => x.includes('passage_en_echec')).length, 1, 'un seul passage en échec, celui de la panne');
  });

  // Revue de la vague 3 (V4-T66-PORTE-COUPEE) : T66 est désormais envoyable ; porteT66 (jobs/actions.ts) relit à l'appel les trois portes, pas seulement le réglage.
  // Réclamation F1 ouverte (colis à 40, T2, ticket F1) ; la cliente répond ; un passage « fil » décide et planifie T66 sans l'envoyer ; puis une porte se ferme avant
  // l'envoi du passage suivant. Attendu pour chacune : ligne T66 annulée avec son motif, une exception à traiter, rien d'envoyé pour T66, jamais rejouée.
  const numeroDe = (c: Cas): string => c.commande!.numero.slice(1);
  const mailF1 = (m: Monde, fil: string, id: string, ticket: string): void => m.ecrireMessage(fil, {
    id, labelIds: ['INBOX'], date: Date.now(), objet: `[Futurlog] Mise à jour de votre demande (${ticket})`, piecesJointes: false, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }],
    entetes: { 'message-id': `<${id}@futurlog.zendesk.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=futurlog.zendesk.com' },
    de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' }, texte: `${MARQUEUR_ZENDESK}\n\nVotre demande (${ticket}) a été mise à jour.\n`,
  });
  for (const [titre, ph, numero, motif, fermer] of [
    ['réglage reponse_reclamation_en_cours coupé par l\'équipe', 'e1', '66101', 'reponse_reclamation_coupee',
      async (_m: Monde, _c: Cas, _ticket: string) => { await changerReglage(h.db, { auteur: 'equipe@exemple.test', role: 'equipe', cle: 'reponse_reclamation_en_cours', valeur: 'coupe', confirme: true, verifie: false }); }],
    ['mail de Futurlog rattaché au ticket F1', 'e2', '66102', 'reclamation_mail_futurlog_recu',
      // Le mail de Futurlog est lu et rattaché par un passage « fil » sur son fil (aucune ligne due n'y est envoyée), puis le passage suivant envoie.
      async (m: Monde, c: Cas, ticket: string) => {
        const fil = `${c.fil.slice(0, 2)}e000000000000a`.slice(0, 16);
        mailF1(m, fil, `z${c.id}`, ticket);
        if ((await passer(h, m, { mode: 'fil', fil })).code !== 0) throw new Error('passage_fil_en_echec');
      }],
    // Texte de T66 validé, puis retiré (retour au fichier) entre la planification et l'envoi, porte H8 exigée (validation_textes_requise = oui, levée
    // ensuite) : refusé à l'appel, jamais rejoué.
    ['texte de T66 retiré (retour au fichier) par l\'équipe', 'e4', '66104', 'reponse_reclamation_non_validee',
      async (_m: Monde, _c: Cas, _ticket: string) => { await regler(h, { validation_textes_requise: 'oui' }); await revenirAuFichier(h.db, { auteur: 'equipe@exemple.test', code: 'T66', attendue: empreinteModele(lireMd(fichierDuModele('T66'))) }); }],
    // Même cliente, même commande, un second fil (un nouveau message) : le routeur n'y décide pas de seconde T66 (relance après un envoi : exception), la première part
    // une seule fois. La porte « déjà répondue » de porteT66 (deux lignes T66 pour une réclamation) n'est pas atteignable par ce chemin : elle est prouvée sur le
    // vrai dépôt et la vraie base par jobs/porte-t66.test.ts.
    ['une seconde réponse de la cliente (autre fil) sur la même réclamation', 'e3', '66103', 'relance_apres_envoi',
      async (m: Monde, c: Cas, _ticket: string) => {
        const texte = `Bonjour, toujours rien pour ma commande ${numeroDe(c)} : avez-vous des nouvelles ?`;
        poser(m, { ...c, fil: `${c.fil.slice(0, 3)}b000000000${c.fil.slice(-3)}`, id: `${c.id}b`, texte, sortie: classement({ intention: 'suivi_colis', numero: numeroDe(c), passages: [texte] }) });
        await h.horloge.avancer(90 * 60000);
        if ((await passer(h, m, { mode: 'fil', fil: `${c.fil.slice(0, 3)}b000000000${c.fil.slice(-3)}` })).code !== 0) throw new Error('passage_fil_en_echec');
      }],
  ] as const) {
    describe(`A : T66 planifiée puis ${titre} avant l'envoi`, () => {
      let p: Phase;
      let m: Monde;
      let c: Cas;
      let planifiees: unknown[];
      let apres: unknown[];
      let aTraiter: string[];
      let secondPassage: unknown[];
      let fils: string[] = [];
      let decisionsSecondeReponse: unknown[] = [];
      before(async () => {
        if (ph === 'e1') await h.horloge.aller(new Date('2029-11-06T06:00:00Z'));
        else await h.horloge.avancer(2 * JOUR_MS);
        assert.deepEqual((await toutAutomatique(h, { ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])), reponse_reclamation_en_cours: 'auto' })).manquantes, []);
        await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T66', attendue: empreinteModele(lireMd(fichierDuModele('T66'))) });
        m = monde(h, { permis: ['envoyer', 'creerTicket'] });
        p = phase(h, m);
        c = cas(ph, '0660', numero, 'suivi_colis', `Bonjour, où est ma commande ${numero} ? Merci`, 40);
        poser(m, c);
        await p.passer(11);
        const [t] = await h.sql`select ticket_futurlog from tickets where commande = ${`#${numero}`} and code_action = 'F1'`;
        assert.ok(t?.ticket_futurlog, 'ticket F1 créé');
        await h.horloge.avancer(2 * JOUR_MS);
        repondre(m, c, 'r', 'Merci, avez-vous des nouvelles de mon colis ?', 'suivi_colis', null);
        // Passage « fil » à 21 h, hors de la fenêtre d'envoi : décide et planifie T66 pour le lendemain (dans la fenêtre, « Actualiser » l'enverrait tout de suite, ACTUALISER-TRAITE-1223).
        await h.horloge.avancer(10 * 3600_000);
        if ((await passer(h, m, { mode: 'fil', fil: c.fil })).code !== 0) p.manquements.push('passage_fil_en_echec');
        p.manquements.push(...(await invariants(h, m)));
        await fermer(m, c, String(t!.ticket_futurlog));
        fils = [...m.fils.keys()].filter((f) => f.startsWith(`${ph}c`) || f.startsWith(`${ph}b`));
        const lignes = async () => (await h.sql`select code_message, statut, detail from envois where fil_id = any(${fils}) order by id`).map((x) => [x.code_message, x.statut, x.detail]);
        planifiees = await lignes();
        await p.passer(19);
        apres = await lignes();
        aTraiter = (await photo(h)).aTraiter.filter((x) => fils.includes(x.filId)).map((x) => x.motif);
        decisionsSecondeReponse = (await h.sql`select route, motif from decisions where fil_id = ${`${ph}cb000000000660`} order by id`).map((x) => [x.route, x.motif]);
        await p.passer(11);
        secondPassage = await lignes();
        if (ph === 'e4') await regler(h, { validation_textes_requise: 'non' });
      });
      it(`T66 planifiée puis ${titre} : ${ph === 'e3' ? 'une seule T66 part, la seconde réponse reste à l\'équipe' : 'ligne annulée, rien d\'envoyé'}, une exception à traiter, jamais rejouée, invariants tenus`, () => {
        assert.deepEqual((planifiees as string[][]).filter((x) => x[0] === 'T66').map((x) => x[1]), ['planifie'], JSON.stringify(planifiees));
        const t66 = (apres as string[][]).filter((x) => x[0] === 'T66');
        if (ph === 'e3') {
          assert.deepEqual(t66.map((x) => [x[1], x[2]]), [['envoye', null]], JSON.stringify(apres));
          assert.equal(m.envoyes.filter((e) => fils.includes(e.filId)).length, 2, 'T2 et une seule T66');
        } else {
          assert.deepEqual(t66.map((x) => [x[1], x[2]]), [['annule', motif]], JSON.stringify(apres));
          assert.equal(m.envoyes.filter((e) => fils.includes(e.filId)).length, 1, 'seule T2 est partie');
        }
        if (ph === 'e3') assert.deepEqual(decisionsSecondeReponse, [['exception', motif]], 'la seconde réponse est une exception, aucune T66');
        else assert.deepEqual(aTraiter.filter((x) => x === `envoi_annule_${motif}`), [`envoi_annule_${motif}`], `une exception à traiter : ${JSON.stringify(aTraiter)}`);
        assert.deepEqual(secondPassage, apres, 'jamais rejouée');
        assert.deepEqual(p.manquements, []);
      });
    });
  }

  bilanFinalDesPhases();
  aucunTodoDevenuVert();
});
