# Modèle client · Annulation remboursée (T53)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Annulation d’une commande (e-mail 25).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Votre demande a bien été prise en compte. Votre commande n° {numero_commande} a été annulée et remboursée, pour un montant de {montant_rembourse}. Vous recevrez le remboursement dans quelques jours sur votre moyen de paiement d’origine.

Nous vous remercions pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée ; {montant_rembourse} : différence entre totalRefundedSet relu après le clic et la valeur gardée à la création de la fiche (connectors/shopify.ts:241, champ déjà lu), jamais le total ni le montant proposé

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande annulée dans Shopify et chez Futurlog (relu)
- Remboursement créé au clic et relu
- Aucune confirmation déjà envoyée
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche
- Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe
- Gardes de T13 rejouées (vocabulaire fermé, aucune négation ni condition, A = B)

## Statut

`inactif_connecteur` ; manques : orderCancel codé, fermé tant que la preuve « annulation sans remboursement » du lot 0 manque ; jamais planifiée par l’exécuteur : montrée sur la fiche de remboursement née de l’annulation (suite H12-T53-PLANIFICATION).
État après envoi : étape `close`, attente de `evenement`. 
