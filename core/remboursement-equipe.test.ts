// Remboursement à l'initiative de l'équipe (REMBOURSEMENT-EQUIPE-1219, règle `demande_equipe`) : règles pures. Au clic seulement (jamais en
// automatique), dans le périmètre quel que soit le réglage, montant saisi exact borné par ce qui reste à rembourser et par la transaction, rendu à une
// personne au-delà, sur plusieurs paiements, déjà remboursé depuis ou autre devise ; lecture du montant saisi et du reste. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CONFIRMATION_DE_REGLE, ficheDansLePerimetre, montantDemandeEquipe, montantSaisi, motifDemande, sommeContredite, REGLE_EQUIPE, REGLES_DU_SERVICE, REGLES_EXECUTABLES,
  remboursementPermis, restantDemandeEquipe,
} from './remboursement.ts';
import type { EntreeRemboursement } from './remboursement.ts';

const T = 'gid://shopify/OrderTransaction/1';
const entree = (o: { position?: EntreeRemboursement['position']; clic?: boolean; montant?: number; relu?: Partial<EntreeRemboursement['relu']>; perimetre?: EntreeRemboursement['perimetre'] } = {}): EntreeRemboursement => ({
  position: o.position ?? 'confirme', perimetre: o.perimetre ?? 'annulations_du_service', preuve: false, versionApi: '2026-10', clicDonne: o.clic ?? true,
  fiche: { regle: 'demande_equipe', etat: 'a_faire_shopify', montantProposeCentimes: o.montant ?? 1250, manques: [], dejaRembourseCentimes: 0, gesteId: null, gesteFait: false },
  relu: {
    annulee: false, statutFinancier: 'PAID', remboursable: true, devisePaiement: 'EUR', dejaRembourseCentimes: 0, suggereCentimes: 3000,
    transactions: [{ gateway: 'shopify_payments', parentId: T, maxCentimes: 3000 }], ...o.relu,
  },
  plafonds: { parRemboursementCentimes: null, parJourCentimes: null }, sommeDuJourCentimes: 0,
});
const code = (e: EntreeRemboursement): string => { const p = remboursementPermis(e); return p.permis ? `permis:${p.centimes}:${p.parentId}` : p.code; };

describe('demande de l\'équipe : permission de rembourser', () => {
  it('au clic en position « à confirmer » : permis, montant saisi exact, sans preuve posée ni plafond, hors périmètre étroit', () => {
    assert.equal(code(entree()), `permis:1250:${T}`);
  });
  it('jamais sans clic ; jamais en automatique, même cliquée, même sans plafond ; coupée : coupée', () => {
    assert.equal(code(entree({ clic: false })), 'clic_manquant');
    assert.equal(code(entree({ position: 'auto' })), 'clic_manquant');
    assert.equal(code(entree({ position: 'auto', clic: false })), 'clic_manquant');
    assert.equal(code(entree({ position: 'coupe' })), 'position_coupee');
  });
  it('borné par ce qui reste à rembourser et par la transaction : au-delà, depasse_le_reste ; égal : permis', () => {
    assert.equal(code(entree({ relu: { suggereCentimes: 1249 } })), 'depasse_le_reste');
    assert.equal(code(entree({ relu: { suggereCentimes: null } })), 'depasse_le_reste');
    assert.equal(code(entree({ relu: { transactions: [{ gateway: 'g', parentId: T, maxCentimes: 1249 }] } })), 'depasse_le_reste');
    assert.equal(code(entree({ relu: { suggereCentimes: 1250, transactions: [{ gateway: 'g', parentId: T, maxCentimes: 1250 }] } })), `permis:1250:${T}`);
  });
  it('plusieurs paiements, transaction illisible, autre devise, déjà remboursé depuis, non payée, non remboursable : refusé avec son code', () => {
    assert.equal(code(entree({ relu: { transactions: [{ gateway: 'g', parentId: T, maxCentimes: 3000 }, { gateway: 'h', parentId: 'gid://shopify/OrderTransaction/2', maxCentimes: 100 }] } })), 'plusieurs_paiements');
    assert.equal(code(entree({ relu: { transactions: [] } })), 'plusieurs_paiements');
    assert.equal(code(entree({ relu: { transactions: [{ gateway: null, parentId: T, maxCentimes: 3000 }] } })), 'plusieurs_paiements');
    assert.equal(code(entree({ relu: { devisePaiement: 'CHF' } })), 'devise');
    assert.equal(code(entree({ relu: { dejaRembourseCentimes: 100 } })), 'deja_rembourse');
    assert.equal(code(entree({ relu: { statutFinancier: 'AUTHORIZED' } })), 'non_payee');
    assert.equal(code(entree({ relu: { statutFinancier: 'REFUNDED' } })), 'non_payee');
    assert.equal(code(entree({ relu: { remboursable: false } })), 'non_remboursable');
  });
  it('déjà remboursée en partie à la fiche (PARTIALLY_REFUNDED, même somme relue) ou annulée depuis : permis sur ce qui reste', () => {
    const e = entree({ relu: { statutFinancier: 'PARTIALLY_REFUNDED', dejaRembourseCentimes: 500, suggereCentimes: 2500 } });
    e.fiche.dejaRembourseCentimes = 500;
    assert.equal(code(e), `permis:1250:${T}`);
    assert.equal(code(entree({ relu: { annulee: true } })), `permis:1250:${T}`);
  });
  it('fiche sans montant, avec manque, ou déjà en cours : refusée', () => {
    const e = entree(); e.fiche.etat = 'rembourse_en_cours';
    assert.equal(code(e), 'etat_fiche');
    const z = entree(); z.fiche.montantProposeCentimes = null;
    assert.equal(code(z), 'montant_absent');
  });
});

describe('demande de l\'équipe : périmètre, listes', () => {
  it('dans le périmètre quel que soit le réglage ; une autre fiche sans geste reste hors du périmètre étroit', () => {
    assert.equal(ficheDansLePerimetre('annulations_du_service', { gesteId: null, regle: REGLE_EQUIPE }), true);
    assert.equal(ficheDansLePerimetre('annulations_du_service', { gesteId: null, regle: 'annulation_avant_expedition' }), false);
  });
  it('relue par le service, hors des règles exécutables du périmètre et sans confirmation à la cliente', () => {
    assert.ok(REGLES_DU_SERVICE.includes(REGLE_EQUIPE));
    assert.ok(!REGLES_EXECUTABLES.includes(REGLE_EQUIPE));
    assert.equal(CONFIRMATION_DE_REGLE[REGLE_EQUIPE], undefined);
  });
});

describe('demande de l\'équipe : montant saisi, reste, motif', () => {
  it('montant en euros : virgule, point, entier, espaces et symbole ; zéro, négatif, trois décimales, texte : invalides', () => {
    assert.equal(montantSaisi('12,50'), 1250);
    assert.equal(montantSaisi('12.5'), 1250);
    assert.equal(montantSaisi(' 12 € '), 1200);
    assert.equal(montantSaisi('1 234,05'), 123405);
    for (const x of ['0', '0,00', '-3', '12,345', 'douze', '', '1e3']) assert.equal(montantSaisi(x), null, x);
  });
  it('borné par le reste relu : au plus le reste, jamais sans reste connu', () => {
    assert.deepEqual(montantDemandeEquipe('30,00', 3000), { ok: true, centimes: 3000 });
    assert.deepEqual(montantDemandeEquipe('30,01', 3000), { ok: false, code: 'depasse_le_reste' });
    assert.deepEqual(montantDemandeEquipe('5', null), { ok: false, code: 'restant_inconnu' });
    assert.deepEqual(montantDemandeEquipe('abc', 3000), { ok: false, code: 'montant_invalide' });
  });
  it('reste : total payé moins déjà remboursé, pour une commande payée en euros ; sinon la raison', () => {
    const l = { devise: 'EUR', devisePaiement: 'EUR', statutFinancier: 'PARTIALLY_REFUNDED', totalPaye: 3000, dejaRembourse: 500 };
    assert.deepEqual(restantDemandeEquipe(l), { restant: 2500, dejaRembourse: 500, totalPaye: 3000 });
    assert.deepEqual(restantDemandeEquipe({ ...l, devisePaiement: 'CHF' }), { restant: null, raison: 'devise' });
    assert.deepEqual(restantDemandeEquipe({ ...l, statutFinancier: 'PENDING' }), { restant: null, raison: 'non_payee' });
    assert.deepEqual(restantDemandeEquipe({ ...l, dejaRembourse: null }), { restant: null, raison: 'non_lu' });
    assert.deepEqual(restantDemandeEquipe({ ...l, dejaRembourse: 3001 }), { restant: null, raison: 'non_lu' });
  });
  it('motif : 3 à 200 caractères, espaces resserrés', () => {
    assert.equal(motifDemande('  geste   commercial '), 'geste commercial');
    assert.equal(motifDemande(' a '), null);
    assert.equal(motifDemande('x'.repeat(201)), null);
  });
});

it('REMBOURSER-ET-PREVENIR-1225 : l\'e-mail qui cite une autre somme que le remboursement est contredit ; sans somme, ou avec la bonne parmi d\'autres, non', () => {
  assert.deepEqual(['remboursement de 20,00 €.', 'remboursement de 15 €', 'nous remboursons 15,00\u00a0€ sur les 40 euros payés', 'remboursement effectué', 'commande 15432, 1\u202f500,00 €'].map((t) => sommeContredite(t, 1500)),
    [true, false, false, false, true]);
  assert.equal(sommeContredite('1\u202f500,00 €', 150_000), false);
});
