# Modèle client · Facture à refaire : demande prise en compte (T93)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous avons bien pris en compte votre demande de facture pour la commande n° {numero_commande}. Nous établissons la facture mise à jour et vous l’envoyons dès qu’elle est prête.

Belle journée à vous !

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande ancrée (voie 1), relu à l’envoi.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande ancrée par la voie 1
- Le message demande une facture et porte un n° de TVA ou de SIRET (booléen lu, la valeur n’est jamais gardée)
- Premier message du fil, aucun remboursement, aucun signal
- Après l’envoi, la demande reste à l’équipe (exception d’attente) : elle refait la facture et la joint

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (réponse d’attente, MESSAGES_ATTENTE : la demande reste à l’équipe).
