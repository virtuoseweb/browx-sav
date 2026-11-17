# Modèle client · Orientation vers un organisme de formation (T37)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 16 · Organisme de formation (orientation vers une formation).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message.

Vous pouvez commander directement l’ensemble de nos produits sur notre site internet. Concernant la formation, vous pouvez suivre les formations dispensées par {A_RENSEIGNER:organisme_formation} : {A_RENSEIGNER:lien_organisme_formation}

N’hésitez pas à nous contacter si vous avez d’autres questions.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:organisme_formation}` (texte) : Le nom de l’organisme de formation recommandé par l’équipe
- `{A_RENSEIGNER:lien_organisme_formation}` (texte) : L’adresse https de cet organisme

## Conditions de fait

- Le message demande comment se former à une technique (et, le cas échéant, comment commander)
- Aucun numéro de commande, aucune formation achetée citée (sinon e-mail 15)
- Aucun mot de partenariat, de tarif professionnel ni de revente (sinon T18 ou équipe)
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Tout nouveau message repart dans le moteur.
