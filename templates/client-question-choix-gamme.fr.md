# Modèle client · Question produit : choix d’une gamme ou par quoi commencer (T123)

Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : texte écrit d’après les réponses réelles de l’équipe (boîte SAV, 180 jours, relevé anonymisé) quand elles existent ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous recommandons en priorité le système Pure K : sans poudre, en unidoses, il est simple à préparer et à doser. Pour débuter, le kit découverte réunit l’essentiel pour vos premières poses.

Pour la courbure, les pads Wavina donnent une courbure douce ; les Anime Pads conviennent aussi. Le kit ne contient pas les pads : ils s’achètent à part.

Les différences entre les gammes : [à personnaliser : différences entre les gammes citées dans la question]

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « différences entre les gammes citées dans la question ».

## Conditions de fait

- Aucun n° de commande
- Le message demande quelle gamme ou quel kit choisir, par quoi commencer, ou la différence entre deux gammes
- Premier message du fil, aucun signal, aucune famille (santé, allergie, défaut : l’équipe), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
