import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decoderCommandeDocument } from '../connectors/shopify-facture.ts';
import { TYPES_DOCUMENT, construireDocument, dateHeure, euros } from './facture.ts';
import { dessinerDocument } from './facture-pdf.ts';

const brut = JSON.parse(readFileSync(new URL('../fixtures/factures/commande-exemple.json', import.meta.url), 'utf8'));
const commande = decoderCommandeDocument(brut);
const maintenant = new Date('2026-12-19T21:00:00Z');

test('montants et dates au format Simple Invoice', () => {
  assert.equal(euros(12335), '€ 123.35');
  assert.equal(euros(-4434), '- € 44.34');
  assert.equal(euros(5), '€ 0.05');
  assert.equal(dateHeure('2026-12-19T20:25:00Z'), '19/12/2026 21:25:00');
});

test('facture : n° de commande, lignes, prix barré, totaux identiques à Simple Invoice', () => {
  const d = construireDocument(commande, 'facture', { maintenant });
  assert.equal(d.titre, 'FACTURE');
  assert.equal(d.numero, '#19749');
  assert.equal(d.nomFichier, 'Facture-19749.pdf');
  assert.deepEqual(d.lignes[0]!.map((c) => c.texte), ['Brow.X Pro - PURE K RESET pH Balance', 'Purekreset', '1', '20%', '€ 19.47', '€ 19.47']);
  assert.equal(d.lignes[0]![4]!.barre, '€ 22.90');
  assert.equal(d.lignes[2]![3]!.texte, '0%');
  assert.deepEqual(d.totaux.map((t) => [t.titre, t.valeur]), [
    ['SOUS TOTAL :', '€ 159.70'], ['REMISE :', '- € 44.34'], ['LIVRAISON :', '€ 7.99'], ['TVA :', '€ 20.57'],
    ['TOTAL TTC :', '€ 123.35'], ['PAYÉ :', '€ 123.35'], ['MONTANT DÛ :', '€ 0.00'],
  ]);
  assert.equal(d.totaux[1]!.sous, '( SEIYRA15 )');
  assert.equal(d.infos.find((i) => i.titre === 'MODE DE PAIEMENT')!.valeur, 'Carte bancaire');
  assert.deepEqual(d.mentions, []); // particulière, TVA française : aucune mention de plus
});

test('correction : facture rectificative qui annule et remplace, montants inchangés', () => {
  const d = construireDocument(commande, 'facture', { maintenant, mode: 'pro', correction: { societe: 'Institut SAS', tva: 'FR12345678901', adresse: '5 avenue X\n69001 Lyon' } });
  assert.equal(d.titre, 'FACTURE RECTIFICATIVE');
  assert.equal(d.numero, '#19749-R1');
  assert.equal(d.nomFichier, 'Facture-19749-R1.pdf');
  const fact = d.blocs[1]!;
  assert.ok(fact.lignes.includes('Institut SAS'));
  assert.ok(fact.lignes.includes('69001 Lyon'));
  assert.ok(fact.lignes.includes('N° TVA : FR12345678901'));
  assert.match(d.mentions[0]!, /annule et remplace la facture n° 19749 du 19\/12\/2026/);
  assert.ok(d.mentions.some((m) => m.startsWith('Pénalités de retard'))); // client professionnel
  assert.equal(d.totaux.find((t) => t.titre === 'TOTAL TTC :')!.valeur, '€ 123.35');
  assert.equal(construireDocument(commande, 'facture', { mode: 'pro', correction: { tva: 'FR1' }, rang: 2 }).numero, '#19749-R2');
});

test('mode simple (défaut, comme Simple Invoice) : la correction garde le n° de commande', () => {
  const d = construireDocument(commande, 'facture', { correction: { societe: 'Institut SAS', tva: 'FR12345678901' } });
  assert.equal(d.titre, 'FACTURE');
  assert.equal(d.numero, '#19749');
  assert.equal(d.nomFichier, 'Facture-19749.pdf');
  assert.ok(d.blocs[1]!.lignes.includes('Institut SAS'));
  assert.ok(!d.mentions.some((m) => m.includes('annule et remplace')));
});

test('une remarque seule ne rend pas la facture rectificative', () => {
  const d = construireDocument(commande, 'facture', { correction: { remarque: 'Merci !' } });
  assert.equal(d.numero, '#19749');
  assert.deepEqual(d.mentions, ['Remarque : Merci !']);
});

test('avoir : total sans remboursement, par remboursement sinon', () => {
  const total = construireDocument(commande, 'avoir', { maintenant });
  assert.equal(total.titre, 'NOTE DE CRÉDIT');
  assert.equal(total.numero, 'AV-19749-1');
  assert.equal(total.totaux.at(-1)!.valeur, '€ 123.35');
  assert.match(total.mentions[0]!, /Avoir total sur la facture n° 19749/);
  const rembourse = decoderCommandeDocument({
    ...brut,
    refunds: [{
      createdAt: '2026-12-20T10:00:00Z', totalRefundedSet: { shopMoney: { amount: '27.46' } },
      refundLineItems: { nodes: [{ quantity: 1, lineItem: { id: 'gid://shopify/LineItem/1', title: 'Brow.X Pro - PURE K RESET pH Balance', sku: 'Purekreset' },
        subtotalSet: { shopMoney: { amount: '19.47' } }, totalTaxSet: { shopMoney: { amount: '3.25' } } }] },
    }],
  });
  const a = construireDocument(rembourse, 'avoir', { maintenant });
  assert.equal(a.numero, 'AV-19749-1');
  assert.equal(a.lignes.length, 2); // la ligne remboursée, puis livraison et ajustements
  assert.equal(a.lignes[1]![5]!.texte, '€ 7.99');
  assert.equal(a.totaux.find((t) => t.titre === 'TOTAL AVOIR TTC :')!.valeur, '€ 27.46');
});

test('bon de livraison, reçu, formulaire de retour', () => {
  const b = construireDocument(commande, 'bon_livraison');
  assert.equal(b.colonnes.length, 3);
  assert.equal(b.totaux[0]!.valeur, '4');
  assert.equal(construireDocument(commande, 'recu').titre, 'REÇU');
  const r = construireDocument(commande, 'retour');
  assert.equal(r.encart!.lignes.length, 4);
});

test('chaque document se dessine en un PDF lisible', async () => {
  for (const t of TYPES_DOCUMENT) {
    const o = await dessinerDocument(construireDocument(commande, t, { maintenant }));
    assert.equal(Buffer.from(o.slice(0, 5)).toString('latin1'), '%PDF-');
    assert.ok(o.length > 20_000); // logo compris
  }
});

test('un caractère hors WinAnsi ne casse pas le PDF', async () => {
  const c = { ...commande, lignes: [{ ...commande.lignes[0]!, titre: 'Produit 🌸 测试' }] };
  const o = await dessinerDocument(construireDocument(c, 'facture'));
  assert.equal(Buffer.from(o.slice(0, 5)).toString('latin1'), '%PDF-');
});
