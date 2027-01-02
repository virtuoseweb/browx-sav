// Fiche `demande_equipe` (REMBOURSEMENT-EQUIPE-1219, migration 0098) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : création
// par le vrai module (store/remboursements.ts creerFicheEquipe), double clic (une seule fiche, le second lit la fiche ouverte), fiche déjà ouverte par
// une règle (rien écrit), fiche `sans_regle` à valider requalifiée, demandes successives sur une commande (unicité partielle), contraintes de la
// migration, lecture par l'exécuteur (fichesARembourser). Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { creerFiche, creerFicheEquipe, fichesARembourser, lireFiche, refuserFiche, validerFiche } from './remboursements.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MYRIAM = 'myriam@exemple.test';
const CINDY = 'cindy@exemple.test';
const T0 = new Date('2026-12-19T09:00:00Z');

describe('fiche de remboursement demandée par l\'équipe sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let autre: Base;
  let dossierId: number;
  before(async () => { base = ouvrir(URL_BASE!); autre = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); await autre?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate fiches_remboursement, journal_reglages, dossiers_fils, dossiers, fils restart identity cascade`;
    await base.sql`insert into fils (id, etat) values ('eeeeeeeeeeeeeeee', 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, 'eeeeeeeeeeeeeeee')`;
    dossierId = d!.id as number;
  });
  const demande = (o: { db?: Base; centimes?: number; auteur?: string; motif?: string } = {}) => creerFicheEquipe((o.db ?? base).db, {
    dossierId, commande: '#15432', centimes: o.centimes ?? 1250, dejaRembourseCentimes: 0, totalPayeCentimes: 3000, auteur: o.auteur ?? MYRIAM, motif: o.motif ?? '  Geste   commercial ',
  });

  it('créée à valider : montant saisi, aucun manque, déjà remboursé relu gardé, auteur et motif gardés ; relue par l\'exécuteur', async () => {
    const r = await demande();
    assert.equal(r.issue, 'creee');
    const f = await lireFiche(base.db, r.id);
    assert.deepEqual([f?.regle, f?.etat, f?.simulee, f?.montantProposeCentimes, f?.dejaRembourseCentimes, f?.totalPayeCentimes, f?.manques, f?.demandeePar, f?.motifDemande],
      ['demande_equipe', 'a_valider', false, 1250, 0, 3000, [], MYRIAM, 'Geste commercial']);
    assert.deepEqual((await fichesARembourser(base.db)).map((x) => [x.id, x.regle, x.montantProposeCentimes]), [[r.id, 'demande_equipe', 1250]]);
  });

  it('double clic, et deux personnes en même temps sur deux connexions : une seule fiche, l\'autre lit la fiche ouverte', async () => {
    const [a, b] = await Promise.all([demande(), demande({ db: autre, auteur: CINDY, centimes: 900 })]);
    assert.deepEqual([a.issue, b.issue].sort(), ['creee', 'fiche_ouverte']);
    assert.equal(a.id, b.id);
    const c = await demande();
    assert.deepEqual(c, { issue: 'fiche_ouverte', id: a.id });
    assert.equal((await base.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 1);
  });

  it('verrou de la commande : une demande pendant l\'écriture d\'une autre fiche l\'attend, puis lit la fiche ouverte (jamais une erreur ni deux fiches)', async () => {
    let lacher!: () => void;
    const tenu = new Promise<void>((r) => { lacher = r; });
    let pris!: () => void;
    const verrouPris = new Promise<void>((r) => { pris = r; });
    const ecrite = autre.sql.begin(async (s) => {
      await s`select pg_advisory_xact_lock(hashtext('browx-sav:fiche:#15432'))`;
      pris();
      await tenu;
      await s`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes)
        values (${dossierId}, '#15432', 'perte_choix', false, 3000, 3000, 0)`;
    });
    await verrouPris;
    const p = demande();
    await new Promise((r) => setTimeout(r, 200));
    lacher();
    await ecrite;
    const r = await p;
    assert.equal(r.issue, 'fiche_ouverte');
    assert.equal((await base.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 1);
  });

  it('sens inverse : une demande de l\'équipe ouverte tient la commande ; le service qui crée sa fiche relit celle de l\'équipe (index partiel 0097 sans effet sur `fiches_remboursement_ouverte`)', async () => {
    const e = await demande();
    for (const regle of ['perte_choix', 'sans_regle'] as const) {
      const s = await creerFiche(base.db, { dossierId, commande: '#15432', regle, simulee: false, montants: { totalPaye: 3000, dejaRembourse: 0 } });
      assert.deepEqual(s, { issue: 'existe', id: e.id });
    }
    assert.equal((await base.sql`select count(*)::int as n from fiches_remboursement where simulee = false`)[0]!.n, 1);
  });

  it('une fiche à règle ouverte (ou validée) tient la commande : rien écrit, `fiche_ouverte`', async () => {
    const r = await creerFiche(base.db, { dossierId, commande: '#15432', regle: 'annulation_avant_expedition', simulee: false, montants: { totalPaye: 3000, dejaRembourse: 0 } });
    assert.deepEqual(await demande(), { issue: 'fiche_ouverte', id: r.id });
    assert.equal((await lireFiche(base.db, r.id))?.regle, 'annulation_avant_expedition');
  });

  it('fiche `sans_regle` à valider (demande de la cliente) : requalifiée en demande de l\'équipe ; validée ou rendue : laissée telle quelle', async () => {
    const r = await creerFiche(base.db, { dossierId, commande: '#15432', regle: 'sans_regle', simulee: false, montants: { dejaRembourse: 0 } });
    assert.deepEqual(await demande(), { issue: 'requalifiee', id: r.id });
    const f = await lireFiche(base.db, r.id);
    assert.deepEqual([f?.regle, f?.montantProposeCentimes, f?.manques, f?.demandeePar], ['demande_equipe', 1250, [], MYRIAM]);
    // Fiche née d'une autre demande de la même commande : elle suit la demande d'où la personne rembourse (l'e-mail part dans sa conversation).
    await base.sql`truncate fiches_remboursement restart identity cascade`;
    const [autre] = await base.sql`insert into dossiers (commande, etat) values ('#15432', 'NOUVEAU') returning id`;
    const x = await creerFiche(base.db, { dossierId: autre!.id, commande: '#15432', regle: 'sans_regle', simulee: false, montants: { dejaRembourse: 0 } });
    assert.deepEqual(await demande(), { issue: 'requalifiee', id: x.id });
    assert.equal((await lireFiche(base.db, x.id))?.dossierId, dossierId);
    await base.sql`truncate fiches_remboursement restart identity cascade`;
    const s = await creerFiche(base.db, { dossierId, commande: '#15432', regle: 'sans_regle', simulee: false, montants: { dejaRembourse: 0 } });
    assert.equal((await validerFiche(base.db, { id: s.id, auteur: CINDY, le: T0 })).ok, true);
    assert.deepEqual(await demande(), { issue: 'fiche_ouverte', id: s.id });
    assert.equal((await lireFiche(base.db, s.id))?.regle, 'sans_regle');
  });

  it('une fiche close (refusée) ne bloque pas : une nouvelle demande sur la même commande est créée (remboursements partiels successifs)', async () => {
    const a = await demande();
    assert.equal((await refuserFiche(base.db, { id: a.id, auteur: CINDY, motif: 'Pas maintenant', le: T0 })).ok, true);
    const b = await demande({ centimes: 400 });
    assert.equal(b.issue, 'creee');
    assert.notEqual(b.id, a.id);
  });

  it('motif, montant, auteur invalides : lève avant toute écriture', async () => {
    await assert.rejects(demande({ motif: ' a ' }), /motif invalide/);
    await assert.rejects(demande({ centimes: 0 }), /montant invalide/);
    await assert.rejects(demande({ auteur: '' }), /auteur invalide/);
    assert.equal((await base.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 0);
  });

  it('migration 0098 : demande sans auteur, sans motif, sans montant, simulée, ou auteur sur une autre règle : refusées par la base', async () => {
    const ins = (regle: string, extra: { par?: string | null; motif?: string | null; montant?: number | null; simulee?: boolean }) => base.sql`insert into fiches_remboursement
      (dossier_id, commande, regle, simulee, montant_propose_centimes, demandee_par, motif_demande)
      values (${dossierId}, '#15499', ${regle}, ${extra.simulee ?? false}, ${extra.montant === undefined ? 100 : extra.montant}, ${extra.par === undefined ? MYRIAM : extra.par}, ${extra.motif === undefined ? 'Motif fictif' : extra.motif})`;
    await assert.rejects(ins('demande_equipe', { par: null }), /fiches_remboursement_demande_equipe/);
    await assert.rejects(ins('demande_equipe', { motif: 'ab' }), /fiches_remboursement_demande_equipe/);
    await assert.rejects(ins('demande_equipe', { montant: null }), /fiches_remboursement_demande_equipe/);
    await assert.rejects(ins('demande_equipe', { simulee: true }), /fiches_remboursement_demande_equipe/);
    await assert.rejects(ins('perte_choix', {}), /fiches_remboursement_demande_equipe/);
    await ins('demande_equipe', {});
    // Unicité (commande, règle) gardée pour les autres règles.
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, refusee_par, refusee_le, motif_refus) values (${dossierId}, '#15498', 'perte_choix', false, 'refusee', ${CINDY}, now(), 'Motif fictif')`;
    await assert.rejects(base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee) values (${dossierId}, '#15498', 'perte_choix', false)`, /fiches_remboursement_commande_regle/);
  });
});
