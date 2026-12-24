// Rendu de la fiche d'une action préparée (components/fiche-geste.tsx, H12 b lot F) et de la réponse T53 sur la fiche de remboursement née d'une
// annulation (components/fiche-remboursement.tsx reponseApres). Par react-dom/server (crochet JSX comme lib/fiche-remboursement-rendu.spec.ts) :
// - clic permis : UN bouton principal avec sa case ; clic fermé (position coupée, preuve manquante, réglages illisibles) : aucun bouton, le motif dit ;
// - fiche d'essai : aucun formulaire ; attente de Futurlog : « Futurlog a fait » suit la même règle, « Je reprends la main » toujours là ;
// - chaque état se dit en une phrase ; aucun mot interdit (geste, ticket, codes) dans aucun état.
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
import { GESTE } from './vocabulaire-equipe.ts';
import type { ClicPermis, ReponseRendue } from './gestes-ecran.ts';
import { ETATS_GESTE } from '../../core/gestes.ts';
import type { GesteLu } from '../../store/gestes.ts';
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

type Module = typeof import('../components/fiche-geste.tsx');
const M = await import(new URL('../components/fiche-geste.tsx', import.meta.url).href) as Module;
type ModuleR = typeof import('../components/fiche-remboursement.tsx');
const R = await import(new URL('../components/fiche-remboursement.tsx', import.meta.url).href) as ModuleR;
type Props = Parameters<Module['FicheGeste']>[0];
type PropsR = Parameters<ModuleR['FicheRemboursement']>[0];
const rendre = (p: Props): string => renderToStaticMarkup(createElement(M.FicheGeste as ComponentType<Props>, p));

const rien = async () => {};
const T = new Date('2026-11-18T09:30:00Z');
const geste = (p: Partial<GesteLu> = {}): GesteLu => ({
  id: 9, dossierId: 42, decisionId: 3, filId: 'cccccccccccccccc', messageGmail: 'm1', commande: '#15432', type: 'adresse', simule: false, voie: 'ticket_f7',
  etat: 'a_confirmer', etape: 'ticket_f7', lignes: null, empreinteAdresse: 'a'.repeat(64), paysGarde: 'FR', position: 'confirme', confirmePar: null, confirmeLe: null,
  refusePar: null, refuseLe: null, motifRefus: null, sansObjetPar: null, sansObjetLe: null, constat: null, constatPar: null, constatLe: null, ticketId: null,
  commandeRenvoi: null, detail: null, creeLe: T, faitLe: null, valeurCentimes: null, preparePar: null, prepareLe: null, ...p,
});
const PERMIS: ClicPermis = { permis: true };
const props = (g: GesteLu, p: Partial<Props> = {}): Props => ({
  g, clic: PERMIS, reponse: null, lienShopify: 'https://admin.shopify.com/store/boutique-fictive/orders?query=15432', retour: '/remboursements', quand: () => 'le 18/11 à 10 h 30',
  actions: { confirmer: rien, refuser: rien, sansObjet: rien, constater: rien }, ...p,
});
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '\'').replace(/\s+/g, ' ');
const compte = (html: string, motif: RegExp): number => (html.match(motif) ?? []).length;

describe('fiche à confirmer', () => {
  it('clic permis : titre en clair, étapes, consigne d’adresse et lien Shopify, UN bouton principal avec sa case requise', () => {
    const html = rendre(props(geste()));
    const t = texte(html);
    assert.ok(t.includes(GESTE.titre('#15432', GESTE.type.adresse)));
    assert.ok(t.includes(GESTE.consigneAdresse));
    for (const e of GESTE.etapes.ticket_f7) assert.ok(t.includes(e), e);
    assert.equal(compte(html, /bouton-principal/g), 1);
    assert.match(html, /data-confirmer-geste="9"/);
    assert.match(html, /data-geste="confirmer"[^]*?<input type="checkbox" required="" name="confirme" value="oui"\/>/);
    assert.match(html, /data-lien-shopify/);
  });
  for (const motif of ['position_coupee', 'sans_suite', 'reglages_illisibles', 'envoi_manuel_coupe', 'arret'] as const) {
    it(`clic fermé (${motif}) : aucun bouton principal ni formulaire de confirmation, la raison est dite`, () => {
      const html = rendre(props(geste(), { clic: { permis: false, motif } }));
      assert.equal(compte(html, /bouton-principal/g), 0);
      assert.doesNotMatch(html, /data-geste="confirmer"/);
      assert.match(html, new RegExp(`data-clic-bloque="${motif}"`));
      assert.ok(texte(html).includes(GESTE.bloque[motif]));
      assert.match(html, /data-geste="refuser"/, 'refuser reste possible');
    });
  }
  it('clic inconnu (null) : aucun bouton, phrase des réglages illisibles', () => {
    const html = rendre(props(geste(), { clic: null }));
    assert.equal(compte(html, /bouton-principal/g), 0);
    assert.ok(texte(html).includes(GESTE.bloque.reglages_illisibles));
  });
  it('réponse prête repliée : texte rendu et quand elle part ; transporteur inconnu : dit, sans texte', () => {
    const r: ReponseRendue = { etat: 'ok', texte: 'Bonjour, votre commande #15432 a été annulée.', quand: 'clic' };
    const html = rendre(props(geste({ type: 'annulation', voie: 'ticket_f6', etape: 'ticket_f6' }), { reponse: r }));
    assert.match(html, /<details class="dm-details" data-reponse-geste="ok"/);
    assert.ok(texte(html).includes(GESTE.partira.clic));
    assert.ok(texte(html).includes('votre commande #15432 a été annulée'));
    const t = texte(rendre(props(geste({ etat: 'attente_futurlog', confirmePar: 'myriam@exemple.test', confirmeLe: T, ticketId: 4, etape: 'attente_constat_f7' }), { reponse: { etat: 'transporteur', quand: 'constat' } })));
    assert.ok(t.includes(GESTE.transporteurInconnu));
  });
  it('fiche d’essai : aucun formulaire, aucun bouton, marquée « essai »', () => {
    const html = rendre(props(geste({ simule: true, position: 'ombre' })));
    assert.doesNotMatch(html, /<form/);
    assert.doesNotMatch(html, /<button/);
    assert.match(html, /data-essai=""/);
    assert.ok(texte(html).includes(GESTE.essai));
  });
});

describe('fiche en attente de Futurlog', () => {
  const attente = geste({ etat: 'attente_futurlog', etape: 'attente_constat_f7', confirmePar: 'myriam@exemple.test', confirmeLe: T, ticketId: 4 });
  it('clic permis : trois constats ; fermé : « Futurlog a fait » absent, « trop tard » et « Je reprends la main » toujours là', () => {
    const ouvert = rendre(props(attente));
    assert.deepEqual([...ouvert.matchAll(/data-constat-geste="(\w+)"/g)].map((m) => m[1]), ['futurlog_fait', 'futurlog_trop_tard', 'repris']);
    const ferme = rendre(props(attente, { clic: { permis: false, motif: 'position_coupee' } }));
    assert.deepEqual([...ferme.matchAll(/data-constat-geste="(\w+)"/g)].map((m) => m[1]), ['futurlog_trop_tard', 'repris']);
    assert.match(ferme, /data-clic-bloque="position_coupee"/);
  });
  it('constat posé : plus aucun bouton, qui l’a dit', () => {
    const html = rendre(props({ ...attente, constat: 'futurlog_fait', constatPar: 'cindy@exemple.test', constatLe: T }));
    assert.doesNotMatch(html, /<button/);
    assert.match(texte(html), /cindy@exemple\.test/);
  });
});

describe('revue du lot D : la fiche dit ce qui se passe vraiment', () => {
  const c = { confirmePar: 'myriam@exemple.test', confirmeLe: T };
  it('confirmée, porte ouverte : « Je m’en occupe » ; porte fermée (pause, envois coupés, coupée) : le motif à la place', () => {
    const ouverte = texte(rendre(props(geste({ etat: 'confirme', ...c }))));
    assert.ok(ouverte.includes(GESTE.jeMEnOccupe));
    for (const motif of ['arret', 'envoi_manuel_coupe', 'position_coupee'] as const) {
      const html = rendre(props(geste({ etat: 'confirme', ...c }), { clic: { permis: false, motif } }));
      assert.ok(!texte(html).includes(GESTE.jeMEnOccupe), motif);
      assert.ok(texte(html).includes(GESTE.enCours[motif]), motif);
      assert.match(html, new RegExp(`data-porte-fermee="${motif}"`));
    }
  });
  it('constat posé : jamais « Je m’en occupe » si la porte est fermée ; « Je reprends la main » dit « Vous avez repris la main »', () => {
    const attente = { etat: 'attente_futurlog' as const, etape: 'attente_constat_f7' as const, ticketId: 4, ...c, constatPar: 'cindy@exemple.test', constatLe: T };
    const repris = texte(rendre(props(geste({ ...attente, constat: 'repris' }))));
    assert.match(repris, /Vous avez repris la main/);
    const coupe = rendre(props(geste({ ...attente, constat: 'futurlog_trop_tard' }), { clic: { permis: false, motif: 'arret' } }));
    assert.ok(!texte(coupe).includes(GESTE.jeMEnOccupe));
    assert.ok(texte(coupe).includes(GESTE.enCours.arret));
  });
  it('états terminaux : jamais « Je m’en occupe »', () => {
    for (const g of [geste({ etat: 'fait', etape: null, faitLe: T, ...c }), geste({ etat: 'trop_tard', constat: 'futurlog_trop_tard', constatPar: 'cindy@exemple.test', constatLe: T, ...c }),
      geste({ etat: 'sans_objet', detail: 'etat_change', sansObjetLe: T, ...c }), geste({ etat: 'echec', detail: 'ticket_f7_refuse', ...c }), geste({ etat: 'ambigu', detail: 'ticket_f7_ambigu', ...c })]) {
      assert.ok(!texte(rendre(props(g))).includes(GESTE.jeMEnOccupe), g.etat);
    }
  });
  it('annulation trop tard : « la demande vous revient » seulement sans T13 ; T13 planifiée ou partie, la phrase dit la réponse « commande trop avancée »', () => {
    const tt = { type: 'annulation' as const, voie: 'ticket_f6' as const, etape: null, etat: 'trop_tard' as const, constat: 'futurlog_trop_tard' };
    const sans = texte(rendre(props(geste(tt))));
    assert.ok(sans.includes(GESTE.tropTard.annulation));
    assert.match(sans, /La demande vous revient/);
    for (const t13 of ['planifiee', 'envoyee'] as const) {
      const html = rendre(props(geste({ ...tt, reponseT13: t13 })));
      assert.ok(texte(html).includes(GESTE.tropTardReponse[t13]), t13);
      assert.doesNotMatch(texte(html), /La demande vous revient/, t13);
      assert.match(html, new RegExp(`data-trop-tard="${t13}"`), t13);
    }
    assert.match(GESTE.tropTardReponse.envoyee, /a reçu/);
    // Une adresse trop tard n'a jamais de T13 : la phrase d'origine, même si une valeur traîne.
    assert.ok(texte(rendre(props(geste({ etat: 'trop_tard', etape: null, reponseT13: 'envoyee' })))).includes(GESTE.tropTard.adresse));
  });
  it('« Plus lieu d’être » du service : une phrase par cause ; une adresse confirmée puis close dit de la remettre, sauf si elle n’a pas changé', () => {
    const phrases = new Set<string>();
    for (const [detail, phrase] of Object.entries(GESTE.plusPossibleDe)) {
      phrases.add(phrase);
      const t = texte(rendre(props(geste({ etat: 'sans_objet', detail, sansObjetLe: T, ...c }))));
      assert.ok(t.includes(phrase), detail);
      assert.equal(t.includes(GESTE.adresseARemettre), detail !== 'adresse_inchangee', detail);
      assert.ok(!texte(rendre(props(geste({ type: 'annulation', voie: 'ticket_f6', etape: null, etat: 'sans_objet', detail, sansObjetLe: T, ...c })))).includes(GESTE.adresseARemettre), detail);
    }
    assert.equal(phrases.size, Object.keys(GESTE.plusPossibleDe).length, 'une phrase par cause');
    assert.match(GESTE.plusPossibleDe.adresse_inchangee, /n’a pas changé/);
    for (const [detail, phrase] of Object.entries(GESTE.echecDe)) {
      const t = texte(rendre(props(geste({ etat: 'echec', detail, ...c }))));
      assert.ok(t.includes(phrase), detail);
      assert.ok(t.includes(GESTE.adresseARemettre), `adresse ${detail}`);
    }
  });
  it('« À vérifier » : où regarder selon la voie, et une personne peut clore après avoir vérifié', () => {
    const f7 = rendre(props(geste({ etat: 'ambigu', detail: 'ticket_f7_ambigu', ...c })));
    assert.ok(texte(f7).includes(GESTE.ambiguDe.ticket_f7));
    assert.match(GESTE.ambiguDe.ticket_f7, /MyFuturLog/);
    assert.match(f7, /data-geste="verifie"[^]*?<input type="checkbox" required=""/);
    assert.ok(texte(f7).includes(GESTE.verifieBouton));
    const clos = texte(rendre(props(geste({ etat: 'sans_objet', detail: 'ambigu_verifie', sansObjetPar: 'cindy@exemple.test', sansObjetLe: T, ...c }))));
    assert.ok(clos.includes(GESTE.verifiePar('cindy@exemple.test', 'le 18/11 à 10 h 30')));
  });
  it('situation : lue à la préparation, avec son heure, au passé (jamais présentée comme lue à l’instant)', () => {
    const t = texte(rendre(props(geste({ etat: 'fait', etape: null, faitLe: T, ...c }))));
    assert.ok(t.includes(GESTE.situation.ticket_f7('le 18/11 à 10 h 30')));
    assert.match(GESTE.situation.ticket_f7('x'), /À la préparation/);
    assert.match(GESTE.verifie('x'), /À la préparation/);
  });
  it('essais illisibles : dit, jamais une liste vide silencieuse', () => {
    const html = renderToStaticMarkup(createElement(M.EssaisGestes, { essais: null, fiche: () => null }));
    assert.match(html, /data-gestes-illisibles/);
    assert.ok(texte(html).includes(GESTE.illisibleEssais));
  });
});

describe('H13 : fiche née en automatique et étapes faites par une personne', () => {
  const annul = { type: 'annulation' as const, voie: 'ticket_f6' as const, empreinteAdresse: null, paysGarde: null };
  it('automatique sans clic, porte automatique fermée : UN bouton de confirmation sous la porte « à confirmer » ; ouverte : « Lancé par le service »', () => {
    const g = geste({ ...annul, etat: 'confirme', etape: 'ticket_f6', position: 'auto' });
    const html = rendre(props(g, { clic: { permis: true, confirmer: true } }));
    assert.equal(compte(html, /data-confirmer-geste=/g), 1);
    assert.match(html, /data-geste="confirmer"[^]*?<input type="checkbox" required="" name="confirme" value="oui"/);
    assert.ok(texte(html).includes(GESTE.autoEnAttente));
    // La réponse que ce clic fera partir est montrée avant lui (le clic vaut « texte vu »).
    const avec = rendre(props(g, { clic: { permis: true, confirmer: true }, reponse: { etat: 'ok', texte: 'Votre annulation est prise en compte.', quand: 'clic' } }));
    assert.match(avec, /data-reponse-geste="ok"[^]*data-geste="confirmer"/);
    const ouverte = texte(rendre(props(g, { clic: { permis: true } })));
    assert.ok(ouverte.includes(GESTE.confirmeAuto));
    assert.ok(ouverte.includes(GESTE.jeMEnOccupe));
    assert.ok(!ouverte.includes(GESTE.autoEnAttente));
    assert.equal(compte(rendre(props(g, { clic: { permis: true } })), /data-confirmer-geste=/g), 0);
  });
  it('annulation dans Shopify par une personne : la consigne, le lien, et je relis seul ; jamais « Je m’en occupe » seul', () => {
    const html = rendre(props(geste({ ...annul, etat: 'confirme', etape: 'annulation_shopify_main', confirmePar: 'myriam@exemple.test', confirmeLe: T })));
    assert.ok(texte(html).includes(GESTE.etapeEnCours.annulation_shopify_main));
    assert.match(GESTE.etapeEnCours.annulation_shopify_main, /sans rembourser/);
    assert.match(html, /data-lien-shopify/);
    assert.match(html, /data-etape-en-cours="annulation_shopify_main"/);
  });
  it('attente du transporteur et annulation lancée dans Shopify : dit, sans bouton', () => {
    const adr = rendre(props(geste({ etat: 'confirme', etape: 'attente_transporteur', ticketId: 4, constat: 'futurlog_fait', confirmePar: 'myriam@exemple.test', confirmeLe: T })));
    assert.ok(texte(adr).includes(GESTE.etapeEnCours.attente_transporteur));
    const job = rendre(props(geste({ ...annul, etat: 'confirme', etape: 'ordercancel_job', confirmePar: 'myriam@exemple.test', confirmeLe: T })));
    assert.ok(texte(job).includes(GESTE.etapeEnCours.ordercancel_job));
    for (const h of [adr, job]) assert.equal(compte(h, /data-confirmer-geste=/g), 0);
    for (const e of Object.values(GESTE.etapeEnCours)) assert.deepEqual(trouverMotsInterdits(e).map((m) => m.mot), [], e);
  });
});

describe('revue H13 (M10) : « Je reprends la main » sur les étapes qui attendent', () => {
  const c = { confirmePar: 'myriam@exemple.test', confirmeLe: T };
  it('annulation à faire dans Shopify, attente du transporteur, renvoi à créer ou à expédier : le bouton est là, même porte fermée', () => {
    for (const [type, voie, etape] of [['annulation', 'ticket_f6', 'annulation_shopify_main'], ['adresse', 'ticket_f7', 'attente_transporteur'],
      ['renvoi', 'ordercreate', 'renvoi_shopify_main'], ['renvoi', 'ordercreate', 'attente_expedition_renvoi']] as const) {
      const g = geste({ type, voie, etape, etat: 'confirme', ticketId: voie === 'ordercreate' ? null : 4, ...c });
      for (const clic of [PERMIS, { permis: false, motif: 'position_coupee' } as const]) {
        const html = rendre(props(g, { clic }));
        assert.match(html, /data-geste="constat_repris"[^]*?name="constat" value="repris"/, etape);
        assert.equal(compte(html, /data-constat-geste="repris"/g), 1, etape);
      }
    }
  });
  it('jamais pendant un appel ni orderCancel lancé', () => {
    for (const etape of ['ordercancel_apres_f6', 'ordercancel_job', 'ticket_f6'] as const) {
      const html = rendre(props(geste({ type: 'annulation', voie: 'ticket_f6', etape, etat: 'confirme', empreinteAdresse: null, paysGarde: null, ...c })));
      assert.doesNotMatch(html, /data-constat-geste="repris"/, etape);
    }
  });
  it('repris : qui et quand', () => {
    const t = texte(rendre(props(geste({ etat: 'sans_objet', etape: null, detail: 'repris', sansObjetLe: T, constat: 'repris', constatPar: 'cindy@exemple.test', constatLe: T, ...c }))));
    assert.ok(t.includes(GESTE.constatRepris('cindy@exemple.test', 'le 18/11 à 10 h 30')));
  });
});

describe('revue H13 (M12) : « Ce que je vais faire » d’une annulation suit les réglages', () => {
  const annul = geste({ type: 'annulation', voie: 'ticket_f6', etape: 'ticket_f6', empreinteAdresse: null, paysGarde: null });
  it('chaque combinaison est dite ; sans réglages lus, rien n’est promis sur qui annule ni qui rembourse', () => {
    for (const annulation of ['service', 'personne'] as const) {
      for (const remboursement of ['coupe', 'personne', 'service_au_clic', 'service_seul'] as const) {
        const t = texte(rendre(props(annul, { suiteAnnulation: { annulation, remboursement } })));
        assert.ok(t.includes(GESTE.etapesAnnulation.annulation[annulation]), annulation);
        assert.ok(t.includes(GESTE.etapesAnnulation.remboursement[remboursement]), remboursement);
        assert.deepEqual(trouverMotsInterdits(t), []);
      }
    }
    const t = texte(rendre(props(annul)));
    for (const e of GESTE.etapes.ticket_f6) assert.ok(t.includes(e), e);
    for (const e of [...Object.values(GESTE.etapesAnnulation.annulation), ...Object.values(GESTE.etapesAnnulation.remboursement)]) assert.ok(!t.includes(e), e);
  });
  it('une adresse ignore la suite d’annulation', () => {
    const t = texte(rendre(props(geste(), { suiteAnnulation: { annulation: 'service', remboursement: 'service_seul' } })));
    assert.ok(!t.includes(GESTE.etapesAnnulation.remboursement.service_seul));
  });
});

describe('revue H13 (M11) : issue inconnue de l’annulation dans Shopify', () => {
  const c = { confirmePar: 'myriam@exemple.test', confirmeLe: T, type: 'annulation' as const, voie: 'ticket_f6' as const, empreinteAdresse: null, paysGarde: null, etat: 'ambigu' as const, etape: null };
  it('après « Futurlog a annulé » : regarder dans Shopify, remboursement à la main ; demande F6 ambiguë : MyFuturLog', () => {
    const t = texte(rendre(props(geste({ ...c, detail: 'ordercancel_apres_f6_ambigu' }))));
    assert.ok(t.includes(GESTE.ambiguOrderCancel));
    assert.ok(!t.includes('MyFuturLog'));
    assert.match(t, /remboursement vous-même/);
    assert.deepEqual(trouverMotsInterdits(t), []);
    const f6 = texte(rendre(props(geste({ ...c, detail: 'ticket_f6_ambigu' }))));
    assert.ok(f6.includes(GESTE.ambiguDe.ticket_f6));
  });
});

describe('revue H13 (M8) : « Fait » d’une annulation dit ce qui suit', () => {
  const annul = { type: 'annulation' as const, voie: 'ticket_f6' as const, empreinteAdresse: null, paysGarde: null, etat: 'fait' as const, etape: null, faitLe: T, confirmePar: 'myriam@exemple.test', confirmeLe: T };
  it('remboursé par effet de bord, paiement libéré, remboursement coupé : jamais « le remboursement suit sur sa propre fiche »', () => {
    const attendu: Record<string, RegExp> = { rembourse_par_annulation: /indique un remboursement/, paiement_libere: /rien à rembourser/, remboursement_a_faire: /faites-le vous-même dans Shopify/, statut_financier_inattendu: /regardez le remboursement/ };
    for (const [detail, motif] of Object.entries(attendu)) {
      const html = rendre(props(geste({ ...annul, detail })));
      const t = texte(html);
      assert.match(t, motif, detail);
      assert.ok(!t.includes('sur sa propre fiche'), detail);
      assert.match(html, new RegExp(`data-fait="${detail}"`));
      assert.deepEqual(trouverMotsInterdits(t), [], detail);
    }
  });
  it('sans détail : la fiche de remboursement suit ; un détail inconnu ou hérité ne casse rien', () => {
    for (const detail of [null, 'toString', 'autre_chose']) {
      const t = texte(rendre(props(geste({ ...annul, detail }))));
      assert.ok(t.includes('sur sa propre fiche'), String(detail));
    }
  });
});

describe('chaque état et vocabulaire', () => {
  const variantes = (): GesteLu[] => {
    const c = { confirmePar: 'myriam@exemple.test', confirmeLe: T };
    return [
      geste(), geste({ type: 'annulation', voie: 'ticket_f6', etape: 'ticket_f6', empreinteAdresse: null, paysGarde: null }), geste({ type: 'renvoi', voie: 'ordercreate', etape: 'ordercreate', empreinteAdresse: null, paysGarde: null }),
      geste({ etat: 'confirme', ...c }), geste({ etat: 'attente_futurlog', etape: 'attente_constat_f7', ticketId: 4, ...c }), geste({ etat: 'fait', etape: null, faitLe: T, ...c }),
      geste({ etat: 'trop_tard', constat: 'futurlog_trop_tard', ...c }), geste({ etat: 'refuse', refusePar: 'cindy@exemple.test', refuseLe: T, motifRefus: 'la cliente a changé d’avis' }),
      geste({ etat: 'sans_objet', sansObjetPar: 'cindy@exemple.test', sansObjetLe: T }), geste({ etat: 'sans_objet', detail: 'repris', ...c }),
      geste({ etat: 'echec', detail: 'annulee_futurlog_pas_shopify', ...c }), geste({ etat: 'ambigu', ...c }), geste({ simule: true, position: 'ombre' }),
    ];
  };
  it('chaque état est rendu avec son marqueur', () => {
    const vus = new Set(variantes().filter((g) => !g.simule).map((g) => g.etat));
    assert.deepEqual([...vus].sort(), [...ETATS_GESTE].sort());
    for (const g of variantes()) {
      const html = rendre(props(g));
      assert.match(html, new RegExp(`data-etat="${g.etat}"`));
      assert.ok(texte(html).includes(g.simule ? GESTE.essai : GESTE.etat[g.etat]), g.etat);
    }
  });
  it('aucun mot interdit dans aucun état, aucun motif de blocage, aucun retour', () => {
    for (const g of variantes()) assert.deepEqual(trouverMotsInterdits(texte(rendre(props(g)))), [], `${g.etat} ${g.voie}`);
    for (const m of Object.keys(GESTE.bloque) as (keyof typeof GESTE.bloque)[]) {
      assert.deepEqual(trouverMotsInterdits(texte(rendre(props(geste(), { clic: { permis: false, motif: m } })))), [], m);
    }
    for (const r of Object.values(GESTE.retours)) assert.deepEqual(trouverMotsInterdits(r.texte), [], r.texte);
    for (const mot of ['geste', 'ticket', 'F6', 'F7', 'orderCancel', 'cancelorder', 'ordercreate']) {
      for (const g of variantes()) assert.ok(!texte(rendre(props(g))).toLowerCase().includes(mot.toLowerCase()), `${mot} dans ${g.etat}`);
    }
  });
});

describe('H13, fin : renvoi de bout en bout à l’écran', () => {
  const c = { confirmePar: 'myriam@exemple.test', confirmeLe: T };
  const renvoi = (p: Partial<GesteLu> = {}) => geste({ type: 'renvoi', voie: 'ordercreate', etape: 'ordercreate', empreinteAdresse: null, paysGarde: null, lignes: [{ sku: 'BX-KIT-01', quantite: 2 }], ...p });
  const avecNoter = (g: GesteLu) => props(g, { actions: { confirmer: rien, refuser: rien, sansObjet: rien, constater: rien, noterRenvoi: rien } });
  it('à confirmer : les articles (référence et quantité), UN bouton', () => {
    const html = rendre(props(renvoi()));
    assert.match(html, /data-articles-renvoi/);
    assert.ok(texte(html).includes(GESTE.renvoi.article('BX-KIT-01', 2)));
    assert.equal(compte(html, /bouton-principal/g), 1);
  });
  it('à créer à la main : la consigne, le lien Shopify et le champ du n° ; n° noté : qui et quand, plus de champ ; sans action passée : aucun champ', () => {
    const main = renvoi({ etat: 'confirme', etape: 'renvoi_shopify_main', ...c });
    const html = rendre(avecNoter(main));
    assert.ok(texte(html).includes(GESTE.etapeEnCours.renvoi_shopify_main));
    assert.match(html, /data-geste="noter_renvoi"[^]*?<input id="numero-renvoi-9"[^>]*required=""[^>]*name="numero"/);
    assert.match(html, /data-lien-shopify/);
    assert.equal(compte(rendre(props(main)), /data-geste="noter_renvoi"/g), 0);
    const note = rendre(avecNoter({ ...main, constat: 'renvoi_cree_main', constatPar: 'cindy@exemple.test', constatLe: T, commandeRenvoi: '#15999' }));
    assert.equal(compte(note, /data-geste="noter_renvoi"/g), 0);
    assert.ok(texte(note).includes(GESTE.renvoi.numeroNote('#15999', 'cindy@exemple.test', 'le 18/11 à 10 h 30')));
  });
  it('attente de l’expédition : dit ; non transmis à Futurlog : l’alerte, une fois posée', () => {
    const attente = renvoi({ etat: 'confirme', etape: 'attente_expedition_renvoi', commandeRenvoi: '#15999', ...c });
    assert.ok(texte(rendre(props(attente))).includes(GESTE.etapeEnCours.attente_expedition_renvoi));
    assert.equal(compte(rendre(props(attente)), /data-renvoi-non-transmis/g), 0);
    assert.match(rendre(props({ ...attente, detail: 'renvoi_non_transmis' })), /data-renvoi-non-transmis/);
  });
  it('formulaire d’une demande : coupé ou illisible, rien ; à confirmer : erreur seule ; perte ouverte : deux constats ; cinq lignes, la première requise, case requise', () => {
    const f = (p: Partial<Parameters<typeof M.PreparerRenvoi>[0]>) => renderToStaticMarkup(createElement(M.PreparerRenvoi, { dossierId: 42, position: 'confirme', perte: false, action: rien, retour: null, ...p }));
    assert.equal(f({ position: 'coupe' }), '');
    assert.equal(f({ position: null }), '');
    const html = f({});
    assert.equal(compte(html, /name="constat"/g), 1);
    assert.match(html, /value="futurlog_reconnait_erreur"/);
    assert.equal(compte(f({ perte: true, position: 'auto' }), /name="constat"/g), 2);
    assert.equal(compte(html, /name="sku_\d"/g), 5);
    // Une seule ligne visible ; les quatre autres dans un bloc replié, envoyées quand même avec le formulaire.
    const replie = /<details class="dm-renvoi-autres">([^]*?)<\/details>/.exec(html)?.[1] ?? '';
    assert.equal(compte(replie, /name="sku_\d"/g), 4);
    assert.doesNotMatch(replie, /name="sku_1"|required=""/);
    assert.ok(texte(html).includes(GESTE.renvoi.ensuite.confirme.replace(/\u00a0/g, ' '))); // `texte` rend les espaces simples
    assert.ok(texte(f({ position: 'auto' })).includes(GESTE.renvoi.ensuite.auto));
    assert.match(html, /<input[^>]*required=""[^>]*name="sku_1"/);
    assert.doesNotMatch(html, /<input[^>]*required=""[^>]*name="sku_2"/);
    assert.match(html, /type="checkbox" required="" name="confirme" value="oui"/);
    assert.deepEqual(trouverMotsInterdits(texte(f({ perte: true, retour: 'renvoi_perte_non_reglee' }))), []);
    assert.match(f({ retour: 'renvoi_deja_ouvert' }), /data-retour-geste="renvoi_deja_ouvert"/);
  });
});

describe('fiche de remboursement née d’une annulation', () => {
  const fiche: FicheLue = {
    id: 7, dossierId: 42, commande: '#15432', regle: 'annulation_avant_expedition', simulee: false, etat: 'a_faire_shopify', montantProposeCentimes: 4410, totalPayeCentimes: 5000,
    dejaRembourseCentimes: 0, manques: [], creeLe: T, valideePar: 'myriam@exemple.test', valideeLe: T, refuseePar: null, refuseeLe: null, motifRefus: null, faitePar: null, faiteLe: null,
    sansObjetPar: null, sansObjetLe: null, differenceRelueCentimes: null,
  };
  const p = (reponseApres: ReponseRendue | null): PropsR => ({
    f: fiche, lienShopify: null, retour: '/remboursements', quand: () => 'le 18/11', actions: { valider: rien, refuser: rien, faite: rien, annuler: rien, sansObjet: rien }, reponseApres,
  });
  it('« À faire dans Shopify » : la réponse T53 est montrée, et l’écran dit qu’elle partira seule après le remboursement (H13 : planifiée par l’exécuteur, montant relu)', () => {
    const html = renderToStaticMarkup(createElement(R.FicheRemboursement as ComponentType<PropsR>, p({ etat: 'ok', texte: 'Votre remboursement de 44,10 € est fait.', quand: 'remboursement' })));
    assert.match(html, /data-reponse-apres/);
    const t = texte(html);
    assert.ok(t.includes('Votre remboursement de 44,10 € est fait.'));
    assert.ok(t.includes(GESTE.partira.remboursement));
    assert.match(GESTE.partira.remboursement, /partira seule une fois le remboursement fait/);
    assert.doesNotMatch(t, /ne part pas seule/);
  });
  it('fiche sans annulation du service : aucune réponse ajoutée', () => {
    assert.doesNotMatch(renderToStaticMarkup(createElement(R.FicheRemboursement as ComponentType<PropsR>, p(null))), /data-reponse-apres/);
  });
});
