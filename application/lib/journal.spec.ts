// Journal du jour (tranche 4) : jour demandé, fenêtre, voisins, composition de la page, et rendu du composant (components/journal-jour.tsx) par
// react-dom/server, sans navigateur ni base (crochet de chargement du JSX, comme lib/fiche-validation-rendu.spec.ts). Les lectures sont prouvées sur
// Postgres par store/journal-jour.test.ts. Mutants attendus : lien de demande absent, section d'attente montrée un jour passé, ordre des sections
// changé, jour futur accepté, mot interdit (« ticket ») dans une ligne : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { JournalLu } from '../../store/journal-jour.ts';
import {
  LIENS_PAR_LIGNE, composerPage, estAujourdhui, fenetreDuJour, hrefDuJour, jourVoisin, liensMontres, lireJour, nomDuLien, nommerJournal, titreDuJour,
} from './journal.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { JOURNAL } from './vocabulaire-equipe.ts';
import { nommer } from '../../jobs/recapitulatif.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/navigation' ? 'next/navigation.js' : specifier === 'next/link' ? 'next/link.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Module = typeof import('../components/journal-jour.tsx');
const M = await import(new URL('../components/journal-jour.tsx', import.meta.url).href) as Module;
type Props = Parameters<Module['JournalDuJour']>[0];
const rendre = (p: Props): string => renderToStaticMarkup(createElement(M.JournalDuJour as ComponentType<Props>, p));
const texteVisible = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#x27;|&amp;|&quot;/g, ' ');

// Mardi 17 novembre 2026, 15 h à Paris.
const MAINTENANT = new Date('2026-11-17T14:00:00Z');
const AUJOURDHUI = { annee: 2026, mois: 11, jour: 17 };
const HIER = { annee: 2026, mois: 11, jour: 16 };
const JOUR_MS = 86_400_000;

const LU: JournalLu = {
  debut: new Date('2026-11-16T23:00:00Z'), fin: MAINTENANT, maintenant: MAINTENANT, observation: 'observation',
  fiches: [],
  laissees: [{ dossierId: 11, urgente: false }, { dossierId: 12, urgente: true }],
  reponses: [{ dossierId: 20, code: 'T11', fait: false }],
  prevues: [], annulees: 0, brouillons: 0, ticketsSimules: 0,
  tickets: [{ dossierId: 21, code: 'F1', fait: false }],
  clotures: [], classees: [], ignores: 0,
  attenteFuturlog: [{ dossierId: 40, code: 'F1', depuis: new Date(MAINTENANT.getTime() - 5 * JOUR_MS) }],
  attenteCliente: [],
  anomalies: { alertes: [], envoisEchec: 0, envoisIncertains: 0, ticketsEchec: 0, ticketsIncertains: 0, passagesEchec: 0, sujetsCoupes: [] },
};
const SUJETS = new Map<number, string | null>([[11, 'Suivi de colis'], [12, 'Livré non reçu'], [20, 'Suivi de colis'], [21, null], [40, 'Suivi de colis'], [7, 'Erreur de produit']]);
const NOMS = new Map<number, string | null>([[11, 'Camille E.'], [12, null]]);
const proprietes = (jour = AUJOURDHUI, lu = LU): Props => {
  const aujourdhui = estAujourdhui(jour, MAINTENANT);
  return {
    journal: composerPage(lu, jour, MAINTENANT), titre: titreDuJour(jour), precedent: hrefDuJour(jourVoisin(jour, -1)),
    suivant: aujourdhui ? null : hrefDuJour(jourVoisin(jour, 1)), aujourdhui: aujourdhui ? null : hrefDuJour(AUJOURDHUI), avis: null,
    attenteAilleurs: !aujourdhui, sujets: SUJETS, noms: NOMS,
  };
};

describe('journal du jour : jour demandé et fenêtre', () => {
  it('absent : aujourd’hui (Paris) sans avis ; valide et passé : ce jour', () => {
    assert.deepEqual(lireJour(undefined, MAINTENANT), { jour: AUJOURDHUI, avis: null });
    assert.deepEqual(lireJour('2026-11-16', MAINTENANT), { jour: HIER, avis: null });
    // 23 h 30 à Paris le 17 = 22 h 30 UTC : toujours le 17.
    assert.deepEqual(lireJour(undefined, new Date('2026-11-17T22:30:00Z')).jour, AUJOURDHUI);
  });

  it('refusé : forme fausse, date impossible, liste, futur ; aujourd’hui avec l’avis', () => {
    for (const v of ['2026-11-1', '17/11/2026', '2026-02-30', '2026-13-01', '1999-01-01', "2026-11-16' or 1=1", ['2026-11-16', '2026-11-15']]) {
      assert.deepEqual(lireJour(v, MAINTENANT), { jour: AUJOURDHUI, avis: JOURNAL.jourInconnu }, String(v));
    }
    assert.deepEqual(lireJour('2026-11-18', MAINTENANT), { jour: AUJOURDHUI, avis: JOURNAL.jourFutur });
  });

  it('fenêtre : [minuit, minuit suivant) de Paris, arrêtée à maintenant le jour même ; changement d’heure', () => {
    assert.deepEqual(fenetreDuJour(HIER, MAINTENANT), { debut: new Date('2026-11-15T23:00:00Z'), fin: new Date('2026-11-16T23:00:00Z') });
    assert.deepEqual(fenetreDuJour(AUJOURDHUI, MAINTENANT), { debut: new Date('2026-11-16T23:00:00Z'), fin: MAINTENANT });
    const oct = fenetreDuJour({ annee: 2026, mois: 10, jour: 25 }, MAINTENANT);
    assert.equal(oct.fin.getTime() - oct.debut.getTime(), 25 * 3_600_000);
  });

  it('voisins et liens : fin de mois, début d’année', () => {
    assert.equal(hrefDuJour(jourVoisin({ annee: 2026, mois: 11, jour: 30 }, 1)), '/journal?jour=2026-12-01');
    assert.equal(hrefDuJour(jourVoisin({ annee: 2027, mois: 1, jour: 1 }, -1)), '/journal?jour=2026-12-31');
    assert.equal(titreDuJour(AUJOURDHUI), 'mardi 17 novembre 2026');
    assert.equal(titreDuJour({ annee: 2026, mois: 12, jour: 1 }), 'mardi 1er décembre 2026');
  });

  it('noms : les mêmes que l’e-mail', () => {
    for (const c of ['T1', 'T11', 'T22', 'F1', 'F4', 'X1', 'BASE']) assert.equal(nommerJournal(c), nommer(c), c);
    assert.equal(nommerJournal('BASE'), 'Réponse tirée de la base');
  });

  it('nom du lien : celui du titre de la demande, jamais un numéro', () => {
    assert.equal(nomDuLien('Camille E.', 'Suivi de colis'), 'Camille E., suivi de colis');
    assert.equal(nomDuLien(null, 'Livré non reçu'), 'Demande, livré non reçu');
    assert.equal(nomDuLien(null, null), 'Demande');
    assert.equal(nomDuLien('Camille E.', null), 'Camille E.');
    assert.equal(nomDuLien(null, 'Demande'), 'Demande');
  });

  it('liens : douze au plus, puis le reste compté', () => {
    const ids = Array.from({ length: LIENS_PAR_LIGNE + 3 }, (_, i) => i + 1);
    assert.deepEqual(liensMontres(ids), { montres: ids.slice(0, LIENS_PAR_LIGNE), reste: 3 });
  });
});

describe('journal du jour : rendu', () => {
  it('aujourd’hui : en-tête d’observation, sections dans l’ordre du rapport, liens vers chaque demande, sans jour suivant', () => {
    const html = rendre(proprietes());
    assert.match(html, /Mode observation : le service n’envoie rien/);
    const ordre = ['a_faire', 'service', 'attente', 'anomalies'].map((c) => html.indexOf(`data-section="${c}"`));
    assert.ok(ordre.every((i) => i > 0));
    assert.deepEqual([...ordre].sort((a, b) => a - b), ordre);
    assert.match(html, /<a data-demande="11" href="\/dossiers\/11">Camille E\., suivi de colis<\/a>/, 'nom et sujet, comme le titre de la demande');
    assert.match(html, /<a data-demande="12" href="\/dossiers\/12">Demande, livré non reçu<\/a>/, 'sans nom vérifié');
    assert.match(html, /<a data-demande="21" href="\/dossiers\/21">Demande<\/a>/, 'sujet inconnu : « Demande »');
    assert.doesNotMatch(texteVisible(html), /n°\s*\d/, 'jamais le numéro de la demande (principe 1)');
    assert.match(html, /<a data-demande="40" href="\/dossiers\/40">/, 'attente de Futurlog avec son lien');
    assert.match(html, /Aurait ouvert une réclamation Futurlog \(colis immobile\) : 1\./);
    assert.match(html, /À Futurlog de répondre : 1, la plus ancienne depuis 5 jours\. Sans réponse, le service relance Futurlog tous les 5 jours\./);
    assert.match(html, /rel="prev" href="\/journal\?jour=2026-11-16"/);
    assert.doesNotMatch(html, /rel="next"/);
    assert.doesNotMatch(html, /data-attente="ailleurs"/);
  });

  it('jour passé : rien de l’état présent (attente, fiches à valider, sujets en pause, mode), jour suivant et retour à aujourd’hui', () => {
    const present: JournalLu = {
      ...LU, fiches: [{ dossierId: 7, code: 'F2', depuis: new Date(MAINTENANT.getTime() - JOUR_MS) }],
      anomalies: { ...LU.anomalies, sujetsCoupes: ['flux_1'] },
    };
    const html = rendre(proprietes(HIER, present));
    assert.doesNotMatch(html, /data-section="attente"/);
    assert.doesNotMatch(html, /Futurlog à valider|en pause|Mode observation/);
    assert.doesNotMatch(html, /data-demande="7"/);
    const ce = rendre(proprietes(AUJOURDHUI, present));
    assert.match(ce, /Réclamations Futurlog à valider : 1/, 'témoin : le jour même, la fiche est en tête');
    assert.match(ce, /Sujets en pause automatique, en ce moment : Suivi de colis\./);
    const avant = rendre({ ...proprietes(HIER, present), noms: undefined });
    assert.match(avant, /href="\/dossiers\/11">Demande, suivi de colis</, 'noms en cours de lecture : le sujet seul');
    assert.match(html, /data-attente="ailleurs"/);
    assert.match(html, /rel="next" href="\/journal\?jour=2026-11-17"/);
    assert.match(html, /Revenir à aujourd’hui/);
    assert.match(html, /Journée du lundi 16 novembre 2026\./);
  });

  it('lecture impossible : dite, aucune section ; avis d’un jour refusé', () => {
    const html = rendre({ ...proprietes(), journal: null, avis: JOURNAL.jourFutur });
    assert.match(html, /data-lecture="impossible"/);
    assert.match(html, /data-avis="jour"/);
    assert.doesNotMatch(html, /data-section=/);
  });

  it('aucun mot interdit pour l’équipe dans le texte rendu (« ticket », codes T1, F1, snake_case…)', () => {
    const lu: JournalLu = {
      ...LU, observation: 'reel', fiches: [{ dossierId: 7, code: 'F2', depuis: new Date(MAINTENANT.getTime() - 2 * JOUR_MS) }],
      reponses: [{ dossierId: 1, code: 'T1', fait: true }, { dossierId: 2, code: 'T19', fait: false }], prevues: [{ dossierId: 3, code: 'T12' }],
      tickets: [{ dossierId: 4, code: 'F1', fait: true }, { dossierId: 5, code: 'F5', fait: false }], clotures: [{ dossierId: 6 }], classees: [{ dossierId: 8 }], ignores: 2,
      attenteCliente: [{ dossierId: 9, depuis: new Date(MAINTENANT.getTime() - JOUR_MS) }],
      anomalies: { alertes: ['passage_manquant', 'disjoncteur_ouvert', 'controle_en_echec', 'envoi_en_attente', 'disjoncteur_ferme', 'disjoncteur_ouvert_manuel'], envoisEchec: 1, envoisIncertains: 1, ticketsEchec: 1, ticketsIncertains: 1, passagesEchec: 1, sujetsCoupes: ['flux_2'] },
    };
    for (const p of [proprietes(AUJOURDHUI, lu), proprietes(HIER, LU), { ...proprietes(), journal: null, avis: JOURNAL.jourInconnu }]) {
      const texte = texteVisible(rendre(p));
      assert.deepEqual(trouverMotsInterdits(texte), [], texte);
    }
  });
});
