# Modèle client · Où en est mon remboursement : retour pas encore reçu (T45)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Remboursement par le service (e-mail 19).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Votre retour concernant la commande n° {numero_commande} n’est pas encore arrivé dans notre entrepôt. Le remboursement sera effectué après sa réception et la vérification de son état. Nous revenons vers vous dès que nous avons du nouveau.

Merci pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Retour annoncé dans GetReturns, pas encore « Retournée au stock »
- Aucun remboursement sur la commande
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_champ_non_lu` ; manques : GetReturns absent de connectors/.
État après envoi : étape `attente_retour_colis`, attente de `evenement`. Aucune échéance : le retour attendu reste suivi, avec son ancienneté dans l’application et au rapport (H10 c).
