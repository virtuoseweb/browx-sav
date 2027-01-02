// Actions préparées par le service (H12 b, lot F) : droits et règle du clic des actions serveur de « À confirmer » (confirmerAction, refuserAction,
// sansObjetAction, constaterAction) et lancement du passage `manuels` par remboursementFait, par un APPEL des actions, jamais par une lecture de la
// source. Seules la session (auth.ts), la redirection (next/navigation), le rafraîchissement (next/cache) et l'accès à la base (lib/base.ts) sont
// remplacés ; la garde de rôle (roleDe), la règle du clic (lib/gestes-ecran.ts), les réglages (store/reglages.ts) et le magasin (store/gestes.ts)
// sont les vrais. GitHub est FICTIF derrière le fetch global (toute autre adresse est refusée) : aucun appel réel, ni Shopify ni Futurlog.
// Sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { hacherDemandeur, ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { confirmerGeste, creerGeste, lireGeste } from '../../store/gestes.ts';
import type { NouveauGeste } from '../../store/gestes.ts';
import { changerReglage } from '../../store/reglages.ts';
import { creerFiche, lireFiche, validerFiche } from '../../store/remboursements.ts';
import { URL_DISPATCH } from './declencheur.ts';
import { REPOS_RENVOI } from './renvoi-etat.ts';
import { GESTE } from './vocabulaire-equipe.ts';
import { RENVOI } from './vocabulaire-renvoi.ts';

const MYRIAM = 'myriam@exemple.test';
const CINDY = 'cindy@exemple.test';
const INCONNUE = 'quelquun@exemple.test';
const SIMON = 'simon@exemple.test';
const EMPREINTE = 'a'.repeat(64);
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
process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-de-32-caracteres-au-moins';
delete process.env.GITHUB_JETON_DECLENCHEUR;
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__droitsGeste = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM || a === CINDY || a === SIMON,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    lectures.push('base');
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsGeste.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/remboursements/commandes-geste.ts') || context.parentURL?.includes('/remboursements/commandes-remboursement.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const actions = await import('../app/(app)/remboursements/commandes-geste.ts');
const remboursement = await import('../app/(app)/remboursements/commandes-remboursement.ts');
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

// GitHub fictif : seule l'adresse de lancement du passage répond (204), tout autre appel fait échouer le test.
const appels: { url: string; corps: string }[] = [];
const fetchReel = globalThis.fetch;
const fauxGithub = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u !== URL_DISPATCH) throw new Error(`adresse interdite au test : ${u}`);
  appels.push({ url: u, corps: String(init?.body) });
  return new Response(null, { status: 204 });
}) as typeof fetch;

describe('hors liste et contrôles avant la base', () => {
  it('hors liste : les quatre clics renvoient vers /connexion, base jamais lue', async () => {
    courante = INCONNUE;
    lectures.length = 0;
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: '1', confirme: 'oui' }))), 'redirection /connexion');
    assert.equal(await issue(actions.refuserAction(formulaire({ id: '1', motif: 'pas voulu' }))), 'redirection /connexion');
    assert.equal(await issue(actions.sansObjetAction(formulaire({ id: '1', confirme: 'oui' }))), 'redirection /connexion');
    assert.equal(await issue(actions.constaterAction(formulaire({ id: '1', constat: 'futurlog_fait' }))), 'redirection /connexion');
    assert.equal(await issue(actions.preparerRenvoiAction(REPOS_RENVOI, formulaire({ dossier: '1', confirme: 'oui', constat: 'futurlog_reconnait_erreur', sku: 'BX-1', quantite: '1' }))), 'redirection /connexion');
    assert.equal(await issue(actions.chercherArticlesAction('kit')), 'redirection /connexion');
    assert.equal(await issue(actions.noterRenvoiMainAction(formulaire({ id: '1', numero: '#15999' }))), 'redirection /connexion');
    assert.deepEqual(lectures, []);
  });
  it('sans case cochée, id illisible, constat inconnu : refusés sans lire la base ; un retour libre revient à la liste', async () => {
    courante = MYRIAM;
    lectures.length = 0;
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: '1', retour: '/dossiers/4' }))), 'redirection /dossiers/4?action=confirmation_requise');
    assert.equal(await issue(actions.sansObjetAction(formulaire({ id: '1' }))), 'redirection /remboursements?action=confirmation_requise');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: 'x', confirme: 'oui', retour: 'https://ailleurs.invalid/' }))), 'redirection /remboursements?action=introuvable');
    assert.equal(await issue(actions.constaterAction(formulaire({ id: '1', constat: 'tout_va_bien' }))), 'redirection /remboursements?action=constat_inconnu');
    // H13, fin : « renvoi créé à la main » exige le n° relu (noterRenvoiMainAction), jamais un clic de constat.
    assert.equal(await issue(actions.constaterAction(formulaire({ id: '1', constat: 'renvoi_cree_main' }))), 'redirection /remboursements?action=constat_inconnu');
    const renvoi = async (c: Record<string, string>) => actions.preparerRenvoiAction(REPOS_RENVOI, formulaire(c));
    const bon = { dossier: '4', confirme: 'oui', constat: 'decision_equipe', sku: 'BX-1', quantite: '1' };
    assert.equal((await renvoi({ ...bon, confirme: '' })).texte, GESTE.retours.confirmation_requise.texte);
    assert.equal((await renvoi({ ...bon, constat: 'futurlog_fait' })).texte, GESTE.retours.constat_inconnu.texte);
    assert.equal((await renvoi({ ...bon, sku: '', quantite: '' })).texte, GESTE.retours.renvoi_sans_lignes.texte);
    assert.deepEqual((await renvoi({ ...bon, quantite: 'deux' })).erreurs, { 'BX-1': RENVOI.erreurQuantite(20) });
    assert.deepEqual((await renvoi({ ...bon, sku: '', quantite: '2' })).erreurs, { '': RENVOI.erreurReference });
    assert.equal((await renvoi({ ...bon, dossier: 'x' })).statut, 'refus');
    assert.deepEqual(lectures, []);
  });
});

describe('clics sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(() => {
    reelle = ouvrir(URL_BASE!);
    globalThis.fetch = fauxGithub;
  });
  after(async () => {
    await reelle?.fermer(); reelle = null;
    globalThis.fetch = fetchReel;
    delete process.env.GITHUB_JETON_DECLENCHEUR;
  });
  beforeEach(async () => {
    await reelle!.sql`truncate gestes, tickets, fiches_remboursement, journal_reglages, parametres, dossiers_fils, dossiers, decisions, fils, passages restart identity cascade`;
    appels.length = 0;
    delete process.env.GITHUB_JETON_DECLENCHEUR;
    courante = MYRIAM;
  });

  let n = 0;
  async function dossier(commande = '#15432'): Promise<{ dossierId: number; decisionId: number; filId: string; passageId: number }> {
    const filId = (++n).toString(16).padStart(16, 'd');
    await reelle!.sql`insert into fils (id, etat) values (${filId}, 'AUTO')`;
    const [d] = await reelle!.sql`insert into dossiers (commande, etat, maj_le) values (${commande}, 'AUTO', now()) returning id`;
    await reelle!.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${filId})`;
    const [p] = await reelle!.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [x] = await reelle!.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${filId}, ${`m${n}`}, 'v', 'exception', 'exception', '[]'::jsonb, 'intention_adresse_sans_flux', '§3.1', false, ${d!.id}, now()) returning id`;
    return { dossierId: d!.id as number, decisionId: x!.id as number, filId, passageId: p!.id as number };
  }
  const adresse = (d: Awaited<ReturnType<typeof dossier>>, p: Partial<NouveauGeste> = {}): NouveauGeste => ({
    dossierId: d.dossierId, decisionId: d.decisionId, filId: d.filId, messageGmail: 'm1', commande: '#15432', type: 'adresse', voie: 'ticket_f7', position: 'confirme',
    empreinteAdresse: EMPREINTE, paysGarde: 'FR', ...p,
  });
  // Position posée par le vrai verbe des réglages (administration pour ouvrir, l'équipe pour couper).
  const position = async (cle: string, valeur: string, role: 'admin' | 'equipe' = 'admin') =>
    changerReglage(reelle!.db, { auteur: role === 'admin' ? SIMON : CINDY, role, cle, valeur, confirme: true, verifie: false });
  const envoiManuel = async (v: 'oui' | 'non') => {
    await reelle!.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', ${v}) on conflict (cle) do update set valeur = excluded.valeur`;
  };
  const etat = async (id: number) => (await lireGeste(reelle!.db, id))?.etat;

  it('position absente (coupé) puis coupée par l’équipe : « Changement d’adresse » refusé, rien n’est écrit, aucun passage lancé', async () => {
    const { id } = await creerGeste(reelle!.db, adresse(await dossier()));
    await envoiManuel('oui');
    process.env.GITHUB_JETON_DECLENCHEUR = 'jeton-fictif';
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=position_coupee');
    await position('geste_adresse', 'confirme');
    await position('geste_adresse', 'coupe', 'equipe');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=position_coupee');
    const g = await lireGeste(reelle!.db, id);
    assert.deepEqual([g?.etat, g?.confirmePar], ['a_confirmer', null]);
    assert.equal(appels.length, 0);
  });
  it('envois depuis l’application coupés : refusé (envoi_manuel_coupe) ; ouverts : confirmé, auteur gardé, double clic « déjà », sans jeton le créneau suivant', async () => {
    const { id } = await creerGeste(reelle!.db, adresse(await dossier()));
    await position('geste_adresse', 'confirme');
    await envoiManuel('non');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=envoi_manuel_coupe');
    assert.equal(await etat(id), 'a_confirmer');
    await envoiManuel('oui');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui', retour: '/dossiers/7' }))), 'redirection /dossiers/7?action=confirme_attente');
    const g = await lireGeste(reelle!.db, id);
    assert.deepEqual([g?.etat, g?.confirmePar], ['confirme', MYRIAM]);
    courante = CINDY;
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=deja');
    assert.equal((await lireGeste(reelle!.db, id))?.confirmePar, MYRIAM);
    assert.equal(appels.length, 0, 'sans jeton : aucun appel');
  });
  it('avec jeton : le clic lance un passage `manuels` (GitHub fictif), intention journalisée puis issue notée', async () => {
    const { id } = await creerGeste(reelle!.db, adresse(await dossier()));
    await position('geste_adresse', 'confirme');
    await envoiManuel('oui');
    process.env.GITHUB_JETON_DECLENCHEUR = 'jeton-fictif';
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=confirme');
    assert.equal(appels.length, 1);
    assert.match(appels[0]!.corps, /"mode":"manuels"/);
    const j = await reelle!.sql`select auteur, motif from journal_reglages where cle = 'passage_lance' order by id`;
    assert.deepEqual(j.map((l) => [l.auteur, l.motif]), [[MYRIAM, 'accepte']]);
  });
  it('H13 : annulation (demande F6) sans aucune preuve posée : le clic est accepté (l’étape Shopify sans preuve passera à une personne), auteur gardé', async () => {
    const d = await dossier();
    const { id } = await creerGeste(reelle!.db, adresse(d, { type: 'annulation', voie: 'ticket_f6', empreinteAdresse: null, paysGarde: null }));
    await envoiManuel('oui');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=confirme_attente', 'position absente = à confirmer (défaut H13)');
    const g = await lireGeste(reelle!.db, id);
    assert.deepEqual([g?.etat, g?.confirmePar], ['confirme', MYRIAM]);
  });
  it('H13 (correction 16) : fiche née en automatique, porte automatique fermée (aucun plafond) : le clic la confirme sous la porte « à confirmer » ; ouverte : « déjà »', async () => {
    const d = await dossier();
    const { id } = await creerGeste(reelle!.db, adresse(d, { type: 'annulation', voie: 'ticket_f6', empreinteAdresse: null, paysGarde: null, position: 'auto' }));
    assert.deepEqual([(await lireGeste(reelle!.db, id))?.etat, (await lireGeste(reelle!.db, id))?.confirmePar], ['confirme', null]);
    await envoiManuel('non');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=envoi_manuel_coupe');
    assert.equal((await lireGeste(reelle!.db, id))?.confirmePar, null);
    await envoiManuel('oui');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?action=confirme_attente');
    assert.deepEqual([(await lireGeste(reelle!.db, id))?.etat, (await lireGeste(reelle!.db, id))?.confirmePar], ['confirme', MYRIAM]);
    // Porte automatique ouverte (envois automatiques, mode envoi, plafond, position auto) : le service s'en charge seul, aucun clic n'est pris.
    const d2 = await dossier('#15433');
    const seul = await creerGeste(reelle!.db, adresse(d2, { commande: '#15433', type: 'annulation', voie: 'ticket_f6', empreinteAdresse: null, paysGarde: null, position: 'auto' }));
    assert.equal(seul.issue, 'creee');
    for (const [cle, v] of [['envoi_actif', 'oui'], ['mode_cron', 'envoi'], ['gestes_max_par_jour', '3'], ['geste_annulation', 'auto']]) {
      await reelle!.sql`insert into parametres (cle, valeur) values (${cle}, ${v}) on conflict (cle) do update set valeur = excluded.valeur`;
    }
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(seul.id), confirme: 'oui' }))), 'redirection /remboursements?action=deja');
    assert.equal((await lireGeste(reelle!.db, seul.id))?.confirmePar, null);
  });
  it('essai : aucun clic ; fiche inconnue : introuvable ; « Je refuse » et « Plus lieu d’être » toujours permis', async () => {
    const d = await dossier();
    const essai = await creerGeste(reelle!.db, adresse(d, { position: 'ombre' }));
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: String(essai.id), confirme: 'oui' }))), 'redirection /remboursements?action=essai');
    assert.equal(await issue(actions.confirmerAction(formulaire({ id: '999999', confirme: 'oui' }))), 'redirection /remboursements?action=introuvable');
    const { id } = await creerGeste(reelle!.db, adresse(d));
    assert.equal(await issue(actions.refuserAction(formulaire({ id: String(id), motif: 'la cliente a changé d’avis' }))), 'redirection /remboursements?action=refuse');
    const g = await lireGeste(reelle!.db, id);
    assert.deepEqual([g?.etat, g?.refusePar], ['refuse', MYRIAM]);
  });
  it('constat : coupée, refusé (position_coupee) ; H13 : ouverte, « Futurlog a fait » d’une adresse accepté (plus de constat fermé) ; double constat « déjà »', async () => {
    const d = await dossier();
    const { id } = await creerGeste(reelle!.db, adresse(d));
    assert.equal((await confirmerGeste(reelle!.db, id, MYRIAM)).ok, true);
    const [t] = await reelle!.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${d.passageId}, ${d.decisionId}, '#15432', 'F7', ${d.dossierId}, 'cree') returning id`;
    await reelle!.sql`update gestes set etat = 'attente_futurlog', etape = 'attente_constat_f7', ticket_id = ${t!.id} where id = ${id}`;
    await envoiManuel('oui');
    assert.equal(await issue(actions.constaterAction(formulaire({ id: String(id), constat: 'futurlog_fait' }))), 'redirection /remboursements?action=position_coupee');
    assert.equal((await lireGeste(reelle!.db, id))?.constat, null);
    await position('geste_adresse', 'confirme');
    courante = CINDY;
    assert.equal(await issue(actions.constaterAction(formulaire({ id: String(id), constat: 'futurlog_fait' }))), 'redirection /remboursements?action=constat_attente');
    const g = await lireGeste(reelle!.db, id);
    assert.deepEqual([g?.constat, g?.constatPar], ['futurlog_fait', CINDY]);
    assert.equal(await issue(actions.constaterAction(formulaire({ id: String(id), constat: 'futurlog_trop_tard' }))), 'redirection /remboursements?action=deja');
  });

  it('revue H13 (M10) : « Je reprends la main » sur une étape qui attend, même action coupée : fiche close, qui et quand gardés, aucun passage ; jamais sur orderCancel lancé', async () => {
    process.env.GITHUB_JETON_DECLENCHEUR = 'jeton-fictif';
    const d = await dossier();
    const { id } = await creerGeste(reelle!.db, adresse(d, { type: 'annulation', voie: 'ticket_f6', empreinteAdresse: null, paysGarde: null }));
    assert.equal((await confirmerGeste(reelle!.db, id, MYRIAM)).ok, true);
    await reelle!.sql`update gestes set etape = 'annulation_shopify_main' where id = ${id}`; // état d'arrivée de l'exécuteur (étape Shopify sans preuve)
    await position('geste_annulation', 'coupe', 'equipe');
    courante = CINDY;
    assert.equal(await issue(actions.constaterAction(formulaire({ id: String(id), constat: 'repris', retour: '/dossiers/3' }))), 'redirection /dossiers/3?action=constat');
    const g = await lireGeste(reelle!.db, id);
    assert.deepEqual([g?.etat, g?.etape, g?.detail, g?.constat, g?.constatPar, g?.sansObjetPar], ['sans_objet', null, 'repris', 'repris', CINDY, null]);
    assert.ok(g?.sansObjetLe instanceof Date);
    assert.equal(appels.length, 0, 'rien à faire avancer : aucun passage');
    assert.equal(await issue(actions.constaterAction(formulaire({ id: String(id), constat: 'repris' }))), 'redirection /remboursements?action=deja');
    const d2 = await dossier('#15433');
    const job = await creerGeste(reelle!.db, adresse(d2, { commande: '#15433', type: 'annulation', voie: 'ticket_f6', empreinteAdresse: null, paysGarde: null }));
    assert.equal((await confirmerGeste(reelle!.db, job.id, MYRIAM)).ok, true);
    await reelle!.sql`update gestes set etape = 'ordercancel_job' where id = ${job.id}`;
    assert.equal(await issue(actions.constaterAction(formulaire({ id: String(job.id), constat: 'repris' }))), 'redirection /remboursements?action=deja');
    assert.deepEqual([(await lireGeste(reelle!.db, job.id))?.etat, (await lireGeste(reelle!.db, job.id))?.etape], ['confirme', 'ordercancel_job']);
  });

  it('H13, fin : constat de renvoi sur la page d’une demande : coupé, refusé ; « à confirmer » : fiche réelle préparée (articles, qui), rien ne part ; second constat « déjà ouvert »', async () => {
    process.env.GITHUB_JETON_DECLENCHEUR = 'jeton-fictif';
    const d = await dossier();
    await reelle!.sql`update decisions set numero_retenu = '#15432', demandeur_hache = ${'b'.repeat(64)} where id = ${d.decisionId}`;
    const champs = { dossier: String(d.dossierId), confirme: 'oui', constat: 'futurlog_reconnait_erreur', commande: '#15432', sku: 'BX-KIT-01', quantite: '1' };
    const issueRenvoi = async (c: Record<string, string>) => { const r = await actions.preparerRenvoiAction(REPOS_RENVOI, formulaire(c)); return `${r.statut} ${r.texte}`; };
    const attendu = (code: keyof typeof GESTE.retours, statut = 'refus') => `${statut} ${GESTE.retours[code].texte}`;
    assert.equal(await issueRenvoi(champs), attendu('renvoi_position_coupee'));
    assert.equal((await reelle!.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
    await position('geste_renvoi', 'confirme');
    courante = CINDY;
    assert.equal(await issueRenvoi({ ...champs, commande: '#15499' }), attendu('renvoi_commande_inconnue'), 'une commande que la demande ne cite pas est refusée');
    assert.equal(await issueRenvoi(champs), attendu('renvoi_prepare', 'ok'));
    const [g] = await reelle!.sql`select type, etat, etape, simule, prepare_par, lignes, commande from gestes`;
    assert.deepEqual([g!.type, g!.etat, g!.etape, g!.simule, g!.prepare_par, g!.lignes, g!.commande], ['renvoi', 'a_confirmer', 'ordercreate', false, CINDY, [{ sku: 'BX-KIT-01', quantite: 1 }], '#15432']);
    assert.equal(appels.length, 0, 'aucun passage : rien ne part avant « Créer le renvoi »');
    assert.equal(await issueRenvoi(champs), attendu('renvoi_deja_ouvert'));
    assert.equal(await issueRenvoi({ ...champs, constat: 'perte_confirmee' }), attendu('renvoi_perte_non_reglee'), 'perte : réglage « renvoi après perte » absent');
    // Revue de H13, fin : renvoi refusé (clos) sur la commande : un nouveau constat dit « déjà préparé », jamais « déjà ouvert ».
    await reelle!.sql`update gestes set etat = 'refuse', refuse_par = ${MYRIAM}, refuse_le = now(), motif_refus = 'La cliente a trouvé le produit.'`;
    assert.equal(await issueRenvoi(champs), attendu('renvoi_deja_traite'));
  });
  it('RENVOI-ARTICLES-1228 : brouillon existant, ou commande d’une autre adresse e-mail dans Shopify : « Créer le renvoi » demande la case dédiée, relue au clic', async () => {
    const d = await dossier();
    await reelle!.sql`update decisions set numero_retenu = '#15432', demandeur_hache = ${'b'.repeat(64)} where id = ${d.decisionId}`;
    await reelle!.sql`update dossiers set demandeur_hache = ${hacherDemandeur('cliente@exemple.test')} where id = ${d.dossierId}`;
    await position('geste_renvoi', 'confirme');
    await envoiManuel('oui');
    const preparer = async () => {
      await reelle!.sql`delete from gestes`;
      assert.equal((await actions.preparerRenvoiAction(REPOS_RENVOI, formulaire({ dossier: String(d.dossierId), confirme: 'oui', constat: 'decision_equipe', commande: '#15432', sku: 'BX-KIT-01', quantite: '1' }))).statut, 'ok');
      return String((await reelle!.sql`select id from gestes`)[0]!.id);
    };
    // Shopify fictif : la commande et l'adresse e-mail de qui l'a passée.
    let email = 'cliente@exemple.test';
    Object.assign(process.env, { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'x', SHOPIFY_CLIENT_SECRET: 'x', SHOPIFY_API_VERSION: '2026-10' });
    const avant = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (!String(url).includes('boutique-fictive.myshopify.com')) return avant(url, init);
      const corps = String(url).includes('access_token') ? { access_token: 'jeton', scope: 'read_orders', expires_in: 86399 }
        : { data: { orders: { nodes: [{ name: '#15432', email, shippingAddress: null, shippingLines: { nodes: [] }, customAttributes: [], lineItems: { nodes: [{ title: 'Kit', variantTitle: null, sku: 'BX-KIT-01', currentQuantity: 1 }], pageInfo: { hasNextPage: false } } }] } } };
      return new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      let id = await preparer();
      assert.equal(await issue(actions.confirmerAction(formulaire({ id, confirme: 'oui' }))), 'redirection /remboursements?action=confirme_attente', 'sa commande, aucun brouillon');
      email = 'quelquun.dautre@exemple.test';
      id = await preparer();
      assert.equal(await issue(actions.confirmerAction(formulaire({ id, confirme: 'oui' }))), 'redirection /remboursements?action=renvoi_a_verifier');
      assert.equal((await lireGeste(reelle!.db, Number(id)))?.etat, 'a_confirmer', 'rien n’est écrit');
      assert.equal(await issue(actions.confirmerAction(formulaire({ id, confirme: 'oui', alertes_vues: 'oui' }))), 'redirection /remboursements?action=confirme_attente');
      email = 'cliente@exemple.test';
      id = await preparer();
      await reelle!.sql`insert into brouillons_renvoi (dossier_id, commande, lignes, cle, etat, demande_par) values (${d.dossierId}, '#15432', '[{"sku":"BX-KIT-01","quantite":1}]'::jsonb, ${'c'.repeat(64)}, 'demande', ${MYRIAM})`;
      assert.equal(await issue(actions.confirmerAction(formulaire({ id, confirme: 'oui' }))), 'redirection /remboursements?action=renvoi_a_verifier');
      // Renvoi ouvert chez Futurlog après la fiche (#19060BIS2, 2026-12-28) : refusé même case cochée ; un renvoi annulé ne compte pas.
      await reelle!.sql`delete from brouillons_renvoi`;
      const futurlog = (commande: string, codeEtat: number) => reelle!.sql`insert into etats_futurlog (commande, expeditions, vu_le) values (${commande}, ${JSON.stringify([{ etat: null, codeEtat, colis: [] }])}::text::jsonb, now())`;
      await futurlog('#15432BIS', 6);
      id = await preparer();
      await futurlog('#15432BIS2', 25);
      assert.equal(await issue(actions.confirmerAction(formulaire({ id, confirme: 'oui', alertes_vues: 'oui' }))), 'redirection /remboursements?action=renvoi_deja_renvoyee');
      assert.equal((await lireGeste(reelle!.db, Number(id)))?.etat, 'a_confirmer');
    } finally {
      globalThis.fetch = avant;
      for (const k of ['SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION']) delete process.env[k];
      await reelle!.sql`delete from brouillons_renvoi`;
      await reelle!.sql`delete from etats_futurlog`;
    }
  });
  it('H13, fin : renvoi créé à la main : n° noté (constat, qui), passage `manuels` lancé ; même n° que la commande, étape autre : refusés, rien n’est écrit', async () => {
    process.env.GITHUB_JETON_DECLENCHEUR = 'jeton-fictif';
    const d = await dossier();
    await reelle!.sql`update decisions set numero_retenu = '#15432', demandeur_hache = ${'b'.repeat(64)} where id = ${d.decisionId}`;
    await position('geste_renvoi', 'confirme');
    assert.equal((await actions.preparerRenvoiAction(REPOS_RENVOI, formulaire({ dossier: String(d.dossierId), confirme: 'oui', constat: 'futurlog_reconnait_erreur', sku: 'BX-KIT-01', quantite: '1' }))).statut, 'ok');
    const [{ id }] = await reelle!.sql`select id from gestes` as unknown as [{ id: number }];
    assert.equal(await issue(actions.noterRenvoiMainAction(formulaire({ id: String(id), numero: '15999' }))), 'redirection /remboursements?action=deja', 'pas encore à l’étape « à créer à la main »');
    assert.equal((await confirmerGeste(reelle!.db, id, MYRIAM)).ok, true);
    await reelle!.sql`update gestes set etape = 'renvoi_shopify_main' where id = ${id}`; // état d'arrivée de l'exécuteur (preuve du premier orderCreate absente)
    assert.equal(await issue(actions.noterRenvoiMainAction(formulaire({ id: String(id), numero: '#15432' }))), 'redirection /remboursements?action=renvoi_main_meme_commande');
    assert.equal((await lireGeste(reelle!.db, id))?.commandeRenvoi, null);
    courante = CINDY;
    assert.equal(await issue(actions.noterRenvoiMainAction(formulaire({ id: String(id), numero: '15999', retour: `/dossiers/${d.dossierId}` }))), `redirection /dossiers/${d.dossierId}?action=renvoi_note`);
    const g = await lireGeste(reelle!.db, id);
    assert.deepEqual([g?.commandeRenvoi, g?.constat, g?.constatPar, g?.etape], ['#15999', 'renvoi_cree_main', CINDY, 'renvoi_shopify_main']);
    assert.equal(appels.length, 1);
    assert.match(appels[0]!.corps, /"mode":"manuels"/);
    assert.equal(await issue(actions.noterRenvoiMainAction(formulaire({ id: String(id), numero: '15998' }))), 'redirection /remboursements?action=renvoi_main_deja');
    // Revue de H13, fin : le même n° de renvoi donné pour une autre commande : refusé, rien n'est écrit, aucun passage de plus.
    const d2 = await dossier('#15433');
    await reelle!.sql`update decisions set numero_retenu = '#15433', demandeur_hache = ${'b'.repeat(64)} where id = ${d2.decisionId}`;
    assert.equal((await actions.preparerRenvoiAction(REPOS_RENVOI, formulaire({ dossier: String(d2.dossierId), confirme: 'oui', constat: 'futurlog_reconnait_erreur', sku: 'BX-KIT-01', quantite: '1' }))).statut, 'ok');
    const [{ id: id2 }] = await reelle!.sql`select id from gestes where commande = '#15433'` as unknown as [{ id: number }];
    assert.equal((await confirmerGeste(reelle!.db, id2, MYRIAM)).ok, true);
    await reelle!.sql`update gestes set etape = 'renvoi_shopify_main' where id = ${id2}`;
    assert.equal(await issue(actions.noterRenvoiMainAction(formulaire({ id: String(id2), numero: '15999' }))), 'redirection /remboursements?action=renvoi_main_deja_utilise');
    assert.equal((await lireGeste(reelle!.db, id2))?.commandeRenvoi, null);
    assert.equal(appels.length, 1, 'aucun passage pour un n° refusé');
  });

  // --- RENVOI-ARTICLES-1228 : la demande 449 (commande #17754, colis perdu) ---
  // Boutique FICTIVE derrière le même faux fetch : échange du jeton, articles de la commande, droits de l'application. Toute autre requête fait échouer.
  function boutique(droits: string[], lignes: unknown[] | 'panne'): { requetes: string[]; fermer: () => void } {
    const requetes: string[] = [];
    Object.assign(process.env, { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'c', SHOPIFY_CLIENT_SECRET: 's', SHOPIFY_API_VERSION: '2026-10' });
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (!u.startsWith('https://boutique-fictive.myshopify.com/')) return fauxGithub(url, init);
      if (u.endsWith('/access_token')) return Response.json({ access_token: 'jeton-fictif', expires_in: 86399, scope: '' });
      const q = (JSON.parse(String(init?.body)) as { query: string }).query;
      assert.doesNotMatch(q, /mutation/, 'l’application n’écrit jamais dans Shopify');
      requetes.push(/query (\w+)/.exec(q)![1]!);
      if (q.includes('currentAppInstallation')) return Response.json({ data: { currentAppInstallation: { accessScopes: droits.map((handle) => ({ handle })) } } });
      if (lignes === 'panne') return Response.json({ errors: [{ message: 'x', extensions: { code: 'ACCESS_DENIED' } }] });
      return Response.json({ data: { orders: { nodes: [{ name: '#17754', shippingAddress: null, shippingLines: { nodes: [] }, customAttributes: [], lineItems: { nodes: lignes, pageInfo: { hasNextPage: false } } }] } } });
    }) as typeof fetch;
    return { requetes, fermer: () => { globalThis.fetch = fauxGithub; for (const k of ['SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION']) delete process.env[k]; } };
  }
  const LIGNES_449 = [{ title: 'Kit fictif', variantTitle: 'Brun', sku: 'BX KIT 01', currentQuantity: 2 }, { title: 'Lotion fictive', variantTitle: null, sku: 'BX-LOT', currentQuantity: 1 }];
  async function demande449() {
    const d = await dossier('#17754'); // dernière décision sans n° retenu, comme en production
    await reelle!.sql`update decisions set demandeur_hache = ${'b'.repeat(64)} where id = ${d.decisionId}`;
    await reelle!.sql`truncate variantes_shopify, brouillons_renvoi`;
    await reelle!.sql`insert into variantes_shopify (sku, variante_id, produit_id, titre_produit, titre_variante, statut, lu_le) values ('BX-CADEAU', 41, 7, 'Pinceau fictif', null, 'ACTIVE', now())`;
    await position('geste_renvoi', 'confirme');
    return d;
  }
  const envoyer = async (d: { dossierId: number }, lignes: [string, string][], p: Record<string, string> = {}) => {
    const f = formulaire({ dossier: String(d.dossierId), geste: 'renvoi', commande: '#17754', constat: 'decision_equipe', confirme: 'oui', ...p });
    for (const [sku, q] of lignes) { f.append('sku', sku); f.append('quantite', q); }
    return actions.preparerRenvoiAction(REPOS_RENVOI, f);
  };

  it('RENVOI-ARTICLES-1228, demande 449 : n° retenu absent, commande de la demande connue, référence avec espaces : renvoi préparé, un clic exigé même en automatique ; ligne fausse nommée', async () => {
    const d = await demande449();
    await reelle!.sql`update parametres set valeur = 'auto' where cle = 'geste_renvoi'`;
    const b = boutique([], LIGNES_449);
    try {
      const faux = await envoyer(d, [['BX KIT 01', '3'], ['BX-INCONNU', '1'], ['bx-lot', '1']]);
      assert.deepEqual([faux.statut, faux.texte, faux.erreurs], ['refus', RENVOI.lignesEnDefaut, { 'BX KIT 01': RENVOI.erreurTrop(2), 'BX-INCONNU': RENVOI.erreurInconnue('BX-INCONNU') }]);
      assert.equal((await reelle!.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
      const r = await envoyer(d, [[' bx kit 01 ', '1'], ['BX-CADEAU', '1']]);
      assert.deepEqual([r.statut, r.texte], ['ok', GESTE.retours.renvoi_prepare.texte]);
      const [g] = await reelle!.sql`select commande, etat, position, lignes, prepare_par from gestes`;
      assert.deepEqual({ ...g }, { commande: '#17754', etat: 'a_confirmer', position: 'confirme', prepare_par: MYRIAM, lignes: [{ sku: 'BXKIT01', quantite: 1 }, { sku: 'BX-CADEAU', quantite: 1 }] });
      assert.deepEqual(new Set(b.requetes), new Set(['ArticlesARenvoyer']));
      assert.equal(appels.length, 0);
    } finally { b.fermer(); }
  });

  it('RENVOI-ARTICLES-1228 : Shopify illisible : la saisie par référence reste possible ; conversation reprise ou commande déjà renvoyée : dit avant le clic, aucune fiche', async () => {
    const d = await demande449();
    const b = boutique([], 'panne');
    try {
      await reelle!.sql`update fils set etat = 'HUMAIN' where id = ${d.filId}`;
      assert.equal((await envoyer(d, [['BX-CADEAU', '1']])).texte, GESTE.retours.renvoi_conversation_reprise.texte);
      await reelle!.sql`update fils set etat = 'AUTO' where id = ${d.filId}`;
      await reelle!.sql`insert into etats_futurlog (commande, expeditions, vu_le) values ('#17754BIS', '[{"codeEtat":40,"colis":[]}]'::jsonb, now())`;
      assert.equal((await envoyer(d, [['BX-CADEAU', '1']])).texte, GESTE.retours.renvoi_deja_renvoyee.texte);
      await reelle!.sql`delete from etats_futurlog where commande = '#17754BIS'`;
      assert.equal((await reelle!.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
      assert.equal((await envoyer(d, [['BX-CADEAU', '1']])).statut, 'ok');
    } finally { b.fermer(); }
  });

  it('RENVOI-ARTICLES-1228, brouillon : droit Shopify manquant dit tout de suite, rien d’écrit ; droit accordé : demande écrite, passage `manuels` ; second clic et renvoi croisé jamais sans le dire', async () => {
    process.env.GITHUB_JETON_DECLENCHEUR = 'jeton-fictif';
    const d = await demande449();
    await envoiManuel('oui');
    const demandes = async () => (await reelle!.sql`select commande, etat, lignes, demande_par from brouillons_renvoi order by id`).map((x) => ({ ...x }));
    const sans = boutique(['write_orders'], LIGNES_449);
    try {
      const r = await envoyer(d, [['BX KIT 01', '5']], { geste: 'brouillon', confirme: '', constat: '' });
      assert.deepEqual([r.statut, r.texte], ['refus', RENVOI.droitManquant]);
      assert.deepEqual([await demandes(), appels.length], [[], 0]);
    } finally { sans.fermer(); }
    const avec = boutique(['write_orders', 'write_draft_orders'], LIGNES_449);
    try {
      const brouillon = (p: Record<string, string> = {}) => envoyer(d, [['BX KIT 01', '5']], { geste: 'brouillon', confirme: '', constat: '', ...p }); // au-delà de la quantité commandée : permis dans un brouillon
      assert.equal((await brouillon()).texte, RENVOI.retoursBrouillon.ok);
      assert.deepEqual(await demandes(), [{ commande: '#17754', etat: 'demande', lignes: [{ sku: 'BXKIT01', quantite: 5 }], demande_par: MYRIAM }]);
      assert.equal(appels.length, 1);
      assert.match(appels[0]!.corps, /"mode":"manuels"/);
      assert.equal((await brouillon({ malgre: 'oui' })).texte, RENVOI.retoursBrouillon.brouillon_attend, 'une demande en attente n’est jamais doublée');
      await reelle!.sql`update brouillons_renvoi set etat = 'cree', brouillon_shopify = '123456'`;
      const deja = await brouillon();
      assert.deepEqual([deja.texte, deja.malgre, deja.lien], [RENVOI.retoursBrouillon.brouillon_existe, 'brouillon', 'https://admin.shopify.com/store/boutique-fictive/draft_orders/123456']);
      const croise = await envoyer(d, [['BX KIT 01', '1']]);
      assert.deepEqual([croise.texte, croise.malgre], [GESTE.retours.renvoi_brouillon_existe.texte, 'brouillon'], 'deux colis pour une commande : jamais sans le dire');
      assert.equal((await envoyer(d, [['BX KIT 01', '1']], { malgre: 'oui' })).statut, 'ok');
      const apres = await envoyer(d, [['BX-LOT', '1']], { geste: 'brouillon' });
      assert.deepEqual([apres.texte, apres.malgre], [RENVOI.retoursBrouillon.renvoi_existe, 'renvoi']);
      assert.equal((await envoyer(d, [['BX-LOT', '1']], { geste: 'brouillon', commande: '#19999' })).texte, RENVOI.retoursBrouillon.commande_inconnue);
      await position('geste_renvoi', 'coupe', 'equipe');
      assert.equal((await envoyer(d, [['BX-LOT', '1']], { geste: 'brouillon', malgre: 'oui' })).texte, GESTE.bloque.position_coupee);
      assert.deepEqual([(await demandes()).length, appels.length], [1, 1]);
    } finally { avec.fermer(); }
    assert.deepEqual(await actions.chercherArticlesAction('pinceau'), [{ sku: 'BX-CADEAU', titre: 'Pinceau fictif', variante: null, max: null }]);
  });

  it('« Je l’ai fait » : lance un passage `manuels` seulement pour une fiche née d’une annulation faite par le service', async () => {
    process.env.GITHUB_JETON_DECLENCHEUR = 'jeton-fictif';
    const fiche = async (commande: string, dossierId: number) => {
      const { id } = await creerFiche(reelle!.db, { dossierId, commande, regle: 'annulation_avant_expedition', simulee: false, montants: { totalPaye: 5000, portInitial: 590, dejaRembourse: 0 } });
      assert.equal((await validerFiche(reelle!.db, { id, auteur: MYRIAM, le: new Date() })).ok, true);
      return id;
    };
    const libre = await dossier('#15500');
    const sansGeste = await fiche('#15500', libre.dossierId);
    assert.equal(await issue(remboursement.remboursementFait(formulaire({ id: String(sansGeste) }))), 'redirection /remboursements?remboursement=faite_non_relue');
    assert.equal((await lireFiche(reelle!.db, sansGeste))?.etat, 'faite');
    assert.equal(appels.length, 0, 'fiche sans annulation du service : aucun passage');

    const d = await dossier('#15432');
    const g = await creerGeste(reelle!.db, adresse(d, { type: 'annulation', voie: 'ticket_f6', empreinteAdresse: null, paysGarde: null }));
    assert.equal((await confirmerGeste(reelle!.db, g.id, MYRIAM)).ok, true);
    await reelle!.sql`update gestes set etat = 'fait', etape = null, fait_le = now() where id = ${g.id}`;
    const nee = await fiche('#15432', d.dossierId);
    assert.equal(await issue(remboursement.remboursementFait(formulaire({ id: String(nee) }))), 'redirection /remboursements?remboursement=faite_non_relue');
    assert.equal((await lireFiche(reelle!.db, nee))?.etat, 'faite');
    assert.equal(appels.length, 1);
    assert.match(appels[0]!.corps, /"mode":"manuels"/);
  });
});
