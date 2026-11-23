# Modèle client · Avant achat : frais et délai de livraison (T91)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Voici nos frais de livraison : en France métropolitaine, 7,99 € à domicile, 5,99 € en point relais Mondial Relay et 9,99 € en express à domicile ; dans l’Union européenne, 14,99 € ; en Suisse, 13,99 CHF ; au Royaume-Uni, 15,90 GBP ; à l’international et en outre-mer, 25 €. La livraison est offerte dès 130 € d’achat en France métropolitaine et dans l’Union européenne, et dès 150 CHF en Suisse.

Le délai dépend du transporteur et du mode choisis : [à personnaliser : délai indicatif de livraison par zone]. Le détail de la livraison est affiché à l’étape du paiement.

Pour une livraison hors de l’Union européenne, des frais de douane peuvent rester à la charge du destinataire.

Nous restons à votre disposition si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « délai indicatif de livraison par zone ».

## Conditions de fait

- Aucun n° ni commande de l’expéditrice avant le message (historique lu)
- Le message parle de livraison, de frais de port ou de délai, sans mot de douane
- Premier message du fil, aucun signal, aucune famille, ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
