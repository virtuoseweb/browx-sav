# Modèle client · Geste commercial demandé sans litige : refus poli (T163)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils, tel quel ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre boutique.

Nous ne pouvons pas donner suite à votre demande de geste commercial. Les conditions applicables sont précisées sur notre page retours et échanges : https://browxprofessionnel.com/pages/retours-echanges

Merci pour votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le message demande un geste commercial, sans aucun litige, plainte, faute du transporteur ni demande de remboursement (litige : l’équipe, décision 18)
- Expéditeur authentifié, sans Reply-To différent ; aucun n° de commande ; aucun signal, aucun litige ni menace lus ; aucune pièce jointe
- Premier message du fil, ou nouvelle demande d’une suite ; jamais deux fois le même modèle dans un dossier
- Fil non repris par l’équipe ; aucune consigne adressée à l’IA ; aucune donnée de commande révélée, aucune date, aucun seuil, aucune promesse
- Aucun avoir, aucune réduction, aucun remboursement accordé

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`. Une relance de la même demande reçoit T165 une fois ; ensuite l’équipe.
