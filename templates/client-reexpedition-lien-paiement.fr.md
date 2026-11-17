# Modèle client · Réexpédition : lien de paiement (T56)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Colis non retiré, revenu chez Brow.X (e-mail 26).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Le lien de paiement pour la réexpédition de votre commande n° {numero_commande} ({tarif_reexpedition}) vous a été envoyé.

Dès le règlement effectué, nous procéderons à l’envoi de votre colis.

Belle journée à vous et merci pour votre confiance,

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée ; tarif_reexpedition : montant de la facture créée, relu, égal au réglage

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Facture créée et envoyée par Shopify, montant relu égal au tarif
- Choix « réexpédition » cité par la cliente
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_connecteur` ; manques : portée write_draft_orders ; orderCreate.
État après envoi : étape `attente_paiement`, attente de `evenement`. Payée : commande de réexpédition (produits d’origine, 0 €) puis RENVOI_EXPEDIE.
