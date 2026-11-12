// L'en-tête du dossier (exceptionATraiter, lib/conversation.ts, sur la chronologie du vrai lecteur), la liste « à traiter » et le compte des exceptions
// (store/tableau.ts, SQL) disent la même chose (lot L11) : comparés sur une vraie base Postgres, un cas par écart de règle. Joué seulement quand
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { requeteComptesExceptions, requeteExceptions } from '../../store/tableau.ts';
import { marqueDeLaDecision, marquerTraitee } from '../../store/traitement.ts';
import { dossier, lecteurSql } from '../../store/vue-client.ts';
import { exceptionsATraiter } from './conversation.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-11-12T08:00:00.000Z');
const apres = (ms: number) => new Date(T0.getTime() + ms);

type Effet = { type: 'envoi' | 'manuel'; statut: string; envoyeMs: number | null; creeMs: number; autreDossier?: boolean };
const CAS: { nom: string; effets: Effet[]; attendu: boolean; marque?: 'valable' | 'ancienne' }[] = [
  { nom: 'aucun effet', effets: [], attendu: true },
  { nom: 'envoi envoyé après', effets: [{ type: 'envoi', statut: 'envoye', envoyeMs: 1000, creeMs: 500 }], attendu: false },
  { nom: 'envoi planifié après (compte : une suite prévue)', effets: [{ type: 'envoi', statut: 'planifie', envoyeMs: null, creeMs: 1000 }], attendu: false },
  { nom: 'envoi ambigu après (compte)', effets: [{ type: 'envoi', statut: 'ambigu', envoyeMs: null, creeMs: 1000 }], attendu: false },
  { nom: 'envoi annulé après', effets: [{ type: 'envoi', statut: 'annule', envoyeMs: null, creeMs: 1000 }], attendu: true },
  { nom: 'envoi en échec après', effets: [{ type: 'envoi', statut: 'echec', envoyeMs: null, creeMs: 1000 }], attendu: true },
  { nom: 'envoi à la même milliseconde que la décision (strictement postérieur)', effets: [{ type: 'envoi', statut: 'envoye', envoyeMs: 0, creeMs: 0 }], attendu: true },
  { nom: 'envoi avant la décision', effets: [{ type: 'envoi', statut: 'envoye', envoyeMs: -5000, creeMs: -6000 }], attendu: true },
  { nom: 'envoi sans envoye_le : l\'heure de création fait foi (après)', effets: [{ type: 'envoi', statut: 'envoye', envoyeMs: null, creeMs: 2000 }], attendu: false },
  { nom: 'envoi créé avant mais envoyé après : l\'heure d\'envoi fait foi', effets: [{ type: 'envoi', statut: 'envoye', envoyeMs: 3000, creeMs: -3000 }], attendu: false },
  { nom: 'envoi d\'un autre dossier après', effets: [{ type: 'envoi', statut: 'envoye', envoyeMs: 1000, creeMs: 500, autreDossier: true }], attendu: true },
  { nom: 'message manuel planifié après', effets: [{ type: 'manuel', statut: 'planifie', envoyeMs: null, creeMs: 1000 }], attendu: false },
  { nom: 'message manuel envoyé après', effets: [{ type: 'manuel', statut: 'envoye', envoyeMs: 1000, creeMs: 500 }], attendu: false },
  { nom: 'message manuel incertain après (compte)', effets: [{ type: 'manuel', statut: 'ambigu', envoyeMs: null, creeMs: 1000 }], attendu: false },
  { nom: 'message manuel annulé après', effets: [{ type: 'manuel', statut: 'annule', envoyeMs: null, creeMs: 1000 }], attendu: true },
  { nom: 'message manuel en échec après', effets: [{ type: 'manuel', statut: 'echec', envoyeMs: null, creeMs: 1000 }], attendu: true },
  { nom: 'un annulé puis un manuel envoyé', effets: [{ type: 'envoi', statut: 'annule', envoyeMs: null, creeMs: 1000 }, { type: 'manuel', statut: 'envoye', envoyeMs: 2000, creeMs: 1500 }], attendu: false },
  { nom: 'geste « Marquer traitée » valable', effets: [], attendu: false, marque: 'valable' },
  { nom: 'marque antérieure à une redécision', effets: [], attendu: true, marque: 'ancienne' },
];

// L'en-tête dit « à traiter » pour cette décision : elle figure dans exceptionsATraiter (chronologie du vrai lecteur) et sa marque n'est pas valable.
async function enTete(chronologie: Parameters<typeof exceptionsATraiter>[0], decisionId: number): Promise<boolean> {
  const x = exceptionsATraiter(chronologie).find((e) => e.id === decisionId);
  return x !== undefined && (await marqueDeLaDecision(base.db, x.id)) === null;
}

let base: Base;
describe('exceptions : en-tête du dossier, liste et compteurs disent la même chose', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  const ids = new Map<string, { decisionId: number; dossierId: number }>();

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: T0, fin: T0, comptes: {} }).returning();
    const [autre] = await db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: T0, majLe: T0 }).returning();
    let n = 0;
    for (const c of CAS) {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: T0, majLe: T0 }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      const [dec] = await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-${n}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
        motif: 'formulaire_non_conforme', regle: '§4', urgente: n % 2 === 0, dossierId: d!.id, decideLe: T0,
      }).returning();
      ids.set(c.nom, { decisionId: dec!.id, dossierId: d!.id });
      let e = 0;
      for (const f of c.effets) {
        e += 1;
        const dossierId = f.autreDossier ? autre!.id : d!.id;
        const temps = { creeLe: apres(f.creeMs), envoyeLe: f.envoyeMs === null ? null : apres(f.envoyeMs) };
        if (f.type === 'envoi') {
          await db.insert(s.envois).values({
            passageId: p!.id, decisionId: dec!.id, filId, messageGmail: `m-${n}`, codeMessage: 'T1', modele: 'client-colisee-en-attente', messageId: `<l11-${n}-${e}@example.test>`,
            statut: f.statut as 'envoye', dossierId, ...temps,
          });
        } else {
          await db.insert(s.envoisManuels).values({
            filId, dossierId, auteur: 'equipe@example.test', messageGmail: `m-${n}`, demandeurHache: 'h', empreinte: 'e', messageId: `<l11m-${n}-${e}@example.test>`,
            statut: f.statut as 'envoye', ...temps,
          });
        }
      }
      if (c.marque === 'valable') await marquerTraitee(db, { auteur: 'equipe@example.test', decisionId: dec!.id });
      if (c.marque === 'ancienne') {
        await marquerTraitee(db, { auteur: 'equipe@example.test', decisionId: dec!.id });
        await db.update(s.decisions).set({ decideLe: new Date(Date.now() + 3_600_000) }).where(eq(s.decisions.id, dec!.id)); // redécidée après la marque
      }
    }
  });
  after(async () => { await base?.fermer(); });

  it('chaque cas : l\'en-tête du dossier (chronologie du vrai lecteur + marque), la liste « à traiter » et la valeur attendue concordent ; le compte égale la liste', async () => {
    const liste = new Set((await requeteExceptions(base.db, null, null, 200, 'a_traiter')).map((l) => l.id));
    const toutes = new Set((await requeteExceptions(base.db, null, null, 200, 'toutes')).map((l) => l.id));
    for (const c of CAS) {
      const { decisionId, dossierId } = ids.get(c.nom)!;
      const vue = await dossier(lecteurSql(base.db), dossierId);
      const enTeteATraiter = await enTete(vue!.chronologie, decisionId);
      assert.equal(liste.has(decisionId), c.attendu, `liste : ${c.nom}`);
      assert.equal(enTeteATraiter, c.attendu, `en-tête : ${c.nom}`);
      assert.equal(toutes.has(decisionId), true, `toutes garde tout : ${c.nom}`);
    }
    const [total] = await requeteComptesExceptions(base.db, new Date(0));
    assert.equal(total!.total, liste.size);
    assert.equal(total!.total, CAS.filter((c) => c.attendu).length);
    assert.equal(total!.urgentes, (await requeteExceptions(base.db, null, null, 200, 'a_traiter')).filter((l) => l.urgente).length);
  });

  it('« toutes » dit pourquoi : reponseEnvoyee pour une suite dérivée, traiteePar pour le geste, ni l\'un ni l\'autre pour une exception à traiter', async () => {
    const lignes = new Map((await requeteExceptions(base.db, null, null, 200, 'toutes')).map((l) => [l.id, l]));
    const de = (nom: string) => lignes.get(ids.get(nom)!.decisionId)!;
    assert.equal(de('envoi envoyé après').reponseEnvoyee, true);
    assert.equal(de('message manuel planifié après').reponseEnvoyee, true);
    assert.equal(de('aucun effet').reponseEnvoyee, false);
    assert.equal(de('envoi annulé après').reponseEnvoyee, false);
    assert.equal(de('geste « Marquer traitée » valable').traiteePar, 'equipe@example.test');
    assert.equal(de('geste « Marquer traitée » valable').reponseEnvoyee, false);
    assert.equal(de('marque antérieure à une redécision').traiteePar, null);
  });

  it('un envoi créé dans la même milliseconde que la décision, quelques microsecondes après : ni suite pour la liste, ni pour l\'en-tête (les deux comparent à la milliseconde)', async () => {
    const [p] = await base.db.select().from(s.passages).limit(1);
    await base.db.insert(s.fils).values({ id: 'fil-us', etat: 'AUTO' });
    const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: T0, majLe: T0 }).returning();
    await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: 'fil-us' });
    const [dec] = await base.db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-us', messageGmail: 'm-us', versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
      motif: 'formulaire_non_conforme', regle: '§4', urgente: false, dossierId: d!.id, decideLe: apres(10 * 60_000),
    }).returning();
    const [e] = await base.db.insert(s.envois).values({
      passageId: p!.id, decisionId: dec!.id, filId: 'fil-us', messageGmail: 'm-us', codeMessage: 'T1', modele: 'client-colisee-en-attente', messageId: '<us@example.test>',
      statut: 'envoye', dossierId: d!.id, creeLe: apres(10 * 60_000), envoyeLe: apres(10 * 60_000),
    }).returning();
    await base.sql`update envois set envoye_le = envoye_le + interval '500 microseconds', cree_le = cree_le + interval '500 microseconds' where id = ${e!.id}`;
    const liste = (await requeteExceptions(base.db, null, null, 500, 'a_traiter')).map((l) => l.id);
    const chrono = (await dossier(lecteurSql(base.db), d!.id))!.chronologie;
    assert.equal(await enTete(chrono, dec!.id), liste.includes(dec!.id));
    assert.equal(liste.includes(dec!.id), true, 'même milliseconde : pas de suite');
  });

  // Plusieurs décisions par dossier : une ligne de scénario par décision (route, route du jour, minutes après T0, suite éventuelle). L'en-tête, la liste
  // et le compteur doivent dire la même chose pour CHAQUE décision, pas seulement la dernière.
  type Dec = { route: string; jour: string; min: number; urgente?: boolean; suiteApresMin?: number };
  const SCENARIOS: { nom: string; decisions: Dec[] }[] = [
    { nom: 'deux exceptions sans réponse', decisions: [{ route: 'exception', jour: 'exception', min: 1 }, { route: 'exception', jour: 'exception', min: 2, urgente: true }] },
    { nom: 'exception puis aucune_action (un merci)', decisions: [{ route: 'exception', jour: 'exception', min: 1 }, { route: 'aucune_action', jour: 'aucune_action', min: 2 }] },
    { nom: 'clôture silencieuse (route aucune_action, du jour exception)', decisions: [{ route: 'aucune_action', jour: 'exception', min: 1 }] },
    { nom: 'décision bloquée T2 (route flux_1_C, du jour exception)', decisions: [{ route: 'flux_1_C', jour: 'exception', min: 1 }] },
    { nom: 'une réponse entre deux exceptions ne retire que la première', decisions: [{ route: 'exception', jour: 'exception', min: 1, suiteApresMin: 2 }, { route: 'exception', jour: 'exception', min: 3 }] },
    { nom: 'route d\'origine exception mais du jour flux_1_A2', decisions: [{ route: 'exception', jour: 'flux_1_A2', min: 1 }] },
  ];

  it('plusieurs décisions par dossier : en-tête, liste et compteur concordent décision par décision (autant d\'entrées dans l\'en-tête que de lignes dans la liste)', async () => {
    const [p] = await base.db.select().from(s.passages).limit(1);
    const avant = (await requeteComptesExceptions(base.db, new Date(0)))[0]!.total;
    const attendus = new Map<string, number[]>();
    let k = 0;
    for (const sc of SCENARIOS) {
      const filId = `fil-sc-${sc.nom}`;
      await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: T0, majLe: T0 }).returning();
      await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      const ids: number[] = [];
      for (const x of sc.decisions) {
        k += 1;
        const [dec] = await base.db.insert(s.decisions).values({
          passageId: p!.id, filId, messageGmail: `m-sc-${k}`, versionRouteur: 'v-test', route: x.route as 'exception', routeAujourdhui: x.jour as 'exception', codeMessage: x.route === 'flux_1_C' ? 'T2' : null,
          actions: [], motif: 'formulaire_non_conforme', regle: '§4', urgente: x.urgente ?? false, dossierId: d!.id, decideLe: apres(x.min * 60_000),
        }).returning();
        ids.push(dec!.id);
        if (x.suiteApresMin !== undefined) {
          await base.db.insert(s.envois).values({
            passageId: p!.id, decisionId: dec!.id, filId, messageGmail: `m-sc-${k}`, codeMessage: 'T1', modele: 'client-colisee-en-attente', messageId: `<sc-${k}@example.test>`,
            statut: 'envoye', dossierId: d!.id, creeLe: apres(x.suiteApresMin * 60_000), envoyeLe: apres(x.suiteApresMin * 60_000),
          });
        }
      }
      attendus.set(sc.nom, ids);
    }
    const liste = new Set((await requeteExceptions(base.db, null, null, 500, 'a_traiter')).map((l) => l.id));
    let dansLaListe = 0;
    for (const sc of SCENARIOS) {
      const ids = attendus.get(sc.nom)!;
      const dossierId = (await base.db.select({ d: s.decisions.dossierId }).from(s.decisions).where(eq(s.decisions.id, ids[0]!)))[0]!.d!;
      const chrono = (await dossier(lecteurSql(base.db), dossierId))!.chronologie;
      for (const id of ids) {
        assert.equal(await enTete(chrono, id), liste.has(id), `${sc.nom} : décision ${id}`);
        if (liste.has(id)) dansLaListe += 1;
      }
    }
    assert.equal(dansLaListe, 6, 'deux + un (le merci ne compte pas) + un + un + un + zéro (route du jour hors exception)');
    assert.equal((await requeteComptesExceptions(base.db, new Date(0)))[0]!.total, avant + dansLaListe);
    // Marquer depuis l'en-tête ce que l'en-tête montre : la liste et le compteur baissent d'autant, et ce qui reste affiché reste compté.
    const deux = attendus.get('deux exceptions sans réponse')!;
    await marquerTraitee(base.db, { auteur: 'equipe@example.test', decisionId: deux[0]! });
    const chrono2 = (await dossier(lecteurSql(base.db), (await base.db.select({ d: s.decisions.dossierId }).from(s.decisions).where(eq(s.decisions.id, deux[0]!)))[0]!.d!))!.chronologie;
    assert.equal(await enTete(chrono2, deux[0]!), false);
    assert.equal(await enTete(chrono2, deux[1]!), true, 'l\'autre reste à traiter, dans l\'en-tête comme dans la liste');
    assert.equal((await requeteComptesExceptions(base.db, new Date(0)))[0]!.total, avant + dansLaListe - 1);
  });
});
