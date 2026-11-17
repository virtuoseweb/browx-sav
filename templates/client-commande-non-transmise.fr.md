# Modèle client · Commande non transmise au logisticien (T75)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Geste commercial (e-mail 20).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous sommes sincèrement désolés pour cet incident : votre commande n° {numero_commande} n’était pas remontée dans notre système jusqu’à présent. Nous faisons le nécessaire pour qu’elle soit préparée dans les meilleurs délais.

Vous recevrez votre numéro de suivi dès l’expédition de votre colis.

Nous vous remercions pour votre patience et votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {numero_commande} : commande Shopify ancrée, identité confirmée, forme #12345 (FORMATS, core/modeles.ts:163)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande payée, non annulée ni remboursée, Shopify UNFULFILLED
- Commande absente chez Futurlog par une lecture fiable (à outiller)
- Transmission relancée et relue (à outiller)
- Version sans geste : geste_actif vide ou non
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_connecteur` ; manques : lecture fiable « commande absente chez Futurlog » (GetShipments ne lit pas une commande seule) ; relance de transmission à outiller.
État après envoi : étape `attente_expedition`, attente de `evenement`. Clôture à l’envoi du suivi.
