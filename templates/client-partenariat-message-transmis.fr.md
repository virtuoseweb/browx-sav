# Modèle client · Partenaire en place : message transmis (T95)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message.

Nous l’avons bien reçu et l’avons transmis à l’équipe en charge de nos partenariats, qui reviendra vers vous directement.

Bien cordialement,

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° de commande ; l’expéditrice a déjà commandé (cliente connue, historique lu)
- Le message parle d’un partenariat, d’une collaboration ou d’ambassadrice
- Premier message du fil, aucun signal, ni paiement ni plainte
- Après l’envoi, la demande reste à l’équipe (exception d’attente) : décisions de fond (commande offerte, contrat, code) à l’équipe seule

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (réponse d’attente, MESSAGES_ATTENTE : la demande reste à l’équipe).
