# Modèle client · Colis reçu par erreur : photo (T30)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 11 · Colis reçu par erreur : demande de photo (DEMANDE_PHOTO_COLIS_RECU_PAR_ERREUR).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message, et nous sommes désolés pour ce désagrément.

Afin de nous aider à ouvrir un dossier de réclamation auprès du transporteur, pourriez-vous nous transmettre une photo du colis reçu par erreur ou de son bordereau d’expédition ?

Merci pour votre confiance et votre aide.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) ; absent ou douteux, la ligne devient « Bonjour, » (repli de core/modeles.ts)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande retrouvée, identité confirmée, livrée (état 90)
- Le message déclare un colis reçu qui ne correspond pas à la commande (lexique à créer : mauvais colis, casier, locker)
- Aucune réclamation déjà ouverte ; aucune autre demande dans le fil
- Transporteur différent de Mondial Relay et de DPD

## Statut

`actif_ombre` ; manques : lexique « colis reçu par erreur » à créer, mesuré en ombre.
État après envoi : étape `attente_pieces`, attente de `cliente`, relance `T25`. Photo reçue : F3 puis PIECES_RECUES_TRANSMISSION ; réponse sans photo : RECLAMATION_SANS_PHOTO.
