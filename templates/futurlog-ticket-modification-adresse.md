# Ticket Futurlog · Changement d’adresse de livraison (F7)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe. Fondement : Par délégation H9, même forme que F1 ; aucun ticket de modification dans le corpus.

Objet : `{order_number} - Modification de l’adresse de livraison`

```
Bonjour,

Nous vous contactons concernant la commande n°{order_number}, au statut « reçue informatiquement ». La cliente souhaite être livrée à une autre adresse. Pourriez-vous, s’il vous plaît, remplacer l’adresse de livraison par celle-ci : {adresse_livraison}, puis nous confirmer la modification ?

Merci d’avance.

L’équipe Brow.X Professionnel
```

## Variables

{order_number} : n° Shopify sans « # » ; {adresse_livraison} : adresse de livraison relue dans Shopify après orderUpdate, sur une ligne (aucune adresse tapée par la cliente n’est recopiée sans cette relecture)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- État Futurlog 1 relu juste avant le ticket
- Adresse mise à jour dans Shopify et relue (orderUpdate)
- Ticket ouvert par CreateSupportRequest, un seul par commande, LinkedEntities = la commande
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_connecteur` ; manques : orderUpdate non codé : l’équipe change l’adresse dans Shopify puis confirme dans « À confirmer » ; premier ticket réel réservé à Simon.
État après envoi : étape `reclamation_ouverte`, attente de `futurlog`. Aucune relance à échéance (H10 c). Confirmation : PR_MODIF_SUIVI.
