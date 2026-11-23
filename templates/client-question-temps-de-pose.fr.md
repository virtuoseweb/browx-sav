# Modèle client · Question produit : temps de pose (T121)

Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : texte écrit d’après les réponses réelles de l’équipe (boîte SAV, 180 jours, relevé anonymisé) quand elles existent ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Les temps de pose sont indiqués dans la rubrique d’utilisation de la fiche de chaque produit et dans son guide. Ils sont donnés à titre indicatif : ils s’adaptent à la nature du poil ou du cil, et des vérifications régulières pendant la pose permettent de savoir quand retirer le produit.

À titre d’exemple, pour le Brow Lift Pure K : étape 1, 6 à 8 minutes ; étape 2, 3 à 4 minutes.

Pour le produit dont vous parlez : [à personnaliser : temps de pose du produit concerné]

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « temps de pose du produit concerné ».

## Conditions de fait

- Aucun n° de commande
- Le message demande un temps de pose (combien de temps laisser poser, durée de pose)
- Premier message du fil, aucun signal, aucune famille (santé, allergie, défaut : l’équipe), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
