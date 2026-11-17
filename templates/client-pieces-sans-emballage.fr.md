# Modèle client · Sans emballage : photo des produits reçus (T49)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Dossier sans photo du carton (e-mail 22).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Afin de pouvoir traiter votre réclamation et procéder aux vérifications nécessaires auprès de notre service logistique et du transporteur, nous vous invitons à nous transmettre une photo de l’ensemble des produits que vous avez bien reçus, ainsi que l’attestation sur l’honneur de non-détention du produit, complétée et signée (document en pièce jointe).

Pour vos prochaines commandes, nous vous remercions de bien vouloir conserver l’emballage d’origine dès réception du colis. Cela permet de déterminer si des articles ont été oubliés lors de la préparation ou s’il s’agit d’un vol en cours d’acheminement.

Dès réception de ces documents, nous ferons le nécessaire afin d’étudier votre demande dans les plus brefs délais.

Nous vous remercions encore pour votre confiance et restons à votre disposition.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- T4 déjà envoyé dans le fil et la cliente répond
- Le message dit que le carton ou l’emballage a été jeté
- Aucune autre demande en cours

## Statut

`actif_ombre` ; manques : jointure de l’attestation PDF à un modèle autre que T4.
État après envoi : étape `attente_pieces`, attente de `cliente`, relance `T24`. Pièces reçues : T5 et ticket F2, sans relance Futurlog (H10 c).
