// Parcours « suite à la cliente depuis le portail Futurlog » (SUITE-PORTAIL-1223, Simon, 2026-12-23 : « si futurlog dis ok on regarde ce n'est qu'une réponse
// automatique on attend la vrai réponse puis on réenvoi un email même si entre temps la cliente n'a pas répondu ») par le vrai passage : colis à 40, F1 et T2 au
// premier passage ; Futurlog accuse réception au portail (rien ne part), puis donne une nouvelle du colis (une suite, une seule fois). Sens sûr : question à l'équipe,
// équipe déjà passée, même réponse aussi reçue par e-mail, `redaction_envoi` fermé. Données synthétiques ; base jetable locale (SAV_TEST_DATABASE_URL).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MARQUEUR_ZENDESK } from '../../core/futurlog-mail.ts';
import { SYSTEME_JUGE, SYSTEME_MARQUEURS, SYSTEME_REDACTION, SYSTEME_SECONDE } from '../../core/redaction.ts';
import { BOITE, JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, expedition, monde, passer, phase, poser, toutAutomatique } from './harnais.test.ts';
import type { BaseHarnais, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const SIGNE = '\nBien cordialement,\nEquipe Supply Chain et Support Client';
const ACCUSE = `Bonjour,\nJe fais la demande auprès du transporteur et je reviens vers vous.${SIGNE}`;
const NOUVELLE = `Bonjour,\nLe colis a été retrouvé, il est de nouveau en cours de livraison.${SIGNE}`;
const QUESTION = `Bonjour,\nLe colis a été retrouvé, souhaitez-vous que nous le renvoyions ?${SIGNE}`;
const CORPS = 'Notre logisticien nous indique que votre colis a été retrouvé et qu\'il est de nouveau en cours de livraison.';
const JUGE_OK = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };
const marque = (systeme: string) => systeme.slice(0, 50);
const LIVRE = `Bonjour,\nLe colis est livré depuis ce matin.${SIGNE}`;
const CLES = ['suivie', 'question', 'equipe', 'double', 'autrui', 'jamaisrecu'] as const;

interface Course { cle: (typeof CLES)[number]; fil: string; numero: string; cliente: string; ticket: string }

describe('parcours de la suite depuis le portail Futurlog (base jetable)', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  let n = 100;
  // Ce que le relevé du portail écrit (jobs/portail-futurlog.ts) : le ticket rattaché au dossier, puis un message public de Futurlog.
  async function messagePortail(c: Course, texte: string, commandeDuTicket = `#${c.numero}`): Promise<void> {
    n += 1;
    const le = new Date().toISOString();
    const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${c.fil}`;
    await h.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, dossier_id)
      values (${c.ticket}, 'attente_nous', 'pending', ${commandeDuTicket}, ${le}, ${le}, 1, ${le}, ${d!.dossier_id as number})
      on conflict (ticket_futurlog) do update set maj_le = excluded.maj_le, messages = tickets_portail.messages + 1`;
    await h.sql`insert into messages_portail (ticket_futurlog, message_id, le, auteur, texte) values (${c.ticket}, ${String(n)}, ${le}, 'futurlog', ${texte})`;
  }
  function mailFuturlog(m: Monde, c: Course, id: string, texte: string | null): void {
    const corps = texte === null ? `${MARQUEUR_ZENDESK}\n\nVotre demande (${c.ticket}) a bien été reçue.\n` : `${MARQUEUR_ZENDESK}\n\n${texte}\n\nVotre demande (${c.ticket}) a été mise à jour.\n`;
    m.ecrireMessage(`${c.fil.slice(0, 2)}f${c.fil.slice(3)}`, {
      id, labelIds: ['INBOX'], date: Date.now(), objet: `[Futurlog] Mise à jour de votre demande (${c.ticket})`, piecesJointes: false, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }],
      entetes: { 'message-id': `<${id}@futurlog.zendesk.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=futurlog.zendesk.com' },
      de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' }, texte: corps,
    });
  }
  const suites = async (c: Course) => [...await h.sql`select code_message, statut from envois where fil_id = ${c.fil} and code_message like 'REDACTION%' order by id`].map((x) => String(x.statut));
  const comptes = async (id: number | null) => ((await h.sql`select comptes from passages where id = ${id}`)[0]!.comptes ?? {}) as Record<string, number>;

  async function preparer(ph: string, cles: readonly Course['cle'][], reglage: string, requetes: string[]): Promise<{ p: Phase; courses: Course[] }> {
    const repondre = (requete: string): unknown => {
      if (requete.includes(marque(SYSTEME_JUGE))) return JUGE_OK;
      if ([SYSTEME_REDACTION, SYSTEME_SECONDE, SYSTEME_MARQUEURS].some((x) => requete.includes(marque(x)))) {
        requetes.push(requete);
        return { couverte: true, corps: CORPS, acte: 'information', faits_cites: [], confiance: 'haute' };
      }
      return { modele: 'passer_equipe', citations: [], confiance: 'haute' };
    };
    assert.deepEqual((await toutAutomatique(h, { redaction_envoi: reglage })).manquantes, []);
    const p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'claude'], claude: repondre }));
    const courses: Course[] = cles.map((cle, i) => ({ cle, fil: `${ph}d00000000000${String(i).padStart(2, '0')}`, numero: `6${ph.slice(1)}${String(100 + i)}`, cliente: `sp-${ph}-${i}@exemple.test`, ticket: '' }));
    for (const c of courses) {
      const texte = c.cle === 'jamaisrecu' ? `Bonjour, où est ma commande ${c.numero} ? Je n'ai rien reçu. Merci` : `Bonjour, où est ma commande ${c.numero} ? Merci`;
      poser(p.m, { fil: c.fil, cliente: c.cliente, id: `s${ph}${c.numero}`, texte, sortie: classement({ intention: 'suivi_colis', numero: c.numero, passages: [texte] }),
        commande: commande(`#${c.numero}`, c.cliente), expedition: expedition(`#${c.numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
    }
    await p.passer(11);
    for (const c of courses) {
      const [t] = await h.sql`select ticket_futurlog from tickets where commande = ${`#${c.numero}`} and code_action = 'F1'`;
      assert.ok(t?.ticket_futurlog, `F1 de #${c.numero}`);
      c.ticket = t.ticket_futurlog as string;
    }
    return { p, courses };
  }

  describe('accusé puis nouvelle, sous `redaction_envoi` = `envoi`', () => {
    const requetes: string[] = [];
    let r: Awaited<ReturnType<typeof preparer>>;
    let accuse: Record<string, number>;
    let nouvelle: Record<string, number>;
    const de = (cle: Course['cle']) => r.courses.find((x) => x.cle === cle)!;
    before(async () => {
      r = await preparer('c1', CLES, 'envoi', requetes);
      // Ticket ouvert par l'équipe, rattaché à ce dossier par un n° cité par erreur : la commande est celle d'une autre cliente.
      const autrui = de('autrui');
      autrui.ticket = '99887766';
      r.p.m.commandes.set('#69999', commande('#69999', 'une-autre@exemple.test'));
      for (const c of r.courses) await messagePortail(c, ACCUSE, c.cle === 'autrui' ? '#69999' : undefined);
      mailFuturlog(r.p.m, de('double'), 'yc1a', null);
      accuse = await comptes((await r.p.passer(19)).passageId);
      assert.equal(requetes.length, 0);
      for (const c of r.courses) await messagePortail(c, c.cle === 'question' ? QUESTION : c.cle === 'jamaisrecu' ? LIVRE : NOUVELLE, c.cle === 'autrui' ? '#69999' : undefined);
      mailFuturlog(r.p.m, de('double'), 'yc1b', 'Le colis a été retrouvé, il est de nouveau en cours de livraison.');
      await h.horloge.aller(new Date(Date.now() + 60_000));
      r.p.m.ecrireMessage(de('equipe').fil, {
        id: 'qc1', labelIds: ['SENT'], date: Date.now(), objet: 'Re: Votre commande', piecesJointes: false, repondreA: null, a: [{ nom: '', adresse: de('equipe').cliente }],
        entetes: { 'message-id': '<qc1@exemple.test>' }, de: { nom: 'SAV', adresse: BOITE }, texte: 'Bonjour, nous avons eu un retour, je vous écris dès que possible.',
      });
      nouvelle = await comptes((await r.p.passer(11)).passageId);
    });
    it('invariants de chaque passage', () => assert.deepEqual(r.p.manquements, []));
    it('« je fais la demande » : aucune suite, aucun appel à l\'IA', () => {
      assert.equal(accuse.suite_portail_accuse, 6, JSON.stringify(accuse));
      assert.equal(accuse.suite_portail_nouvelle, undefined);
    });
    it('nouvelle du colis : une suite part, écrite avec la réponse du logisticien sans sa signature', async () => {
      assert.deepEqual(await suites(de('suivie')), ['envoye'], JSON.stringify(nouvelle));
      const lue = requetes.filter((x) => x.includes(de('suivie').numero) || x.includes('Logisticien : Bonjour'));
      assert.ok(lue.length >= 1 && requetes.every((x) => !x.includes('Equipe Supply Chain')));
      const [v] = await h.sql`select version_ombre from redactions where fil_id = ${de('suivie').fil}`;
      assert.match(String(v!.version_ombre), new RegExp(`^reprise-futurlog-p${de('suivie').ticket}-\\d+$`));
    });
    it('question à l\'équipe, équipe déjà passée : rien ; même réponse aussi par e-mail : une seule suite', async () => {
      assert.deepEqual(await suites(de('question')), []);
      assert.deepEqual(await suites(de('equipe')), []);
      assert.deepEqual(await suites(de('double')), ['envoye'], JSON.stringify(nouvelle));
      assert.equal(nouvelle.suite_portail_equipe, 1, JSON.stringify(nouvelle));
    });
    it('commande d\'une autre cliente, ou « livré » à qui dit n\'avoir rien reçu : rien ne part', async () => {
      assert.deepEqual(await suites(de('autrui')), []);
      assert.deepEqual(await suites(de('jamaisrecu')), []);
      assert.equal(nouvelle.suite_futurlog_identite_non_confirmee, 1, JSON.stringify(nouvelle));
      assert.equal(nouvelle.suite_futurlog_livre_non_recu ?? nouvelle.suite_portail_livre_non_recu, 1, JSON.stringify(nouvelle));
    });
    it('passages suivants : jamais une seconde suite pour la même nouvelle, ni pour « je vous tiens au courant »', async () => {
      const avant = requetes.length;
      await messagePortail(de('suivie'), `Bonjour,\nJe suis son évolution et je vous tiens au courant.${SIGNE}`);
      await r.p.passer(19);
      await passer(h, r.p.m, { mode: 'fil', fil: de('suivie').fil });
      assert.equal(requetes.length, avant);
      assert.deepEqual(await suites(de('suivie')), ['envoye']);
    });
    it('une nouvelle d\'après : une nouvelle suite', async () => {
      await messagePortail(de('suivie'), `Bonjour,\nLe colis est disponible au point relais.${SIGNE}`);
      const c = await comptes((await r.p.passer(11)).passageId);
      assert.deepEqual(await suites(de('suivie')), ['envoye', 'envoye'], JSON.stringify(c));
    });
  });

  describe('`redaction_envoi` fermé : rien n\'est rédigé ni envoyé', () => {
    const requetes: string[] = [];
    let r: Awaited<ReturnType<typeof preparer>>;
    before(async () => {
      await h.sql`delete from tickets_portail`; // le relevé de la phase d'avant a plus de 3 h : F1 attendrait une relecture (COLIS-IMMOBILE-1223)
      r = await preparer('c2', ['suivie'], 'ombre', requetes);
      await messagePortail(r.courses[0]!, NOUVELLE);
      await r.p.passer(19);
    });
    it('aucune suite', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal(requetes.length, 0);
      assert.deepEqual(await suites(r.courses[0]!), []);
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();
});
