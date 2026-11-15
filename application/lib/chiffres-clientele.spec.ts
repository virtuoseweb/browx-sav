// Lot P : clientèle. Un jeu à solution connue (calculé à la main), l'identité exacte sur 1 000 tirages à graine fixe, les cas limites.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyserClientele, repartitionNouvelles } from './chiffres-clientele.ts';
import type { CommandeHisto, MoisClientele } from './chiffres-clientele.ts';
import { commandesAleatoires, moisDepuis } from './chiffres-produits-jeux.ts';

// miroir de application/lib/chiffres-prevision.ts (lot V), §F.3 : MoisClientele doit lui être assignable (sous-ensemble structurel)
interface ClienteleMois { mois: string; acquises: number; sorties: number; reactivees: number; actives12: number }
const assignable = (m: MoisClientele[]): ClienteleMois[] => m;

let refSuivante = 1;
const cmd = (jour: string, client: string | null, total: number | null, devise: string | null = 'EUR'): CommandeHisto =>
  ({ ref: refSuivante++, jour, creeeLe: new Date(`${jour}T10:00:00Z`), clientCle: client, totalCentimes: total, remisesCentimes: null, portCentimes: null, taxeCentimes: null, rembourseCentimes: null, devise });

// c1 : 2024-10, 2025-03, 2026-05 ; c2 : 2024-10 ; c3 : 2024-11, 2025-11 ; c4 : 2025-01 ; une commande sans clé en 2025-01.
const jeu = (): CommandeHisto[] => {
  refSuivante = 1;
  return [
    cmd('2024-10-05', 'c1', 1000), cmd('2024-10-20', 'c2', 500), cmd('2024-11-15', 'c3', 1500), cmd('2025-01-10', 'c4', 700), cmd('2025-01-25', null, 900),
    cmd('2025-03-10', 'c1', 2000), cmd('2025-11-20', 'c3', 2500), cmd('2026-05-02', 'c1', 3000),
  ];
};
const O = { premierJourDetail: '2024-10-22' as string | null, premierMois: '2024-10', dernierMois: '2026-06', dernierJour: '2026-06-30' };
const mois = (r: { mois: MoisClientele[] }, m: string): MoisClientele => r.mois.find((x) => x.mois === m)!;
const resume = (x: MoisClientele): number[] => [x.acquises, x.sorties, x.reactivees, x.actives12, x.solde];

describe('clientèle : jeu à solution connue', () => {
  const r = analyserClientele(jeu(), O);

  it('un mois par mois de 2024-10 à 2026-06 ; couverture complète si le détail remonte à la première commande', () => {
    assert.equal(r.mois.length, 21);
    assert.equal(r.mois[0]!.mois, '2024-10');
    assert.equal(r.mois.at(-1)!.mois, '2026-06');
    assert.equal(r.couvertureComplete, true);
    assert.equal(analyserClientele(jeu(), { ...O, premierJourDetail: '2024-10-23' }).couvertureComplete, false);
    assert.equal(analyserClientele(jeu(), { ...O, premierJourDetail: null }).couvertureComplete, false);
  });

  it('acquises, sorties, réactivées, actives sur 12 mois, solde : [acquises, sorties, réactivées, actives, solde]', () => {
    assert.deepEqual(resume(mois(r, '2024-10')), [2, 0, 0, 2, 2]);
    assert.deepEqual(resume(mois(r, '2024-11')), [1, 0, 0, 3, 1]);
    assert.deepEqual(resume(mois(r, '2024-12')), [0, 0, 0, 3, 0]);
    assert.deepEqual(resume(mois(r, '2025-01')), [1, 0, 0, 4, 1], 'la commande sans clé n\'est pas une acquise');
    assert.deepEqual(resume(mois(r, '2025-09')), [0, 0, 0, 4, 0]);
    assert.deepEqual(resume(mois(r, '2025-10')), [0, 1, 0, 3, -1], 'c2 : 12 mois sans commande');
    assert.deepEqual(resume(mois(r, '2025-12')), [0, 0, 0, 3, 0]);
    assert.deepEqual(resume(mois(r, '2026-01')), [0, 1, 0, 2, -1], 'c4');
    assert.deepEqual(resume(mois(r, '2026-03')), [0, 1, 0, 1, -1], 'c1');
    assert.deepEqual(resume(mois(r, '2026-05')), [0, 0, 1, 2, 1], 'c1 revient');
    assert.deepEqual(resume(mois(r, '2026-06')), [0, 0, 0, 2, 0]);
  });

  it('perdues : null avant 12 mois révolus, puis les clientes sans commande depuis plus de 12 mois', () => {
    assert.equal(mois(r, '2025-09').perdues, null);
    assert.equal(mois(r, '2024-10').perdues, null);
    assert.equal(mois(r, '2025-10').perdues, 1);
    assert.equal(mois(r, '2026-01').perdues, 2);
    assert.equal(mois(r, '2026-03').perdues, 3);
    assert.equal(mois(r, '2026-05').perdues, 2);
  });

  it('commandes nouvelles et récurrentes par mois, commandes sans compte, ventes et part des nouvelles', () => {
    const jan = mois(r, '2025-01');
    assert.deepEqual([jan.commandesNouvelles, jan.commandesRecurrentes, jan.commandesSansCompte, jan.ventesNouvellesCentimes, jan.ventesRecurrentesCentimes, jan.partNouvelles], [1, 0, 1, 700, 0, 1]);
    const mars = mois(r, '2025-03');
    assert.deepEqual([mars.commandesNouvelles, mars.commandesRecurrentes, mars.ventesRecurrentesCentimes, mars.partNouvelles], [0, 1, 2000, 0]);
    const vide = mois(r, '2024-12');
    assert.deepEqual([vide.commandesNouvelles, vide.commandesRecurrentes, vide.partNouvelles, vide.ventesNouvellesCentimes], [0, 0, null, 0]);
  });

  it('valeur d\'une cliente : somme des commandes de chaque cliente, moyenne, médiane, première année, commandes par cliente', () => {
    assert.deepEqual(r.valeurVie, { clientes: 4, moyenneCentimes: 2800, medianeCentimes: 2350, clientes12Mois: 4, moyenne12MoisCentimes: 1425, commandesParCliente: 1.75, excluesTotalNul: 0, clientesSansMontant: 0 });
    const nul = jeu(); nul[6] = { ...nul[6]!, totalCentimes: null }; // la seconde commande de c3
    const v = analyserClientele(nul, O).valeurVie;
    assert.deepEqual([v.moyenneCentimes, v.excluesTotalNul, v.commandesParCliente], [2175, 1, 1.75], 'la commande reste comptée, son montant inconnu est exclu des sommes');
  });

  it('valeur à 12 mois : seulement les clientes dont la première commande a 12 mois au moins', () => {
    const v = analyserClientele([...jeu(), cmd('2026-03-01', 'c9', 100000)], O).valeurVie;
    assert.equal(v.clientes, 5);
    assert.equal(v.clientes12Mois, 4, 'c9 est trop récente');
    assert.equal(v.moyenne12MoisCentimes, 1425);
  });

  it('cohortes : part de la cohorte qui commande le mois k, cumul depuis k = 1, mois non écoulés à null, petites cohortes marquées', () => {
    const c = r.cohortes;
    const oct = c.find((x) => x.mois === '2024-10')!;
    assert.deepEqual([oct.taille, oct.petite, oct.actifs.length, oct.cumul.length], [2, true, 21, 21]);
    assert.deepEqual([oct.actifs[0], oct.actifs[1], oct.actifs[5], oct.actifs[19], oct.actifs[20]], [1, 0, 0.5, 0.5, 0]);
    assert.deepEqual([oct.cumul[0], oct.cumul[4], oct.cumul[5], oct.cumul[20]], [0, 0, 0.5, 0.5]);
    const mai = c.find((x) => x.mois === '2026-05')!;
    assert.equal(mai.taille, 0);
    assert.ok(mai.actifs.every((x) => x === null) && mai.cumul.every((x) => x === null), 'cohorte vide : aucune part');
    const nov = c.find((x) => x.mois === '2024-11')!;
    assert.deepEqual([nov.taille, nov.actifs[12], nov.cumul[12], nov.actifs[19], nov.actifs[20], nov.actifs.length], [1, 1, 1, 0, null, 21], 'cohorte de novembre 2024 : 20 mois écoulés, le dernier k est null');
    assert.equal(assignable(r.mois).length, 21);
  });

  it('mois en cours : ni sortie ni perte calculée dessus, les acquises et réactivées comptent, l\'identité tient', () => {
    const partiel = analyserClientele([...jeu(), cmd('2026-06-10', 'c7', 800)], { ...O, dernierJour: '2026-06-15' });
    const juin = mois(partiel, '2026-06');
    assert.deepEqual([juin.acquises, juin.sorties, juin.perdues, juin.actives12], [1, 0, null, 3]);
    assert.equal(juin.actives12 - mois(partiel, '2026-05').actives12, juin.acquises + juin.reactivees - juin.sorties);
    const juinCohorte = partiel.cohortes.find((x) => x.mois === '2026-06')!;
    assert.deepEqual([juinCohorte.taille, juinCohorte.actifs[0]], [1, null], 'le mois partiel n\'est pas écoulé');
    const oct = partiel.cohortes.find((x) => x.mois === '2024-10')!;
    assert.deepEqual([oct.actifs[19], oct.actifs[20]], [0.5, null]);
  });
  it('mois en cours (une cliente atteint ses 12 mois sans commande pendant le mois partiel) : elle reste active, aucune sortie, aucune perte', () => {
    refSuivante = 1;
    const c = [cmd('2025-06-10', 'x1', 1000), cmd('2025-06-20', 'x2', 500)];
    const base = { premierJourDetail: '2024-10-22' as string | null, premierMois: '2025-06', dernierMois: '2026-06' };
    const partiel = analyserClientele(c, { ...base, dernierJour: '2026-06-15' });
    const juin = mois(partiel, '2026-06');
    assert.deepEqual([juin.enCours, juin.sorties, juin.perdues, juin.actives12], [true, 0, null, 2], 'partiel : 12 mois sans commande n\'est pas encore constaté');
    assert.equal(mois(partiel, '2026-05').enCours, false);
    assert.equal(partiel.mois.filter((m) => m.enCours).length, 1, 'un seul mois en cours : le dernier');
    const entier = analyserClientele(c, { ...base, dernierJour: '2026-06-30' });
    const juinEntier = mois(entier, '2026-06');
    assert.deepEqual([juinEntier.enCours, juinEntier.sorties, juinEntier.perdues, juinEntier.actives12], [false, 2, 2, 0], 'dernier jour du mois lu : le mois est clos, les deux clientes sortent');
  });

  it('un dernier mois postérieur au mois du dernier jour lu n\'est jamais calculé comme un mois clos : la série s\'arrête au mois du dernier jour', () => {
    refSuivante = 1;
    const c = [cmd('2025-01-10', 'x1', 1000)];
    const r = analyserClientele(c, { premierJourDetail: '2024-10-22', premierMois: '2025-01', dernierMois: '2026-03', dernierJour: '2025-10-31' });
    assert.equal(r.mois.at(-1)!.mois, '2025-10');
    assert.equal(r.mois.length, 10);
    assert.equal(r.mois.at(-1)!.enCours, false, '31 octobre lu : octobre est entier');
    assert.ok(r.cohortes.every((x) => x.actifs.length === 10), 'les cohortes suivent la même série');
    const futur = analyserClientele(c, { premierJourDetail: '2024-10-22', premierMois: '2025-11', dernierMois: '2026-03', dernierJour: '2025-10-31' });
    assert.deepEqual(futur.mois, [], 'une série entièrement à venir : aucun mois');
  });

  it('valeur d\'une cliente : sans aucun montant connu, elle sort de la moyenne et de la médiane (comptée à part), jamais comptée pour 0', () => {
    refSuivante = 1;
    const c = [cmd('2025-01-05', 'a', 10_000), cmd('2025-01-06', 'b', null), cmd('2025-01-07', 'c', 30_000)];
    const v = analyserClientele(c, { premierJourDetail: '2024-10-22', premierMois: '2025-01', dernierMois: '2025-01', dernierJour: '2025-01-31' }).valeurVie;
    assert.deepEqual([v.clientes, v.clientesSansMontant, v.moyenneCentimes, v.medianeCentimes, v.excluesTotalNul], [3, 1, 20_000, 20_000, 1]);
    const seule = analyserClientele([cmd('2025-01-06', 'b', null)], { premierJourDetail: '2024-10-22', premierMois: '2025-01', dernierMois: '2025-01', dernierJour: '2025-01-31' }).valeurVie;
    assert.deepEqual([seule.clientes, seule.clientesSansMontant, seule.moyenneCentimes, seule.medianeCentimes], [1, 1, null, null], 'aucun montant connu : inconnu, pas zéro');
  });

  it('commandes sans montant d\'un mois : comptées à part, leur montant exclu de la somme du mois', () => {
    refSuivante = 1;
    const c = [cmd('2025-01-05', 'a', 10_000), cmd('2025-01-06', 'b', null), cmd('2025-01-08', 'a', null)];
    const r = analyserClientele(c, { premierJourDetail: '2024-10-22', premierMois: '2025-01', dernierMois: '2025-02', dernierJour: '2025-02-28' });
    assert.deepEqual([mois(r, '2025-01').excluesTotalNul, mois(r, '2025-01').ventesNouvellesCentimes, mois(r, '2025-01').commandesRecurrentes], [2, 10_000, 1]);
    assert.equal(mois(r, '2025-02').excluesTotalNul, 0);
  });

  it('valeur à 12 mois : la 1re commande a 365 jours au moins (le 365e jour compte, le 366e non) et seuls les 365 premiers jours sont sommés', () => {
    refSuivante = 1;
    const o = { premierJourDetail: '2024-10-22' as string | null, premierMois: '2025-01', dernierMois: '2026-06', dernierJour: '2026-06-30' };
    // première commande le 2025-06-30 : un an avant le 2026-06-30, incluse ; le 2025-07-01 : exclue
    const v = (premiere: string) => analyserClientele([cmd(premiere, 'a', 100)], o).valeurVie;
    assert.deepEqual([v('2025-06-30').clientes12Mois, v('2025-06-30').moyenne12MoisCentimes], [1, 100]);
    assert.deepEqual([v('2025-07-01').clientes12Mois, v('2025-07-01').moyenne12MoisCentimes], [0, null]);
    // sommes : le jour 364 (2025-12-31) est dans les 365 premiers jours, le jour 365 (2026-01-01) n'y est pas
    const c = [cmd('2025-01-01', 'a', 1000), cmd('2025-12-31', 'a', 500), cmd('2026-01-01', 'a', 700)];
    assert.equal(analyserClientele(c, o).valeurVie.moyenne12MoisCentimes, 1500);
  });
});

describe('clientèle : identité et cas limites', () => {
  it('identité exacte sur 1 000 tirages : actives(M) − actives(M−1) = acquises + réactivées − sorties, à chaque mois', () => {
    for (let graine = 1; graine <= 1000; graine++) {
      const n = 14 + (graine % 17);
      const fin = moisDepuis('2024-10', n - 1);
      const commandes = commandesAleatoires(graine, { clientes: 12, mois: n, premierMois: '2024-10', commandesMax: 4 });
      const r = analyserClientele(commandes, { premierJourDetail: '2024-10-01', premierMois: '2024-10', dernierMois: fin, dernierJour: `${fin}-28` });
      let avant = 0;
      for (const m of r.mois) {
        assert.equal(m.actives12 - avant, m.acquises + m.reactivees - m.sorties, `graine ${graine}, mois ${m.mois}`);
        avant = m.actives12;
      }
    }
  });

  it('les acquisitions sur tout l\'historique égalent le nombre de clientes ; les commandes sans clé ne sont jamais classées', () => {
    const commandes = commandesAleatoires(7, { clientes: 30, mois: 20, premierMois: '2024-10', commandesMax: 3 });
    const r = analyserClientele(commandes, { premierJourDetail: '2024-10-01', premierMois: '2024-10', dernierMois: moisDepuis('2024-10', 19), dernierJour: `${moisDepuis('2024-10', 19)}-28` });
    assert.equal(r.mois.reduce((s, m) => s + m.acquises, 0), new Set(commandes.map((c) => c.clientCle).filter((c) => c !== null)).size);
    assert.equal(r.mois.reduce((s, m) => s + m.commandesSansCompte, 0), commandes.filter((c) => c.clientCle === null).length);
    assert.equal(r.mois.reduce((s, m) => s + m.commandesNouvelles + m.commandesRecurrentes, 0), commandes.filter((c) => c.clientCle !== null).length);
  });

  it('aucune commande : mois à zéro, aucune cliente, aucune moyenne inventée', () => {
    const r = analyserClientele([], { premierJourDetail: null, premierMois: '2025-01', dernierMois: '2025-03', dernierJour: '2025-03-31' });
    assert.equal(r.mois.length, 3);
    assert.deepEqual(r.valeurVie, { clientes: 0, moyenneCentimes: null, medianeCentimes: null, clientes12Mois: 0, moyenne12MoisCentimes: null, commandesParCliente: null, excluesTotalNul: 0, clientesSansMontant: 0 });
    assert.deepEqual(resume(r.mois[0]!), [0, 0, 0, 0, 0]);
  });

  it('deux devises dans une même somme : montant inconnu, jamais une addition mélangée', () => {
    refSuivante = 1;
    const r = analyserClientele([cmd('2025-01-05', 'a', 1000, 'EUR'), cmd('2025-01-06', 'b', 1000, 'USD')], { premierJourDetail: '2024-10-01', premierMois: '2025-01', dernierMois: '2025-01', dernierJour: '2025-01-31' });
    assert.equal(r.mois[0]!.ventesNouvellesCentimes, null);
    assert.equal(r.valeurVie.moyenneCentimes, null);
  });
});

describe('répartition nouvelles et récurrentes d\'une plage', () => {
  it('le rang d\'une commande se lit sur tout l\'historique, pas sur la plage ; sans clé : à part', () => {
    const r = repartitionNouvelles(jeu(), { de: '2025-01-01', a: '2025-03-31' });
    assert.deepEqual(r, { nouvelles: 1, recurrentes: 1, sansCompte: 1, ventesNouvellesCentimes: 700, ventesRecurrentesCentimes: 2000, partNouvelles: 0.5 });
  });
  it('plage vide : zéros, part inconnue ; un montant inconnu est exclu de la somme (jamais compté pour 0)', () => {
    assert.deepEqual(repartitionNouvelles(jeu(), { de: '2030-01-01', a: '2030-01-31' }), { nouvelles: 0, recurrentes: 0, sansCompte: 0, ventesNouvellesCentimes: 0, ventesRecurrentesCentimes: 0, partNouvelles: null });
    refSuivante = 1;
    const c = [cmd('2025-01-05', 'a', null), cmd('2025-01-06', 'b', 500)];
    const r = repartitionNouvelles(c, { de: '2025-01-01', a: '2025-01-31' });
    assert.deepEqual([r.nouvelles, r.ventesNouvellesCentimes], [2, 500], 'une commande sans montant est exclue de la somme');
  });
});
