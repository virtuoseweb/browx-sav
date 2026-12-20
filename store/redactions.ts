// Voie C (Simon, 2026-11-23, core/redaction.ts, migration 0062) : lectures et écritures des tables `redactions` et `modeles_appris`.
//  - réglages `redaction_*` (core/redaction-reglages.ts) : une valeur illisible lève (l'ombre s'arrête, jamais ne s'ouvre) ;
//  - dépôt de l'ombre (`depotRedaction`) : une ligne par simulation, naissance d'un modèle sous verrou par intention (dédoublonnage, plafond réglable ;
//    au plafond, le gabarit renforce le modèle le plus proche de sa classe : `renforcer_plafond`) ;
//  - modèles appris : lecture des actifs (fiches du moteur, R5), liste de la page Réponses types, Couper et Corriger (mêmes contrôles qu'à la naissance) ;
//  - purge à 90 jours des lignes qui n'ont fait naître aucun modèle (jobs/nettoyer.ts).
// Aucun texte de cliente : la ligne garde des codes ; un gabarit seulement s'il a tout passé, et la base le refuse s'il porte une donnée personnelle.
import { and, asc, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { accuseDePiece, controlerCorrection, deciderNaissance, empreinteGabarit, etatApresCorrection, ficheApprise } from '../core/redaction.ts';
import type { Acte, Apprentissage, DepotFait, DepotRedaction, EtatAppris, LigneRedaction, ModeleAppris, Socle } from '../core/redaction.ts';
import { VERSION_REDACTION } from '../core/redaction.ts';
import {
  CLE_APPRIS_ACTIFS, CLE_APPRIS_MAX, CLE_REDACTION_ENVOI, CLE_REDACTION_ENVOI_MAX_JOUR, CLE_REDACTION_MAX_JOUR, CLE_REDACTION_OMBRE, CLES_REDACTION, apprisActifsDeValeur,
  apprisMaxDeValeur, redactionEnvoiDeValeur, redactionEnvoiMaxJourDeValeur, redactionMaxJourDeValeur, redactionOmbreDeValeur,
} from '../core/redaction-reglages.ts';
import type { PositionRedactionEnvoi } from '../core/redaction-reglages.ts';
import type { FicheModele } from '../core/route/catalogue.ts';
import type { Intention } from '../core/route/types.ts';
import type { UsageClassifieur } from '../core/classifieurs.ts';
import type { Db } from './db.ts';
import { parametres } from './schema.ts';
import { modelesAppris, redactions } from './schema-redaction.ts';

export interface ReglagesRedaction { ombre: boolean; envoi: PositionRedactionEnvoi; maxJour: number; apprisActifs: boolean; apprisMax: number; envoiMaxJour: number }

export async function lireReglagesRedaction(db: Pick<Db, 'select'>): Promise<ReglagesRedaction> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_REDACTION]));
  const v = (c: string): string | null => lignes.find((l) => l.cle === c)?.valeur ?? null;
  return {
    ombre: redactionOmbreDeValeur(v(CLE_REDACTION_OMBRE)), envoi: redactionEnvoiDeValeur(v(CLE_REDACTION_ENVOI)), maxJour: redactionMaxJourDeValeur(v(CLE_REDACTION_MAX_JOUR)),
    apprisActifs: apprisActifsDeValeur(v(CLE_APPRIS_ACTIFS)), apprisMax: apprisMaxDeValeur(v(CLE_APPRIS_MAX)),
    envoiMaxJour: redactionEnvoiMaxJourDeValeur(v(CLE_REDACTION_ENVOI_MAX_JOUR)),
  };
}

// Migration 0062 appliquée ? L'ombre ne migre jamais : sans les tables, la rédaction reste coupée et aucun modèle appris n'est lu.
export async function tablesRedactionPresentes(db: Pick<Db, 'execute'>): Promise<boolean> {
  const [l] = await db.execute(sql`select to_regclass('public.redactions') is not null and to_regclass('public.modeles_appris') is not null as ok`) as unknown as { ok: boolean }[];
  return l?.ok === true;
}

// Rédactions du jour (Paris) : une ligne appels_ia d'usage `redaction` par appel du rédacteur.
export async function appelsRedactionDuJour(db: Pick<Db, 'execute'>, maintenant: Date): Promise<number> {
  const [l] = await db.execute(sql`select count(*)::int as n from appels_ia where usage = 'redaction'
    and le >= date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris'`) as unknown as { n: number }[];
  return l?.n ?? 0;
}

// Ligne de la simulation (rien si elle existe : `deja_simulee`), puis naissance sous verrou de l'intention, dans une seule transaction.
// Rend la naissance et l'id du modèle lié (créé, renforcé, ou déjà lié à la simulation rejouée : `deja_simulee`) ; null sans apprentissage.
export async function deposerRedaction(db: Db, l: LigneRedaction, apprendre: Apprentissage | null): Promise<DepotFait | null> {
  return db.transaction(async (tx) => {
    const [ligne] = await tx.insert(redactions).values({
      filId: l.simulation.filId, rang: l.simulation.rang, versionOmbre: l.simulation.versionOmbre, intention: l.intention, issue: l.issue, regles: l.regles,
      acte: l.acte, faitsCites: l.faitsCites, gabarit: l.issue === 'ok' ? l.gabarit : null, juge: l.juge, jugeCodes: l.jugeCodes, version: VERSION_REDACTION,
    }).onConflictDoNothing().returning({ id: redactions.id });
    if (!ligne) {
      if (apprendre === null) return null;
      const [deja] = await tx.select({ id: redactions.modeleApprisId }).from(redactions)
        .where(and(eq(redactions.filId, l.simulation.filId), eq(redactions.rang, l.simulation.rang), eq(redactions.versionOmbre, l.simulation.versionOmbre)));
      return { naissance: 'deja_simulee', modeleId: deja?.id ?? null };
    }
    if (apprendre === null) return null;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:modele-appris:${apprendre.intention}`}))`);
    const existants = await tx.select({ id: modelesAppris.id, intention: modelesAppris.intention, socle: modelesAppris.socle, gabarit: modelesAppris.gabarit, etat: modelesAppris.etat, occurrences: modelesAppris.occurrences })
      .from(modelesAppris).where(eq(modelesAppris.intention, apprendre.intention));
    // Plafond par sujet relu dans la transaction (`modeles_appris_max`, réglable dans l'application) ; illisible : lève, rien n'est appris.
    const n = deciderNaissance(apprendre, existants, apprendre.horsPlafond === true ? Number.POSITIVE_INFINITY : (await lireReglagesRedaction(tx)).apprisMax);
    let id: number | null = null;
    // Renforcement, aussi au plafond (VOIEC-APPRIS-PLAFOND-1124 : la simulation porte le code du modèle le plus proche, aucun modèle de plus).
    if (n.type === 'renforcer' || n.type === 'renforcer_plafond') {
      await tx.update(modelesAppris).set({ occurrences: sql`${modelesAppris.occurrences} + 1` }).where(eq(modelesAppris.id, n.id));
      id = n.id;
    } else if (n.type === 'creer') {
      // Actif dès la naissance (arbitrage 1 de Simon) : le moteur le choisit en ombre ; rien ne part tant que `redaction_envoi` et `envoi_actif` sont fermés.
      // A4 (VOIEC-ABSTENTION-1124) : gabarit à marqueurs ou accusé de pièce, né `appris` (inactif, jamais lu par fichesApprises : core/redaction.ts naitInactif).
      const [m] = await tx.insert(modelesAppris).values({
        intention: apprendre.intention, acte: apprendre.acte, socle: apprendre.socle, gabarit: apprendre.gabarit, empreinte: empreinteGabarit(apprendre.intention, apprendre.socle, apprendre.gabarit),
        ...(apprendre.etat === undefined ? {} : { etat: apprendre.etat }),
      }).returning({ id: modelesAppris.id });
      id = m!.id;
    }
    await tx.update(redactions).set({ naissance: n.type, ...(id === null ? {} : { modeleApprisId: id }) }).where(eq(redactions.id, ligne.id));
    return { naissance: n.type, modeleId: id };
  });
}

// Le moteur de l'ombre a choisi un modèle appris actif : réemploi compté (mesure, jamais un envoi).
export async function reemploiAppris(db: Pick<Db, 'update'>, id: number): Promise<boolean> {
  const r = await db.update(modelesAppris).set({ reemplois: sql`${modelesAppris.reemplois} + 1` }).where(and(eq(modelesAppris.id, id), eq(modelesAppris.etat, 'actif')))
    .returning({ id: modelesAppris.id });
  return r.length > 0;
}

export function depotRedaction(db: Db, enregistrerAppel: (usage: 'redaction' | 'juge_redaction', modele: string, jetons: UsageClassifieur) => Promise<boolean>): DepotRedaction {
  return { deposer: (l, a) => deposerRedaction(db, l, a), enregistrerAppel, reemploi: (id) => reemploiAppris(db, id) };
}

// Fiches du moteur des modèles appris actifs (R5), lues une fois par exécution d'ombre.
export async function fichesApprises(db: Pick<Db, 'select'>): Promise<FicheModele[]> {
  const l = await db.select({ id: modelesAppris.id, intention: modelesAppris.intention, acte: modelesAppris.acte, socle: modelesAppris.socle, gabarit: modelesAppris.gabarit })
    .from(modelesAppris).where(eq(modelesAppris.etat, 'actif')).orderBy(asc(modelesAppris.id));
  return l.map((m) => ficheApprise(m as ModeleAppris & { intention: Intention }));
}

// Trace d'un accusé de pièce né inactif (VOIEC-APPRIS-ACTIVATION) : une rédaction liée au modèle a cité le fait `piece_recue` (le contrôle n'admet
// l'accusé qu'avec ce fait cité). Une seule définition, lue par la correction et par la liste de l'écran.
// Noms écrits en clair : interpolée, la colonne extérieure sortait non qualifiée (« id ») et se lisait comme l'id de la rédaction.
const tracePiece = sql<boolean>`exists (select 1 from redactions r where r.modele_appris_id = modeles_appris.id and 'piece_recue' = any(r.faits_cites))`;

// `pieceNee` : accusé de pièce né inactif (trace en base, ou accusé lu dans le texte) : il reste à l'écart même corrigé, l'écran le dit.
export interface ModeleApprisLu { id: number; etat: EtatAppris; intention: string; acte: Acte; socle: Socle; gabarit: string; version: number; occurrences: number; reemplois: number; modifieLe: Date; pieceNee: boolean }

export async function listerAppris(db: Pick<Db, 'select'>): Promise<ModeleApprisLu[]> {
  const l = await db.select({
    id: modelesAppris.id, etat: modelesAppris.etat, intention: modelesAppris.intention, acte: modelesAppris.acte, socle: modelesAppris.socle, gabarit: modelesAppris.gabarit,
    version: modelesAppris.version, occurrences: modelesAppris.occurrences, reemplois: modelesAppris.reemplois, modifieLe: modelesAppris.modifieLe, trace: tracePiece,
  }).from(modelesAppris).orderBy(asc(modelesAppris.etat), asc(modelesAppris.intention), asc(modelesAppris.id));
  return l.map(({ trace, ...m }) => ({ ...m, pieceNee: trace === true || accuseDePiece(m.gabarit) }));
}

export class RefusAppris extends Error {}

// Couper : le moteur ne le choisit plus ; un gabarit proche n'est jamais recréé (deciderNaissance).
export async function couperAppris(db: Pick<Db, 'update'>, d: { id: number; auteur: string }): Promise<void> {
  const r = await db.update(modelesAppris).set({ etat: 'coupe', modifieLe: new Date(), modifiePar: d.auteur })
    .where(and(eq(modelesAppris.id, d.id), ne(modelesAppris.etat, 'coupe'))).returning({ id: modelesAppris.id });
  if (r.length === 0) throw new RefusAppris('modele_introuvable');
}

// Corriger : nouvelle version après les contrôles de code (core/redaction.ts controlerCorrection) ; version vue exigée (deux corrections croisées : la seconde refusée).
// VOIEC-APPRIS-ACTIVATION : l'état suit le texte (core/redaction.ts etatApresCorrection) : un modèle né inactif à cause de ses seuls marqueurs et corrigé
// sans marqueur devient `actif` (essayé en observation, rien ne part) ; un marqueur ou un accusé de pièce restant le garde `appris`. Trace d'un accusé
// de pièce né inactif : une rédaction liée au modèle qui a cité le fait `piece_recue` (le contrôle n'admet l'accusé qu'avec ce fait cité). Rend l'état final.
export async function corrigerAppris(db: Db, d: { id: number; gabarit: string; versionVue: number; auteur: string }): Promise<EtatAppris> {
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(modelesAppris).where(eq(modelesAppris.id, d.id)).for('update');
    if (!m || m.etat === 'coupe') throw new RefusAppris('modele_introuvable');
    if (m.version !== d.versionVue) throw new RefusAppris('version_perimee');
    const c = controlerCorrection(m, d.gabarit);
    if (!c.ok) throw new RefusAppris(`texte_refuse:${c.regles.join(',')}`);
    const [p] = await tx.select({ trace: tracePiece }).from(modelesAppris).where(eq(modelesAppris.id, d.id));
    const etat = etatApresCorrection(m, c.gabarit, p?.trace === true);
    await tx.update(modelesAppris).set({
      gabarit: c.gabarit, empreinte: empreinteGabarit(m.intention, m.socle, c.gabarit), version: m.version + 1, etat, modifieLe: new Date(), modifiePar: d.auteur,
    }).where(eq(modelesAppris.id, d.id));
    return etat;
  });
}

// Purge : lignes de plus de 90 jours qui n'ont fait naître ni renforcé aucun modèle.
export async function purgerRedactions(db: Pick<Db, 'delete'>, maintenant: Date, jours = 90): Promise<number> {
  const limite = new Date(maintenant.getTime() - jours * 86_400_000);
  const r = await db.delete(redactions).where(and(lt(redactions.creeLe, limite), isNull(redactions.modeleApprisId))).returning({ id: redactions.id });
  return r.length;
}
