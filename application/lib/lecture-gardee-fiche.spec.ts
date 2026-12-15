// Fiche cliente gardée : ni e-mail, ni téléphone, ni adresse, ni code postal ; le reste est intact (fixtures anonymes).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CLE_LECTURE } from '../../store/lectures-gardees.ts';
import { cleFiche, ficheGardee, sansContact } from './lecture-gardee.ts';
import type { FicheClientAffichee } from './lecture-directe.ts';

const commande = (numero: string): FicheClientAffichee['commandes'][number] => ({
  numero, creeeLe: '2026-12-01T10:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED', remboursement: false, articleRembourse: false, statutsRetours: [],
  codePostal: '75001', raisonSociale: 'Société Exemple', prenom: 'Camille', lignes: ['Produit A'], pays: 'FR', statutFinancier: 'PAID',
});
const fiche = (): FicheClientAffichee => ({
  client: { id: '42', nom: 'Camille Exemple', empreinte: 'h1', commandes: 2, depense: { montant: '80.00', devise: 'EUR' }, tags: ['pro'], creeLe: '2025-01-01T00:00:00Z', majLe: null, derniereCommande: null },
  emails: ['a@exemple.test', 'b@exemple.test'], telephone: '+33100000000', empreintes: ['h1', 'h2'],
  commandes: [commande('#1'), commande('#2')], commandesNonLues: false, commandesHorsFenetre: 0,
});

describe('sansContact', () => {
  it('retire e-mails, téléphone, code postal, société et pays, sans toucher au reste', () => {
    const f = fiche();
    const r = sansContact(f);
    assert.equal('emails' in r, false);
    assert.equal('telephone' in r, false);
    for (const c of r.commandes) {
      assert.equal(c.codePostal, null);
      assert.equal(c.raisonSociale, null);
      assert.equal('pays' in c, false);
    }
    const attendu = fiche();
    assert.deepEqual(r.client, attendu.client);
    assert.deepEqual(r.empreintes, attendu.empreintes);
    assert.deepEqual(r.commandes.map(({ codePostal: _a, raisonSociale: _b, pays: _c, ...x }) => x), attendu.commandes.map(({ codePostal: _a, raisonSociale: _b, pays: _c, ...x }) => x));
    assert.equal(r.commandes[0]!.prenom, 'Camille');
    assert.equal(r.commandes[0]!.statutFinancier, 'PAID');
    // aucune valeur de contact nulle part dans le JSON
    const json = JSON.stringify(r);
    for (const secret of ['a@exemple.test', 'b@exemple.test', '+33100000000', '75001', 'Société Exemple']) assert.equal(json.includes(secret), false, secret);
    assert.deepEqual(f, fiche(), 'l\'entrée n\'est pas modifiée');
  });
  it('est idempotente sur une fiche déjà nettoyée', () => {
    const une = sansContact(fiche());
    assert.deepEqual(sansContact(une), une);
  });
});

describe('ficheGardee', () => {
  it('lecture en direct : la valeur rendue est nettoyée ; null et indisponible passent tels quels', async () => {
    const ok = await ficheGardee(undefined, '42', async () => ({ etat: 'ok', valeur: fiche() }));
    assert.ok(ok.etat === 'ok' && ok.valeur !== null);
    assert.equal(JSON.stringify(ok.valeur).includes('exemple.test'), false);
    assert.deepEqual(await ficheGardee(undefined, '42', async () => ({ etat: 'ok', valeur: null })), { etat: 'ok', valeur: null });
    const panne = { etat: 'indisponible' as const, raison: 'delai' as never, code: null };
    assert.deepEqual(await ficheGardee(undefined, '42', async () => panne), panne);
  });
  it('clé du type shopify:fiche:<id>, acceptée par la contrainte de la table', () => {
    assert.equal(cleFiche('42'), 'shopify:fiche:42');
    assert.ok(CLE_LECTURE.test(cleFiche('12345678901234567890')));
  });
});
