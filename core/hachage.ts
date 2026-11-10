// Empreintes à clé (HMAC-SHA256) de ce qui ne va jamais en base en clair : adresse du demandeur (store/db.ts, hacherDemandeur),
// corps des brouillons de test (connectors/gmail-brouillons.ts, empreinteTexte). Un sha256 nu se retrouverait par dictionnaire
// (prénoms, adresses) ; sans la clé, non. La clé SAV_CLE_HACHAGE vit dans l'environnement seulement, jamais en base ni dans un
// message : elle est lue à chaque appel, jamais à l'import (un module qui importe celui-ci se charge sans elle).
// Changer la clé change toutes les empreintes : brouillons en cours non supprimables (nettoyer les refuse), demandeurs non rapprochés (R4).
import { createHmac } from 'node:crypto';

const LONGUEUR_MIN = 32;

function cle(): string {
  const c = process.env.SAV_CLE_HACHAGE?.trim() ?? '';
  if (c.length < LONGUEUR_MIN || c.startsWith('REMPLACER_')) {
    throw new Error(`SAV_CLE_HACHAGE absente, trop courte (${LONGUEUR_MIN} caractères au moins) ou encore au modèle`);
  }
  return c;
}

// Arrêt anticipé d'un CLI (jobs/nettoyer.ts) : clé absente ou invalide, avant tout appel externe.
export const exigerCleHachage = (): void => {
  cle();
};

export const hmac = (valeur: string): string => createHmac('sha256', cle()).update(valeur, 'utf8').digest('hex');
