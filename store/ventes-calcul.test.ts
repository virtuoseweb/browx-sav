// Calcul pur de l'agrégat quotidien des ventes (store/ventes-calcul.ts) : jour de Paris, bornes minuit à minuit, règle de la page actuelle
// (application/lib/business.ts, ventes) reprise à l'identique, clé de produit. Aucune base, aucun réseau.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agregerJour, bornesDuJour, cleProduit, detailAutorise, fusionnerProduitsSupprimes, jourDeParis, jourPlus, joursDe } from './ventes-calcul.ts';
import type { CommandeAgregable } from './ventes-calcul.ts';

// Ligne de test : les champs que les assertions ne regardent pas prennent une valeur neutre (aucun coût, aucun CA de ligne).
type LigneTest = Pick<LigneAgregable, 'produitId' | 'titre' | 'quantite'> & Partial<LigneAgregable>;
const ligne = (l: LigneTest): LigneAgregable => ({ varianteId: null, quantiteInitiale: l.quantite, total: null, ...l });
const cmd = (o: Partial<Omit<CommandeAgregable, 'lignes'>> & { lignes?: LigneTest[] } = {}): CommandeAgregable => ({
  creeeLe: '2026-11-10T10:00:00Z', annuleeLe: null, total: { montant: '100.00', devise: 'EUR' }, rembourse: '0.00',
  remises: null, port: null, taxe: null, taxesIncluses: null, nom: null, clientId: null, ...o, lignes: (o.lignes ?? []).map(ligne),
});

describe('jour de Paris et bornes', () => {
  it('une commande à 23 h 30 UTC (01 h 30 à Paris) tombe le jour de Paris suivant, pas le jour UTC', () => {
    assert.equal(jourDeParis(new Date('2026-11-10T23:30:00Z')), '2026-11-11');
    assert.equal(jourDeParis('2026-07-10T22:30:00Z'), '2026-07-11'); // heure d'été : 00 h 30
    assert.equal(jourDeParis(new Date('2026-11-10T22:59:59Z')), '2026-11-10');
  });

  it('bornes minuit à minuit de Paris, jamais debut + 24 h : le 25 octobre 2026 dure 25 heures', () => {
    const b = bornesDuJour('2026-10-25');
    assert.equal(b.debut.toISOString(), '2026-10-24T22:00:00.000Z');
    assert.equal(b.fin.toISOString(), '2026-10-25T23:00:00.000Z');
    assert.equal((b.fin.getTime() - b.debut.getTime()) / 3_600_000, 25);
    const p = bornesDuJour('2026-03-29'); // passage à l'heure d'été : 23 heures
    assert.equal((p.fin.getTime() - p.debut.getTime()) / 3_600_000, 23);
    const n = bornesDuJour('2026-11-10');
    assert.equal(n.debut.toISOString(), '2026-11-09T23:00:00.000Z');
    assert.equal(n.fin.toISOString(), bornesDuJour('2026-11-11').debut.toISOString()); // deux jours qui se suivent ne se recouvrent jamais
  });

  it('jourPlus et joursDe enjambent les mois et les années', () => {
    assert.equal(jourPlus('2026-03-01', -1), '2026-02-28');
    assert.equal(jourPlus('2026-12-31', 1), '2027-01-01');
    assert.deepEqual(joursDe('2026-02-27', '2026-03-02'), ['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  });
});

describe('agregerJour : la règle de la page actuelle', () => {
  it('une annulée n\'est ni dans les commandes, ni dans le total, ni dans les quantités, mais dans les annulées', () => {
    const j = agregerJour([
      cmd({ total: { montant: '40.00', devise: 'EUR' }, lignes: [{ produitId: 1, titre: 'A', quantite: 2 }] }),
      cmd({ annuleeLe: '2026-11-10T12:00:00Z', total: { montant: '999.00', devise: 'EUR' }, lignes: [{ produitId: 1, titre: 'A', quantite: 50 }] }),
    ]);
    assert.equal(j.commandes, 1);
    assert.equal(j.annulees, 1);
    assert.equal(j.totalCentimes, 4000);
    assert.equal(j.devise, 'EUR');
    assert.deepEqual(j.produits.map((p) => [p.cle, p.quantite]), [['p:1', 2]]);
  });

  it('un jour sans commande vaut zéro (total 0, devise nulle), pas inconnu', () => {
    // 0035 ajoute des champs au résultat : on compare les champs de l'ancien contrat, inchangés (le reste est testé plus bas).
    const { commandes, annulees, totalCentimes, devise, rembourseCentimes, produits } = agregerJour([]);
    assert.deepEqual({ commandes, annulees, totalCentimes, devise, rembourseCentimes, produits }, { commandes: 0, annulees: 0, totalCentimes: 0, devise: null, rembourseCentimes: 0, produits: [] });
  });

  it('un montant illisible ou deux devises le même jour : total nul, devise nulle, commandes comptées', () => {
    const illisible = agregerJour([cmd(), cmd({ total: { montant: 'abc', devise: 'EUR' } })]);
    assert.equal(illisible.commandes, 2);
    assert.equal(illisible.totalCentimes, null);
    assert.equal(illisible.devise, null);
    const deux = agregerJour([cmd(), cmd({ total: { montant: '5.00', devise: 'USD' } })]);
    assert.equal(deux.totalCentimes, null);
    assert.equal(agregerJour([cmd({ total: null })]).totalCentimes, null);
  });

  it('le remboursement est gardé à part, sans toucher au total', () => {
    const j = agregerJour([cmd({ total: { montant: '100.00', devise: 'EUR' }, rembourse: '25.50' }), cmd({ rembourse: '4.50' })]);
    assert.equal(j.totalCentimes, 20000);
    assert.equal(j.rembourseCentimes, 3000);
    assert.equal(agregerJour([cmd({ rembourse: 'x' })]).rembourseCentimes, null);
  });

  it('les quantités s\'additionnent par produit ; un produit remboursé en entier (somme 0) n\'est pas gardé', () => {
    const j = agregerJour([
      cmd({ lignes: [{ produitId: 7, titre: 'Gel', quantite: 2 }, { produitId: 8, titre: 'Rouge', quantite: 0 }] }),
      cmd({ lignes: [{ produitId: 7, titre: 'Gel', quantite: 3 }] }),
    ]);
    assert.deepEqual(j.produits.map((p) => [p.cle, p.quantite]), [['p:7', 5]]);
  });

  it('un produit renommé ne se scinde pas : même identifiant, titre le plus récent du jour', () => {
    const j = agregerJour([
      cmd({ creeeLe: '2026-11-10T14:00:00Z', lignes: [{ produitId: 7, titre: 'Gel sourcils V2', quantite: 1 }] }),
      cmd({ creeeLe: '2026-11-10T09:00:00Z', lignes: [{ produitId: 7, titre: 'Gel sourcils', quantite: 1 }] }),
    ]);
    assert.equal(j.produits.length, 1);
    assert.deepEqual([j.produits[0]!.titre, j.produits[0]!.quantite], ['Gel sourcils V2', 2]);
  });

  it('produit supprimé (identifiant absent) : clé par le titre en minuscules sans espaces de bord, casse ignorée', () => {
    assert.equal(cleProduit({ produitId: null, titre: '  Gel Sourcils ' }), 't:gel sourcils');
    assert.equal(cleProduit({ produitId: 12, titre: 'Gel' }), 'p:12');
    const j = agregerJour([cmd({ lignes: [{ produitId: null, titre: 'Gel Sourcils', quantite: 1 }, { produitId: null, titre: ' gel sourcils', quantite: 2 }] })]);
    assert.deepEqual(j.produits.map((p) => [p.cle, p.produitId, p.quantite]), [['t:gel sourcils', null, 3]]);
  });

  it('titres bornés à 300 caractères (CHECK de la table), jamais vides', () => {
    const j = agregerJour([cmd({ lignes: [{ produitId: 1, titre: 'x'.repeat(500), quantite: 1 }, { produitId: null, titre: 'y'.repeat(500), quantite: 1 }] })]);
    assert.ok(j.produits.every((p) => p.titre.length >= 1 && p.titre.length <= 300 && p.cle.length <= 310));
  });

  it('les commandes de test comptent, comme aujourd\'hui (aucun filtre dans la règle)', () => {
    assert.equal(agregerJour([cmd(), cmd()]).commandes, 2);
  });
});

describe('produit supprimé : fusion d\'une clé t: dans la clé p: de même titre', () => {
  const l = (cle: string, titre: string, courante: number, precedente = 0) => ({ cle, titre, courante, precedente });
  it('la quantité du titre rejoint le produit ; sans produit de ce titre, la clé t: reste seule ; casse et espaces ignorés', () => {
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', 'Gel', 58, 60), l('t:gel', 'Gel', 2), l('t:autre', 'Autre', 1)]), [l('p:7', 'Gel', 60, 60), l('t:autre', 'Autre', 1)]);
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', ' GEL ', 5), l('t:gel', 'Gel', 2)]), [l('p:7', ' GEL ', 7)]);
  });
  it('plusieurs produits de même titre : le plus vendu reçoit, puis la plus petite clé ; deux produits distincts de titres différents ne se mêlent pas', () => {
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', 'Gel', 3), l('p:9', 'Gel', 10), l('t:gel', 'Gel', 2)]), [l('p:7', 'Gel', 3), l('p:9', 'Gel', 12)]);
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:9', 'Gel', 3), l('p:7', 'Gel', 3), l('t:gel', 'Gel', 2)]), [l('p:9', 'Gel', 3), l('p:7', 'Gel', 5)]);
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', 'Gel', 3), l('p:8', 'Pinceau', 4)]), [l('p:7', 'Gel', 3), l('p:8', 'Pinceau', 4)]);
  });
});

// ---------- Mes chiffres (§D.6) : finances du jour, niveau commande et ligne, clés hachées, coût ----------
import { createHash } from 'node:crypto';
import { cleClient, cleCommande, fusionnerProduitsMois, fusionnerProduitsPeriode, normaliserNumeroCommande, tableDeFusion } from './ventes-calcul.ts';
import type { CoutsVariantes, Hacheur, LigneAgregable } from './ventes-calcul.ts';

// Empreinte d'essai déterministe (64 hexadécimaux) ; la vraie est un HMAC à clé (store/ventes.ts, hacheurDeLEnvironnement).
const h = (v: string): string => createHash('sha256').update(`essai|${v}`).digest('hex');
const HACHEUR: Hacheur = { client: (gid) => cleClient(h, gid), commande: (n) => cleCommande(h, n) };
const GID = 'gid://shopify/Customer/9000001';
const ligneD = (o: Partial<LigneAgregable> = {}): LigneAgregable => ({ produitId: 1, varianteId: 11, titre: 'Gel test A', quantite: 2, quantiteInitiale: 2, total: '50.00', ...o });
const cmdD = (o: Partial<CommandeAgregable> = {}): CommandeAgregable => ({
  creeeLe: '2026-11-10T10:00:00Z', annuleeLe: null, total: { montant: '120.00', devise: 'EUR' }, rembourse: '0.00',
  remises: '10.00', port: '5.00', taxe: '20.00', taxesIncluses: true, nom: '#15400', clientId: GID, lignes: [ligneD()], ...o,
});
const COUTS: CoutsVariantes = { devise: 'EUR', parVariante: new Map([[11, 700], [12, 300]]) };

describe('agregerJour (§D.6) : remises, port, taxe du jour', () => {
  it('somme des commandes non annulées ; une annulée n\'y entre pas', () => {
    const j = agregerJour([cmdD(), cmdD({ remises: '1.50', port: '0.00', taxe: '2.00' }), cmdD({ annuleeLe: '2026-11-10T11:00:00Z', remises: '99.00', port: '99.00', taxe: '99.00' })], HACHEUR, COUTS);
    assert.deepEqual([j.remisesCentimes, j.portCentimes, j.taxeCentimes], [1150, 500, 2200]);
  });

  it('un montant non lu donne NULL, jamais 0 (MD5) ; un total du jour nul (deux devises) aussi', () => {
    assert.equal(agregerJour([cmdD(), cmdD({ remises: null })], HACHEUR, COUTS).remisesCentimes, null);
    assert.equal(agregerJour([cmdD({ port: 'abc' })], HACHEUR, COUTS).portCentimes, null);
    assert.equal(agregerJour([cmdD({ taxe: '-1.00' })], HACHEUR, COUTS).taxeCentimes, null);
    const deux = agregerJour([cmdD(), cmdD({ total: { montant: '10.00', devise: 'USD' } })], HACHEUR, COUTS);
    assert.deepEqual([deux.totalCentimes, deux.remisesCentimes, deux.portCentimes, deux.taxeCentimes], [null, null, null, null]);
    const vide = agregerJour([], HACHEUR, COUTS);
    assert.deepEqual([vide.remisesCentimes, vide.portCentimes, vide.taxeCentimes, vide.caProduitsCentimes, vide.coutCentimes, vide.caSansCoutCentimes], [0, 0, 0, 0, 0, 0]);
  });
});

describe('agregerJour : un jour à deux devises (§3.1, devise unique par période, sinon null)', () => {
  const eur = cmdD({ lignes: [ligneD({ produitId: 1, varianteId: 11, total: '100.00' })] });
  const usd = cmdD({ total: { montant: '100.00', devise: 'USD' }, lignes: [ligneD({ produitId: 1, varianteId: 11, total: '100.00' }), ligneD({ produitId: 2, varianteId: 12, titre: 'Gel test B', total: '40.00' })] });

  it('le CA des produits, le coût, le CA sans coût du jour et le CA des produits concernés sont nuls, comme le total (aucune addition de centimes EUR et USD)', () => {
    const j = agregerJour([eur, usd], HACHEUR, COUTS);
    assert.equal(j.totalCentimes, null);
    assert.deepEqual([j.caProduitsCentimes, j.coutCentimes, j.caSansCoutCentimes], [null, null, null]);
    assert.equal(j.produits.find((p) => p.cle === 'p:1')!.caCentimes, null, 'produit vendu dans les deux devises');
    assert.equal(j.produits.find((p) => p.cle === 'p:2')!.caCentimes, 3200, 'produit d\'une seule devise : CA lisible');
    assert.equal(j.commandes, 2);
    assert.equal(j.produits.find((p) => p.cle === 'p:1')!.quantite, 4, 'les quantités ne dépendent pas de la devise');
  });

  it('un jour à devise unique garde ses chiffres (témoin)', () => {
    const j = agregerJour([eur, cmdD({ lignes: [ligneD({ produitId: 1, varianteId: 11, total: '100.00' })] })], HACHEUR, COUTS);
    assert.deepEqual([j.caProduitsCentimes, j.coutCentimes, j.caSansCoutCentimes], [16666, 2800, 0]); // 2 × round(10 000 × (12 000 − 2 000) / 12 000) ; 2 × 2 × 7 € ; tout au coût connu
    assert.notEqual(j.caProduitsCentimes, null);
    assert.notEqual(j.coutCentimes, null);
    assert.notEqual(j.produits[0]!.caCentimes, null);
  });
});

describe('agregerJour (§D.6) : CA de ligne et hors taxes estimé', () => {
  it('CA de ligne proportionnel à la quantité restante : round(total × quantite / quantiteInitiale) (MD12)', () => {
    // 3 achetées pour 30 €, 1 remboursée : 20 € ; taxes non incluses : CA HT = CA de ligne
    const j = agregerJour([cmdD({ taxesIncluses: false, lignes: [ligneD({ quantite: 2, quantiteInitiale: 3, total: '30.00' })] })], HACHEUR, COUTS);
    assert.equal(j.commandesDetail[0]!.lignes[0]!.caCentimes, 2000);
    assert.equal(j.caProduitsCentimes, 2000);
    assert.equal(agregerJour([cmdD({ taxesIncluses: false, lignes: [ligneD({ quantite: 1, quantiteInitiale: 3, total: '10.00' })] })]).commandesDetail[0]!.lignes[0]!.caCentimes, 333);
  });

  it('HT selon taxesIncluses (MD17) : vrai, CA × (total − taxe) / total ; faux, le CA ; inconnu, null ; total 0 et taxes incluses : 0', () => {
    // total 120, taxe 20 : 50 € de ligne → 50 × 100 / 120 = 41,67 €
    assert.equal(agregerJour([cmdD()], HACHEUR, COUTS).commandesDetail[0]!.lignes[0]!.caCentimes, 4167);
    assert.equal(agregerJour([cmdD({ taxesIncluses: false })], HACHEUR, COUTS).commandesDetail[0]!.lignes[0]!.caCentimes, 5000);
    assert.equal(agregerJour([cmdD({ taxesIncluses: null })], HACHEUR, COUTS).commandesDetail[0]!.lignes[0]!.caCentimes, null);
    assert.equal(agregerJour([cmdD({ total: { montant: '0.00', devise: 'EUR' }, taxe: '0.00', lignes: [ligneD({ total: '0.00' })] })], HACHEUR, COUTS).commandesDetail[0]!.lignes[0]!.caCentimes, 0);
    assert.equal(agregerJour([cmdD({ taxe: null })], HACHEUR, COUTS).commandesDetail[0]!.lignes[0]!.caCentimes, null);
  });

  it('total de ligne illisible ou quantiteInitiale 0 : CA null ; ca_produits null, ca_sans_cout null ; le produit du jour a un CA null', () => {
    const j = agregerJour([cmdD({ lignes: [ligneD({ total: null }), ligneD({ produitId: 2, varianteId: 12 })] })], HACHEUR, COUTS);
    assert.equal(j.commandesDetail[0]!.lignes[0]!.caCentimes, null);
    assert.equal(j.caProduitsCentimes, null);
    assert.equal(j.caSansCoutCentimes, 0, 'toutes les lignes ont un coût connu : aucune vente sans coût');
    assert.equal(j.produits.find((p) => p.cle === 'p:1')!.caCentimes, null);
    assert.equal(agregerJour([cmdD({ lignes: [ligneD({ quantiteInitiale: 0, quantite: 0 }), ligneD({ varianteId: 99, total: 'x' })] })], HACHEUR, COUTS).caSansCoutCentimes, null);
  });

  it('ancien contrat (lignes sans quantiteInitiale ni total, sans hacheur) : aucun lancer, CA null, clés nulles', () => {
    const j = agregerJour([{ creeeLe: '2026-11-10T10:00:00Z', annuleeLe: null, total: { montant: '10.00', devise: 'EUR' }, rembourse: '0.00', lignes: [{ produitId: 7, titre: 'Gel', quantite: 2 }] } as unknown as CommandeAgregable]);
    assert.equal(j.totalCentimes, 1000);
    assert.equal(j.commandesDetail[0]!.lignes[0]!.caCentimes, null);
    assert.deepEqual([j.commandesDetail[0]!.commandeCle, j.commandesDetail[0]!.clientCle], [null, null]);
  });
});

describe('agregerJour (§D.6) : coût d\'achat', () => {
  it('coût = quantite × coût de la variante ; variante inconnue : null, jamais 0 (MD13) ; somme du jour sur les lignes au coût connu', () => {
    const j = agregerJour([cmdD({ taxesIncluses: false, lignes: [ligneD({ quantite: 3, quantiteInitiale: 3, total: '60.00' }), ligneD({ produitId: 2, varianteId: 99, quantite: 1, quantiteInitiale: 1, total: '10.00' })] })], HACHEUR, COUTS);
    const [a, b] = j.commandesDetail[0]!.lignes;
    assert.equal(a!.coutCentimes, 2100);
    assert.equal(b!.coutCentimes, null);
    assert.equal(j.coutCentimes, 2100);
    assert.equal(j.caSansCoutCentimes, 1000);
    assert.equal(j.caProduitsCentimes, 7000);
    assert.equal(j.produits.find((p) => p.cle === 'p:2')!.coutCentimes, null);
    assert.equal(j.produits.find((p) => p.cle === 'p:1')!.coutCentimes, 2100);
  });

  it('devise du coût différente de celle de la commande : coût ignoré (null) ; sans catalogue : null', () => {
    assert.equal(agregerJour([cmdD()], HACHEUR, { devise: 'USD', parVariante: COUTS.parVariante }).commandesDetail[0]!.lignes[0]!.coutCentimes, null);
    assert.equal(agregerJour([cmdD()], HACHEUR, null).commandesDetail[0]!.lignes[0]!.coutCentimes, null);
    assert.equal(agregerJour([cmdD({ lignes: [ligneD({ varianteId: null })] })], HACHEUR, COUTS).commandesDetail[0]!.lignes[0]!.coutCentimes, null);
  });

  it('niveau ligne et niveau produit concordent : sommes des quantités, CA et coûts par produit ; une ligne à quantité 0 n\'est pas écrite', () => {
    const j = agregerJour([
      cmdD({ lignes: [ligneD(), ligneD({ produitId: 2, varianteId: 12, quantite: 0, quantiteInitiale: 1, total: '9.00' })] }),
      cmdD({ creeeLe: '2026-11-10T12:00:00Z', lignes: [ligneD({ quantite: 1, quantiteInitiale: 1, total: '25.00' }), ligneD({ produitId: null, varianteId: null, titre: 'Ancien' })] }),
    ], HACHEUR, COUTS);
    const lignes = j.commandesDetail.flatMap((c) => c.lignes);
    assert.ok(lignes.every((l) => l.quantite > 0));
    for (const p of j.produits) {
      const de = lignes.filter((l) => l.produitCle === p.cle);
      assert.equal(de.reduce((s, l) => s + l.quantite, 0), p.quantite, p.cle);
      assert.equal(de.some((l) => l.caCentimes === null) ? null : de.reduce((s, l) => s + l.caCentimes!, 0), p.caCentimes, p.cle);
      assert.equal(de.some((l) => l.coutCentimes === null) ? null : de.reduce((s, l) => s + l.coutCentimes!, 0), p.coutCentimes, p.cle);
    }
    assert.deepEqual(j.commandesDetail[1]!.lignes.map((l) => [l.ligne, l.produitCle]), [[1, 'p:1'], [2, 't:ancien']]);
  });
});

describe('clés hachées (§D.6, §D.10)', () => {
  it('64 hexadécimaux, stables, différentes du hachage nu du gid ou du numéro (séparation de domaine, MD11)', () => {
    const c = cleClient(h, GID);
    assert.match(c, /^[0-9a-f]{64}$/);
    assert.equal(c, cleClient(h, GID));
    assert.notEqual(c, h(GID));
    assert.equal(c, h(`ventes-client:${GID}`));
    assert.notEqual(cleCommande(h, '#15400'), h('#15400'));
    assert.equal(cleCommande(h, '#15400'), h('ventes-commande:#15400'));
    assert.notEqual(cleClient(h, '#15400'), cleCommande(h, '#15400'));
  });

  it('commande : clés posées par le hacheur ; sans compte, client_cle nulle ; numéro illisible ou sans hacheur, commande_cle nulle ; gid jamais recopié', () => {
    const j = agregerJour([cmdD(), cmdD({ clientId: null }), cmdD({ nom: 'EXCH-12' })], HACHEUR, COUTS);
    assert.deepEqual(j.commandesDetail.map((c) => [c.clientCle === null, c.commandeCle === null]), [[false, false], [true, false], [false, true]]);
    assert.equal(j.commandesDetail[0]!.clientCle, cleClient(h, GID));
    assert.equal(j.commandesDetail[0]!.commandeCle, cleCommande(h, '#15400'));
    assert.doesNotMatch(JSON.stringify(j), /gid:\/\/|#15400|9000001/);
    assert.deepEqual(agregerJour([cmdD()]).commandesDetail.map((c) => [c.clientCle, c.commandeCle]), [[null, null]]);
  });

  it('normaliserNumeroCommande : /^#\\d{3,9}$/ après trim, sinon null (MD19)', () => {
    assert.equal(normaliserNumeroCommande(' #15400 '), '#15400');
    assert.equal(normaliserNumeroCommande('#123'), '#123');
    assert.equal(normaliserNumeroCommande('#123456789'), '#123456789');
    for (const v of ['EXCH-12', '#12', '#1234567890', '15400', '', '   ', null, undefined, '#15 400', '#15400a']) assert.equal(normaliserNumeroCommande(v), null, String(v));
  });

  it('commande détaillée : montants en centimes, devise et taxesIncluses recopiés, annulées exclues, ordre de création', () => {
    const j = agregerJour([cmdD({ creeeLe: '2026-11-10T12:00:00Z' }), cmdD({ creeeLe: '2026-11-10T09:00:00Z', rembourse: '5.00' }), cmdD({ annuleeLe: '2026-11-10T13:00:00Z' })], HACHEUR, COUTS);
    assert.equal(j.commandesDetail.length, 2);
    assert.deepEqual(j.commandesDetail.map((c) => c.creeeLe), ['2026-11-10T09:00:00Z', '2026-11-10T12:00:00Z']);
    const c = j.commandesDetail[0]!;
    assert.deepEqual([c.totalCentimes, c.remisesCentimes, c.portCentimes, c.taxeCentimes, c.rembourseCentimes, c.devise, c.taxesIncluses], [12000, 1000, 500, 2000, 500, 'EUR', true]);
  });
});

describe('fusion en lecture (§D.9) : tableDeFusion, fusionnerProduitsMois, fusionnerProduitsPeriode', () => {
  it('tableDeFusion : t: vers la clé p: de même titre la plus lourde, puis la plus petite clé ; t: sans p: absente', () => {
    const t = tableDeFusion([{ cle: 'p:7', titre: 'Gel', poids: 3 }, { cle: 'p:9', titre: ' gel ', poids: 10 }, { cle: 't:gel', titre: 'Gel', poids: 1 }, { cle: 't:seul', titre: 'Seul', poids: 1 }]);
    assert.deepEqual([...t], [['t:gel', 'p:9']]);
    assert.deepEqual([...tableDeFusion([{ cle: 'p:9', titre: 'Gel', poids: 3 }, { cle: 'p:7', titre: 'Gel', poids: 3 }, { cle: 't:gel', titre: 'Gel', poids: 1 }])], [['t:gel', 'p:7']]);
  });

  it('fusionnerProduitsMois : par mois, quantités et montants additionnés (null contagieux), titre de la clé p:', () => {
    const m = (mois: string, cle: string, titre: string, quantite: number, ca: number | null, cout: number | null = 0) => ({ mois, cle, titre, quantite, caCentimes: ca, coutCentimes: cout });
    assert.deepEqual(fusionnerProduitsMois([m('2026-10', 'p:7', 'Gel', 5, 500), m('2026-10', 't:gel', 'Gel', 2, 200), m('2026-11', 't:gel', 'Gel', 1, null), m('2026-11', 'p:7', 'Gel', 1, 100)]),
      [m('2026-10', 'p:7', 'Gel', 7, 700), m('2026-11', 'p:7', 'Gel', 2, null)]);
  });

  it('fusionnerProduitsPeriode : jours lus par clé ⇒ un produit par clé fusionnée, jours avec ventes distincts, premier et dernier jour, somme > 0', () => {
    const j = (jour: string, cle: string, titre: string, quantite: number, ca: number | null, cout: number | null) => ({ jour, cle, titre, quantite, caCentimes: ca, coutCentimes: cout });
    const r = fusionnerProduitsPeriode([
      j('2026-11-01', 'p:7', 'Gel', 2, 200, 50), j('2026-11-01', 't:gel', 'Gel', 1, 100, 20), j('2026-11-03', 'p:7', 'GEL', 1, 100, 30),
      j('2026-11-02', 't:autre', 'Autre', 1, 10, null), j('2026-11-02', 'p:8', 'Zéro', 0, 0, 0),
    ]);
    assert.deepEqual(r, [
      { cle: 'p:7', titre: 'GEL', quantite: 4, caCentimes: 400, coutCentimes: 100, joursAvecVentes: 2, premierJour: '2026-11-01', dernierJour: '2026-11-03' },
      { cle: 't:autre', titre: 'Autre', quantite: 1, caCentimes: 10, coutCentimes: null, joursAvecVentes: 1, premierJour: '2026-11-02', dernierJour: '2026-11-02' },
    ]);
  });
});

// Interrupteur RGPD du détail par commande (finalité « pilotage commercial » non validée par Brow.X) : une seule fonction pure décide, la valeur exacte « oui » seule.
describe('detailAutorise (VENTES_DETAIL)', () => {
  it('la valeur exacte « oui » autorise ; absente ou toute autre valeur coupe (GM1 casse acceptée, GM2 espaces rognés, GM3 toute valeur présente, GM13 absente = ouvert)', () => {
    assert.equal(detailAutorise({ VENTES_DETAIL: 'oui' }), true);
    assert.equal(detailAutorise({}), false, 'absente : coupé');
    assert.equal(detailAutorise({ VENTES_DETAIL: undefined }), false);
    for (const v of ['Oui', 'OUI', 'oUi', 'true', 'TRUE', '1', 'yes', 'on', 'non', '', ' oui', 'oui ', 'oui\n', ' ', 'o', 'ouI', 'ou', 'oui oui']) {
      assert.equal(detailAutorise({ VENTES_DETAIL: v }), false, JSON.stringify(v));
    }
  });

  it('ne lit que la variable VENTES_DETAIL de l\'environnement donné (une autre clé « oui » ne l\'ouvre pas)', () => {
    assert.equal(detailAutorise({ AUTRE: 'oui', VENTES_DETAILS: 'oui' }), false);
  });
});
