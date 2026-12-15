# Modèle client · Distribution : gammes ouvertes (T69)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Distribution, revente et conditions professionnelles.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 1 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre marque. Pour répondre à vos questions concernant la distribution :
- Pays desservis : nous sommes ouverts à la distribution dans tous les pays.
- Gammes disponibles : {A_RENSEIGNER:gammes_distribution_ouvertes}.
- Minimum de commande : 1 000 €.

Afin d’étudier votre demande, pourriez-vous nous transmettre votre compte Instagram ainsi que l’adresse de votre site internet ?

Merci d’avance pour votre retour.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:gammes_distribution_ouvertes}` (texte) : Les gammes ouvertes à la distribution, telles qu’elles se lisent après « Gammes disponibles : »

## Conditions de fait

- A et B lisent une demande de distribution ou de revente des produits Brow.X
- expéditeur authentifié
- premier message du fil, aucune question déjà en attente
- aucun n° de commande ni signal

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `attente_information`, attente de `cliente`. Aucune relance. Toute réponse va à l’équipe (négociation) ; sans réponse : règle de fin d’attente.
