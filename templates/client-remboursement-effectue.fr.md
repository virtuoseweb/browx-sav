# Modèle client · Remboursement effectué (T41)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Remboursement par le service (e-mail 19).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre patience.

Nous avons bien procédé au remboursement {objet_remboursement}, soit un montant de {montant_rembourse}. Il devrait apparaître d’ici quelques jours sur votre moyen de paiement d’origine, selon les délais de votre banque.

Encore merci pour votre confiance et belle journée à vous,

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; objet_remboursement : phrase fixe choisie par le code selon la règle de la fiche (« de votre commande n° #12345 », « de la différence de prix sur votre commande n° #12345 », « de l’article manquant de votre commande n° #12345 »), jamais par l’IA ; {montant_rembourse} : différence entre totalRefundedSet relu après le clic et la valeur gardée à la création de la fiche (connectors/shopify.ts:241, champ déjà lu), jamais le total ni le montant proposé

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Remboursement créé dans Shopify par le clic d’une personne, relu (order.refunds)
- Montant relu supérieur à 0 et au plus égal au total payé
- Aucune confirmation déjà envoyée pour ce remboursement
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche
- Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe

## Statut

`feu_vert` ; manques : fiche de feu vert (application).
État après envoi : étape `close`, attente de `evenement`. Si un renvoi reste en cours : attente_expedition.
