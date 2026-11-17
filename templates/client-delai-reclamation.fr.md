# Modèle client · Où en est ma réclamation (T66)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Cliente qui demande où en est sa réclamation ouverte.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Concernant votre réclamation relative à la commande n° {numero_commande}, nous avons plusieurs parties à contacter dans le cadre de cette procédure ({interlocuteurs}), ce qui implique des délais d’analyse.

Nous faisons le maximum pour faire avancer le dossier au plus vite et nous reviendrons vers vous dès que nous aurons des éléments de réponse.

Nous vous remercions pour votre patience et votre compréhension.

L’équipe Brow.X Professionnel ✨
```

## Variables

prenom : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée par l’extracteur strict (R5), identité confirmée par la voie 1, 2 ou 3, forme #12345 ; interlocuteurs : type du ticket ouvert en base locale, liste fermée : « notre logisticien et le transporteur » (F1, F3) ou « notre logisticien » (F2).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- ticket F1, F2 ou F3 au statut créé en base pour la commande ancrée du dossier
- aucun mail de fond de Futurlog lu depuis la création du ticket
- identité confirmée et commande ancrée
- A et B lisent une demande d’avancement ou de délai, sans demande nouvelle d’annulation, de renvoi ni de remboursement immédiat
- DELAI_RECLAMATION jamais envoyé dans ce dossier
- aucun signal santé, menace ni consigne d’IA
- fil non repris par l’équipe

## Statut

`actif_ombre`.
État après envoi : étape `reclamation_ouverte`, attente de `futurlog`. Seconde question de la cliente sur le même sujet : équipe.
