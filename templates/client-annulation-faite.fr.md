# Modèle client · Commande annulée (T199)

REPONSES-GESTES-1225 (2026-12-25) : réponse type d’une action faite par une personne, proposée dans « À confirmer » ; à relire par Brow.X, modifiable par l’équipe dans l’application. Aucun chemin automatique : ni le routeur, ni le moteur, ni une relance ne l’envoient. Sujet : Annulation d’une commande.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Votre commande n° {numero_commande} est bien annulée : elle ne sera pas expédiée.

Nous vous écrirons dès que votre remboursement sera fait.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : absent, « Bonjour, ». Le remboursement est confirmé à part, une fois relu dans Shopify.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande annulée par une personne, dans Shopify et chez Futurlog
- Aucun montant ni remboursement annoncé comme fait : « Remboursement effectué » le confirme ensuite
- Envoi par une personne de l’équipe

## Statut

`feu_vert` (une personne décide de l’envoi), à relire par Brow.X.
État après envoi : étape `attente_feu_vert`, attente de `equipe`.
