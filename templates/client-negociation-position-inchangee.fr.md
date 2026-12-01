# Modèle client · Négociation commerciale : réponse de suite, position inchangée (T165)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils, tel quel ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre nouveau message.

Nous vous confirmons la réponse que nous vous avons déjà apportée : notre position reste inchangée.

Merci pour votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- La cliente relance une demande commerciale déjà traitée par T160, T161, T162 ou T163 (suite typée relance ou nouvelle demande)
- Expéditeur authentifié, sans Reply-To différent ; aucun n° de commande ; aucun signal, aucun litige ni menace lus ; aucune pièce jointe
- Premier message du fil, ou nouvelle demande d’une suite ; jamais deux fois le même modèle dans un dossier
- Fil non repris par l’équipe ; aucune consigne adressée à l’IA ; aucune donnée de commande révélée, aucune date, aucun seuil, aucune promesse
- Rappel poli de la même position, rien de concédé ; une seule fois par dossier, la relance suivante va à l’équipe

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
