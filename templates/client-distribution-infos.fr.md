# Modèle client · Distribution : informations sur l’activité (T70)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Distribution, revente et conditions professionnelles.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 1 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre marque. Pour répondre à vos questions concernant la distribution :
- Pays desservis : nous sommes ouverts à la distribution dans tous les pays.
- Gammes disponibles : tous les produits de la marque Brow.X Professionnel et l’ensemble de la gamme PURE K, et elles seules.
- Minimum de commande : 1 000 €.

Afin d’étudier votre demande, pourriez-vous nous transmettre votre compte Instagram ainsi que l’adresse de votre site internet ?

Merci d’avance pour votre retour.

Belle journée,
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
