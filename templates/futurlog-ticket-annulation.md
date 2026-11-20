# Ticket Futurlog · Annulation d’une commande (F6)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe. Fondement : Par délégation H9, sur le modèle des tickets F1 (templates/futurlog-ticket-reclamation.md) ; aucun ticket d’annulation dans le corpus.

Objet : `{order_number} - Annulation de commande`

```
Bonjour,

Nous vous contactons concernant la commande n°{order_number}. La cliente a demandé l’annulation de sa commande. Pourriez-vous, s’il vous plaît, arrêter sa préparation si elle n’est pas encore expédiée, puis nous confirmer l’annulation ou nous indiquer qu’elle est déjà partie ?

Merci d’avance.

L’équipe Brow.X Professionnel
```

## Variables

{order_number} : n° Shopify sans « # », forme 12345 (FORMATS, core/modeles.ts:163)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- État Futurlog 25 ou 30 sans colis, ou 1 quand CancelOrder est refusé (entrepôt MPO/MPM, capacites-sav.md:181)
- Gardes de T13 rejouées (vocabulaire fermé, aucune négation ni condition, A = B)
- Ticket ouvert par CreateSupportRequest, un seul par commande, LinkedEntities = la commande
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`actif_ombre` ; manques : ouvert seulement par une fiche « À confirmer », fermé tant que la preuve « annulation sans remboursement » du lot 0 manque.
État après envoi : étape `reclamation_ouverte`, attente de `futurlog`. Aucune relance à échéance (H10 c) ; ancienneté affichée ; réponse de Futurlog lue par une personne tant que FORMULES est vide.
