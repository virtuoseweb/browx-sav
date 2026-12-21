// Factures envoyées à l'expédition (FACTURE-AUTO-1221, migration 0103) : une ligne par commande, réservée AVANT l'appel Gmail. La clé primaire empêche
// deux factures pour une commande, même si deux lancements se croisent. Une ligne `echec` n'est jamais rejouée seule : son issue peut être inconnue.
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import type { Db } from './db.ts';
import { parametres } from './schema.ts';
import { facturesEnvoyees } from './schema-reunion.ts';
import type { EtatFactureEnvoyee } from './schema-reunion.ts';
import { CLE_FACTURES_ENVOI_AUTO, valeurEffective } from './reglages.ts';

// Instant où le réglage a été ouvert ; null : coupé. Une commande expédiée avant ne reçoit rien (Simple Invoice s'en est chargé).
export async function facturesOuvertesDepuis(db: Pick<Db, 'select'>): Promise<Date | null> {
  const [l] = await db.select({ valeur: parametres.valeur, majLe: parametres.majLe }).from(parametres).where(eq(parametres.cle, CLE_FACTURES_ENVOI_AUTO));
  return l !== undefined && valeurEffective(CLE_FACTURES_ENVOI_AUTO, l.valeur) === 'oui' ? l.majLe : null;
}

export async function facturesDejaTraitees(db: Pick<Db, 'select'>, commandes: readonly string[]): Promise<Set<string>> {
  if (commandes.length === 0) return new Set();
  const l = await db.select({ commande: facturesEnvoyees.commande }).from(facturesEnvoyees).where(inArray(facturesEnvoyees.commande, [...commandes]));
  return new Set(l.map((x) => x.commande));
}

export async function reserverFacture(db: Pick<Db, 'insert'>, commande: string): Promise<boolean> {
  return (await db.insert(facturesEnvoyees).values({ commande, etat: 'en_cours' }).onConflictDoNothing().returning({ commande: facturesEnvoyees.commande })).length > 0;
}

export async function noterFacture(db: Pick<Db, 'update'>, commande: string, i: { etat: Exclude<EtatFactureEnvoyee, 'en_cours'>; detail?: string; gmailId?: string; filId?: string | null }): Promise<void> {
  await db.update(facturesEnvoyees).set({ etat: i.etat, detail: i.detail?.slice(0, 80) ?? null, gmailId: i.gmailId ?? null, filId: i.filId ?? null, majLe: new Date() })
    .where(and(eq(facturesEnvoyees.commande, commande), eq(facturesEnvoyees.etat, 'en_cours')));
}

// Refus certain et passager (rien n'est parti) : la réservation est rendue, la commande sera reprise au lancement suivant.
export async function rendreFacture(db: Pick<Db, 'delete'>, commande: string): Promise<void> {
  await db.delete(facturesEnvoyees).where(and(eq(facturesEnvoyees.commande, commande), eq(facturesEnvoyees.etat, 'en_cours')));
}

// Lignes laissées `en_cours` par un lancement coupé : issue inconnue, jamais rejouées.
export async function perimerFactures(db: Pick<Db, 'update'>, avant: Date): Promise<number> {
  return (await db.update(facturesEnvoyees).set({ etat: 'echec', detail: 'issue_inconnue', majLe: new Date() })
    .where(and(eq(facturesEnvoyees.etat, 'en_cours'), lt(facturesEnvoyees.creeLe, avant))).returning({ commande: facturesEnvoyees.commande })).length;
}

export async function facturesEnEchec(db: Pick<Db, 'select'>, depuis: Date): Promise<string[]> {
  return (await db.select({ commande: facturesEnvoyees.commande }).from(facturesEnvoyees)
    .where(and(eq(facturesEnvoyees.etat, 'echec'), gte(facturesEnvoyees.majLe, depuis))).orderBy(desc(facturesEnvoyees.majLe)).limit(50)).map((x) => x.commande);
}

export async function factureEnvoyeeLe(db: Pick<Db, 'select'>, commande: string): Promise<Date | null> {
  const [l] = await db.select({ le: facturesEnvoyees.majLe }).from(facturesEnvoyees).where(and(eq(facturesEnvoyees.commande, commande), eq(facturesEnvoyees.etat, 'envoyee')));
  return l?.le ?? null;
}
