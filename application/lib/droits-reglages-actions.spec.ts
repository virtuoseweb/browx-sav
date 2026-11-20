// H13, lot A : réglages des actions du service par la VRAIE action serveur de /reglages (commandes-reglages.ts changer), jamais par une lecture de la
// source. Seules la session (auth.ts), la redirection, le rafraîchissement et l'accès à la base sont remplacés ; le rôle (roleDe), le magasin
// (store/reglages.ts changerReglage) et le journal sont les vrais. Le panneau « Ce qui partira seul » (case `panneau`) est exigé pour la position
// automatique, les plafonds et les preuves du premier appel ; des chiffres de mesure postés par le formulaire ne sont jamais crus.
// Sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) ; aucun appel externe.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';

const MYRIAM = 'myriam@exemple.test';
const SIMON = 'simon@exemple.test';
let courante = MYRIAM;
const lectures: string[] = [];
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
process.env.ADRESSES_ADMIN = SIMON;
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__droitsReglages = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM || a === SIMON,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    lectures.push('base');
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsReglages.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/reglages/commandes-reglages.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const { changer } = await import('../app/(app)/reglages/commandes-reglages.ts');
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
    return e instanceof Redirection ? e.cible : `erreur ${(e as Error).message}`;
  }
};

describe('réglages des actions par l’action serveur, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(() => { reelle = ouvrir(URL_BASE!); });
  after(async () => { await reelle?.fermer(); reelle = null; });
  beforeEach(async () => {
    await reelle!.sql`truncate journal_reglages, parametres restart identity cascade`;
    courante = SIMON;
  });
  const valeur = async (cle: string): Promise<string | null> => ((await reelle!.sql`select valeur from parametres where cle = ${cle}`)[0]?.valeur as string | undefined) ?? null;
  const journal = async () => reelle!.sql`select auteur, cle, avant, apres, motif from journal_reglages order by id`;

  it('automatique : l’administration avec le panneau coché ; sans panneau, refusé et rien d’écrit ; la mesure postée n’est jamais crue', async () => {
    assert.equal(await issue(changer(formulaire({ cle: 'geste_annulation', valeur: 'auto', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await valeur('geste_annulation'), null);
    assert.equal((await journal()).length, 0);
    assert.equal(await issue(changer(formulaire({ cle: 'geste_annulation', valeur: 'auto', confirme: 'oui', panneau: 'oui', mesure: '999/999/0' }))), '/reglages?fait=geste_annulation');
    assert.equal(await valeur('geste_annulation'), 'auto');
    const [l] = await journal();
    assert.deepEqual({ ...l }, { auteur: SIMON, cle: 'geste_annulation', avant: null, apres: 'auto', motif: 'panneau;aucune_mesure' });
  });
  it('revue H13 : formulaire forgé, automatique du renvoi ou de la réponse tirée de la base : refusé par le magasin (non_disponible), rien d’écrit ; adresse : acceptée (l’exécuteur la finit seul)', async () => {
    for (const cle of ['geste_renvoi', 'geste_reponse_base']) {
      assert.equal(await issue(changer(formulaire({ cle, valeur: 'auto', confirme: 'oui', panneau: 'oui' }))), '/reglages?refus=non_disponible', cle);
      assert.equal(await valeur(cle), null, cle);
    }
    assert.equal((await journal()).length, 0);
    assert.equal(await issue(changer(formulaire({ cle: 'geste_adresse', valeur: 'auto', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=geste_adresse');
  });
  it('l’équipe ne monte jamais (automatique, plafond, preuve), même panneau coché ; elle coupe', async () => {
    courante = MYRIAM;
    for (const [cle, v] of [['geste_remboursement', 'auto'], ['remboursement_auto_max_centimes', '5000'], ['preuve_refundcreate', 'oui'], ['geste_adresse', 'confirme']] as const) {
      assert.equal(await issue(changer(formulaire({ cle, valeur: v, confirme: 'oui', panneau: 'oui' }))), '/reglages?refus=reserve_admin', cle);
      assert.equal(await valeur(cle), null, cle);
    }
    assert.equal(await issue(changer(formulaire({ cle: 'geste_remboursement', valeur: 'coupe', confirme: 'oui' }))), '/reglages?fait=geste_remboursement');
    assert.equal(await valeur('geste_remboursement'), 'coupe');
    // L'équipe peut ouvrir l'arrêt de sûreté des actions (sens d'arrêt), jamais le refermer.
    assert.equal(await issue(changer(formulaire({ cle: 'disjoncteur_gestes', valeur: 'ouvert', confirme: 'oui' }))), '/reglages?fait=disjoncteur_gestes');
    assert.equal(await issue(changer(formulaire({ cle: 'disjoncteur_gestes', valeur: 'ferme', confirme: 'oui', verifie: 'oui' }))), '/reglages?refus=reserve_admin');
  });
  it('plafond et preuve : administration et panneau, journalisés ; retirés de même (aucun, non)', async () => {
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_auto_max_centimes', valeur: '5000', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_auto_max_centimes', valeur: '5000', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=remboursement_auto_max_centimes');
    assert.equal(await issue(changer(formulaire({ cle: 'preuve_refundcreate', valeur: 'oui', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=preuve_refundcreate');
    assert.equal(await issue(changer(formulaire({ cle: 'preuve_refundcreate', valeur: 'non', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=preuve_refundcreate');
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_auto_max_centimes', valeur: 'aucun', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=remboursement_auto_max_centimes');
    assert.deepEqual((await journal()).map((l) => `${l.cle}:${l.avant}>${l.apres}:${l.motif}`), [
      'remboursement_auto_max_centimes:null>5000:panneau', 'preuve_refundcreate:null>oui:panneau', 'preuve_refundcreate:oui>non:panneau',
      'remboursement_auto_max_centimes:5000>aucun:panneau',
    ]);
    // Montant saisi en euros (champ `euros`) : converti en centimes par l'action ; une saisie illisible est refusée, rien d'écrit.
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_auto_max_centimes', euros: '45,50', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=remboursement_auto_max_centimes');
    assert.equal(await valeur('remboursement_auto_max_centimes'), '4550');
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_auto_max_centimes', euros: 'beaucoup', confirme: 'oui', panneau: 'oui' }))), '/reglages?refus=valeur_invalide');
    assert.equal(await valeur('remboursement_auto_max_centimes'), '4550');
    // Refermer l'arrêt de sûreté des actions : administration et case de vérification.
    assert.equal(await issue(changer(formulaire({ cle: 'disjoncteur_gestes', valeur: 'ouvert', confirme: 'oui' }))), '/reglages?fait=disjoncteur_gestes');
    assert.equal(await issue(changer(formulaire({ cle: 'disjoncteur_gestes', valeur: 'ferme', confirme: 'oui' }))), '/reglages?refus=verification_requise');
    assert.equal(await issue(changer(formulaire({ cle: 'disjoncteur_gestes', valeur: 'ferme', confirme: 'oui', verifie: 'oui' }))), '/reglages?fait=disjoncteur_gestes');
    assert.equal(await valeur('disjoncteur_gestes'), 'ferme');
  });
});
