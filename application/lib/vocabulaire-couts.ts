// Vocabulaire de l'écran « Coûts IA » (Espace Simon, administration seulement : le vocabulaire technique du modèle et du jeton y est permis, comme
// dans les autres pages de l'Espace Simon). Montants en dollars, virgule décimale française, espace insécable avant le signe ($) ; jamais de tiret cadratin.
import type { EtatPlafond, Fourchette } from '../../store/appels-ia.ts';

export const COUTS = {
  titre: 'Coûts IA',
  phrase: 'Ce que coûte la clé API Claude du service : tri des e-mails, détail de « Autre », enquêtes, agent, juge. L\'abonnement Claude qui sert à construire l\'application n\'y est pas.',
  creditSource: 'Le crédit restant ne se lit que dans la Console Anthropic (Plans and billing). La page Cost de la Console fait foi : cet écran est une estimation du service.',
  estime: 'estimé',
  vide: 'Aucun coût enregistré sur cette période.',
  jour: 'Aujourd\'hui',
  mois: 'Ce mois-ci',
  trenteJours: '30 derniers jours',
  parUsage: 'Par usage (30 derniers jours)',
  parModele: 'Par modèle (30 derniers jours)',
  parDemande: 'Coût moyen du tri par demande classée (30 derniers jours)',
  parDemandeNote: 'Tri seul (classifieurs A et B), divisé par le nombre de demandes classées sur la période.',
  estimeNote: 'Estimé : ces passages datent d\'avant le détail des jetons par classifieur. Le coût est donné entre un minimum (tout en lecture de cache de Haiku) et un maximum (tout au prix de Sonnet, entrée à 1,25 fois).',
  plafondTitre: 'Plafond mensuel',
  plafondAucun: 'Aucun plafond fixé.',
  plafondChamp: 'Plafond mensuel en dollars (0 pour n\'en avoir aucun)',
  plafondBouton: 'Enregistrer le plafond',
  plafondConfirme: 'Je confirme ce plafond mensuel',
  plafondFait: 'Plafond enregistré.',
  plafondInchange: 'Plafond inchangé.',
  plafondRefus: {
    valeur_invalide: 'Refusé : un montant en dollars, par exemple 50 ou 12,50.',
    reserve_admin: 'Refusé : réservé à l\'administration.',
    confirmation_requise: 'Refusé : la case de confirmation n\'était pas cochée.',
    auteur_invalide: 'Refusé : adresse de session illisible.',
  } as Record<string, string>,
  evolution: 'Le plafond ne bloque rien : il déclenche seulement l\'alerte à 80 % puis à 100 % de la dépense du mois (au plus cher de la fourchette).',
} as const;

export const LIBELLE_USAGE: Record<string, string> = {
  tri_A: 'Tri A (Haiku)',
  tri_B: 'Second tri B (Haiku depuis le 29 novembre 2026, Sonnet avant)',
  tri_estime: 'Tri A et B (estimé)',
  sous_categorie: 'Détail de « Autre »',
  pieces: 'Lecture des pièces jointes',
  moteur: 'Choix d’un modèle par l’IA (mesure)',
  connaissance: 'Recherche sur internet (ce que le service sait)',
  reponse_base: 'Réponse tirée de ce que le service sait',
  redaction: 'Réponse rédigée par le service (essai)',
  juge_redaction: 'Relecture d’une réponse rédigée (essai)',
  suite: 'Lecture d’un message suivant (essai)',
  recours: 'Choix de réponse en dernier recours (essai)',
  marketing_contenu: 'Atelier de contenu (Marketing)',
  traduction: 'Traduction des messages et des réponses',
  enquete: 'Enquête et proposition de réponse',
  agent: 'Agent SAV',
  juge: 'Juge de concordance',
  evaluation: 'Évaluation',
  autre: 'Autre',
};

export const LIBELLE_MODELE: Record<string, string> = {
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-opus-5-5': 'Opus 5.5',
  mixte: 'Haiku et Sonnet (estimé)',
};

export const libelleUsage = (u: string): string => (Object.hasOwn(LIBELLE_USAGE, u) ? LIBELLE_USAGE[u]! : u);
export const libelleModele = (m: string): string => (Object.hasOwn(LIBELLE_MODELE, m) ? LIBELLE_MODELE[m]! : m);

// 12,3456 $ sous un dollar (les coûts d'un tri se comptent en millièmes), 1 234,56 $ au-delà ; espace insécable avant le signe.
export function dollars(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? n : 0;
  const chiffres = v >= 1 || v === 0 ? 2 : 4;
  return `${v.toLocaleString('fr-FR', { minimumFractionDigits: chiffres, maximumFractionDigits: chiffres })} $`;
}

// Exact : un montant. Estimé : « entre x $ et y $ (estimé) », ou un seul montant si les deux bornes arrondissent pareil.
export function montant(f: Fourchette): string {
  if (f.exact || dollars(f.bas) === dollars(f.haut)) return f.exact ? dollars(f.haut) : `${dollars(f.haut)} (${COUTS.estime})`;
  return `entre ${dollars(f.bas)} et ${dollars(f.haut)} (${COUTS.estime})`;
}

export function phrasePlafond(etat: EtatPlafond, depense: number, plafond: number | null): string | null {
  if (etat === 'aucun' || plafond === null) return null;
  if (etat === 'atteint') return `Plafond atteint : ${dollars(depense)} dépensés ce mois-ci sur ${dollars(plafond)}.`;
  if (etat === 'quatre_vingts') return `Attention : 80 % du plafond mensuel est atteint (${dollars(depense)} sur ${dollars(plafond)}).`;
  return null;
}
