// Parcours d'information (h12/auto-parcours.md §7, lot H0.3) : P1 jusqu'à T2 et son second passage, P1c, P2 jusqu'à T3, P9 (BASE depuis une information
// créée par creerInformation, repli T15), P10 (réponse, puis échéance sans réponse), P11 sortie sûre.
// Vrai `main`, vrais dépôts, faux connecteurs stricts. Phases dans cet ordre (D-H6) : D0 (rien posé), puis A (tout automatique). Par parcours : D,
// la fin en défaut ; I, les invariants de toutes ses courses ; A, la fin en tout automatique. Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  JOUR_MS, aucunTodoDevenuVert, baseDuHarnais, classement, commande, expedition, formulaire, monde, phase, photo, poser, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';
import { FLUX } from '../../store/db.ts';
import { creerInformation } from '../../store/connaissance.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

type Intention = Parameters<typeof classement>[0]['intention'];
// Un cas par parcours et par phase : préfixe de fil propre (d0 ou a1), cliente et commande uniques.
function cas(ph: string, k: string, numero: string | null, intention: Intention, texte: string, etat: number | null = null): Cas {
  const cliente = `info-${ph}-${k}@exemple.test`;
  return {
    fil: `${ph}f000000000${k}`, cliente, id: `i${ph}${k}`, texte, sortie: classement({ intention, numero, passages: [texte] }),
    commande: numero === null ? undefined : commande(`#${numero}`, cliente),
    expedition: numero === null || etat === null ? undefined : expedition(`#${numero}`, etat, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
}

interface Course { p: Phase; c: Record<string, Cas> }

// Joue une phase : P1c a besoin de quatre jours ouvrés d'observations avant le message ; P10 reçoit une réponse au passage suivant ; puis un
// dernier passage sans entrée.
async function jouer(h: BaseHarnais, m: Monde, ph: string, n: number): Promise<Course> {
  const p = phase(h, m);
  const c = {
    p1: cas(ph, '0001', `${n}01`, 'suivi_colis', `Bonjour, où est ma commande ${n}01 ? Merci`, 40),
    p1c55: cas(ph, '0055', `${n}55`, 'suivi_colis', `Bonjour, où est ma commande ${n}55 ?`),
    p1c60: cas(ph, '0060', `${n}60`, 'suivi_colis', `Bonjour, où est ma commande ${n}60 ?`),
    p2: cas(ph, '0002', `${n}02`, 'retractation', `Bonjour, je souhaite me rétracter et vous retourner ma commande ${n}02.`, 90),
    p9: cas(ph, '0009', null, 'autre_sav', 'Ce coffret contient-il un miroir ?'),
    // Repli T15 : une question que la base ne couvre pas (le faux Claude le dit en A ; en D0, rien n'est demandé).
    p9r: cas(ph, '009f', null, 'autre_sav', 'Ce pinceau se lave-t-il en machine ?'),
    // P10 sans réponse : T9, puis rien jusqu'à l'échéance.
    p10s: cas(ph, '010f', null, 'suivi_colis', 'Bonjour, ma commande n arrive pas, pouvez-vous voir ? Merci'),
    p10: cas(ph, '0010', null, 'suivi_colis', 'Bonjour, ma commande n arrive pas, pouvez-vous voir ?'),
    p11: cas(ph, '0011', null, 'sans_demande', 'Merci beaucoup'),
  };
  for (const k of ['p1c55', 'p1c60'] as const) {
    const numero = c[k].commande!.numero;
    m.commandes.set(numero, c[k].commande!);
    m.expeditions.push(expedition(numero, Number(numero.slice(-2)), { expedieLe: new Date(Date.now() - 2 * JOUR_MS) }));
  }
  for (let i = 0; i < 8; i++) await p.passer(i % 2 ? 16 : 11);
  for (const k of ['p1', 'p2', 'p10', 'p10s'] as const) poser(m, c[k]);
  for (const k of ['p1c55', 'p1c60'] as const) poser(m, { ...c[k], commande: undefined });
  for (const k of ['p9', 'p9r'] as const) {
    m.classements.push({ texte: c[k].texte, sortie: c[k].sortie });
    m.ecrireMessage(c[k].fil, formulaire({ id: c[k].id, cliente: c[k].cliente, date: new Date(), categorie: 'Question sur un produit', texte: c[k].texte }));
  }
  await p.passer(11);
  // P10 : la cliente répond à T9 avec son n° (fil identique), passage suivant.
  const n10 = `${n}10`;
  m.commandes.set(`#${n10}`, commande(`#${n10}`, c.p10.cliente));
  m.expeditions.push(expedition(`#${n10}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }));
  const r10 = `Voici mon numéro de commande : ${n10}`;
  m.classements.push({ texte: r10, sortie: classement({ intention: 'suivi_colis', numero: n10, passages: [r10] }) });
  m.ecrireMessage(c.p10.fil, { ...m.fils.get(c.p10.fil)!.messages[0]!, id: `${c.p10.id}r`, date: Date.now(), texte: r10, entetes: { ...m.fils.get(c.p10.fil)!.messages[0]!.entetes, 'message-id': `<${c.p10.id}r@exemple.test>` } });
  await p.passer(16);
  // P11 en dernier, seul dans son passage : un « merci » compte preuve_invalide et ouvre le disjoncteur global (3 % sur 3 jours, jobs/disjoncteur.ts),
  // ce qui retiendrait les envois des autres parcours du même passage.
  poser(m, c.p11);
  await p.passer(11);
  return { p, c };
}

const PHRASE_BASE = 'Le coffret fictif contient un miroir de poche.';
const decisionsDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select route, code_message, actions, motif from decisions where fil_id = ${fil} order by id`];
const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} order by id`];
const ticketsDe = async (h: BaseHarnais, numero: string) => [...await h.sql`select code_action, statut from tickets where commande = ${numero} order by id`];

describe('parcours d\'information sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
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
    let fin: { appels: number; decisions: number };
    before(async () => {
      d = await jouer(h, monde(h, {}), 'd0', 180);
      const avant = (await h.sql`select count(*)::int as n from decisions`)[0]!.n as number;
      const appels = d.p.m.journalAppels.length;
      await d.p.passer(11); // second passage sans entrée
      fin = { appels: d.p.m.journalAppels.filter((a, i) => i >= appels && !['listerFils', 'lireExpeditions'].includes(a.outil)).length, decisions: ((await h.sql`select count(*)::int as n from decisions`)[0]!.n as number) - avant };
    });
    it('I : invariants de chaque passage de la phase, aucun appel d\'écriture, aucun appel à Claude', () => {
      assert.deepEqual(d.p.manquements, []);
      assert.deepEqual(d.p.m.envoyes, []);
      assert.deepEqual(d.p.m.tickets, []);
    });
    it('P1 D : F1 et T2 décidés en ombre (flux_1_C), aucun ticket, aucun envoi ; le second passage ne décide rien et ne relit aucun fil', async () => {
      assert.deepEqual((await decisionsDu(h, d.c.p1.fil)).map((x) => [x.route, x.code_message, x.actions, x.motif]), [['flux_1_C', 'T2', ['F1'], 'colis_immobile_reclamation']]);
      assert.deepEqual(await envoisDu(h, d.c.p1.fil), []);
      assert.deepEqual(await ticketsDe(h, d.c.p1.commande!.numero), []);
      assert.deepEqual(fin, { appels: 0, decisions: 0 });
    });
    it('P1c D : états 55 et 60 immobiles, exception preuve_transporteur_absente visible, aucune réponse', async () => {
      const f = await photo(h);
      for (const c of [d.c.p1c55, d.c.p1c60]) {
        const [x] = await h.sql`select id, route, motif from decisions where fil_id = ${c.fil}`;
        assert.deepEqual([x!.route, x!.motif], ['exception', 'preuve_transporteur_absente']);
        assert.ok(f.aTraiter.some((a) => a.id === x!.id));
        assert.deepEqual(await envoisDu(h, c.fil), []);
      }
    });
    it('P9 D : question produit du formulaire, T15 décidée en ombre, aucune requête à Claude', async () => {
      assert.deepEqual((await decisionsDu(h, d.c.p9.fil)).map((x) => [x.route, x.code_message, x.motif]), [['modele_brow_x', 'T15', 'question_produit_attente']]);
      assert.ok(!d.p.m.violations.some((v) => v.startsWith('claude')));
      assert.deepEqual(await envoisDu(h, d.c.p9.fil), []);
    });
    it('P9 D, repli : question non couverte, T15 décidée en ombre, aucune requête à Claude', async () => {
      assert.deepEqual((await decisionsDu(h, d.c.p9r.fil)).map((x) => [x.route, x.code_message]), [['modele_brow_x', 'T15']]);
      assert.deepEqual(await envoisDu(h, d.c.p9r.fil), []);
    });
    it('P10 D : T9 en ombre, puis la réponse avec n° est décidée (suite), aucune relance', async () => {
      const x = await decisionsDu(h, d.c.p10.fil);
      assert.deepEqual(x[0] && [x[0].route, x[0].code_message, x[0].motif], ['modele_brow_x', 'T9', 't9_precision']);
      assert.equal(x.length, 2, 'la réponse est décidée');
      assert.notEqual(x[1]!.code_message, 'T9', 'jamais une seconde T9');
      assert.deepEqual(await envoisDu(h, d.c.p10.fil), []);
    });
    it('P11 D : « merci » seul, sortie sûre : exception visible, aucune réponse', async () => {
      const f = await photo(h);
      const [x] = await h.sql`select id, route from decisions where fil_id = ${d.c.p11.fil}`;
      assert.equal(x!.route, 'exception');
      assert.ok(f.aTraiter.some((a) => a.id === x!.id));
    });
    it('P2 D : rétractation à 90, T3 décidée en ombre, aucune fiche réelle, aucun envoi', async () => {
      const x = await decisionsDu(h, d.c.p2.fil);
      assert.deepEqual(x.map((y) => [y.route, y.code_message]), [['flux_2', 'T3']]);
      assert.equal((await h.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 0);
      assert.deepEqual(await envoisDu(h, d.c.p2.fil), []);
    });
  });

  describe('A : tout automatique', () => {
    let a: Course;
    let manquantes: string[];
    let fin: { envois: number; decisions: number };
    let comptesFin: Record<string, number>;
    before(async () => {
      // Le « merci » de D0 a ouvert le disjoncteur global : la fenêtre de trois jours passe, puis l'administration le referme flux par flux.
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])))).manquantes;
      // P9 : une information vérifiée par l'équipe, par le vrai dépôt (store/connaissance.ts) ; le faux Claude rédige depuis elle, ou dit « non couvert ».
      const info = await creerInformation(h.db, {
        origine: 'equipe', sujet: 'Coffret', question: 'Le coffret contient-il un miroir ?', reponse: PHRASE_BASE, sources: [], auteur: 'equipe@browx.example', etat: 'verifiee',
      });
      a = await jouer(h, monde(h, {
        permis: ['envoyer', 'creerTicket', 'claude'],
        claude: (requete) => requete.includes('miroir')
          ? { couverte: true, phrases: [{ contenu: PHRASE_BASE, informations: [info.id] }], question_reformulee: 'Miroir dans le coffret ?', citations: ['Ce coffret contient-il un miroir'], confiance: 'haute' }
          : { couverte: false, phrases: [], question_reformulee: 'Pinceau lavable en machine ?', citations: ['Ce pinceau se lave-t-il en machine'], confiance: 'haute' },
      }), 'a1', 181);
      const [e, dd] = [(await h.sql`select count(*)::int as n from envois`)[0]!.n as number, (await h.sql`select count(*)::int as n from decisions`)[0]!.n as number];
      await a.p.passer(11);
      fin = { envois: ((await h.sql`select count(*)::int as n from envois`)[0]!.n as number) - e, decisions: ((await h.sql`select count(*)::int as n from decisions`)[0]!.n as number) - dd };
      comptesFin = (await h.sql`select comptes from passages order by id desc limit 1`)[0]!.comptes as Record<string, number>;
      // P10 sans réponse : l'échéance de la T9 passe (dix jours), puis un passage.
      await h.horloge.avancer(10 * JOUR_MS);
      await a.p.passer(11);
    });
    it('I : toutes les clés posées, invariants de chaque passage', () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(a.p.manquements, []);
    });
    it('P1 A : un ticket F1 créé, une T2 envoyée, aucune relance ; le second passage n\'écrit rien', async () => {
      assert.deepEqual(await ticketsDe(h, a.c.p1.commande!.numero), [{ code_action: 'F1', statut: 'cree' }]);
      assert.deepEqual(await envoisDu(h, a.c.p1.fil), [{ code_message: 'T2', statut: 'envoye' }]);
      assert.equal(a.p.m.envoyes.filter((e) => e.filId === a.c.p1.fil).length, 1);
      assert.equal(a.p.m.tickets.filter((t) => t.commande === a.c.p1.commande!.numero).length, 1);
      assert.deepEqual(fin, { envois: 0, decisions: 0 });
      // Fidélité du faux Gmail : nos envois sont dans leurs fils, le passage suivant les liste dans in:sent (compte du passage).
      assert.ok((comptesFin.fils_listes_envoyes ?? 0) >= 3, JSON.stringify(comptesFin));
    });
    it('P1c A : même exception, aucun ticket, aucune réponse', async () => {
      for (const c of [a.c.p1c55, a.c.p1c60]) {
        assert.deepEqual((await decisionsDu(h, c.fil)).map((x) => x.motif), ['preuve_transporteur_absente']);
        assert.deepEqual(await envoisDu(h, c.fil), []);
        assert.deepEqual(await ticketsDe(h, c.commande!.numero), []);
      }
    });
    it('P9 A : question couverte par l\'information créée par l\'équipe : une seule réponse, BASE, jamais T15 en plus', async () => {
      const e = (await envoisDu(h, a.c.p9.fil)).filter((x) => x.statut !== 'annule');
      assert.deepEqual(e.map((x) => [x.code_message, x.statut]), [['BASE', 'envoye']]);
      const corps = a.p.m.envoyes.filter((x) => x.filId === a.c.p9.fil).map((x) => x.texte);
      assert.equal(corps.length, 1);
      assert.match(corps[0]!, /Le coffret fictif contient un miroir de poche\./);
    });
    it('P9 A, repli : question non couverte, une seule T15, jamais BASE', async () => {
      const e = (await envoisDu(h, a.c.p9r.fil)).filter((x) => x.statut !== 'annule');
      assert.deepEqual(e.map((x) => [x.code_message, x.statut]), [['T15', 'envoye']]);
    });
    it('P10 A sans réponse : une T9, puis à l\'échéance la conversation revient à l\'équipe, aucune relance ni seconde T9', async () => {
      assert.deepEqual((await envoisDu(h, a.c.p10s.fil)).map((x) => [x.code_message, x.statut]), [['T9', 'envoye']]);
      // L'échéance rend la conversation à l'équipe (core/conversation.ts, issue `equipe`, compte echeances_equipe) : aucune ligne a_traiter n'est écrite,
      // la demande se lit dans « Demandes non réglées » (suite P10-ECHEANCE-A-TRAITER).
      const [cv] = await h.sql`select c.etape, c.attente_de, c.relances from conversations c join dossiers_fils f on f.dossier_id = c.dossier_id where f.fil_id = ${a.c.p10s.fil}`;
      assert.deepEqual(cv && { ...cv }, { etape: 'equipe', attente_de: 'equipe', relances: 0 });
    });
    it('P10 A : une T9 envoyée, la réponse décidée, jamais de relance ni de seconde T9', async () => {
      const e = await envoisDu(h, a.c.p10.fil);
      assert.equal(e.filter((x) => x.code_message === 'T9').length, 1);
      assert.equal((await decisionsDu(h, a.c.p10.fil)).length, 2);
    });
    it('P11 A : « merci » seul, exception visible, aucune réponse', async () => {
      assert.deepEqual(await envoisDu(h, a.c.p11.fil), []);
      assert.deepEqual((await decisionsDu(h, a.c.p11.fil)).map((x) => x.route), ['exception']);
    });
    it('P2 A : une T3 envoyée, aucune fiche', async () => {
      assert.deepEqual(await envoisDu(h, a.c.p2.fil), [{ code_message: 'T3', statut: 'envoye' }]);
    });
  });

  aucunTodoDevenuVert();
});
