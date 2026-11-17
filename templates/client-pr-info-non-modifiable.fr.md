# Modèle client · Point relais non modifiable (T59)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Modification de l’adresse ou du point relais (e-mail 27).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Il n’est plus possible pour nous de modifier le point relais de notre côté. Votre commande n° {numero_commande} sera livrée au point relais indiqué dans l’e-mail d’expédition.

Si ce point relais devait effectivement être fermé, Mondial Relay prendra directement contact avec vous afin que vous puissiez en sélectionner un nouveau.

Nous vous remercions pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- État Futurlog 25 ou 30
- Livraison en point relais Mondial Relay
- Demande d’un autre point relais

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`. 
