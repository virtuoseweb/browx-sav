// Module Marketing (lot M1, 2026-11-24) : file d'envoi par le vrai chemin (jobs/marketing.ts executerMarketing, store/marketing.ts) sur une base
// Postgres locale jetable (M1_TEST_DATABASE_URL, scripts/tests-base-ci.sh), Shopify et Gmail doublés (aucun appel réseau, aucun envoi réel).
// Preuves : quota du jour sous deux exécutions concurrentes (deux connexions), exclusions une par une, fréquence, mode ombre sans appel Gmail,
// arrêt d'urgence, module coupé, jamais deux envois à la même cliente, issue inconnue jamais rejouée, refus passager rendu en attente,
// planification (droits, case, nombre), désinscription idempotente.
// Lot M3 : fil Gmail de l'envoi noté, réponses de la cliente relevées dans ce fil (Gmail doublé), désinscription « STOP » en réponse par le chemin existant,
// idempotence, ombre sans fil ni lecture ; ventes attribuées jour par jour (Shopify doublé : commandes d'un jour fictives), réel et ombre séparés, jour
// remplacé (jamais compté deux fois), lecture partielle sans écriture, jours figés après leur fenêtre.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';
import { executerMarketing } from './marketing.ts';
import type { DependancesMarketing } from './marketing.ts';
import type { CourrierMarketing } from './actions.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { CommandeDuJour } from '../connectors/shopify.ts';
import type { DestinataireLu, LectureListe } from '../connectors/shopify-marketing.ts';
import { idDuJeton, jetonDesinscription } from '../core/marketing.ts';
import { envoisDuFil, hacherDemandeur, ouvrir } from '../store/db.ts';
import { nosEnvoisDuFil } from '../store/dernier-auteur.ts';
import type { Db } from '../store/db.ts';
import { appliquerMigrations } from '../store/migrer.ts';
import { arreter, calculerApercu, creerBrouillon, desinscrire, joursAAttribuer, marquesDeLaCliente, marquesDesFils, planifier, reponsesParCampagne, utilisesDuJour, ventesParCampagne } from '../store/marketing.ts';
import { dossiers, fils, parametres } from '../store/schema.ts';
import { marketingAttributionsJours, marketingCampagnes, marketingDestinataires, marketingOppositions, marketingReponses } from '../store/schema-marketing.ts';
import { jourDeParis } from '../store/ventes-calcul.ts';
import { corpsAvecPied } from '../core/marketing.ts';

const CLE_ESSAI = 'cle-de-hachage-du-test-marketing-0123456789';
const BOITE = 'sav@browx.example';
const ADMIN = 'admin@exemple.test';
const URL_PUBLIQUE = 'https://sav.exemple.test';
const adresse = (i: number): string => `cliente${i}@exemple.test`;
const fiche = (i: number, o: Partial<DestinataireLu> = {}): DestinataireLu => ({ id: String(1000 + i), email: adresse(i), prenom: 'Camille', consentement: 'SUBSCRIBED', ...o });

const URL_BASE = process.env.M1_TEST_DATABASE_URL;
describe('module Marketing sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'M1_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let a: ReturnType<typeof ouvrir>;
  let b: ReturnType<typeof ouvrir>;
  let db: Db;
  before(async () => {
    process.env.SAV_CLE_HACHAGE = CLE_ESSAI;
    a = ouvrir(URL_BASE!);
    b = ouvrir(URL_BASE!);
    db = a.db;
    await appliquerMigrations(db);
  });
  after(async () => {
    await a.fermer();
    await b.fermer();
  });
  beforeEach(async () => {
    await db.execute(sql`truncate marketing_destinataires, marketing_campagnes, marketing_oppositions, marketing_attributions_jours restart identity cascade`);
    await db.execute(sql`delete from fils where id like 'm3%'`);
    await db.execute(sql`delete from dossiers_fils`);
    await db.execute(sql`delete from dossiers`);
    await db.execute(sql`delete from parametres where cle like 'marketing_%' or cle = 'interrupteur_arret'`);
    await db.execute(sql`delete from journal_reglages`);
  });

  const regler = async (valeurs: Record<string, string>) => {
    for (const [cle, valeur] of Object.entries(valeurs)) await db.insert(parametres).values({ cle, valeur }).onConflictDoUpdate({ target: parametres.cle, set: { valeur } });
  };
  const lecture = (fiches: DestinataireLu[]): LectureListe => ({ abonnees: fiches, total: fiches.length, partiel: false });

  // Campagne planifiée par le vrai chemin (brouillon, aperçu, planification) sur les fiches données.
  async function campagnePlanifiee(fiches: DestinataireLu[], o: { contenu?: string; sujet?: string } = {}): Promise<number> {
    const c = await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'reachat', intitule: 'Printemps', sujet: o.sujet ?? 'Nouveautés {prenom}', contenu: o.contenu ?? 'Bonjour {prenom},\nVoici nos nouveautés.' });
    assert.ok(c.ok);
    const apercu = await calculerApercu(db, lecture(fiches), fiches.length, BOITE, new Date(), 14);
    const p = await planifier(db, { role: 'admin', auteur: ADMIN, campagneId: c.id, confirme: true, nombre: apercu.joignables, apercu });
    assert.ok(p.ok, JSON.stringify(p));
    return c.id;
  }

  function dependances(fiches: DestinataireLu[], o: {
    envoyer?: (c: CourrierMarketing) => Promise<{ id: string; threadId?: string | null }>; url?: string | null;
    lireFil?: (id: string) => Promise<FilGmail>; lireJour?: (debut: Date, fin: Date) => Promise<{ commandes: CommandeDuJour[]; complet: boolean }>; maintenant?: () => Date;
  } = {}) {
    const envois: CourrierMarketing[] = [];
    const lus: string[] = [];
    const filsLus: string[] = [];
    const joursLus: Date[] = [];
    const parId = new Map(fiches.map((f) => [f.id, f]));
    const d: DependancesMarketing = {
      boite: BOITE,
      urlPublique: o.url === undefined ? URL_PUBLIQUE : o.url,
      maintenant: o.maintenant ?? (() => new Date()),
      lireFil: async (id) => {
        filsLus.push(id);
        if (o.lireFil === undefined) throw new Error('Gmail ne doit pas être lu dans ce test');
        return o.lireFil(id);
      },
      lireJour: async (debut, fin) => {
        joursLus.push(debut);
        return o.lireJour === undefined ? { commandes: [], complet: true } : o.lireJour(debut, fin);
      },
      lire: async (ids) => {
        lus.push(...ids);
        return new Map(ids.flatMap((id) => (parId.has(id) ? [[id, parId.get(id)!] as const] : [])));
      },
      envoyer: o.envoyer ?? (async (c) => {
        envois.push(c);
        return { id: `g${envois.length}` };
      }),
    };
    return { d, envois, lus, filsLus, joursLus };
  }
  const issues = async (): Promise<Record<string, number>> => {
    const l = await db.execute(sql`select issue, count(*)::int as n from marketing_destinataires group by issue`) as unknown as { issue: string; n: number }[];
    return Object.fromEntries(l.map((x) => [x.issue, x.n]));
  };

  it('quota du jour sous deux exécutions concurrentes (deux connexions) : 30 au plus, jamais deux envois à la même cliente', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const fiches = Array.from({ length: 45 }, (_, i) => fiche(i));
    await campagnePlanifiee(fiches);
    const x = dependances(fiches);
    const y = dependances(fiches);
    const [rx, ry] = await Promise.all([executerMarketing(a.db, x.d), executerMarketing(b.db, y.d)]);
    const envois = [...x.envois, ...y.envois];
    assert.equal(envois.length, 30, `x ${x.envois.length} + y ${y.envois.length}`);
    assert.equal(new Set(envois.map((c) => c.destinataire)).size, 30, 'jamais deux envois à la même cliente');
    assert.ok(x.envois.length > 0 && y.envois.length > 0, 'les deux exécutions ont réellement travaillé en même temps');
    assert.deepEqual([rx.arret, ry.arret], ['quota', 'quota']);
    assert.equal(await utilisesDuJour(db, new Date()), 30);
    assert.deepEqual(await issues(), { envoye: 30, en_attente: 15 });
    // Une troisième exécution le même jour : rien.
    const z = dependances(fiches);
    assert.equal((await executerMarketing(db, z.d)).arret, 'quota');
    assert.equal(z.envois.length, 0);
  });

  it('quota réglé à 5 : 5 envois, les autres attendent le lendemain', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi', marketing_quota_jour: '5' });
    const fiches = Array.from({ length: 8 }, (_, i) => fiche(i));
    await campagnePlanifiee(fiches);
    const x = dependances(fiches);
    await executerMarketing(db, x.d);
    assert.equal(x.envois.length, 5);
    assert.deepEqual(await issues(), { envoye: 5, en_attente: 3 });
  });

  it('e-mail réel : prénom rempli, pied et lien de désinscription signés, en-tête un clic ; ordre de priorité respecté', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const fiches = [fiche(1), fiche(2, { prenom: null })];
    await campagnePlanifiee(fiches);
    const x = dependances(fiches);
    await executerMarketing(db, x.d);
    assert.deepEqual(x.envois.map((c) => c.destinataire), [adresse(1), adresse(2)]);
    const [c1, c2] = x.envois;
    assert.equal(c1!.sujet, 'Nouveautés Camille');
    assert.match(c1!.texte, /^Bonjour Camille,\nVoici nos nouveautés\.\n\n--\nVous recevez cet e-mail .*\nhttps:\/\/sav\.exemple\.test\/desinscription\/1\.[0-9a-f]{32}\n$/);
    assert.equal(c2!.sujet, 'Nouveautés');
    assert.match(c2!.texte, /^Bonjour,\n/, 'sans prénom : jamais « Bonjour , » ni la variable');
    const jeton = /desinscription\/([^/\s]+)\/confirmer$/.exec(c1!.desinscription)![1]!;
    assert.equal(idDuJeton(jeton), 1);
    assert.ok(!c1!.texte.includes(adresse(1)) && !c1!.desinscription.includes('cliente'), 'aucune adresse dans le lien');
  });

  it('mode ombre (défaut) : chaque destinataire est simulé, AUCUN appel Gmail ; le simulé compte au quota mais pas à la fréquence', async () => {
    await regler({ marketing_actif: 'oui' });
    const fiches = Array.from({ length: 3 }, (_, i) => fiche(i));
    await campagnePlanifiee(fiches);
    const x = dependances(fiches, { envoyer: async () => { throw new Error('Gmail ne doit pas être appelé en ombre'); } });
    const r = await executerMarketing(db, x.d);
    assert.equal(r.simules, 3);
    assert.deepEqual(await issues(), { simule: 3 });
    assert.equal(await utilisesDuJour(db, new Date()), 3);
    // Une seconde campagne vers les mêmes clientes : pas d'exclusion « fréquence » (rien n'est parti).
    await campagnePlanifiee(fiches);
    const y = dependances(fiches, { envoyer: async () => { throw new Error('ombre'); } });
    assert.equal((await executerMarketing(db, y.d)).simules, 3);
  });

  it('suite M1 (lot M2) : la simulation consomme le quota du jour, comme un envoi réel (rythme réel montré en ombre)', async () => {
    await regler({ marketing_actif: 'oui', marketing_quota_jour: '2' });
    const fiches = Array.from({ length: 3 }, (_, i) => fiche(i));
    await campagnePlanifiee(fiches);
    const x = dependances(fiches, { envoyer: async () => { throw new Error('ombre'); } });
    const r = await executerMarketing(db, x.d);
    assert.deepEqual([r.simules, r.arret], [2, 'quota']);
    assert.deepEqual(await issues(), { simule: 2, en_attente: 1 });
    assert.equal(await utilisesDuJour(db, new Date()), 2);
  });

  it('arrêt d\'urgence (interrupteur_arret) : rien n\'est réservé ni lu ni envoyé ; levé, la file reprend', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi', interrupteur_arret: 'oui' });
    const fiches = [fiche(1)];
    await campagnePlanifiee(fiches);
    const x = dependances(fiches);
    const r = await executerMarketing(db, x.d);
    assert.equal(r.arret, 'arret');
    assert.deepEqual([x.envois.length, x.lus.length], [0, 0]);
    assert.deepEqual(await issues(), { en_attente: 1 });
    await regler({ interrupteur_arret: 'non' });
    await executerMarketing(db, x.d);
    assert.deepEqual(await issues(), { envoye: 1 });
  });

  it('module coupé (absent ou « non ») : la file ne fait rien', async () => {
    const fiches = [fiche(1)];
    await campagnePlanifiee(fiches);
    for (const v of [null, 'non', 'abime']) {
      if (v !== null) await regler({ marketing_actif: v });
      const x = dependances(fiches);
      assert.equal((await executerMarketing(db, x.d)).arret, 'coupe', String(v));
      assert.deepEqual([x.envois.length, x.lus.length], [0, 0]);
    }
  });

  it('exclusions une par une, au moment de l\'envoi (relecture Shopify et base) : chaque raison comptée, aucun envoi', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const planifiees = Array.from({ length: 8 }, (_, i) => fiche(i));
    await campagnePlanifiee(planifiees);
    // Après la planification, les faits changent : désabonnée, opposition, dossier SAV ouvert, e-mail reçu il y a 3 jours, adresse perdue ou de la boîte,
    // fiche supprimée ; la cliente 7 reste joignable.
    await db.insert(marketingOppositions).values({ empreinte: hacherDemandeur(adresse(1))!, source: 'lien' });
    await db.insert(dossiers).values({ demandeurHache: hacherDemandeur(adresse(2)) });
    const autre = await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'meilleures', intitule: 'Avant', sujet: 'Avant', contenu: 'Bonjour' });
    assert.ok(autre.ok);
    await db.execute(sql`update marketing_campagnes set statut = 'terminee', planifiee_le = now() where id = ${autre.id}`);
    await db.insert(marketingDestinataires).values({ campagneId: autre.id, clientShopify: '1003', empreinte: hacherDemandeur(adresse(3)), rang: 0, issue: 'envoye', reserveLe: new Date(Date.now() - 3 * 86_400_000) });
    const relues = [
      fiche(0, { consentement: 'UNSUBSCRIBED' }), fiche(1), fiche(2), fiche(3), fiche(4, { email: null }), fiche(5, { email: BOITE }), fiche(7),
    ]; // la 6 a disparu de Shopify
    const x = dependances(relues);
    const r = await executerMarketing(db, x.d);
    assert.deepEqual(r.exclus, { non_abonnee: 1, opposition: 1, dossier_ouvert: 1, frequence: 1, adresse_invalide: 1, adresse_boite: 1, introuvable: 1 });
    assert.deepEqual(x.envois.map((c) => c.destinataire), [adresse(7)]);
    const i = await issues();
    assert.deepEqual([i.exclu_non_abonnee, i.exclu_opposition, i.exclu_dossier_ouvert, i.exclu_frequence, i.exclu_adresse_invalide, i.exclu_adresse_boite, i.exclu_introuvable, i.envoye], [1, 1, 1, 1, 1, 1, 1, 2]);
    assert.equal(await utilisesDuJour(db, new Date()), 1, 'une exclusion ne consomme pas le quota');
  });

  it('fréquence : un e-mail reçu il y a 15 jours n\'exclut plus (fenêtre de 14 jours) ; une fenêtre réglée à 30 jours l\'exclut', async () => {
    const autre = await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'meilleures', intitule: 'Avant', sujet: 'Avant', contenu: 'Bonjour' });
    assert.ok(autre.ok);
    await db.execute(sql`update marketing_campagnes set statut = 'terminee', planifiee_le = now() where id = ${autre.id}`);
    await db.insert(marketingDestinataires).values({ campagneId: autre.id, clientShopify: '1001', empreinte: hacherDemandeur(adresse(1)), rang: 0, issue: 'envoye', reserveLe: new Date(Date.now() - 15 * 86_400_000) });
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    await campagnePlanifiee([fiche(1)]);
    const x = dependances([fiche(1)]);
    await executerMarketing(db, x.d);
    assert.equal(x.envois.length, 1);
    await regler({ marketing_frequence_jours: '30' });
    await campagnePlanifiee([fiche(1)]).catch(() => undefined); // exclue dès la planification : aucun destinataire joignable
    const c = await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'reachat', intitule: 'Encore', sujet: 'Encore', contenu: 'Bonjour' });
    assert.ok(c.ok);
    const apercu = await calculerApercu(db, lecture([fiche(1)]), 1, BOITE, new Date(), 30);
    assert.deepEqual([apercu.joignables, apercu.exclusions.frequence], [0, 1]);
  });

  it('fréquence pendant un envoi : une ligne `en_cours` plus ancienne de la MÊME adresse exclut ; celle d\'une AUTRE cliente n\'exclut pas', async () => {
    const autre = await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'meilleures', intitule: 'Avant', sujet: 'Avant', contenu: 'Bonjour' });
    assert.ok(autre.ok);
    await db.execute(sql`update marketing_campagnes set statut = 'terminee', planifiee_le = now() where id = ${autre.id}`);
    await db.insert(marketingDestinataires).values([
      { campagneId: autre.id, clientShopify: '1009', empreinte: hacherDemandeur(adresse(9)), rang: 0, issue: 'en_cours', reserveLe: new Date() },
      { campagneId: autre.id, clientShopify: '1002', empreinte: hacherDemandeur(adresse(2)), rang: 1, issue: 'en_cours', reserveLe: new Date() },
    ]);
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    await campagnePlanifiee([fiche(1), fiche(2)]);
    const x = dependances([fiche(1), fiche(2)]);
    await executerMarketing(db, x.d);
    assert.deepEqual(x.envois.map((c) => c.destinataire), [adresse(1)]);
    const l = await db.execute(sql`select client_shopify as c, issue from marketing_destinataires where campagne_id <> ${autre.id} order by rang`) as unknown as { c: string; issue: string }[];
    assert.deepEqual(l.map((x) => `${x.c}:${x.issue}`), ['1001:envoye', '1002:exclu_frequence'], 'exclue dès la planification, jamais envoyée');
  });

  it('issue inconnue (coupure après l\'appel) : `echec`, jamais rejouée par l\'exécution suivante ; une ligne `en_cours` d\'une exécution morte devient `echec`', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const fiches = [fiche(1), fiche(2)];
    await campagnePlanifiee(fiches);
    let appels = 0;
    const x = dependances(fiches, { envoyer: async () => { appels++; throw new ErreurGmail(0, 'réseau coupé, issue inconnue', 'envoi_ambigu'); } });
    const r = await executerMarketing(db, x.d);
    assert.deepEqual([r.echecs, appels], [2, 2]);
    const y = dependances(fiches);
    await executerMarketing(db, y.d);
    assert.equal(y.envois.length, 0, 'jamais rejouée seule');
    const lignes = await db.execute(sql`select issue, detail from marketing_destinataires order by id`) as unknown as { issue: string; detail: string }[];
    assert.deepEqual(lignes.map((l) => `${l.issue}:${l.detail}`), ['echec:issue_inconnue', 'echec:issue_inconnue']);
    // Exécution morte : une ligne restée `en_cours` depuis 31 minutes.
    await campagnePlanifiee([fiche(3)]);
    await db.execute(sql`update marketing_destinataires set issue = 'en_cours', reserve_le = now() - interval '31 minutes' where client_shopify = '1003'`);
    const z = dependances([fiche(3)]);
    const rz = await executerMarketing(db, z.d);
    assert.deepEqual([rz.perimes, z.envois.length], [1, 0]);
    const [p] = await db.execute(sql`select issue, detail from marketing_destinataires where client_shopify = '1003'`) as unknown as { issue: string; detail: string }[];
    assert.deepEqual([p!.issue, p!.detail], ['echec', 'issue_inconnue']);
  });

  it('refus certain et passager (limite de débit, jeton) : la ligne revient en attente, l\'exécution s\'arrête ; URL publique absente : rien ne part', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const fiches = [fiche(1), fiche(2)];
    await campagnePlanifiee(fiches);
    const x = dependances(fiches, { envoyer: async () => { throw new ErreurGmail(429, 'Gmail HTTP 429 (rateLimitExceeded)', 'rateLimitExceeded'); } });
    assert.equal((await executerMarketing(db, x.d)).arret, 'gmail_refus');
    assert.deepEqual(await issues(), { en_attente: 2 });
    const j = dependances(fiches, { envoyer: async () => { throw new Error('jeton Gmail indisponible'); } });
    assert.equal((await executerMarketing(db, j.d)).arret, 'gmail_refus');
    assert.deepEqual(await issues(), { en_attente: 2 });
    const u = dependances(fiches, { url: null });
    assert.equal((await executerMarketing(db, u.d)).arret, 'url_publique_absente');
    assert.deepEqual([u.envois.length, u.lus.length], [0, 0]);
    assert.deepEqual(await issues(), { en_attente: 2 });
  });

  it('jamais deux lignes pour la même cliente dans une campagne (contrainte d\'unicité) ; deux fiches pour une même adresse : la seconde est `doublon`', async () => {
    const id = await campagnePlanifiee([fiche(1)]);
    await assert.rejects(db.insert(marketingDestinataires).values({ campagneId: id, clientShopify: '1001', rang: 5 }), (e: { cause?: { code?: string }; code?: string }) => (e.cause?.code ?? e.code) === '23505');
    const apercu = await calculerApercu(db, lecture([fiche(1), { ...fiche(1), id: '2001' }]), 2, BOITE, new Date(), 14);
    assert.deepEqual([apercu.joignables, apercu.exclusions.doublon], [1, 1]);
  });

  it('planifier : administration seule, case et nombre recalculé exigés, une seule fois ; arrêter : la file ne prend plus rien', async () => {
    // La fiche 3, lue comme abonnée par le segment puis relue désabonnée : exclue `non_abonnee` sur sa ligne, jamais comptée deux fois.
    const fiches = [fiche(1), fiche(2), fiche(3, { consentement: 'UNSUBSCRIBED' })];
    const c = await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'reachat', intitule: 'P', sujet: 'S', contenu: 'Bonjour' });
    assert.ok(c.ok);
    assert.deepEqual(await creerBrouillon(db, { role: 'equipe', auteur: 'equipe@exemple.test', liste: 'reachat', intitule: 'P', sujet: 'S', contenu: 'B' }), { ok: false, refus: 'reserve_admin' });
    assert.deepEqual(await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'reachat', intitule: 'P', sujet: 'S', contenu: 'Bonjour {nom}' }), { ok: false, refus: 'variable_inconnue' });
    assert.deepEqual(await creerBrouillon(db, { role: 'admin', auteur: ADMIN, liste: 'reachat', intitule: 'P', sujet: 'S', contenu: 'Code : [à personnaliser : code]' }), { ok: false, refus: 'a_personnaliser' });
    const apercu = await calculerApercu(db, lecture(fiches), 6, BOITE, new Date(), 14);
    assert.deepEqual([apercu.joignables, apercu.exclusions.non_abonnee], [2, 4]);
    const base = { role: 'admin' as const, auteur: ADMIN, campagneId: c.id, apercu };
    assert.deepEqual(await planifier(db, { ...base, role: 'equipe', confirme: true, nombre: 2 }), { ok: false, refus: 'reserve_admin' });
    assert.deepEqual(await planifier(db, { ...base, confirme: false, nombre: 2 }), { ok: false, refus: 'confirmation_requise' });
    assert.deepEqual(await planifier(db, { ...base, confirme: true, nombre: 3 }), { ok: false, refus: 'nombre_change' });
    assert.equal((await db.select().from(marketingDestinataires)).length, 0, 'aucun refus n\'écrit');
    assert.deepEqual(await planifier(db, { ...base, confirme: true, nombre: 2 }), { ok: true, destinataires: 2 });
    assert.deepEqual(await planifier(db, { ...base, confirme: true, nombre: 2 }), { ok: false, refus: 'deja_planifiee' });
    const [camp] = await db.select().from(marketingCampagnes);
    const lignes = await db.execute(sql`select issue, count(*)::int as n from marketing_destinataires group by issue order by issue`) as unknown as { issue: string; n: number }[];
    assert.deepEqual(lignes.map((l) => `${l.issue}:${l.n}`), ['en_attente:2', 'exclu_non_abonnee:1']);
    assert.deepEqual([camp!.statut, camp!.nonAbonnees], ['planifiee', 3], 'non lues seulement (6 - 3), la fiche relue désabonnée est sur sa ligne');
    const j = await db.execute(sql`select cle, avant, apres from journal_reglages`) as unknown as { cle: string; avant: string; apres: string }[];
    assert.deepEqual(j.map((l) => `${l.cle}:${l.avant}:${l.apres}`), [`marketing_campagne:brouillon:${c.id}:2`]);
    assert.deepEqual(await arreter(db, { role: 'equipe', auteur: 'equipe@exemple.test', campagneId: c.id }), { ok: false, refus: 'reserve_admin' });
    assert.deepEqual(await arreter(db, { role: 'admin', auteur: ADMIN, campagneId: c.id }), { ok: true });
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const x = dependances(fiches);
    assert.equal((await executerMarketing(db, x.d)).arret, 'vide');
    assert.equal(x.envois.length, 0);
    assert.deepEqual(await issues(), { en_attente: 2, exclu_non_abonnee: 1 });
  });

  it('campagne finie : terminée quand plus rien n\'attend', async () => {
    await regler({ marketing_actif: 'oui' });
    await campagnePlanifiee([fiche(1)]);
    const r = await executerMarketing(db, dependances([fiche(1)]).d);
    assert.equal(r.terminees, 1);
    const [c] = await db.select().from(marketingCampagnes);
    assert.equal(c!.statut, 'terminee');
  });

  // --- Lot M3 : réponses de campagne et ventes attribuées ---
  const mail = (id: string, de: string, date: number, texte: string, o: Partial<MessageGmail> = {}): MessageGmail => ({
    id, labelIds: de === BOITE ? ['SENT'] : ['INBOX'], date, entetes: {}, de: { nom: '', adresse: de }, repondreA: null, a: [], objet: 'Re: Nouveautés', texte, piecesJointes: false, ...o,
  });
  const cite = (t: string): string => t.split('\n').map((l) => `> ${l}`).join('\n');
  const NOTRE = corpsAvecPied('Bonjour Camille,\nVoici nos nouveautés.', `${URL_PUBLIQUE}/desinscription/1.x`);
  // Le passage a lu le fil : sa ligne `fils` porte l'historyId de la lecture (store/db.ts ecrireEtatFil), seule source de la relève.
  const passageLit = async (id: string, history: string) => {
    await db.insert(fils).values({ id, etat: 'HUMAIN', historyId: history }).onConflictDoUpdate({ target: fils.id, set: { historyId: history } });
  };
  const commandeDuJour = (client: number | null, creeeLe: Date, o: Partial<CommandeDuJour> = {}): CommandeDuJour => ({
    creeeLe: creeeLe.toISOString(), annuleeLe: null, total: { montant: '100.00', devise: 'EUR' }, rembourse: '0.00', remises: null, port: null, taxe: null, taxesIncluses: true,
    nom: '#15400', clientId: client === null ? null : `gid://shopify/Customer/${client}`, lignes: [], ...o,
  });

  it('M3 réponses : fil de l\'envoi noté ; réponse relevée une fois, comptée et marquée ; « STOP » désinscrit par le chemin existant ; rien à relire sans changement', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const fiches = [fiche(1), fiche(2)];
    const campagne = await campagnePlanifiee(fiches);
    let n = 0;
    const x = dependances(fiches, {
      envoyer: async () => {
        n++;
        return { id: `g${n}`, threadId: `m3fil${n}` };
      },
    });
    await executerMarketing(db, x.d);
    const dest = await db.select().from(marketingDestinataires).orderBy(marketingDestinataires.id);
    assert.deepEqual(dest.map((l) => [l.issue, l.filId, l.filReleve]), [['envoye', 'm3fil1', null], ['envoye', 'm3fil2', null]]);
    assert.equal(x.filsLus.length, 0, 'aucun fil vu par le passage : Gmail n\'est pas lu');
    const envoyeLe = dest[0]!.traiteLe!.getTime();
    // Le passage a lu les deux fils (la cliente a répondu). Fil 1 : une vraie réponse qui cite notre e-mail (et son pied), une absence automatique.
    // Fil 2 : « STOP » au-dessus de la citation.
    await passageLit('m3fil1', '100');
    await passageLit('m3fil2', '200');
    const contenus: Record<string, MessageGmail[]> = {
      m3fil1: [
        mail('g1', BOITE, envoyeLe - 1000, NOTRE),
        mail('r1', adresse(1), envoyeLe + 60_000, `Merci, je commande demain.\n\nLe mar. 10 nov. 2026 à 10:00, Brow.X <${BOITE}> a écrit :\n${cite(NOTRE)}`),
        mail('auto1', adresse(1), envoyeLe + 61_000, 'Je suis absente jusqu’au 20.', { entetes: { 'auto-submitted': 'auto-replied' } }),
      ],
      m3fil2: [mail('g2', BOITE, envoyeLe - 1000, NOTRE), mail('r2', adresse(2), envoyeLe + 120_000, `STOP\n\n${cite(NOTRE)}`)],
    };
    const y = dependances(fiches, { lireFil: async (id) => ({ id, messages: contenus[id]!, historyId: id === 'm3fil1' ? '100' : '200' }) });
    const r = await executerMarketing(db, y.d);
    assert.deepEqual(r.reponses, { fils: 2, nouvelles: 2, desinscriptions: 1, erreur: null });
    assert.deepEqual((await db.select().from(marketingReponses).orderBy(marketingReponses.gmailMessage)).map((l) => [l.gmailMessage, l.filId, l.desinscription]),
      [['r1', 'm3fil1', false], ['r2', 'm3fil2', true]]);
    assert.deepEqual((await db.select().from(marketingOppositions)).map((l) => [l.empreinte, l.source]), [[hacherDemandeur(adresse(2)), 'reponse']]);
    assert.deepEqual((await reponsesParCampagne(db, [campagne])).get(campagne), { clientes: 2, messages: 2, desinscriptions: 1 });
    const marques = await marquesDesFils(db, ['m3fil2', 'autre']);
    assert.deepEqual(marques.map((m) => [m.campagneId, m.intitule, m.filId, m.desinscription]), [[campagne, 'Printemps', 'm3fil2', true]]);
    assert.deepEqual((await marquesDeLaCliente(db, { clientShopify: '1001' })).map((m) => m.filId), ['m3fil1']);
    assert.deepEqual((await marquesDeLaCliente(db, { empreintes: [hacherDemandeur(adresse(2))!] })).map((m) => m.filId), ['m3fil2']);
    // Le traitement SAV du fil n'est pas touché : l'état écrit par le passage reste le sien.
    assert.deepEqual((await db.select({ etat: fils.etat }).from(fils).where(sql`${fils.id} like 'm3%'`)).map((l) => l.etat), ['HUMAIN', 'HUMAIN']);
    // Rejouer sans que le passage ait relu un fil : aucun appel à Gmail, rien de nouveau.
    const z = dependances(fiches, { lireFil: async () => { throw new Error('rien à relire'); } });
    assert.deepEqual((await executerMarketing(db, z.d)).reponses, { fils: 0, nouvelles: 0, desinscriptions: 0, erreur: null });
    assert.equal(z.filsLus.length, 0);
    // Le passage relit le fil 2 (nouveau message de la cliente, « stop » encore) : seule la réponse nouvelle est notée, l'opposition reste unique.
    await passageLit('m3fil2', '201');
    contenus.m3fil2!.push(mail('r3', adresse(2), envoyeLe + 3_600_000, 'stop'));
    const w = dependances(fiches, { lireFil: async (id) => ({ id, messages: contenus[id]!, historyId: '201' }) });
    assert.deepEqual((await executerMarketing(db, w.d)).reponses, { fils: 1, nouvelles: 1, desinscriptions: 1, erreur: null });
    assert.deepEqual(w.filsLus, ['m3fil2']);
    assert.equal((await db.select().from(marketingOppositions)).length, 1, 'désinscription idempotente');
    assert.deepEqual((await reponsesParCampagne(db, [campagne])).get(campagne), { clientes: 2, messages: 3, desinscriptions: 1 });
    // MARKETING-ENVOI-VU-COMME-EQUIPE : l'e-mail de campagne du fil compte parmi nos envois (jamais une reprise par l'équipe), sans devenir un envoi SAV.
    const [parti] = await db.select({ g: marketingDestinataires.gmailId }).from(marketingDestinataires).where(sql`${marketingDestinataires.filId} = 'm3fil1'`);
    assert.ok(parti?.g, 'id Gmail de l\'envoi noté');
    const duFil = await envoisDuFil(db, 'm3fil1');
    assert.deepEqual([duFil.dernierEnvoye, duFil.tente, duFil.nos.gmailIds, duFil.nos.attente], [null, false, [parti!.g], []]);
    assert.deepEqual((await nosEnvoisDuFil(db, 'm3fil1')).gmailIds, [parti!.g]);
    assert.deepEqual((await envoisDuFil(db, 'autre')).nos.gmailIds, []);
  });

  it('M3 réponses : Gmail indisponible, rien n\'est noté et le fil est relu ensuite ; ombre : aucun fil, aucune lecture ; module coupé : étape absente', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    await campagnePlanifiee([fiche(1)]);
    await executerMarketing(db, dependances([fiche(1)], { envoyer: async () => ({ id: 'g1', threadId: 'm3fil9' }) }).d);
    await passageLit('m3fil9', '900');
    const x = dependances([fiche(1)], { lireFil: async () => { throw new ErreurGmail(503, 'Gmail HTTP 503', 'backendError'); } });
    assert.deepEqual((await executerMarketing(db, x.d)).reponses, { fils: 0, nouvelles: 0, desinscriptions: 0, erreur: 'gmail_indisponible' });
    assert.equal((await db.select().from(marketingReponses)).length, 0);
    const [d1] = await db.select().from(marketingDestinataires);
    assert.equal(d1!.filReleve, null, 'non relevé : relu à l\'exécution suivante');
    // Envoi rendu sans fil (Gmail ne l'a pas donné) : rien à relier, jamais un fil inventé.
    await regler({ marketing_envoi: 'ombre' });
    await campagnePlanifiee([fiche(3)]);
    const o = dependances([fiche(3)], { envoyer: async () => { throw new Error('ombre'); }, lireFil: async () => { throw new Error('jamais en ombre'); } });
    await executerMarketing(db, o.d);
    const simules = await db.select().from(marketingDestinataires).where(sql`${marketingDestinataires.issue} = 'simule'`);
    assert.deepEqual(simules.map((l) => l.filId), [null]);
    await regler({ marketing_actif: 'non' });
    const c = await executerMarketing(db, dependances([fiche(1)]).d);
    assert.deepEqual([c.reponses, c.ventes], [null, null]);
  });

  it('M3 ventes : commande après l\'envoi attribuée (réel et ombre à part), annulée, remboursée et autre cliente exclues ; jour remplacé, jamais compté deux fois', async () => {
    await regler({ marketing_actif: 'oui', marketing_envoi: 'envoi' });
    const reelle = await campagnePlanifiee([fiche(1), fiche(2)]);
    await executerMarketing(db, dependances([fiche(1), fiche(2)]).d);
    await regler({ marketing_envoi: 'ombre' });
    const simulee = await campagnePlanifiee([fiche(3)]);
    const apres = new Date(Date.now() + 60_000);
    const avant = new Date(Date.now() - 3_600_000);
    const commandes = [
      commandeDuJour(1001, apres, { total: { montant: '120.50', devise: 'EUR' }, rembourse: '20.50' }), // réelle : 100,00 € attribués
      commandeDuJour(1001, apres, { rembourse: '100.00' }), // intégralement remboursée
      commandeDuJour(1002, apres, { annuleeLe: apres.toISOString() }), // annulée
      commandeDuJour(1002, avant), // passée avant l'envoi
      commandeDuJour(1003, apres, { total: { montant: '45.00', devise: 'EUR' } }), // cliente de la campagne simulée : ombre
      commandeDuJour(1009, apres), // pas destinataire
      commandeDuJour(null, apres), // sans compte
    ];
    const x = dependances([fiche(3)], { envoyer: async () => { throw new Error('ombre'); }, lireJour: async () => ({ commandes, complet: true }) });
    const r = await executerMarketing(db, x.d);
    assert.deepEqual(r.ventes, { jours: 1, restants: 0, erreur: null });
    assert.deepEqual(x.joursLus.map((d) => jourDeParis(d)), [jourDeParis(new Date())]);
    const v = await ventesParCampagne(db, [reelle, simulee]);
    assert.deepEqual(v.get(reelle), { reel: { commandes: 1, centimes: 10_000, sansMontant: 0, devise: 'EUR' } });
    assert.deepEqual(v.get(simulee), { ombre: { commandes: 1, centimes: 4_500, sansMontant: 0, devise: 'EUR' } });
    // Rejouer le même jour (pas encore figé) : relu et remplacé, les sommes ne doublent pas.
    const y = dependances([], { lireJour: async () => ({ commandes, complet: true }) });
    await executerMarketing(db, y.d);
    assert.equal(y.joursLus.length, 1);
    assert.deepEqual((await ventesParCampagne(db, [reelle])).get(reelle)?.reel?.commandes, 1);
    // Lecture partielle : rien n'est écrit pour ce jour, l'erreur est dite, l'agrégat précédent reste.
    const z = dependances([], { lireJour: async () => ({ commandes: [], complet: false }) });
    assert.deepEqual((await executerMarketing(db, z.d)).ventes, { jours: 0, restants: 1, erreur: 'lecture_partielle' });
    assert.deepEqual((await ventesParCampagne(db, [reelle])).get(reelle)?.reel?.centimes, 10_000);
    // Shopify indisponible : même chose.
    const s = dependances([], { lireJour: async () => { throw new Error('Shopify HTTP 503'); } });
    assert.equal((await executerMarketing(db, s.d)).ventes?.erreur, 'shopify_indisponible');
  });

  it('M3 ventes : jours d\'envoi et fenêtre réglée, chaque jour lu jusqu\'à la fin de sa fenêtre puis figé ; ventes en ombre seulement pour une campagne simulée', async () => {
    await regler({ marketing_actif: 'oui', marketing_attribution_jours: '3' });
    await campagnePlanifiee([fiche(1)]);
    await executerMarketing(db, dependances([fiche(1)], { envoyer: async () => { throw new Error('ombre'); } }).d);
    const aujourdhui = jourDeParis(new Date());
    // Huit jours plus tard : le jour d'envoi et les trois suivants (fenêtre de 3 jours), rien au-delà ; chacun est relu après la fin de sa fenêtre.
    const plusTard = new Date(Date.now() + 8 * 86_400_000);
    assert.equal((await joursAAttribuer(db, plusTard, 3)).jours.length, 4);
    assert.equal((await joursAAttribuer(db, plusTard, 3)).jours[0], aujourdhui);
    const x = dependances([], { maintenant: () => plusTard });
    assert.deepEqual((await executerMarketing(db, x.d)).ventes, { jours: 4, restants: 0, erreur: null });
    assert.equal(x.joursLus.length, 4);
    // Tous relus après la fin de leur fenêtre : figés, plus aucune lecture.
    const y = dependances([], { maintenant: () => plusTard });
    assert.deepEqual((await executerMarketing(db, y.d)).ventes, { jours: 0, restants: 0, erreur: null });
    assert.equal(y.joursLus.length, 0);
    assert.deepEqual((await db.select({ f: marketingAttributionsJours.fenetreJours }).from(marketingAttributionsJours)).map((l) => l.f), [3, 3, 3, 3]);
    assert.deepEqual(await ventesParCampagne(db, [1]), new Map(), 'aucune commande : aucune ligne, jamais un faux zéro écrit');
  });


  it('désinscription : jeton bien signé, opposition écrite une fois (rejouer ne change rien) ; jeton falsifié refusé avant la base', async () => {
    await campagnePlanifiee([fiche(1)]);
    const jeton = jetonDesinscription(1);
    assert.equal(idDuJeton(jeton), 1);
    for (const faux of [`2.${jeton.split('.')[1]}`, `${jeton.slice(0, -1)}0`, '1.abc', '', `${jeton}x`, '1']) assert.equal(idDuJeton(faux), null, faux);
    assert.equal(await desinscrire(db, 1, 'lien'), 'fait');
    assert.equal(await desinscrire(db, 1, 'un_clic'), 'fait');
    const o = await db.select().from(marketingOppositions);
    assert.deepEqual(o.map((l) => [l.empreinte, l.source]), [[hacherDemandeur(adresse(1)), 'lien']]);
    assert.equal(await desinscrire(db, 999, 'lien'), 'fait', 'un destinataire inconnu : même réponse, rien d\'écrit');
    assert.equal((await db.select().from(marketingOppositions)).length, 1);
  });
});

describe('workflow marketing.yml : lancement à la main seulement', () => {
  it('workflow_dispatch, aucun schedule ni push ; lance node jobs/marketing.ts', () => {
    const yml = readFileSync(new URL('../.github/workflows/marketing.yml', import.meta.url), 'utf8').replace(/^\s*#.*$/gm, '');
    assert.match(yml, /^on:\n {2}workflow_dispatch:\n/m);
    assert.doesNotMatch(yml, /schedule|cron|push:|pull_request/);
    assert.match(yml, /run: node jobs\/marketing\.ts/);
  });
});
