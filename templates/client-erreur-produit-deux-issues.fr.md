# Modèle client · Erreur de produit : garder ou renvoyer (T61)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Erreur de produit : garder ou renvoyer.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous sommes désolés pour cet incident. Il semblerait qu’une erreur soit survenue lors de la préparation de votre commande n° {numero_commande}.

Nous pouvons vous proposer deux solutions : garder le produit reçu, et nous vous rembourserons la différence avec le produit initialement commandé, ou nous renvoyer le produit envoyé par erreur ; nous vous transmettrons alors un bordereau d’expédition pour ce retour, puis nous vous renverrons le produit que vous aviez commandé initialement.

Merci de nous indiquer l’option que vous préférez.

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Erreur établie : écart ParcelLines ou accord de Futurlog sur le ticket F2
- Différence de prix strictement positive
- Aucun remboursement ni renvoi déjà fait
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Substitution calculée sur les lignes (une ligne commandée en moins ET une ligne non commandée en plus), ou qualification « erreur reconnue par Futurlog »
- Question fermée « garder ou renvoyer » levée par H7 (choix entre deux issues) et H9

## Statut

`inactif_champ_non_lu` ; manques : lineItems.discountedTotalSet lu en somme seulement (lot D) : différence de prix par ligne non calculée ; substitution calculée sur les lignes, pas sur le booléen ecartLignes.
État après envoi : étape `attente_choix`, attente de `cliente`, relance `T72`. « Garder » : fiche de la différence, clic, REMBOURSEMENT_EFFECTUE ; « renvoyer » : ERREUR_PRODUIT_BORDEREAU (inactif : équipe).
