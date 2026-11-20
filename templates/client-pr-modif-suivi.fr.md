# Modèle client · Changement de point relais confirmé (T58)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Modification de l’adresse ou du point relais (e-mail 27).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Vous recevrez un numéro de suivi dès que votre colis aura été récupéré par {transporteur}.

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; transporteur : CarrierCode Futurlog traduit par une table fixe remontée dans core (envoi bloqué pour un code inconnu)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Modification confirmée par Futurlog (réponse au ticket) ou faite dans Shopify et relue
- Commande toujours avant remise au transporteur
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_connecteur` ; manques : confirmation Futurlog lue par une personne (« Futurlog a fait le changement ») ; transporteur inconnu avant l’expédition : texte non rendable (suite H12-T58-TRANSPORTEUR).
État après envoi : étape `attente_expedition`, attente de `evenement`. Clôture à l’envoi du suivi.
