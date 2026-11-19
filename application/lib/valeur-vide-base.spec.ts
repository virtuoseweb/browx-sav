// VALEUR-VIDE-BASE (lot A, 2026-11-19) : la saisie vide d'une valeur à renseigner est refusée en mots par le VRAI appel de l'action de l'équipe
// (enregistrerTexte), jusqu'au vrai magasin sur une base Postgres jetable locale (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ce fichier saute).
// Seules la session (auth.ts) et la redirection (next/navigation) sont remplacées ; la base est la vraie (lib/base.ts reçoit la base jetable). Le texte
// en vigueur est celui du fichier (aucune version en base) : rien n'est écrit, ni version ni journal.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
// Garde : une base qui n'est pas locale est refusée (jamais Neon ni la production).
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const EQUIPE = 'cindy@exemple.test';
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
let ouverte: Base | null = null;
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__valeurVide = {
  auth: async () => ({ user: { email: EQUIPE } }),
  autorisee: () => true,
  redirect: (cible: string) => { throw new Redirection(cible); },
  base: () => (ouverte ??= ouvrir(URL_BASE!)),
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__valeurVide.${n}(...a);`).join('\n'))}`;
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

describe('VALEUR-VIDE-BASE : saisie vide refusée par l\'action, magasin réel', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  after(async () => { await ouverte?.fermer(); });

  it('T33 : la case « à renseigner » laissée vide, rien d\'autre changé : refus en mots (valeur_vide), aucune version ni journal écrits ; remplie : enregistrée', async () => {
    const { enregistrerTexte } = await import('../app/(app)/modeles/commandes-modeles.ts');
    const { contenuActif } = await import('../../store/modeles.ts');
    const { empreinteModele } = await import('../../core/modeles.ts');
    const { DOSSIER_MODELES_APP } = await import('./dossier-modeles.ts');
    const { decouperBloc, marqueursDuTexte, refusTexteEquipe } = await import('./modeles.ts');
    const { VARIABLES_PERMISES } = await import('../../core/modeles.ts');
    const b = doublures.__valeurVide as { base: () => Base };
    const db = b.base();
    await db.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    const actif = await contenuActif(db.db, 'T33', DOSSIER_MODELES_APP);
    const corps = decouperBloc(actif)!.corps;
    const marqueurs = marqueursDuTexte(corps);
    assert.ok(marqueurs.length > 0, 'T33 garde au moins une valeur à renseigner');
    const formulaire = (valeurs: Record<string, string>): FormData => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ code: 'T33', confirme: 'oui', attendue: empreinteModele(actif), corps, ...valeurs })) f.set(k, v);
      return f;
    };
    const vides = Object.fromEntries(marqueurs.map((m) => [`valeur_${m}`, '   ']));
    const r = await enregistrerTexte({ refus: null }, formulaire(vides));
    assert.equal(r.refus, refusTexteEquipe('valeur_vide', null, (VARIABLES_PERMISES as Record<string, readonly string[]>).T33 ?? []));
    assert.ok((r.refus ?? '').length > 0);
    const compte = async (t: string): Promise<number> => (await db.sql.unsafe(`select count(*)::int as n from ${t}`))[0]!.n as number;
    assert.deepEqual([await compte('modeles_versions'), await compte('journal_reglages')], [0, 0], 'rien n\'est écrit');
    // Témoin : une valeur ordinaire va jusqu'à l'enregistrement (redirection vers la page du modèle, une version écrite).
    const remplies = Object.fromEntries(marqueurs.map((m) => [`valeur_${m}`, 'en Belgique']));
    await assert.rejects(enregistrerTexte({ refus: null }, formulaire(remplies)), (e) => e instanceof Redirection && e.cible.startsWith('/modeles/T33'));
    assert.equal(await compte('modeles_versions'), 1);
  });
});
