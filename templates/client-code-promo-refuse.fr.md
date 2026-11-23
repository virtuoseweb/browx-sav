# Modèle client · Code promotionnel refusé (T98)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nos codes promotionnels sont valables pendant une durée limitée, selon les conditions de l’opération qui les accompagne ; le code de bienvenue est réservé à une première commande.

Si votre code est refusé alors qu’il devrait s’appliquer, pourriez-vous nous indiquer le code utilisé et les produits de votre panier ? Nous vérifierons.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucun n° de commande
- Le message parle d’un code promotionnel qui ne fonctionne pas, refusé ou expiré
- Aucun code n’est créé ni offert par le service (Simon, 2026-11-23) ; un geste d’excuse reste une proposition à l’équipe
- Premier message du fil, aucun signal, ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `attente_information`, attente de `cliente`.
