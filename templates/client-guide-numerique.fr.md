# Modèle client · Guide d’utilisation numérique (T86)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Le guide d’utilisation de votre commande n° {numero_commande} est un guide numérique : il n’est pas joint au colis sous forme de livret papier. Vous pouvez le consulter ici : [à personnaliser : lien ou mode d’accès au guide numérique]

Vous trouverez aussi le mode d’utilisation sur la fiche de chaque produit de notre site.

N’hésitez pas à revenir vers nous si vous avez la moindre question sur nos produits.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande ancrée (voie 1), relu à l’envoi.

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « lien ou mode d’accès au guide numérique ».

## Conditions de fait

- Commande ancrée par la voie 1, livrée (état 90, tous les colis)
- Le message parle du guide, du livret, de la notice ou du PDF (« article manquant » qui n’en est pas un)
- Premier message du fil, aucun signal, aucune famille, ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
