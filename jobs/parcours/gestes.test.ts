// Parcours des gestes (h12/auto-parcours.md §7, lot H0.3) : P5, annulation avant expédition, en configuration de production (D0). Vrai `main`, vrais
// dépôts, faux connecteurs stricts : en ombre, le geste n'est ni lu ni préparé dans Shopify (preparationReelle, jobs/actions.ts), aucun appel.
// Les courses D1 (clic confirmerAction), A (chaîne sans clic), `ambigu: 1`, P8 et S0-11 passent par le faux Shopify des gestes et les clics par les
// actions serveur (lot H0-GESTES-CLICS, livré) ; plus aucun todo GESTES. Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import * as H from './harnais.test.ts';
import { JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, monde, phase, photo, poser } from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';
import { groupeEnBase } from '../../application/lib/demandes-base.ts';
import { dossiers as tableDossiers } from '../../store/schema.ts';
import { marquerTraitee } from '../../store/traitement.ts';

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
      await p.passer(19); // second passage sans entrée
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
      await p.passer(19);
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

  // Premier clic vaut preuve (Simon, 2026-11-23) : preuves du premier appel absentes, un clic fait l'appel, et le premier appel réussi ET relu conforme pose
  // la preuve (store/reglages.ts poserPreuveDuPremierClic, journal : l'auteur du clic). L'automatique sans clic et l'écart relu : jobs/parcours/premier-clic.test.ts
  // (base propre : ajoutés ici, ils poussaient l'horloge du fichier après le passage à l'heure d'été, hors créneau).
  const preuves = async () => (await h.sql`select cle, valeur from parametres where cle like 'preuve_%' order by cle`).map((x) => `${x.cle}=${x.valeur}`);
  const journalPreuves = async () => (await h.sql`select auteur, cle, avant, apres from journal_reglages where motif = 'premier_clic' order by id`).map((j) => `${j.auteur}:${j.cle}:${j.avant ?? '-'}>${j.apres}`);

  describe('premier clic vaut preuve (envoi_manuel_actif=oui, preuves absentes) : chaque étape de P5 et P8 passe par un clic, le service annule et rembourse, les preuves sont posées', () => {
    let p: Phase;
    let p5: Cas;
    const clics: string[] = [];
    let dispatchsDuClic: Monde['dispatchs'];
    let lances: H.IssuePassage[];
    const etapes: Record<string, unknown> = {};
    const etat = async () => ({ g: (await gesteDe('#19016')).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe('#19016'), e: await envoisDu(p5.fil), t: await ticketsDe('#19016') });
    before(async () => {
      assert.deepEqual((await H.regler(h, { envoi_manuel_actif: 'oui' })).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      p5 = annulation('d2', '19016');
      H.boutiqueGestes(p.m, '#19016');
      poser(p.m, p5);
      await p.passer(11);
      const [g] = await gesteDe('#19016');
      clics.push(await H.cliquer(h, p.m, 'confirmerAction', { id: String(g!.id), confirme: 'oui', retour: '/remboursements' }));
      dispatchsDuClic = [...p.m.dispatchs];
      lances = await p.dispatchs();
      etapes.clic = { ...await etat(), passage: (await h.sql`select planifie from passages where id = ${lances[0]?.passageId ?? 0}`)[0]?.planifie };
      etapes.preuvesAvant = await preuves();
      // Futurlog annule (état 6) ; preuve d'orderCancel absente, mais le geste a été cliqué : le service annule dans Shopify, relit, pose la preuve.
      etatFuturlog(p.m, '#19016', 6);
      await p.passer(19);
      etapes.etat6 = await etat();
      etapes.preuvesAnnulation = await preuves();
      const [f] = await h.sql`select id from fiches_remboursement where commande = '#19016' and not simulee`;
      clics.push(await H.cliquer(h, p.m, 'validerRemboursement', { id: String(f!.id), confirme: 'oui', retour: '/remboursements' }));
      await p.dispatchs();
      await p.passer(19);
      etapes.validee = await etat();
      await p.passer(11); // second passage sans entrée
      etapes.fin = await etat();
    });
    it('I : invariants de chaque passage, dont les passages lancés', () => {
      assert.deepEqual(p.manquements, []);
    });
    it('S0-11 : un clic de geste par l\'action serveur laisse un dispatch manuels, que la phase joue par le vrai main (passage non planifié), puis retire', () => {
      assert.equal(clics[0], '/remboursements?action=confirme');
      assert.deepEqual(dispatchsDuClic, [{ mode: 'manuels' }]);
      assert.equal(lances.length, 1);
      assert.deepEqual(etapes.clic, { g: ['attente_futurlog:attente_constat_f6'], f: [], e: ['T54:envoye'], t: ['F6:cree'], passage: false });
    });
    it('P5 D : cliqué sans preuve, état 6 relu, orderCancel du service une fois, relu conforme : preuve d\'orderCancel posée, journalisée au nom de la personne qui a cliqué', async () => {
      assert.deepEqual(etapes.preuvesAvant, []);
      assert.deepEqual(etapes.etat6, { g: ['fait:-'], f: ['a_valider:annulation_avant_expedition:3000:false:-'], e: ['T54:envoye'], t: ['F6:leve'] });
      assert.deepEqual(etapes.preuvesAnnulation, ['preuve_ordercancel_sans_remboursement=oui']);
      assert.equal(p.m.journalAppels.filter((x) => x.outil === 'annuler' && x.objet === '#19016').length, 1);
    });
    it('P8 D : cliqué sans preuve, « Je valide » relu, refundCreate du service une fois, relu au montant : preuve posée, T53 une fois ; le second passage n\'écrit rien', async () => {
      assert.equal(clics[1], '/remboursements?remboursement=validee_service');
      assert.deepEqual(etapes.validee, { g: ['fait:-'], f: ['faite:annulation_avant_expedition:3000:true:-'], e: ['T54:envoye', 'T53:envoye'], t: ['F6:leve'] });
      assert.deepEqual(etapes.fin, etapes.validee, 'le second passage n\'écrit rien');
      assert.equal(p.m.journalAppels.filter((x) => x.outil === 'rembourser' && x.objet === '#19016').length, 1);
      assert.equal(p.m.boutique.get('#19016')!.rembourseCentimes, 3000);
      assert.deepEqual(await preuves(), ['preuve_ordercancel_sans_remboursement=oui', 'preuve_refundcreate=oui']);
      assert.deepEqual(await journalPreuves(), [`${H.EQUIPE}:preuve_ordercancel_sans_remboursement:->oui`, `${H.EQUIPE}:preuve_refundcreate:->oui`]);
      assert.match(p.m.envoyes.at(-1)!.texte, /30,00/, 'T53 porte la somme relue');
    });
  });

  // Invariant 3 sur un geste : T54 part en issue ambiguë (erreur réseau après l'ajout au fil) ; jamais rejouée, exception à traiter ; la suite du geste
  // continue (T53 au même message, code distinct, permise par l'invariant 1).
  // V5-T13-TROP-TARD : T13 répond à « trop tard chez Futurlog » après F6 et T54, sous la porte de l'annulation. Par défaut (annulation « à confirmer », aucun texte vu
  // par une personne) la porte est fermée : l'exception d'aujourd'hui, AUCUNE ligne T13 dans `envois`. En automatique : T13 une fois (états 40 et 55 relus), aucune
  // exception, l'événement `trop_tard:<geste>` pris par la conversation ; aux états 35, 70, 90 (parcours A ci-dessus) l'exception reste.
  describe('D1, trop tard par défaut (annulation à confirmer) : exception, aucune ligne T13', () => {
    let p: Phase;
    let c: Cas;
    const etapes: Record<string, unknown> = {};
    const etat = async (c: Cas) => ({
      g: (await gesteDe(c.commande!.numero)).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe(c.commande!.numero), e: await envoisDu(c.fil), t: await ticketsDe(c.commande!.numero),
      x: (await h.sql`select motif from decisions where fil_id = ${c.fil} and route = 'exception' order by id`).map((d) => d.motif),
      aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === c.fil).map((a) => a.motif),
      suite: (await h.sql`select e.sujet, e.code_modele from etapes_conversation e join dossiers_fils f on f.dossier_id = e.dossier_id where f.fil_id = ${c.fil} and e.sujet like 'trop_tard:%'`).map((x) => `${x.sujet}:${x.code_modele}`),
    });
    before(async () => {
      assert.deepEqual((await H.regler(h, { mode_cron: 'envoi', envoi_manuel_actif: 'oui' })).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      c = annulation('d3', '19047');
      H.boutiqueGestes(p.m, '#19047');
      poser(p.m, c);
      await p.passer(11);
      const [g] = await gesteDe('#19047');
      await H.cliquer(h, p.m, 'confirmerAction', { id: String(g!.id), confirme: 'oui', retour: '/remboursements' });
      await p.dispatchs();
      etapes.f6 = await etat(c);
      Object.assign(p.m.expeditions.find((x) => x.numero === '#19047')!, H.expedition('#19047', 40, { expedieLe: new Date() }));
      await p.passer(19);
      etapes.fin = await etat(c);
      const avant = p.m.journalAppels.length;
      await p.passer(11);
      etapes.second = { cas: await etat(c), ecritures: p.m.journalAppels.slice(avant).filter((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser'].includes(x.outil)).length };
    });
    it('I : invariants de chaque passage, aucun orderCancel ni refundCreate', () => {
      assert.deepEqual(p.manquements, []);
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser', 'creerRenvoi'].includes(x.outil)));
    });
    it('P5 trop tard par défaut : T54 partie après le clic, puis colis à 40 : geste trop_tard, une exception, aucune ligne T13 dans envois, aucun événement de suite', () => {
      assert.deepEqual((etapes.f6 as Record<string, unknown>).g, ['attente_futurlog:attente_constat_f6']);
      assert.deepEqual((etapes.f6 as Record<string, unknown>).e, ['T54:envoye']);
      const f = etapes.fin as Record<string, unknown>;
      assert.deepEqual(f.g, ['trop_tard:-']);
      assert.deepEqual(f.e, ['T54:envoye'], 'aucune ligne T13, pas même annulée');
      assert.deepEqual(f.x, ['intention_annulation_sans_flux', 'geste_trop_tard']);
      assert.deepEqual(f.aTraiter, ['geste_trop_tard']);
      assert.deepEqual(f.suite, []);
      assert.equal((etapes.second as Record<string, unknown>).ecritures, 0);
      assert.deepEqual((etapes.second as Record<string, unknown>).cas, etapes.fin);
    });
  });

  // Revue de la vague 4 (D1) : « trop tard » par défaut, jusqu'à J+31. L'annulation à confirmer laisse l'exception geste_trop_tard sans T13 ; le dossier se clôt
  // à J+31 (store/dossiers.ts requeteCloreInactifs) mais la demande reste « À vous » (groupeDemande : une exception en attente passe avant « close »), la durée seule ne
  // la règle pas. Le groupe est lu par groupeEnBase de application/lib/demandes-base.ts (la concordance avec groupeDemande est gardée par demandes-base.spec.ts),
  // sur la base du harnais, avec l'horloge du harnais ; la marque « traitée » par le vrai marquerTraitee la fait passer à « Réglées ».
  describe('D1, trop tard par défaut, jusqu\'à J+31 : dossier clos, demande « À vous » tant que geste_trop_tard n\'est pas traitée', () => {
    let p: Phase;
    let c: Cas;
    const etapes: Record<string, unknown> = {};
    const groupe = async (dossierId: number) => (await h.db.select({ g: groupeEnBase(h.horloge.maintenant()) }).from(tableDossiers).where(eq(tableDossiers.id, dossierId)))[0]!.g;
    const dossierDe = async (fil: string) => (await h.sql`select o.id, o.clos_le is not null as clos from dossiers o join dossiers_fils f on f.dossier_id = o.id where f.fil_id = ${fil}`)[0]!;
    before(async () => {
      assert.deepEqual((await H.regler(h, { mode_cron: 'envoi', envoi_manuel_actif: 'oui' })).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      c = annulation('d4', '19051');
      H.boutiqueGestes(p.m, '#19051');
      poser(p.m, c);
      await p.passer(11);
      const [g] = await gesteDe('#19051');
      await H.cliquer(h, p.m, 'confirmerAction', { id: String(g!.id), confirme: 'oui', retour: '/remboursements' });
      await p.dispatchs();
      Object.assign(p.m.expeditions.find((x) => x.numero === '#19051')!, H.expedition('#19051', 40, { expedieLe: new Date() }));
      await p.passer(19);
      const [d0] = [await dossierDe(c.fil)];
      etapes.avant = { clos: d0!.clos, groupe: await groupe(d0!.id as number), g: (await gesteDe('#19051')).map((g) => `${g.etat}:${g.etape ?? '-'}`), x: (await h.sql`select motif from decisions where fil_id = ${c.fil} and route = 'exception' order by id`).map((d) => d.motif) };
      // J+31 : une autre cliente écrit, cloreInactifs s'exécute au rattachement.
      await h.horloge.avancer(31 * JOUR_MS);
      const autre = 'Bonjour, où est ma commande 19052 ? Merci';
      poser(p.m, { fil: 'a4e5000000019052', cliente: 'gestes-d4-autre@exemple.test', id: 'gd419052', texte: autre, sortie: classement({ intention: 'suivi_colis', numero: '19052', passages: [autre] }),
        commande: commande('#19052', 'gestes-d4-autre@exemple.test'), expedition: H.expedition('#19052', 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
      await p.passer(11);
      const d1 = await dossierDe(c.fil);
      etapes.apres = { clos: d1.clos, groupe: await groupe(d1.id as number), aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === c.fil).map((a) => a.motif), envois: await envoisDu(c.fil) };
      const [ex] = await h.sql`select id from decisions where fil_id = ${c.fil} and motif = 'geste_trop_tard'`;
      etapes.traitee = await marquerTraitee(h.db, { auteur: H.EQUIPE, decisionId: ex!.id as number });
      etapes.regle = { clos: (await dossierDe(c.fil)).clos, groupe: await groupe(d1.id as number), aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === c.fil).map((a) => a.motif) };
    });
    it('I : invariants de chaque passage, aucun orderCancel ni refundCreate', () => {
      assert.deepEqual(p.manquements, []);
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser', 'creerRenvoi'].includes(x.outil)));
    });
    it('avant J+31 : geste trop_tard, exception geste_trop_tard, dossier ouvert, demande « À vous »', () => {
      assert.deepEqual(etapes.avant, { clos: false, groupe: 'aVous', g: ['trop_tard:-'], x: ['intention_annulation_sans_flux', 'geste_trop_tard'] });
    });
    it('à J+31 : le dossier est clos mais la demande reste « À vous » et l\'exception à traiter, aucune T13 ; traitée par une personne, elle passe à « Réglées »', () => {
      assert.deepEqual(etapes.apres, { clos: true, groupe: 'aVous', aTraiter: ['geste_trop_tard'], envois: ['T54:envoye'] });
      assert.equal(etapes.traitee, 'fait');
      assert.deepEqual(etapes.regle, { clos: true, groupe: 'reglees', aTraiter: [] });
    });
  });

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
      await p.passer(19);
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
      await p.passer(19);
      etapes.fin = { p5: await etat(p5), p8: await etat(p8) };
      const avant = p.m.journalAppels.length;
      await p.passer(11); // second passage sans entrée
      etapes.second = { p5: await etat(p5), p8: await etat(p8), ecritures: p.m.journalAppels.slice(avant).filter((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser'].includes(x.outil)).length };
      const [f8] = await h.sql`select id from fiches_remboursement where commande = '#19028' and not simulee`;
      const clic = await H.cliquer(h, p.m, 'validerRemboursement', { id: String(f8!.id), confirme: 'oui', retour: '/remboursements' });
      await p.dispatchs();
      await p.passer(19);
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
      await p.passer(19);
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
        assert.deepEqual(e.t, ['F6:leve'], 'Futurlog a répondu : le F6 est levé (annulation_trop_tard), l\'exception reste à traiter');
      }
    });
    it('P5 trop tard : le second passage n\'écrit rien et ne rouvre rien', () => {
      assert.deepEqual((etapes.second as Record<string, unknown>).ecritures, 0);
      assert.deepEqual((etapes.second as Record<string, unknown>).cas, etapes.fin);
    });
  });

  describe('A : tout automatique, Futurlog trop tard et T13 (états 40 et 55)', () => {
    let p: Phase;
    const cas: Cas[] = [];
    const etapes: Record<string, unknown> = {};
        const etat = async (c: Cas) => ({
      g: (await gesteDe(c.commande!.numero)).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe(c.commande!.numero), e: await envoisDu(c.fil), t: await ticketsDe(c.commande!.numero),
      x: (await h.sql`select motif from decisions where fil_id = ${c.fil} and route = 'exception' order by id`).map((d) => d.motif),
      aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === c.fil).map((a) => a.motif),
      suite: (await h.sql`select e.sujet, e.code_modele from etapes_conversation e join dossiers_fils f on f.dossier_id = e.dossier_id where f.fil_id = ${c.fil} and e.sujet like 'trop_tard:%'`).map((x) => `${x.sujet}:${x.code_modele}`),
    });
    before(async () => {
      assert.deepEqual((await H.toutAutomatique(h)).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      cas.push(annulation('t3', '19048'), annulation('t3', '19049'));
      for (const c of cas) {
        H.boutiqueGestes(p.m, c.commande!.numero);
        poser(p.m, c);
      }
      await p.passer(11);
      etapes.f6 = await etat(cas[0]!);
      Object.assign(p.m.expeditions.find((x) => x.numero === '#19048')!, H.expedition('#19048', 40, { expedieLe: new Date() }));
      Object.assign(p.m.expeditions.find((x) => x.numero === '#19049')!, H.expedition('#19049', 55));
      await p.passer(19);
      etapes.fin = [await etat(cas[0]!), await etat(cas[1]!)];
      const avant = p.m.journalAppels.length;
      await p.passer(11);
      etapes.second = { cas: [await etat(cas[0]!), await etat(cas[1]!)], ecritures: p.m.journalAppels.slice(avant).filter((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser'].includes(x.outil)).length };
      // Clôture : une autre cliente écrit 31 jours après T13 (cloreInactifs au rattachement, store/dossiers.ts).
      await h.horloge.avancer(31 * JOUR_MS);
      const autre = `Bonjour, où est ma commande 19050 ? Merci`;
      poser(p.m, { fil: 'a3e5000000019050', cliente: 'gestes-t3-autre@exemple.test', id: 'gt319050', texte: autre, sortie: classement({ intention: 'suivi_colis', numero: '19050', passages: [autre] }),
        commande: commande('#19050', 'gestes-t3-autre@exemple.test'), expedition: H.expedition('#19050', 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
      await p.passer(11);
      etapes.clos = await h.sql`select o.clos_le is not null as clos, c.reclamation_depuis is null as sans_reclamation from dossiers o join dossiers_fils f on f.dossier_id = o.id
        left join conversations c on c.dossier_id = o.id where f.fil_id = any(${cas.map((c) => c.fil)}) order by f.fil_id`;
    });
    it('I : invariants de chaque passage, aucun orderCancel ni refundCreate', () => {
      assert.deepEqual(p.manquements, []);
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser', 'creerRenvoi'].includes(x.outil)));
    });
    it('P5 trop tard, T13 : F6 et T54 partis, puis colis à 40 ou 55 : geste trop_tard, T13 envoyée une fois, aucune exception du geste, la conversation prend trop_tard:<geste>', () => {
      assert.deepEqual((etapes.f6 as Record<string, unknown>).e, ['T54:envoye']);
      for (const e of etapes.fin as Record<string, unknown>[]) {
        assert.deepEqual(e.g, ['trop_tard:-']);
        assert.deepEqual(e.e, ['T54:envoye', 'T13:envoye']);
        assert.deepEqual(e.f, [], 'aucune fiche de remboursement');
        assert.deepEqual(e.x, ['intention_annulation_sans_flux'], 'aucune exception du geste : la cliente a sa réponse');
        assert.deepEqual(e.aTraiter, [], 'rien à traiter pour l\'équipe');
        assert.deepEqual(e.t, ['F6:leve'], 'Futurlog a répondu : le F6 est levé (annulation_trop_tard)');
        assert.deepEqual((e.suite as string[]).map((x) => x.replace(/:\d+:/, ':id:')), ['trop_tard:id:T13'], 'sujet de la réponse = événement de suite annoncé par T54');
      }
      assert.equal(p.m.envoyes.filter((x) => cas.some((c) => c.fil === x.filId)).length, 4, 'T54 et T13 pour chacune des deux clientes, rien d\'autre');
    });
    it('P5 trop tard, T13 : le second passage n\'écrit rien et ne renvoie rien', () => {
      assert.deepEqual((etapes.second as Record<string, unknown>).ecritures, 0);
      assert.deepEqual((etapes.second as Record<string, unknown>).cas, etapes.fin);
    });
    it('P5 trop tard, T13 : réclamation levée, les deux dossiers clos à J+31 de T13 après le message d\'une autre cliente', () => {
      assert.deepEqual((etapes.clos as { clos: boolean; sans_reclamation: boolean }[]).map((x) => [x.clos, x.sans_reclamation]), [[true, true], [true, true]]);
    });
  });

  // V5-F7-NON-LEVE (décision par délégation, docs/decisions-delegation.md) : le F7 d'une modification d'adresse se lève comme le F6 de l'annulation, dans la transaction de
  // l'issue du geste : `adresse_faite` quand T58 est planifiée (geste fait), `adresse_trop_tard` quand Futurlog répond « trop tard ». Sans cette levée le F7 restait `cree`,
  // la réclamation ouverte et le dossier jamais clos ; le bilan des parcours le nomme (`ticket_sans_levee:F7`).
  describe('A : tout automatique, modification d\'adresse, F7 levé (fait et trop tard), dossiers clos à J+31', () => {
    let p: Phase;
    const cas: Cas[] = [];
    const etapes: Record<string, unknown> = {};
    const adresseCas = (k: string, n: string): Cas => {
      const cliente = `gestes-${k}-${n}@exemple.test`;
      const texte = `Bonjour, je voudrais modifier l'adresse de livraison de ma commande ${n} : 2 rue Fictive, 75002 Paris.`;
      return {
        fil: `${k}e60000000${n}`.slice(0, 16).padEnd(16, '0'), cliente, id: `g${k}${n}`, texte, sortie: classement({ intention: 'modification', numero: n, passages: [texte] }),
        commande: commande(`#${n}`, cliente, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }),
        expedition: { numero: `#${n}`, etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] },
      };
    };
    const etat = async (c: Cas) => ({
      g: (await gesteDe(c.commande!.numero)).map((g) => `${g.etat}:${g.etape ?? '-'}`), e: await envoisDu(c.fil),
      t: (await h.sql`select code_action, statut, detail from tickets where commande = ${c.commande!.numero} order by id`).map((x) => `${x.code_action}:${x.statut}:${x.detail ?? '-'}`),
      aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === c.fil).map((a) => a.motif),
    });
    before(async () => {
      // Les courses précédentes ont avancé l'horloge jusqu'à la fin de mars 2027 : passé le changement d'heure, les créneaux du harnais sont muets. On saute à l'hiver suivant.
      await h.horloge.aller(new Date('2027-11-02T06:00:00Z'));
      assert.deepEqual((await H.toutAutomatique(h)).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket'] }));
      cas.push(adresseCas('ad', '19061'), adresseCas('ad', '19062'));
      for (const c of cas) {
        H.boutiqueGestes(p.m, c.commande!.numero);
        poser(p.m, c);
      }
      await p.passer(11);
      await p.passer(19);
      await p.passer(11);
      for (const c of cas) p.m.boutique.get(c.commande!.numero)!.adresse = { ...p.m.boutique.get(c.commande!.numero)!.adresse, address1: '2 rue Imaginaire', zip: '99002' };
      await p.passer(11);
      etapes.f7 = [await etat(cas[0]!), await etat(cas[1]!)];
      // F7-REGLABLE-GESTE-OUVERT (corrections de la vague 5) : « Réclamation réglée » cliqué par le vrai harnais pendant que le geste attend Futurlog : refusé, rien ne change.
      const [f7] = await h.sql`select id, dossier_id from tickets where commande = '#19061' and code_action = 'F7'`;
      etapes.reglerTot = await H.cliquer(h, p.m, 'reglerReclamationAction', { dossier: String(f7!.dossier_id), id: String(f7!.id), verifie: 'oui' });
      etapes.apresReglerTot = await etat(cas[0]!);
      const [g1] = await gesteDe('#19061');
      const [g2] = await gesteDe('#19062');
      etapes.clics = [
        await H.cliquer(h, p.m, 'constaterAction', { id: String(g1!.id), constat: 'futurlog_fait', retour: '/remboursements' }),
        await H.cliquer(h, p.m, 'constaterAction', { id: String(g2!.id), constat: 'futurlog_trop_tard', retour: '/remboursements' }),
      ];
      await p.dispatchs();
      await p.passer(19);
      etapes.attente = [await etat(cas[0]!), await etat(cas[1]!)];
      const e1 = p.m.expeditions.find((x) => x.numero === '#19061')!;
      e1.colis.push({ transporteur: 'CPR_72A', numeroSuivi: 'S19061', urlSuivi: null, dateExpedition: null, etat: null, codeEtat: 30, lignes: null });
      e1.codeEtat = 30;
      await p.passer(11);
      await p.passer(19);
      etapes.fin = [await etat(cas[0]!), await etat(cas[1]!)];
      const avant = p.m.journalAppels.length;
      await p.passer(11);
      etapes.second = { cas: [await etat(cas[0]!), await etat(cas[1]!)], ecritures: p.m.journalAppels.slice(avant).filter((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser'].includes(x.outil)).length };
      // Clôture : une autre cliente écrit 31 jours après (cloreInactifs au rattachement, store/dossiers.ts).
      await h.horloge.avancer(31 * JOUR_MS);
      const autre = 'Bonjour, où est ma commande 19063 ? Merci';
      poser(p.m, { fil: 'adf6000000019063', cliente: 'gestes-ad-autre@exemple.test', id: 'gad19063', texte: autre, sortie: classement({ intention: 'suivi_colis', numero: '19063', passages: [autre] }),
        commande: commande('#19063', 'gestes-ad-autre@exemple.test'), expedition: H.expedition('#19063', 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }) });
      await p.passer(11);
      etapes.clos = await h.sql`select o.clos_le is not null as clos, c.reclamation_depuis is null as sans_reclamation from dossiers o join dossiers_fils f on f.dossier_id = o.id
        left join conversations c on c.dossier_id = o.id where f.fil_id = any(${cas.map((c) => c.fil)}) order by f.fil_id`;
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(p.manquements, []);
    });
    it('F7 créé par le geste, ouvert tant que Futurlog n\'a pas répondu', () => {
      for (const e of etapes.f7 as Record<string, unknown>[]) {
        assert.deepEqual(e.g, ['attente_futurlog:attente_constat_f7']);
        assert.deepEqual(e.t, ['F7:cree:-']);
      }
    });
    it('F7-REGLABLE-GESTE-OUVERT : « Réclamation réglée » pendant que le geste attend Futurlog : refusé, F7 `cree`, geste inchangé', () => {
      assert.match(etapes.reglerTot as string, /\?refus=reclamation_geste_en_cours$/);
      assert.deepEqual(etapes.apresReglerTot, (etapes.f7 as unknown[])[0]);
    });
    it('constat « fait » : en attente du transporteur F7 reste ouvert ; « trop tard » : geste trop_tard, F7 levé (adresse_trop_tard), exception du geste à traiter', () => {
      assert.deepEqual((etapes.clics as string[]), ['/remboursements?action=constat', '/remboursements?action=constat']);
      const [fait, tard] = etapes.attente as Record<string, unknown>[];
      assert.deepEqual([fait!.g, fait!.t], [['confirme:attente_transporteur'], ['F7:cree:-']]);
      assert.deepEqual([tard!.g, tard!.t], [['trop_tard:-'], ['F7:leve:adresse_trop_tard']]);
      assert.deepEqual([...tard!.aTraiter as string[]].sort(), ['geste_saisie_adresse_attendue', 'geste_trop_tard', 'intention_modification_sans_flux'], 'l\'exception du geste reste à traiter, une fois');
    });
    it('transporteur connu : T58 planifiée et partie, geste fait, F7 levé (adresse_faite) ; le second passage n\'écrit rien', () => {
      const [fait, tard] = etapes.fin as Record<string, unknown>[];
      assert.deepEqual([fait!.g, fait!.e, fait!.t], [['fait:-'], ['T58:envoye'], ['F7:leve:adresse_faite']]);
      assert.deepEqual([tard!.g, tard!.e, tard!.t], [['trop_tard:-'], [], ['F7:leve:adresse_trop_tard']]);
      assert.deepEqual((etapes.second as Record<string, unknown>).ecritures, 0);
      assert.deepEqual((etapes.second as Record<string, unknown>).cas, etapes.fin);
    });
    it('réclamations levées, les deux dossiers clos à J+31 après le message d\'une autre cliente', () => {
      assert.deepEqual((etapes.clos as { clos: boolean; sans_reclamation: boolean }[]).map((x) => [x.clos, x.sans_reclamation]), [[true, true], [true, true]]);
    });
  });

  // L2-COUVERTURE-PARCOURS (suivi T13-PARCOURS-30) : T13 à l'état 30, seul état de `suiviPermis('T13')` (jobs/actions.ts) que les parcours ne jouaient pas (40 et 55 le sont ci-dessus).
  // « Colisée » (etatFuturlog) = au moins un colis, chacun avec son n° de suivi et sans ShippingDate : Futurlog a déjà préparé le colis, l'annulation ne se fait plus, T13 répond.
  // Un colis à 30 SANS n° de suivi n'est pas colisé : T13 (« trop tard, colisée ») serait faux, aucune ligne T13. Mesuré tel quel (corrections de la vague 6) : le suivi
  // relu le conclut pourtant « trop tard » (core/gestes.ts constatDuSuivi : un colis, même sans n°, vaut trop tard), le geste passe `trop_tard`, le F6 est levé
  // `annulation_trop_tard` et l'équipe reçoit `geste_trop_tard`, alors que core/route.ts dit qu'à 30 non colisé un ticket Futurlog annule encore. Sens métier à trancher
  // par Simon : suivi T13-30-COLIS-SANS-SUIVI (tasks/todo.md) ; ce test fige le comportement actuel, pas la règle.
  describe('A : tout automatique, Futurlog trop tard à l\'état 30 : colisée, T13 ; non colisée, exception sans T13', () => {
    let p: Phase;
    const cas: Cas[] = [];
    const etapes: Record<string, unknown> = {};
    const etat = async (c: Cas) => ({
      g: (await gesteDe(c.commande!.numero)).map((g) => `${g.etat}:${g.etape ?? '-'}`), f: await fichesDe(c.commande!.numero), e: await envoisDu(c.fil), t: await ticketsDe(c.commande!.numero),
      aTraiter: (await photo(h)).aTraiter.filter((a) => a.filId === c.fil).map((a) => a.motif),
      suite: (await h.sql`select e.sujet, e.code_modele from etapes_conversation e join dossiers_fils f on f.dossier_id = e.dossier_id where f.fil_id = ${c.fil} and e.sujet like 'trop_tard:%'`).map((x) => `${x.sujet}:${x.code_modele}`),
    });
    const colis30 = (m: Monde, numero: string, numeroSuivi: string | null): void => {
      const e = m.expeditions.find((x) => x.numero === numero)!;
      e.colis = [{ transporteur: 'CPR_STD', numeroSuivi, urlSuivi: null, dateExpedition: null, etat: null, codeEtat: 30, lignes: null }];
      e.codeEtat = 30;
    };
    before(async () => {
      // Après la course des adresses (fin 2027) : l'horloge ne recule jamais ; plein hiver, créneaux du harnais ouverts.
      await h.horloge.aller(new Date('2028-01-10T06:00:00Z'));
      assert.deepEqual((await H.toutAutomatique(h)).manquantes, []);
      p = phase(h, monde(h, { permis: ['envoyer', 'creerTicket', 'annuler', 'rembourser'] }));
      cas.push(annulation('t4', '19071'), annulation('t4', '19072'));
      for (const c of cas) {
        H.boutiqueGestes(p.m, c.commande!.numero);
        poser(p.m, c);
      }
      await p.passer(11);
      etapes.f6 = await etat(cas[0]!);
      colis30(p.m, '#19071', 'S19071');
      colis30(p.m, '#19072', null);
      await p.passer(19);
      etapes.fin = [await etat(cas[0]!), await etat(cas[1]!)];
      const avant = p.m.journalAppels.length;
      await p.passer(11);
      etapes.second = { cas: [await etat(cas[0]!), await etat(cas[1]!)], ecritures: p.m.journalAppels.slice(avant).filter((x) => ['envoyer', 'creerTicket', 'annuler', 'rembourser'].includes(x.outil)).length };
    });
    it('I : invariants de chaque passage, aucun orderCancel ni refundCreate', () => {
      assert.deepEqual(p.manquements, []);
      assert.ok(!p.m.journalAppels.some((x) => ['annuler', 'rembourser', 'creerRenvoi'].includes(x.outil)));
    });
    it('colisée à 30 : F6 et T54 partis, puis colis colisé relu : geste trop_tard, T13 envoyée une fois, F6 levé, la conversation prend trop_tard:<geste>, rien à traiter', () => {
      assert.deepEqual((etapes.f6 as Record<string, unknown>).e, ['T54:envoye']);
      const [colisee] = etapes.fin as Record<string, unknown>[];
      assert.deepEqual(colisee!.g, ['trop_tard:-']);
      assert.deepEqual(colisee!.e, ['T54:envoye', 'T13:envoye']);
      assert.deepEqual(colisee!.t, ['F6:leve']);
      assert.deepEqual(colisee!.f, [], 'aucune fiche de remboursement');
      assert.deepEqual((colisee!.suite as string[]).map((x) => x.replace(/:\d+:/, ':id:')), ['trop_tard:id:T13']);
      assert.deepEqual(colisee!.aTraiter, [], 'aucune exception du geste : la cliente a sa réponse');
    });
    it('30 sans n° de suivi (non colisée) : geste trop_tard, exception geste_trop_tard à traiter, T54 seule : aucune ligne T13, aucun événement de suite', () => {
      const [, non] = etapes.fin as Record<string, unknown>[];
      assert.deepEqual(non!.g, ['trop_tard:-']);
      assert.deepEqual(non!.e, ['T54:envoye'], 'aucune T13, pas même annulée');
      assert.deepEqual(non!.suite, []);
      assert.deepEqual(non!.aTraiter, ['geste_trop_tard'], 'une seule exception : celle du geste, à traiter par l\'équipe');
    });
    it('le second passage n\'écrit rien et ne renvoie rien', () => {
      assert.equal((etapes.second as Record<string, unknown>).ecritures, 0);
      assert.deepEqual((etapes.second as Record<string, unknown>).cas, etapes.fin);
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();

});
