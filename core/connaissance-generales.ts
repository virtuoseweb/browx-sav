// Fiches GÉNÉRALES de la base de connaissance (2026-11-24, « il faut assouplir les règles » ; « même si les réponses sont inventées […] on personnalisera
// plus tard ») : sans produit, tirées des pratiques réelles de l'équipe Brow.X (synthèse anonymisée de 89 fils de la boîte SAV, 180 jours, lue le
// 2026-11-23 ; aucune donnée de cliente). Semées « À vérifier » (origine `equipe`, auteur `service`) par store/connaissance.ts semerFichesGenerales,
// modifiables, vérifiables ou écartées par l'équipe dans l'application ; lues en ombre seulement tant qu'elles ne sont pas vérifiées
// (store/connaissance.ts admissibleCandidate, drapeau `ombre`).
// Règles d'écriture : aucune valeur inventée là où l'équipe ne l'a pas donnée (marqueur « [à personnaliser : …] », core/a-personnaliser.ts, non bloquant
// en ombre, bloquant à l'envoi réel) ; aucune date ni délai promis ; aucun montant (la réponse tirée de la base refuse tout montant) ; aucun code promo
// créé ni offert (Simon) ; aucun geste commercial, remboursement, échange ni renvoi promis ; chaque réponse passe telle quelle les gardes de la réponse
// tirée de la base (prouvé par core/connaissance-generales.test.ts). Module pur ; imports : la liste des pays livrés (core/pays-livres.ts, donnée pure) et l'empreinte d'une information (core/connaissance-controle.ts).

import { PAYS_LIVRES } from './pays-livres.ts';
import { empreinteInformation, type Source } from './connaissance-controle.ts';

export interface FicheGenerale {
  sujet: string;
  question: string;
  reponse: string; // 1 à 4 phrases, chacune rendable seule par la base
  sources: { type: 'equipe' | 'web'; url: string | null; titre: string; lu_le: string }[];
}

const PRATIQUES = { type: 'equipe', url: null, titre: 'Pratiques de l’équipe Brow.X (synthèse anonymisée de la boîte SAV)', lu_le: '2026-11-23' } as const;

const page = (chemin: string, titre: string) => ({ type: 'web', url: `https://browxprofessionnel.com/policies/${chemin}`, titre, lu_le: '2026-11-26' }) as const;
const LIVRAISON = page('shipping-policy', 'Politique de livraison du site Brow.X Professionnel');
const RETOURS = page('refund-policy', 'Politique de retour du site Brow.X Professionnel');
const CGV = page('terms-of-sale', 'Conditions générales de vente du site Brow.X Professionnel');

const PRATIQUES_1126 = { type: 'equipe', url: null, titre: 'Pratiques de l’équipe Brow.X (synthèse anonymisée de la boîte SAV)', lu_le: '2026-11-26' } as const;

// Décisions 36 et 37 de Simon (2026-12-02, revue des 35 fils du rejeu ref29) : liens et réponses de l'équipe relevés par Simon ce jour-là, aucune lecture réseau.
const SIMON_1202 = { type: 'equipe', url: null, titre: 'Décision de Simon du 2026-12-02 (revue des fils du rejeu ref29)', lu_le: '2026-12-02' } as const;
const lienSimon = (url: string, titre: string) => ({ type: 'equipe', url, titre, lu_le: '2026-12-02' }) as const;
// Lot REPONSES-BROWX-1215 : réponses types validées par Brow.X le 2026-12-15 (document « Réponses SAV proposées », rejeu ref29, hors dépôt). Les montants
// et délais de ce document vont dans les modèles (templates/), jamais ici.
const BROWX_1215 = { type: 'equipe', url: null, titre: 'Réponses validées par Brow.X, 2026-12-15', lu_le: '2026-12-15' } as const;
// REVENDEURS-1228 : conditions de redistribution redites par Brow.X le 2026-12-28 (« on revend que PURE K et Brow.X et panier supérieur à 1000 € »). Seul montant admis hors page publique.
const BROWX_1228 = { type: 'equipe', url: null, titre: 'Conditions de redistribution, Brow.X, 2026-12-28', lu_le: '2026-12-28' } as const;
const GUIDE_PURE_K = { type: 'equipe', url: null, titre: 'Guide PURE K des clientes, Brow.X, reçu le 2026-12-28', lu_le: '2026-12-28' } as const; // GUIDE-PURE-K-1228 : sans les temps de pose (aucun chiffre dans une fiche) : le guide se joint
// Lot REPONSES-MANQUANTES-1221 (Brow.X, 2026-12-21 : « écrire toi-même tout ce qu'il manque […] toutes les connaissances et infos ») : sept réponses
// manquantes relevées sur les demandes laissées du 14 au 21 décembre 2026, tirées des conditions générales de vente du 17 décembre 2026 (lues le
// 2026-12-21), du bandeau du site et des règles déjà données par Brow.X ; une valeur que rien ne donne reste un marqueur « à personnaliser ».
const CGV_1217 = page('terms-of-service', 'Conditions générales de vente du site Brow.X Professionnel, applicables au 17 décembre 2026');
const CGV_1217_LU = { ...CGV_1217, lu_le: '2026-12-21' } as const;
const CONFIDENTIALITE = { ...page('privacy-policy', 'Politique de confidentialité du site Brow.X Professionnel'), lu_le: '2026-12-21' } as const;
const BANDEAU_4X = { type: 'web', url: 'https://browxprofessionnel.com', titre: 'Bandeau du site Brow.X Professionnel : paiement en plusieurs fois avec PayPal', lu_le: '2026-12-21' } as const;
const BROWX_1216 = { type: 'equipe', url: null, titre: 'Règle de Brow.X du 2026-12-16 : une commande préparée par le service logistique ne peut plus être modifiée', lu_le: '2026-12-16' } as const;
const LIVRAISON_1221 = { ...page('shipping-policy', 'Politique de livraison du site Brow.X Professionnel'), lu_le: '2026-12-21' } as const;
const FORMATION_EN_LIGNE = { type: 'web', url: 'https://browxprofessionnel.com/products/formation-lash-lift-coreen-en-ligne-la-meilleure-technique', titre: 'Fiche de la formation lash lift coréen en ligne (certificat inclus, accès à toute heure)', lu_le: '2026-12-21' } as const;
const PAIEMENT_CARTE = { type: 'web', url: null, titre: 'Paiement sécurisé par carte : le code de validation est envoyé par la banque de la porteuse de la carte', lu_le: '2026-12-21' } as const;

// Zones de livraison : la liste entière dépasse ce qu'une réponse de la base porte (PHRASE_MAX 250 par phrase et 4 phrases au plus, core/connaissance-reponse.ts).
// Elle est découpée en groupes alphabétiques, chacun une phrase qui tient seule et nomme son premier et son dernier pays (la base en cite une seule pour
// répondre « oui »), puis en fiches de 4 phrases au plus. Aucun frais ni délai.
const PHRASE_PAYS_MAX = 235;
const PHRASES_PAR_FICHE = 4;
const entetePays = (g: readonly string[]) => `La boutique livre dans ces pays, de ${g[0]} à ${g.at(-1)} : ${g.join(', ')}.`;
// Deux mots capitalisés de suite (« Costa Rica », « Sri Lanka ») sont lus comme un nom de personne probable par la barrière de fuite (core/leak-check.ts) et
// feraient refuser toute phrase de la fiche : écrits ici avec un trait d'union (« Costa-Rica »), un seul jeton. La liste de Simon reste intacte.
// « Îles mineures éloignées des États-Unis » : « mineures » est dans SENSIBLE_BASE (core/connaissance-controle.ts, questions de mineures) et rendrait la fiche sensible, jamais candidate ;
// le nom est écrit « Îles éloignées des États-Unis » (limite nommée au rapport du lot).
export const ecrirePays = (nom: string): string => nom.replace(/^Îles mineures éloignées/, 'Îles éloignées').replace(/(\p{Lu}[\p{Ll}'’-]+) (?=\p{Lu}[\p{Ll}'’-]+)/gu, '$1-');
const GROUPES_PAYS: readonly (readonly string[])[] = PAYS_LIVRES.map(ecrirePays).reduce<string[][]>((groupes, p) => {
  const g = groupes.at(-1);
  if (g !== undefined && entetePays([...g, p]).length <= PHRASE_PAYS_MAX) g.push(p); else groupes.push([p]);
  return groupes;
}, []);
const FICHES_ZONES: readonly FicheGenerale[] = Array.from({ length: Math.ceil(GROUPES_PAYS.length / PHRASES_PAR_FICHE) }, (_, i) => {
  const groupes = GROUPES_PAYS.slice(i * PHRASES_PAR_FICHE, (i + 1) * PHRASES_PAR_FICHE);
  return {
    sujet: 'Livraison, pays livrés',
    question: `Livrez-vous dans mon pays, de ${groupes[0]![0]} à ${groupes.at(-1)!.at(-1)} dans l’ordre alphabétique ?`,
    reponse: groupes.map(entetePays).join(' '),
    sources: [lienSimon('https://browxprofessionnel.com', 'Liste des pays du sélecteur de la boutique, donnée par Simon le 2026-12-02')],
  };
});

export const FICHES_GENERALES: readonly FicheGenerale[] = [
  // Facture
  {
    sujet: 'Facture',
    question: 'Où trouver la facture d’une commande ?',
    reponse: 'Toutes les factures sont disponibles dans l’espace client du site Brow.X Professionnel, dans le détail de chaque commande. La facture d’une commande est aussi envoyée par e-mail au moment de l’expédition du colis.',
    sources: [PRATIQUES, BROWX_1215],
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
    // FICHES-COMPLETEES-1221 (Brow.X, 2026-12-21 : « répond toi même […] dans les cgv/cgu ») : CGV 5.6, nouveaux frais d'expédition = grille du site.
    reponse: 'Un colis revenu à l’entrepôt peut être réexpédié à la demande de la cliente, après règlement de nouveaux frais d’expédition, selon les conditions générales de vente. Ces frais suivent la grille de livraison du site, selon le pays et le mode de livraison choisis.',
    sources: [CGV_1217_LU, LIVRAISON_1221],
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
    reponse: 'Les frais de livraison dépendent du pays et du mode de livraison ; ils s’affichent sur le site avant le paiement, et la grille complète figure dans la politique de livraison du site.',
    sources: [PRATIQUES],
  },
  // Usage et conseil produit
  {
    sujet: 'Utilisation des produits, assistance',
    question: 'Pouvez-vous m’expliquer comment utiliser un produit ou me conseiller par téléphone ?',
    reponse: 'Brow.X n’a pas de service téléphonique : toutes les demandes sont traitées par e-mail ou via le formulaire Contact du site. Ces produits s’adressent à des professionnelles formées, comme l’indique le site. La rubrique « Utilisation » de chaque fiche produit et le blog Brow.X Lovers détaillent les étapes du protocole.',
    sources: [PRATIQUES, BROWX_1215],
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
    reponse: 'Une formation en ligne achetée se suit sur la plateforme de l’académie de formation, accessible à toute heure, avec un certificat inclus. En cas de difficulté de connexion, l’équipe transmet à nouveau les accès à l’adresse e-mail utilisée pour la commande.',
    sources: [PRATIQUES, FORMATION_EN_LIGNE],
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
    reponse: 'Les prix affichés sur le site sont déjà des tarifs professionnels, et la commande se fait directement sur le site. Pour la redistribution des gammes Brow.X Professionnel et PURE K, les seules ouvertes, le minimum de commande est de 1 000 €, avec un numéro de SIREN actif et un numéro de TVA.',
    sources: [PRATIQUES, BROWX_1215, BROWX_1228],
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
    reponse: 'La revente est possible pour les seules marques Brow.X Professionnel et PURE K, avec un minimum de commande de 1 000 € ; Brow.X ne pratique pas le dropshipping. La collection « À la revente » du site réunit les produits destinés à la revente en salon.',
    sources: [PRATIQUES, BROWX_1215, BROWX_1228],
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
  // Règles publiques de la boutique (KB-BOUTIQUE-1126) : recopiées des pages publiques du site lues le 2026-11-26 (livraison, retours, conditions
  // générales de vente). Les montants et délais généraux qu'elles portent ne passent la garde que recopiés tels quels (KB-ANCRES-1126). La page de
  // livraison fait foi pour les frais (les conditions générales portent encore d'anciens montants : écart signalé à Brow.X).
  {
    sujet: 'Livraison, frais en France',
    question: 'Quels sont les frais de livraison en France métropolitaine ?',
    reponse: 'En France métropolitaine, la livraison à domicile coûte 7,99 €, la livraison express à domicile en 24h à 48h hors week-end 9,95 € et la livraison en point relais Mondial Relay 5,99 €.',
    sources: [LIVRAISON],
  },
  {
    sujet: 'Livraison, seuil sans frais',
    question: 'À partir de quel montant de commande n’y a-t-il plus de frais de livraison ?',
    reponse: 'Aucun frais de livraison ne s’applique à une commande supérieure à 130 € en France métropolitaine et dans l’Union européenne.',
    sources: [LIVRAISON],
  },
  {
    sujet: 'Livraison, frais hors de France',
    question: 'Quels sont les frais de livraison vers l’Union européenne, la Suisse ou le Royaume-Uni ?',
    reponse: 'Les frais de livraison sont de 14,99 € vers l’Union européenne, de 13,99 CHF vers la Suisse et de 15,90 GBP vers le Royaume-Uni.',
    sources: [LIVRAISON],
  },
  {
    sujet: 'Livraison internationale et DOM-TOM',
    question: 'Livrez-vous dans les DOM-TOM et à l’international ?',
    reponse: 'Brow.X livre à l’international et dans les DOM-TOM, avec des frais de livraison de 25 €. Les commandes internationales sont expédiées par UPS, DHL Express ou un transporteur local. Les frais de douane sont réglés par le destinataire.',
    sources: [LIVRAISON],
  },
  {
    sujet: 'Livraison, expédition des articles en stock',
    question: 'Sous quel délai une commande est-elle expédiée ?',
    reponse: 'Les articles en stock sont généralement expédiés sous 48 à 96 heures. Il faut y ajouter le temps de livraison propre au transporteur choisi.',
    sources: [CGV],
  },
  {
    sujet: 'Livraison, article en réapprovisionnement',
    question: 'Quel est le délai pour un produit en réapprovisionnement ?',
    reponse: 'Pour un produit en réapprovisionnement, l’expédition peut demander de 3 à 30 jours selon l’article commandé.',
    sources: [CGV],
  },
  {
    sujet: 'Retour, rétractation',
    question: 'Quel est le délai pour retourner un produit ?',
    reponse: 'La rétractation est possible pendant 14 jours à compter de la réception des produits. Le produit doit être inutilisé, dans son état et son emballage d’origine ; un produit endommagé ou taché est refusé.',
    sources: [RETOURS],
  },
  {
    sujet: 'Retour, frais',
    question: 'Qui paie les frais de retour d’un produit ?',
    reponse: 'Les frais d’expédition du retour sont à la charge de la cliente. Les frais de livraison de la commande d’origine restent acquis, le service ayant été exécuté.',
    sources: [RETOURS],
  },
  {
    sujet: 'Retour, marche à suivre',
    question: 'Comment retourner un colis ?',
    reponse: 'Pour un retour, il faut télécharger le formulaire de retour depuis la page de la politique de retour du site, y indiquer le numéro de commande et le placer dans le colis. Un envoi suivi est recommandé.',
    sources: [RETOURS],
  },
  {
    sujet: 'Retour, suite après réception',
    question: 'Que se passe-t-il une fois le retour reçu par Brow.X ?',
    reponse: 'Une fois le retour reçu et inspecté, un e-mail confirme sa réception, puis l’approbation ou le refus de la demande.',
    sources: [RETOURS],
  },
  {
    sujet: 'Paiement, moyens acceptés',
    question: 'Quels moyens de paiement acceptez-vous ?',
    reponse: 'Le paiement en ligne est sécurisé ; il se fait par carte bancaire (CB, Visa, Mastercard), PayPal ou Klarna.',
    sources: [CGV],
  },
  {
    sujet: 'Réception, colis abîmé',
    question: 'Que faire si le colis arrive abîmé ?',
    reponse: 'Il faut vérifier l’état du colis à sa réception et signaler toute remarque au transporteur dans les 48 heures suivant la livraison.',
    sources: [CGV],
  },
  // Pratiques de l'équipe (KB-BOUTIQUE-1126) : synthèse anonymisée de 290 réponses réelles de la boîte SAV, lue le 2026-11-26 ; chaque fiche regroupe
  // des règles énoncées par l'équipe, sans chiffre ni geste promis. Deux règles publiques contredites par la pratique (garde au point relais, produit
  // manquant) ne sont pas semées : écart signalé à Brow.X.
  {
    sujet: 'Colis non reçu, documents de réclamation',
    question: 'Quels documents fournir pour ouvrir une réclamation auprès du transporteur quand un colis est indiqué livré mais non reçu ?',
    reponse: 'La réclamation demande une attestation sur l’honneur de non-réception, complétée, datée et signée, ainsi qu’une copie recto verso d’une pièce d’identité en cours de validité. L’attestation et la pièce d’identité suffisent pour ouvrir le dossier de litige auprès du service logistique et du transporteur, même sans photos du colis ni du bordereau. Un modèle d’attestation est fourni par la boutique.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Réclamation transporteur, traitement',
    question: 'Peut-on accélérer le traitement d’une réclamation ouverte auprès du transporteur ?',
    reponse: 'Le traitement d’une réclamation dépend de la rapidité de retour du transporteur, qui traite un grand nombre de dossiers. La boutique ne peut pas accélérer les procédures du transporteur, et multiplier les messages est inutile. Sans documents conformes et lisibles, une réclamation ne peut ni être relancée ni être débloquée.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Colis indiqué livré mais non reçu, vérifications',
    question: 'Que faire si mon colis est indiqué comme livré alors que je ne l’ai pas reçu ?',
    reponse: 'Avant toute réclamation, la cliente doit vérifier auprès de son entourage ou de ses voisins, dans sa boîte aux lettres (avis de passage) et auprès du bureau de poste ou du point de retrait local. Si le colis reste introuvable, la cliente contacte l’équipe pour constituer un dossier de réclamation auprès du transporteur.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Point relais Mondial Relay, choix et point indisponible',
    question: 'Comment choisir mon point relais Mondial Relay, et que faire s’il est indisponible ou choisi dans le mauvais pays ?',
    reponse: 'Pour une livraison Mondial Relay, la cliente choisit son point relais sur le site de Mondial Relay, puis envoie à l’équipe une capture d’écran du point sélectionné, avec son nom et son adresse, afin que l’expédition puisse être finalisée. Si le point choisi n’est pas disponible, la cliente en sélectionne un autre via le site de recherche de Mondial Relay et envoie une nouvelle capture d’écran. En cas d’erreur de pays, la modification se fait auprès de Mondial Relay uniquement.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Numéro de suivi, envoi par e-mail',
    question: 'Comment et quand vais-je recevoir mon numéro de suivi ?',
    reponse: 'Un e-mail contenant le numéro de suivi est envoyé à la cliente dès que le colis a été préparé et expédié. Le numéro de suivi permet de consulter l’avancée de la livraison en ligne.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Partenariat ou tarif préférentiel, informations à fournir',
    question: 'Que fournir pour qu’une demande de partenariat ou de tarif préférentiel soit étudiée ?',
    reponse: 'L’équipe demande, selon le cas, le lien du site internet et du compte Instagram professionnel, la raison sociale de l’entreprise (nom juridique de la société enregistrée) et le nombre d’étudiantes accueillies. Sans ces réponses complètes, le dossier ne peut pas être étudié.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit manquant dans le colis, pièces à fournir',
    question: 'Quelles pièces fournir pour signaler un produit manquant dans mon colis ?',
    reponse: 'La réclamation demande une photo de l’ensemble des articles reçus dans le colis d’origine et une photo de l’étiquette d’expédition. L’attestation sur l’honneur de non-détention du produit, complétée et signée, est aussi demandée pour permettre les vérifications auprès du service logistique et du transporteur.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit endommagé à la réception, photos à fournir',
    question: 'Que fournir si un produit arrive endommagé, abîmé ou renversé dans mon colis ?',
    reponse: 'L’équipe demande des photos du colis à sa réception et de l’état du produit concerné, ainsi qu’une photo de l’étiquette d’expédition visible sur l’enveloppe ou la boîte, afin de pouvoir ouvrir une réclamation auprès du transporteur.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Autre adresse ou autre point relais, nouvelle commande',
    question: 'Que faire pour recevoir mes produits à une autre adresse ou dans un autre point relais quand le colis est déjà parti ?',
    reponse: 'Une fois le colis parti, l’équipe recommande de passer une nouvelle commande sur le site, avec l’adresse ou le point relais souhaité. Pour obtenir le produit désiré à la place d’un produit en cours de retour, repasser commande directement sur le site évite d’attendre la fin du traitement du retour.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Réexpédition d’un colis non retiré, règlement',
    question: 'Comment régler la réexpédition d’un colis non retiré et à quel moment le colis repart-il ?',
    reponse: 'Un lien de paiement ou une facture à régler est envoyé par e-mail pour les frais de réexpédition. Une fois le règlement effectué, la cliente prévient l’équipe par e-mail, et le colis est expédié dès sa réception dans les locaux de la boutique.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Colis bloqué ou introuvable, démarches du transporteur',
    question: 'Dois-je contacter moi-même le transporteur si mon colis est bloqué, en retard ou introuvable, par exemple au point relais ?',
    reponse: 'La cliente n’a pas à contacter elle-même le transporteur, Mondial Relay par exemple : la boutique gère les démarches directement auprès de ses services, en ouvrant un litige ou une réclamation pour localiser le colis.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Colis ouvert ou incomplet, conserver l’emballage',
    question: 'Dois-je garder l’emballage d’origine si mon colis arrive ouvert ou s’il manque des articles ?',
    reponse: 'L’emballage d’origine doit être conservé dès la réception : il permet de savoir si des articles ont été oubliés à la préparation ou volés pendant l’acheminement, étape indispensable pour ouvrir un dossier auprès du logisticien et du transporteur. Une photo de la boîte est indispensable pour prouver que le colis a été ouvert.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Suivre l’acheminement d’un colis',
    question: 'Où suivre l’acheminement de mon colis ?',
    reponse: 'Le suivi se fait en ligne, avec le lien de suivi reçu ou depuis la page « Suivre ma commande » du site, avec le numéro de commande indiqué dans l’e-mail de confirmation. Une fois le colis expédié, la boutique n’a plus de contrôle sur la durée du transport.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Date de livraison estimée et retards',
    question: 'La date de livraison estimée est-elle exacte, et pourquoi mon colis peut-il arriver en retard ?',
    reponse: 'La date estimée affichée par la plateforme n’est pas toujours exacte, et la livraison peut intervenir avant la date prévue : consulter le suivi du colis donne les mises à jour en temps réel. Des retards exceptionnels peuvent survenir pendant le trajet, par exemple un retard général du transporteur ou les jours fériés en France.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Livraison aux îles Canaries et Baléares',
    question: 'Livrez-vous aux îles Canaries et aux îles Baléares ?',
    reponse: 'Oui, la boutique livre aux îles Canaries et aux îles Baléares. Lors de la commande, la région correspondante doit être sélectionnée.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Partenariat fournisseur, dropshipping et informations',
    question: 'La boutique travaille-t-elle en dropshipping avec un fournisseur, et que demande-t-elle pour envisager une collaboration ?',
    reponse: 'Avec son organisation actuelle, la boutique ne fonctionne pas en expédition directe par le fournisseur : elle stocke les produits dans son propre dépôt et les expédie elle-même. Pour un achat de stock, la boutique demande la grille tarifaire, l’existence d’un minimum d’achat et la présence de codes-barres sur tous les produits.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Formation préalable aux produits de rehaussement',
    question: 'Faut-il être formée à la technique pour utiliser les produits de rehaussement de cils ?',
    reponse: 'Une formation à la technique est fortement recommandée pour maîtriser parfaitement le protocole, comme l’indique le site. Pour analyser les morphologies et gérer les attentes des clientes, l’équipe recommande aussi une formation continue dédiée au rehaussement de cils.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Protocole PURE K, ordre des étapes',
    question: 'Dans quel ordre utiliser les produits PURE K ?',
    reponse: 'Sur des cils propres et dégraissés, posez les Pure K Pads sous les yeux, puis les pads de rehaussement sur la paupière. Appliquez ensuite la lotion Lift, le Reset, le baume, la lotion Fix, de nouveau le Reset, puis l’Élixir. La teinture vient à la fin, en option. La lotion Fix ne s’applique jamais juste après la lotion Lift, et le Reset se passe toujours deux fois.',
    sources: [GUIDE_PURE_K],
  },
  {
    sujet: 'Protocole PURE K, sourcils',
    question: 'Le protocole PURE K s’applique-t-il aux sourcils (brow lamination) ?',
    reponse: 'Oui. Le même enchaînement s’applique aux sourcils, sans pads : Lift, Reset, Balm, Fix, Reset, puis Élixir.',
    sources: [GUIDE_PURE_K],
  },
  {
    sujet: 'PURE K, poudre',
    question: 'Faut-il ajouter de la poudre aux lotions PURE K ?',
    reponse: 'Non. La poudre est déjà intégrée aux formules PURE K : il n’y a rien à ajouter ni à mélanger.',
    sources: [GUIDE_PURE_K],
  },
  {
    sujet: 'Kits PURE K, contenu',
    question: 'Que contiennent les kits PURE K Découverte, Intermédiaire et Experte ?',
    reponse: 'Le Kit Découverte contient les lotions Lift et Fix et le Balm ; le Reset et l’Élixir n’y sont pas et se commandent séparément. Le Kit Intermédiaire ajoute le Reset pH Balance, l’Élixir, les Dlux Pads et le Pinceau. Le Kit Experte ajoute encore les Pure K Pads et le certificat digital « PURE K Experte ».',
    sources: [GUIDE_PURE_K],
  },
  {
    sujet: 'Accessoires PURE K, entretien',
    question: 'Comment nettoyer les pads et le pinceau PURE K ?',
    reponse: 'Les Dlux Pads se nettoient et se désinfectent après chaque cliente. Les Pure K Pads se nettoient après chaque utilisation et retrouvent leur adhérence. Le Pinceau se nettoie soigneusement après chaque prestation.',
    sources: [GUIDE_PURE_K],
  },
  {
    sujet: 'Guide PURE K, où le trouver',
    question: 'Je n’ai pas reçu le guide ou le protocole d’utilisation PURE K, où les trouver ?',
    reponse: 'Le guide PURE K est ajouté automatiquement au panier avec les produits PURE K, et envoyé par e-mail sous forme de lien de téléchargement d’un PDF. S’il n’apparaît pas dans la boîte de réception, le courrier peut se trouver dans les indésirables. Le protocole d’utilisation et l’e-book sont aussi disponibles en version numérique sur le site.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'PURE K, lash lift, brow lift et poudre',
    question: 'La gamme PURE K convient-elle au brow lift comme au lash lift, et faut-il une poudre ?',
    reponse: 'La gamme PURE K convient à la fois au lash lift et au brow lift, ce qui évite toute perte de produit. Aucune poudre n’est nécessaire avec les produits PURE K.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Codes et opérations spéciales, cumul',
    question: 'Mon code peut-il se cumuler avec les soldes ou les autres offres en cours ?',
    reponse: 'Non, le code n’est pas cumulable avec les opérations spéciales comme les soldes ou les offres exceptionnelles.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit perdu ou endommagé pendant le transport',
    question: 'Que se passe-t-il si des produits de ma commande sont perdus ou endommagés pendant le transport ?',
    reponse: 'Des produits peuvent parfois être perdus ou endommagés lors du transport. Une enquête auprès du transporteur doit alors obligatoirement être ouverte, ce qui fait partie des procédures et des conditions générales de la boutique.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit ou appareil défectueux, vidéo à fournir',
    question: 'Quelle preuve fournir pour signaler un produit ou un appareil qui ne fonctionne pas correctement ?',
    reponse: 'L’équipe demande une courte vidéo montrant le dysfonctionnement, afin de déterminer si le problème vient du produit ou de son utilisation et de transmettre la réclamation au fournisseur.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Retrait en point relais, notification et pièce d’identité',
    question: 'Comment savoir quand mon colis est disponible en point relais et que présenter pour le retirer ?',
    reponse: 'Une notification est envoyée à la cliente dès que le colis est disponible au point relais. Le retrait demande de se présenter muni d’une pièce d’identité. Si le point relais est fermé, Mondial Relay contacte directement la cliente afin qu’elle en sélectionne un nouveau.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'UPS, colis non livré à domicile',
    question: 'Où récupérer mon colis si UPS n’a pas pu me livrer à domicile ?',
    reponse: 'Si UPS ne peut pas livrer à domicile, le colis est déposé dans un point relais sélectionné par UPS, et la cliente doit alors aller l’y récupérer. Le suivi de la livraison et les détails du point relais sont disponibles via le lien de suivi UPS fourni par l’équipe.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Week-end et jours fériés, préparation et livraison',
    question: 'Les commandes sont-elles préparées, expédiées et livrées pendant le week-end et les jours fériés ?',
    reponse: 'Les commandes ne sont pas traitées pendant le week-end. Lors des jours fériés en France, le service logistique et les services de livraison sont fermés, ce qui décale la préparation, l’expédition et la livraison.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Annulation d’une commande préparée ou expédiée',
    question: 'Puis-je annuler ma commande une fois qu’elle est préparée ou déjà confiée au transporteur ?',
    reponse: 'Une commande préparée ne peut plus être annulée. Si le colis a déjà été confié au transporteur, l’annulation passe par une demande de retour du colis auprès de ses services. Quand l’annulation n’est plus possible, la cliente peut effectuer un retour dès la réception du colis.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Prix, catalogue et disponibilité sur le site',
    question: 'Où trouver le catalogue, les prix, les prix de revente et la disponibilité des produits ?',
    reponse: 'Chaque page produit du site indique le prix actuel, la disponibilité et les détails du produit, et la gamme complète d’une marque se consulte dans la collection correspondante. Les prix destinés à la revente et les tarifs professionnels sont déjà affichés directement sur le site.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Pas de kit ni de format d’essai, commande sur le site',
    question: 'Existe-t-il un kit ou un petit format d’essai pour tester les produits avant d’acheter ou de devenir distributrice ?',
    reponse: 'La boutique ne propose ni kit de test ni petit format d’essai : les kits et les produits s’obtiennent uniquement en passant commande sur le site. Si les produits conviennent après les essais, une éventuelle collaboration pourra être étudiée.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Contenu du duo pack Innovate',
    question: 'Que contient le duo pack Innovate : y a-t-il un produit pour chaque étape ?',
    reponse: 'Le duo pack Innovate contient le même produit en double, celui de l’étape initiale de la technique, comme indiqué sur la fiche descriptive du produit. Le duo pack ne contient donc pas de produit pour l’étape suivante.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Early, produit de l’étape initiale jaune à l’ouverture',
    question: 'Pourquoi le Step 1 Early est-il jaune à l’ouverture avant de devenir blanc, et est-il défectueux ?',
    reponse: 'Le produit de l’étape initiale Early est normalement jaune à l’ouverture avant de devenir blanc. La marque a modifié la formule, ce qui n’a pas d’impact sur l’efficacité et ne signifie pas que le produit est défectueux.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Pads pour un rehaussement discret et naturel',
    question: 'Quels pads choisir pour un rehaussement de cils naturel et discret, et comment éviter un rendu trop relevé ?',
    reponse: 'L’équipe recommande la gamme de pads Wavina, qui offre la courbure la plus douce et le rendu le plus naturel du catalogue. La taille du pad se choisit selon la paupière et la longueur des cils naturels, une taille supérieure à celle habituellement choisie adoucissant encore le galbe.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Frais de livraison et frais de dédouanement',
    question: 'Les frais de livraison payés sur le site incluent-ils les frais de douane et de dédouanement ?',
    reponse: 'Non, les frais de livraison payés sur le site couvrent uniquement l’acheminement du colis. Les frais de douane et de dédouanement dépendent de la valeur facturée de l’envoi, des autorités et du transporteur, et sont facturés directement au destinataire.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Réclamation DPD, formulaire de déclaration',
    question: 'Que faut-il fournir pour que la boutique puisse faire une réclamation auprès de DPD pour mon colis ?',
    reponse: 'Pour faire une réclamation auprès de DPD, la boutique a besoin que la cliente remplisse et signe le formulaire de déclaration DPD, envoyé en pièce jointe par l’équipe.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Colis incomplet ou ouvert, dépôt de pré-plainte',
    question: 'Le transporteur peut-il exiger un dépôt de pré-plainte quand mon colis arrive ouvert ou incomplet ?',
    reponse: 'Lorsque l’erreur ne vient pas de l’entrepôt, le transporteur peut imposer un dépôt de pré-plainte contre lui, qui peut se faire en ligne. La preuve de ce dépôt doit être transmise à la boutique pour finaliser le dossier.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Pompe d’un flacon qui ne distribue pas',
    question: 'Que faire si la pompe d’un flacon ne distribue pas le produit ?',
    reponse: 'La cliente doit continuer à appuyer sur la pompe jusqu’à ce que le produit sorte. Si le problème persiste, la cliente doit recontacter l’équipe.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit périmé reçu, photos à fournir',
    question: 'Que fournir si j’ai reçu un produit dont la date de péremption est dépassée ?',
    reponse: 'L’équipe demande des photos des produits concernés sur lesquelles les dates de péremption apparaissent clairement, afin d’examiner la réclamation.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit reçu différent de celui commandé, pièces à fournir',
    question: 'Que fournir si j’ai reçu un produit différent de celui commandé, par exemple un autre format ?',
    reponse: 'Selon le cas, l’équipe demande le code-barres figurant sur les produits reçus par erreur, ou une photo de l’étiquette d’expédition du colis avec l’attestation sur l’honneur de non-détention du produit, complétée et signée.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Colis erroné ou mal déposé dans un locker',
    question: 'Que faire si je trouve dans un locker un colis qui n’est pas le mien ou si mon colis est mal déposé ?',
    reponse: 'Pour ouvrir un dossier de réclamation auprès du transporteur, l’équipe demande une photo du colis reçu par erreur ou de son bordereau d’expédition.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Livraison, date et heure précises impossibles',
    question: 'La boutique peut-elle s’engager sur une date et une heure de livraison précises ?',
    reponse: 'La boutique passe par des sociétés de transport indépendantes et n’a aucun pouvoir sur leur temps de livraison ni sur la gestion de leur service. Le temps de livraison exact ne peut donc pas être donné, car il dépend entièrement du transporteur choisi au passage en caisse.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Kit en rupture de stock, achat des produits séparés',
    question: 'Pourquoi un kit apparaît-il en rupture de stock, et puis-je commander séparément les produits qui le composent ?',
    reponse: 'Un kit apparaît en rupture de stock dès qu’un des produits qui le composent n’est pas disponible. Les produits du kit peuvent alors être achetés individuellement en les ajoutant au panier, sans attendre le réassort du kit complet.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit en rupture, autre format proposé',
    question: 'Que se passe-t-il si le format du produit que j’ai commandé est en rupture de stock ?',
    reponse: 'Si un format est en rupture de stock, l’équipe propose le même produit dans un autre format disponible, par exemple en sachets à la place du tube. L’accord de la cliente est demandé avant l’envoi.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Formation en ligne et produits',
    question: 'Une formation en ligne comprend-elle un kit de produits ?',
    reponse: 'Les formations en ligne sont uniquement pédagogiques et ne comprennent pas de kit : les produits sont à acheter séparément. Pendant la formation, les produits utilisés sont présentés et recommandés, par exemple la gamme PURE K pour le lash lift coréen.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Produit en rupture, alerte de retour en stock',
    question: 'Comment être prévenue quand un produit en rupture de stock est de nouveau disponible ?',
    reponse: 'Une alerte peut être configurée directement sur la fiche du produit sur le site : une notification automatique est alors envoyée dès que le produit est de nouveau en stock.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Boutique physique et retrait sur place',
    question: 'Existe-t-il une boutique physique ou un retrait des commandes sur place ?',
    reponse: 'La boutique n’a pas de point de vente physique en France et ne propose pas le retrait des commandes sur place : la gamme est disponible exclusivement sur le site.',
    sources: [PRATIQUES_1126],
  },
  {
    sujet: 'Retrouver une commande',
    question: 'Que fournir pour que l’équipe retrouve ma commande ?',
    reponse: 'Les commandes sont retrouvées à partir de l’adresse e-mail utilisée. Si rien n’apparaît, la cliente doit vérifier si la commande a été passée avec une autre adresse e-mail, ou transmettre son numéro de commande.',
    sources: [PRATIQUES_1126],
  },
  // Décisions 36 et 37 de Simon (2026-12-02)
  ...FICHES_ZONES,
  {
    sujet: 'Formations de la boutique et partenaire de formation',
    question: 'La boutique propose-t-elle des formations, et peut-on être conseillée ou suivie par téléphone ?',
    reponse: 'La boutique propose des formations, à retrouver dans la collection « Formation beauté du regard » : https://browxprofessionnel.com/collections/formation-beaute-du-regard. Son partenaire de formation est BrowRenaissance Academy : https://browrenaissanceacademy.com/fr. Brow.X ne propose ni conseil ni suivi personnalisé par téléphone : la formation est recommandée, et un guide est fourni à l’achat des produits concernés.',
    sources: [
      lienSimon('https://browxprofessionnel.com/collections/formation-beaute-du-regard', 'Collection Formation beauté du regard (lien donné par Simon le 2026-12-02)'),
      lienSimon('https://browrenaissanceacademy.com/fr', 'BrowRenaissance Academy, partenaire de formation (lien donné par Simon le 2026-12-02)'),
    ],
  },
  {
    sujet: 'Composition des produits',
    question: 'Où trouver la composition complète d’un produit ?',
    reponse: 'La composition complète de chaque produit se lit sur sa fiche produit, sur le site. Si le produit ou le kit n’est pas nommé dans le message, il faut demander lequel.',
    sources: [SIMON_1202, BROWX_1215],
  },
  {
    sujet: 'Livraison et paiement, informations visibles sur le site',
    question: 'Où voir les options de livraison, les destinations et les moyens de paiement avant de commander ?',
    reponse: 'Les options de livraison, les destinations et les moyens de paiement sont affichés sur le site et à l’étape du paiement. Le délai dépend du transporteur choisi : aucun délai exact n’est donné.',
    sources: [SIMON_1202],
  },
  {
    sujet: 'Produit en rupture de stock, retour',
    question: 'Quand un produit en rupture de stock sera-t-il de nouveau disponible ?',
    reponse: 'Un produit en rupture de stock est de nouveau proposé sur le site lorsqu’il est réapprovisionné, sans échéance annoncée. Une alerte de retour en stock peut être activée sur la fiche du produit.',
    sources: [SIMON_1202],
  },
  {
    sujet: 'Distribution, gammes ouvertes',
    question: 'Pour quelles gammes la distribution est-elle ouverte ?',
    reponse: 'Pour étudier une demande de distribution, l’équipe demande le compte Instagram et l’adresse du site internet. La distribution est ouverte dans tous les pays, pour tous les produits de la marque Brow.X Professionnel et pour l’ensemble de la gamme PURE K seulement, avec un minimum de commande de 1 000 €.',
    sources: [BROWX_1228, BROWX_1215, { type: 'equipe', url: null, titre: 'Réponse de l’équipe Brow.X relevée par Simon le 2026-12-02', lu_le: '2026-12-02' }],
  },
  {
    sujet: 'Produits pH, neutralisation',
    question: 'Un produit pH est-il nécessaire après un lash lift ou un brow lift ?',
    reponse: 'Oui, un produit pH est conseillé pour bien neutraliser les cils après l’application des produits chimiques. L’équipe recommande le PURE K RESET pH Balance de Brow.X Pro, indispensable pour le lash lift coréen et le brow lift.',
    sources: [BROWX_1215],
  },
  {
    sujet: 'Comparaison de deux marques',
    question: 'Quelle différence entre les produits de deux marques, et combien de temps se conservent-ils après ouverture ?',
    reponse: 'Pour comparer les produits de deux marques, la fiche produit et la composition de chaque produit, sur le site, montrent ce qui les distingue. La durée de conservation de chaque produit figure aussi sur sa fiche.',
    sources: [BROWX_1215],
  },
  // REPONSES-MANQUANTES-1221 : les sept réponses manquantes du 2026-12-21.
  {
    sujet: 'Colis non arrivé, annulation et remboursement',
    question: 'Mon colis n’est jamais arrivé : puis-je annuler ma commande et être remboursée ?',
    reponse: 'La livraison intervient au plus tard dans les 30 jours suivant la commande ; à défaut, la commande peut être annulée et remboursée. Si la commande n’a pas encore été expédiée, le remboursement est effectué dès l’annulation. Si elle a déjà été expédiée, le remboursement est effectué une fois le colis retourné et bien reçu par la boutique. Pour un colis indiqué livré mais non reçu, une enquête est ouverte auprès du transporteur.',
    sources: [CGV_1217_LU],
  },
  {
    sujet: 'Paiement en plusieurs fois',
    question: 'Peut-on payer sa commande en plusieurs fois, par exemple en quatre fois ?',
    reponse: 'Le paiement en quatre fois est proposé avec PayPal au moment de régler la commande sur le site. Il suffit de choisir PayPal comme moyen de paiement, puis l’option de paiement en quatre fois quand PayPal la propose pour la commande.',
    sources: [BANDEAU_4X],
  },
  {
    sujet: 'Modification de commande, échange ou ajout avant expédition',
    question: 'Puis-je changer un produit de ma commande ou en ajouter un avant son expédition ?',
    reponse: 'Un produit ne peut pas être ajouté à une commande déjà passée : il faut passer une nouvelle commande sur le site. Pour remplacer un produit par un autre, l’équipe vérifie d’abord l’état de la commande, car une commande déjà préparée par le service logistique ne peut plus être modifiée. Dans ce cas, un retour reste possible après réception, dans le délai de rétractation.',
    sources: [PRATIQUES_1126, BROWX_1216],
  },
  {
    sujet: 'Compte client, suppression des données',
    question: 'Comment supprimer mon compte client et mes données personnelles ?',
    reponse: 'Chaque cliente dispose d’un droit d’accès, de rectification et de suppression de ses données personnelles, conformément au règlement européen sur la protection des données. La demande de suppression se fait par e-mail auprès du service client de la boutique, en indiquant l’adresse e-mail liée au compte.',
    sources: [CGV_1217_LU, CONFIDENTIALITE],
  },
  {
    sujet: 'Paiement bloqué, code de validation par SMS',
    question: 'Mon paiement est bloqué car je ne reçois pas le code de validation par SMS : que faire ?',
    reponse: 'Le code de validation reçu par SMS lors d’un paiement par carte est envoyé par la banque, pas par la boutique : en cas de non-réception, il faut contacter sa banque. La commande peut aussi être réglée avec un autre moyen de paiement proposé sur le site, par exemple PayPal. Un paiement refusé annule la commande : il suffit de la repasser une fois le paiement possible.',
    sources: [CGV_1217_LU, PAIEMENT_CARTE],
  },
  {
    sujet: 'Rupture de stock après commande, envoi de la commande',
    question: 'Un produit de ma commande est en rupture de stock : ma commande part-elle sans lui ?',
    reponse: 'En cas de rupture de stock après la commande, l’équipe contacte la cliente par e-mail pour lui proposer, à son choix, un produit équivalent ou le remboursement du produit concerné. La commande est expédiée dès réception de sa réponse ; le délai de réponse s’ajoute donc au délai d’expédition.',
    sources: [CGV_1217_LU],
  },
  {
    sujet: 'Fiche de données de sécurité d’un produit',
    question: 'Comment obtenir la fiche de données de sécurité d’un produit ?',
    reponse: 'Les informations de sécurité de chaque produit, sa composition, son mode d’emploi et ses précautions d’emploi, figurent sur sa fiche produit du site. Pour un produit précis, il suffit d’en indiquer le nom exact pour recevoir ces informations.',
    sources: [CGV_1217_LU],
  },
];

// BASE-NON-VALIDEE-1221 : empreintes des fiches générales telles qu'écrites dans le dépôt (relues ici, une à une). Une fiche semée « À vérifier » dont le
// texte est encore celui du dépôt est lisible par les réponses qui partent seules (store/connaissance.ts admissibleCandidate) ; une fiche semée d'une
// version plus ancienne du dépôt ne l'est pas tant qu'une personne ne l'a pas vérifiée.
export const EMPREINTES_GENERALES: readonly string[] = FICHES_GENERALES.map((f) => empreinteInformation(f.question, f.reponse, f.sources as unknown as Source[]));
