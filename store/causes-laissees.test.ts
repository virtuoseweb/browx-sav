// CAUSE-MEME-MESSAGE-1219 sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : une demande reprise par l'équipe est comptée sous la
// cause de la simulation du même message, sinon sous la dernière simulation du fil.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { causesLaissees } from './causes-laissees.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-12-14T09:00:00Z');
const heure = (h: number): string => new Date(T0.getTime() + h * 3_600_000).toISOString();

describe('causes des demandes laissées sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passage: number;
  let n = 0;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate dossiers_fils, dossiers, fils, decisions, passages restart identity cascade`;
    passage = (await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`)[0]!.id as number;
  });

  async function fil(): Promise<{ id: number; fil: string }> {
    const f = (++n).toString(16).padStart(16, 'c');
    await base.sql`insert into fils (id, etat) values (${f}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (null, null, 'AUTO', ${heure(0)}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${f})`;
    return { id: d!.id as number, fil: f };
  }
  async function decision(d: { id: number; fil: string }, message: string, motif: string, h: number): Promise<number> {
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${passage}, ${d.fil}, ${`${d.fil}-${message}`}, 'v', 'exception', 'exception', '[]'::jsonb, ${motif}, 'x', false, ${d.id}, ${heure(h)}::timestamptz) returning id`;
    return x!.id as number;
  }
  async function simulation(decisionId: number, d: { fil: string }, o: { rang: number; message: string; route: string; motif: string; code?: string; h: number; inattendu?: object; masques?: string[] }): Promise<void> {
    await base.sql`insert into simulations (decision_id, fil_id, rang, rangs_du_fil, message_gmail, contexte_equipe_retire, version_ombre, passage_id, route, route_aujourdhui,
      code_message, actions, urgente, motif, regle, prenom_present, etape, sans_classifieur, source, calcule_le, etat_simule, faits_non_dates, reponse_equipe_le, texte_inattendu, faits_masques)
      values (${decisionId}, ${d.fil}, ${o.rang}, 2, ${`${d.fil}-${o.message}`}, ${o.rang > 1}, ${`vo${o.h}`}, ${passage}, ${o.route}, 'exception', ${o.code ?? null}, '[]'::jsonb, false, ${o.motif}, 'x', false,
        'moteur_passe', false, 'chaine', ${heure(o.h)}::timestamptz, null, false, null, ${o.inattendu === undefined ? null : JSON.stringify(o.inattendu)}::jsonb, ${o.masques ?? []})`;
  }
  const causes = async () => causesLaissees(base.db, new Date(T0.getTime() - 3_600_000));
  const parMotif = async (): Promise<Record<string, { decisions: number; reprises: number }>> =>
    Object.fromEntries((await causes()).map((c) => [c.motif, { decisions: c.decisions, reprises: c.reprises }]));

  it('fil repris : le premier message est compté sous la cause de SA simulation, pas sous celle de la suite du fil', async () => {
    const d = await fil();
    const x = await decision(d, 'm1', 'fil_humain', 1);
    await simulation(x, d, { rang: 1, message: 'm1', route: 'exception', motif: 'etat_non_relu', h: 2 });
    await simulation(x, d, { rang: 2, message: 'm2', route: 'exception', motif: 'reponse_apres_modele', h: 3 });
    assert.deepEqual(await parMotif(), { etat_non_relu: { decisions: 1, reprises: 1 } });
  });

  it('même message rejoué deux fois : la simulation la plus récente de ce message', async () => {
    const d = await fil();
    const x = await decision(d, 'm1', 'fil_humain', 1);
    await simulation(x, d, { rang: 1, message: 'm1', route: 'exception', motif: 'etat_non_relu', h: 2 });
    await simulation(x, d, { rang: 1, message: 'm1', route: 'modele_brow_x', motif: 'reprise', code: 'A12', h: 4 });
    await simulation(x, d, { rang: 2, message: 'm2', route: 'exception', motif: 'reponse_apres_modele', h: 5 });
    assert.deepEqual(await parMotif(), { fil_humain_ombre_repond_appris: { decisions: 1, reprises: 1 } });
  });

  it('message jamais rejoué : repli sur la dernière simulation du fil ; fil sans simulation : le retrait seul', async () => {
    const d = await fil();
    const x = await decision(d, 'm9', 'fil_humain', 1);
    await simulation(x, d, { rang: 1, message: 'm1', route: 'exception', motif: 'etat_non_relu', h: 2 });
    await simulation(x, d, { rang: 2, message: 'm2', route: 'aucune_action', motif: 'sans_demande', h: 3 });
    const seul = await fil();
    await decision(seul, 'm1', 'fil_humain', 1);
    assert.deepEqual(await parMotif(), { fil_humain_ombre_rien: { decisions: 1, reprises: 1 }, fil_humain: { decisions: 1, reprises: 0 } });
  });

  it('fil repris, état du colis retiré par la simulation : cause à part, jamais « lecture Futurlog en panne » ; sans masque, la cause du routeur reste', async () => {
    const d = await fil();
    const x = await decision(d, 'm1', 'fil_humain', 1);
    await simulation(x, d, { rang: 1, message: 'm1', route: 'exception', motif: 'etat_non_relu', h: 2, masques: ['futurlog_posterieur'] });
    const e = await fil();
    const y = await decision(e, 'm1', 'fil_humain', 1);
    await simulation(y, e, { rang: 1, message: 'm1', route: 'exception', motif: 'etat_non_relu', h: 2, masques: ['futurlog_non_date'] });
    assert.deepEqual(await parMotif(), { fil_humain_ombre_etat_non_date: { decisions: 1, reprises: 1 }, etat_non_relu: { decisions: 1, reprises: 1 } });
  });

  it('décision prise en direct : comptée « rattrapée » quand la simulation du même message aurait répondu, jamais pour une reprise ni pour un autre message', async () => {
    const d = await fil();
    const x = await decision(d, 'm1', 'intention_autre_sav_sans_flux', 1);
    await simulation(x, d, { rang: 1, message: 'm1', route: 'modele_brow_x', motif: 'reprise', code: 'A12', h: 2 });
    const e = await fil();
    const y = await decision(e, 'm1', 'intention_autre_sav_sans_flux', 1);
    await simulation(y, e, { rang: 1, message: 'm1', route: 'exception', motif: 'intention_autre_sav_sans_flux', h: 2 });
    const f = await fil();
    const z = await decision(f, 'm1', 'intention_autre_sav_sans_flux', 1);
    await simulation(z, f, { rang: 2, message: 'm2', route: 'modele_brow_x', motif: 'reprise', code: 'T21', h: 2 });
    const g = await fil();
    const w = await decision(g, 'm1', 'fil_humain', 1);
    await simulation(w, g, { rang: 1, message: 'm1', route: 'modele_brow_x', motif: 'reprise', code: 'A12', h: 2 });
    const c = Object.fromEntries((await causes()).map((k) => [k.motif, { decisions: k.decisions, rattrapees: k.rattrapees }]));
    assert.deepEqual(c, { intention_autre_sav_sans_flux: { decisions: 3, rattrapees: 1 }, fil_humain_ombre_repond_appris: { decisions: 1, rattrapees: 0 } });
  });

  it('comme l\'équipe : simulation du même message qui répond ET dernier jugement comparable ; jamais sur un écart grave, une simulation laissée ou sans jugement', async () => {
    const juger = async (decisionId: number, gravite: string, cause: string, version: string) => {
      const [sim] = await base.sql`select id from simulations where decision_id = ${decisionId} order by calcule_le desc, id desc limit 1`;
      await base.sql`insert into concordances (simulation_id, version_juge, verdict_juge, ecart, code_equipe, gestes_equipe, substantielle, theme, issue_equipe, issue_service, gravite, cause_gravite)
        values (${sim!.id}, ${version}, 'meme_intention', 'concordant', 'aucun', '{}'::text[], true, 'sans_objet', 'information', 'information', ${gravite}, ${cause})`;
    };
    const mk = async (route: string) => {
      const d = await fil();
      const x = await decision(d, 'm1', 'intention_autre_sav_sans_flux', 1);
      await simulation(x, d, { rang: 1, message: 'm1', route, motif: 'reprise', code: route === 'exception' ? undefined : 'A12', h: 2 });
      return x;
    };
    await juger(await mk('modele_brow_x'), 'issue_compatible', 'meme_processus', 'j1'); // compté
    await juger(await mk('modele_brow_x'), 'divergence_grave', 'ecriture_manquante', 'j1'); // écart net
    await mk('modele_brow_x'); // pas encore jugé
    await juger(await mk('exception'), 'laisse', 'laisser_justifie', 'j1'); // laissée aussi
    const c = Object.fromEntries((await causes()).map((k) => [k.motif, { decisions: k.decisions, rattrapees: k.rattrapees, commeEquipe: k.commeEquipe }]));
    assert.deepEqual(c, { intention_autre_sav_sans_flux: { decisions: 4, rattrapees: 3, commeEquipe: 1 } });
  });
  it('pièce non demandée : la raison du texte seul vient de la simulation du même message', async () => {
    const d = await fil();
    const x = await decision(d, 'm1', 'piece_jointe_inattendue', 1);
    await simulation(x, d, { rang: 1, message: 'm1', route: 'exception', motif: 'piece_jointe_inattendue', h: 2, inattendu: { route: 'exception', motif: 'divergence_ab', lu: true } });
    await simulation(x, d, { rang: 2, message: 'm2', route: 'exception', motif: 'piece_jointe_inattendue', h: 3, inattendu: { route: 'exception', motif: 'intention_autre_sav_sans_flux', lu: true } });
    assert.deepEqual(await parMotif(), { divergence_ab: { decisions: 1, reprises: 0 } });
  });
});
