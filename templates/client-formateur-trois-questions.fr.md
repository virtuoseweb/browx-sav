# Modèle client · Formateur ou centre de formation : trois questions (T164)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils, tel quel ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 12 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message et pour votre projet de collaboration, qui nous intéresse.

Nous pouvons vous proposer une grille tarifaire grossiste, à partir d’un minimum d’achats. Cela peut être intéressant dans le cadre de la création de kits pour vos formations et masterclass, pour votre academy, ou si vous avez une chaîne de salons.

Pour étudier votre demande, pourriez-vous nous transmettre :
- le programme de vos formations cils et sourcils ;
- le nombre d’élèves accueillies par mois et par an ;
- les marques avec lesquelles vous formez aujourd’hui.

Belle journée,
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
