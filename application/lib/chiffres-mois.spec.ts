// « Par mois » (lib/chiffres-mois.ts) : agrégat mensuel contre la formule de marge existante, taux de TVA, anomalies et feuilles du rapport. Aucune base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { anomaliesDe, feuillesRapportTva, groupeDeTaux, lignesParMois, tauxImplicite } from './chiffres-mois.ts';
import type { CommandeTva } from './chiffres-mois.ts';
import { agregerPlage } from './chiffres-ventes.ts';
import { jourHisto } from './chiffres-ventes-jeux.ts';
import { joursDe } from '../../store/ventes-calcul.ts';

const MAINT = new Date('2026-12-15T08:00:00Z');
const cmd = (c: Partial<CommandeTva> = {}): CommandeTva => ({ jour: '2026-11-03', totalCentimes: 12000, taxeCentimes: 2000, rembourseCentimes: 0, devise: 'EUR', taxesIncluses: true, ...c });

describe('lignes par mois', () => {
  const jours = joursDe('2025-12-01', '2026-12-10').map((j) => jourHisto(j, { taxeCentimes: 1000, rembourseCentimes: 500 }));
  const l = lignesParMois(jours, '2026-12-10', MAINT);
  it('13 mois, le plus récent d\'abord, le dernier en cours ; somme et marge = agregerPlage', () => {
    assert.equal(l.length, 13);
    assert.equal(l[0]!.mois, '2026-12'); assert.equal(l[0]!.etat, 'en_cours'); assert.equal(l[12]!.mois, '2025-12');
    const nov = agregerPlage(jours, { de: '2026-11-01', a: '2026-11-30' }, MAINT);
    assert.equal(l[1]!.etat, 'complet'); assert.equal(l[1]!.taxeCentimes, 30 * 1000); assert.equal(l[1]!.margeCentimes, nov.margeCentimes);
    assert.equal(l[1]!.rembourseCentimes, 15000); assert.equal(l[1]!.tauxMarge, nov.tauxMarge);
  });
  it('valeur inconnue = null (jamais 0) ; couverture < 95 % : marge null', () => {
    const j2 = jours.map((j) => (j.jour === '2026-11-05' ? { ...j, taxeCentimes: null } : j.jour.startsWith('2026-10') ? { ...j, caSansCoutCentimes: 50_000 } : j));
    const m = lignesParMois(j2, '2026-12-10', MAINT);
    assert.equal(m[1]!.taxeCentimes, null);
    assert.equal(m[2]!.margeCentimes, null); assert.ok(m[2]!.ventesCentimes !== null);
  });
  it('mois absent : tout null', () => {
    const a = lignesParMois(jours, '2026-12-10', MAINT);
    const vide = lignesParMois([], '2026-12-10', MAINT);
    assert.equal(a.length, vide.length); assert.equal(vide[0]!.etat, 'absent'); assert.equal(vide[0]!.ventesCentimes, null);
  });
});

describe('taux et anomalies', () => {
  it('taux implicite : taxes incluses ou non', () => {
    assert.equal(tauxImplicite(cmd()), 0.2);
    assert.equal(tauxImplicite(cmd({ taxesIncluses: false, totalCentimes: 10000 })), 0.2);
    assert.equal(tauxImplicite(cmd({ taxesIncluses: null })), null);
  });
  it('regroupement à ±0,6 point', () => {
    assert.equal(groupeDeTaux(0.2055), 3); assert.equal(groupeDeTaux(0.2061), 'autre'); assert.equal(groupeDeTaux(0.0545), 1); assert.equal(groupeDeTaux(null), 'illisible');
  });
  it('anomalies : taxe nulle, devise, taux autre, remboursé > total, illisible', () => {
    const m = (c: CommandeTva) => anomaliesDe([c]).map((a) => a.motif).join('|');
    assert.match(m(cmd({ taxeCentimes: 0 })), /Taxe nulle/);
    assert.match(m(cmd({ devise: 'USD' })), /Devise autre que EUR \(USD\)/);
    assert.match(m(cmd({ taxeCentimes: 1000 })), /Taux hors/);
    assert.match(m(cmd({ rembourseCentimes: 13000 })), /Remboursé supérieur/);
    assert.match(m(cmd({ totalCentimes: null })), /illisible/);
    assert.equal(m(cmd()), '');
    // taux réels : 21 % en Belgique est normal, 21 % en France ne l'est pas ; hors UE une taxe nulle est normale
    assert.equal(m(cmd({ pays: 'BE', taxes: [{ taux: 21, centimes: 2083 }], taxeCentimes: 2083 })), '');
    assert.match(m(cmd({ pays: 'FR', taxes: [{ taux: 21, centimes: 2083 }], taxeCentimes: 2083 })), /Taux inattendu en France/);
    assert.equal(m(cmd({ pays: 'CH', taxeCentimes: 0, taxes: [{ taux: 0, centimes: 0 }] })), '');
    assert.match(m(cmd({ pays: 'DE', taxeCentimes: 0 })), /livrée dans l'UE \(DE\)/);
  });
});

describe('feuilles du rapport', () => {
  const jours = joursDe('2026-11-01', '2026-11-30').map((j) => jourHisto(j));
  const ligne = lignesParMois(jours, '2026-11-30', MAINT)[0]!;
  const f = (commandes: CommandeTva[]) => feuillesRapportTva({ mois: '2026-11', ligne, commandes, joursDuMois: 30, joursAvecDetail: 30 });
  it('cinq feuilles, pays non relevé tant qu\'aucune commande n\'a de pays, aucune clé de cliente', () => {
    const s = f([cmd(), cmd({ taxeCentimes: 1000 })]);
    assert.deepEqual(s.map((x) => x.nom), ['Résumé', 'Par taux', 'Par pays et taux', 'Commandes', 'Anomalies']);
    assert.match(String(s[0]!.lignes[0]![0]), /Pays : pas encore relevé/);
    assert.equal(s[3]!.lignes[1]![1], 'non relevé');
    assert.equal(s[1]!.lignes.find((r) => r[0] === '20 %')![1], 1);
    assert.doesNotMatch(JSON.stringify(s), /client|cle/i);
  });
  it('pays et taux réels (taxes jsonb) : plusieurs taux répartis par taux, ligne Pays retirée', () => {
    const s = f([cmd({ pays: 'fr', taxes: [{ taux: 20, centimes: 1000 }, { taux: 5.5, centimes: 100 }], taxeCentimes: 1100 })]);
    assert.doesNotMatch(String(s[0]!.lignes[0]![0]), /Pays : pas/);
    const rangs = s[2]!.lignes.slice(1).map((r) => `${r[0]}|${r[1]}|${r[2]}`);
    assert.deepEqual(rangs, ['FR|5,5 %|1', 'FR|20 %|1']);
    assert.equal(s[3]!.lignes[1]![5], '20 % + 5,5 %');
  });
});
