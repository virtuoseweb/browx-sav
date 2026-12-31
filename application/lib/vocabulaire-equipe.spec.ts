// Couverture et propreté du vocabulaire de l'équipe (docs/ux-equipe.md §4, lot U0) : chaque clé de lib/libelles.ts affichable à l'équipe a son
// mot d'équipe, ou est explicitement réservée à l'administration (`null` ou liste de réserve) ; aucun mot d'équipe ne contient un mot interdit.
// Les clés viennent des SOURCES (types du routeur, schéma, catégories, tables exportées de libelles.ts), jamais du fichier d'équipe lui-même.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { INTENTIONS, ROUTES } from '../../core/route/types.ts';
import { MOTIFS_DU_GRAPHE } from '../../core/route/graphe.ts';
import { MOTIFS_CONSTAT_LU } from '../../core/futurlog-mail.ts';
import {
  ETATS_FIL, MODES_PASSAGE, STATUTS_BROUILLON, STATUTS_CAMPAGNE, STATUTS_ENVOI, STATUTS_ENVOI_MANUEL, STATUTS_PASSAGE, STATUTS_TICKET,
  RAISONS_ECART, TYPES_ALERTE, TYPES_CAMPAGNE,
} from '../../store/schema.ts';
import { CATEGORIES_VUE } from '../../store/categories.ts';
import { FLUX } from '../../store/db.ts';
import {
  EXPEDITION_SHOPIFY, ISSUE_TRAITEMENT, LIBELLE_CLIENT, LIBELLE_EXCLUSION, LIBELLE_INTENTION, LIBELLE_RAISON_ECART, LIBELLE_ROUTE, LIBELLES_SEGMENT,
  MOTIFS_EXECUTEUR, MOTIFS_LIBELLES, REFUS_TRAITEMENT, libelleFlux, libelleMotif, libellePalier, libelleRfm,
} from './libelles.ts';
import { PERIODES_DERNIERE } from '../../connectors/shopify.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import * as V from './vocabulaire-equipe.ts';
import { raisonExacte } from './vocabulaire-categories.ts';

const trier = (a: readonly string[]) => [...a].sort();
const cles = (o: object) => trier(Object.keys(o));

// Toutes les chaînes d'un export (tables imbriquées comprises), avec leur chemin pour nommer l'échec.
function chaines(valeur: unknown, chemin: string, sortie: Array<[string, string]> = []): Array<[string, string]> {
  if (typeof valeur === 'string') sortie.push([chemin, valeur]);
  else if (Array.isArray(valeur)) valeur.forEach((v, i) => chaines(v, `${chemin}[${i}]`, sortie));
  else if (valeur !== null && typeof valeur === 'object') for (const [k, v] of Object.entries(valeur)) chaines(v, `${chemin}.${k}`, sortie);
  return sortie;
}

describe('couverture : chaque clé de libelles.ts affichable à l\'équipe a son mot', () => {
  const couverture: Array<[string, readonly string[], object]> = [
    ['intentions', INTENTIONS, V.SUJETS],
    ['intentions (libelles.ts)', Object.keys(LIBELLE_INTENTION), V.SUJETS],
    ['routes', ROUTES, V.ROUTES_EQUIPE],
    ['routes (libelles.ts)', Object.keys(LIBELLE_ROUTE), V.ROUTES_EQUIPE],
    ['flux d\'envoi', [...new Set([...FLUX, 'precision'])], V.FLUX_EQUIPE],
    ['catégories de la vue', CATEGORIES_VUE, V.CATEGORIES_EQUIPE],
    ['états de la demande', ETATS_FIL, V.ETATS_DEMANDE],
    ['états de la demande, groupes', ETATS_FIL, V.GROUPE_DE_ETAT],
    ['ouverture', ['ouvert', 'clos'], V.OUVERTURE_EQUIPE],
    ['modes', MODES_PASSAGE, V.MODES_EQUIPE],
    ['statuts d\'envoi', STATUTS_ENVOI, V.STATUT_ENVOI_EQUIPE],
    ['statuts de brouillon', STATUTS_BROUILLON, V.STATUT_BROUILLON_EQUIPE],
    ['statuts de réclamation', STATUTS_TICKET, V.STATUT_TICKET_EQUIPE],
    ['statuts d\'envoi de l\'équipe', STATUTS_ENVOI_MANUEL, V.STATUT_ENVOI_MANUEL_EQUIPE],
    ['statuts de passage', STATUTS_PASSAGE, V.STATUT_PASSAGE_EQUIPE],
    ['types de campagne', TYPES_CAMPAGNE, V.TYPE_CAMPAGNE_EQUIPE],
    ['statuts de campagne', STATUTS_CAMPAGNE, V.STATUT_CAMPAGNE_EQUIPE],
    ['types d\'alerte', TYPES_ALERTE, V.TYPE_ALERTE_EQUIPE],
    ['expédition Shopify', Object.keys(EXPEDITION_SHOPIFY), V.EXPEDITION_EQUIPE],
    ['cliente', Object.keys(LIBELLE_CLIENT), V.CLIENTE_EQUIPE],
    ['segments', Object.keys(LIBELLES_SEGMENT), V.SEGMENTS_EQUIPE],
    ['exclusions', Object.keys(LIBELLE_EXCLUSION), V.EXCLUSIONS_EQUIPE],
    ['raisons d\'écart', Object.keys(LIBELLE_RAISON_ECART), V.RAISONS_ECART_EQUIPE],
    ['issues d\'un geste', Object.keys(ISSUE_TRAITEMENT), V.ISSUE_TRAITEMENT_EQUIPE],
    ['refus du traitement d\'une demande (libelles.ts)', Object.keys(REFUS_TRAITEMENT), V.REFUS_TRAITEMENT_EQUIPE],
  ];
  for (const [nom, sources, equipe] of couverture) {
    it(`${nom} : mêmes clés que la source, aucune manquante ni orpheline`, () => {
      assert.deepEqual(cles(equipe), trier(sources));
    });
  }

  it('RFM et palier : valeurs de l\'énumération Shopify (non énumérables par le code, liste écrite ici), chacune connue de libelles.ts', () => {
    const rfm = ['CHAMPIONS', 'LOYAL', 'ACTIVE', 'NEW', 'PROMISING', 'NEEDS_ATTENTION', 'AT_RISK', 'ALMOST_LOST', 'PREVIOUSLY_LOYAL', 'DORMANT', 'PROSPECTS'];
    const palier = ['HIGH', 'MEDIUM', 'LOW'];
    for (const c of rfm) assert.notEqual(libelleRfm(c), c, `${c} inconnu de libelles.ts : liste de ce test à revoir`);
    for (const c of palier) assert.notEqual(libellePalier(c), c, `${c} inconnu de libelles.ts : liste de ce test à revoir`);
    assert.deepEqual(cles(V.PROFIL_ACHAT_EQUIPE), trier(rfm));
    assert.deepEqual(cles(V.PALIER_ACHAT_EQUIPE), trier(palier));
    assert.equal(V.profilAchatEquipe('INCONNU'), null);
    assert.equal(V.profilAchatEquipe('toString'), null);
    assert.equal(V.palierAchatEquipe('HIGH'), 'Devrait beaucoup acheter');
  });

  it('chaque flux a sa liste de sujets ; les flux numérotés ont un nom en clair (2026-12-15)', () => {
    for (const f of [...FLUX, 'precision']) assert.ok(V.FLUX_EQUIPE[f] !== undefined, f);
    for (const f of FLUX) assert.doesNotMatch(libelleFlux(f), /^Flux \d/, f);
    assert.notEqual(libelleFlux('precision'), V.FLUX_EQUIPE.precision);
  });
});

// Motifs levés par jobs/actions.ts (lever, exceptionGeste, annuler des lignes T66) dont l'équipe lit un mot propre. La liste est écrite ici ; le test « chaque motif levé » en
// relève la liste dans la source, de sorte qu'un motif levé sans mot casse ce fichier (suite V4-MOTIFS-EQUIPE-RESTE pour le reste de l'exécuteur).
const MOTIFS_EXECUTEUR_EQUIPE = [
  'preparation_impossible_annulation', 'preparation_impossible_adresse', 'geste_saisie_adresse_attendue', 'geste_renvoi_manque_position_coupee', 'geste_renvoi_manque_sans_lignes',
  'geste_renvoi_manque_lignes_invalides', 'geste_renvoi_manque_sans_dossier', 'geste_renvoi_manque_deja_ouvert', 'geste_trop_tard', 'geste_annulation_a_confirmer', 'geste_colis_parti', 'geste_renvoi_non_transmis',
  'geste_ordercancel_echec', 'geste_ordercancel_refuse', 'geste_ordercancel_ambigu', 'geste_ordercreate_refuse', 'geste_ordercreate_ambigu', 'geste_orderupdate_refuse', 'geste_orderupdate_ambigu', 'geste_tva_deja_identique', 'geste_tva_differente', 'geste_tva_illisible', 'geste_tva_relue_differente', 'geste_remboursement_a_faire',
  'geste_ticket_ouvert_suite_a_faire', 'ticket_ouvert_email_a_faire', 'planification_en_echec', 'planification_interrompue', 'envoi_non_planifie_rendu', 'envoi_non_planifie_a_personnaliser', 'envoi_non_replanifie',
  'envoi_refuse_brouillon_ferme', 'envoi_annule_fil_repris', 'envoi_annule_reponse_reclamation_coupee', 'envoi_annule_reponse_reclamation_non_validee', 'envoi_annule_reclamation_mail_futurlog_recu', 'envoi_annule_reclamation_close',
  'envoi_annule_reclamation_deja_repondue', 'fiche_produit_endommage_impossible',
  // Relances Futurlog (2026-11-30, exceptionRelance de jobs/actions.ts).
  'relance_futurlog_ambigue', 'relance_futurlog_refusee', 'relance_futurlog_sans_reponse', 'relance_futurlog_rendu_impossible',
];

// Relevé de TOUS les motifs que jobs/actions.ts peut écrire (V4-MOTIFS-EQUIPE-RESTE) : littéraux, listes fermées tirées de leur source, familles ouvertes (préfixe).
// Une expression passée à annuler / exceptionGeste / exceptionLigne / lever que ce relevé ne connaît pas fait ÉCHOUER le test : c'est la garantie « aucun motif sans mot ».
const SOURCE_ACTIONS = readFileSync(new URL('../../jobs/actions.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const lireSource = (chemin: string): string => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const segmentDe = (de: string, a: string): string => SOURCE_ACTIONS.slice(SOURCE_ACTIONS.indexOf(`async function ${de}(`), SOURCE_ACTIONS.indexOf(`async function ${a}(`));
const litteraux = (texte: string): string[] => [...texte.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]!);
const unions = (texte: string): string[] => litteraux(texte);
function motifsEmis(): { motifs: string[]; inconnus: string[] } {
  const motifs = new Set<string>();
  const inconnus: string[] = [];
  const auto = segmentDe('executerUn', 'executerDus');
  const manuel = segmentDe('executerUnManuel', 'traiterManuels');
  const reportsLus = [...auto.matchAll(/reporter\('([a-z_]+)'\)/g)].map((m) => m[1]!);
  const basesLues = [...(/async function rendreBase[\s\S]*?\n  }\n/.exec(SOURCE_ACTIONS)?.[0] ?? '').matchAll(/return '([a-z_]+)'/g)].map((m) => m[1]!).filter((r) => r !== 'rendu');
  const frereRetours = [...(/export function motifFreres[\s\S]*?\n}\n/.exec(lireSource('store/relance-fil.ts'))?.[0] ?? '').matchAll(/return '([a-z_]+)'/g)].map((m) => m[1]!);
  const signes = unions(/export type SigneFrere = ([^;]+);/.exec(lireSource('jobs/freres-gmail.ts'))?.[1] ?? '');
  const tardifs = unions(/gardeTemporelle\([\s\S]*?\): ([^{]+) \{/.exec(SOURCE_ACTIONS)?.[1] ?? '');
  const permis = unions(/motif: ('etat_change' \| 'lien_suivi_change')/.exec(SOURCE_ACTIONS)?.[1] ?? '');
  const portesT66 = unions(/porteT66\?\([^)]*\): Promise<null \| ([^>]+)>/.exec(SOURCE_ACTIONS)?.[1] ?? '');
  const portesRelance = unions(/porteRelance\?\([^)]*\): Promise<null \| ([^>]+)>/.exec(SOURCE_ACTIONS)?.[1] ?? '');
  // REDACTION-ENVOI-1220 : retours de rendreRedaction (jobs/actions.ts) et de redactionEnvoyable (core/redaction.ts, `issue_<x>` regroupés en `issue`), plus `position`.
  const redactionsLues = [
    ...[...(/async function rendreRedaction[\s\S]*?\n  }\n/.exec(SOURCE_ACTIONS)?.[0] ?? '').matchAll(/return '([a-z_]+)'/g)].map((m) => m[1]!),
    ...[...(/export function redactionEnvoyable[\s\S]*?\n}\n/.exec(lireSource('core/redaction.ts'))?.[0] ?? '').matchAll(/return '([a-z_]+)'/g)].map((m) => m[1]!),
    'issue', 'position',
  ];
  // FACTURE-SERVICE-0101 : motif du document fabriqué à l'envoi.
  const facturesLues = [...new Set([...(/async function documentsFacture[\s\S]*?\n  }\n/.exec(SOURCE_ACTIONS)?.[0] ?? '').matchAll(/return '([a-z_]+)'/g)].map((m) => m[1]!))];
  assert.deepEqual(facturesLues, ['facture'], 'relevé du motif de la facture');
  const refusConversation = ['gelee', 'deux_questions', 'relance_hors_echeance', 'sujet_pris'];
  assert.ok(redactionsLues.length === 20, 'relevé des motifs de la rédaction envoyée');
  redactionsLues.push(...facturesLues);
  assert.ok(reportsLus.length === 4 && basesLues.length >= 6 && frereRetours.length >= 4 && signes.length === 2 && tardifs.length === 3 && permis.length === 2 && portesT66.length === 5 && portesRelance.length === 2, 'relevé des listes fermées');
  // Expressions variables connues, avec les valeurs qu'elles peuvent prendre.
  const variables: Record<string, string[]> = {
    'permis.motif': permis, tardif: tardifs, motifFrere: frereRetours, dansGmail: signes, m: [...portesT66, ...portesRelance], 'c.raison': [],
    '`reports_${raison}`': reportsLus.map((r) => `reports_${r}`),
    '`fil_${analyse.raison}`': RAISONS_ECART.map((r) => `fil_${r}`),
    '`base_${b}`': [...basesLues.map((r) => `base_${r}`), 'base_position'],
    '`redaction_${b}`': redactionsLues.map((r) => `redaction_${r}`),
    '`conversation_${prevu.replace(/^conversation_/, \'\')`': refusConversation.map((r) => `conversation_${r}`),
    '`destinataire_refuse:${e instanceof ErreurGmail ? e.code : \'inconnu\'}`': [],
    '`rendu:${e.detail}`': [],
  };
  const lire = (texte: string, prefixe: (r: string) => string): void => {
    for (const m of texte.matchAll(/\bannuler\('([a-z0-9_:]+)'\)/g)) motifs.add(prefixe(m[1]!));
    for (const m of texte.matchAll(/\bannuler\(([^'][^)]*(?:\([^)]*\))?[^)]*)\)/g)) {
      const e = m[1]!.trim();
      if (e === 'detail' || e === 'l.id, detail') continue; // définition de la fonction, appel de depot.annuler (ligne du routeur sans exception)
      const valeurs = variables[e.startsWith('`conversation_${prevu') ? '`conversation_${prevu.replace(/^conversation_/, \'\')`' : e];
      if (valeurs === undefined) inconnus.push(`annuler(${e})`);
      else for (const v of valeurs) motifs.add(prefixe(v));
    }
  };
  lire(auto, (r) => (r === 't1_apres_enlevement' ? r : `envoi_annule_${r}`));
  for (const m of auto.matchAll(/'(rendu:[a-z_]+)'/g)) motifs.add(`envoi_annule_${m[1]}`);
  // manuel : `manuel_<raison avant « : »>` ; les raisons de controlerFilManuel (jobs/envoi-manuel.ts) sont relevées dans sa source.
  const raisonsManuel = [...lireSource('jobs/envoi-manuel.ts').matchAll(/refus\('([a-z_]+)'\)/g)].map((m) => m[1]!);
  const lireManuel = (texte: string): void => {
    for (const m of texte.matchAll(/\bannuler\('([a-z0-9_:]+)'\)/g)) motifs.add(`manuel_${m[1]!.split(':')[0]}`);
    for (const m of texte.matchAll(/\bannuler\(([^'][^)]*(?:\([^)]*\))?[^)]*)\)/g)) {
      const e = m[1]!.trim();
      if (e === 'detail') continue;
      if (e === 'c.raison') for (const r of [...raisonsManuel, 'destinataire_refuse', ...RAISONS_ECART.map((x) => `fil_${x}`)]) motifs.add(`manuel_${r}`);
      else if (e === 'motifFrere') for (const r of frereRetours) motifs.add(`manuel_${r}`);
      else if (e === 'dansGmail') for (const r of signes) motifs.add(`manuel_${r}`);
      else inconnus.push(`annuler manuel (${e})`);
    }
    for (const m of texte.matchAll(/exceptionManuelle\(\w+, '([a-z0-9_]+)'/g)) motifs.add(`manuel_${m[1]}`);
  };
  lireManuel(manuel);
  // Motifs directs : lever, exceptionLigne, exceptionGeste, clore (motif unique ou conditionnel), exceptionFiche, ticketSansEmail.
  for (const m of SOURCE_ACTIONS.matchAll(/\blever\(\{[^;]*?motif: ([^,}]+)/g)) for (const l of litteraux(m[1]!)) motifs.add(l);
  for (const m of SOURCE_ACTIONS.matchAll(/ticketSansEmail\(\w+, ('[a-z0-9_]+')(?:, \{ motif: ('[a-z_]+') \})?/g)) { motifs.add(m[1]!.slice(1, -1)); if (m[2]) motifs.add(m[2].slice(1, -1)); }
  for (const m of SOURCE_ACTIONS.matchAll(/exceptionLigne\(\w+, '([a-z0-9_]+)'/g)) motifs.add(m[1]!);
  for (const m of SOURCE_ACTIONS.matchAll(/(?:exceptionGeste\(\w+|clore\(\w+, \w+), ([^),]+)/g)) {
    const e = m[1]!.trim();
    const l = litteraux(e.includes(' ? ') ? e.slice(e.indexOf(' ? ')) : e);
    if (l.length > 0 && !e.includes('`')) for (const x of l) motifs.add(`geste_${x}`);
    else if (!['motif', 'sans_objet', 'detail'].includes(e) && !e.startsWith('`renvoi_main_non_conforme_') && !e.startsWith('`fiche_')) inconnus.push(`geste (${e})`);
  }
  for (const m of SOURCE_ACTIONS.matchAll(/exceptionFiche\(\w+, '([a-z_]+)'/g)) motifs.add(`remboursement_${m[1]}`);
  for (const m of SOURCE_ACTIONS.matchAll(/\{ motif: '([a-z0-9_]+)' \}/g)) motifs.add(m[1]!);
  // Relances Futurlog (2026-11-30) : exceptionRelance(ticket, clé, motif littéral ou ternaire de littéraux, urgente).
  for (const m of SOURCE_ACTIONS.matchAll(/exceptionRelance\(([^;]*?), (true|false|!sur)\)/g)) {
    const l = litteraux(m[1]!).filter((x) => x.startsWith('relance_futurlog_'));
    if (l.length === 0 && !m[1]!.includes('motif: string')) inconnus.push(`exceptionRelance (${m[1]})`);
    for (const x of l) motifs.add(x);
  }
  // Motifs de gestes et de remboursement listés par libelles.ts (un par clé de MOTIFS_ECRITURE) : leurs gabarits (`fiche_${conflit}`, `renvoi_main_non_conforme_${ecart}`, motif variable) n'ont pas de liste dans la source.
  for (const m of MOTIFS_EXECUTEUR) motifs.add(m);
  return { motifs: [...motifs], inconnus };
}

const EMIS = motifsEmis();

// Relevé des motifs de DÉCISION écrits hors de jobs/actions.ts (MOTIFS-EXECUTEUR-HORS-ACTIONS) : jobs/echeances.ts et tout store/*.ts (hors tests), par les trois
// constructeurs de sortie hors routeur (`exceptionHorsRouteur`, `aucuneActionHorsRouteur`) et l'assistant local `exception(` de store/constats-lus.ts. Le premier argument
// doit être un littéral, une constante `const NOM = '…'` de ces fichiers, un ternaire de littéraux ou `motifDuRefus(…)` (ses retours littéraux) ; toute autre expression
// (variable, gabarit) fait ÉCHOUER le test, comme pour actions.ts. Les motifs des tables de journal (journal_reglages.motif) ne sont pas des motifs de décision.
const sansCommentaires = (texte: string): string => texte.replace(/^\s*\/\/.*$/gm, '');
function premierArgument(texte: string, debut: number): string {
  let profondeur = 0; let guillemet: string | null = null;
  for (let i = debut; i < texte.length; i++) {
    const c = texte[i]!;
    if (guillemet !== null) { if (c === '\\') i++; else if (c === guillemet) guillemet = null; continue; }
    if (c === '\'' || c === '"' || c === '`') guillemet = c;
    else if (c === '(' || c === '[' || c === '{') profondeur++;
    else if (c === ')' || c === ']' || c === '}') { if (profondeur === 0) return texte.slice(debut, i).trim(); profondeur--; }
    else if (c === ',' && profondeur === 0) return texte.slice(debut, i).trim();
  }
  return texte.slice(debut).trim();
}
export function motifsHorsActions(sources: Readonly<Record<string, string>>): { motifs: string[]; inconnus: string[] } {
  const motifs = new Set<string>(); const inconnus: string[] = [];
  const textes = Object.entries(sources).map(([nom, brut]) => [nom, sansCommentaires(brut)] as const);
  const constantes = new Map<string, string>();
  for (const [, t] of textes) for (const m of t.matchAll(/\bconst ([A-Z][A-Z0-9_]*)(?: *: *string)? = '([a-z0-9_]+)'/g)) constantes.set(m[1]!, m[2]!);
  const retoursDe = (t: string, nom: string): string[] => {
    const f = new RegExp(`function ${nom}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(t);
    return f === null ? [] : [...f[1]!.matchAll(/return '([a-z0-9_]+)'/g)].map((m) => m[1]!);
  };
  for (const [nom, t] of textes) {
    for (const m of t.matchAll(/(?<!\w)(?<![^.]\.)(exceptionHorsRouteur|aucuneActionHorsRouteur|exception)\(/g)) {
      const debut = m.index! + m[0].length;
      if (m[1] === 'exception' && !/const exception = async \(motif: string\)/.test(t)) continue; // `exception(` n'est l'assistant des motifs que là où il est défini
      const arg = premierArgument(t, debut);
      const litt = /^'([a-z0-9_]+)'$/.exec(arg);
      const refus = /^(\w+)\([^()]*\)$/.exec(arg);
      if (litt !== null) motifs.add(litt[1]!);
      else if (constantes.has(arg)) motifs.add(constantes.get(arg)!);
      else if (arg === 'motif' && m[1] !== 'exception' && /async \(motif: string\)/.test(t)) continue; // paramètre de l'assistant local, ses appels sont relevés à part
      else if (refus !== null && retoursDe(t, refus[1]!).length > 0) for (const r of retoursDe(t, refus[1]!)) motifs.add(r);
      else if (arg.includes(' ? ') && litteraux(arg.slice(arg.indexOf(' ? '))).length === 2 && /^ \? '[a-z0-9_]+' : '[a-z0-9_]+'$/.test(arg.slice(arg.indexOf(' ? ')))) for (const l of litteraux(arg.slice(arg.indexOf(' ? ')))) motifs.add(l);
      else inconnus.push(`${nom} : ${m[1]}(${arg})`);
    }
  }
  return { motifs: [...motifs], inconnus };
}
const NOMS_HORS_ACTIONS = ['jobs/echeances.ts', 'jobs/passage.ts', ...readdirSync(new URL('../../store/', import.meta.url)).filter((f) => f.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(f) && !f.startsWith('schema')).map((f) => `store/${f}`)];
const HORS = motifsHorsActions(Object.fromEntries(NOMS_HORS_ACTIONS.map((n) => [n, readFileSync(new URL(`../../${n}`, import.meta.url), 'utf8')])));

describe('motifs : chaque motif de libelles.ts est traduit ou réservé, jamais les deux', () => {
  // Hors du graphe : motifs de l'exécuteur (lots L14, 3 et 5) et motifs que le routeur n'émet plus (garde calendaire de T10, produit défectueux sans
  // flux avant le lot 6 : décisions en base).
  const ecriture = [
    'envoi_annule_brouillon_equipe_autre_fil', 'manuel_brouillon_equipe_autre_fil', 'envoi_annule_etat_change', 'envoi_annule_lien_suivi_change',
    'envoi_annule_commande_en_preparation_en_retard', 'envoi_annule_mouvement_plus_recent', 'reponse_attente_suite_equipe',
    'envoi_annule_trop_tard_a_revoir', 'envoi_annule_commande_deja_traitee',
    'envoi_annule_conversation_gelee', 'envoi_annule_conversation_deux_questions', 'envoi_annule_conversation_relance_hors_echeance', 'envoi_annule_conversation_sujet_pris', 'envoi_annule_ombre_seule', 'envoi_annule_brouillon_ferme', 'envoi_annule_moteur_coupe',
    'ticket_commande_deja_traitee', 'ticket_commande_illisible', 'mail_futurlog_a_lire', 'reclamation_colis_livre', 'echeance_sans_reponse',
    ...MOTIFS_CONSTAT_LU,
    'commande_en_preparation_trop_ancienne', 'intention_produit_defectueux_sans_flux',
    // Réunion Brow.X du 2026-11-30 : motifs supprimés du routeur (Mondial Relay, DPD, remboursement demandé sur un livré non reçu), gardés pour les décisions en base.
    'livre_non_recu_mondial_relay', 'attestation_dpd_incomplete', 'livre_non_recu_remboursement_demande',
    // Revue de la vague 3 : motifs de l'exécuteur traduits en mots d'équipe (MOTIFS_EQUIPE), faute de quoi l'équipe lisait « Demande à lire ».
    ...MOTIFS_EXECUTEUR_EQUIPE, ...EMIS.motifs, ...HORS.motifs,
  ];
  it('les motifs du graphe sont exactement ceux de libelles.ts', () => {
    assert.deepEqual(trier(MOTIFS_LIBELLES), trier(MOTIFS_DU_GRAPHE));
  });
  it('MOTIFS_EQUIPE et MOTIFS_RESERVES_ADMIN partitionnent MOTIFS_LIBELLES, plus les motifs hors graphe (exécuteur, historique)', () => {
    const equipe = Object.keys(V.MOTIFS_EQUIPE);
    const reserves = [...V.MOTIFS_RESERVES_ADMIN];
    assert.deepEqual(equipe.filter((k) => reserves.includes(k)), [], 'une clé ne peut pas être traduite ET réservée');
    assert.equal(new Set(reserves).size, reserves.length, 'doublon dans la réserve');
    assert.deepEqual(trier([...equipe, ...reserves]), trier([...new Set([...MOTIFS_LIBELLES, ...ecriture])]));
  });
  it('chaque motif que jobs/actions.ts peut écrire a son mot d\'équipe propre et son libellé, jamais le repli ni la réserve (mutant : retirer une entrée casse ce test)', () => {
    assert.deepEqual(EMIS.inconnus, [], 'expression de motif que le relevé ne connaît pas : l\'ajouter à motifsEmis');
    assert.ok(EMIS.motifs.length >= 150, `relevé de la source : ${EMIS.motifs.length} motifs`);
    assert.deepEqual(EMIS.motifs.filter((m) => V.motifEquipe(m) === null || V.motifEquipe(m) === V.PHRASES.motifALire), [], 'motif écrit sans mot d\'équipe propre');
    assert.deepEqual(EMIS.motifs.filter((m) => V.MOTIFS_RESERVES_ADMIN.includes(m)), [], 'motif écrit gardé au repli');
    assert.deepEqual(EMIS.motifs.filter((m) => libelleMotif(m) === null), [], 'motif écrit sans libellé d\'administration');
  });
  it('chaque motif écrit par jobs/echeances.ts et store/*.ts a son mot d\'équipe propre et son libellé (MOTIFS-EXECUTEUR-HORS-ACTIONS)', () => {
    assert.deepEqual(HORS.inconnus, [], 'expression de motif que motifsHorsActions ne connaît pas : l\'ajouter au relevé');
    // Ancres : chaque fichier relevé doit contribuer (retirer jobs/echeances.ts ou un store du relevé fait échouer ce test).
    for (const m of ['echeance_sans_reponse', 'reclamation_colis_livre', 'adresse_client_invalide', 'mail_futurlog_a_lire', 'envoi_annule_fil_repris', 'constat_lu_impossible', 'constat_lu_sans_lignes', 'constat_lu_deja_ouvert', 'constat_lu_position_coupee', 'constat_lu_renvoi_prepare', 'formulaire_non_conforme', 'lecture_impossible', 'doublon_non_authentifie', 'piece_jointe_inattendue', 'pieces_non_lues']) {
      assert.ok(HORS.motifs.includes(m), `${m} non relevé`);
    }
    assert.ok(NOMS_HORS_ACTIONS.includes('jobs/echeances.ts') && NOMS_HORS_ACTIONS.includes('jobs/passage.ts') && NOMS_HORS_ACTIONS.includes('store/constats-lus.ts') && NOMS_HORS_ACTIONS.length >= 40, NOMS_HORS_ACTIONS.length.toString());
    // Revue adverse de la vague 7 : le mot se juge sur le chemin de l'écran (raisonExacte, qui lit FIXES avant motifEquipe), jamais sur motifEquipe seul : un motif de la
    // réserve sans mot fixe rend « Demande à lire » à l'écran et échoue ici ; piece_jointe_inattendue, réservé, a son mot fixe.
    assert.deepEqual(HORS.motifs.filter((m) => raisonExacte(m) === null || raisonExacte(m) === V.PHRASES.motifALire), [], 'motif écrit sans mot d\'équipe propre à l\'écran');
    assert.deepEqual(HORS.motifs.filter((m) => libelleMotif(m) === null), [], 'motif écrit sans libellé d\'administration');
  });
  it('le relevé hors actions : un motif neuf sans mot est relevé puis refusé, une expression inconnue fait échouer (mutants : relevé tolérant)', () => {
    const neuf = motifsHorsActions({ 'jobs/echeances.ts': 'const MOTIF_NEUF = \'motif_sans_mot_xyz\';\nexceptionHorsRouteur(MOTIF_NEUF, \'R\');', 'store/x.ts': 'exceptionHorsRouteur(\'autre_sans_mot_xyz\', \'R\'); aucuneActionHorsRouteur(a ? \'un_a\' : \'un_b\', \'R\');' });
    assert.deepEqual(neuf.inconnus, []);
    assert.deepEqual(neuf.motifs.sort(), ['autre_sans_mot_xyz', 'motif_sans_mot_xyz', 'un_a', 'un_b']);
    assert.deepEqual(neuf.motifs.filter((m) => V.motifEquipe(m) === null), ['autre_sans_mot_xyz', 'motif_sans_mot_xyz', 'un_a', 'un_b'].sort(), 'le contrôle de mot refuse un motif inconnu');
    const inconnu = motifsHorsActions({ 'store/y.ts': 'exceptionHorsRouteur(`gabarit_${x}`, \'R\'); exceptionHorsRouteur(variable, \'R\'); exceptionHorsRouteur(CONSTANTE_INCONNUE, \'R\');' });
    assert.equal(inconnu.inconnus.length, 3);
    assert.deepEqual(inconnu.motifs, []);
    assert.deepEqual(motifsHorsActions({ 'store/s.ts': 'x({ ...exceptionHorsRouteur(\'par_etalement\', \'R\'), urgente: true }); o.exception(\'methode\');' }).motifs, ['par_etalement'], 'un appel étalé (...) est relevé, une méthode `.exception(` ne l\'est pas');
    assert.deepEqual(motifsHorsActions({ 'store/z.ts': '// exceptionHorsRouteur(\'dans_un_commentaire\', \'R\')' }).motifs, []);
  });
  it('les familles ouvertes (texte non rendu, adresse refusée) ont un mot par préfixe', () => {
    for (const m of ['envoi_annule_rendu:variable_manquante:prenom', 'envoi_annule_destinataire_refuse:destinataire_propre_adresse']) {
      assert.notEqual(V.motifEquipe(m), null, m);
      assert.notEqual(V.motifEquipe(m), V.PHRASES.motifALire, m);
      assert.notEqual(libelleMotif(m), null, m);
    }
    assert.equal(V.motifEquipe('envoi_annule_inventé:x'), null);
  });
  it('les motifs hors graphe (non exportés par libelles.ts) y sont bien connus', () => {
    for (const m of ecriture) assert.notEqual(libelleMotif(m), null, m);
  });
  it('un motif traduit a son mot, un motif réservé le repli, un code inconnu rien', () => {
    assert.equal(V.motifEquipe('divergence_ab'), 'Message pas compris, à lire');
    assert.equal(V.motifEquipe('texte_masque'), V.PHRASES.motifALire);
    assert.equal(V.motifEquipe('motif_invente'), null);
    assert.equal(V.motifEquipe('toString'), null);
  });

  // Familles du §4, ancrées sur le libellé d'administration pour que le test casse si libelles.ts renomme un motif.
  const prefixes: Array<[string, string, number]> = [
    ['Lectures en désaccord', 'Message pas compris, à lire', 3],
    ['Classification manquante', 'Lecture automatique en échec : à lire', 1],
    ['Classification sans appui', 'Message pas compris, à lire', 1],
    ['Brouillon de suivi refusé', 'Réponse reportée à la tournée suivante', 2],
    ['Pièces', 'Photos à regarder', 3],
    ['Catégorie du formulaire', 'Formulaire de contact : sujet inconnu', 2],
    ['Envoi incertain', 'Envoi non confirmé : vérifiez dans Gmail', 2],
    ['Portail en échec', 'Le portail de retour ne marche pas', 1],
    ['Réponse hors du cadre attendu', 'Réponse inattendue, à lire', 1],
    ['N° de commande ancien', 'Commande ancienne', 1],
  ];
  for (const [prefixe, mot, n] of prefixes) {
    it(`« ${prefixe}… » (${n} motif${n > 1 ? 's' : ''}) devient « ${mot} »`, () => {
      const motifs = MOTIFS_LIBELLES.filter((m) => libelleMotif(m)!.startsWith(prefixe));
      assert.equal(motifs.length, n, `${prefixe} : ${motifs.join(', ')}`);
      for (const m of motifs) assert.equal(V.MOTIFS_EQUIPE[m], mot, m);
    });
  }
  it('« Précision… » (T9) : le §4 annonce cinq motifs ; quatre libellés commencent par « Précision », le cinquième est « Demande de précision au client »', () => {
    const motifs = MOTIFS_LIBELLES.filter((m) => /^Précision/.test(libelleMotif(m)!) || libelleMotif(m) === 'Demande de précision au client');
    assert.equal(motifs.length, 5, motifs.join(', '));
    for (const m of motifs) assert.equal(V.MOTIFS_EQUIPE[m], 'Question posée à la cliente', m);
    // Les refus de la précision (veto_t9, veto_t9_livre_non_recu) ne sont PAS une question posée : réservés, faute de mot dans le §4.
    assert.equal(V.MOTIFS_EQUIPE.veto_t9, undefined);
    assert.ok(V.MOTIFS_RESERVES_ADMIN.includes('veto_t9_signal'));
    assert.ok(V.MOTIFS_RESERVES_ADMIN.includes('veto_t9_vocabulaire'));
    assert.ok(!V.MOTIFS_RESERVES_ADMIN.includes('veto_t9'));
  });
  it('état logistique inconnu et états incohérents disent la même chose', () => {
    assert.equal(V.MOTIFS_EQUIPE.state_code_inconnu, 'Futurlog et Shopify ne disent pas la même chose');
    assert.equal(V.MOTIFS_EQUIPE.etat_incoherent_futurlog_shopify, 'Futurlog et Shopify ne disent pas la même chose');
  });
});

describe('propreté : aucun mot d\'équipe ne contient un mot interdit', () => {
  // Les clés de réserve sont des codes d'administration, jamais rendus : seuls les mots rendus comptent.
  const toutes = Object.entries(V)
    .filter(([nom, v]) => typeof v !== 'function' && nom !== 'MOTIFS_RESERVES_ADMIN' && nom !== 'TRANSPORTEURS_PREFIXES')
    .flatMap(([nom, v]) => chaines(v, nom));

  it('le module expose bien du texte à vérifier', () => {
    assert.ok(toutes.length > 200, `seulement ${toutes.length} chaînes`);
  });
  it('aucune chaîne du vocabulaire de l\'équipe ne contient un mot interdit', () => {
    const fautives = toutes.map(([chemin, texte]) => ({ chemin, texte, mots: trouverMotsInterdits(texte).map((m) => m.mot) })).filter((x) => x.mots.length > 0);
    assert.deepEqual(fautives, []);
  });
  it('« Profil d\'achat » reste permis', () => {
    assert.deepEqual(trouverMotsInterdits('Profil d\'achat'), []);
  });
  it('typographie : pas de tiret cadratin, pas d\'espace en bout, pas d\'accolade de gabarit restée', () => {
    for (const [chemin, texte] of toutes) {
      assert.ok(!/[—–]/.test(texte), `${chemin} : tiret long`);
      assert.ok(texte === texte.trim() || chemin.endsWith('sujetEnPause.courte'), `${chemin} : espace en bout`);
      assert.ok(!/[{}]/.test(texte), `${chemin} : gabarit`);
    }
  });
});

describe('refus : chaque code des unions du code a son mot', () => {
  // `satisfies` prouve la couverture à la compilation (tsc) ; ici les unions sont relues dans les SOURCES, pour que node la prouve aussi.
  const union = (fichier: string, nom: string): string[] => {
    const source = readFileSync(new URL(fichier, import.meta.url), 'utf8');
    const debut = source.indexOf(`export type ${nom} =`);
    assert.ok(debut >= 0, `${nom} introuvable dans ${fichier}`);
    const bloc = source.slice(debut, source.indexOf(';', debut));
    return [...bloc.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]!);
  };
  const cas: Array<[string, string, object]> = [
    ['./envoi-manuel.ts', 'CodeRefusManuel', V.REFUS_MANUEL],
    ['../../store/reglages.ts', 'CodeRefus', V.REFUS_REGLAGE],
    ['../../store/reglages.ts', 'CodeRefusMain', V.REFUS_MAIN],
    ['../../store/traitement.ts', 'CodeRefusTraitement', V.REFUS_TRAITEMENT_EQUIPE],
    ['../../store/modeles.ts', 'CodeRefusModele', V.REFUS_MODELE],
  ];
  for (const [fichier, nom, table] of cas) {
    it(`${nom} : mêmes codes que la table d'équipe`, () => assert.deepEqual(cles(table), trier(union(fichier, nom))));
  }
  it('les refus du §4 sont écrits mot pour mot', () => {
    assert.equal(V.REFUS_MANUEL.texte_caracteres, 'Un caractère invisible s’est glissé. Retapez le texte.');
    assert.equal(V.REFUS_MANUEL.fil_refuse, 'La cliente a écrit entre-temps. Relisez son message avant d’envoyer.');
    assert.equal(V.REFUS_REGLAGE.auteur_invalide, 'Reconnectez-vous.');
    assert.equal(V.REFUS_MANUEL.arret_actif, 'Le service est en pause : rien ne part. Simon peut le relancer.');
    assert.equal(V.REFUS_MANUEL.envoi_manuel_coupe, 'Vos envois ne sont pas encore ouverts. Préparez le texte, Simon les ouvrira.');
  });
});

describe('dictionnaire du §4 : mots clés', () => {
  it('navigation, états, boutons et sujets', () => {
    assert.deepEqual(Object.values(V.NAVIGATION).slice(0, 8), ['Aujourd’hui', 'À traiter', 'À confirmer', 'Clientes', 'Mes chiffres', 'E-mails clientes', 'Base de connaissance', 'Réglages']); // lot C : entrée Remboursements, renommée « À confirmer » (D7) ; lot K5 : Base de connaissance
    assert.equal(V.RECHERCHE_INDICATIF, 'Nom, e-mail ou n° de commande');
    assert.equal(V.MODES_EQUIPE.ombre, 'J’observe');
    assert.equal(V.MODES_EQUIPE.brouillon, 'Je prépare pour essai, rien ne part');
    assert.equal(V.MODES_EQUIPE.envoi, 'Je réponds seule');
    assert.equal(V.BOUTONS.jeMenOccupe, 'Je m’en occupe');
    assert.equal(V.BOUTONS.serviceReprend, 'Le service peut reprendre');
    assert.equal(V.BOUTONS.regle, 'C’est réglé');
    assert.equal(V.BOUTONS.pasRegle, 'Pas réglé');
    assert.equal(V.SUJETS.autre_sav, 'Autre');
    assert.equal(V.SUJET_QUESTION_AVANT_ACHAT, 'Question avant achat');
    assert.equal(V.FLUX_EQUIPE.precision, 'Question à la cliente');
    assert.equal(V.CLIENTE_EQUIPE.connu, 'Cliente Brow.X');
  });
  it('les sujets de l\'équipe reprennent LIBELLE_INTENTION, sauf « Autre » pour les trois intentions hors des sujets', () => {
    for (const i of INTENTIONS) {
      if (['autre_sav', 'hors_perimetre', 'sans_demande'].includes(i)) assert.equal(V.SUJETS[i], 'Autre', i);
      else assert.equal(V.SUJETS[i], LIBELLE_INTENTION[i].replaceAll('\'', '\u2019'), i);
    }
  });
  it('la table de vérité de l\'état couvre les huit lignes du §2', () => {
    assert.deepEqual(cles(V.PHRASES_ETAT), trier([
      'pause', 'observeDepartImmediat', 'observeDepartTournee', 'observeEnvoiCoupe', 'prepare', 'repondSeule', 'sujetEnPause', 'illisible',
    ]));
    assert.equal(V.PHRASES_ETAT.pause.courte, 'En pause, rien ne part');
    assert.equal(V.PHRASES_ETAT.illisible.courte, 'État inconnu, rien ne part');
  });
  it('transporteurs : nom en clair, jamais le code', () => {
    assert.equal(V.transporteurEquipe('COLISPRIVE'), 'Colis Privé');
    assert.equal(V.transporteurEquipe('MRE_24R'), 'Mondial Relay');
    assert.equal(V.transporteurEquipe('GLS_DEU'), 'GLS');
    assert.equal(V.transporteurEquipe('CHR_13P'), 'Chronopost');
    assert.equal(V.transporteurEquipe('ENL_COL'), 'Enlèvement à l’entrepôt');
    for (const [c, nom] of [['CPS_72A', 'Colis Privé'], ['CPA_72A', 'Colis Privé'], ['C2S_X', 'Chronopost'], ['CHS_X', 'Chronopost'], ['CEX_X', 'Colissimo'], ['CAC_X', 'Colissimo'], ['XYZ_1', 'Transporteur inconnu']] as const) assert.equal(V.transporteurEquipe(c), nom, c);
    assert.equal(V.transporteurEquipe(null), 'Transporteur inconnu');
    assert.equal(V.transporteurEquipe('toString'), 'Transporteur inconnu');
    for (const c of ['COLISPRIVE', 'MRE_24R', 'GLS_DEU', 'DPD_X', 'CPR_72A', 'UPS_ST', 'DHL_X', 'ENL_COL']) assert.deepEqual(trouverMotsInterdits(V.transporteurEquipe(c)), [], c);
  });
});

// Chantier « Mes chiffres », lot P : chaque période de « dernière commande » du connecteur a son libellé dans la liste déroulante de la page Clientes.
// Sans libellé, le lien « Voir ces clientes » d'un groupe filtre bien côté serveur, mais la liste affiche « toutes » et le premier clic sur « Filtrer » perd le filtre.
describe('P · périodes de dernière commande de la page Clientes', () => {
  it('chaque clé de PERIODES_DERNIERE a un libellé d\'équipe, et seulement elles ; aucun mot interdit', () => {
    assert.deepEqual(trier(Object.keys(V.PERIODES_DERNIERE_LIBELLES)), trier(Object.keys(PERIODES_DERNIERE)));
    for (const [cle, texte] of Object.entries(V.PERIODES_DERNIERE_LIBELLES)) {
      assert.ok(texte.trim() !== '', cle);
      assert.deepEqual(trouverMotsInterdits(texte), [], cle);
    }
  });
  it('la page Clientes remplit ses deux listes déroulantes avec ces libellés, sans copie locale', () => {
    // Le sélecteur de l'équipe vit dans components/carnet-equipe.tsx, celui de l'administration dans la page.
    const page = readFileSync(new URL('../app/(app)/clients/(liste)/page.tsx', import.meta.url), 'utf8')
      + readFileSync(new URL('../components/carnet-equipe.tsx', import.meta.url), 'utf8');
    assert.match(page, /PERIODES_DERNIERE_LIBELLES/);
    assert.doesNotMatch(page, /const PERIODES\b/);
    assert.equal(page.match(/Object\.entries\(PERIODES_DERNIERE_LIBELLES\)\.map/g)?.length, 2, 'les deux sélecteurs « Dernière commande »');
  });
});
