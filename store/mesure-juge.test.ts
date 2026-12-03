// Mesure du juge v2 (H12 e, lot J3) : gravité par type, sorties d'exception, cartes à vérifier, rapport. Pur, données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { NOEUDS } from '../core/route/graphe.ts';
import { ECHANTILLON_SEMAINE, cartesAVerifier, debutSemaineIso, etatPartJuste, graviteParType, mesureDuSite, rapportMesureJuge, semaineIso, sortiesException } from './mesure-juge.ts';
import { fiabiliteJuge, versionJugeCourante, versionsCourantes } from './mesure-simulations.ts';
import type { LigneMesureSimulation } from './revue-simulations.ts';
import { regleSuiteAutre } from '../core/suite.ts';

let n = 0;
const conc = (gravite: string, cause: string, versionJuge = 'jv2', codeEquipe = 'aucun') => ({
  ecart: 'concordant' as const, processusEquipe: 'suivi_info', verdictJuge: 'meme_processus', versionJuge, codeEquipe, gravite: gravite as never, causeGravite: cause as never,
  jugeLe: new Date(versionJuge === 'jv2' ? '2026-11-20T10:00:00Z' : '2026-11-01T10:00:00Z'),
});
const ligne = (p: Partial<LigneMesureSimulation> = {}): LigneMesureSimulation => ({
  cible: { genre: 'simulation', id: ++n }, filId: `f${n}`, dossierId: n, flux: 'flux_4', route: 'modele_brow_x', codeMessage: 'T6', actions: [], regle: 'R4', motif: 'm', version: 'v2', rang: 1,
  le: new Date('2026-11-14T10:00:00Z'), avis: [], concordance: null, ...p,
});
// Jugée avant le lundi 16/11 (début de la semaine 2026-S47) : l'échantillon de la semaine la tire ; après, elle attend la semaine suivante.
const AVANT_LUNDI = new Date('2026-11-10T10:00:00Z');
const meme = (cause = 'meme_code', gravite = 'meme_issue') => ({ ...conc(gravite, cause), jugeLe: AVANT_LUNDI });
const juste = { auteur: 'a@b.test', verdict: 'juste' as const, attendu: null, note: 'NOTE SECRETE' };
const corriger = { auteur: 'c@b.test', verdict: 'a_corriger' as const, attendu: 'T1' as never, note: 'NOTE SECRETE' };

describe('mesure du juge v2', () => {
  it('graviteParType : version courante du juge et du routeur seulement ; graves soupçonnées, confirmées, infirmées (avis mixte = confirmée)', () => {
    const lignes = [
      ligne({ concordance: conc('meme_issue', 'meme_code') }), ligne({ concordance: conc('issue_compatible', 'meme_processus') }),
      ligne({ concordance: conc('divergence_grave', 'reponse_a_cote') }), ligne({ concordance: conc('divergence_grave', 'reponse_a_cote'), avis: [corriger] }),
      ligne({ concordance: conc('divergence_grave', 'reponse_a_cote'), avis: [juste] }), ligne({ concordance: conc('divergence_grave', 'reponse_a_cote'), avis: [juste, corriger] }),
      ligne({ concordance: conc('divergence_benigne', 'non_classee') }), ligne({ route: 'exception', concordance: conc('laisse', 'automatisation_manquee') }),
      ligne({ route: 'exception', concordance: conc('laisse', 'laisser_justifie') }), ligne({ concordance: conc('non_comparable', 'juge') }),
      ligne({ concordance: conc('meme_issue', 'meme_code', 'jv-ancienne') }), ligne({ version: 'v1', concordance: conc('meme_issue', 'meme_code') }),
      ligne({ concordance: { ...conc('meme_issue', 'x'), gravite: null, causeGravite: null } }),
    ];
    const [tous] = graviteParType(lignes, versionsCourantes(lignes), 'jv2');
    assert.deepEqual(tous, { type: 'tous', jugees: 10, meme: 1, compatible: 1, benignes: 1, aRevoir: 1, gravesSoupconnees: 1, gravesConfirmees: 2, gravesInfirmees: 1, automatisables: 1, justifiees: 1, nonComparables: 1, comparees: 7, partJuste: 2 / 7 });
    assert.deepEqual(graviteParType(lignes, versionsCourantes(lignes), null)[0]!.jugees, 0);
  });
  it('sortiesException : nœud du graphe trouvé, « hors graphe » sinon ; premier arrêt repris de la carte ; tri par premier arrêt puis étapes', () => {
    const s = NOEUDS.flatMap((x) => x.sorties).find((x) => x.route === 'exception')!;
    const lignes = [
      ligne({ route: 'exception', motif: s.motif, regle: s.regle, dossierId: 1, concordance: conc('laisse', 'automatisation_manquee', 'jv2', 'T13') }),
      ligne({ route: 'exception', motif: s.motif, regle: s.regle, dossierId: 1, avis: [juste] }),
      ligne({ route: 'exception', motif: 'motif_disparu', regle: 'R0', dossierId: 2 }), ligne({ route: 'exception', motif: 'motif_disparu', regle: 'R0', dossierId: 3 }),
      ligne({ route: 'exception', motif: 'motif_disparu', regle: 'R0', dossierId: 3 }),
    ];
    // Premier arrêt par demande : seules les demandes retenues par le site comptent (la 9 s'arrête là d'après son parcours, mais n'a aucune étape courante du site).
    // La 3 a des étapes du second site mais s'arrête ailleurs : comptée nulle part ici.
    const arrets = new Map([[1, JSON.stringify([s.motif, s.regle])], [9, JSON.stringify([s.motif, s.regle])], [3, JSON.stringify([s.motif, s.regle])]]);
    const sites = sortiesException(lignes, versionsCourantes(lignes), 'jv2', arrets);
    assert.deepEqual(sites.map((x) => [x.motif, x.noeud === null, x.premierArret, x.demandes, x.etapes]), [[s.motif, false, 1, 1, 2], ['motif_disparu', true, 0, 2, 3]]);
    for (const x of sites) assert.ok(x.premierArret <= x.demandes, `${x.motif} : premier arrêt ${x.premierArret} sur ${x.demandes} demandes`);
    assert.deepEqual([sites[0]!.justes, sites[0]!.automatisables, sites[0]!.codesEquipe], [1, 1, [{ code: 'T13', n: 1 }]]);
    assert.deepEqual(sortiesException(lignes, versionsCourantes(lignes), 'jv2', new Map()).map((x) => x.motif), ['motif_disparu', s.motif], 'sans premier arrêt : par étapes');
  });
  it('SUITE-AUTRE-OMBRE-1203 : règle marquée par la cause d\'une suite `autre` : site distinct, même nœud du graphe ; marque hors code : hors graphe', () => {
    const lignes = [
      ligne({ route: 'exception', motif: 'reponse_apres_modele', regle: '§4 ligne réponse après un autre modèle', dossierId: 1 }),
      ligne({ route: 'exception', motif: 'reponse_apres_modele', regle: regleSuiteAutre('consigne', '§4 ligne réponse après un autre modèle'), dossierId: 2 }),
      ligne({ route: 'exception', motif: 'reponse_apres_modele', regle: 'suite_autre_inventee : §4 ligne réponse après un autre modèle', dossierId: 3 }),
      ligne({ route: 'exception', motif: 'reponse_apres_modele', regle: regleSuiteAutre('ia_autre', '§4 ligne réponse après un autre modèle', 'equipe'), dossierId: 4 }),
    ];
    const sites = sortiesException(lignes, versionsCourantes(lignes), 'jv2', new Map());
    const noeud = (r: string) => sites.find((x) => x.regle === r)!.noeud?.id ?? null;
    assert.equal(sites.length, 4);
    assert.notEqual(noeud('§4 ligne réponse après un autre modèle'), null, 'témoin : le site sans marque a son nœud');
    assert.equal(noeud(regleSuiteAutre('consigne', '§4 ligne réponse après un autre modèle')), noeud('§4 ligne réponse après un autre modèle'));
    assert.equal(noeud(regleSuiteAutre('ia_autre', '§4 ligne réponse après un autre modèle', 'equipe')), noeud('§4 ligne réponse après un autre modèle'));
    assert.equal(noeud('suite_autre_inventee : §4 ligne réponse après un autre modèle'), null);
  });
  it('versions du juge : une concordance plus récente d\'une autre version (J2, puis J3, puis J2) ne masque jamais celle de la version courante', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 10, 20, h));
    const v = (versionJuge: string, h: number, gravite = 'divergence_grave', cause = 'ecriture_manquante') => ({ ...conc(gravite, cause, versionJuge), jugeLe: at(h) });
    const s12J2 = v('J2', 1);
    const s12J3 = v('J3', 2, 'meme_issue', 'meme_code');
    const s12 = ligne({ concordance: s12J3, concordances: [s12J2, s12J3], avis: [] });
    const autres = Array.from({ length: 9 }, () => { const c = v('J2', 3, 'meme_issue', 'meme_code'); return ligne({ concordance: c, concordances: [c] }); });
    const lignes = [s12, ...autres];
    assert.equal(versionJugeCourante(lignes), 'J2');
    const [tous] = graviteParType(lignes, versionsCourantes(lignes), 'J2');
    assert.deepEqual([tous!.jugees, tous!.gravesSoupconnees, tous!.meme], [10, 1, 9]);
    assert.ok(cartesAVerifier(lignes, versionsCourantes(lignes), 'J2', '2026-S47').some((c) => c.cible.id === s12.cible.id && c.raison === 'grave'), 's12 reste une grave à vérifier');
    const s12Vue = { ...s12, avis: [corriger] };
    assert.equal(fiabiliteJuge([s12Vue, ...autres], 'J2').couples, 1, 'la concordance J2 de s12 fait un couple');
    assert.equal(fiabiliteJuge([s12Vue, ...autres], 'J3').fauxJustes, 1, 'et la concordance J3 compte pour J3 seulement');
  });
  it('page et export : un site sans ligne jugée dit « pas encore mesuré » ; une part juste sans ligne comparée est « sans objet » quand des lignes sont jugées', () => {
    const site = { jugees: 0 } as Parameters<typeof mesureDuSite>[0];
    assert.equal(mesureDuSite(site, 'J2'), false);
    assert.equal(mesureDuSite({ ...site, jugees: 2 }, 'J2'), true);
    assert.equal(mesureDuSite({ ...site, jugees: 2 }, null), false);
    const lignes = [ligne({ route: 'exception', codeMessage: null, concordance: conc('laisse', 'automatisation_manquee') }), ligne({ route: 'exception', codeMessage: null, concordance: conc('laisse', 'laisser_justifie') }),
      ligne({ route: 'exception', codeMessage: null, concordance: conc('non_comparable', 'juge') })];
    const laisser = graviteParType(lignes, versionsCourantes(lignes), 'jv2').find((t) => t.type === 'laisser')!;
    assert.deepEqual([laisser.jugees, laisser.comparees, laisser.partJuste], [3, 0, null]);
    assert.equal(etatPartJuste(laisser), 'sans_objet');
    assert.equal(etatPartJuste({ ...laisser, jugees: 0 }), 'pas_encore_mesure');
    assert.equal(etatPartJuste({ ...laisser, comparees: 4, partJuste: 0.5 }), 0.5);
    const r = rapportMesureJuge(lignes, new Map(), new Date('2026-11-21T10:00:00Z'));
    assert.match(r, /\| laisser \| 3 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| 1 \| 1 \| 1 \| sans objet \|/);
    const sansJuge = rapportMesureJuge([ligne({ route: 'exception', motif: 'lecture_incertaine_numero', regle: '§4 (point 4)' })], new Map(), new Date('2026-11-21T10:00:00Z'));
    assert.match(sansJuge, /\| lecture_incertaine_numero \| §4 \(point 4\) \| hors graphe \| 1 \| 1 \| 0 \| 0 \| 0 \| pas encore mesuré \| pas encore mesuré \| pas encore mesuré \| pas encore mesuré \| pas encore mesuré \|/);
  });
  it('cartesAVerifier : graves sans avis toujours ; 5 au plus de l\'échantillon, stable pour une semaine, changé la suivante ; jamais une carte déjà vue', () => {
    const lignes = [
      ligne({ concordance: conc('divergence_grave', 'ecriture_manquante') }), ligne({ concordance: conc('divergence_grave', 'ecriture_manquante'), avis: [juste] }),
      ...Array.from({ length: 30 }, () => ligne({ concordance: meme() })), ligne({ concordance: meme('meme_processus', 'issue_compatible'), avis: [juste] }),
    ];
    const v = versionsCourantes(lignes);
    const a = cartesAVerifier(lignes, v, 'jv2', '2026-S47');
    assert.equal(a.filter((c) => c.raison === 'grave').length, 1);
    assert.equal(a.filter((c) => c.raison === 'echantillon').length, ECHANTILLON_SEMAINE);
    assert.deepEqual(cartesAVerifier(lignes, v, 'jv2', '2026-S47'), a, 'stable');
    assert.notDeepEqual(cartesAVerifier(lignes, v, 'jv2', '2026-S48').map((c) => c.cible.id), a.map((c) => c.cible.id), 'change chaque semaine');
    assert.ok(a.every((c) => lignes.find((l) => l.cible.id === c.cible.id)!.avis.length === 0));
    assert.doesNotMatch(readFileSync(new URL('./mesure-juge.ts', import.meta.url), 'utf8'), /Math\.random/);
  });
  it('cartesAVerifier : un avis donné sur une carte de l\'échantillon n\'en fait entrer aucune autre la même semaine (la file se vide)', () => {
    const lignes = Array.from({ length: 12 }, () => ligne({ concordance: meme() }));
    const v = versionsCourantes(lignes);
    const avant = cartesAVerifier(lignes, v, 'jv2', '2026-S47').map((c) => c.cible.id);
    assert.equal(avant.length, ECHANTILLON_SEMAINE);
    const vues = new Set(avant.slice(0, 2));
    const apres = cartesAVerifier(lignes.map((l) => (vues.has(l.cible.id) ? { ...l, avis: [juste] } : l)), v, 'jv2', '2026-S47').map((c) => c.cible.id);
    assert.deepEqual(apres, avant.slice(2), 'les trois restantes, aucune nouvelle');
    const toutes = cartesAVerifier(lignes.map((l) => (avant.includes(l.cible.id) ? { ...l, avis: [juste] } : l)), v, 'jv2', '2026-S47');
    assert.deepEqual(toutes, [], 'les cinq vues : rien à vérifier cette semaine');
  });
  it('cartesAVerifier : tirage figé au lundi : une étape jugée en cours de semaine n\'entre pas dans l\'échantillon, une grave entre dès qu\'elle est jugée', () => {
    const anciennes = Array.from({ length: 8 }, () => ligne({ concordance: meme() }));
    const v0 = versionsCourantes(anciennes);
    const avant = cartesAVerifier(anciennes, v0, 'jv2', '2026-S47').map((c) => c.cible.id);
    assert.equal(avant.length, ECHANTILLON_SEMAINE);
    // Trente étapes jugées le mercredi de la semaine : elles ne peuvent pas passer devant, quelle que soit leur empreinte.
    const tardives = Array.from({ length: 30 }, () => ligne({ concordance: { ...conc('meme_issue', 'meme_code'), jugeLe: new Date('2026-11-18T10:00:00Z') } }));
    const grave = ligne({ concordance: { ...conc('divergence_grave', 'ecriture_manquante'), jugeLe: new Date('2026-11-18T10:00:00Z') } });
    const tout = [...anciennes, ...tardives, grave];
    const apres = cartesAVerifier(tout, versionsCourantes(tout), 'jv2', '2026-S47');
    assert.deepEqual(apres.filter((c) => c.raison === 'echantillon').map((c) => c.cible.id), avant, 'le même échantillon toute la semaine');
    assert.deepEqual(apres.filter((c) => c.raison === 'grave').map((c) => c.cible.id), [grave.cible.id], 'la grave jugée mercredi est à vérifier tout de suite');
    // Le lundi suivant, les étapes de la semaine passée peuvent entrer.
    assert.ok(cartesAVerifier(tout, versionsCourantes(tout), 'jv2', '2026-S48').some((c) => c.raison === 'echantillon' && tardives.some((t) => t.cible.id === c.cible.id)));
    // Jugée à la minute du lundi ou après : hors tirage ; une minute avant : dedans.
    const pile = [ligne({ concordance: { ...conc('meme_issue', 'meme_code'), jugeLe: new Date('2026-11-15T23:00:00Z') } }), ligne({ concordance: { ...conc('meme_issue', 'meme_code'), jugeLe: new Date('2026-11-15T22:59:00Z') } })];
    assert.deepEqual(cartesAVerifier(pile, versionsCourantes(pile), 'jv2', '2026-S47').map((c) => c.cible.id), [pile[1]!.cible.id]);
  });
  it('debutSemaineIso : lundi 00:00 à Paris, heure d\'hiver et d\'été ; graine sans semaine : null', () => {
    assert.equal(debutSemaineIso('2026-S47')!.toISOString(), '2026-11-15T23:00:00.000Z');
    assert.equal(debutSemaineIso('2026-S27')!.toISOString(), '2026-06-28T22:00:00.000Z');
    assert.equal(debutSemaineIso('2026-S53')!.toISOString(), '2026-12-27T23:00:00.000Z');
    assert.equal(debutSemaineIso(''), null);
    const sans = [ligne({ concordance: { ...conc('meme_issue', 'meme_code'), jugeLe: new Date('2030-01-01T00:00:00Z') } })];
    assert.equal(cartesAVerifier(sans, versionsCourantes(sans), 'jv2', '').length, 1, 'graine vide : aucun bord, jamais d\'exception');
  });
  it('semaineIso : semaine de Paris (dimanche soir UTC = lundi à Paris)', () => {
    assert.equal(semaineIso(new Date('2026-11-21T10:00:00Z')), '2026-S47');
    assert.equal(semaineIso(new Date('2026-11-22T23:30:00Z')), '2026-S48');
    assert.equal(semaineIso(new Date('2027-01-01T10:00:00Z')), '2026-S53');
  });
  it('rapport : sans v2, « pas encore mesuré », jamais zéro ; avec v2, tableaux ; jamais une note d\'avis ; dit ce que la mesure ne permet pas', () => {
    const vide = rapportMesureJuge([ligne()], new Map(), new Date('2026-11-21T10:00:00Z'));
    assert.match(vide, /Version du juge : pas encore mesuré/);
    assert.match(vide, /accord : pas encore mesuré/);
    for (const k of ['couples', 'accords', 'faux justes', 'faux graves', 'utilisable comme critère']) assert.match(vide, new RegExp(`- ${k} : pas encore mesuré\n`), k);
    assert.doesNotMatch(vide, / : 0\n/);
    assert.match(vide, /ne permet pas encore/);
    const r = rapportMesureJuge([ligne({ concordance: conc('meme_issue', 'meme_code'), avis: [juste] })], new Map(), new Date('2026-11-21T10:00:00Z'));
    assert.match(r, /\| tous \| 1 \| 1 \|/);
    assert.doesNotMatch(r, /NOTE SECRETE/);
  });
  it('importe ni la table de gravité ni le juge (SDK) : l\'application lit ce module', () => {
    const src = readFileSync(new URL('./mesure-juge.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from '[^']*(\/gravite|juge-concordance)\.ts'|from '@anthropic-ai/);
  });
});
