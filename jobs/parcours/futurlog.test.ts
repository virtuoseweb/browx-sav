// Parcours Futurlog (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot futurlog seul) : P1 complet. Colis à 40 immobile, F1 et T2 ;
// e-mail de suivi du ticket par Futurlog (Zendesk, authentifié) ; colis passé à 90 ; trente et un jours. Phases D0 puis A (D-H6). D et I hors todo ;
// F en todo FUTURLOG. Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MARQUEUR_ZENDESK } from '../../core/futurlog-mail.ts';
import { FLUX } from '../../store/db.ts';
import { depotDossiers, estClos } from '../../store/dossiers.ts';
import {
  BOITE, JOUR_MS, aFaire, aucunTodoDevenuVert, baseDuHarnais, classement, commande, expedition, monde, phase, photo, poser, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

// E-mail de suivi d'un ticket par Futurlog : domaine Zendesk exact, authentifié par Google, marqueur et n° de ticket dans le corps.
function mailFuturlog(m: Monde, fil: string, id: string, ticket: string): void {
  m.ecrireMessage(fil, {
    id, labelIds: ['INBOX'], date: Date.now(), objet: `[Futurlog] Mise à jour de votre demande (${ticket})`, piecesJointes: false, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }],
    entetes: { 'message-id': `<${id}@futurlog.zendesk.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=futurlog.zendesk.com' },
    de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' },
    texte: `${MARQUEUR_ZENDESK}\n\nVotre demande (${ticket}) a été mise à jour.\n`,
  });
}

// Message d'une autre cliente sur un autre fil, sans commande (aucun ticket) : il fait courir le rattachement, donc cloreInactifs (store/dossiers.ts),
// seul chemin qui écrit clos_le par l'inactivité (auto-parcours.md §7 : « relu après qu'un message d'un autre demandeur a déclenché cloreInactifs »).
function declencheur(m: Monde, ph: string, k: string): void {
  const texte = `Bonjour, je n'ai pas encore reçu de nouvelles de ma livraison (${ph}${k}).`;
  poser(m, { fil: `${ph}a00000000d${k}`, cliente: `flog-autre-${ph}-${k}@exemple.test`, id: `fd${ph}${k}`, texte, sortie: classement({ intention: 'suivi_colis', numero: null, passages: [texte] }) });
}

interface Course { p: Phase; c: Cas; mailFil: string }
async function jouer(h: BaseHarnais, m: Monde, ph: string, numero: string): Promise<Course> {
  const p = phase(h, m);
  const cliente = `flog-${ph}@exemple.test`;
  const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
  const c: Cas = {
    fil: `${ph}a0000000000f001`, cliente, id: `f${ph}1`, texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }),
    commande: commande(`#${numero}`, cliente), expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
  poser(m, c);
  await p.passer(11);
  // Futurlog écrit sur le ticket (n° rendu par le faux, ou un n° fictif en ombre où aucun ticket n'existe).
  const ticket = m.tickets.length > 0 ? '100001' : '199999';
  const mailFil = `${ph}a0000000000f00a`;
  mailFuturlog(m, mailFil, `z${ph}1`, ticket);
  await p.passer(16);
  // Le colis est livré : état 90.
  m.expeditions.splice(0, m.expeditions.length, expedition(`#${numero}`, 90, { expedieLe: new Date(Date.now() - 8 * JOUR_MS) }));
  await p.passer(11);
  await p.passer(16);
  // Trente et un jours sans nouvelle de la cliente, puis une autre cliente écrit : passage.
  await h.horloge.avancer(31 * JOUR_MS);
  declencheur(m, ph, '031');
  await p.passer(11);
  return { p, c, mailFil };
}

const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`];
// Dossier du fil lu par le vrai dépôt (colonnes de l'attente Futurlog et de la fiche comprises), jugé par estClos.
const closLu = async (h: BaseHarnais, fil: string): Promise<{ closLe: Date | null; clos: boolean }> => {
  const [d] = await depotDossiers(h.db).dossiersDuFil(fil);
  assert.ok(d !== undefined, `dossier du fil ${fil}`);
  return { closLe: d.closLe, clos: estClos(d, new Date()) };
};
const closLe = async (h: BaseHarnais, fil: string) => (await h.sql`select o.clos_le from dossiers o join dossiers_fils f on f.dossier_id = o.id where f.fil_id = ${fil}`)[0]?.clos_le ?? null;

describe('parcours Futurlog sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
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
      d = await jouer(h, monde(h, {}), 'd0', '29001');
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture', () => {
      assert.deepEqual(d.p.manquements, []);
      assert.deepEqual(d.p.m.envoyes, []);
      assert.deepEqual(d.p.m.tickets, []);
    });
    it('P1 D : F1 et T2 en ombre ; le colis livré et l\'e-mail Futurlog ne produisent aucun envoi ni ticket', async () => {
      const x = await h.sql`select route, code_message, actions from decisions where fil_id = ${d.c.fil} order by id`;
      assert.deepEqual([x[0]!.route, x[0]!.code_message, x[0]!.actions], ['flux_1_C', 'T2', ['F1']]);
      assert.deepEqual(await envoisDu(h, d.c.fil), []);
      assert.equal((await h.sql`select count(*)::int as n from tickets`)[0]!.n, 0);
    });
  });

  describe('A : tout automatique, formules Futurlog vides', () => {
    let a: Course;
    let manquantes: string[];
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, { ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])), suivi_reclamation_livre: 'oui' })).manquantes;
      a = await jouer(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'a1', '29002');
    });
    it('I : invariants de chaque passage ; un seul ticket F1, aucune relance vers Futurlog', () => {
      assert.deepEqual(a.p.manquements, []);
      assert.equal(a.p.m.tickets.length, 1);
      assert.match(a.p.m.tickets[0]!.sujet, /^29002 /);
    });
    it('P1 A jusqu\'à T2 : un ticket F1 créé, une T2 envoyée', async () => {
      assert.deepEqual((await envoisDu(h, a.c.fil))[0], { code_message: 'T2', statut: 'envoye' });
      assert.deepEqual([...await h.sql`select code_action, statut from tickets where commande = '#29002'`].map((t) => t.code_action), ['F1']);
    });
    aFaire('FUTURLOG', 'P1 F : e-mail Futurlog lu « autre » : une exception mail_futurlog_a_lire à traiter (rupture : jobs/passage.ts, aucune exception)', async () => {
      const f = await photo(h);
      assert.ok(f.aTraiter.some((x) => x.motif === 'mail_futurlog_a_lire'), JSON.stringify(f.aTraiter));
    });
    aFaire('FUTURLOG', 'P1 F : colis à 90, une T86, F1 levé, dossier clos à J+31 (ruptures : suivi_reclamation_livre absent, jobs/passage.ts ; F1 jamais levé, l\'attente Futurlog garde le dossier ouvert au rattachement de J+31, store/dossiers.ts requeteCloreInactifs)', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual((await envoisDu(h, a.c.fil)).map((x) => x.code_message), ['T2', 'T86']);
      assert.deepEqual([...await h.sql`select statut from tickets where commande = '#29002'`].map((t) => t.statut), ['leve']);
      assert.notEqual(await closLe(h, a.c.fil), null);
    });
  });

  // P1 sans nouvelle (auto-parcours.md §7 et §8, mutant « requeteCloreInactifs sans la condition d'attente Futurlog ») : colis resté à 40, F1 ouvert ;
  // à J+31 puis à J+90, une autre cliente écrit, le rattachement court : le dossier reste ouvert. Vert dès aujourd'hui (G13, tranche 3c).
  describe('A : sans nouvelle de Futurlog, F1 ouvert', () => {
    let p: Phase;
    let c: Cas;
    const lus: { closLe: Date | null; clos: boolean }[] = [];
    before(async () => {
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      const numero = '29003';
      const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
      c = {
        fil: 'a2a0000000000f03', cliente: 'flog-a2@exemple.test', id: 'fa23', texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }),
        commande: commande(`#${numero}`, 'flog-a2@exemple.test'), expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
      };
      poser(m, c);
      await p.passer(11);
      for (const [jours, k] of [[31, '931'], [59, '990']] as const) {
        await h.horloge.avancer(jours * JOUR_MS);
        declencheur(m, 'a2', k);
        await p.passer(11);
        lus.push(await closLu(h, c.fil));
      }
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une T2, aucune relance vers Futurlog', async () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual(p.m.tickets.map((t) => t.commande), ['#29003']);
      assert.deepEqual((await envoisDu(h, c.fil)).map((x) => x.code_message), ['T2']);
    });
    it('P1 A sans nouvelle : clos_le nul et estClos faux à J+31 puis à J+90, après le message d\'une autre cliente', () => {
      assert.equal(lus.length, 2);
      for (const l of lus) assert.deepEqual(l, { closLe: null, clos: false });
    });
  });

  aucunTodoDevenuVert();
});
