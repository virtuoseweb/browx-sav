# Modèle client · Colis perdu : réexpédition ou remboursement (T67)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Réponse de Futurlog à une réclamation (fin de l’attente).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous revenons vers vous concernant votre commande n° {numero_commande}.

Notre logisticien nous a confirmé la perte de votre colis par le transporteur. Nous en sommes sincèrement désolés.

Nous pouvons vous proposer la réexpédition de votre commande dans les meilleurs délais, ou le remboursement intégral de votre commande. Merci de nous indiquer la solution que vous préférez.

Nous vous remercions pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

prenom : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée par l’extracteur strict (R5), identité confirmée par la voie 1, 2 ou 3, forme #12345.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- ticket F1 ou F3 en base pour la commande
- perte marquée dans la fiche par une personne de l’équipe (auteur et horodatage enregistrés)
- commande ni remboursée, ni remplacée, ni annulée (relu dans Shopify juste avant l’envoi)
- aucune question déjà en attente dans le dossier
- fil non repris par l’équipe
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Branche « réexpédition » : renvoi_apres_perte vide par défaut, donc fiche à l’équipe ; renseigné : état Futurlog différent de 90 et aucun retour en stock, relus juste avant la création

## Statut

`feu_vert` ; manques : qualification « perte confirmée » (un clic, application).
État après envoi : étape `attente_choix`, attente de `cliente`, relance `T72`. « Remboursement » : fiche (total payé), clic, REMBOURSEMENT_EFFECTUE ; « réexpédition » : fiche à l’équipe tant que renvoi_apres_perte est vide.
