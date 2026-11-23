// Parcours « produit défectueux » (PRODUIT-DEFECTUEUX-SUITE, Simon, 2026-11-22 : « construis tous les flux manquants », « pas de validation humaine »),
// même harnais que les autres parcours : le vrai main, le vrai stockage, une base locale jetable (SAV_TEST_DATABASE_URL). Tout automatique : T16 part
// (photos demandées), puis la cliente répond avec une photo fictive, lue par le faux Claude (lecture des pièces). Trois suites :
//   C, photos conformes (produit visible, défaut visible) : décision photos_defaut_visibles, aucun envoi, fiche de remboursement produit_endommage
//      préparée (registre série 4 : « Photos, puis fiche de la ligne et clic »), jamais remboursée par le service (REGLES_EXECUTABLES) ;
//   N, défaut non visible : pieces_non_conformes, l'équipe ; aucune seconde demande (H7 G11, index (fil, modèle)) ;
//   S, santé dans la réponse : veto_sante, urgente, même photos conformes.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  JOUR_MS, aucunTodoDevenuVert, baseDuHarnais, boutiqueGestes, bilanFinalDesPhases, classement, commande, expedition, message, monde, phase, poser, regler, toutAutomatique,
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
  nom_concordant: 'sans_objet', ...p,
});

const decisionsDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select route, route_aujourdhui, motif, regle, urgente, code_message from decisions
  where fil_id = ${fil} order by id`].map((x) => ({ ...x }));
const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`]
  .map((x) => ({ ...x }));
const fichesDe = async (h: BaseHarnais, numero: string) => [...await h.sql`select commande, regle, simulee, etat, montant_propose_centimes from fiches_remboursement
  where commande = ${numero} order by id`].map((x) => ({ ...x }));

// Demande initiale (produit cassé, commande livrée à 90, voie 1), puis réponse de la cliente avec une photo, deux heures après T16.
async function parcours(h: BaseHarnais, ph: string, numero: string, reponse: string, lu: CodesPiece): Promise<{ p: Phase; c: Cas; appelsClaude: () => number }> {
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
  const texte = `Bonjour, j'ai reçu ma commande ${numero} et le flacon est cassé. Merci`;
  const c: Cas = {
    fil: `${ph}d0000000000c001`, cliente, id: `pd${ph}1`, texte, sortie: classement({ intention: 'produit_defectueux', numero, passages: [texte] }),
    commande: commande(`#${numero}`, cliente), expedition: expedition(`#${numero}`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  };
  poser(m, c);
  boutiqueGestes(m, `#${numero}`, { expedition: 'FULFILLED' });
  await p.passer(11);
  await h.horloge.avancer(2 * 3_600_000);
  m.classements.push({ texte: reponse, sortie: classement({ intention: 'produit_defectueux', numero, passages: [reponse] }) });
  m.ecrireMessage(c.fil, message({ id: `pd${ph}2`, de: cliente, date: new Date(), texte: reponse, objet: 'Re: Ma commande', piecesJointes: true }));
  await p.passer(16);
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
    it('I : invariants de chaque passage ; T16 partie une seule fois, aucune autre réponse', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual(r.p.manquements, []);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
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
    it('PD C : une fiche de remboursement produit_endommage réelle, à valider, sans montant (prix de la ligne non lu), jamais faite par le service', async () => {
      assert.deepEqual(await fichesDe(h, '#29301'), [{ commande: '#29301', regle: 'produit_endommage', simulee: false, etat: 'a_valider', montant_propose_centimes: null }]);
      assert.equal(r.p.m.journalAppels.some((a) => a.outil === 'rembourser'), false);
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
      await r.p.passer(16);
    });
    // La seconde photo n'est plus lue comme la réponse à T16 (la conversation a quitté l'attente de T16) : photos_produit_recues, l'équipe.
    it('PD E : une seule fiche, aucune réponse de plus ; la seconde décision est à l\'équipe (photos_produit_recues)', async () => {
      assert.deepEqual(r.p.manquements, []);
      assert.equal((await fichesDe(h, '#29305')).length, 1);
      assert.deepEqual(await envoisDu(h, r.c.fil), [{ code_message: 'T16', statut: 'envoye' }]);
      const d = await decisionsDu(h, r.c.fil);
      assert.deepEqual({ route: d.at(-1)!.route, motif: d.at(-1)!.motif }, { route: 'exception', motif: 'photos_produit_recues' });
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
      // Un passage à 11 h et un à 16 h chaque jour (créneaux du harnais) : une relance planifiée part dans sa fenêtre, jamais périmée.
      for (let i = 0; i < 20; i++) {
        await p.passer(16);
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
      await p.passer(16);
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

  bilanFinalDesPhases(['veto_sante', 'pieces_non_conformes', 'fiche_produit_endommage_impossible', 'photos_produit_recues', 'commande_deja_traitee', 'piece_jointe_inattendue', 'envoi_annule_rendu:pays_change']);
  aucunTodoDevenuVert();
});
