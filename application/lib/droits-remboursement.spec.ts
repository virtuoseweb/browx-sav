// Fiche de feu vert du remboursement (H9, tranche 5) : droits et gestes des actions serveur de /remboursements par un APPEL des actions
// (validerRemboursement, refuserRemboursement, remboursementFait), jamais par une lecture de la source. Seules la session (auth.ts), la redirection
// (next/navigation) et le rafraîchissement (next/cache) sont remplacés ; la garde de rôle (roleDe, store/reglages.ts) et le magasin
// (store/remboursements.ts) sont les vrais. Hors liste : renvoi vers /connexion avant toute lecture de la base. Sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : chaque geste écrit en base, un double clic lit « déjà fait », une fiche d'essai refuse tout geste.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { creerFiche, lireFiche } from '../../store/remboursements.ts';

const MYRIAM = 'myriam@exemple.test';
const CINDY = 'cindy@exemple.test';
const INCONNUE = 'quelquun@exemple.test';
let courante = MYRIAM;
const lectures: string[] = [];
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
process.env.ADRESSES_ADMIN = 'simon@exemple.test';
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__droitsRemboursement = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM || a === CINDY,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    lectures.push('base');
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsRemboursement.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/remboursements/commandes-remboursement.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const actions = await import('../app/(app)/remboursements/commandes-remboursement.ts');
const formulaire = (champs: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};
const issue = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'aucune';
  } catch (e) {
    return e instanceof Redirection ? `redirection ${e.cible}` : `erreur ${(e as Error).message}`;
  }
};

describe('hors liste', () => {
  it('les trois gestes renvoient vers /connexion, base jamais lue', async () => {
    courante = INCONNUE;
    lectures.length = 0;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '1', confirme: 'oui', retour: '/remboursements' }))), 'redirection /connexion');
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: '1', motif: 'non due', retour: '/remboursements' }))), 'redirection /connexion');
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: '1', retour: '/remboursements' }))), 'redirection /connexion');
    assert.deepEqual(lectures, []);
  });
  it('session vide : renvoyée vers /connexion', async () => {
    courante = '';
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '1', confirme: 'oui' }))), 'redirection /connexion');
  });
});

describe('contrôles avant la base', () => {
  it('sans case cochée, motif trop court, id illisible : refusés sans lire la base ; un retour libre revient à la liste', async () => {
    courante = MYRIAM;
    lectures.length = 0;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '1', retour: '/dossiers/4' }))), 'redirection /dossiers/4?remboursement=confirmation_requise');
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: '1', motif: '  a ', retour: '/remboursements' }))), 'redirection /remboursements?remboursement=motif_invalide');
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: 'x', retour: 'https://ailleurs.invalid/' }))), 'redirection /remboursements?remboursement=introuvable');
    assert.deepEqual(lectures, []);
  });
});

describe('gestes sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let dossierId = 0;
  before(() => { reelle = ouvrir(URL_BASE!); });
  after(async () => { await reelle?.fermer(); reelle = null; });
  beforeEach(async () => {
    await reelle!.sql`truncate fiches_remboursement, dossiers_fils, dossiers, fils restart identity cascade`;
    await reelle!.sql`insert into fils (id, etat) values ('cccccccccccccccc', 'AUTO')`;
    const [d] = await reelle!.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    await reelle!.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, 'cccccccccccccccc')`;
    dossierId = d!.id as number;
  });
  const fiche = async (simulee = false): Promise<number> => {
    const r = await creerFiche(reelle!.db, { dossierId, commande: '#15432', regle: 'non_retire_revenu', simulee, montants: { totalPaye: 5000, portInitial: 590, dejaRembourse: 0 } });
    return r.id;
  };

  it('valider : auteur et heure gardés en base ; le double clic et la seconde personne lisent « déjà »', async () => {
    const id = await fiche();
    courante = MYRIAM;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui', retour: '/remboursements' }))), 'redirection /remboursements?remboursement=validee');
    let f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'a_faire_shopify');
    assert.equal(f?.valideePar, MYRIAM);
    assert.ok(f?.valideeLe instanceof Date);
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=deja');
    courante = CINDY;
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: String(id), motif: 'pas due' }))), 'redirection /remboursements?remboursement=deja');
    f = await lireFiche(reelle!.db, id);
    assert.equal(f?.valideePar, MYRIAM);
    assert.equal(f?.refuseePar, null);
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id), retour: `/dossiers/${dossierId}` }))), `redirection /dossiers/${dossierId}?remboursement=faite`);
    f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'faite');
    assert.equal(f?.faitePar, CINDY);
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=deja');
  });
  it('« Je l’ai fait » avant la validation : refusé, rien n’est écrit', async () => {
    const id = await fiche();
    courante = MYRIAM;
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=deja');
    assert.equal((await lireFiche(reelle!.db, id))?.etat, 'a_valider');
  });
  it('refuser : motif nettoyé gardé, auteur et heure gardés', async () => {
    const id = await fiche();
    courante = CINDY;
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: String(id), motif: '  la cliente   a renoncé ' }))), 'redirection /remboursements?remboursement=refusee');
    const f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'refusee');
    assert.equal(f?.refuseePar, CINDY);
    assert.equal(f?.motifRefus, 'la cliente a renoncé');
  });
  it('fiche d’essai : aucun geste, elle reste à valider ; fiche inconnue : introuvable', async () => {
    const id = await fiche(true);
    courante = MYRIAM;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=essai');
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: String(id), motif: 'essai refusé' }))), 'redirection /remboursements?remboursement=essai');
    const f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'a_valider');
    assert.equal(f?.valideePar, null);
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '999999', confirme: 'oui' }))), 'redirection /remboursements?remboursement=introuvable');
  });
});
