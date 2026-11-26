# Modèle client · colis indiqué livré par le transporteur, lien de suivi pour vérifier

Cas T150, lot SUIVI-LIVRE-1126 (2026-11-26). Provenance : texte tranché par délégation (H9, `docs/decisions-delegation.md`, section « SUIVI-LIVRE-1126 »), sur la réponse que l'équipe donne à chaque fois dans les fils relus (colis indiqué livré, lien de suivi pour vérifier) ; modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Après vérification, votre commande {numero_commande} est indiquée comme livrée par le transporteur. Vous pouvez consulter le détail de la livraison avec ce lien : {lien_suivi}

Si vous ne retrouvez pas votre colis, répondez simplement à ce message et nous regarderons cela avec vous.

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3, comme T12).
- `{lien_suivi}` : `Parcels[].TrackingUrl` de Futurlog validée (`core/route/lien-suivi.ts`), insérée telle quelle, même contrôle que T12.

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T150, branche de l'état 90 du suivi (`core/route.ts`) : intention `suivi_colis` seulement, commande et tous les colis à 90, identité par la voie 1, 2 ou 3, lien conforme, ni remboursement, ni retour, ni article remboursé, et un message sans non-réception, sans mot d'argent, sans signalement ni urgence, dont chaque mot est dans le vocabulaire fermé de T150 (`core/route/lexiques.ts`). Sinon l'exception d'avant (`suivi_90_ambigu`). État après envoi : `AUTO`. Aucune date, aucun délai, aucune promesse.
