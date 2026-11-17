# Modèle client · Produit endommagé remboursé (T63)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Produit endommagé.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous sommes navrés pour ce désagrément concernant le produit endommagé de votre commande n° {numero_commande}.

Nous avons procédé au remboursement du produit, soit un montant de {montant_rembourse}. Le virement devrait apparaître sur votre compte bancaire d’ici quelques jours, selon les délais de votre banque.

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée ; {montant_rembourse} : différence entre totalRefundedSet relu après le clic et la valeur gardée à la création de la fiche (connectors/shopify.ts:241, champ déjà lu), jamais le total ni le montant proposé

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande livrée (état 90)
- Photo du dommage reçue et jointe à la fiche
- Remboursement créé au clic et relu
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche
- Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe

## Statut

`feu_vert` ; manques : fiche de feu vert (application).
État après envoi : étape `close`, attente de `evenement`. 
