# Modèle client · Facture au nom d’une société : informations demandées (T92)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Afin d’établir une facture conforme pour votre commande n° {numero_commande}, pourriez-vous nous indiquer, en un seul message, le nom de votre société, son adresse de facturation et, le cas échéant, son numéro d’identification fiscale intracommunautaire ?

Nous revenons vers vous dès que votre facture est prête.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande ancrée (voie 1), relu à l’envoi.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande ancrée par la voie 1
- Le message demande une facture au nom d’une société, avec TVA, raison sociale ou correction, sans n° de TVA écrit
- Premier message du fil, aucun remboursement, aucun signal

## Statut

`actif_ombre`.
État après envoi : étape `attente_information`, attente de `cliente`.
