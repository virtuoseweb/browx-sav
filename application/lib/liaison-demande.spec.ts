// Liaison demande, fiche cliente et commandes : cible du lien vers la fiche (identifiant Shopify d'abord, empreinte sinon) et autres demandes de la
// cliente. Valeurs synthétiques ; mutants attendus : ordre des deux identifiants inversé, filtre de la demande courante retiré, ouvertes non mises d'abord.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { autresDemandes, hrefFicheCliente } from './liaison-demande.ts';

const EMPREINTE = 'ab'.repeat(32);

describe('lien vers la fiche de la cliente', () => {
  it('le client de la commande citée prime sur celui retrouvé par le passage', () => {
    assert.equal(hrefFicheCliente({ shopifyId: '111', identiteId: '222', empreinte: EMPREINTE }), '/clients/shopify/111');
  });
  it('sans commande citée : le client retrouvé par le passage', () => {
    assert.equal(hrefFicheCliente({ shopifyId: null, identiteId: '222', empreinte: EMPREINTE }), '/clients/shopify/222');
  });
  it('aucun identifiant Shopify : la fiche par empreinte', () => {
    assert.equal(hrefFicheCliente({ empreinte: EMPREINTE }), `/clients/${EMPREINTE}`);
  });
  it('un identifiant mal formé est écarté (jamais recopié dans l\'adresse)', () => {
    assert.equal(hrefFicheCliente({ shopifyId: '../admin', identiteId: '5?x=1', empreinte: EMPREINTE }), `/clients/${EMPREINTE}`);
  });
  it('aucun lien sans identifiant ni empreinte valide', () => {
    assert.equal(hrefFicheCliente({}), null);
    assert.equal(hrefFicheCliente({ shopifyId: null, identiteId: null, empreinte: null }), null);
    assert.equal(hrefFicheCliente({ empreinte: 'adresse@exemple.test' }), null);
  });
});

describe('autres demandes de la cliente', () => {
  const j = (n: number) => new Date(Date.UTC(2026, 10, n));
  const d = (id: number, jour: number, ouverte: boolean) => ({ id, majLe: j(jour), ouverte });
  const ouverte = (x: { ouverte: boolean }) => x.ouverte;
  it('retire la demande lue, met les ouvertes d\'abord puis la plus récente d\'abord', () => {
    const lot = [d(1, 10, false), d(2, 5, true), d(3, 12, false), d(4, 9, true), d(5, 1, true)];
    assert.deepEqual(autresDemandes(lot, 4, ouverte).map((x) => x.id), [2, 5, 3, 1]);
  });
  it('égalité de date : l\'id le plus grand d\'abord ; aucune autre demande : liste vide', () => {
    assert.deepEqual(autresDemandes([d(7, 3, true), d(8, 3, true), d(9, 3, true)], 9, ouverte).map((x) => x.id), [8, 7]);
    assert.deepEqual(autresDemandes([d(1, 1, true)], 1, ouverte), []);
  });
  it('ne modifie pas la liste reçue', () => {
    const lot = [d(1, 1, false), d(2, 2, true)];
    autresDemandes(lot, 99, ouverte);
    assert.deepEqual(lot.map((x) => x.id), [1, 2]);
  });
});

// Le chemin réel : les pages branchent ces fonctions (une doublure de la logique ne le prouverait pas).
describe('branchement dans les pages', () => {
  const lire = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  it('la page d\'une demande donne le lien vers la fiche, le lien de chaque commande et ses autres demandes', () => {
    const vue = lire('../app/(app)/dossiers/[id]/vue-equipe.tsx');
    assert.match(vue, /hrefFicheCliente\(\{ shopifyId: client\?\.id/);
    assert.match(vue, /data-fiche-cliente/);
    assert.match(vue, /hrefCommande\(c\.commande\)/);
    assert.match(vue, /data-autres-demandes/);
    const page = lire('../app/(app)/dossiers/[id]/page.tsx');
    assert.match(page, /autresDemandes\(/);
  });
  it('la page commande mène à la fiche, et les demandes de la fiche mènent à leurs commandes', () => {
    assert.match(lire('../app/(app)/commandes/[numero]/page.tsx'), /hrefFicheCliente\(\{ empreinte \}\)/);
    assert.match(lire('../components/crm.tsx'), /d\.commandes\.map\(\(n, i\) => [^\n]*<LienCommande numero=\{n\} \/>/);
  });
});
