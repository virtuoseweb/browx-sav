// Parcours Futurlog (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot futurlog seul) : P1 complet. Colis à 40 immobile, F1 et T2 ;
// e-mail de suivi du ticket par Futurlog (Zendesk, authentifié) ; colis passé à 90 ; trente et un jours. Phases D0 puis A (D-H6). Aucun todo FUTURLOG.
// Sur base locale jetable : SAV_TEST_DATABASE_URL.
// Lot B (h12/auto-futurlog.md D-F2 a, D-F4, décision révisée) : T86 « colis livré » est retiré (ce serait une seconde réponse sur le message auquel T2
// a répondu) ; un colis relu à 90 après le ticket, T2 parti et aucune réponse de Futurlog à lire, lève F1 sans e-mail sous `suivi_reclamation_livre`
// = `lever` (administration), la demande se ferme trente et un jours après la levée ; en `equipe` (défaut), une exception, une seule.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MARQUEUR_ZENDESK } from '../../core/futurlog-mail.ts';
import { FLUX } from '../../store/db.ts';
import { depotDossiers, estClos } from '../../store/dossiers.ts';
import {
  BOITE, EQUIPE, JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, cliquer, commande, expedition, monde, phase, photo, poser, regler, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

// E-mail de suivi d'un ticket par Futurlog : domaine Zendesk exact, authentifié par Google, marqueur et n° de ticket dans le corps.
function mailFuturlog(m: Monde, fil: string, id: string, ticket: string, phrase = ''): void {
  m.ecrireMessage(fil, {
    id, labelIds: ['INBOX'], date: Date.now(), objet: `[Futurlog] Mise à jour de votre demande (${ticket})`, piecesJointes: false, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }],
    entetes: { 'message-id': `<${id}@futurlog.zendesk.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=futurlog.zendesk.com' },
    de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' },
    texte: `${MARQUEUR_ZENDESK}\n\n${phrase === '' ? '' : `${phrase}\n`}Votre demande (${ticket}) a été mise à jour.\n`,
  });
}

// Message d'une autre cliente sur un autre fil, sans commande (aucun ticket) : il fait courir le rattachement, donc cloreInactifs (store/dossiers.ts),
// seul chemin qui écrit clos_le par l'inactivité (auto-parcours.md §7 : « relu après qu'un message d'un autre demandeur a déclenché cloreInactifs »).
function declencheur(m: Monde, ph: string, k: string): void {
  // Sans « pas reçu » : « reçu de nouvelles » est lu non-réception par le lexique, et sans n° ce message recevrait T6 (2026-12-01), un e-mail après T2.
  const texte = `Bonjour, je n'ai aucune nouvelle de ma livraison (${ph}${k}).`;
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
  // Futurlog écrit sur le ticket (n° rendu par le faux et relu en base, ou un n° fictif en ombre où aucun ticket n'existe).
  const ticket = (await ticketDe(h, `#${numero}`))?.numero ?? '199999';
  const mailFil = `${ph}a0000000000f00a`;
  mailFuturlog(m, mailFil, `z${ph}1`, ticket);
  await p.passer(19);
  // Le colis est livré : état 90.
  m.expeditions.splice(0, m.expeditions.length, expedition(`#${numero}`, 90, { expedieLe: new Date(Date.now() - 8 * JOUR_MS) }));
  await p.passer(11);
  await p.passer(19);
  // Trente et un jours sans nouvelle de la cliente, puis une autre cliente écrit : passage.
  await h.horloge.avancer(31 * JOUR_MS);
  declencheur(m, ph, '031');
  await p.passer(11);
  return { p, c, mailFil };
}

const ticketDe = async (h: BaseHarnais, commande: string): Promise<{ id: number; numero: string; dossier: number } | undefined> => {
  const [t] = await h.sql`select id, ticket_futurlog, dossier_id from tickets where commande = ${commande} and ticket_futurlog is not null`;
  return t === undefined ? undefined : { id: t.id as number, numero: t.ticket_futurlog as string, dossier: t.dossier_id as number };
};
const aLire = async (h: BaseHarnais) => (await photo(h)).aTraiter.filter((x) => x.motif === 'mail_futurlog_a_lire');

// Réclamation ouverte (lot A2) : colis à 40, F1 créé et T2 envoyée ; cinq jours plus tard, Futurlog écrit sur le ticket (formule `phrase` ou aucune).
// Les cinq jours séparent la dernière activité d'avant (T2) de la réponse de Futurlog : la clôture à trente jours doit partir de la réponse (ou du clic).
async function reclamation(h: BaseHarnais, m: Monde, ph: string, numero: string, phrase: string): Promise<Course & { ticket: { id: number; numero: string; dossier: number }; reponseLe: Date }> {
  const p = phase(h, m);
  const cliente = `flog-${ph}@exemple.test`;
  const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
  const c: Cas = {
    fil: `${ph}a0000000000f001`, cliente, id: `f${ph}1`, texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }),
    commande: commande(`#${numero}`, cliente), expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
  poser(m, c);
  await p.passer(11);
  const ticket = await ticketDe(h, `#${numero}`);
  assert.ok(ticket !== undefined, `ticket F1 de #${numero}`);
  await h.horloge.avancer(5 * JOUR_MS);
  const mailFil = `${ph}a0000000000f00a`;
  const reponseLe = new Date();
  mailFuturlog(m, mailFil, `z${ph}1`, ticket.numero, phrase);
  await p.passer(19);
  await p.passer(11);
  return { p, c, mailFil, ticket, reponseLe };
}
// Une autre cliente écrit `jours` après `depuis` (au créneau suivant, jusqu'à trois jours de plus un week-end : 26 reste sous les trente jours, 31 au-delà) :
// le rattachement court (cloreInactifs) ; rend l'état relu du dossier.
async function apres(h: BaseHarnais, r: Course, ph: string, depuis: Date, jours: number, k: string): Promise<{ closLe: Date | null; clos: boolean }> {
  await h.horloge.aller(new Date(depuis.getTime() + jours * JOUR_MS));
  declencheur(r.p.m, ph, k);
  await r.p.passer(11);
  return closLu(h, r.c.fil);
}

// Colis livré (lot B) : colis à 40, F1 et T2 ; `jours` plus tard, le faux Futurlog rend 90 (lu par observer), aucune réponse de Futurlog ; une autre
// cliente écrit (le rattachement court) ; deux passages.
async function livre(h: BaseHarnais, m: Monde, ph: string, numero: string, jours: number): Promise<Course & { ticket: { id: number; numero: string; dossier: number } }> {
  const p = phase(h, m);
  const cliente = `flog-${ph}@exemple.test`;
  const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
  const c: Cas = {
    fil: `${ph}a0000000000f001`, cliente, id: `f${ph}1`, texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }),
    commande: commande(`#${numero}`, cliente), expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
  poser(m, c);
  await p.passer(11);
  const ticket = await ticketDe(h, `#${numero}`);
  assert.ok(ticket !== undefined, `ticket F1 de #${numero}`);
  assert.deepEqual((await envoisDu(h, c.fil)).map((x) => x.code_message), ['T2'], 'T2 partie avant la livraison');
  await h.horloge.avancer(jours * JOUR_MS);
  m.expeditions.splice(0, m.expeditions.length, expedition(`#${numero}`, 90, { expedieLe: new Date(Date.now() - (jours + 6) * JOUR_MS) }));
  declencheur(m, ph, '000');
  await p.passer(11);
  await p.passer(19);
  return { p, c, mailFil: '', ticket };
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
      assert.deepEqual((await photo(h)).aTraiter.filter((x) => x.motif === 'reclamation_colis_livre'), [], 'aucune exception de colis livré sans ticket');
    });
  });

  describe('A : tout automatique, formules Futurlog vides', () => {
    let a: Course;
    let manquantes: string[];
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, { ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])), suivi_reclamation_livre: 'lever' })).manquantes;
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
    it('P1 F : e-mail Futurlog lu « autre » : une seule exception mail_futurlog_a_lire, sur le fil de la cliente, après trois relectures ; rien en D0', async () => {
      assert.deepEqual((await aLire(h)).map((x) => x.filId), [a.c.fil]);
      assert.deepEqual([...await h.sql`select statut from mails_futurlog`].map((x) => x.statut), ['autre']);
      assert.deepEqual([...await h.sql`select statut from tickets where commande = '#29002'`].map((t) => t.statut), ['cree'], 'une réponse « autre » ne lève rien');
    });
    // Lot B (défaut 10) : la réponse « autre » de Futurlog est déjà chez l'équipe ; le colis livré ensuite ne lève rien et n'écrit aucune exception
    // de plus, même en position `lever` ; aucun e-mail après T2 (T86 retiré) ; le dossier reste ouvert à J+31 (F1 attend la lecture de l'équipe).
    it('P1 F : colis à 90 après une réponse « autre » de Futurlog, position lever : F1 reste ouvert, aucune exception de colis livré, aucun e-mail après T2', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual((await envoisDu(h, a.c.fil)).map((x) => x.code_message), ['T2']);
      assert.deepEqual([...await h.sql`select statut from tickets where commande = '#29002'`].map((t) => t.statut), ['cree']);
      assert.deepEqual((await photo(h)).aTraiter.filter((x) => x.motif === 'reclamation_colis_livre'), []);
      assert.equal(await closLe(h, a.c.fil), null);
    });
  });

  // P1 sans nouvelle (auto-parcours.md §7 et §8, mutant « requeteCloreInactifs sans la condition d'attente Futurlog ») : colis resté à 40, F1 ouvert ;
  // à J+31 puis à J+90, une autre cliente écrit, le rattachement court : le dossier reste ouvert. Vert dès aujourd'hui (G13, tranche 3c).
  describe('A : sans nouvelle de Futurlog, F1 ouvert', () => {
    let p: Phase;
    let c: Cas;
    const lus: { closLe: Date | null; clos: boolean }[] = [];
    const decides: number[] = [];
    before(async () => {
      // creneauSuivant compte en heure d'hiver : un passage après fin mars ne lit rien. Le bloc part au début de l'hiver suivant, J+90 y reste.
      await h.horloge.aller(new Date('2027-11-02T06:00:00Z'));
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
        decides.push((await h.sql`select count(*)::int as n from decisions where fil_id = ${`a2a00000000d${k}`}`)[0]!.n as number);
      }
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une T2, aucune relance vers Futurlog', async () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual(p.m.tickets.map((t) => t.commande), ['#29003']);
      assert.deepEqual((await envoisDu(h, c.fil)).map((x) => x.code_message), ['T2']);
    });
    it('P1 A sans nouvelle : clos_le nul et estClos faux à J+31 puis à J+90, après le message d\'une autre cliente', () => {
      assert.equal(lus.length, 2);
      assert.deepEqual(decides, [1, 1], 'chaque message de l\'autre cliente est lu par un passage réel (créneau d\'hiver)');
      for (const l of lus) assert.deepEqual(l, { closLe: null, clos: false });
    });
  });

  describe('A : formule « résolue » posée, réponse de Futurlog sur F1', () => {
    const PHRASE = 'Phrase de test fictive : votre demande est désormais réglée.';
    let r: Awaited<ReturnType<typeof reclamation>>;
    let manquantes: string[];
    const lus: { closLe: Date | null; clos: boolean }[] = [];
    before(async () => {
      // creneauSuivant compte en heure d'hiver : l'hiver suivant, pour que chaque passage tombe dans un créneau.
      await h.horloge.aller(new Date('2028-11-02T06:00:00Z'));
      manquantes = (await regler(h, { formules_futurlog_resolue: PHRASE })).manquantes;
      r = await reclamation(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'b1', '29004', PHRASE);
      lus.push(await apres(h, r, 'b1', r.reponseLe, 26, '026'), await apres(h, r, 'b1', r.reponseLe, 31, '031'));
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une T2, aucune relance vers Futurlog', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(r.p.m.tickets.map((t) => t.commande), ['#29004']);
      assert.deepEqual((await envoisDu(h, r.c.fil)).map((x) => x.code_message), ['T2']);
    });
    it('P1 F résolue : mail lu resolue, réclamation levée (F1 répondu), une exception à lire ; ouvert à réponse+26, clos à réponse+31', async () => {
      assert.deepEqual([...await h.sql`select statut from mails_futurlog where ticket_futurlog = ${r.ticket.numero}`].map((x) => x.statut), ['resolue']);
      assert.equal((await h.sql`select reclamation_depuis from conversations where dossier_id = ${r.ticket.dossier}`)[0]?.reclamation_depuis ?? null, null);
      assert.deepEqual((await aLire(h)).filter((x) => x.filId === r.c.fil).length, 1);
      assert.deepEqual(lus.map((l) => l.clos), [false, true]);
    });
  });

  // Lot A2, rupture 2 : aucune formule ne reconnaît la réponse (« autre ») ; l'équipe la lit dans Gmail puis clique « Réclamation réglée » (vraie action
  // serveur). Sans le clic, le dossier reste ouvert ; après, il se ferme trente jours après le clic.
  describe('A : réponse « autre », l\'équipe clique « Réclamation réglée »', () => {
    let r: Awaited<ReturnType<typeof reclamation>>;
    let cible: string;
    let refus: string;
    let aLireAvant: number;
    let aLireApres: number;
    const lus: { closLe: Date | null; clos: boolean }[] = [];
    before(async () => {
      await h.horloge.aller(new Date('2029-11-02T06:00:00Z'));
      r = await reclamation(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'c1', '29005', '');
      lus.push(await apres(h, r, 'c1', r.reponseLe, 31, '031'));
      const clic = new Date();
      refus = await cliquer(h, r.p.m, 'reglerReclamationAction', { dossier: String(r.ticket.dossier), id: String(r.ticket.id) });
      aLireAvant = (await aLire(h)).filter((x) => x.filId === r.c.fil).length;
      cible = await cliquer(h, r.p.m, 'reglerReclamationAction', { dossier: String(r.ticket.dossier), id: String(r.ticket.id), verifie: 'oui' });
      aLireApres = (await aLire(h)).filter((x) => x.filId === r.c.fil).length;
      lus.push(await apres(h, r, 'c1', clic, 26, '126'), await apres(h, r, 'c1', clic, 31, '131'));
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une T2, aucune relance vers Futurlog, aucun appel au clic', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(r.p.m.tickets.map((t) => t.commande), ['#29005']);
      assert.deepEqual((await envoisDu(h, r.c.fil)).map((x) => x.code_message), ['T2']);
      assert.deepEqual(r.p.m.dispatchs, []);
    });
    it('P1 F clic : sans la case refus ; avec, F1 levé (constat_equipe) et journalisé ; ouvert à réponse+31 sans clic, à clic+26, clos à clic+31', async () => {
      assert.equal(refus, `/dossiers/${r.ticket.dossier}?refus=verification_reclamation`);
      assert.equal(cible, `/dossiers/${r.ticket.dossier}?manuel=reclamation_reglee`);
      assert.deepEqual([...await h.sql`select statut from mails_futurlog where ticket_futurlog = ${r.ticket.numero}`].map((x) => x.statut), ['autre']);
      assert.deepEqual({ ...(await h.sql`select statut, detail from tickets where id = ${r.ticket.id}`)[0] }, { statut: 'leve', detail: 'constat_equipe' });
      assert.deepEqual([...await h.sql`select auteur, cle, avant, apres from journal_reglages where cle = 'reclamation_reglee'`].map((x) => ({ ...x })),
        [{ auteur: EQUIPE, cle: 'reclamation_reglee', avant: 'cree', apres: 'leve' }]);
      assert.deepEqual(lus.map((l) => l.clos), [false, false, true]);
    });
    it('P1 F clic : la réponse de Futurlog à lire est marquée traitée par le même clic (la demande quitte « À traiter »)', () => {
      assert.deepEqual([aLireAvant, aLireApres], [1, 0]);
    });
  });

  // Lot B (D-F2 a, défaut 8) : colis à 40, F1 et T2 ; trente-cinq jours sans nouvelle (F1 de plus de trente jours) ; le colis est relu à 90, aucune
  // réponse de Futurlog. Position `lever` : F1 levé sans e-mail (colis_livre), le dossier ne se ferme pas au passage de la levée ni à levée+26, il se
  // ferme à levée+31. Second passage : rien de plus.
  describe('A : colis livré sans réponse de Futurlog, position lever', () => {
    let r: Course & { ticket: { id: number; numero: string; dossier: number } };
    let manquantes: string[];
    let leveLe: Date;
    const lus: { closLe: Date | null; clos: boolean }[] = [];
    let detail: unknown;
    let envoyesApresT2: number;
    before(async () => {
      await h.horloge.aller(new Date('2030-11-04T06:00:00Z'));
      manquantes = (await regler(h, { suivi_reclamation_livre: 'lever' })).manquantes;
      r = await livre(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'l1', '29006', 35);
      envoyesApresT2 = r.p.m.envoyes.length - 1;
      const [t] = await h.sql`select detail, resultat_le from tickets where id = ${r.ticket.id}`;
      detail = t?.detail;
      leveLe = new Date(t!.resultat_le as string);
      lus.push(await closLu(h, r.c.fil));
      lus.push(await apres(h, r, 'l1', leveLe, 26, '026'), await apres(h, r, 'l1', leveLe, 31, '031'));
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une T2, aucune relance vers Futurlog, aucun e-mail après T2', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(r.p.m.tickets.map((t) => t.commande), ['#29006']);
      assert.deepEqual((await envoisDu(h, r.c.fil)).map((x) => x.code_message), ['T2']);
      assert.equal(envoyesApresT2, 0);
    });
    it('P1 F livré, lever : F1 levé (colis_livre) sans e-mail ni exception ; réclamation levée ; pas clos à la levée (F1 de plus de 30 jours) ni à levée+26, clos à levée+31', async () => {
      assert.equal(detail, 'colis_livre');
      assert.deepEqual([...await h.sql`select statut from tickets where id = ${r.ticket.id}`].map((t) => t.statut), ['leve']);
      assert.equal((await h.sql`select reclamation_depuis from conversations where dossier_id = ${r.ticket.dossier}`)[0]?.reclamation_depuis ?? null, null);
      assert.deepEqual((await photo(h)).aTraiter.filter((x) => x.filId === r.c.fil), []);
      assert.deepEqual(lus.map((l) => l.clos), [false, false, true]);
    });
  });

  // Lot B, position `equipe` (défaut prudent) : même colis livré, aucune levée ; une exception reclamation_colis_livre sur le fil de la cliente, une
  // seule après deux passages de plus ; aucun e-mail après T2.
  describe('A : colis livré sans réponse de Futurlog, position equipe', () => {
    let r: Course & { ticket: { id: number; numero: string; dossier: number } };
    let manquantes: string[];
    let exceptions: { filId: string }[];
    before(async () => {
      await h.horloge.aller(new Date('2031-11-03T06:00:00Z'));
      manquantes = (await regler(h, { suivi_reclamation_livre: 'equipe' })).manquantes;
      r = await livre(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'e1', '29007', 3);
      await r.p.passer(19);
      await r.p.passer(11);
      exceptions = (await photo(h)).aTraiter.filter((x) => x.motif === 'reclamation_colis_livre');
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une T2, aucune relance vers Futurlog', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(r.p.m.tickets.map((t) => t.commande), ['#29007']);
      assert.deepEqual((await envoisDu(h, r.c.fil)).map((x) => x.code_message), ['T2']);
    });
    it('P1 F livré, equipe : F1 reste ouvert, une seule exception reclamation_colis_livre sur le fil de la cliente, après trois passages', async () => {
      assert.deepEqual([...await h.sql`select statut, detail from tickets where id = ${r.ticket.id}`].map((t) => ({ ...t })), [{ statut: 'cree', detail: null }]);
      assert.deepEqual(exceptions.map((x) => x.filId), [r.c.fil]);
    });
  });

  // Revue de l'intégration (2026-11-21) : formule « reçue » fictive posée, aucun séparateur. Futurlog répond sur le fond et recopie dessous son accusé de
  // réception : sans séparateur, le mail ne peut pas être lu « reçue » (ce serait une réponse de fond perdue, puis F1 levé au colis livré sans lecture).
  // Le mail est « autre » : une exception à lire ; le colis relu à 90, position lever, ne lève rien.
  describe('A : formule « reçue » posée sans séparateur, réponse de fond avec l\'accusé recopié', () => {
    const RECUE = 'Phrase fictive : nous avons bien reçu votre demande et la traitons.';
    let r: Awaited<ReturnType<typeof reclamation>>;
    let manquantes: string[];
    before(async () => {
      await h.horloge.aller(new Date('2032-11-02T06:00:00Z'));
      manquantes = (await regler(h, { formules_futurlog_recue: RECUE, suivi_reclamation_livre: 'lever' })).manquantes;
      const fond = 'Le transporteur nous confirme la perte du colis, nous revenons vers vous.\n\n-------- Message précédent --------\n';
      r = await reclamation(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'g1', '29008', `${fond}${RECUE}`);
      r.p.m.expeditions.splice(0, r.p.m.expeditions.length, expedition('#29008', 90, { expedieLe: new Date(Date.now() - 12 * JOUR_MS) }));
      declencheur(r.p.m, 'g1', '000');
      await r.p.passer(11);
      await r.p.passer(19);
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une T2, aucune relance vers Futurlog', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(r.p.m.tickets.map((t) => t.commande), ['#29008']);
      assert.deepEqual((await envoisDu(h, r.c.fil)).map((x) => x.code_message), ['T2']);
    });
    it('P1 F accusé recopié : mail lu « autre », une exception à lire sur le fil ; colis à 90 en position lever : F1 reste ouvert', async () => {
      assert.deepEqual([...await h.sql`select statut from mails_futurlog where ticket_futurlog = ${r.ticket.numero}`].map((x) => x.statut), ['autre']);
      assert.equal((await aLire(h)).filter((x) => x.filId === r.c.fil).length, 1);
      assert.deepEqual([...await h.sql`select statut, detail from tickets where id = ${r.ticket.id}`].map((t) => ({ ...t })), [{ statut: 'cree', detail: null }]);
    });
  });

  // Relance des réclamations (décision de Brow.X du 2026-11-30, qui remplace H10 c) par le VRAI passage (main, plan, ecritureSurConnecteurs, depotRelancesReel).
  // Dernier bloc : sa ligne du portail ne touche aucun autre monde. F1 ouvert le mardi 1er novembre 2033 (colis immobile, aucune réponse de Futurlog),
  // portail relevé pour ce seul n° (relevé daté après le passage, détail à jour) ; les F1 des blocs d'avant n'ont aucune ligne : source illisible, jamais relancés.
  // Comptes relevés : trop tôt et envoyées seulement (les F1 réglés ou levés des autres blocs comptent « reglee »). Mercredi, vendredi 11 h et 19 h 30 : trop tôt ; samedi : aucun créneau ; dimanche 19 h 30 : relance F8 réservée puis envoyée ; lundi : trop tôt ;
  // vendredi (5 jours après dimanche, calendrier de Paris) : la deuxième.
  describe('A : relance de Futurlog tous les 5 jours par le vrai passage', () => {
    let p: Phase;
    let c: Cas;
    const comptes: Record<string, number>[] = [];
    const illisibles: number[] = [];
    before(async () => {
      await h.horloge.aller(new Date('2033-11-01T06:00:00Z')); // mardi, heure d'hiver
      const m = monde(h, { permis: ['envoyer', 'creerTicket', 'repondreTicket'] });
      p = phase(h, m);
      const numero = '29009';
      const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
      c = {
        fil: 'a3a0000000000f09', cliente: 'flog-a3@exemple.test', id: 'fa39', texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }),
        commande: commande(`#${numero}`, 'flog-a3@exemple.test'), expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
      };
      poser(m, c);
      await p.passer(11);
      const t = await ticketDe(h, `#${numero}`);
      assert.ok(t !== undefined, 'ticket F1');
      await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, cree_le, maj_le, detail_maj_le, messages, releve_le)
        values (${t.numero}, 'en_cours', 'en_cours', now(), '2033-11-01T10:00:00Z', '2033-11-01T10:00:00Z', 1, '2100-01-01T00:00:00Z')`;
      const lire = async (r: { passageId: number | null }) => {
        const [x] = await h.sql`select comptes from passages where id = ${r.passageId}`;
        const tout = (x?.comptes ?? {}) as Record<string, number>;
        illisibles.push(tout.relances_futurlog_source_illisible ?? 0);
        comptes.push(Object.fromEntries(Object.entries(tout).filter(([k]) => k === 'relances_futurlog_trop_tot' || k === 'relances_futurlog_envoyees')));
      };
      await lire(await p.passer(11)); // mercredi 11 h
      await h.horloge.aller(new Date('2033-11-04T06:00:00Z'));
      await lire(await p.passer(11)); // vendredi 11 h (3 jours)
      await lire(await p.passer(19)); // vendredi 19 h
      await lire(await p.passer(19)); // samedi sans créneau : dimanche 19 h
      await lire(await p.passer(11)); // lundi 11 h
      await h.horloge.aller(new Date('2033-11-11T06:00:00Z'));
      await lire(await p.passer(11)); // vendredi 11 h
    });
    it('I : invariants de chaque passage ; deux relances F8 sur le n° du ticket, chacune réservée avant l\'appel', async () => {
      assert.deepEqual(p.manquements, []);
      const t = await ticketDe(h, '#29009');
      assert.deepEqual(p.m.relancesFuturlog.map((r) => r.ticket), [t!.numero, t!.numero]);
      assert.match(p.m.relancesFuturlog[0]!.message, /Réclamation commande #29009/);
      assert.match(p.m.relancesFuturlog[0]!.message, /S29009/);
      assert.deepEqual([...await h.sql`select r.rang, r.statut, r.simulee, r.code_modele from relances_futurlog r where r.ticket_id = ${t!.id} order by r.rang`]
        .map((x) => ({ ...x })), [{ rang: 1, statut: 'envoyee', simulee: false, code_modele: 'F8' }, { rang: 2, statut: 'envoyee', simulee: false, code_modele: 'F8' }]);
      assert.equal((await h.sql`select count(*)::int as n from relances_futurlog r join tickets t on t.id = r.ticket_id where t.commande <> '#29009'`)[0]!.n, 0);
    });
    it('comptes de chaque passage : trop tôt jusqu\'au dimanche, envoyée, trop tôt, envoyée ; les F1 des autres blocs comptés en source illisible ; aucun e-mail de plus', async () => {
      assert.deepEqual(comptes, [
        { relances_futurlog_trop_tot: 1 }, { relances_futurlog_trop_tot: 1 }, { relances_futurlog_trop_tot: 1 },
        { relances_futurlog_envoyees: 1 }, { relances_futurlog_trop_tot: 1 }, { relances_futurlog_envoyees: 1 },
      ]);
      assert.ok(illisibles.every((n) => n > 0), JSON.stringify(illisibles));
      assert.deepEqual((await envoisDu(h, c.fil)).map((x) => x.code_message), ['T2']);
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();
});
