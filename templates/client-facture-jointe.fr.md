# Modèle client · Facture en pièce jointe (T197)

REPONSES-GESTES-1225 (2026-12-25) : réponse type d’une action faite par une personne, proposée dans « À confirmer » ; à relire par Brow.X, modifiable par l’équipe dans l’application. Aucun chemin automatique : ni le routeur, ni le moteur, ni une relance ne l’envoient. Sujet : Facture.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Vous trouverez en pièce jointe la facture de votre commande n° {numero_commande}.

N’hésitez pas à nous écrire si une information est à corriger.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : absent, « Bonjour, ». La facture est fabriquée au moment de l’envoi, depuis Shopify.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- La facture est cochée dans « Joindre une facture, une attestation ou un document »
- Envoi par une personne de l’équipe

## Statut

`feu_vert` (une personne décide de l’envoi), à relire par Brow.X.
État après envoi : étape `close`, attente de `aucune`.
