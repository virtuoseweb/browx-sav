# Modèle client · Où en est mon remboursement : commande remboursée (T114)

Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : texte écrit d’après la politique publiée de la boutique (droit de rétractation de 14 jours après réception, article inutilisé dans son emballage d’origine, frais de retour à la charge de la cliente, frais d’expédition initiaux non remboursés, remboursement après réception et contrôle du retour) et les pratiques de l’équipe ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts). Aucun montant remboursé, aucune date promise ; l’argent, l’annulation et le renvoi restent des actions préparées pour un clic de l’équipe.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Le remboursement de votre commande n° {numero_commande} a bien été effectué de notre côté, sur le moyen de paiement utilisé lors de l’achat. Il apparaît ensuite sur votre compte selon les délais de votre banque, en général dans les 5 à 10 jours ouvrés.

Nous restons à votre disposition pour toute question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande ancrée par la voie 1 (source numero_commande_voie1), relu à l’envoi.

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : aucun. Délai indicatif de 5 à 10 jours ouvrés, celui de la page publique des retours (docs/flux-retractation.md §2), jamais une date promise ; modifiable dans l’application.

## Conditions de fait

- Commande ancrée par la voie 1 seule, relue, non annulée
- Remboursement lu dans Shopify et statut financier « remboursée » (REFUNDED) : commande entièrement remboursée
- Suivi d’un retour ou d’un remboursement, rétractation, annulation, ou demande d’argent écrite ; aucune date ni aucun montant écrit (délai bancaire indicatif seulement)

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
