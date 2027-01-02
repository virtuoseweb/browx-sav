// Branchement de T16 (produit défectueux : demande de photos) et de T18 (partenariat : réponse d'attente), décisions de Simon du 2026-11-16
// (docs/propositions-brow-x.md section G, docs/routage.md §3.1). Chemin réel : router() sur une entrée typée. Données synthétiques seulement
// (n°, prénoms, codes postaux fictifs). Chaque refus part du cas juste et ne change qu'un facteur : le motif exact est vérifié.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BROUILLONS_BROWX, MESSAGES_ATTENTE, MODELES, NATURE_APRES_T9, router } from './route.ts';
import type { AutreCommande, CommandeLue, Entree, Signal, Sortie, SortieClassifieur } from './route.ts';
import { SORTIES, cleDeSortie } from './route/graphe.ts';
import { champCommandeNeutre } from './route/lexiques.ts';

const NUMERO = '#15432';

const classifieur = (intention: SortieClassifieur['intention'], passage: string, p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null, ...p,
});

// Commande livrée (90), un colis livré il y a 2 jours, expédiée, ni retour ni remboursement, même e-mail que l'expéditrice.
function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 90, etatsColis: [90], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 6, creeeIlYaJO: 4, expedieeIlYaJours: 4,
    livreeIlYaJours: 2, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: false, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}

interface Options {
  texte?: string;
  passage?: string;
  intention?: SortieClassifieur['intention'];
  a?: Partial<SortieClassifieur>;
  b?: Partial<SortieClassifieur>;
  ab?: Partial<SortieClassifieur>; // posé chez A et chez B
  corroboration?: boolean;
  entree?: (e: Entree) => void;
}

const DEFAUT = 'Bonjour, commande #15432 : le tube de teinture reçu fuit, il est ouvert à l\'arrière.';
const PASSAGE_DEFAUT = 'le tube de teinture reçu fuit';

function decider(c: Partial<CommandeLue> | null, o: Options = {}): Sortie {
  const texte = o.texte ?? DEFAUT;
  const passage = o.passage ?? PASSAGE_DEFAUT;
  const intention = o.intention ?? 'produit_defectueux';
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet: '', messages: [{ texte, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '', piecesJointes: 0,
    imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: classifieur(intention, passage, { ...o.ab, ...o.a }),
    B: classifieur(intention, passage, { ...o.ab, ...o.b }),
    commandes: c === null ? {} : { [NUMERO]: commande(c) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
    corroboration: o.corroboration ?? false,
  };
  o.entree?.(e);
  return router(e);
}

const motifDe = (s: Sortie): string => `${s.route}/${s.codeMessage ?? '-'}/${s.motif}`;
const T16 = 'modele_brow_x/T16/produit_defectueux_photos';
const T18 = 'modele_brow_x/T18/partenariat_reponse_attente';
const x = (motif: string): string => `exception/-/${motif}`;
const formulaire = (cat: string | null) => (e: Entree): void => {
  e.canal = 'formulaire';
  e.categorie = cat;
};
const SANS_NUMERO = { numero: null };

describe('codes T16 et T18', () => {
  it('ouverts (hors BROUILLONS_BROWX) ; T16 est une demande (jamais après T9), T18 une réponse d\'attente', () => {
    assert.ok(!BROUILLONS_BROWX.includes('T16') && !BROUILLONS_BROWX.includes('T18'));
    assert.deepEqual(MESSAGES_ATTENTE, ['T15', 'T18', 'T93', 'T95', 'T111', 'T112', 'T115', 'T140', 'T141', 'T142', 'T143']); // T140 à T143 : accusés des signalements (2026-11-24) ; T93 et T95 : flux manquants ; T111, T112, T115 : accusés de l'argent (ouvarg, 2026-11-23)
    assert.equal(NATURE_APRES_T9.T16, 'demande');
    assert.equal(MODELES.T16, 'client-produit-defectueux-photos');
    assert.equal(MODELES.T18, 'client-partenariat-attente');
  });
  it('graphe : aucune sortie dupliquée ; les deux envois y figurent', () => {
    const vues = new Set<string>();
    for (const s of SORTIES) {
      assert.ok(!vues.has(cleDeSortie(s)), `sortie en double : ${cleDeSortie(s)}`);
      vues.add(cleDeSortie(s));
    }
    assert.ok(SORTIES.some((s) => s.code === 'T16' && s.motif === 'produit_defectueux_photos'));
    assert.ok(SORTIES.some((s) => s.code === 'T18' && s.motif === 'partenariat_reponse_attente'));
    assert.ok(!SORTIES.some((s) => s.motif === 'intention_produit_defectueux_sans_flux'));
  });
});

describe('T16 : répond juste', () => {
  it('e-mail, A = B produit_defectueux, défaut visible, n° écrit, commande livrée, voie 1 : T16, envoi permis aujourd\'hui', () => {
    const s = decider({});
    assert.equal(motifDe(s), T16);
    assert.equal(s.routeAujourdhui, s.route);
    assert.equal(s.modele, 'client-produit-defectueux-photos');
    assert.equal(s.regle, '§3.1 produit défectueux, T16 (G1, 2026-11-16)');
    assert.equal(s.urgente, false);
  });
  it('formulaire « Produit manquant ou erreur de commande » : T16', () => {
    assert.equal(motifDe(decider({}, { entree: formulaire('Produit manquant ou erreur de commande') })), T16);
  });
  it('n° porté par l\'objet d\'une notification de la boutique (n° faible, R5 et R6 sur une livrée récente) : T16', () => {
    const s = decider({}, {
      texte: 'Bonjour, le tube de teinture reçu fuit, il est ouvert à l\'arrière.',
      entree: (e) => { e.objet = 'Re: Votre commande #15432 a été expédiée'; },
    });
    assert.equal(motifDe(s), T16, `${s.motif} ${s.regle}`);
    assert.equal(s.diagnostic.numeroFaible, true);
  });
  it('identité par le code postal cité (voie 2) : T16 ; prénom de Shopify cité gardé (voie 1)', () => {
    const s = decider({ emailIdentique: false, codePostal: '75011' }, { texte: `${DEFAUT} Code postal 75011.` });
    assert.equal(motifDe(s), T16, s.motif);
    const p = decider({ prenom: 'Camille' }, { texte: `${DEFAUT} Camille` });
    assert.equal(p.codeMessage, 'T16');
    assert.equal(p.prenom, 'Camille');
  });
  it('le signal « défaut » de A ou B ne bloque pas T16 (il est sa demande)', () => {
    assert.equal(motifDe(decider({}, { ab: { signaux: ['defaut'] } })), T16);
  });
});

describe('T16 : reste à l\'équipe', () => {
  it('allergie : veto_sante urgent', () => {
    const s = decider({}, { texte: 'Bonjour, commande #15432 : le tube de teinture reçu fuit et j\'ai une réaction allergique.' });
    assert.equal(motifDe(s), x('veto_sante'));
    assert.equal(s.urgente, true);
  });
  it('menace : plus d\'exception `menace` (signalements, 2026-11-24) ; la chaîne continue et le signalement est posé', () => {
    const s = decider({}, { texte: `${DEFAUT} Sans réponse, je contacte mon avocat.` });
    assert.notEqual(motifDe(s), x('menace'));
    assert.equal(s.diagnostic.signalement, 'menace');
  });
  it('remboursement, échange, retour demandés, ou catégorie Retour / Remboursement : defaut_decision_demandee', () => {
    for (const fin of ['Je voudrais être remboursée.', 'Puis-je l\'échanger ?', 'Dois-je vous le retourner ?']) {
      assert.equal(motifDe(decider({}, { texte: `${DEFAUT} ${fin}` })), x('defaut_decision_demandee'), fin);
    }
    for (const cat of ['Retour / Remboursement', 'Return / Refund']) {
      assert.equal(motifDe(decider({}, { entree: formulaire(cat) })), x('defaut_decision_demandee'), cat);
    }
  });
  it('défaut non visible (pompe, produit qui ne prend pas), aussi avec un marqueur visible : defaut_non_visible', () => {
    const textes = [
      'Bonjour, commande #15432 : la pompe ne fonctionne pas.',
      'Bonjour, commande #15432 : je l\'ai ouvert, la pompe ne fonctionne pas.',
      'Bonjour, commande #15432 : la teinture a durci dans le tube.',
    ];
    for (const texte of textes) assert.equal(motifDe(decider({}, { texte, passage: texte.slice(9, 40) })), x('defaut_non_visible'), texte);
  });
  // Revue du lot 6 : T16 partait pour des défauts fonctionnels. Causes : « ouvert » (le geste de la cliente) comptait comme dommage visible ;
  // la liste fonctionnelle était étroite et lue avec négation (un « pas » en amont l'effaçait) ; « rien » et « aucun » ne niaient pas.
  // Paraphrases synthétiques des dossiers 14 (pompe essayée, ouverte, rien de cassé) et 22 (produit qui ne prend pas, flacon ouvert).
  it('revue du lot 6 : défaut fonctionnel, geste d\'ouverture, dommage nié par « rien » ou « aucun », produits intacts : defaut_non_visible', () => {
    const textes = [
      'Bonjour, commande #15432 : rien ne sort de la pompe, je l\'ai ouverte mais rien n\'est cassé.',
      'Bonjour, commande #15432 : la pompe ne fonctionne plus, je l\'ai ouverte.',
      'Bonjour, commande #15432 : j\'ai ouvert le flacon, il ne prend pas.',
      'Bonjour, commande #15432 : j\'ai ouvert le flacon de teinture, il est défectueux.',
      'Bonjour, commande #15432 : rien n\'est cassé, mais le produit est défectueux.',
      'Bonjour, commande #15432 : aucun flacon cassé, le produit est défectueux.',
      'Bonjour, commande #15432 : je ne sais pas, la pompe fonctionne pas et le flacon fuit.',
      'Bonjour, commande #15432 : j\'ai essayé la pompe du soin pour la première fois, elle ne marche plus. Je l\'ai ouverte pour regarder, rien n\'est abîmé.',
      'Bonjour, commande #15432 : j\'ai testé deux fois le soin, il ne prend pas, les poils ne s\'assouplissent pas. Le flacon était ouvert.',
      'Bonjour, commande #15432 : le flacon fuit un peu mais surtout il n\'en sort rien.',
      'Bonjour, commande #15432 : la pompe n\'a jamais fonctionné, le tube coule.',
      'Bonjour, commande #15432 : le colis est arrivé écrasé, les produits sont intacts.',
      'Bonjour, commande #15432 : le colis est arrivé écrasé, les produits sont en bon état.',
      'Bonjour, commande #15432 : le carton est abîmé.',
    ];
    for (const texte of textes) {
      const s = decider({}, { texte, passage: texte.slice(9, 40) });
      assert.equal(motifDe(s), x('defaut_non_visible'), texte);
    }
  });
  it('témoins de la revue du lot 6 : dommage visible du produit, sans geste ni fonction : T16', () => {
    const textes = [
      'Bonjour, commande #15432 : le flacon de teinture est arrivé cassé.',
      'Bonjour, commande #15432 : le tube de teinture fuit dans la boîte.',
      'Bonjour, commande #15432 : le pot est arrivé écrasé et le produit coule.',
      'Bonjour, commande #15432 : le colis est arrivé en bon état mais le flacon est cassé.',
    ];
    for (const texte of textes) {
      const s = decider({}, { texte, passage: texte.slice(9, 40) });
      assert.equal(motifDe(s), T16, `${texte} : ${s.motif}`);
    }
    // Revue adverse, tour 3 : un emballage AVANT le dommage dans la même proposition ferme T16 (« la boîte du flacon est abîmée ») ; « et » ne
    // sépare pas deux propositions (« la boîte de la teinture et du flacon est abîmée »). Avant le tour 3 : T16.
    const e = 'Bonjour, commande #15432 : le colis est écrasé et le flacon est cassé.';
    assert.equal(motifDe(decider({}, { texte: e, passage: e.slice(9, 40) })), x('defaut_non_visible'), e);
  });
  it('défaut écrit dans une autre langue (lexiques étrangers non découpés) : defaut_non_visible', () => {
    const texte = 'Hello, my order #15432: the dye tube arrived broken.';
    assert.equal(motifDe(decider({}, { texte, passage: 'the dye tube arrived broken', ab: { langue: 'en' } })), x('defaut_non_visible'));
  });
  // NUMERO-ABSENT-QUESTION-1201 (2026-12-01) : sans n°, le défaut demande le n° (T9 numero_commande) ; numero_absent ne reste que pour les intentions non joignables.
  it('sans n° : T9 numero_commande (le signal défaut est la demande), plus numero_absent', () => {
    const s = decider({}, { texte: 'Bonjour, le tube de teinture reçu fuit, il est ouvert à l\'arrière.', ab: SANS_NUMERO });
    assert.equal(motifDe(s), 'modele_brow_x/T9/t9_precision');
    assert.equal(s.codeMessage, 'T9');
    assert.equal(s.variante, 'numero_commande');
  });
  it('commande pas livrée (40), colis mêlés ou sans colis : produit_defectueux_non_livre', () => {
    const cas: Partial<CommandeLue>[] = [
      { etat: 40, etatsColis: [40], livreeIlYaJours: null }, { etat: 90, etatsColis: [90, 40] }, { etat: 90, etatsColis: [] },
    ];
    for (const c of cas) assert.equal(motifDe(decider(c)), x('produit_defectueux_non_livre'), JSON.stringify(c));
  });
  it('commande remboursée, avec retour ou article remboursé : commande_deja_traitee', () => {
    for (const c of [{ remboursement: true }, { retourExistant: true }, { articleRembourse: true }]) {
      const s = decider(c);
      assert.equal(motifDe(s), x('commande_deja_traitee'), JSON.stringify(c));
      assert.equal(s.regle, '§3.1 produit défectueux, T16 (déjà traitée)');
    }
  });
  it('écart ParcelLines / OrderLines : ecart_parcel_lines_autre_intention', () => {
    assert.equal(motifDe(decider({ ecartParcelOrderLines: true })), x('ecart_parcel_lines_autre_intention'));
  });
  it('identité par la seule corroboration : refusée (T16 divulgue le n°)', () => {
    const s = decider({ emailIdentique: false }, { corroboration: true });
    assert.equal(motifDe(s), x('identite_non_confirmee'));
    assert.equal(s.regle, 'R13 c, C7 (T16 divulgue le n°)');
  });
  it('autre commande livrée il y a 5 jours : commande_concurrente_plausible (R6)', () => {
    const autre: AutreCommande = {
      numero: '#15400', etat: 90, colise: false, creeeIlYaJours: 10, expedieeIlYaJours: 7, livreeIlYaJours: 5, creeeLe: '2026-10-31T10:00:00+01:00',
    };
    assert.equal(motifDe(decider({}, { entree: (e) => { e.autresCommandes = [autre]; } })), x('commande_concurrente_plausible'));
  });
  it('chaque signal de R8 sauf le défaut : signal_<nom>', () => {
    const signaux: Signal[] = ['sante', 'verifications_deja_faites', 'retour_deja_poste', 'colis_recu_sans_contenu', 'autre_commande', 'evenement_transporteur', 'parcours_deja_tente'];
    for (const sg of signaux) assert.equal(motifDe(decider({}, { ab: { signaux: [sg] } })), x(`signal_${sg}`), sg);
  });
  it('sous-type colis_vide : sous_type_colis_vide', () => {
    assert.equal(motifDe(decider({}, { ab: { sousType: 'colis_vide' } })), x('sous_type_colis_vide'));
  });
  it('photo jointe au premier message : piece_jointe_inattendue (le texte aurait donné T16, mesure seule)', () => {
    const s = decider({}, { entree: (e) => { e.piecesJointes = 1; } });
    assert.equal(motifDe(s), x('piece_jointe_inattendue'));
    assert.equal(s.diagnostic.texteInattendu?.motif, 'produit_defectueux_photos');
  });
  it('A défaut, B erreur de préparation : divergence (divergence_ab ; même manque déclaré : divergence_non_joignable)', () => {
    assert.equal(motifDe(decider({}, { b: { intention: 'erreur_preparation' } })), x('divergence_ab'));
    const manque = { precisionRequise: { manque: 'produit_concerne' as const } };
    assert.equal(motifDe(decider({}, { a: manque, b: { intention: 'erreur_preparation', ...manque } })), x('divergence_non_joignable'));
  });
  it('reclassé en défaut après T9 : seconde_demande (T16 demande des photos, C11)', () => {
    const s = decider({}, {
      texte: 'Commande #15432 : le tube de teinture reçu fuit, il est ouvert à l\'arrière.',
      entree: (e) => {
        Object.assign(e.fil, {
          etat: 'EN_ATTENTE_PRECISION', messagesSortants: 1, modeleDejaEnvoye: 'T9', messageOrigine: 'Bonjour, j\'ai un souci avec un produit reçu.',
          precisionVariante: 'objet_de_la_demande',
        });
      },
    });
    assert.equal(motifDe(s), x('seconde_demande'));
  });
  it('objet en réponse (« Re: Question ») hors notification : conversation_en_cours', () => {
    const s = decider({}, { entree: (e) => { e.objet = 'Re: Question'; } });
    assert.equal(motifDe(s), x('conversation_en_cours'));
    assert.equal(s.regle, '§3.1 produit défectueux, T16 (conversation en cours)');
  });
  it('après T16 parti : photos reçues → photos_produit_recues ; réponse sans photo → reponse_apres_modele', () => {
    const apresT16 = (e: Entree): void => { Object.assign(e.fil, { etat: 'AUTO', messagesSortants: 1, modeleDejaEnvoye: 'T16' }); };
    const photos = decider({}, { texte: 'Voici les photos demandées.', entree: (e) => { apresT16(e); e.piecesJointes = 2; } });
    assert.equal(motifDe(photos), x('photos_produit_recues'));
    assert.equal(photos.regle, 'T16, R2.2');
    const enLigne = decider({}, { texte: 'Voici les photos demandées.', entree: (e) => { apresT16(e); e.imagesEnLigneKo = [120]; } });
    assert.equal(motifDe(enLigne), x('photos_produit_recues'));
    assert.equal(motifDe(decider({}, { texte: 'Je vous envoie les photos demain.', entree: apresT16 })), x('reponse_apres_modele'));
    // Jamais deux réponses : une réponse qui redécrit le défaut, sans « Re: » et sans pièce, ne repart pas en T16 (garde du tronc après un modèle).
    const redit = decider({}, { entree: apresT16 });
    assert.equal(redit.route, 'exception');
    assert.equal(redit.codeMessage, null);
    assert.equal(motifDe(redit), x('reponse_apres_modele'));
    // Témoin : après un autre modèle, une pièce reste inattendue.
    const apresT10 = decider({}, { texte: 'Voici une photo.', entree: (e) => { apresT16(e); e.fil.modeleDejaEnvoye = 'T10'; e.piecesJointes = 1; } });
    assert.equal(motifDe(apresT10), x('piece_jointe_inattendue'));
  });
});

const PARTENARIAT = 'Bonjour, je suis créatrice de contenu et vous propose une collaboration autour de vos produits.';
const P18: Options = {
  texte: PARTENARIAT, passage: 'vous propose une collaboration', intention: 'hors_perimetre', ab: SANS_NUMERO,
  entree: formulaire('Partenariat / Collaboration'),
};
const avec18 = (f: (e: Entree) => void): Options => ({ ...P18, entree: (e) => { formulaire('Partenariat / Collaboration')(e); f(e); } });

describe('T18 : partenariat du formulaire, réponse d\'attente', () => {
  it('formulaire « Partenariat / Collaboration », A = B hors_perimetre, sans n°, authentifiée : T18 sans prénom, envoi permis', () => {
    const s = decider(null, P18);
    assert.equal(motifDe(s), T18);
    assert.equal(s.prenom, null);
    assert.equal(s.routeAujourdhui, 'modele_brow_x');
    assert.equal(s.modele, 'client-partenariat-attente');
    assert.equal(s.regle, '§3.1 hors périmètre partenariat, T18 (G1, 2026-11-16)');
  });
  it('restent à l\'équipe, motif exact', () => {
    const cas: [string, Options, string][] = [
      ['offre de distributeur', { ...P18, texte: 'Bonjour, nous sommes distributeur et souhaitons référencer vos produits, je vous propose une collaboration.' }, 'demarchage_commercial'],
      ['grossiste anglais', { ...P18, texte: `${PARTENARIAT} We are a wholesale reseller.` }, 'demarchage_commercial'],
      ['n° cité', { ...P18, texte: `${PARTENARIAT} Ma commande #15432.`, ab: {} }, 'partenariat_avec_commande'],
      ['n° non ancré', { ...P18, texte: `${PARTENARIAT} Ma cde n 15432.` }, 'partenariat_avec_commande'],
      ['n° connu en base', avec18((e) => { e.numerosConnusBase = ['#15432']; }), 'partenariat_avec_commande'],
      ['« Re: Contrat »', avec18((e) => { e.objet = 'Re: Contrat'; }), 'conversation_en_cours'],
      ['déjà répondu dans le fil', avec18((e) => { e.fil.messagesSortants = 1; }), 'conversation_en_cours'],
      ['non authentifiée', avec18((e) => { e.expediteur.authentifie = false; }), 'partenariat_expediteur_non_verifie'],
      ['Reply-To différent', avec18((e) => { e.expediteur.replyToDifferent = true; }), 'partenariat_expediteur_non_verifie'],
      ['famille du §2.1 (défaut)', { ...P18, texte: `${PARTENARIAT} Mon dernier flacon reçu fuit.` }, 'veto_defaut'],
      ['santé', { ...P18, texte: `${PARTENARIAT} J'ai eu une réaction allergique.` }, 'veto_sante'],
      ['signal de A et B', { ...P18, ab: { numero: null, signaux: ['evenement_transporteur'] } }, 'signal_evenement_transporteur'],
      ['kit média joint', avec18((e) => { e.piecesJointes = 1; }), 'piece_jointe_inattendue'],
    ];
    for (const [nom, o, motif] of cas) {
      const s = decider(null, o);
      assert.equal(motifDe(s), x(motif), `${nom} : ${s.motif}`);
    }
    // NEGO-1201 (2026-12-01, décisions 17 et 25) : sans la catégorie Partenariat du formulaire, la même proposition affirmée de créatrice reçoit T160 (programme
    // complet, pratique de l'équipe) au lieu de l'exception d'avant ; T18 ne garde que le cas du formulaire Partenariat qu'il répond déjà.
    for (const [nom, o] of [
      ['e-mail sans catégorie', { ...P18, entree: undefined }],
      ['catégorie « Autre demande »', { ...P18, entree: formulaire('Autre demande') }],
      ['catégorie traduite', { ...P18, entree: formulaire('Partnership / Collaboration') }],
    ] as [string, Options][]) {
      const s = decider(null, o);
      assert.equal(motifDe(s), 'modele_brow_x/T160/ambassadrice_programme_complet', `${nom} : ${s.motif}`);
    }
    // Réécrit le 2026-11-22 (Simon : « le démarchage commercial devient aucune réponse ») : l'offre de service d'une agence, sans mot de distribution, était
    // demarchage_commercial (exception) ; elle n'a plus aucune réponse. L'offre de distributeur et le grossiste restent ci-dessus (pistes, jamais un silence).
    const devis = decider(null, { ...P18, texte: `${PARTENARIAT} Notre agence vous enverra un devis.` });
    assert.equal(motifDe(devis), 'aucune_action/-/demarchage_sans_reponse');
  });
  // DEMARCHAGE-VENTES-1228 (944) : offre de ventes à la première personne ET messagerie privée de la boutique demandée.
  it('offre de ventes à la commission avec demande de WhatsApp : aucune réponse ; cliente, créatrice, revendeuse ou offre sans messagerie : jamais ce silence', () => {
    const offre = 'Bonjour, je peux vous aider à obtenir 20 commandes supplémentaires par jour, uniquement à la commission. Partagez votre numéro WhatsApp avec moi.';
    const jouer = (texte: string) => decider(null, { ...P18, entree: undefined, texte, passage: texte.slice(0, 30) });
    assert.equal(motifDe(jouer(offre)), 'aucune_action/-/demarchage_sans_reponse');
    for (const texte of [
      'Bonjour, quel est votre numéro WhatsApp ? J\'ai une question sur ma commande.',
      'Bonjour, je suis sur WhatsApp, vous pouvez m\'écrire au sujet de mes commandes supplémentaires.',
      'Bonjour, je crée du contenu sur Instagram et je peux augmenter vos ventes à la commission. Votre numéro WhatsApp ?',
      'Bonjour, je souhaite revendre vos produits à la commission, quel est votre numéro WhatsApp ?',
      'Bonjour, je peux vous aider à augmenter vos ventes à la commission. Merci de votre retour.',
    ]) assert.notEqual(jouer(texte).motif, 'demarchage_sans_reponse', texte);
  });
  // DEMARCHAGE-PRODUIT-1231 (126, 409, 696, 993) : un fournisseur inconnu présente son produit et demande s'il intéresse, avec ou sans photo.
  it('offre d\'un produit par un fournisseur : aucune réponse, photo comprise ; fabrication, distribution, salon, commande : jamais ce silence', () => {
    const jouer = (texte: string, pj = 0) => decider(null, { ...P18, entree: (e) => { e.piecesJointes = pj; }, ab: { ...P18.ab, langue: 'en' }, texte, passage: texte.slice(0, 30) });
    const offre = 'Hello dear, may I ask if you are interested in trying a new serum? It is gentle and works in two weeks. I would like to share it with you.';
    assert.equal(motifDe(jouer(offre)), 'aucune_action/-/demarchage_sans_reponse');
    assert.equal(motifDe(jouer(offre, 1)), 'aucune_action/-/demarchage_sans_reponse', 'sa photo ne change rien');
    for (const texte of [
      'Hello, we are a manufacturer of lash serum. I would like to share our range with you. Are you interested in it?',
      'Hello, I would like to share with you our balm, private label available. Are you interested in it?',
      'Hello, I own a store and would like to share my project with you. Would you be interested in a distributor in Spain?',
      'Hello, I would like to share with you a photo of my order, one item is broken. Do you want to know which one?',
      'Hello, I would like to share with you the result on my clients. Are you interested in a video?',
      'Hello, I would like to try your serum. Are you interested in sending me a sample?',
    ]) for (const pj of [0, 1]) assert.notEqual(jouer(texte, pj).motif, 'demarchage_sans_reponse', texte);
  });
  // Revue du lot 6 : la catégorie n'est qu'une déclaration. Sans mot de partenariat dans le message, ou avec une demande qui n'en est pas une
  // (formation, tarifs, achat en gros, candidature), la demande garde l'exception d'avant le lot ; une agence reste du démarchage.
  it('revue du lot 6 : catégorie Partenariat sans partenariat écrit, ou autre demande : exception d\'avant le lot', () => {
    const cas: [string, string][] = [
      ['Bonjour, je souhaiterais m\'inscrire à votre formation sur le rehaussement de cils.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, pour une collaboration, je souhaiterais m\'inscrire à votre formation.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, je vous propose une collaboration : quels sont vos tarifs pour un achat en gros ?', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, je vous adresse ma candidature spontanée pour un poste de conseillère, mon CV suit.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, je souhaite collaborer avec vous : voici ma candidature pour un poste chez vous.', 'intention_hors_perimetre_sans_flux'],
      ['Commande : partenariat\nBonjour, je voudrais savoir si vous livrez en Belgique.', 'intention_hors_perimetre_sans_flux'],
    ];
    for (const [texte, motif] of cas) {
      const s = decider(null, { ...P18, texte, passage: texte.slice(0, 30) });
      assert.equal(motifDe(s), x(motif), `${texte} : ${s.motif}`);
    }
    // NEGO-1201 (2026-12-01) : la demande de tarifs professionnels pour un achat en gros est le cas revendeur : T161 (prix déjà professionnels), plus l'exception.
    const gros = 'Bonjour, je suis prothésiste et voudrais connaître vos tarifs professionnels pour un achat en gros.';
    assert.equal(motifDe(decider(null, { ...P18, texte: gros, passage: gros.slice(0, 30) })), 'modele_brow_x/T161/revendeur_prix_professionnels');
    // Réécrit le 2026-11-22 : l'agence reste du démarchage, désormais sans réponse (aucune_action), plus une exception.
    const agence = 'Bonjour, nous sommes une agence de marketing d\'influence et proposons une collaboration avec nos créatrices.';
    assert.equal(motifDe(decider(null, { ...P18, texte: agence, passage: agence.slice(0, 30) })), 'aucune_action/-/demarchage_sans_reponse');
  });
  it('témoins de la revue du lot 6 : un vrai partenariat écrit reste T18', () => {
    for (const texte of [
      PARTENARIAT,
      'Bonjour, je suis influenceuse beauté et j\'aimerais devenir ambassadrice de votre marque.',
      'Commande : partenariat\nBonjour, je crée du contenu UGC et souhaiterais un partenariat avec votre marque.',
    ]) {
      const s = decider(null, { ...P18, texte, passage: texte.slice(0, 30) });
      assert.equal(motifDe(s), T18, `${texte} : ${s.motif}`);
    }
  });
  it('règles distinctes des sorties « conversation en cours » de T16 et de T18', () => {
    assert.equal(decider(null, avec18((e) => { e.objet = 'Re: Contrat'; })).regle, '§3.1 hors périmètre partenariat, T18 (conversation en cours)');
  });
});

// Revue finale (2026-11-17, sondes p4 et p4b) : T16 ne part que sur un dommage visible AFFIRMÉ sur le produit reçu, en français, sans négation,
// sans question, sans usage ni durée, sans partie du corps ni symptôme, sans photo déjà évoquée, le nom le plus proche avant le dommage étant un
// produit et non un emballage. Avant ce correctif, chacun de ces messages recevait T16.
describe('T16, revue finale : condition positive, tout le reste à l\'équipe', () => {
  const refuses: [string, string, string][] = [
    ['question sur l\'état', 'Bonjour, commande #15432 : comment savoir si ma colle est périmée ? Elle me paraît différente.', 'defaut_non_visible'],
    ['question seule par « ? »', 'Bonjour, commande #15432 : le flacon est arrivé cassé ?', 'defaut_non_visible'],
    ['question sans « ? »', 'Bonjour, commande #15432 : est-ce normal que le flacon soit abîmé.', 'defaut_non_visible'],
    ['négation éloignée', 'Bonjour, commande #15432 : je ne pense pas que le flacon soit cassé, mais la teinte est bizarre.', 'defaut_non_visible'],
    ['négation parlée', 'Bonjour, commande #15432 : le flacon c\'est pas vraiment cassé, il y a un dépôt.', 'defaut_non_visible'],
    ['« n\'est pas »', 'Bonjour, commande #15432 : le flacon n\'est pas du tout vraiment cassé, il y a juste un dépôt.', 'defaut_non_visible'],
    ['emballage seul, loin du mot', 'Bonjour, commande #15432 : mon colis est arrivé complètement abîmé.', 'defaut_non_visible'],
    ['carton de livraison', 'Bonjour, commande #15432 : le carton de livraison est arrivé complètement écrasé.', 'defaut_non_visible'],
    ['coffret', 'Bonjour, commande #15432 : le coffret est abîmé.', 'defaut_non_visible'],
    ['étui', 'Bonjour, commande #15432 : l\'étui est écrasé.', 'defaut_non_visible'],
    ['usage', 'Bonjour, commande #15432 : le pinceau s\'est abîmé après deux utilisations, les poils tombent.', 'defaut_non_visible'],
    ['durée', 'Bonjour, commande #15432 : le tube fuit depuis une semaine.', 'defaut_non_visible'],
    ['usure', 'Bonjour, commande #15432 : le pinceau est abîmé, il est usé.', 'defaut_non_visible'],
    ['pompe bloquée', 'Bonjour, commande #15432 : la pompe est cassée, elle reste bloquée.', 'defaut_non_visible'],
    ['faute « tien pas »', 'Bonjour, commande #15432 : le bouchon est cassé et le lifting tien pas.', 'defaut_non_visible'],
    ['photo déjà envoyée', 'Bonjour, commande #15432 : le flacon est cassé, je vous ai déjà envoyé la photo hier.', 'defaut_non_visible'],
    ['contact avec la peau', 'Bonjour, commande #15432 : le flacon est arrivé cassé, j\'en ai eu sur les doigts.', 'defaut_non_visible'],
    ['symptôme hors lexique', 'Bonjour, commande #15432 : le flacon est arrivé cassé, j\'en ai eu sur les doigts et ça pique, j\'ai des plaques.', 'veto_sante'],
    ['yeux qui pleurent', 'Bonjour, commande #15432 : le flacon fuyait, du produit a coulé et mes yeux pleurent depuis.', 'veto_sante'],
    ['ça gratte', 'Bonjour, commande #15432 : le tube est cassé et ça me gratte.', 'veto_sante'],
    ['remboursement avec faute', 'Bonjour, commande #15432 : le flacon est cassé, je veux être ranboursée.', 'defaut_decision_demandee'],
    ['argent rendu', 'Bonjour, commande #15432 : le flacon est cassé, rendez-moi mon argent.', 'defaut_decision_demandee'],
  ];
  for (const [nom, texte, motif] of refuses) {
    it(`${nom} : ${motif}, jamais T16`, () => {
      const s = decider({}, { texte, passage: texte.slice(9, 40) });
      assert.equal(motifDe(s), x(motif), `${texte} : ${s.motif}`);
    });
  }
  it('symptôme : urgent', () => {
    const t = 'Bonjour, commande #15432 : le flacon est arrivé cassé, j\'en ai eu sur les doigts et ça pique, j\'ai des plaques.';
    assert.equal(decider({}, { texte: t, passage: t.slice(9, 40) }).urgente, true);
  });
  // Langue détectée autre que le français : un mot français lu dans une autre langue (« le casse » italien, « abime ») n'ouvre jamais T16.
  const etrangers: [string, string, string][] = [
    ['it', 'Buongiorno, la colla del mio ordine #15432 non attacca più, ho controllato tutte le casse.', 'la colla del mio ordine'],
    ['it', 'Buongiorno, il flacone del mio ordine #15432 è arrivato, le casse sono rotte e il prodotto cola.', 'il flacone del mio ordine'],
    ['es', 'Hola, pedido #15432 : el producto no funciona, la caja estaba abime.', 'el producto no funciona'],
    ['en', 'Hello, my order #15432: the flacon is cassé and leaking everywhere.', 'the flacon is cassé'],
  ];
  for (const [langue, texte, passage] of etrangers) {
    it(`${langue} « ${passage} » : jamais T16`, () => {
      const s = decider({}, { texte, passage, ab: { langue, signaux: ['defaut'] } });
      assert.equal(s.route, 'exception', s.motif);
      assert.notEqual(s.codeMessage, 'T16');
    });
  }
  it('témoins : dommage affirmé sur le produit, français, sans refus : T16', () => {
    for (const texte of [
      DEFAUT,
      'Bonjour, commande #15432 : le flacon de teinture est arrivé cassé.',
      'Bonjour, commande #15432 : le colis est arrivé en bon état mais le flacon est cassé.',
      'Bonjour, commande #15432 : le tube de teinture fuit dans la boîte.',
      'Bonjour, commande #15432 : le bouchon est cassé, le produit est inutilisable.',
    ]) {
      const s = decider({}, { texte, passage: texte.slice(9, 40) });
      assert.equal(motifDe(s), T16, `${texte} : ${s.motif}`);
    }
  });
});

// Revue finale (2026-11-17, sonde p5) : T18 ne part que pour une créatrice qui se présente à la première personne, sans négation, sans argent,
// achat, prix ni revente (toutes langues), sans voix d'entreprise, sans demande de cours. Avant ce correctif, chacun de ces messages recevait T18.
describe('T18, revue finale : condition positive, tout le reste à l\'équipe', () => {
  const cas: [string, string, string][] = [
    ['fr', 'Bonjour, ce n\'est pas un partenariat, je veux acheter pour mon institut.', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, j\'ai vu votre collaboration avec une influenceuse, où puis-je acheter le kit qu\'elle utilise ?', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, je ne suis pas influenceuse, je voulais savoir si le kit contient la colle.', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, je suis esthéticienne et je voudrais devenir partenaire pour avoir une remise sur vos produits.', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, je souhaite devenir partenaire et vendre vos produits dans mon salon.', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, je suis influenceuse, vous ne m\'avez toujours pas payée pour la collaboration de septembre.', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, je suis créatrice de contenu, la collaboration de septembre attend toujours son règlement.', 'intention_hors_perimetre_sans_flux'],
    // PRO-PARTENARIAT-1202 (décision 38, fil 12) : une académie possédée qui propose une collaboration est un partenariat porteur (l'équipe, signalé).
    ['fr', 'Bonjour, je propose une collaboration pour une masterclass dans mon académie.', 'partenariat_porteur'],
    ['fr', 'Bonjour, une collaboration avec vous serait top, ma cliente adore vos produits.', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, je suis créatrice de contenu et voudrais une collaboration, je peux vous commander du stock ?', 'intention_hors_perimetre_sans_flux'],
    ['en', 'Hello, I would love a partnership to buy your products in bulk for my salon.', 'intention_hors_perimetre_sans_flux'],
    ['en', 'Hello, I am a content creator and would love a partnership, what are your rates?', 'intention_hors_perimetre_sans_flux'],
    ['en', 'Hello, our company runs influencer campaigns, we would love a partnership, see our pricing.', 'demarchage_commercial'],
    ['en', 'Hello, our marketing firm offers UGC packages, let us discuss a partnership and our rates.', 'demarchage_commercial'],
    ['es', 'Hola, quiero una colaboración para comprar al por mayor para mi salón.', 'intention_hors_perimetre_sans_flux'],
    ['it', 'Buongiorno, vorrei una collaborazione per acquistare all\'ingrosso per il mio salone.', 'intention_hors_perimetre_sans_flux'],
    ['de', 'Hallo, ich möchte eine Kooperation / partnership für den Großhandel.', 'intention_hors_perimetre_sans_flux'],
    ['fr', 'Bonjour, nous sommes créatrices de contenu et proposons une collaboration.', 'demarchage_commercial'],
  ];
  for (const [langue, texte, motif] of cas) {
    it(`${langue} « ${texte} » : ${motif}, jamais T18`, () => {
      const s = decider(null, { ...P18, texte, passage: texte.slice(0, 25), ab: { ...SANS_NUMERO, langue } });
      assert.equal(motifDe(s), x(motif), s.motif);
    });
  }
  it('témoins : créatrice à la première personne, sans refus : T18 (« n\'hésitez pas » admis)', () => {
    for (const texte of [
      PARTENARIAT,
      'Bonjour, je suis influenceuse beauté et j\'aimerais devenir ambassadrice de votre marque.',
      'Bonjour, je suis créatrice de contenu et j\'aimerais collaborer avec vous. N\'hésitez pas à me contacter.',
    ]) {
      const s = decider(null, { ...P18, texte, passage: texte.slice(0, 25) });
      assert.equal(motifDe(s), T18, `${texte} : ${s.motif}`);
    }
  });
});

// Revue adverse (2026-11-17) : T16 partait dès qu'un dommage visible était lu et qu'aucun mot de REFUS_T16 ni de SANTE n'était écrit ; T18 dès
// qu'une créatrice parlait à la première personne. Conditions positives : vocabulaire fermé de T16 et de T18, et pour T18 une proposition
// construite (verbe de proposition puis son objet), sans « ? ». Sans signal (le signal defaut, propre à T16, n'y change rien).
describe('revue adverse : T16 seulement sur un dommage affirmé, sans corps, doute, usage ni autre demande', () => {
  const C90: Partial<CommandeLue> = {};
  const cas: string[] = [
    // Santé : symptôme, blessure ou soin hors du lexique SANTE.
    'Bonjour, commande #15432 : le flacon est arrivé cassé, je me suis coupée avec le verre.',
    'Bonjour, commande #15432 : le produit a coulé sur moi, c\'est tout rouge et ça chauffe.',
    'Bonjour, commande #15432 : le produit a coulé et j\'ai des cloques.',
    'Bonjour, commande #15432 : le flacon est cassé, l\'odeur m\'a donné des nausées et des vertiges.',
    'Bonjour, commande #15432 : le flacon est cassé, avec les vapeurs j\'ai du mal à respirer.',
    'Bonjour, commande #15432 : le flacon est arrivé cassé, ma cliente saigne un peu.',
    'Bonjour, commande #15432 : le flacon est arrivé cassé, ma cliente a fini aux urgences.',
    'Bonjour, commande #15432 : le flacon est arrivé cassé, je suis à l\'hôpital.',
    'Bonjour, commande #15432 : le flacon a coulé sur les cils de ma cliente, ils sont tombés.',
    // Négation ou doute hors de REFUS_T16.
    'Bonjour, commande #15432 : le flacon est nullement abîmé, la teinte est trop claire.',
    'Bonjour, commande #15432 : le flacon est loin d\'être cassé, la teinte est juste trop claire.',
    'Bonjour, commande #15432 : le flacon est point cassé, la teinte est trop claire.',
    'Bonjour, commande #15432 : le flacon est pa cassé mais la teinte est trop claire.',
    'Bonjour, commande #15432 : flacon cassé : nn, la teinte est trop claire.',
    'Bonjour, commande #15432 : que faire au cas où un flacon arriverait cassé.',
    'Bonjour, commande #15432 : quelle est la procédure lorsqu\'un flacon est cassé.',
    'Bonjour, commande #15432 : j\'ai peur que le flacon soit cassé, le colis a fait un drôle de bruit.',
    'Bonjour, commande #15432 : le flacon est peut-être cassé, je vérifie ce soir.',
    'Bonjour, commande #15432 : je crains que le tube soit abîmé, le colis a l\'air enfoncé.',
    // Usage ou chute côté cliente.
    'Bonjour, commande #15432 : le flacon est cassé, je l\'ai fait tomber par terre.',
    'Bonjour, commande #15432 : le pinceau est abîmé à force, les poils partent.',
    'Bonjour, commande #15432 : le pot fuit désormais à chaque ouverture.',
    // « Prix cassé » : aucun dommage.
    'Bonjour, commande #15432 : le produit à prix cassé est arrivé, la teinte est trop claire.',
    // Autre commande, plainte, échange.
    'Bonjour, commande #15432 : le flacon cassé était dans ma commande d\'avant, celle-ci est parfaite.',
    'Bonjour, commande #15432 : le flacon est arrivé cassé, je vais porter plainte et mettre un avis.',
    'Bonjour, commande #15432 : le flacon est arrivé cassé, je préfère une autre teinte à la place.',
  ];
  for (const texte of cas) {
    for (const ab of [{}, { signaux: ['defaut'] as Signal[] }]) {
      it(`« ${texte} »${'signaux' in ab ? ' (signal defaut)' : ''} : exception, jamais T16`, () => {
        const s = decider(C90, { texte, passage: texte.slice(9, 35), ab });
        assert.equal(s.route, 'exception', `${motifDe(s)} ${s.regle}`);
        assert.notEqual(s.codeMessage, 'T16');
      });
    }
  }
  it('témoins : le dommage affirmé seul reste T16', () => {
    for (const texte of [DEFAUT, 'Bonjour, commande #15432 : le flacon de teinture est arrivé cassé.']) {
      assert.equal(motifDe(decider(C90, { texte, passage: texte.slice(9, 35) })), T16, texte);
    }
  });
});

describe('revue adverse : T18 seulement sur une proposition affirmée', () => {
  const cas: [string, string][] = [
    ['fr', 'Bonjour, je suis ambassadrice Brow.X depuis deux ans et je souhaite mettre fin à ma collaboration avec Brow.X.'],
    ['fr', 'Bonjour, je suis créatrice de contenu, une personne se disant ambassadrice Brow.X me demande mes coordonnées bancaires, est-ce une arnaque ?'],
    ['fr', 'Bonjour, je suis influenceuse et j\'ai collaboré avec vous l\'an dernier, pouvez-vous me renvoyer le contrat signé ?'],
    ['fr', 'Bonjour, je suis influenceuse et votre ambassadrice m\'insulte en commentaire, je vais porter plainte.'],
    ['fr', 'Bonjour, je suis créatrice de contenu, vous utilisez mon image dans vos publicités Facebook depuis la fin de la collaboration, je demande le retrait.'],
    ['en', 'Hi, I\'m a content creator and I want to end my partnership with Brow.X, please remove my videos from your Instagram.'],
    ['en', 'Hi, I am an influencer, someone claiming to be a Brow.X ambassador asked for my bank details, is this a scam?'],
    ['es', 'Hola, soy influencer y quiero terminar mi colaboración con Brow.X.'],
    ['de', 'Hallo, ich bin Influencerin und möchte die Kooperation mit Brow.X beenden.'],
    // Une seule porte en jeu : aucune proposition (présentation seule), une question, un mot hors du vocabulaire de T18.
    ['fr', 'Bonjour, je suis créatrice de contenu UGC et influenceuse beauté.'],
    ['fr', 'Bonjour, je suis créatrice de contenu et je vous propose une collaboration ?'],
    ['fr', 'Bonjour, je suis créatrice de contenu et je vous propose une collaboration, mon contrat actuel se termine.'],
  ];
  for (const [langue, texte] of cas) {
    it(`${langue} « ${texte} » : intention_hors_perimetre_sans_flux, jamais T18`, () => {
      const s = decider(null, { ...P18, texte, passage: texte.slice(0, 25), ab: { ...SANS_NUMERO, langue } });
      assert.equal(motifDe(s), x('intention_hors_perimetre_sans_flux'), s.motif);
    });
  }
});

// Revue adverse, tour 3 (2026-11-17), point 4 : (1) sansSignature retirait une fin en forme de nom propre (« Coupée. », « Urgences. », « Autre
// Commande. ») avant le vocabulaire fermé ; seule une signature faite de noms CONNUS (nom d'affichage, prénom Shopify) est retirée. (2) Le nom le
// plus proche avant le dommage laissait passer un dommage d'emballage (« la boîte du flacon est abîmée ») : aucun emballage avant le dommage
// dans sa proposition. A et B sans signal, puis avec le signal defaut.
describe('revue adverse, tour 3 : T16, fin capitalisée et emballage', () => {
  const C90T3: Partial<CommandeLue> = { etat: 90, etatsColis: [90], livreeIlYaJours: 2, expedieeIlYaJours: 4 };
  const ferme = (texte: string, entree?: (e: Entree) => void): void => {
    for (const ab of [{}, { signaux: ['defaut'] as Signal[] }]) {
      const s = decider(C90T3, { texte, passage: texte.slice(9, 35), ab, entree });
      assert.equal(s.route, 'exception', `${texte} : ${motifDe(s)}`);
      assert.notEqual(s.codeMessage, 'T16', texte);
    }
  };
  const BASE = 'Bonjour, commande #15432 : le flacon est arrivé cassé.';
  for (const fin of ['Coupée.', 'Urgences.', 'Hôpital !', 'Autre Commande.', 'Blessée.', 'Saignement.', 'Enceinte.', 'Bébé.', 'Je Saigne']) {
    it(`« ${BASE} ${fin} » : exception, jamais T16`, () => ferme(`${BASE} ${fin}`));
  }
  it('« … le flacon est cassé. Tombé Par Terre. » : exception', () => ferme('Bonjour, commande #15432 : le flacon est cassé. Tombé Par Terre.'));
  for (const texte of [
    'Bonjour, commande #15432 : la boîte de la teinture est abîmée, mais le tube en bon état.',
    'Bonjour, commande #15432 : la boîte du flacon est arrivée abîmée.',
    'Bonjour, commande #15432 : le colis avec les flacons est arrivé écrasé.',
    'Bonjour, commande #15432 : la boîte du produit est arrivée endommagée.',
    'Bonjour, commande #15432 : le colis du produit est arrivé abîmé.',
    'Bonjour, commande #15432 : la boîte de la colle est arrivée écrasée.',
  ]) {
    it(`« ${texte} » : emballage avant le dommage, exception`, () => ferme(texte));
  }
  it('signature : inconnue, exception ; connue (nom d\'affichage), T16 ; un nom connu au milieu du texte n\'est pas admis', () => {
    const t = 'Le flacon de la commande #15432 est arrivé cassé. Chloé Henry';
    ferme(t);
    const connu = (e: Entree): void => { e.expediteur.nomAffichage = 'Chloé Henry'; };
    assert.equal(motifDe(decider(C90T3, { texte: t, passage: t.slice(0, 30), entree: connu })), T16);
    ferme('Bonjour, commande #15432 : le flacon Chloé est arrivé cassé.', connu);
    // Une ligne « -- » n'exempte plus son bloc.
    ferme('Le flacon de la commande #15432 est arrivé cassé.\n--\nUrgences', connu);
  });
  it('témoins : le tube fuit dans la boîte (emballage après le dommage) et « colis en bon état mais flacon cassé » : T16', () => {
    for (const t of ['Bonjour, commande #15432 : le tube de teinture fuit dans la boîte.', 'Bonjour, commande #15432 : le colis est arrivé en bon état mais le flacon est cassé.'])
      assert.equal(motifDe(decider(C90T3, { texte: t, passage: t.slice(9, 35) })), T16, t);
  });
});

// Revue adverse, tour 3 (2026-11-17), point 3 et défaut transverse : la fin capitalisée d'un message (« Fraude. », « Carte Volée ») était retirée
// comme signature avant le vocabulaire fermé de T13, T9 et T18.
describe('revue adverse, tour 3 : T18, fin capitalisée', () => {
  for (const fin of ['\nRemboursement Svp', ' Contrat Résilié']) {
    it(`partenariat suivi de « ${fin.trim()} » : jamais T18`, () => {
      const s = decider(null, { ...P18, texte: `${PARTENARIAT}${fin}` });
      assert.equal(s.route, 'exception', motifDe(s));
      assert.notEqual(s.codeMessage, 'T18');
    });
  }
  it('témoin : la même proposition sans la fin : T18', () => assert.equal(motifDe(decider(null, P18)), T18));
});

// Revue adverse, tour 4 (2026-11-17) : le vocabulaire fermé de T16 admettait tout nombre ; « commande 15432, 15433 : le flacon est arrivé cassé »
// partait en T16 sur la seule 15432. Nombres admis : le n° retenu et le code postal de la commande.
describe('revue adverse, tour 4 : T16, seuls le n° retenu et le code postal de la commande sont des nombres admis', () => {
  const C90T4: Partial<CommandeLue> = { etat: 90, etatsColis: [90], livreeIlYaJours: 2, expedieeIlYaJours: 4, codePostal: '75011' };
  const LIVREE_ANCIENNE: AutreCommande[] = [{ numero: '#15433', etat: 90, colise: false, creeeIlYaJours: 30, expedieeIlYaJours: 28, livreeIlYaJours: 26 }];
  for (const texte of [
    'Bonjour, commande 15432, 15433 : le flacon est arrivé cassé.',
    'Bonjour, commande 15432 / 15433 : les flacons sont arrivés cassés.',
    'Bonjour, commande 15432 : le flacon est arrivé cassé, 0612345678.',
    'Bonjour, commande 15432 : le flacon est arrivé cassé, code postal 69003.',
  ]) {
    for (const [nom, autres] of [['seule', []], ['15433 livrée il y a 26 jours', LIVREE_ANCIENNE]] as const) {
      it(`${nom}, « ${texte} » : exception, jamais T16 (sans signal et avec « defaut »)`, () => {
        for (const ab of [{}, { signaux: ['defaut'] as Signal[] }]) {
          const s = decider(C90T4, { texte, passage: texte.slice(9, 35), ab, entree: (e) => { e.autresCommandes = [...autres]; } });
          assert.equal(s.route, 'exception', `${texte} : ${motifDe(s)}`);
          assert.notEqual(s.codeMessage, 'T16');
        }
      });
    }
  }
  it('témoins : le n° retenu seul, et le code postal de la commande, restent T16', () => {
    for (const t of ['Bonjour, commande 15432 : le flacon est arrivé cassé.', 'Bonjour, commande 15432, code postal 75011 : le flacon est arrivé cassé.'])
      assert.equal(motifDe(decider(C90T4, { texte: t, passage: t.slice(9, 35) })), T16, t);
  });
});

describe('revue adverse, tour 4 : champCommandeNeutre, seul un contenu neutre du champ « Commande » est ignoré', () => {
  it('neutres : vide, n° de commande, mots de partenariat admis', () => {
    for (const c of ['', '  ', '15432', '#15432', 'n° 15432', 'N°15432', 'partenariat', 'Partenariat / Collaboration', 'UGC'])
      assert.equal(champCommandeNeutre(c), true, c);
  });
  it('lus : tout autre contenu (négation, demande, ponctuation seule, deux n°, mot de partenariat suivi d\'un autre mot)', () => {
    for (const c of ['aucune', 'néant', '???', '15432 15433', 'partenariat impayé', 'collab', 'achat en gros', 'jamais reçue', '🏠'])
      assert.equal(champCommandeNeutre(c), false, c);
  });
  it('routeur : « Commande : 15432 » ou « Commande : partenariat » en tête du message reste T18 ; « Commande : achat en gros » : jamais T18 (NEGO-1201 : T161 revendeur)', () => {
    for (const ligne of ['Commande : partenariat\n', 'Commande : Partenariat / Collaboration\n'])
      assert.equal(motifDe(decider(null, { ...P18, texte: `${ligne}${PARTENARIAT}` })), T18, ligne);
    // NEGO-1201 (2026-12-01) : le champ lu (non neutre) dit « achat en gros » : la demande est celle du revendeur, T161 (prix déjà professionnels), jamais T18.
    const s = decider(null, { ...P18, texte: `Commande : achat en gros\n${PARTENARIAT}` });
    assert.equal(motifDe(s), 'modele_brow_x/T161/revendeur_prix_professionnels');
  });
});

describe('arbitrage du 2026-11-17 : un pictogramme ne ferme pas T16 ; une signature après une formule de politesse non plus', () => {
  const C90A: Partial<CommandeLue> = { etat: 90, etatsColis: [90], livreeIlYaJours: 2, expedieeIlYaJours: 4 };
  for (const texte of [
    'Bonjour, commande 15432 : le flacon est arrivé cassé 😢',
    'Bonjour, commande 15432 : le flacon est arrivé cassé.\nCordialement,\nChloé Henry',
  ]) it(`« ${texte.replace(/\n/g, ' / ')} » : T16`, () => assert.equal(motifDe(decider(C90A, { texte, passage: texte.slice(9, 35) })), T16));
  for (const texte of ['Bonjour, commande 15432 : le flacon est arrivé cassé.\nCordialement,\nUrgences', 'Bonjour, commande 15432 : le flacon est arrivé cassé.\nMerci,\nJe Saigne']) {
    it(`« ${texte.replace(/\n/g, ' / ')} » : exception, jamais T16`, () => {
      const s = decider(C90A, { texte, passage: texte.slice(9, 35) });
      assert.equal(s.route, 'exception', motifDe(s));
      assert.notEqual(s.codeMessage, 'T16');
    });
  }
  it('T18 : proposition signée après « Cordialement » : T18 ; « Contrat Résilié » après la formule : exception', () => {
    assert.equal(motifDe(decider(null, { ...P18, texte: `${PARTENARIAT}\nCordialement,\nJade Inconnue` })), T18);
    const s = decider(null, { ...P18, texte: `${PARTENARIAT}\nCordialement,\nContrat Résilié` });
    assert.equal(s.route, 'exception', motifDe(s));
  });
});
