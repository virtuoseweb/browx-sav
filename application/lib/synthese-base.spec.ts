// Lectures de la synthèse d'une tournée (SYNTHESE-TOURNEE-1224) sur une vraie base Postgres, jouées seulement quand SAV_TEST_DATABASE_URL pointe une base
// locale jetable déjà migrée (scripts/tests-base-ci.sh). Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { fichesRemboursement } from '../../store/schema-remboursements.ts';
import { derniereTournee, lireSynthese, lireValidations, tourneeEtVoisines } from './synthese-base.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const LE = new Date('2026-11-17T09:00:00Z');
const MAINTENANT = new Date('2026-11-17T12:00:00Z');

describe('synthèse d’une tournée : lectures sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let n = 0;
  const passage = async (statut: 'reussi' | 'echec' | 'en_cours' = 'reussi'): Promise<number> =>
    (await base.db.insert(s.passages).values({ statut, mode: 'envoi', debut: LE, fin: statut === 'en_cours' ? null : LE, comptes: {} }).returning())[0]!.id;
  const demande = async (passageId: number, o: { route?: string; version?: string; a?: string; urgente?: boolean; motif?: string } = {}): Promise<number> => {
    n += 1;
    const [d] = await base.db.insert(s.dossiers).values({ etat: 'HUMAIN', ouvertLe: LE, majLe: LE }).returning();
    await base.db.insert(s.fils).values({ id: `sy-${n}`, etat: 'HUMAIN' });
    await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: `sy-${n}`, lien: 'ouverture' } as never);
    await base.db.insert(s.decisions).values({
      passageId, filId: `sy-${n}`, messageGmail: `sy-m-${n}`, versionRouteur: o.version ?? 'v-test', route: (o.route ?? 'exception') as 'exception', routeAujourdhui: (o.route ?? 'exception') as 'exception',
      codeMessage: null, actions: [], motif: o.motif ?? 'produit_defectueux', regle: '§4', urgente: o.urgente ?? false, dossierId: d!.id, decideLe: LE,
      intentionA: (o.a ?? null) as null, intentionB: (o.a ?? null) as null,
    });
    return d!.id;
  };

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, dossiers, dossiers_fils restart identity cascade`;
  });
  after(async () => { await base?.fermer(); });

  it('aucune tournée, puis la dernière qui a traité une demande : ni un passage vide, ni un rejeu, ni un passage en cours', async () => {
    assert.equal(await derniereTournee(base.db), null);
    const p1 = await passage();
    await demande(p1);
    const p2 = await passage('echec');
    await demande(p2);
    await passage();
    await demande(await passage(), { version: 'v-test-rejeu' });
    await demande(await passage('en_cours'));
    assert.deepEqual(await derniereTournee(base.db), { id: p2, debut: LE, echec: true });
    assert.deepEqual((await tourneeEtVoisines(base.db, p1)), { tournee: { id: p1, debut: LE, echec: false }, precedente: null, suivante: p2 });
    assert.equal((await tourneeEtVoisines(base.db, 9999)).tournee, null);
  });

  it('une demande laissée à l’équipe est une réclamation à décider ; une réponse partie est celle de cette tournée seulement', async () => {
    const p = await passage();
    const d1 = await demande(p, { a: 'produit_defectueux', urgente: true });
    const d2 = await demande(p, { a: 'suivi_colis' });
    const [dec] = await base.db.select({ id: s.decisions.id }).from(s.decisions).where(eq(s.decisions.dossierId, d2));
    await base.db.insert(s.envois).values({ passageId: p, decisionId: dec!.id, dossierId: d2, filId: `sy-${n}`, messageGmail: `sy-m-${n}`, codeMessage: 'T1', modele: 'suivi', messageId: 'sy-envoi-1', statut: 'envoye', envoyeLe: LE });
    const r = await lireSynthese(base.db, p, MAINTENANT);
    assert.deepEqual([r.demandes, r.reponses, r.reclamations], [2, 1, 1]);
    const l1 = r.aVous.find((l) => l.dossier === d1)!;
    assert.deepEqual([l1.nature, l1.urgente, l1.reponse], ['reclamation', true, null]);
    const l2 = [...r.aVous, ...r.traitees].find((l) => l.dossier === d2)!;
    assert.equal(l2.reponse?.texte, null);
    assert.notEqual(l2.reponse, null);
  });

  it('réclamation ouverte et départ incertain lus dans cette tournée ; un passage sur une seule demande n’est pas une tournée', async () => {
    const p = await passage();
    const d1 = await demande(p, { a: 'erreur_preparation' });
    const d2 = await demande(p);
    const dec = await base.db.select({ id: s.decisions.id, d: s.decisions.dossierId, fil: s.decisions.filId }).from(s.decisions).where(eq(s.decisions.passageId, p));
    const de = (d: number) => dec.find((x) => x.d === d)!;
    await base.db.insert(s.tickets).values({ passageId: p, decisionId: de(d1).id, dossierId: d1, commande: '#15402', codeAction: 'F2', statut: 'cree' });
    await base.db.insert(s.envois).values({ passageId: p, decisionId: de(d2).id, dossierId: d2, filId: de(d2).fil, messageGmail: 'sy-m-x', codeMessage: 'T1', modele: 'suivi', messageId: 'sy-envoi-2', statut: 'ambigu' });
    const r = await lireSynthese(base.db, p, MAINTENANT);
    const l = [...r.aVous, ...r.traitees, ...r.suivies];
    assert.deepEqual([r.reponses, r.ouvertes], [0, 1]);
    assert.deepEqual(l.find((x) => x.dossier === d1)!.ticket, { nom: 'erreur de préparation', incertain: false });
    assert.equal(l.find((x) => x.dossier === d2)!.envoi, 'incertaine');
    const seul = await passage();
    await demande(seul);
    await base.db.update(s.passages).set({ comptes: { fil_seulement: 1 } }).where(eq(s.passages.id, seul));
    assert.equal((await derniereTournee(base.db))!.id, p);
  });

  it('à valider : rien sans fiche, puis le remboursement préparé avec son montant ; une fiche simulée n’y est jamais', async () => {
    assert.deepEqual(await lireValidations(base.db, MAINTENANT), []);
    const d = await demande(await passage(), { a: 'suivi_retour' });
    const fiche = { dossierId: d, commande: '#15400', regle: 'non_retire_revenu', montantProposeCentimes: 2490, creeLe: LE };
    await base.db.insert(fichesRemboursement).values([{ ...fiche, simulee: false }] as never);
    await base.db.insert(fichesRemboursement).values([{ ...fiche, commande: '#15401', simulee: true }] as never);
    const v = await lireValidations(base.db, MAINTENANT);
    assert.deepEqual(v.map((x) => [x.genre, x.commande, x.dossier, x.href]), [['remboursement', '#15400', d, '/remboursements']]);
    assert.match(v[0]!.texte, /24,90/);
  });
});
