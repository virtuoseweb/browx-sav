# Modèle client · Réclamation sans photo : attestation et numéro de réclamation (T73)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 11 · Colis reçu par erreur : demande de photo.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 30 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour. Oui, nous pouvons ouvrir une réclamation auprès du transporteur. Pour cela, merci de nous envoyer :
- une attestation sur l’honneur de non-réception, complétée, datée et signée (document en pièce jointe) ;
- votre numéro de réclamation auprès du transporteur, si vous en avez un.

Le résultat de l’enquête peut prendre de 1 à 3 semaines ; nous revenons vers vous dès que nous l’avons.

Belle journée,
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
