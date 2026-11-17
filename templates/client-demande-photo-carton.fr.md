# Modèle client · Photo du carton demandée (T50)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Dossier sans photo du carton (e-mail 22).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Pourriez-vous nous transmettre une photo de la boîte dans laquelle votre commande vous a été livrée ?

Cette image nous est indispensable pour prouver qu’il y a eu une ouverture de votre colis dans le cadre de notre démarche.

Nous vous remercions par avance pour votre aide.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Réclamation d’articles manquants en cours, pièces reçues sans photo du carton
- Le message ne dit pas que le carton est jeté
- Aucune photo du carton déjà demandée dans le fil

## Statut

`actif_ombre`.
État après envoi : étape `attente_pieces`, attente de `cliente`, relance `T25`. Réponse « jetée » : PIECES_SANS_EMBALLAGE ; photo reçue : ticket F2 ; autre réponse sans photo : équipe.
