// Mots de l'équipe pour « Base de connaissance » (H12 c et d, lot K5 ; conception connaissance.md §6). Sans « base », « entrée », « IA » ni mot
// technique : la garde des mots (scripts/verifier-mots-equipe.ts) lit les pages rendues. Une information, ses états, ses origines.
import type { EtatInformation, OrigineInformation, EtatQuestion } from '../../core/connaissance-controle.ts';

export const CONNAISSANCE = {
  menu: 'Base de connaissance',
  titre: 'Base de connaissance',
  ongletNavigateur: 'Base de connaissance',
  intro: 'Le service s’en sert pour répondre aux clientes, sauf les informations marquées « Toujours l’équipe ». Ce qu’il trouve seul attend votre vérification.',
  ajouter: 'Ajouter une information',
  chargement: 'Chargement de la base de connaissance',
  chargementFiche: 'Chargement de l’information',
  mesures: { ajoutees: 'Ajoutées cette semaine', aVerifier: 'À vérifier', verifiees: 'Vérifiées', questions: 'Questions sans réponse' },
  semaine: 'Ajouté cette semaine',
  semaineVide: 'Rien de neuf cette semaine.',
  toutes: 'Toutes les informations',
  filtres: { recherche: 'Chercher', rechercheAide: 'Un mot de la question ou de la réponse', produit: 'Produit', etat: 'État', origine: 'Origine', tous: 'Tous', toutes: 'Toutes', appliquer: 'Filtrer', effacer: 'Tout afficher' },
  colonnes: { question: 'Question type', produit: 'Produit', reponse: 'Réponse', etat: 'État', date: 'Ajoutée' },
  sansProduit: 'Tous produits',
  vide: 'Le service ne sait encore rien. Ajoutez une première information, ou attendez la lecture des fiches produits.',
  videFiltre: 'Aucune information ne correspond à ces filtres.',
  // Revue adverse du lot K : le total de la liste, et les questions qui ne tiennent pas dans l'écran.
  pages: {
    nav: 'Pages de la liste', precedente: 'Page précédente', suivante: 'Page suivante', parPage: 'Lignes par page', afficher: 'Afficher',
    position: (page: number, pages: number): string => `page ${page} sur ${pages}`,
  },
  nombre: (n: number): string => (n === 1 ? '1 information' : `${n.toLocaleString('fr-FR')} informations`),
  questionsAffichees: (montrees: number, total: number): string => `Les ${montrees} plus récentes sur ${total.toLocaleString('fr-FR')}.`,
  indisponible: 'La base de connaissance n’a pas pu être lue. Rechargez la page dans un instant.',
  questions: 'Questions sans réponse',
  questionsIntro: 'Des clientes ont posé ces questions et le service ne sait pas encore y répondre.',
  questionsVide: 'Aucune question en attente.',
  demandes: (n: number) => `${n} demande${n > 1 ? 's' : ''}`,
  repondreMoiMeme: 'Répondre moi-même',
  ajouteeLe: (quand: string, qui: string) => `ajoutée ${quand} par ${qui}`,
  par: { service: 'le service', vous: 'vous', equipe: 'l’équipe' },
  nee: 'née d’une question de cliente',
  sensible: 'Santé : l’équipe répond toujours',
  // Étiquette choisie par l'équipe (ETIQ-FICHE-1218) : qui répond avec cette information.
  etiquette: {
    titre: 'Qui répond avec cette information ?',
    service: 'Le service peut s’en servir',
    equipe: 'Toujours l’équipe',
    marqueurService: 'Le service s’en sert',
    marqueurEquipe: 'Toujours l’équipe',
    aideService: 'Le service s’en sert pour répondre, même si elle parle de santé.',
    aideEquipe: 'Le service ne s’en sert jamais : la demande vous revient.',
    aideAuto: 'Elle parle de santé : le service ne s’en sert pas, sauf si vous le décidez.',
    aVerifier: 'Elle doit aussi être vérifiée pour servir.',
  },
  ficheChangee: 'La fiche Shopify a changé depuis votre modification',
  retire: 'Produit retiré de la boutique',
  // Fiche d'une information
  formulaire: {
    titreNouvelle: 'Nouvelle information',
    titreReponse: 'Répondre à une question de cliente',
    sujet: 'Sujet', sujetAide: 'La gamme ou le type de produit, par exemple « Rehaussement de cils ».',
    question: 'Question type', questionAide: 'La question telle qu’une cliente pourrait la poser.',
    reponse: 'Réponse', reponseAide: 'Une réponse valable pour toutes les clientes, sans ce qui est propre à une commande.',
    produit: 'Produit', aucunProduit: 'Aucun produit précis',
    produits: 'Produits', produitsAide: 'Plusieurs produits : la même information est ajoutée pour chacun.',
    sources: 'Sources', sourcesAide: 'Une adresse https par ligne, cinq au plus. Facultatif.',
    enregistrer: 'Enregistrer',
    creer: 'Ajouter cette information',
    annuler: 'Annuler',
  },
  verifier: 'Vérifier',
  // Validation par lots depuis la liste (Simon, 2026-12-15) : seules les informations « À vérifier » ont une case, aucune n'est cochée d'avance.
  verifierSelection: 'Vérifier les informations cochées',
  choisir: (q: string): string => `Choisir : ${q}`,
  verifierAide: 'Le texte est juste : le service pourra s’en servir.',
  ecarter: 'Écarter',
  ecarterConfirme: 'Le service ne s’en servira plus.',
  ecarterCase: 'Je confirme : le service ne s’en servira plus',
  retablir: 'Rétablir',
  retablirAide: 'L’information revient à vérifier.',
  historique: 'Les changements de cette information',
  enVigueur: 'en vigueur',
  revenir: 'Revenir à cette version',
  revenirAide: 'Le texte de cette version revient, à vérifier.',
  ariane: 'Base de connaissance',
  introuvable: 'Cette information n’existe plus.',
  sourcesTitre: 'Sources',
  sansSource: 'Aucune source.',
  detailsTechniques: 'Détails techniques',
} as const;

export const ETAT_INFORMATION: Record<EtatInformation, { libelle: string; famille: 'etat-attention' | 'etat-envoi' | 'etat-clos' }> = {
  proposee: { libelle: 'À vérifier', famille: 'etat-attention' },
  verifiee: { libelle: 'Vérifiée', famille: 'etat-envoi' },
  ecartee: { libelle: 'Écartée', famille: 'etat-clos' },
};

export const ORIGINE_INFORMATION: Record<OrigineInformation, string> = {
  fiche_shopify: 'Fiche produit Shopify',
  recherche_web: 'Recherche sur internet',
  equipe: 'Votre équipe',
};

export const ETAT_QUESTION: Record<EtatQuestion, string> = {
  a_chercher: 'sera cherchée',
  en_cours: 'en cours de recherche',
  sans_resultat: 'cherchée, rien trouvé',
  trouvee: 'trouvée',
  ecartee: 'écartée',
};

export const MOTIF_CHANGEMENT: Record<string, string> = {
  creation: 'Ajoutée',
  modification: 'Texte modifié',
  verification: 'Vérifiée',
  ecart: 'Écartée',
  retablissement: 'Rétablie',
  fiche_relue: 'Fiche Shopify relue',
  retour_version: 'Retour à une version',
  etiquette: 'Qui répond, changé',
};

// Retour d'un geste (`?info=<code>`, liste fermée) : une phrase par issue.
export const RETOUR_CONNAISSANCE: Record<string, { texte: string; erreur: boolean }> = {
  creee: { texte: 'Information ajoutée.', erreur: false },
  modifiee: { texte: 'Information enregistrée.', erreur: false },
  verifiee: { texte: 'Information vérifiée.', erreur: false },
  etiquette_service: { texte: 'Le service pourra s’en servir.', erreur: false },
  etiquette_equipe: { texte: 'Le service ne s’en servira plus : l’équipe répond.', erreur: false },
  ecartee: { texte: 'Information écartée : le service ne s’en servira plus.', erreur: false },
  retablie: { texte: 'Information rétablie, à vérifier.', erreur: false },
  version: { texte: 'Version reprise, à vérifier.', erreur: false },
  version_changee: { texte: 'Quelqu’un vient de modifier cette information. Rechargez la page.', erreur: true },
  controle: { texte: 'Ce texte ne peut pas être gardé : il contient une adresse e-mail, un téléphone, un numéro de commande, un prénom après « Bonjour » ou des accolades. Écrivez une réponse valable pour toutes les clientes.', erreur: true },
  champs: { texte: 'La question type et la réponse sont nécessaires.', erreur: true },
  sources: { texte: 'Une source doit être une adresse https, cinq au plus.', erreur: true },
  confirmation: { texte: 'Cochez la case pour confirmer.', erreur: true },
  etat_invalide: { texte: 'Ce geste ne s’applique plus à cette information. Rechargez la page.', erreur: true },
  introuvable: { texte: 'Cette information n’existe plus.', erreur: true },
  question_introuvable: { texte: 'Cette question a déjà reçu une réponse.', erreur: true },
  echec: { texte: 'L’enregistrement n’a pas abouti. Réessayez dans un instant.', erreur: true },
};
