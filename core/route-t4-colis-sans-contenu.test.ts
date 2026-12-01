// T4 (erreur de produit) : le signal `colis_recu_sans_contenu` ne bloque plus quand A et B lisent ensemble `produit_manquant` ou `quantite`
// (2026-12-01, par délégation, à valider par Simon) : « il manque un article dans le colis reçu » est la demande du flux. Chemin réel : router()
// sur une entrée typée, données synthétiques. Chaque refus part du cas juste et ne change qu'un facteur : le motif exact est vérifié.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { CommandeLue, Entree, Signal, Sortie, SortieClassifieur } from './route.ts';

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
  a?: Partial<SortieClassifieur>;
  b?: Partial<SortieClassifieur>;
  ab?: Partial<SortieClassifieur>; // posé chez A et chez B
  entree?: (e: Entree) => void;
}

// Texte neutre : le lexique du signal (« en ouvrant », « dans le colis ») ne le lève pas ; les cas du signal le posent par A et B.
const MANQUE = 'Bonjour, commande #15432 : il manque un flacon de gel.';
const PASSAGE = 'il manque un flacon de gel';

function decider(c: Partial<CommandeLue> | null, o: Options = {}): Sortie {
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet: '', messages: [{ texte: o.texte ?? MANQUE, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '', piecesJointes: 0,
    imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: classifieur('erreur_preparation', PASSAGE, { sousType: 'produit_manquant', ...o.ab, ...o.a }),
    B: classifieur('erreur_preparation', PASSAGE, { sousType: 'produit_manquant', ...o.ab, ...o.b }),
    commandes: c === null ? {} : { [NUMERO]: commande(c) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
    corroboration: false,
  };
  o.entree?.(e);
  return router(e);
}

const motifDe = (s: Sortie): string => `${s.route}/${s.codeMessage ?? '-'}/${s.motif}`;
const SANS_CONTENU: Signal[] = ['colis_recu_sans_contenu'];
const LEVEE = 'signal_colis_sans_contenu_est_la_demande';
const ECART = { ecartParcelOrderLines: true };
const concordance = (s: Sortie): string[] => s.diagnostic.concordance ?? [];

describe('T4 : le signal « colis reçu sans contenu » est la demande', () => {
  it('référence : sans signal, produit_manquant, commande à 90, écart ParcelLines : T4, aucune trace', () => {
    const s = decider(ECART);
    assert.equal(motifDe(s), 'flux_3/T4/erreur_preparation_justificatifs');
    assert.deepEqual(concordance(s), []);
  });
  for (const st of ['produit_manquant', 'quantite']) {
    it(`A = B ${st} avec le signal : même sortie que sans signal, trace ${LEVEE}`, () => {
      const sans = decider(ECART, { ab: { sousType: st } });
      const avec = decider(ECART, { ab: { sousType: st, signaux: SANS_CONTENU } });
      assert.equal(motifDe(avec), motifDe(sans));
      assert.equal(avec.route, 'flux_3');
      assert.deepEqual(concordance(avec), [LEVEE]);
    });
  }
  it('le signal posé par un seul classifieur est levé aussi (union des signaux)', () => {
    const s = decider(ECART, { a: { signaux: SANS_CONTENU } });
    assert.equal(s.route, 'flux_3', motifDe(s));
    assert.deepEqual(concordance(s), [LEVEE]);
  });
  it('le lexique seul (« en ouvrant le colis ... dans le carton », A et B sans signal) lève aussi le signal : la demande de la cliente', () => {
    const s = decider(ECART, { texte: 'Bonjour, commande #15432 : en ouvrant le colis, il manque un flacon de gel dans le carton.' });
    assert.equal(motifDe(s), 'flux_3/T4/erreur_preparation_justificatifs');
    assert.deepEqual(concordance(s), [LEVEE]);
  });
  it('casse et tirets du sous-type normalisés comme ceux de sousTypeLu', () => {
    const s = decider(ECART, { ab: { sousType: 'Produit-Manquant', signaux: SANS_CONTENU } });
    assert.equal(s.route, 'flux_3', motifDe(s));
  });
});

describe('T4 : le signal bloque toujours hors de ce cas', () => {
  const bloque = (s: Sortie, motif: string): void => assert.equal(motifDe(s), `exception/-/${motif}`);
  it('colis_vide et article_en_trop : exception, avec le signal (motif du signal, comme avant) comme sans lui (sous_type_*)', () => {
    for (const st of ['colis_vide', 'article_en_trop']) {
      bloque(decider(ECART, { ab: { sousType: st, signaux: SANS_CONTENU } }), 'signal_colis_recu_sans_contenu');
      bloque(decider(ECART, { ab: { sousType: st } }), `sous_type_${st}`);
    }
  });
  it('sous-type absent, autre ou inconnu : signal bloquant, aucune trace', () => {
    for (const st of [null, 'mauvais_produit', 'quelque_chose']) {
      const s = decider(ECART, { ab: { sousType: st, signaux: SANS_CONTENU } });
      bloque(s, 'signal_colis_recu_sans_contenu');
      assert.deepEqual(concordance(s), [], String(st));
    }
  });
  it('B sans sous-type d\'article manquant (absent, mauvais_produit, colis_vide) : jamais levé', () => {
    for (const b of ['mauvais_produit', 'colis_vide', null]) {
      const s = decider(ECART, { ab: { signaux: SANS_CONTENU }, b: { sousType: b } });
      assert.ok(!concordance(s).includes(LEVEE), `${b} : ${motifDe(s)}`);
      assert.notEqual(motifDe(s), 'flux_3/T4/erreur_preparation_justificatifs', String(b));
    }
  });
  it('synonymes des vrais modèles (mesure r185) : article_manquant chez les deux, ou produit_manquant chez A et article_manquant chez B, levé', () => {
    for (const [a, b] of [['article_manquant', 'article_manquant'], ['produit_manquant', 'article_manquant'], ['produit_manquant', 'quantite']]) {
      const s = decider(ECART, { ab: { sousType: a, signaux: SANS_CONTENU }, b: { sousType: b } });
      assert.equal(motifDe(s), 'flux_3/T4/erreur_preparation_justificatifs', `${a}/${b}`);
      assert.ok(concordance(s).includes(LEVEE), `${a}/${b}`);
    }
  });
  it('un second signal bloque encore, sous son propre motif (jamais celui du sans-contenu)', () => {
    for (const autre of ['autre_commande', 'evenement_transporteur', 'defaut', 'retour_deja_poste'] as Signal[]) {
      const s = decider(ECART, { ab: { signaux: [...SANS_CONTENU, autre] } });
      bloque(s, `signal_${autre}`);
    }
    const sante = decider(ECART, { ab: { signaux: [...SANS_CONTENU, 'sante'] } });
    assert.equal(sante.route, 'exception');
    assert.ok(!sante.motif.includes('sans_contenu'), motifDe(sante));
  });
  it('flux voisins inchangés : T3, T6 et T7 gardent le signal bloquant', () => {
    const lit = (intention: SortieClassifieur['intention'], texte: string, numero: string | null, c: Partial<CommandeLue> | null): Sortie => decider(c, {
      texte, ab: { sousType: null, signaux: SANS_CONTENU, numero, passages: [texte.split(': ').pop()!.split('.')[0]!] },
      entree: (e) => { e.A = { ...e.A!, intention }; e.B = { ...e.B!, intention }; },
    });
    const cas: [string, Sortie][] = [
      ['T3', lit('retractation', 'Bonjour, commande #15432 : je me rétracte, le gel ne me convient pas.', '15432', {})],
      ['T6', lit('livre_non_recu', 'Bonjour, mon colis est indiqué livré mais je ne l\'ai jamais reçu.', null, null)],
      ['T7', lit('livre_non_recu', 'Bonjour, commande #15432 indiquée livrée mais je ne l\'ai jamais reçue.', '15432', {})],
    ];
    for (const [flux, s] of cas) {
      assert.ok(!concordance(s).includes(LEVEE), `${flux} : ${motifDe(s)}`);
      assert.equal(motifDe(s), 'exception/-/signal_colis_recu_sans_contenu', flux);
    }
  });
});
