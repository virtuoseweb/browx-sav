// Réglage « minutes par demande » de la section SAV de « Mes chiffres » (lot S, spec §H.6) : le temps que l'équipe met à traiter une demande, base de
// la conversion « demandes traitées seules » en heures économisées. Entier de 1 à 60, défaut 4. Ce n'est pas un interrupteur du service (il ne fait
// partir ni arrêter rien) : la clé est absente de CLES_REGLABLES (store/reglages.ts, qui fait partie de l'empreinte de version du routeur) et
// n'exige aucun rôle au-delà d'être connectée. Écrit `parametres` et `journal_reglages` dans une transaction, sous le verrou de la clé.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { requeteEcrireParametre, requeteParametre } from './db.ts';
import { exigerAuteur } from './reglages.ts';
import { journalReglages } from './schema.ts';

export const CLE_MINUTES_SAV = 'chiffres_minutes_par_demande';
export const MINUTES_PAR_DEFAUT = 4;
export const MINUTES_MIN = 1;
export const MINUTES_MAX = 60;

const FORME = /^[1-9][0-9]?$/;
const valide = (brute: string): boolean => FORME.test(brute) && Number(brute) >= MINUTES_MIN && Number(brute) <= MINUTES_MAX;

// Valeur lue en base : l'entier si elle est exactement une chaîne d'entier de 1 à 60, sinon le défaut (jamais une erreur : une valeur abîmée ne casse pas l'écran).
export function minutesDeValeur(brute: string | null): number {
  return brute !== null && valide(brute) ? Number(brute) : MINUTES_PAR_DEFAUT;
}

export async function lireMinutesParDemande(db: Pick<Db, 'select'>): Promise<number> {
  const [l] = await requeteParametre(db, CLE_MINUTES_SAV);
  return minutesDeValeur(l?.valeur ?? null);
}

// Lève `minutes_invalides` pour toute valeur qui n'est pas une chaîne d'entier de 1 à 60 (007, 4.5, vide, 0 et 61 refusés). Même valeur que l'actuelle : rien
// n'est écrit ni journalisé. `avant` et `apres` sont les valeurs effectives (le défaut quand le réglage est absent ou illisible).
export async function ecrireMinutesParDemande(db: Db, d: { auteur: string; valeur: string }): Promise<{ avant: number; apres: number }> {
  const auteur = exigerAuteur(d.auteur);
  if (!valide(d.valeur)) throw new Error('minutes_invalides');
  const apres = Number(d.valeur);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:reglage:${CLE_MINUTES_SAV}`}))`);
    const [l] = await requeteParametre(tx, CLE_MINUTES_SAV);
    const brute = l?.valeur ?? null;
    const avant = minutesDeValeur(brute);
    // Déjà posée : la même valeur canonique, ou réglage absent et valeur par défaut demandée. Une valeur abîmée en base est remplacée.
    if (avant === apres && (brute === d.valeur || brute === null)) return { avant, apres };
    await requeteEcrireParametre(tx, CLE_MINUTES_SAV, d.valeur);
    await tx.insert(journalReglages).values({ auteur, cle: CLE_MINUTES_SAV, avant: brute, apres: d.valeur, motif: null });
    return { avant, apres };
  });
}
