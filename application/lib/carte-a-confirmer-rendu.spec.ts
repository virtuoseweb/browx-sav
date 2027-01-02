// Rendu des cartes de « À confirmer » (components/demandes-a-confirmer.tsx), par react-dom/server : la décision en titre, une seule action principale, la réponse de Futurlog montrée,
// une carte sans fait connu, les actions d'avant toujours là avec leurs champs de garde. Les actions serveur sont remplacées : rien ne part d'ici.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { DemandeAConfirmer } from './a-confirmer.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

const FAUX = 'data:text/javascript,const f=async()=>{};export const repondre=f,regler=f,lireNomsDesDemandes=()=>new Promise(()=>{}),RembourserIci=()=>null,DocumentsCommande=()=>null;';
registerHooks({
  resolve: (specifier, context, suite) => {
    if (/(?:commandes-envoi-manuel|commandes-notifications)\.ts$|(?:dossiers-nommes|rembourser|documents-commande)\.tsx$/.test(specifier)) return { url: FAUX, shortCircuit: true };
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    return suite(specifier === 'next/navigation' ? 'next/navigation.js' : specifier === 'next/link' ? 'next/link.js' : specifier, context);
  },
  load: (url, context, suite) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return suite(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
type Module = typeof import('../components/demandes-a-confirmer.tsx');
const M = await import(new URL('../components/demandes-a-confirmer.tsx', import.meta.url).href) as Module;
type Props = Parameters<Module['DemandesAConfirmer']>[0];

const T = new Date('2026-12-25T21:00:00Z');
const h = (n: number): Date => new Date(T.getTime() - n * 3_600_000);
const carte = (p: Partial<DemandeAConfirmer> = {}): DemandeAConfirmer => ({
  id: 7, client: 'a'.repeat(64), commande: '#15400', sujet: null, recuLe: h(80), quoi: 'geste', depuisQuoi: 'reponse', depuis: h(78), preuve: null, sansPiece: false, ticket: null, futurlog: null, mailFuturlog: false, rembourse: null, etiquettes: [],
  gestes: [], question: null, ecritLe: null, reponse: null, faits: [], pieces: [], filId: 'fil-1', vu: 111, vuFil: 222, ...p,
});
const FUTURLOG: Partial<DemandeAConfirmer> = { quoi: 'futurlog', ticket: '482913', futurlog: { texte: 'L’erreur vient de nous. Souhaitez-vous un renvoi ?', le: h(20) }, depuisQuoi: 'futurlog', depuis: h(20), question: 'Il me manque un flacon.', ecritLe: h(80) };
const envoi = { ouvert: true, coupure: null, pro: false, documentsEquipe: null, modeles: new Map(), textes: new Map(), rembourser: async () => {}, lienShopify: (c: string) => `https://admin.shopify.com/store/boutique-fictive/orders?query=${c.slice(1)}` };
const rendre = (...demandes: DemandeAConfirmer[]): string => renderToStaticMarkup(createElement(M.DemandesAConfirmer as ComponentType<Props>, { demandes, envoi, maintenant: T })).replace(/<script[\s\S]*?<\/script>/g, '');
const compte = (html: string, motif: RegExp): number => (html.match(motif) ?? []).length;
const principaux = (html: string): number => compte(html.replace(/<form[\s\S]*?<\/form>/g, ''), /bouton-principal/g); // hors formulaire replié (« Envoyer »)

describe('carte à confirmer', () => {
  it('Futurlog a répondu : son message, son n° et sa date sont sur la carte, la décision en titre', () => {
    const html = rendre(carte(FUTURLOG));
    assert.match(html, /<h4[^>]*data-a-faire[^>]*>Répondre à la question de Futurlog<\/h4>/);
    assert.match(html, /data-futurlog-dit[\s\S]*n°\u00a0482913, aujourd’hui à 2 h 00/);
    assert.match(html, /L’erreur vient de nous\. Souhaitez-vous un renvoi\u00a0\?/);
    assert.match(html, /Il me manque un flacon\./);
    assert.match(html, /data-attente[^>]*>Futurlog a écrit il y a 20 h</, 'l’attente dit qui elle mesure');
    assert.match(html, /class="bouton bouton-principal" data-repondre-futurlog="7"/);
  });
  it('rien de connu : ni ligne de faits, ni citation vide, et les actions restent', () => {
    const html = rendre(carte({ commande: null }));
    assert.doesNotMatch(html, /ac-faits|ac-paroles|undefined|>null<|«\s*»/);
    assert.match(html, /data-geste-fait="7"/);
    assert.match(html, /data-ouvrir="7"/);
  });
  it('AVIS-PIECES-1225 : l’avis du service sur ses pièces est sur la carte, ce qu’il faut ouvrir en orange ; sans pièce, rien', () => {
    const html = rendre(carte({ pieces: [{ texte: 'Photo du produit, un défaut se voit', ton: 'neutre' }, { texte: 'Vidéo : ouvrez-la.', ton: 'attention' }] }));
    assert.match(html, /data-pieces-avis[\s\S]*<li>Photo du produit, un défaut se voit<\/li><li class="etat-attention">Vidéo\u00a0: ouvrez-la\.<\/li>/);
    assert.doesNotMatch(rendre(carte()), /data-pieces-avis/);
  });
  it('une seule action principale par carte, dans chaque cas', () => {
    const cas: Partial<DemandeAConfirmer>[] = [{}, FUTURLOG, { ...FUTURLOG, preuve: 'photos', sansPiece: true }, { ...FUTURLOG, quoi: 'geste', gestes: ['remboursement', 'renvoi'] }, { gestes: ['remboursement', 'renvoi', 'ticket_transporteur'] },
      { gestes: ['ticket_transporteur'] }, { gestes: ['annulation'] }, { gestes: ['remboursement'], commande: null }, { filId: null }, { mailFuturlog: true }, { rembourse: { le: h(2), centimes: 2990 } }];
    for (const c of cas) assert.equal(principaux(rendre(carte(c))), 1, JSON.stringify(c));
  });
  it('les actions d’avant sont là, avec la conversation relue avant l’envoi', () => {
    const html = rendre(carte({ gestes: ['remboursement', 'renvoi'] }));
    for (const x of ['data-rembourser-ici="7"', 'data-repondre-ici="7"', 'data-lien-shopify', 'data-geste-fait="7"', 'name="vu" value="111"', 'name="vu_fil" value="222"', 'name="retour" value="a-confirmer"']) assert.ok(html.includes(x), x);
    assert.ok(rendre(carte({ gestes: ['ticket_transporteur'] })).includes('data-reclamation="7"'));
  });
  it('la promesse d’abord, le reste replié ; les groupes nommés et comptés', () => {
    const texte = 'Nous vous remercions pour votre message. Nous vérifions la situation de votre colis.';
    const html = rendre(carte({ reponse: { texte, type: null, le: h(70) } }), carte({ ...FUTURLOG, id: 8 }));
    assert.match(html, /Nous avons promis[\s\S]*«\u00a0Nous vérifions la situation de votre colis\.\u00a0»[\s\S]*<details class="ac-entier">/);
    assert.deepEqual([...html.matchAll(/data-groupe-decision="(\w+)"/g)].map((x) => x[1]), ['futurlog', 'suite']);
    assert.match(html, /href="#ac-futurlog"/);
    assert.doesNotMatch(rendre(carte()), /<nav/, 'un seul groupe : pas de raccourcis');
  });
  it('aucun mot interdit hors des textes cités', () => {
    const faits = [{ cle: 'colis' as const, texte: 'Pas de mouvement depuis 8 jours', alerte: true }];
    const html = rendre(carte({ ...FUTURLOG, faits }), carte({ id: 8, gestes: ['remboursement', 'ticket_transporteur'], reponse: { texte: null, type: 'Suivi du colis', le: h(3) } }));
    const visible = html.replace(/<(p|textarea)[^>]*(?:data-texte-cliente|id="ac-texte)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ');
    assert.deepEqual(trouverMotsInterdits(visible), []);
    assert.match(html, /data-fait="colis" class="etat-attention">Pas de mouvement/);
  });
});
