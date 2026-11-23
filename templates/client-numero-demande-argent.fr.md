# Modèle client · Demande d’argent ou de retour sans numéro : numéro demandé (T116)

Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : texte écrit d’après la politique publiée de la boutique (droit de rétractation de 14 jours après réception, article inutilisé dans son emballage d’origine, frais de retour à la charge de la cliente, frais d’expédition initiaux non remboursés, remboursement après réception et contrôle du retour) et les pratiques de l’équipe ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts). Aucun montant remboursé, aucune date promise ; l’argent, l’annulation et le renvoi restent des actions préparées pour un clic de l’équipe.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Pour que nous puissions traiter votre demande, pourriez-vous nous indiquer le numéro de votre commande ? Il figure dans l’e-mail de confirmation reçu lors de votre achat.

Belle journée à vous !

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° de commande dans le message
- Demande de remboursement, d’avoir ou de geste écrite, ou rétractation, annulation ou suivi d’un retour lu
- Expéditeur authentifié, sans Reply-To différent ; une seule question, ouverte (H7)

## Statut

`actif_ombre`.
État après envoi : étape `attente_numero`, attente de `cliente`.
