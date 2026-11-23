# Modèle client · Question produit : résultat décevant ou échec de pose (T122)

Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : texte écrit d’après les réponses réelles de l’équipe (boîte SAV, 180 jours, relevé anonymisé) quand elles existent ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message, et désolées que le résultat ne soit pas celui attendu.

Un résultat décevant vient le plus souvent de l’une de ces causes : une préparation des cils ou des sourcils insuffisante (ils doivent être propres et secs), un excès de balm ou de colle, ou une étape du protocole de pose écourtée ou prolongée. Les temps de pose sont indicatifs et s’adaptent à la nature du poil.

Quelques repères : un sachet ouvert se conserve deux semaines au plus, bien refermé ; une teinture se prépare avec un ratio 1:1 avec l’oxydant. Pour la gamme Pure K, la vidéo du protocole est disponible ici : https://youtu.be/v2m0xmS-Trg

Pour le produit dont vous parlez : [à personnaliser : conseil propre au produit concerné]

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « conseil propre au produit concerné ».

## Conditions de fait

- Aucun n° de commande
- Le message décrit un résultat décevant ou une pose qui n’a pas tenu, sans défaut du produit, sans réaction ni santé
- Premier message du fil, aucun signal, aucune famille (santé, allergie, défaut : l’équipe), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
