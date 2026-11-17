# Modèle client · Dernière commande livrée (T74)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Étapes sans décision (58/2).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Après vérification, votre dernière commande, n° {numero_commande}, a bien été livrée. Vous pouvez en consulter les détails à l’aide de votre numéro de suivi.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {numero_commande} : commande Shopify ancrée, identité confirmée, forme #12345 (FORMATS, core/modeles.ts:163) ; commande la plus récente de l’adresse de l’expéditrice

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° cité ; commande la plus récente de l’adresse : Shopify FULFILLED et Futurlog 90, créée il y a plus de 30 jours (par défaut)
- Aucune autre commande de l’adresse depuis
- Aucun mot de remboursement (veto existant), aucun signal, premier message
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`. Insistance : équipe.
