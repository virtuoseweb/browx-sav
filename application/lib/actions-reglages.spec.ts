// Cartes des actions du service sur /reglages (H13, lot A ; lib/actions-reglages.ts) : la phrase d'effet réel est celle de la porte de l'exécuteur
// (core/gestes.ts effetReel), jamais recopiée ; « Automatique » n'est proposé que pour une action dont l'exécuteur sait la faire seule (annulation,
// adresse, remboursement ; le magasin refuse les autres : core/gestes-positions.ts AUTOMATIQUE_NON_DISPONIBLE) ; la phrase de l'équipe ne porte aucun mot interdit (lib/mots-equipe.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACTIONS_CARTES, autoDisponible, carteAction, plafondSansEffet, preuveSansEffet, PREUVE_EFFET, PREUVE_TEXTE, eurosEnCentimes, phraseVersionApi } from './actions-reglages.ts';
import type { FaitsReglages } from './actions-reglages.ts';
import { effetReel } from '../../core/gestes.ts';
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
    const r = await reglages({ geste_annulation: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '3' });
    const c = carteAction('annulation', r, { ...FAITS, aujourdhui: { annulation: 1 } });
    const attendu = effetReel('annulation', {
      position: 'auto', arret: false, envoiActif: true, envoiManuelActif: false, modeCron: 'envoi', disjoncteurOuvert: false, plafondJour: 3, aujourdhui: 1,
    });
    assert.deepEqual(c.effet, attendu);
    assert.equal(c.effet.code, 'auto');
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
    // Revue de H13 : version d'API absente ou trop ancienne : jamais le code « auto » (le service ne rembourserait pas, remboursementPermis).
    for (const v of [FAITS, { ...FAITS, versionApi: { valeur: '2025-10', le: null } }]) {
      const x = carteAction('remboursement', await reglages({ ...base, preuve_refundcreate: 'oui' }), v);
      assert.equal(x.effet.code, 'auto_version_api', JSON.stringify(v));
      assert.ok(x.effetSiAuto !== null && !/rembourse seul/.test(x.effetSiAuto), x.effetSiAuto ?? '');
    }
  });
  it('revue H13 : remboursement « à confirmer », envois depuis l’application coupés : « Je valide » reste possible, la personne rembourse (jamais « clic impossible ») ; « au prochain créneau »', async () => {
    const ferme = carteAction('remboursement', await reglages({ mode_cron: 'brouillon', preuve_refundcreate: 'oui' }), VERSION);
    assert.equal(ferme.effet.code, 'a_vous_dans_shopify');
    assert.doesNotMatch(ferme.effetEquipe, /impossible/);
    const ouvert = carteAction('remboursement', await reglages({ mode_cron: 'brouillon', envoi_manuel_actif: 'oui', preuve_refundcreate: 'oui' }), VERSION);
    assert.equal(ouvert.effet.code, 'apres_clic');
    for (const t of [ouvert.effet.phrase, ouvert.effetEquipe]) {
      assert.match(t, /prochain créneau/);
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

describe('automatique : proposé seulement là où l’exécuteur le sait', () => {
  it('annulation, adresse et remboursement : automatique offert, avec la phrase de ce qui partira seul ; renvoi et réponse tirée de la base : non (refusé par le magasin)', async () => {
    const r = await reglages();
    assert.deepEqual(ACTIONS_CARTES.filter(autoDisponible).sort(), ['adresse', 'annulation', 'remboursement']);
    for (const a of ACTIONS_CARTES) {
      const c = carteAction(a, r, FAITS);
      assert.equal(c.positionsOffertes.includes('auto'), autoDisponible(a), a);
      assert.equal(c.effetSiAuto === null, !autoDisponible(a), a);
      assert.equal(c.autoIndisponible === null, autoDisponible(a), a);
    }
  });
  it('revue H13 : adresse en automatique, tout ouvert : la carte dit ce que fait l’exécuteur (F7 seule dès la saisie dans Shopify), jamais « rien ne part seul »', async () => {
    const c = carteAction('adresse', await reglages({ geste_adresse: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '5' }), FAITS);
    assert.equal(c.effet.code, 'auto');
    assert.match(c.effet.phrase, /saisie dans Shopify, le service demande seul le changement à Futurlog/);
    assert.match(c.effetEquipe, /saisissez la nouvelle adresse dans Shopify/);
  });
  it('position automatique déjà en base sur une action non disponible (renvoi) : la phrase ne promet rien', async () => {
    const c = carteAction('renvoi', await reglages({ geste_renvoi: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', renvois_max_par_jour: '5' }), FAITS);
    assert.equal(c.effet.code, 'auto_indisponible');
    assert.doesNotMatch(c.effet.phrase, /agit seul/);
  });
  it('renvoi « à confirmer » : aucune fiche n’est encore préparée, la carte le dit', async () => {
    const c = carteAction('renvoi', await reglages({ geste_renvoi: 'confirme', mode_cron: 'envoi', envoi_manuel_actif: 'oui' }), FAITS);
    assert.equal(c.effet.code, 'renvoi_non_prepare');
  });
});

describe('phrase de l’équipe et version de l’API', () => {
  it('aucune phrase de l’équipe ne porte un mot interdit, pour toutes les combinaisons', async () => {
    const jeux: Record<string, string>[] = [{}, { interrupteur_arret: 'oui' }, { mode_cron: 'brouillon' }, { mode_cron: 'brouillon', envoi_manuel_actif: 'oui' },
      { geste_annulation: 'auto', geste_remboursement: 'auto' }, { geste_annulation: 'auto', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '2', disjoncteur_gestes: 'ouvert' },
      { geste_annulation: 'auto', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '2', preuve_refundcreate: 'oui', remboursement_auto_max_centimes: '100', remboursement_auto_max_jour_centimes: '100' },
      { geste_adresse: 'auto', geste_renvoi: 'confirme', geste_reponse_base: 'confirme' }, { envoi_actif: 'x' }];
    for (const j of jeux) {
      const r = await reglages(j);
      for (const a of ACTIONS_CARTES) {
        const c = carteAction(a, r, { ...FAITS, aujourdhui: { annulation: 2, remboursement: 100 } });
        assert.deepEqual(motsInterdits(c.effetEquipe).map((m) => m.mot), [], `${a} ${JSON.stringify(j)} : ${c.effetEquipe}`);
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

describe('revue H13 : panneaux sans effet', () => {
  it('plafonds du renvoi et de la réponse tirée de la base, preuve d’orderCreate : sans effet (rien ne les lit) ; les autres ont un effet', () => {
    assert.deepEqual(['gestes_max_par_jour', 'renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours', 'remboursement_auto_max_centimes',
      'remboursement_auto_max_jour_centimes', 'reponse_base_auto_max_jour'].filter(plafondSansEffet), ['renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours', 'reponse_base_auto_max_jour']);
    assert.deepEqual(['preuve_ordercancel_sans_remboursement', 'preuve_ordercreate_jeton', 'preuve_refundcreate'].filter(preuveSansEffet), ['preuve_ordercreate_jeton']);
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
    const r = await reglages({ geste_annulation: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', gestes_max_par_jour: '3' });
    const c = carteAction('annulation', r, { aujourdhui: {}, versionApi: null, compteIllisible: true });
    assert.match(c.effet.phrase, /compte du jour n’a pas pu être lu/);
    assert.match(c.effetEquipe, /compte du jour n’a pas pu être lu/);
    assert.doesNotMatch(c.effetEquipe, /aujourd’hui : 0/);
    assert.deepEqual(motsInterdits(c.effetEquipe).map((m) => m.mot), []);
    assert.doesNotMatch(carteAction('annulation', r, FAITS).effetEquipe, /pas pu être lu/);
  });
});
