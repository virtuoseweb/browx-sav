# Modèle client · Deux retours : un reçu, un autre attendu (T191)

REPONSES-TYPES-1223 (2026-12-23) : texte écrit à partir des demandes laissées à l’équipe, pas par Brow.X ; à relire par Brow.X, modifiable par l’équipe dans l’application. Aucun chemin automatique : ni le routeur, ni le moteur, ni une relance ne l’envoient. Sujet : Deux colis de retour, un seul arrivé.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Un de vos colis de retour est bien arrivé à notre entrepôt, l’autre n’est pas encore arrivé.

Le remboursement se fait après la réception et le contrôle des produits.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu après contrôle d’identité ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Deux colis de retour annoncés, un seul arrivé à l’entrepôt, vérifié par l’équipe (dossier d’origine 468)
- Aucune date ni aucun montant
- Envoi par une personne de l’équipe ; la demande reste à l’équipe

## Statut

`feu_vert` (une personne décide de l’envoi), à relire par Brow.X.
État après envoi : étape `equipe`, attente de `equipe`.
