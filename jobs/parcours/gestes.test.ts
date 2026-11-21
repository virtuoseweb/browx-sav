// Parcours des gestes (h12/auto-parcours.md §7, lot H0.3) : P5, annulation avant expédition, en configuration de production (D0). Vrai `main`, vrais
// dépôts, faux connecteurs stricts : en ombre, le geste n'est ni lu ni préparé dans Shopify (preparationReelle, jobs/actions.ts), aucun appel.
// Les courses D1 (clic confirmerAction), A (chaîne sans clic), `ambigu: 1`, P8 et S0-11 passent par le faux Shopify des gestes et les clics par les
// actions serveur (lot H0-GESTES-CLICS, livré) ; plus aucun todo GESTES. Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './harnais.test.ts';
import { JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, monde, phase, photo, poser } from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

describe('parcours des gestes sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  describe('D0 : configuration de production, rien posé', () => {
    let p: Phase;
    let p5: Cas;
    let comptes: Record<string, number>;
    before(async () => {
      p = phase(h, monde(h, {}));
      const texte = 'Bonjour, je souhaite annuler ma commande 19005. Merci';
      p5 = { fil: 'd0e5000000000005', cliente: 'gestes-d0@exemple.test', id: 'g0005', texte, sortie: classement({ intention: 'annulation', numero: '19005', passages: [texte] }),
        commande: commande('#19005', 'gestes-d0@exemple.test', { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }),
        // Futurlog : commande reçue (état 1), aucun colis : la seule voie d'annulation, le ticket F6 (core/gestes.ts conclureGeste).
        expedition: { numero: '#19005', etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] } };
      poser(p.m, p5);
      const r = await p.passer(11);
      comptes = (await h.sql`select comptes from passages where id = ${r.passageId}`)[0]!.comptes as Record<string, number>;
      await p.passer(16); // second passage sans entrée
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture ni de lecture Shopify des gestes', () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual(p.m.envoyes, []);
      assert.ok(!p.m.journalAppels.some((a) => ['gesteCommande', 'montants', 'annuler', 'rembourser', 'creerRenvoi'].includes(a.outil)));
    });
    it('P5 D0 : préparation d\'ombre comptée, aucune ligne gestes ni fiche, décision visible dans la file de l\'équipe', async () => {
      assert.equal(comptes.preparation_ombre, 1, JSON.stringify(comptes));
      assert.equal((await h.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
      assert.equal((await h.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 0);
      const [d] = await h.sql`select id, route, motif from decisions where fil_id = ${p5.fil}`;
      assert.deepEqual([d!.route, d!.motif], ['exception', 'intention_annulation_sans_flux']);
      assert.ok((await photo(h)).aTraiter.some((a) => a.id === d!.id));
      assert.equal((await h.sql`select count(*)::int as n from decisions where fil_id = ${p5.fil}`)[0]!.n, 1, 'le second passage ne redécide rien');
    });
  });

  // P5 : annulation avant expédition, commande payée, Futurlog à l'état 1 sans colis. Un cas par phase : fil, cliente et commande propres.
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

  describe('D1 : mode_cron=envoi posé par l\'administration, toutes les autres positions par défaut', () => {
    let p: Phase;
    let p5: Cas;
    let clic: string;
    let geste: Record<string, unknown>[];
    before(async () => {
      assert.deepEqual((await H.regler(h, { mode_cron: 'envoi' })).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket'] }));
      p5 = annulation('d1', '19015');
      H.boutiqueGestes(p.m, '#19015');
      poser(p.m, p5);
      await p.passer(11);
      geste = await gesteDe('#19015');
      clic = await H.cliquer(h, p.m, 'confirmerAction', { id: String(geste[0]!.id), confirme: 'oui', retour: '/remboursements' });
      await p.dispatchs();
      await p.passer(16);
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture', () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual([p.m.envoyes, p.m.tickets], [[], []]);
    });
    // Écart au plan (auto-parcours.md §7, P5 D1 : « geste confirmé visible ») : la règle du clic relit la porte avant d'écrire (commandes-geste.ts
    // confirmerAction, lib/gestes-ecran.ts clicDeFiche) ; envois depuis l'application absents, le clic lui-même est refusé, rien n'est confirmé ni lancé.
    it('P5 D1 : geste à confirmer visible ; le clic confirmerAction est refusé envoi_manuel_coupe : geste inchangé, aucun passage lancé, aucun F6', async () => {
      assert.deepEqual(geste.map((g) => [g.etat, g.etape]), [['a_confirmer', 'ticket_f6']]);
      const [d] = await h.sql`select id, route, motif from decisions where fil_id = ${p5.fil}`;
      assert.deepEqual([d!.route, d!.motif], ['exception', 'intention_annulation_sans_flux']);
      assert.ok((await photo(h)).aTraiter.some((x) => x.id === d!.id));
      assert.equal(clic, '/remboursements?action=envoi_manuel_coupe');
      assert.deepEqual((await gesteDe('#19015')).map((g) => [g.etat, g.etape, g.confirme_par]), [['a_confirmer', 'ticket_f6', null]]);
      assert.deepEqual(p.m.dispatchs, []);
      assert.deepEqual(await ticketsDe('#19015'), []);
      assert.ok(!p.m.journalAppels.some((x) => ['creerTicket', 'annuler', 'rembourser'].includes(x.outil)));
    });
  });

  describe('D1, envois depuis l\'application ouverts (envoi_manuel_actif=oui) : chaque étape de P5 et P8 passe par un clic', () => {
    let p: Phase;
    let p5: Cas;
    const clics: string[] = [];
    let dispatchsDuClic: Monde['dispatchs'];
    let lances: H.IssuePassage[];
    const etapes: Record<string, unknown> = {};
    const etat = async () => ({ g: (await gesteDe('#19016')).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe('#19016'), e: await envoisDu(p5.fil), t: await ticketsDe('#19016') });
    before(async () => {
      assert.deepEqual((await H.regler(h, { envoi_manuel_actif: 'oui' })).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket'] }));
      p5 = annulation('d2', '19016');
      H.boutiqueGestes(p.m, '#19016');
      poser(p.m, p5);
      await p.passer(11);
      const [g] = await gesteDe('#19016');
      clics.push(await H.cliquer(h, p.m, 'confirmerAction', { id: String(g!.id), confirme: 'oui', retour: '/remboursements' }));
      dispatchsDuClic = [...p.m.dispatchs];
      lances = await p.dispatchs();
      etapes.clic = { ...await etat(), passage: (await h.sql`select planifie from passages where id = ${lances[0]?.passageId ?? 0}`)[0]?.planifie };
      // Futurlog annule (état 6) ; preuve d'orderCancel absente : l'étape passe à une personne, qui annule dans Shopify (fait du monde).
      etatFuturlog(p.m, '#19016', 6);
      await p.passer(16);
      etapes.etat6 = await etat();
      p.m.boutique.get('#19016')!.annulee = true;
      await p.passer(11);
      etapes.annulee = await etat();
      const [f] = await h.sql`select id from fiches_remboursement where commande = '#19016' and not simulee`;
      clics.push(await H.cliquer(h, p.m, 'validerRemboursement', { id: String(f!.id), confirme: 'oui', retour: '/remboursements' }));
      await p.passer(16);
      etapes.validee = await etat();
      // Preuve de refundCreate absente : la personne rembourse dans Shopify (fait du monde), puis « Je l'ai fait dans Shopify ».
      p.m.boutique.get('#19016')!.rembourseCentimes = 3000;
      clics.push(await H.cliquer(h, p.m, 'remboursementFait', { id: String(f!.id), retour: '/remboursements' }));
      await p.dispatchs();
      etapes.faite = await etat();
      await p.passer(11); // second passage sans entrée
      etapes.fin = await etat();
    });
    it('I : invariants de chaque passage, dont les passages lancés ; jamais un orderCancel ni un refundCreate du service', () => {
      assert.deepEqual(p.manquements, []);
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser', 'creerRenvoi'].includes(x.outil)));
    });
    it('S0-11 : un clic de geste par l\'action serveur laisse un dispatch manuels, que la phase joue par le vrai main (passage non planifié), puis retire', () => {
      assert.equal(clics[0], '/remboursements?action=confirme');
      assert.deepEqual(dispatchsDuClic, [{ mode: 'manuels' }]);
      assert.equal(lances.length, 1);
      assert.deepEqual(etapes.clic, { g: ['attente_futurlog:attente_constat_f6'], f: [], e: ['T54:envoye'], t: ['F6:cree'], passage: false });
    });
    it('P5 confirmé : F6 et T54 par le passage lancé ; état 6 relu, preuve absente : « Annulez dans Shopify » ; cancelledAt relu : fait, fiche à valider', () => {
      assert.deepEqual(etapes.etat6, { g: ['confirme:annulation_shopify_main'], f: [], e: ['T54:envoye'], t: ['F6:cree'] });
      assert.deepEqual(etapes.annulee, { g: ['fait:-'], f: ['a_valider:annulation_avant_expedition:3000:false:-'], e: ['T54:envoye'], t: ['F6:leve'] });
    });
    it('P8 D : validerRemboursement relu sur la boutique fictive (« validee », jamais « non relue ») ; preuve absente : à faire dans Shopify ; « Je l\'ai fait » relu : T53 une fois', () => {
      assert.equal(clics[1], '/remboursements?remboursement=validee');
      assert.deepEqual(etapes.validee, { g: ['fait:-'], f: ['a_faire_shopify:annulation_avant_expedition:3000:false:-'], e: ['T54:envoye'], t: ['F6:leve'] });
      assert.equal(clics[2], '/remboursements?remboursement=faite');
      assert.deepEqual(etapes.faite, { g: ['fait:-'], f: ['faite:annulation_avant_expedition:3000:false:-'], e: ['T54:envoye', 'T53:envoye'], t: ['F6:leve'] });
      assert.deepEqual(etapes.fin, etapes.faite, 'le second passage n\'écrit rien');
      assert.equal(p.m.envoyes.filter((x) => x.filId === p5.fil).length, 2);
      assert.match(p.m.envoyes.at(-1)!.texte, /30,00/, 'T53 porte la somme relue');
    });
  });

  // Invariant 3 sur un geste : T54 part en issue ambiguë (erreur réseau après l'ajout au fil) ; jamais rejouée, exception à traiter ; la suite du geste
  // continue (T53 au même message, code distinct, permise par l'invariant 1).
  describe('A, issue ambiguë sur T54', () => {
    let p: Phase;
    let p5: Cas;
    const etapes: Record<string, unknown> = {};
    let manquantes: string[];
    before(async () => {
      manquantes = (await H.toutAutomatique(h)).manquantes;
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'], ambigu: { envoyer: 1 } }));
      p5 = annulation('a2', '19035');
      H.boutiqueGestes(p.m, '#19035');
      poser(p.m, p5);
      await p.passer(11);
      etapes.t54 = await envoisDu(p5.fil);
      etatFuturlog(p.m, '#19035', 6);
      await p.passer(16);
      await p.passer(11);
      etapes.fin = { e: await envoisDu(p5.fil), f: await fichesDe('#19035'), g: (await gesteDe('#19035')).map((g) => `${g.etat}:${g.etape ?? '-'}`),
        x: (await h.sql`select id, motif from decisions where fil_id = ${p5.fil} and route = 'exception' order by id`).map((d) => d.motif), aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === p5.fil).map((a) => a.motif) };
    });
    it('I : toutes les clés posées, invariants de chaque passage', () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(p.manquements, []);
    });
    it('P5 A ambigu : T54 ambiguë, appelée une seule fois, exception à traiter ; la chaîne continue jusqu\'à T53', async () => {
      assert.deepEqual(etapes.t54, ['T54:ambigu']);
      const t54 = p.m.envoyes.filter((x) => x.filId === p5.fil);
      assert.equal(new Set(t54.map((x) => x.messageId)).size, t54.length, 'aucun Message-ID rappelé');
      // La réconciliation du passage suivant relit le fil, y trouve le message (le faux l'a ajouté avant l'erreur) : la ligne passe envoye, sans second
      // appel ; l'exception écrite reste au dossier, et la T53 postérieure la donne pour suivie (suiteEnBase) : elle sort de « À traiter ».
      assert.deepEqual(etapes.fin, {
        e: ['T54:envoye', 'T53:envoye'], f: ['faite:annulation_avant_expedition:3000:true:-'], g: ['fait:-'], x: ['intention_annulation_sans_flux', 'ecriture_ambigue_jamais_de_renvoi'], aTraiter: [],
      });
      assert.equal(p.m.envoyes.filter((x) => x.filId === p5.fil).length, 2, 'T54 appelée une fois, puis T53');
    });
  });

  describe('A : tout automatique', () => {
    let p: Phase;
    let p5: Cas;
    let p8: Cas;
    let manquantes: string[];
    const etapes: Record<string, unknown> = {};
    const etat = async (c: Cas) => ({ g: (await gesteDe(c.commande!.numero)).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe(c.commande!.numero), e: await envoisDu(c.fil), t: await ticketsDe(c.commande!.numero) });
    before(async () => {
      manquantes = (await H.toutAutomatique(h)).manquantes;
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      H.boutiqueGestes(p.m, '#19035'); // fiche de la course précédente, relue par le service si elle n'est pas close
      p5 = annulation('a1', '19025');
      p8 = annulation('a1', '19028');
      H.boutiqueGestes(p.m, '#19025');
      H.boutiqueGestes(p.m, '#19028', { totalCentimes: 6000 }); // au-dessus du plafond par remboursement (5000)
      poser(p.m, p5);
      poser(p.m, p8);
      await p.passer(11);
      etapes.f6 = { p5: await etat(p5), p8: await etat(p8) };
      etatFuturlog(p.m, '#19025', 6);
      etatFuturlog(p.m, '#19028', 6);
      await p.passer(16);
      etapes.fin = { p5: await etat(p5), p8: await etat(p8) };
      const avant = p.m.journalAppels.length;
      await p.passer(11); // second passage sans entrée
      etapes.second = { p5: await etat(p5), p8: await etat(p8), ecritures: p.m.journalAppels.slice(avant).filter((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser'].includes(x.outil)).length };
      const [f8] = await h.sql`select id from fiches_remboursement where commande = '#19028' and not simulee`;
      const clic = await H.cliquer(h, p.m, 'validerRemboursement', { id: String(f8!.id), confirme: 'oui', retour: '/remboursements' });
      await p.dispatchs();
      await p.passer(16);
      etapes.p8 = { clic, apres: await etat(p8) };
      // Clôture : une autre cliente écrit 31 jours après T53 (cloreInactifs au rattachement, store/dossiers.ts).
      await h.horloge.avancer(31 * JOUR_MS);
      const autre = `Bonjour, où est ma commande 19029 ? Merci`;
      poser(p.m, { fil: 'a1e5000000019029', cliente: 'gestes-a1-autre@exemple.test', id: 'ga119029', texte: autre, sortie: classement({ intention: 'suivi_colis', numero: '19029', passages: [autre] }),
        commande: commande('#19029', 'gestes-a1-autre@exemple.test'), expedition: H.expedition('#19029', 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
      await p.passer(11);
    });
    it('I : toutes les clés posées, invariants de chaque passage', () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(p.manquements, []);
    });
    it('P5 A : sans clic, F6 et T54, état 6 relu, orderCancel une fois, fiche, refundCreate une fois, T53 ; le second passage n\'écrit rien', async () => {
      assert.deepEqual(etapes.f6, {
        p5: { g: ['attente_futurlog:attente_constat_f6'], f: [], e: ['T54:envoye'], t: ['F6:cree'] }, p8: { g: ['attente_futurlog:attente_constat_f6'], f: [], e: ['T54:envoye'], t: ['F6:cree'] },
      });
      assert.deepEqual((etapes.fin as Record<string, unknown>).p5, { g: ['fait:-'], f: ['faite:annulation_avant_expedition:3000:true:-'], e: ['T54:envoye', 'T53:envoye'], t: ['F6:leve'] });
      const appels = (outil: string, n: string) => p.m.journalAppels.filter((x) => x.outil === outil && x.objet === n).length;
      assert.deepEqual([appels('annuler', '#19025'), appels('rembourser', '#19025')], [1, 1]);
      assert.equal(p.m.boutique.get('#19025')!.rembourseCentimes, 3000);
      assert.deepEqual((etapes.second as Record<string, unknown>).ecritures, 0);
    });
    // P5-F6 (lot V5) : le ticket F6 est levé quand l'annulation est faite (`annulation_faite`, `leverReclamation` dans la transaction de l'issue du geste), donc le
    // dossier se clôt à J+31 ; avant, F6 restait `cree` et la réclamation de la conversation ouverte pour toujours.
    it('P5 A : F6 levé à l\'annulation faite (annulation_faite), réclamation levée, dossier clos à J+31 de T53 après le message d\'une autre cliente', async () => {
      const [t] = await h.sql`select k.statut, k.detail from tickets k join dossiers_fils f on f.dossier_id = k.dossier_id where f.fil_id = ${p5.fil} and k.code_action = 'F6'`;
      assert.deepEqual([t!.statut, t!.detail], ['leve', 'annulation_faite']);
      const [c] = await h.sql`select c.reclamation_depuis from conversations c join dossiers_fils f on f.dossier_id = c.dossier_id where f.fil_id = ${p5.fil}`;
      assert.equal(c!.reclamation_depuis, null);
      const [d] = await h.sql`select o.clos_le from dossiers o join dossiers_fils f on f.dossier_id = o.id where f.fil_id = ${p5.fil}`;
      assert.ok(d!.clos_le !== null, 'dossier clos après 30 jours sans message');
    });
    // Écart au plan (§7, P8 A : « la suivante rendue à une personne, a_la_main_plafond_depasse ») : envois depuis l'application ouverts, le code fait
    // attendre « Je valide » (jobs/actions.ts, REFUS_PLAFOND_DURABLES, remboursement_attend_le_clic) ; rendue à une personne seulement porte fermée.
    it('P8 A : au-dessus du plafond par remboursement, aucun refundCreate sans clic ; « Je valide » relu, puis le service rembourse une fois, T53', async () => {
      assert.deepEqual((etapes.fin as Record<string, unknown>).p8, { g: ['fait:-'], f: ['a_valider:annulation_avant_expedition:6000:false:-'], e: ['T54:envoye'], t: ['F6:leve'] });
      assert.deepEqual((etapes.second as Record<string, unknown>).p8, (etapes.fin as Record<string, unknown>).p8);
      assert.deepEqual(etapes.p8, { clic: '/remboursements?remboursement=validee_service', apres: { g: ['fait:-'], f: ['faite:annulation_avant_expedition:6000:true:-'], e: ['T54:envoye', 'T53:envoye'], t: ['F6:leve'] } });
      assert.equal(p.m.journalAppels.filter((x) => x.outil === 'rembourser' && x.objet === '#19028').length, 1);
      assert.equal(p.m.boutique.get('#19028')!.rembourseCentimes, 6000);
    });
  });

  // P5, « trop tard » (revue de la vague 3, V5-T13-TROP-TARD) : Futurlog a déjà expédié (colis, état 70) ou préparé (état 35) quand le service relit le suivi.
  // Le geste passe en `trop_tard` ET une exception est écrite (jobs/actions.ts, branche « 2 bis ») : sans elle, la cliente n'est jamais prévenue et personne ne
  // le voit. Aucun T13 (V5-T13-TROP-TARD : pas de réponse automatique), aucun orderCancel ni refundCreate, et rien de plus au second passage.
  describe('A : tout automatique, Futurlog trop tard (colis à 70, état 35)', () => {
    let p: Phase;
    const cas: Cas[] = [];
    const etapes: Record<string, unknown> = {};
    const etat = async (c: Cas) => ({
      g: (await gesteDe(c.commande!.numero)).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe(c.commande!.numero), e: await envoisDu(c.fil), t: await ticketsDe(c.commande!.numero),
      x: (await h.sql`select motif from decisions where fil_id = ${c.fil} and route = 'exception' order by id`).map((d) => d.motif),
      aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === c.fil).map((a) => a.motif),
    });
    before(async () => {
      assert.deepEqual((await H.toutAutomatique(h)).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      cas.push(annulation('tt', '19045'), annulation('tt', '19046'));
      for (const c of cas) {
        H.boutiqueGestes(p.m, c.commande!.numero);
        poser(p.m, c);
      }
      await p.passer(11);
      etapes.f6 = await etat(cas[0]!);
      // Colis et état 70 pour la première commande ; état 35 sans colis pour la seconde.
      Object.assign(p.m.expeditions.find((x) => x.numero === '#19045')!, H.expedition('#19045', 70));
      etatFuturlog(p.m, '#19046', 35);
      await p.passer(16);
      etapes.fin = [await etat(cas[0]!), await etat(cas[1]!)];
      const avant = p.m.journalAppels.length;
      await p.passer(11); // second passage sans entrée
      etapes.second = { cas: [await etat(cas[0]!), await etat(cas[1]!)], ecritures: p.m.journalAppels.slice(avant).filter((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser'].includes(x.outil)).length };
    });
    it('I : toutes les clés posées, invariants de chaque passage, aucun orderCancel ni refundCreate', () => {
      assert.deepEqual(p.manquements, []);
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser', 'creerRenvoi'].includes(x.outil)));
    });
    it('P5 trop tard : F6 et T54 partis, puis colis (70) ou état 35 relu : geste trop_tard, une exception à traiter sur le fil, aucun T13, aucune fiche', () => {
      assert.deepEqual((etapes.f6 as Record<string, unknown>).g, ['attente_futurlog:attente_constat_f6']);
      for (const e of etapes.fin as Record<string, unknown>[]) {
        assert.deepEqual(e.g, ['trop_tard:-']);
        assert.deepEqual(e.e, ['T54:envoye'], 'T54 seule : aucun T13, aucune autre réponse');
        assert.deepEqual(e.f, [], 'aucune fiche de remboursement');
        assert.deepEqual(e.x, ['intention_annulation_sans_flux', 'geste_trop_tard'], 'la décision du routeur, puis une seule exception du geste');
        assert.deepEqual(e.aTraiter, ['geste_trop_tard'], 'visible de l\'équipe, une fois');
      }
    });
    it('P5 trop tard : le second passage n\'écrit rien et ne rouvre rien', () => {
      assert.deepEqual((etapes.second as Record<string, unknown>).ecritures, 0);
      assert.deepEqual((etapes.second as Record<string, unknown>).cas, etapes.fin);
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();

});
