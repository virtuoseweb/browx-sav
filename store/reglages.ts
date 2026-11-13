// Réglages changés depuis l'application (docs/application.md §2, phase 6) : interrupteur, envoi_actif, envoi_manuel_actif (L6), mode et disjoncteur par flux,
// plafond d'envois par passage, alertes_actives, alertes_destinataires et mode_cron (lot L13) ; et journal des passages lancés. Les valeurs sont validées par les fonctions du moteur
// (store/db.ts), jamais par une règle recopiée. Chaque changement écrit le réglage, son alerte (disjoncteur) et sa ligne de journal dans
// une seule transaction. L'application ne fait qu'appeler ces fonctions, après avoir vérifié la session et le rôle.
//
// Sens de sûreté (règle du lot L3, à trancher par Simon) : ce qui arrête (interrupteur actif, envoi_actif ou alertes coupés, mode ombre,
// disjoncteur ouvert, plafond baissé) est permis à toute adresse autorisée ; ce qui peut faire partir des envois (tout le reste) est réservé
// au rôle admin (ADRESSES_ADMIN). Fermer un disjoncteur exige en plus la case « jeu d'or et 20 actions en ombre vérifiés » (docs/routage.md
// §8.4), notée dans le journal comme --accord-simon de jobs/disjoncteur.ts. Toute modification exige une confirmation explicite.
import { createHash } from 'node:crypto';
import { desc, inArray, sql } from 'drizzle-orm';
import {
  CLE_ALERTES_DESTINATAIRES, FLUX, envoiManuelDeValeur, etatsDisjoncteurDeLignes, interrupteurDeValeur, modeDeValeur, plafondDeValeur, reglagesAlertesDeLignes, reglagesDeLignes, requeteEcrireAlerte,
  requeteEcrireParametre, requeteLeverEnvoiAmbigu, requeteParametre,
} from './db.ts';
import type { Db, NouvelleAlerte } from './db.ts';
import { journalReglages, parametres } from './schema.ts';
import { DETAIL_LEVEE, requeteLeverManuelAmbigu } from './envois-manuels.ts';

export type Role = 'equipe' | 'admin';
export type Sens = 'arret' | 'depart';

// Rôle d'une adresse déjà autorisée à se connecter (`autorisee` : liste blanche de l'application, application/auth.ts) : admin si elle est
// aussi dans ADRESSES_ADMIN (même format que ADRESSES_AUTORISEES : virgules, casse et espaces ignorés ; absente ou vide = personne).
export function roleDe(adresse: string | null | undefined, autorisee: boolean, adressesAdmin: string | undefined): Role | null {
  if (!autorisee) return null;
  const a = (adresse ?? '').trim().toLowerCase();
  const admins = new Set((adressesAdmin ?? '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => x !== ''));
  return a !== '' && admins.has(a) ? 'admin' : 'equipe';
}

export const CLES_SIMPLES = [
  'interrupteur_arret', 'envoi_actif', 'envoi_manuel_actif', 'alertes_actives', CLE_ALERTES_DESTINATAIRES, 'plafond_envois_passage', 'mode_cron',
] as const;
// Lot L13 : `alertes_destinataires` = adresses d'ÉQUIPE (jamais une cliente), au plus 10, vider la liste arrête (équipe), toute autre liste ouvre (admin) ;
// `mode_cron` = plafond du passage planifié, réglé comme `mode_<flux>` (ombre : équipe ; brouillon ou envoi : admin).
export const MAX_DESTINATAIRES = 10;

// Texte saisi (une adresse par ligne, ou séparées par virgule, point-virgule, espace) mis sous la forme canonique que lit le moteur
// (reglagesAlertesDeLignes : minuscules, sans doublon) : adresses jointes par une virgule.
export function destinatairesCanoniques(texte: string): string {
  return [...new Set(texte.split(/[,;\s]+/).map((a) => a.trim().toLowerCase()).filter((a) => a !== ''))].join(',');
}
// Adresses d'ÉQUIPE seulement (ADRESSES_AUTORISEES, adressesAutorisees de l'application) : une adresse hors liste, une cliente collée par erreur, est refusée.
// `valeur` est la forme canonique (minuscules) ; vider la liste reste permis.
export function destinatairesDeLEquipe(valeur: string, equipe: ReadonlySet<string>): string {
  if (valeur !== '' && !valeur.split(',').every((a) => equipe.has(a))) throw new RefusReglage('valeur_invalide');
  return valeur;
}
const nbDestinataires = (v: string): number => (v === '' ? 0 : v.split(',').length);
export const CLES_REGLABLES: readonly string[] = [...CLES_SIMPLES, ...FLUX.map((f) => `mode_${f}`), ...FLUX.map((f) => `disjoncteur_${f}`)];
export const CLE_LANCEMENT = 'passage_lance'; // ligne de journal d'un passage lancé (jamais un réglage)
// Lot L7a (Simon, 2026-11-12) : le bouton de l'application ne lance que le passage dans le mode en vigueur (`courant` : mode_cron en base, comme le
// planifié, mais tout de suite et non planifié). Plus de choix ombre, brouillon ou envoi : un passage en ombre décidait les fils nouveaux, qui
// n'auraient plus reçu de réponse automatique une fois l'envoi ouvert. Le lancement à la main depuis GitHub garde ses options.
export const MODES_LANCEMENT = ['courant'] as const;

export type CodeRefus =
  | 'cle_inconnue' | 'valeur_invalide' | 'reserve_admin' | 'confirmation_requise' | 'verification_requise' | 'auteur_invalide';

// Code court seulement : l'application l'affiche tel quel, jamais un message du moteur ni une valeur de la base.
export class RefusReglage extends Error {
  code: CodeRefus;
  constructor(code: CodeRefus) {
    super(`réglage refusé (${code})`);
    this.name = 'RefusReglage';
    this.code = code;
  }
}

const lignes = (cle: string, valeur: string) => [{ cle, valeur }];

// Valeur effective par la fonction du moteur qui lit cette clé (absent = position sûre) ; lève sur une valeur inconnue.
export function valeurEffective(cle: string, brute: string | null): string {
  if (cle === 'interrupteur_arret') return interrupteurDeValeur(brute) ? 'oui' : 'non';
  if (cle === 'envoi_actif') return reglagesDeLignes(FLUX[0]!, brute === null ? [] : lignes(cle, brute)).envoiActif ? 'oui' : 'non';
  if (cle === 'envoi_manuel_actif') return envoiManuelDeValeur(brute) ? 'oui' : 'non';
  if (cle === 'alertes_actives') return reglagesAlertesDeLignes(brute === null ? [] : lignes(cle, brute)).actives ? 'oui' : 'non';
  if (cle === 'plafond_envois_passage') return String(plafondDeValeur(brute));
  if (cle === 'mode_cron') return modeDeValeur(cle, brute);
  if (cle === CLE_ALERTES_DESTINATAIRES) return reglagesAlertesDeLignes(brute === null ? [] : lignes(cle, brute)).destinataires.join(',');
  const flux = cle.replace(/^(mode|disjoncteur)_/, '');
  if (cle.startsWith('mode_') && FLUX.includes(flux)) return modeDeValeur(cle, brute);
  if (cle.startsWith('disjoncteur_') && FLUX.includes(flux)) return etatsDisjoncteurDeLignes(brute === null ? [] : lignes(cle, brute))[flux]!;
  throw new RefusReglage('cle_inconnue');
}

// Valeur demandée : la valeur effective qu'elle donne doit être elle-même (« Oui », « 060 » ou « » sont refusés).
export function validerReglage(cle: string, valeur: string): string {
  if (!CLES_REGLABLES.includes(cle)) throw new RefusReglage('cle_inconnue');
  let effective: string;
  try {
    effective = valeurEffective(cle, valeur);
  } catch {
    throw new RefusReglage('valeur_invalide');
  }
  if (effective !== valeur) throw new RefusReglage('valeur_invalide');
  if (cle === CLE_ALERTES_DESTINATAIRES && nbDestinataires(valeur) > MAX_DESTINATAIRES) throw new RefusReglage('valeur_invalide');
  return valeur;
}

// Jugé sur la valeur cible ; le plafond se compare à l'avant (absent : 60 ; illisible : départ, réservé).
export function sensDuChangement(cle: string, avant: string | null, apres: string): Sens {
  if (cle === 'interrupteur_arret') return apres === 'oui' ? 'arret' : 'depart';
  if (cle === 'envoi_actif' || cle === 'envoi_manuel_actif' || cle === 'alertes_actives') return apres === 'non' ? 'arret' : 'depart';
  if (cle.startsWith('mode_')) return apres === 'ombre' ? 'arret' : 'depart'; // mode_cron compris : le plafond du planifié se baisse à ombre seulement
  if (cle === CLE_ALERTES_DESTINATAIRES) return apres === '' ? 'arret' : 'depart'; // vider la liste : plus aucune alerte ; toute adresse ajoutée ou changée : admin
  if (cle.startsWith('disjoncteur_')) return apres === 'ouvert' ? 'arret' : 'depart';
  if (cle === 'plafond_envois_passage') {
    try {
      return Number(apres) < plafondDeValeur(avant) ? 'arret' : 'depart';
    } catch {
      return 'depart';
    }
  }
  throw new RefusReglage('cle_inconnue');
}

export interface DemandeReglage {
  auteur: string; // adresse de l'équipe connectée
  role: Role;
  cle: string;
  valeur: string;
  confirme: boolean; // case de confirmation qui nomme l'effet
  verifie: boolean; // fermeture d'un disjoncteur : jeu d'or et 20 actions en ombre vérifiés (§8.4)
  equipe?: ReadonlySet<string>; // adresses autorisées (minuscules) : exigée pour alertes_destinataires (absente : toute adresse refusée), ignorée ailleurs
}

export type IssueReglage = { issue: 'change'; avant: string | null; apres: string } | { issue: 'inchange' };

const AUTEUR = /^[^\s@<>",;]+@[^\s@<>",;]+$/;
export const MOTIF_VERIFICATIONS = 'verifications_8_4_declarees'; // jeu d'or à 0 erreur et 20 actions en ombre (docs/routage.md §8.4)

export function exigerAuteur(auteur: string): string {
  const a = auteur.trim().toLowerCase();
  if (!AUTEUR.test(a) || a.length > 200) throw new RefusReglage('auteur_invalide');
  return a;
}

// Alerte d'un disjoncteur changé : la fenêtre du disjoncteur automatique repart de la dernière fermeture journalisée
// (requeteDerniereFermeture) ; sans elle, le contrôle suivant rouvrirait le flux sur les mêmes 3 jours. Aucune adresse (l'alerte part
// par e-mail) : l'auteur est dans le journal.
function alerteDisjoncteur(flux: string, etat: string): NouvelleAlerte {
  return etat === 'ouvert'
    ? { type: 'disjoncteur_ouvert_manuel', flux, detail: 'ouverture manuelle depuis l\'application (1 flux)' }
    : { type: 'disjoncteur_ferme', flux, detail: 'reouverture depuis l\'application, jeu d\'or et 20 actions en ombre declares verifies (1 flux)' };
}

// Nombre d'adresses au journal ; « illisible » quand la valeur en base ne se lit pas (jamais « 0 », qui dirait « aucun destinataire », ni la valeur brute).
export const JOURNAL_ILLISIBLE = 'illisible';
function destinatairesEnJournal(v: string): string {
  try {
    return String(nbDestinataires(valeurEffective(CLE_ALERTES_DESTINATAIRES, v)));
  } catch {
    return JOURNAL_ILLISIBLE;
  }
}

export async function changerReglage(db: Db, d: DemandeReglage): Promise<IssueReglage> {
  const auteur = exigerAuteur(d.auteur);
  const apres = validerReglage(d.cle, d.valeur);
  if (d.cle === CLE_ALERTES_DESTINATAIRES) destinatairesDeLEquipe(apres, d.equipe ?? new Set());
  if (!d.confirme) throw new RefusReglage('confirmation_requise');
  return db.transaction(async (tx) => {
    // Un changement à la fois par clé, ligne absente comprise : l'avant journalisé est bien celui que le changement remplace.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:reglage:${d.cle}`}))`);
    const [ligne] = await requeteParametre(tx, d.cle);
    const avant = ligne?.valeur ?? null;
    let avantEffectif: string | null;
    try {
      avantEffectif = valeurEffective(d.cle, avant);
    } catch {
      avantEffectif = null; // valeur illisible en base : tout changement la remplace
    }
    if (avantEffectif === apres) return { issue: 'inchange' } as const;
    // Une valeur illisible arrête déjà le moteur (lecture qui lève) : la remplacer, même par une position d'arrêt, peut lever cet arrêt
    // global (mode_flux_2=« Envoi » corrigé en ombre rend les autres flux en envoi à nouveau actifs). Réservé, sauf l'interrupteur à oui.
    const illisible = avantEffectif === null && !(d.cle === 'interrupteur_arret' && apres === 'oui');
    if ((illisible || sensDuChangement(d.cle, avant, apres) === 'depart') && d.role !== 'admin') throw new RefusReglage('reserve_admin');
    const fermeture = d.cle.startsWith('disjoncteur_') && apres === 'ferme';
    if (fermeture && !d.verifie) throw new RefusReglage('verification_requise');
    await requeteEcrireParametre(tx, d.cle, apres);
    if (d.cle.startsWith('disjoncteur_')) await requeteEcrireAlerte(tx, alerteDisjoncteur(d.cle.slice('disjoncteur_'.length), apres));
    // Les adresses de l'équipe ne vont pas au journal : le nombre seulement (la valeur vit dans `parametres`, lue sur la page Réglages).
    const enJournal = (v: string | null): string | null => (d.cle === CLE_ALERTES_DESTINATAIRES && v !== null ? destinatairesEnJournal(v) : v);
    await tx.insert(journalReglages).values({ auteur, cle: d.cle, avant: enJournal(avant), apres: enJournal(apres)!, motif: fermeture ? MOTIF_VERIFICATIONS : null });
    return { issue: 'change', avant, apres } as const;
  });
}

// --- Passage lancé depuis l'application (docs/application.md §6) : intention journalisée avant l'appel, issue après ---

export type IssueLancement = 'accepte' | 'ambigu' | `refus_${string}`;
const ISSUE_LANCEMENT = /^(?:accepte|ambigu|refus_[A-Za-z0-9_]{1,40})$/;

export async function journaliserLancement(db: Db, d: { auteur: string; role: Role; mode: string }): Promise<number> {
  const auteur = exigerAuteur(d.auteur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!(MODES_LANCEMENT as readonly string[]).includes(d.mode)) throw new RefusReglage('valeur_invalide');
  const [l] = await db.insert(journalReglages).values({ auteur, cle: CLE_LANCEMENT, avant: null, apres: d.mode, motif: 'demande' })
    .returning({ id: journalReglages.id });
  return l!.id;
}

// Passage lancé par l'envoi manuel d'un membre de l'équipe (lot L6) : toujours le passage `manuels` (réconciliation et envois manuels seulement : il ne
// décide aucun fil et n'avance aucun curseur, jobs/passage.ts), donc permis à toute adresse autorisée ; `avant` = « envoi_manuel » le distingue d'un
// lancement de l'administration, `apres` = « manuels ».
// À trancher par Simon : le lancement par un non-admin, limité à ce mode et à ce motif.
export async function journaliserLancementManuel(db: Db, d: { auteur: string }): Promise<number> {
  const auteur = exigerAuteur(d.auteur);
  const [l] = await db.insert(journalReglages).values({ auteur, cle: CLE_LANCEMENT, avant: 'envoi_manuel', apres: 'manuels', motif: 'demande' })
    .returning({ id: journalReglages.id });
  return l!.id;
}

// --- Relance du flux pour un fil et levée d'un envoi manuel incertain (lot L7a, docs/application.md §3) : admin seulement ---

// Clés de journal (jamais des réglages). `relance_fil` : avant = empreinte du fil (sha256 tronqué à 16, la même que les journaux du passage,
// eval/extract.ts hacherId : jamais une adresse), après = `fil`, motif = issue de l'appel GitHub. `envoi_manuel_leve` : avant = `ambigu`,
// après = `annule`, motif = n° de la ligne.
export const CLE_RELANCE_FIL = 'relance_fil';
export const CLE_LEVEE_MANUEL = 'envoi_manuel_leve';
export const CLE_LEVEE_ENVOI = 'envoi_automatique_leve'; // lot L14 : levée d'un envoi automatique `ambigu`
// Lot L9 : création d'une campagne SAV (store/campagnes.ts, CLE_CAMPAGNE) ; l'issue du lancement du passage `campagne` se pose sur cette ligne.
export const CLE_CAMPAGNE_JOURNAL = 'campagne';
export const empreinteFil = (filId: string): string => createHash('sha256').update(filId).digest('hex').slice(0, 16);
const FIL_GMAIL = /^[0-9a-f]{16}$/; // même règle que jobs/relance-fil.ts (FIL_GMAIL) ; ce magasin n'importe aucun job

// Intention journalisée avant l'appel (comme journaliserLancement) ; l'issue est posée par noterIssueLancement sur la même ligne.
export async function journaliserRelanceFil(db: Db, d: { auteur: string; role: Role; filId: string }): Promise<number> {
  const auteur = exigerAuteur(d.auteur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!FIL_GMAIL.test(d.filId)) throw new RefusReglage('valeur_invalide');
  const [l] = await db.insert(journalReglages).values({ auteur, cle: CLE_RELANCE_FIL, avant: empreinteFil(d.filId), apres: 'fil', motif: 'demande' })
    .returning({ id: journalReglages.id });
  return l!.id;
}

// Levée d'un envoi manuel `ambigu` : l'admin déclare avoir vérifié dans Gmail que le message n'est pas parti. La ligne passe `annule` (annule_par,
// détail nommé, store/envois-manuels.ts) et le journal s'écrit dans la même transaction ; rien si la ligne n'est plus `ambigu` ou n'est pas du dossier.
export async function leverBlocageManuel(db: Db, d: { auteur: string; role: Role; id: number; dossierId: number; verifie: boolean }): Promise<'leve' | 'plus_ambigu'> {
  const auteur = exigerAuteur(d.auteur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!d.verifie) throw new RefusReglage('verification_requise');
  return db.transaction(async (tx) => {
    const [l] = await requeteLeverManuelAmbigu(tx, d.id, d.dossierId, auteur);
    if (l === undefined) return 'plus_ambigu';
    await tx.insert(journalReglages).values({ auteur, cle: CLE_LEVEE_MANUEL, avant: 'ambigu', apres: 'annule', motif: `ligne ${l.id}` });
    return 'leve';
  });
}

// Levée d'un envoi AUTOMATIQUE `ambigu` (lot L14), sur le modèle exact de leverBlocageManuel : admin, case de vérification dans Gmail (messages
// envoyés), ligne `annule` (store/db.ts, requeteLeverEnvoiAmbigu) et journal (`envoi_automatique_leve`) dans la même transaction.
export async function leverBlocageEnvoi(db: Db, d: { auteur: string; role: Role; id: number; dossierId: number; verifie: boolean }): Promise<'leve' | 'plus_ambigu'> {
  const auteur = exigerAuteur(d.auteur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!d.verifie) throw new RefusReglage('verification_requise');
  return db.transaction(async (tx) => {
    const [l] = await requeteLeverEnvoiAmbigu(tx, d.id, d.dossierId, DETAIL_LEVEE);
    if (l === undefined) return 'plus_ambigu';
    await tx.insert(journalReglages).values({ auteur, cle: CLE_LEVEE_ENVOI, avant: 'ambigu', apres: 'annule', motif: `envoi ${l.id}` });
    return 'leve';
  });
}

// Issue de l'appel : posée une seule fois, sur la ligne encore à « demande ».
export async function noterIssueLancement(db: Db, id: number, issue: IssueLancement): Promise<void> {
  if (!ISSUE_LANCEMENT.test(issue)) throw new RefusReglage('valeur_invalide');
  await db.update(journalReglages).set({ motif: issue })
    .where(sql`${journalReglages.id} = ${id} and ${journalReglages.cle} in (${CLE_LANCEMENT}, ${CLE_RELANCE_FIL}, ${CLE_CAMPAGNE_JOURNAL}) and ${journalReglages.motif} = 'demande'`);
}

// --- Lectures de la page ---

export interface ReglageAffiche {
  cle: string;
  brute: string | null; // telle qu'en base, null = absente
  effective: string | null; // null : valeur illisible (le moteur lève : écritures arrêtées)
}

export function requeteReglagesReglables(db: Pick<Db, 'select'>) {
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_REGLABLES]));
}

export async function reglagesAffiches(db: Pick<Db, 'select'>): Promise<Record<string, ReglageAffiche>> {
  const par = new Map((await requeteReglagesReglables(db)).map((l) => [l.cle, l.valeur]));
  return Object.fromEntries(CLES_REGLABLES.map((cle) => {
    const brute = par.get(cle) ?? null;
    let effective: string | null;
    try {
      effective = valeurEffective(cle, brute);
    } catch {
      effective = null;
    }
    return [cle, { cle, brute, effective }];
  }));
}

export function requeteJournal(db: Pick<Db, 'select'>, limite: number) {
  return db.select().from(journalReglages).orderBy(desc(journalReglages.id)).limit(limite);
}
