// Suivi du service (lot S1) sur une vraie base : la fenêtre suit les bornes de Paris (une décision à 23 h 59 la veille du premier jour en est exclue, une à 0 h 01
// y est), une étape récente d'une demande ancienne la fait entrer, l'état de chaque étape vient du dernier jugement, des avis et des effets réels relus par la
// requête enrichie, et la synthèse compte toute la fenêtre (jamais la page). Données synthétiques.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { avisSimulations, concordances, simulations } from '../../store/schema-simulations.ts';
import { compterSuivi, lireFenetreSuivi, lireSuiviDeLaVue } from './suivi-base.ts';
import { FILTRE_SUIVI_DEFAUT, debutFenetre } from './suivi.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-23T15:00:00Z');
const DEBUT = new Date('2026-10-24T22:00:00Z'); // 25 octobre, minuit à Paris (heure d'été)
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);
const ANCIEN = new Date('2026-10-10T09:00:00Z');
const V2 = (gravite: 'meme_issue' | 'divergence_grave', causeGravite: 'meme_code' | 'ecriture_manquante') =>
  ({ codeEquipe: 'T19', gestesEquipe: [] as string[], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'information', gravite, causeGravite });

describe('Suivi du service en base (lot S1)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const ids: Record<string, number> = {};

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, simulations, concordances, avis_simulations, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [ombre] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: h(500), fin: h(500), comptes: {} }).returning();
    const [envoi] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: h(5), fin: h(5), comptes: {} }).returning();
    let n = 0;
    const dossier = async (nom: string, le: Date) => {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: null, ouvertLe: le, majLe: le }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      ids[nom] = d!.id;
      return { id: d!.id, filId };
    };
    const decision = async (d: { id: number; filId: string }, o: { motif: string; le: Date; route?: typeof s.decisions.$inferInsert['route']; code?: typeof s.decisions.$inferInsert['codeMessage']; passage?: number }) => {
      const [x] = await db.insert(s.decisions).values({
        passageId: o.passage ?? ombre!.id, filId: d.filId, messageGmail: `m-${d.id}-${o.le.getTime()}`, versionRouteur: 'v-test', route: o.route ?? 'exception', routeAujourdhui: o.route ?? 'exception',
        codeMessage: o.code ?? null, actions: [], motif: o.motif, regle: '§test', urgente: false, dossierId: d.id, decideLe: o.le,
      }).returning();
      return x!.id;
    };
    const simulation = async (d: { filId: string }, decisionId: number, o: { rang: number; le: Date | null; juge?: ReturnType<typeof V2>; avis?: 'juste' }) => {
      const [sim] = await db.insert(simulations).values({
        decisionId, filId: d.filId, rang: o.rang, rangsDuFil: o.rang, messageGmail: `sim-${d.filId}-${o.rang}`, contexteEquipeRetire: o.rang > 1, versionOmbre: 'v-ombre', passageId: ombre!.id,
        route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T1', actions: [], urgente: false, motif: 'modele', regle: '§test', prenomPresent: false,
        etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: h(2), messageLe: o.le, reponseEquipeLe: h(1), etatSimule: { modeleDejaEnvoye: null, messagesSortants: 0, envois: [], ticketF1: null }, faitsNonDates: false,
      }).returning({ id: simulations.id });
      if (o.juge) await db.insert(concordances).values({ simulationId: sim!.id, versionJuge: 'juge-v2', verdictJuge: 'meme_processus', ecart: 'concordant', ...o.juge });
      if (o.avis) await db.insert(avisSimulations).values({ simulationId: sim!.id, auteur: 'membre@exemple.test', verdict: o.avis });
    };

    // Comme votre équipe (comparaison), puis une chaîne : différente à l'étape 1, l'étape 2 est « après une différence ».
    const comme = await dossier('comme', h(48));
    await simulation(comme, await decision(comme, { motif: 'fil_humain', le: h(48) }), { rang: 1, le: h(47), juge: V2('meme_issue', 'meme_code') });
    const chaine = await dossier('chaine', h(48));
    const dc = await decision(chaine, { motif: 'fil_humain', le: h(48) });
    await simulation(chaine, dc, { rang: 1, le: h(47), juge: V2('divergence_grave', 'ecriture_manquante') });
    await simulation(chaine, dc, { rang: 2, le: h(30), juge: V2('meme_issue', 'meme_code') });
    // Un avis « C'est juste » l'emporte sur une comparaison grave.
    const avis = await dossier('avis', h(48));
    await simulation(avis, await decision(avis, { motif: 'fil_humain', le: h(48) }), { rang: 1, le: h(47), juge: V2('divergence_grave', 'ecriture_manquante'), avis: 'juste' });
    // Laissée à l'équipe, sans comparaison : il manque quelque chose.
    const laissee = await dossier('laissee', h(20));
    await decision(laissee, { motif: 'intention_facture_sans_flux', le: h(20) });
    // Mode réel : décision d'un passage en envoi, envoi parti.
    const reel = await dossier('reel', h(5));
    const dr = await decision(reel, { motif: 'modele', le: h(5), route: 'modele_brow_x', code: 'T6', passage: envoi!.id });
    await db.insert(s.envois).values({ passageId: envoi!.id, decisionId: dr, filId: reel.filId, messageGmail: 'm-reel', codeMessage: 'T6' as never, modele: 'm.md', messageId: '<reel@example.test>', statut: 'envoye', dossierId: reel.id, envoyeLe: h(4) });
    // Demande ancienne, mais une étape rejouée sur un message récent : elle entre dans la fenêtre par cette étape.
    const relancee = await dossier('relancee', ANCIEN);
    await simulation(relancee, await decision(relancee, { motif: 'fil_humain', le: ANCIEN }), { rang: 1, le: h(10) });
    // Étape sans date du message : rattachée à la décision du service (dans la fenêtre).
    const sansDate = await dossier('sansDate', h(30));
    await simulation(sansDate, await decision(sansDate, { motif: 'fil_humain', le: h(30) }), { rang: 1, le: null });
    // Bornes de Paris : une minute avant minuit le 25 octobre (exclue), une minute après (gardée).
    const avant = await dossier('avantMinuit', new Date(DEBUT.getTime() - 60_000));
    await decision(avant, { motif: 'intention_facture_sans_flux', le: new Date(DEBUT.getTime() - 60_000) });
    const apres = await dossier('apresMinuit', new Date(DEBUT.getTime() + 60_000));
    await decision(apres, { motif: 'intention_facture_sans_flux', le: new Date(DEBUT.getTime() + 60_000) });
    // Ancienne de bout en bout : hors de la fenêtre.
    const vieille = await dossier('vieille', ANCIEN);
    await simulation(vieille, await decision(vieille, { motif: 'fil_humain', le: ANCIEN }), { rang: 1, le: ANCIEN, juge: V2('meme_issue', 'meme_code') });
    // E-mail ignoré : jamais dans l'onglet.
    const ignore = await dossier('ignore', h(5));
    await decision(ignore, { motif: 'exclusion_spam', le: h(5), route: 'aucune_action' });
  });
  after(async () => { await base?.fermer(); });

  it('la fenêtre commence à minuit à Paris', () => assert.equal(debutFenetre(MAINTENANT, 30).toISOString(), DEBUT.toISOString()));

  it('fenêtre de 30 jours : les demandes attendues, et seulement elles', async () => {
    const l = await lireFenetreSuivi(base.db, null, DEBUT);
    const attendues = ['comme', 'chaine', 'avis', 'laissee', 'reel', 'relancee', 'sansDate', 'apresMinuit'].map((k) => ids[k]!).sort((a, b) => a - b);
    assert.deepEqual(l.map((x) => x.id).sort((a, b) => a - b), attendues);
    // Contrôle indépendant de la borne en SQL brut : la décision d'avant minuit est bien avant le début, celle d'après, après.
    const [r] = await base.sql<{ avant: boolean; apres: boolean }[]>`select
      (select max(decide_le) from decisions where dossier_id = ${ids.avantMinuit!}) < ${DEBUT.toISOString()}::timestamptz as avant,
      (select max(decide_le) from decisions where dossier_id = ${ids.apresMinuit!}) >= ${DEBUT.toISOString()}::timestamptz as apres`;
    assert.deepEqual({ ...r }, { avant: true, apres: true });
  });

  it('état de chaque demande : comparaison, chaîne, avis, laissée, réel, pas comparée', async () => {
    const l = new Map((await lireFenetreSuivi(base.db, null, DEBUT)).map((x) => [x.id, x.lecture]));
    const etats = (k: string) => l.get(ids[k]!)!.etapes.map((e) => e.etat);
    assert.deepEqual(etats('comme'), ['comme_equipe']);
    assert.deepEqual(etats('chaine'), ['different', 'suite_difference']);
    assert.deepEqual(etats('avis'), ['comme_equipe']);
    assert.equal(l.get(ids.avis!)!.etapes[0]!.source, 'avis');
    assert.deepEqual(etats('laissee'), ['bloque']);
    assert.deepEqual(etats('reel'), ['fait']);
    assert.equal(l.get(ids.reel!)!.mode, 'reel');
    assert.deepEqual(etats('relancee'), ['pas_compare']);
    assert.equal(l.get(ids.sansDate!)!.etapes[0]!.le?.toISOString(), h(30).toISOString(), 'sans date du message : la décision du service');
  });

  it('page, synthèse et pastille : la synthèse compte toute la fenêtre, le filtre État ne la change pas', async () => {
    const tout = await lireSuiviDeLaVue(base.db, null, FILTRE_SUIVI_DEFAUT, 1, false, MAINTENANT);
    assert.equal(tout.total, 8);
    assert.equal(tout.synthese.total, 8);
    assert.equal(tout.lignes.length, 8);
    assert.deepEqual([tout.synthese.parEtat.comme_equipe, tout.synthese.parEtat.different, tout.synthese.parEtat.bloque, tout.synthese.parEtat.fait, tout.synthese.parEtat.pas_compare], [2, 1, 2, 1, 2], 'comme : 2 (dont l’avis) ; laissées : 2 ; pas comparées : relancée et sans date');
    assert.equal(tout.synthese.apresDifference, 1);
    assert.equal(await compterSuivi(base.db, null, MAINTENANT), 8);
    const diff = await lireSuiviDeLaVue(base.db, null, { ...FILTRE_SUIVI_DEFAUT, etat: 'different' }, 1, false, MAINTENANT);
    assert.deepEqual(diff.lignes.map((x) => x.id), [ids.chaine]);
    assert.deepEqual(diff.synthese, tout.synthese);
    const reel = await lireSuiviDeLaVue(base.db, null, { ...FILTRE_SUIVI_DEFAUT, mode: 'reel' }, 1, false, MAINTENANT);
    assert.deepEqual(reel.lignes.map((x) => x.id), [ids.reel]);
    assert.equal(reel.synthese.total, 1);
    const regarder = await lireSuiviDeLaVue(base.db, null, { ...FILTRE_SUIVI_DEFAUT, ordre: 'regarder' }, 1, false, MAINTENANT);
    assert.equal(regarder.lignes[0]!.id, ids.chaine, 'le plus à regarder d’abord');
    const sept = await lireSuiviDeLaVue(base.db, null, { ...FILTRE_SUIVI_DEFAUT, periode: 7 }, 1, false, MAINTENANT);
    assert.deepEqual(sept.lignes.map((x) => x.id).sort((a, b) => a - b), ['comme', 'chaine', 'avis', 'laissee', 'reel', 'relancee', 'sansDate'].map((k) => ids[k]!).sort((a, b) => a - b));
  });

  it('« À vérifier » : la lecture passe les cibles du juge et ne donne pas de pastille', async () => {
    const v = await lireSuiviDeLaVue(base.db, null, FILTRE_SUIVI_DEFAUT, 1, true, MAINTENANT);
    assert.equal(v.total, null);
    assert.ok(v.lignes.every((x) => Object.values(ids).includes(x.id)));
    assert.ok(v.synthese.total <= 8);
  });
});
