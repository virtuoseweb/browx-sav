# Modèle client · Pas de suivi technique par e-mail (T84)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Suivi technique (dossiers 33, 53, 16).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Notre service client n’a pas vocation à dispenser un suivi technique ou une formation quotidienne. Pour des raisons de sécurité, nous ne pouvons pas transmettre des formations complètes par e-mail, cela n’étant pas suffisant pour garantir un apprentissage adéquat.

Pour vous accompagner au mieux, nous vous recommandons de suivre une formation continue dédiée à cette technique.

Nous restons à votre disposition pour toute question relative à vos commandes.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le service a déjà envoyé dans ce fil un modèle de conseil ou d’usage (CONSEIL_*, FAQ_USAGE_VIDEO, USAGE_*), et la cliente pose une nouvelle question de technique (A et B d’accord)
- Aucune pièce jointe (16/3 : photo d’une tierce personne, équipe)
- Aucun mot de défaut, de réaction, de santé, de remboursement ni de commande
- Jamais envoyé dans ce dossier
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`. Message suivant sur le même sujet : équipe.
