// Recours-6 (2026-11-24) : faits relus pour une exception née avant leur lecture, raison d'une liste vide, `aucun_numero` lu sur les n° de commande,
// variables vides écartées avant l'appel, seuil de confiance du recours. Chemin réel : router() avec le constat, puis deciderRecours() et l'appel commun
// des classifieurs (executerStructure) sur un client doublé qui ENREGISTRE la liste reçue. Données synthétiques, aucun réseau.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entreeReprise, NUMERO } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { ancrerParEmail, budgetRecoursNeuf, choisirRecours, confianceAdmise, deciderRecours, listeRecours, raisonDuVide, relireLectures, VERSION_RECOURS } from './recours.ts';
import type { FicheRecours } from './recours.ts';
import { CATALOGUE } from './route/catalogue.ts';
import type { FicheModele } from './route/catalogue.ts';
import { faitsPourRecours, router } from './route.ts';
import type { Entree, Sortie } from './route.ts';

const BOUTIQUE = 'Bonjour, avez-vous un magasin en Suisse où je peux venir acheter vos produits directement, sans passer par internet ?';
const CITE = 'avez-vous un magasin en Suisse';
const SUIVI = `Bonjour, où en est ma commande ${NUMERO} ? Je ne la vois pas arriver.`;
const CITE_SUIVI = `où en est ma commande ${NUMERO}`;
const MANQUE = { manque: 'objet_de_la_demande' } as never;

function cas(texte: string, o: OptionsReprise = {}): { entree: Entree; sortie: Sortie } {
  const entree = entreeReprise(texte, { moteur: undefined, ...o });
  entree.constatRecours = true;
  return { entree, sortie: router(entree) };
}
const rep = (p: Record<string, unknown> = {}) => ({ decision: 'modele', codes: ['T21'], action: 'aucune', raison_equipe: 'aucune', citations: [CITE], confiance: 'haute', ...p });
async function decider(texte: string, brut: unknown, o: OptionsReprise = {}, appris?: FicheModele[]) {
  const { entree, sortie } = cas(texte, o);
  const appels: any[] = [];
  const c = { messages: { async create(params: any) { appels.push(params); return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } }; } } };
  const comptes: Record<string, number> = {};
  const s = await deciderRecours({
    sortie, entree, message: { objet: entree.objet, texte }, valides: new Set(), ombre: true, budget: budgetRecoursNeuf(),
    choisir: choisirRecours(c as never, { maxAttempts: 1, sleep: async () => {} }), compter: (k, n = 1) => { comptes[k] = (comptes[k] ?? 0) + n; },
    ...(appris ? { appris } : {}),
  });
  return { avant: sortie, s, appels, comptes, entree };
}
// Codes de la liste montrée à l'IA (contenu de l'appel), dans l'ordre.
const listeVue = (appel: any): string[] => {
  const t = JSON.stringify(appel.messages);
  const bloc = t.slice(t.indexOf('<modeles_admissibles>'), t.indexOf('</modeles_admissibles>'));
  return [...bloc.matchAll(/- ((?:T|A)\d+) \(/g)].map((m) => m[1]!);
};
const dossierVu = (appel: any): string => { const t = JSON.stringify(appel.messages); return t.slice(t.indexOf('<dossier>'), t.indexOf('</dossier>')); };

describe('recours-6 : faits relus pour une exception née avant leur lecture', () => {
  it('version recours-9 (réclamation proposée, 2026-12-19)', () => assert.equal(VERSION_RECOURS, 'recours-9'));

  it('divergence_ab (facture contre autre_sav) : sans faits avant ; relue, liste des deux intentions, T21 choisi en ombre', async () => {
    const o: OptionsReprise = { a: { intention: 'facture' }, b: { intention: 'autre_sav' } };
    const { sortie } = cas(BOUTIQUE, o);
    assert.deepEqual([sortie.motif, sortie.diagnostic.etape, faitsPourRecours(sortie)], ['divergence_ab', 'classification', null]);
    const r = await decider(BOUTIQUE, rep(), o);
    assert.equal(r.appels.length, 1, JSON.stringify(r.comptes));
    assert.ok(listeVue(r.appels[0]).includes('T21'), listeVue(r.appels[0]).join(','));
    assert.match(dossierVu(r.appels[0]), /exception_du_routeur: divergence_ab/);
    assert.match(dossierVu(r.appels[0]), /faits_relus: lecture_seule_de_A_et_de_B/);
    assert.deepEqual([r.s.diagnostic.etape, r.s.codeMessage, r.s.routeAujourdhui, r.comptes.recours_faits_relus, r.comptes.recours_sans_faits], ['recours_modele', 'T21', 'exception', 1, undefined]);
  });

  it('deux manques menant à T9 refusée (veto_t9_vocabulaire) : relue sans précision demandée, T21 admissible', async () => {
    const o: OptionsReprise = { a: { precisionRequise: MANQUE }, b: { precisionRequise: MANQUE } };
    assert.equal(cas(BOUTIQUE, o).sortie.motif, 'veto_t9_vocabulaire');
    const r = await decider(BOUTIQUE, rep(), o);
    assert.equal(r.s.diagnostic.etape, 'recours_modele', JSON.stringify(r.comptes));
    assert.equal(r.comptes.recours_faits_relus, 1);
  });

  it('langue (Simon, 2026-12-15 : la langue ne bloque plus jamais l\'IA) : écriture non latine relue, faits lus, modèle choisi en ombre', async () => {
    const texte = 'Здравствуйте, есть ли у вас магазин в Швейцарии? Avez-vous un magasin en Suisse ?';
    const o: OptionsReprise = { a: { langue: 'ru' as never, passages: ['Avez-vous un magasin en Suisse'] }, b: { langue: 'ru' as never, passages: ['Avez-vous un magasin en Suisse'] } };
    assert.equal(cas(texte, o).sortie.motif, 'ecriture_non_latine');
    const r = await decider(texte, rep({ citations: ['Avez-vous un magasin en Suisse'] }), o);
    assert.equal(r.comptes.recours_faits_relus, 1, JSON.stringify(r.comptes));
    assert.equal(r.s.diagnostic.etape, 'recours_modele', JSON.stringify(r.comptes));
  });
  it('n° du schéma en désaccord (divergence_numero_ab) : la lecture dont le n° est celui de l\'extracteur donne les faits de la commande lue', () => {
    const o: OptionsReprise = { intention: 'suivi_colis', commande: { remboursement: true }, a: { numero: '#15999' }, b: { numero: NUMERO } }; // remboursement : la commande lue reste une exception à faits (sans lien de suivi, T184 la répondrait, SUIVI-SANS-LIEN-1202)
    const { entree, sortie } = cas(SUIVI, o);
    assert.equal(sortie.motif, 'divergence_numero_ab');
    const r = relireLectures(entree, sortie.motif);
    assert.equal(r.faits.length >= 1, true, JSON.stringify(r));
    assert.deepEqual([r.faits[0]!.numeroRetenu, r.faits[0]!.numeroFaible], [NUMERO, false]);
  });

  it('n° cité introuvable dans la relecture (ombre : moteur ouvert, levée numero_introuvable) : T23 seule famille possible, aucune fiche à donnée de commande', async () => {
    // Livré non reçu contre suivi, n° cité absent de Shopify : chaque lecture seule s'arrête à numero_introuvable (levée posée par le routeur).
    const o: OptionsReprise = { moteur: true, a: { intention: 'livre_non_recu', numero: '#15999' }, b: { intention: 'suivi_colis', numero: '#15999' },
      entree: (e) => { e.contexte.leveesMoteur = ['numero_introuvable']; } };
    const texte = 'Bonjour, ma commande #15999 est indiquée livrée mais je ne la trouve pas, où est-elle ?';
    const r = await decider(texte, rep({ decision: 'equipe', codes: [], raison_equipe: 'doute', citations: ['ma commande #15999 est indiquée livrée'] }), o);
    assert.equal(r.avant.motif, 'divergence_livre_non_recu', JSON.stringify(r.comptes));
    assert.equal(r.appels.length, 1, JSON.stringify(r.comptes));
    const vus = listeVue(r.appels[0]);
    assert.ok(vus.includes('T23'), vus.join(','));
    for (const code of vus) assert.equal(CATALOGUE.find((f) => f.code === code)!.porteNumeroLienOuPrenom, false, `${code} révèlerait une commande introuvable`);
  });
  // Recours-7 : la preuve invalide d'UN classifieur ne ferme plus ; la lecture à preuve valide est relue seule (même intention comprise), celle qui ne l'est
  // pas reste sans faits (comptée) et son intention n'entre pas dans la liste. Les deux invalides : aucun fait, aucun appel.
  it('preuve invalide de A seul : B relue seule, T21 choisi en ombre ; A comptée `recours_relue_sans_faits_preuve_invalide`', async () => {
    const r = await decider(BOUTIQUE, rep(), { a: { passages: ['phrase absente du message'] } });
    assert.deepEqual([r.avant.motif, r.appels.length, r.comptes.recours_faits_relus, r.comptes.recours_relue_sans_faits_preuve_invalide], ['preuve_invalide', 1, 1, 1], JSON.stringify(r.comptes));
    assert.deepEqual([r.s.diagnostic.etape, r.s.codeMessage, r.s.routeAujourdhui], ['recours_modele', 'T21', 'exception']);
  });
  it('preuve invalide de A (autre_sav) contre B valide (sans_demande) : l\'intention de A n\'ouvre aucune fiche (T21 jamais montrée), ni la clôture', async () => {
    const r = await decider(BOUTIQUE, rep(), { a: { intention: 'autre_sav', passages: ['phrase absente du message'] }, b: { intention: 'sans_demande' } });
    assert.equal(r.avant.motif, 'preuve_invalide', JSON.stringify(r.comptes));
    assert.deepEqual([r.appels.length, r.comptes.recours_faits_relus, r.comptes.recours_aucun_admissible], [0, 1, 1], JSON.stringify(r.comptes));
  });
  it('preuve invalide des deux lectures : aucun fait, aucun appel, compté `recours_sans_faits_relue_preuve_invalide` une fois par lecture', async () => {
    const r = await decider(BOUTIQUE, rep(), { a: { passages: ['phrase absente du message'] }, b: { passages: ['autre phrase absente du texte'] } });
    assert.deepEqual([r.avant.motif, r.appels.length, r.comptes.recours_sans_faits, r.comptes.recours_sans_faits_relue_preuve_invalide], ['preuve_invalide', 0, 1, 2], JSON.stringify(r.comptes));
  });

  // Sans mot de non-réception du lexique (« trouve pas » n'en est pas un) : la divergence reste à l'équipe (le départage du 2026-12-01 exige la confirmation lexicale).
  const NON_RECU = 'Bonjour, le colis est indiqué livré mais je ne le trouve pas, pouvez-vous vérifier ?';
  it('une lecture seule qui rend un modèle (livre_non_recu sans n° : T6) : comptée `recours_relue_sans_faits_modele_T6`, les faits de l\'autre lecture ouvrent la liste', async () => {
    const o: OptionsReprise = { a: { intention: 'livre_non_recu' }, b: { intention: 'autre_sav' } };
    const { entree, sortie } = cas(NON_RECU, o);
    assert.equal(sortie.motif, 'divergence_livre_non_recu');
    const rl = relireLectures(entree, sortie.motif);
    assert.deepEqual([rl.sansFaits, rl.faits.map((f) => f.intention)], [['modele_T6'], ['autre_sav']]);
    const r = await decider(NON_RECU, rep({ decision: 'equipe', codes: [], raison_equipe: 'doute', citations: ['le colis est indiqué livré'] }), o);
    assert.deepEqual([r.comptes.recours_faits_relus, r.comptes.recours_relue_sans_faits_modele_T6], [1, 1], JSON.stringify(r.comptes));
  });
  it('aucune lecture ne donne de faits : `recours_sans_faits` et une clé par issue de lecture, aucun appel', async () => {
    // B cite un n° absent du texte : seule, elle s'arrête à l'écart du n° (avant les faits) ; A seule rend T6.
    const o: OptionsReprise = { a: { intention: 'livre_non_recu' }, b: { intention: 'autre_sav', numero: '#15999' } };
    const r = await decider(NON_RECU, rep(), o);
    // autre_sav et non suivi_colis : depuis le 2026-12-01 les faits de la commande départagent la paire suivi / livre_non_recu, pas celle-ci (sans mot du lexique).
    assert.equal(r.avant.motif, 'divergence_livre_non_recu');
    assert.equal(r.appels.length, 0);
    assert.deepEqual([r.comptes.recours_sans_faits, r.comptes.recours_sans_faits_relue_modele_T6, r.comptes.recours_sans_faits_relue_ecart_numero_schema_code], [1, 1, 1], JSON.stringify(r.comptes));
  });
});

describe('recours-6 : pièce lue neutre sur une exception relue (contrat du lot des pièces)', () => {
  // Même divergence ; l'exception d'origine porte `pieceNeutre` (posé par la lecture des pièces en ombre) et une lecture sans aucune pièce lue : chaque
  // code est refusé par vetoPieceNonDemandee (non_lue_sans_piece). Sans la recopie dans les faits relus, admissibles ne filtrerait plus par la pièce.
  // L'exclusion dure `pieces_rattachees` (core/exclusions-dures.ts, lot des pièces) tombe pour une pièce neutre dans l'autre lot : la preuve porte ici sur la
  // liste bâtie des faits relus (listeRecours, admissibles), le chemin que deciderRecours suit une fois l'exclusion levée.
  it('faits relus marqués pieceNeutre : liste vide (raison `piece`) ; témoin sans pièce neutre : T21 dans la liste', () => {
    const { entree, sortie } = cas(BOUTIQUE, { a: { intention: 'facture' }, b: { intention: 'autre_sav' } });
    entree.pieces = { lues: [], nonLue: null };
    const neutre = relireLectures(entree, sortie.motif, true).faits;
    assert.ok(neutre.length > 0 && neutre.every((f) => f.pieceNeutre === true));
    assert.deepEqual(neutre.flatMap((f) => listeRecours(entree, f, new Set(), true, 'aucune')).map((x) => x.fiche.code), []);
    assert.equal(raisonDuVide(entree, neutre[0]!, new Set(), true, 'aucune'), 'piece');
    const temoin = relireLectures(entree, sortie.motif, false).faits;
    assert.ok(temoin.flatMap((f) => listeRecours(entree, f, new Set(), true, 'aucune')).some((x) => x.fiche.code === 'T21'));
  });
});

describe('recours-6 : liste vide, raison comptée', () => {
  // Recours-7 : un message sans demande n'a toujours aucune fiche, mais la décision `cloture` lui est offerte (aucune réponse nécessaire, en ombre).
  it('sans_demande non close : clôture offerte (<cloture_admise>oui), choisie : aucune_action `sans_demande_clos`, route du jour exception', async () => {
    const r = await decider('Bonjour madame, voici.', rep({ decision: 'cloture', codes: [], citations: ['voici'] }), { intention: 'sans_demande', entree: (e) => { e.objet = 'Re: Question'; } });
    assert.equal(r.avant.motif, 'sans_demande_non_close');
    assert.equal(r.appels.length, 1, JSON.stringify(r.comptes));
    assert.match(JSON.stringify(r.appels[0].messages), /<cloture_admise>oui<\/cloture_admise>/);
    assert.deepEqual([r.s.route, r.s.routeAujourdhui, r.s.motif, r.s.codeMessage, r.s.diagnostic.etape, r.comptes.recours_cloture], ['aucune_action', 'exception', 'sans_demande_clos', null, 'recours_cloture', 1]);
  });
  it('clôture jamais offerte hors sans_demande, ni avec un signal : `cloture` refusée hors schéma', async () => {
    const r = await decider(BOUTIQUE, rep({ decision: 'cloture', codes: [], citations: ['avez-vous une boutique physique'] }), { entree: (e) => { e.objet = 'Re: Question'; } });
    assert.match(JSON.stringify(r.appels[0].messages), /<cloture_admise>non<\/cloture_admise>/);
    assert.deepEqual([r.s.route, r.comptes.recours_refus_hors_schema, r.comptes.recours_cloture], ['exception', 1, undefined], JSON.stringify(r.comptes));
  });
  it('urgence R9 : `recours_vide_urgence`', async () => {
    const { entree, sortie } = cas(BOUTIQUE, { entree: (e) => { e.objet = 'Re: Question'; } });
    const comptes: Record<string, number> = {};
    await deciderRecours({ sortie: { ...sortie, urgente: true }, entree, message: { objet: entree.objet, texte: BOUTIQUE }, valides: new Set(), ombre: true, budget: budgetRecoursNeuf(),
      choisir: async () => { throw new Error('jamais appelé'); }, compter: (k) => { comptes[k] = (comptes[k] ?? 0) + 1; } });
    assert.deepEqual([comptes.recours_aucun_admissible, comptes.recours_vide_urgence], [1, 1]);
  });
});

describe('recours-6 : ouvertures de la liste', () => {
  it('un nombre non ancré (code postal, référence) ne ferme plus T21 en recours ; une fiche qui demande le n° (T116) garde le fait entier', async () => {
    const texte = `${BOUTIQUE} Je suis au 75011, réf 123456.`;
    const o: OptionsReprise = { entree: (e) => { e.objet = 'Re: Question'; } };
    const { sortie } = cas(texte, o);
    const f = faitsPourRecours(sortie);
    assert.ok(f !== null && f.numerosNonAncres > 0, JSON.stringify(f));
    const r = await decider(texte, rep(), o);
    assert.ok(listeVue(r.appels[0]).includes('T21'), JSON.stringify(r.comptes));
    assert.ok(!listeVue(r.appels[0]).includes('T116'));
    assert.equal(r.s.codeMessage, 'T21');
  });
  it('une fiche dont une variable n\'a pas de valeur sort AVANT l\'appel (jamais un refus payé) ; témoin : la même fiche sans variable est montrée', async () => {
    const t21 = CATALOGUE.find((x) => x.code === 'T21')!;
    const avecLien: FicheModele = { ...t21, code: 'A901' as never, variables: { lien_suivi: 'lien_suivi_conforme' } };
    const sansVar: FicheModele = { ...t21, code: 'A902' as never, variables: {} };
    const o: OptionsReprise = { entree: (e) => { e.objet = 'Re: Question'; } };
    const r = await decider(BOUTIQUE, rep(), o, [avecLien, sansVar]);
    const vus = listeVue(r.appels[0]);
    assert.ok(vus.includes('A902') && !vus.includes('A901'), vus.join(','));
  });
});

describe('recours-6 : seuil de confiance', () => {
  const fiche = (code: string): FicheRecours => ({ fiche: CATALOGUE.find((x) => x.code === code)!, intention: 'autre_sav', faits: {} as never });
  it('règle : moyenne pour un modèle ou une fusion d\'information ; haute pour action, équipe, argent, modèle appris ; basse jamais', () => {
    assert.equal(confianceAdmise('modele', [fiche('T21')], 'moyenne'), true);
    assert.equal(confianceAdmise('fusion', [fiche('T21'), fiche('T22')], 'moyenne'), true);
    // Recours-7 : accusés d'argent et question du n° (n'affirment rien) admis en moyenne ; T110, T113, T114 (énoncent des conditions) : haute seule.
    assert.equal(confianceAdmise('modele', [fiche('T111')], 'moyenne'), true);
    assert.equal(confianceAdmise('fusion', [fiche('T21'), fiche('T116')], 'moyenne'), true);
    for (const code of ['T110', 'T113', 'T114']) assert.equal(confianceAdmise('modele', [fiche(code)], 'moyenne'), false, code);
    assert.equal(confianceAdmise('fusion', [fiche('T21'), fiche('T110')], 'moyenne'), false);
    assert.equal(confianceAdmise('cloture', [], 'moyenne'), false);
    assert.equal(confianceAdmise('action', [], 'moyenne'), true); // recours-9 : action seule « à confirmer »
    assert.equal(confianceAdmise('action', [], 'basse'), false);
    assert.equal(confianceAdmise('action', [fiche('T21')], 'moyenne'), false);
    assert.equal(confianceAdmise('equipe', [], 'moyenne'), false);
    assert.equal(confianceAdmise('modele', [{ ...fiche('T21'), fiche: { ...fiche('T21').fiche, code: 'A7' as never } }], 'moyenne'), false);
    assert.equal(confianceAdmise('modele', [fiche('T21')], 'basse'), false);
    assert.equal(confianceAdmise('equipe', [], 'haute'), true);
  });
  it('bout de chaîne : T21 en confiance moyenne est retenu en ombre, compté `recours_confiance_moyenne_modele`', async () => {
    const r = await decider(BOUTIQUE, rep({ confiance: 'moyenne' }), { entree: (e) => { e.objet = 'Re: Question'; } });
    assert.deepEqual([r.s.diagnostic.etape, r.s.codeMessage, r.s.routeAujourdhui, r.comptes.recours_confiance_moyenne_modele], ['recours_modele', 'T21', 'exception', 1]);
  });
});

describe('recours-6 : constat d\'une exception rendue après une levée sans modèle', () => {
  const T = `Bonjour, où en est ma commande ${NUMERO} ? Le flacon de la précédente était cassé.`;
  const avecLevee = (constat: boolean) => {
    const e = entreeReprise(T, { intention: 'suivi_colis', a: { numero: NUMERO }, b: { numero: NUMERO }, commande: { etatRelu: false } });
    e.contexte.leveesMoteur = ['veto_famille'];
    if (constat) e.constatRecours = true;
    return router(e);
  };
  it('levée veto_famille puis exception sans modèle de la table : l\'exception d\'origine porte le constat, sans levée ; sans constat demandé, rien', () => {
    const s = avecLevee(true);
    const f = s.diagnostic.constatRecours;
    assert.deepEqual([s.motif, f?.exceptionOrigine, f?.levee, f?.numeroRetenu, s.diagnostic.reprise], ['veto_defaut', 'veto_defaut', undefined, NUMERO, undefined]);
    const sans = avecLevee(false);
    assert.deepEqual([sans.motif, sans.diagnostic.constatRecours], ['veto_defaut', undefined]);
  });
});

describe('recours-7 : ancrage d\'un n° faible par l\'e-mail de l\'expéditrice (ancrerParEmail)', () => {
  const commande = { etatRelu: true, annulee: false, emailIdentique: true };
  const e = (o: Record<string, unknown> = {}) => ({ commandes: { '#15400': commande }, expediteur: { authentifie: true, replyToDifferent: false }, historiqueLu: true,
    autresCommandes: [{ numero: '#15400', etat: 1 }, { numero: '#15100', etat: 6 }], ...o }) as unknown as Entree;
  const f = { numeroFaible: true, identiteConfirmee: null, numeroRetenu: '#15400' } as never;
  it('seule commande active, même adresse authentifiée : ancrée, identité confirmée', () => {
    const a = ancrerParEmail(e(), f, 'ecart_numero_schema_code', 'R5');
    assert.equal(a.refus, null);
    assert.deepEqual([a.faits?.numeroFaible, a.faits?.identiteConfirmee], [false, true]);
  });
  it('refusée par un motif R5 qui met le n° en doute, par R6, sans historique lu, ou avec une autre commande active', () => {
    for (const m of ['numero_faible_hors_fenetre', 'reference_temporelle_incompatible', 'pas_la_plus_recente']) assert.equal(ancrerParEmail(e(), f, m, 'R5').refus, 'refus_r5_r6', m);
    assert.equal(ancrerParEmail(e(), f, 'commande_concurrente_plausible', 'R6').refus, 'refus_r5_r6');
    assert.equal(ancrerParEmail(e({ historiqueLu: false }), f).refus, 'historique_non_lu');
    assert.equal(ancrerParEmail(e({ autresCommandes: [{ numero: '#15401', etat: 1 }] }), f).refus, 'autre_commande_active');
    assert.equal(ancrerParEmail(e({ expediteur: { authentifie: true, replyToDifferent: true } }), f).refus, 'adresse');
    assert.equal(ancrerParEmail(e({ commandes: { '#15400': { ...commande, annulee: true } } }), f).refus, 'commande_non_lue');
  });
});
