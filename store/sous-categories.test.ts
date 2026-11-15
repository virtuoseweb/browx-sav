// Sous-catégorie de « Autre » (migration 0024) sur une vraie base Postgres jetable (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ignoré) :
// dépôt du classifieur, interrupteur (absent = coupé), contraintes de la table (codes fermés, aucune colonne de texte client), intention de la route
// d'ombre qui remplace une ligne IA, lecture par décision et par dossier (dernière décision du routeur, repli sur le motif). Le chemin réel est
// executerSousCategories (core) avec le dépôt réel et un faux client Anthropic.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { executerSousCategories } from '../core/sous-categorie.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { sousCategories } from './schema-sous-categories.ts';
import { depotSousCategoriesReel, ecrireIntentionOmbre, sousCategorieActive } from './sous-categories.ts';
import { lireSousCategories, lireSousCategoriesDeDossiers, sousCategorieDe } from './sous-categories-lues.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('sous_categories (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: Base;
  let passage = 0;
  const ids: Record<string, number> = {};
  const dossierDe: Record<string, number> = {};

  before(async () => {
    base = ouvrir(URL_BASE!);
    const sql = base.sql;
    await sql`truncate passages, fils, decisions, sous_categories, parametres, dossiers restart identity cascade`;
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    passage = p!.id;
    await sql`insert into fils (id, etat) values ('f1', 'AUTO'), ('f2', 'HUMAIN'), ('f3', 'AUTO')`;
    for (const [i, nom] of ['f1', 'f2', 'f3'].entries()) {
      const [d] = await sql`insert into dossiers (etat, ouvert_le) values ('AUTO', now()) returning id`;
      dossierDe[nom] = d!.id;
      const motif = nom === 'f2' ? 'fil_humain' : 'intention_hors_perimetre_sans_flux';
      const [x] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, intention_a)
        values (${passage}, ${nom}, ${'m' + i}, 'v', 'exception', 'exception', '[]'::jsonb, ${motif}, 'x', false, ${d!.id}, ${nom === 'f2' ? null : 'hors_perimetre'}) returning id`;
      ids[nom] = x!.id;
    }
  });
  after(async () => {
    await base?.fermer();
  });

  const claude = (sous: string, appels: unknown[] = []) => ({
    messages: { create: async (p: unknown) => { appels.push(p); return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ sous_categorie: sous }) }], usage: { input_tokens: 50, output_tokens: 6 } }; } },
  });

  it('interrupteur absent = coupé : aucun appel, aucune ligne ; « oui » exact ouvre', async () => {
    assert.equal(await sousCategorieActive(base.db), false);
    const appels: unknown[] = [];
    const comptes = await executerSousCategories(depotSousCategoriesReel(base.db), claude('spam', appels), [{ decisionId: ids.f1!, objet: 'o', texte: 't' }]);
    assert.deepEqual(comptes, { sous_categorie_coupee: 1 });
    assert.equal(appels.length, 0);
    assert.equal((await base.db.select().from(sousCategories)).length, 0);
    await base.sql`insert into parametres (cle, valeur) values ('sous_categorie_active', 'Oui')`;
    assert.equal(await sousCategorieActive(base.db), false);
    await base.sql`update parametres set valeur = 'oui' where cle = 'sous_categorie_active'`;
    assert.equal(await sousCategorieActive(base.db), true);
  });

  it('interrupteur ouvert : une ligne par décision (code, modèle, jetons), jamais de texte ; un second passage ne rappelle rien', async () => {
    const appels: unknown[] = [];
    const cands = [{ decisionId: ids.f1!, objet: 'o', texte: 'Texte confidentiel' }, { decisionId: ids.f3!, objet: 'o', texte: 'Autre texte' }];
    const comptes = await executerSousCategories(depotSousCategoriesReel(base.db), claude('demarchage_commercial', appels), cands);
    assert.equal(comptes.sous_categories_ecrites, 2);
    assert.equal(appels.length, 2);
    const lignes = await base.db.select().from(sousCategories);
    assert.deepEqual(lignes.map((l) => [l.decisionId, l.source, l.sousCategorie, l.intention, l.modele, l.tokensEntree, l.tokensSortie]).sort(),
      [[ids.f1, 'ia', 'demarchage_commercial', null, 'claude-haiku-5-5', 50, 6], [ids.f3, 'ia', 'demarchage_commercial', null, 'claude-haiku-5-5', 50, 6]].sort());
    assert.ok(!JSON.stringify(lignes).includes('confidentiel'));
    const encore: unknown[] = [];
    assert.deepEqual(await executerSousCategories(depotSousCategoriesReel(base.db), claude('spam', encore), cands), {});
    assert.equal(encore.length, 0, 'déjà classées : aucun appel');
  });

  it('contraintes : code hors liste, ligne IA avec intention, ligne ombre sans intention ou avec code, décision inconnue : refusés', async () => {
    const sql = base.sql;
    await assert.rejects(sql`insert into sous_categories (decision_id, source, sous_categorie) values (${ids.f2!}, 'ia', 'inventee')`, /sous_categories_ia/);
    await assert.rejects(sql`insert into sous_categories (decision_id, source, sous_categorie, intention) values (${ids.f2!}, 'ia', 'spam', 'suivi_colis')`, /sous_categories_ia/);
    await assert.rejects(sql`insert into sous_categories (decision_id, source, intention) values (${ids.f2!}, 'ombre', 'inventee')`, /sous_categories_ombre/);
    await assert.rejects(sql`insert into sous_categories (decision_id, source, intention, sous_categorie) values (${ids.f2!}, 'ombre', 'suivi_colis', 'spam')`, /sous_categories_ombre/);
    await assert.rejects(sql`insert into sous_categories (decision_id, source) values (${ids.f2!}, 'autre')`, /sous_categories_source/);
    await assert.rejects(sql`insert into sous_categories (decision_id, source, sous_categorie) values (999999, 'ia', 'spam')`, /foreign key|violates/);
  });

  it('intention de la route d\'ombre : écrite pour une intention de la liste, remplace une ligne IA, rien pour une intention absente ou hors liste', async () => {
    assert.equal(await ecrireIntentionOmbre(base.db, ids.f2!, null), false);
    assert.equal(await ecrireIntentionOmbre(base.db, ids.f2!, 'inventee'), false);
    assert.equal((await lireSousCategories(base.db, [ids.f2!])).size, 0);
    assert.equal(await ecrireIntentionOmbre(base.db, ids.f2!, 'livre_non_recu'), true);
    assert.deepEqual([...(await lireSousCategories(base.db, [ids.f2!])).values()], [{ sousCategorie: null, intention: 'livre_non_recu' }]);
    // Une ligne IA sur f1 est remplacée par la lecture de la route d'ombre.
    assert.equal(await ecrireIntentionOmbre(base.db, ids.f1!, 'suivi_colis'), true);
    const [l] = await base.db.select().from(sousCategories).where((await import('drizzle-orm')).eq(sousCategories.decisionId, ids.f1!));
    assert.deepEqual([l!.source, l!.sousCategorie, l!.intention, l!.modele, l!.tokensEntree], ['ombre', null, 'suivi_colis', null, null]);
    await ecrireIntentionOmbre(base.db, ids.f1!, 'suivi_colis'); // idempotent
    assert.equal((await base.db.select().from(sousCategories)).length, 3);
  });

  it('lecture par dossier : ligne en base d\'abord, sinon le motif de la dernière décision du routeur ; un rejeu et une exception de l\'exécuteur sont ignorés', async () => {
    const sql = base.sql;
    // f3 : ligne IA ; f2 : intention d'ombre ; un dossier sans ligne retombe sur le motif.
    const [d] = await sql`insert into dossiers (etat, ouvert_le) values ('AUTO', now()) returning id`;
    await sql`insert into fils (id, etat) values ('f4', 'AUTO')`;
    await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, 'f4', 'm4', 'v', 'exception', 'exception', '[]'::jsonb, 'moins_de_3_mots', 'x', false, ${d!.id})`;
    // Décisions plus récentes à ignorer : un rejeu, une exception de l'exécuteur des envois.
    await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, 'f4', 'm5', 'v-rejeu', 'exception', 'exception', '[]'::jsonb, 'fil_humain', 'x', false, ${d!.id}),
             (${passage}, 'f4', 'envoi:9', 'v', 'exception', 'exception', '[]'::jsonb, 'envoi_annule_x', 'x', false, ${d!.id})`;
    const lues = await lireSousCategoriesDeDossiers(base.db, [dossierDe.f1!, dossierDe.f2!, dossierDe.f3!, d!.id, 987654]);
    assert.deepEqual(lues.get(dossierDe.f1!), { sousCategorie: null, intention: 'suivi_colis' });
    assert.deepEqual(lues.get(dossierDe.f2!), { sousCategorie: null, intention: 'livre_non_recu' });
    assert.deepEqual(lues.get(dossierDe.f3!), { sousCategorie: 'demarchage_commercial', intention: null });
    assert.deepEqual(lues.get(d!.id), { sousCategorie: 'message_court', intention: null });
    assert.equal(lues.has(987654), false);
    assert.deepEqual([...(await lireSousCategoriesDeDossiers(base.db, [])).keys()], []);
  });

  it('sousCategorieDe : la ligne, sinon le motif, sinon rien', () => {
    assert.deepEqual(sousCategorieDe('fil_humain', undefined), { sousCategorie: 'repondu_dans_gmail', intention: null });
    assert.deepEqual(sousCategorieDe('fil_humain', { sousCategorie: 'remerciement', intention: null }), { sousCategorie: 'remerciement', intention: null });
    assert.deepEqual(sousCategorieDe('motif_inconnu', undefined), { sousCategorie: null, intention: null });
    assert.deepEqual(sousCategorieDe('fil_humain', { sousCategorie: null, intention: null }), { sousCategorie: 'repondu_dans_gmail', intention: null });
  });

  // Décision neuve (fil et dossier à part) pour les cas qui ne doivent pas toucher aux trois fils de départ.
  let n = 0;
  async function decisionNeuve(motif = 'fil_humain'): Promise<number> {
    const sql = base.sql;
    n += 1;
    const [d] = await sql`insert into dossiers (etat, ouvert_le) values ('AUTO', now()) returning id`;
    await sql`insert into fils (id, etat) values (${'g' + n}, 'HUMAIN')`;
    const [x] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${'g' + n}, ${'mg' + n}, 'v', 'exception', 'exception', '[]'::jsonb, ${motif}, 'x', false, ${d!.id}) returning id`;
    return x!.id;
  }
  const ligne = async (id: number) => (await lireSousCategories(base.db, [id])).get(id);

  it('une intention vague de la route d\'ombre (autre_sav, sans_demande) n\'écrit rien : le fil garde « Répondu dans Gmail » (jamais « Autre »)', async () => {
    for (const intention of ['autre_sav', 'sans_demande']) {
      const id = await decisionNeuve();
      assert.equal(await ecrireIntentionOmbre(base.db, id, intention), false, intention);
      assert.equal(await ligne(id), undefined, intention);
      assert.deepEqual(sousCategorieDe('fil_humain', await ligne(id)), { sousCategorie: 'repondu_dans_gmail', intention: null });
    }
  });

  it('une ligne IA précise survit à une intention vague (hors_perimetre) ; une ligne IA « autre » est remplacée ; une intention précise remplace toujours', async () => {
    const sql = base.sql;
    const precise = await decisionNeuve();
    await sql`insert into sous_categories (decision_id, source, sous_categorie, modele, tokens_entree, tokens_sortie) values (${precise}, 'ia', 'demarchage_commercial', 'claude-haiku-5-5', 40, 5)`;
    await ecrireIntentionOmbre(base.db, precise, 'hors_perimetre');
    await ecrireIntentionOmbre(base.db, precise, 'autre_sav');
    assert.deepEqual(await ligne(precise), { sousCategorie: 'demarchage_commercial', intention: null }, 'le détail payé n\'est pas écrasé');
    const [l] = await sql`select source, modele, tokens_entree from sous_categories where decision_id = ${precise}`;
    assert.deepEqual([l!.source, l!.modele, l!.tokens_entree], ['ia', 'claude-haiku-5-5', 40]);

    const vague = await decisionNeuve();
    await sql`insert into sous_categories (decision_id, source, sous_categorie) values (${vague}, 'ia', 'autre')`;
    assert.equal(await ecrireIntentionOmbre(base.db, vague, 'hors_perimetre'), true);
    assert.deepEqual(await ligne(vague), { sousCategorie: null, intention: 'hors_perimetre' });

    await ecrireIntentionOmbre(base.db, precise, 'facture');
    assert.deepEqual(await ligne(precise), { sousCategorie: null, intention: 'facture' });
  });

  it('reprise des routes d\'ombre déjà écrites : la migration 0024 recopie l\'intention (A, sinon B), jamais une intention vague, sans écraser une ligne IA', async () => {
    const sql = base.sql;
    const cas: Record<string, [string | null, string | null]> = {
      a: ['livre_non_recu', 'suivi_colis'], b: [null, 'facture'], vagueA: ['autre_sav', null], vagueB: [null, 'sans_demande'], aucune: [null, null], ia: ['facture', null],
    };
    const dec: Record<string, number> = {};
    for (const [nom, [ia, ib]] of Object.entries(cas)) {
      dec[nom] = await decisionNeuve();
      const fil = (await sql`select fil_id from decisions where id = ${dec[nom]!}`)[0]!.fil_id;
      await sql`insert into routes_ombre (decision_id, fil_id, message_gmail, meme_message, version_decision, version_ombre, passage_id, route, route_aujourdhui, motif, regle,
        intention_a, intention_b, sans_classifieur, source) values (${dec[nom]!}, ${fil}, 'm', true, 'v', 'v', ${passage}, 'exception', 'exception', 'x', 'x', ${ia}, ${ib}, false, 'chaine')`;
    }
    await sql`insert into sous_categories (decision_id, source, sous_categorie) values (${dec.ia!}, 'ia', 'remerciement')`;
    const fichier = readFileSync(new URL('./migrations/0024_sous_categories.sql', import.meta.url), 'utf8');
    const reprise = fichier.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => /routes_ombre/i.test(x));
    assert.equal(reprise.length, 1, 'une instruction de reprise dans la migration');
    await sql.unsafe(reprise[0]!);
    await sql.unsafe(reprise[0]!); // rejouable
    assert.deepEqual(await ligne(dec.a!), { sousCategorie: null, intention: 'livre_non_recu' });
    assert.deepEqual(await ligne(dec.b!), { sousCategorie: null, intention: 'facture' });
    assert.equal(await ligne(dec.vagueA!), undefined);
    assert.equal(await ligne(dec.vagueB!), undefined);
    assert.equal(await ligne(dec.aucune!), undefined);
    assert.deepEqual(await ligne(dec.ia!), { sousCategorie: 'remerciement', intention: null });
  });
});
