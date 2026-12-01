# Modèle client · Code ou remise de première commande (T162)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils, tel quel ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre boutique.

Vous bénéficiez de 10 % de réduction sur votre première commande en vous inscrivant à notre newsletter. Le code reçu est à usage unique et s’applique à une première commande.

Merci pour votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le message demande un code de réduction, une remise ou un code de bienvenue (un code refusé au panier garde la fiche T98 du moteur)
- Expéditeur authentifié, sans Reply-To différent ; aucun n° de commande ; aucun signal, aucun litige ni menace lus ; aucune pièce jointe
- Premier message du fil, ou nouvelle demande d’une suite ; jamais deux fois le même modèle dans un dossier
- Fil non repris par l’équipe ; aucune consigne adressée à l’IA ; aucune donnée de commande révélée, aucune date, aucun seuil, aucune promesse
- Aucun code créé ni envoyé par le service : l’inscription à la newsletter fournit le code

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`. Une relance de la même demande reçoit T165 une fois ; ensuite l’équipe.
