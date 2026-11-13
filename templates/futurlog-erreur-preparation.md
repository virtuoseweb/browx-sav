# Ticket Futurlog · réclamation erreur de préparation (n° 2)

Flux `docs/flux-erreur-produit.md`. Texte de la procédure Brow.X (e-mail à Simon du 2026-10-19), recopié tel quel ; seuls les
crochets sont remplacés par des variables. Aucun texte libre généré.

Objet : `Réclamation – Erreur de préparation – Commande n°{numero_commande} – SKU {sku}`

```
Bonjour,

Nous vous contactons concernant la commande n°{numero_commande}, pour laquelle une erreur de préparation ou de conditionnement semble avoir eu lieu.

La cliente avait commandé {produit_et_quantite_commandes}, mais a reçu {produit_et_quantite_recus}.

Vous trouverez en pièces jointes les éléments transmis par la cliente afin de faciliter vos vérifications.

Pourriez-vous, s’il vous plaît :

Vérifier l’historique de préparation de cette commande et nous indiquer ce qui a pu se passer ;

Contrôler le stock physique de la référence SKU {sku} ;

Vérifier si une erreur de picking, d’étiquetage ou de conditionnement a pu se produire ;

Nous confirmer l’origine de l’incident et nous indiquer les actions correctives envisageables.

Compte tenu de cette erreur, nous vous remercions également de bien vouloir valider une commande de réexpédition de {quantite} pièce(s), sans frais de picking ni de livraison, sous réserve de la confirmation des modalités de prise en charge.

Vous trouverez ci-dessous le message de la cliente pour référence :

Message de la cliente :

{message_client}

Merci par avance pour votre retour rapide, vos vérifications et votre aide dans la résolution de cet incident.

Bien cordialement,

L’équipe Brow.X Professionnel
```

## Notes

Canal : `CreateSupportRequest` (objet = `Subject`, texte = `Message` ≤ 10 000 car., commande dans `LinkedEntities`, 3 pièces jointes de 5 Mo au plus).
`{produit_et_quantite_commandes}` vient de Shopify et de `OrderLines` ; `{quantite}` en unités Futurlog (1 × `LL1274980` = un lot de 50) ; `{produit_et_quantite_recus}` vient du client.
Signature : « L’équipe Brow.X Professionnel » (Brow.X, 2026-11-10, point 5, D1).
