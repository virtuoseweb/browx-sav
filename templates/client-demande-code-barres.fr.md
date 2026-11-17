# Modèle client · Mauvais produit : photo du code-barres (T29)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 10 · Mauvais produit : photo du code-barres (DEMANDE_CODE_BARRES).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour la photo.

Pourriez-vous également nous envoyer une photo du code-barres situé à l’arrière du produit reçu, s’il vous plaît ?

Merci d’avance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) ; absent ou douteux, la ligne devient « Bonjour, » (repli de core/modeles.ts)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Un message de la cliente porte une pièce jointe image (photo_produit) sans code-barres lisible
- Écart lignes commandées et lignes préparées (ecartParcelOrderLines) ou déclaration d’erreur de produit lue
- T4 non envoyé dans le fil ; aucune autre demande en cours
- Commande retrouvée, identité confirmée, livrée
- Aucun écart prouvé par les lignes (sinon ERREUR_PRODUIT_DEUX_ISSUES ou ARTICLE_MANQUANT_RENVOI)

## Statut

`actif_ombre`.
État après envoi : étape `attente_pieces`, attente de `cliente`, relance `T25`. Photo reçue : ticket F2 puis T5.
