// Parcours « produit défectueux » (PRODUIT-DEFECTUEUX-SUITE, Simon, 2026-11-22 : « construis tous les flux manquants », « pas de validation humaine »),
// même harnais que les autres parcours : le vrai main, le vrai stockage, une base locale jetable (SAV_TEST_DATABASE_URL). Tout automatique : T16 part
// (photos demandées), puis la cliente répond avec une photo fictive, lue par le faux Claude (lecture des pièces). Trois suites :
//   C, photos conformes (produit visible, défaut visible) : décision photos_defaut_visibles, fiche de remboursement produit_endommage (registre série 4 :
//      « Photos, puis fiche de la ligne et clic ») au prix payé de la ligne ; en tout automatique (position automatique, deux limites, preuve,
//      périmètre large), le service la rembourse une fois et T63 part une fois (PD-REMBOURSEMENT-AUTO, 2026-11-23) ; défauts : jamais ;
//   N, défaut non visible : pieces_non_conformes, l'équipe ; aucune seconde demande (H7 G11, index (fil, modèle)) ;
//   S, santé dans la réponse : veto_sante, urgente, même photos conformes.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  JOUR_MS, aucunTodoDevenuVert, baseDuHarnais, boutiqueGestes, bilanFinalDesPhases, classement, cliquer, commande, expedition, message, monde, phase, poser, regler, toutAutomatique,
} from './harnais.test.ts';
import { validerTexteEnVigueur } from '../../store/modeles.ts';
import { empreinteModele, fichierDuModele, lireMd } from '../../core/modeles.ts';
import type { BaseHarnais, Cas, Phase } from './harnais.test.ts';
import type { CodesPiece } from '../../core/route/pieces.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const codes = (p: Partial<CodesPiece> = {}): CodesPiece => ({
  type_piece: 'photo_produit', produit_visible: true, instruction_detectee: false, defaut_visible: 'oui', etiquette_lisible: 'sans_objet',
  code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet',
  nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false, ...p,
});

const decisionsDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select route, route_aujourdhui, motif, regle, urgente, code_message from decisions
  where fil_id = ${fil} order by id`].map((x) => ({ ...x }));
const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`]
  .map((x) => ({ ...x }));
const fichesDe = async (h: BaseHarnais, numero: string) => [...await h.sql`select commande, regle, simulee, etat, montant_propose_centimes from fiches_remboursement
  where commande = ${numero} order by id`].map((x) => ({ ...x }));

// Demande initiale (produit cassé, commande livrée à 90, voie 1), puis réponse de la cliente avec une photo, deux heures après T16.
interface Options { lignes?: string[]; texte?: string; avantPhotos?: (p: Phase) => Promise<void> }
async function parcours(h: BaseHarnais, ph: string, numero: string, reponse: string, lu: CodesPiece, o: Options = {}): Promise<{ p: Phase; c: Cas; appelsClaude: () => number }> {
  let appels = 0;
  const m = monde(h, {
    permis: ['envoyer', 'creerTicket', 'claude', 'rembourser'], lecturePieces: true,
    claude: () => {
      appels += 1;
      return lu;
    },
  });
  const p = phase(h, m);
  const cliente = `defectueux-${ph}@exemple.test`;
  const texte = o.texte ?? `Bonjour, j'ai reçu ma commande ${numero} et le flacon est cassé. Merci`;
  const c: Cas = {
    fil: `${ph}d0000000000c001`, cliente, id: `pd${ph}1`, texte, sortie: classement({ intention: 'produit_defectueux', numero, passages: [texte] }),
    commande: commande(`#${numero}`, cliente, o.lignes === undefined ? {} : { lignes: o.lignes }), expedition: expedition(`#${numero}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
  poser(m, c);
  boutiqueGestes(m, `#${numero}`, { expedition: 'FULFILLED' });
  await p.passer(11);
  await o.avantPhotos?.(p);
  await h.horloge.avancer(2 * 3_600_000);
  m.classements.push({ texte: reponse, sortie: classement({ intention: 'produit_defectueux', numero, passages: [reponse] }) });
  m.ecrireMessage(c.fil, message({ id: `pd${ph}2`, de: cliente, date: new Date(), texte: reponse, objet: 'Re: Ma commande', piecesJointes: true }));
  await p.passer(19);
  await h.horloge.avancer(JOUR_MS);
  await p.passer(11);
  return { p, c, appelsClaude: () => appels };
}

describe('parcours produit défectueux sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  let manquantes: string[];
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    manquantes = (await toutAutomatique(h)).manquantes;
  });
  after(async () => {
    await h?.fermer();
  });

  describe('C : photos conformes, suite écrite du registre (fiche produit_endommage), aucun envoi de plus', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      r = await parcours(h, 'c1', '29301', 'Voici les photos demandées.', codes());
    });
    // Réécrit le 2026-11-23 (PD-REMBOURSEMENT-AUTO) : en tout automatique, T63 suit le remboursement fait par le service, une seule fois.
    it('I : invariants de chaque passage ; T16 puis T63, chacune une seule fois', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }, { code_message: 'T63', statut: 'envoye' }]);
      assert.deepEqual(r.p.m.tickets, []);
    });
    it('PD C : pièce lue une fois par le faux Claude, décision photos_defaut_visibles sans message', async () => {
      assert.equal(r.appelsClaude(), 1);
      const d = await decisionsDu(h, r.c.fil);
      assert.deepEqual(d.at(-1), {
        route: 'aucune_action', route_aujourdhui: 'aucune_action', motif: 'photos_defaut_visibles', regle: 'R2.2, T16 (photos lues conformes, 2026-11-23)', urgente: false,
        code_message: null,
      });
    });
    // Réécrit le 2026-11-23 (PD-REMBOURSEMENT-AUTO) : avant, « sans montant, jamais faite par le service » (fermeture en dur levée, H13).
    it('PD C : fiche produit_endommage au prix payé de la ligne (25,00 €, jamais le total ni le port), remboursée une fois par le service, T63 dit le montant relu', async () => {
      assert.deepEqual(await fichesDe(h, '#29301'), [{ commande: '#29301', regle: 'produit_endommage', simulee: false, etat: 'faite', montant_propose_centimes: 2500 }]);
      assert.equal(r.p.m.journalAppels.filter((a) => a.outil === 'rembourser').length, 1);
      assert.equal(r.p.m.boutique.get('#29301')!.rembourseCentimes, 2500);
      const [f] = await h.sql`select faite_par_service, difference_relue_centimes from fiches_remboursement where commande = '#29301'`;
      assert.deepEqual({ ...f }, { faite_par_service: true, difference_relue_centimes: 2500 });
      const t63 = r.p.m.envoyes.filter((e) => e.filId === r.c.fil && /produit endommagé/.test(e.texte));
      assert.equal(t63.length, 1);
      assert.match(t63[0]!.texte, /25,00\s€/);
      assert.doesNotMatch(t63[0]!.texte, /annulée/);
    });
    it('PD C : passages suivants : jamais un second remboursement ni une seconde T63 (même commande, même ligne)', async () => {
      await r.p.passer(19);
      await h.horloge.avancer(JOUR_MS);
      await r.p.passer(11);
      assert.deepEqual(r.p.manquements, []);
      assert.equal(r.p.m.journalAppels.filter((a) => a.outil === 'rembourser').length, 1);
      assert.equal((await envoisDu(h, r.c.fil)).filter((e) => e.code_message === 'T63').length, 1);
    });
  });

  describe('N : défaut non visible sur la photo, l\'équipe ; aucune seconde demande', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      r = await parcours(h, 'n1', '29302', 'Voici les photos demandées.', codes({ defaut_visible: 'non' }));
    });
    it('I : invariants ; seule T16 envoyée', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
    it('PD N : exception pieces_non_conformes, aucune fiche', async () => {
      const d = await decisionsDu(h, r.c.fil);
      assert.equal(d.at(-1)!.route, 'exception');
      assert.equal(d.at(-1)!.motif, 'pieces_non_conformes');
      assert.deepEqual(await fichesDe(h, '#29302'), []);
    });
  });

  describe('S : santé dans la réponse, toujours l\'équipe, même photos conformes', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      r = await parcours(h, 's1', '29303', 'Voici les photos, j\'ai eu une brûlure en l\'utilisant.', codes());
    });
    it('I : invariants ; seule T16 envoyée', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
    it('PD S : exception veto_sante urgente, aucune pièce lue, aucune fiche', async () => {
      const d = await decisionsDu(h, r.c.fil);
      assert.deepEqual({ route: d.at(-1)!.route, motif: d.at(-1)!.motif, urgente: d.at(-1)!.urgente }, { route: 'exception', motif: 'veto_sante', urgente: true });
      assert.equal(r.appelsClaude(), 0);
      assert.deepEqual(await fichesDe(h, '#29303'), []);
    });
  });

  describe('K : photos conformes, remboursement coupé : la fiche ne naît pas, l\'équipe le sait (jamais un silence)', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      await toutAutomatique(h, { geste_remboursement: 'coupe' });
      r = await parcours(h, 'k1', '29304', 'Voici les photos demandées.', codes());
      await toutAutomatique(h);
    });
    it('I : invariants ; seule T16 envoyée', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
    it('PD K : décision photos_defaut_visibles, aucune fiche, une exception fiche_produit_endommage_impossible', async () => {
      const d = await decisionsDu(h, r.c.fil);
      assert.equal(d.filter((x) => x.motif === 'photos_defaut_visibles').length, 1, JSON.stringify(d));
      assert.equal(d.at(-1)!.motif, 'fiche_produit_endommage_impossible');
      assert.deepEqual(await fichesDe(h, '#29304'), []);
      const x = await h.sql`select route, motif from decisions where fil_id = ${r.c.fil} and motif = 'fiche_produit_endommage_impossible'`;
      assert.equal(x.length, 1);
    });
  });

  describe('E : une seconde photo conforme sur le même dossier : la fiche existe déjà, l\'équipe répond', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      r = await parcours(h, 'e1', '29305', 'Voici les photos demandées.', codes());
      r.p.m.ecrireMessage(r.c.fil, message({ id: 'pde13', de: 'defectueux-e1@exemple.test', date: new Date(), texte: 'Voici une autre photo.', objet: 'Re: Ma commande', piecesJointes: true }));
      r.p.m.classements.push({ texte: 'Voici une autre photo.', sortie: classement({ intention: 'produit_defectueux', numero: '29305', passages: ['Voici une autre photo.'] }) });
      await r.p.passer(19);
    });
    // La seconde photo n'est plus lue comme la réponse à T16 (la conversation a quitté l'attente de T16) : photos_produit_recues, l'équipe.
    it('PD E : une seule fiche, aucune réponse de plus ; la seconde décision est à l\'équipe (photos_produit_recues)', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal((await fichesDe(h, '#29305')).length, 1);
      assert.equal(r.p.m.journalAppels.filter((a) => a.outil === 'rembourser').length, 1, 'un seul remboursement');
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }, { code_message: 'T63', statut: 'envoye' }]);
      const d = await decisionsDu(h, r.c.fil);
      // Réécrit le 2026-11-23 : la conversation est close par T63 (remboursement fait) ; la seconde photo est une pièce non demandée, toujours l'équipe.
      assert.deepEqual({ route: d.at(-1)!.route, motif: d.at(-1)!.motif }, { route: 'exception', motif: 'piece_jointe_inattendue' });
    });
  });

  // Jamais deux fois : la commande dont une fiche produit_endommage est ouverte est déjà traitée dès le premier message d'un nouveau fil (aucune T16) ;
  // la photo qui suit n'est pas une réponse à T16 (pièce non demandée). La garde `res !== 'creee'` de jobs/actions.ts reste une défense que ce
  // parcours n'atteint pas (suite nommée PD-FICHE-EXISTE dans tasks/todo.md).
  describe('X : même commande que C, nouveau fil : déjà traitée, aucune T16, toujours une seule fiche', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      r = await parcours(h, 'x1', '29301', 'Voici les photos demandées.', codes());
    });
    it('PD X : commande_deja_traitee au premier message, aucune réponse, une seule fiche pour la commande', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal((await fichesDe(h, '#29301')).length, 1);
      assert.deepEqual(await envoisDu(h, r.c.fil), []);
      const d = await decisionsDu(h, r.c.fil);
      assert.equal(d[0]!.motif, 'commande_deja_traitee', JSON.stringify(d));
      assert.equal(d.some((x) => x.motif === 'photos_defaut_visibles'), false);
    });
  });

  // Une seule relance (H7) : T16 partie, aucune réponse ; la relance des pièces part une fois à l'échéance, puis la cliente revient à l'équipe à la
  // seconde échéance, jamais une deuxième relance.
  describe('R : T16 sans réponse, une seule relance puis l\'équipe', () => {
    let p: Phase;
    const fil = 'r16000000000b001';
    before(async () => {
      await toutAutomatique(h, { relance_cliente: 'auto' });
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      p = phase(h, m);
      const cliente = 'defectueux-r1@exemple.test';
      const texte = 'Bonjour, j\'ai reçu ma commande 29331 et le flacon est cassé. Merci';
      poser(m, {
        fil, cliente, id: 'pdr11', texte, sortie: classement({ intention: 'produit_defectueux', numero: '29331', passages: [texte] }),
        commande: commande('#29331', cliente), expedition: expedition('#29331', 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
      });
      await p.passer(11);
      // Un passage à 11 h et un à 19 h 05 chaque jour (créneaux du harnais) : une relance planifiée part dans sa fenêtre, jamais périmée.
      for (let i = 0; i < 20; i++) {
        await p.passer(19);
        await h.horloge.avancer(JOUR_MS);
        await p.passer(11);
      }
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(p.manquements, []);
    });
    it('PD R : T16 puis une seule relance (T24), jamais deux ; à la seconde échéance, l\'équipe (echeance_sans_reponse)', async () => {
      const e = await envoisDu(h, fil);
      assert.deepEqual(e, [{ code_message: 'T16', statut: 'envoye' }, { code_message: 'T24', statut: 'envoye' }]);
      assert.equal(p.m.envoyes.filter((x) => x.filId === fil).length, 2);
      const c = [...await h.sql`select etape, attente_de, relances from conversations c join dossiers_fils f on f.dossier_id = c.dossier_id where f.fil_id = ${fil}`];
      assert.deepEqual(c.map((x) => ({ ...x })), [{ etape: 'equipe', attente_de: 'equipe', relances: 1 }]);
      assert.equal((await decisionsDu(h, fil)).at(-1)!.motif, 'echeance_sans_reponse');
    });
  });

  // SOURCE-PAYS-ENVOI (2026-11-23) : T51 (douane à la charge du destinataire) choisie par le moteur, pays relu dans Shopify à l'envoi (countryCodeV2,
  // table fermée PAYS_LIVRAISON), jamais gardé sur la ligne. Pays changé entre la décision et l'envoi : annulation avec exception, rien ne part.
  describe('D : douane, T51 du moteur, pays relu à l\'envoi', () => {
    const TEXTE = (n: string) => `Bonjour, j'ai dû payer des frais de douane à la livraison de ma commande ${n}, est-ce normal ?`;
    const fils = { ch: 'd51000000000a001', change: 'd51000000000a002' };
    let p: Phase;
    before(async () => {
      const ouverts = [...await h.sql`select cle from parametres where cle like 'disjoncteur%' and valeur = 'ouvert'`].map((y) => y.cle as string);
      await regler(h, { ...Object.fromEntries(ouverts.map((k) => [k, 'ferme'])), moteur_actif: 'oui', moteur_envoi: 'envoi' });
      assert.ok(['validee', 'inchange'].includes((await validerTexteEnVigueur(h.db, { auteur: 'admin@browx.example', code: 'T51', attendue: empreinteModele(lireMd(fichierDuModele('T51'))) })).issue));
      const m = monde(h, {
        permis: ['envoyer', 'creerTicket', 'claude'],
        claude: (requete) => requete.includes('modeles_admissibles') && requete.includes('T51')
          ? { modele: 'T51', citations: ['payer des frais de douane à la livraison'], confiance: 'haute' }
          : { modele: null, citations: [], confiance: 'basse' },
      });
      p = phase(h, m);
      for (const [fil, n, cliente] of [[fils.ch, '29321', 'douane-ch@exemple.test'], [fils.change, '29322', 'douane-change@exemple.test']] as const) {
        poser(m, {
          fil, cliente, id: `pd-${n}`, texte: TEXTE(n), objet: 'Douane', sortie: classement({ intention: 'autre_sav', numero: n, passages: [TEXTE(n)] }),
          commande: commande(`#${n}`, cliente, { pays: 'CH' }), expedition: expedition(`#${n}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
        });
      }
      // Entre la décision et l'envoi, l'adresse de la seconde commande passe en France (la cliente la change dans Shopify) : la relecture d'envoi
      // (commandeShopify) la voit, la lecture de la décision non. L'envoi peut suivre la décision dans le même passage.
      const changee = m.commandes.get('#29322')!;
      Object.defineProperty(changee, 'pays', { enumerable: true, get: () => (m.journalAppels.some((a) => a.outil === 'commandeShopify' && a.objet === '#29322') ? 'FR' : 'CH') });
      await p.passer(11);
      await p.passer(19);
      await h.horloge.avancer(JOUR_MS);
      await p.passer(11);
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(p.manquements, []);
    });
    it('PD D : T51 décidée par le moteur, route du jour ouverte, envoyée une fois avec le pays relu (« la Suisse »)', async () => {
      const d = await h.sql`select code_message, variante, route_aujourdhui from decisions where fil_id = ${fils.ch} order by id`;
      assert.deepEqual(d.map((y) => [y.code_message, y.variante, y.route_aujourdhui]), [['T51', 'moteur', 'modele_brow_x']]);
      assert.deepEqual(await envoisDu(h, fils.ch), [{ code_message: 'T51', statut: 'envoye' }]);
      const e = p.m.envoyes.filter((x) => x.filId === fils.ch);
      assert.equal(e.length, 1);
      assert.match(e[0]!.texte, /la Suisse/);
    });
    it('PD D : pays changé avant l\'envoi : rien ne part, annulation rendu:pays_change à l\'équipe', async () => {
      assert.equal(p.m.envoyes.filter((x) => x.filId === fils.change).length, 0);
      assert.deepEqual(await envoisDu(h, fils.change), []);
      const x = await h.sql`select code_message from envois where fil_id = ${fils.change} and statut = 'annule'`;
      assert.equal(x.length, 1);
      const a = await h.sql`select motif from decisions where fil_id = ${fils.change} and route = 'exception' order by id`;
      assert.deepEqual(a.map((y) => y.motif), ['envoi_annule_rendu:pays_change']);
    });
  });

  // PD-REMBOURSEMENT-AUTO (2026-11-23) : chaque réglage qui retient le remboursement automatique, par le vrai main et le vrai stockage.
  const remboursements = (r: Awaited<ReturnType<typeof parcours>>): number => r.p.m.journalAppels.filter((a) => a.outil === 'rembourser').length;
  const ficheDe = async (numero: string) => (await h.sql`select id, etat, montant_propose_centimes, manques, detail, faite_par_service from fiches_remboursement
    where commande = ${numero} and not simulee`).map((x) => ({ ...x }))[0];
  // Une fiche laissée au service serait relue par les mondes suivants (qui ne connaissent pas sa commande) : une fois l'état relevé, elle est marquée
  // rendue à une personne (`detail`, comme store/remboursements.ts rendreFicheAUnePersonne) ; elle reste ouverte, le service ne la reprend plus.
  const clore = async (numero: string): Promise<void> => void await h.sql`update fiches_remboursement set detail = 'parcours_rendue_a_une_personne'
    where commande = ${numero} and etat in ('a_valider', 'a_faire_shopify') and detail is null`;

  describe('P : périmètre par défaut (annulations du service seulement) : fiche au montant, jamais remboursée par le service, aucune T63', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      await toutAutomatique(h, { remboursement_perimetre: 'annulations_du_service' });
      r = await parcours(h, 'p1', '29311', 'Voici les photos demandées.', codes());
      f = await ficheDe('#29311');
      await clore('#29311');
      await toutAutomatique(h);
    });
    let f: Awaited<ReturnType<typeof ficheDe>>;
    it('PD P : fiche à valider à 25,00 €, aucun refundCreate, seule T16', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual({ ...f, id: 0 }, { id: 0, etat: 'a_valider', montant_propose_centimes: 2500, manques: [], detail: null, faite_par_service: false });
      assert.equal(remboursements(r), 0);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
  });

  describe('Q : position par défaut (validé par une personne) : rien sans « Je valide » ; après le clic, un remboursement et T63', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    let avantClic = -1;
    before(async () => {
      await toutAutomatique(h, { geste_remboursement: 'confirme' });
      r = await parcours(h, 'q1', '29312', 'Voici les photos demandées.', codes());
      avantClic = remboursements(r);
      const f = await ficheDe('#29312');
      await cliquer(h, r.p.m, 'validerRemboursement', { id: String(f!.id), confirme: 'oui', retour: '/remboursements' });
      await r.p.passer(19);
      await h.horloge.avancer(JOUR_MS);
      await r.p.passer(11);
      await toutAutomatique(h);
    });
    it('PD Q : aucun refundCreate avant le clic ; après, un seul, la fiche faite par le service, T63 une fois', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal(avantClic, 0);
      assert.equal(remboursements(r), 1);
      assert.equal((await ficheDe('#29312'))!.etat, 'faite');
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }, { code_message: 'T63', statut: 'envoye' }]);
    });
  });

  describe('B : une limite absente (par remboursement ou par jour) : jamais d\'exécution seule', () => {
    for (const [ph, numero, cle] of [['b1', '29313', 'remboursement_auto_max_centimes'], ['b2', '29314', 'remboursement_auto_max_jour_centimes']] as const) {
      let r: Awaited<ReturnType<typeof parcours>>;
      before(async () => {
        // Envois depuis l'application coupés : aucune porte « à confirmer » ne s'ouvre au clic, la fiche revient à une personne.
        await toutAutomatique(h, { [cle]: 'aucun', envoi_manuel_actif: 'non' });
        r = await parcours(h, ph, numero, 'Voici les photos demandées.', codes());
        f = await ficheDe(`#${numero}`);
        await clore(`#${numero}`);
        await toutAutomatique(h);
      });
      let f: Awaited<ReturnType<typeof ficheDe>>;
      it(`PD B ${cle} : aucun refundCreate, fiche rendue à une personne (a_la_main_plafond_vide), seule T16`, async () => {
        assert.deepEqual(r.p.manquements, []);
        assert.equal(remboursements(r), 0);
        assert.deepEqual({ etat: f!.etat, detail: f!.detail, montant: f!.montant_propose_centimes }, { etat: 'a_valider', detail: 'a_la_main_plafond_vide', montant: 2500 });
        assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
      });
    }
  });

  describe('D : montant au-dessus de la limite par remboursement : à confirmer, jamais seul', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      await toutAutomatique(h, { remboursement_auto_max_centimes: '2499' });
      r = await parcours(h, 'd1', '29315', 'Voici les photos demandées.', codes());
      f = await ficheDe('#29315');
      await clore('#29315');
      await toutAutomatique(h);
    });
    let f: Awaited<ReturnType<typeof ficheDe>>;
    it('PD D : aucun refundCreate, la fiche attend « Je valide » (envois depuis l\'application ouverts), seule T16', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal(remboursements(r), 0);
      assert.deepEqual({ etat: f!.etat, detail: f!.detail }, { etat: 'a_valider', detail: null });
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
  });

  describe('M : commande à deux articles : la ligne en cause ne se déduit pas, aucun montant, une personne', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      r = await parcours(h, 'm1', '29316', 'Voici les photos demandées.', codes(), { lignes: ['Produit fictif', 'Second produit fictif'] });
      f = await ficheDe('#29316');
      await clore('#29316');
    });
    let f: Awaited<ReturnType<typeof ficheDe>>;
    it('PD M : fiche sans montant (manque prix_ligne), aucun refundCreate, aucune T63', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal(f!.montant_propose_centimes, null);
      assert.ok((f!.manques as string[]).includes('prix_ligne'), JSON.stringify(f));
      assert.equal(remboursements(r), 0);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
  });

  describe('F : flux produit défectueux coupé après la fiche : rien remboursé ; remis en marche après un remboursement fait dans Shopify : relu, rien', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    let pendantCoupure: { appels: number; etat: unknown } = { appels: -1, etat: null };
    before(async () => {
      // La fiche naît et attend (montant au-dessus de la limite, « Je valide » permis) ; puis le flux est coupé et la limite relevée : rien.
      await toutAutomatique(h, { remboursement_auto_max_centimes: '2499' });
      r = await parcours(h, 'f1', '29317', 'Voici les photos demandées.', codes());
      await regler(h, { marche_produit_defectueux: 'arret', remboursement_auto_max_centimes: '5000' });
      await r.p.passer(19);
      pendantCoupure = { appels: remboursements(r), etat: (await ficheDe('#29317'))?.etat ?? null };
      // Une personne rembourse 10,00 € dans Shopify pendant la coupure : la commande a changé depuis la fiche.
      r.p.m.boutique.get('#29317')!.rembourseCentimes = 1000;
      await regler(h, { marche_produit_defectueux: 'marche' });
      await h.horloge.avancer(JOUR_MS);
      await r.p.passer(11);
      f = await ficheDe('#29317');
      await clore('#29317');
    });
    let f: Awaited<ReturnType<typeof ficheDe>>;
    it('PD F : coupé : fiche à valider, aucun refundCreate ; relu après la remise en marche : remboursée en partie, rendue à une personne, toujours aucun refundCreate ni T63', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(pendantCoupure, { appels: 0, etat: 'a_valider' });
      assert.equal(remboursements(r), 0);
      assert.equal(f!.detail, 'a_la_main_non_payee', 'remboursée en partie : statut PARTIALLY_REFUNDED relu, rien');
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
  });

  // PD-FICHE-EXISTE : essai d'un parcours qui atteindrait la garde « fiche déjà ouverte » (jobs/actions.ts, res !== 'creee') : une demande d'argent entre
  // T16 et les photos ouvrirait une fiche sans_regle avant celle des photos. Le routeur ferme l'attente de T16 dès ce message (reponse_apres_modele) : les
  // photos ne sont plus la suite de T16, aucune fiche ne naît, jamais deux. La garde reste une défense qu'aucun parcours n'atteint (tasks/todo.md).
  describe('G : demande d\'argent entre T16 et les photos : l\'équipe, aucune fiche, aucun remboursement', () => {
    let r: Awaited<ReturnType<typeof parcours>>;
    before(async () => {
      r = await parcours(h, 'g1', '29318', 'Voici les photos demandées.', codes(), { avantPhotos: async (p) => {
        const t = 'Je souhaite être remboursée de ce flacon.';
        p.m.classements.push({ texte: t, sortie: classement({ intention: 'produit_defectueux', numero: '29318', passages: [t] }) });
        p.m.ecrireMessage('g1d0000000000c001', message({ id: 'pdg1x', de: 'defectueux-g1@exemple.test', date: new Date(), texte: t, objet: 'Re: Ma commande' }));
        await h.horloge.avancer(3_600_000);
        await p.passer(19);
        await h.horloge.avancer(JOUR_MS);
        await p.passer(11);
      } });
    });
    it('PD G : reponse_apres_modele puis photos_produit_recues ; aucune fiche, aucun refundCreate, seule T16', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual((await decisionsDu(h, r.c.fil)).map((d) => d.motif), ['produit_defectueux_photos', 'reponse_apres_modele', 'photos_produit_recues']);
      assert.deepEqual(await fichesDe(h, '#29318'), []);
      assert.equal(remboursements(r), 0);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
    });
  });

  bilanFinalDesPhases(['reponse_apres_modele', 'remboursement_plafond_vide', 'remboursement_montant_absent', 'remboursement_non_payee', 'veto_sante', 'pieces_non_conformes', 'fiche_produit_endommage_impossible', 'photos_produit_recues', 'commande_deja_traitee', 'piece_jointe_inattendue', 'envoi_annule_rendu:pays_change']);
  aucunTodoDevenuVert();
});
