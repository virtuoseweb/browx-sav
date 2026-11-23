// Conclusions de la page Mise en service (JUGE-CONCLUSIONS) : ce que la mesure du juge dit qu'il reste à faire, en six listes et une liste de travail. Pur, données
// synthétiques ; aucune phrase de cliente ni note d'avis ne passe dans le rapport.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { ACTIONS_TRAVAIL, cleLue, conclusions, conclusionsDesLignes, rapportConclusions } from './conclusions-ombre.ts';
import { versionsCourantes } from '../../store/mesure-simulations.ts';
import type { LigneMesureSimulation } from '../../store/revue-simulations.ts';
import type { BilanParcours } from './simule.ts';
import { MISE_EN_SERVICE } from './vocabulaire-simulations.ts';

let n = 0;
interface Opt { gravite?: string; cause?: string; code?: string; subst?: boolean; theme?: string; issueEquipe?: string; issueService?: string; processus?: string; intention?: string; version?: string }
const conc = (o: Opt = {}) => ({
  ecart: 'concordant' as const, processusEquipe: o.processus ?? 'suivi_info', intentionTraitee: o.intention ?? 'suivi_colis', verdictJuge: 'meme_processus', versionJuge: o.version ?? 'jv2',
  codeEquipe: o.code ?? 'aucun', substantielle: o.subst ?? true, theme: o.theme ?? 'sans_objet', issueEquipe: o.issueEquipe ?? 'information', issueService: o.issueService ?? 'laisser',
  gravite: (o.gravite ?? 'laisse') as never, causeGravite: (o.cause ?? 'automatisation_manquee') as never, jugeLe: new Date('2026-11-20T10:00:00Z'), id: ++n,
});
const ligne = (p: Partial<LigneMesureSimulation> & { c?: Opt | null } = {}): LigneMesureSimulation => {
  const { c, ...reste } = p;
  const concordance = c === null ? null : conc(c);
  return { cible: { genre: 'simulation', id: ++n }, filId: `f${n}`, dossierId: n, flux: 'flux_4', route: 'exception', codeMessage: null, actions: [], regle: 'R4', motif: 'm', version: 'v2', rang: 1,
    le: new Date('2026-11-14T10:00:00Z'), avis: [], concordance, concordances: concordance === null ? [] : [concordance], ...reste };
};
const BILAN: BilanParcours = { total: 0, issues: { seul: 0, reclamationOuverte: 0, arrete: 0, diverge: 0, nonMesurable: 0, pasSimulee: 0 }, sansReponse: 0, arrets: [] };
const calculer = (lignes: LigneMesureSimulation[], bilan = BILAN, vj: string | null = 'jv2') => conclusions(lignes, bilan, versionsCourantes(lignes), vj);
const dos = (id: number, p: Partial<LigneMesureSimulation> & { c?: Opt | null } = {}) => ligne({ dossierId: id, ...p });
const cles = (g: readonly { cle: string; demandes: number; etapes: number }[]) => g.map((x) => [x.cle, x.demandes, x.etapes]);

describe('conclusions de la mesure du juge', () => {
  it('modèles manquants : laissées, l’équipe a répondu sans modèle (aucun) et sur le fond ; groupées par intention, processus et thème ; demandes distinctes et étapes', () => {
    const lignes = [
      dos(1, { c: {} }), dos(1, { c: {} }), dos(2, { c: {} }), // même groupe : 2 demandes, 3 étapes
      dos(3, { c: { theme: 'delai', processus: 'information_produit' } }),
      dos(4, { c: { subst: false } }), // accusé de réception : pas un modèle manquant
      dos(5, { c: { code: 'T13' } }), // un modèle existe : liste suivante
      dos(6, { c: { gravite: 'meme_issue', cause: 'meme_code' } }), // pas laissée
      dos(7, { c: { version: 'jv-ancienne' } }), dos(8, { version: 'v1', c: {} }), dos(9, { c: null }),
    ];
    assert.deepEqual(cles(calculer(lignes).modelesManquants), [['suivi_colis|suivi_info|sans_objet', 2, 3], ['suivi_colis|information_produit|delai', 1, 1]]);
  });

  it('modèles existants non choisis : laissées dont l’équipe a répondu avec un modèle ; groupées par code', () => {
    const lignes = [dos(1, { c: { code: 'T13' } }), dos(2, { c: { code: 'T13' } }), dos(2, { c: { code: 'T20' } }), dos(3, { c: { code: 'aucun' } }), dos(4, { c: { code: 'T19', gravite: 'meme_issue', cause: 'meme_code' } })];
    assert.deepEqual(cles(calculer(lignes).modelesNonChoisis), [['T13', 2, 2], ['T20', 1, 1]]);
  });

  it('entrées de base manquantes : l’équipe a renseigné sur un thème et le service n’avait pas la réponse (T15 sans issue ok, ou laissée) ; groupées par thème', () => {
    const info = { issueEquipe: 'information', theme: 'delai' };
    const lignes = [
      dos(1, { codeMessage: 'T15', issueBase: 'sans_candidate', c: { ...info, issueService: 'attente', gravite: 'divergence_benigne', cause: 'question_de_plus' } }),
      dos(2, { codeMessage: 'T15', issueBase: 'ok', c: { ...info, issueService: 'information', gravite: 'meme_issue', cause: 'meme_code' } }), // la base a répondu
      dos(3, { c: { ...info, theme: 'douane' } }), // laissée
      dos(4, { c: { issueEquipe: 'information', theme: 'sans_objet' } }), // l’équipe n’a rien renseigné
      dos(5, { codeMessage: 'T19', c: { ...info, issueService: 'information', gravite: 'meme_issue', cause: 'meme_code' } }),
      dos(6, { codeMessage: 'T15', issueBase: 'hors_base', c: { ...info, issueEquipe: 'question', issueService: 'attente', gravite: 'divergence_benigne', cause: 'autre_question' } }),
    ];
    assert.deepEqual(cles(calculer(lignes).entreesManquantes), [['delai', 1, 1], ['douane', 1, 1]]);
  });

  it('valeurs à renseigner : cause du bilan des parcours, par étape ; sans juge, la liste vient du bilan seul', () => {
    const bilan: BilanParcours = { ...BILAN, arrets: [{ etape: 1, cause: 'attente', n: 9 }, { etape: 2, cause: 'valeurARenseigner', n: 4 }] };
    assert.deepEqual(cles(calculer([], bilan, null).valeursARenseigner), [['etape 2', 4, 4]]);
  });

  it('lectures incertaines : étapes de la version courante arrêtées sur un motif de lecture incertaine ; groupées par motif', () => {
    const lignes = [dos(1, { motif: 'divergence_intention', c: null }), dos(2, { motif: 'divergence_intention', c: null }), dos(2, { motif: 'preuve_invalide', c: null }),
      dos(3, { motif: 'modele', c: null }), dos(4, { motif: 'divergence_intention', route: 'modele_brow_x', c: null }), dos(5, { motif: 'divergence_intention', version: 'v1', le: new Date('2026-11-01T10:00:00Z'), c: null })];
    assert.deepEqual(cles(calculer(lignes, BILAN, null).lecturesIncertaines), [['divergence_intention', 2, 2], ['preuve_invalide', 1, 1]]);
  });

  it('divergences : graves soupçonnées seulement (sans avis), groupées par cause ; une grave déjà jugée n’y est plus', () => {
    const juste = { auteur: 'a@b.test', verdict: 'juste' as const, attendu: null, note: 'NOTE SECRETE' };
    const g = { gravite: 'divergence_grave', cause: 'reponse_a_cote' };
    const lignes = [dos(1, { c: g }), dos(2, { c: g, avis: [juste] }), dos(3, { c: { ...g, cause: 'ecriture_manquante' } }), dos(4, { c: { gravite: 'divergence_benigne', cause: 'non_classee' } }),
      dos(5, { c: { gravite: 'meme_issue', cause: 'meme_code', code: 'T19' } })]; // une carte de l’échantillon n’est pas une divergence
    assert.deepEqual(cles(calculer(lignes).divergences), [['ecriture_manquante', 1, 1], ['reponse_a_cote', 1, 1]]);
  });

  it('liste de travail : une ligne par groupe, ordonnée par demandes distinctes (jamais par étapes), puis étapes ; actions de la liste fermée seulement', () => {
    const lignes = [
      ...Array.from({ length: 5 }, () => dos(1, { c: { code: 'T13' } })), // 1 demande, 5 étapes
      dos(2, { c: { theme: 'delai', issueEquipe: 'question' } }), dos(3, { c: { theme: 'delai', issueEquipe: 'question' } }), // 2 demandes, 2 étapes
      dos(4, { motif: 'preuve_invalide', c: null }),
    ];
    const t = calculer(lignes).travail;
    assert.deepEqual(t.map((x) => [x.action, x.cle, x.demandes, x.etapes]), [
      ['ecrire_modele', 'suivi_colis|suivi_info|delai', 2, 2], ['brancher_modele', 'T13', 1, 5], ['revoir_lecture', 'preuve_invalide', 1, 1],
    ]);
    for (const x of t) { assert.ok(ACTIONS_TRAVAIL.includes(x.action)); assert.ok(x.preuve.length > 0); assert.ok(x.exemples.length <= 3); }
    assert.deepEqual(t[1]!.exemples.map((e) => e.dossierId), [1, 1, 1]);
  });

  it('sans version du juge : les listes qui en dépendent sont vides, jamais inventées ; une autre version du juge ne compte pas', () => {
    const lignes = [dos(1, { c: {} }), dos(2, { c: { code: 'T13' } })];
    const c = calculer(lignes, BILAN, null);
    assert.deepEqual([c.modelesManquants, c.modelesNonChoisis, c.entreesManquantes, c.divergences, c.travail], [[], [], [], [], []]);
    assert.deepEqual(calculer(lignes, BILAN, 'autre').modelesManquants, []);
  });

  it('rapport : codes et nombres seulement, jamais une note d’avis ni un texte', () => {
    const lignes = [dos(1, { c: { theme: 'delai' }, avis: [{ auteur: 'a@b.test', verdict: 'a_corriger', attendu: null, note: 'NOTE SECRETE' }] }), dos(2, { c: { code: 'T13' } })];
    const r = rapportConclusions(calculer(lignes));
    assert.match(r, /^# Conclusions/m);
    assert.match(r, /ecrire_modele/);
    assert.match(r, /brancher_modele/);
    assert.doesNotMatch(r, /NOTE SECRETE|a@b\.test/);
    assert.match(rapportConclusions(calculer([], BILAN, null)), /pas encore mesuré/);
    assert.doesNotMatch(r, /pas encore mesuré/, 'une version du juge existe : pas de mention');
  });

  it('rapport sans version du juge : chacune des quatre listes du juge dit « pas encore mesuré » comme la page, jamais « aucun » ; les deux autres disent « aucune » (listes féminines)', () => {
    const r = rapportConclusions(calculer([], BILAN, null));
    const sous = (titre: string) => r.split(`## ${titre}\n\n`)[1]!.split('\n')[0];
    for (const titre of ['Modèles manquants', 'Modèles existants non choisis par le service', 'Entrées de base manquantes', 'Divergences à vérifier']) assert.equal(sous(titre), '- pas encore mesuré', titre);
    for (const titre of ['Valeurs à renseigner', 'Lectures incertaines']) assert.equal(sous(titre), '- aucune', titre);
    assert.equal(sous('Liste de travail'), '- pas encore mesuré');
  });

  it('« aucun » s\'accorde avec la liste, page et export : masculin pour les modèles, féminin pour les entrées, valeurs, lectures et divergences', () => {
    const r = rapportConclusions(calculer([ligne({ route: 'modele_brow_x', c: { gravite: 'meme_issue', cause: 'meme_code' } })], BILAN, 'jv2'));
    const sous = (titre: string) => r.split(`## ${titre}\n\n`)[1]!.split('\n')[0];
    for (const titre of ['Modèles manquants', 'Modèles existants non choisis par le service']) assert.equal(sous(titre), '- aucun', titre);
    for (const titre of ['Entrées de base manquantes', 'Valeurs à renseigner', 'Lectures incertaines', 'Divergences à vérifier']) assert.equal(sous(titre), '- aucune', titre);
    assert.equal(sous('Liste de travail'), '- aucune');
    // La page lit le même accord par les mêmes identifiants (data-conclusions-vide) : un seul genre par liste.
    for (const id of ['modeles-manquants', 'modeles-non-choisis']) assert.equal(MISE_EN_SERVICE.conclusionsAucunDe(id), 'aucun', id);
    for (const id of ['entrees-manquantes', 'valeurs', 'lectures-incertaines', 'divergences']) assert.equal(MISE_EN_SERVICE.conclusionsAucunDe(id), 'aucune', id);
  });

  it('rapport : une clé composée se lit « · » comme sur la page, jamais « ? » (réservé au champ inconnu)', () => {
    const inconnue = dos(2, { c: {} });
    inconnue.concordance!.intentionTraitee = null; // même objet que concordances[0]
    const r = rapportConclusions(calculer([dos(1, { c: { theme: 'delai' } }), inconnue]));
    assert.match(r, /^- suivi_colis · suivi_info · delai : 1 demande, 1 étape$/m);
    assert.match(r, /^- \? · suivi_info · sans_objet : 1 demande, 1 étape$/m);
    assert.match(r, /^\| ecrire_modele \| suivi_colis · suivi_info · delai \|/m);
    assert.equal(cleLue('a|b|c'), 'a · b · c');
  });

  it('câblage : la page et l’export lisent les conclusions par conclusionsDesLignes, qui prend la version du juge des lignes (jamais nulle quand elle existe)', () => {
    const lignes = [dos(1, { c: {} }), dos(2, { c: { code: 'T13' } })];
    const c = conclusionsDesLignes(lignes, BILAN);
    assert.equal(c.mesure, true);
    assert.deepEqual([cles(c.modelesManquants), cles(c.modelesNonChoisis)], [[['suivi_colis|suivi_info|sans_objet', 1, 1]], [['T13', 1, 1]]]);
    assert.doesNotMatch(rapportConclusions(c), /pas encore mesuré/);
    for (const f of ['../app/(app)/mise-en-service/export/route.ts', '../app/(app)/mise-en-service/page.tsx']) {
      const source = readFileSync(new URL(f, import.meta.url), 'utf8');
      assert.match(source, /conclusionsDesLignes\((lignes|lues), bilan\)/, f);
      assert.doesNotMatch(source, /[^.\w]conclusions\(/, `${f} : aucun appel direct à conclusions()`);
    }
    const liste = readFileSync(new URL('../app/(app)/dossiers/(liste)/page.tsx', import.meta.url), 'utf8');
    // Lot S1 : l'onglet « Suivi du service » lit sa liste par lireSuiviDeLaVue, qui passe les cibles de « À vérifier » (lib/suivi-base.ts) ; aucune lecture sans elles.
    assert.match(liste, /lireSuiviDeLaVue\(db, sujet, filtreSuivi, page, verifier, maintenant\)/, 'filtre « À vérifier » : les cibles passent par lireSuiviDeLaVue');
    assert.doesNotMatch(liste, /lireFenetreSuivi\(/, 'jamais une lecture de la fenêtre sans les cibles');
    const suiviBase = readFileSync(new URL('./suivi-base.ts', import.meta.url), 'utf8');
    assert.match(suiviBase, /verifier \? \{ cibles: await lireCiblesAVerifier\(db, maintenant\) \}/, 'les cibles viennent de la mesure du juge, une seule source');
    assert.doesNotMatch(liste, /lireLignesSimulees\(/, 'jamais une lecture de la liste sans les cibles');
    assert.match(liste, /phraseVideSimule\(verifier, sujet\)/, 'liste vide : la phrase qui nomme le sujet sous « À vérifier »');
  });

  it('décision orpheline (sans demande) : rattachée à la demande de sa conversation si une autre étape la donne, sinon une par conversation ; jamais « 0 demande »', () => {
    const g = { gravite: 'divergence_grave', cause: 'reponse_a_cote' };
    const orph = (filId: string) => ligne({ dossierId: null, filId, cible: { genre: 'decision', id: ++n }, c: g });
    const c = calculer([orph('fo1'), orph('fo1'), orph('fo2'), dos(7, { c: { ...g, cause: 'ecriture_manquante' } })]);
    assert.deepEqual(cles(c.divergences), [['reponse_a_cote', 2, 3], ['ecriture_manquante', 1, 1]]);
    // Une autre étape de la même conversation donne la demande : l'orpheline lui est rattachée (une demande, pas deux) et l'exemple renvoie à elle.
    const avecDemande = calculer([orph('fo3'), ligne({ dossierId: 8, filId: 'fo3', c: g })]);
    assert.deepEqual(cles(avecDemande.divergences), [['reponse_a_cote', 1, 2]]);
    assert.deepEqual(avecDemande.divergences[0]!.exemples.map((e) => e.dossierId), [8, 8]);
  });
});
