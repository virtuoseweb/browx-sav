# Modèle client · Contenu d’un lot : commande conforme (T78)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 18 · Contenu des kits (après livraison).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message.

Après vérification de votre commande n° {numero_commande}, nous vous confirmons que vous avez bien reçu le bon produit. En effet, le {nom_lot} contient {A_RENSEIGNER:contenu_lot}. Votre commande est donc tout à fait conforme.

Nous vous remercions encore pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {numero_commande} : commande Shopify ancrée, identité confirmée, forme #12345 (FORMATS, core/modeles.ts:163) ; {nom_lot} : titre Shopify du produit renseigné dans produit_lot

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:produit_lot}` (condition) : Le lot dans le catalogue Shopify (par exemple un « duo pack »)
- `{A_RENSEIGNER:contenu_lot}` (texte) : Le contenu du lot, tel qu’il se lit après « contient »

## Conditions de fait

- Commande livrée (Futurlog 90), le produit renseigné dans produit_lot figure dans la commande
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Lignes des colis identiques aux lignes commandées (aucun écart, ni manque ni substitution)
- A et B lisent une erreur de produit sur ce lot ; aucune photo de dommage, aucun mot de remboursement
- « comme indiqué sur la fiche descriptive » de 3/2 retiré : le code ne le vérifie pas
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Insistance de la cliente : équipe.
