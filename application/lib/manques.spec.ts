// Suivi du service, lot S2 : règles pures et rendu réel (react-dom/server) de « Ce qui manque », de la correction d'une étape (proposition fermée, garde de
// sécurité, état « en attente de rejeu ») et de l'état vide de la synthèse (reste du lot S1), passés à la garde des mots d'équipe sur le HTML entier. Aucune
// base, aucun réseau, données synthétiques. L'écriture en base (transaction, contraintes, comptes inchangés) : store/consignes.test.ts.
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
import { manquesDe, rienNeManque } from './manques.ts';
import type { LigneManque, Manques } from './manques.ts';
import { correctionVue, nomPourEquipe, phraseProposition } from './correction-vue.ts';
import type { DecisionSimulee } from './simule.ts';
import type { CarteVue } from './simulation-carte.ts';
import { lireSuivi, synthese } from './suivi.ts';
import type { FaitsEtape } from './suivi.ts';
import { CORRECTION, MANQUES, SUIVI } from './vocabulaire-suivi.ts';
import { MOTIF_SECURITE, propositionDeCorrection } from '../../store/revue-simulations.ts';
import type { CorrectionsLues } from '../../store/revue-simulations.ts';
import { ATTENDUS } from '../../store/schema-simulations.ts';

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
const { CeQuiManque } = await charger('../components/ce-qui-manque.tsx') as Record<string, ComponentType<Record<string, unknown>>>;
const { SyntheseSuiviVue } = await charger('../components/suivi-liste.tsx') as Record<string, ComponentType<Record<string, unknown>>>;
const { CartesService } = await charger('../components/carte-service.tsx') as { CartesService: ComponentType<Record<string, unknown>> };

const dec = (p: Partial<DecisionSimulee> = {}): DecisionSimulee => ({ source: 'simulation', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'modele', code: 'T6', actions: [], jugement: 'nonJuge', ...p });
const laisse = (motif: string, p: Partial<DecisionSimulee> = {}) => dec({ route: 'exception', aujourdhui: 'exception', code: null, motif, ...p });
const etape = (p: Partial<FaitsEtape> = {}): FaitsEtape => ({
  fil: 1, rang: 1, mode: 'rejeu', decision: dec(), le: new Date('2026-11-20T09:00:00Z'), gravite: null, cause: null, processusEquipe: null,
  avisJuste: 0, avisCorriger: 0, envois: [], tickets: [], gestes: [], brouillon: false, ...p,
});
const ligne = (id: number, sujet: string | null, etapes: FaitsEtape[]): LigneManque => ({ id, sujet, lecture: lireSuivi(etapes) });
// Valeur à renseigner : le moteur a choisi T19, une valeur manque. Réponse fermée : route prévue, refusée aujourd'hui. Sans modèle : sujet sans réponse type.
const valeur = (le = '2026-11-20T09:00:00Z') => etape({ le: new Date(le), decision: laisse('moteur_valeur', { moteur: 'valeur', code: 'T19' }) });
const sansModele = () => etape({ decision: laisse('intention_partenariat_sans_flux') });
const fermee = () => etape({ decision: dec({ route: 'modele_brow_x', aujourdhui: 'exception', code: 'T21', motif: 'modele' }) });
const motsDe = (html: string) => trouverMotsInterdits(html.replace(/<[^>]*>/g, ' ')).map((m) => m.mot);
const sansDataAttributs = (html: string) => html.replace(/ data-[a-z-]+="[^"]*"/g, '');

describe('« Ce qui manque » : règles', () => {
  it('classe par demandes distinctes (une demande à deux étapes du même manque compte une fois), puis par genre', () => {
    const m = manquesDe([
      ligne(1, 'suivi_colis', [valeur(), { ...valeur('2026-11-21T09:00:00Z'), rang: 2 }]),
      ligne(2, 'suivi_colis', [valeur('2026-11-22T09:00:00Z')]),
      ligne(3, 'partenariat', [sansModele()]),
      ligne(4, 'partenariat', [sansModele()]),
      ligne(5, 'boutique', [fermee()]),
    ]);
    assert.deepEqual(m.aFournir.map((x) => [x.genre, x.demandes]), [['valeur', 2], ['reponse_a_ecrire', 2], ['reponse_fermee', 1]]);
    assert.equal(m.aFournir[0]!.code, 'T19');
    assert.equal(m.aFournir[0]!.exemple, 2, 'l’exemple est la demande la plus récente du groupe');
    assert.equal(m.aFournir[1]!.sujet, 'partenariat');
  });

  it('une étape mise de côté par sécurité ne demande jamais rien à fournir ; une étape comme votre équipe non plus', () => {
    const m = manquesDe([
      ligne(1, null, [etape({ decision: laisse('consigne_ia') })]),
      ligne(2, null, [etape({ gravite: 'meme_issue' })]),
    ]);
    assert.ok(rienNeManque(m));
  });

  it('à faire à la main : les demandes qui attendent une personne (réel), les plus récentes d’abord, trois au plus ; le manque de leur étape est aussi à fournir', () => {
    const reel = (id: number, le: string) => ligne(id, 'suivi_colis', [etape({ mode: 'reel', le: new Date(le), decision: laisse('moteur_valeur', { source: 'decision', moteur: 'valeur', code: 'T19' }) })]);
    const m = manquesDe([reel(1, '2026-11-18T09:00:00Z'), reel(2, '2026-11-22T09:00:00Z'), reel(3, '2026-11-20T09:00:00Z'), reel(4, '2026-11-21T09:00:00Z')]);
    assert.equal(m.aLaMain.total, 4);
    assert.deepEqual(m.aLaMain.premieres.map((d) => d.id), [2, 4, 3]);
    assert.deepEqual(m.aFournir.map((x) => [x.genre, x.demandes]), [['valeur', 4]]);
  });

  it('une étape en panne devient « Lecture ou accès en panne », à signaler à Simon', () => {
    const m = manquesDe([ligne(1, null, [etape({ decision: laisse('classification_absente') })])]);
    assert.deepEqual(m.aFournir.map((x) => x.genre), ['panne']);
  });
});

describe('« Ce qui manque » : rendu', () => {
  const rendre = (m: Manques, admin = false, ouvert = true) => renderToStaticMarkup(createElement(CeQuiManque, { m, admin, ouvert, lienAMain: '/dossiers?vue=simule&etat=attend' }));
  const plein = manquesDe([
    ligne(1, 'suivi_colis', [valeur()]), ligne(2, 'partenariat', [sansModele()]), ligne(3, 'boutique', [fermee()]),
    ligne(4, null, [etape({ decision: laisse('classification_absente') })]),
    ligne(5, 'suivi_colis', [etape({ mode: 'reel', decision: laisse('moteur_valeur', { source: 'decision', moteur: 'valeur', code: 'T19' }) })]),
  ]);

  it('deux blocs dans l’ordre, chaque geste mène à un écran qui le permet ; aucun code, aucun mot interdit (attributs compris)', () => {
    const html = rendre(plein);
    assert.ok(html.indexOf(MANQUES.aLaMainTitre) < html.indexOf(MANQUES.aFournirTitre));
    assert.match(html, /href="\/modeles#titre-manques">Renseigner</);
    assert.match(html, /href="\/dossiers\/2#service">Voir un exemple</);
    assert.match(html, /href="\/dossiers\/5">Ouvrir</);
    // Espaces insécables dans les guillemets : « » ne passe jamais seul à la ligne au téléphone.
    assert.match(html, /« Colis en acheminement : délai de livraison »/);
    assert.ok(html.includes(MANQUES.note));
    // Texte visible et attributs lus par la garde (title, aria-label) : aucun code T ou F, aucun mot interdit.
    assert.deepEqual(motsDe(html), []);
    assert.deepEqual([...sansDataAttributs(html).matchAll(/(?:title|aria-label)="([^"]*)"/g)].flatMap((m) => trouverMotsInterdits(m[1]!)), []);
  });

  it('une réponse pas encore ouverte : « Simon peut l’ouvrir » pour l’équipe, le lien vers Réglages pour l’administration seule', () => {
    assert.doesNotMatch(rendre(plein, false), /href="\/reglages"/);
    assert.match(rendre(plein, false), /Simon peut l’ouvrir/);
    assert.match(rendre(plein, true), /href="\/reglages">Ouvrir dans Réglages</);
  });

  it('vide : une seule phrase, aucune liste', () => {
    const html = rendre(manquesDe([]));
    assert.ok(html.includes(MANQUES.vide));
    assert.doesNotMatch(html, /sv-manques-liste/);
  });

  it('replié par défaut (ouvert seulement quand la page le demande), sans écart sous le résumé', () => {
    assert.doesNotMatch(rendre(plein, false, false), /<details[^>]*open/);
    assert.match(rendre(plein, false, true), /<details class="sv-manques" id="ce-qui-manque" open=""/);
    assert.match(readFileSync(new URL('../app/(app)/dossiers/suivi.css', import.meta.url), 'utf8'), /\.sv-manques:not\(\[open\]\) \{ gap: 0; \}/);
  });
});

describe('restes du lot S1 : synthèse vide', () => {
  const liens = { comme_equipe: '#a', different: '#b', attend: '#c', bloque: '#d' };
  it('aucune demande sur la fenêtre et les filtres : rien n’est rendu (l’état vide de la liste le dit une fois), jamais « sur 0 comparée »', () => {
    assert.equal(renderToStaticMarkup(createElement(SyntheseSuiviVue, { s: synthese([], 30), liens, etat: null })), '');
  });
  it('des demandes mais aucune comparée : la carte « Comme votre équipe » n’a pas de sous-titre', () => {
    const html = renderToStaticMarkup(createElement(SyntheseSuiviVue, { s: synthese([lireSuivi([etape()])], 30), liens, etat: null }));
    assert.doesNotMatch(html, /sur 0 compar/);
    assert.match(html, /data-carte-suivi="comme_equipe"/);
  });
});

describe('correction d’une étape : proposition fermée et garde-fous', () => {
  it('chaque attendu donne une proposition fermée : préférer un code de la liste, ne plus proposer celui du service, ou laisser ; jamais autre chose', () => {
    for (const a of ATTENDUS) {
      const p = propositionDeCorrection({ route: 'modele_brow_x', code: 'T6', motif: 'modele' }, a);
      assert.equal(p.garde, 'aucune', a);
      assert.equal(p.etat, 'rejeu_prevu', a);
      assert.deepEqual(Object.keys(p).sort(), ['code', 'etat', 'garde', 'sens'], a);
      if (a === 'laisser') assert.deepEqual([p.sens, p.code], ['laisser', null]);
      else if (a === 'rien') assert.deepEqual([p.sens, p.code], ['exclure', 'T6']);
      else assert.deepEqual([p.sens, p.code], ['preferer', a]);
    }
    assert.deepEqual(propositionDeCorrection({ route: 'exception', code: null, motif: 'modele' }, 'rien'), { garde: 'aucune', sens: 'laisser', code: null, etat: 'rejeu_prevu' });
  });

  it('une étape mise de côté par sécurité (consigne écrite au service, santé, menace, argent, pièces, automate) ne produit aucune proposition', () => {
    for (const motif of ['consigne_ia', 'texte_masque', 'sante', 'veto_sante', 'menace', 'remboursement_demande', 'retour_ou_remboursement', 'retractation_hors_delai', 'pieces_rattachees', 'reponse_automatique', 'paiement_conteste']) {
      assert.ok(MOTIF_SECURITE.test(motif), motif);
      for (const a of ['T19', 'F1', 'laisser', 'rien'] as const) {
        assert.deepEqual(propositionDeCorrection({ route: 'exception', code: 'T19', motif }, a), { garde: 'securite', sens: null, code: null, etat: 'gardee' }, `${motif} ${a}`);
      }
    }
    // Témoin : un motif ordinaire n'est pas pris pour une mise de côté (la garde ne lit pas à vide).
    assert.ok(!MOTIF_SECURITE.test('colis_immobile_reclamation'));
  });

  it('la vue : ma correction et sa phrase, mon exemple, les corrections des autres ; un texte n’est jamais rendu à une autre personne', () => {
    const lu: CorrectionsLues = {
      consignes: [
        { auteur: 'moi@exemple.test', attendu: 'T19', texte: 'J’aurais donné le délai.', sens: 'preferer', code: 'T19', garde: 'aucune', etat: 'rejeu_prevu', modifieLe: new Date() },
        { auteur: 'autre@exemple.test', attendu: 'laisser', texte: 'Texte d’une autre personne', sens: 'laisser', code: null, garde: 'aucune', etat: 'rejeu_prevu', modifieLe: new Date() },
      ],
      exemples: [{ auteur: 'autre@exemple.test', actif: true }],
    };
    const v = correctionVue(lu, 'moi@exemple.test');
    assert.deepEqual(v, { etat: 'rejeu_prevu', texte: 'J’aurais donné le délai.', proposition: CORRECTION.preferer('Colis en acheminement : délai de livraison'), exemple: false, autres: 1 });
    assert.equal(correctionVue(lu, 'tiers@exemple.test').texte, null);
    assert.equal(phraseProposition('exclure', 'A12'), CORRECTION.exclure(MANQUES.nomApprise));
    assert.equal(nomPourEquipe('F1'), 'Réclamation Futurlog : colis immobile');
    assert.equal(nomPourEquipe('F6'), MANQUES.nomInconnu, 'jamais le nom d’administration d’une réclamation, qui dirait « Ticket »');
    assert.deepEqual(trouverMotsInterdits(nomPourEquipe('F6')), []);
  });

  const carte = (p: Partial<CarteVue>): CarteVue => ({
    genre: 'simulation', id: 1, cle: 'simulation-1', le: new Date('2026-11-13T09:00:00Z'), titre: 'Ce que le service aurait fait', rang: 1, rangPhrase: 'Étape 1', reponseLe: null,
    headline: 'Le service aurait répondu.', gestes: [], relance: null, nonSimule: [], manque: null, automatiser: null, pourquoi: [], arret: null, faits: [], sortie: 'Rien n’est parti.',
    comparaison: null, avis: { mon: null, autres: 0 }, laissee: false, rien: false, sansReponsesPrecedentes: false, gestesSiAutorise: false, suivi: { etat: 'different', source: 'avis' }, ...p,
  } as unknown as CarteVue);
  const rendreCarte = (c: CarteVue) => renderToStaticMarkup(createElement(CartesService, {
    cartes: [c], dossierId: 7, maintenant: new Date('2026-11-14T10:00:00Z'), retour: { carte: null, refus: null, issue: null, attendu: null },
  }));
  const mon = { auteur: 'moi@exemple.test', verdict: 'a_corriger' as const, attendu: 'T19', note: null };

  it('rendu : champ « Ce que vous auriez fait à la place » (1 000 caractères, prérempli), état « Suivie sur les demandes semblables », proposition et limites dites', () => {
    const html = rendreCarte(carte({ avis: { mon, autres: 0 }, correction: { etat: 'rejeu_prevu', texte: 'J’aurais donné le délai.', proposition: CORRECTION.laisser, exemple: false, autres: 0 } }));
    assert.match(html, /<textarea name="texte"[^>]*maxLength="1000"[^>]*>J’aurais donné le délai\.<\/textarea>/);
    // Liste obligatoire pour « À corriger » (le texte saisi n'est pas perdu sur un oubli), jamais pour « C'est juste » (formNoValidate).
    assert.match(html, /<select name="attendu" class="champ" required=""/);
    assert.match(html, /<button [^>]*value="juste" formNoValidate=""/);
    assert.doesNotMatch(html, /name="note"/);
    assert.match(html, /data-correction="rejeu_prevu"/);
    assert.ok(html.includes(CORRECTION.etats.rejeu_prevu) && html.includes(CORRECTION.laisser) && html.includes(CORRECTION.limites));
    assert.deepEqual(motsDe(html.replace(/<p data-texte-cliente[\s\S]*?<\/p>/g, '')), []);
  });

  it('rendu : la carte dit comment le service a décidé (CHEMIN-DECISION-1215), sans mot interdit', () => {
    const html = rendreCarte(carte({ chemin: 'Sujet « Suivi de colis ». Les règles écrites de ce sujet, sans IA.' }));
    assert.match(html, /<p class="marge-nulle" data-chemin="true"><strong>Comment il a décidé : <\/strong>Sujet « Suivi de colis »\. Les règles écrites de ce sujet, sans IA\.<\/p>/);
    assert.deepEqual(motsDe(html.replace(/<p data-texte-cliente[\s\S]*?<\/p>/g, '')), []);
  });

  it('rendu : étape mise de côté par sécurité, la correction est gardée et le dit, aucune proposition', () => {
    const html = rendreCarte(carte({ avis: { mon, autres: 0 }, correction: { etat: 'gardee', texte: null, proposition: null, exemple: false, autres: 0 } }));
    assert.ok(html.includes(CORRECTION.securite));
    assert.doesNotMatch(html, new RegExp(CORRECTION.propose));
  });

  it('rendu : « C’est juste » gardé comme exemple', () => {
    const html = rendreCarte(carte({ avis: { mon: { ...mon, verdict: 'juste', attendu: null }, autres: 0 }, correction: { etat: null, texte: null, proposition: null, exemple: true, autres: 0 } }));
    assert.ok(html.includes(CORRECTION.exempleGarde));
    assert.match(html, /aria-pressed="true"/);
  });

  it('les mots du lot passent la garde des mots d’équipe', () => {
    const textes = [...Object.values(MANQUES.genres), ...Object.values(MANQUES.objets), ...Object.values(MANQUES.actions), MANQUES.titre, MANQUES.vide, MANQUES.note,
      MANQUES.resume(2, 3), MANQUES.resume(0, 0), MANQUES.aideEcrire, MANQUES.pourSimon, MANQUES.simonOuvre, ...(Object.values(CORRECTION) as unknown[]).filter((x): x is string => typeof x === 'string'),
      ...Object.values(CORRECTION.etats), CORRECTION.autres(2), SUIVI.cartes.commeSous(3)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});
