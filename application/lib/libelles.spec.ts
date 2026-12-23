// Couverture des libellés (node --test, lancés par `npm test` dans application/) : chaque motif, intention et route du routeur a sa phrase
// en clair, aucune phrase n'est orpheline, aucune ne laisse passer un code. Même principe que core/route/graphe.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { GESTE, REMBOURSEMENT } from './vocabulaire-equipe.ts';
import { describe, it } from 'node:test';
import { MOTIFS_DU_GRAPHE, NOEUDS } from '../../core/route/graphe.ts';
import type { Branche } from '../../core/route/graphe.ts';
import { INTENTIONS, ROUTES } from '../../core/route/types.ts';
import { ETATS_FIL, STATUTS_BROUILLON, STATUTS_CAMPAGNE, STATUTS_ENVOI, STATUTS_ENVOI_MANUEL, STATUTS_TICKET, TYPES_ALERTE, TYPES_CAMPAGNE } from '../../store/schema.ts';
import {
  LIBELLE_INTENTION, LIBELLE_ROUTE, MOTIFS_LIBELLES, STATUTS, TYPE_CAMPAGNE, issueCampagne, libelleFlux, libelleIntention, libelleMotif, libelleReponse,
  minusculeInitiale, statut,
} from './libelles.ts';

const lisible = (t: string) => t.length > 0 && t.length <= 60 && !/[_]/.test(t) && !/\s$/.test(t) && !/\.$/.test(t);

describe('libellés du routeur', () => {
  it('chaque motif du graphe a son libellé, lisible (sans « _ », 60 caractères au plus, sans point final)', () => {
    const manquants = MOTIFS_DU_GRAPHE.filter((m) => libelleMotif(m) === null);
    assert.deepEqual(manquants, []);
    for (const m of MOTIFS_DU_GRAPHE) assert.ok(lisible(libelleMotif(m)!), `${m} : « ${libelleMotif(m)} »`);
  });

  it('aucun libellé de motif orphelin : chaque clé est un motif du graphe', () => {
    assert.deepEqual(MOTIFS_LIBELLES.filter((m) => !MOTIFS_DU_GRAPHE.includes(m)), []);
  });

  it('un motif hors du graphe (exécuteur, ancienne version) n\'a pas de libellé deviné', () => {
    assert.equal(libelleMotif('envoi_ambigu_executeur'), null);
    assert.equal(libelleMotif('toString'), null);
  });

  it('chaque intention et chaque route ont leur libellé', () => {
    assert.deepEqual(Object.keys(LIBELLE_INTENTION).sort(), [...INTENTIONS].sort());
    assert.deepEqual(Object.keys(LIBELLE_ROUTE).sort(), [...ROUTES].sort());
    for (const t of [...Object.values(LIBELLE_INTENTION), ...Object.values(LIBELLE_ROUTE)]) assert.ok(lisible(t), t);
    assert.equal(libelleIntention('suivi_colis'), 'Suivi de colis');
    assert.equal(libelleIntention('inconnue'), null);
  });

  it('un motif émis par plusieurs branches (ou une branche et le tronc) ne porte le nom d\'aucune', () => {
    // La décision ne garde que le motif : son libellé vaut pour chaque nœud qui l'émet, jamais pour une seule branche.
    const PREFIXES: Record<Branche, string[]> = {
      suivi_colis: ['Suivi'], livre_non_recu: ['Livré non reçu'], retractation: ['Rétractation'], erreur_preparation: ['Erreur de produit'], annulation: ['Annulation', 'Modification', 'Trop tard'],
      t9: ['Précision', 'Demande de précision'], dossier_f2: ['Erreur de produit'], dossier_f3: ['Livré non reçu'],
      produit_defectueux: ['Produit défectueux'], partenariat: ['Partenariat'],
    };
    const branches = new Map<string, Set<Branche | null>>();
    for (const n of NOEUDS) for (const s of n.sorties) (branches.get(s.motif) ?? branches.set(s.motif, new Set()).get(s.motif)!).add(n.branche ?? null);
    const multiples = [...branches].filter(([, b]) => b.size > 1);
    assert.ok(multiples.length >= 5, 'le graphe a des motifs partagés');
    for (const [motif, b] of multiples) {
      const l = libelleMotif(motif)!;
      for (const br of b) if (br !== null) for (const p of PREFIXES[br]) assert.ok(!l.startsWith(p), `${motif} : « ${l} » nomme ${br}`);
    }
  });

  it('libellés fixés par le sens du routeur (core/route.ts)', () => {
    assert.equal(libelleMotif('dossier_deja_ticket'), 'Dossier validé : ticket déjà ouvert'); // F2 et F3
    assert.equal(libelleMotif('etat_non_relu'), 'État de la commande non relu'); // dossier F3 et étape « Commande lue »
    assert.equal(libelleMotif('brouillon_t1_a_16h'), 'Brouillon de suivi refusé au passage de 19 h 30'); // exception, pas un brouillon
    assert.equal(libelleMotif('brouillon_t1_hors_11h'), 'Brouillon de suivi refusé hors du passage de 11 h');
    assert.equal(libelleMotif('etat_sans_ligne'), 'État de commande non prévu'); // table §3.1 (suivi) et réclamation d'une commande renvoyée : aucune branche nommée
    assert.equal(libelleMotif('intention_sans_ligne'), 'Demande sans traitement prévu pour cet état');
  });

  it('minuscule à l\'initiale seulement : codes et noms propres gardent leurs capitales', () => {
    assert.equal(minusculeInitiale(libelleReponse('flux_1_C', 'T2')), 'modèle T2');
    assert.equal(minusculeInitiale(libelleReponse('modele_brow_x', null)), 'message Brow.X');
    assert.equal(minusculeInitiale(libelleIntention('hors_perimetre')!), 'hors SAV');
    assert.equal(minusculeInitiale(''), '');
  });

  it('flux en clair, code gardé hors de la liste', () => {
    assert.deepEqual(['flux_1', 'flux_4', 'precision', 'autre'].map(libelleFlux), ['Suivi de colis', 'Livré non reçu', 'Précision', 'autre']);
  });

  it('réponse : le modèle quand il y en a un, sinon la route en clair, sinon le code', () => {
    assert.equal(libelleReponse('flux_1_A2', 'T1'), 'Modèle T1');
    assert.equal(libelleReponse('exception', null), 'Exception');
    assert.equal(libelleReponse('aucune_action', null), 'Aucune action');
    assert.equal(libelleReponse('route_ancienne', null), 'route_ancienne');
  });
});

// Revue H13 (M8) : chaque exception levée par l'exécuteur des actions et du remboursement a un libellé d'équipe ; la liste est lue dans le code
// (appels exceptionGeste/exceptionFiche/clore, refus rendus à une personne, types DetailClos et DetailFait), jamais recopiée à la main.
describe('libellés des exceptions des actions (revue H13)', () => {
  const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
  const actions = lire('../../jobs/actions.ts');
  const gestes = lire('../../core/gestes.ts');
  const litteraux = (t: string): string[] => [...t.matchAll(/(?<![!=]== )'([a-z0-9_]+)'/g)].map((m) => m[1]!); // hors comparaisons (`issue === 'ambigu' ? …`)
  const type = (nom: string): string[] => litteraux(new RegExp(`export type ${nom} =([^;]*);`).exec(gestes)![1]!);
  const motifs = (): string[] => {
    const g = new Set<string>();
    const f = new Set<string>();
    for (const m of actions.matchAll(/exceptionGeste\([a-z]+, ([^)]*)\)/g)) for (const l of litteraux(m[1]!)) g.add(l);
    for (const m of actions.matchAll(/clore\(g, geste, ([^)]*)\)/g)) for (const l of litteraux(m[1]!)) g.add(l);
    for (const m of actions.matchAll(/motif: 'geste_([a-z0-9_]+)'/g)) g.add(m[1]!);
    for (const l of type('MotifRelecture')) if (l !== 'porte_fermee' && l !== 'sans_preuve') g.add(l);
    for (const l of [...type('DetailFait'), 'executeur_non_construit', 'colis_parti']) g.add(l);
    for (const l of ['fiche_regle_close', 'fiche_fiche_tenue']) g.add(l); // exceptionGeste(geste, `fiche_${conflit}`) : store/remboursements.ts IssueRattachement
    for (const l of type('EcartRenvoiMain')) g.add(`renvoi_main_non_conforme_${l}`); // exceptionGeste(geste, `renvoi_main_non_conforme_${ecart}`) (H13, fin)
    for (const m of actions.matchAll(/exceptionFiche\(f, ([^)]*)\)/g)) for (const l of litteraux(m[1]!)) f.add(l);
    for (const l of litteraux(/REFUS_RENDUS_A_UNE_PERSONNE[^=]*= new Set<RefusRemboursement>\(\[([^\]]*)\]/.exec(actions)![1]!)) f.add(l);
    return [...[...g].map((m) => `geste_${m}`), ...[...f].map((m) => `remboursement_${m}`)];
  };
  it('chaque motif a son libellé lisible, sans mot interne', () => {
    const tous = motifs();
    assert.ok(tous.length >= 40, String(tous.length));
    assert.deepEqual(tous.filter((m) => libelleMotif(m) === null), []);
    for (const m of tous) {
      const l = libelleMotif(m)!;
      assert.ok(lisible(l), `${m} : « ${l} »`);
      assert.doesNotMatch(l, /geste|ordercancel|refundcreate|ticket|F6|F7/i, m);
      assert.deepEqual(trouverMotsInterdits(l), [], m);
    }
  });
  it('textes neufs de la revue sans mot interdit (intro, retours, transporteur inconnu, suites d’annulation)', () => {
    const textes = [REMBOURSEMENT.intro, GESTE.transporteurInconnu, GESTE.ambiguOrderCancel, ...Object.values(REMBOURSEMENT.retours).map((r) => r.texte),
      ...Object.values(GESTE.faitAnnulationDe).map((f) => f('le 18/11')), ...Object.values(GESTE.etapesAnnulation.annulation), ...Object.values(GESTE.etapesAnnulation.remboursement)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

describe('statuts par entité', () => {
  it('chaque valeur du schéma a son libellé et sa famille', () => {
    const attendu = {
      envoi: STATUTS_ENVOI, brouillon: STATUTS_BROUILLON, ticket: STATUTS_TICKET, envoiManuel: STATUTS_ENVOI_MANUEL, dossier: ETATS_FIL, alerte: TYPES_ALERTE,
      campagne: STATUTS_CAMPAGNE,
    };
    for (const [entite, valeurs] of Object.entries(attendu)) {
      assert.deepEqual(Object.keys(STATUTS[entite as keyof typeof STATUTS]).sort(), [...valeurs].sort(), entite);
      for (const v of valeurs) assert.ok(lisible(statut(entite as keyof typeof STATUTS, v).libelle), `${entite}.${v}`);
    }
  });

  it('HUMAIN se lit « pris par l\'équipe » ; une valeur inconnue garde son code, en famille ombre', () => {
    assert.equal(statut('dossier', 'HUMAIN').libelle, 'pris par l\'équipe');
    assert.deepEqual(statut('envoi', 'inconnu'), { libelle: 'inconnu', famille: 'etat-ombre' });
  });

  it('le même code se lit selon l\'entité : « cree » est un brouillon prêt ou un ticket créé', () => {
    assert.equal(statut('brouillon', 'cree').libelle, 'brouillon prêt');
    assert.equal(statut('ticket', 'cree').libelle, 'créé');
    assert.equal(statut('envoi', 'envoye').libelle, 'envoyé');
    assert.equal(statut('envoiManuel', 'planifie').libelle, 'planifié');
  });
});

describe('campagnes', () => {
  it('chaque type a son libellé', () => {
    assert.deepEqual(Object.keys(TYPE_CAMPAGNE).sort(), [...TYPES_CAMPAGNE].sort());
    for (const t of Object.values(TYPE_CAMPAGNE)) assert.ok(lisible(t), t);
  });

  it('issue d\'une cible : connues et familles de préfixe en clair, le reste garde son code (jamais un libellé deviné)', () => {
    assert.deepEqual(issueCampagne(null), { libelle: 'à traiter', famille: 'etat-ombre' });
    assert.deepEqual(issueCampagne('a_traiter'), issueCampagne(null));
    assert.deepEqual(issueCampagne('decide_exception'), { libelle: 'décidé : exception', famille: 'etat-attention' });
    assert.deepEqual(issueCampagne('decide_flux_1_A2'), { libelle: 'décidé : suivi de colis', famille: 'etat-envoi' });
    assert.equal(issueCampagne('relance_refusee_reponse_deja_partie').libelle, 'relance refusée');
    assert.equal(issueCampagne('refus_arret_actif').famille, 'etat-echec');
    assert.equal(issueCampagne('manuel_envoye').libelle, 'message envoyé');
    // Chaque issue que produit lib/campagnes.ts (`manuel_${statut}`) a son libellé ; l'incertaine porte le nom de l'envoi manuel.
    for (const st of STATUTS_ENVOI_MANUEL) assert.ok(lisible(issueCampagne(`manuel_${st}`).libelle), st);
    assert.equal(issueCampagne('manuel_ambigu').libelle, statut('envoiManuel', 'ambigu').libelle);
    assert.equal(statut('envoiManuel', 'ambigu').libelle, 'issue incertaine');
    assert.equal(issueCampagne('manuel_envoi_refuse').libelle, 'manuel_envoi_refuse'); // motif d'exception, jamais une issue de cible
    assert.equal(issueCampagne('toString').libelle, 'toString');
  });
});

// Lot L16 : chaque catégorie de la vue (décisions et écartés), chaque exclusion et chaque raison d'écart a un libellé lisible, jamais son code.
import { CATEGORIES_VUE, EXCLUSIONS as EXCLUSIONS_L16 } from '../../store/categories.ts';
import { RAISONS_ECART } from '../../store/schema.ts';
import { LIBELLE_EXCLUSION, LIBELLE_RAISON_ECART, categorieAffichee } from './libelles.ts';
describe('catégories de la File (lot L16)', () => {
  it('chaque catégorie, exclusion et raison d\'écart a un libellé', () => {
    for (const c of CATEGORIES_VUE) assert.notEqual(categorieAffichee(c).libelle, c, c);
    for (const e of EXCLUSIONS_L16) assert.ok(LIBELLE_EXCLUSION[e], e);
    for (const r of RAISONS_ECART) assert.ok(LIBELLE_RAISON_ECART[r], r);
    assert.deepEqual(categorieAffichee('inconnue'), { libelle: 'inconnue', famille: 'etat-ombre' }, 'code brut, jamais un libellé deviné');
  });
});
