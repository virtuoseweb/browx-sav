# Modèle client · Documents reçus, réclamation transmise (T28)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 9 · Accusé de réception des documents (PIECES_RECUES_TRANSMISSION).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour ces informations.

Nous allons les transmettre à notre service logistique afin de compléter votre dossier de réclamation auprès du transporteur.

Nous vous remercions pour votre patience et ne manquerons pas de revenir vers vous dès que nous aurons un retour de leur part.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) ; absent ou douteux, la ligne devient « Bonjour, » (repli de core/modeles.ts)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Pièces reçues conformes à la liste demandée (lecture des pièces : attestation signée, identité si demandée)
- Ticket F3 réellement ouvert par le code dans la même décision ; transporteur différent de Mondial Relay et de DPD
- Aucun accusé déjà envoyé pour ce dossier

## Statut

`actif_ombre` ; manques : états d’attente produits par la tranche 3 (VALIDATION-FICHE-INATTEIGNABLE).
État après envoi : étape `reclamation_ouverte`, attente de `futurlog`. Aucune relance à échéance (H10 c) ; ancienneté affichée ; mail Futurlog autre qu’un accusé : équipe.
