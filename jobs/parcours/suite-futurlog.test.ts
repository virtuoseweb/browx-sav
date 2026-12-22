// Parcours « suite à la cliente après une réponse de Futurlog » (SUITE-FUTURLOG-1222, Brow.X, 2026-12-22 : « si entre temps on a eu une réponse Futurlog
// qui devrait donner suite à une demande client […] on le fait ») par le vrai passage : colis à 40, F1 et T2 au premier passage ; Futurlog accuse réception,
// puis répond au ticket (e-mail Zendesk authentifié). Sous `redaction_envoi` = `envoi`, la voie C écrit la suite (échanges du fil + réponse du logisticien),
// le juge l'accepte, la ligne `REDACTION:<id>` part une fois au dernier message de la cliente. Sens sûr : premier e-mail du ticket, l'équipe a déjà écrit
// depuis, juge qui refuse, `redaction_envoi` absent : rien ne part, l'exception « réponse de Futurlog à lire » reste. Données synthétiques ; base jetable
// locale (SAV_TEST_DATABASE_URL).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MARQUEUR_ZENDESK } from '../../core/futurlog-mail.ts';
import { SYSTEME_JUGE, SYSTEME_MARQUEURS, SYSTEME_REDACTION, SYSTEME_SECONDE } from '../../core/redaction.ts';
import { SIGNATURE_CODE } from '../../core/filtre-texte-ia.ts';
import { BOITE, JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, expedition, monde, phase, poser, toutAutomatique } from './harnais.test.ts';
import type { BaseHarnais, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const REPONSE = 'Bonne nouvelle, le transporteur a retrouvé le colis, il repart en livraison cette semaine. Coût interne 12 euros, réf. interne XK-1.';
const CORPS = 'Notre logisticien nous indique que votre colis a été retrouvé par le transporteur et qu\'il est de nouveau expédié vers vous.';
const JUGE_OK = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };
const JUGE_NON = { ...JUGE_OK, affirmation_non_etayee: true };
const marque = (systeme: string) => systeme.slice(0, 50);

function mailFuturlog(m: Monde, fil: string, id: string, ticket: string, commentaire: string | null): void {
  const corps = commentaire === null ? `${MARQUEUR_ZENDESK}\n\nVotre demande (${ticket}) a bien été reçue.\n` : `${MARQUEUR_ZENDESK}\n\n${commentaire}\n\nVotre demande (${ticket}) a été mise à jour.\n`;
  m.ecrireMessage(fil, {
    id, labelIds: ['INBOX'], date: Date.now(), objet: `[Futurlog] Mise à jour de votre demande (${ticket})`, piecesJointes: false, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }],
    entetes: { 'message-id': `<${id}@futurlog.zendesk.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=futurlog.zendesk.com' },
    de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' }, texte: corps,
  });
}

interface Course { cle: string; fil: string; mailFil: string; numero: string; cliente: string; ticket: string }
const comptesSuite = async (h: BaseHarnais, depuis: number): Promise<Record<string, number>> => {
  const t: Record<string, number> = {};
  for (const l of await h.sql`select comptes from passages where id > ${depuis}`) for (const [k, v] of Object.entries((l.comptes ?? {}) as Record<string, number>)) if (k.startsWith('suite_futurlog_')) t[k] = (t[k] ?? 0) + v;
  return t;
};

describe('parcours de la suite à la cliente après une réponse de Futurlog (base jetable)', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  // F1 et T2 au premier passage ; accusé de Futurlog (sauf `premier`) ; réponse au ticket ; `avantReponse` (l'équipe écrit) ; passage du soir.
  async function jouer(ph: string, cles: string[], o: { juge?: unknown; reglages?: Record<string, string>; equipe?: (c: Course) => boolean } = {}): Promise<{ p: Phase; courses: Course[]; requetes: string[]; comptes: Record<string, number> }> {
    const requetes: string[] = [];
    const repondre = (requete: string): unknown => {
      if (requete.includes(marque(SYSTEME_JUGE))) return o.juge ?? JUGE_OK;
      if ([SYSTEME_REDACTION, SYSTEME_SECONDE, SYSTEME_MARQUEURS].some((x) => requete.includes(marque(x)))) {
        requetes.push(requete);
        return { couverte: true, corps: CORPS, acte: 'information', faits_cites: [], confiance: 'haute' };
      }
      return { modele: 'passer_equipe', citations: [], confiance: 'haute' };
    };
    assert.deepEqual((await toutAutomatique(h, { ...o.reglages })).manquantes, []);
    const [{ dernier }] = await h.sql`select coalesce(max(id), 0)::int as dernier from passages`;
    const p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'claude'], claude: repondre }));
    const courses: Course[] = cles.map((cle, i) => ({ cle, fil: `${ph}d00000000000${String(i).padStart(2, '0')}`, mailFil: `${ph}e00000000000${String(i).padStart(2, '0')}`, numero: `4${ph === 'b1' ? '1' : ph === 'b2' ? '2' : '3'}${String(100 + i)}`, cliente: '', ticket: '' }));
    for (const c of courses) {
      c.cliente = `sf-${ph}-${c.numero}@exemple.test`;
      const texte = `Bonjour, où est ma commande ${c.numero} ? Merci`;
      poser(p.m, { fil: c.fil, cliente: c.cliente, id: `s${ph}${c.numero}`, texte, sortie: classement({ intention: 'suivi_colis', numero: c.numero, passages: [texte] }),
        commande: commande(`#${c.numero}`, c.cliente), expedition: expedition(`#${c.numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
    }
    await p.passer(11);
    for (const c of courses) {
      const [t] = await h.sql`select ticket_futurlog from tickets where commande = ${`#${c.numero}`} and code_action = 'F1'`;
      assert.ok(t?.ticket_futurlog, `F1 de #${c.numero}`);
      c.ticket = t.ticket_futurlog as string;
      if (c.cle !== 'premier') mailFuturlog(p.m, c.mailFil, `y${ph}${c.numero}a`, c.ticket, null);
    }
    await p.passer(19);
    for (const c of courses) {
      mailFuturlog(p.m, c.mailFil, `y${ph}${c.numero}b`, c.ticket, REPONSE);
      if (o.equipe?.(c) === true) {
        await h.horloge.aller(new Date(Date.now() + 60_000));
        p.m.ecrireMessage(c.fil, {
          id: `q${ph}${c.numero}`, labelIds: ['SENT'], date: Date.now(), objet: 'Re: Votre commande', piecesJointes: false, repondreA: null, a: [{ nom: '', adresse: c.cliente }],
          entetes: { 'message-id': `<q${ph}${c.numero}@exemple.test>` }, de: { nom: 'SAV', adresse: BOITE }, texte: 'Bonjour, nous avons eu un retour de notre logisticien, je vous écris dès que possible.',
        });
      }
    }
    await p.passer(11);
    return { p, courses, requetes, comptes: await comptesSuite(h, dernier as number) };
  }

  const suites = async (c: Course) => [...await h.sql`select code_message, statut from envois where fil_id = ${c.fil} and code_message like 'REDACTION%' order by id`].map((x) => [x.code_message, x.statut]);

  describe('`redaction_envoi` = `envoi` : suite écrite et envoyée une fois ; premier e-mail et équipe déjà là : rien', () => {
    let r: Awaited<ReturnType<typeof jouer>>;
    before(async () => {
      r = await jouer('b1', ['suivie', 'premier', 'equipe'], { reglages: { redaction_envoi: 'envoi' }, equipe: (c) => c.cle === 'equipe' });
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(r.p.manquements, []);
    });
    it('la suite part une fois, code `REDACTION:<id>`, à l\'adresse de la cliente, texte rédigé et signé', async () => {
      const c = r.courses.find((x) => x.cle === 'suivie')!;
      const [l] = await h.sql`select id, version_ombre, issue, juge from redactions where fil_id = ${c.fil}`;
      assert.deepEqual([l?.issue, l?.juge, String(l?.version_ombre).startsWith('reprise-futurlog-')], ['ok', 'accepte', true]);
      assert.deepEqual(await suites(c), [[`REDACTION:${l!.id}`, 'envoye']]);
      const partis = r.p.m.envoyes.filter((e) => e.texte.includes(CORPS));
      assert.equal(partis.length, 1);
      assert.equal(partis[0]!.texte, `Bonjour,\n\n${CORPS}\n\n${SIGNATURE_CODE}`);
    });
    it('le rédacteur lit les échanges du fil et la réponse du logisticien ; jamais le premier e-mail ni un fil où l\'équipe a écrit depuis', async () => {
      assert.equal(r.requetes.length, 1, JSON.stringify(r.comptes));
      assert.ok(r.requetes[0]!.includes('<echanges>') && r.requetes[0]!.includes('Logisticien : Bonne nouvelle'));
      assert.ok(r.requetes[0]!.includes('Cliente : Bonjour, où est ma commande'));
      for (const cle of ['premier', 'equipe']) assert.deepEqual(await suites(r.courses.find((x) => x.cle === cle)!), [], cle);
      assert.equal(r.comptes.suite_futurlog_planifiee, 1, JSON.stringify(r.comptes));
      assert.equal(r.comptes.suite_futurlog_premier_mail, 3, JSON.stringify(r.comptes)); // les deux accusés et la réponse de la course `premier`
      assert.equal(r.comptes.suite_futurlog_deja_suivie, 1, JSON.stringify(r.comptes));
    });
  });

  describe('juge qui refuse : aucune ligne, rien d\'envoyé ; l\'exception reste à lire', () => {
    let r: Awaited<ReturnType<typeof jouer>>;
    before(async () => {
      r = await jouer('b2', ['suivie'], { reglages: { redaction_envoi: 'envoi' }, juge: JUGE_NON });
    });
    it('rien ne part', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(await suites(r.courses[0]!), []);
      assert.equal(r.comptes.suite_futurlog_refuse_issue_juge_refus, 1, JSON.stringify(r.comptes));
      assert.equal((await h.sql`select count(*)::int as n from decisions where fil_id = ${r.courses[0]!.fil} and motif = 'mail_futurlog_a_lire'`)[0]!.n, 2);
    });
  });

  describe('`redaction_envoi` absent : aucun appel au rédacteur', () => {
    let r: Awaited<ReturnType<typeof jouer>>;
    before(async () => {
      r = await jouer('b3', ['suivie'], { reglages: { redaction_envoi: 'ombre' } });
    });
    it('rien ne part, rien n\'est rédigé', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal(r.requetes.length, 0);
      assert.deepEqual(await suites(r.courses[0]!), []);
      assert.deepEqual(r.comptes, {});
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();
});
