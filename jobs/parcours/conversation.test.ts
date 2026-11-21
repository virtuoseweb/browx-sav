// Parcours de conversation (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot conversation seul) : P1b, P3b, P4 jusqu'à la fiche,
// P11 (sortie sûre après T2, hors todo ; clôture après T11, en todo), P3-relance et P12 (en todo). Phases D0 puis A (D-H6). Par parcours : D, la fin en défaut, et I, les invariants, hors todo ; F, la fin attendue en tout automatique, en
// todo CONVERSATION tant que le lot n'a pas livré. La rupture qui explique chaque F est dans son nom. Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLUX } from '../../store/db.ts';
import { derniereDecisionDuFil, ficheDeDecision } from '../../store/validations.ts';
import { depotDossiers, estClos } from '../../store/dossiers.ts';
import { verifierSansDonneeClient } from '../../store/journal-jour.ts';
import { validerTexteEnVigueur } from '../../store/modeles.ts';
import { empreinteModele, fichierDuModele, lireMd } from '../../core/modeles.ts';
import {
  JOUR_MS, aFaire, aucunTodoDevenuVert, baseDuHarnais, classement, commande, expedition, monde, phase, photo, poser, regler, toutAutomatique,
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
function repondre(m: Monde, c: Cas, suffixe: string, texte: string, intention: Intention, numero: string | null, pieces = false): void {
  m.classements.push({ texte, sortie: classement({ intention, numero, passages: [texte] }) });
  const premier = m.fils.get(c.fil)!.messages[0]!;
  m.ecrireMessage(c.fil, { ...premier, id: `${c.id}${suffixe}`, date: Date.now(), texte, piecesJointes: pieces, entetes: { ...premier.entetes, 'message-id': `<${c.id}${suffixe}@exemple.test>` } });
}

interface Course { p: Phase; c: Record<string, Cas> }
async function jouer(h: BaseHarnais, m: Monde, ph: string, n: number): Promise<Course> {
  const p = phase(h, m);
  const c = {
    p1b: cas(ph, '01b0', `${n}11`, 'suivi_colis', `Bonjour, où est ma commande ${n}11 ? Merci`, 40),
    p3b: { ...cas(ph, '03b0', `${n}13`, 'erreur_preparation', `Bonjour, la commande ${n}13 contient un mauvais produit, voici les photos.`, 90),
      expedition: expedition(`#${n}13`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }) },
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
  m.fils.get(c.p3b.fil)!.messages[0]!.piecesJointes = true;
  await p.passer(11);
  // Le texte de la cliente ne cite aucun n° : le classifieur n'en rend aucun (revue du lot L5 : un n° rendu sans être dans le texte est un écart R5).
  repondre(m, c.p1b, 'r', 'Merci, avez-vous des nouvelles de mon colis ?', 'suivi_colis', null);
  const n4 = `${n}04`;
  m.commandes.set(`#${n4}`, commande(`#${n4}`, c.p4.cliente));
  m.expeditions.push(expedition(`#${n4}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
  repondre(m, c.p4, 'r', `Ma commande est la ${n4}.`, 'livre_non_recu', n4);
  await p.passer(16);
  // « Merci » isolés dans leur passage, après les envois des autres parcours (DISJONCTEUR-MERCI : un « merci » classé en preuve invalide ouvre le
  // disjoncteur global, ce qui reporterait les envois du même passage).
  repondre(m, c.p11, 'r', 'Merci beaucoup', 'sans_demande', null);
  repondre(m, c.p11i, 'r', 'Merci beaucoup', 'sans_demande', null);
  repondre(m, c.p11v, 'r', 'Merci beaucoup', 'sans_demande', null);
  await p.passer(11);
  // Une autre cliente écrit (sans commande, aucun ticket) : le rattachement fait courir cloreInactifs, seul chemin de clos_le par l'inactivité.
  const t = 'Bonjour, une question sur ma livraison, je n\'ai pas mon numéro sous la main.';
  poser(m, { fil: `${ph}c00000000099d`, cliente: `conv-${ph}-autre@exemple.test`, id: `c${ph}d`, texte: t, sortie: classement({ intention: 'suivi_colis', numero: null, passages: [t] }) });
  await p.passer(16);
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
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])))).manquantes;
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      v = { ...cas('a0', '011b', '27916', 'suivi_colis', 'Bonjour, où est ma commande 27916 ? Merci'), objet: '', expedition: expedition('#27916', 40, { expedieLe: new Date(Date.now() - JOUR_MS), urlSuivi: 'https://colisprive.com/suivi?num=S27916' }) };
      t6 = cas('a0', '0270', null, 'livre_non_recu', 'Bonjour, mon colis est indiqué livré mais je n\'ai rien reçu chez moi.');
      poser(m, v);
      poser(m, t6);
      await p.passer(11);
      repondre(m, v, 'r', 'Merci beaucoup', 'sans_demande', null);
      await p.passer(16);
      const x = await decisionsDu(h, v.fil);
      routeDuMerci = (await h.sql`select route_aujourdhui from decisions where id = ${x.at(-1)!.id}`)[0]!.route_aujourdhui;
      aTraiterDuMerci = (await photo(h)).aTraiter.some((t) => t.id === x.at(-1)!.id);
      await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T27', attendue: empreinteModele(lireMd(fichierDuModele('T27'))) });
      for (let i = 0; i < 2; i++) {
        await h.horloge.avancer(7 * JOUR_MS);
        await p.passer(11);
        await p.passer(16);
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
        relance_cliente: 'auto', reponse_reclamation_en_cours: 'auto', cloture_sur_remerciement: 'auto',
      })).manquantes;
      a = await jouer(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'a1', 281);
      // P4, suite : l'attestation en pièce jointe après T7. Le faux Gmail du harnais ne sert aucune pièce (attachments.get) : la lecture des pièces par
      // l'IA est coupée par son réglage, la pièce demandée est rattachée sans lecture (core/route.ts R2.2), comme avant G4.
      await regler(h, { lecture_pieces_active: 'non' });
      repondre(a.p.m, a.c.p4, 'a', 'Voici l\'attestation de non-réception signée.', 'livre_non_recu', null, true);
      await a.p.passer(16);
    });
    it('I : invariants de chaque passage (jamais deux réponses, réservation avant chaque appel, aucun appel dehors)', () => {
      assert.deepEqual(a.p.manquements, []);
    });
    // P1b (lot L5) : le passage lit la réclamation ouverte et les réglages ; le routeur décide T66, route du jour ouverte. T66 reste en ombre seule
    // (core/route/types.ts MESSAGES_OMBRE_SEULE, texte non validé, L2-T66-TEXTE) : refusée à la planification, l'équipe le sait (jamais un silence).
    it('P1b D : réponse sous T2, T66 décidée sur la réclamation F1 lue, refusée en ombre seule : exception à traiter, aucun envoi, aucun ticket neuf', async () => {
      assert.deepEqual(manquantes, []);
      const x = await decisionsDu(h, a.c.p1b.fil);
      assert.deepEqual(x.map((y) => [y.route, y.code_message, y.motif]), [
        ['flux_1_C', 'T2', 'colis_immobile_reclamation'], ['flux_1_C', 'T66', 'reclamation_en_cours'], ['exception', null, 'envoi_refuse_ombre_seule'],
      ]);
      assert.equal((await h.sql`select route_aujourdhui from decisions where id = ${x[1]!.id}`)[0]!.route_aujourdhui, 'flux_1_C', 'route du jour ouverte : réglage transmis');
      assert.ok((await photo(h)).aTraiter.some((t) => t.id === x[2]!.id), 'à traiter');
      assert.deepEqual((await envoisDu(h, a.c.p1b.fil)).map((y) => y.code_message), ['T2']);
      assert.equal(a.p.m.tickets.filter((t) => t.commande === a.c.p1b.commande!.numero).length, 1);
    });
    aFaire('CONVERSATION', 'P1b F : réponse de la cliente après T2, une T66 par réclamation, aucun ticket neuf, pas clos (ruptures restantes après le lot L5 : T66 en ombre seule, core/route/types.ts MESSAGES_OMBRE_SEULE, à retirer avec la validation de son texte par Brow.X, L2-T66-TEXTE ; porteT66 relue à l\'appel est en place, jobs/actions.ts)', async () => {
      assert.deepEqual((await envoisDu(h, a.c.p1b.fil)).map((x) => x.code_message), ['T2', 'T66']);
      assert.equal(a.p.m.tickets.filter((t) => t.commande === a.c.p1b.commande!.numero).length, 1);
      assert.equal(await closLe(h, a.c.p1b.fil), null);
    });
    aFaire('CONVERSATION', 'P3b F : photos dès le premier message, fiche de validation ouverte directement (rupture restante après le lot L5 : commande_incomplete_r10, jobs/entree.ts commandeLue pose commandeIncomplete et articleRecuEgalLigneCommandee en dur ; sonde du lot L5 avec r10 levé à la main : décision pieces_rattachees, fiche ouverte, aucun envoi)', async () => {
      // Fiche ouverte : ce que l'écran du dossier lit (store/validations.ts ficheDeDecision sur la dernière décision du fil) ; aucune validation tant qu'une
      // personne n'a pas cliqué.
      const f = await ficheDu(h, a.c.p3b.fil);
      assert.deepEqual(f && [f.code, f.commande], ['F2', a.c.p3b.commande!.numero]);
      assert.deepEqual(await envoisDu(h, a.c.p3b.fil), []);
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
    aFaire('CONVERSATION', 'P11 F : « merci » seul après T11, cloture_sur_remerciement=auto : aucune réponse, aucune exception, dossier clos (rupture restante après le lot L5 : l\'objet « Ma commande » du fil entre dans l\'unité lue, la formule n\'est pas reconnue, core/route.ts partiesDeLUnite, L2-MERCI-SOUS-RE ; réglage et conversation au repos transmis, prouvés par P11 sans objet)', async () => {
      const x = await decisionsDu(h, a.c.p11i.fil);
      assert.deepEqual(x.at(-1) && [x.at(-1)!.route, x.at(-1)!.motif], ['aucune_action', 'cloture_formule']);
      assert.deepEqual((await envoisDu(h, a.c.p11i.fil)).map((y) => y.code_message), ['T11']);
      assert.notEqual(await closLe(h, a.c.p11i.fil), null);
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
      await p.passer(16); // l'exécuteur envoie la T27 de c, après la décision de la réponse de r
      await h.horloge.avancer(7 * JOUR_MS);
      await p.passer(11);
      await p.passer(16);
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
    it('réponse de la cliente entre la planification et l\'envoi : T7 sur la réponse, la T27 ne part pas', async () => {
      assert.deepEqual((await envoisDu(h, r.fil)).map((x) => [x.code_message, x.statut]), [['T6', 'envoye'], ['T7', 'envoye']]);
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
      await p.passer(16);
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

  // Revue du 2026-11-21 : P3-relance et P12 (auto-parcours.md §7) déclarés en todo ; le corps affirme d'abord ce qui manque au harnais.
  // P3-relance réécrit par le lot L5 : la porte H8 se pose par le verbe de l'écran (validerTexteEnVigueur) et l'exécuteur envoie la relance (prouvé par
  // « relance T27 » plus haut) ; la seule rupture restante est l'arrêt de T4 par r10.
  aFaire('CONVERSATION', 'P3-relance : T4 puis aucune réponse, une seule T24 à J+4 ouvrés, jamais de seconde relance, puis retour à l\'équipe (garde_fin_attente) avec une ligne echeance_sans_reponse à traiter (rupture restante après le lot L5 : T4 arrêtée par commande_incomplete_r10, jobs/entree.ts commandeLue pose commandeIncomplete et articleRecuEgalLigneCommandee en dur ; porte H8 par validerTexteEnVigueur et envoi de la relance par l\'exécuteur en place)', async () => {
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const p = phase(h, m);
    const c = { ...cas('b4', '03c0', '28208', 'erreur_preparation', 'Bonjour, la commande 28208 contient un mauvais produit.', 90),
      expedition: expedition('#28208', 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }) };
    poser(m, c);
    await p.passer(11);
    await validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T24', attendue: empreinteModele(lireMd(fichierDuModele('T24'))) });
    await h.horloge.avancer(7 * JOUR_MS);
    await p.passer(11);
    await p.passer(16);
    await h.horloge.avancer(7 * JOUR_MS);
    await p.passer(11);
    await p.passer(16);
    assert.deepEqual((await envoisDu(h, c.fil)).map((x) => [x.code_message, x.statut]), [['T4', 'envoye'], ['T24', 'envoye']]);
    // Fin attendue (§7) : sans réponse après T24, la demande revient à l'équipe (garde de fin d'attente), une ligne à traiter sur le fil.
    const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.fil}`;
    assert.equal((await h.sql`select etape from conversations where dossier_id = ${d!.dossier_id}`)[0]?.etape, 'equipe');
    assert.deepEqual((await photo(h)).aTraiter.filter((x) => x.filId === c.fil).map((x) => x.motif), ['echeance_sans_reponse']);
    assert.deepEqual(p.manquements, []);
  });
  // P12 (revue de l'intégration, 2026-11-21) : la course entière, plus seulement l'outillage. Deux fils ; le faux Gmail tombe en panne au second fil ;
  // le passage est en échec, le curseur Gmail ne bouge pas ; la reprise lit les deux fils sans doublon ; le rapport quotidien du jour passe
  // verifierSansDonneeClient et nomme la BASE « Réponse tirée de la base ».
  aFaire('CONVERSATION', 'P12 : planifié sur une semaine, faux Gmail en erreur au second fil puis reprise : passage en échec, curseur inchangé, aucun doublon, rapport sans donnée cliente, BASE nommée (ruptures 4, 5, 29 du plan : faux Gmail du harnais sans panne injectable, photo sans rapport quotidien, construireRapportQuotidien non relié au harnais, H0-PARCOURS-RESTANTS)', async () => {
    await h.horloge.aller(new Date('2028-11-07T06:00:00Z'));
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const p = phase(h, m);
    const a = cas('b6', '0p12', '28212', 'suivi_colis', 'Bonjour, où est ma commande 28212 ? Merci', 40);
    const b = cas('b6', '0p13', '28213', 'suivi_colis', 'Bonjour, où est ma commande 28213 ? Merci', 40);
    poser(m, a);
    poser(m, b);
    const curseur = async () => (await h.sql`select valeur from curseurs where cle = 'gmail'`)[0]?.valeur ?? null;
    const avant = await curseur();
    const panne = (m as unknown as { pannes?: Set<string> }).pannes;
    assert.ok(panne !== undefined, 'faux Gmail sans panne injectable');
    panne.add(b.fil);
    const r1 = await p.passer(11);
    assert.equal((await h.sql`select statut from passages where id = ${r1.passageId}`)[0]?.statut, 'echec');
    assert.equal(await curseur(), avant, 'curseur inchangé après l\'échec');
    panne.delete(b.fil);
    await p.passer(16);
    for (const c of [a, b]) assert.deepEqual((await envoisDu(h, c.fil)).map((x) => x.code_message), ['T2'], `une seule réponse sur ${c.fil}`);
    assert.equal(p.m.envoyes.length, 2, 'aucun doublon à la reprise');
    const rapport = (await photo(h) as unknown as { rapport?: { texte: string } }).rapport;
    assert.ok(rapport !== undefined, 'photo sans rapport quotidien');
    verifierSansDonneeClient(rapport.texte);
    assert.match(rapport.texte, /Réponse tirée de la base/);
    assert.deepEqual(p.manquements.filter((x) => !x.startsWith('passage_en_echec')), []);
  });

  aucunTodoDevenuVert();
});
