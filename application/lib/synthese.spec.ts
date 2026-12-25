// Synthèse d'une tournée (SYNTHESE-TOURNEE-1224) : composition et rendu, sans navigateur ni base. Les lectures sont prouvées sur Postgres par
// application/lib/synthese-base.spec.ts. Données fictives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { composerSynthese, dateTournee, lireTournee, raisonEnPhrase, sujetRetenu, texteDuGabarit } from './synthese.ts';
import type { DemandeLue } from './synthese.ts';
import { A_DECIDER, SYNTHESE } from './vocabulaire-synthese.ts';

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

type Module = typeof import('../components/synthese-tournee.tsx');
const M = await import(new URL('../components/synthese-tournee.tsx', import.meta.url).href) as Module;
type Props = Parameters<Module['SyntheseTournee']>[0];
const MAINTENANT = new Date('2026-11-17T14:00:00Z');
const rendre = (p: Partial<Props>): string => renderToStaticMarkup(createElement(M.SyntheseTournee as ComponentType<Props>, {
  synthese: null, vide: false, titre: 'Tournée du mardi 17 novembre, 11 h 00', echec: false, avis: null, precedente: null, suivante: null, derniere: null, validations: [], sujets: new Map(), maintenant: MAINTENANT, ...p,
}));
const visible = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#x27;|&amp;|&quot;/g, ' ').replace(/\s+/g, ' ');
const lue = (o: Partial<DemandeLue> = {}): DemandeLue => ({
  dossier: 1, cle: 'suivi_colis', sujet: 'Suivi de colis', groupe: 'aVous', ignoree: false, urgente: false, raison: null, reponse: null, envoi: null, ticket: null, suiteAnnoncee: false,
  futurlogARepondu: false, fiche: false, geste: false, ...o,
});

describe('synthèse : composition', () => {
  it('compte par demande et met les notifications à part', () => {
    const s = composerSynthese([
      lue({ dossier: 1 }), lue({ dossier: 2, groupe: 'traitees', reponse: { code: 'T1', gabarit: null } }), lue({ dossier: 3, groupe: 'autre', ignoree: true }), lue({ dossier: 4, groupe: 'reglees' }),
    ]);
    assert.deepEqual([s.demandes, s.reponses, s.sansSuite], [3, 1, 1]);
    assert.deepEqual([s.aVous, s.traitees, s.suivies].map((l) => l.map((x) => x.dossier)), [[1], [2], [4]]);
  });
  it('les urgentes puis les réclamations d’abord ; une réclamation dit la décision à prendre', () => {
    const s = composerSynthese([lue({ dossier: 1 }), lue({ dossier: 2, cle: 'produit_defectueux' }), lue({ dossier: 3, urgente: true })]);
    assert.deepEqual(s.aVous.map((l) => l.dossier), [3, 2, 1]);
    assert.equal(s.reclamations, 1);
    assert.equal(s.aVous[1]!.action, A_DECIDER.produit_defectueux!.action);
  });
  it('ce qui est déjà préparé passe avant la décision du sujet', () => {
    const action = (o: Partial<DemandeLue>) => composerSynthese([lue({ cle: 'suivi_retour', ...o })]).aVous[0]!.action;
    assert.equal(action({ fiche: true, futurlogARepondu: true }), SYNTHESE.validerFiche);
    assert.equal(action({ geste: true }), SYNTHESE.confirmerAction);
    assert.equal(action({ futurlogARepondu: true }), SYNTHESE.lireFuturlog);
    assert.equal(action({ cle: 'autre_sav', suiteAnnoncee: true }), SYNTHESE.donnerSuite);
    assert.equal(action({ cle: 'autre_sav' }), SYNTHESE.lireEtRepondre);
  });
  it('une réclamation ouverte par le service se voit, et n’est jamais redemandée à l’équipe', () => {
    const o = { cle: 'erreur_preparation', ticket: { code: 'F2', incertain: false } };
    const s = composerSynthese([lue({ dossier: 1, ...o }), lue({ dossier: 2, ...o, groupe: 'futurlog' })]);
    assert.equal(s.ouvertes, 2);
    assert.equal(s.aVous[0]!.action, SYNTHESE.reclamationOuverte);
    assert.deepEqual(s.traitees.map((l) => [l.dossier, l.ticket?.nom]), [[2, 'erreur de préparation']]);
    assert.ok(!visible(rendre({ synthese: s })).includes('n’a pas répondu'));
  });
  it('un départ incertain ou à venir n’est jamais « pas répondu » : vérifier avant d’écrire', () => {
    const s = composerSynthese([lue({ dossier: 1, envoi: 'incertaine', fiche: true }), lue({ dossier: 2, envoi: 'prevue' }), lue({ dossier: 3, ticket: { code: 'F1', incertain: true } })]);
    assert.deepEqual(s.aVous.map((l) => l.action), [SYNTHESE.verifierDepart, SYNTHESE.attendreDepart, SYNTHESE.verifierReclamation]);
    assert.deepEqual([s.reponses, s.ouvertes], [0, 0]);
    assert.ok(!visible(rendre({ synthese: s })).includes('n’a pas répondu'));
  });
  it('une demande qui n’attend plus l’équipe ne réclame rien', () => {
    assert.equal(composerSynthese([lue({ groupe: 'reglees', cle: 'produit_defectueux' })]).suivies[0]!.action, null);
  });
  it('un sujet vague cède à une réclamation lue ; un sujet précis ne cède jamais ; deux lectures en désaccord ne décident rien', () => {
    assert.equal(sujetRetenu(null, 'erreur_preparation', 'erreur_preparation', 'piece_jointe_seule'), 'erreur_preparation');
    assert.equal(sujetRetenu('autre_sav', null, null, 'erreur_preparation'), 'erreur_preparation');
    assert.equal(sujetRetenu('suivi_retour', 'erreur_preparation', 'erreur_preparation', null), 'suivi_retour');
    assert.equal(sujetRetenu(null, 'produit_defectueux', 'autre_sav', 'piece_jointe_seule'), null);
  });
  it('le texte envoyé perd sa salutation et ses variables', () => {
    assert.equal(texteDuGabarit('Bonjour {prenom},\n\nVotre commande {commande} est partie.'), 'Votre commande (n° de sa commande) est partie.');
    assert.equal(texteDuGabarit(null), null);
  });
  it('numéro de tournée strict, date de Paris, raison en milieu de phrase', () => {
    assert.deepEqual(['285', '0', '-1', '1 or 1', undefined].map(lireTournee), [285, null, null, null, null]);
    assert.equal(dateTournee(new Date('2026-12-24T18:35:00Z')), 'jeudi 24 décembre, 19\u00a0h\u00a035');
    assert.equal(raisonEnPhrase('Livré non reçu : il manque une pièce'), 'livré non reçu, il manque une pièce');
  });
});

describe('synthèse : rendu', () => {
  const synthese = composerSynthese([
    lue({ dossier: 11, cle: 'erreur_preparation', sujet: 'Erreur de produit', raison: 'Pièce jointe non demandée' }),
    lue({ dossier: 12, groupe: 'traitees', reponse: { code: 'T1', gabarit: 'Bonjour {prenom}, votre colis arrive.' } }),
  ]);
  const validations: Props['validations'] = [{ cle: 'r1', genre: 'remboursement', texte: SYNTHESE.remboursement('24,90 €'), commande: null, dossier: 13, href: '/remboursements', depuis: new Date('2026-11-15T10:00:00Z') }];
  it('montre l’accord attendu, la réclamation, la décision, la réponse envoyée et les liens, sans mot interdit', () => {
    const html = rendre({ synthese, validations, noms: new Map([[11, 'Camille E.']]) });
    const t = visible(html);
    for (const attendu of ['Remboursement de 24,90 € à valider', 'depuis 2 jours', 'Camille E.', 'Réclamation', A_DECIDER.erreur_preparation!.action, 'n’a pas répondu : pièce jointe non demandée.', 'votre colis arrive.']) assert.ok(t.includes(attendu), attendu);
    for (const lien of ['/dossiers/11', '/dossiers/12', '/remboursements']) assert.ok(html.includes(`href="${lien}"`), lien);
    assert.ok(!html.includes('bouton-primaire'));
    assert.deepEqual(trouverMotsInterdits(t), []);
  });
  it('une lecture en échec se dit, et n’efface pas ce qui attend un accord', () => {
    const t = visible(rendre({ synthese: null, validations }));
    assert.ok(t.includes(SYNTHESE.illisible) && t.includes('24,90'));
    assert.ok(visible(rendre({ synthese, validations: null })).includes(SYNTHESE.validerIllisible));
  });
  it('aucune tournée : dit sans erreur', () => {
    const t = visible(rendre({ vide: true, titre: null }));
    assert.ok(t.includes(SYNTHESE.vide) && !t.includes(SYNTHESE.illisible));
  });
});
