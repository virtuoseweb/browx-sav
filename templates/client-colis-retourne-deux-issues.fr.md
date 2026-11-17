# Modèle client · Colis revenu : réexpédition ou remboursement (T55)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Colis non retiré, revenu chez Brow.X (e-mail 26).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous informons que votre colis concernant la commande n° {numero_commande} nous a été retourné à notre entrepôt, celui-ci n’ayant pas été récupéré dans le délai imparti.

Nous pouvons vous le réexpédier à la même adresse de livraison, pour {tarif_reexpedition}, ou procéder au remboursement de votre commande. En cas de remboursement, les frais de livraison initiaux ne seront pas remboursés, le service d’expédition ayant bien été effectué, sous réserve des dispositions légales applicables.

Merci de nous faire part de votre choix afin que nous puissions traiter votre demande rapidement.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée ; tarif_reexpedition : réglage selon le mode de livraison de la commande et le pays (5,99 € relais France, 7,99 € domicile France ; vide ailleurs : modèle non envoyé)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:tarifs_hors_france}` (reglage_partiel) : Les tarifs de réexpédition ou de complément hors de France, par pays et mode

## Conditions de fait

- Retour « Retournée au stock » lu pour cette commande
- Colis passé par l’état Futurlog 70 (disponible au point de retrait) avant son retour
- Aucun remboursement, aucune réexpédition déjà faits
- Aucun message de ce modèle déjà envoyé
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Aucun PR_TARD, REMBOURSEMENT_AU_RETOUR ni fiche de remboursement déjà émis pour la commande (la promesse déjà faite l’emporte : total payé)
- Passage par l’état 70 lu dans l’historique des états (releves_futurlog, à créer) ; sans historique, condition fausse

## Statut

`inactif_champ_non_lu` ; manques : GetReturns absent ; historique d’états (passage par 70) absent : store/etats-futurlog.ts garde le dernier état.
État après envoi : étape `attente_choix`, attente de `cliente`, relance `T72`. « Réexpédition » : facture puis REEXPEDITION_LIEN_PAIEMENT (inactif : équipe) ; « remboursement » : fiche (total moins port initial), clic, REMBOURSEMENT_EFFECTUE.
