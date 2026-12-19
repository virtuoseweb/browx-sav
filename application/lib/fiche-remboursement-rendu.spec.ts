// Rendu de la fiche de feu vert du remboursement (components/fiche-remboursement.tsx, H9 tranche 5) : pourquoi, commande, montant et règle en clair ;
// gestes par état (valider avec case de confirmation, refuser avec motif obligatoire, « Je l'ai fait dans Shopify » seulement une fois validée) ; fiche
// d'essai sans aucun geste ; aucun bouton ne rembourse ; aucun mot interdit. Rendu par react-dom/server (crochet JSX comme lib/fiche-validation-rendu.spec.ts).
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
import { REMBOURSEMENT } from './vocabulaire-equipe.ts';
import type { FicheLue } from '../../store/remboursements.ts';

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

type Module = typeof import('../components/fiche-remboursement.tsx');
const M = await import(new URL('../components/fiche-remboursement.tsx', import.meta.url).href) as Module;
type Props = Parameters<Module['FicheRemboursement']>[0];
const rendre = (p: Props): string => renderToStaticMarkup(createElement(M.FicheRemboursement as ComponentType<Props>, p));

const rien = async () => {};
const T = new Date('2026-11-18T09:30:00Z');
const fiche = (p: Partial<FicheLue> = {}): FicheLue => ({
  id: 7, dossierId: 42, commande: '#15432', regle: 'non_retire_revenu', simulee: false, etat: 'a_valider', montantProposeCentimes: 4410, totalPayeCentimes: 5000,
  dejaRembourseCentimes: 0, manques: [], creeLe: T, valideePar: null, valideeLe: null, refuseePar: null, refuseeLe: null, motifRefus: null, faitePar: null, faiteLe: null, sansObjetPar: null, sansObjetLe: null, differenceRelueCentimes: null,
  ...p,
});
const props = (f: FicheLue, p: Partial<Props> = {}): Props => ({
  f, lienShopify: 'https://admin.shopify.com/store/boutique-fictive/orders?query=15432', retour: '/remboursements', quand: () => 'le 18/11 à 10 h 30',
  actions: { valider: rien, refuser: rien, faite: rien, annuler: rien, sansObjet: rien }, ...p,
});
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '\'').replace(/\s+/g, ' ');

describe('fiche de remboursement : contenu en clair', () => {
  it('dit pourquoi, pour quelle commande, quel montant, d’après quelle règle, et ce qui est déjà remboursé', () => {
    const t = texte(rendre(props(fiche())));
    assert.match(t, /Commande #15432/);
    assert.ok(t.includes(REMBOURSEMENT.regles.non_retire_revenu.pourquoi));
    assert.ok(t.includes(REMBOURSEMENT.regles.non_retire_revenu.calcul));
    assert.match(t, /Montant proposé : 44,10 €/);
    assert.match(t, /Déjà remboursé quand la fiche a été préparée : 0,00 €/);
    assert.ok(t.includes(REMBOURSEMENT.source));
  });
  it('montant non calculable : « à fixer par vous » et chaque manque nommé', () => {
    const t = texte(rendre(props(fiche({ regle: 'sans_regle', montantProposeCentimes: null, dejaRembourseCentimes: null, manques: ['deja_rembourse'] }))));
    assert.match(t, /Montant proposé : À fixer par vous dans Shopify/);
    assert.match(t, /Déjà remboursé quand la fiche a été préparée : Non lu/);
    assert.match(t, /Le service n’a pas pu lire : ce qui a déjà été remboursé\./);
  });
  it('aucun mot interdit dans aucun état, essai compris', () => {
    for (const f of [fiche(), fiche({ etat: 'a_faire_shopify', valideePar: 'myriam@exemple.test', valideeLe: T }), fiche({ etat: 'faite', valideePar: 'a@exemple.test', valideeLe: T, faitePar: 'b@exemple.test', faiteLe: T }),
      fiche({ etat: 'refusee', refuseePar: 'a@exemple.test', refuseeLe: T, motifRefus: 'la cliente a renoncé' }), fiche({ simulee: true }), fiche({ manques: ['total_paye', 'port_initial'], montantProposeCentimes: null })]) {
      assert.deepEqual(trouverMotsInterdits(texte(rendre(props(f)))), [], f.etat);
    }
  });
});

describe('fiche de remboursement : gestes par état', () => {
  it('à valider : case de confirmation requise et bouton « Je valide » ; refus avec motif obligatoire borné ; aucun « fait »', () => {
    const h = rendre(props(fiche()));
    assert.match(h, /<input type="checkbox" required="" name="confirme" value="oui"\/>/);
    assert.match(h, /data-valider-remboursement="7"/);
    assert.match(h, /<textarea[^>]*name="motif"[^>]*minLength="3"[^>]*maxLength="500"[^>]*required=""/);
    assert.match(h, /data-refuser-remboursement="7"/);
    assert.doesNotMatch(h, /data-remboursement-fait/);
    assert.match(h, /<input type="hidden" name="retour" value="\/remboursements"\/>/);
  });
  it('validée : qui et quand, marche à suivre avec le montant, lien vers la commande dans Shopify, puis « Je l’ai fait » ; plus de validation ni de refus', () => {
    const h = rendre(props(fiche({ etat: 'a_faire_shopify', valideePar: 'myriam@exemple.test', valideeLe: T })));
    const t = texte(h);
    assert.match(t, /Validé par myriam@exemple\.test, le 18\/11 à 10 h 30/);
    assert.match(h, /<ol data-marche-a-suivre="true">/);
    assert.match(t, /Remboursez 44,10 €\./);
    assert.match(h, /href="https:\/\/admin\.shopify\.com\/store\/boutique-fictive\/orders\?query=15432"[^>]*data-lien-shopify/);
    assert.match(h, /data-remboursement-fait="7"/);
    assert.doesNotMatch(h, /data-valider-remboursement|data-refuser-remboursement/);
  });
  it('validée sans boutique connue : la marche à suivre dit de chercher la commande, aucun lien', () => {
    const h = rendre(props(fiche({ etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T }), { lienShopify: null }));
    assert.doesNotMatch(h, /data-lien-shopify/);
    assert.ok(texte(h).includes(REMBOURSEMENT.sansLien));
  });
  it('faite ou refusée : la trace seule, aucun geste ; le motif du refus est montré', () => {
    for (const f of [fiche({ etat: 'faite', valideePar: 'a@exemple.test', valideeLe: T, faitePar: 'b@exemple.test', faiteLe: T }), fiche({ etat: 'refusee', refuseePar: 'a@exemple.test', refuseeLe: T, motifRefus: 'la cliente a renoncé' })]) {
      const h = rendre(props(f));
      assert.doesNotMatch(h, /<form/, f.etat);
    }
    assert.match(texte(rendre(props(fiche({ etat: 'refusee', refuseePar: 'a@exemple.test', refuseeLe: T, motifRefus: 'la cliente a renoncé' })))), /Motif : la cliente a renoncé/);
  });
  it('fiche d’essai : marquée « Essai », aucun formulaire, l’aide dit qu’aucun geste n’est demandé', () => {
    const h = rendre(props(fiche({ simulee: true })));
    assert.doesNotMatch(h, /<form/);
    assert.match(h, /data-essai=""/);
    assert.ok(texte(h).includes(REMBOURSEMENT.aideEssais));
  });
  it('fiche d’essai sans montant : aucune consigne qui demande un geste (revue équipe) ; une fiche réelle garde « à fixer par vous »', () => {
    const essai = texte(rendre(props(fiche({ simulee: true, regle: 'sans_regle', montantProposeCentimes: null, manques: ['total_paye'] }))));
    assert.match(essai, /Montant proposé : Non calculé \(essai\)/);
    assert.doesNotMatch(essai, /par vous|vous fixez|Remboursez/);
    assert.match(texte(rendre(props(fiche({ regle: 'sans_regle', montantProposeCentimes: null })))), /Montant proposé : À fixer par vous dans Shopify/);
  });
  it('déjà remboursé en partie : le manque le dit en clair', () => {
    assert.match(texte(rendre(props(fiche({ montantProposeCentimes: null, dejaRembourseCentimes: 300, manques: ['deja_rembourse_partiel'] })))), /Le service n’a pas pu lire : ce qui reste à rembourser, une partie l’ayant déjà été\./);
  });
  it('lien vers la demande dans la liste seulement', () => {
    assert.match(rendre(props(fiche(), { lienDemande: true })), /href="\/dossiers\/42"/);
    assert.doesNotMatch(rendre(props(fiche())), /href="\/dossiers\/42"/);
  });
});

describe('fiche allégée (REMBOURSEMENTS-ECRAN-ALLEGE, lot C)', () => {
  const principal = (h: string) => [...h.matchAll(/class="bouton bouton-principal"/g)].length;
  it('d’un coup d’œil : la commande en titre display-sm, pourquoi, montant, une seule action principale ; le calcul replié', () => {
    const h = rendre(props(fiche()));
    assert.match(h, /<h3 id="titre-remboursement-7" class="display-sm marge-nulle">Commande #15432<\/h3>/);
    assert.equal(principal(h), 1);
    assert.match(h, /<details class="dm-details" data-detail-calcul="true"><summary class="dm-details-resume">Le détail du calcul<\/summary>[^]*Le total payé, moins les frais de port[^]*Déjà remboursé[^]*<\/details>/);
    assert.doesNotMatch(h, /<details[^>]* open/, 'tout replié au chargement');
    assert.equal(principal(rendre(props(fiche({ etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T })))), 1);
  });
  it('le refus se déplie derrière « Je refuse » : motif et bouton dans le repli, jamais à plat', () => {
    const h = rendre(props(fiche()));
    assert.match(h, /<details class="dm-regle-confirmer" data-geste-replie="refuser"><summary class="bouton bouton-secondaire">Je refuse<\/summary><form[^>]*data-geste="refuser"[^]*?<textarea[^]*?data-refuser-remboursement="7"[^]*?<\/form><\/details>/);
  });
  it('validée, vue par la personne qui l’a validée : « Annuler ma validation » replié, case « rien remboursé » requise ; « Plus lieu d’être » replié, case qui parle de Shopify', () => {
    const h = rendre({ ...props(fiche({ etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T })), moi: 'A@exemple.test' });
    assert.match(h, /data-geste-replie="annuler"><summary class="bouton bouton-secondaire">Annuler ma validation<\/summary><form[^>]*data-geste="annuler"[^>]*><input type="hidden" name="id" value="7"\/>[^]*?<input type="checkbox" required="" name="confirme" value="oui"\/><span>Je confirme : rien n’a été remboursé dans Shopify<\/span>[^]*?data-annuler-remboursement="7"/);
    assert.match(h, /data-geste-replie="sans_objet"><summary class="bouton bouton-secondaire">Plus lieu d’être<\/summary><form[^>]*data-geste="sans_objet"[^>]*>[^]*?required=""[^]*?<span>Je confirme : rien n’a été remboursé dans Shopify et ce remboursement n’a plus lieu d’être<\/span>[^]*?data-sans-objet-remboursement="7"/);
    assert.doesNotMatch(h, /data-reserve-validatrice/);
    const admin = rendre({ ...props(fiche({ etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T })), moi: 'simon@exemple.test', admin: true });
    assert.match(admin, /data-annuler-remboursement="7"/, 'l’administration aussi');
  });
  it('validée par une autre personne : ni annuler ni clore, la phrase dit qui le peut ; « Je l’ai fait dans Shopify » reste', () => {
    const h = rendre({ ...props(fiche({ etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T })), moi: 'b@exemple.test' });
    assert.doesNotMatch(h, /data-annuler-remboursement|data-sans-objet-remboursement/);
    assert.match(h, /data-reserve-validatrice="true">Seule la personne qui l’a validé \(a@exemple\.test\) peut annuler sa validation ou le clore/);
    assert.match(h, /data-remboursement-fait="7"/);
    const a = rendre(props(fiche()));
    assert.match(a, /data-sans-objet-remboursement="7"/, 'à valider : aussi « Plus lieu d’être »');
    assert.doesNotMatch(a, /data-annuler-remboursement/, 'rien à annuler avant la validation');
  });
  it('sans objet : la trace (validation gardée s’il y en a une), aucun geste', () => {
    const h = rendre(props(fiche({ etat: 'sans_objet', valideePar: 'a@exemple.test', valideeLe: T, sansObjetPar: 'b@exemple.test', sansObjetLe: T })));
    assert.doesNotMatch(h, /<form/);
    const t = texte(h);
    assert.match(t, /Plus lieu d’être/);
    assert.match(t, /Validé par a@exemple\.test, le 18\/11 à 10 h 30/);
    assert.match(t, /Clos sans remboursement par b@exemple\.test, le 18\/11 à 10 h 30/);
    assert.deepEqual(trouverMotsInterdits(t), []);
  });
  it('le message de retour reçoit le focus : tabIndex -1, rôle status ; les deux issues ont leur retour', () => {
    const h = renderToStaticMarkup(createElement(M.MessageRetour, { code: 'validation_annulee' }));
    assert.match(h, /<p class="message-etat etat-envoi" role="status" tabindex="-1" data-retour-remboursement="validation_annulee">Validation annulée/);
    assert.match(renderToStaticMarkup(createElement(M.MessageRetour, { code: 'sans_objet' })), /Remboursement clos : il n’a plus lieu d’être/);
    assert.match(renderToStaticMarkup(createElement(M.MessageRetour, { code: 'pas_vous' })), /data-retour-remboursement="pas_vous">Seule la personne qui a validé ce remboursement/);
    const client = readFileSync(new URL('../components/conversation-client.tsx', import.meta.url), 'utf8');
    assert.match(client, /export function MessageFocalise[^]*?useEffect\(\(\) => \{ ref\.current\?\.focus\(\); \}, \[\]\)/);
  });
});

describe('H13 : qui rembourse (lib/gestes-ecran.ts modeRemboursement)', () => {
  const v = { valideePar: 'myriam@exemple.test', valideeLe: T };
  it('à valider : par défaut, « valider ne rembourse rien » ; le service au clic : la phrase nomme le montant et l’effet du clic', () => {
    assert.ok(texte(rendre(props(fiche()))).includes(REMBOURSEMENT.rienNePart));
    const t = texte(rendre(props(fiche(), { mode: 'service_au_clic' })));
    assert.ok(t.includes(REMBOURSEMENT.serviceAuClic('44,10 €')), t);
    assert.ok(!t.includes(REMBOURSEMENT.rienNePart));
    assert.ok(texte(rendre(props(fiche(), { mode: 'service_seul' }))).includes(REMBOURSEMENT.serviceSeul('44,10 €')));
  });
  it('à faire dans Shopify, le service rembourse : aucune marche à suivre ni « Je l’ai fait dans Shopify » (jamais deux remboursements) ; une personne : la marche', () => {
    const html = rendre(props(fiche({ etat: 'a_faire_shopify', ...v }), { mode: 'service_au_clic', moi: 'myriam@exemple.test' }));
    assert.doesNotMatch(html, /data-marche-a-suivre|data-remboursement-fait/);
    assert.ok(texte(html).includes(REMBOURSEMENT.serviceVaRembourser('44,10 €')));
    assert.match(html, /data-geste="annuler"/);
    // Jamais une phrase qui attribue le remboursement à une personne quand le service rembourse (risque de deux remboursements).
    const autre = texte(rendre(props(fiche({ etat: 'a_faire_shopify', ...v }), { mode: 'service_au_clic', moi: 'cindy@exemple.test' })));
    assert.doesNotMatch(autre, /c’est elle qui rembourse|vous remboursez/, autre);
    assert.ok(autre.includes(REMBOURSEMENT.reserveValidatriceService('myriam@exemple.test')));
    const main = rendre(props(fiche({ etat: 'a_faire_shopify', ...v })));
    assert.match(main, /data-marche-a-suivre/);
    assert.match(main, /data-remboursement-fait/);
  });
  it('en cours et à vérifier : dits, sans bouton ; jamais « Refusé » ; fait par le service : dit', () => {
    const enCours = rendre(props(fiche({ etat: 'rembourse_en_cours', ...v })));
    assert.ok(texte(enCours).includes(REMBOURSEMENT.enCoursService));
    const ambigu = rendre(props(fiche({ etat: 'ambigu', ...v })));
    assert.ok(texte(ambigu).includes(REMBOURSEMENT.ambiguService));
    assert.match(ambigu, /data-lien-shopify/);
    for (const h of [enCours, ambigu]) {
      assert.doesNotMatch(h, /<form/);
      assert.ok(!texte(h).includes('Refusé par'));
    }
    const fait = texte(rendre(props(fiche({ etat: 'faite', ...v, faitePar: null, faiteLe: T }))));
    assert.ok(fait.includes(REMBOURSEMENT.faiteService('le 18/11 à 10 h 30')), fait);
  });
  it('revue H13 : fiche rendue par le service après un refus relu : la raison dite, « Je l’ai fait dans Shopify » et la marche rendus, jamais « Ne le faites pas vous-même »', () => {
    const h = rendre(props(fiche({ etat: 'a_faire_shopify', ...v }), { mode: 'rendue', rendue: 'a_la_main_montant_change', moi: 'myriam@exemple.test' }));
    assert.match(h, /data-rendue="a_la_main_montant_change"/);
    assert.ok(texte(h).includes(REMBOURSEMENT.rendue(REMBOURSEMENT.rendueDe.a_la_main_montant_change!)), texte(h));
    assert.match(h, /data-remboursement-fait/);
    assert.match(h, /data-marche-a-suivre/);
    assert.ok(!texte(h).includes('Ne le faites pas vous-même'));
    assert.ok(texte(h).includes(REMBOURSEMENT.etat.a_faire_shopify));
    // Code inconnu (refus de Shopify) : une raison générique, jamais le code brut.
    const autre = texte(rendre(props(fiche({ etat: 'a_faire_shopify', ...v }), { mode: 'rendue', rendue: 'refus_userError', moi: 'myriam@exemple.test' })));
    assert.ok(autre.includes(REMBOURSEMENT.rendue(REMBOURSEMENT.rendueAutre)) && !autre.includes('refus_userError'), autre);
    // À valider, rendue : « valider ne rembourse rien ».
    const av = texte(rendre(props(fiche(), { mode: 'rendue', rendue: 'a_la_main_devise' })));
    assert.ok(av.includes(REMBOURSEMENT.rienNePart) && av.includes(REMBOURSEMENT.rendueDe.a_la_main_devise!), av);
  });
  it('revue H13 : validée et remboursée par le service : l’état dit « le service rembourse », jamais « À faire dans Shopify »', () => {
    const t = texte(rendre(props(fiche({ etat: 'a_faire_shopify', ...v }), { mode: 'service_au_clic', moi: 'myriam@exemple.test' })));
    assert.ok(t.includes(REMBOURSEMENT.etatParLeService) && !t.includes(REMBOURSEMENT.etat.a_faire_shopify), t);
  });
  it('aucune des phrases nouvelles ne porte un mot interdit', () => {
    for (const t of [REMBOURSEMENT.etatParLeService, REMBOURSEMENT.rendue(REMBOURSEMENT.rendueAutre), ...Object.values(REMBOURSEMENT.rendueDe), REMBOURSEMENT.titreAFaire, REMBOURSEMENT.videAFaire]) {
      assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), [], t);
    }
    for (const t of [REMBOURSEMENT.serviceAuClic('1,00 €'), REMBOURSEMENT.serviceSeul('1,00 €'), REMBOURSEMENT.serviceVaRembourser('1,00 €'), REMBOURSEMENT.enCoursService, REMBOURSEMENT.ambiguService, REMBOURSEMENT.faiteService('x')]) {
      assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), [], t);
    }
  });
});

describe('retours d’un geste', () => {
  it('lot D : les quatre retours de la relecture Shopify sont dans la liste fermée, avec leur texte et sans mot interdit', () => {
    for (const code of ['validee_non_relue', 'faite_non_relue', 'perimee', 'rien_rembourse'] as const) {
      const h = renderToStaticMarkup(createElement(M.MessageRetour, { code }));
      assert.match(h, new RegExp(`data-retour-remboursement="${code}"`), code);
      assert.ok(texte(h).includes(REMBOURSEMENT.retours[code].texte.slice(0, 40)), code);
      assert.deepEqual(trouverMotsInterdits(texte(h)), [], code);
    }
    assert.match(renderToStaticMarkup(createElement(M.MessageRetour, { code: 'rien_rembourse' })), /etat-attention/);
  });
  it('lot D : fiche faite avec la différence relue dans Shopify (jamais le total) ; sans relecture, aucune ligne', () => {
    const faite = { etat: 'faite' as const, valideePar: 'a@exemple.test', valideeLe: T, faitePar: 'b@exemple.test', faiteLe: T };
    const h = rendre(props(fiche({ ...faite, dejaRembourseCentimes: 1000, differenceRelueCentimes: 2500 })));
    assert.match(h, /data-difference-relue="2500"/);
    assert.match(texte(h), /Remboursement relu dans Shopify : 25,00 €/);
    assert.doesNotMatch(rendre(props(fiche({ ...faite, differenceRelueCentimes: null }))), /data-difference-relue/);
  });
  it('liste fermée ; un code inconnu dit seulement que le geste n’a pas abouti', () => {
    assert.equal(M.retourRemboursement(null), null);
    assert.deepEqual(M.retourRemboursement('validee'), REMBOURSEMENT.retours.validee);
    assert.deepEqual(M.retourRemboursement('<script>'), REMBOURSEMENT.retourInconnu);
    for (const r of Object.values(REMBOURSEMENT.retours)) assert.deepEqual(trouverMotsInterdits(r.texte), []);
  });
});

// Vues de la page /remboursements, du bloc d'une demande et du lien d'Aujourd'hui (revue équipe, mutants de câblage A, B, C) : une lecture en échec se dit.
describe('vues : liste, bloc d’une demande, lien d’Aujourd’hui', () => {
  const ligne = (f: FicheLue) => createElement('li', { key: f.id, 'data-f': f.id });
  const liste = (reelles: FicheLue[] | null, essais: FicheLue[] = []): string =>
    renderToStaticMarkup(createElement(M.ListeRemboursements as ComponentType<Parameters<Module['ListeRemboursements']>[0]>, { reelles, essais, fiche: ligne }));
  const bloc = (fiches: FicheLue[] | null): string =>
    renderToStaticMarkup(createElement(M.BlocRemboursementsDemande as ComponentType<Parameters<Module['BlocRemboursementsDemande']>[0]>, { fiches, retour: null, fiche: ligne }));
  const lien = (n: number | null): string => renderToStaticMarkup(createElement(M.LienRemboursements as ComponentType<{ n: number | null }>, { n }));
  it('liste illisible : dite, jamais « aucun remboursement »', () => {
    const h = liste(null);
    assert.match(h, /data-remboursements-illisibles/);
    assert.ok(texte(h).includes(REMBOURSEMENT.illisible));
    assert.doesNotMatch(h, /data-vide/);
  });
  it('liste vide : les deux états vides ; fiches rangées par état ; essais à part', () => {
    assert.equal((liste([]).match(/data-vide/g) ?? []).length, 2);
    const h = liste([fiche({ id: 1 }), fiche({ id: 2, etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T })], [fiche({ id: 3, simulee: true })]);
    assert.match(h, /data-remboursements="a_valider"[\s\S]*data-f="1"[\s\S]*data-remboursements="a_faire_shopify"[\s\S]*data-f="2"[\s\S]*data-remboursements="essais"[\s\S]*data-f="3"/);
  });
  it('bloc d’une demande : rien sans fiche ; illisible dit ; lien vers la liste', () => {
    assert.equal(bloc([]), '');
    const h = bloc(null);
    assert.match(h, /data-remboursements-illisibles/);
    assert.match(h, /href="\/remboursements"/);
    assert.match(bloc([fiche()]), /data-f="7"[\s\S]*href="\/remboursements"/);
  });
  it('lien d’Aujourd’hui : 0 rien, n le nombre, null l’échec dit', () => {
    assert.equal(lien(0), '');
    assert.match(texte(lien(2)), /2 remboursements à valider/);
    assert.ok(texte(lien(null)).includes(REMBOURSEMENT.illisibleAujourdhui));
    for (const n of [1, 2, null]) assert.deepEqual(trouverMotsInterdits(texte(lien(n))), []);
  });
});

// PD-REMBOURSEMENT-AUTO (2026-11-23) : la fiche dit en une ligne si elle sera remboursée automatiquement, si elle attend une confirmation, ou si elle
// est bloquée faute de limite ; même règle que l'exécuteur (lib/gestes-ecran.ts modeRemboursement et plafondNonFixe).
describe('état du remboursement d’une fiche ouverte', () => {
  const etat = (html: string): string | null => /data-etat-remboursement="([a-z]+)"/.exec(html)?.[1] ?? null;
  const pe = fiche({ regle: 'produit_endommage', montantProposeCentimes: 2500 });
  it('service seul : « Sera remboursé automatiquement » ; à confirmer ou une personne : « Attend une confirmation » ; limite absente : « Bloqué »', () => {
    const auto = rendre(props(pe, { mode: 'service_seul' }));
    assert.equal(etat(auto), 'auto');
    assert.ok(texte(auto).includes(REMBOURSEMENT.etatDuRemboursement.auto));
    for (const mode of ['service_au_clic', 'personne'] as const) {
      const h = rendre(props(pe, { mode }));
      assert.equal(etat(h), 'confirmation', mode);
      assert.ok(texte(h).includes(REMBOURSEMENT.etatDuRemboursement.confirmation), mode);
    }
    const bloque = rendre(props(pe, { mode: 'service_au_clic', plafondNonFixe: true }));
    assert.equal(etat(bloque), 'bloque');
    assert.ok(texte(bloque).includes(REMBOURSEMENT.etatDuRemboursement.bloque));
    assert.ok(!texte(bloque).includes(REMBOURSEMENT.etatDuRemboursement.auto));
  });
  it('validée : même ligne ; fiche close, en cours, d’essai : aucune ligne ; fiche rendue : jamais « Bloqué »', () => {
    assert.equal(etat(rendre(props(fiche({ ...pe, etat: 'a_faire_shopify', valideePar: 'myriam@exemple.test', valideeLe: T }), { mode: 'service_seul' }))), 'auto');
    for (const e of ['faite', 'refusee', 'sans_objet', 'rembourse_en_cours', 'ambigu'] as const) assert.equal(etat(rendre(props(fiche({ ...pe, etat: e, faiteLe: T, refuseeLe: T, sansObjetLe: T }), { mode: 'service_seul' }))), null, e);
    assert.equal(etat(rendre(props(fiche({ ...pe, simulee: true }), { mode: 'service_seul' }))), null);
    assert.equal(etat(rendre(props(pe, { mode: 'rendue', rendue: 'a_la_main_plafond_vide', plafondNonFixe: true }))), 'confirmation');
    assert.equal(etat(rendre(props({ ...pe, montantProposeCentimes: null }, { mode: 'service_seul' }))), 'confirmation', 'sans montant, jamais « automatiquement »');
  });
  it('phrases sans mot interdit ; raison de la commande annulée depuis la fiche nommée', () => {
    for (const t of Object.values(REMBOURSEMENT.etatDuRemboursement)) assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), [], t);
    assert.ok(REMBOURSEMENT.rendueDe.a_la_main_commande_annulee !== undefined);
    assert.ok(texte(rendre(props(pe, { mode: 'rendue', rendue: 'a_la_main_commande_annulee' }))).includes(REMBOURSEMENT.rendueDe.a_la_main_commande_annulee!));
  });
});
describe('PD-REMBOURSEMENT-AUTO, câblage des deux pages (lecture de source : les pages ne sont pas rendues ici)', () => {
  it('Remboursements et dossier passent à la fiche le plafondNonFixe lu par modesDesFiches', () => {
    for (const chemin of ['../app/(app)/remboursements/page.tsx', '../app/(app)/dossiers/[id]/page.tsx']) {
      const src = readFileSync(new URL(chemin, import.meta.url), 'utf8');
      assert.match(src, /plafondNonFixe=\{modes\.get\(f\.id\)\?\.plafondNonFixe \?\? false\}/, chemin);
    }
  });
});

// REMBOURSEMENT-EQUIPE-1219 : fiche née du bouton « Rembourser » (qui, pourquoi, la réponse reste à écrire) et formulaire du bouton (la case nomme le
// montant et la commande, et porte le montant en centimes que l'action serveur compare au montant relu).
describe('demande de l’équipe : fiche et formulaire du bouton « Rembourser »', () => {
  it('fiche : qui l’a demandée et pourquoi, montant saisi, « la réponse reste à écrire » ; au clic, le service rembourse ce montant', () => {
    const f = fiche({ regle: 'demande_equipe', montantProposeCentimes: 1250, demandeePar: 'myriam@exemple.test', motifDemande: 'Geste commercial' });
    const t = texte(rendre(props(f, { mode: 'service_au_clic' })));
    assert.match(t, /Demandé par myriam@exemple\.test : Geste commercial/);
    assert.match(t, /Montant proposé : 12,50 €/);
    assert.ok(t.includes(REMBOURSEMENT.reponseAEcrire));
    assert.ok(t.includes(REMBOURSEMENT.serviceAuClic('12,50 €')));
    assert.deepEqual(trouverMotsInterdits(t), []);
  });
  it('formulaire : prérempli avec ce qui reste, case qui nomme le montant et la commande et porte 3000 ; reste inconnu : champ vide, case inactive', async () => {
    type F = typeof import('../app/(app)/dossiers/[id]/rembourser-formulaire.tsx');
    const F = await import(new URL('../app/(app)/dossiers/[id]/rembourser-formulaire.tsx', import.meta.url).href) as F;
    type P = Parameters<F['FormulaireRembourser']>[0];
    const html = renderToStaticMarkup(createElement(F.FormulaireRembourser as ComponentType<P>, { action: rien, dossierId: 42, commande: '#15432', restantCentimes: 3000 }));
    assert.match(html, /name="montant"[^>]*value="30,00"/);
    const caseDe = (h: string): string => /<input type="checkbox"[^>]*>/.exec(h)?.[0] ?? '';
    assert.match(caseDe(html), /name="confirme" value="3000"/);
    assert.doesNotMatch(caseDe(html), /disabled/);
    assert.match(texte(html), /Je confirme : rembourser 30,00 € sur la commande #15432/);
    assert.match(html, /name="dossier" value="42"/);
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
    const vide = renderToStaticMarkup(createElement(F.FormulaireRembourser as ComponentType<P>, { action: rien, dossierId: 42, commande: '#15432', restantCentimes: null }));
    assert.match(caseDe(vide), /disabled=""/);
    assert.match(caseDe(vide), /name="confirme" value=""/);
    assert.match(texte(vide), /Shopify n’a pas pu être relu/);
  });
});
