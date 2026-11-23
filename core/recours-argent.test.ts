// Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : de bout en bout, par famille, EN OMBRE. Chemin réel :
// router() avec le constat du recours, deciderRecours() et l'appel commun des classifieurs (executerStructure) sur un client doublé (aucun réseau), puis
// le texte de la réponse rendu par core/modeles.ts depuis templates/, et la préparation de l'argent (core/preparation.ts) sur la sortie du routeur.
// Chaque famille : la liste que le CODE montre à l'IA (faits de la commande), le modèle choisi, la route du jour (toujours l'exception), le texte rendu.
// Données synthétiques (banc de reprise) ; aucune donnée personnelle.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entreeReprise, NUMERO } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { fluxDeDecision } from './flux.ts';
import { fichierDuModele, lireMd, rendreMessageDe, rendreNouveauDe } from './modeles.ts';
import type { CodeNouveau } from './modeles.ts';
import { variablesDe } from './moteur.ts';
import { ficheDeDecision, gesteDeDecision } from './preparation.ts';
import { budgetRecoursNeuf, choisirRecours, deciderRecours } from './recours.ts';
import { CATALOGUE } from './route/catalogue.ts';
import { MESSAGES_ATTENTE } from './route/types.ts';
import { faitsPourRecours, router } from './route.ts';
import type { Entree, Sortie } from './route.ts';

const COLIS = [{ numeroSuivi: 'XY123', url: 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=XY123' }];
// Message reçu le 2026-11-10 à 9 h (banc) ; « Re: » : la conversation est déjà ouverte (premier_message faux, prudence retirée en recours).
const opts = (intention: OptionsReprise['intention'], commande: OptionsReprise['commande'], o: OptionsReprise = {}): OptionsReprise => ({
  intention, a: commande === null ? {} : { numero: NUMERO }, b: commande === null ? {} : { numero: NUMERO },
  commande: commande === null ? null : { prenom: 'Camille', colisSuivi: COLIS, ...commande }, ...o,
});
const LIVREE = (jours: number) => ({ etat: 90, etatsColis: [90], livreeLe: new Date(Date.parse('2026-11-10T09:00:00+01:00') - jours * 86_400_000).toISOString() });
const EN_PREPARATION = { etat: 25, etatsColis: [], fulfillment: 'UNFULFILLED' as const, statutFinancier: 'PAID', creeeIlYaJO: 1 };
const EN_ROUTE = {}; // banc : état 40, expédiée, mouvement récent

interface Issue { entree: Entree; avant: Sortie; s: Sortie; liste: string[]; actions: string[]; comptes: Record<string, number>; appels: number }
async function jouer(texte: string, o: OptionsReprise, code: string | null, citation = texte.slice(9, 45), action: string | null = null): Promise<Issue> {
  const entree = entreeReprise(texte, { moteur: undefined, ...o, entree: (e) => { e.objet = 'Re: Ma commande'; o.entree?.(e); } });
  entree.constatRecours = true;
  const avant = router(entree);
  let liste: string[] = [];
  let actions: string[] = [];
  let appels = 0;
  const brut = action !== null
    ? { decision: 'action', codes: [], action, raison_equipe: 'aucune', citations: [citation], confiance: 'haute' }
    : code === null
    ? { decision: 'equipe', codes: [], action: 'aucune', raison_equipe: 'doute', citations: [citation], confiance: 'haute' }
    : { decision: 'modele', codes: [code], action: 'aucune', raison_equipe: 'aucune', citations: [citation], confiance: 'haute' };
  const client = { messages: { async create(params: any) {
    appels += 1;
    const contenu = JSON.stringify(params.messages);
    liste = [...contenu.matchAll(/- (T\d+) \(/g)].map((m) => m[1]!);
    actions = (/<actions_admissibles>\\n([^<]*)\\n<\/actions_admissibles>/.exec(contenu)?.[1] ?? '').split('\\n').filter((x) => x !== '' && x !== 'aucune');
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } };
  } } };
  const comptes: Record<string, number> = {};
  const s = await deciderRecours({
    sortie: avant, entree, message: { objet: entree.objet, texte }, valides: new Set(), ombre: true, budget: budgetRecoursNeuf(),
    choisir: choisirRecours(client, { maxAttempts: 1, sleep: async () => {} }), compter: (k, n = 1) => { comptes[k] = (comptes[k] ?? 0) + n; },
  });
  return { entree, avant, s, liste, actions, comptes, appels };
}
// Texte de la réponse choisie, variables tirées par le CODE (variablesDe), rendu depuis templates/ (le chemin de l'ombre et de l'exécuteur).
function texteDe(r: Issue): string {
  const code = r.s.codeMessage!;
  const fiche = CATALOGUE.find((f) => f.code === code)!;
  const v = variablesDe(fiche, r.entree, faitsPourRecours(r.avant) ?? undefined);
  assert.equal(v.absente, null);
  if (/^T1[0-2]$/.test(code)) return rendreMessageDe(code as never, lireMd(fichierDuModele(code)), { prenom: v.valeurs.prenom ?? null, numero_commande: v.valeurs.numero_commande ?? null, lien_suivi: v.valeurs.lien_suivi ?? null } as never).corps;
  return rendreNouveauDe(code as CodeNouveau, lireMd(fichierDuModele(code)), { prenom: v.valeurs.prenom ?? null, ...(v.valeurs.numero_commande ? { numero_commande: v.valeurs.numero_commande } : {}) }).corps;
}
const ombre = (r: Issue, code: string): void => {
  assert.equal(r.comptes.recours_exclusion_dure, undefined, JSON.stringify(r.comptes));
  assert.deepEqual([r.s.diagnostic.etape, r.s.codeMessage, r.s.route, r.s.routeAujourdhui, r.s.envoiAuPlusTot, r.s.actions], ['recours_modele', code, 'modele_brow_x', 'exception', null, []]);
};

describe('famille 1 : suivi du colis et remboursement au conditionnel : T10, T11, T12 en ombre', () => {
  const COND = 'Bonjour, où en est ma commande #15432 ? Sinon je demanderai un remboursement.';
  const cas: [string, object, string][] = [['T10', EN_PREPARATION, 'etat_sans_ligne'], ['T11', EN_ROUTE, 'mouvement_recent_cas_b'], ['T12', { etat: 70, etatsColis: [70] }, 'etat_sans_ligne']];
  for (const [code, commande, motif] of cas) {
    it(`${code} : seule fiche montrée, choisie, texte rendu ; aucune fiche de remboursement préparée`, async () => {
      const r = await jouer(COND, opts('suivi_colis', commande), code);
      assert.equal(r.avant.motif, motif);
      assert.deepEqual(r.liste, [code]);
      ombre(r, code);
      assert.equal(fluxDeDecision(r.s), 'flux_1');
      assert.match(texteDe(r), /#15432/);
      assert.doesNotMatch(texteDe(r), /rembours/i, 'la réponse de suivi ne parle jamais d\'argent');
      assert.equal(ficheDeDecision(r.entree, r.avant), null, 'argent au conditionnel : aucune fiche');
    });
  }
  it('même suivi, demande DIRECTE : pas de table ; accusé T111 seul, et la fiche de remboursement « sans règle » est préparée pour un clic', async () => {
    const r = await jouer('Bonjour, où en est ma commande #15432 ? Je veux être remboursée.', opts('suivi_colis', EN_ROUTE), 'T111');
    assert.deepEqual(r.liste, ['T111']);
    ombre(r, 'T111');
    assert.ok(MESSAGES_ATTENTE.includes('T111'));
    assert.match(texteDe(r), /transmise à notre équipe/);
    assert.deepEqual(ficheDeDecision(r.entree, r.avant), { commande: NUMERO, regle: 'sans_regle', montants: { dejaRembourse: 0 } });
  });
});

describe('famille 2 : remboursement demandé après réception', () => {
  const TEXTE = 'Bonjour, j\'ai bien reçu ma commande #15432 mais je voudrais être remboursée.';
  it('livrée depuis 10 jours : T110 (modalités de retour) et T111 montrés ; T110 rendu : 14 jours, frais par zone, frais initiaux, marqueur', async () => {
    const r = await jouer(TEXTE, opts('autre_sav', LIVREE(10)), 'T110');
    assert.deepEqual(r.liste, ['T110', 'T111']);
    ombre(r, 'T110');
    assert.equal(fluxDeDecision(r.s), 'remboursement_annulation');
    const t = texteDe(r);
    for (const m of [/14 jours à compter de la réception/, /inutilisé, dans son état et son emballage d’origine/, /5,99 €/, /7,99 €/, /25 €/, /frais d’expédition initiaux ne sont pas remboursés/, /contrôlés et votre remboursement est ensuite traité/, /\[à personnaliser : frais de retour depuis l’outre-mer\]/]) assert.match(t, m);
    assert.deepEqual(ficheDeDecision(r.entree, r.avant)?.regle, 'sans_regle');
  });
  it('livrée depuis 20 jours (ou date inconnue) : jamais T110, l\'accusé T111 seul (jamais « délai dépassé »)', async () => {
    assert.deepEqual((await jouer(TEXTE, opts('autre_sav', LIVREE(20)), 'T111')).liste, ['T111']);
    assert.deepEqual((await jouer(TEXTE, opts('autre_sav', { etat: 90, etatsColis: [90] }), 'T111')).liste, ['T111']);
  });
  it('un défaut écrit (produit abîmé) : T110 retiré, le flux des photos garde sa place', async () => {
    const r = await jouer('Bonjour, ma commande #15432 est arrivée cassée, je voudrais être remboursée.', opts('autre_sav', LIVREE(3)), 'T111');
    assert.ok(!r.liste.includes('T110'), r.liste.join(','));
  });
  it('autre voie d\'identité (adresse différente) : aucune fiche d\'argent, à l\'équipe sans appel', async () => {
    const r = await jouer(TEXTE, opts('autre_sav', { ...LIVREE(10), emailIdentique: false }), 'T110');
    assert.equal(r.appels, 0);
    assert.equal(r.comptes.recours_aucun_admissible, 1, JSON.stringify(r.comptes));
  });
});

describe('famille 3 : annulation avant expédition', () => {
  it('urgence R9 (la commande peut partir) : aucun modèle, l\'annulation « à confirmer » choisie et préparée pour un clic ; route du jour : l\'exception', async () => {
    const r = await jouer('Bonjour, je souhaite annuler ma commande #15432 svp', opts('annulation', EN_PREPARATION), null, undefined, 'annulation');
    assert.equal(r.avant.motif, 'intention_annulation_sans_flux');
    assert.equal(r.avant.urgente, true);
    assert.deepEqual(r.liste, [], 'urgence : jamais un modèle');
    assert.ok(r.actions.includes('annulation'), r.actions.join(','));
    assert.deepEqual([r.s.diagnostic.etape, r.s.route, r.s.routeAujourdhui, r.s.actions], ['recours_action', 'exception', 'exception', []]);
    assert.deepEqual(r.s.diagnostic.recours, { decision: 'action', codes: [], action: 'annulation', raison: null });
    assert.deepEqual(gesteDeDecision(r.entree, r.avant, 'annulation', 'annulation'), { commande: NUMERO, type: 'annulation', voie: 'ticket_f6' });
  });
  it('annulation avant expédition AVEC remboursement écrit : même action proposable, mais aucun geste préparé (core/gestes.ts remboursement_mele : une annulation ne rembourse jamais)', async () => {
    const r = await jouer('Bonjour, je souhaite annuler ma commande #15432 et être remboursée.', opts('annulation', EN_PREPARATION), null, undefined, 'annulation');
    assert.deepEqual([r.s.diagnostic.etape, r.s.route], ['recours_action', 'exception']);
    assert.equal(gesteDeDecision(r.entree, r.avant, 'annulation', 'annulation'), null);
    assert.deepEqual(ficheDeDecision(r.entree, r.avant)?.regle, 'sans_regle', 'la demande d\'argent reste une fiche à valider par une personne');
  });
  it('rétractation sur une commande pas encore partie (sans urgence écrite) : T112 (demande reçue) choisi, réponse d\'attente qui ne promet aucun remboursement', async () => {
    const r = await jouer('Bonjour, je souhaite me rétracter pour ma commande #15432.', opts('retractation', EN_PREPARATION), 'T112');
    assert.deepEqual(r.liste, ['T111', 'T112']);
    ombre(r, 'T112');
    assert.ok(MESSAGES_ATTENTE.includes('T112'));
    const t = texteDe(r);
    assert.match(t, /n’est pas encore partie/);
    assert.doesNotMatch(t, /rembours/i, 'une annulation ne promet jamais un remboursement');
  });
});

describe('famille 4 : annulation après expédition', () => {
  it('sans argent, au vocabulaire fermé : la table répond déjà T13 (trop tard), hors recours', async () => {
    const r = await jouer('Bonjour, je souhaite annuler ma commande #15432.', opts('annulation', EN_ROUTE), 'T113');
    assert.deepEqual([r.avant.route, r.avant.codeMessage, r.appels], ['modele_brow_x', 'T13', 0]);
  });
  it('avec un remboursement demandé : T113 (plus annulable, retour après réception), jamais T112 ; aucun geste d\'annulation', async () => {
    const r = await jouer('Bonjour, je souhaite annuler ma commande #15432 et être remboursée.', opts('annulation', EN_ROUTE), 'T113');
    assert.equal(r.avant.motif, 'intention_annulation_sans_flux');
    assert.deepEqual(r.liste, ['T111', 'T113']);
    assert.deepEqual(r.actions, []);
    ombre(r, 'T113');
    const t = texteDe(r);
    assert.match(t, /déjà été expédiée : nous ne pouvons malheureusement plus l’annuler/);
    assert.match(t, /Dès sa réception, vous disposez d’un délai de rétractation de 14 jours/);
    assert.equal(gesteDeDecision(r.entree, r.avant, 'annulation', 'annulation'), null, 'aucun geste d\'annulation sur une commande partie');
  });
});

describe('famille 5 : rétractation', () => {
  it('livrée depuis 5 jours, sans mot d\'argent : T110 ; non livrée : T113', async () => {
    const livree = await jouer('Bonjour, je souhaite me rétracter pour ma commande #15432.', opts('retractation', LIVREE(5)), 'T110');
    assert.deepEqual(livree.liste, ['T110', 'T111']);
    ombre(livree, 'T110');
    const route = await jouer('Bonjour, je souhaite me rétracter pour ma commande #15432.', opts('retractation', EN_ROUTE), 'T113');
    assert.deepEqual(route.liste, ['T111', 'T113']);
    ombre(route, 'T113');
  });
});

describe('famille 6 : suivi d\'un retour ou d\'un remboursement', () => {
  it('retour enregistré, pas remboursé : T115 (remboursement après contrôle) choisi, réponse d\'attente', async () => {
    const r = await jouer('Bonjour, où en est mon retour pour la commande #15432 ?', opts('suivi_retour', { ...LIVREE(12), retourExistant: true }), 'T115');
    assert.deepEqual(r.liste, ['T111', 'T115']);
    ombre(r, 'T115');
    assert.ok(MESSAGES_ATTENTE.includes('T115'));
    assert.match(texteDe(r), /après la réception du colis dans notre entrepôt et le contrôle des produits/);
  });
  it('commande entièrement remboursée : T114, sans date ni montant (délai de banque à personnaliser) ; remboursement partiel : jamais T114', async () => {
    const r = await jouer('Bonjour, toujours pas reçu mon remboursement pour la commande #15432.', opts('suivi_retour', { ...LIVREE(12), retourExistant: true, remboursement: true, statutFinancier: 'REFUNDED' }), 'T114');
    assert.deepEqual(r.liste, ['T111', 'T114']);
    ombre(r, 'T114');
    const t = texteDe(r);
    assert.match(t, /\[à personnaliser : délai habituel d’apparition d’un remboursement sur le compte\]/);
    assert.doesNotMatch(t, /\d+,\d\d ?€|\d{1,2} (?:jours|novembre|décembre)/, 'aucun montant, aucune date');
    const partiel = await jouer('Bonjour, toujours pas reçu mon remboursement pour la commande #15432.', opts('suivi_retour', { ...LIVREE(12), remboursement: true, statutFinancier: 'PARTIALLY_REFUNDED' }), 'T111');
    assert.deepEqual(partiel.liste, ['T111']);
  });
  it('sans n° de commande : T116 demande le n° (une question ouverte), sans rien révéler', async () => {
    const r = await jouer('Bonjour, je voudrais être remboursée de ma commande.', opts('retractation', null), 'T116');
    assert.equal(r.avant.motif, 'remboursement_demande');
    assert.deepEqual(r.liste, ['T116']);
    ombre(r, 'T116');
    assert.match(texteDe(r), /^Bonjour,\n/);
    assert.match(texteDe(r), /pourriez-vous nous indiquer le numéro de votre commande \?/);
  });
});
