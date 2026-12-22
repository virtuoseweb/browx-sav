// « Enregistrer comme réponse type » depuis la conversation et depuis la carte « Le service aurait… » : rendu par react-dom/server (node --test ne lit
// pas le JSX : crochet de chargement, comme lib/ombre-fils-rendu.spec.ts ; `server-only` est neutralisé, ces fichiers ne sont rendus qu'ici hors Next).
// Mutants attendus : bouton aussi sur le service, la cliente ou un tiers ; rappel de relecture retiré ; confirmation proposée malgré un refus ;
// zone non préremplie ; lien de la carte sans réponse de l'équipe : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { CarteVue } from './simulation-carte.ts';

registerHooks({
  resolve: (s, c, n) => (s === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : n(/^next\/[a-z-]+$/.test(s) ? `${s}.js` : s, c)),
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const charger = (chemin: string) => import(new URL(chemin, import.meta.url).href);
const { Message } = await charger('../app/(app)/dossiers/[id]/vue-equipe.tsx') as { Message: ComponentType<Record<string, unknown>> };
const { EnregistrerDepuisMessage, ApercuEnregistrement, PanneauEnregistrement } = await charger('../components/enregistrer-reponse.tsx') as Record<string, ComponentType<Record<string, unknown>>>;
const { CartesService } = await charger('../components/carte-service.tsx') as { CartesService: ComponentType<Record<string, unknown>> };

const message = (auteur: unknown, adresse = 'equipe@example.test') => ({
  message: { id: 'm1', filId: 'f1', date: Date.UTC(2026, 10, 13, 10), adresse, de: 'Équipe <equipe@example.test>', brouillon: false, piecesJointes: false, pieces: [] }, auteur,
});
const rendreMessage = (auteur: unknown): string => renderToStaticMarkup(createElement(Message, {
  m: message(auteur), propre: 'Bonjour Camille, votre colis est parti.', cite: null, nom: 'Camille', demandeur: null, maintenant: new Date('2026-11-14T10:00:00Z'), rang: 2, dossierId: 7,
  carte: null, enregistrer: createElement(EnregistrerDepuisMessage, { texte: 'Bonjour Camille, votre colis est parti.', valeurs: {} }),
}));

describe('bouton « Enregistrer comme réponse type » sur un message de la conversation', () => {
  it('présent sur une réponse de l\'équipe envoyée depuis l\'application et depuis Gmail', () => {
    for (const par of ['equipe', 'gmail']) {
      const html = rendreMessage({ de: 'nous', par });
      assert.match(html, /data-enregistrer-reponse/, par);
      assert.match(html, />Enregistrer comme réponse type</, par);
    }
  });
  it('absent sur une réponse automatique du service, sur un message de la cliente et sur celui d\'un tiers', () => {
    assert.doesNotMatch(rendreMessage({ de: 'nous', par: 'service' }), /data-enregistrer/);
    const accuse = rendreMessage({ de: 'nous', par: 'accuse' });
    assert.doesNotMatch(accuse, /data-enregistrer/);
    assert.match(accuse, /Réponse automatique/);
    assert.doesNotMatch(rendreMessage({ de: 'cliente' }), /data-enregistrer/);
    // Un tiers (transporteur, copie) est, pour la conversation, un auteur « cliente » (lib/conversation.ts) : seule l'équipe porte le bouton.
    const tiers = renderToStaticMarkup(createElement(Message, {
      m: message({ de: 'cliente' }, 'transporteur@example.org'), propre: 'Colis livré.', cite: null, nom: 'Camille', demandeur: 'autre-empreinte', maintenant: new Date('2026-11-14T10:00:00Z'), rang: 3, dossierId: 7,
      carte: null, enregistrer: createElement(EnregistrerDepuisMessage, { texte: 'Colis livré.', valeurs: {} }),
    }));
    assert.doesNotMatch(tiers, /data-enregistrer/);
  });
  it('aucun identifiant Gmail dans le bouton', () => {
    assert.doesNotMatch(rendreMessage({ de: 'nous', par: 'gmail' }), /m1|f1/);
  });
});

describe('panneau d\'enregistrement', () => {
  // Réunion du 2026-12-17 : « Voir l'aperçu » puis « Enregistrer cette réponse » (deux boutons, Entrée sans effet) deviennent un formulaire à un seul
  // bouton principal « Enregistrer » (Entrée dans le nom le déclenche) ; il montre l'aperçu, puis devient « Confirmer l'enregistrement ».
  it('prérempli du texte propre de la réponse dans une zone modifiable ; un formulaire, un seul bouton d\'envoi « Enregistrer », sans confirmation avant l\'aperçu', () => {
    const html = renderToStaticMarkup(createElement(PanneauEnregistrement, { valeurs: {}, texteDepart: 'Bonjour {prenom}, votre colis est parti.', onEnregistree: () => {}, onAnnuler: () => {} }));
    assert.match(html, /<textarea[^>]*data-texte-a-enregistrer[^>]*>Bonjour \{prenom\}, votre colis est parti\.<\/textarea>/);
    assert.doesNotMatch(html, /<textarea[^>]*readOnly/i);
    assert.match(html, /Nom de la réponse/);
    assert.match(html, /^<form[^>]*data-panneau-enregistrer/);
    assert.equal(html.match(/type="submit"/g)?.length, 1);
    assert.match(html, /<button type="submit" class="bouton bouton-principal"[^>]*data-enregistrer-panneau="apercu"[^>]*>Enregistrer<\/button>/);
    assert.match(html, /<input[^>]*required/);
    assert.doesNotMatch(html, /data-confirmer-enregistrement|data-rappel-apercu|Voir l’aperçu/);
  });
  it('un refus se lit « Pas enregistrée. », jamais comme un enregistrement', () => {
    const refuse = renderToStaticMarkup(createElement(ApercuEnregistrement, { apercu: 'Nous vous remboursons demain.', refus: ['Le texte promet une date, un délai, un remboursement ou un geste. Retirez-le.'], enCours: false }));
    assert.match(refuse, /role="alert"[^>]*data-pas-enregistree[^>]*><p[^>]*>Pas enregistrée\.<\/p>/);
    assert.doesNotMatch(renderToStaticMarkup(createElement(ApercuEnregistrement, { apercu: 'Bonjour {prenom}', refus: [], enCours: false })), /Pas enregistrée|data-confirmer-enregistrement/);
  });
  it('sans texte de départ (bloc « Répondre »), aucune zone : le texte du champ « Votre réponse » est lu', () => {
    assert.doesNotMatch(renderToStaticMarkup(createElement(PanneauEnregistrement, { valeurs: {}, onEnregistree: () => {}, onAnnuler: () => {} })), /<textarea/);
  });
  it('l\'aperçu rappelle de vérifier les noms et détails ; confirmation proposée sans refus, jamais avec un refus', () => {
    const ok = renderToStaticMarkup(createElement(ApercuEnregistrement, { apercu: 'Bonjour {prenom}', refus: [], enCours: false, onConfirmer: () => {} }));
    assert.match(ok, /Vérifiez qu’il ne reste aucun nom ni détail propre à cette cliente\./);
    assert.match(ok, /data-confirmer-enregistrement/);
    const refuse = renderToStaticMarkup(createElement(ApercuEnregistrement, { apercu: 'https://x.example.test', refus: ['Un lien est encore écrit dans le texte. Remplacez-le par {lien_suivi} ou retirez-le.'], enCours: false, onConfirmer: () => {} }));
    assert.match(refuse, /Vérifiez qu’il ne reste aucun nom/);
    assert.match(refuse, /Un lien est encore écrit dans le texte\. Remplacez-le par \{lien_suivi\} ou retirez-le\./);
    assert.doesNotMatch(refuse, /data-confirmer-enregistrement/);
  });
});

const carteVue = (p: Partial<CarteVue>): CarteVue => ({
  genre: 'simulation', id: 1, cle: 'simulation-1', le: new Date('2026-11-13T09:00:00Z'), titre: 'Ce que le service aurait fait', rangPhrase: null, reponseLe: new Date('2026-11-13T10:00:00Z'),
  headline: 'Le service aurait répondu.', gestes: [], relance: null, nonSimule: [], manque: null, automatiser: null, pourquoi: [], arret: null, faits: [], sortie: 'Rien n’est parti.',
  comparaison: { equipe: 'Votre équipe a donné des nouvelles du colis.', service: 'Le service aurait répondu.', ecart: 'Votre équipe a fait la même chose.' },
  avis: { mon: null, autres: 0 }, laissee: false, sansReponsesPrecedentes: false, gestesSiAutorise: false, ...p,
} as unknown as CarteVue);
const rendreCartes = (c: CarteVue): string => renderToStaticMarkup(createElement(CartesService, {
  cartes: [c], dossierId: 7, maintenant: new Date('2026-11-14T10:00:00Z'), retour: { carte: null, refus: null, issue: null, attendu: null },
}));

describe('carte « Le service aurait… » : lien vers la réponse de l\'équipe', () => {
  it('sous « Ce qu\'a fait votre équipe », vers le message de la conversation, quand la réponse existe', () => {
    const html = rendreCartes(carteVue({}));
    const lien = /<a [^>]*data-lien-enregistrer-reponse[^>]*>([^<]*)<\/a>/.exec(html);
    assert.ok(lien, 'lien présent');
    assert.match(lien[0], /href="#reponse-simulation-1"/);
    assert.equal(lien[1], 'Enregistrer la réponse de votre équipe');
    assert.ok(html.indexOf('Ce qu’a fait votre équipe') < html.indexOf('data-lien-enregistrer-reponse'));
  });
  it('absent quand l\'équipe n\'a pas répondu', () => {
    assert.doesNotMatch(rendreCartes(carteVue({ reponseLe: null })), /data-lien-enregistrer-reponse/);
  });
});

describe('texte proposé à l\'enregistrement depuis la conversation', () => {
  it('la page ne donne au bouton que le texte débarrassé de l\'historique cité (texteAEnregistrer), jamais le texte brut du message', () => {
    const source = readFileSync(new URL('../app/(app)/dossiers/[id]/vue-equipe.tsx', import.meta.url), 'utf8');
    const appels = [...source.matchAll(/<EnregistrerLu [^>]*>/g)].map((m) => m[0]);
    assert.equal(appels.length, 1);
    assert.match(appels[0]!, /texte=\{texteAEnregistrer\(x\.m\.message\.texte\)\}/);
  });
});
