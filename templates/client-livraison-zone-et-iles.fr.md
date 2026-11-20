# Modèle client · Livraison dans un pays et ses îles (T76)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 14 · Zones de livraison.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous confirmons que nous livrons aussi bien {A_RENSEIGNER:zone_principale} que dans les îles {A_RENSEIGNER:nom_des_iles}.

Pour une livraison {A_RENSEIGNER:zone_principale}, le coût des frais de port est de {A_RENSEIGNER:tarif_livraison_zone}, sauf offre de livraison gratuite indiquée sur notre site, et les délais de livraison sont plus rapides.

Pour une livraison vers les îles {A_RENSEIGNER:nom_des_iles}, au moment de passer votre commande, vous devez sélectionner la région correspondante. Le coût de la livraison est de {A_RENSEIGNER:tarif_livraison_iles} et le délai de livraison estimé est de 5 à 10 jours ouvrés.

Nous restons à votre disposition si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:zone_principale}` (texte) : Le pays ou la région desservie, précédé de « en » ou « au », comme « en Espagne »
- `{A_RENSEIGNER:nom_des_iles}` (texte) : Le nom de l’archipel, tel qu’il se lit après « les îles »
- `{A_RENSEIGNER:tarif_livraison_zone}` (texte) : Les frais de livraison vers la zone, en euros, comme « 14,99 € » (montant : vérifié par l’équipe avant tout usage)
- `{A_RENSEIGNER:tarif_livraison_iles}` (texte) : Les frais de livraison vers les îles, en euros, comme « 25,00 € » (montant : vérifié par l’équipe avant tout usage)
- `{A_RENSEIGNER:noms_reconnus_zone_principale}` (condition) : Les noms de la zone, en français et dans la langue du pays, à reconnaître dans le message d’une cliente
- `{A_RENSEIGNER:noms_reconnus_iles}` (condition) : Les noms des îles et de leur région, à reconnaître dans le message d’une cliente

## Conditions de fait

- Le message cite la zone principale ou ses îles, reconnues par les seuls noms renseignés (aucun extracteur libre)
- Aucun n° de commande ni commande en cours de l’expéditrice (sinon flux de suivi, T11 ou T19)
- Aucun mot de douane (sinon T20), d’express ni de remboursement
- Montants en valeurs à renseigner (décision V-T76, 2026-11-19) : les 9,95 € et 14,90 € donnés par l’équipe le 2026-11-12 (21/2) ne figuraient plus dans la politique de livraison publique ; délai écrit tel que l’équipe l’a donné
- Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Tout nouveau message repart dans le moteur.
