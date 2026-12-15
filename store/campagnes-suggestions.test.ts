// Campagnes SAV, suggestions (2026-12-15) : groupes de demandes ouvertes qui attendent la même chose, sur Postgres réel jetable. SEULEMENT si
// L9_TEST_DATABASE_URL pointe une base locale jetable et NEUVE : `createdb sugg_x`, puis
// L9_TEST_DATABASE_URL=postgres://<role>@localhost:5432/sugg_x node --test --test-concurrency=1 store/campagnes-suggestions.test.ts, puis `dropdb sugg_x`.
// Chaque groupe écarté l'est pour une raison de la clé ou de l'aperçu : clé absente ou hors des listes fermées (le lien élargirait la sélection),
// demande close, décision qui n'est plus une exception, sans demandeur, blocage « jamais deux réponses ».
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { MOTIFS_DU_GRAPHE } from '../core/route/graphe.ts';
import { apercuDe, depotSuggestionsReel, suggestions } from '../application/lib/campagnes.ts';
import { criteresDuGroupe, lireApercu, lireGroupesSuggeres } from './campagnes.ts';
import { clorePassage, demarrerPassage, hacherDemandeur, ouvrir } from './db.ts';
import { appliquerMigrations } from './migrer.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const URL_BASE = process.env.L9_TEST_DATABASE_URL; // base NEUVE propre à ce fichier, comme store/campagnes.test.ts (jamais la base partagée des autres suites)
const [M1, M2, M3, M4, M5, M6] = MOTIFS_DU_GRAPHE as [string, string, string, string, string, string];

describe('suggestions sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'L9_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let passage = 0;
  let n = 0;
  const maintenant = new Date();

  before(async () => {
    base = ouvrir(URL_BASE!);
    await appliquerMigrations(base.db);
    passage = await demarrerPassage(base.db, 'ombre', false);
    await clorePassage(base.db, passage, { statut: 'reussi', comptes: {} as never });
  });
  after(async () => { await base.fermer(); });

  // Un dossier ouvert (ou clos), son fil, sa dernière décision. `cliente` : demandeur (null : inconnu).
  async function demande(o: { flux: string | null; motif: string; route?: string; aujourdhui?: string; cliente?: string | null; clos?: boolean }): Promise<{ id: number; fil: string }> {
    const fil = (++n).toString(16).padStart(16, 'a');
    await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const hache = o.cliente === null ? null : hacherDemandeur(o.cliente ?? `cliente${n}@exemple.test`);
    const clos = o.clos ? new Date(maintenant.getTime() - 40 * 86_400_000).toISOString() : null;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, flux, etat, maj_le, clos_le)
      values (${hache}, ${o.flux}, 'AUTO', ${new Date(maintenant.getTime() - 3_600_000).toISOString()}::timestamptz, ${clos}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${fil})`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${fil}, ${`m${n}`}, ${`v-s${n}`}, ${o.route ?? 'exception'}, ${o.aujourdhui ?? 'exception'}, '[]'::jsonb, ${o.motif}, 'x', false, ${d!.id})`;
    return { id: d!.id as number, fil };
  }

  it('un groupe sain ressort ; clés absentes ou hors listes, demandes closes, plus en exception, sans demandeur, bloquées : écartés ; l\'aperçu a le dernier mot sur le nombre', async () => {
    for (let i = 0; i < 3; i++) await demande({ flux: 'flux_1', motif: M1 }); // G1 : 3 demandes saines
    for (let i = 0; i < 2; i++) await demande({ flux: 'flux_2', motif: M2 }); // G2 : deux saines et une troisième bloquée (envoi planifié) → 2
    const g2 = await demande({ flux: 'flux_2', motif: M2 });
    const [dec] = await base.sql`select id from decisions where fil_id = ${g2.fil}`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${passage}, ${dec!.id}, ${g2.fil}, 'x', 'T6', 'T6', '<e-sugg@exemple.test>', 'planifie')`;
    // Un second groupe où il ne reste qu'une demande saine : écarté (moins de deux) :
    const solo = await demande({ flux: 'flux_3', motif: M3 });
    const solo2 = await demande({ flux: 'flux_3', motif: M3 });
    const [dec2] = await base.sql`select id from decisions where fil_id = ${solo2.fil}`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${passage}, ${dec2!.id}, ${solo2.fil}, 'x', 'T6', 'T6', '<e-sugg2@exemple.test>', 'prevu')`;
    assert.ok(solo.id > 0);
    for (let i = 0; i < 3; i++) await demande({ flux: 'flux_1', motif: 'motif_historique_hors_graphe' }); // motif hors liste : le lien serait refusé
    for (let i = 0; i < 3; i++) await demande({ flux: null, motif: M4 }); // flux absent : un lien « tous les flux » élargirait
    for (let i = 0; i < 3; i++) await demande({ flux: 'flux_1', motif: M5, clos: true }); // closes
    for (let i = 0; i < 3; i++) await demande({ flux: 'flux_1', motif: M6, aujourdhui: 'flux_1_A2' }); // plus une exception aujourd'hui
    for (let i = 0; i < 3; i++) await demande({ flux: 'flux_4', motif: M4, cliente: null }); // sans demandeur

    const groupes = await lireGroupesSuggeres(base.db, maintenant);
    const cle = (g: { flux: string; motif: string }) => `${g.flux}/${g.motif}`;
    assert.deepEqual(groupes.map((g) => [cle(g), g.nombre]), [[`flux_1/${M1}`, 3], [`flux_2/${M2}`, 2]]);
    assert.ok(groupes.every((g) => g.route === 'exception'));

    // Le nombre affiché est celui de l'aperçu rejoué avec les critères du lien.
    const s = await suggestions(depotSuggestionsReel(base.db), maintenant);
    assert.deepEqual(s.map((x) => [x.criteres.flux, x.criteres.motif, x.cibles]), [['flux_1', M1, 3], ['flux_2', M2, 2]]);
    for (const x of s) assert.equal(apercuDe(await lireApercu(base.db, x.criteres, maintenant)).cibles.length, x.cibles);
    assert.deepEqual(s[0]!.criteres, criteresDuGroupe({ flux: 'flux_1', route: 'exception', motif: M1 }));
  });

  it('une cliente qui a deux demandes dans le groupe : le SQL en compte trois, l\'aperçu deux cibles : la suggestion affiche deux', async () => {
    const cliente = 'doublon@exemple.test';
    await demande({ flux: 'flux_4', motif: M2, cliente });
    await demande({ flux: 'flux_4', motif: M2, cliente });
    await demande({ flux: 'flux_4', motif: M2 });
    const g = (await lireGroupesSuggeres(base.db, maintenant)).find((x) => x.flux === 'flux_4' && x.motif === M2)!;
    assert.equal(g.nombre, 3);
    const s = (await suggestions(depotSuggestionsReel(base.db), maintenant)).find((x) => x.criteres.flux === 'flux_4')!;
    assert.equal(s.cibles, 2);
  });

  it('une réponse en cours sur un AUTRE fil du même dossier exclut la demande du groupe (jamais deux réponses par dossier)', async () => {
    await demande({ flux: 'flux_3', motif: M6 });
    await demande({ flux: 'flux_3', motif: M6 });
    const d = await demande({ flux: 'flux_3', motif: M6 });
    const autre = (++n).toString(16).padStart(16, 'a');
    await base.sql`insert into fils (id, etat) values (${autre}, 'AUTO')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d.id}, ${autre})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${passage}, ${autre}, 'ancien', ${`v-s${n}`}, 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'x', 'x', false, ${d.id}, now() - interval '2 days') returning id`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id)
      values (${passage}, ${x!.id}, ${autre}, 'x', 'T6', 'T6', '<e-sugg3@exemple.test>', 'planifie', ${d.id})`;
    const lignes = apercuDe(await lireApercu(base.db, criteresDuGroupe({ flux: 'flux_3', route: 'exception', motif: M6 }), maintenant));
    assert.deepEqual(lignes.lignes.map((l) => l.exclusion).sort(), ['reponse_en_cours_autre_fil', null, null].sort(), 'l\'aperçu l\'exclut');
    const g = (await lireGroupesSuggeres(base.db, maintenant)).find((y) => y.flux === 'flux_3' && y.motif === M6)!;
    assert.equal(g.nombre, 2, 'le SQL aussi : mêmes blocages que l\'aperçu');
  });
});
