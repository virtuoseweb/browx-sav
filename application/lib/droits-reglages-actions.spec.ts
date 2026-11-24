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
    if (context.parentURL?.includes('/reglages/commandes-reglages.ts') || context.parentURL?.includes('/reglages/lecture.ts') || context.parentURL?.includes('/reglages/etat-lu.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const { changer, changerPhrases } = await import('../app/(app)/reglages/commandes-reglages.ts');
// Rendu réel du formulaire des phrases (même banc que reglages-rendu.spec.ts) : l'état rendu par l'action est remonté dans le vrai composant.
const { CorpsPhrases, rendreCorps } = await import('./reglages-vue-fixture.ts');
const { faitsReglages } = await import('./gestes-page.ts');
const { carteAction } = await import('./actions-reglages.ts');
const { reglagesAffiches } = await import('../../store/reglages.ts');
const { lireReglagesPage } = await import('../app/(app)/reglages/lecture.ts');
const { validerTexteEnVigueur } = await import('../../store/modeles.ts');
const { empreinteModele, fichierDuModele, lireMd } = await import('../../core/modeles.ts');
const formulaire = (champs: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};
const { ancreDeCle, cleDeAncre } = await import('../app/(app)/reglages/inventaire.ts');
// Redirection brute de l'action (page refaite : par ancre, vers la section de la rangée), jamais réécrite.
const cible = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'aucune';
  } catch (e) {
    return e instanceof Redirection ? e.cible : `erreur ${(e as Error).message}`;
  }
};
// Issue lue par clé, pour garder les assertions par réglage : « ?fait=<ancre>#<section> » → « ?fait=<clé> », « ?refus=<code>&a=<ancre>#… » → « ?refus=<code> ».
const issue = async (p: Promise<unknown>): Promise<string> => {
  const c = await cible(p);
  const fait = /^\/reglages\?fait=([a-z0-9-]+)#[a-z0-9-]+$/.exec(c);
  if (fait !== null) return `/reglages?fait=${cleDeAncre(fait[1]!) ?? `ancre inconnue ${fait[1]}`}`;
  const refus = /^\/reglages\?refus=([a-z_]+)&a=([a-z0-9-]+)#[a-z0-9-]+$/.exec(c);
  if (refus !== null) return cleDeAncre(refus[2]!) === null ? `ancre inconnue ${refus[2]}` : `/reglages?refus=${refus[1]}`;
  return c;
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

  it('page refaite : le formulaire poste l’ancre (jamais la clé) ; retour brut par ancre vers la section ; ancre inconnue refusée sans écriture', async () => {
    assert.equal(await cible(changer(formulaire({ a: 'renvoi', valeur: 'auto', confirme: 'oui' }))), '/reglages?refus=panneau_requis&a=renvoi#r-renvoi');
    assert.equal(await cible(changer(formulaire({ a: 'renvoi', valeur: 'auto', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=renvoi#r-renvoi');
    assert.equal(await valeur('geste_renvoi'), 'auto');
    assert.equal(ancreDeCle('remboursement_auto_max_centimes') !== null, true);
    assert.equal(await cible(changer(formulaire({ a: ancreDeCle('remboursement_auto_max_centimes')!, euros: '12', confirme: 'oui', panneau: 'oui' }))),
      `/reglages?fait=${ancreDeCle('remboursement_auto_max_centimes')}#r-${ancreDeCle('remboursement_auto_max_centimes')}`);
    assert.equal(await valeur('remboursement_auto_max_centimes'), '1200');
    const avant = (await journal()).length;
    assert.match(await cible(changer(formulaire({ a: 'inexistante', valeur: 'oui', confirme: 'oui', panneau: 'oui' }))), /^\/reglages\?refus=[a-z_]+/);
    assert.equal((await journal()).length, avant);
  });

  it('lot A2 : phrases de Futurlog saisies une par ligne, mises sous forme canonique ; administration et panneau seuls, journal sans le texte', async () => {
    const a = ancreDeCle('formules_futurlog_resolue')!;
    const saisie = '  Phrase de test fictive une.  \r\n\n   \nPhrase de test fictive deux.\n';
    assert.equal(await issue(changer(formulaire({ a, valeur: saisie, confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    courante = MYRIAM;
    assert.match(await issue(changer(formulaire({ a, valeur: saisie, confirme: 'oui', panneau: 'oui' }))), /^\/reglages\?refus=/);
    assert.equal(await valeur('formules_futurlog_resolue'), null);
    courante = SIMON;
    assert.equal(await issue(changer(formulaire({ a, valeur: saisie, confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=formules_futurlog_resolue');
    assert.equal(await valeur('formules_futurlog_resolue'), 'Phrase de test fictive une.\nPhrase de test fictive deux.');
    assert.ok((await journal()).every((l) => !JSON.stringify(l).includes('fictive')), 'aucune phrase dans le journal');
  });

  it('automatique : l’administration avec le panneau coché ; sans panneau, refusé et rien d’écrit ; la mesure postée n’est jamais crue', async () => {
    assert.equal(await issue(changer(formulaire({ cle: 'geste_annulation', valeur: 'auto', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await valeur('geste_annulation'), null);
    assert.equal((await journal()).length, 0);
    assert.equal(await issue(changer(formulaire({ cle: 'geste_annulation', valeur: 'auto', confirme: 'oui', panneau: 'oui', mesure: '999/999/0' }))), '/reglages?fait=geste_annulation');
    assert.equal(await valeur('geste_annulation'), 'auto');
    const [l] = await journal();
    assert.deepEqual({ ...l }, { auteur: SIMON, cle: 'geste_annulation', avant: null, apres: 'auto', motif: 'panneau;aucune_mesure' });
  });
  it('V4 : choix de l’IA et brouillons de la marque par l’action serveur : ouvrir = administration et panneau ; fermer = toute l’équipe ; codes mis sous forme canonique ; journal', async () => {
    const [ia, br] = [ancreDeCle('moteur_envoi')!, ancreDeCle('brouillons_ouverts')!];
    // Brouillons fermés par l'équipe (liste vide ; depuis le 2026-11-22, absente = T19 à T22 ouverts, décision de Simon) : ouvrir sans panneau est
    // refusé, rien n'est écrit ; le choix de l'IA reste en ombre par défaut.
    await reelle!.sql`insert into parametres (cle, valeur) values ('brouillons_ouverts', '')`;
    assert.equal(await issue(changer(formulaire({ a: ia, valeur: 'envoi', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await issue(changer(formulaire({ a: br, valeur: 't20, T19 ,T19', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await valeur('moteur_envoi'), null);
    assert.equal(await valeur('brouillons_ouverts'), '');
    // L'équipe ne peut ni ouvrir le choix de l'IA ni ajouter un code, même avec le panneau coché.
    courante = MYRIAM;
    assert.match(await issue(changer(formulaire({ a: ia, valeur: 'envoi', confirme: 'oui', panneau: 'oui' }))), /^\/reglages\?refus=/);
    assert.match(await issue(changer(formulaire({ a: br, valeur: 'T19', confirme: 'oui', panneau: 'oui' }))), /^\/reglages\?refus=/);
    assert.equal(await valeur('moteur_envoi'), null);
    assert.equal(await valeur('brouillons_ouverts'), '');
    assert.equal((await journal()).length, 0);
    // Simon ouvre : les codes saisis sont écrits en majuscules, triés, sans doublon ; deux lignes de journal.
    courante = SIMON;
    assert.equal(await issue(changer(formulaire({ a: ia, valeur: 'envoi', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=moteur_envoi');
    assert.equal(await issue(changer(formulaire({ a: br, valeur: 't20, T19 ,T19', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=brouillons_ouverts');
    assert.equal(await valeur('moteur_envoi'), 'envoi');
    assert.equal(await valeur('brouillons_ouverts'), 'T19,T20');
    assert.deepEqual((await journal()).map((l) => [l.auteur, l.cle, l.avant, l.apres]), [[SIMON, 'moteur_envoi', null, 'envoi'], [SIMON, 'brouillons_ouverts', '', 'T19,T20']]);
    // Un code inconnu ou hors T19 à T22 est refusé sans écriture.
    assert.match(await issue(changer(formulaire({ a: br, valeur: 'T19,T99', confirme: 'oui', panneau: 'oui' }))), /^\/reglages\?refus=/);
    assert.equal(await valeur('brouillons_ouverts'), 'T19,T20');
    // L'équipe ferme : retour à l'ombre, liste vidée, sans panneau.
    courante = MYRIAM;
    assert.equal(await issue(changer(formulaire({ a: ia, valeur: 'ombre', confirme: 'oui' }))), '/reglages?fait=moteur_envoi');
    assert.equal(await issue(changer(formulaire({ a: br, valeur: '', confirme: 'oui' }))), '/reglages?fait=brouillons_ouverts');
    assert.equal(await valeur('moteur_envoi'), 'ombre');
    assert.equal(await valeur('brouillons_ouverts'), '');
    assert.deepEqual((await journal()).slice(2).map((l) => [l.auteur, l.cle, l.avant, l.apres]), [[MYRIAM, 'moteur_envoi', 'envoi', 'ombre'], [MYRIAM, 'brouillons_ouverts', 'T19,T20', '']]);
  });
  it('H13, fin : automatique de la réponse tirée de la base, de l’adresse et du renvoi : panneau exigé, puis accepté (l’exécuteur les finit seul) ; plus aucun refus « non disponible »', async () => {
    assert.equal(await issue(changer(formulaire({ cle: 'geste_reponse_base', valeur: 'auto', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await valeur('geste_reponse_base'), null);
    assert.equal((await journal()).length, 0);
    assert.equal(await issue(changer(formulaire({ cle: 'geste_reponse_base', valeur: 'auto', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=geste_reponse_base');
    assert.equal(await valeur('geste_reponse_base'), 'auto');
    assert.deepEqual({ ...(await journal())[0] }, { auteur: SIMON, cle: 'geste_reponse_base', avant: null, apres: 'auto', motif: 'panneau;aucune_mesure' });
    // Plafonds de la base (§4) : l'administration les monte sans panneau renforcé.
    assert.equal(await issue(changer(formulaire({ cle: 'reponse_base_max_par_jour', valeur: '40', confirme: 'oui' }))), '/reglages?fait=reponse_base_max_par_jour');
    assert.equal(await valeur('reponse_base_max_par_jour'), '40');
    assert.equal(await issue(changer(formulaire({ cle: 'reponse_base_max_par_passage', valeur: '1001', confirme: 'oui' }))), '/reglages?refus=valeur_invalide'); // borne 1000 depuis le 2026-11-24 (PLAFONDS-LEVES)
    assert.equal(await issue(changer(formulaire({ cle: 'geste_adresse', valeur: 'auto', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=geste_adresse');
    assert.equal(await issue(changer(formulaire({ cle: 'geste_renvoi', valeur: 'auto', confirme: 'oui' }))), '/reglages?refus=panneau_requis', 'renvoi : panneau exigé');
    assert.equal(await issue(changer(formulaire({ cle: 'geste_renvoi', valeur: 'auto', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=geste_renvoi');
    assert.equal(await valeur('geste_renvoi'), 'auto');
    // Renvoi après une perte : protégé (administration, panneau), dans les deux sens.
    assert.equal(await issue(changer(formulaire({ cle: 'renvoi_apres_perte', valeur: 'oui', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await issue(changer(formulaire({ cle: 'renvoi_apres_perte', valeur: 'oui', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=renvoi_apres_perte');
    assert.equal(await valeur('renvoi_apres_perte'), 'oui');
    // R10b : manque prouvé par les lignes : protégé (administration, panneau), dans les deux sens, journalisé.
    assert.equal(await issue(changer(formulaire({ cle: 'manque_prouve_par_lignes', valeur: 'oui', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await valeur('manque_prouve_par_lignes'), null, 'rien écrit sans panneau');
    assert.equal(await issue(changer(formulaire({ cle: 'manque_prouve_par_lignes', valeur: 'oui', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=manque_prouve_par_lignes');
    assert.equal(await valeur('manque_prouve_par_lignes'), 'oui');
    assert.equal(await issue(changer(formulaire({ cle: 'manque_prouve_par_lignes', valeur: 'non', confirme: 'oui' }))), '/reglages?refus=panneau_requis', 'fermer demande aussi le panneau');
    assert.equal(await valeur('manque_prouve_par_lignes'), 'oui');
    // V2 : renvoi sur manque prouvé : protégé (administration, panneau), dans les deux sens, journalisé.
    assert.equal(await issue(changer(formulaire({ cle: 'renvoi_sur_manque_lignes', valeur: 'oui', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await valeur('renvoi_sur_manque_lignes'), null, 'rien écrit sans panneau');
    assert.equal(await issue(changer(formulaire({ cle: 'renvoi_sur_manque_lignes', valeur: 'oui', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=renvoi_sur_manque_lignes');
    assert.equal(await valeur('renvoi_sur_manque_lignes'), 'oui');
    assert.equal(await issue(changer(formulaire({ cle: 'renvoi_sur_manque_lignes', valeur: 'non', confirme: 'oui' }))), '/reglages?refus=panneau_requis', 'fermer demande aussi le panneau');
    assert.equal(await valeur('renvoi_sur_manque_lignes'), 'oui');
    // H13 : périmètre du remboursement par le service : protégé (administration, panneau), dans les deux sens, journalisé avec le panneau.
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_perimetre', valeur: 'fiches_a_montant', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
    assert.equal(await valeur('remboursement_perimetre'), null, 'rien écrit sans panneau');
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_perimetre', valeur: 'fiches_a_montant', confirme: 'oui', panneau: 'oui' }))), '/reglages?fait=remboursement_perimetre');
    assert.equal(await valeur('remboursement_perimetre'), 'fiches_a_montant');
    assert.equal(await issue(changer(formulaire({ cle: 'remboursement_perimetre', valeur: 'annulations_du_service', confirme: 'oui' }))), '/reglages?refus=panneau_requis', 'revenir : panneau aussi');
    const [j] = await reelle!.sql`select avant, apres, motif from journal_reglages where cle = 'remboursement_perimetre' order by id desc limit 1`;
    assert.deepEqual([j?.avant ?? null, j?.apres, j?.motif], [null, 'fiches_a_montant', 'panneau']);
  });
  it('revue H13, fin : carte de la réponse tirée de la base lue par les vrais chargeurs : les rédactions de l’ombre qui atteignent la limite du jour = limite atteinte, jamais « répond seul »', async () => {
    await reelle!.sql`truncate appels_ia restart identity cascade`;
    for (const [cle, v] of Object.entries({ geste_reponse_base: 'auto', envoi_actif: 'oui', mode_cron: 'envoi', mode_question_produit: 'envoi', reponse_base_auto_max_jour: '10', plafond_cout_mensuel_usd: '100' })) {
      await reelle!.sql`insert into parametres (cle, valeur) values (${cle}, ${v})`;
    }
    const carte = async () => carteAction('reponse_base', await reglagesAffiches(reelle!.db), (await faitsReglages(reelle!.db, new Date()))!);
    assert.equal((await carte()).effet.code, 'auto', 'témoin : aucune rédaction du jour, le service répond seul');
    // Limite du jour de la base : 5000 par défaut depuis le 2026-11-24 (PLAFONDS-LEVES ; 30 avant).
    await reelle!.sql`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, cout_usd, version_tarif) select 'reponse_base', 'm', 1, 1, 0, 'v' from generate_series(1, 5000)`;
    const c = await carte();
    assert.equal(c.effet.code, 'auto_plafond_atteint', c.effet.phrase);
    assert.doesNotMatch(c.effetEquipe, /répond seul/);
    await reelle!.sql`truncate appels_ia restart identity cascade`;
  });
  // RELANCE-VALIDEE-LECTURE : `relanceValidee` de la page Réglages, lue par la vraie lecture (lecture.ts lireReglagesPage) et le vrai verbe de validation,
  // jamais par une ligne écrite à la main. Sert la tête de page (relance comptée « part seule » seulement avec un texte de relance validé).
  it('relanceValidee : faux sans texte validé ou avec le texte d’un autre code, vrai avec un texte de relance validé (T27), illisible quand la lecture échoue', async () => {
    const valider = (code: Parameters<typeof fichierDuModele>[0]) => validerTexteEnVigueur(reelle!.db, { auteur: SIMON, code, attendue: empreinteModele(lireMd(fichierDuModele(code))) });
    await reelle!.sql`truncate modeles_versions restart identity cascade`;
    // Porte H8 exigée (validation_textes_requise = oui) : depuis le 2026-11-22, absente, un texte de templates/ compte comme validé (Simon).
    assert.equal((await lireReglagesPage(SIMON, 'admin')).relanceValidee, true, 'validation non exigée (clé absente) : le texte de templates/ vaut validé');
    await reelle!.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui')`;
    try {
      assert.equal((await lireReglagesPage(SIMON, 'admin')).relanceValidee, false, 'aucun texte validé');
      assert.equal((await valider('T21')).issue, 'validee');
      assert.equal((await lireReglagesPage(SIMON, 'admin')).relanceValidee, false, 'T21 validé n’est pas une relance');
      assert.equal((await valider('T27')).issue, 'validee');
      assert.equal((await lireReglagesPage(SIMON, 'admin')).relanceValidee, true, 'T27 validé');
      // Le texte de T66 se lit à part : ni T21 ni T27 ne l'ouvrent (porteT66 exige T66 lui-même).
      assert.equal((await lireReglagesPage(SIMON, 'admin')).reclamationValidee, false, 'T21 et T27 validés ne sont pas T66');
      assert.equal((await valider('T66')).issue, 'validee');
      assert.equal((await lireReglagesPage(SIMON, 'admin')).reclamationValidee, true, 'T66 validé');
      await reelle!.sql`alter table modeles_versions rename to modeles_versions_absente`;
      try {
        const l = await lireReglagesPage(SIMON, 'admin');
        assert.equal(l.relanceValidee, null, 'lecture en échec : jamais faux');
        assert.equal(l.reclamationValidee, null, 'lecture en échec : jamais faux');
      } finally {
        await reelle!.sql`alter table modeles_versions_absente rename to modeles_versions`;
      }
    } finally {
      await reelle!.sql`truncate modeles_versions restart identity cascade`;
    }
  });
  it('l’équipe ne monte jamais (automatique, plafond, preuve), même panneau coché ; elle coupe', async () => {
    courante = MYRIAM;
    // H13, fin (§4) : plafonds de la base : l'équipe les baisse, jamais ne les monte.
    assert.equal(await issue(changer(formulaire({ cle: 'reponse_base_max_par_jour', valeur: '5001', confirme: 'oui' }))), '/reglages?refus=reserve_admin'); // au-dessus du défaut 5000 (2026-11-24)
    assert.equal(await issue(changer(formulaire({ cle: 'reponse_base_max_par_jour', valeur: '12', confirme: 'oui' }))), '/reglages?fait=reponse_base_max_par_jour');
    assert.equal(await valeur('reponse_base_max_par_jour'), '12');
    await reelle!.sql`delete from parametres where cle = 'reponse_base_max_par_jour'`;
    await reelle!.sql`delete from journal_reglages where cle = 'reponse_base_max_par_jour'`;
    // Revue de la page Réglages : « Baisser » tel que la page le poste (ancre, valeur en vigueur moins un) passe pour chaque limite que l'équipe voit,
    // retour dans la rangée ; la remonter ensuite est refusé, rien d'écrit.
    for (const cle of ['reponse_base_max_par_passage', 'reponse_base_max_par_jour', 'plafond_envois_passage', 'agent_questions_jour']) {
      const ancre = ancreDeCle(cle)!;
      const n = Number((await reglagesAffiches(reelle!.db))[cle]!.effective);
      assert.equal(await cible(changer(formulaire({ a: ancre, valeur: String(n - 1), confirme: 'oui' }))), `/reglages?fait=${ancre}#r-${ancre}`, cle);
      assert.equal(await valeur(cle), String(n - 1), cle);
      assert.equal(await cible(changer(formulaire({ a: ancre, valeur: String(n), confirme: 'oui' }))), `/reglages?refus=reserve_admin&a=${ancre}#r-${ancre}`, cle);
      assert.equal(await valeur(cle), String(n - 1), cle);
      await reelle!.sql`delete from parametres where cle = ${cle}`;
      await reelle!.sql`delete from journal_reglages where cle = ${cle}`;
    }
    for (const [cle, v] of [['geste_remboursement', 'auto'], ['remboursement_auto_max_centimes', '5000'], ['preuve_refundcreate', 'oui'], ['geste_adresse', 'confirme'], ['manque_prouve_par_lignes', 'oui'], ['renvoi_sur_manque_lignes', 'oui']] as const) {
      assert.equal(await issue(changer(formulaire({ cle, valeur: v, confirme: 'oui', panneau: 'oui' }))), '/reglages?refus=reserve_admin', cle);
      assert.equal(await valeur(cle), null, cle);
    }
    assert.equal(await issue(changer(formulaire({ cle: 'geste_remboursement', valeur: 'coupe', confirme: 'oui' }))), '/reglages?fait=geste_remboursement');
    assert.equal(await valeur('geste_remboursement'), 'coupe');
    // H13, fin : la réponse tirée de la base posée en automatique, l'équipe la coupe (bouton « Couper » de sa rangée).
    await reelle!.sql`insert into parametres (cle, valeur) values ('geste_reponse_base', 'auto') on conflict (cle) do update set valeur = excluded.valeur`;
    assert.equal(await issue(changer(formulaire({ cle: 'geste_reponse_base', valeur: 'coupe', confirme: 'oui' }))), '/reglages?fait=geste_reponse_base');
    assert.equal(await valeur('geste_reponse_base'), 'coupe');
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
  // SAISIE-PHRASES-PERDUE : la saisie refusée revient dans le formulaire (useActionState), jamais par l'URL ; aucune redirection sur un refus.
  it('SAISIE-PHRASES-PERDUE : une phrase refusée revient dans le formulaire, case du panneau comprise, sans redirection, sans écriture ni journal ; fait et inchangé redirigent sans le texte', async () => {
    const a = ancreDeCle('formules_futurlog_resolue')!;
    const saisie = 'Phrase fictive 2026 avec un chiffre\r\nAutre phrase de test fictive & <b>balise</b>';
    const avant = (await journal()).length;
    // Refus du magasin (chiffre dans la phrase) : un état, pas une redirection ; le texte est rendu tel que posté (retours de ligne compris).
    const etat = await changerPhrases(null, formulaire({ a, valeur: saisie, confirme: 'oui', panneau: 'oui' }));
    assert.ok(etat !== null);
    assert.deepEqual({ refus: etat.refus, saisie: etat.saisie, panneau: etat.panneau, essai: etat.essai }, { refus: 'valeur_invalide', saisie, panneau: true, essai: 1 });
    assert.match(etat.texte, /^Refusé, rien n’a changé/);
    assert.doesNotMatch(etat.texte, /recopiez|pas gardée/);
    assert.equal(await valeur('formules_futurlog_resolue'), null);
    assert.equal((await journal()).length, avant, 'un refus ne journalise rien');
    // Le vrai formulaire, monté avec cet état : alerte, saisie intacte, case cochée, formulaire ouvert, essai suivant compté.
    const html = rendreCorps(etat, a);
    assert.match(html, /<details class="rg-geste" data-champ="formules-futurlog-resolue" open="">/);
    assert.match(html, /role="alert"[^>]*data-retour="valeur_invalide">Refusé, rien n’a changé[^<]*Votre saisie est gardée dans le champ\.</);
    assert.match(html, /<textarea[^>]*>Phrase fictive 2026 avec un chiffre\r?\nAutre phrase de test fictive &amp; &lt;b&gt;balise&lt;\/b&gt;<\/textarea>/);
    assert.match(html, /<input(?=[^>]*name="panneau")(?=[^>]*checked="")[^>]*>/);
    const second = await changerPhrases(etat, formulaire({ a, valeur: 'Phrase fictive sans chiffre ici', confirme: 'oui' }));
    assert.deepEqual({ refus: second?.refus, panneau: second?.panneau, essai: second?.essai }, { refus: 'panneau_requis', panneau: false, essai: 2 });
    // Un refus de droit (l'équipe) revient aussi dans le formulaire, saisie gardée.
    courante = MYRIAM;
    const droit = await changerPhrases(null, formulaire({ a, valeur: 'Phrase fictive sans chiffre ici', confirme: 'oui', panneau: 'oui' }));
    assert.equal(droit?.refus, 'reserve_admin');
    assert.equal(droit?.saisie, 'Phrase fictive sans chiffre ici');
    courante = SIMON;
    // Séparateur : même chemin.
    const sep = await changerPhrases(null, formulaire({ a: ancreDeCle('futurlog_separateur_historique')!, valeur: 'Ligne 123', confirme: 'oui', panneau: 'oui' }));
    assert.equal(sep?.refus, 'valeur_invalide');
    assert.match(sep!.texte, /une seule ligne/);
    // Fait : redirection par ancre, le texte saisi n'est jamais dans l'URL ; inchangé : idem.
    const ok = 'Phrase fictive sans chiffre ici';
    const urlFait = await cible(changerPhrases(null, formulaire({ a, valeur: ok, confirme: 'oui', panneau: 'oui' })));
    assert.equal(urlFait, '/reglages?fait=formules-futurlog-resolue#r-formules-futurlog-resolue');
    assert.doesNotMatch(urlFait, /Phrase|fictive/i);
    assert.equal(await valeur('formules_futurlog_resolue'), ok);
    assert.match(await cible(changerPhrases(null, formulaire({ a, valeur: ok, confirme: 'oui', panneau: 'oui' }))), /^\/reglages\?inchange=formules-futurlog-resolue#/);
    // Une clé qui n'est pas une phrase de Futurlog garde la redirection du refus (rien n'est rendu comme état).
    assert.equal(await issue(changerPhrases(null, formulaire({ a: 'renvoi', valeur: 'auto', confirme: 'oui' }))), '/reglages?refus=panneau_requis');
  });
});
