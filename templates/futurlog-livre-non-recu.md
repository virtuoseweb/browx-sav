# Ticket Futurlog · réclamation colis livré non reçu

Flux `docs/flux-livre-non-recu.md`. Texte de la procédure Brow.X (version consolidée du 2026-10-20, transmise par Simon le 2026-10-29),
raccourci le 2026-12-23 (demande de Brow.X : l’essentiel d’abord) ; les crochets sont remplacés par des variables. Aucun texte libre généré.

Objet : `Réclamation livraison – Colis livré non reçu – Commande n° {numero_commande}`

```
Bonjour,

Commande : {numero_commande}
Transporteur : {transporteur}
Numéro de suivi : {numero_suivi}
Date de livraison indiquée : {date_livraison}
Livraison avec ou sans signature : {signature_livraison}

Colis indiqué livré, mais la cliente ne l’a pas reçu malgré ses vérifications (entourage, points de retrait) ; justificatifs joints.

Merci d’ouvrir une enquête auprès du transporteur et de nous confirmer une perte éventuelle et son indemnisation.

L’équipe Brow.X Professionnel
```

## Notes

Canal : `CreateSupportRequest` (objet = `Subject`, commande dans `LinkedEntities`, 3 pièces jointes de 5 Mo au plus).
`{transporteur}` et `{numero_suivi}` : `GetShipments` (`CarrierCode`, `TrackingNumber`). `{date_livraison}` : Shopify
`deliveredAt` quand il existe (UPS seulement, mesure du 2026-10-29), sinon saisie sur la fiche de validation.
`{signature_livraison}` : saisie sur la fiche de validation (« avec signature » ou « sans signature »), aucune source API.
