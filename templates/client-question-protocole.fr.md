# Modèle client · Question produit : mode d’emploi ou protocole (T120)

Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : texte écrit d’après les réponses réelles de l’équipe (boîte SAV, 180 jours, relevé anonymisé) quand elles existent ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Le mode d’emploi de chaque produit figure dans la rubrique d’utilisation de sa fiche sur notre site. Pour la gamme Pure K, la vidéo du protocole complet est disponible ici : https://youtu.be/v2m0xmS-Trg ; le guide Pure K numérique est offert à l’achat.

Pour un autre produit : [à personnaliser : protocole ou vidéo du produit concerné]

Nos produits s’adressent à des professionnelles formées à leur technique : nous ne proposons pas d’accompagnement au cas par cas, mais vous trouverez dans ces supports toutes les étapes de la pose.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « protocole ou vidéo du produit concerné ».

## Conditions de fait

- Aucun n° de commande
- Le message demande le mode d’emploi, le protocole ou les étapes d’utilisation d’un produit
- Premier message du fil, aucun signal, aucune famille (santé, allergie, défaut : l’équipe), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
