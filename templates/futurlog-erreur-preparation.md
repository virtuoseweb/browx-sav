# Ticket Futurlog · réclamation erreur de préparation (n° 2)

Flux `docs/flux-erreur-produit.md`. Texte de la procédure Brow.X (e-mail à Simon du 2026-10-19), raccourci le 2026-12-23 (demande de Brow.X : l’essentiel d’abord) ; les
crochets sont remplacés par des variables. Aucun texte libre généré.

Objet : `Réclamation – Erreur de préparation – Commande n°{numero_commande} – SKU {sku}`

```
Bonjour,

Commande : {numero_commande}
À réexpédier :
- SKU {sku} × {quantite}

La cliente avait commandé {produit_et_quantite_commandes}, mais a reçu {produit_et_quantite_recus}.

Merci de vérifier la préparation, de nous confirmer l’erreur et de valider la réexpédition sans frais de picking ni de livraison (éléments de la cliente en pièces jointes).

Message de la cliente :

{message_client}

L’équipe Brow.X Professionnel
```

## Notes

Canal : `CreateSupportRequest` (objet = `Subject`, texte = `Message` ≤ 10 000 car., commande dans `LinkedEntities`, 3 pièces jointes de 5 Mo au plus).
`{produit_et_quantite_commandes}` vient de Shopify et de `OrderLines` ; `{quantite}` en unités Futurlog (1 × `LL1274980` = un lot de 50) ; `{produit_et_quantite_recus}` vient du client.
Signature : « L’équipe Brow.X Professionnel » (Brow.X, 2026-11-10, point 5, D1).
