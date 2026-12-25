# Modèle client · Renvoi du produit annoncé (T196)

REPONSES-GESTES-1225 (2026-12-25) : réponse type d’une action faite par une personne, proposée dans « À confirmer » ; à relire par Brow.X, modifiable par l’équipe dans l’application. Aucun chemin automatique : ni le routeur, ni le moteur, ni une relance ne l’envoient. Sujet : Renvoi.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous renvoyons le produit concerné, entièrement à nos frais. Il est encore disponible.

Vous recevrez bientôt un numéro de suivi pour ce renvoi.

Nous sommes sincèrement désolés pour ce désagrément.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : absent, « Bonjour, ». Texte repris d’une réponse écrite par l’équipe Brow.X (réunion du 23 décembre 2026).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le renvoi est décidé par une personne et le produit est disponible
- Envoi par une personne de l’équipe ; aucune date

## Statut

`feu_vert` (une personne décide de l’envoi), à relire par Brow.X.
État après envoi : étape `attente_expedition`, attente de `evenement`.
