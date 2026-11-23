# Modèle client · Question produit : composition ou ingrédients (T124)

Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : texte écrit d’après les réponses réelles de l’équipe (boîte SAV, 180 jours, relevé anonymisé) quand elles existent ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

La composition complète de chaque produit figure sur son emballage et sur sa fiche produit de notre site : [à personnaliser : où trouver la liste des ingrédients du produit concerné]

Pour le produit dont vous parlez : [à personnaliser : précision sur la composition du produit concerné]

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « où trouver la liste des ingrédients du produit concerné », « précision sur la composition du produit concerné ».

## Conditions de fait

- Aucun n° de commande
- Le message demande la composition, les ingrédients ou la formule d’un produit, sans allergie ni réaction (santé : l’équipe)
- Premier message du fil, aucun signal, aucune famille (santé, allergie, défaut : l’équipe), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
