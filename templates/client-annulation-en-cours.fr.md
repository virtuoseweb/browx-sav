# Modèle client · Annulation demandée au logisticien (T54)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Annulation d’une commande (e-mail 25).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Votre demande d’annulation de la commande n° {numero_commande} a bien été prise en compte. Votre commande étant en cours de préparation, nous la transmettons à notre service logistique afin de l’arrêter. Nous revenons vers vous dès que nous avons du nouveau.

Merci pour votre compréhension et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- État Futurlog 25 ou 30, aucun colis « Colisé », Shopify non expédiée
- Ticket d’annulation Futurlog créé dans la même décision
- Demande d’annulation de toute la commande, identité confirmée
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Gardes de T13 rejouées : vocabulaire fermé, aucune négation ni tournure conditionnelle, A = B, aucune autre demande
- Aussi à l’état 1 quand CancelOrder est refusé (entrepôt MPO/MPM, capacites-sav.md:181)

## Statut

`inactif_connecteur` ; manques : ticket F6 et orderCancel codés, clic fermé tant que la preuve « annulation sans remboursement » du lot 0 manque.
État après envoi : étape `reclamation_ouverte`, attente de `futurlog`. Sans relance (H10 c). Réponse Futurlog lue par une personne (FORMULES vide) : annulée → orderCancel, fiche, clic, ANNULATION_REMBOURSEE ; trop tard → T13.
