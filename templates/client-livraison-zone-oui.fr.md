# Modèle client · Livraison dans un pays : oui (T33)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 14 · Livraison par pays : zones, frais et délais.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Oui, nous livrons {A_RENSEIGNER:zone_livree}.

Nous restons à votre disposition si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:zone_livree}` (texte) : Le pays desservi, précédé de « en » ou « au », comme « en Belgique »
- `{A_RENSEIGNER:noms_reconnus_zone_livree}` (condition) : Les noms du pays à reconnaître dans le message d’une cliente

## Conditions de fait

- Aucun numéro de commande cité ni commande en cours ; aucun mot de douane, d'express ni de remboursement
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Le message demande seulement si ce pays est livré, nommé par un des noms renseignés ; prix ou délai demandés : équipe

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Idem.
