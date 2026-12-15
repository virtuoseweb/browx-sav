# Modèle client · Livraison dans un pays : oui (T33)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 14 · Livraison par pays : zones, frais et délais.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 6 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Oui, nous livrons {A_RENSEIGNER:zone_livree}. Voici nos tarifs de livraison :
- France : 7,99 € à domicile avec signature, 9,95 € en express 24 à 48 h (hors week-end), 5,99 € en point relais Mondial Relay ; livraison offerte dès 130 € d’achat, à domicile comme en point relais.
- Belgique, Luxembourg, Allemagne, Pays-Bas et Portugal : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express, 5,99 € en point relais.
- Espagne : 9,95 € à domicile (offerte dès 130 €), 14,90 € en express, 5,99 € en point relais. Canaries et Baléares : 14,90 € (offerte dès 130 €), 17,90 € en express.
- Autres pays de l’Union européenne : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express.
- Suisse : 14,99 CHF à domicile (offerte dès 190 CHF), 37 € en express.
- Royaume-Uni : 15,90 £ à domicile, 19,90 £ en express.
- DOM-TOM : 25 € à domicile (Colissimo), 35 € en express.
- États-Unis : 34,90 € à domicile, 47,90 € en express.
- Émirats arabes unis et Arabie saoudite : 39,90 € à domicile.
- Autres pays : 29,90 € à domicile, 47,90 € en express.

Un numéro de suivi vous est transmis à l’expédition. Hors Union européenne, les frais de douane sont à la charge du destinataire.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:zone_livree}` (texte) : Le pays desservi, précédé de « en » ou « au », comme « en Belgique »
- `{A_RENSEIGNER:noms_reconnus_zone_livree}` (condition) : Les noms du pays à reconnaître dans le message d’une cliente

## Conditions de fait

- Aucun numéro de commande cité ni commande en cours ; aucun mot de douane, d'express ni de remboursement
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Le message demande seulement si ce pays est livré, nommé par un des noms renseignés ; prix ou délai demandés : équipe

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Idem.
