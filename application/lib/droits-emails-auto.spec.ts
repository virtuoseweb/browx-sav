// E-mails automatiques (EMAILS-AUTO-1222) : droits des actions serveur par un APPEL des actions. Seuls la session, la redirection et le rafraîchissement
// sont remplacés ; la garde de rôle et le magasin sont les vrais. Sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { lireEmail, listerEmails } from '../../store/emails-auto.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { EMAILS_AUTO, EVENEMENT_EQUIPE, REFUS_EMAIL, RETOUR_EMAIL } from './vocabulaire-emails-auto.ts';

const MYRIAM = 'myriam@exemple.test';
const SIMON = 'simon@exemple.test';
let courante = MYRIAM;
let lectures = 0;
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
process.env.ADRESSES_ADMIN = SIMON;
delete process.env.ANTHROPIC_API_KEY;
(globalThis as unknown as Record<string, unknown>).__droitsEmailsAuto = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM || a === SIMON,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    lectures++;
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsEmailsAuto.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/automatiques/commandes-emails-auto.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});
const a = await import('../app/(app)/emails/automatiques/commandes-emails-auto.ts');
const formulaire = (champs: Record<string, string | number>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, String(v));
  return f;
};
const issue = async (p: Promise<unknown>): Promise<unknown> => {
  try { return await p; } catch (e) { return e instanceof Redirection ? e.cible : `erreur ${(e as Error).message}`; }
};
const REPOS = { refus: null, version: 0 };
const TEXTE = { intitule: 'Merci', evenement: 'commande_passee', delai: '0', sujet: 'Merci', contenu: 'Bonjour {prenom},', piece: '' };

describe('e-mails automatiques : hors base', () => {
  it('hors liste : chaque geste renvoie vers /connexion, base jamais lue', async () => {
    courante = 'quelquun@exemple.test';
    lectures = 0;
    const f = formulaire({ ...TEXTE, id: 1, vers: 'active', relu: 'oui', consigne: 'x' });
    assert.equal(await issue(a.enregistrerEmailAuto(REPOS, f)), '/connexion');
    assert.equal(await issue(a.basculerEmailAuto(f)), '/connexion');
    assert.equal(await issue(a.retirerEmailAuto(f)), '/connexion');
    assert.equal(await issue(a.ecrireEmailAuto({ statut: 'repos', sujet: '', contenu: '', message: '', version: 0 }, f)), '/connexion');
    assert.equal(lectures, 0);
    courante = MYRIAM;
  });
  it('mots de l’écran : aucun mot interdit à l’équipe', () => {
    const textes = [
      ...Object.values(EMAILS_AUTO).map((v) => (typeof v === 'function' ? v(2) : v)), ...Object.values(REFUS_EMAIL), ...Object.values(RETOUR_EMAIL).map((r) => r.texte),
      ...Object.values(EVENEMENT_EQUIPE).flatMap((e) => [e.nom, e.quand, e.shopify ?? '']),
    ];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

describe('e-mails automatiques : gestes sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  const nettoyer = async () => { await reelle!.sql`delete from emails_auto where maj_par <> 'service'`; };
  before(() => { reelle = ouvrir(URL_BASE!); });
  beforeEach(async () => { courante = MYRIAM; await nettoyer(); });
  after(async () => { if (reelle !== null) { await nettoyer(); await reelle.fermer(); reelle = null; } });
  const creer = async () => {
    const cible = String(await issue(a.enregistrerEmailAuto(REPOS, formulaire(TEXTE))));
    const id = Number(/^\/emails\/automatiques\/(\d+)\?info=cree$/.exec(cible)?.[1]);
    return { id, vuLe: (await lireEmail(reelle!.db, id))!.majLe.toISOString() };
  };
  it('l’équipe crée un e-mail coupé ; un refus rend le message sans rien écrire', async () => {
    const { id } = await creer();
    assert.equal((await lireEmail(reelle!.db, id))?.actifDepuis, null);
    const n = (await listerEmails(reelle!.db)).length;
    assert.deepEqual(await issue(a.enregistrerEmailAuto(REPOS, formulaire({ ...TEXTE, contenu: '{lien_suivi}' }))), { refus: `${REFUS_EMAIL.variable_inconnue} {lien_suivi}`, version: 1 });
    assert.equal((await listerEmails(reelle!.db)).length, n);
  });
  it('activer : administration, case cochée, texte affiché ; couper : toute l’équipe', async () => {
    const { id, vuLe } = await creer();
    const page = `/emails/automatiques/${id}`;
    const activer = (p: Record<string, string> = {}) => issue(a.basculerEmailAuto(formulaire({ id, vu_le: vuLe, vers: 'active', relu: 'oui', ...p })));
    assert.equal(await activer(), `${page}?info=reserve`);
    courante = SIMON;
    assert.equal(await activer({ relu: '' }), `${page}?info=confirmer`);
    assert.equal(await activer({ vu_le: '2026-01-01T00:00:00.000Z' }), `${page}?info=change`);
    assert.equal((await lireEmail(reelle!.db, id))?.actifDepuis, null);
    assert.equal(await activer(), `${page}?info=active`);
    assert.notEqual((await lireEmail(reelle!.db, id))?.actifDepuis, null);
    courante = MYRIAM;
    assert.equal(await issue(a.basculerEmailAuto(formulaire({ id, vers: 'coupe' }))), `${page}?info=coupe`);
    assert.equal((await lireEmail(reelle!.db, id))?.actifDepuis, null);
  });
  it('retirer : l’e-mail quitte la liste ; écrire avec l’IA sans clé : dit, rien ne casse', async () => {
    const { id } = await creer();
    assert.equal(await issue(a.retirerEmailAuto(formulaire({ id }))), '/emails/automatiques?info=retire');
    assert.equal(await lireEmail(reelle!.db, id), null);
    const r = await a.ecrireEmailAuto({ statut: 'repos', sujet: '', contenu: '', message: '', version: 0 }, formulaire({ ...TEXTE, consigne: 'plus court' }));
    assert.deepEqual([r.statut, r.message], ['refus', EMAILS_AUTO.iaIndisponible]);
  });
});
