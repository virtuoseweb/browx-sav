// Veto remboursement de T1, T10, T11, T12 (revue du 2026-11-17) : une demande de remboursement sort comme avant ces modèles, jamais vers un autre.
// Chemin réel : router() sur une entrée typée. Données synthétiques seulement (n°, liens et adresses fictifs).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';

const NUMERO = '#15432';
const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
const colisOk = [{ numeroSuivi: 'SUIVI0001', url: LIEN }];

const classifieur = (intention: SortieClassifieur['intention'], passage: string, p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null, ...p,
});

function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: colisOk, preuveTransporteur: null, creeeIlYaJours: 3, expedieeIlYaJours: 1,
    livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: true, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}

interface Options {
  texte?: string;
  passage?: string;
  intention?: SortieClassifieur['intention'];
  a?: Partial<SortieClassifieur>;
  b?: Partial<SortieClassifieur>;
  langue?: string;
  corroboration?: boolean;
  entree?: (e: Entree) => void;
}

function decider(c: Partial<CommandeLue> | null, o: Options = {}): Sortie {
  const texte = o.texte ?? 'Bonjour, où en est ma commande #15432 ? Merci de me dire où elle se trouve.';
  const passage = o.passage ?? 'où en est ma commande';
  const intention = o.intention ?? 'suivi_colis';
  const lang = o.langue ?? 'fr';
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
    A: classifieur(intention, passage, { langue: lang, ...o.a }),
    B: classifieur(intention, passage, { langue: lang, ...o.b }),
    commandes: c === null ? {} : { [NUMERO]: commande(c) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
    corroboration: o.corroboration ?? false,
  };
  o.entree?.(e);
  return router(e);
}

const T10 = {
  etat: 25, etatsColis: [] as number[], colise: false, fulfillment: 'UNFULFILLED' as const, expedieeIlYaJours: null, immobileJO: null, colisSuivi: [],
  commandeIncomplete: false, creeeIlYaJO: 1,
};
const C70 = { etat: 70, etatsColis: [70], expedieeIlYaJours: 3, immobileJO: 1 };
const T1 = { ...T10, etat: 30, etatsColis: [30], colise: true, ageColisageMinJO: 0, ageColisageMaxJO: 1 };
const code = (s: Sortie): string => `${s.route}/${s.codeMessage ?? '-'}/${s.motif}`;
const REMB = [
  'Bonjour, pouvez-vous me rembourser ma commande #15432 ?',
  'Bonjour, je souhaite être remboursée de ma commande #15432, merci.',
  'Bonjour, remboursez-moi ma commande #15432 svp.',
];
const SANS = 'Bonjour, où en est ma commande #15432 ? Merci de me dire où elle se trouve.';
const decide = (c: Partial<CommandeLue>, t: string, o: Options = {}): Sortie => decider(c, { texte: t, passage: t.slice(0, 30), ...o });

describe('veto remboursement : T1, T10, T11, T12 ne partent jamais sur une demande de remboursement', () => {
  const cas: Array<[string, Partial<CommandeLue>, string, string]> = [
    ['T10', T10, 'modele_brow_x/T10/commande_en_preparation', 'exception/-/etat_sans_ligne'],
    ['T1', T1, 'flux_1_A2/T1/colisee_en_attente', 'exception/-/etat_sans_ligne'],
    ['T11', {}, 'modele_brow_x/T11/colis_en_acheminement', 'exception/-/mouvement_recent_cas_b'],
    ['T12', C70, 'modele_brow_x/T12/colis_au_point_relais', 'exception/-/etat_sans_ligne'],
  ];
  for (const [nom, c, attendu, exc] of cas) {
    it(`${nom} : témoin sans remboursement inchangé, remboursement : exception d'avant le modèle`, () => {
      assert.equal(code(decide(c, SANS)), attendu);
      for (const t of REMB) {
        const s = decide(c, t);
        assert.equal(code(s), exc, t);
        assert.equal(s.modele, null);
        assert.equal(s.routeAujourdhui, 'exception');
      }
    });
  }
  it('T10 à l\'état 30 non colisé : trente_non_colise_sans_ligne ; T12 par point_relais : intention_point_relais_sans_flux', () => {
    assert.equal(code(decide({ ...T10, etat: 30 }, REMB[0]!)), 'exception/-/trente_non_colise_sans_ligne');
    assert.equal(code(decide(C70, REMB[0]!, { intention: 'point_relais' })), 'exception/-/intention_point_relais_sans_flux');
  });
  it('T19 : un message de délai avec remboursement ne sort ni T19 ni T11', () => {
    const s = decide({}, 'Bonjour, quand arrive ma commande #15432 ? Sinon remboursez-moi.');
    assert.equal(code(s), 'exception/-/mouvement_recent_cas_b');
  });
});
