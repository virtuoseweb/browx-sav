# Modèle client · Demande d’appel : réponse par e-mail (T101)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 8 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre intérêt et bienvenue ! Nous n’avons pas de service téléphonique : toutes les demandes sont traitées par e-mail ou via le formulaire de contact du site. Vous pouvez nous envoyer vos questions ici, nous y répondrons point par point.

Pour maîtriser la technique, nous vous recommandons les formations proposées sur notre site, car il nous est impossible de donner une formation complète par e-mail. Le blog de notre site détaille aussi les protocoles et l’utilisation des produits.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° de commande
- Le message demande un appel, un rappel ou une visio (analyse de la boîte, point 14 : refusé, renvoi au guide, à la fiche, à la formation)
- Premier message du fil, aucun signal (une question de santé reste à l’équipe, exclusions dures), ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
