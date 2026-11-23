# Modèle client · Formation : produits achetés séparément (T96)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Les formations sont uniquement pédagogiques : les produits ne sont pas fournis avec la formation et s’achètent séparément sur notre site.

N’hésitez pas à revenir vers nous si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° ni commande de l’expéditrice avant le message
- Le message parle de formation et demande si les produits sont fournis, inclus ou compris
- Aucun mot de partenariat ni de revente ; premier message, aucun signal

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
