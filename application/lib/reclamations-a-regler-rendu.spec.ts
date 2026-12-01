// « Réclamation réglée » sur la page de la demande, pour toute l'équipe (revue de l'intégration, 2026-11-21) : rendu réel du composant
// (components/reclamations-a-regler.tsx, react-dom/server, sans navigateur) et branchement dans la vue de l'équipe, hors de tout test de rôle.
// Mutants attendus : composant rendu sous `role === 'admin'`, filtre `cree` retiré, F4 admis, compte des réponses ignoré : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { ElementChronologie } from '../../store/vue-client.ts';
import { notificationDemande } from './demandes.ts';
import { DEMANDE } from './vocabulaire-equipe.ts';

registerHooks({
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Props = { dossierId: number; chronologie: ElementChronologie[]; action: (f: FormData) => Promise<void> };
const { ReclamationsAReglerEquipe } = await import(new URL('../components/reclamations-a-regler.tsx', import.meta.url).href) as { ReclamationsAReglerEquipe: ComponentType<Props> };
const action = async (): Promise<void> => {};
const ticket = (o: Partial<Extract<ElementChronologie, { genre: 'ticket' }>> = {}): ElementChronologie => ({
  genre: 'ticket', le: new Date('2026-11-20T10:00:00Z'), id: 7, decisionId: 3, commande: '#10001', codeAction: 'F1', statut: 'cree', detail: null, ticketFuturlog: '100001', mailsALire: 0, ...o,
} as ElementChronologie);
const rendre = (chronologie: ElementChronologie[]): string => renderToStaticMarkup(createElement(ReclamationsAReglerEquipe, { dossierId: 42, chronologie, action }));
const decoder = (h: string) => h.replace(/&#x27;|&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

describe('réclamations Futurlog ouvertes, page de la demande', () => {
  it('F1 `cree` avec une réponse à lire : la ligne, la case et le bouton, avec le dossier et le ticket', () => {
    const html = decoder(rendre([ticket({ mailsALire: 1 })]));
    assert.ok(html.includes('data-reclamation-reglee="7"'), html);
    assert.ok(html.includes('name="dossier" value="42"') && html.includes('name="id" value="7"'), html);
    assert.ok(html.includes(DEMANDE.reponsesFuturlogALire(1)));
    assert.ok(html.includes(DEMANDE.caseReclamationReglee) && html.includes(DEMANDE.boutonReclamationReglee));
    assert.ok(html.includes(DEMANDE.reclamationTitre('100001')));
  });
  it('sans réponse de Futurlog : la phrase d\'attente, le bouton reste (colis livré)', () => {
    const html = decoder(rendre([ticket({ codeAction: 'F3' })]));
    assert.ok(html.includes(DEMANDE.reclamationSansReponse));
    assert.ok(html.includes('data-reclamation-reglee="7"'));
  });
  it('V5-F7-NON-LEVE : un F7 `cree` (adresse sans geste) porte le bouton « Réclamation réglée »', () => {
    assert.ok(decoder(rendre([ticket({ codeAction: 'F7' })])).includes('data-reclamation-reglee="7"'));
  });
  it('vague 6 : un F6 `cree` dont l\'annulation est conclue porte le bouton ; pendant l\'annulation (geste en cours), non', () => {
    assert.ok(decoder(rendre([ticket({ codeAction: 'F6' })])).includes('data-reclamation-reglee="7"'));
    assert.equal(rendre([ticket({ codeAction: 'F6', gesteEnCours: true })]), '');
  });
  it('vague 6 : réponse de Futurlog prise en compte par le service (aucune à lire) : ni « pas encore répondu » ni « à lire »', () => {
    const html = decoder(rendre([ticket({ codeAction: 'F2', mailsTraites: 1 })]));
    assert.ok(html.includes(DEMANDE.reponsesFuturlogTraitees(1)), html);
    assert.ok(!html.includes(DEMANDE.reclamationSansReponse), html);
    assert.ok(decoder(rendre([ticket({ mailsTraites: 2 })])).includes(DEMANDE.reponsesFuturlogTraitees(2)));
    const aLire = decoder(rendre([ticket({ mailsALire: 1, mailsTraites: 1 })]));
    assert.ok(aLire.includes(DEMANDE.reponsesFuturlogALire(1)) && !aLire.includes(DEMANDE.reponsesFuturlogTraitees(1)), 'une réponse à lire passe d\'abord');
    assert.notEqual(DEMANDE.reponsesFuturlogTraitees(1), DEMANDE.reponsesFuturlogTraitees(2));
  });
  it('F7-REGLABLE-GESTE-OUVERT : un F7 dont le changement d\'adresse est en cours n\'a pas le bouton (il se règle avec son geste) ; l\'autre réclamation garde le sien', () => {
    assert.equal(rendre([ticket({ codeAction: 'F7', gesteEnCours: true })]), '');
    const html = rendre([ticket({ codeAction: 'F7', gesteEnCours: true }), ticket({ id: 8, codeAction: 'F1' })]);
    assert.ok(html.includes('data-reclamation-reglee="8"') && !html.includes('data-reclamation-reglee="7"'), html);
  });
  it('F2-REGLABLE-RENVOI-EN-COURS : un F2 dont le renvoi est en cours n\'a pas le bouton ; renvoi conclu, il le garde ; l\'autre réclamation garde le sien', () => {
    assert.equal(rendre([ticket({ codeAction: 'F2', gesteEnCours: true })]), '');
    assert.ok(decoder(rendre([ticket({ codeAction: 'F2', gesteEnCours: false })])).includes('data-reclamation-reglee="7"'));
    const html = rendre([ticket({ codeAction: 'F2', gesteEnCours: true }), ticket({ id: 8, codeAction: 'F3' })]);
    assert.ok(html.includes('data-reclamation-reglee="8"') && !html.includes('data-reclamation-reglee="7"'), html);
  });
  it('ticket levé, F4 ou aucun ticket : rien', () => {
    assert.equal(rendre([ticket({ statut: 'leve' })]), '');
    assert.equal(rendre([ticket({ codeAction: 'F4' })]), '');
    assert.equal(rendre([]), '');
  });
  // Relances Futurlog (décision de Brow.X du 2026-11-30) : nombre, dernière et prochaine date, ou la raison de l'arrêt ; rien sans relevé.
  it('relances : « relancée N fois, dernière relance le …, prochaine le … » sous la réclamation ; simulation dite ; arrêt dit', () => {
    const maintenant = new Date('2026-12-01T10:00:00Z');
    const r = (o: Partial<NonNullable<Extract<ElementChronologie, { genre: 'ticket' }>['relances']>>) => ({ reelles: 0, simulees: 0, derniereLe: null, prochaineLe: null, arret: null, ...o });
    const rendreA = (c: ElementChronologie[]) => decoder(renderToStaticMarkup(createElement(ReclamationsAReglerEquipe as ComponentType<Props & { maintenant: Date }>, { dossierId: 42, chronologie: c, action, maintenant })));
    const deux = rendreA([ticket({ relances: r({ reelles: 2, derniereLe: new Date('2026-11-27T10:00:00Z'), prochaineLe: new Date('2026-12-01T10:00:00Z'), arret: 'trop_tot' }) })]);
    assert.ok(deux.includes('data-relances-futurlog="7"'), deux);
    assert.ok(deux.includes('Relancée 2 fois, dernière relance le 27 novembre, prochaine le 1er décembre.'), deux);
    const simulee = rendreA([ticket({ relances: r({ simulees: 1, derniereLe: new Date('2026-11-27T10:00:00Z'), prochaineLe: new Date('2026-12-01T10:00:00Z') }) })]);
    assert.ok(simulee.includes('En simulation, elle aurait été relancée une fois') && simulee.includes('rien n’est parti chez Futurlog'), simulee);
    const plafond = rendreA([ticket({ relances: r({ reelles: 10, derniereLe: new Date('2026-11-27T10:00:00Z'), arret: 'plafond' }) })]);
    assert.ok(plafond.includes('Relancée 10 fois') && plafond.includes('Aucune autre relance prévue') && !plafond.includes('prochaine'), plafond);
    assert.ok(rendreA([ticket({ relances: r({ prochaineLe: new Date('2026-12-04T10:00:00Z') }) })]).includes('Pas encore relancée, prochaine le 4 décembre.'));
    assert.ok(!rendreA([ticket()]).includes('data-relances-futurlog'), 'sans relevé de relances : aucune ligne');
  });
  it('branchement : la vue de l\'équipe le rend pour tout rôle ; « Détails techniques » ne porte plus le formulaire', () => {
    const vue = readFileSync(new URL('../app/(app)/dossiers/[id]/vue-equipe.tsx', import.meta.url), 'utf8');
    const ligne = vue.split('\n').find((l) => l.includes('<ReclamationsAReglerEquipe'));
    assert.ok(ligne !== undefined && /action=\{reglerReclamationAction\}/.test(ligne), 'rendu par VueEquipe');
    assert.match(ligne!, /^\s*<ReclamationsAReglerEquipe /, 'rendu sans condition (ni rôle ni autre garde)');
    const details = readFileSync(new URL('../app/(app)/dossiers/[id]/details-techniques.tsx', import.meta.url), 'utf8');
    assert.ok(!details.includes('data-reclamation-reglee') && !details.includes('reglerReclamationAction'));
  });
  it('bandeau après le clic : seulement quand un ticket est relu levé par « Réclamation réglée »', () => {
    const aucun = { planifie: null, mainPrise: false, mainRendue: true, annule: false, ouvertes: 0, marquees: 0 };
    assert.equal(notificationDemande({ manuel: 'reclamation_reglee' }, aucun), null);
    assert.equal(notificationDemande({ manuel: 'reclamation_reglee' }, { ...aucun, reglee: true })?.texte, DEMANDE.reclamationReglee);
  });
});
