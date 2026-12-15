// Compteurs du canvas et filtre motif / règle de la file (docs/application.md §3 bis). SQL lu par toSQL, comme store/tableau.test.ts ;
// la preuve sur Postgres est jouée sur une base locale jetable, hors suite (rapport du lot L4a).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { NOEUDS, cleDeSortie } from '../core/route/graphe.ts';
import { REGLE_DOUBLON_PLANIFIE } from '../core/route.ts';
import { FLUX } from './db.ts';
import { FLUX_DE_BRANCHE, compteursDeLignes, fluxDuNoeud, requeteComptesParSortie } from './canvas.ts';
import type { CompteSortie } from './canvas.ts';
import { PREFIXES_EXECUTEUR, SANS_FILTRE, conditionsFile, requeteFile } from './tableau.ts';

const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
const noeud = (id: string) => NOEUDS.find((n) => n.id === id)!;

describe('compteurs par sortie', () => {
  it('requête : hors rejeu, depuis le début de la période, groupée par la clé de sortie', () => {
    const q = requeteComptesParSortie(db, new Date('2026-11-05T10:00:00Z')).toSQL();
    assert.match(q.sql, /^select "route", "code_message", "motif", "regle", (?:"decisions"\.)?"message_gmail" ~ '\^\(envoi\|ticket\|decision\|manuel\|attente\|geste\|campagne\):', count\(\*\) from "decisions"/);
    assert.match(q.sql, /where \(not "decisions"\."version_routeur" like \$1 and not exists \(select 1 from "decisions" as "d_plus_recente" where "d_plus_recente"\."message_gmail" = "decisions"\."message_gmail" and "d_plus_recente"\."id" > "decisions"\."id" and "d_plus_recente"\."version_routeur" not like \$2\) and "decisions"\."decide_le" >= \$3\)/);
    assert.match(q.sql, /group by "decisions"\."route", "decisions"\."code_message", "decisions"\."motif", "decisions"\."regle", "decisions"\."message_gmail" ~ '\^\(envoi\|ticket\|decision\|manuel\|attente\|geste\|campagne\):'$/);
    assert.deepEqual(q.params, ['%-rejeu', '%\\-rejeu', '2026-11-05T10:00:00.000Z']); // lot L7a : une re-décision remplace l'origine du même message
    assert.doesNotMatch(requeteComptesParSortie(db, null).toSQL().sql, /decide_le/, 'depuis toujours : pas de borne');
  });

  it('chaque ligne va à son nœud ; une clé inconnue reste visible hors du graphe ; nœuds et reste font le total', () => {
    const lignes: CompteSortie[] = [
      { route: 'exception', codeMessage: null, motif: 'categorie_inconnue', regle: '§2 étape 1, §3.2 jeu fermé', n: 3, executeur: false }, // `menace` n'est plus un nœud (2026-11-24)
      { route: 'modele_brow_x', codeMessage: 'T9', motif: 't9_precision', regle: '§4 T9, §5.3 T9', n: 2, executeur: false },
      { route: 'modele_brow_x', codeMessage: 'T9', motif: 't9_precision', regle: '§4 point 7 (divergence_ab), §5.3 T9', n: 5, executeur: false },
      { route: 'aucune_action', codeMessage: null, motif: 'doublon_rattache', regle: REGLE_DOUBLON_PLANIFIE, n: 1, executeur: false },
      { route: 'exception', codeMessage: null, motif: 'signal_sante', regle: 'R8', n: 4, executeur: false },
      // Exceptions écrites par le passage et par l'exécuteur : même route, motifs que le routeur n'émet pas.
      { route: 'exception', codeMessage: null, motif: 'lecture_impossible', regle: '§2 étape 6 : 3 passages en échec de suite', n: 2, executeur: false },
      { route: 'exception', codeMessage: null, motif: 'ecriture_futurlog_ambigue', regle: '§6 processus coupé', n: 7, executeur: true },
      // Même motif que le routeur, autre route : une autre clé, donc hors du graphe (jamais comptée dans un nœud qui ne l'émet pas).
      { route: 'flux_2', codeMessage: 'T3', motif: 'categorie_inconnue', regle: '§2 étape 1, §3.2 jeu fermé', n: 1, executeur: false },
    ];
    const c = compteursDeLignes(lignes);
    assert.equal(c.parNoeud.get('categorie-inconnue'), 3);
    assert.equal(c.parNoeud.get('t9-precision'), 7, 'les huit règles de T9 font un nœud');
    assert.equal(c.parSortie.get(cleDeSortie({ route: 'modele_brow_x', code: 'T9', motif: 't9_precision', regle: '§4 point 7 (divergence_ab), §5.3 T9' })), 5);
    assert.equal(c.parNoeud.get('doublon-planifie'), 1);
    assert.equal(c.parNoeud.get('doublon-fil'), 0, 'même motif, autre règle : autre nœud');
    assert.equal(c.parNoeud.get('signal'), 4);
    assert.deepEqual(c.horsGraphe.map((l) => [l.motif, l.n]), [['ecriture_futurlog_ambigue', 7], ['lecture_impossible', 2], ['categorie_inconnue', 1]]);
    const somme = [...c.parNoeud.values()].reduce((a, b) => a + b, 0) + c.horsGraphe.reduce((a, l) => a + l.n, 0);
    assert.equal(c.total, 25);
    assert.equal(somme, c.total);
    assert.equal(c.parNoeud.size, NOEUDS.length, 'tout nœud a un compteur, zéro compris');
  });
});

describe('exceptions de l\'exécuteur des envois', () => {
  it('même clé qu\'une sortie du routeur : hors du graphe, jamais dans le nœud', () => {
    const c = compteursDeLignes([
      // jobs/actions.ts : ticket F1 ambigu (§6) et envoi Gmail ambigu parti, mêmes clés que deux sorties du routeur.
      { route: 'exception', codeMessage: null, motif: 'ecriture_futurlog_ambigue', regle: '§6', n: 2, executeur: true },
      { route: 'exception', codeMessage: null, motif: 'ecriture_ambigue_jamais_de_renvoi', regle: '§6 Gmail ambigu', n: 3, executeur: true },
      { route: 'exception', codeMessage: null, motif: 'ecriture_futurlog_ambigue', regle: '§6', n: 1, executeur: false },
    ]);
    assert.equal(c.parNoeud.get('suivi-f1-ambigu'), 1, 'seule la décision du routeur');
    assert.equal(c.parNoeud.get('envoi-ambigu'), 0);
    assert.deepEqual(c.horsGraphe.map((l) => [l.motif, l.n]), [['ecriture_ambigue_jamais_de_renvoi', 3], ['ecriture_futurlog_ambigue', 2]]);
    assert.equal(c.total, 6);
  });

  it('les préfixes de clé de jobs/actions.ts sont exactement ceux reconnus (decisionException : messageGmail = clé)', () => {
    const source = readFileSync(new URL('../jobs/actions.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.match(source, /messageGmail: e\.cle\b/);
    const prefixes = new Set([...source.matchAll(/\bcle\b[^`\n]*`(\w+):\$\{/g)].map((m) => m[1]!));
    assert.deepEqual([...prefixes].sort(), [...PREFIXES_EXECUTEUR].sort());
  });

  it('filtre de la file : décisions du routeur seulement, sans paramètre', () => {
    const q = requeteFile(db, { ...SANS_FILTRE, routeur: true }, null, 50).toSQL();
    assert.match(q.sql, /and not "decisions"\."message_gmail" ~ '\^\(envoi\|ticket\|decision\|manuel\|attente\|geste\|campagne\):'\)/);
    assert.doesNotMatch(requeteFile(db, SANS_FILTRE, null, 50).toSQL().sql, /message_gmail" ~/);
  });
});

describe('vue par flux', () => {
  it('le flux d\'une branche vient des envois de ses nœuds (fluxDeDecision), un seul par branche', () => {
    assert.deepEqual(Object.fromEntries(FLUX_DE_BRANCHE), {
      dossier_f2: ['flux_3'], dossier_f3: ['flux_4'], t9: ['precision'], livre_non_recu: ['flux_4'], suivi_colis: ['flux_1'],
      retractation: ['flux_2'], erreur_preparation: ['flux_3'], annulation: ['flux_1'],
      produit_defectueux: ['produit_defectueux'], partenariat: ['partenariat'], // lot 6 (T16, T18)
    });
  });

  it('une exception de branche suit son flux ; un contrôle commun n\'a pas de flux ; chaque flux a ses nœuds', () => {
    assert.deepEqual(fluxDuNoeud(noeud('suivi-preuve')), ['flux_1']);
    assert.deepEqual(fluxDuNoeud(noeud('t6')), ['flux_4'], 'T6 par modele_brow_x : flux du code');
    assert.deepEqual(fluxDuNoeud(noeud('pieces-rattachees')).sort(), ['flux_3', 'flux_4']);
    assert.deepEqual(fluxDuNoeud(noeud('categorie-inconnue')), []);
    // Flux déclarés au lot 1 (2026-11-16 : T15, T16, T18), sans nœud tant qu'aucune règle ne les émet : liste exacte, réduite par le lot qui les branche
    // (lot 5 : T15, nœud question-produit ; lot 6 : T16 et T18, nœuds defaut-t16 et partenariat-t18).
    const nonEmis: string[] = [];
    assert.deepEqual(fluxDuNoeud(noeud('question-produit')), ['question_produit']);
    assert.deepEqual(fluxDuNoeud(noeud('defaut-t16')), ['produit_defectueux']);
    assert.deepEqual(fluxDuNoeud(noeud('partenariat-t18')), ['partenariat']);
    assert.deepEqual(fluxDuNoeud(noeud('trop-tard-adresse')), ['flux_1'], 'exception de la branche annulation : flux de T13');
    for (const f of FLUX) assert.equal(NOEUDS.some((n) => fluxDuNoeud(n).includes(f)), !nonEmis.includes(f), f);
  });
});

describe('filtre motif et règle de la file', () => {
  it('motif et règle du graphe : égalités en fin de clause, valeurs en paramètres', () => {
    const q = requeteFile(db, { ...SANS_FILTRE, motif: 'doublon_rattache', regle: REGLE_DOUBLON_PLANIFIE }, null, 50).toSQL();
    assert.match(q.sql, /and "decisions"\."motif" = \$2 and "decisions"\."regle" = \$3\)/);
    assert.deepEqual(q.params.slice(0, 3), ['%-rejeu', 'doublon_rattache', REGLE_DOUBLON_PLANIFIE]);
    assert.doesNotMatch(requeteFile(db, SANS_FILTRE, null, 50).toSQL().sql, /"motif" =/);
  });

  it('liste fermée : un motif ou une règle hors du graphe est refusé', () => {
    assert.throws(() => conditionsFile({ ...SANS_FILTRE, motif: 'cliente@example.test' }), /motif inconnu/);
    assert.throws(() => conditionsFile({ ...SANS_FILTRE, regle: "R0' or 1=1" }), /règle inconnue/);
    assert.throws(() => conditionsFile({ ...SANS_FILTRE, motif: 'lecture_impossible' }), /motif inconnu/, 'hors du graphe : pas un nœud');
  });
});

describe('garde de source', () => {
  it('canvas.ts n\'importe ni connecteur ni job, n\'appelle aucune API, n\'écrit rien', () => {
    const source = readFileSync(new URL('./canvas.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from '\.\.\/(?:connectors|jobs)\//);
    assert.doesNotMatch(source, /\bfetch\(|\/send|gmail-envoi|futurlog-support|CreateSupportRequest|process\.env/);
    assert.doesNotMatch(source, /\.(?:insert|update|delete)\(/);
  });
});
