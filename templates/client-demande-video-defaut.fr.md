# Modèle client · Produit qui ne fonctionne pas : vidéo (T31)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 12 · Produit qui ne fonctionne pas : demande de vidéo (DEMANDE_VIDEO_DEFAUT).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous avons bien pris en compte votre retour.

Afin de pouvoir examiner votre réclamation, pourriez-vous s’il vous plaît nous envoyer une courte vidéo montrant le dysfonctionnement du produit concerné ?

Nous vous remercions par avance pour votre aide et votre confiance, et restons à votre disposition.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) ; absent ou douteux, la ligne devient « Bonjour, » (repli de core/modeles.ts)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Identité confirmée (commande retrouvée, voie 1), commande et colis livrés (état 90), rien de déjà remboursé ni retourné
- Premier message : un produit qui ne fonctionne pas (aucun dommage visible), retour, échange ou remboursement demandé, hors catégorie « Retour / Remboursement »
- Levée `defaut_decision` ouverte (réglage `moteur_levees`, ou rejeu du recours en ombre) ; choisi par le moteur
- Aucun signal de santé ni de menace (R8)

## Statut

`actif_ombre` (PRO-PARTENARIAT-1202, décision 33 de Simon du 2026-12-02 : la vidéo d’abord, la suite à l’équipe).
État après envoi : étape `attente_pieces`, attente de `cliente`, relance `T26`. Vidéo reçue : fiche à l’équipe (aucun renvoi : la vidéo n’est pas un fait vérifiable par le code).
