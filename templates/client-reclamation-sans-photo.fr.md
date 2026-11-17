# Modèle client · Réclamation sans photo : attestation et pièce d’identité (T73)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 11 · Colis reçu par erreur : demande de photo.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Afin de pouvoir ouvrir une réclamation auprès du transporteur malgré l’absence de photos, nous avons besoin d’une attestation sur l’honneur de non-réception, complétée, datée et signée (document en pièce jointe), ainsi que d’une copie recto verso d’une pièce d’identité en cours de validité.

Dès réception de ces justificatifs, nous pourrons ouvrir le dossier de litige auprès de notre service logistique et du transporteur.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; pièce jointe : attestation de non-réception du transporteur (templates/pieces-jointes/attestation-non-reception-*.pdf, comme le flux 4)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- DEMANDE_PHOTO_COLIS_RECU_PAR_ERREUR envoyée et la cliente répond sans pièce jointe ; A et B lisent l’absence de photo
- Transporteur différent de Mondial Relay et de DPD
- Aucune réclamation déjà ouverte ; aucune autre demande en cours
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`actif_ombre`.
État après envoi : étape `attente_pieces`, attente de `cliente`, relance `T24`. Pièces reçues et conformes : F3 puis PIECES_RECUES_TRANSMISSION.
