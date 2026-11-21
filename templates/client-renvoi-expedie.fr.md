# Modèle client · Renvoi gratuit expédié (T48)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Renvoi gratuit (e-mail 21).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous confirmons que votre commande de renvoi n° {numero_commande_renvoi} a bien été expédiée.

Vous pouvez suivre son acheminement à tout moment à l’aide du lien ci-dessous :
{lien_suivi}

Nous vous remercions encore pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande_renvoi : commande de renvoi relue ; lien_suivi : suivi de la commande de renvoi (fulfillment Shopify), lien conforme comme pour T11

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande de renvoi expédiée (état Futurlog 40 ou plus, suivi présent)
- Un seul envoi de ce modèle par commande de renvoi
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_reglage` ; manques : suit RENVOI_COMMANDE_CREEE (geste_renvoi coupé par défaut) ; lien de suivi du renvoi relu à l’envoi.
État après envoi : étape `close`, attente `aucune` (lot B, 2026-11-21 : le renvoi parti règle la réclamation). 
