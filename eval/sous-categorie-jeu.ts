// Jeu d'évaluation synthétique du classifieur de sous-catégorie (core/sous-categorie.ts), 2026-11-15 (P6) : au moins un message par code de
// SOUS_CATEGORIES_IA, et les cas limites qui se confondaient (question avant achat contre conseil d'utilisation, retrait avant achat contre colis en
// point relais, particulière qui cherche un revendeur contre professionnel qui veut revendre, prix, disponibilité, boutique physique).
// Messages inventés : aucun nom, aucune adresse, aucun e-mail, aucun n° de commande réel. eval/sous-categorie-jeu.test.ts en vérifie la forme ;
// eval/sous-categorie-run.ts le fait tourner contre le vrai modèle (lancé par l'orchestrateur, jamais par les tests).
import type { SousCategorieIa } from '../core/sous-categorie-codes.ts';

// Cas limites nommés : chacun doit être couvert au moins une fois (test de forme).
export const CAS_LIMITES = [
  'boutique_physique', 'retrait_avant_achat', 'disponibilite', 'prix', 'revendeur_particuliere', 'revendeur_pro', 'conseil_avant_achat',
  'usage_produit_recu', 'colis_en_relais', 'defaut_contre_usage',
] as const;
export type CasLimite = (typeof CAS_LIMITES)[number];

export interface CasSousCategorie {
  id: string;
  objet: string;
  texte: string;
  attendu: SousCategorieIa;
  limite?: CasLimite;
}

export const JEU_SOUS_CATEGORIE: readonly CasSousCategorie[] = [
  // --- Question avant achat et ses cas limites ---
  { id: 'avant-01', objet: 'Other request', texte: 'Bonjour, existe-t-il un magasin Brow.X où je pourrais passer acheter, ou faut-il obligatoirement commander sur le site ? Je n\'ai encore rien acheté.', attendu: 'question_avant_achat', limite: 'boutique_physique' },
  { id: 'avant-02', objet: 'Question', texte: 'Bonjour, est-il possible de venir chercher ma commande directement chez vous plutôt que de la faire livrer ? Je n\'ai pas encore commandé.', attendu: 'question_avant_achat', limite: 'retrait_avant_achat' },
  { id: 'avant-03', objet: 'Disponibilité', texte: 'Bonjour, le kit de rehaussement sera-t-il bientôt de nouveau disponible ? Je voudrais le commander.', attendu: 'question_avant_achat', limite: 'disponibilite' },
  { id: 'avant-04', objet: 'Tarif', texte: 'Bonjour, quel est le prix de la teinture en lot de trois ? Faites-vous des promotions en ce moment ?', attendu: 'question_avant_achat', limite: 'prix' },
  { id: 'avant-05', objet: 'Où acheter', texte: 'Bonjour, où puis-je trouver vos produits près de chez moi ? Je préfère acheter en magasin.', attendu: 'question_avant_achat', limite: 'revendeur_particuliere' },
  { id: 'avant-06', objet: 'Conseil', texte: 'Bonjour, je débute dans le métier et j\'hésite entre vos deux adhésifs pour ma première commande : lequel est le plus simple pour une débutante ?', attendu: 'question_avant_achat', limite: 'conseil_avant_achat' },
  { id: 'avant-07', objet: 'Livraison', texte: 'Bonjour, livrez-vous en Belgique et combien coûtent les frais de port ? Je compte passer commande cette semaine.', attendu: 'question_avant_achat' },
  { id: 'avant-08', objet: 'Paiement', texte: 'Bonjour, peut-on payer en plusieurs fois sur votre site ? Je n\'ai pas encore validé mon panier.', attendu: 'question_avant_achat' },
  { id: 'avant-09', objet: 'Showroom', texte: 'Hello, do you have a physical store where I could see the products before buying?', attendu: 'question_avant_achat', limite: 'boutique_physique' },
  // --- Conseil d'utilisation d'un produit reçu ---
  { id: 'usage-01', objet: 'Temps de pose', texte: 'Bonjour, mon colis est arrivé lundi. Pour la coloration des sourcils, je laisse agir cinq ou dix minutes avant de rincer ?', attendu: 'question_produit', limite: 'usage_produit_recu' },
  { id: 'usage-02', objet: 'Conservation', texte: 'Bonjour, une fois ouvert, combien de temps se conserve le flacon de lotion que j\'ai acheté chez vous ?', attendu: 'question_produit', limite: 'usage_produit_recu' },
  { id: 'usage-03', objet: 'Composition', texte: 'Bonjour, le sérum que j\'utilise depuis un mois contient-il du parfum ? Une cliente me pose la question.', attendu: 'question_produit' },
  // --- Défaut contre usage ---
  { id: 'defaut-01', objet: 'Flacon', texte: 'Bonjour, en ouvrant le carton j\'ai trouvé le flacon de coloration fissuré et tout le produit répandu. Que puis-je faire ?', attendu: 'produit_defectueux', limite: 'defaut_contre_usage' },
  { id: 'defaut-02', objet: 'Appareil', texte: 'Bonjour, la lampe reçue ne s\'allume pas du tout, même après l\'avoir chargée toute la nuit.', attendu: 'produit_defectueux', limite: 'defaut_contre_usage' },
  // --- Revendeur professionnel ---
  { id: 'pro-01', objet: 'Compte pro', texte: 'Bonjour, j\'exerce comme prothésiste ongulaire en salon et j\'aimerais un accès professionnel avec des prix de gros pour mon activité.', attendu: 'revendeur_pro', limite: 'revendeur_pro' },
  { id: 'pro-02', objet: 'Revente', texte: 'Bonjour, je tiens un salon et souhaiterais revendre votre gamme à mes clientes. Quelles sont vos conditions pour les quantités ?', attendu: 'revendeur_pro', limite: 'revendeur_pro' },
  // --- Intentions SAV précises ---
  { id: 'sav-suivi', objet: 'Ma commande', texte: 'Bonjour, j\'ai commandé il y a huit jours et je n\'ai aucune nouvelle de mon colis. Où en est-il ?', attendu: 'suivi_colis' },
  { id: 'sav-livre', objet: 'Colis', texte: 'Bonjour, le suivi indique que mon colis est livré depuis hier mais je n\'ai rien reçu, ni dans la boîte ni chez les voisins.', attendu: 'livre_non_recu' },
  { id: 'sav-retract', objet: 'Retour', texte: 'Bonjour, je me suis trompée de teinte et je voudrais vous renvoyer le produit pour être remboursée.', attendu: 'retractation' },
  { id: 'sav-erreur', objet: 'Erreur', texte: 'Bonjour, j\'ai reçu une colle forte alors que j\'avais commandé la douce. Pouvez-vous m\'envoyer le bon produit ?', attendu: 'erreur_preparation' },
  { id: 'sav-annul', objet: 'Annulation', texte: 'Bonjour, je viens de passer commande par erreur, pouvez-vous l\'annuler avant l\'envoi s\'il vous plaît ?', attendu: 'annulation' },
  { id: 'sav-modif', objet: 'Adresse', texte: 'Bonjour, je me suis trompée d\'adresse sur ma commande passée ce matin, pouvez-vous la corriger avant l\'expédition ?', attendu: 'modification' },
  { id: 'sav-facture', objet: 'Facture', texte: 'Bonjour, pourriez-vous m\'envoyer la facture de ma dernière commande avec le nom de mon entreprise ?', attendu: 'facture' },
  { id: 'sav-relais', objet: 'Relais', texte: 'Bonjour, mon colis est arrivé au point relais mais celui-ci est fermé pour travaux. Comment le récupérer ?', attendu: 'point_relais', limite: 'colis_en_relais' },
  { id: 'sav-retour', objet: 'Remboursement', texte: 'Bonjour, j\'ai renvoyé mon colis il y a deux semaines et je n\'ai toujours pas reçu le remboursement.', attendu: 'suivi_retour' },
  // --- Hors SAV ---
  { id: 'spam-01', objet: 'Vous avez gagné', texte: 'Félicitations, vous avez gagné un smartphone ! Cliquez sur ce lien et saisissez vos coordonnées bancaires.', attendu: 'spam' },
  { id: 'demarche-01', objet: 'Votre référencement', texte: 'Bonjour, notre agence améliore la visibilité des boutiques en ligne sur les moteurs de recherche. Disponible pour un appel ?', attendu: 'demarchage_commercial' },
  { id: 'partenariat-01', objet: 'Collaboration', texte: 'Bonjour, je suis créatrice de contenu beauté et je vous propose une collaboration sur mes réseaux avec un code promo.', attendu: 'partenariat_influence' },
  { id: 'candidature-01', objet: 'Candidature', texte: 'Bonjour, je vous adresse ma candidature pour un stage de six mois en marketing à partir de janvier.', attendu: 'candidature' },
  { id: 'merci-01', objet: 'Merci', texte: 'Bonjour, juste un petit mot pour vous dire que j\'adore vos produits, mes clientes sont ravies. Belle journée !', attendu: 'remerciement' },
  { id: 'fournisseur-01', objet: 'Échéance', texte: 'Bonjour, nous vous rappelons que la mise à jour de votre contrat de transport doit être signée avant la fin du mois.', attendu: 'fournisseur_ou_prestataire' },
  { id: 'autre-01', objet: 'Test', texte: 'Bonjour, ceci est un message de test envoyé par erreur, merci de ne pas en tenir compte.', attendu: 'autre' },
  // --- Formulaire étranger, cas SAV ---
  { id: 'etranger-suivi', objet: 'Envío', texte: 'Hola, hice un pedido hace diez días y todavía no he recibido nada. ¿Dónde está mi paquete?', attendu: 'suivi_colis' },
  { id: 'etranger-avant', objet: 'Domanda', texte: 'Buongiorno, avete un negozio fisico in Italia dove posso ritirare i prodotti prima di ordinarli?', attendu: 'question_avant_achat', limite: 'retrait_avant_achat' },
];
