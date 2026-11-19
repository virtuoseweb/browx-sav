# Modèle client · Accès à une formation achetée (T34)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 15 · Accès à une formation ou à un contenu numérique acheté.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci d’avoir contacté Brow.X Professionnel.

Voici le lien pour accéder à votre formation {nom_formation} : {A_RENSEIGNER:lien_formation}

N’hésitez pas à nous contacter si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {nom_formation} : libellé de la ligne de commande Shopify (jobs/entree.ts:873) du produit renseigné ci-dessous

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:lien_formation}` (texte) : Adresse https d’accès à la formation, la même pour toutes les acheteuses
- `{A_RENSEIGNER:produit_formation}` (condition) : Le produit du catalogue Shopify qui correspond à cette formation

## Conditions de fait

- Commande trouvée à l'adresse de l'expéditrice (emailIdentique vrai), non annulée, sans remboursement
- Statut financier de la commande : payée (displayFinancialStatus lu depuis le lot D : PAID, PARTIALLY_REFUNDED ou REFUNDED ; illisible, la condition vaut faux)
- Le message parle de l'accès à une formation déjà achetée
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Exactement une ligne de commande porte le produit renseigné dans produit_formation

## Statut

`pret_valeur_a_renseigner` ; aucun manque (statut financier lu depuis le lot D).
État après envoi : étape `close`, attente de `aucune`. Une cliente qui réécrit après l’envoi va à l’équipe.
