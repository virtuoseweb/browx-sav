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
  validerFiche, annulerValidation, classerSansObjet, CLE_SANS_OBJET, CLE_VALIDATION_ANNULEE,
  issueRemboursementService, rattacherFicheAnnulation, reserverRemboursement, sommeServiceDuJour, PREFIXES_CLES_EXECUTEUR,
} from './remboursements.ts';
import { PREFIXES_EXECUTEUR } from './tableau.ts';
import { dossiersEnAttente } from './attentes.ts';
import { creerGeste } from './gestes.ts';
import { closEnSql, depotDossiers, estClos, requeteCloreInactifs } from './dossiers.ts';
import { dossiers as tDossiers } from './schema.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const SQL_0046 = readFileSync(new URL('./migrations/0046_fiches_remboursement.sql', import.meta.url), 'utf8');
const SQL_0047 = readFileSync(new URL('./migrations/0047_fiches_remboursement_sans_objet.sql', import.meta.url), 'utf8');
const SQL_0049 = readFileSync(new URL('./migrations/0049_fiches_remboursement_relecture.sql', import.meta.url), 'utf8');
const retourArriere0049 = SQL_0049.split('\n').filter((l) => /^--\s+(UPDATE|ALTER TABLE|DELETE FROM) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const retourArriere0047 = SQL_0047.split('\n').filter((l) => /^--\s+(UPDATE|ALTER TABLE|DELETE FROM) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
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
    await base.sql`truncate fiches_remboursement, journal_reglages, conversations, etapes_conversation, tickets, dossiers_fils, dossiers, fils, decisions, passages restart identity cascade`;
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
      await tx`drop table if exists envois_manuels_remboursement`; // 0107, retirée d'abord (sa clé étrangère)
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
  // Lot C, REMBOURSEMENTS-ECRAN-ALLEGE : annuler une validation faite par erreur, clore une fiche devenue sans objet (migration 0047).
  const journalDe = async (cle: string) => base.sql`select auteur, avant, apres, motif from journal_reglages where cle = ${cle} order by id`;

  it('annuler une validation : retour à « à valider », traces effacées, journal écrit dans la même transaction ; une seule fois', async () => {
    const f = await reelle(await dossier());
    assert.deepEqual(await annulerValidation(base.db, { id: f.id, auteur: CINDY, le: T0 }), { ok: false, code: 'deja', etat: 'a_valider', par: null, le: null }, 'rien à annuler');
    await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0 });
    const t1 = new Date(T0.getTime() + 60_000);
    // Revue adverse : une autre personne ne défait jamais la validation de Myriam (c'est Myriam qui rembourse) ; rien d'écrit, aucun journal.
    assert.deepEqual(await annulerValidation(base.db, { id: f.id, auteur: CINDY, le: t1 }), { ok: false, code: 'pas_vous', par: MYRIAM });
    assert.deepEqual(await classerSansObjet(base.db, { id: f.id, auteur: CINDY, le: t1 }), { ok: false, code: 'pas_vous', par: MYRIAM });
    assert.equal((await lireFiche(base.db, f.id))!.etat, 'a_faire_shopify');
    assert.equal((await journalDe(CLE_VALIDATION_ANNULEE)).length + (await journalDe(CLE_SANS_OBJET)).length, 0);
    const r = await annulerValidation(base.db, { id: f.id, auteur: MYRIAM.toUpperCase(), le: t1 });
    assert.equal(r.ok, true, 'la personne qui a validé, casse ignorée');
    const lue = (await lireFiche(base.db, f.id))!;
    assert.deepEqual([lue.etat, lue.valideePar, lue.valideeLe], ['a_valider', null, null]);
    const j = await journalDe(CLE_VALIDATION_ANNULEE);
    assert.equal(j.length, 1);
    assert.deepEqual([j[0]!.auteur, j[0]!.apres, j[0]!.motif], [MYRIAM.toUpperCase(), 'a_valider', `fiche ${f.id}`]);
    assert.deepEqual(JSON.parse(j[0]!.avant as string), { etat: 'a_faire_shopify', valideePar: MYRIAM, valideeLe: T0.toISOString() }, 'qui avait validé est gardé');
    assert.doesNotMatch(JSON.stringify(j), /15432/, 'jamais de n° de commande dans le journal');
    assert.equal((await annulerValidation(base.db, { id: f.id, auteur: MYRIAM, le: t1 })).ok, false, 'double clic : rien de plus');
    assert.equal((await journalDe(CLE_VALIDATION_ANNULEE)).length, 1);
    assert.equal((await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: t1 })).ok, true, 'la fiche se valide de nouveau');
    assert.equal((await annulerValidation(base.db, { id: f.id, auteur: CINDY, le: t1, admin: true })).ok, true, 'l’administration peut annuler');
    assert.equal((await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: t1 })).ok, true);
    await marquerFaite(base.db, { id: f.id, auteur: MYRIAM, le: t1 });
    assert.deepEqual(await annulerValidation(base.db, { id: f.id, auteur: CINDY, le: t1 }), { ok: false, code: 'deja', etat: 'faite', par: MYRIAM, le: t1 }, 'faite dans Shopify : plus d’annulation');
  });

  it('sans objet : depuis « à valider » ou validée (validation gardée), journal écrit ; la commande peut avoir une nouvelle fiche ; jamais une fiche d’essai', async () => {
    const d = await dossier();
    const a = await reelle(d);
    const t1 = new Date(T0.getTime() + 60_000);
    assert.equal((await classerSansObjet(base.db, { id: a.id, auteur: MYRIAM, le: t1 })).ok, true);
    const la = (await lireFiche(base.db, a.id))!;
    assert.deepEqual([la.etat, la.sansObjetPar, la.sansObjetLe?.toISOString(), la.valideePar], ['sans_objet', MYRIAM, t1.toISOString(), null]);
    assert.deepEqual(await classerSansObjet(base.db, { id: a.id, auteur: CINDY, le: t1 }), { ok: false, code: 'deja', etat: 'sans_objet', par: MYRIAM, le: t1 });
    assert.deepEqual(await dossiersAvecFicheOuverte(base.db), [], 'plus ouverte : n’attend plus de geste');
    const b = await reelle(d, 'annulation_avant_expedition');
    assert.equal(b.issue, 'creee', 'l’index « une ouverte par commande » est libéré');
    await validerFiche(base.db, { id: b.id, auteur: CINDY, le: T0 });
    assert.deepEqual(await classerSansObjet(base.db, { id: b.id, auteur: MYRIAM, le: t1 }), { ok: false, code: 'pas_vous', par: CINDY }, 'validée par Cindy : Myriam ne la clôt pas');
    assert.equal((await classerSansObjet(base.db, { id: b.id, auteur: CINDY, le: t1 })).ok, true);
    const lb = (await lireFiche(base.db, b.id))!;
    assert.deepEqual([lb.etat, lb.valideePar], ['sans_objet', CINDY], 'validée puis sans objet : la validation reste écrite');
    assert.deepEqual((await journalDe(CLE_SANS_OBJET)).map((l) => [l.avant, l.apres, l.motif]), [['a_valider', 'sans_objet', `fiche ${a.id}`], ['a_faire_shopify', 'sans_objet', `fiche ${b.id}`]]);
    const e = await creerFiche(base.db, { dossierId: d, commande: '#15432', regle: 'sans_regle', simulee: true, montants: {} });
    assert.deepEqual(await classerSansObjet(base.db, { id: e.id, auteur: MYRIAM, le: t1 }), { ok: false, code: 'simulee' });
    assert.deepEqual(await annulerValidation(base.db, { id: e.id, auteur: MYRIAM, le: t1 }), { ok: false, code: 'simulee' });
    await assert.rejects(base.sql`update fiches_remboursement set etat = 'sans_objet' where id = ${a.id + 100}`.then(() => base.sql`update fiches_remboursement set sans_objet_par = null where id = ${a.id}`), /fiches_remboursement_traces/, 'sans objet sans auteur : refusé par la contrainte');
  });

  it('retour arrière de 0047 rejoué dans une transaction annulée : fiche sans objet repassée refusée, état retiré ; 0047 reste en place', async () => {
    assert.equal(retourArriere0047.length, 10);
    const f = await reelle(await dossier());
    await classerSansObjet(base.db, { id: f.id, auteur: MYRIAM, le: T0 });
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere0047) await tx.unsafe(q);
      assert.deepEqual((await tx`select etat, refusee_par from fiches_remboursement where id = ${f.id}`).map((l) => [l.etat, l.refusee_par]), [['refusee', MYRIAM]]);
      await assert.rejects(tx`update fiches_remboursement set etat = 'sans_objet' where id = ${f.id}`.then(() => undefined), /fiches_remboursement_etat|column/);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await lireFiche(base.db, f.id))!.etat, 'sans_objet');
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796700000000`)[0]!.n, 1);
  });

  // Lot D, REMBOURSEMENT-RELECTURE : somme remboursée relue dans Shopify juste avant le geste (l'action serveur la lit ; ici, la valeur relue est passée).
  it('« Je valide » relu : somme inchangée, validée ; somme changée, fiche périmée, rien écrit ; non relue (null), validée sans vérification', async () => {
    const d = await dossier();
    const f = await reelle(d);
    assert.deepEqual(await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0, relu: 1250 }), { ok: false, code: 'perimee', relu: 1250 });
    assert.equal((await lireFiche(base.db, f.id))!.etat, 'a_valider', 'périmée : rien écrit');
    const v = await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0, relu: 0 });
    assert.equal(v.ok, true);
    const g = await reelle(d, 'annulation_avant_expedition', '#15433');
    assert.equal((await validerFiche(base.db, { id: g.id, auteur: CINDY, le: T0, relu: null })).ok, true);
    // Somme gardée inconnue (fiche d'avant le lot D) : non relue, validée.
    const h = await creerFiche(base.db, { dossierId: d, commande: '#15434', regle: 'sans_regle', simulee: false, montants: {} });
    assert.equal((await validerFiche(base.db, { id: h.id, auteur: CINDY, le: T0, relu: 900 })).ok, true);
  });

  it('« Je l\'ai fait » relu : la différence (relu − gardé) est écrite, jamais le total ; sans hausse : rien_rembourse, rien écrit ; non relue : faite sans différence', async () => {
    const d = await dossier();
    const f = await reelle(d);
    await validerFiche(base.db, { id: f.id, auteur: MYRIAM, le: T0 });
    assert.deepEqual(await marquerFaite(base.db, { id: f.id, auteur: MYRIAM, le: T0, relu: 0 }), { ok: false, code: 'rien_rembourse' });
    assert.equal((await lireFiche(base.db, f.id))!.etat, 'a_faire_shopify');
    const r = await marquerFaite(base.db, { id: f.id, auteur: MYRIAM, le: T0, relu: 4410 });
    assert.equal(r.ok, true);
    const lue = (await lireFiche(base.db, f.id))!;
    assert.deepEqual([lue.etat, lue.differenceRelueCentimes, lue.dejaRembourseCentimes], ['faite', 4410, 0]);
    // Somme gardée non nulle (déjà remboursé en partie à la création) : la différence, pas la somme relue.
    const h = await reelle(d, 'annulation_avant_expedition', '#15434');
    await base.sql`update fiches_remboursement set deja_rembourse_centimes = 1000 where id = ${h.id}`;
    await validerFiche(base.db, { id: h.id, auteur: MYRIAM, le: T0, relu: 1000 });
    assert.deepEqual(await marquerFaite(base.db, { id: h.id, auteur: MYRIAM, le: T0, relu: 1000 }), { ok: false, code: 'rien_rembourse' });
    assert.equal((await marquerFaite(base.db, { id: h.id, auteur: MYRIAM, le: T0, relu: 3500 })).ok, true);
    assert.equal((await lireFiche(base.db, h.id))!.differenceRelueCentimes, 2500);
    const g = await reelle(d, 'annulation_avant_expedition', '#15433');
    await validerFiche(base.db, { id: g.id, auteur: MYRIAM, le: T0 });
    assert.equal((await marquerFaite(base.db, { id: g.id, auteur: MYRIAM, le: T0, relu: null })).ok, true);
    assert.equal((await lireFiche(base.db, g.id))!.differenceRelueCentimes, null);
    await assert.rejects(base.sql`update fiches_remboursement set difference_relue_centimes = 0 where id = ${g.id}`.then(() => undefined), /fiches_remboursement_difference_relue/);
    await assert.rejects(base.sql`update fiches_remboursement set difference_relue_centimes = 10, etat = 'a_faire_shopify', faite_par = null, faite_le = null where id = ${g.id}`.then(() => undefined), /fiches_remboursement_difference_relue/);
  });

  it('migration 0049 : les deux manques nouveaux sont acceptés par la contrainte ; un code hors liste est refusé', async () => {
    const d = await dossier();
    const f = await creerFiche(base.db, { dossierId: d, commande: '#15432', regle: 'annulation_avant_expedition', simulee: false, montants: { dejaRembourse: 0, incoherence: 'montants_incoherents' } });
    assert.deepEqual((await lireFiche(base.db, f.id))!.manques, ['montants_incoherents']);
    await base.sql`update fiches_remboursement set manques = '["commande_non_payee"]'::jsonb where id = ${f.id}`;
    await assert.rejects(base.sql`update fiches_remboursement set manques = '["autre_chose"]'::jsonb where id = ${f.id}`.then(() => undefined), /fiches_remboursement_manques/);
  });

  it('retour arrière de 0049 rejoué dans une transaction annulée : manques nouveaux retirés, colonne retirée ; 0049 reste en place', async () => {
    assert.equal(retourArriere0049.length, 5);
    const d = await dossier();
    const f = await creerFiche(base.db, { dossierId: d, commande: '#15432', regle: 'annulation_avant_expedition', simulee: false, montants: { dejaRembourse: 0, incoherence: 'commande_non_payee' } });
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere0049) await tx.unsafe(q);
      assert.deepEqual((await tx`select manques from fiches_remboursement where id = ${f.id}`)[0]!.manques, []);
      assert.equal((await tx`select count(*)::int as n from information_schema.columns where table_name = 'fiches_remboursement' and column_name = 'difference_relue_centimes'`)[0]!.n, 0);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796900000000`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.deepEqual((await lireFiche(base.db, f.id))!.manques, ['commande_non_payee']);
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796900000000`)[0]!.n, 1);
  });

  // H13 : remboursement par le service. Un geste d'annulation RÉEL (clé étrangère geste_id) ; écritures par le vrai module, deux connexions pour la course.
  async function annulationDuService(dossierId: number, commande = '#15432'): Promise<number> {
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const fil = (++n).toString(16).padStart(16, 'e');
    await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${fil}, ${`m${n}`}, 'v', 'exception', 'exception', '[]'::jsonb, 'intention_annulation_sans_flux', '§3.1', false, ${dossierId}, now()) returning id`;
    const g = await creerGeste(base.db, { dossierId, decisionId: x!.id as number, filId: fil, messageGmail: `m${n}`, commande, type: 'annulation', voie: 'ticket_f6', position: 'auto' });
    return g.id;
  }
  const H13_MONTANTS = { totalPaye: 2990, portInitial: 0, dejaRembourse: 0 };
  const DEBUT = new Date('2026-11-20T00:00:00Z');
  const MAINTENANT = new Date('2026-11-20T10:00:00Z');

  it('H13 : rattacher crée la fiche liée au geste ; second appel : liée ; fiche « sans règle » à valider : requalifiée ; autre règle ouverte : conflit nommé', async () => {
    const d = await dossier();
    const g = await annulationDuService(d);
    const a = await rattacherFicheAnnulation(base.db, { dossierId: d, commande: '#15432', gesteId: g, montants: H13_MONTANTS });
    assert.equal('issue' in a && a.issue, 'creee');
    const f = (await base.sql`select regle, geste_id, montant_propose_centimes, etat from fiches_remboursement`)[0]!;
    assert.deepEqual([f.regle, f.geste_id, f.etat], ['annulation_avant_expedition', g, 'a_valider']);
    assert.deepEqual(await rattacherFicheAnnulation(base.db, { dossierId: d, commande: '#15432', gesteId: g, montants: H13_MONTANTS }), { conflit: 'fiche_tenue', id: (a as { id: number }).id }, 'déjà liée : tenue');
    const e = await dossier();
    const s = await creerFiche(base.db, { dossierId: e, commande: '#15433', regle: 'sans_regle', simulee: false, montants: {} });
    const g2 = await annulationDuService(e, '#15433');
    assert.deepEqual(await rattacherFicheAnnulation(base.db, { dossierId: e, commande: '#15433', gesteId: g2, montants: H13_MONTANTS }), { issue: 'requalifiee', id: s.id });
    assert.deepEqual((await base.sql`select regle, geste_id from fiches_remboursement where id = ${s.id}`)[0], { regle: 'annulation_avant_expedition', geste_id: g2 });
    const h = await dossier();
    const autreRegle = await creerFiche(base.db, { dossierId: h, commande: '#15434', regle: 'non_retire_revenu', simulee: false, montants: TOUT });
    const g3 = await annulationDuService(h, '#15434');
    assert.deepEqual(await rattacherFicheAnnulation(base.db, { dossierId: h, commande: '#15434', gesteId: g3, montants: H13_MONTANTS }), { conflit: 'fiche_tenue', id: autreRegle.id });
  });

  it('H13 : réserver puis issue « fait » ; jamais deux réservations ; une fiche en cours tient la commande (index ouverte)', async () => {
    const d = await dossier();
    const g = await annulationDuService(d);
    const { id } = (await rattacherFicheAnnulation(base.db, { dossierId: d, commande: '#15432', gesteId: g, montants: H13_MONTANTS })) as { id: number };
    const [a, b] = await Promise.all([
      reserverRemboursement(base.db, { id, plafondJourCentimes: 10000, debutJour: DEBUT, maintenant: MAINTENANT }),
      reserverRemboursement(autre.db, { id, plafondJourCentimes: 10000, debutJour: DEBUT, maintenant: MAINTENANT }),
    ]);
    assert.deepEqual([a.ok, b.ok].sort(), [false, true], 'une seule réservation');
    const pris = (a.ok ? a : b) as { ok: true; cle: string };
    assert.match(pris.cle, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.deepEqual(a.ok ? b : a, { ok: false, code: 'pris' });
    const r = (await base.sql`select etat, cle_idempotence, faite_par_service from fiches_remboursement where id = ${id}`)[0]!;
    assert.deepEqual([r.etat, r.cle_idempotence, r.faite_par_service], ['rembourse_en_cours', pris.cle, true]);
    assert.deepEqual(await creerFiche(base.db, { dossierId: d, commande: '#15432', regle: 'non_retire_revenu', simulee: false, montants: TOUT }), { issue: 'existe', id }, 'en cours : la commande est tenue');
    assert.equal(await issueRemboursementService(base.db, id, { statut: 'fait', refundId: 'gid://shopify/Refund/42', differenceCentimes: 2990 }, MAINTENANT), true);
    assert.equal(await issueRemboursementService(base.db, id, { statut: 'ambigu', detail: 'refund_ambigu' }, MAINTENANT), false, 'jamais deux issues');
    const f = (await base.sql`select etat, refund_id, faite_par, faite_le, difference_relue_centimes from fiches_remboursement where id = ${id}`)[0]!;
    assert.deepEqual([f.etat, f.refund_id, f.faite_par, f.difference_relue_centimes], ['faite', 'gid://shopify/Refund/42', null, 2990]);
    assert.notEqual(f.faite_le, null);
    assert.equal(await sommeServiceDuJour(base.db, DEBUT), 2990);
  });

  it('H13 : plafond du jour : en cours et ambigu comptent ; refus sûr : retour à l\'état d\'avant, clé effacée, place gardée', async () => {
    const ids: number[] = [];
    for (const c of ['#15440', '#15441', '#15442']) {
      const d = await dossier();
      ids.push(((await rattacherFicheAnnulation(base.db, { dossierId: d, commande: c, gesteId: await annulationDuService(d, c), montants: H13_MONTANTS })) as { id: number }).id);
    }
    const reserver = (id: number) => reserverRemboursement(base.db, { id, plafondJourCentimes: 6000, debutJour: DEBUT, maintenant: MAINTENANT });
    assert.equal((await reserver(ids[0]!)).ok, true);
    assert.equal(await issueRemboursementService(base.db, ids[0]!, { statut: 'ambigu', detail: 'refund_ambigu' }, MAINTENANT), true);
    assert.equal((await reserver(ids[1]!)).ok, true);
    assert.equal(await sommeServiceDuJour(base.db, DEBUT), 5980, 'ambigu + en cours');
    assert.deepEqual(await reserver(ids[2]!), { ok: false, code: 'plafond_atteint' });
    assert.equal(await issueRemboursementService(base.db, ids[1]!, { statut: 'refuse', detail: 'refund_refuse' }, MAINTENANT), true);
    const r = (await base.sql`select etat, cle_idempotence, faite_par_service, detail from fiches_remboursement where id = ${ids[1]!}`)[0]!;
    assert.deepEqual([r.etat, r.cle_idempotence, r.faite_par_service, r.detail], ['a_valider', null, false, 'refund_refuse']);
    assert.equal((await reserver(ids[2]!)).ok, true, 'la place libérée par le refus sert à la suivante');
    assert.equal(await issueRemboursementService(base.db, ids[0]!, { statut: 'fait', refundId: 'gid://shopify/Refund/7', differenceCentimes: 2990 }, MAINTENANT, 'ambigu'), true, 'ambigu conclu par la relecture');
  });

  it('H13 : contraintes : refund_id gid seul, clé UUID, faite par le service sans clé refusée, geste lié jamais sur une fiche simulée', async () => {
    const d = await dossier();
    const g = await annulationDuService(d);
    const { id } = (await rattacherFicheAnnulation(base.db, { dossierId: d, commande: '#15432', gesteId: g, montants: H13_MONTANTS })) as { id: number };
    await assert.rejects(base.sql`update fiches_remboursement set refund_id = 'gid://shopify/Refund/1' where id = ${id}`.then(() => undefined), /fiches_remboursement_service/);
    await assert.rejects(base.sql`update fiches_remboursement set faite_par_service = true, refund_id = '42', cle_idempotence = '3f2a9c1e-0b7d-4e5f-9a1b-2c3d4e5f6a7b', rembourse_le = now() where id = ${id}`.then(() => undefined), /fiches_remboursement_refund_id/);
    await assert.rejects(base.sql`update fiches_remboursement set cle_idempotence = 'abc' where id = ${id}`.then(() => undefined), /fiches_remboursement_cle_idempotence/);
    await assert.rejects(base.sql`update fiches_remboursement set faite_par_service = true where id = ${id}`.then(() => undefined), /fiches_remboursement_service/);
    await assert.rejects(base.sql`update fiches_remboursement set detail = 'Refund failed: card' where id = ${id}`.then(() => undefined), /fiches_remboursement_detail/);
    const s = await creerFiche(base.db, { dossierId: d, commande: '#15499', regle: 'sans_regle', simulee: true, montants: {} });
    await assert.rejects(base.sql`update fiches_remboursement set geste_id = ${g} where id = ${s.id}`.then(() => undefined), /fiches_remboursement_geste/);
  });
});

// H13, périmètre réglé : la conversation d'une fiche sans geste écarte les lignes de l'exécuteur par la même liste de préfixes que le tableau.
describe('FIL_DE_FICHE : préfixes des clés de l’exécuteur', () => {
  it('égaux à store/tableau.ts PREFIXES_EXECUTEUR', () => {
    assert.deepEqual([...PREFIXES_CLES_EXECUTEUR], [...PREFIXES_EXECUTEUR]);
  });
});
