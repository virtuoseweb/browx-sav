// Périmètre de la démonstration client (docs/demo-client.md §3.3) : UNE source pour les étiquettes « Opérationnel · inclus V1 » et « Bêta · proposition ».
// `v1` : les quatre flux du cadrage (flux_1 à flux_4) et les écrans qui les servent ; `beta` : tout le reste. Un flux ou une valeur inconnus sont `beta` :
// jamais « opérationnel » par défaut. L'affichage est commandé par DEMO_PERIMETRE=oui, lu CÔTÉ SERVEUR à chaque rendu (jamais NEXT_PUBLIC_, jamais lu
// dans un module client) ; réglage éteint, aucune étiquette n'est rendue. Module sans dépendance : le menu (client) en importe les types et la table.
export type Perimetre = 'v1' | 'beta';

// Flux d'envoi (store/db.ts FLUX_DU_CODE) : seuls les quatre flux du cadrage sont `v1`.
export const PERIMETRE_FLUX: Readonly<Record<string, Perimetre>> = {
  flux_1: 'v1', flux_2: 'v1', flux_3: 'v1', flux_4: 'v1',
};

export function perimetreFlux(flux: string | null | undefined): Perimetre {
  return flux !== null && flux !== undefined && Object.hasOwn(PERIMETRE_FLUX, flux) ? PERIMETRE_FLUX[flux]! : 'beta';
}

// Sujet d'une demande côté équipe (lib/demandes.ts FLUX_SUJET, concordance testée) : la clé du sujet nomme le flux, sauf hors des quatre flux.
export const FLUX_DU_SUJET: Readonly<Record<string, string>> = {
  suivi_colis: 'flux_1', retractation: 'flux_2', erreur_preparation: 'flux_3', livre_non_recu: 'flux_4',
};

export function perimetreSujet(cle: string | null | undefined): Perimetre {
  return perimetreFlux(cle !== null && cle !== undefined && Object.hasOwn(FLUX_DU_SUJET, cle) ? FLUX_DU_SUJET[cle] : null);
}

// Écrans par chemin de navigation. Un chemin absent n'a pas d'étiquette (Preuves, une commande, une page de connexion).
export const PERIMETRE_ECRANS: Readonly<Record<string, Perimetre>> = {
  '/': 'v1', // Aujourd'hui
  '/dossiers': 'v1', // Demandes
  '/pourquoi': 'v1', // Pourquoi laissées
  '/remboursements': 'v1', // À confirmer
  '/reglages': 'v1',
  '/file': 'v1',
  '/exceptions': 'v1',
  '/alertes': 'v1',
  '/passages': 'v1',
  '/journal': 'v1',
  '/mise-en-service': 'v1',
  '/clients': 'beta', // Clientes
  '/business': 'beta', // Mes chiffres
  '/emails': 'beta', // E-mails clientes
  '/marketing': 'beta',
  '/campagnes': 'beta', // Campagnes SAV
  '/connaissance': 'beta', // Base de connaissance
  '/colis-revenus': 'beta', // Colis revenus (STOCKS-RETOURS-1202)
  '/stocks': 'beta', // Stocks (STOCKS-RETOURS-1202)
  '/commandes-non-expediees': 'beta', // Commandes non expédiées (COMMANDES-NON-EXPEDIEES-1219)
  '/litiges': 'beta', // Litiges Futurlog (LITIGES-FUTURLOG-1222)
  '/canvas': 'beta',
  '/couts-ia': 'beta',
};

// Écran d'un chemin : son début de chemin connu (`/business/sav` suit `/business`, aucun chemin de la table n'en préfixe un autre) ; `/` ne vaut que pour l'accueil.
export function perimetreEcran(chemin: string): Perimetre | null {
  const sans = chemin.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';
  const trouve = Object.keys(PERIMETRE_ECRANS).find((c) => (c === '/' ? sans === '/' : sans === c || sans.startsWith(`${c}/`)));
  return trouve === undefined ? null : PERIMETRE_ECRANS[trouve]!;
}

// Réglage de démonstration : vrai seulement si DEMO_PERIMETRE vaut exactement « oui ». À appeler côté serveur (le navigateur ne voit pas process.env).
export function perimetreActif(env: Record<string, string | undefined> = process.env): boolean {
  return env.DEMO_PERIMETRE === 'oui';
}

// Étiquettes à rendre : null quand le réglage est éteint (les appelants n'ont alors rien à ajouter).
export const etiquetteEcran = (chemin: string, env?: Record<string, string | undefined>): Perimetre | null => (perimetreActif(env) ? perimetreEcran(chemin) : null);
export const etiquetteFlux = (flux: string | null | undefined, env?: Record<string, string | undefined>): Perimetre | null => (perimetreActif(env) ? perimetreFlux(flux) : null);
export const etiquetteSujet = (cle: string | null | undefined, env?: Record<string, string | undefined>): Perimetre | null => (perimetreActif(env) ? perimetreSujet(cle) : null);
