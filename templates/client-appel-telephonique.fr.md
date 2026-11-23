# Modèle client · Demande d’appel : réponse par e-mail (T101)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Notre service client ne propose pas d’assistance ni de conseil par téléphone : toutes les demandes sont traitées par e-mail, et nous vous répondons ici.

Pour l’utilisation de nos produits, vous trouverez le mode d’utilisation sur la fiche de chaque produit de notre site. Nos produits s’adressent à des professionnelles formées à leur technique ; pour approfondir une technique, nous vous recommandons de suivre une formation dédiée.

N’hésitez pas à nous écrire votre question en détail.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° de commande
- Le message demande un appel, un rappel ou une visio (analyse de la boîte, point 14 : refusé, renvoi au guide, à la fiche, à la formation)
- Premier message du fil, aucun signal (une question de santé reste à l’équipe, exclusions dures), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
