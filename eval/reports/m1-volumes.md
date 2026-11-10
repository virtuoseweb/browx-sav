# Mesure M1 · volumes par intention

Rapport généré par `eval/report.ts`. Agrégats seulement : aucun texte de message. Les intentions viennent du classifieur (`core/classify.ts`) ; elles ne sont pas une vérité de terrain.

## Période et fils

- Période des fils conservés : du 2026-01-23 au 2026-11-06.
- Fenêtre d'extraction : 90 jours ; fils vus : 1829 ; conservés : 742.
- Fils conservés lus : 742 (formulaire : 164, e-mail : 578).

## Exclusions

| Type d'exclusion | Fils | Part des fils vus |
| --- | --- | --- |
| propre_adresse | 1006 | 55.0 % |
| notification | 36 | 2.0 % |
| liste_diffusion | 23 | 1.3 % |
| rebond | 10 | 0.5 % |
| sans_texte | 8 | 0.4 % |
| reponse_automatique | 2 | 0.1 % |
| futurlog | 1 | 0.1 % |
| erreur_lecture | 1 | 0.1 % |
| autre | 0 | 0.0 % |

Contrôle de fuite : tous les compteurs valent 0.

## Volume par intention et par source

### claude-haiku-5-5

| Intention | Formulaire | E-mail | Total | Part |
| --- | --- | --- | --- | --- |
| autre_sav | 42 | 123 | 165 | 22.2 % |
| suivi_colis | 24 | 98 | 122 | 16.4 % |
| hors_perimetre | 11 | 74 | 85 | 11.5 % |
| erreur_preparation | 27 | 57 | 84 | 11.3 % |
| point_relais | 13 | 67 | 80 | 10.8 % |
| modification | 13 | 51 | 64 | 8.6 % |
| produit_defectueux | 15 | 36 | 51 | 6.9 % |
| livre_non_recu | 9 | 18 | 27 | 3.6 % |
| facture | 4 | 21 | 25 | 3.4 % |
| annulation | 4 | 17 | 21 | 2.8 % |
| retractation | 2 | 16 | 18 | 2.4 % |

### claude-sonnet-5-5

| Intention | Formulaire | E-mail | Total | Part |
| --- | --- | --- | --- | --- |
| autre_sav | 49 | 150 | 199 | 26.8 % |
| suivi_colis | 27 | 105 | 132 | 17.8 % |
| erreur_preparation | 27 | 59 | 86 | 11.6 % |
| modification | 16 | 65 | 81 | 10.9 % |
| point_relais | 9 | 51 | 60 | 8.1 % |
| hors_perimetre | 5 | 54 | 59 | 8.0 % |
| produit_defectueux | 14 | 34 | 48 | 6.5 % |
| livre_non_recu | 8 | 17 | 25 | 3.4 % |
| facture | 4 | 18 | 22 | 3.0 % |
| annulation | 4 | 14 | 18 | 2.4 % |
| retractation | 1 | 11 | 12 | 1.6 % |

## Langues

### claude-haiku-5-5

| Langue | Fils | Part |
| --- | --- | --- |
| fr | 615 | 82.9 % |
| en | 65 | 8.8 % |
| es | 43 | 5.8 % |
| it | 11 | 1.5 % |
| de | 8 | 1.1 % |

### claude-sonnet-5-5

| Langue | Fils | Part |
| --- | --- | --- |
| fr | 616 | 83.0 % |
| en | 64 | 8.6 % |
| es | 43 | 5.8 % |
| it | 11 | 1.5 % |
| de | 8 | 1.1 % |

## Messages mixtes et exceptions

| Modèle | Fils classés | Messages mixtes | Exceptions | Détail des exceptions |
| --- | --- | --- | --- | --- |
| claude-haiku-5-5 | 742 | 25 (3.4 %) | 0 (0.0 %) | aucune |
| claude-sonnet-5-5 | 742 | 14 (1.9 %) | 0 (0.0 %) | aucune |

## Concordance Haiku / Sonnet

Fils classés par les deux modèles : 742.
Concordance : 84.9 % (630/742) ; hors exceptions : 84.9 % (630/742).

Matrice des écarts (lignes hors diagonale) :

| claude-haiku-5-5 | claude-sonnet-5-5 | Fils |
| --- | --- | --- |
| hors_perimetre | autre_sav | 27 |
| point_relais | modification | 15 |
| point_relais | suivi_colis | 11 |
| modification | autre_sav | 4 |
| retractation | autre_sav | 4 |
| autre_sav | modification | 4 |
| autre_sav | erreur_preparation | 4 |
| facture | autre_sav | 4 |
| autre_sav | suivi_colis | 3 |
| suivi_colis | autre_sav | 3 |
| autre_sav | hors_perimetre | 2 |
| annulation | autre_sav | 2 |
| modification | point_relais | 2 |
| erreur_preparation | autre_sav | 2 |
| produit_defectueux | erreur_preparation | 2 |
| annulation | modification | 2 |
| livre_non_recu | suivi_colis | 2 |
| produit_defectueux | point_relais | 2 |
| suivi_colis | point_relais | 2 |
| point_relais | autre_sav | 2 |
| retractation | annulation | 1 |
| suivi_colis | livre_non_recu | 1 |
| retractation | point_relais | 1 |
| retractation | produit_defectueux | 1 |
| autre_sav | facture | 1 |
| retractation | modification | 1 |
| livre_non_recu | autre_sav | 1 |
| erreur_preparation | produit_defectueux | 1 |
| autre_sav | retractation | 1 |
| produit_defectueux | autre_sav | 1 |
| hors_perimetre | modification | 1 |
| autre_sav | point_relais | 1 |
| erreur_preparation | retractation | 1 |

## Concordance avec la catégorie du formulaire

### claude-haiku-5-5

Concordance avec la catégorie du formulaire : 75.3 % (70/93) ; fils de formulaire sans attente (« Autre demande », catégorie absente ou inconnue) : 71.

| Catégorie (normalisée) | Fils | Concordants | Taux |
| --- | --- | --- | --- |
| question sur un produit | 25 | 18 | 72.0 % |
| retour remboursement | 6 | 3 | 50.0 % |
| produit manquant ou erreur de commande | 21 | 17 | 81.0 % |
| livraison suivi de colis | 35 | 26 | 74.3 % |
| partenariat collaboration | 6 | 6 | 100.0 % |

### claude-sonnet-5-5

Concordance avec la catégorie du formulaire : 69.9 % (65/93) ; fils de formulaire sans attente (« Autre demande », catégorie absente ou inconnue) : 71.

| Catégorie (normalisée) | Fils | Concordants | Taux |
| --- | --- | --- | --- |
| question sur un produit | 25 | 18 | 72.0 % |
| retour remboursement | 6 | 2 | 33.3 % |
| produit manquant ou erreur de commande | 21 | 17 | 81.0 % |
| livraison suivi de colis | 35 | 25 | 71.4 % |
| partenariat collaboration | 6 | 3 | 50.0 % |

## Concordance avec l'étiquette de réponse de l'équipe

Étiquettes de réponse (recouvrement de n-grammes avec `templates/`) : aucune_reponse : 66 ; reponse_libre : 670 ; livre-non-recu : 3 ; erreur-produit : 1 ; retractation : 1 ; colisee-en-attente : 1.
Libellés Gmail repérés : aucun.

### claude-haiku-5-5

Concordance avec l'étiquette de réponse de l'équipe (fils dont la réponse reprend un modèle) : 83.3 % (5/6) ; réponses libres : 670 ; sans réponse de l'équipe : 66.

| Famille de modèle | Intention attendue | Fils | Concordants | Taux |
| --- | --- | --- | --- | --- |
| livre-non-recu | livre_non_recu | 3 | 2 | 66.7 % |
| erreur-produit | erreur_preparation | 1 | 1 | 100.0 % |
| retractation | retractation | 1 | 1 | 100.0 % |
| colisee-en-attente | suivi_colis | 1 | 1 | 100.0 % |

### claude-sonnet-5-5

Concordance avec l'étiquette de réponse de l'équipe (fils dont la réponse reprend un modèle) : 100.0 % (6/6) ; réponses libres : 670 ; sans réponse de l'équipe : 66.

| Famille de modèle | Intention attendue | Fils | Concordants | Taux |
| --- | --- | --- | --- | --- |
| livre-non-recu | livre_non_recu | 3 | 3 | 100.0 % |
| erreur-produit | erreur_preparation | 1 | 1 | 100.0 % |
| retractation | retractation | 1 | 1 | 100.0 % |
| colisee-en-attente | suivi_colis | 1 | 1 | 100.0 % |

## Coût mesuré

| Modèle | Fils | Entrée | Sortie | Cache écrit | Cache lu | Coût ($) | Coût par fil ($) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| claude-haiku-5-5 | 742 | 141660 | 73099 | 2524 | 1870284 | 0.0697 | 0.00009 |
| claude-sonnet-5-5 | 742 | 141660 | 36392 | 10096 | 1862712 | 1.0450 | 0.00141 |

Tokens relevés dans les réponses de l'API, prix de `eval/classify-run.ts` (écriture de cache 1,25 x, lecture 0,1 x le prix d'entrée). Les exécutions reprises sont cumulées.

## Limites

- Une concordance n'est pas une précision : deux modèles, la catégorie du formulaire ou la réponse passée de l'équipe peuvent s'accorder sur une erreur, ou diverger alors que le modèle a raison.
- La catégorie du formulaire est choisie par le client et mélange des motifs ; l'étiquette de réponse de l'équipe est un indice par recouvrement de modèles, les réponses libres n'ont pas d'étiquette.
- Les volumes décrivent les fils conservés après exclusions ; les types exclus sont comptés plus haut mais non classés.
- La précision chiffrée relève de M2 : étiquetage humain stratifié par intention et par modèle à réaliser, avec seuils de mise en service fixés avant.
