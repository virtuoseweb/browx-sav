// Lot L13 : la ligne d'une exception traitée par une suite dit ce que la suite est (envoyée, planifiée, incertaine), pas toujours « réponse envoyée ».
// Partie pure sans base ; partie base jouée seulement quand SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (comme
// exceptions-traitees.spec.ts). Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { requeteExceptions } from '../../store/tableau.ts';
import { SUITE, suiteDe, suitesDes } from './suite-exception.ts';

describe('suiteDe : le libellé suit les statuts des effets postérieurs', () => {
  it('envoyé l\'emporte, puis incertain, sinon planifié (planifié, prévu, brouillon prévu)', () => {
    assert.equal(suiteDe(['envoye']), 'envoyee');
    assert.equal(suiteDe(['planifie', 'envoye']), 'envoyee');
    assert.equal(suiteDe(['ambigu', 'envoye']), 'envoyee');
    assert.equal(suiteDe(['planifie', 'ambigu']), 'incertaine');
    assert.equal(suiteDe(['ambigu']), 'incertaine');
    for (const x of ['planifie', 'prevu', 'brouillon_prevu']) assert.equal(suiteDe([x]), 'planifiee', x);
  });
  it('libellés exacts ; l\'incertain est en famille attention', () => {
    assert.deepEqual(SUITE, {
      envoyee: { libelle: 'réponse envoyée', famille: 'etat-clos' },
      planifiee: { libelle: 'réponse planifiée', famille: 'etat-clos' },
      incertaine: { libelle: 'envoi incertain', famille: 'etat-attention' },
    });
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-11-12T08:00:00.000Z');
const apres = (ms: number) => new Date(T0.getTime() + ms);

type Effet = { type: 'envoi' | 'manuel'; statut: string; creeMs: number; envoyeMs?: number };
const CAS: { nom: string; effets: Effet[]; attendu: 'envoyee' | 'planifiee' | 'incertaine' | null }[] = [
  { nom: 'aucun effet', effets: [], attendu: null },
  { nom: 'envoi envoyé', effets: [{ type: 'envoi', statut: 'envoye', creeMs: 500, envoyeMs: 1000 }], attendu: 'envoyee' },
  { nom: 'envoi planifié', effets: [{ type: 'envoi', statut: 'planifie', creeMs: 1000 }], attendu: 'planifiee' },
  { nom: 'envoi prévu', effets: [{ type: 'envoi', statut: 'prevu', creeMs: 1000 }], attendu: 'planifiee' },
  { nom: 'envoi ambigu', effets: [{ type: 'envoi', statut: 'ambigu', creeMs: 1000 }], attendu: 'incertaine' },
  { nom: 'envoi annulé', effets: [{ type: 'envoi', statut: 'annule', creeMs: 1000 }], attendu: null },
  { nom: 'envoi en échec', effets: [{ type: 'envoi', statut: 'echec', creeMs: 1000 }], attendu: null },
  { nom: 'envoi avant la décision', effets: [{ type: 'envoi', statut: 'envoye', creeMs: -6000, envoyeMs: -5000 }], attendu: null },
  { nom: 'message manuel planifié', effets: [{ type: 'manuel', statut: 'planifie', creeMs: 1000 }], attendu: 'planifiee' },
  { nom: 'message manuel en préparation', effets: [{ type: 'manuel', statut: 'brouillon_prevu', creeMs: 1000 }], attendu: 'planifiee' },
  { nom: 'message manuel ambigu', effets: [{ type: 'manuel', statut: 'ambigu', creeMs: 1000 }], attendu: 'incertaine' },
  { nom: 'planifié puis envoyé', effets: [{ type: 'envoi', statut: 'planifie', creeMs: 1000 }, { type: 'manuel', statut: 'envoye', creeMs: 1500, envoyeMs: 2000 }], attendu: 'envoyee' },
];

let base: Base;
describe('suitesDes sur une vraie base : mêmes décisions que reponseEnvoyee, libellé par statut', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  const ids = new Map<string, number>();
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: T0, fin: T0, comptes: {} }).returning();
    let n = 0;
    for (const c of CAS) {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: T0, majLe: T0 }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      const [dec] = await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-${n}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
        motif: 'formulaire_non_conforme', regle: '§4', urgente: false, dossierId: d!.id, decideLe: T0,
      }).returning();
      ids.set(c.nom, dec!.id);
      let e = 0;
      for (const f of c.effets) {
        e += 1;
        const temps = { creeLe: apres(f.creeMs), envoyeLe: f.envoyeMs === undefined ? null : apres(f.envoyeMs) };
        if (f.type === 'envoi') {
          await db.insert(s.envois).values({
            passageId: p!.id, decisionId: dec!.id, filId, messageGmail: `m-${n}`, codeMessage: 'T1', modele: 'client-colisee-en-attente', messageId: `<l13-${n}-${e}@example.test>`,
            statut: f.statut as 'envoye', dossierId: d!.id, ...temps,
          });
        } else {
          await db.insert(s.envoisManuels).values({
            filId, dossierId: d!.id, auteur: 'equipe@example.test', messageGmail: `m-${n}`, demandeurHache: 'h', empreinte: 'e', messageId: `<l13m-${n}-${e}@example.test>`,
            statut: f.statut as 'envoye', ...temps,
          });
        }
      }
    }
  });
  after(async () => { await base?.fermer(); });

  it('chaque cas : la suite nommée, aucune entrée sans suite ; l\'ensemble égale celui de reponseEnvoyee (la règle de suite n\'est pas redite)', async () => {
    const suites = await suitesDes(base.db, [...ids.values()]);
    for (const c of CAS) assert.equal(suites.get(ids.get(c.nom)!) ?? null, c.attendu, c.nom);
    const lignes = await requeteExceptions(base.db, null, null, 200, 'toutes');
    const avecSuite = new Set(lignes.filter((l) => l.reponseEnvoyee).map((l) => l.id));
    assert.deepEqual([...suites.keys()].sort(), [...avecSuite].sort());
    assert.equal((await suitesDes(base.db, [])).size, 0);
  });
});
