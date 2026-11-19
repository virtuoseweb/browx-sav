// MODELES-APERCU-EQUIPE (lot C, 2026-11-19) : « Voir comme la cliente » par le VRAI appel de l'action de l'équipe (apercuTexte), jusqu'au vrai
// magasin sur une base Postgres jetable locale (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ce fichier saute). Seules la session (auth.ts) et la
// redirection (next/navigation) sont remplacées. L'aperçu rend le texte saisi comme la cliente le lira (variables d'exemple remplies, valeurs saisies
// en place, aucun marqueur `{…}` restant) et n'écrit rien : ni version, ni journal.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let ouverte: Base | null = null;
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__apercuEquipe = {
  auth: async () => ({ user: { email: 'cindy@exemple.test' } }),
  autorisee: () => true,
  redirect: (cible: string) => { throw new Error(`redirection ${cible}`); },
  base: () => (ouverte ??= ouvrir(URL_BASE!)),
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__apercuEquipe.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/modeles/commandes-modeles.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

describe('MODELES-APERCU-EQUIPE : aperçu du texte saisi, rien d’écrit', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  after(async () => { await ouverte?.fermer(); });

  it('T33 : le texte modifié est rendu comme la cliente le lira, valeurs en place, sans aucune case `{…}` ; aucune version ni journal', async () => {
    const { apercuTexte } = await import('../app/(app)/modeles/commandes-modeles.ts');
    const { contenuActif } = await import('../../store/modeles.ts');
    const { empreinteModele } = await import('../../core/modeles.ts');
    const { DOSSIER_MODELES_APP } = await import('./dossier-modeles.ts');
    const { decouperBloc, marqueursDuTexte } = await import('./modeles.ts');
    const db = (doublures.__apercuEquipe as { base: () => Base }).base();
    await db.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    const actif = await contenuActif(db.db, 'T33', DOSSIER_MODELES_APP);
    const [tete, ...reste] = decouperBloc(actif)!.corps.split('\n');
    const corps = [tete, 'Phrase ajoutée pour l’aperçu.', ...reste].join('\n');
    const f = new FormData();
    for (const [k, v] of Object.entries({ code: 'T33', attendue: empreinteModele(actif), corps })) f.set(k, v);
    for (const m of marqueursDuTexte(corps)) f.set(`valeur_${m}`, 'en Belgique');
    const vide = { erreur: null, objet: null, corps: null, pieces: [], sansNumero: null };
    const r = await apercuTexte(vide, f);
    assert.equal(r.erreur, null);
    assert.ok(r.corps?.includes('Phrase ajoutée pour l’aperçu.'), 'le texte saisi, pas celui en vigueur');
    assert.ok(r.corps?.includes('en Belgique'), 'la valeur saisie à sa place');
    assert.ok(!/[{}]/.test(r.corps ?? '{'), 'aucune case laissée : variables d’exemple remplies');
    const compte = async (t: string): Promise<number> => (await db.sql.unsafe(`select count(*)::int as n from ${t}`))[0]!.n as number;
    assert.deepEqual([await compte('modeles_versions'), await compte('journal_reglages')], [0, 0], 'rien n’est écrit');
    // Refus en mots, comme à l'enregistrement : un code hors des réponses de l'équipe (ticket Futurlog).
    // Sans la garde, le texte irait jusqu'au magasin et au parseur (autre refus, ou rendu) : seul le refus « code » est attendu.
    const { refusTexteEquipe } = await import('./modeles.ts');
    const g = new FormData();
    g.set('code', 'F1');
    g.set('corps', corps);
    const refus = await apercuTexte(vide, g);
    assert.deepEqual([refus.erreur, refus.corps], [refusTexteEquipe('code_inconnu', null, []), null]);
  });

  it('MODELES-JOURNAL-RETOUR-FICHIER : un retour au texte d’origine (écrit au journal seulement) est relu pour « Les changements de ce texte »', async () => {
    const { contenuActif, enregistrerModele, revenirAuFichier, requeteRetoursAuFichier } = await import('../../store/modeles.ts');
    const { empreinteModele } = await import('../../core/modeles.ts');
    const { DOSSIER_MODELES_APP } = await import('./dossier-modeles.ts');
    const db = (doublures.__apercuEquipe as { base: () => Base }).base();
    await db.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    const origine = await contenuActif(db.db, 'T33', DOSSIER_MODELES_APP);
    const modifie = origine.replace('```\n', '```\nPhrase de test.\n');
    assert.notEqual(modifie, origine);
    await enregistrerModele(db.db, { auteur: 'cindy@exemple.test', code: 'T33', contenu: modifie, attendue: empreinteModele(origine) }, DOSSIER_MODELES_APP);
    assert.deepEqual(await requeteRetoursAuFichier(db.db, 'T33', 20), [], 'un enregistrement n’est pas un retour');
    await revenirAuFichier(db.db, { auteur: 'myriam@exemple.test', code: 'T33', attendue: empreinteModele(modifie) }, DOSSIER_MODELES_APP);
    const l = await requeteRetoursAuFichier(db.db, 'T33', 20);
    assert.deepEqual(l.map((x) => x.auteur), ['myriam@exemple.test']);
    assert.ok(l[0]!.le instanceof Date);
    assert.deepEqual(await requeteRetoursAuFichier(db.db, 'T1', 20), [], 'un autre texte n’en hérite pas');
  });
});
