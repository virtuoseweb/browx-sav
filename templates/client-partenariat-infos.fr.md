# Modèle client · Partenariat : informations demandées (T71)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Distribution, revente et conditions professionnelles.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci beaucoup pour l’intérêt que vous portez à notre boutique et à nos produits.

Afin de pouvoir étudier votre demande et y donner suite, pourriez-vous nous présenter votre activité, les formations ou prestations que vous proposez, le nombre de professionnelles ou d’élèves concernées et les marques que vous utilisez aujourd’hui ? Ces informations nous sont nécessaires pour pouvoir traiter votre demande.

Nous vous remercions par avance pour vos précisions.

L’équipe Brow.X Professionnel ✨
```

## Variables

prenom : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- A et B lisent une demande de tarifs professionnels ou d’achat en gros par une structure qui forme ou exerce (centre de formation, institut), sans projet de revente
- expéditeur authentifié
- premier message du fil, aucune question déjà en attente
- aucun n° de commande ni signal

## Statut

`actif_ombre`.
État après envoi : étape `attente_information`, attente de `cliente`. Aucune relance. Toute réponse va à l’équipe (négociation) ; sans réponse : règle de fin d’attente.
