# Ticket Futurlog · réclamation colis livré non reçu

Flux `docs/flux-livre-non-recu.md`. Texte de la procédure Brow.X (version consolidée du 2026-10-20, transmise par Simon le 2026-10-29),
recopié tel quel ; seuls les crochets sont remplacés par des variables. Aucun texte libre généré.

Objet : `Réclamation livraison – Colis livré non reçu – Commande n° {numero_commande}`

```
Bonjour,

Nous souhaitons ouvrir une réclamation concernant la commande n° {numero_commande}. Notre cliente nous informe ne pas avoir réceptionné son colis alors que le suivi du transporteur indique qu’il a été livré.

Informations :
Commande : {numero_commande}
Transporteur : {transporteur}
Numéro de suivi : {numero_suivi}
Date de livraison indiquée : {date_livraison}
Livraison avec ou sans signature : {signature_livraison}

La cliente confirme avoir effectué les vérifications nécessaires auprès de son entourage et des points de retrait éventuels, sans retrouver le colis. Les justificatifs requis sont joints au dossier.

Merci d’ouvrir une enquête auprès du transporteur et de nous confirmer ses conclusions, notamment concernant la perte éventuelle du colis et son indemnisation.

Bien cordialement,
L’équipe Brow.X Professionnel
```

## Notes

Canal : `CreateSupportRequest` (objet = `Subject`, commande dans `LinkedEntities`, 3 pièces jointes de 5 Mo au plus).
`{transporteur}` et `{numero_suivi}` : `GetShipments` (`CarrierCode`, `TrackingNumber`). `{date_livraison}` : Shopify
`deliveredAt` quand il existe (UPS seulement, mesure du 2026-10-29), sinon saisie sur la fiche de validation.
`{signature_livraison}` : saisie sur la fiche de validation (« avec signature » ou « sans signature »), aucune source API.
