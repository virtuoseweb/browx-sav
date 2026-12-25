// Lot S, lecture SQL de la section SAV de « Mes chiffres » (spec §H.2, §H.5, §H.7) sur une vraie base Postgres jetable : un dossier par cas du tableau de §H.1,
// plus les cas limites. SAV_TEST_DATABASE_URL pointe une base locale déjà migrée (node store/migrer.ts) ; sans elle, ce fichier saute. Tables vidées au début,
// données synthétiques (numéros de commande fictifs, adresses en example.test, aucun texte de cliente).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { and, gte, lt, not, sql } from 'drizzle-orm';
import { FLUX, FLUX_DU_CODE, SUFFIXE_VERSION_REJEU, fluxDeDecision, lireModeCron, lireModesFlux, modeEffectif, ouvrir, reglagesAvantEcriture } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { CLE_MAIN_PRISE, empreinteFil } from '../../store/reglages.ts';
import { routesOmbre } from '../../store/schema-ombre.ts';
import * as s from '../../store/schema.ts';
import { PLAFOND_DEMANDES, lireCouvertureSav, lireDemandesSav, lireModeEnvoiService, sortiesDuFlux } from './chiffres-sav-lecture.ts';
import type { DemandeSav } from './chiffres-sav-lecture.ts';
import { exclueEnBase, groupeEnBase, ombreTraiteEnBase, serviceEnvoiDepuisEnBase, ticketServiceEnBase } from './demandes-base.ts';
import { MODELES } from '../../core/route/types.ts';
import { readFileSync } from 'node:fs';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-15T10:00:00Z');
const t = (iso: string): Date => new Date(iso);
const plus = (d: Date, minutes: number): Date => new Date(d.getTime() + minutes * 60_000);

let base: Base;
const ids: Record<string, number> = {};

describe('lecture des demandes du SAV sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages, routes_ombre, parametres restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: t('2026-10-01T00:00:00Z'), fin: t('2026-10-01T00:00:00Z'), comptes: {} }).returning();
    let n = 0;
    type Dossier = { nom: string; id: number; filId: string; ouvert: Date };
    const dossier = async (nom: string, ouvert: Date, o: { flux?: string; commande?: string; closLe?: Date; humain?: boolean; auteur?: { qui: 'cliente' | 'equipe'; le: Date; releve?: Date } } = {}): Promise<Dossier> => {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: o.humain ? 'HUMAIN' : 'AUTO', dernierAuteur: o.auteur?.qui ?? null, dernierMessageLe: o.auteur?.le ?? null,
        dernierAuteurReleveLe: o.auteur ? (o.auteur.releve ?? MAINTENANT) : null });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: o.flux ?? null, commande: o.commande ?? null, ouvertLe: ouvert, majLe: plus(ouvert, 5), closLe: o.closLe ?? null }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      ids[nom] = d!.id;
      return { nom, id: d!.id, filId, ouvert };
    };
    const decision = async (d: { id: number; filId: string }, o: { message: string; motif: string; le: Date; a?: string | null; route?: typeof s.decisions.$inferInsert['route']; version?: string }): Promise<number> => {
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, filId: d.filId, messageGmail: o.message, versionRouteur: o.version ?? 'v-test', route: o.route ?? 'aucune_action', routeAujourdhui: o.route ?? 'aucune_action',
        codeMessage: null, actions: [], motif: o.motif, regle: '§test', urgente: false, intentionA: o.a ?? null, dossierId: d.id, decideLe: o.le,
      }).returning();
      return x!.id;
    };
    const envoi = async (d: Dossier, decisionId: number, statut: typeof s.envois.$inferInsert['statut'], cree: Date, envoye: Date | null) => {
      await db.insert(s.envois).values({ passageId: p!.id, decisionId, filId: d.filId, messageGmail: `m-${d.nom}`, codeMessage: 'T1' as never, modele: 'm.md', messageId: `<${d.nom}@example.test>`, statut, dossierId: d.id, creeLe: cree, envoyeLe: envoye });
    };
    const manuel = async (d: Dossier, statut: typeof s.envoisManuels.$inferInsert['statut'], cree: Date, envoye: Date | null) => {
      await db.insert(s.envoisManuels).values({ filId: d.filId, dossierId: d.id, auteur: 'equipe@example.test', messageGmail: `m-${d.nom}`, demandeurHache: 'h', empreinte: 'e', messageId: `<${d.nom}-m@example.test>`, statut, creeLe: cree, envoyeLe: envoye });
    };
    const ombre = async (d: Dossier, decisionId: number) => {
      await db.insert(routesOmbre).values({
        decisionId, filId: d.filId, messageGmail: `m-${d.nom}`, memeMessage: true, versionDecision: 'v-test', versionOmbre: 'v-ombre', passageId: p!.id, route: 'modele_brow_x',
        routeAujourdhui: 'modele_brow_x', codeMessage: 'T3', motif: 'suivi_reconnu', regle: '§test', sansClassifieur: true, source: 'chaine',
      });
    };
    const prise = async (d: Dossier) => {
      await db.insert(s.journalReglages).values({ auteur: 'equipe@example.test', cle: CLE_MAIN_PRISE, avant: 'AUTO', apres: 'HUMAIN', motif: `fil ${empreinteFil(d.filId)}` });
    };

    // Traitée seule : une réponse du service partie.
    let o = t('2026-10-05T09:00:00Z');
    let d = await dossier('traiteSeul', o, { flux: 'flux_1', commande: '#10001' });
    let dec = await decision(d, { message: 'm-traiteSeul', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'envoye', plus(o, 2), plus(o, 10));
    // Réponse du service puis réponse de l'équipe par l'application.
    o = t('2026-10-06T09:00:00Z');
    d = await dossier('servicePuisEquipe', o, { commande: ' #10002 ' });
    dec = await decision(d, { message: 'm-spe', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'envoye', plus(o, 2), plus(o, 10));
    await manuel(d, 'envoye', plus(o, 100), plus(o, 120));
    // Réponse du service puis prise en main.
    o = t('2026-10-07T09:00:00Z');
    d = await dossier('servicePrise', o, { humain: true });
    dec = await decision(d, { message: 'm-sp', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'envoye', plus(o, 2), plus(o, 10));
    await prise(d);
    // L'aurait traitée seule : ombre « réponse type », l'équipe a répondu dans Gmail.
    o = t('2026-10-08T09:00:00Z');
    d = await dossier('ombreGmail', o, { auteur: { qui: 'equipe', le: plus(o, 200), releve: plus(o, 300) } });
    dec = await decision(d, { message: 'm-og', motif: 'fil_humain', le: plus(o, 1), a: 'facture', route: 'exception' });
    await ombre(d, dec);
    // L'aurait traitée seule, personne n'a répondu.
    o = t('2026-10-09T09:00:00Z');
    d = await dossier('ombreSeule', o, { auteur: { qui: 'cliente', le: plus(o, 1) } });
    dec = await decision(d, { message: 'm-os', motif: 'fil_humain', le: plus(o, 1), route: 'exception' });
    await ombre(d, dec);
    // Réclamation du service.
    o = t('2026-10-10T09:00:00Z');
    d = await dossier('ticket', o);
    dec = await decision(d, { message: 'm-tk', motif: 'colis_immobile_reclamation', le: plus(o, 1) });
    await db.insert(s.tickets).values({ passageId: p!.id, decisionId: dec, commande: '#10003', codeAction: 'F1', statut: 'cree', dossierId: d.id });
    // Traitée par l'équipe depuis l'application.
    o = t('2026-10-11T09:00:00Z');
    d = await dossier('equipeManuel', o, { commande: 'abc' });
    dec = await decision(d, { message: 'm-em', motif: 'formulaire_non_conforme', le: plus(o, 1), a: 'facture' });
    await manuel(d, 'envoye', plus(o, 40), plus(o, 50));
    // Pas encore de réponse.
    o = t('2026-10-12T09:00:00Z');
    d = await dossier('sansReponse', o);
    await decision(d, { message: 'm-sr', motif: 'formulaire_non_conforme', le: plus(o, 1) });
    // Réponse de l'équipe tapée dans Gmail seulement.
    o = t('2026-10-13T09:00:00Z');
    d = await dossier('gmailSeul', o, { auteur: { qui: 'equipe', le: plus(o, 90), releve: plus(o, 120) } });
    await decision(d, { message: 'm-gs', motif: 'formulaire_non_conforme', le: plus(o, 1) });
    // E-mail ignoré (exclusion du routeur) : pas une demande.
    o = t('2026-10-14T09:00:00Z');
    d = await dossier('ignore', o);
    await decision(d, { message: 'm-ig', motif: 'exclusion_spam', le: plus(o, 1) });
    // Rejeu seulement : pas une demande.
    o = t('2026-10-15T09:00:00Z');
    d = await dossier('rejeu', o);
    await decision(d, { message: 'm-rj', motif: 'formulaire_non_conforme', le: plus(o, 1), version: `v-test${SUFFIXE_VERSION_REJEU}` });
    // Envoi d'issue inconnue, prévu, en échec : jamais une réponse partie.
    o = t('2026-10-16T09:00:00Z');
    d = await dossier('ambigu', o);
    dec = await decision(d, { message: 'm-am', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'ambigu', plus(o, 2), plus(o, 10));
    o = t('2026-10-17T09:00:00Z');
    d = await dossier('prevu', o);
    dec = await decision(d, { message: 'm-pv', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'prevu', plus(o, 2), plus(o, 3));   // une date d'envoi sur une ligne prévue : le statut seul décide
    o = t('2026-10-18T09:00:00Z');
    d = await dossier('echec', o);
    dec = await decision(d, { message: 'm-ec', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'echec', plus(o, 2), null);
    o = t('2026-10-19T09:00:00Z');
    d = await dossier('manuelPrevu', o);
    await decision(d, { message: 'm-mp', motif: 'formulaire_non_conforme', le: plus(o, 1) });
    await manuel(d, 'prevu', plus(o, 5), plus(o, 6));
    // Prise en main sans aucune réponse.
    o = t('2026-10-20T09:00:00Z');
    d = await dossier('priseSeule', o, { humain: true });
    await decision(d, { message: 'm-ps', motif: 'formulaire_non_conforme', le: plus(o, 1) });
    await prise(d);
    // Deux fils : la réponse de l'équipe sur le fil de la décision ne couvre pas un autre fil où la cliente a écrit après.
    o = t('2026-10-21T09:00:00Z');
    d = await dossier('deuxFils', o, { auteur: { qui: 'equipe', le: plus(o, 100), releve: plus(o, 200) } });
    await decision(d, { message: 'm-df', motif: 'formulaire_non_conforme', le: plus(o, 1) });
    await db.insert(s.fils).values({ id: 'fil-deux-b', etat: 'AUTO', dernierAuteur: 'cliente', dernierMessageLe: plus(o, 300), dernierAuteurReleveLe: plus(o, 310) });
    await db.insert(s.dossiersFils).values({ dossierId: d.id, filId: 'fil-deux-b' });
    // Réponse du service, puis la cliente réécrit et une exception attend l'équipe : le service a répondu, l'équipe doit intervenir.
    o = t('2026-10-24T09:00:00Z');
    d = await dossier('serviceException', o);
    dec = await decision(d, { message: 'm-sx1', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'envoye', plus(o, 2), plus(o, 10));
    await decision(d, { message: 'm-sx2', motif: 'formulaire_non_conforme', le: plus(o, 300), a: 'facture', route: 'exception' });
    // La cliente réécrit après une réponse du service : la réponse existe, la décision plus récente aussi.
    o = t('2026-10-22T09:00:00Z');
    d = await dossier('renvoi', o);
    dec = await decision(d, { message: 'm-rv1', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'envoye', plus(o, 2), plus(o, 10));
    await decision(d, { message: 'm-rv2', motif: 'formulaire_non_conforme', le: plus(o, 300) });
    // Demande close longtemps après : la durée de traitement ne se lit pas sur clos_le.
    o = t('2026-10-23T09:00:00Z');
    d = await dossier('close', o, { closLe: plus(o, 30 * 1440) });
    dec = await decision(d, { message: 'm-cl', motif: 'suivi_reconnu', le: plus(o, 1), route: 'flux_1_A2' });
    await envoi(d, dec, 'envoye', plus(o, 2), plus(o, 60));
    // Bornes du jour de Paris : 00 h 30 le 1er octobre (22 h 30 UTC la veille) est dans la plage, 00 h 30 le 1er novembre n'y est pas, 23 h 30 le 30 septembre non plus.
    for (const [nom, iso] of [['debut', '2026-09-30T22:30:00Z'], ['fin', '2026-10-31T23:30:00Z'], ['avant', '2026-09-30T21:30:00Z'], ['dernierOctobre', '2026-10-31T22:30:00Z']] as const) {
      d = await dossier(nom, t(iso));
      await decision(d, { message: `m-${nom}`, motif: 'formulaire_non_conforme', le: plus(t(iso), 1) });
    }
    // Ancienne : seule hors plage, ignorée, pour la couverture (n'y compte pas).
    d = await dossier('ignoreAncien', t('2026-01-01T09:00:00Z'));
    await decision(d, { message: 'm-ia', motif: 'exclusion_spam', le: t('2026-01-01T09:01:00Z') });
    d = await dossier('rejeuAncien', t('2026-01-02T09:00:00Z'));
    await decision(d, { message: 'm-ra', motif: 'formulaire_non_conforme', le: t('2026-01-02T09:01:00Z'), version: `v-test${SUFFIXE_VERSION_REJEU}` });
  });
  after(async () => { await base.fermer(); });

  const lire = async (): Promise<Map<string, DemandeSav>> => {
    const l = await lireDemandesSav(base.db, '2026-10-01', '2026-10-31', MAINTENANT);
    const parId = new Map(Object.entries(ids).map(([nom, id]) => [id, nom]));
    return new Map(l.map((x) => [parId.get(x.id)!, x]));
  };

  const dernierDecisionId = async (nom: string): Promise<number> => {
    const [d] = await base.db.select({ id: s.decisions.id }).from(s.decisions).where(sql`${s.decisions.dossierId} = ${ids[nom]}`).orderBy(sql`${s.decisions.decideLe} desc`).limit(1);
    return d!.id;
  };

  it('une demande par cas : traitement attendu pour chacun (§H.1)', async () => {
    const m = await lire();
    const attendu: Record<string, string> = {
      traiteSeul: 'traite_seul', servicePuisEquipe: 'service_puis_equipe', servicePrise: 'service_puis_equipe', ombreGmail: 'aurait_traite_seul', ombreSeule: 'aurait_traite_seul',
      ticket: 'ticket_seul', equipeManuel: 'equipe', sansReponse: 'sans_reponse', gmailSeul: 'equipe', ambigu: 'sans_reponse', prevu: 'sans_reponse', echec: 'sans_reponse',
      manuelPrevu: 'sans_reponse', priseSeule: 'sans_reponse', deuxFils: 'sans_reponse', renvoi: 'service_puis_equipe', close: 'traite_seul', serviceException: 'service_puis_equipe',
      debut: 'sans_reponse', dernierOctobre: 'sans_reponse',
    };
    assert.deepEqual(Object.fromEntries([...m.entries()].map(([k, v]) => [k, v.traitement]).sort()), Object.fromEntries(Object.entries(attendu).sort()));
  });

  it('ni e-mail ignoré (MS4), ni demande de rejeu (MS17), ni hors plage ; bornes du jour de Paris', async () => {
    const m = await lire();
    for (const nom of ['ignore', 'rejeu', 'fin', 'avant', 'ignoreAncien', 'rejeuAncien']) assert.equal(m.has(nom), false, nom);
    assert.equal(m.get('debut')!.jour, '2026-10-01');
    assert.equal(m.get('dernierOctobre')!.jour, '2026-10-31');
    assert.equal(m.size, 20);
  });

  it('jour de Paris de l\'ouverture, sujet, numéro normalisé, ordre par ouverture', async () => {
    const l = await lireDemandesSav(base.db, '2026-10-01', '2026-10-31', MAINTENANT);
    assert.deepEqual(l.map((x) => x.ouvertLe.getTime()), [...l.map((x) => x.ouvertLe.getTime())].sort((a, b) => a - b));
    const m = await lire();
    assert.equal(m.get('traiteSeul')!.jour, '2026-10-05');
    assert.equal(m.get('traiteSeul')!.sujet, 'suivi_colis');
    assert.equal(m.get('equipeManuel')!.sujet, 'facture');
    assert.equal(m.get('sansReponse')!.sujet, null);
    assert.equal(m.get('traiteSeul')!.commande, '#10001');
    assert.equal(m.get('servicePuisEquipe')!.commande, '#10002');
    assert.equal(m.get('equipeManuel')!.commande, null);
    assert.equal(m.get('sansReponse')!.commande, null);
  });

  it('dates de réponse : première et dernière, source gardée (service, application, Gmail seul)', async () => {
    const m = await lire();
    const o = (nom: string) => m.get(nom)!.ouvertLe;
    const ecart = (nom: string, champ: 'premiereReponseLe' | 'derniereReponseLe') => (m.get(nom)![champ]!.getTime() - o(nom).getTime()) / 60_000;
    assert.equal(ecart('traiteSeul', 'premiereReponseLe'), 10);
    assert.equal(m.get('traiteSeul')!.premiereReponseSource, 'service');
    assert.equal(ecart('servicePuisEquipe', 'premiereReponseLe'), 10);
    assert.equal(ecart('servicePuisEquipe', 'derniereReponseLe'), 120);
    assert.equal(m.get('servicePuisEquipe')!.premiereReponseSource, 'service');
    assert.equal(ecart('equipeManuel', 'premiereReponseLe'), 50);
    assert.equal(m.get('equipeManuel')!.premiereReponseSource, 'application');
    assert.equal(ecart('gmailSeul', 'premiereReponseLe'), 90);
    assert.equal(ecart('gmailSeul', 'derniereReponseLe'), 90);
    assert.equal(m.get('gmailSeul')!.premiereReponseSource, 'gmail');
    assert.equal(ecart('ombreGmail', 'premiereReponseLe'), 200);
    assert.equal(m.get('ombreGmail')!.premiereReponseSource, 'gmail');
  });

  it('une réponse prévue, ambiguë ou en échec n\'est pas une réponse partie : aucune date (MS1, MS2)', async () => {
    const m = await lire();
    for (const nom of ['ambigu', 'prevu', 'echec', 'manuelPrevu', 'sansReponse', 'priseSeule', 'ticket', 'ombreSeule']) {
      assert.equal(m.get(nom)!.premiereReponseLe, null, nom);
      assert.equal(m.get(nom)!.derniereReponseLe, null, nom);
      assert.equal(m.get(nom)!.premiereReponseSource, null, nom);
    }
  });

  it('la durée de traitement se lit sur la dernière réponse, jamais sur clos_le (MS5)', async () => {
    const c = (await lire()).get('close')!;
    assert.equal((c.derniereReponseLe!.getTime() - c.ouvertLe.getTime()) / 60_000, 60);
    assert.equal((c.premiereReponseLe!.getTime() - c.ouvertLe.getTime()) / 60_000, 60);
  });

  it('concordance avec la liste : traite_seul implique un envoi du service parti après la dernière décision, aucune exclusion nominative ; comptes égaux aux faits SQL', async () => {
    const lignes = await base.db.select({
      id: s.dossiers.id, envoi: serviceEnvoiDepuisEnBase.mapWith(Boolean), ombre: ombreTraiteEnBase.mapWith(Boolean), ticket: ticketServiceEnBase.mapWith(Boolean),
      parti: sql<boolean>`exists (select 1 from "envois" "cz" where "cz"."dossier_id" = "dossiers"."id" and "cz"."statut" = 'envoye')`.mapWith(Boolean),
    }).from(s.dossiers);
    const parId = new Map(lignes.map((x) => [x.id, x]));
    const m = await lire();
    let verifies = 0;
    for (const [nom, dm] of m) {
      const f = parId.get(dm.id)!;
      if (dm.traitement === 'traite_seul') { assert.equal(f.envoi, true, nom); verifies += 1; }
      if (dm.traitement === 'aurait_traite_seul') { assert.equal(f.ombre, true, nom); verifies += 1; }
      if (dm.traitement === 'ticket_seul') { assert.equal(f.ticket, true, nom); verifies += 1; }
      if (dm.traitement === 'sans_reponse') assert.equal(f.ombre || f.ticket, false, nom);
    }
    assert.equal(verifies, 5);
    const par = (tr: string) => [...m.values()].filter((x) => x.traitement === tr).length;
    assert.equal(par('traite_seul'), 2);
    assert.equal(par('service_puis_equipe'), 4);   // deux réponses d'équipe, une prise en main, une exception levée après la réponse, un renvoi : 4 en tout
    assert.equal(par('aurait_traite_seul'), 2);
    assert.equal(par('ticket_seul'), 1);
  });

  it('une cliente qui réécrit après la réponse du service, ou une exception levée puis marquée « C\'est réglé » : l\'équipe est intervenue, jamais « traitée seule »', async () => {
    const avant = (await lire()).get('serviceException')!;
    assert.equal(avant.traitement, 'service_puis_equipe');
    await base.db.insert(s.exceptionsTraitees).values({ decisionId: await dernierDecisionId('serviceException'), traiteePar: 'equipe@example.test', traiteeLe: t('2026-10-24T20:00:00Z') });
    try {
      assert.equal((await lire()).get('serviceException')!.traitement, 'service_puis_equipe', 'la marque ne fait pas redevenir « traitée seule »');
    } finally {
      await base.sql`delete from exceptions_traitees`;
    }
    assert.equal((await lire()).get('renvoi')!.traitement, 'service_puis_equipe');
  });

  it('concordance avec groupeEnBase (§H.2) : chaque demande lue, comparée au groupe SQL de la liste', async () => {
    const m = await lire();
    const groupes = await base.db.select({ id: s.dossiers.id, groupe: groupeEnBase(t('2026-10-25T10:00:00Z')) }).from(s.dossiers);
    const groupeDe = new Map(groupes.map((g) => [g.id, g.groupe]));
    // Groupe attendu de chaque demande du jeu, écrit en dur : « traitees » = traitée par le service (TRAITEES-JUSTES-1225 : jamais ce qu'il aurait fait) ; « aVous » = exception ou prise en main sans réponse partie ;
    // « reglees » = close ; « attente » = l'équipe a répondu ; « autre » = rien. Valeurs lues sur le groupe SQL de la liste puis relues une à une (ombreSeule : l'exception attend l'équipe, donc « à vous »).
    const attendu: Record<string, string> = {
      traiteSeul: 'traitees', servicePuisEquipe: 'traitees', servicePrise: 'traitees', ombreGmail: 'attente', ombreSeule: 'aVous', ticket: 'futurlog',
      equipeManuel: 'attente', sansReponse: 'autre', gmailSeul: 'attente', ambigu: 'aVous', prevu: 'traitees', echec: 'aVous', manuelPrevu: 'attente', priseSeule: 'aVous',
      deuxFils: 'autre', renvoi: 'autre', close: 'reglees', serviceException: 'aVous', debut: 'autre', dernierOctobre: 'autre',
    };
    assert.deepEqual(Object.fromEntries([...m.keys()].sort().map((nom) => [nom, groupeDe.get(ids[nom]!)])), Object.fromEntries(Object.entries(attendu).sort()));
    // Le lien entre les deux classements : « traitée seule » est, dans la liste, « traitées » (ou « réglées » si close), jamais « à vous » ni « autre » ;
    // « aurait traitée seule » ne l'est pas : l'équipe a répondu (« attente ») ou une exception l'attend (« à vous »).
    let traitees = 0;
    for (const [nom, dm] of m) {
      if (dm.traitement === 'traite_seul') { assert.ok(['traitees', 'reglees'].includes(groupeDe.get(dm.id)!), `${nom} : ${groupeDe.get(dm.id)}`); traitees += 1; }
      if (dm.traitement === 'aurait_traite_seul') { assert.ok(['traitees', 'reglees', 'aVous', 'attente'].includes(groupeDe.get(dm.id)!), `${nom} : ${groupeDe.get(dm.id)}`); traitees += 1; }
    }
    assert.equal(traitees, 4);
  });

  it('même population que la liste : les dossiers non ignorés de la plage (clause de la liste, not exclueEnBase) moins ceux sans décision hors rejeu, comptés explicitement', async () => {
    const liste = await base.db.select({ id: s.dossiers.id }).from(s.dossiers).where(and(not(exclueEnBase), gte(s.dossiers.ouvertLe, t('2026-09-30T22:00:00Z')), lt(s.dossiers.ouvertLe, t('2026-10-31T23:00:00Z'))));
    const lues = new Set([...(await lire()).values()].map((x) => x.id));
    const ecart = liste.filter((x) => !lues.has(x.id)).map((x) => x.id);
    assert.deepEqual(ecart, [ids.rejeu], 'seul le dossier qui n\'a que des décisions de rejeu est dans la liste sans être une demande');
    assert.ok([...lues].every((id) => liste.some((x) => x.id === id)), 'toute demande lue est dans la liste');
    assert.equal(lues.size, liste.length - 1);
  });

  it('couverture : premier et dernier jour de Paris, nombre de demandes, sans les ignorées ni le rejeu (MS4, MS17)', async () => {
    const c = await lireCouvertureSav(base.db);
    assert.equal(c.premierJour, '2026-09-30');
    assert.equal(c.dernierJour, '2026-11-01');
    assert.equal(c.demandes, 22);
  });

  it('plage illisible et plafond de sécurité', async () => {
    await assert.rejects(() => lireDemandesSav(base.db, '2026-10-31', '2026-10-01', MAINTENANT), /plage illisible/);
    const faux = (n: number) => new Proxy({}, { get: (_c, p) => (p === 'then' ? (ok: (v: unknown) => void) => ok(Array.from({ length: n }, (_x, i) => ({ id: i }))) : () => faux(n)) }) as never;
    await assert.rejects(() => lireDemandesSav(faux(PLAFOND_DEMANDES + 1), '2026-10-01', '2026-10-31', MAINTENANT), /plafond/);
    assert.equal(PLAFOND_DEMANDES, 20_000);
  });

  // Revue du lot 5 : une réponse d'attente (MESSAGES_ATTENTE, T15) n'est pas une réponse du service. Partie : ni « traitée seule » ni « service puis
  // équipe » ; en ombre : jamais « aurait traité seul ». Dossiers de décembre (hors de la plage des autres tests), effacés à la fin.
  it('réponse d\'attente : jamais « traitée seule » ni « aurait traité seul » ; témoins T11 partie et ombre T11 inchangés', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: t('2026-12-01T00:00:00Z'), fin: t('2026-12-01T00:00:00Z'), comptes: {} }).returning();
    const crees: number[] = [];
    const cas = async (nom: string, jour: string, code: 'T15' | 'T11', o: { parti?: boolean; ombre?: boolean; equipe?: boolean }): Promise<number> => {
      const ouvert = t(`2026-12-${jour}T09:00:00Z`);
      const filId = `fil-dec-${nom}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: ouvert, majLe: plus(ouvert, 5) }).returning();
      crees.push(d!.id);
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      const [dec] = await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-${nom}`, versionRouteur: 'v-test', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: code as never,
        actions: [], motif: 'm', regle: '§test', urgente: false, dossierId: d!.id, decideLe: plus(ouvert, 1),
      }).returning();
      if (o.parti) {
        await db.insert(s.envois).values({ passageId: p!.id, decisionId: dec!.id, filId, messageGmail: `m-${nom}`, codeMessage: code as never, modele: 'm.md', messageId: `<${nom}@example.test>`, statut: 'envoye', dossierId: d!.id, creeLe: plus(ouvert, 2), envoyeLe: plus(ouvert, 10) });
      }
      if (o.ombre) {
        await db.insert(routesOmbre).values({
          decisionId: dec!.id, filId, messageGmail: `m-${nom}`, memeMessage: true, versionDecision: 'v-test', versionOmbre: 'v-ombre', passageId: p!.id, route: 'modele_brow_x',
          routeAujourdhui: 'modele_brow_x', codeMessage: code, motif: 'm', regle: '§test', sansClassifieur: false, source: 'chaine',
        });
      }
      if (o.equipe) {
        await db.insert(s.envoisManuels).values({ filId, dossierId: d!.id, auteur: 'equipe@example.test', messageGmail: `m-${nom}`, demandeurHache: 'h', empreinte: 'e', messageId: `<${nom}-m@example.test>`, statut: 'envoye', creeLe: plus(ouvert, 100), envoyeLe: plus(ouvert, 110) });
      }
      return d!.id;
    };
    try {
      const ids2 = {
        attentePartie: await cas('attentePartie', '02', 'T15', { parti: true }),
        attentePuisEquipe: await cas('attentePuisEquipe', '03', 'T15', { parti: true, equipe: true }),
        attenteOmbre: await cas('attenteOmbre', '04', 'T15', { ombre: true }),
        t11Partie: await cas('t11Partie', '05', 'T11', { parti: true }),
        t11Ombre: await cas('t11Ombre', '06', 'T11', { ombre: true }),
        t11PuisAttente: await cas('t11PuisAttente', '07', 'T11', { parti: true }),
      };
      // La cliente réécrit après T11 ; la nouvelle décision est une T15, partie : la réponse d'attente après la dernière décision ne fait pas
      // redevenir la demande « traitée seule » (mutant : MESSAGES_ATTENTE retiré de serviceApresLaDerniereDecision).
      const ouvert7 = t('2026-12-07T09:00:00Z');
      const [dec7] = await db.insert(s.decisions).values({
        passageId: p!.id, filId: 'fil-dec-t11PuisAttente', messageGmail: 'm-t11PuisAttente-2', versionRouteur: 'v-test', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x',
        codeMessage: 'T15' as never, actions: [], motif: 'm', regle: '§test', urgente: false, dossierId: ids2.t11PuisAttente, decideLe: plus(ouvert7, 300),
      }).returning();
      await db.insert(s.envois).values({ passageId: p!.id, decisionId: dec7!.id, filId: 'fil-dec-t11PuisAttente', messageGmail: 'm-t11PuisAttente-2', codeMessage: 'T15' as never, modele: 'm.md', messageId: '<t11PuisAttente-2@example.test>', statut: 'envoye', dossierId: ids2.t11PuisAttente, creeLe: plus(ouvert7, 301), envoyeLe: plus(ouvert7, 310) });
      const l = await lireDemandesSav(db, '2026-12-01', '2026-12-31', MAINTENANT);
      const par = Object.fromEntries(Object.entries(ids2).map(([nom, id]) => [nom, l.find((x) => x.id === id)?.traitement]));
      assert.deepEqual(par, { attentePartie: 'sans_reponse', attentePuisEquipe: 'equipe', attenteOmbre: 'sans_reponse', t11Partie: 'traite_seul', t11Ombre: 'aurait_traite_seul', t11PuisAttente: 'service_puis_equipe' });
      // Plancher : sur six demandes, seuls les deux témoins comptent pour le service seul.
      assert.equal(l.filter((x) => x.traitement === 'traite_seul' || x.traitement === 'aurait_traite_seul').length, 2);
    } finally {
      await base.sql`delete from routes_ombre where decision_id in (select id from decisions where dossier_id = any(${crees}))`;
      await base.sql`delete from envois_manuels where dossier_id = any(${crees})`;
      await base.sql`delete from envois where dossier_id = any(${crees})`;
      await base.sql`delete from decisions where dossier_id = any(${crees})`;
      await base.sql`delete from dossiers_fils where dossier_id = any(${crees})`;
      await base.sql`delete from dossiers where id = any(${crees})`;
      await base.sql`delete from fils where id like 'fil-dec-%'`;
    }
  });
});

describe('mode d\'envoi du service sur base réelle (§H.5)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let b: Base;
  before(async () => { b = ouvrir(URL_BASE!); });
  after(async () => { await b.fermer(); });
  const poser = async (valeurs: Record<string, string>) => {
    await b.sql`truncate parametres`;
    for (const [cle, valeur] of Object.entries(valeurs)) await b.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur})`;
  };
  const OUVERT = { envoi_actif: 'oui', mode_cron: 'envoi', mode_flux_1: 'envoi' };

  it('chaque flux a au moins une décision synthétique, toutes de ce flux ; un flux dont aucun code n\'est émis par le graphe (lot 1) n\'en a aucune', () => {
    assert.ok(FLUX.length >= 5);
    const nonEmis: string[] = []; // question_produit retiré au lot 5 (T15 branché), produit_defectueux et partenariat au lot 6 (T16, T18)
    for (const f of FLUX) {
      assert.equal(sortiesDuFlux(f).length > 0, !nonEmis.includes(f), f);
      for (const x of sortiesDuFlux(f)) assert.equal(fluxDeDecision(x), f, f);
    }
  });

  it('la décision synthétique suit le routeur : route d\'aujourd\'hui = celle des scénarios (la route, ou son exception du jour), comme dans les scénarios que core/route.test.ts rejoue', () => {
    const scenarios: { route_attendue: string; modele?: string | null; route_attendue_aujourdhui?: string; donnees?: { suiteFusion?: boolean; etatFil?: string } }[] = JSON.parse(readFileSync(new URL('../../fixtures/routage/scenarios.json', import.meta.url), 'utf8'));
    const codeDuModele = new Map(Object.entries(MODELES).map(([code, modele]) => [modele, code]));
    let compares = 0;
    for (const sc of scenarios) {
      // REPRISE-APRES-DEMANDE-1203 : réponse à T9 relue sous l'étape suite en ombre (r288, seul cas) : l'exception du jour vient de `suite_envoi` fermé, pas du code.
      if (sc.route_attendue !== 'modele_brow_x' || !sc.modele || (sc.donnees?.suiteFusion === true && sc.donnees.etatFil === 'EN_ATTENTE_PRECISION')) continue;
      const code = codeDuModele.get(sc.modele)!;
      const flux = Object.entries(FLUX_DU_CODE).find(([c]) => c === code)![1];
      const synthetique = sortiesDuFlux(flux).find((x) => x.codeMessage === code)!;
      assert.equal(synthetique.routeAujourdhui, sc.route_attendue_aujourdhui ?? sc.route_attendue, `${sc.modele}`);
      compares += 1;
    }
    assert.ok(compares >= 5, `scénarios de modèle comparés : ${compares}`);
  });

  it('rien posé : coupé', async () => {
    await poser({});
    assert.deepEqual(await lireModeEnvoiService(b.db), { mode: 'coupe', fluxOuverts: [] });
  });

  it('envoi actif, passage en envoi et flux en envoi : ouvert, avec le flux ouvert', async () => {
    await poser(OUVERT);
    assert.deepEqual(await lireModeEnvoiService(b.db), { mode: 'ouvert', fluxOuverts: ['flux_1'] });
  });

  // Lot 3 (2026-11-16, décision G1) : T9 ouverte au routeur ; le flux « precision » s'ouvre comme les autres, seulement tout posé à envoi.
  it('le flux « precision » ne porte que T9, ouverte depuis le lot 3 : ouvert tout posé à envoi, coupé sans envoi_actif', async () => {
    await poser({ envoi_actif: 'oui', mode_cron: 'envoi', mode_precision: 'envoi' });
    assert.deepEqual(await lireModeEnvoiService(b.db), { mode: 'ouvert', fluxOuverts: ['precision'] });
    await poser({ mode_cron: 'envoi', mode_precision: 'envoi' });
    assert.deepEqual(await lireModeEnvoiService(b.db), { mode: 'coupe', fluxOuverts: [] });
  });

  // Lot 1 (2026-11-16) : produit_defectueux (T16), partenariat (T18) avaient un code déclaré qu'aucune règle n'émettait. Lot 5 : question_produit (T15)
  // est émis par le graphe ; lot 6 : T16 et T18 le sont aussi, tous les flux s'ouvrent comme les autres.
  it('chaque flux qui a un code ou une route actifs s\'ouvre seul, « precision » compris (lot 3), hors flux dont aucun code n\'est émis (attendus écrits en dur)', async () => {
    const attendu: Record<string, boolean> = {
      flux_1: true, flux_2: true, flux_3: true, flux_4: true, precision: true, question_produit: true, produit_defectueux: true, partenariat: true,
      // Flux manquants (2026-11-23) : six flux nouveaux, chacun porte au moins un code du moteur.
      livraison_avant_achat: true, facture: true, professionnel: true, formation: true, code_promo_fidelite: true, frais_retour: true,
      remboursement_annulation: true, // argent, annulation et retour (2026-11-23)
    };
    assert.deepEqual(Object.keys(attendu).sort(), [...FLUX].sort());
    for (const [f, ouvert] of Object.entries(attendu)) {
      await poser({ envoi_actif: 'oui', mode_cron: 'envoi', [`mode_${f}`]: 'envoi' });
      assert.deepEqual((await lireModeEnvoiService(b.db)).fluxOuverts, ouvert ? [f] : [], f);
    }
  });

  it('une seule condition manque : coupé (MS14)', async () => {
    const manquants: Record<string, string>[] = [{ ...OUVERT, envoi_actif: 'non' }, { mode_cron: 'envoi', mode_flux_1: 'envoi' }, { ...OUVERT, mode_cron: 'ombre' }, { ...OUVERT, mode_cron: 'brouillon' },
      { ...OUVERT, mode_flux_1: 'ombre' }, { envoi_actif: 'oui', mode_cron: 'envoi' }, { ...OUVERT, disjoncteur_flux_1: 'ouvert' }, { ...OUVERT, interrupteur_arret: 'oui' }];
    for (const manque of manquants) {
      await poser(manque);
      assert.deepEqual(await lireModeEnvoiService(b.db), { mode: 'coupe', fluxOuverts: [] }, JSON.stringify(manque));
    }
  });

  it('un disjoncteur fermé ou un arrêt à non n\'empêchent pas l\'ouverture ; deux flux, un disjoncteur ouvert : l\'autre reste ouvert', async () => {
    await poser({ ...OUVERT, disjoncteur_flux_1: 'ferme', interrupteur_arret: 'non' });
    assert.equal((await lireModeEnvoiService(b.db)).mode, 'ouvert');
    await poser({ ...OUVERT, mode_flux_2: 'envoi', disjoncteur_flux_1: 'ouvert' });
    assert.deepEqual(await lireModeEnvoiService(b.db), { mode: 'ouvert', fluxOuverts: ['flux_2'] });
  });

  it('une valeur illisible rend « inconnu », jamais « ouvert »', async () => {
    for (const mauvaise of [{ ...OUVERT, mode_flux_1: 'Envoi' }, { ...OUVERT, mode_cron: 'Envoi' }, { ...OUVERT, envoi_actif: 'peut-être' }, { ...OUVERT, disjoncteur_flux_2: 'à moitié' }, { ...OUVERT, interrupteur_arret: 'x' }]) {
      await poser(mauvaise);
      assert.deepEqual(await lireModeEnvoiService(b.db), { mode: 'inconnu', fluxOuverts: [] }, JSON.stringify(mauvaise));
    }
  });

  it('concordance avec le verrou réel de l\'envoi (reglagesAvantEcriture, lireModeCron, lireModesFlux, modeEffectif) sur plusieurs réglages', async () => {
    const cas: Record<string, string>[] = [OUVERT, { ...OUVERT, mode_precision: 'envoi' }, { ...OUVERT, mode_flux_3: 'envoi', mode_flux_4: 'brouillon' }, { ...OUVERT, disjoncteur_flux_1: 'ouvert', mode_flux_2: 'envoi' }, { envoi_actif: 'oui', mode_cron: 'brouillon', mode_flux_1: 'envoi' }, {}];
    for (const c of cas) {
      await poser(c);
      const modeCron = await lireModeCron(b.db);
      const modes = await lireModesFlux(b.db);
      const attendus: string[] = [];
      for (const f of FLUX) {
        const r = await reglagesAvantEcriture(b.db, f);
        // les décisions réelles d'envoi d'un flux : une route du flux ou un message actif ; T9 (flux precision) est ouverte depuis le lot 3 (2026-11-16)
        const reelles = f === 'precision' ? [{ route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T9' }] : [{ route: f === 'flux_1' ? 'flux_1_A2' : f, routeAujourdhui: f === 'flux_1' ? 'flux_1_A2' : f }];
        if (!r.arret && r.envoiActif && !r.disjoncteurOuvert && reelles.some((x) => modeEffectif(modeCron, x, modes) === 'envoi')) attendus.push(f);
      }
      assert.deepEqual((await lireModeEnvoiService(b.db)).fluxOuverts, attendus, JSON.stringify(c));
    }
  });
});
