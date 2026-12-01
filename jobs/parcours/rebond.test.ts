// Parcours « rebond après envoi » (P11 rebond, h12/auto-futurlog.md lot E, rupture 15), même harnais que les autres parcours : le vrai main, le vrai
// stockage, une base locale jetable (SAV_TEST_DATABASE_URL). Colis à 40 immobile : F1 et T2 partent. Puis le serveur de la cliente renvoie un avis de
// non-remise dans le fil : le service ne répond jamais à un rebond ; le dossier revient à l'équipe par une exception `adresse_client_invalide`,
// une seule, urgente tant que F1 attend Futurlog. Aucun état posé à la main : tout vient de passages réels et de l'horloge.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, expedition, message, monde, phase, photo, poser, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

// Avis de non-remise : expéditeur mailer-daemon, objet « Delivery Status Notification », reçu `apres` ms après maintenant, jamais une demande.
function rebond(m: Monde, fil: string, id: string, apresMs: number): void {
  m.ecrireMessage(fil, message({
    id, de: 'mailer-daemon@googlemail.com', nom: 'Mail Delivery Subsystem', date: new Date(Date.now() + apresMs), objet: 'Delivery Status Notification (Failure)',
    texte: 'Adresse introuvable : la boîte du destinataire n\'existe pas (message fictif).',
  }));
}

async function demande(m: Monde, p: Phase, ph: string, numero: string): Promise<Cas> {
  const cliente = `rebond-${ph}@exemple.test`;
  const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
  const c: Cas = {
    fil: `${ph}a0000000000b001`, cliente, id: `r${ph}1`, texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }),
    commande: commande(`#${numero}`, cliente), expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
  poser(m, c);
  await p.passer(11);
  return c;
}

const rebondsDe = async (h: BaseHarnais, fil: string) => [...await h.sql`select message_gmail, route, route_aujourdhui, motif, regle, urgente, code_message, actions from decisions
  where fil_id = ${fil} and motif = 'adresse_client_invalide' order by id`].map((x) => ({ ...x }));
const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`].map((x) => ({ ...x }));

describe('parcours rebond après envoi sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  describe('D0 : configuration de production, rien posé : aucun envoi, donc aucun rebond à signaler', () => {
    let p: Phase;
    let c: Cas;
    before(async () => {
      const m = monde(h, {});
      p = phase(h, m);
      c = await demande(m, p, 'd0', '29101');
      await h.horloge.avancer(2 * 3_600_000);
      rebond(m, c.fil, 'bd01', 0);
      await p.passer(19);
      await p.passer(11);
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture', () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual(p.m.envoyes, []);
      assert.deepEqual(p.m.tickets, []);
    });
    it('P11 rebond D : aucun envoi de notre part, donc le rebond n\'est pas celui d\'un de nos envois : aucune exception', async () => {
      assert.deepEqual(await envoisDu(h, c.fil), []);
      assert.deepEqual(await rebondsDe(h, c.fil), []);
    });
  });

  describe('A : tout automatique, F1 et T2 partis, puis un avis de non-remise', () => {
    let p: Phase;
    let c: Cas;
    let manquantes: string[];
    let avant: { envois: number; decisions: number };
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h)).manquantes;
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      c = await demande(m, p, 'a1', '29102');
      avant = { envois: m.envoyes.length, decisions: (await photo(h)).decisions.length };
      await h.horloge.avancer(2 * 3_600_000);
      rebond(m, c.fil, 'ba01', 0);
      // Le rebond est lu au premier passage, les suivants ne le reprennent pas.
      await p.passer(19);
      await h.horloge.avancer(JOUR_MS);
      await p.passer(11);
      await p.passer(19);
      // Un second avis pour le même envoi (autre destinataire, relance du serveur) : une exception par envoi, pas une de plus.
      await h.horloge.avancer(JOUR_MS);
      rebond(m, c.fil, 'ba02', 0);
      await p.passer(11);
    });
    it('I : invariants de chaque passage ; un seul ticket F1, une seule T2 envoyée, jamais de réponse au rebond', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(p.manquements, []);
      assert.equal(avant.envois, 1);
      assert.equal(p.m.envoyes.length, 1);
      assert.deepEqual(p.m.tickets.map((t) => t.commande), ['#29102']);
      assert.deepEqual(await envoisDu(h, c.fil), [{ code_message: 'T2', statut: 'envoye' }]);
    });
    it('P11 rebond A : une exception adresse_client_invalide (R15 a), urgente car F1 attend Futurlog, sans message ni action, après quatre passages et un second avis du même envoi', async () => {
      assert.deepEqual(await rebondsDe(h, c.fil), [{
        message_gmail: 'envoi:rebond:ba01', route: 'exception', route_aujourdhui: 'exception', motif: 'adresse_client_invalide', regle: 'R15 a', urgente: true, code_message: null, actions: [],
      }]);
      const f = await photo(h);
      assert.deepEqual(f.aTraiter.filter((x) => x.filId === c.fil && x.motif === 'adresse_client_invalide').length, 1, 'visible dans la file À traiter');
      assert.equal(f.decisions.length, avant.decisions + 1, 'aucune autre décision : le rebond n\'est pas un message de la cliente');
    });
    it('le fil ne passe pas à HUMAIN et le dossier reste ouvert : le rebond ne ferme ni ne répond à rien', async () => {
      assert.notEqual((await h.sql`select etat from fils where id = ${c.fil}`)[0]!.etat, 'HUMAIN');
      assert.deepEqual([...await h.sql`select statut from tickets where commande = '#29102'`].map((t) => t.statut), ['cree']);
      assert.equal((await h.sql`select o.clos_le from dossiers o join dossiers_fils f on f.dossier_id = o.id where f.fil_id = ${c.fil}`)[0]!.clos_le, null);
    });
  });

  // Revue de l'intégration (2026-11-21) : rebond après un modèle d'information (T11, colis en route, aucun ticket) : l'exception n'est pas urgente.
  describe('A : T11 partie sans ticket, puis un avis de non-remise', () => {
    let p: Phase;
    let c: Cas;
    before(async () => {
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      const numero = '29103';
      const cliente = 'rebond-a2@exemple.test';
      const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
      c = {
        fil: 'a2a000000000b001', cliente, id: 'ra21', texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }), commande: commande(`#${numero}`, cliente),
        expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 3_600_000), urlSuivi: `https://colisprive.com/suivi?num=S${numero}` }),
      };
      poser(m, c);
      await p.passer(11);
      await h.horloge.avancer(2 * 3_600_000);
      rebond(m, c.fil, 'ba21', 0);
      await p.passer(19);
    });
    it('I : invariants de chaque passage ; T11 seule, aucun ticket', async () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual(await envoisDu(h, c.fil), [{ code_message: 'T11', statut: 'envoye' }]);
      assert.deepEqual(p.m.tickets, []);
    });
    it('P11 rebond après T11 : une exception adresse_client_invalide, non urgente (aucune réclamation n\'attend)', async () => {
      assert.deepEqual((await rebondsDe(h, c.fil)).map((x) => [x.motif, x.urgente]), [['adresse_client_invalide', false]]);
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();
});
