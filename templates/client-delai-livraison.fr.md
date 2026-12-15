# Modèle client · demande de délai ou de date de livraison d’une commande en cours d’acheminement

Cas T19, lot 12 (2026-11-17). Provenance : brouillon construit sur la réponse de l'équipe lue dans le dossier témoin (`docs/propositions-brow-x.md`, section H, entrée « Lot 12 ») ; **texte à valider par Brow.X avant toute ouverture d'envoi**. Aucun texte libre généré par l'IA : les réponses sont les modèles de Brow.X.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 23 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous comprenons votre attente.

Votre commande n° {numero_commande} a bien été remise au transporteur et elle est actuellement en cours d’acheminement. Nous passons par des sociétés de transport indépendantes et n’avons malheureusement aucun pouvoir sur leurs délais de livraison.

Nos délais de livraison sont indicatifs : nous ne pouvons pas vous assurer une date de livraison précise, et des perturbations peuvent survenir au sein du service de livraison. Si une date estimée est affichée sur le suivi, elle est donnée par le transporteur à titre indicatif. Vous pouvez suivre l’avancement de votre colis à tout moment ici : {lien_suivi}.

Nous vous remercions pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3).
- `{lien_suivi}` : `Parcels[].TrackingUrl` de Futurlog validée (`core/route/lien-suivi.ts`), insérée telle quelle.

## Statut

Brouillon, ombre d'abord : aucun réglage d'envoi ouvert (`mode_flux_1` ou `mode_question_produit` absents ou en ombre). Signature G2.
Action T19, branche de T11 (`core/route.ts`) : mêmes conditions que T11 (états 40, 55 ou 60, mouvement récent, colis homogènes, identité, lien conforme), plus un mot de délai (`DELAI_DEMANDE`) et aucun mot d'express (`EXPRESS`) ; flux `flux_1` (mêmes faits que T11, relus à l'exécution). État après envoi : `AUTO`. Aucune date promise.
