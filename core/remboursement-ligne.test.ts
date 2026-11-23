// PD-REMBOURSEMENT-AUTO (H13, 2026-11-23) : règle de ligne exécutable (produit endommagé). Montant = prix payé de LA ligne, calculé par le code sur une
// lecture Shopify cohérente, seulement quand la ligne se déduit des faits ; relecture juste avant l'appel propre à la règle ; l'annulation inchangée.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CODES_CONFIRMATION, CONFIRMATION_DE_REGLE, FLUX_DE_REGLE, REGLES_EXECUTABLES, REGLES_REMBOURSEMENT, montantPropose, montantsPourFiche, prixLigneUnique, remboursementPermis,
} from './remboursement.ts';
import type { EntreeRemboursement, LectureMontants } from './remboursement.ts';
import { FLUX } from './flux.ts';

// Une seule ligne de produit, quantité 1, taxes comprises : 25,00 € de produit (remise de commande de 2,00 € comprise), 5,00 € de port.
const UNE: LectureMontants = {
  devise: 'EUR', devisePaiement: 'EUR', devisesLues: ['EUR'], taxesIncluses: true, statutFinancier: 'PAID', totalPaye: 3000, sousTotal: 2500, remises: 200, taxes: 417,
  dejaRembourse: 0, port: 500, remboursements: [], lignes: [{ total: 2700, quantite: 1 }],
};

describe('prix payé de la ligne (produit endommagé)', () => {
  it('une seule ligne de quantité 1, taxes comprises : le sous-total (remises de commande comprises), jamais le total ni le port', () => {
    assert.equal(prixLigneUnique(UNE), 2500);
    assert.deepEqual(montantsPourFiche(UNE, 0), { totalPaye: 3000, produits: 2500, portInitial: 500, dejaRembourse: 0, prixLigne: 2500 });
    assert.deepEqual(montantPropose('produit_endommage', montantsPourFiche(UNE, 0)), { centimes: 2500, manques: [] });
  });
  it('ligne non déductible des faits : aucun montant, manque prix_ligne (la fiche attend une personne)', () => {
    const cas: [string, Partial<LectureMontants>][] = [
      ['deux lignes', { lignes: [{ total: 1500, quantite: 1 }, { total: 1200, quantite: 1 }] }],
      ['quantité 2 (quelle unité ?)', { lignes: [{ total: 2700, quantite: 2 }] }],
      ['quantité illisible', { lignes: [{ total: 2700, quantite: null }] }],
      ['quantité absente', { lignes: [{ total: 2700 }] }],
      ['lignes tronquées', { lignes: null }],
      ['taxes hors prix (lecture cohérente)', { taxesIncluses: false, sousTotal: 2083, taxes: 417, lignes: [{ total: 2283, quantite: 1 }] }],
    ];
    for (const [nom, p] of cas) {
      const l = { ...UNE, ...p };
      if (nom.startsWith('taxes')) assert.equal(montantsPourFiche(l, 0).incoherence, undefined, 'lecture cohérente : seule la règle des taxes retient');
      assert.equal(prixLigneUnique(l), null, nom);
      const r = montantPropose('produit_endommage', montantsPourFiche(l, 0));
      assert.equal(r.centimes, null, nom);
      assert.ok(r.manques.includes('prix_ligne') || r.manques.includes('montants_incoherents'), `${nom} : ${r.manques.join(',')}`);
    }
  });
  it('lecture incohérente, non payée, autre devise, déjà remboursée en partie : aucun montant ferme', () => {
    assert.equal(prixLigneUnique({ ...UNE, totalPaye: 3001 }), null);
    assert.equal(montantPropose('produit_endommage', montantsPourFiche({ ...UNE, statutFinancier: 'AUTHORIZED' }, 0)).centimes, null);
    assert.equal(montantPropose('produit_endommage', montantsPourFiche({ ...UNE, devisePaiement: 'CHF' }, 0)).centimes, null);
    const partiel = montantsPourFiche({ ...UNE, statutFinancier: 'PARTIALLY_REFUNDED', dejaRembourse: 1000, remboursements: [{ montant: 1000 }] }, 0);
    assert.deepEqual(montantPropose('produit_endommage', partiel), { centimes: null, manques: ['deja_rembourse_partiel'] });
  });
  it('règles restées à confirmer : aucune autre règle exécutable ; confirmation et flux de chaque règle exécutable', () => {
    assert.deepEqual([...REGLES_EXECUTABLES], ['annulation_avant_expedition', 'produit_endommage']);
    for (const r of REGLES_EXECUTABLES) assert.ok(CODES_CONFIRMATION.includes(CONFIRMATION_DE_REGLE[r]!), r);
    assert.deepEqual(CONFIRMATION_DE_REGLE, { annulation_avant_expedition: 'T53', produit_endommage: 'T63' });
    for (const r of REGLES_REMBOURSEMENT.filter((x) => !REGLES_EXECUTABLES.includes(x))) assert.equal(CONFIRMATION_DE_REGLE[r], undefined, r);
    for (const f of Object.values(FLUX_DE_REGLE)) assert.ok(FLUX.includes(f!), `${f} est un flux de core/flux.ts`);
  });
});

describe('relecture juste avant l\'appel, règle de ligne', () => {
  const OK: EntreeRemboursement = {
    position: 'auto', perimetre: 'fiches_a_montant', preuve: true, versionApi: '2026-01', clicDonne: false,
    fiche: { regle: 'produit_endommage', etat: 'a_valider', montantProposeCentimes: 2500, manques: [], dejaRembourseCentimes: 0, gesteId: null, gesteFait: false },
    relu: { annulee: false, statutFinancier: 'PAID', remboursable: true, devisePaiement: 'EUR', dejaRembourseCentimes: 0, suggereCentimes: 3000, montantRecalculeCentimes: 2500,
      transactions: [{ gateway: 'shopify_payments', parentId: 'gid://shopify/OrderTransaction/1', maxCentimes: 3000 }] },
    plafonds: { parRemboursementCentimes: 5000, parJourCentimes: 10000 }, sommeDuJourCentimes: 0,
  };
  const code = (p: { [K in keyof EntreeRemboursement]?: EntreeRemboursement[K] extends object ? Partial<EntreeRemboursement[K]> : EntreeRemboursement[K] }) => {
    const r = remboursementPermis({ ...OK, ...p, fiche: { ...OK.fiche, ...p.fiche }, relu: { ...OK.relu, ...p.relu }, plafonds: { ...OK.plafonds, ...p.plafonds } } as EntreeRemboursement);
    return r.permis ? 'permis' : r.code;
  };
  it('nominal : permis pour le prix de la ligne seul, sur la transaction unique', () => {
    assert.deepEqual(remboursementPermis(OK), { permis: true, centimes: 2500, gateway: 'shopify_payments', parentId: 'gid://shopify/OrderTransaction/1' });
  });
  it('commande annulée, remboursée ou modifiée depuis la fiche : rien', () => {
    assert.equal(code({ relu: { annulee: true } }), 'commande_annulee');
    assert.equal(code({ relu: { dejaRembourseCentimes: 2500 } }), 'deja_rembourse');
    assert.equal(code({ relu: { statutFinancier: 'PARTIALLY_REFUNDED' } }), 'non_payee');
    assert.equal(code({ relu: { montantRecalculeCentimes: 2400 } }), 'montant_change', 'ligne modifiée');
    assert.equal(code({ relu: { montantRecalculeCentimes: null } }), 'montant_change', 'ligne plus déductible (article ajouté)');
    assert.equal(code({ relu: { montantRecalculeCentimes: undefined } }), 'montant_change', 'relecture des montants non faite');
    assert.equal(code({ relu: { suggereCentimes: 2499 } }), 'montant_change', 'reste à rembourser plus bas que la ligne');
    assert.equal(code({ relu: { transactions: [] } }), 'plusieurs_paiements');
    assert.equal(code({ relu: { transactions: [{ gateway: 'shopify_payments', parentId: 'gid://shopify/OrderTransaction/1', maxCentimes: 2499 }] } }), 'plusieurs_paiements');
    assert.equal(code({ relu: { devisePaiement: 'CHF' } }), 'devise');
    assert.equal(code({ relu: { remboursable: false } }), 'non_remboursable');
  });
  it('position par défaut, plafonds absents, au-dessus d\'un plafond, sans preuve, défaut du périmètre : jamais en automatique', () => {
    assert.equal(code({ position: 'confirme' }), 'clic_manquant', 'défaut : validé par une personne');
    assert.equal(code({ position: 'coupe' }), 'position_coupee');
    assert.equal(code({ preuve: false }), 'sans_preuve');
    assert.equal(code({ perimetre: 'annulations_du_service' }), 'hors_annulation_du_service', 'périmètre par défaut : une fiche sans annulation du service attend une personne');
    assert.equal(code({ plafonds: { parRemboursementCentimes: null } }), 'plafond_vide');
    assert.equal(code({ plafonds: { parJourCentimes: null } }), 'plafond_vide');
    assert.equal(code({ plafonds: { parRemboursementCentimes: 2499 } }), 'plafond_depasse');
    assert.equal(code({ sommeDuJourCentimes: 7501 }), 'plafond_atteint');
    assert.equal(code({ fiche: { montantProposeCentimes: null, manques: ['prix_ligne'] } }), 'montant_absent');
    assert.equal(code({ fiche: { regle: 'erreur_produit_gardee' } }), 'regle_non_executable');
  });
  it('l\'annulation garde sa relecture : commande annulée exigée, montant suggéré égal', () => {
    const ann = { fiche: { regle: 'annulation_avant_expedition' as const, gesteId: 7, gesteFait: true, montantProposeCentimes: 3000 }, relu: { annulee: true } };
    assert.equal(code(ann), 'permis');
    assert.equal(code({ ...ann, relu: { annulee: false } }), 'non_annulee');
    assert.equal(code({ ...ann, relu: { annulee: true, suggereCentimes: 2999 } }), 'montant_change');
  });
});
