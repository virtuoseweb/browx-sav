// Parcours « premier clic vaut preuve » (Simon, 2026-11-23, docs/decisions-delegation.md) : preuves du premier appel absentes, vrai `main`, vrais dépôts, faux
// connecteurs stricts, clics par les actions serveur. Automatique sans clic : refus, l'étape Shopify reste à une personne, aucune preuve ; clic avec un écart relu
// (orderCancel qui rembourse aussi) : aucune preuve, exception, jamais rejoué. Le clic relu conforme qui pose la preuve : jobs/parcours/gestes.test.ts.
// Fichier propre (base et horloge propres) : ajoutées à gestes.test.ts, ces courses poussaient son horloge après le passage à l'heure d'été (hors créneau).
// Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './harnais.test.ts';
import { aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, monde, phase, photo, poser } from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

describe('parcours du premier clic sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  const annulation = (ph: string, n: string): Cas => {
    const cliente = `gestes-${ph}-${n}@exemple.test`;
    const texte = `Bonjour, je souhaite annuler ma commande ${n}. Merci`;
    return {
      fil: `${ph}e50000000${n}`.slice(0, 16).padEnd(16, '0'), cliente, id: `g${ph}${n}`, texte, sortie: classement({ intention: 'annulation', numero: n, passages: [texte] }),
      commande: commande(`#${n}`, cliente, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }),
      expedition: { numero: `#${n}`, etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] },
    };
  };
  const gesteDe = async (numero: string) => [...await h.sql`select id, etat, etape, detail, confirme_par from gestes where commande = ${numero} order by id`];
  const envoisDu = async (fil: string) => (await h.sql`select code_message, statut from envois where fil_id = ${fil} order by id`).map((x) => `${x.code_message}:${x.statut}`);
  const ticketsDe = async (numero: string) => (await h.sql`select code_action, statut from tickets where commande = ${numero} order by id`).map((x) => `${x.code_action}:${x.statut}`);
  const fichesDe = async (numero: string) => (await h.sql`select etat, regle, montant_propose_centimes, faite_par_service, detail from fiches_remboursement where commande = ${numero} and not simulee order by id`)
    .map((f) => `${f.etat}:${f.regle}:${f.montant_propose_centimes}:${f.faite_par_service}:${f.detail ?? '-'}`);
  const etatFuturlog = (m: Monde, numero: string, code: number): void => void (m.expeditions.find((x) => x.numero === numero)!.codeEtat = code);
  const preuves = async () => (await h.sql`select cle, valeur from parametres where cle like 'preuve_%' order by cle`).map((x) => `${x.cle}=${x.valeur}`);
  const journalPreuves = async () => (await h.sql`select auteur, cle, avant, apres from journal_reglages where motif = 'premier_clic' order by id`).map((j) => `${j.auteur}:${j.cle}:${j.avant ?? '-'}>${j.apres}`);

  describe('premier clic, automatique sans clic ni preuve : refus, l\'étape Shopify reste à une personne, aucune preuve posée', () => {
    let p: Phase;
    let p5: Cas;
    const etapes: Record<string, unknown> = {};
    before(async () => {
      assert.deepEqual((await H.regler(h, { mode_cron: 'envoi', geste_annulation: 'auto', envoi_actif: 'oui', gestes_max_par_jour: '10' })).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      p5 = annulation('a3', '19018');
      H.boutiqueGestes(p.m, '#19018');
      poser(p.m, p5);
      await p.passer(11);
      etapes.f6 = (await gesteDe('#19018')).map((g) => `${g.etat}:${g.etape}:${g.confirme_par ?? '-'}`);
      etatFuturlog(p.m, '#19018', 6);
      await p.passer(19);
      etapes.etat6 = (await gesteDe('#19018')).map((g) => `${g.etat}:${g.etape}:${g.confirme_par ?? '-'}`);
      await p.passer(11);
      etapes.second = (await gesteDe('#19018')).map((g) => `${g.etat}:${g.etape}:${g.confirme_par ?? '-'}`);
      // La personne annule dans Shopify (fait du monde) ; cancelledAt relu : fait, fiche à valider, que l'équipe refuse (rien à rembourser par le service ici).
      p.m.boutique.get('#19018')!.annulee = true;
      await p.passer(11);
      etapes.annulee = { g: (await gesteDe('#19018')).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe('#19018') };
      const [f] = await h.sql`select id from fiches_remboursement where commande = '#19018' and not simulee`;
      etapes.refus = await H.cliquer(h, p.m, 'refuserRemboursement', { id: String(f!.id), motif: 'Remboursement traité hors du service', retour: '/remboursements' });
      // Retour aux positions par défaut pour les courses suivantes (base partagée).
      assert.deepEqual((await H.regler(h, { geste_annulation: 'confirme', envoi_actif: 'non' })).manquantes, []);
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(p.manquements, []);
    });
    it('automatique, aucun clic, preuve absente : F6 sans clic, puis « Annulez dans Shopify » ; aucun orderCancel, aucune preuve ni ligne de journal', async () => {
      assert.deepEqual(etapes.f6, ['attente_futurlog:attente_constat_f6:-']);
      assert.deepEqual(etapes.etat6, ['confirme:annulation_shopify_main:-']);
      assert.deepEqual(etapes.second, etapes.etat6);
      assert.deepEqual(etapes.annulee, { g: ['fait:-'], f: ['a_valider:annulation_avant_expedition:3000:false:-'] });
      assert.equal(etapes.refus, '/remboursements?remboursement=refusee');
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser'].includes(x.outil)));
      assert.deepEqual(await preuves(), []);
      assert.deepEqual(await journalPreuves(), []);
    });
  });

  describe('premier clic, écart relu : orderCancel cliqué qui rembourse aussi (effet de bord) : aucune preuve, exception, jamais rejoué', () => {
    let p: Phase;
    let p5: Cas;
    const etapes: Record<string, unknown> = {};
    before(async () => {
      assert.deepEqual((await H.regler(h, { envoi_manuel_actif: 'oui' })).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      p5 = annulation('a4', '19017');
      H.boutiqueGestes(p.m, '#19017', { effetDeBord: 3000 });
      poser(p.m, p5);
      await p.passer(11);
      const [g] = await gesteDe('#19017');
      etapes.clic = await H.cliquer(h, p.m, 'confirmerAction', { id: String(g!.id), confirme: 'oui', retour: '/remboursements' });
      await p.dispatchs();
      etatFuturlog(p.m, '#19017', 6);
      await p.passer(19);
      etapes.etat6 = { g: (await gesteDe('#19017')).map((x) => `${x.etat}:${x.etape ?? '-'}:${x.detail ?? '-'}`), f: await fichesDe('#19017') };
      await p.passer(11);
      etapes.second = { g: (await gesteDe('#19017')).map((x) => `${x.etat}:${x.etape ?? '-'}:${x.detail ?? '-'}`), f: await fichesDe('#19017') };
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(p.manquements, []);
    });
    it('un seul orderCancel (au clic), relu remboursé par l\'annulation : exception à traiter, aucune preuve ni ligne de journal ; le second passage n\'appelle rien', async () => {
      assert.equal(etapes.clic, '/remboursements?action=confirme');
      assert.equal(p.m.journalAppels.filter((x) => x.outil === 'annuler' && x.objet === '#19017').length, 1);
      assert.ok(!p.m.journalAppels.some((x) => x.outil === 'rembourser'));
      assert.deepEqual(etapes.second, etapes.etat6);
      assert.ok((await photo(h)).aTraiter.some((x) => x.filId === p5.fil && x.motif === 'geste_rembourse_par_annulation'), JSON.stringify([etapes, (await photo(h)).aTraiter]));
      assert.deepEqual(await preuves(), []);
      assert.deepEqual(await journalPreuves(), []);
    });
  });

  // L'écart relu laisse son exception à traiter : prévue par ce fichier.
  bilanFinalDesPhases(['geste_rembourse_par_annulation']);
  aucunTodoDevenuVert();
});
