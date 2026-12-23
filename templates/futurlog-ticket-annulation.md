# Ticket Futurlog · Annulation d’une commande (F6)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe. Fondement : Par délégation H9, sur le modèle des tickets F1 (templates/futurlog-ticket-reclamation.md) ; aucun ticket d’annulation dans le corpus.

Texte raccourci le 2026-12-23 (demande de Brow.X : l’essentiel d’abord).

Objet : `{order_number} - Annulation de commande`

```
Bonjour,

Commande : {order_number}

La cliente annule sa commande.

Merci d’arrêter la préparation et de nous confirmer l’annulation, ou de nous dire si le colis est déjà parti.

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
