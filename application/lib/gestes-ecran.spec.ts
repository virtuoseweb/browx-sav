// Règle pure du clic d'une action préparée (lib/gestes-ecran.ts clicPermis, H12 b lot F) et réponse montrée sur la fiche, rendue depuis les vrais
// fichiers de modèles (templates/, core/modeles.ts sourceFichiers). Le clic vaut « texte vu » : permis seulement si la porte de la réponse est ouverte
// (position « à confirmer », pas de pause, envois depuis l'application ouverts) et si l'étape a une suite (H13 : aucune preuve ne ferme plus un clic).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NUMERO_RENVOI_A_VENIR, clicDeFiche, clicPermis, modeRemboursement, plafondNonFixe, plafondRemboursementLu, porteAutoOuverte, porteEnCours, reglagesClicDe, rendreReponseGeste, reponseDeFiche, suiteAnnulation } from './gestes-ecran.ts';
import type { ReglagesClic } from './gestes-ecran.ts';
import { sourceFichiers } from '../../core/modeles.ts';

const OUVERT: ReglagesClic = { position: 'confirme', arret: false, envoiManuelActif: true };

describe('clicPermis', () => {
  it('changement d’adresse à confirmer : permis seulement position « à confirmer », sans pause, envois depuis l’application ouverts', () => {
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', OUVERT), { permis: true });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, position: 'coupe' }), { permis: false, motif: 'position_coupee' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, arret: true }), { permis: false, motif: 'arret' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, envoiManuelActif: false }), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', null), { permis: false, motif: 'reglages_illisibles' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, position: null }), { permis: false, motif: 'position_illisible' });
  });
  it('H13 : position automatique : le clic d’une personne vaut « à confirmer » (envois depuis l’application ouverts, sans pause)', () => {
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, position: 'auto' }), { permis: true });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'confirmer', { ...OUVERT, position: 'auto', envoiManuelActif: false }), { permis: false, motif: 'envoi_manuel_coupe' });
  });
  it('H13 : annulation et renvoi se confirment sans aucune preuve (l’étape Shopify sans preuve passe à une personne) ; fiche sans étape : sans suite', () => {
    assert.deepEqual(clicPermis('annulation', 'ticket_f6', 'confirmer', OUVERT), { permis: true });
    assert.deepEqual(clicPermis('renvoi', 'ordercreate', 'confirmer', OUVERT), { permis: true });
    assert.deepEqual(clicPermis('adresse', null, 'confirmer', OUVERT), { permis: false, motif: 'sans_suite' });
  });
  it('H13 : « Futurlog a fait » sur un changement d’adresse en attente : permis (attente du transporteur) ; coupée : refusé ; étape sans constat : sans suite', () => {
    assert.deepEqual(clicPermis('adresse', 'attente_constat_f7', 'futurlog_fait', OUVERT), { permis: true });
    assert.deepEqual(clicPermis('adresse', 'attente_constat_f7', 'futurlog_fait', { ...OUVERT, position: 'coupe' }), { permis: false, motif: 'position_coupee' });
    assert.deepEqual(clicPermis('adresse', 'ticket_f7', 'futurlog_fait', OUVERT), { permis: false, motif: 'sans_suite' });
  });
});

describe('porteEnCours (fiche confirmée ou constat posé, à l’affichage)', () => {
  it('fiche confirmée (la réponse part à l’exécution) : jamais permise porte fermée', () => {
    assert.deepEqual(porteEnCours('adresse', OUVERT, true), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, envoiManuelActif: false }, true), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, arret: true }, true), { permis: false, motif: 'arret' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'coupe' }, true), { permis: false, motif: 'position_coupee' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'auto' }, true), { permis: true }, 'H13 : fiche cliquée, jugée « à confirmer »');
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: null }, true), { permis: false, motif: 'position_illisible' });
    assert.deepEqual(porteEnCours('adresse', null, true), { permis: false, motif: 'reglages_illisibles' });
  });
  it('constat posé (traité avant la porte de la réponse) : seules la pause et la position l’arrêtent, comme jobs/actions.ts avancerUnGeste', () => {
    assert.deepEqual(porteEnCours('adresse', OUVERT, false), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, envoiManuelActif: false }, false), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'auto' }, false), { permis: true });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, arret: true }, false), { permis: false, motif: 'arret' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: 'coupe' }, false), { permis: false, motif: 'position_coupee' });
    assert.deepEqual(porteEnCours('adresse', { ...OUVERT, position: null }, false), { permis: false, motif: 'position_illisible' });
    assert.deepEqual(porteEnCours('adresse', null, false), { permis: false, motif: 'reglages_illisibles' });
  });
});

describe('clicDeFiche (branchement de la page sur l’état de la fiche)', () => {
  const f = { type: 'adresse' as const, etape: 'ticket_f7' as const, etat: 'a_confirmer', constat: null as string | null, simule: false };
  const COUPES: ReglagesClic = { ...OUVERT, envoiManuelActif: false };
  it('fiche confirmée, envois depuis l’application coupés : la porte fermée est dite, jamais « Je m’en occupe »', () => {
    assert.deepEqual(clicDeFiche({ ...f, etat: 'confirme' }, COUPES), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(clicDeFiche({ ...f, etat: 'confirme' }, OUVERT), { permis: true });
    assert.deepEqual(clicDeFiche({ ...f, etat: 'confirme' }, null), { permis: false, motif: 'reglages_illisibles' });
  });
  it('constat posé pas encore traité : envois coupés sans effet, pause dite', () => {
    const c = { ...f, etat: 'attente_futurlog', etape: 'attente_constat_f7' as const, constat: 'futurlog_fait' };
    assert.deepEqual(clicDeFiche(c, COUPES), { permis: true });
    assert.deepEqual(clicDeFiche(c, { ...OUVERT, arret: true }), { permis: false, motif: 'arret' });
  });
  it('à confirmer et en attente sans constat : règle du clic ; simulée ou close : rien', () => {
    assert.deepEqual(clicDeFiche(f, COUPES), { permis: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(clicDeFiche(f, OUVERT), { permis: true });
    assert.deepEqual(clicDeFiche({ ...f, etat: 'attente_futurlog', etape: 'attente_constat_f7' }, OUVERT), { permis: true });
    assert.equal(clicDeFiche({ ...f, simule: true }, OUVERT), null);
    assert.equal(clicDeFiche({ ...f, etat: 'fait' }, OUVERT), null);
  });
});

describe('H13, correction 16 : fiche née en automatique (confirmée sans clic)', () => {
  const auto = { type: 'annulation' as const, etape: 'ticket_f6' as const, etat: 'confirme', constat: null as string | null, simule: false, confirmePar: null as string | null, ticketId: null as number | null };
  const PORTE_AUTO: ReglagesClic = { position: 'auto', arret: false, envoiManuelActif: true, envoiActif: true, modeCron: 'envoi', disjoncteurGestes: false, plafondJour: 3 };
  it('porte automatique ouverte et plafond posé : le service s’en occupe seul, aucun bouton', () => {
    assert.deepEqual(clicDeFiche(auto, PORTE_AUTO), { permis: true });
    assert.deepEqual(clicDeFiche(auto, { ...PORTE_AUTO, envoiManuelActif: false }), { permis: true }, 'les envois depuis l’application ne comptent pas pour l’automatique');
  });
  it('porte automatique fermée (envoi réel coupé, passage planifié hors envoi, arrêt de sûreté ouvert, plafond absent) : bouton sous la porte « à confirmer »', () => {
    for (const r of [{ envoiActif: false }, { modeCron: 'ombre' as const }, { disjoncteurGestes: true }, { plafondJour: null }]) {
      assert.deepEqual(clicDeFiche(auto, { ...PORTE_AUTO, ...r }), { permis: true, confirmer: true }, JSON.stringify(r));
    }
    // Réglages anciens sans les faits de l'automatique : jamais supposée ouverte.
    assert.deepEqual(clicDeFiche(auto, { position: 'auto', arret: false, envoiManuelActif: true }), { permis: true, confirmer: true });
  });
  it('position ramenée à « à confirmer » : bouton ; envois depuis l’application coupés : aucun bouton, la phrase dit pourquoi', () => {
    assert.deepEqual(clicDeFiche(auto, { ...PORTE_AUTO, position: 'confirme' }), { permis: true, confirmer: true });
    assert.deepEqual(clicDeFiche(auto, { ...PORTE_AUTO, envoiActif: false, envoiManuelActif: false }), { permis: false, motif: 'envoi_manuel_coupe' });
  });
  it('fiche déjà cliquée ou déjà commencée (demande à Futurlog réservée) : jamais un second bouton', () => {
    assert.deepEqual(clicDeFiche({ ...auto, confirmePar: 'myriam@exemple.test' }, { ...PORTE_AUTO, envoiActif: false }), { permis: true });
    assert.deepEqual(clicDeFiche({ ...auto, ticketId: 4 }, { ...PORTE_AUTO, envoiActif: false }), { permis: true });
    assert.deepEqual(clicDeFiche({ ...auto, etape: 'annulation_shopify_main' as never }, { ...PORTE_AUTO, envoiActif: false }), { permis: true });
  });
});

describe('qui rembourse une fiche (H13 §5 : la fiche dit si son clic fait partir de l’argent)', () => {
  const lu = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { effective: v }]));
  const LIEE = { gesteId: 7, regle: 'annulation_avant_expedition' };
  const PROD = lu({ geste_remboursement: 'confirme', envoi_actif: 'non', mode_cron: 'ombre', disjoncteur_gestes: 'ferme', preuve_refundcreate: 'non', remboursement_auto_max_centimes: 'aucun', remboursement_auto_max_jour_centimes: 'aucun' });
  const M = { arret: false, actif: true };
  it('production actuelle (aucune preuve, envois depuis l’application fermés) : une personne rembourse dans Shopify, jamais le service', () => {
    assert.equal(modeRemboursement(LIEE, PROD, { ...M, actif: false }, '2026-04'), 'personne');
  });
  // Premier clic vaut preuve (Simon, 2026-11-23) : sans preuve, « Je valide » fait le premier remboursement ; jamais seul sans clic.
  it('premier clic vaut preuve : sans preuve, à confirmer et envois ouverts, le clic fait rembourser le service ; automatique sans preuve, jamais seul', () => {
    assert.equal(modeRemboursement(LIEE, PROD, M, '2026-04'), 'service_au_clic');
    const auto = { ...PROD, ...lu({ geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '9000' }) };
    assert.equal(modeRemboursement(LIEE, auto, { ...M, actif: false }, '2026-04'), 'personne', 'automatique sans preuve ni clic');
    assert.equal(modeRemboursement(LIEE, { ...auto, ...lu({ preuve_refundcreate: 'oui' }) }, { ...M, actif: false }, '2026-04'), 'service_seul');
    assert.equal(modeRemboursement({ ...LIEE, valideePar: 'myriam@exemple.test' }, auto, M, '2026-04'), 'service_au_clic', 'automatique cliquée : jugée à confirmer');
  });
  // REMBOURSEMENT-EQUIPE-1219 : même règle que l'exécuteur (jobs/actions.ts rembourserUne) : au clic, en position « à confirmer » seulement.
  it('demande de l’équipe : au clic en « à confirmer » (périmètre étroit, sans conversation connue, sans preuve) ; jamais seule ni en automatique ; rendue : rendue', () => {
    const EQUIPE = { gesteId: null, regle: 'demande_equipe', montantProposeCentimes: 1250, filConnu: false };
    assert.equal(modeRemboursement(EQUIPE, PROD, M, '2026-04'), 'service_au_clic');
    assert.equal(modeRemboursement(EQUIPE, PROD, { ...M, actif: false }, '2026-04'), 'personne', 'envois depuis l’application coupés');
    const auto = { ...PROD, ...lu({ geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', preuve_refundcreate: 'oui', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '9000' }) };
    assert.equal(modeRemboursement(EQUIPE, auto, M, '2026-04'), 'personne', 'automatique, non cliquée');
    assert.equal(modeRemboursement({ ...EQUIPE, valideePar: 'myriam@exemple.test' }, auto, M, '2026-04'), 'personne', 'automatique, même cliquée');
    assert.equal(modeRemboursement({ ...EQUIPE, detail: 'a_la_main_depasse_le_reste' }, PROD, M, '2026-04'), 'rendue');
    assert.equal(plafondNonFixe(EQUIPE, auto, '2026-04'), false);
  });
  it('preuve posée, envois depuis l’application ouverts, fiche liée à une annulation du service : le clic « Je valide » fait rembourser le service', () => {
    const r = { ...PROD, ...lu({ preuve_refundcreate: 'oui' }) };
    assert.equal(modeRemboursement(LIEE, r, M, '2026-04'), 'service_au_clic');
    assert.equal(modeRemboursement(LIEE, r, { ...M, actif: false }, '2026-04'), 'personne', 'envois coupés : le clic ne fait rien partir');
    assert.equal(modeRemboursement({ ...LIEE, gesteId: null }, r, M, '2026-04'), 'personne', 'fiche sans annulation du service');
    assert.equal(modeRemboursement({ ...LIEE, regle: 'sans_regle' }, r, M, '2026-04'), 'personne');
    assert.equal(modeRemboursement(LIEE, r, M, '2025-10'), 'personne', 'version d’API trop ancienne');
    assert.equal(modeRemboursement(LIEE, r, M, null), 'personne', 'version jamais écrite');
    assert.equal(modeRemboursement(LIEE, { ...r, ...lu({ geste_remboursement: 'coupe' }) }, M, '2026-04'), 'personne');
    assert.equal(modeRemboursement(LIEE, r, { ...M, arret: true }, '2026-04'), 'personne');
    // Revue de H13 : fiche rendue à une personne par le service (code relu) : jamais plus « le service rembourse », même tout ouvert.
    assert.equal(modeRemboursement({ ...LIEE, detail: 'a_la_main_montant_change' }, r, M, '2026-04'), 'rendue');
    assert.equal(modeRemboursement({ ...LIEE, detail: null }, r, M, '2026-04'), 'service_au_clic');
  });
  it('automatique, porte ouverte et deux plafonds posés : le service rembourse seul', () => {
    const r = { ...PROD, ...lu({ preuve_refundcreate: 'oui', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '9000' }) };
    assert.equal(modeRemboursement(LIEE, r, { ...M, actif: false }, '2026-04'), 'service_seul');
    assert.equal(modeRemboursement(LIEE, { ...r, ...lu({ remboursement_auto_max_jour_centimes: 'aucun' }) }, { ...M, actif: false }, '2026-04'), 'personne');
    assert.equal(modeRemboursement(LIEE, { ...r, ...lu({ disjoncteur_gestes: 'ouvert' }) }, M, '2026-04'), 'service_au_clic');
  });
  it('« sans plafond » (décision du 2026-12-01) : les deux côtés sans plafond, le service rembourse seul, même un gros montant ; un côté « aucun » reste bloqué et signalé', () => {
    const r = { ...PROD, ...lu({ preuve_refundcreate: 'oui', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: 'sans_plafond', remboursement_auto_max_jour_centimes: 'sans_plafond' }) };
    const gros = { ...LIEE, montantProposeCentimes: 9_999_999 };
    assert.equal(modeRemboursement(gros, r, { ...M, actif: false }, '2026-04'), 'service_seul');
    assert.equal(modeRemboursement(LIEE, r, { ...M, actif: false }, '2026-04'), 'service_seul', 'montant encore inconnu : les deux côtés sont posés');
    assert.equal(plafondNonFixe(gros, r, '2026-04'), false, 'rien ne manque : pas « limite non fixée »');
    for (const k of ['remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes']) {
      const vide = { ...r, ...lu({ [k]: 'aucun' }) };
      assert.notEqual(modeRemboursement(gros, vide, { ...M, actif: false }, '2026-04'), 'service_seul', `${k} : « aucun » reste coupé`);
      assert.equal(plafondNonFixe(gros, vide, '2026-04'), true, k);
      const chiffre = { ...r, ...lu({ [k]: '2999' }) };
      assert.equal(modeRemboursement({ ...gros, montantProposeCentimes: 3000 }, chiffre, { ...M, actif: false }, '2026-04'), 'personne', `${k} chiffré : son plafond tient`);
    }
    assert.equal(plafondRemboursementLu('sans_plafond'), 'sans_plafond');
    for (const x of [null, 'aucun', 'Sans_plafond', 'abc', '']) assert.equal(plafondRemboursementLu(x), null, String(x));
    assert.equal(plafondRemboursementLu('5000'), 5000);
  });
  it('vérification de H13 (constat 1) : montant au-dessus d’un plafond (par remboursement ou du jour à lui seul) : jamais « le service rembourse seul »', () => {
    const r = { ...PROD, ...lu({ preuve_refundcreate: 'oui', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '2999', remboursement_auto_max_jour_centimes: '9000' }) };
    const f = { ...LIEE, montantProposeCentimes: 3000 };
    assert.equal(modeRemboursement(f, r, { ...M, actif: false }, '2026-04'), 'personne', 'par remboursement, envois depuis l’application coupés : une personne');
    assert.equal(modeRemboursement(f, r, M, '2026-04'), 'service_au_clic', 'envois ouverts : le service attend « Je valide »');
    const jour = { ...r, ...lu({ remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '2999' }) };
    assert.equal(modeRemboursement(f, jour, { ...M, actif: false }, '2026-04'), 'personne', 'plafond du jour plus bas que le montant');
    assert.equal(modeRemboursement({ ...f, montantProposeCentimes: 2999 }, r, { ...M, actif: false }, '2026-04'), 'service_seul', 'à la limite : passe');
    assert.equal(modeRemboursement({ ...f, montantProposeCentimes: null }, r, M, '2026-04'), 'personne', 'montant absent');
  });
  it('vérification de H13 (constat 2) : fiche validée en automatique, envois depuis l’application coupés : le service la rembourse seul, sinon une personne', () => {
    const r = { ...PROD, ...lu({ preuve_refundcreate: 'oui', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '9000' }) };
    const v = { ...LIEE, montantProposeCentimes: 3000, valideePar: 'myriam@exemple.test' };
    assert.equal(modeRemboursement(v, r, { ...M, actif: false }, '2026-04'), 'service_seul');
    assert.equal(modeRemboursement(v, r, M, '2026-04'), 'service_au_clic', 'envois ouverts : le clic donné suffit');
    assert.equal(modeRemboursement(v, { ...r, ...lu({ mode_cron: 'ombre' }) }, { ...M, actif: false }, '2026-04'), 'personne', 'aucune porte ouverte : « Je l’ai fait » revient');
    assert.equal(modeRemboursement({ ...v, montantProposeCentimes: 6000 }, r, { ...M, actif: false }, '2026-04'), 'personne', 'validée mais au-dessus du plafond');
  });
  it('H13, périmètre réglé : même règle que l’exécuteur ; par défaut, illisible ou sans conversation sûre, une fiche sans annulation du service reste à une personne', () => {
    const r = { ...PROD, ...lu({ preuve_refundcreate: 'oui', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '9000' }) };
    const seule = { gesteId: null, regle: 'annulation_avant_expedition', montantProposeCentimes: 3000, filConnu: true };
    const large = { ...r, ...lu({ remboursement_perimetre: 'fiches_a_montant' }) };
    assert.equal(modeRemboursement(seule, r, { ...M, actif: false }, '2026-04'), 'personne', 'clé absente : annulations du service');
    assert.equal(modeRemboursement(seule, { ...r, ...lu({ remboursement_perimetre: 'annulations_du_service' }) }, { ...M, actif: false }, '2026-04'), 'personne');
    assert.equal(modeRemboursement(seule, { ...r, remboursement_perimetre: { effective: null } }, { ...M, actif: false }, '2026-04'), 'personne', 'illisible : défaut étroit');
    assert.equal(modeRemboursement(seule, large, { ...M, actif: false }, '2026-04'), 'service_seul', 'valeur large : le service rembourse seul');
    assert.equal(modeRemboursement({ ...seule, valideePar: 'myriam@exemple.test' }, { ...large, ...lu({ geste_remboursement: 'confirme' }) }, M, '2026-04'), 'service_au_clic', 'à confirmer aussi');
    assert.equal(modeRemboursement({ ...seule, filConnu: false }, large, { ...M, actif: false }, '2026-04'), 'personne', 'conversation ambiguë : une personne');
    assert.equal(modeRemboursement({ ...seule, regle: 'perte_choix' }, large, { ...M, actif: false }, '2026-04'), 'personne', 'règle non exécutable');
    assert.equal(modeRemboursement({ ...LIEE, montantProposeCentimes: 3000 }, r, { ...M, actif: false }, '2026-04'), 'service_seul', 'fiche liée : comme avant le réglage');
  });
  // PD-REMBOURSEMENT-AUTO (2026-11-23) : produit endommagé, même règle que l'exécuteur (REGLES_EXECUTABLES), et « bloqué : limite non fixée ».
  it('produit endommagé : défauts = une personne ; automatique, valeur large, deux limites : service seul ; une limite absente : bloqué', () => {
    const r = { ...PROD, ...lu({ preuve_refundcreate: 'oui', geste_remboursement: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '9000', remboursement_perimetre: 'fiches_a_montant' }) };
    const pe = { gesteId: null, regle: 'produit_endommage', montantProposeCentimes: 2500, filConnu: true };
    assert.equal(modeRemboursement(pe, PROD, M, '2026-04'), 'personne', 'production : jamais le service');
    assert.equal(modeRemboursement(pe, { ...r, ...lu({ geste_remboursement: 'confirme' }) }, { ...M, actif: false }, '2026-04'), 'personne', 'position par défaut, envois coupés : une personne');
    assert.equal(modeRemboursement(pe, { ...r, ...lu({ remboursement_perimetre: 'annulations_du_service' }) }, { ...M, actif: false }, '2026-04'), 'personne', 'périmètre par défaut');
    assert.equal(modeRemboursement(pe, r, { ...M, actif: false }, '2026-04'), 'service_seul');
    assert.equal(modeRemboursement({ ...pe, montantProposeCentimes: null }, r, { ...M, actif: false }, '2026-04'), 'personne', 'ligne non déductible : aucun montant');
    assert.equal(modeRemboursement({ ...pe, montantProposeCentimes: 6000 }, r, { ...M, actif: false }, '2026-04'), 'personne', 'au-dessus de la limite, envois coupés');
    assert.equal(modeRemboursement({ ...pe, montantProposeCentimes: 6000 }, r, M, '2026-04'), 'service_au_clic', 'au-dessus de la limite : attend « Je valide »');
    assert.equal(plafondNonFixe(pe, r, '2026-04'), false);
    for (const k of ['remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes']) {
      const sans = { ...r, ...lu({ [k]: 'aucun' }) };
      assert.equal(plafondNonFixe(pe, sans, '2026-04'), true, k);
      assert.equal(plafondNonFixe(pe, { ...r, [k]: { effective: null } }, '2026-04'), true, `${k} absent`);
      assert.notEqual(modeRemboursement(pe, sans, { ...M, actif: false }, '2026-04'), 'service_seul', `${k} : jamais seul sans limite`);
    }
    const sans = { ...r, ...lu({ remboursement_auto_max_centimes: 'aucun' }) };
    assert.equal(plafondNonFixe(pe, { ...sans, ...lu({ geste_remboursement: 'confirme' }) }, '2026-04'), false, 'à confirmer : aucune limite jugée');
    assert.equal(plafondNonFixe({ ...pe, regle: 'erreur_produit_gardee' }, sans, '2026-04'), false, 'règle non exécutable : une personne, pas « bloqué »');
    assert.equal(plafondNonFixe({ ...pe, detail: 'a_la_main_plafond_vide' }, sans, '2026-04'), false, 'rendue : la raison est déjà dite');
    assert.equal(plafondNonFixe({ ...pe, montantProposeCentimes: null }, sans, '2026-04'), false);
    assert.equal(plafondNonFixe(pe, { ...sans, ...lu({ preuve_refundcreate: 'non' }) }, '2026-04'), false);
  });
  it('reglagesClicDe : une valeur illisible n’ouvre jamais la porte automatique', () => {
    const c = reglagesClicDe('annulation', { geste_annulation: { effective: 'auto' }, envoi_actif: { effective: 'oui' }, mode_cron: { effective: null }, disjoncteur_gestes: { effective: null }, gestes_max_par_jour: { effective: '3' } }, M);
    assert.equal(c.modeCron, null);
    assert.equal(c.disjoncteurGestes, true);
  });
});

describe('revue H13 (M12) : la suite d’une annulation suit les réglages', () => {
  const lu = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { effective: v }]));
  const M = { arret: false, actif: true };
  it('production actuelle (aucun réglage posé : valeurs effectives par défaut, aucune preuve) : le clic fait annuler le service (premier clic vaut preuve), une personne rembourse', () => {
    // Forme de store/reglages.ts reglagesAffiches : clé absente = valeur effective du moteur (positionDeValeur : remboursement « confirmé »).
    const defauts = lu({ geste_annulation: 'confirme', geste_remboursement: 'confirme', preuve_ordercancel_sans_remboursement: 'non', preuve_refundcreate: 'non', envoi_actif: 'non', mode_cron: 'ombre' });
    assert.deepEqual(suiteAnnulation(defauts, M, null), { annulation: 'service', remboursement: 'personne' });
    // Réglage illisible (effective null) : comme l'exécuteur (position null = coupé), le remboursement est dit coupé.
    assert.deepEqual(suiteAnnulation({ geste_remboursement: { effective: null } }, M, '2026-04'), { annulation: 'service', remboursement: 'coupe' });
    assert.equal(suiteAnnulation(lu({ geste_annulation: 'auto' }), M, '2026-04').annulation, 'service', 'automatique sans preuve : la fiche attend un clic, puis le service annule');
    assert.equal(suiteAnnulation(lu({ geste_annulation: 'auto', preuve_ordercancel_sans_remboursement: 'oui' }), M, '2026-04').annulation, 'service');
    assert.deepEqual(suiteAnnulation(lu({ geste_remboursement: 'coupe', preuve_ordercancel_sans_remboursement: 'oui' }), M, '2026-04'), { annulation: 'service', remboursement: 'coupe' });
  });
  it('remboursement à confirmer : au clic, avec ou sans preuve (premier clic vaut preuve) ; seul en automatique ouvert avec la preuve', () => {
    const base = lu({ geste_remboursement: 'confirme', mode_cron: 'envoi', envoi_actif: 'oui', disjoncteur_gestes: 'ferme' });
    assert.equal(suiteAnnulation(base, M, '2026-04').remboursement, 'service_au_clic');
    assert.equal(suiteAnnulation(base, { ...M, actif: false }, '2026-04').remboursement, 'personne', 'envois coupés');
    assert.equal(suiteAnnulation({ ...base, ...lu({ preuve_refundcreate: 'oui' }) }, M, '2026-04').remboursement, 'service_au_clic');
    assert.equal(suiteAnnulation({ ...base, ...lu({ preuve_refundcreate: 'oui' }) }, M, '2025-10').remboursement, 'personne', 'version d’API');
    const auto = { ...base, ...lu({ preuve_refundcreate: 'oui', geste_remboursement: 'auto', remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '9000' }) };
    assert.equal(suiteAnnulation(auto, M, '2026-04').remboursement, 'service_seul');
    assert.equal(suiteAnnulation({ ...auto, ...lu({ preuve_refundcreate: 'non' }) }, M, '2026-04').remboursement, 'service_au_clic', 'automatique sans preuve : jamais seul, attend le clic');
    assert.equal(suiteAnnulation({ ...auto, ...lu({ preuve_refundcreate: 'non' }) }, { ...M, actif: false }, '2026-04').remboursement, 'personne', 'automatique sans preuve, envois coupés');
    assert.equal(suiteAnnulation(lu({ geste_annulation: 'auto', preuve_ordercancel_sans_remboursement: 'non' }), M, '2026-04').annulation, 'service');
  });
});

describe('réponse montrée sur la fiche', () => {
  it('quelle réponse, et quand elle part', () => {
    const g = { type: 'adresse' as const, voie: 'ticket_f7', etat: 'a_confirmer', constat: null, simule: false };
    assert.equal(reponseDeFiche(g), null);
    assert.deepEqual(reponseDeFiche({ ...g, etat: 'attente_futurlog' }), { code: 'T58', quand: 'constat' });
    assert.deepEqual(reponseDeFiche({ ...g, type: 'annulation', voie: 'ticket_f6' }), { code: 'T54', quand: 'clic' });
    assert.equal(reponseDeFiche({ ...g, etat: 'attente_futurlog', simule: true }), null);
    // H13 : fiche née en automatique, sans clic, à l'étape initiale : son clic fera partir la même réponse, elle est montrée avant (clic = texte vu).
    const auto = { ...g, type: 'annulation' as const, voie: 'ticket_f6', etat: 'confirme', etape: 'ticket_f6' as const, confirmePar: null };
    assert.deepEqual(reponseDeFiche(auto), { code: 'T54', quand: 'clic' });
    assert.equal(reponseDeFiche({ ...auto, confirmePar: 'myriam@exemple.test' }), null);
    assert.equal(reponseDeFiche({ ...auto, etape: 'attente_constat_f6' as const }), null);
    assert.deepEqual(reponseDeFiche({ ...g, type: 'retour', voie: 'ticket_f9' }), { code: 'T180', quand: 'clic' });
    assert.deepEqual(reponseDeFiche({ ...g, type: 'tva', voie: 'orderupdate' }), { code: 'T170', quand: 'clic' });
  });
  it('toute fiche qui annonce « la réponse prête ci-dessous » la montre vraiment', async () => {
    const { GESTE } = await import('./vocabulaire-equipe.ts');
    for (const [voie, type] of [['ticket_f6', 'annulation'], ['ticket_f9', 'retour'], ['orderupdate', 'tva'], ['ordercreate', 'renvoi']] as const) {
      if (!GESTE.etapes[voie].some((e) => e.includes('ci-dessous'))) continue;
      const r = reponseDeFiche({ type, voie, etat: 'a_confirmer', constat: null, simule: false });
      assert.notEqual(r, null, voie);
      const texte = await rendreReponseGeste(r!, '#15432', sourceFichiers, null, [{ sku: 'BX-KIT-01', quantite: 1 }]);
      assert.equal(texte.etat, 'ok', voie);
    }
  });
  it('rendue depuis le vrai modèle : T54 et T53 avec la commande et le montant ; T58 sans transporteur : dit, jamais inventé', async () => {
    const t54 = await rendreReponseGeste({ code: 'T54', quand: 'clic' }, '#15432', sourceFichiers);
    assert.equal(t54.etat, 'ok');
    assert.ok(t54.etat === 'ok' && t54.texte.includes('#15432'));
    const t53 = await rendreReponseGeste({ code: 'T53', quand: 'remboursement' }, '#15432', sourceFichiers, '44,10 €');
    assert.ok(t53.etat === 'ok' && t53.texte.includes('44,10'));
    assert.deepEqual(await rendreReponseGeste({ code: 'T58', quand: 'constat' }, '#15432', sourceFichiers), { etat: 'transporteur', quand: 'constat' });
    assert.deepEqual(await rendreReponseGeste({ code: 'T54', quand: 'clic' }, '#15432', async () => { throw new Error('lecture'); }), { etat: 'illisible', quand: 'clic' });
  });
});

describe('H13, fin : renvoi à l’écran', () => {
  it('T47 rendue en entier avant le clic depuis le vrai modèle : articles en phrase fixe, n° du renvoi dit à venir ; sans lignes : illisible (aucun clic « texte vu » sur un texte absent)', async () => {
    const un = await rendreReponseGeste({ code: 'T47', quand: 'clic' }, '#15432', sourceFichiers, null, [{ sku: 'BX-KIT-01', quantite: 1 }]);
    assert.equal(un.etat, 'ok');
    assert.ok(un.etat === 'ok' && un.texte.includes('pour votre produit.') && un.texte.includes(NUMERO_RENVOI_A_VENIR), un.etat === 'ok' ? un.texte : '');
    const deux = await rendreReponseGeste({ code: 'T47', quand: 'clic' }, '#15432', sourceFichiers, null, [{ sku: 'BX-KIT-01', quantite: 2 }]);
    assert.ok(deux.etat === 'ok' && deux.texte.includes('pour vos produits.'));
    assert.equal((await rendreReponseGeste({ code: 'T47', quand: 'clic' }, '#15432', sourceFichiers)).etat, 'illisible');
  });
  // Lot V2 (D-V2) : le renvoi préparé par le service répond par T64, jamais T47 : la fiche montre le texte qui partira (clic = texte vu), à confirmer ou née automatique.
  it('T64 : renvoi préparé par le service, montré avant le clic en entier (à confirmer comme automatique sans clic) ; renvoi d\'une personne : T47', async () => {
    const base = { type: 'renvoi' as const, voie: 'ordercreate', constat: null, simule: false };
    assert.deepEqual(reponseDeFiche({ ...base, etat: 'a_confirmer', preparePar: 'service' }), { code: 'T64', quand: 'clic' });
    assert.deepEqual(reponseDeFiche({ ...base, etat: 'confirme', etape: 'ordercreate', confirmePar: null, preparePar: 'service' }), { code: 'T64', quand: 'clic' });
    assert.deepEqual(reponseDeFiche({ ...base, etat: 'a_confirmer', preparePar: 'myriam@exemple.test' }), { code: 'T47', quand: 'clic' });
    assert.deepEqual(reponseDeFiche({ ...base, etat: 'a_confirmer' }), { code: 'T47', quand: 'clic' });
    const un = await rendreReponseGeste({ code: 'T64', quand: 'clic' }, '#15432', sourceFichiers, null, [{ sku: 'BX-KIT-01', quantite: 1 }]);
    assert.ok(un.etat === 'ok' && un.texte.includes('réexpédier l’article manquant') && !un.texte.includes('{'), un.etat === 'ok' ? un.texte : un.etat);
    const deux = await rendreReponseGeste({ code: 'T64', quand: 'clic' }, '#15432', sourceFichiers, null, [{ sku: 'BX-KIT-01', quantite: 2 }]);
    assert.ok(deux.etat === 'ok' && deux.texte.includes('réexpédier les articles manquants'));
    assert.equal((await rendreReponseGeste({ code: 'T64', quand: 'clic' }, '#15432', sourceFichiers)).etat, 'illisible', 'sans lignes : jamais un texte absent');
  });
  it('porte automatique d’un renvoi : les trois plafonds exigés, comme l’exécuteur (valeur du jour ou cliente sur 90 jours absent : fermée)', () => {
    const r = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, { effective: v }]));
    const tout: Record<string, string> = { geste_renvoi: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', disjoncteur_gestes: 'ferme', renvois_max_par_jour: '3', renvois_valeur_max_jour_centimes: '10000', renvois_max_par_demandeur_90_jours: '2' };
    const m = { arret: false, actif: true };
    assert.equal(porteAutoOuverte(reglagesClicDe('renvoi', r(tout), m)), true);
    for (const k of ['renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'] as const) {
      assert.equal(porteAutoOuverte(reglagesClicDe('renvoi', r({ ...tout, [k]: 'aucun' }), m)), false, k);
      const { [k]: _x, ...sans } = tout;
      assert.equal(porteAutoOuverte(reglagesClicDe('renvoi', r(sans), m)), false, k);
    }
    // Une annulation ne lit pas les plafonds du renvoi.
    assert.equal(porteAutoOuverte(reglagesClicDe('annulation', r({ ...tout, geste_annulation: 'auto', gestes_max_par_jour: '3', renvois_valeur_max_jour_centimes: 'aucun' }), m)), true);
  });
});
