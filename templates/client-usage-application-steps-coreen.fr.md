# Modèle client · Usage : étapes du rehaussement coréen (T82)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : FAQ d’usage.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

C’est l’une des spécificités du rehaussement de cils coréen : la step 1 et la step 2 s’appliquent sur l’ensemble du cil, de la racine jusqu’aux pointes.

N’hésitez pas à revenir vers nous si vous avez la moindre question complémentaire.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:produit_rehaussement_coreen}` (condition) : Les produits du catalogue de la gamme rehaussement de cils coréen

## Conditions de fait

- Question sur l’endroit où appliquer les steps 1 et 2 (vocabulaire fermé : racine, pointe, longueur, tout le cil)
- Commande trouvée, identité confirmée, le produit renseigné figure dans la commande ET est nommé dans le message (danger : temps de pose d’un autre produit)
- Aucun mot de défaut d’usage, de réaction ni de santé
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Au plus une réponse du service déjà envoyée dans le fil, et c’était FAQ_USAGE_VIDEO (cas 53/3)

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Message suivant : LIMITE_SUIVI_TECHNIQUE une fois, puis équipe.
