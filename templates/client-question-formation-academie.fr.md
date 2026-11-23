# Modèle client · Question produit : formation nécessaire ou proposée (T128)

Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : texte écrit d’après les réponses réelles de l’équipe (boîte SAV, 180 jours, relevé anonymisé) ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nos produits s’adressent à des professionnelles et demandent une formation préalable à leur technique. Nous vous recommandons la Brow Renaissance Academy, qui propose des formations à nos techniques : https://browrenaissanceacademy.com/fr

Les formations en ligne sont suivies sur la plateforme Thinkific, avec un accès en général limité à un an après l’achat. Un certificat digital vous est envoyé après l’achat du kit expert.

Formations proposées en ce moment : [à personnaliser : formations ou formules ouvertes et leurs dates]

Les produits ne sont pas fournis avec la formation : ils s’achètent sur notre site internet.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « formations ou formules ouvertes et leurs dates ».

## Conditions de fait

- Aucun n° de commande
- Le message parle d’une formation (nécessaire, proposée, en ligne, certificat), sans mot de partenariat ni de revente
- Premier message du fil, aucun signal, aucune famille, ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
