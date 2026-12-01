// Parcours « lecture de la réponse de Futurlog » (actions A, A2, 2026-11-23, core/futurlog-constat.ts) : colis à 40, F1 et T2 par le vrai passage ; Futurlog
// accuse réception, puis répond au ticket (e-mail Zendesk authentifié, dernier commentaire au-dessus du séparateur réglé). Une course par constat de la liste
// fermée : le constat est reconnu et compté en ombre (`constat_futurlog_aurait_<constat>`), la réponse reste à lire par l'équipe, aucun envoi ni action de
// plus. Sens sûr : expression niée, constat dans le premier mail (accusé) ou réglage coupé : rien n'est compté. Fichier propre (base et horloge propres).
// Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MARQUEUR_ZENDESK } from '../../core/futurlog-mail.ts';
import { CONSTATS_FUTURLOG } from '../../core/futurlog-constat.ts';
import { BOITE, JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, expedition, monde, phase, photo, poser, regler, toutAutomatique } from './harnais.test.ts';
import type { BaseHarnais, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

// Séparateur de l'historique réglé par l'administration (phrase fictive, sans chiffre) : seul le texte au-dessus est lu.
const SEPARATEUR = 'Ligne fictive de separation de l historique';
// Réponses fictives de Futurlog, une par constat (aucune phrase réelle) ; l'historique recopié sous le séparateur cite un autre constat, jamais lu.
const REPONSES: Readonly<Record<string, string>> = {
  colis_retrouve: 'Bonne nouvelle, le colis a été retrouvé par le transporteur.',
  perte_confirmee: 'Le transporteur nous confirme que le colis est perdu.',
  livre_avec_preuve: 'Le transporteur nous transmet une preuve de livraison.',
  retour_expediteur: 'Le colis est revenu à notre entrepôt.',
  adresse_a_corriger: 'L’adresse est incomplète, le transporteur ne peut pas livrer.',
  demande_pieces: 'Merci de nous fournir une attestation signée de la cliente.',
  enquete_en_cours: 'Une enquête est en cours auprès du transporteur.',
};
const NIEE = 'Le colis n’a pas été déclaré perdu, le transporteur le cherche encore.';

function mailFuturlog(m: Monde, fil: string, id: string, ticket: string, commentaire: string | null): void {
  const corps = commentaire === null
    ? `${MARQUEUR_ZENDESK}\n\nVotre demande (${ticket}) a bien été reçue.\n`
    : `${MARQUEUR_ZENDESK}\n\n${commentaire}\n${SEPARATEUR}\nHistorique : le colis est perdu ? Votre demande (${ticket}) a été mise à jour.\n`;
  m.ecrireMessage(fil, {
    id, labelIds: ['INBOX'], date: Date.now(), objet: `[Futurlog] Mise à jour de votre demande (${ticket})`, piecesJointes: false, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }],
    entetes: { 'message-id': `<${id}@futurlog.zendesk.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=futurlog.zendesk.com' },
    de: { nom: 'Futurlog', adresse: 'support@futurlog.zendesk.com' }, texte: corps,
  });
}

interface Course { cle: string; fil: string; mailFil: string; numero: string; ticket: string }
const comptes = async (h: BaseHarnais): Promise<Record<string, number>> => {
  const t: Record<string, number> = {};
  for (const l of await h.sql`select comptes from passages`) for (const [k, v] of Object.entries((l.comptes ?? {}) as Record<string, number>)) if (k.startsWith('constat_futurlog_')) t[k] = (t[k] ?? 0) + v;
  return t;
};

describe('parcours de la réponse de Futurlog sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  // Courses jouées ensemble : F1 et T2 au premier passage, accusé de Futurlog, puis sa réponse (premier mail pour la course `premier`).
  async function jouer(p: Phase, ph: string, cles: string[], texteDe: (cle: string) => string | null, accuse: (cle: string) => boolean): Promise<Course[]> {
    const courses: Course[] = cles.map((cle, i) => ({ cle, fil: `${ph}b00000000000${String(i).padStart(2, '0')}`, mailFil: `${ph}c00000000000${String(i).padStart(2, '0')}`, numero: `3${ph === 'a5' ? '1' : '2'}${String(100 + i)}`, ticket: '' }));
    for (const c of courses) {
      const cliente = `rf-${ph}-${c.numero}@exemple.test`;
      const texte = `Bonjour, où est ma commande ${c.numero} ? Merci`;
      poser(p.m, { fil: c.fil, cliente, id: `r${ph}${c.numero}`, texte, sortie: classement({ intention: 'suivi_colis', numero: c.numero, passages: [texte] }),
        commande: commande(`#${c.numero}`, cliente), expedition: expedition(`#${c.numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
    }
    await p.passer(11);
    for (const c of courses) {
      const [t] = await h.sql`select ticket_futurlog from tickets where commande = ${`#${c.numero}`} and code_action = 'F1'`;
      assert.ok(t?.ticket_futurlog, `F1 de #${c.numero}`);
      c.ticket = t.ticket_futurlog as string;
      if (accuse(c.cle)) mailFuturlog(p.m, c.mailFil, `z${ph}${c.numero}a`, c.ticket, null);
    }
    await p.passer(19);
    for (const c of courses) mailFuturlog(p.m, c.mailFil, `z${ph}${c.numero}b`, c.ticket, texteDe(c.cle));
    await p.passer(11);
    return courses;
  }

  describe('réglage absent (actif en ombre), séparateur réglé : une course par constat, plus une expression niée et un constat dans le premier mail', () => {
    let p: Phase;
    let courses: Course[];
    let manquantes: string[];
    let compte: Record<string, number>;
    before(async () => {
      manquantes = (await toutAutomatique(h, { futurlog_separateur_historique: SEPARATEUR })).manquantes;
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket'] }));
      const cles = [...Object.keys(REPONSES), 'niee', 'premier'];
      courses = await jouer(p, 'a5', cles, (c) => (c === 'niee' ? NIEE : c === 'premier' ? REPONSES.perte_confirmee! : REPONSES[c]!), (c) => c !== 'premier');
      compte = await comptes(h);
    });
    it('I : invariants de chaque passage ; un F1 et une T2 par course, aucun autre envoi ni action', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(p.manquements, []);
      assert.equal(p.m.tickets.length, courses.length);
      for (const c of courses) assert.deepEqual((await h.sql`select code_message from envois where fil_id = ${c.fil} and statut <> 'annule'`).map((x) => x.code_message), ['T2'], c.cle);
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser', 'creerRenvoi'].includes(x.outil)));
    });
    it('chaque constat de la liste fermée est reconnu une fois, en ombre ; expression niée et premier mail du ticket : rien', () => {
      assert.deepEqual(CONSTATS_FUTURLOG.filter((c) => c !== 'autre'), Object.keys(REPONSES));
      assert.deepEqual(compte, Object.fromEntries(Object.keys(REPONSES).map((c) => [`constat_futurlog_aurait_${c}`, 1])));
    });
    it('ombre neutre : chaque réponse reste à lire par l\'équipe (exception), statut des mails inchangé (`autre`)', async () => {
      const aLire = (await photo(h)).aTraiter.filter((x) => x.motif === 'mail_futurlog_a_lire');
      for (const c of courses) {
        assert.deepEqual([...await h.sql`select statut from mails_futurlog where ticket_futurlog = ${c.ticket} order by id`].map((x) => x.statut), c.cle === 'premier' ? ['autre'] : ['autre', 'autre'], c.cle);
        assert.equal(aLire.filter((x) => x.filId === c.fil).length, c.cle === 'premier' ? 1 : 2, c.cle);
      }
    });
  });

  describe('réglage coupé par l\'équipe : la réponse n\'est plus reconnue', () => {
    let p: Phase;
    let avant: Record<string, number>;
    let apres: Record<string, number>;
    before(async () => {
      assert.deepEqual((await regler(h, { constat_futurlog_actif: 'non' })).manquantes, []);
      avant = await comptes(h);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket'] }));
      await jouer(p, 'a6', ['perte_confirmee'], () => REPONSES.perte_confirmee!, () => true);
      apres = await comptes(h);
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(p.manquements, []);
    });
    it('perte confirmée, réglage à « non » : aucun compte de plus', () => {
      assert.deepEqual(apres, avant);
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();
});
