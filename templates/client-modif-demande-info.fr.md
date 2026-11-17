# Modèle client · Changement d’adresse : nouvelle adresse demandée (T32)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 13 · Changement d’adresse ou de point relais : demande d’information (MODIF_DEMANDE_INFO).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Afin de modifier le lieu de livraison de votre commande n° {numero_commande}, merci de nous transmettre l’adresse complète où vous souhaitez être livrée (ou le point relais souhaité, en capture d’écran). Nous pourrons ainsi vérifier s’il est encore possible de modifier le lieu de livraison.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {numero_commande} : commande Shopify ancrée, identité confirmée, forme #12345 (FORMATS, core/modeles.ts:163)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- État Futurlog 1 (reçue informatiquement) et Shopify UNFULFILLED, relus juste avant l’envoi
- Demande de changement d’adresse ou de point relais, sans adresse ni capture dans le message ; aucun signal R8, aucun remboursement ni retour
- Aucune demande déjà en cours dans le fil (C11)
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- États 25 et 30 : jamais cette question ; PR_INFO_NON_MODIFIABLE (Mondial Relay) ou T13

## Statut

`inactif_connecteur` ; manques : orderUpdate Shopify (write_orders accordée, aucune mutation codée).
État après envoi : étape `attente_information`, attente de `cliente`. Aucune relance (la fenêtre de l’état 1 se ferme avant toute échéance). Réponse : état relu ; toujours 1 : ticket de modification ; sinon T13 ou PR_INFO_NON_MODIFIABLE. Sans réponse : la commande part à l’adresse d’origine, clôture au passage à l’état 40, ligne au rapport.
