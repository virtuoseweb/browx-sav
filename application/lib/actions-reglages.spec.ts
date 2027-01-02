// Cartes des actions du service sur /reglages (H13, lot A ; lib/actions-reglages.ts) : la phrase d'effet réel est celle de la porte de l'exécuteur
// (core/gestes.ts effetReel), jamais recopiée ; « Automatique » est proposé pour chaque action (H13, fin : l'exécuteur sait toutes les faire seul) ;
// la phrase de l'équipe ne porte aucun mot interdit (lib/mots-equipe.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACTIONS_CARTES, carteAction, PHRASES_PERIMETRE, PREUVE_EFFET, PREUVE_TEXTE, REGLES_PERIMETRE_LARGE, eurosEnCentimes, phrasesPlafond, phraseVersionApi } from './actions-reglages.ts';
import type { FaitsReglages } from './actions-reglages.ts';
import { PHRASE_CONSTAT_LU, effetReel } from '../../core/gestes.ts';
import { trouverMotsInterdits as motsInterdits } from './mots-equipe.ts';
import { reglagesAffiches } from '../../store/reglages.ts';
import type { ReglageAffiche } from '../../store/reglages.ts';

// Réglages tels que la page les lit (store/reglages.ts reglagesAffiches) depuis une table `parametres` simulée en mémoire.
async function reglages(valeurs: Record<string, string> = {}): Promise<Record<string, ReglageAffiche>> {
  const lignes = Object.entries(valeurs).map(([cle, valeur]) => ({ cle, valeur }));
  const db = { select: () => ({ from: () => ({ where: async () => lignes }) }) } as never;
  return reglagesAffiches(db);
}
const FAITS: FaitsReglages = { aujourdhui: {}, versionApi: null };
const VERSION: FaitsReglages = { aujourdhui: {}, versionApi: { valeur: '2026-10', le: null } };

describe('production actuelle (aucun réglage d’action posé, envois coupés, passage planifié en ombre)', () => {
  it('annulation et remboursement par défaut « à confirmer », le reste coupé ; aucune action ne part seule, la page le dit', async () => {
    const r = await reglages();
    const cartes = Object.fromEntries(ACTIONS_CARTES.map((a) => [a, carteAction(a, r, FAITS)]));
    assert.equal(cartes.annulation!.position, 'confirme');
    assert.equal(cartes.annulation!.parDefaut, true);
    assert.equal(cartes.remboursement!.position, 'confirme');
    for (const a of ['adresse', 'renvoi', 'reponse_base'] as const) assert.equal(cartes[a]!.position, 'coupe', a);
    assert.equal(cartes.annulation!.effet.code, 'ombre');
    assert.equal(cartes.remboursement!.effet.code, 'ombre');
    assert.equal(cartes.adresse!.effet.code, 'coupe');
    for (const c of Object.values(cartes)) assert.notEqual(c.effet.code, 'auto', c.action);
  });
});

describe('effet réel = porte de l’exécuteur', () => {
  it('annulation : la phrase est celle d’effetReel pour chaque position et chaque réglage', async () => {
    const r = await reglages({ geste_annulation: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '3', preuve_ordercancel_sans_remboursement: 'oui' });
    const c = carteAction('annulation', r, { ...FAITS, aujourdhui: { annulation: 1 } });
    const attendu = effetReel('annulation', {
      position: 'auto', arret: false, envoiActif: true, envoiManuelActif: false, modeCron: 'envoi', disjoncteurOuvert: false, plafondJour: 3, aujourdhui: 1, preuve: true,
    });
    assert.deepEqual(c.effet, attendu);
    assert.equal(c.effet.code, 'auto');
    // ANNULATION-AUTO-1228 : tant qu'aucune annulation n'a réussi avec un clic, chacune attend un clic, et la carte le dit.
    const sans = carteAction('annulation', await reglages({ geste_annulation: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '3' }), FAITS);
    assert.equal(sans.effet.code, 'auto_sans_preuve');
    assert.match(sans.effet.phrase, /première annulation/);
    assert.match(sans.effetEquipe, /clic/);
    assert.deepEqual(motsInterdits(sans.effetEquipe).map((m) => m.mot), []);
    // Disjoncteur des actions ouvert : rien ne part seul.
    const d = carteAction('annulation', await reglages({ geste_annulation: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '3', disjoncteur_gestes: 'ouvert' }), FAITS);
    assert.equal(d.effet.code, 'auto_disjoncteur');
    // Plafond absent : la fiche attend un clic.
    assert.equal(carteAction('annulation', await reglages({ geste_annulation: 'auto', envoi_actif: 'oui', mode_cron: 'envoi' }), FAITS).effet.code, 'auto_sans_plafond');
    // Arrêt demandé : prime sur tout.
    assert.equal(carteAction('annulation', await reglages({ geste_annulation: 'auto', interrupteur_arret: 'oui' }), FAITS).effet.code, 'arret');
  });
  it('remboursement : preuve, plafond par remboursement et par jour, somme du jour en euros', async () => {
    const base = { geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '20000' };
    assert.equal(carteAction('remboursement', await reglages(base), FAITS).effet.code, 'auto_sans_preuve');
    const c = carteAction('remboursement', await reglages({ ...base, preuve_refundcreate: 'oui' }), { ...VERSION, aujourdhui: { remboursement: 2500 } });
    assert.equal(c.effet.code, 'auto');
    assert.match(c.effet.phrase, /50,00 € par remboursement et 200,00 € par jour au plus \(aujourd’hui : 25,00 €\)/);
    assert.equal(carteAction('remboursement', await reglages({ ...base, preuve_refundcreate: 'oui', remboursement_auto_max_centimes: 'aucun' }), VERSION).effet.code, 'auto_sans_plafond');
    // « Sans plafond » (décision du 2026-12-01) : la carte dit auto, nomme l'absence de limite, et l'équipe la lit en mots d'équipe ; « aucun » reste « sans plafond fixé ».
    const sans = { ...base, preuve_refundcreate: 'oui', remboursement_auto_max_centimes: 'sans_plafond', remboursement_auto_max_jour_centimes: 'sans_plafond' };
    const cs = carteAction('remboursement', await reglages(sans), { ...VERSION, aujourdhui: { remboursement: 999_999 } });
    assert.equal(cs.effet.code, 'auto');
    assert.match(cs.effet.phrase, /sans aucune limite de montant/);
    assert.match(cs.effetEquipe, /sans limite par jour/);
    assert.doesNotMatch(cs.effetEquipe + cs.effet.phrase, /NaN/);
    assert.equal(carteAction('remboursement', await reglages({ ...sans, remboursement_auto_max_jour_centimes: 'aucun' }), VERSION).effet.code, 'auto_sans_plafond');
    assert.match(phrasesPlafond('remboursement_auto_max_jour_centimes').sansLimite ?? '', /Aucune limite/);
    assert.equal(phrasesPlafond('gestes_max_par_jour').sansLimite, undefined, 'les autres plafonds n\'ont pas cette valeur');
    // Revue de H13 : version d'API absente ou trop ancienne : jamais le code « auto » (le service ne rembourserait pas, remboursementPermis).
    for (const v of [FAITS, { ...FAITS, versionApi: { valeur: '2025-10', le: null } }]) {
      const x = carteAction('remboursement', await reglages({ ...base, preuve_refundcreate: 'oui' }), v);
      assert.equal(x.effet.code, 'auto_version_api', JSON.stringify(v));
      assert.ok(x.effetSiAuto !== null && !/rembourse seul/.test(x.effetSiAuto), x.effetSiAuto ?? '');
    }
  });
  it('revue H13 : remboursement « à confirmer », envois depuis l’application coupés : « Je valide » reste possible, la personne rembourse (jamais « clic impossible ») ; « à la tournée suivante »', async () => {
    const ferme = carteAction('remboursement', await reglages({ mode_cron: 'brouillon', preuve_refundcreate: 'oui' }), VERSION);
    assert.equal(ferme.effet.code, 'a_vous_dans_shopify');
    assert.doesNotMatch(ferme.effetEquipe, /impossible/);
    const ouvert = carteAction('remboursement', await reglages({ mode_cron: 'brouillon', envoi_manuel_actif: 'oui', preuve_refundcreate: 'oui' }), VERSION);
    assert.equal(ouvert.effet.code, 'apres_clic');
    for (const t of [ouvert.effet.phrase, ouvert.effetEquipe]) {
      assert.match(t, /à la tournée suivante/);
      assert.doesNotMatch(t, /minutes/);
    }
  });
  it('revue H13 : planifié en ombre, « à confirmer » : la carte dit qu’une fiche déjà préparée agit encore au clic (le clic lance un passage « manuels »)', async () => {
    const c = carteAction('annulation', await reglages({ envoi_manuel_actif: 'oui' }), FAITS);
    assert.equal(c.effet.code, 'ombre');
    assert.match(c.effet.phrase, /déjà préparée agit encore au clic/);
    assert.doesNotMatch(c.effet.phrase, /rien ne part/);
    assert.match(c.effetEquipe, /déjà préparé attend votre clic/);
  });
  it('confirmé hors ombre : le clic dépend des envois depuis l’application ; remboursement sans preuve : « vous remboursez dans Shopify »', async () => {
    assert.equal(carteAction('annulation', await reglages({ mode_cron: 'brouillon' }), FAITS).effet.code, 'clic_impossible');
    assert.equal(carteAction('annulation', await reglages({ mode_cron: 'brouillon', envoi_manuel_actif: 'oui' }), FAITS).effet.code, 'apres_clic');
    assert.equal(carteAction('remboursement', await reglages({ mode_cron: 'brouillon', envoi_manuel_actif: 'oui' }), FAITS).effet.code, 'a_vous_dans_shopify');
    assert.equal(carteAction('remboursement', await reglages({ mode_cron: 'brouillon', envoi_manuel_actif: 'oui', preuve_refundcreate: 'oui' }), VERSION).effet.code, 'apres_clic');
  });
  it('un réglage illisible : rien ne part, la carte le dit (jamais une phrase d’ouverture)', async () => {
    const c = carteAction('annulation', await reglages({ envoi_actif: 'peut-etre' }), FAITS);
    assert.equal(c.effet.code, 'illisible');
    assert.equal(carteAction('annulation', await reglages({ geste_annulation: 'toujours' }), FAITS).position, null);
  });
});

describe('automatique : proposé pour chaque action (H13, fin)', () => {
  it('les cinq actions, réponse tirée de la base comprise : automatique offert, avec la phrase de ce qui partira seul ; plus aucune « indisponible »', async () => {
    const r = await reglages();
    for (const a of ACTIONS_CARTES) {
      const c = carteAction(a, r, FAITS);
      assert.deepEqual(c.positionsOffertes, ['coupe', 'confirme', 'auto'], a);
      assert.notEqual(c.effetSiAuto, null, a);
      assert.equal('autoIndisponible' in c, false, a);
    }
  });
  it('revue H13 : adresse en automatique, tout ouvert : la carte dit ce que fait l’exécuteur (F7 seule dès la saisie dans Shopify), jamais « rien ne part seul »', async () => {
    const c = carteAction('adresse', await reglages({ geste_adresse: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '5' }), FAITS);
    assert.equal(c.effet.code, 'auto');
    assert.match(c.effet.phrase, /Vous saisissez la nouvelle adresse dans Shopify ; le service voit la saisie et prévient Futurlog/);
    assert.match(c.effet.phrase, /La cliente est prévenue dès que vous dites, ou que Futurlog écrit, que l’adresse est changée/);
    assert.match(c.effetEquipe, /saisissez la nouvelle adresse dans Shopify/);
  });
  it('H13, fin (K8) : réponse tirée de la base en automatique : plafond mensuel IA exigé ; puis la plus basse des limites du jour, la limite par tournée, le compte du jour', async () => {
    const tout = { geste_reponse_base: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', mode_question_produit: 'envoi', reponse_base_auto_max_jour: '50' };
    for (const plafondIa of [undefined, null, 'aucun', 'atteint'] as const) {
      const c = carteAction('reponse_base', await reglages(tout), { ...FAITS, ...(plafondIa === undefined ? {} : { plafondIa }) });
      assert.equal(c.effet.code, 'auto_sans_plafond_ia', String(plafondIa));
      assert.match(c.effetEquipe, /la réponse d’attente part comme avant/);
    }
    const c = carteAction('reponse_base', await reglages({ ...tout, reponse_base_max_par_jour: '12', reponse_base_max_par_passage: '4' }), { ...FAITS, plafondIa: 'ok', aujourdhui: { reponse_base: 2 } });
    assert.equal(c.effet.code, 'auto');
    assert.match(c.effet.phrase, /12 par jour au plus et 4 par tournée au plus \(aujourd’hui : 2\)/);
    assert.match(c.effetEquipe, /répond seul aux questions sur un produit, 12 par jour au plus \(aujourd’hui : 2\)/);
    assert.match(c.complements.join(' '), /4 par tournée et 12 par jour au plus/);
    const defauts = carteAction('reponse_base', await reglages(tout), { ...FAITS, plafondIa: 'quatre_vingts' });
    // Défauts levés le 2026-11-24 (PLAFONDS-LEVES : base 5000 par jour et 500 par tournée) : la plus basse des limites du jour est l'automatique (50).
    assert.match(defauts.effet.phrase, /50 par jour au plus et 500 par tournée au plus/);
    assert.equal(carteAction('reponse_base', await reglages({ ...tout, reponse_base_max_par_jour: '0' }), { ...FAITS, plafondIa: 'ok' }).effet.code, 'illisible', 'limite hors bornes : illisible, rien ne part seul');
    assert.equal(carteAction('reponse_base', await reglages(tout), { ...FAITS, plafondIa: 'ok', aujourdhui: { reponse_base: 50 } }).effet.code, 'auto_plafond_atteint'); // 50 : limite automatique, la plus basse depuis le 2026-11-24
  });
  it('H13, fin : renvoi « à confirmer » : sans preuve, le service le crée après le clic et le premier appel relu conforme vaut preuve ; aucune fermeture en dur', async () => {
    const sans = carteAction('renvoi', await reglages({ geste_renvoi: 'confirme', mode_cron: 'envoi', envoi_manuel_actif: 'oui' }), FAITS);
    assert.equal(sans.effet.code, 'apres_clic');
    assert.match(sans.effet.phrase, /vaut preuve du premier appel/);
    const avec = carteAction('renvoi', await reglages({ geste_renvoi: 'confirme', mode_cron: 'envoi', envoi_manuel_actif: 'oui', preuve_ordercreate_jeton: 'oui' }), FAITS);
    assert.equal(avec.effet.code, 'apres_clic');
    assert.match(avec.complements.join(' '), /perte confirmée par Futurlog : fermé/);
  });
  it('H13, fin : renvoi automatique : les trois plafonds exigés (un absent : rien ne part seul) ; tout posé : la carte dit ce que fait l’exécuteur', async () => {
    const tout = { geste_renvoi: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', preuve_ordercreate_jeton: 'oui', renvois_max_par_jour: '3', renvois_valeur_max_jour_centimes: '10000', renvois_max_par_demandeur_90_jours: '2' };
    for (const k of ['renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'] as const) {
      const { [k]: _x, ...sans } = tout;
      assert.equal(carteAction('renvoi', await reglages(sans), FAITS).effet.code, 'auto_sans_plafond', k);
    }
    const c = carteAction('renvoi', await reglages(tout), { ...FAITS, aujourdhui: { renvoi: 1 } });
    assert.equal(c.effet.code, 'auto');
    assert.match(c.effet.phrase, /crée seul le renvoi au prochain passage planifié/);
    assert.match(c.effetEquipe, /crée seul le renvoi à la tournée suivante, 3 par jour au plus \(aujourd’hui : 1\)/);
    assert.equal(carteAction('renvoi', await reglages({ ...tout, renvoi_apres_perte: 'oui' }), FAITS).complements.some((x) => /perte confirmée par Futurlog : ouvert/.test(x)), true);
  });
  it('revue H13, fin : renvoi automatique, plafonds incomplets : la carte nomme ceux qui manquent, jamais « aucun plafond » quand un est posé', async () => {
    const tout = { geste_renvoi: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', preuve_ordercreate_jeton: 'oui', renvois_max_par_jour: '3', renvois_valeur_max_jour_centimes: '10000', renvois_max_par_demandeur_90_jours: '2' };
    const { renvois_valeur_max_jour_centimes: _v, renvois_max_par_demandeur_90_jours: _c, ...seulJour } = tout;
    const c = carteAction('renvoi', await reglages(seulJour), FAITS);
    assert.equal(c.effet.code, 'auto_sans_plafond');
    assert.doesNotMatch(c.effet.phrase, /aucun plafond/);
    assert.match(c.effet.phrase, /il manque la valeur des renvois par jour et le nombre de renvois de la même cliente sur 90 jours/);
    assert.doesNotMatch(c.effetEquipe, /aucune limite par jour/);
    assert.match(c.effetEquipe, /il manque la valeur des renvois par jour et le nombre de renvois de la même cliente sur 90 jours/);
    const { renvois_max_par_jour: _j, ...sansJour } = tout;
    assert.match(carteAction('renvoi', await reglages(sansJour), FAITS).effet.phrase, /il manque le nombre de renvois par jour :/);
  });
  it('revue H13, fin : réponse tirée de la base : jamais une phrase de fiche qui attend un clic (elle n’a pas de fiche)', async () => {
    const tout = { geste_reponse_base: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', mode_question_produit: 'envoi', reponse_base_auto_max_jour: '50' };
    const sans = carteAction('reponse_base', await reglages({ ...tout, reponse_base_auto_max_jour: 'aucun' }), { ...FAITS, plafondIa: 'ok' });
    assert.equal(sans.effet.code, 'auto_sans_plafond');
    for (const x of [sans.effet.phrase, sans.effetEquipe]) {
      assert.doesNotMatch(x, /fiche|clic/, x);
      assert.match(x, /la réponse d’attente part comme avant/, x);
    }
    const coupe = carteAction('reponse_base', await reglages({ ...tout, envoi_actif: 'non' }), { ...FAITS, plafondIa: 'ok' });
    assert.equal(coupe.effet.code, 'auto_envoi_coupe');
    for (const x of [coupe.effet.phrase, coupe.effetEquipe]) assert.doesNotMatch(x, /fiche|clic/, x);
    // Carte du plafond propre à l'automatique de la base : ses phrases parlent de la réponse d'attente, jamais d'une fiche.
    const p = phrasesPlafond('reponse_base_auto_max_jour');
    for (const x of Object.values(p)) assert.doesNotMatch(x, /fiche|clic/, x);
    assert.match(p.sans, /la réponse d’attente part comme avant/);
    assert.match(phrasesPlafond('gestes_max_par_jour').sans, /chaque fiche automatique attend un clic/, 'les autres actions gardent leurs phrases');
    // Plafond par fiche ou sur 90 jours : jamais « le compte repart à minuit ».
    assert.match(phrasesPlafond('gestes_max_par_jour').avec, /minuit/);
    for (const k of ['remboursement_auto_max_centimes', 'renvois_max_par_demandeur_90_jours']) assert.doesNotMatch(phrasesPlafond(k).avec, /minuit/, k);
    assert.match(phrasesPlafond('renvois_max_par_demandeur_90_jours').avec, /90 derniers jours/);
  });
});

describe('phrase de l’équipe et version de l’API', () => {
  it('aucune phrase de l’équipe ne porte un mot interdit, pour toutes les combinaisons', async () => {
    const jeux: Record<string, string>[] = [{}, { interrupteur_arret: 'oui' }, { mode_cron: 'brouillon' }, { mode_cron: 'brouillon', envoi_manuel_actif: 'oui' },
      { geste_annulation: 'auto', geste_remboursement: 'auto' }, { geste_annulation: 'auto', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '2', disjoncteur_gestes: 'ouvert' },
      { geste_annulation: 'auto', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '2', preuve_refundcreate: 'oui', remboursement_auto_max_centimes: '100', remboursement_auto_max_jour_centimes: '100' },
      { geste_adresse: 'auto', geste_renvoi: 'confirme', geste_reponse_base: 'confirme' }, { envoi_actif: 'x' },
      { geste_renvoi: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', renvois_max_par_jour: '3', renvois_valeur_max_jour_centimes: '100', renvois_max_par_demandeur_90_jours: '1' },
      { geste_renvoi: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', preuve_ordercreate_jeton: 'oui', renvois_max_par_jour: '3', renvois_valeur_max_jour_centimes: '100', renvois_max_par_demandeur_90_jours: '1' },
      { geste_renvoi: 'confirme', envoi_manuel_actif: 'oui' }, { geste_renvoi: 'confirme', envoi_manuel_actif: 'oui', preuve_ordercreate_jeton: 'oui' },
      { geste_reponse_base: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', mode_question_produit: 'envoi', reponse_base_auto_max_jour: '3' }];
    for (const j of jeux) {
      const r = await reglages(j);
      for (const a of ACTIONS_CARTES) {
        for (const plafondIa of ['ok', 'atteint'] as const) {
          const c = carteAction(a, r, { ...FAITS, plafondIa, aujourdhui: { annulation: 2, remboursement: 100, reponse_base: 3 } });
          assert.deepEqual(motsInterdits(c.effetEquipe).map((m) => m.mot), [], `${a} ${JSON.stringify(j)} : ${c.effetEquipe}`);
          if (a === 'reponse_base') for (const x of c.complements) assert.deepEqual(motsInterdits(x).map((m) => m.mot), [], `${a} : ${x}`);
        }
      }
    }
  });
  it('version de l’API Shopify : la valeur écrite par le dernier passage, jamais une variable de l’application', () => {
    assert.match(phraseVersionApi(null), /aucun remboursement par le service/);
    assert.match(phraseVersionApi({ valeur: null, le: new Date('2026-11-20T10:00:00Z') }), /aucun remboursement par le service/);
    assert.match(phraseVersionApi({ valeur: '2025-10', le: new Date('2026-11-20T10:00:00Z') }), /2025-10.*aucun remboursement par le service/);
    assert.doesNotMatch(phraseVersionApi({ valeur: '2026-04', le: new Date('2026-11-20T10:00:00Z') }), /aucun remboursement/);
    assert.match(phraseVersionApi({ valeur: '2026-04', le: new Date('2026-11-20T10:00:00Z') }), /2026-04/);
  });
});

describe('revue H13 : panneaux', () => {
  it('H13, fin : plus aucun plafond « sans effet » ; plafonds du renvoi et preuve d’orderCreate lus par l’exécuteur', async () => {
    assert.equal('plafondSansEffet' in (await import('./actions-reglages.ts')), false);
    assert.match(PREUVE_EFFET.preuve_ordercreate_jeton!, /crée lui-même la commande de renvoi/);
    assert.doesNotMatch(PREUVE_EFFET.preuve_ordercreate_jeton!, /Sans effet/);
    for (const t of [...Object.values(PREUVE_TEXTE), ...Object.values(PREUVE_EFFET)]) assert.doesNotMatch(t, /fait par le service|fait cet appel lui-même quand l’action est confirmée ou automatique/, t);
    assert.match(PREUVE_TEXTE.preuve_refundcreate!, /boutique de développement/);
  });
});

describe('montant saisi en euros', () => {
  it('euros → centimes ; une saisie illisible rend une chaîne vide, jamais un arrondi', () => {
    assert.deepEqual(['50', '50,5', '50,50', '1 000', '0,07', '12.3'].map(eurosEnCentimes), ['5000', '5050', '5050', '100000', '7', '1230']);
    for (const x of ['', 'abc', '-5', '1,234', '5e3', '1,2,3']) assert.equal(eurosEnCentimes(x), '', x);
  });
});

describe('compte du jour illisible', () => {
  it('jamais un compte à zéro inventé : la carte et la phrase de l’équipe disent que le compte n’a pas pu être lu', async () => {
    const r = await reglages({ geste_annulation: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '3', preuve_ordercancel_sans_remboursement: 'oui' });
    const c = carteAction('annulation', r, { aujourdhui: {}, versionApi: null, compteIllisible: true });
    assert.match(c.effet.phrase, /compte du jour n’a pas pu être lu/);
    assert.match(c.effetEquipe, /compte du jour n’a pas pu être lu/);
    assert.doesNotMatch(c.effetEquipe, /aujourd’hui : 0/);
    assert.deepEqual(motsInterdits(c.effetEquipe).map((m) => m.mot), []);
    assert.doesNotMatch(carteAction('annulation', r, FAITS).effetEquipe, /pas pu être lu/);
  });
});

describe('rangée « Réponses tirées de ce que le service sait » de l’équipe (H13, fin : position automatique ouverte)', () => {
  it('automatique : dite comme telle, jamais « Coupées », et l’équipe peut couper ; coupé : rien à couper ; illisible : par prudence coupé', async () => {
    const { rangeeReponseBase } = await import('./actions-reglages.ts');
    const { REGLAGES_EQUIPE } = await import('./vocabulaire-equipe.ts');
    assert.deepEqual(['auto', 'confirme', 'coupe', null, 'autre'].map((g) => rangeeReponseBase(g)), [
      { etat: 'auto', coupable: true }, { etat: 'confirme', coupable: true }, { etat: 'coupe', coupable: false },
      { etat: 'illisible', coupable: false }, { etat: 'illisible', coupable: false },
    ]);
    assert.match(REGLAGES_EQUIPE.confirmerCouperReponseBase, /envoyée seule/, 'couper en automatique : l’effet nomme aussi les réponses envoyées seules');
    for (const t of [REGLAGES_EQUIPE.reponseBaseAuto, REGLAGES_EQUIPE.reponseBaseAutoPhrase, REGLAGES_EQUIPE.confirmerCouperReponseBase]) assert.deepEqual(motsInterdits(t).map((m) => m.mot), [], t);
    assert.match(REGLAGES_EQUIPE.reponseBaseAutoPhrase, /seul/);
    assert.doesNotMatch(REGLAGES_EQUIPE.reponseBaseAutoPhrase, /—/);
  });
});

describe('H13 : périmètre du remboursement par le service, sur la carte du remboursement', () => {
  const AUTO = { geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '20000', preuve_refundcreate: 'oui' };
  it('défaut (clé absente) : annulations du service ; le panneau nomme l’effet réel de la valeur large, calculé par effetReel', async () => {
    const c = carteAction('remboursement', await reglages(AUTO), VERSION);
    assert.equal(c.perimetre?.valeur, 'annulations_du_service');
    assert.equal(c.perimetre?.parDefaut, true);
    assert.equal(c.perimetre?.autre, 'fiches_a_montant');
    assert.match(c.effet.phrase, /rembourse seul les annulations qu’il a faites/);
    assert.match(c.effetEquipe, /les annulations qu’il a faites/);
    const large = effetReel('remboursement', { position: 'auto', arret: false, envoiActif: true, envoiManuelActif: false, modeCron: 'envoi', disjoncteurOuvert: false,
      plafondJour: 20000, plafondUnite: 5000, preuve: true, versionApiPermise: true, perimetre: 'fiches_a_montant', aujourdhui: 0 });
    assert.ok(c.perimetre!.effets.fiches_a_montant.endsWith(large.phrase), c.perimetre!.effets.fiches_a_montant);
    assert.match(large.phrase, /même hors de ses annulations/);
    // Revue de la page : la phrase du périmètre vit dans sa sous-rangée seulement, sans répéter son titre.
    assert.ok(!c.complements.some((x) => /annulation qu’il a faite/.test(x)), c.complements.join(' | '));
    assert.match(c.perimetre!.phrase, /^Seulement celles nées d’une annulation/);
    assert.equal(carteAction('annulation', await reglages(AUTO), VERSION).perimetre, undefined, 'seulement sur la carte du remboursement');
  });
  it('valeur large : la carte, la phrase de l’équipe et le complément le disent ; le panneau propose de revenir', async () => {
    const c = carteAction('remboursement', await reglages({ ...AUTO, remboursement_perimetre: 'fiches_a_montant' }), VERSION);
    assert.equal(c.perimetre?.valeur, 'fiches_a_montant');
    assert.equal(c.perimetre?.parDefaut, false);
    assert.equal(c.perimetre?.autre, 'annulations_du_service');
    assert.match(c.effet.phrase, /même hors de ses annulations/);
    assert.match(c.effetEquipe, /quand le montant est sûr/);
    assert.match(c.perimetre!.phrase, /une seule conversation avec la cliente/);
    const confirme = carteAction('remboursement', await reglages({ ...AUTO, geste_remboursement: 'confirme', envoi_manuel_actif: 'oui', remboursement_perimetre: 'fiches_a_montant' }), VERSION);
    assert.equal(confirme.effet.code, 'apres_clic');
    assert.match(confirme.effet.phrase, /même hors de ses annulations/);
    assert.match(confirme.effetEquipe, /quand le montant est sûr/);
  });
  it('valeur illisible : la carte dit « illisible », rien ne part seul', async () => {
    const r = await reglages({ ...AUTO, remboursement_perimetre: 'toutes' });
    const c = carteAction('remboursement', r, VERSION);
    assert.equal(c.effet.code, 'illisible');
    assert.equal(c.perimetre?.valeur, null);
  });
  // Réécrit le 2026-11-23 (PD-REMBOURSEMENT-AUTO) : deux règles exécutables, la phrase les nomme toutes les deux.
  it('la phrase de la valeur large nomme chaque règle exécutable ; phrases de l’équipe sans mot interdit', async () => {
    assert.deepEqual([...REGLES_PERIMETRE_LARGE], ['annulation_avant_expedition', 'produit_endommage'], 'si une règle s’ajoute, PHRASES_PERIMETRE doit la nommer');
    assert.match(PHRASES_PERIMETRE.fiches_a_montant, /annulée avant l’expédition/);
    assert.match(PHRASES_PERIMETRE.fiches_a_montant, /produit endommagé d’une commande à un seul article/);
    for (const p of [{}, { remboursement_perimetre: 'fiches_a_montant' }] as Record<string, string>[]) {
      for (const pos of ['auto', 'confirme'] as const) {
        const c = carteAction('remboursement', await reglages({ ...AUTO, envoi_manuel_actif: 'oui', geste_remboursement: pos, ...p }), VERSION);
        assert.deepEqual(motsInterdits(c.effetEquipe), [], c.effetEquipe);
      }
    }
  });
});

describe('lot V3a : constat lu de Futurlog, la carte du renvoi et celle de l’adresse le disent seulement quand il est ouvert', () => {
  const OUVERT = { constat_lu_futurlog: 'oui', mode_cron: 'envoi', envoi_manuel_actif: 'oui',
    futurlog_separateur_historique: 'Historique du ticket', formules_futurlog_erreur_reconnue: 'Erreur de préparation reconnue', formules_futurlog_adresse_modifiee: 'Adresse modifiée comme demandé' };
  it('ouvert : la phrase d’administration est celle d’effetReel (avec la phrase du constat), celle de l’équipe la dit aussi, sans mot interdit', async () => {
    for (const [action, cle, motif] of [['renvoi', 'geste_renvoi', /reconnaît l’erreur/], ['adresse', 'geste_adresse', /l’adresse est modifiée/]] as const) {
      const c = carteAction(action, await reglages({ ...OUVERT, [cle]: 'confirme' }), FAITS);
      assert.match(c.effet.phrase, motif);
      assert.match(c.effet.phrase, new RegExp(PHRASE_CONSTAT_LU[action].slice(0, 40)));
      assert.match(c.effetEquipe, /fait aussi ce constat seul/);
      assert.deepEqual(motsInterdits(c.effetEquipe), [], c.effetEquipe);
    }
  });
  it('réglage à non, passage en ombre ou position coupée : aucune phrase du constat (rien ne se fait)', async () => {
    for (const r of [{ ...OUVERT, constat_lu_futurlog: 'non' }, { ...OUVERT, mode_cron: 'ombre' }, { ...OUVERT, geste_renvoi: 'coupe' }]) {
      const c = carteAction('renvoi', await reglages({ geste_renvoi: 'confirme', ...r }), FAITS);
      assert.doesNotMatch(c.effet.phrase, /fait aussi ce constat seul/);
      assert.doesNotMatch(c.effetEquipe, /fait aussi ce constat seul/);
    }
  });
  it('sans effet : séparateur vide, ou liste propre à l’action vide (le service ne lirait aucun constat) : la carte ne promet rien', async () => {
    const sans = (cle: string) => { const { [cle]: _, ...reste } = OUVERT as Record<string, string>; return reste; };
    for (const [action, cle, liste] of [['renvoi', 'geste_renvoi', 'formules_futurlog_erreur_reconnue'], ['adresse', 'geste_adresse', 'formules_futurlog_adresse_modifiee']] as const) {
      for (const r of [sans('futurlog_separateur_historique'), sans(liste)]) {
        const c = carteAction(action, await reglages({ ...r, [cle]: 'confirme' }), FAITS);
        assert.doesNotMatch(c.effet.phrase, /fait aussi ce constat seul/, `${action} sans ${Object.keys(OUVERT).filter((k) => !(k in r))}`);
        assert.doesNotMatch(c.effetEquipe, /fait aussi ce constat seul/);
      }
    }
    // la liste de l'autre action ne suffit pas
    const c = carteAction('renvoi', await reglages({ ...sans('formules_futurlog_erreur_reconnue'), geste_renvoi: 'confirme' }), FAITS);
    assert.doesNotMatch(c.effet.phrase, /fait aussi ce constat seul/);
  });
  it('l’annulation n’est jamais concernée', async () => {
    const c = carteAction('annulation', await reglages({ ...OUVERT, geste_annulation: 'confirme' }), FAITS);
    assert.doesNotMatch(c.effet.phrase, /fait aussi ce constat seul/);
    assert.doesNotMatch(c.effetEquipe, /fait aussi ce constat seul/);
  });
});

describe('revue de la page Réglages : phrases tirées du code, jamais recopiées', () => {
  const AUTO = { geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '20000', preuve_refundcreate: 'oui' };
  it('panneau « À confirmer » : l’effet de effetReel en position confirmée (renvoi sans preuve : le service le crée au clic, premier appel vaut preuve)', async () => {
    const r = await reglages({ geste_renvoi: 'coupe', mode_cron: 'envoi', envoi_manuel_actif: 'oui' });
    const c = carteAction('renvoi', r, FAITS);
    assert.equal(c.effetSiConfirme, effetReel('renvoi', { position: 'confirme', arret: false, envoiActif: false, envoiManuelActif: true, modeCron: 'envoi', disjoncteurOuvert: false,
      plafondJour: null, preuve: false, plafondsRenvoiComplets: false, plafondsRenvoiManquants: ['jour', 'valeur', 'cliente'], aujourdhui: 0 }).phrase);
    assert.match(c.effetSiConfirme!, /le service crée le renvoi .* vaut preuve du premier appel/);
    assert.doesNotMatch(c.effetSiConfirme!, /puis le service agit/);
    const remb = carteAction('remboursement', await reglages({ mode_cron: 'envoi' }), FAITS);
    assert.match(remb.effetSiConfirme!, /vous remboursez vous-même dans Shopify/);
    assert.match(carteAction('reponse_base', await reglages(), FAITS).effetSiConfirme!, /ne part que si une personne clique sur Envoyer/);
  });
  it('périmètre : un effet par valeur visée ; la phrase de l’équipe seulement quand le service rembourse lui-même, sans « montant ferme »', async () => {
    const c = carteAction('remboursement', await reglages(AUTO), VERSION);
    for (const v of ['annulations_du_service', 'fiches_a_montant'] as const) {
      const attendu = effetReel('remboursement', { position: 'auto', arret: false, envoiActif: true, envoiManuelActif: false, modeCron: 'envoi', disjoncteurOuvert: false,
        plafondJour: 20000, plafondUnite: 5000, preuve: true, versionApiPermise: true, perimetre: v, aujourdhui: 0 }).phrase;
      assert.ok(c.perimetre!.effets[v].endsWith(attendu), v);
      assert.ok(c.perimetre!.effets[v].startsWith(PHRASES_PERIMETRE[v]), v);
    }
    assert.notEqual(c.perimetre!.equipe, null);
    // Par défaut (envoi depuis l'application coupé, sans preuve), coupé, en pause, ou sans preuve : le service ne rembourse rien, l'équipe ne lit rien.
    const jeux: Record<string, string>[] = [{}, { geste_remboursement: 'coupe' }, { mode_cron: 'envoi' }, { ...AUTO, preuve_refundcreate: 'non' }, { ...AUTO, interrupteur_arret: 'oui' }];
    for (const j of jeux) {
      const x = carteAction('remboursement', await reglages(j), VERSION);
      assert.ok(!['apres_clic', 'auto', 'auto_plafond_atteint'].includes(x.effet.code), JSON.stringify(j));
      assert.equal(x.perimetre!.equipe, null, JSON.stringify(j));
    }
    for (const j of [AUTO, { ...AUTO, remboursement_perimetre: 'fiches_a_montant' }, { ...AUTO, geste_remboursement: 'confirme', envoi_manuel_actif: 'oui' }]) {
      const x = carteAction('remboursement', await reglages(j), VERSION);
      assert.ok(x.perimetre!.equipe !== null, JSON.stringify(j));
      assert.doesNotMatch(x.perimetre!.equipe!, /montant ferme|Fiches remboursées par le service/);
      assert.deepEqual(motsInterdits(x.perimetre!.equipe!), []);
    }
  });
  it('limites de la réponse tirée de la base : par tournée (le compte repart à chaque tournée, jamais à minuit) et par jour (minuit)', () => {
    const t = phrasesPlafond('reponse_base_max_par_passage');
    assert.match(t.avec, /chaque tournée/);
    assert.doesNotMatch(t.avec, /minuit|créneau/);
    assert.match(phrasesPlafond('reponse_base_max_par_jour').avec, /minuit, heure de Paris/);
    for (const k of ['reponse_base_max_par_passage', 'reponse_base_max_par_jour']) for (const x of Object.values(phrasesPlafond(k))) assert.deepEqual(motsInterdits(x), [], x);
  });
});
