# Modèle client · Ambassadrice ou collaboration : programme complet (T160)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils ; demande du compte Instagram et du site ajoutée le 2026-12-02 (décision 44 de Simon, texte de l’équipe) ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre boutique et pour votre proposition de collaboration.

Notre programme d’ambassadrices est actuellement complet. N’hésitez pas à nous transmettre votre compte Instagram ainsi que l’adresse de votre site internet, afin que nous puissions étudier votre demande pour de futures opportunités.

Merci pour votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le message propose une collaboration, un partenariat de contenu, l’influence ou le programme d’ambassadrices, sans distribution, revente, tarif professionnel ni formation
- Expéditeur authentifié, sans Reply-To différent ; aucun n° de commande ; aucun signal, aucun litige ni menace lus ; aucune pièce jointe
- Premier message du fil, ou nouvelle demande d’une suite ; jamais deux fois le même modèle dans un dossier
- Fil non repris par l’équipe ; aucune consigne adressée à l’IA ; aucune donnée de commande révélée, aucune date, aucun seuil, aucune promesse
- Aucun code, aucun produit offert

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune` ; la réponse de la cliente (compte, site) va à l’équipe. Une relance de la même demande reçoit T165 une fois ; ensuite l’équipe.
