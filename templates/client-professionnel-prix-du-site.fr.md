# Modèle client · Professionnelle : prix du site et commande en ligne (T94)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fils 11 et 25 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci de l’intérêt que vous portez à notre boutique Brow.X Professionnel et aux marques que nous proposons.

Nous proposons des produits dédiés à la revente dans vos salons, afin que vous puissiez offrir à vos clientes des produits complémentaires : soins après un lash lift coréen ou un brow lift, gel fixateur pour sourcils. Nous vous invitons à vous rendre sur cette section de notre site : https://browxprofessionnel.com/collections/a-la-revente

Ajoutez des produits de qualité à revendre sur votre site ou dans votre institut : des produits testés et validés par des professionnelles du monde entier.

Pour la redistribution des produits Brow.X Pro et PURE K, merci de nous en informer en réponse à cet e-mail si c’est votre cas. À noter : un minimum de commande est requis pour bénéficier des tarifs grossistes, avec un numéro de SIREN actif et un numéro de TVA.

Belle journée,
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
