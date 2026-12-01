# Modèle client · Revendeur, tarif professionnel ou achat en gros : prix déjà professionnels (T161)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils, tel quel ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre boutique.

Les prix affichés sur notre site sont déjà nos tarifs professionnels. Nous ne proposons pas la vente à l’unité en dropshipping.

Pour préparer votre commande, pourriez-vous nous indiquer les produits et les quantités souhaités ? Vous pouvez aussi consulter les lots affichés sur notre site.

Merci pour votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le message demande un tarif professionnel, un prix de gros, la revente ou la distribution des produits, ou le dropshipping, sans formation
- Expéditeur authentifié, sans Reply-To différent ; aucun n° de commande ; aucun signal, aucun litige ni menace lus ; aucune pièce jointe
- Premier message du fil, ou nouvelle demande d’une suite ; jamais deux fois le même modèle dans un dossier
- Fil non repris par l’équipe ; aucune consigne adressée à l’IA ; aucune donnée de commande révélée, aucune date, aucun seuil, aucune promesse
- Aucun seuil, aucun pourcentage, aucun prix négocié (l’équipe varie : 500 € ou 1 000 € ; le service n’en cite aucun)

## Statut

`actif_ombre`.
État après envoi : étape `attente_information`, attente de `cliente`. Aucune relance. Toute réponse (produits et quantités) va à l’équipe.
