// Fiches GÉNÉRALES de la base de connaissance (2026-11-24, « il faut assouplir les règles » ; « même si les réponses sont inventées […] on personnalisera
// plus tard ») : sans produit, tirées des pratiques réelles de l'équipe Brow.X (synthèse anonymisée de 89 fils de la boîte SAV, 180 jours, lue le
// 2026-11-23 ; aucune donnée de cliente). Semées « À vérifier » (origine `equipe`, auteur `service`) par store/connaissance.ts semerFichesGenerales,
// modifiables, vérifiables ou écartées par l'équipe dans l'application ; lues en ombre seulement tant qu'elles ne sont pas vérifiées
// (store/connaissance.ts admissibleCandidate, drapeau `ombre`).
// Règles d'écriture : aucune valeur inventée là où l'équipe ne l'a pas donnée (marqueur « [à personnaliser : …] », core/a-personnaliser.ts, non bloquant
// en ombre, bloquant à l'envoi réel) ; aucune date ni délai promis ; aucun montant (la réponse tirée de la base refuse tout montant) ; aucun code promo
// créé ni offert (Simon) ; aucun geste commercial, remboursement, échange ni renvoi promis ; chaque réponse passe telle quelle les gardes de la réponse
// tirée de la base (prouvé par core/connaissance-generales.test.ts). Module pur, sans import.

export interface FicheGenerale {
  sujet: string;
  question: string;
  reponse: string; // 1 à 4 phrases, chacune rendable seule par la base
  sources: { type: 'equipe' | 'web'; url: string | null; titre: string; lu_le: string }[];
}

const PRATIQUES = { type: 'equipe', url: null, titre: 'Pratiques de l’équipe Brow.X (synthèse anonymisée de la boîte SAV)', lu_le: '2026-11-23' } as const;

export const FICHES_GENERALES: readonly FicheGenerale[] = [
  // Facture
  {
    sujet: 'Facture',
    question: 'Où trouver la facture d’une commande ?',
    reponse: 'Toutes les factures sont disponibles dans l’espace client du site Brow.X Professionnel, dans le détail de chaque commande.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Facture',
    question: 'Peut-on obtenir une facture avec un numéro de TVA ou une mention corrigée ?',
    reponse: 'Une facture portant le numéro de TVA de la société, ou une mention corrigée, peut être établie par l’équipe à partir des informations de la société.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Facture, douane',
    question: 'Qui paie les frais de douane et les taxes d’importation hors de l’Union européenne, en Suisse par exemple ?',
    reponse: 'Hors de l’Union européenne, en Suisse par exemple, les frais de douane et les taxes d’importation restent à la charge de l’acheteur, selon les conditions générales de vente.',
    sources: [PRATIQUES],
  },
  // Modification de commande
  {
    sujet: 'Modification de commande',
    question: 'Peut-on modifier l’adresse de livraison d’une commande ?',
    reponse: 'Tant que la commande n’est pas expédiée, l’adresse de livraison peut être modifiée sur demande, avec l’adresse complète. Une fois la commande prise en charge par le transporteur, l’adresse ne peut plus être modifiée par Brow.X.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Modification de commande',
    question: 'Peut-on ajouter un produit à une commande déjà passée ?',
    reponse: 'Un produit ne peut pas être ajouté à une commande déjà passée : il faut passer une nouvelle commande sur le site.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Modification de commande, point relais',
    question: 'Peut-on changer le point relais choisi pour une commande ?',
    reponse: 'Le point relais ne peut être changé que pour une livraison en point relais Mondial Relay, avant l’expédition : il suffit de choisir le nouveau point sur le site de Mondial Relay et d’envoyer une capture d’écran à l’équipe.',
    sources: [PRATIQUES],
  },
  // Colis non retiré, revenu
  {
    sujet: 'Point relais, colis non retiré',
    question: 'Que se passe-t-il si le colis n’est pas retiré au point relais ?',
    reponse: 'Un colis non retiré au point relais repart automatiquement vers l’entrepôt à la fin de sa période de garde ; ce retour ne peut être ni bloqué ni annulé. Le mieux est de retirer le colis dès qu’il est disponible.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Point relais, colis revenu à l’entrepôt',
    question: 'Que faire quand un colis est revenu à l’entrepôt ?',
    reponse: 'Un colis revenu à l’entrepôt peut être réexpédié à la demande de la cliente, avec des frais de réexpédition de [à personnaliser : frais de réexpédition en point relais et à domicile].',
    sources: [PRATIQUES],
  },
  // Livraison avant achat
  {
    sujet: 'Livraison, délai avant achat',
    question: 'Quel est le délai de livraison d’une commande ?',
    reponse: 'La durée de livraison dépend du transporteur choisi et du pays ; elle est indiquée sur le site à l’étape du paiement. La livraison express permet de recevoir la commande plus vite.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Livraison, frais de livraison',
    question: 'Combien coûtent les frais de livraison ?',
    reponse: 'Les frais de livraison dépendent du pays et du mode de livraison ; ils s’affichent sur le site avant le paiement. Grille des frais : [à personnaliser : page des frais de livraison].',
    sources: [PRATIQUES],
  },
  // Usage et conseil produit
  {
    sujet: 'Utilisation des produits, assistance',
    question: 'Pouvez-vous m’expliquer comment utiliser un produit ou me conseiller par téléphone ?',
    reponse: 'Brow.X ne propose pas d’assistance au cas par cas ni de conseil par téléphone : ces produits s’adressent à des professionnelles formées, comme l’indique le site. La rubrique « Utilisation » de chaque fiche produit détaille les étapes du protocole.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Utilisation des produits, vidéo du protocole',
    question: 'Existe-t-il une vidéo qui montre le protocole d’utilisation ?',
    reponse: 'La vidéo du protocole de la gamme Pure K est disponible sur YouTube : https://youtu.be/v2m0xmS-Trg.',
    sources: [PRATIQUES, { type: 'web', url: 'https://youtu.be/v2m0xmS-Trg', titre: 'Vidéo du protocole Pure K', lu_le: '2026-11-23' }],
  },
  {
    sujet: 'Utilisation des produits, résultat décevant',
    question: 'Pourquoi le rehaussement ou la courbure ne tient pas ?',
    reponse: 'Un résultat décevant vient le plus souvent de la préparation des cils, d’un excès de balm ou de colle, ou du protocole suivi. La rubrique « Utilisation » de la fiche produit et le guide de la gamme reprennent chaque étape.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Utilisation des produits, guide Pure K',
    question: 'Le guide Pure K existe-t-il en version papier ?',
    reponse: 'Le guide Pure K est fourni à l’achat en version numérique ; il n’existe pas en version papier.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Utilisation des produits, choix de la gamme',
    question: 'Quelle gamme choisir pour débuter le rehaussement de cils ?',
    reponse: 'Pour débuter, Brow.X recommande le système Pure K, sans poudre et en unidoses, avec son kit découverte. Les pads ne sont pas inclus dans le kit.',
    sources: [PRATIQUES],
  },
  // Formation
  {
    sujet: 'Formation',
    question: 'Proposez-vous des formations au brow lift ou au rehaussement de cils ?',
    reponse: 'La formation au brow lift est proposée par une académie de formation, présentée sur son site : https://browrenaissanceacademy.com/fr. Les produits se commandent sur le site Brow.X Professionnel.',
    sources: [PRATIQUES, { type: 'web', url: 'https://browrenaissanceacademy.com/fr', titre: 'Brow Renaissance Academy', lu_le: '2026-11-23' }],
  },
  {
    sujet: 'Formation en ligne',
    question: 'Comment accéder à une formation en ligne achetée ?',
    reponse: 'Une formation en ligne achetée s’ouvre sur la plateforme de formation, avec le lien de connexion [à personnaliser : lien de connexion à la plateforme de formation]. L’accès dure [à personnaliser : durée d’accès à la formation en ligne].',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Formation, certificat',
    question: 'Comment obtenir le certificat de formation ?',
    reponse: 'Le certificat digital est transmis en pièce jointe après l’achat du kit expert.',
    sources: [PRATIQUES],
  },
  // Professionnel, revendeur, partenariat
  {
    sujet: 'Professionnel, tarifs',
    question: 'Avez-vous des tarifs professionnels pour les esthéticiennes ?',
    reponse: 'Les prix affichés sur le site sont déjà des tarifs professionnels, et la commande se fait directement sur le site.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Professionnel, commande importante',
    question: 'Un tarif préférentiel est-il possible pour une commande importante ?',
    reponse: 'Pour une commande importante, l’équipe étudie un tarif préférentiel à partir des quantités souhaitées par produit.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Professionnel, revente',
    question: 'Peut-on revendre vos produits ou faire du dropshipping ?',
    reponse: 'La revente est possible pour les seules marques Brow.X et Pure K ; Brow.X ne pratique pas le dropshipping.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Partenariat, ambassadrice',
    question: 'Comment devenir ambassadrice ou partenaire de la marque ?',
    reponse: 'Le programme d’ambassadrices et de partenariat de Brow.X est actuellement complet. L’équipe garde le compte Instagram et le site de la candidate pour de futures opportunités.',
    sources: [PRATIQUES],
  },
  // Code de bienvenue (aucun code créé ni offert par le service)
  {
    sujet: 'Code de bienvenue',
    question: 'Le code de bienvenue fonctionne-t-il sur toutes les commandes ?',
    reponse: 'Le code de bienvenue est réservé à la première commande et ne s’applique pas à une commande déjà passée.',
    sources: [PRATIQUES],
  },
  {
    sujet: 'Code de bienvenue, validité',
    question: 'Pourquoi un code n’est-il pas accepté par le site ?',
    reponse: 'Chaque code a sa propre période de validité et ses conditions, indiquées lors de sa diffusion ; un code expiré n’est plus accepté par le site. Le service ne crée pas de code à la demande.',
    sources: [PRATIQUES],
  },
];
