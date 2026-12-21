// Lot 3, tranche 2 : mode reprise du routeur (G2, G3), interrupteur du moteur ouvert. Une sortie `intention_*_sans_flux` d'un premier message joue
// toutes les gardes qui suivent ; une garde qui refuse rend SON exception, sans faits de reprise ; sinon la même exception sort avec
// diagnostic.reprise. Jamais un modèle, une T9 ni une clôture en reprise. Données synthétiques (aucun texte de cliente).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entreeReprise, NUMERO } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { router } from './route.ts';
import type { AutreCommande, Entree, Sortie } from './route.ts';

const sortie = (texte: string, o: OptionsReprise = {}): Sortie => router(entreeReprise(texte, o));
const AUTRE = (c: Partial<AutreCommande> = {}): AutreCommande => ({
  numero: '#15000', etat: 40, colise: false, creeeIlYaJours: 5, expedieeIlYaJours: 2, livreeIlYaJours: null, creeeLe: '2026-11-05T09:00:00+01:00', ...c,
});

const NEUTRE = 'Bonjour, je voudrais savoir si vous avez un catalogue papier de vos produits à envoyer.';
const FACTURE = 'Bonjour, pourriez-vous me dire comment obtenir une facture pour mes achats chez vous ?';
const AVEC_NUMERO = 'Bonjour, je voudrais savoir si la commande 15432 contient bien un catalogue papier.';

describe('reprise : posée seulement interrupteur ouvert, au premier message', () => {
  it('autre_sav et facture : même exception, faits de reprise en codes, aucun code de message', () => {
    for (const [texte, intention] of [[NEUTRE, 'autre_sav'], [FACTURE, 'facture']] as const) {
      const s = sortie(texte, { intention });
      assert.equal(s.motif, `intention_${intention}_sans_flux`);
      assert.equal(s.route, 'exception');
      assert.equal(s.routeAujourdhui, 'exception');
      assert.equal(s.codeMessage, null);
      assert.equal(s.regle, '§3.1');
      assert.equal(s.diagnostic.etape, 'table');
      assert.equal(s.diagnostic.reprise?.intention, intention);
      assert.equal(s.diagnostic.reprise?.exceptionOrigine, s.motif);
      assert.equal(s.diagnostic.reprise?.numerosStricts, 0);
      assert.equal(s.diagnostic.reprise?.identiteConfirmee, null);
      // Interrupteur coupé ou absent : la même sortie, sans faits de reprise.
      for (const moteur of [false, undefined]) {
        const c = sortie(texte, { intention, moteur });
        assert.equal(c.motif, s.motif);
        assert.ok(!('reprise' in c.diagnostic));
      }
    }
  });
  it('pas un premier message : sortie d\'aujourd\'hui, sans reprise (fil déjà répondu, « Re: »)', () => {
    const cas: ((e: Entree) => void)[] = [
      (e) => { e.fil.messagesSortants = 1; },
      (e) => { e.objet = 'Re: Question'; },
    ];
    for (const modif of cas) {
      const s = sortie(NEUTRE, { entree: modif });
      assert.equal(s.motif, 'intention_autre_sav_sans_flux');
      assert.ok(!('reprise' in s.diagnostic));
    }
  });
  it('avec un n° lu, identité confirmée : faits de la commande, toujours l\'exception d\'origine', () => {
    const s = sortie(AVEC_NUMERO, { a: { numero: '15432' }, b: { numero: '15432' }, commande: {} });
    assert.equal(s.motif, 'intention_autre_sav_sans_flux');
    assert.equal(s.diagnostic.reprise?.numeroRetenu, NUMERO);
    assert.equal(s.diagnostic.reprise?.identiteConfirmee, true);
    assert.equal(s.diagnostic.reprise?.commandeAvantMessage, true);
  });
});

describe('G2 : en reprise, chaque garde rend son exception, sans faits de reprise', () => {
  const cas: [string, string, OptionsReprise, string][] = [
    ['santé', 'Bonjour, je fais une allergie et je voudrais savoir si vous avez un catalogue papier.', {}, 'veto_sante'],
    ['famille étrangère', 'Bonjour, je souhaite annuler et je voudrais savoir si vous avez un catalogue papier.', {}, 'veto_annulMod'],
    ['signal autre commande (A et B)', NEUTRE, { a: { signaux: ['autre_commande'] }, b: { signaux: ['autre_commande'] } }, 'signal_autre_commande'],
    ['sous-type', NEUTRE, { a: { sousType: 'colis_vide' }, b: { sousType: 'colis_vide' } }, 'sous_type_colis_vide'],
    ['R5 référence temporelle', 'Bonjour, ma commande 15432 passée hier contient-elle bien un catalogue papier ?', { a: { numero: '15432' }, b: { numero: '15432' }, commande: { creeeIlYaJours: 30 } }, 'reference_temporelle_incompatible'],
    ['identité usurpée', AVEC_NUMERO, { a: { numero: '15432' }, b: { numero: '15432' }, commande: { emailIdentique: false } }, 'identite_non_confirmee'],
    ['commande introuvable', AVEC_NUMERO, { a: { numero: '15432' }, b: { numero: '15432' } }, 'numero_introuvable'],
  ];
  for (const intention of ['autre_sav', 'facture'] as const) {
    for (const [nom, texte, o, motif] of cas) {
      it(`${intention}, ${nom} : ${motif}`, () => {
        const s = sortie(texte, { ...o, intention });
        assert.equal(s.motif, motif, `${nom} etape=${s.diagnostic.etape}`);
        assert.equal(s.codeMessage, null);
        assert.ok(!('reprise' in s.diagnostic), nom);
        // Interrupteur coupé : l'exception d'aujourd'hui (la garde n'était pas atteinte).
        assert.equal(sortie(texte, { ...o, intention, moteur: false }).motif, `intention_${intention}_sans_flux`);
      });
    }
  }
  it('R6 (annulation, la seule intention sans flux que R6 lit) : commande_concurrente_plausible ; autre_sav : le fait passe dans la reprise', () => {
    const o: OptionsReprise = { a: { numero: '15432' }, b: { numero: '15432' }, commande: {}, entree: (e) => { e.autresCommandes = [AUTRE()]; } };
    const texte = 'Bonjour, je souhaite annuler la commande 15432, merci de me répondre.';
    const s = sortie(texte, { ...o, intention: 'annulation', commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', creeeIlYaJours: 0 } });
    assert.equal(s.motif, 'commande_concurrente_plausible');
    assert.ok(!('reprise' in s.diagnostic));
    assert.equal(sortie(texte, { ...o, intention: 'annulation', commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', creeeIlYaJours: 0 }, moteur: false }).motif, 'intention_annulation_sans_flux');
    assert.equal(sortie(AVEC_NUMERO, o).diagnostic.reprise?.commandeAvantMessage, true);
  });
  it('urgence R9 : une annulation à l\'état 1 garde son urgence en reprise', () => {
    const texte = 'Bonjour, je souhaite annuler la commande 15432 passée ce matin.';
    const o: OptionsReprise = { intention: 'annulation', a: { numero: '15432' }, b: { numero: '15432' }, commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', creeeIlYaJours: 0 } };
    const coupe = sortie(texte, { ...o, moteur: false });
    const ouvert = sortie(texte, o);
    assert.equal(coupe.motif, 'intention_annulation_sans_flux');
    assert.equal(coupe.urgente, true);
    assert.equal(ouvert.motif, coupe.motif);
    assert.equal(ouvert.urgente, true);
    assert.equal(ouvert.diagnostic.reprise?.intention, 'annulation');
  });
  it('remboursement : aucune garde du routeur, le fait est porté par la reprise (la liste du moteur le refuse)', () => {
    const s = sortie('Bonjour, je voudrais être remboursée et savoir si vous avez un catalogue papier.', {});
    assert.equal(s.motif, 'intention_autre_sav_sans_flux');
    assert.equal(s.diagnostic.reprise?.remboursement, true);
  });
});

describe('G3 : aucune sortie de reprise ne porte un code de message', () => {
  it('sept intentions sans flux, avec et sans commande, à plusieurs états : codeMessage nul, route exception', () => {
    const intentions = ['facture', 'autre_sav', 'hors_perimetre', 'point_relais', 'suivi_retour', 'annulation', 'modification'] as const;
    let reprises = 0;
    for (const intention of intentions) {
      for (const commande of [null, { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED' as const, creeeIlYaJours: 0 }, { etat: 40 }, { etat: 70, etatsColis: [70] }, { etat: 90, etatsColis: [90], livreeIlYaJours: 2 }]) {
        const avecN = commande !== null;
        const s = sortie(avecN ? AVEC_NUMERO : NEUTRE, { intention, commande, ...(avecN ? { a: { numero: '15432' }, b: { numero: '15432' } } : {}) });
        // SUIVI-SANS-LIEN-1202 : un point relais à 70 sans lien de suivi conforme reçoit T185 (variante de T12, ombre seule) ; ce n'est pas une sortie de reprise.
        if (intention === 'point_relais' && avecN && (commande as { etat?: number }).etat === 70) {
          assert.deepEqual([s.codeMessage, s.routeAujourdhui], ['T185', 'exception']);
          continue;
        }
        assert.equal(s.codeMessage, null, `${intention} ${JSON.stringify(commande)} : ${s.motif}`);
        assert.equal(s.route, 'exception', `${intention} ${s.motif}`);
        if (s.diagnostic.reprise !== undefined) reprises += 1;
      }
    }
    assert.ok(reprises >= 10, `reprises ${reprises}`);
  });
});

// Revue adverse de la tranche 2 (E1) : sous la garde de lecture de la base (texte masqué, texte sous un en-tête de la boutique, écriture non latine),
// aucune route automatique (docs/routage.md R2, 2026-11-15) : la reprise ne s'ouvre pas, la sortie est celle du moteur coupé.
describe('garde de lecture de la base : jamais de reprise', () => {
  const BOUTIQUE = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
  for (const [nom, lecture] of [
    ['texte_masque', { sousEnteteBoutique: 0, masquesDansOriginal: 1 }],
    ['moins_de_3_mots', { sousEnteteBoutique: 1, masquesDansOriginal: 0 }],
    // NON-LATINE-CITATION-1221 : les lettres retirées par la lecture (citation) ne comptent plus ; l'objet lu en cyrillique garde la garde.
    ['ecriture_non_latine', { sousEnteteBoutique: 0, masquesDansOriginal: 0, nonLatineRetiree: 0 }],
  ] as const) {
    it(`${nom} : aucun fait de reprise, sortie identique au moteur coupé`, () => {
      const avec = (moteur: boolean | undefined) => sortie(BOUTIQUE, { moteur, entree: (e: Entree) => {
        e.lecture = { ...lecture } as Entree['lecture'];
        if (nom === 'ecriture_non_latine') e.objet = 'Вопрос заказ';
      } });
      const ouvert = avec(true);
      assert.ok(!('reprise' in ouvert.diagnostic), 'reprise posée sous la garde de lecture');
      assert.deepStrictEqual(ouvert, avec(undefined));
      assert.deepStrictEqual(ouvert, avec(false));
    });
  }
  it('NON-LATINE-CITATION-1221 : lettres non latines retirées avec la citation seulement : plus de garde', () => {
    const s = sortie(BOUTIQUE, { moteur: true, entree: (e: Entree) => { e.lecture = { sousEnteteBoutique: 0, masquesDansOriginal: 0, nonLatineRetiree: 12 } as Entree['lecture']; } });
    assert.notEqual(s.motif, 'ecriture_non_latine');
  });
  it('témoin : sans garde de lecture, la reprise s\'ouvre', () => {
    assert.notEqual(sortie(BOUTIQUE).diagnostic.reprise, undefined);
  });
});

// Tranche 3b (sources de variables) : le prénom n'entre dans les faits de reprise qu'en voie 1 de R13 (même e-mail, expéditeur authentifié, sans Reply-To
// différent), et seulement s'il figure dans le message ou le nom affiché (prenomPour) ; voie 2 (code postal) ou sans commande : jamais de prénom.
describe('tranche 3b : prénom des faits de reprise, voie 1 seulement', () => {
  const AVEC_PRENOM = 'Bonjour, ici Camille : je voudrais savoir si la commande 15432 contient bien un catalogue papier.';
  it('voie 1 : le prénom de la commande, cité dans le message, entre dans les faits', () => {
    const s = sortie(AVEC_PRENOM, { a: { numero: '15432' }, b: { numero: '15432' }, commande: { prenom: 'Camille' } });
    assert.equal(s.diagnostic.reprise?.identiteConfirmee, true);
    assert.equal(s.diagnostic.reprise?.prenom, 'Camille');
  });
  it('voie 2 (code postal, autre e-mail) : identité confirmée, mais aucun prénom', () => {
    const s = sortie(`${AVEC_PRENOM} Code postal 75011.`, { a: { numero: '15432' }, b: { numero: '15432' }, commande: { prenom: 'Camille', emailIdentique: false, codePostal: '75011' } });
    assert.equal(s.diagnostic.reprise?.identiteConfirmee, true);
    assert.equal(s.diagnostic.reprise?.prenom, null);
  });
  it('voie 1 mais prénom absent du message et du nom affiché : aucun prénom ; sans commande : aucun prénom', () => {
    assert.equal(sortie(AVEC_NUMERO, { a: { numero: '15432' }, b: { numero: '15432' }, commande: { prenom: 'Camille' } }).diagnostic.reprise?.prenom, null);
    assert.equal(sortie(NEUTRE).diagnostic.reprise?.prenom, null);
  });
});
