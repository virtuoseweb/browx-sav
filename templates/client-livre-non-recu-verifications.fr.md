# Modèle client · livré non reçu, vérifications et justificatifs (e-mail B)

Flux `docs/flux-livre-non-recu.md`. Texte de la procédure Brow.X (version consolidée du 2026-10-20, transmise par Simon le 2026-10-29),
recopié tel quel ; seuls les crochets sont remplacés par des variables. Aucun texte libre généré.
Délai d’enquête aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 5 du document : « 1 à 3 semaines » au lieu de « 2 à 3 semaines ».

Objet : `Réclamation concernant la livraison de votre commande n° {numero_commande}` (réponse dans le fil d'origine)

Pièce jointe : une seule attestation, choisie selon le transporteur du colis (`docs/flux-livre-non-recu.md` §5).

```
Bonjour,

Nous avons bien pris connaissance de votre message concernant la non-réception de votre commande n° {numero_commande}, malgré son statut « Livré » indiqué par le transporteur. Nous sommes sincèrement désolés pour ce désagrément.

Avant d’engager une procédure de réclamation, nous vous invitons à effectuer quelques vérifications :

• Auprès de votre entourage, de votre famille ou de vos voisins, afin de vérifier si une personne aurait réceptionné votre colis en votre absence.
• Dans votre boîte aux lettres, afin de vérifier si un avis de passage a été déposé par le livreur.
• Auprès de votre bureau de poste ou point de retrait local, où votre colis aurait éventuellement pu être déposé.

Si le colis reste introuvable, merci de nous transmettre :

• L’attestation sur l’honneur de non-réception jointe à cet email, correspondant au transporteur de votre livraison, complétée, datée et signée.
• Une copie recto verso d’une pièce d’identité en cours de validité, uniquement si elle est requise pour l’enquête, via le canal sécurisé indiqué.

Dès réception des justificatifs nécessaires, nous pourrons ouvrir un dossier de litige auprès de notre service logistique et du transporteur. Le délai de traitement peut aller jusqu’à 1 à 3 semaines, selon la rapidité de leur retour. Nous revenons vers vous dès que nous avons du nouveau.

Merci pour votre patience, votre compréhension et votre confiance.

Bien cordialement,
L’équipe Brow.X Professionnel ✨
```

## Variables

- `{numero_commande}` : sous la forme `#15672`, seulement après contrôle d'identité (`flux-ou-est-mon-colis.md` §5).

## Texte

Envoyé tel que fourni (décision de Simon, 2026-10-29). La phrase « Nous revenons vers vous dès que nous avons du nouveau. » remplace « Nous vous tiendrons informée. » (Brow.X, 2026-11-10, point 6, D2). Le canal sécurisé reste l'e-mail (décision de Simon du 2026-11-06, confirmée par le point 4) : la note « bloquant » est levée.

Actif après ombre pour tous les transporteurs connus (réunion Brow.X du 2026-11-30 : Mondial Relay avec l'attestation générique, « à utiliser pour tous les transporteurs, exception GLS / DPD » ; DPD avec son formulaire confirmé ; plusieurs colis tous livrés d'un même transporteur ; demande de remboursement écrite comprise).

Historique, levé le 2026-11-30 : colis Mondial Relay (`CarrierCode` MRE) en exception humaine (motif `livre_non_recu_mondial_relay`, point 10) et DPD en exception (`attestation_dpd_incomplete`, point 16) ; ces deux motifs n'existent plus au routeur.
