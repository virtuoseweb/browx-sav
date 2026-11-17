// Branchement de T16 (produit défectueux : demande de photos) et de T18 (partenariat : réponse d'attente), décisions de Simon du 2026-11-16
// (docs/propositions-brow-x.md section G, docs/routage.md §3.1). Chemin réel : router() sur une entrée typée. Données synthétiques seulement
// (n°, prénoms, codes postaux fictifs). Chaque refus part du cas juste et ne change qu'un facteur : le motif exact est vérifié.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MESSAGES_ATTENTE, MESSAGES_BLOQUES, MODELES, NATURE_APRES_T9, router } from './route.ts';
import type { AutreCommande, CommandeLue, Entree, Signal, Sortie, SortieClassifieur } from './route.ts';
import { SORTIES, cleDeSortie } from './route/graphe.ts';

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
  it('ouverts (hors MESSAGES_BLOQUES) ; T16 est une demande (jamais après T9), T18 une réponse d\'attente', () => {
    assert.ok(!MESSAGES_BLOQUES.includes('T16') && !MESSAGES_BLOQUES.includes('T18'));
    assert.deepEqual(MESSAGES_ATTENTE, ['T15', 'T18']);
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
  it('menace : menace', () => {
    assert.equal(motifDe(decider({}, { texte: `${DEFAUT} Sans réponse, je contacte mon avocat.` })), x('menace'));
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
      'Bonjour, commande #15432 : le colis est écrasé et le flacon est cassé.',
    ];
    for (const texte of textes) {
      const s = decider({}, { texte, passage: texte.slice(9, 40) });
      assert.equal(motifDe(s), T16, `${texte} : ${s.motif}`);
    }
  });
  it('défaut écrit dans une autre langue (lexiques étrangers non découpés) : defaut_non_visible', () => {
    const texte = 'Hello, my order #15432: the dye tube arrived broken.';
    assert.equal(motifDe(decider({}, { texte, passage: 'the dye tube arrived broken', ab: { langue: 'en' } })), x('defaut_non_visible'));
  });
  it('sans n° : numero_absent', () => {
    const s = decider({}, { texte: 'Bonjour, le tube de teinture reçu fuit, il est ouvert à l\'arrière.', ab: SANS_NUMERO });
    assert.equal(motifDe(s), x('numero_absent'));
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
      ['e-mail sans catégorie', { ...P18, entree: undefined }, 'intention_hors_perimetre_sans_flux'],
      ['catégorie « Autre demande »', { ...P18, entree: formulaire('Autre demande') }, 'intention_hors_perimetre_sans_flux'],
      ['catégorie traduite', { ...P18, entree: formulaire('Partnership / Collaboration') }, 'intention_hors_perimetre_sans_flux'],
      ['offre de distributeur', { ...P18, texte: 'Bonjour, nous sommes distributeur et souhaitons référencer vos produits, je vous propose une collaboration.' }, 'demarchage_commercial'],
      ['devis d\'agence', { ...P18, texte: `${PARTENARIAT} Notre agence vous enverra un devis.` }, 'demarchage_commercial'],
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
  });
  // Revue du lot 6 : la catégorie n'est qu'une déclaration. Sans mot de partenariat dans le message, ou avec une demande qui n'en est pas une
  // (formation, tarifs, achat en gros, candidature), la demande garde l'exception d'avant le lot ; une agence reste du démarchage.
  it('revue du lot 6 : catégorie Partenariat sans partenariat écrit, ou autre demande : exception d\'avant le lot', () => {
    const cas: [string, string][] = [
      ['Bonjour, je souhaiterais m\'inscrire à votre formation sur le rehaussement de cils.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, pour une collaboration, je souhaiterais m\'inscrire à votre formation.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, je suis prothésiste et voudrais connaître vos tarifs professionnels pour un achat en gros.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, je vous propose une collaboration : quels sont vos tarifs pour un achat en gros ?', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, je vous adresse ma candidature spontanée pour un poste de conseillère, mon CV suit.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, je souhaite collaborer avec vous : voici ma candidature pour un poste chez vous.', 'intention_hors_perimetre_sans_flux'],
      ['Commande : partenariat\nBonjour, je voudrais savoir si vous livrez en Belgique.', 'intention_hors_perimetre_sans_flux'],
      ['Bonjour, nous sommes une agence de marketing d\'influence et proposons une collaboration avec nos créatrices.', 'demarchage_commercial'],
    ];
    for (const [texte, motif] of cas) {
      const s = decider(null, { ...P18, texte, passage: texte.slice(0, 30) });
      assert.equal(motifDe(s), x(motif), `${texte} : ${s.motif}`);
    }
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
