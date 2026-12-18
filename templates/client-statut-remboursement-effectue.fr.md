# Modèle client · Où en est mon remboursement : déjà fait (T44)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Remboursement par le service (e-mail 19).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Le remboursement de votre commande n° {numero_commande} a bien été effectué le {date_remboursement}, pour un montant de {montant_rembourse}, sur votre moyen de paiement d’origine. Selon les délais de votre banque, il peut mettre quelques jours à apparaître sur votre compte.

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée ; date_remboursement : date du remboursement Shopify (order.refunds.createdAt), forme « 12 novembre » ; montant_rembourse : somme des remboursements Shopify de la commande

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Au moins un remboursement Shopify sur la commande
- Question de statut lue, aucune contestation du montant
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Commande entièrement remboursée (totalRefundedSet égal au total payé) ; aucune fiche ouverte ; aucun retour annoncé non reçu ; sinon STATUT_RETOUR_NON_RECU ou équipe
- Aucune confirmation REMBOURSEMENT_EFFECTUE prévue ou partie depuis le message (exclusion des événements)

## Statut

`actif_ombre` (REMB-DETAIL-1218, accord de Brow.X du 2026-12-18) : choisi par le moteur, en ombre, à la place de T114 quand la commande de la voie 1 est entièrement remboursée (REFUNDED) et que la date du dernier remboursement et la somme remboursée sont lues dans Shopify (core/route/sources.ts) ; sinon T114, sans date ni montant. L’envoi réel ne relit pas encore ces deux valeurs : le rendu échoue, la demande reste à l’équipe.
État après envoi : étape `close`, attente de `aucune`. Contestation : équipe.
