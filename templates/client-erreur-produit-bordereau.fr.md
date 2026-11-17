# Modèle client · Erreur de produit : bordereau de retour (T62)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Erreur de produit : garder ou renvoyer.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Vous trouverez ci-dessous le bordereau d’expédition pour nous renvoyer le produit envoyé par erreur :
{lien_bordereau}

Dès réception du produit dans nos locaux, nous vous renverrons le produit que vous aviez commandé initialement.

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; lien_bordereau : étiquette de retour gratuite liée au retour attendu Futurlog (CreateNewExpectedReturn), source à confirmer ; valeur à renseigner, modèle non envoyé tant qu’elle manque

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Choix « renvoyer » cité
- Retour attendu créé chez Futurlog et dans Shopify (returnCreate)
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_connecteur` ; manques : lien_bordereau : source inconnue ; returnCreate et CreateNewExpectedReturn non codés.
État après envoi : étape `attente_retour_colis`, attente de `evenement`. Retour en stock lu : RENVOI_COMMANDE_CREEE.
