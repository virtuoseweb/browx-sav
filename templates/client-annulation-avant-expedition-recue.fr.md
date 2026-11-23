# Modèle client · Annulation d’une commande pas encore partie : demande reçue (T112)

Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : texte écrit d’après la politique publiée de la boutique (droit de rétractation de 14 jours après réception, article inutilisé dans son emballage d’origine, frais de retour à la charge de la cliente, frais d’expédition initiaux non remboursés, remboursement après réception et contrôle du retour) et les pratiques de l’équipe ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts). Aucun montant remboursé, aucune date promise ; l’argent, l’annulation et le renvoi restent des actions préparées pour un clic de l’équipe.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Votre demande d’annulation de la commande n° {numero_commande} a bien été reçue. Votre commande n’est pas encore partie : notre équipe s’en occupe et revient vers vous pour vous confirmer son annulation.

Merci pour votre compréhension et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande ancrée par la voie 1 (source numero_commande_voie1), relu à l’envoi.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande ancrée par la voie 1 seule, état Futurlog 1, 25 ou 30 (tous les colis), aucune expédition Shopify
- Annulation ou rétractation lue, ou demande d’argent écrite ; aucun retour ni remboursement déjà fait
- L’annulation est préparée « à confirmer » par l’équipe ; une annulation ne rembourse jamais seule ; après l’envoi, la demande reste à l’équipe

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (réponse d’attente, MESSAGES_ATTENTE : la demande reste à l’équipe).
