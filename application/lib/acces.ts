// Qui entre dans l'application (docs/application.md §5 : Simon et l'équipe Brow.X, connexion Google limitée à une liste d'adresses).
// Fonctions pures, sans import de Next ni d'Auth.js : testées par `npm test` dans application/ (lib/acces.spec.ts).

// ADRESSES_AUTORISEES : adresses séparées par des virgules, casse et espaces ignorés. Absente ou vide : personne.
export function adressesAutorisees(valeur: string | undefined): Set<string> {
  return new Set((valeur ?? '').split(',').map((a) => a.trim().toLowerCase()).filter((a) => a !== ''));
}

// Adresse absente ou vide : refusée, même si la liste contenait une entrée vide (elle est retirée à la lecture).
export function estAutorisee(adresse: string | null | undefined, autorisees: Set<string>): boolean {
  const a = (adresse ?? '').trim().toLowerCase();
  return a !== '' && autorisees.has(a);
}

// Accès de développement (connexion sans Google, pour la preuve locale) : seulement si NODE_ENV n'est pas « production » ET si
// ACCES_DEV vaut exactement « oui ». `next start` et Vercel posent NODE_ENV=production : l'accès y est toujours refusé.
export function accesDevActif(env: { NODE_ENV?: string; ACCES_DEV?: string }): boolean {
  return env.NODE_ENV !== 'production' && env.ACCES_DEV === 'oui';
}
