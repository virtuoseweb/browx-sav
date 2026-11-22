// Marche et arrêt d'un flux par la VRAIE action serveur de l'écran des flux (app/(app)/canvas/commandes-flux.ts basculerFlux). Seules la session,
// la redirection, le rafraîchissement et l'accès à la base sont remplacés ; le rôle (roleDe), le magasin (changerReglage) et le journal sont les vrais.
// Couper : toute l'équipe ; remettre en marche : administration ; chaque changement journalisé avec l'auteur. Base jetable locale (SAV_TEST_DATABASE_URL).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';

const MYRIAM = 'myriam@exemple.test';
const SIMON = 'simon@exemple.test';
let courante = MYRIAM;
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
process.env.ADRESSES_ADMIN = SIMON;
(globalThis as unknown as Record<string, unknown>).__marcheFlux = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM || a === SIMON,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__marcheFlux.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/canvas/commandes-flux.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});
const { basculerFlux } = await import('../app/(app)/canvas/commandes-flux.ts');
const { lireMarcheDesFlux } = await import('../../store/canvas.ts');
const { lireReglagesDuRouteur } = await import('../../store/modeles.ts');
const formulaire = (champs: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};
const cible = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'aucune';
  } catch (e) {
    return e instanceof Redirection ? e.cible : `erreur ${(e as Error).message}`;
  }
};

describe('marche et arrêt des flux par l’action serveur, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(() => { reelle = ouvrir(URL_BASE!); });
  after(async () => { await reelle?.fermer(); reelle = null; });
  beforeEach(async () => {
    await reelle!.sql`truncate journal_reglages, parametres restart identity cascade`;
    courante = MYRIAM;
  });
  const valeur = async (cle: string): Promise<string | null> => ((await reelle!.sql`select valeur from parametres where cle = ${cle}`)[0]?.valeur as string | undefined) ?? null;
  const journal = async () => (await reelle!.sql`select auteur, cle, avant, apres from journal_reglages order by id`).map((l) => [l.auteur, l.cle, l.avant, l.apres]);

  it('l’équipe arrête un flux : écrit, journalisé avec son adresse, lu par l’écran et par le routeur ; elle ne peut pas le remettre en marche', async () => {
    assert.equal((await lireMarcheDesFlux(reelle!.db)).flux_2, 'marche', 'absent : en marche');
    assert.equal(await cible(basculerFlux(formulaire({ flux: 'flux_2', vers: 'arret' }))), '/canvas?fait=flux_2#interrupteur-flux_2');
    assert.equal(await valeur('marche_flux_2'), 'arret');
    assert.deepEqual(await journal(), [[MYRIAM, 'marche_flux_2', null, 'arret']]);
    assert.equal((await lireMarcheDesFlux(reelle!.db)).flux_2, 'arret');
    assert.deepEqual((await lireReglagesDuRouteur(reelle!.db)).fluxCoupes, ['flux_2']);
    // Remettre en marche : refusé pour l'équipe, rien d'écrit, rien au journal.
    assert.equal(await cible(basculerFlux(formulaire({ flux: 'flux_2', vers: 'marche' }))), '/canvas?refus=reserve_admin&flux=flux_2#interrupteur-flux_2');
    assert.equal(await valeur('marche_flux_2'), 'arret');
    assert.equal((await journal()).length, 1);
    // L'administration remet en marche, journalisé.
    courante = SIMON;
    assert.equal(await cible(basculerFlux(formulaire({ flux: 'flux_2', vers: 'marche' }))), '/canvas?fait=flux_2#interrupteur-flux_2');
    assert.equal(await valeur('marche_flux_2'), 'marche');
    assert.deepEqual((await journal())[1], [SIMON, 'marche_flux_2', 'arret', 'marche']);
    assert.deepEqual((await lireReglagesDuRouteur(reelle!.db)).fluxCoupes ?? [], []);
  });

  it('flux inconnu ou position inconnue : refusés sans écriture ; position déjà posée : inchangé, rien au journal', async () => {
    assert.equal(await cible(basculerFlux(formulaire({ flux: 'flux_99', vers: 'arret' }))), '/canvas?refus=valeur_invalide#interrupteurs');
    assert.equal(await cible(basculerFlux(formulaire({ flux: 'flux_1', vers: 'auto' }))), '/canvas?refus=valeur_invalide#interrupteurs');
    assert.equal(await cible(basculerFlux(formulaire({ flux: 'flux_1', vers: 'marche' }))), '/canvas?inchange=flux_1#interrupteur-flux_1');
    assert.equal((await reelle!.sql`select count(*)::int as n from parametres`)[0]!.n, 0);
    assert.equal((await journal()).length, 0);
  });

  it('adresse hors de l’équipe : renvoyée vers la connexion, rien d’écrit', async () => {
    courante = 'inconnue@exemple.test';
    assert.equal(await cible(basculerFlux(formulaire({ flux: 'flux_1', vers: 'arret' }))), '/connexion');
    assert.equal(await valeur('marche_flux_1'), null);
  });
});
