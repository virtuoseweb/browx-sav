# Modèle client · Adresse de livraison modifiée (T198)

REPONSES-GESTES-1225 (2026-12-25) : réponse type d’une action faite par une personne, proposée dans « À confirmer » ; à relire par Brow.X, modifiable par l’équipe dans l’application. Aucun chemin automatique : ni le routeur, ni le moteur, ni une relance ne l’envoient. Sujet : Changement d’adresse.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Votre changement de livraison est bien pris en compte pour votre commande n° {numero_commande}.

Vous recevrez un numéro de suivi dès que votre colis partira.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : absent, « Bonjour, ». L’adresse n’est jamais écrite dans la réponse.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Changement d’adresse ou de point relais fait par une personne, dans Shopify et chez Futurlog
- Envoi par une personne de l’équipe ; aucune date

## Statut

`feu_vert` (une personne décide de l’envoi), à relire par Brow.X.
État après envoi : étape `close`, attente de `aucune`.
