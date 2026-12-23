import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FLUX } from '../store/db.ts';
import type { AlerteLue, EtatDisjoncteur, NouvelleAlerte } from '../store/db.ts';
import { diffuserAlertes } from './actions.ts';
import type { DepotDiffusion, OutilsDiffusion } from './actions.ts';
import {
  MIN_DOSSIERS_EN_CAUSE, MIN_DOSSIERS_GLOBAL, PASSAGES_ECHEC_CONSECUTIFS, SEUIL_DESACCORD_AB_PCT, SEUIL_PREUVES_INVALIDES_PCT, appliquerCommande, casIsoles, controleAvantEnvoi, controlerDisjoncteur, controlesDeFin, depasse,
  desaccordAB, echecsConsecutifs, evaluer, lireCommande, passageEnEchecClassifieur, planifier, preuvesInvalides,
} from './disjoncteur.ts';
import type { DepotDisjoncteur, LigneDecision, PassageLu } from './disjoncteur.ts';
import { executerDusSousControle } from './passage.ts';
import * as passageModule from './passage.ts';

const MAINTENANT = new Date('2026-11-12T15:00:00Z');
const H = 3_600_000;

// Ligne de décision : A et B ont répondu et concordent, sauf indication ; flux_1 par défaut ; un dossier neuf par ligne.
let dossierSuivant = 1;
const ligne = (o: Partial<LigneDecision> = {}): LigneDecision => ({
  route: 'flux_1_A2', codeMessage: 'T3', motif: 'colisee_en_attente', intentionA: 'suivi_colis', intentionB: 'suivi_colis', tokensEntree: 100, dossierId: dossierSuivant++, ...o,
});
const desaccord = (o: Partial<LigneDecision> = {}): LigneDecision => ligne({ intentionB: 'retractation', ...o });
const preuve = (o: Partial<LigneDecision> = {}): LigneDecision => ligne({ route: 'exception', codeMessage: null, motif: 'preuve_invalide', ...o });
const fois = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);

const passage = (id: number, statut: PassageLu['statut'], comptes: Record<string, number> | null = {}, erreur: string | null = null): PassageLu => (
  { id, debut: new Date(MAINTENANT.getTime() - (10 - id) * H), statut, comptes, erreur }
);
const SAIN: PassageLu[] = [passage(2, 'reussi'), passage(1, 'reussi')];
const EN_PANNE = (id: number): PassageLu => passage(id, 'echec', { echec_classifieur_A_api: 1 });

// Dépôt en mémoire : mêmes effets que changerDisjoncteur (réglage et alerte d'un coup) ; `lignes` et `passages` filtrés par la fenêtre.
// `fermetures` : réouvertures journalisées (flux null = globale) ; `lignesDepuis` : décisions selon le début de fenêtre.
interface Fermeture { flux: string | null; le: Date }
function depotDeTest(o: {
  lignes?: LigneDecision[]; passages?: PassageLu[]; etats?: Record<string, EtatDisjoncteur>; fermeLe?: Date | null; fermetures?: Fermeture[];
  lignesDepuis?: (depuis: Date) => LigneDecision[]; alerterEchoue?: boolean;
} = {}) {
  const etats: Record<string, EtatDisjoncteur> = Object.fromEntries(FLUX.map((f) => [f, o.etats?.[f] ?? 'ferme']));
  const alertes: NouvelleAlerte[] = [];
  const fenetres: Date[] = [];
  const lectures = { passages: 0 };
  const fermetures: Fermeture[] = [...(o.fermetures ?? []), ...(o.fermeLe ? [{ flux: null, le: o.fermeLe }] : [])];
  const depot: DepotDisjoncteur = {
    async decisionsDepuis(depuis) {
      fenetres.push(depuis);
      return o.lignesDepuis?.(depuis) ?? o.lignes ?? [];
    },
    async passagesDepuis(depuis) {
      lectures.passages++;
      return (o.passages ?? SAIN).filter((p) => p.debut >= depuis).sort((a, b) => b.id - a.id);
    },
    async etats() {
      return { ...etats };
    },
    // Même sémantique que requeteDerniereFermeture : null = globale seule ; un flux = la sienne ou la globale.
    async derniereFermeture(flux) {
      const dates = fermetures.filter((f) => f.flux === null || f.flux === flux).map((f) => f.le.getTime());
      return dates.length === 0 ? null : new Date(Math.max(...dates));
    },
    async alerter(a) {
      if (o.alerterEchoue) throw new Error('base indisponible');
      alertes.push(a);
    },
    async changer(flux, etat, a) {
      for (const f of flux) etats[f] = etat;
      alertes.push(...a);
    },
  };
  return { depot, etats, alertes, fenetres, lectures };
}

const ouverts = (etats: Record<string, EtatDisjoncteur>): string[] => FLUX.filter((f) => etats[f] === 'ouvert');

describe('seuils de départ de §8.4 (constantes nommées)', () => {
  it('valeurs de départ', () => {
    assert.equal(SEUIL_DESACCORD_AB_PCT, 35);
    assert.equal(SEUIL_PREUVES_INVALIDES_PCT, 3);
    assert.equal(PASSAGES_ECHEC_CONSECUTIFS, 2);
    assert.equal(MIN_DOSSIERS_EN_CAUSE, 3);
    assert.equal(MIN_DOSSIERS_GLOBAL, 10);
  });

  it('depasse : strictement au-dessus, jamais sur un dénominateur nul', () => {
    assert.equal(depasse(1, 4, 25), false); // 25 % pile
    assert.equal(depasse(2, 7, 25), true);
    assert.equal(depasse(3, 100, 3), false); // 3 % pile
    assert.equal(depasse(1, 33, 3), true);
    assert.equal(depasse(0, 0, 25), false);
    assert.equal(depasse(5, 0, 25), false);
  });
});

describe('A ≠ B > 35 % des dossiers sur 3 jours', () => {
  const global = (lignes: LigneDecision[]): boolean => evaluer({ lignes, passages: SAIN }).some((d) => d.critere === 'desaccord_ab' && d.portee === 'global');
  const horsFlux = (): LigneDecision => desaccord({ route: 'exception', codeMessage: null });

  it('compte les dossiers où A et B ont répondu, désaccord = intentions différentes', () => {
    const lignes = [...fois(3, desaccord), ...fois(5, ligne), ligne({ intentionA: null }), ligne({ intentionB: null }), ligne({ intentionA: null, intentionB: null })];
    assert.deepEqual(desaccordAB(lignes), { n: 3, total: 8 });
  });

  it('un dossier compte une fois, en désaccord dès qu\'un de ses messages l\'est ; une décision sans dossier compte pour elle-même', () => {
    assert.deepEqual(desaccordAB([desaccord({ dossierId: 762 }), desaccord({ dossierId: 762 }), ligne({ dossierId: 762 }), ligne()]), { n: 1, total: 2 });
    assert.deepEqual(desaccordAB([desaccord({ dossierId: null }), desaccord({ dossierId: null }), ligne({ dossierId: null })]), { n: 2, total: 3 });
    assert.deepEqual(preuvesInvalides([preuve({ dossierId: 9 }), preuve({ dossierId: 9 }), ligne()]), { n: 1, total: 2 });
  });

  // Production, 2026-12-21 09 h 54 : `desaccord_ab 2/3 > 25 %`, les deux désaccords venaient du dossier 762 ; le flux 1 est resté coupé deux jours.
  it('deux messages d\'un même dossier sur 3 décisions ne coupent plus le flux 1', async () => {
    const m = depotDeTest({ lignes: [desaccord({ dossierId: 762, codeMessage: 'T2', route: 'flux_1_C' }), desaccord({ dossierId: 762, codeMessage: 'T66', route: 'flux_1_C' }), ligne()] });
    assert.deepEqual(await controlerDisjoncteur(m.depot, MAINTENANT), []);
    assert.deepEqual(ouverts(m.etats), []);
  });

  it('pièce jointe non demandée : A et B lisent le texte pour la mesure, leur désaccord et leurs jetons ne comptent pas pour le service', () => {
    const piece = (): LigneDecision => desaccord({ motif: 'piece_jointe_inattendue' });
    assert.deepEqual(desaccordAB([...fois(3, piece), ...fois(5, ligne)]), { n: 0, total: 5 });
    assert.deepEqual(evaluer({ lignes: [...fois(6, piece), ...fois(4, ligne)], passages: SAIN }), []);
    assert.deepEqual(preuvesInvalides([preuve(), ...fois(4, () => ligne({ motif: 'piece_jointe_inattendue' })), ligne()]), { n: 1, total: 2 });
  });

  it('global : 4 sur 10 ouvrent, 4 sur 9 (trop peu de dossiers) et 7 sur 20 (35 % pile) non ; alerte visible sous le plancher', () => {
    assert.equal(global([...fois(4, horsFlux), ...fois(6, ligne)]), true);
    assert.equal(global([...fois(4, horsFlux), ...fois(5, ligne)]), false);
    assert.equal(global([...fois(7, horsFlux), ...fois(13, ligne)]), false);
    assert.equal(global([...fois(8, horsFlux), ...fois(12, ligne)]), true);
    assert.deepEqual(casIsoles([...fois(4, horsFlux), ...fois(5, ligne)]), ['desaccord_ab 4/9 dossiers : trop peu de cas (minimum 3 sur 10), disjoncteur non ouvert']);
    assert.deepEqual(casIsoles([...fois(4, horsFlux), ...fois(6, ligne)]), []);
  });

  it('taux extrême (plus de 60 %) : 9 sur 9 et 3 sur 4 ouvrent sous le plancher de 10 dossiers ; 3 sur 5 (60 % pile) et 2 sur 2 (trop peu en cause) non', () => {
    assert.equal(global(fois(9, horsFlux)), true);
    assert.equal(global([...fois(3, horsFlux), ligne()]), true);
    assert.equal(global([...fois(3, horsFlux), ...fois(2, ligne)]), false);
    assert.equal(global(fois(2, horsFlux)), false);
    assert.deepEqual(casIsoles(fois(9, horsFlux)), []);
  });

  it('par flux : 3 dossiers en désaccord sur 4 ouvrent, 2 sur 3 non', () => {
    const flux1 = (lignes: LigneDecision[]): boolean => evaluer({ lignes, passages: SAIN }).some((d) => d.portee === 'flux_1');
    assert.equal(flux1([...fois(3, desaccord), ligne()]), true);
    assert.equal(flux1([...fois(2, desaccord), ligne()]), false);
  });
});

describe('preuves invalides > 3 % des dossiers', () => {
  it('le dénominateur est l\'ensemble des dossiers qui ont appelé les classifieurs (tokens écrits)', () => {
    const lignes = [preuve(), ...fois(2, ligne), ligne({ tokensEntree: null }), preuve({ tokensEntree: null })];
    assert.deepEqual(preuvesInvalides(lignes), { n: 1, total: 3 });
  });

  const ouvre = (lignes: LigneDecision[]): boolean => evaluer({ lignes, passages: SAIN }).some((d) => d.critere === 'preuves_invalides');
  it('3 sur 99 déclenchent (3,03 %), 3 sur 100 non : le taux reste strictement au-dessus du seuil', () => {
    assert.equal(ouvre([...fois(3, preuve), ...fois(96, ligne)]), true);
    assert.equal(ouvre([...fois(3, preuve), ...fois(97, ligne)]), false);
  });

  // Production, 2026-11-17 et 2026-11-25 : 1 preuve invalide sur 21 puis sur 15 ouvrait tous les flux.
  it('1 ou 2 sur 15 n\'ouvrent pas (au-dessus du seuil, trop peu de cas), 3 sur 15 ouvrent', () => {
    assert.equal(ouvre([preuve(), ...fois(14, ligne)]), false);
    assert.equal(ouvre([...fois(2, preuve), ...fois(13, ligne)]), false);
    assert.equal(ouvre([...fois(3, preuve), ...fois(12, ligne)]), true);
    assert.equal(depasse(2, 15, SEUIL_PREUVES_INVALIDES_PCT, MIN_DOSSIERS_EN_CAUSE), false);
    assert.equal(depasse(3, 15, SEUIL_PREUVES_INVALIDES_PCT, MIN_DOSSIERS_EN_CAUSE), true);
  });

  it('2 sur 15 restent une alerte visible, 1 sur 100 et 3 sur 15 n\'en font pas', () => {
    assert.deepEqual(casIsoles([...fois(2, preuve), ...fois(13, ligne)]), ['preuves_invalides 2/15 dossiers : trop peu de cas (minimum 3), disjoncteur non ouvert']);
    assert.deepEqual(casIsoles([preuve(), ...fois(99, ligne)]), []);
    assert.deepEqual(casIsoles([...fois(3, preuve), ...fois(12, ligne)]), []);
  });

  it('chemin du passage : 2 sur 15 laissent tous les flux fermés et écrivent l\'alerte sans ouverture ; 3 sur 15 ouvrent tous les flux', async () => {
    const deux = depotDeTest({ lignes: [...fois(2, preuve), ...fois(13, ligne)] });
    const journal: string[] = [];
    const { lignes, ok } = await controleAvantEnvoi(deux.depot, MAINTENANT, (l) => journal.push(l));
    assert.equal(ok, true);
    assert.deepEqual(deux.alertes, []);
    assert.ok(FLUX.every((f) => deux.etats[f] === 'ferme'));
    assert.deepEqual(lignes, ['Alerte sans ouverture : preuves_invalides 2/15 dossiers : trop peu de cas (minimum 3), disjoncteur non ouvert']);
    assert.deepEqual(journal, lignes);
    const trois = depotDeTest({ lignes: [...fois(3, preuve), ...fois(12, ligne)] });
    const r = await controleAvantEnvoi(trois.depot, MAINTENANT, () => {});
    assert.ok(FLUX.every((f) => trois.etats[f] === 'ouvert'));
    assert.match(r.lignes[0]!, /^Disjoncteur ouvert : tous les flux \(preuves_invalides 3\/15 dossiers > 3 % sur 3 j\)/);
  });
});

describe('2 passages consécutifs en échec API ou JSON invalide', () => {
  it('compte les echec_classifieur_{A,B}_{api,json_invalide}, la panne passagère et l\'arrêt classifieur_api ; pas un refus ni une lecture partielle', () => {
    assert.equal(passageEnEchecClassifieur({ comptes: { echec_classifieur_A_api: 1 }, erreur: null }), true);
    assert.equal(passageEnEchecClassifieur({ comptes: { echec_classifieur_B_json_invalide: 2 }, erreur: null }), true);
    assert.equal(passageEnEchecClassifieur({ comptes: { classification_reportee: 1 }, erreur: null }), true);
    assert.equal(passageEnEchecClassifieur({ comptes: null, erreur: 'ErreurArret:classifieur_api' }), true);
    assert.equal(passageEnEchecClassifieur({ comptes: { echec_classifieur_A_refus: 1 }, erreur: null }), false);
    assert.equal(passageEnEchecClassifieur({ comptes: { echec_classifieur_A_api: 0 }, erreur: null }), false);
    assert.equal(passageEnEchecClassifieur({ comptes: {}, erreur: 'lecture_partielle' }), false);
  });

  it('deux de suite déclenchent ; un seul, ou séparés par un succès, non ; un passage en cours est ignoré', () => {
    assert.equal(echecsConsecutifs([EN_PANNE(4), EN_PANNE(3)]), true);
    assert.equal(echecsConsecutifs([EN_PANNE(4)]), false);
    assert.equal(echecsConsecutifs([EN_PANNE(4), passage(3, 'reussi'), EN_PANNE(2)]), false);
    assert.equal(echecsConsecutifs([passage(5, 'en_cours', null), EN_PANNE(4), EN_PANNE(3)]), true);
    assert.equal(echecsConsecutifs([passage(5, 'en_cours', null), EN_PANNE(4)]), false);
  });

  it('le critère est global : tous les flux s\'ouvrent', () => {
    const d = evaluer({ lignes: [], passages: [EN_PANNE(4), EN_PANNE(3)] });
    assert.deepEqual(d.map((x) => [x.portee, x.critere]), [['global', 'echecs_classifieur']]);
  });
});

describe('ouverture globale ou par flux', () => {
  it('un désaccord confiné à flux_1 n\'ouvre que flux_1 (alerte du flux)', async () => {
    // flux_1 : 3 désaccords sur 4 ; flux_2 : 40 décisions concordantes : le taux global (3/44) reste sous le seuil.
    const lignes = [...fois(3, desaccord), ligne(), ...fois(40, () => ligne({ route: 'flux_2_A', codeMessage: 'T5' }))];
    const m = depotDeTest({ lignes });
    const faites = await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.deepEqual(ouverts(m.etats), ['flux_1']);
    assert.deepEqual(faites.map((o) => o.flux), [['flux_1']]);
    assert.equal(m.alertes.length, 1);
    assert.equal(m.alertes[0]!.type, 'disjoncteur_ouvert');
    assert.equal(m.alertes[0]!.flux, 'flux_1');
    assert.match(m.alertes[0]!.detail, /^desaccord_ab 3\/4 dossiers > 35 %/);
  });

  it('un désaccord global ouvre TOUS les flux (precision comprise) par une seule alerte sans flux', async () => {
    const lignes = [...fois(4, () => desaccord({ route: 'exception', codeMessage: null, motif: 'intentions_divergentes' })), ...fois(6, ligne)];
    const m = depotDeTest({ lignes });
    await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.deepEqual(ouverts(m.etats), [...FLUX]);
    assert.ok(FLUX.includes('precision'));
    assert.equal(m.alertes.length, 1);
    assert.equal(m.alertes[0]!.flux, null);
  });

  it('une panne du classifieur ouvre tout, sans lire de décision', async () => {
    const m = depotDeTest({ passages: [EN_PANNE(4), EN_PANNE(3)] });
    await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.deepEqual(ouverts(m.etats), [...FLUX]);
    assert.match(m.alertes[0]!.detail, /^echecs_classifieur 2 passages de suite/);
  });

  it('un flux déjà ouvert n\'alerte pas de nouveau ; seuls les flux encore fermés s\'ouvrent', async () => {
    const lignes = [...fois(4, () => desaccord({ route: 'exception', codeMessage: null })), ...fois(6, ligne)];
    const m = depotDeTest({ lignes, etats: { flux_1: 'ouvert' } });
    const faites = await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.deepEqual(faites[0]!.flux, FLUX.filter((f) => f !== 'flux_1'));
    const tout = depotDeTest({ lignes, etats: Object.fromEntries(FLUX.map((f) => [f, 'ouvert' as const])) });
    assert.deepEqual(await controlerDisjoncteur(tout.depot, MAINTENANT), []);
    assert.equal(tout.alertes.length, 0);
  });

  it('planifier : un critère global ouvre tout, le suivant n\'a plus rien à ouvrir', () => {
    const d = evaluer({ lignes: [...fois(4, desaccord), preuve(), ...fois(5, ligne)], passages: [EN_PANNE(4), EN_PANNE(3)] });
    const plan = planifier(d, Object.fromEntries(FLUX.map((f) => [f, 'ferme' as const])));
    assert.equal(plan.length, 1);
    assert.deepEqual(plan[0]!.flux, [...FLUX]);
  });

  it('rien en dessous des seuils', async () => {
    const m = depotDeTest({ lignes: [...fois(1, desaccord), ...fois(10, ligne)], passages: SAIN });
    assert.deepEqual(await controlerDisjoncteur(m.depot, MAINTENANT), []);
    assert.deepEqual(ouverts(m.etats), []);
    assert.equal(m.alertes.length, 0);
  });
});

describe('fenêtre de 3 jours, repartie de la dernière réouverture', () => {
  it('sans fermeture : 3 jours', async () => {
    const m = depotDeTest();
    await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.equal(m.fenetres[0]!.getTime(), MAINTENANT.getTime() - 3 * 24 * H);
  });

  it('une réouverture récente repart de son instant (les anciennes décisions ne rouvrent pas le flux)', async () => {
    const fermeLe = new Date(MAINTENANT.getTime() - 2 * H);
    const m = depotDeTest({ fermeLe });
    await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.equal(m.fenetres[0]!.getTime(), fermeLe.getTime());
    // et les passages en échec d'avant la réouverture sont écartés de même
    const p = depotDeTest({ fermeLe: new Date(MAINTENANT.getTime() - 5 * H), passages: [EN_PANNE(4), EN_PANNE(3)] }); // debut = -6 h, -7 h
    assert.deepEqual(await controlerDisjoncteur(p.depot, MAINTENANT), []);
  });

  it('une réouverture de plus de 3 jours ne raccourcit pas la fenêtre', async () => {
    const m = depotDeTest({ fermeLe: new Date(MAINTENANT.getTime() - 10 * 24 * H) });
    await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.equal(m.fenetres[0]!.getTime(), MAINTENANT.getTime() - 3 * 24 * H);
  });
});

describe('réouverture d\'un seul flux : seule sa fenêtre repart', () => {
  const RECENT = new Date(MAINTENANT.getTime() - 3 * H);
  // 3 jours : 100 décisions du flux 2 et 30 du flux 1, dont 2 en désaccord (6 %) ; depuis la réouverture : 10 décisions du flux 2, dont 4 en désaccord.
  const flux2 = (o: Partial<LigneDecision> = {}): LigneDecision => ligne({ route: 'flux_2', codeMessage: 'T3', ...o });
  const recentes = [...fois(6, flux2), ...fois(4, () => flux2({ intentionB: 'retractation' }))];
  const lignesDepuis = (depuis: Date): LigneDecision[] => (depuis >= RECENT ? recentes : [...fois(100, flux2), ...fois(28, ligne), ...fois(2, desaccord), ...recentes]);

  it('rouvrir flux_1 seul ne remet pas à zéro la fenêtre du global ni celle de flux_2 : le pic récent de flux_2 ne rouvre rien', async () => {
    const m = depotDeTest({ lignesDepuis, fermetures: [{ flux: 'flux_1', le: RECENT }] });
    assert.deepEqual(await controlerDisjoncteur(m.depot, MAINTENANT), []);
    assert.deepEqual(ouverts(m.etats), []);
    // La fenêtre globale reste de 3 jours ; flux_1 lit depuis sa réouverture, les autres flux depuis les 3 jours.
    assert.equal(m.fenetres[0]!.getTime(), MAINTENANT.getTime() - 3 * 24 * H);
    assert.ok(m.fenetres.some((d) => d.getTime() === RECENT.getTime()));
  });

  it('le flux rouvert repart de sa réouverture : ses anciens désaccords ne le rouvrent pas, ceux d\'un autre flux non rouvert comptent toujours', async () => {
    // 3 jours : 100 décisions du flux 2 saines, 10 du flux 1 dont 4 en désaccord (40 % sur le flux, 3,6 % en global).
    const anciennes = (depuis: Date): LigneDecision[] => (depuis >= RECENT ? [] : [...fois(100, () => flux2()), ...fois(4, desaccord), ...fois(6, ligne)]);
    const rouvert = depotDeTest({ lignesDepuis: anciennes, fermetures: [{ flux: 'flux_1', le: RECENT }] });
    assert.deepEqual(await controlerDisjoncteur(rouvert.depot, MAINTENANT), []);
    const nonRouvert = depotDeTest({ lignesDepuis: anciennes, fermetures: [{ flux: 'flux_2', le: RECENT }] });
    assert.deepEqual((await controlerDisjoncteur(nonRouvert.depot, MAINTENANT)).map((o) => o.alerte.flux), ['flux_1']);
  });

  it('une réouverture globale remet à zéro le global et tous les flux', async () => {
    const m = depotDeTest({ lignesDepuis, fermetures: [{ flux: null, le: RECENT }] });
    // Depuis la réouverture globale : 4 désaccords sur 10, global et flux_2 repartent de là et déclenchent : la fenêtre est bien celle de la réouverture.
    assert.deepEqual((await controlerDisjoncteur(m.depot, MAINTENANT)).map((o) => [o.alerte.flux, o.alerte.detail.split(' ')[0]]), [[null, 'desaccord_ab']]);
    assert.ok(m.fenetres.every((d) => d.getTime() === RECENT.getTime()));
  });

  it('la réouverture d\'un flux ne remet à zéro que son propre flux (celle de flux_2 ne protège pas flux_1)', async () => {
    const m = depotDeTest({ lignes: [...fois(4, desaccord), ...fois(6, ligne)], fermetures: [{ flux: 'flux_2', le: RECENT }] });
    // flux_1 (route flux_1_A2) : 4 désaccords sur 10, critère global sur la même fenêtre de 3 jours : rien ne les protège.
    const faites = await controlerDisjoncteur(m.depot, MAINTENANT);
    assert.deepEqual(faites.map((o) => o.alerte.flux), [null]);
  });
});

describe('contrôles de fin de passage : l\'alerte est écrite même e-mail coupé, aucun e-mail sans destinataire', () => {
  // Alertes partagées entre le disjoncteur (changer) et la diffusion (aEnvoyer) : la même table, comme en base.
  function monde(reglages: { actives: boolean; destinataires: string[] }) {
    const m = depotDeTest({ passages: [EN_PANNE(4), EN_PANNE(3)] });
    const table: (AlerteLue & { envoyeeLe: Date | null })[] = [];
    const changerInitial = m.depot.changer;
    m.depot.changer = async (flux, etat, a) => {
      await changerInitial(flux, etat, a);
      for (const x of a) table.push({ id: table.length + 1, creeLe: MAINTENANT, type: x.type, flux: x.flux, detail: x.detail, envoyeeLe: null });
    };
    const courriers: string[] = [];
    const diffusion: DepotDiffusion = {
      reglages: async () => reglages,
      aEnvoyer: async () => table.filter((a) => a.envoyeeLe === null),
      reclamer: async (ids) => (table.filter((a) => ids.includes(a.id) && a.envoyeeLe === null).forEach((a) => (a.envoyeeLe = MAINTENANT)), ids),
      rendre: async (ids) => table.filter((a) => ids.includes(a.id)).forEach((a) => (a.envoyeeLe = null)),
    };
    const outils: OutilsDiffusion = { envoyer: async (c) => void courriers.push(c.destinataires.join(',')), horloge: () => MAINTENANT };
    return { m, table, courriers, diffuser: () => diffuserAlertes(diffusion, outils, () => {}) };
  }

  it('e-mail coupé : la ligne alertes existe, rien n\'est envoyé', async () => {
    const w = monde({ actives: false, destinataires: ['simon@exemple.test'] });
    const lignes = await controlesDeFin(w.m.depot, w.diffuser, MAINTENANT, () => {});
    assert.equal(w.table.length, 1);
    assert.equal(w.table[0]!.type, 'disjoncteur_ouvert');
    assert.equal(w.table[0]!.envoyeeLe, null);
    assert.deepEqual(w.courriers, []);
    assert.match(lignes[0]!, /^Disjoncteur ouvert : tous les flux/);
  });

  it('e-mail ouvert mais aucun destinataire : la ligne existe, aucun envoi', async () => {
    const w = monde({ actives: true, destinataires: [] });
    await controlesDeFin(w.m.depot, w.diffuser, MAINTENANT, () => {});
    assert.equal(w.table.length, 1);
    assert.deepEqual(w.courriers, []);
  });

  it('e-mail ouvert avec destinataire : une alerte écrite puis envoyée, marquée envoyée', async () => {
    const w = monde({ actives: true, destinataires: ['simon@exemple.test'] });
    await controlesDeFin(w.m.depot, w.diffuser, MAINTENANT, () => {});
    assert.deepEqual(w.courriers, ['simon@exemple.test']);
    assert.notEqual(w.table[0]!.envoyeeLe, null);
  });

  it('une erreur du contrôle ou de la diffusion ne remonte jamais (le code de sortie du passage n\'en dépend pas)', async () => {
    const m = depotDeTest();
    m.depot.etats = async () => {
      throw new Error('base indisponible');
    };
    const journal: string[] = [];
    let diffusions = 0;
    const lignes = await controlesDeFin(m.depot, async () => {
      diffusions++;
      throw new Error('gmail');
    }, MAINTENANT, (l) => journal.push(l));
    assert.equal(diffusions, 1); // la diffusion tourne malgré l'échec du calcul
    assert.deepEqual(lignes, ['Disjoncteur : contrôle en échec']);
    assert.ok(journal.some((l) => /contrôle en échec \(Error\)/.test(l)) && journal.some((l) => /diffusion en échec/.test(l)));
    assert.ok(journal.every((l) => !/indisponible|gmail/.test(l))); // jamais le message brut
  });
});

describe('contrôle d\'avant les envois dus : critères de classification seulement', () => {
  it('un désaccord ouvre le flux avant les envois, sans lire les passages', async () => {
    const m = depotDeTest({ lignes: [...fois(4, desaccord), ...fois(6, ligne)] });
    const { lignes, ok } = await controleAvantEnvoi(m.depot, MAINTENANT, () => {});
    assert.equal(ok, true);
    assert.match(lignes[0]!, /^Disjoncteur ouvert : tous les flux \(desaccord_ab 4\/10/);
    assert.deepEqual(ouverts(m.etats), [...FLUX]);
    assert.equal(m.lectures.passages, 0);
  });

  it('deux passages en échec ne s\'y voient pas (ils exigent le passage clos : controlesDeFin)', async () => {
    const m = depotDeTest({ passages: [EN_PANNE(4), EN_PANNE(3)] });
    assert.deepEqual(await controleAvantEnvoi(m.depot, MAINTENANT, () => {}), { lignes: [], ok: true });
    assert.deepEqual(ouverts(m.etats), []);
    assert.deepEqual((await controlerDisjoncteur(m.depot, MAINTENANT, 'classification')), []);
    assert.equal((await controlerDisjoncteur(m.depot, MAINTENANT)).length, 1); // le contrôle complet, lui, les voit
  });

  it('les preuves invalides ouvrent avant les envois', async () => {
    const m = depotDeTest({ lignes: [preuve(), ...fois(9, ligne)] });
    assert.match((await controleAvantEnvoi(m.depot, MAINTENANT, () => {})).lignes[0]!, /preuves_invalides 1\/10/);
  });

  it('passage.ts l\'appelle au début (debutDePassage) et après executerPassage, tous deux sous contrôle, et les reprend dans le résumé de fin', () => {
    const source = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    const main = source.slice(source.indexOf('async function main('));
    const debut = main.indexOf('await debutDePassage(');
    const executer = main.indexOf('await executerPassage(');
    const fin = main.indexOf('await executerDusSousControle(');
    assert.equal([...main.matchAll(/await ecriture\?\.executerDus\(\)/g)].length, 0, 'aucun executerDus nu : tous les envois dus passent sous contrôle');
    assert.ok(debut > 0 && debut < executer && executer < fin, `début ${debut}, décisions ${executer}, fin sous contrôle ${fin}`);
    assert.match(main, /debutDePassage\(ecriture, \(\) => controleAvantEnvoi\(/);
    assert.match(main, /executerDusSousControle\(ecriture, \(\) => controleAvantEnvoi\(/);
    assert.match(main, /\.\.\.ouverturesAvantEnvoi, \.\.\.await controlesDeFin\(/);
    assert.match(main, /ouverturesAvantEnvoi = \[\.\.\.ouverturesAvantEnvoi, \.\.\.await executerDusSousControle\(/);
  });

  it('debutDePassage : réconciliation, envois manuels (L6, hors disjoncteur), contrôle, puis envois dus ; contrôle en échec = aucun envoi dû ne part au début (le fail closed ne se réduit pas à un passage de retard)', async () => {
    const ordre: string[] = [];
    const ecriture = { reconcilier: async () => void ordre.push('reconcilier'), traiterManuels: async () => void ordre.push('manuels'), traiterGestes: async () => void ordre.push('gestes'), executerDus: async () => void ordre.push('dus') };
    const lignes = await passageModule.debutDePassage(ecriture, async () => (ordre.push('controle'), { lignes: ['Disjoncteur ouvert : flux_1 (x)'], ok: true }), () => {});
    assert.deepEqual(ordre, ['reconcilier', 'manuels', 'gestes', 'controle', 'dus']);
    assert.deepEqual(lignes, ['Disjoncteur ouvert : flux_1 (x)']);
    const echec: string[] = [];
    const rendues = await passageModule.debutDePassage(
      { reconcilier: async () => void echec.push('reconcilier'), traiterManuels: async () => void echec.push('manuels'), traiterGestes: async () => void echec.push('gestes'), executerDus: async () => void echec.push('dus') },
      async () => ({ lignes: ['Disjoncteur : contrôle en échec'], ok: false }), () => {},
    );
    assert.deepEqual(echec, ['reconcilier', 'manuels', 'gestes'], 'la réconciliation et les envois manuels passent toujours (le disjoncteur ne les plafonne pas), jamais un envoi automatique sous un contrôle aveugle');
    assert.deepEqual(rendues, ['Disjoncteur : contrôle en échec']);
  });

  it('executerDusSousControle : le contrôle précède les envois dus ; contrôle en échec = aucun envoi (fail closed), lignes rendues', async () => {
    const ordre: string[] = [];
    const ecriture = { executerDus: async () => void ordre.push('dus') };
    const lignes = await executerDusSousControle(ecriture, async () => (ordre.push('controle'), { lignes: ['Disjoncteur ouvert : flux_1 (x)'], ok: true }), () => {});
    assert.deepEqual(ordre, ['controle', 'dus']);
    assert.deepEqual(lignes, ['Disjoncteur ouvert : flux_1 (x)']);
    const echec: string[] = [];
    const journal: string[] = [];
    const rendues = await executerDusSousControle({ executerDus: async () => void echec.push('dus') }, async () => ({ lignes: ['Disjoncteur : contrôle en échec'], ok: false }), (l) => journal.push(l));
    assert.deepEqual(echec, [], 'contrôle en échec : aucun envoi dû ne part');
    assert.deepEqual(rendues, ['Disjoncteur : contrôle en échec']);
    assert.match(journal[0]!, /reportés au passage suivant/);
  });

  it('avec un vrai contrôle en échec et une vraie ouverture : l\'ouverture précède l\'envoi, et un échec le bloque', async () => {
    const vu: string[] = [];
    const ouvre = depotDeTest({ lignes: [...fois(4, desaccord), ...fois(6, ligne)] });
    await executerDusSousControle({ executerDus: async () => void vu.push(ouverts(ouvre.etats).length === FLUX.length ? 'ouvert avant envoi' : 'envoi sous disjoncteur fermé') },
      () => controleAvantEnvoi(ouvre.depot, MAINTENANT, () => {}), () => {});
    assert.deepEqual(vu, ['ouvert avant envoi']);
    const aveugle = depotDeTest();
    aveugle.depot.etats = async () => {
      throw new Error('x');
    };
    await executerDusSousControle({ executerDus: async () => void vu.push('envoi') }, () => controleAvantEnvoi(aveugle.depot, MAINTENANT, () => {}), () => {});
    assert.deepEqual(vu, ['ouvert avant envoi']);
  });
});

describe('un contrôle en échec laisse une alerte, pas seulement une ligne de résumé', () => {
  it('controle_en_echec écrite (code court, jamais le message brut) en plus de la ligne du résumé', async () => {
    const m = depotDeTest();
    m.depot.etats = async () => {
      throw new Error('base indisponible 12345');
    };
    const journal: string[] = [];
    const lignes = await controlesDeFin(m.depot, async () => {}, MAINTENANT, (l) => journal.push(l));
    assert.deepEqual(lignes, ['Disjoncteur : contrôle en échec']);
    assert.deepEqual(m.alertes.map((a) => [a.type, a.flux]), [['controle_en_echec', null]]);
    assert.equal(m.alertes[0]!.detail, 'controle_disjoncteur_en_echec tous Error');
    assert.ok(m.alertes[0]!.detail.length <= 200 && !/indisponible|12345/.test(m.alertes[0]!.detail));
  });

  it('le contrôle d\'avant les envois en échec alerte aussi, avec son périmètre', async () => {
    const m = depotDeTest();
    m.depot.etats = async () => {
      throw new Error('x');
    };
    // `ok` faux : passage.ts n'exécute alors pas les envois dus (fail closed).
    assert.deepEqual(await controleAvantEnvoi(m.depot, MAINTENANT, () => {}), { lignes: ['Disjoncteur : contrôle en échec'], ok: false });
    assert.equal(m.alertes[0]!.detail, 'controle_disjoncteur_en_echec classification Error');
  });

  it('si l\'écriture de l\'alerte échoue aussi, rien ne remonte : la ligne du résumé reste', async () => {
    const m = depotDeTest({ alerterEchoue: true });
    m.depot.etats = async () => {
      throw new Error('x');
    };
    const journal: string[] = [];
    assert.deepEqual(await controlesDeFin(m.depot, async () => {}, MAINTENANT, (l) => journal.push(l)), ['Disjoncteur : contrôle en échec']);
    assert.ok(journal.some((l) => /alerte du contrôle en échec impossible \(Error\)/.test(l)));
    assert.deepEqual(m.alertes, []);
  });
});

describe('CLI : ouverture et réouverture manuelles', () => {
  it('--ouvrir N, --fermer N --accord-simon, precision et tous', () => {
    assert.deepEqual(lireCommande(['--ouvrir', '2']), { action: 'ouvrir', flux: ['flux_2'], portee: 'flux_2', accord: false });
    assert.deepEqual(lireCommande(['--fermer=3', '--accord-simon']), { action: 'fermer', flux: ['flux_3'], portee: 'flux_3', accord: true });
    assert.deepEqual(lireCommande(['--ouvrir', 'precision']).flux, ['precision']);
    assert.deepEqual(lireCommande(['--ouvrir', 'tous']).flux, [...FLUX]);
  });

  it('la réouverture sans --accord-simon est refusée, sans rien écrire', async () => {
    assert.throws(() => lireCommande(['--fermer', '1']), /^Error: usage : la réouverture exige l'accord explicite de Simon/);
    assert.throws(() => lireCommande(['--fermer', 'tous']), /accord explicite/);
    const m = depotDeTest({ etats: { flux_1: 'ouvert' } });
    assert.equal(m.alertes.length, 0);
  });

  it('usages refusés : ni ouvrir ni fermer, les deux, flux inconnu', () => {
    assert.throws(() => lireCommande([]), /^Error: usage/);
    assert.throws(() => lireCommande(['--ouvrir', '1', '--fermer', '1', '--accord-simon']), /^Error: usage/);
    assert.throws(() => lireCommande(['--ouvrir', '99']), /^Error: usage : flux inconnu/);
    assert.throws(() => lireCommande(['--ouvrir', 'flux_1;drop']), /^Error: usage : flux inconnu/);
  });

  it('ouvrir journalise une alerte manuelle ; refermer journalise l\'accord de Simon ; déjà dans l\'état : rien', async () => {
    const m = depotDeTest();
    assert.deepEqual(await appliquerCommande(m.depot, lireCommande(['--ouvrir', '2'])), ['flux_2']);
    assert.deepEqual(m.alertes.map((a) => [a.type, a.flux]), [['disjoncteur_ouvert_manuel', 'flux_2']]);
    assert.deepEqual(await appliquerCommande(m.depot, lireCommande(['--ouvrir', '2'])), []);
    assert.equal(m.alertes.length, 1);
    assert.deepEqual(await appliquerCommande(m.depot, lireCommande(['--fermer', '2', '--accord-simon'])), ['flux_2']);
    assert.equal(m.alertes[1]!.type, 'disjoncteur_ferme');
    assert.match(m.alertes[1]!.detail, /accord explicite de Simon/);
    assert.equal(m.etats.flux_2, 'ferme');
  });

  it('tous : une alerte sans flux, tous les flux changés', async () => {
    const m = depotDeTest();
    assert.deepEqual(await appliquerCommande(m.depot, lireCommande(['--ouvrir', 'tous'])), [...FLUX]);
    assert.equal(m.alertes[0]!.flux, null);
    assert.deepEqual(ouverts(m.etats), [...FLUX]);
  });
});

describe('isolement', () => {
  it('disjoncteur.ts n\'appelle aucune API et ne touche pas aux modules d\'écriture', () => {
    const source = readFileSync(new URL('./disjoncteur.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bfetch\(|\/send|gmail-envoi|futurlog-support|envoyerCourrier|envoyerMessage/);
  });

  it('passage.ts calcule le disjoncteur sur les deux chemins de clôture (réussi et échec)', () => {
    const source = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    const main = source.slice(source.indexOf('async function main('));
    assert.equal([...main.matchAll(/await clorePuisControler\(/g)].length, 2);
    assert.doesNotMatch(main, /await clorePassage\(/);
  });
});
