// Parcours de conversation (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot conversation seul) : P1b, P3b, P4 jusqu'à la fiche,
// P11 (sortie sûre après T2, hors todo ; clôture après T11, en todo), P3-relance et P12 (en todo). Phases D0 puis A (D-H6). Par parcours : D, la fin en défaut, et I, les invariants, hors todo ; F, la fin attendue en tout automatique, en
// todo CONVERSATION tant que le lot n'a pas livré. La rupture qui explique chaque F est dans son nom. Sur base locale jetable : SAV_TEST_DATABASE_URL.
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
  };
  for (const k of ['p1b', 'p4', 'p11', 'p11i'] as const) poser(m, c[k]);
  poser(m, c.p3b);
  m.fils.get(c.p3b.fil)!.messages[0]!.piecesJointes = true;
  await p.passer(11);
  repondre(m, c.p1b, 'r', 'Merci, avez-vous des nouvelles de mon colis ?', 'suivi_colis', `${n}11`);
  const n4 = `${n}04`;
  m.commandes.set(`#${n4}`, commande(`#${n4}`, c.p4.cliente));
  m.expeditions.push(expedition(`#${n4}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
  repondre(m, c.p4, 'r', `Ma commande est la ${n4}.`, 'livre_non_recu', n4);
  repondre(m, c.p11, 'r', 'Merci beaucoup', 'sans_demande', null);
  repondre(m, c.p11i, 'r', 'Merci beaucoup', 'sans_demande', null);
  await p.passer(16);
  await p.passer(11); // passage sans entrée
  // Une autre cliente écrit (sans commande, aucun ticket) : le rattachement fait courir cloreInactifs, seul chemin de clos_le par l'inactivité.
  const t = 'Bonjour, une question sur ma livraison, je n\'ai pas mon numéro sous la main.';
  poser(m, { fil: `${ph}c00000000099d`, cliente: `conv-${ph}-autre@exemple.test`, id: `c${ph}d`, texte: t, sortie: classement({ intention: 'suivi_colis', numero: null, passages: [t] }) });
  await p.passer(16);
  return { p, c };
}

const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`];
const decisionsDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select id, route, code_message, motif from decisions where fil_id = ${fil} order by id`];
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
    });
    it('I : invariants de chaque passage (jamais deux réponses, réservation avant chaque appel, aucun appel dehors)', () => {
      assert.deepEqual(a.p.manquements, []);
    });
    aFaire('CONVERSATION', 'P1b F : réponse de la cliente après T2, une T66 par réclamation, aucun ticket neuf, pas clos (ruptures : jobs/passage.ts ne charge pas les réclamations ouvertes de la cliente, stocke.reclamations, ni les réglages, reponseReclamationActive jamais posé, lot L5, L5-PASSAGE-STOCKE ; T66 en ombre seule, MESSAGES_OMBRE_SEULE, jusqu\'à porteT66, L5, et la validation de son texte, L2-T66-TEXTE ; le routeur répond T66 depuis L2)', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual((await envoisDu(h, a.c.p1b.fil)).map((x) => x.code_message), ['T2', 'T66']);
      assert.equal(a.p.m.tickets.filter((t) => t.commande === a.c.p1b.commande!.numero).length, 1);
      assert.equal(await closLe(h, a.c.p1b.fil), null);
    });
    aFaire('CONVERSATION', 'P3b F : photos dès le premier message, fiche de validation ouverte directement (ruptures, dans l\'ordre : 1, commande_incomplete_r10, jobs/entree.ts:884-885 ; r10 levé à la main, sonde du 2026-11-21 avec les lignes Futurlog de la fixture, la décision reste piece_jointe_inattendue, branche P3b de core/route.ts non atteinte, cause non instrumentée ; puis jobs/passage.ts ne rouvre pas la fiche sur pieces_rattachees du premier message, jobs/passage.ts:810-846, lot L5)', async () => {
      assert.equal((await h.sql`select count(*)::int as n from validations_dossier v join dossiers_fils f on f.dossier_id = v.dossier_id where f.fil_id = ${a.c.p3b.fil}`)[0]!.n, 1);
      assert.deepEqual(await envoisDu(h, a.c.p3b.fil), []);
    });
    aFaire('CONVERSATION', 'P4 F : livré non reçu sans n°, une T6, puis la réponse avec n° reçoit une T7, aucune T8 (rupture : jobs/passage.ts ne rend pas la conversation en attente du n° au routeur, stocke.conversation, lot L5 ; la reprise est lue depuis L1 et L2)', async () => {
      assert.deepEqual((await envoisDu(h, a.c.p4.fil)).map((x) => x.code_message), ['T6', 'T7']);
    });
    // P11 après T2, hors todo (revue du 2026-11-21) : la décision du « merci » est reponse_apres_modele, avant toute lecture du réglage ; ce test fixe
    // la sortie sûre d'aujourd'hui (exception à traiter, aucune réponse, non clos, tuée par le mutant « toute clôture sans condition »), il ne prouve
    // PAS le réglage cloture_sur_remerciement : sa garde « au repos » et sa porte se prouvent dans core/route-conversation.test.ts (D-C8).
    it('P11 après T2 : « merci » seul, cloture_sur_remerciement=auto : reponse_apres_modele à traiter, aucune réponse, dossier non clos', async () => {
      assert.deepEqual(manquantes, []);
      const x = await decisionsDu(h, a.c.p11.fil);
      assert.deepEqual(x.map((y) => [y.route, y.code_message, y.motif]), [['flux_1_C', 'T2', 'colis_immobile_reclamation'], ['exception', null, 'reponse_apres_modele']]);
      assert.ok((await photo(h)).aTraiter.some((t) => t.id === x[1]!.id), 'à traiter');
      assert.deepEqual((await envoisDu(h, a.c.p11.fil)).map((y) => y.code_message), ['T2']);
      assert.equal(await closLe(h, a.c.p11.fil), null);
    });
    it('P11 après T11 : la T11 est partie avant le « merci »', async () => {
      assert.deepEqual((await envoisDu(h, a.c.p11i.fil)).map((y) => [y.code_message, y.statut]), [['T11', 'envoye']]);
    });
    aFaire('CONVERSATION', 'P11 F : « merci » seul après T11, cloture_sur_remerciement=auto : aucune réponse, aucune exception, dossier clos (décision d\'aujourd\'hui reponse_apres_modele ; ruptures : jobs/passage.ts ne transmet ni les réglages, clotureFormuleActive jamais posé, ni la conversation au repos, stocke.conversation, L5-PASSAGE-STOCKE ; le « Re: » de l\'objet entre dans l\'unité, L2-MERCI-SOUS-RE)', async () => {
      const x = await decisionsDu(h, a.c.p11i.fil);
      assert.deepEqual(x.at(-1) && [x.at(-1)!.route, x.at(-1)!.motif], ['aucune_action', 'cloture_formule']);
      assert.deepEqual((await envoisDu(h, a.c.p11i.fil)).map((y) => y.code_message), ['T11']);
      assert.notEqual(await closLe(h, a.c.p11i.fil), null);
    });
  });

  // Revue du 2026-11-21 : P3-relance et P12 (auto-parcours.md §7) déclarés en todo ; le corps affirme d'abord ce qui manque au harnais.
  aFaire('CONVERSATION', 'P3-relance : T4 puis aucune réponse, une seule T24 à J+4 ouvrés, puis l\'équipe (garde_fin_attente), jamais de seconde relance (ruptures : T4 arrêtée par commande_incomplete_r10, jobs/entree.ts:884-885 ; harnais sans validerTextes, porte H8 des relances ; jobs/echeances.ts:89-101, rupture 4)', async () => {
    assert.equal(typeof (H as Record<string, unknown>).validerTextes, 'function', 'harnais sans validerTextes');
  });
  aFaire('CONVERSATION', 'P12 : planifié sur une semaine, faux Gmail en erreur au second fil puis reprise : passage en échec, curseur inchangé, aucun doublon, rapport sans donnée cliente (ruptures 4, 5, 29 ; photo sans rapport quotidien, faux Gmail sans panne, H0-PARCOURS-RESTANTS)', async () => {
    assert.ok('rapport' in await photo(h), 'photo sans rapport quotidien');
  });

  aucunTodoDevenuVert();
});
