# Modèle client · Avant achat : frais et délai de livraison (T91)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Grille alignée le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 6 (profil d’expédition Shopify du 7 décembre 2026, même grille que T33) ; le marqueur du délai reste (fil 15 : délais par transporteur à écrire par l’équipe) ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Voici nos tarifs de livraison :
- France : 7,99 € à domicile avec signature, 9,95 € en express 24 à 48 h (hors week-end), 5,99 € en point relais Mondial Relay ; livraison offerte dès 130 € d’achat, à domicile comme en point relais.
- Belgique, Luxembourg, Allemagne, Pays-Bas et Portugal : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express, 5,99 € en point relais.
- Espagne : 9,95 € à domicile (offerte dès 130 €), 14,90 € en express, 5,99 € en point relais. Canaries et Baléares : 14,90 € (offerte dès 130 €), 17,90 € en express.
- Autres pays de l’Union européenne : 7,99 € à domicile (offerte dès 130 €), 11,90 € en express.
- Suisse : 14,99 CHF à domicile (offerte dès 190 CHF), 37 € en express.
- Royaume-Uni : 15,90 £ à domicile, 19,90 £ en express.
- DOM-TOM : 25 € à domicile (Colissimo), 35 € en express.
- États-Unis : 34,90 € à domicile, 47,90 € en express.
- Émirats arabes unis et Arabie saoudite : 39,90 € à domicile.
- Autres pays : 29,90 € à domicile, 47,90 € en express.

Le délai dépend du transporteur et du mode choisis : [à personnaliser : délai indicatif de livraison par zone]. Le détail de la livraison est affiché à l’étape du paiement.

Pour une livraison hors de l’Union européenne, des frais de douane peuvent rester à la charge du destinataire.

Nous restons à votre disposition si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : « délai indicatif de livraison par zone ».

## Conditions de fait

- Aucun n° ni commande de l’expéditrice avant le message (historique lu)
- Le message parle de livraison, de frais de port ou de délai, sans mot de douane
- Premier message du fil, aucun signal, aucune famille, ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
