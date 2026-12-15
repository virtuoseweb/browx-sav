# Modèle client · Question produit : compatibilité entre produits (T125)

Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : texte écrit d’après les réponses réelles de l’équipe (boîte SAV, 180 jours, relevé anonymisé) quand elles existent ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fils 14 et 24 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nos protocoles sont conçus avec les produits d’une même gamme : nous vous recommandons de les utiliser ensemble, dans l’ordre des étapes indiqué sur la fiche de chaque produit. Nous ne pouvons pas nous engager sur le résultat avec un produit d’une autre marque.

Pour les produits dont vous parlez : [à personnaliser : compatibilité des produits concernés]

Chaque forme de pad est différente et se choisit selon le résultat souhaité par chaque cliente et son type d’œil ; la taille dépend de la longueur des cils et du résultat souhaité. Nous vous conseillons de suivre une formation ou de lire chaque fiche produit : il nous est impossible de vous donner chaque information détaillée par e-mail, cela demande une formation.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « compatibilité des produits concernés ».

## Conditions de fait

- Aucun n° de commande
- Le message demande si deux produits sont compatibles, peuvent être mélangés ou utilisés ensemble
- Premier message du fil, aucun signal, aucune famille (santé, allergie, défaut : l’équipe), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
