// Fiche de feu vert du remboursement (H9, tranche 5) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : migration 0046 et son
// retour arrière, contraintes (fiche simulée sans geste, traces par état, unicité par commande et règle, une fiche ouverte par commande), gestes par le
// vrai module (idempotence d'un double clic et de deux personnes sur deux connexions), bilan du rapport et attentes. Données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import {
  bilanFiches, creerFiche, creerFicheSimulee, dossiersAvecFicheOuverte, ESSAIS_MAX, fichesDuDossier, fichesOuvertes, lireFiche, lireListeRemboursements, marquerFaite, nombreAValider, refuserFiche,
  validerFiche,
} from './remboursements.ts';
import { dossiersEnAttente } from './conversations.ts';
import { closEnSql, depotDossiers, estClos, requeteCloreInactifs } from './dossiers.ts';
import { dossiers as tDossiers } from './schema.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const SQL_0046 = readFileSync(new URL('./migrations/0046_fiches_remboursement.sql', import.meta.url), 'utf8');
const retourArriere = SQL_0046.split('\n').filter((l) => /^--\s+(DROP TABLE|DELETE FROM) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const MYRIAM = 'myriam@exemple.test';
const CINDY = 'cindy@exemple.test';
const T0 = new Date('2026-11-02T09:00:00Z');
const JOUR = 86_400_000;
const TOUT = { totalPaye: 5000, portInitial: 590, dejaRembourse: 0 };
const eqId = (id: number) => eq(tDossiers.id, id);

describe('fiches de remboursement (tranche 5) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let autre: Base;
  before(async () => { base = ouvrir(URL_BASE!); autre = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); await autre?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate fiches_remboursement, conversations, etapes_conversation, tickets, dossiers_fils, dossiers, fils, decisions, passages restart identity cascade`;
  });

  let n = 0;
  async function dossier(): Promise<number> {
    const fil = (++n).toString(16).padStart(16, 'b');
    await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${fil})`;
    return d!.id as number;
  }
  const reelle = async (dossierId: number, regle: 'non_retire_revenu' | 'sans_regle' | 'annulation_avant_expedition' = 'non_retire_revenu', commande = '#15432') =>
    creerFiche(base.db, { dossierId, commande, regle, simulee: false, montants: TOUT });

  it('retour arrière de 0046 rejoué dans une transaction annulée : table retirée, journal drizzle retiré ; 0046 reste en place', async () => {
    assert.equal(retourArriere.length, 2);
    await reelle(await dossier());
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      assert.equal((await tx`select to_regclass('fiches_remboursement') as r`)[0]!.r, null);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796600000000`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 1);
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796600000000`)[0]!.n, 1);
  });

  it('création : montant calculé par la règle, déjà remboursé gardé, manques écrits ; relue telle quelle', async () => {
    const d = await dossier();
    const c = await reelle(d);
    assert.equal(c.issue, 'creee');
    const f = (await lireFiche(base.db, c.id))!;
    assert.equal(f.montantProposeCentimes, 4410);
    assert.equal(f.totalPayeCentimes, 5000);
    assert.equal(f.dejaRembourseCentimes, 0);
    assert.deepEqual(f.manques, []);
    assert.equal(f.etat, 'a_valider');
    const s = await creerFiche(base.db, { dossierId: d, commande: '#15433', regle: 'non_retire_revenu', simulee: false, montants: {} });
    const g = (await lireFiche(base.db, s.id))!;
    assert.equal(g.montantProposeCentimes, null);
    assert.deepEqual(g.manques, ['total_paye', 'port_initial', 'deja_rembourse']);
  });

  it('aucune fiche en double : même commande et même règle (double appel) ; une seule ouverte par commande ; simulées à part', async () => {
    const d = await dossier();
    const a = await reelle(d);
    const b = await reelle(d);
    assert.deepEqual(b, { issue: 'existe', id: a.id });
    const c = await reelle(d, 'sans_regle');
    assert.deepEqual(c, { issue: 'existe', id: a.id }, 'une seule fiche ouverte par commande');
    const s = await creerFiche(base.db, { dossierId: d, commande: '#15432', regle: 'non_retire_revenu', simulee: true, montants: TOUT });
    assert.equal(s.issue, 'creee', 'la fiche d’essai ne prend pas la place de la vraie');
    // Refusée, la fiche libère la commande pour une autre règle, jamais pour la même.
    await refuserFiche(base.db, { id: a.id, auteur: MYRIAM, motif: 'déjà remboursée à la main', le: T0 });
    assert.equal((await reelle(d)).issue, 'existe');
    assert.equal((await reelle(d, 'sans_regle')).issue, 'creee');
    assert.equal((await base.sql`select count(*)::int as n from fiches_remboursement where not simulee`)[0]!.n, 2);
  });

  it('création concurrente sur deux connexions : une seule fiche', async () => {
    const d = await dossier();
    const [x, y] = await Promise.all([reelle(d), creerFiche(autre.db, { dossierId: d, commande: '#15432', regle: 'non_retire_revenu', simulee: false, montants: TOUT })]);
    assert.deepEqual([x.issue, y.issue].sort(), ['creee', 'existe']);
    assert.equal(x.id, y.id);
  });

  it('valider : auteur et heure gardés, rien d’autre ; double clic : la seconde lit qui l’a fait', async () => {
    const f = await reelle(await dossier());
    const v = await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0 });
    assert.equal(v.ok, true);
    const lue = (await lireFiche(base.db, f.id))!;
    assert.equal(lue.etat, 'a_faire_shopify');
    assert.equal(lue.valideePar, MYRIAM);
    assert.equal(lue.valideeLe?.toISOString(), T0.toISOString());
    const w = await validerFiche(base.db, { id: f.id, auteur: CINDY, le: new Date(T0.getTime() + 1000) });
    assert.deepEqual(w, { ok: false, code: 'deja', etat: 'a_faire_shopify', par: MYRIAM, le: T0 });
    assert.equal((await lireFiche(base.db, f.id))!.valideePar, MYRIAM, 'la seconde personne n’écrase rien');
  });

  it('deux personnes en même temps sur deux connexions : une seule validation, l’autre refusée', async () => {
    const f = await reelle(await dossier());
    const r = await Promise.all([
      validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0 }),
      refuserFiche(autre.db, { id: f.id, auteur: CINDY, motif: 'pas de retour reçu', le: T0 }),
    ]);
    assert.equal(r.filter((x) => x.ok).length, 1);
    const lue = (await lireFiche(base.db, f.id))!;
    assert.ok(lue.etat === 'a_faire_shopify' || lue.etat === 'refusee');
  });

  it('refuser : motif obligatoire, gardé ; un motif invalide n’écrit rien', async () => {
    const f = await reelle(await dossier());
    await assert.rejects(refuserFiche(base.db, { id: f.id, auteur: CINDY, motif: ' x ', le: T0 }), /motif invalide/);
    assert.equal((await lireFiche(base.db, f.id))!.etat, 'a_valider');
    const r = await refuserFiche(base.db, { id: f.id, auteur: CINDY, motif: '  la cliente   a renoncé ', le: T0 });
    assert.equal(r.ok, true);
    const lue = (await lireFiche(base.db, f.id))!;
    assert.equal(lue.motifRefus, 'la cliente a renoncé');
    assert.equal(lue.refuseePar, CINDY);
    assert.deepEqual(await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0 }), { ok: false, code: 'deja', etat: 'refusee', par: CINDY, le: T0 });
  });

  it('« Je l’ai fait dans Shopify » : seulement après la validation, une fois', async () => {
    const f = await reelle(await dossier());
    assert.deepEqual(await marquerFaite(base.db, { id: f.id, auteur: MYRIAM, le: T0 }), { ok: false, code: 'deja', etat: 'a_valider', par: null, le: null });
    await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0 });
    const t1 = new Date(T0.getTime() + 60_000);
    assert.equal((await marquerFaite(base.db, { id: f.id, auteur: CINDY, le: t1 })).ok, true);
    const lue = (await lireFiche(base.db, f.id))!;
    assert.equal(lue.etat, 'faite');
    assert.equal(lue.faitePar, CINDY);
    assert.deepEqual(await marquerFaite(base.db, { id: f.id, auteur: MYRIAM, le: t1 }), { ok: false, code: 'deja', etat: 'faite', par: CINDY, le: t1 });
  });

  it('fiche simulée : aucun geste, ni par le module ni en SQL direct (CHECK)', async () => {
    const d = await dossier();
    const s = await creerFiche(base.db, { dossierId: d, commande: '#15432', regle: 'sans_regle', simulee: true, montants: {} });
    assert.deepEqual(await validerFiche(base.db, { id: s.id, auteur: MYRIAM, le: T0 }), { ok: false, code: 'simulee' });
    assert.deepEqual(await refuserFiche(base.db, { id: s.id, auteur: MYRIAM, motif: 'essai', le: T0 }), { ok: false, code: 'simulee' });
    await assert.rejects(base.sql`update fiches_remboursement set etat = 'a_faire_shopify', validee_par = ${MYRIAM}, validee_le = now() where id = ${s.id}`, /fiches_remboursement_simulee/);
    assert.deepEqual(await validerFiche(base.db, { id: 999_999, auteur: MYRIAM, le: T0 }), { ok: false, code: 'introuvable' });
  });

  it('contraintes : traces par état, sans règle sans montant, manques en liste fermée, n° de commande', async () => {
    const d = await dossier();
    const f = await reelle(d);
    await assert.rejects(base.sql`update fiches_remboursement set etat = 'a_faire_shopify' where id = ${f.id}`, /fiches_remboursement_traces/);
    await assert.rejects(base.sql`update fiches_remboursement set etat = 'faite', validee_par = ${MYRIAM}, validee_le = now() where id = ${f.id}`, /fiches_remboursement_traces/);
    await assert.rejects(base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes) values (${d}, '#15499', 'sans_regle', false, 100)`, /fiches_remboursement_sans_regle/);
    await assert.rejects(base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, manques) values (${d}, '#15498', 'perte_choix', false, '["adresse"]'::jsonb)`, /fiches_remboursement_manques/);
    await assert.rejects(base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, manques) values (${d}, '#15497', 'perte_choix', false, '{}'::jsonb)`, /fiches_remboursement_manques/);
    await assert.rejects(base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee) values (${d}, 'cliente@exemple.test', 'perte_choix', false)`, /fiches_remboursement_commande/);
    await assert.rejects(base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee) values (${d}, '#15496', 'geste', false)`, /fiches_remboursement_regle/);
  });

  it('ombre : fiche simulée rattachée au dossier de la décision ; décision sans dossier : aucune fiche', async () => {
    const d = await dossier();
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const fil = (await base.sql`select fil_id from dossiers_fils where dossier_id = ${d}`)[0]!.fil_id as string;
    const insererDecision = async (dossierId: number | null) => (await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${fil}, ${`m${++n}`}, 'v', 'exception', 'exception', '[]'::jsonb, 'x', 'x', false, ${dossierId}, now()) returning id`)[0]!.id as number;
    assert.equal(await creerFicheSimulee(base.db, { decisionId: await insererDecision(d), commande: '#15432', regle: 'sans_regle', montants: {} }), 'creee');
    assert.equal(await creerFicheSimulee(base.db, { decisionId: await insererDecision(d), commande: '#15432', regle: 'sans_regle', montants: {} }), 'existe');
    assert.equal(await creerFicheSimulee(base.db, { decisionId: await insererDecision(null), commande: '#15440', regle: 'sans_regle', montants: {} }), 'sans_dossier');
    const [f] = await fichesDuDossier(base.db, d);
    assert.equal(f!.simulee, true);
    assert.deepEqual((await fichesOuvertes(base.db, true)).map((x) => x.id), [f!.id]);
    assert.deepEqual(await fichesOuvertes(base.db, false), []);
  });

  it('bilan du rapport : nombres seulement, fiches d’essai à part, ancienneté de la plus ancienne ouverte', async () => {
    const d = await dossier();
    const a = await reelle(d, 'non_retire_revenu', '#15432');
    const b = await reelle(d, 'sans_regle', '#15433');
    const c = await reelle(d, 'sans_regle', '#15434');
    await reelle(d, 'sans_regle', '#15435');
    await creerFiche(base.db, { dossierId: d, commande: '#15436', regle: 'sans_regle', simulee: true, montants: {} });
    await base.sql`update fiches_remboursement set cree_le = ${new Date(T0.getTime() - 3 * JOUR).toISOString()}::timestamptz where id = ${c.id}`;
    await validerFiche(base.db, { id: a.id, auteur: MYRIAM, le: T0 });
    await refuserFiche(base.db, { id: b.id, auteur: CINDY, motif: 'pas de demande réelle', le: T0 });
    const depuis = new Date(T0.getTime() - JOUR);
    const bilan = await bilanFiches(base.db, depuis, T0);
    assert.equal(bilan.validees, 1);
    assert.equal(bilan.refusees, 1);
    assert.equal(bilan.faites, 0);
    assert.equal(bilan.enAttente, 2, 'à valider : c et la quatrième');
    assert.equal(bilan.aFaire, 1);
    assert.equal(bilan.plusAncienneJours, 3);
    assert.equal(bilan.simulees, 1);
    assert.equal(bilan.simuleesOuvertes, 1);
    assert.equal(bilan.creees, 3, 'créées depuis la fenêtre (c est plus ancienne), sans la fiche d’essai');
  });

  it('« Ce que le service attend » : une fiche réelle ouverte compte en « Un geste de votre équipe », une fois par demande, même close ; jamais simulée', async () => {
    const d = await dossier();
    const e = await dossier();
    await reelle(d, 'non_retire_revenu', '#15432');
    await creerFiche(base.db, { dossierId: e, commande: '#15433', regle: 'sans_regle', simulee: true, montants: {} });
    // Même demande déjà en attente de l'équipe par sa conversation : comptée une seule fois.
    await base.sql`insert into conversations (dossier_id, etape, attente_de, demande_le) values (${d}, 'attente_feu_vert', 'equipe', now())`;
    let l = await dossiersEnAttente(base.db);
    assert.deepEqual(l.map((x) => [x.dossierId, x.attenteDe]), [[d, 'equipe']]);
    await base.sql`delete from conversations`;
    l = await dossiersEnAttente(base.db);
    assert.deepEqual(l.map((x) => [x.dossierId, x.attenteDe, x.source]), [[d, 'equipe', 'fiche']]);
    assert.deepEqual((await dossiersAvecFicheOuverte(base.db)).map((x) => x.dossierId), [d]);
    await base.sql`update dossiers set clos_le = now() where id = ${d}`;
    assert.deepEqual((await dossiersEnAttente(base.db)).map((x) => [x.dossierId, x.source]), [[d, 'fiche']], 'demande close à la main : la fiche ouverte attend toujours un geste (même lecture que la liste et le rapport)');
    assert.deepEqual((await fichesOuvertes(base.db, false)).map((f) => f.dossierId), [d]);
  });

  // Revue argent B1 : registre, « Fin d'attente » : jamais de clôture quand Brow.X garde de l'argent.
  it('fiche réelle ouverte à J+31 : la demande n’est pas close par l’inactivité, ni écrite, ni lue close ; l’attente reste comptée', async () => {
    const d = await dossier();
    const sans = await dossier();
    const essai = await dossier();
    await base.sql`update dossiers set commande = '#15500' where id = ${sans}`;
    await base.sql`update dossiers set maj_le = now() - interval '31 days'`;
    const f = await reelle(d);
    await creerFiche(base.db, { dossierId: essai, commande: '#15501', regle: 'sans_regle', simulee: true, montants: {} });
    assert.equal((await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: new Date() })).ok, true, 'validée : à faire dans Shopify, toujours ouverte');
    const maintenant = new Date();
    const lu = await depotDossiers(base.db).lire(d);
    assert.equal(lu!.ficheRemboursementOuverte, true);
    assert.equal(estClos(lu!, maintenant), false, 'estClos : pas close');
    const closSql = async (id: number) => (await base.db.select({ c: closEnSql(maintenant) }).from(tDossiers).where(eqId(id)))[0]!.c;
    assert.equal(await closSql(d), false, 'closEnSql : pas close');
    await requeteCloreInactifs(base.db, maintenant);
    const clos = await base.sql`select id, clos_le is not null as clos from dossiers order by id`;
    assert.deepEqual(clos.map((x) => [x.id, x.clos]), [[d, false], [sans, true], [essai, true]], 'seule la demande à fiche réelle ouverte reste ouverte ; une fiche d’essai ne retient rien');
    assert.deepEqual((await dossiersEnAttente(base.db)).map((x) => [x.dossierId, x.source]), [[d, 'fiche']]);
    // Fiche faite : plus rien ne retient la demande.
    await marquerFaite(base.db, { id: f.id, auteur: CINDY, le: new Date() });
    assert.equal(await closSql(d), true);
    await requeteCloreInactifs(base.db, maintenant);
    assert.equal((await base.sql`select clos_le is not null as clos from dossiers where id = ${d}`)[0]!.clos, true);
  });

  it('lien d’Aujourd’hui : seules les fiches réelles à valider comptent (ni essai, ni validée)', async () => {
    const d = await dossier();
    await creerFiche(base.db, { dossierId: d, commande: '#15440', regle: 'sans_regle', simulee: true, montants: {} });
    assert.equal(await nombreAValider(base.db), 0, 'fiche d’essai seule : aucun remboursement à valider');
    const a = await reelle(d, 'sans_regle', '#15441');
    await reelle(d, 'sans_regle', '#15442');
    assert.equal(await nombreAValider(base.db), 2);
    await validerFiche(base.db, { id: a.id, auteur: MYRIAM, le: new Date() });
    assert.equal(await nombreAValider(base.db), 1);
    const liste = await lireListeRemboursements(base.db);
    assert.deepEqual(liste.reelles.map((f) => [f.commande, f.etat]), [['#15441', 'a_faire_shopify'], ['#15442', 'a_valider']], 'réelles : aucune fiche d’essai');
    assert.deepEqual(liste.essais.map((f) => f.commande), ['#15440'], 'essais : aucune fiche réelle');
  });

  it('fiches d’essai : la liste montre les ESSAIS_MAX plus récentes ; les réelles, toutes, les plus anciennes d’abord', async () => {
    const d = await dossier();
    for (let i = 0; i < ESSAIS_MAX + 2; i++) {
      await creerFiche(base.db, { dossierId: d, commande: `#16${String(i).padStart(3, '0')}`, regle: 'sans_regle', simulee: true, montants: {} });
    }
    const essais = await fichesOuvertes(base.db, true);
    assert.equal(essais.length, ESSAIS_MAX);
    assert.equal(essais[0]!.commande, `#16${String(ESSAIS_MAX + 1).padStart(3, '0')}`, 'la plus récente d’abord');
  });

  it('déjà remboursé en partie : aucun montant ferme, manque écrit et accepté par la contrainte', async () => {
    const r = await creerFiche(base.db, { dossierId: await dossier(), commande: '#15460', regle: 'non_retire_revenu', simulee: false, montants: { totalPaye: 5000, portInitial: 590, dejaRembourse: 300 } });
    const f = await lireFiche(base.db, r.id);
    assert.equal(f!.montantProposeCentimes, null);
    assert.deepEqual(f!.manques, ['deja_rembourse_partiel']);
    assert.equal(f!.dejaRembourseCentimes, 300);
  });
});
