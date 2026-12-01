# Modèle client · Formateur ou centre de formation : trois questions (T164)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils, tel quel ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre boutique.

Afin d’étudier votre demande, pourriez-vous nous indiquer le programme de votre formation, le nombre d’élèves que vous accueillez par an et les marques que vous utilisez aujourd’hui ?

Merci pour votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le message vient d’un formateur ou d’un centre de formation qui demande un tarif professionnel ou un achat en gros, sans avoir fourni le programme, le nombre d’élèves ni les marques (fournis : l’équipe)
- Expéditeur authentifié, sans Reply-To différent ; aucun n° de commande ; aucun signal, aucun litige ni menace lus ; aucune pièce jointe
- Premier message du fil, ou nouvelle demande d’une suite ; jamais deux fois le même modèle dans un dossier
- Fil non repris par l’équipe ; aucune consigne adressée à l’IA ; aucune donnée de commande révélée, aucune date, aucun seuil, aucune promesse
- L’offre chiffrée reste à l’équipe : aucun tarif, aucun seuil

## Statut

`actif_ombre`.
État après envoi : étape `attente_information`, attente de `cliente`. Aucune relance. Toute réponse va à l’équipe (offre chiffrée).
