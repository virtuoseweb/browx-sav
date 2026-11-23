# Modèle client · Demande d’argent ou de retour transmise à l’équipe (T111)

Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : texte écrit d’après la politique publiée de la boutique (droit de rétractation de 14 jours après réception, article inutilisé dans son emballage d’origine, frais de retour à la charge de la cliente, frais d’expédition initiaux non remboursés, remboursement après réception et contrôle du retour) et les pratiques de l’équipe ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts). Aucun montant remboursé, aucune date promise ; l’argent, l’annulation et le renvoi restent des actions préparées pour un clic de l’équipe.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Votre demande concernant votre commande n° {numero_commande} a bien été transmise à notre équipe, qui l’examine et revient vers vous dès que possible.

Merci pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande ancrée par la voie 1 (source numero_commande_voie1), relu à l’envoi.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande ancrée par la voie 1 seule, relue, non annulée
- Demande de remboursement, d’avoir ou de geste écrite, ou rétractation, annulation ou suivi d’un retour lu
- Après l’envoi, la demande reste à l’équipe (réponse d’attente, MESSAGES_ATTENTE) ; une fiche de remboursement « sans règle » est préparée pour son clic

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (réponse d’attente, MESSAGES_ATTENTE : la demande reste à l’équipe).
