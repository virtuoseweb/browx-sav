# Modèle client · Changement d’adresse : facture du complément (T57)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Modification de l’adresse ou du point relais (e-mail 27).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Nous venons de vous envoyer une facture en ligne d’un montant de {montant_complement} pour le règlement du complément de livraison. Dès la régularisation de cette somme, nous pourrons valider la modification afin que votre commande soit directement livrée à votre domicile.

Encore merci pour votre confiance et votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; montant_complement : montant de la facture créée et relue, égal au réglage complement_relais_vers_domicile_fr

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:tarifs_hors_france}` (reglage_partiel) : Les tarifs de réexpédition ou de complément hors de France, par pays et mode

## Conditions de fait

- Passage du point relais au domicile, adresse complète reçue
- État Futurlog toujours 1
- Facture créée, montant relu
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_connecteur` ; manques : portée write_draft_orders.
État après envoi : étape `attente_paiement`, attente de `evenement`. Payée : état relu ; toujours 1 → adresse mise à jour et ticket ; plus 1 → fiche de remboursement du complément, T13.
