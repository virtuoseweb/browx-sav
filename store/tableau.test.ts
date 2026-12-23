import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import { ROUTES } from '../core/route/types.ts';
import type { CodeMessage } from '../core/route/types.ts';
import { FLUX, estVersionRejeu, fluxDeDecision, reglagesDeLignes, requeteReglagesAvantEcriture } from './db.ts';
import type { Db } from './db.ts';
import { JOURS_CLOTURE_DOSSIER } from './dossiers.ts';
import {
  CLE_ENVOI_ACTIF_LUE, CLE_INTERRUPTEUR_LUE, CODES_MESSAGE, MOTIF_VERSION_REJEU, SANS_FILTRE, conditionsFile, debutDePeriode, dossiersOuverts, jourDeParis,
  partiesDuFlux, reglagesDeLignesLues, requeteAlertes, requeteComptesAlertes, requeteComptesEnvois, requeteComptesExceptions, requeteDecisionsDuPassage,
  requeteDecisionsParRoute, requeteExceptions, requeteFile, requetePassages, requetePassagesEntre, requeteReglagesLus,
} from './tableau.ts';

// postgres() est paresseux : aucune socket ne s'ouvre sans requête. On ne fait que lire le SQL construit (la preuve sur Postgres est
// jouée sur une base locale jetable, hors suite : voir le rapport du lot).
const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
const JOUR = 86_400_000;
const maintenant = new Date('2026-11-12T10:00:00Z');

describe('périodes', () => {
  it('jour de Paris : de minuit à minuit, heure d\'hiver et jour du changement d\'heure', () => {
    assert.deepEqual(jourDeParis(new Date('2026-11-12T10:00:00Z')), { debut: new Date('2026-11-11T23:00:00Z'), fin: new Date('2026-11-12T23:00:00Z') });
    assert.deepEqual(jourDeParis(new Date('2026-11-11T23:30:00Z')), { debut: new Date('2026-11-11T23:00:00Z'), fin: new Date('2026-11-12T23:00:00Z') }, '0 h 30 à Paris');
    const ete = jourDeParis(new Date('2026-03-29T12:00:00Z'));
    assert.equal(ete.fin.getTime() - ete.debut.getTime(), 23 * 3_600_000, 'passage à l\'heure d\'été : 23 h');
  });

  it('7 et 30 jours glissants, jour de Paris, ou depuis toujours', () => {
    assert.deepEqual(debutDePeriode('7j', maintenant), new Date(maintenant.getTime() - 7 * JOUR));
    assert.deepEqual(debutDePeriode('30j', maintenant), new Date(maintenant.getTime() - 30 * JOUR));
    assert.deepEqual(debutDePeriode('jour', maintenant), new Date('2026-11-11T23:00:00Z'));
    assert.equal(debutDePeriode('tout', maintenant), null);
  });
});

describe('rejeu', () => {
  it('le motif LIKE vient du suffixe du moteur et reconnaît les mêmes versions qu\'estVersionRejeu', () => {
    assert.equal(MOTIF_VERSION_REJEU, '%-rejeu');
    const like = new RegExp(`^.*${MOTIF_VERSION_REJEU.slice(1).replace(/\\(.)/g, '$1')}$`);
    for (const v of ['2026-11-11-rejeu', 'v1-rejeu', 'v1', 'rejeu-v1', 'v1-rejeux']) assert.equal(like.test(v), estVersionRejeu(v), v);
  });

  it('passages : hors rejeu, les plus récents d\'abord, page par clé primaire', () => {
    const q = requetePassages(db, 120, 50).toSQL();
    assert.match(q.sql, /^select "id", "debut", "fin", "statut", "mode", "planifie", "comptes", "erreur" from "passages"/);
    assert.match(q.sql, /where \("passages"\."comptes"->>'rejeu' is null and "passages"\."id" < \$1\) order by "passages"\."id" desc limit \$2$/);
    assert.deepEqual(q.params, [120, 50]);
    assert.doesNotMatch(requetePassages(db, null, 50).toSQL().sql, /"id" </, 'première page : pas de borne');
    const j = requetePassagesEntre(db, new Date('2026-11-11T23:00:00Z'), new Date('2026-11-12T23:00:00Z')).toSQL();
    assert.match(j.sql, /where \("passages"\."comptes"->>'rejeu' is null and "passages"\."debut" >= \$1 and "passages"\."debut" < \$2\)/);
    // Synthèse : sans les passages manuels (comptes->>manuels_seulement, posé à l'ouverture) ; la liste complète les garde.
    // Lot L7a : ni les passages fil (comptes->>fil_seulement).
    // Lot L9 : ni les passages campagne (comptes->>campagne_seulement).
    assert.match(requetePassages(db, null, 1, true).toSQL().sql, /where \("passages"\."comptes"->>'rejeu' is null and "passages"\."comptes"->>'manuels_seulement' is null and "passages"\."comptes"->>'fil_seulement' is null and "passages"\."comptes"->>'campagne_seulement' is null\)/);
    assert.match(requetePassagesEntre(db, new Date('2026-11-11T23:00:00Z'), new Date('2026-11-12T23:00:00Z'), true).toSQL().sql, /"comptes"->>'campagne_seulement' is null and "passages"\."debut" >= /);
    assert.doesNotMatch(requetePassages(db, null, 1).toSQL().sql, /manuels_seulement/);
  });

  it('décisions de la file : jamais un rejeu ; celles d\'un passage : toutes', () => {
    assert.match(requeteFile(db, SANS_FILTRE, null, 50).toSQL().sql, /not "decisions"\."version_routeur" like \$1/);
    assert.equal(requeteFile(db, SANS_FILTRE, null, 50).toSQL().params[0], '%-rejeu');
    const p = requeteDecisionsDuPassage(db, 7, 120, 50).toSQL();
    assert.match(p.sql, /where \("decisions"\."passage_id" = \$1 and "decisions"\."id" > \$2\) order by "decisions"\."id" limit \$3$/);
    assert.deepEqual(p.params, [7, 120, 50]);
    assert.doesNotMatch(p.sql, /rejeu/);
    assert.match(requeteDecisionsDuPassage(db, 7, null, 50).toSQL().sql, /where "decisions"\."passage_id" = \$1 order by "decisions"\."id" limit \$2$/, 'première page : pas de borne');
  });
});

describe('flux d\'une décision', () => {
  // Évalue en JS le prédicat que conditionFlux traduit en SQL, sur toutes les routes et tous les codes (et sans code).
  const dans = (flux: string, route: string, code: CodeMessage | null): boolean => {
    const { routes, parCode } = partiesDuFlux(flux);
    return (routes as string[]).includes(route) || parCode.some((x) => x.route === route && code !== null && x.codes.includes(code));
  };

  it('concorde avec fluxDeDecision du moteur pour chaque route, chaque code et chaque flux', () => {
    for (const f of FLUX)
      for (const r of ROUTES)
        for (const c of [...CODES_MESSAGE, null]) assert.equal(dans(f, r, c), fluxDeDecision({ route: r, codeMessage: c }) === f, `${f} ${r} ${c}`);
  });

  it('modele_brow_x passe par le code (T6 au flux 4, T9 à precision) ; exception et aucune_action n\'ont pas de flux', () => {
    assert.deepEqual(partiesDuFlux('flux_4'), { routes: ['flux_4'], parCode: [{ route: 'modele_brow_x', codes: ['T6', 'T7', 'T8'] }] });
    assert.deepEqual(partiesDuFlux('precision'), { routes: [], parCode: [{ route: 'modele_brow_x', codes: ['T9'] }] });
    assert.deepEqual(partiesDuFlux('flux_1').routes, ['flux_1_A2', 'flux_1_C']);
  });

  it('SQL : route du flux, ou modele_brow_x avec un code du flux ; flux inconnu refusé', () => {
    const q = requeteFile(db, { ...SANS_FILTRE, flux: 'flux_4' }, null, 50).toSQL();
    assert.match(q.sql, /\("decisions"\."route" in \(\$2\) or \("decisions"\."route" = \$3 and "decisions"\."code_message" in \(\$4, \$5, \$6\)\)\)/);
    assert.deepEqual(q.params.slice(1, 6), ['flux_4', 'modele_brow_x', 'T6', 'T7', 'T8']);
    assert.throws(() => conditionsFile({ ...SANS_FILTRE, flux: 'flux_9' }), /flux inconnu/);
  });
});

describe('file et exceptions', () => {
  // Une décision redécidée garde son id et prend decide_le = now() (requeteDecision, store/db.ts) : l'ordre est celui de decide_le, l'id ne
  // fait que départager. Le curseur est l'id de la dernière ligne ; sa clé de tri est relue en base, à la microseconde, jamais dans l'URL.
  it('file : tous les filtres, dernier envoi en sous-requête (une ligne par décision), plus récentes d\'abord par decide_le, curseur relu en base', () => {
    const depuis = new Date('2026-11-05T10:00:00Z');
    const q = requeteFile(db, { depuis, flux: null, route: 'flux_1_C', exception: true, urgente: true }, 300, 50).toSQL();
    assert.match(q.sql, /\(select "envois"\."statut" from "envois" where "envois"\."decision_id" = "decisions"\."id" order by "envois"\."id" desc limit 1\)/);
    assert.match(q.sql, /\(\(not "decisions"\."version_routeur" like \$1 and "decisions"\."decide_le" >= \$2 and "decisions"\."route" = \$3 and "decisions"\."route_aujourdhui" = \$4 and "decisions"\."urgente" = \$5\) and \("decisions"\."decide_le", "decisions"\."id"\) < \(select "c"\."decide_le", "c"\."id" from "decisions" "c" where "c"\."id" = \$6\)\) order by "decisions"\."decide_le" desc, "decisions"\."id" desc limit \$7$/);
    assert.deepEqual(q.params.slice(2), ['flux_1_C', 'exception', true, 300, 50]);
    assert.doesNotMatch(q.sql, / join /, 'aucune jointure : jamais une décision en double');
  });

  it('exceptions : route du jour, urgentes d\'abord puis les plus récentes par decide_le, curseur relu en base (onglet « toutes » : sans le filtre des traitées)', () => {
    const q = requeteExceptions(db, new Date('2026-11-05T10:00:00Z'), 40, 50, 'toutes').toSQL();
    assert.match(q.sql, /"decisions"\."route_aujourdhui" = \$3\) and \("decisions"\."urgente", "decisions"\."decide_le", "decisions"\."id"\) < \(select "c"\."urgente", "c"\."decide_le", "c"\."id" from "decisions" "c" where "c"\."id" = \$4\)\) order by "decisions"\."urgente" desc, "decisions"\."decide_le" desc, "decisions"\."id" desc limit \$5$/);
    assert.deepEqual(q.params.slice(2), ['exception', 40, 50]);
    assert.doesNotMatch(q.sql, /not exists/, 'toutes : les traitées restent');
  });

  // Lot L11 : « à traiter » = ni suite dérivée (envoi ou message manuel du dossier, postérieur, hors annulé et échec), ni marque valable.
  it('exceptions à traiter : la suite dérivée (envois et envois manuels du dossier, heure coalesce(envoye_le, cree_le), strictement postérieure à la première lecture du message, hors annulé et échec) et la marque valable', () => {
    const q = requeteExceptions(db, null, null, 50, 'a_traiter').toSQL();
    for (const t of ['envois', 'envois_manuels']) {
      const re = new RegExp(`exists \\(select 1 from "${t}" where "${t}"\\."dossier_id" = "decisions"\\."dossier_id" and date_trunc\\('milliseconds', coalesce\\("${t}"\\."envoye_le", "${t}"\\."cree_le"\\)\\) > date_trunc\\('milliseconds', coalesce\\(\\(select min\\("dpl"\\."decide_le"\\) from "decisions" "dpl" where "dpl"\\."message_gmail" = "decisions"\\."message_gmail" and "dpl"\\."dossier_id" = "decisions"\\."dossier_id" and "dpl"\\."version_routeur" not like '[^']+'\\), "decisions"\\."decide_le"\\)\\) and "${t}"\\."statut" not in \\('annule', 'echec'\\)\\)`);
      assert.match(q.sql, re, t);
    }
    assert.match(q.sql, /not exists \(select 1 from "exceptions_traitees" where "exceptions_traitees"\."decision_id" = "decisions"\."id" and "exceptions_traitees"\."traitee_le" >= "decisions"\."decide_le"\)/);
    assert.match(q.sql, /\(select "exceptions_traitees"\."traitee_par" from "exceptions_traitees"/);
  });

  it('le compte des exceptions a la même clause que leur liste « à traiter » (pastille du menu, carte du tableau de bord, onglet par défaut)', () => {
    const depuis = new Date('2026-11-05T10:00:00Z');
    const clause = (s: string) => s.slice(s.indexOf(' from "decisions" where '));
    const compte = requeteComptesExceptions(db, depuis).toSQL();
    const liste = requeteExceptions(db, depuis, null, 50, 'a_traiter').toSQL();
    assert.equal(clause(compte.sql), clause(liste.sql).replace(/ order by .*$/, ''));
    assert.match(compte.sql, /^select count\(\*\), count\(\*\) filter \(where "decisions"\."urgente"\) from "decisions"/);
    assert.match(compte.sql, /not exists \(select 1 from "exceptions_traitees"/);
  });

  it('décisions du jour par route, hors rejeu', () => {
    const q = requeteDecisionsParRoute(db, new Date('2026-11-11T23:00:00Z'), new Date('2026-11-12T23:00:00Z')).toSQL();
    assert.match(q.sql, /^select "route", count\(\*\) from "decisions" where \(not "decisions"\."version_routeur" like \$1 and "decisions"\."decide_le" >= \$2 and "decisions"\."decide_le" < \$3\) group by "decisions"\."route"/);
  });
});

describe('envois et alertes', () => {
  it('envois : planifiés en attente, partis dans la fenêtre (bornes typées, pas de Date en SQL brut)', () => {
    const q = requeteComptesEnvois(db, new Date('2026-11-11T23:00:00Z'), new Date('2026-11-12T23:00:00Z')).toSQL();
    assert.match(q.sql, /count\(\*\) filter \(where "envois"\."statut" = 'planifie'\), count\(\*\) filter \(where "envois"\."statut" = 'envoye'\) from "envois"/);
    assert.match(q.sql, /where \("envois"\."statut" = \$1 or \("envois"\."statut" = \$2 and "envois"\."envoye_le" >= \$3 and "envois"\."envoye_le" < \$4\)\)$/);
    assert.deepEqual(q.params.slice(0, 2), ['planifie', 'envoye']);
  });

  it('alertes : non acquittées au choix, plus récentes d\'abord, page par id ; compte des non acquittées', () => {
    const q = requeteAlertes(db, true, 9, 50).toSQL();
    assert.match(q.sql, /^select "id", "type", "flux", "detail", "cree_le", "envoyee_le", "acquittee_le", "acquittee_par" from "alertes" where \("alertes"\."acquittee_le" is null and "alertes"\."id" < \$1\) order by "alertes"\."id" desc limit \$2$/);
    assert.doesNotMatch(requeteAlertes(db, false, null, 50).toSQL().sql, / where /);
    assert.match(requeteComptesAlertes(db).toSQL().sql, /from "alertes" where "alertes"\."acquittee_le" is null$/);
  });
});

describe('dossiers ouverts', () => {
  // Faux exécuteur : rend les lignes « clos_le is null » que la base rendrait ; seule estClos (store/dossiers.ts) tranche.
  const base = (majLe: Date[]): Pick<Db, 'select'> => ({
    select: () => ({ from: () => ({ where: async () => majLe.map((m, i) => ({ id: i + 1, demandeurHache: null, commande: null, flux: null, etat: 'NOUVEAU', ouvertLe: m, majLe: m, closLe: null })) }) }),
  }) as unknown as Pick<Db, 'select'>;

  it('un dossier sans message depuis 30 jours pile est clos (règle d\'estClos), une milliseconde de moins le laisse ouvert', async () => {
    const limite = maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR;
    assert.equal(await dossiersOuverts(base([new Date(limite), new Date(limite + 1), maintenant]), maintenant), 2);
    assert.equal(await dossiersOuverts(base([]), maintenant), 0);
  });
});

describe('réglages en lecture', () => {
  it('les clés lues sont celles du moteur', () => {
    assert.equal(reglagesDeLignes('flux_1', [{ cle: CLE_INTERRUPTEUR_LUE, valeur: 'oui' }]).arret, true);
    assert.equal(reglagesDeLignes('flux_1', [{ cle: CLE_ENVOI_ACTIF_LUE, valeur: 'oui' }]).envoiActif, true);
    assert.deepEqual(requeteReglagesAvantEcriture(db, FLUX[0]!).toSQL().params.slice(0, 2), [CLE_INTERRUPTEUR_LUE, CLE_ENVOI_ACTIF_LUE]);
  });

  it('absent : position sûre (aucun arrêt demandé, envoi coupé, flux en ombre, disjoncteur fermé)', () => {
    const r = reglagesDeLignesLues([]);
    assert.deepEqual(r.arret, { valeur: false });
    assert.deepEqual(r.envoiActif, { valeur: false });
    assert.deepEqual(r.flux.map((f) => f.flux), FLUX);
    for (const f of r.flux) assert.deepEqual([f.mode, f.disjoncteur], [{ valeur: 'ombre' }, { valeur: 'ferme' }]);
  });

  it('valeurs posées : lues comme le moteur les lit', () => {
    const r = reglagesDeLignesLues([
      { cle: 'interrupteur_arret', valeur: 'oui' }, { cle: 'envoi_actif', valeur: 'oui' }, { cle: 'mode_flux_1', valeur: 'envoi' },
      { cle: 'disjoncteur_flux_4', valeur: 'ouvert' },
    ]);
    assert.deepEqual([r.arret, r.envoiActif], [{ valeur: true }, { valeur: true }]);
    assert.deepEqual(r.flux.find((f) => f.flux === 'flux_1')!.mode, { valeur: 'envoi' });
    assert.deepEqual(r.flux.find((f) => f.flux === 'flux_4')!.disjoncteur, { valeur: 'ouvert' });
  });

  it('valeur inconnue : illisible sur ce réglage seul, jamais une position supposée', () => {
    const r = reglagesDeLignesLues([{ cle: 'envoi_actif', valeur: 'peut-etre' }, { cle: 'mode_flux_2', valeur: 'turbo' }, { cle: 'disjoncteur_flux_3', valeur: '?' }]);
    assert.deepEqual(r.envoiActif, { illisible: 'envoi_actif : valeur inconnue' });
    assert.deepEqual(r.arret, { valeur: false });
    assert.deepEqual(r.flux.find((f) => f.flux === 'flux_2')!.mode, { illisible: 'mode_flux_2 : valeur inconnue' });
    assert.deepEqual(r.flux.find((f) => f.flux === 'flux_3')!.disjoncteur, { illisible: 'disjoncteur_flux_3 : valeur inconnue' });
    assert.deepEqual(r.flux.find((f) => f.flux === 'flux_1')!.mode, { valeur: 'ombre' });
  });

  it('une seule requête pour l\'interrupteur, envoi_actif, les modes et les disjoncteurs', () => {
    const q = requeteReglagesLus(db).toSQL();
    assert.equal(q.sql.match(/ union /g)?.length, 2);
    for (const cle of [CLE_INTERRUPTEUR_LUE, CLE_ENVOI_ACTIF_LUE, ...FLUX.map((f) => `mode_${f}`), ...FLUX.map((f) => `disjoncteur_${f}`)]) assert.ok(q.params.includes(cle), cle);
  });
});

describe('filtre par intention : la lecture du texte d\'une pièce non demandée n\'est pas un sujet', () => {
  it('le filtre exclut le motif piece_jointe_inattendue (le texte de ces fils est lu pour la mesure seulement)', () => {
    const c = conditionsFile({ ...SANS_FILTRE, intention: 'suivi_colis' });
    const { sql: texte, params } = new PgDialect().sqlToQuery(c!);
    assert.match(texte, /"motif" <> \$\d+/);
    assert.ok(params.includes('piece_jointe_inattendue'));
    assert.ok(!/<>/.test(new PgDialect().sqlToQuery(conditionsFile({ ...SANS_FILTRE })!).sql), 'témoin : sans filtre d\'intention, aucune exclusion de motif');
  });
});
