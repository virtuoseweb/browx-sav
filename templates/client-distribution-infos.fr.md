# Modèle client · Distribution : informations sur l’activité (T70)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Distribution, revente et conditions professionnelles.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre intérêt pour notre marque et votre demande de partenariat.

Afin d’examiner votre demande plus en détail, pourriez-vous nous transmettre plus d’informations concernant votre activité et votre projet de distribution ? Ces informations nous sont nécessaires pour pouvoir traiter votre demande.

Nous vous remercions par avance pour vos précisions.

L’équipe Brow.X Professionnel ✨
```

## Variables

prenom : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- A et B lisent une demande de distribution ou de revente des produits Brow.X
- expéditeur authentifié
- premier message du fil, aucune question déjà en attente
- aucun n° de commande ni signal
- DISTRIBUTION_GAMMES incomplet (valeur à renseigner) ; renseignée, DISTRIBUTION_GAMMES la remplace

## Statut

`actif_ombre`.
État après envoi : étape `attente_information`, attente de `cliente`. Aucune relance. Toute réponse va à l’équipe (négociation) ; sans réponse : règle de fin d’attente.
