# Modèle client · Revendeur, tarif professionnel ou achat en gros : prix déjà professionnels (T161)

Catalogue NEGO-1201 (2026-12-01), décisions 17 et 25 de Simon (`docs/decisions-delegation.md`, « Décisions de Simon du 2026-12-01 (soir) ») : texte écrit d’après la pratique de l’équipe relevée sur 39 fils, tel quel ; code du routeur, ombre seule (`MODELES_OMBRE_SEULE`), modifiable par l’équipe dans l’application.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fils 11 et 25 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci de l’intérêt que vous portez à notre boutique Brow.X Professionnel et aux marques que nous proposons.

Nous proposons des produits dédiés à la revente dans vos salons, afin que vous puissiez offrir à vos clientes des produits complémentaires : soins après un lash lift coréen ou un brow lift, gel fixateur pour sourcils. Nous vous invitons à vous rendre sur cette section de notre site : https://browxprofessionnel.com/collections/a-la-revente

Ajoutez des produits de qualité à revendre sur votre site ou dans votre institut : des produits testés et validés par des professionnelles du monde entier.

Vous souhaitez redistribuer nos produits ? Voici nos conditions :
- Gammes ouvertes à la redistribution : Brow.X Professionnel et PURE K uniquement.
- Minimum de commande : 1 000 €.
- Un numéro de SIREN actif et un numéro de TVA.

Si c’est votre cas, répondez à cet e-mail avec votre compte Instagram et l’adresse de votre site internet : nous étudierons votre demande.

Belle journée,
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
- Aucun pourcentage, aucun prix négocié. Seuil cité : 1 000 € de minimum pour la redistribution (Brow.X, décembre 2026, redit le 2026-12-28 ; `REVENDEURS-1228`)

## Statut

`actif_ombre`.
État après envoi : étape `attente_information`, attente de `cliente`. Aucune relance. Toute réponse (produits et quantités) va à l’équipe.
