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
// Rôle d'administration le temps d'un appel (roleDe lit ADRESSES_ADMIN à chaque action) : témoin que la garde vise l'équipe seule.
async function enAdmin<T>(f: () => Promise<T>): Promise<T> {
  const avant = process.env.ADRESSES_ADMIN;
  process.env.ADRESSES_ADMIN = EQUIPE;
  try { return await f(); } finally { if (avant === undefined) delete process.env.ADRESSES_ADMIN; else process.env.ADRESSES_ADMIN = avant; }
}
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__valeurVide.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/modeles/commandes-modeles.ts') || context.parentURL?.includes('/modeles/commandes-valeurs.ts')) {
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

  // Revue adverse du lot V. V3 : une valeur écrite dans le texte par l'éditeur passe les MÊMES gardes que la liste « Ce qu'il me manque » (montant
  // « 14,99 € », donnée personnelle) ; V2 : T85, réponse retirée, ne s'enregistre, ne s'aperçoit ni ne se valide par l'équipe, et sa valeur ne se saisit pas.
  const outils = async () => {
    const { contenuActif } = await import('../../store/modeles.ts');
    const { empreinteModele, VARIABLES_PERMISES } = await import('../../core/modeles.ts');
    const { DOSSIER_MODELES_APP } = await import('./dossier-modeles.ts');
    const { decouperBloc, refusTexteEquipe } = await import('./modeles.ts');
    const db = (doublures.__valeurVide as { base: () => Base }).base();
    await db.sql`truncate modeles_versions, journal_reglages, valeurs_proposees restart identity cascade`;
    const formulaire = async (code: string, valeurs: Record<string, string>): Promise<FormData> => {
      const actif = await contenuActif(db.db, code as never, DOSSIER_MODELES_APP);
      const f = new FormData();
      for (const [k, v] of Object.entries({ code, confirme: 'oui', attendue: empreinteModele(actif), corps: decouperBloc(actif)!.corps, ...valeurs })) f.set(k, v);
      return f;
    };
    const compte = async (t: string): Promise<number> => (await db.sql.unsafe(`select count(*)::int as n from ${t}`))[0]!.n as number;
    const permises = (code: string) => (VARIABLES_PERMISES as Record<string, readonly string[]>)[code] ?? [];
    return { db, formulaire, compte, refusTexteEquipe, permises };
  };

  it('V3 : T76, un montant mal écrit ou une donnée personnelle dans une case du texte est refusé en mots, rien n\'est écrit ; « 19,90 € » est enregistré', async () => {
    const { enregistrerTexte, apercuTexte, enregistrer } = await import('../app/(app)/modeles/commandes-modeles.ts');
    const { db, formulaire, compte, refusTexteEquipe, permises } = await outils();
    const attendu = refusTexteEquipe('valeur_forme', null, permises('T76'));
    for (const mauvaise of ['environ vingt euros', '20 euros', 'appelez le 06 12 34 56 78']) {
      const r = await enregistrerTexte({ refus: null }, await formulaire('T76', { valeur_tarif_livraison_iles: mauvaise }));
      assert.equal(r.refus, attendu, mauvaise);
      const a = await apercuTexte({ erreur: null, objet: null, corps: null, pieces: [], sansNumero: null }, await formulaire('T76', { valeur_tarif_livraison_iles: mauvaise }));
      assert.equal(a.erreur, attendu, mauvaise);
    }
    assert.match(attendu, /14,99/);
    assert.deepEqual([await compte('modeles_versions'), await compte('journal_reglages')], [0, 0]);
    // Vérification du lot V : la case remplacée dans le texte même (sans son champ valeur_) ne contourne pas la garde, ni par l'éditeur de l'équipe,
    // ni par son aperçu, ni par l'éditeur complet (enregistrer) en rôle équipe.
    const horsCase = refusTexteEquipe('valeur_hors_case', null, permises('T76'));
    const remplacee = async (): Promise<FormData> => {
      const f = await formulaire('T76', {});
      f.set('corps', String(f.get('corps')).replace('{A_RENSEIGNER:tarif_livraison_iles}', 'environ vingt euros').replace('{A_RENSEIGNER:tarif_livraison_zone}', '20 euros'));
      return f;
    };
    assert.notEqual(String((await remplacee()).get('corps')), String((await formulaire('T76', {})).get('corps')), 'le corps porte bien les deux marqueurs');
    assert.equal((await enregistrerTexte({ refus: null }, await remplacee())).refus, horsCase);
    assert.equal((await apercuTexte({ erreur: null, objet: null, corps: null, pieces: [], sansNumero: null }, await remplacee())).erreur, horsCase);
    const { contenuActif } = await import('../../store/modeles.ts');
    const { DOSSIER_MODELES_APP } = await import('./dossier-modeles.ts');
    const complet = async (nom: string): Promise<FormData> => {
      const f = await formulaire('T76', {});
      const md = await contenuActif(db.db, 'T76', DOSSIER_MODELES_APP);
      assert.ok(md.includes(`{A_RENSEIGNER:${nom}}`), nom);
      f.set('contenu', md.replace(`{A_RENSEIGNER:${nom}}`, 'environ vingt euros'));
      return f;
    };
    await assert.rejects(enregistrer(await complet('tarif_livraison_iles')), (e) => e instanceof Redirection && e.cible === '/modeles/T76?refus=valeur_hors_case');
    assert.deepEqual([await compte('modeles_versions'), await compte('journal_reglages')], [0, 0]);
    // Témoin : la forme « 19,90 € » va jusqu'à l'enregistrement.
    await assert.rejects(enregistrerTexte({ refus: null }, await formulaire('T76', { valeur_tarif_livraison_iles: '19,90 €' })),
      (e) => e instanceof Redirection && e.cible.startsWith('/modeles/T76'));
    assert.equal(await compte('modeles_versions'), 1);
    // Témoin : l'administration garde l'éditeur complet libre (réécriture par Simon).
    await enAdmin(async () => assert.rejects(enregistrer(await complet('tarif_livraison_zone')), (e) => e instanceof Redirection && e.cible.startsWith('/modeles/T76?fait=')));
    assert.equal(await compte('modeles_versions'), 2);
  });

  it('V2 : T85 retirée, enregistrement, aperçu et validation refusés par l\'action ; sa valeur ne se saisit pas par la liste', async () => {
    const { enregistrerTexte, apercuTexte, validerTexte } = await import('../app/(app)/modeles/commandes-modeles.ts');
    const { enregistrerValeur } = await import('../app/(app)/modeles/commandes-valeurs.ts');
    const { db, formulaire, compte, refusTexteEquipe, permises } = await outils();
    const attendu = refusTexteEquipe('reponse_retiree', null, permises('T85'));
    const f = await formulaire('T85', { valeur_marque_non_distribuee: 'MY LAMINATION' });
    assert.equal((await enregistrerTexte({ refus: null }, f)).refus, attendu);
    assert.equal((await apercuTexte({ erreur: null, objet: null, corps: null, pieces: [], sansNumero: null }, f)).erreur, attendu);
    await assert.rejects(validerTexte(f), (e) => e instanceof Redirection && e.cible === '/modeles/T85?refus=reponse_retiree');
    const v = new FormData();
    v.set('cle', 'marque_non_distribuee'); v.set('version', ''); v.set('valeur', 'MY LAMINATION');
    await assert.rejects(enregistrerValeur(v), (e) => e instanceof Redirection && e.cible.includes('valeur=valeur_invalide'));
    assert.deepEqual([await compte('modeles_versions'), await compte('journal_reglages'), await compte('valeurs_proposees')], [0, 0, 0]);
    // Vérification du lot V : l'éditeur complet (enregistrer) et le retour à une version (revenir) sont refusés à l'équipe sur T85, rien n'est écrit.
    const { enregistrer, revenir } = await import('../app/(app)/modeles/commandes-modeles.ts');
    const { contenuActif } = await import('../../store/modeles.ts');
    const { DOSSIER_MODELES_APP } = await import('./dossier-modeles.ts');
    const md = await contenuActif(db.db, 'T85' as never, DOSSIER_MODELES_APP);
    assert.ok(md.includes('{A_RENSEIGNER:marque_non_distribuee}'));
    const complet = (code: string, contenu: string): FormData => {
      const g = new FormData();
      for (const [k, x] of Object.entries({ code, confirme: 'oui', attendue: String(f.get('attendue')), contenu })) g.set(k, x);
      return g;
    };
    const t85 = complet('T85', md.replace('{A_RENSEIGNER:marque_non_distribuee}', 'MY LAMINATION'));
    await assert.rejects(enregistrer(t85), (e) => e instanceof Redirection && e.cible === '/modeles/T85?refus=reponse_retiree');
    const retour = (version: string): FormData => { const g = new FormData(); g.set('code', 'T85'); g.set('version', version); g.set('attendue', String(f.get('attendue'))); return g; };
    await assert.rejects(revenir(retour('fichier')), (e) => e instanceof Redirection && e.cible === '/modeles/T85?refus=reponse_retiree');
    assert.deepEqual([await compte('modeles_versions'), await compte('journal_reglages')], [0, 0]);
    // Témoin de rôle : un ticket Futurlog (F1) reste refusé à l'équipe par la garde d'avant.
    await assert.rejects(enregistrer(complet('F1', 'x')), (e) => e instanceof Redirection && e.cible === '/modeles');
    // Témoin : l'administration réécrit T85 par l'éditeur complet (T85-MARQUES-VENDUES), puis l'équipe ne peut pas y revenir.
    await enAdmin(async () => assert.rejects(enregistrer(t85), (e) => e instanceof Redirection && e.cible === '/modeles/T85?fait=1'));
    assert.equal(await compte('modeles_versions'), 1);
    const apres = await contenuActif(db.db, 'T85' as never, DOSSIER_MODELES_APP);
    const { empreinteModele } = await import('../../core/modeles.ts');
    const r2 = new FormData(); r2.set('code', 'T85'); r2.set('version', '1'); r2.set('attendue', empreinteModele(apres));
    await assert.rejects(revenir(r2), (e) => e instanceof Redirection && e.cible === '/modeles/T85?refus=reponse_retiree');
    assert.equal(await compte('modeles_versions'), 1);
    await db.sql`truncate modeles_versions, journal_reglages restart identity cascade`;
    // Témoin : une valeur vide d'une réponse non retirée s'enregistre par la même action.
    const w = new FormData();
    w.set('cle', 'zone_principale'); w.set('version', ''); w.set('valeur', 'en Espagne');
    await assert.rejects(enregistrerValeur(w), (e) => e instanceof Redirection && e.cible.includes('valeur=corrigee'));
    assert.equal(await compte('valeurs_proposees'), 1);
  });
});
