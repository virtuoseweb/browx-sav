# Formulaire de contact Brow.X · propositions

Statut : propositions, aucune modification du site n'est faite ni autorisée. Toute modification du thème
Shopify demande l'accord explicite de Simon puis de Brow.X.

Catégories actuelles : livraison / suivi de colis ; produit manquant ou erreur de commande ; question sur un produit ;
partenariat / collaboration ; retour / remboursement ; autre demande.

Problème : aujourd'hui le déclencheur est un e-mail en texte libre (n° de commande dans l'objet). Il faut
deviner l'intention et extraire le n° de commande, ce qui coûte de la précision et un appel LLM.

## Propositions classées (impact / effort)

| # | Proposition | Impact | Effort | Pourquoi |
| --- | --- | --- | --- | --- |
| 1 | **Routage par catégorie** : « Livraison / suivi de colis » déclenche directement le flux « Où est mon colis » | fort | faible | déterministe, remplace la devinette du LLM. Garder un contrôle LLM pour les messages mal classés (« Autre demande » qui parle d'un colis). |
| 2 | **N° de commande obligatoire et validé** pour livraison, produit manquant/erreur, retour/remboursement (chiffres, `#` toléré) | fort | faible | supprime l'extraction dans le texte, évite les commandes introuvables |
| 3 | **Sous-question livraison** : pas de mise à jour du suivi / indiqué livré mais non reçu / retard / modifier l'adresse / autre | fort | faible | sépare les cas C et D de la table de décision dès l'entrée |
| 4 | **Objet structuré** : `[LIVRAISON] #15356` | moyen | faible | tri Gmail fiable, repli lisible par un humain |
| 5 | **Envoi par webhook** vers le backend, en plus de l'e-mail | fort | moyen | JSON structuré, pas de parsing d'e-mail ; l'e-mail reste l'archive |
| 6 | **Champ code postal ou raison sociale** (livraison, retour) | moyen | faible | second facteur d'identité pour les clients professionnels dont l'e-mail diffère de celui de la commande |
| 7 | **Produit manquant** : cocher les articles concernés (liste issue de la commande) + photo | moyen | moyen | prépare ce second flux avec des données exploitables |
| 8 | **Retour/remboursement** : motif + photo + état du produit | moyen | moyen | idem pour le troisième flux |
| 9 | **Accusé de réception par catégorie** avec délai de réponse annoncé | moyen | faible | réduit les relances « avez-vous reçu mon message ? » |
| 10 | **Statut affiché avant envoi** (après vérification n° de commande + e-mail ou code postal) | fort | élevé | évite le ticket : relève du chatbot de l'offre 2, phase 3 |
| 11 | Anti-spam (champ piège), case RGPD | faible | faible | hygiène |

Ordre conseillé : 1 à 4 d'abord (peu coûteux, effet immédiat sur la précision), puis 5 et 6, puis 7 et 8 quand ces flux démarrent, 10 en phase 3.

## Réponses aux choix de conception (2026-10-24)

- **Le système ne dépend pas du formulaire.** La mise en service porte sur les e-mails tels qu'ils arrivent aujourd'hui (l'objet contient déjà le n° de commande, d'après l'onglet Gmail observé). Le formulaire est un accélérateur.
- **Un seul formulaire avec champs conditionnels**, pas un formulaire par catégorie : un point d'entrée, un seul format à traiter. Les champs affichés dépendent de la catégorie choisie.
- **Page de suivi en libre-service**, distincte du formulaire de contact : plus tard (phase 4), elle consomme le même service (statut après vérification n° de commande + code postal ou e-mail).
- **Lien prérempli** (catégorie + n° de commande) dans l'e-mail Shopify de confirmation d'expédition : « un problème avec votre colis ? ». Peu coûteux, fort effet sur la qualité des données. Modification de modèle de notification = changement chez Brow.X, avec accord.
- **Méthode de changement** : dupliquer le thème, modifier la copie, prévisualiser, tester, puis publier avec accord de Simon et de Brow.X. Jamais directement sur le thème publié.
- **Webhook ou e-mail enrichi** : le formulaire natif Shopify envoie un e-mail ; que ses champs personnalisés et son objet soient configurables, et qu'il existe une option de webhook, est **à vérifier sur la page publique** (la documentation Liquid consultée ne le dit pas). Si le formulaire natif suffit, parser les lignes « champ : valeur » de l'e-mail est déterministe et évite toute infrastructure publique supplémentaire. Un endpoint public exigerait anti-spam, limites de débit et validation.

## Constat sur la page publique (lue le 2026-10-24, lecture seule)

Page : `browxprofessionnel.com/pages/contact`. Formulaire **Shopify natif** (action `/contact#ContactForm-…`, thème de la famille « Eurus »).

| Champ (nom exact envoyé) | Type | Requis |
| --- | --- | --- |
| `contact[Nom]` | texte | oui |
| `contact[email]` | e-mail | oui |
| `contact[Telephone]` | téléphone | non |
| `contact[Numéro de commande #]` | texte libre | **oui, pour toutes les catégories** |
| `contact[Quel est le sujet de votre demande ?]` | liste : `Livraison / Suivi de colis`, `Produit manquant ou erreur de commande`, `Question sur un produit`, `Partenariat / Collaboration`, `Retour / Remboursement`, `Autre demande` | oui |
| `contact[Message]` | zone de texte | oui |

Conséquences :
- La catégorie et le n° de commande sont **déjà** collectés comme champs séparés : le routage par catégorie (proposition 1) existe en données ; le parseur lira des lignes « champ : valeur » dans l'e-mail reçu (format exact à confirmer sur un vrai e-mail, ainsi que l'objet).
- Pas de webhook ni d'endpoint à ajouter : le formulaire natif envoie un e-mail, et c'est suffisant pour V1. La proposition 5 (webhook) perd son intérêt.
- Manques réels : le n° de commande est du texte libre sans contrôle de format (variantes `#15356`, `15356`, texte) et obligatoire même pour un partenariat (valeurs de remplissage probables) ; aucun code postal ; aucune sous-question « pas de mise à jour / indiqué livré / retard ».
- Propositions restant utiles : 2 (format du n° de commande, requis seulement pour les catégories logistiques), 3 (sous-question livraison), 6 (code postal), 9 (accusé de réception), lien prérempli dans l'e-mail d'expédition.
- Le contrôle de format se fait par attribut `pattern` ou validation côté navigateur dans le thème ; à modifier sur une copie du thème, avec accord.

### Vérification décisive, en lecture seule

1. ~~Lire le HTML du formulaire~~ : fait, voir le constat ci-dessus (formulaire natif).
2. ~~Lire un vrai e-mail de formulaire~~ : fait le 2026-10-28, voir ci-dessous.

### E-mails réels du formulaire (lus le 2026-10-28, 150 e-mails sur 90 jours, agrégats seulement)

- Expéditeur `shopify.com`, objet « Nouveau message de client le <date> à <heure> » (variantes it, es, en) ; l'adresse du client est dans `Reply-To`.
- Corps : chaque libellé finit par `:` et sa valeur est sur la ligne suivante. Formulaire français : `Indicatif de pays`, `Nom`, `E-mail`,
  `Telephone`, `Numéro De Commande #`, `Quel Est Le Sujet De Votre Demande ?`, `Message`. Les formulaires es, it et en n'ont **ni n° de
  commande ni catégorie** (seulement indicatif, nom, e-mail, téléphone, message).
- Catégories relevées : Livraison / Suivi de colis 32 ; Autre demande 20 ; Produit manquant ou erreur de commande 19 ; Question sur un
  produit 14 ; Partenariat / Collaboration 5 ; Retour / Remboursement 4 ; **absente 56** (formulaires étrangers et ancienne version).
- N° de commande exploitable dans 67 cas sur 150, au format `99999` (46) ou `#99999` (20) ; le parseur accepte les deux.
- Conséquence : le formulaire ne porte qu'une petite part du SAV (voir `capacites-sav.md` §1) ; la classification doit couvrir aussi les
  e-mails libres et les formulaires sans catégorie.

## À vérifier avant de concevoir

- Quel outil fait tourner le formulaire : formulaire Shopify natif, application (Shopify Forms, Tally…), ou autre ?
  Cela décide de la faisabilité du webhook (5) et des champs conditionnels (3).
- Qui édite le thème, et existe-t-il un environnement de prévisualisation ?
- La boîte qui reçoit les messages : quelle adresse, quelle structure d'étiquettes Gmail ?
- Langues du formulaire (le site Colis Privé propose FR/EN/NL ; Brow.X vend-il à l'étranger ?).

## Modifications recommandées (demande de Simon du 2026-12-02, fil 24 `formulaire_non_conforme`)

Cause du blocage : un formulaire arrivé sans catégorie reconnue est rendu à l'équipe sans être lu. Côté service, il sera lu comme un e-mail libre
(lot des modèles manquants). Côté formulaire, sur une copie du thème, avec l'accord de Simon puis de Brow.X :

1. Aligner les formulaires es, it et en sur le français (catégorie et n° de commande) : 56 messages sur 150 arrivent sans catégorie.
2. Garder les libellés de catégorie stables ; toute catégorie renommée ou ajoutée est signalée avant publication.
3. N° de commande obligatoire seulement pour livraison, produit manquant ou erreur, retour.
4. Contrôle de format du n° (chiffres, `#` toléré) : exploitable dans 67 cas sur 150 aujourd'hui.
5. Sous-question « Livraison » : pas de mise à jour du suivi, indiqué livré mais non reçu, retard, modifier l'adresse, autre.
6. Champs « Partenariat » : compte Instagram et site internet (demandés par la réponse type depuis le 2026-12-02).
7. Code postal pour les sujets logistiques.
8. Accusé de réception avec le délai de réponse.

Les points 1 à 4 suppriment le blocage ; 5 à 8 améliorent la précision.
