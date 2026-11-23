# Modèle client · Professionnelle : prix du site et commande en ligne (T94)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message et pour l’intérêt que vous portez à Brow.X Professionnel.

Les prix affichés sur notre site sont déjà nos tarifs professionnels. Vous pouvez passer commande directement en ligne, pour votre structure comme pour votre activité.

N’hésitez pas à revenir vers nous si vous avez la moindre question sur nos produits.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° de commande
- Le message vient d’une professionnelle (salon, institut, esthéticienne, compte pro)
- Aucun mot de partenariat, de tarif, de remise, de gros, de revente ni de distribution (sinon T71, T69, T70 ou l’équipe)
- Premier message du fil, aucun signal, ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
