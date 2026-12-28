# Modèle client · erreur de produit, demande de justificatifs (n° 1)

Flux `docs/flux-erreur-produit.md`. Texte de la procédure Brow.X (e-mail à Simon du 2026-10-19), recopié tel quel ; seuls les
crochets sont remplacés par des variables. Aucun texte libre généré.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 20 du document ; signature de la maison gardée. Délai de 7 jours : politique de Brow.X redite le 2026-12-28 (`PRODUIT-MANQUANT-1228`), avant « 2 semaines ». Article manquant : T200 part à sa place.

Objet : `Suivi de votre commande n°{numero_commande}`

```
Bonjour {prenom},

Nous vous remercions pour votre message et sommes sincèrement désolés pour cette erreur concernant le produit reçu dans votre commande.

Afin que nous puissions effectuer les vérifications nécessaires et identifier l’origine de cette erreur, pourriez-vous, s’il vous plaît, nous transmettre les éléments suivants :

Une photo complète des articles reçus, avec le carton d’origine ;

Une photo de l’étiquette d’expédition présente sur le carton ;

Une photo du produit reçu et de son emballage ;

Une photo de chaque produit reçu par erreur, avec le code-barres clairement lisible, si un code-barres est présent sur le produit reçu ;

Une photo ou un scan des deux attestations sur l'honneur, complétées et signées : l'attestation de non-détention des produits et l'attestation de non-conformité de la commande (documents disponibles en pièces jointes)

Ces éléments nous permettront d’effectuer les vérifications nécessaires auprès de notre prestataire logistique.

⏱ Ces pièces justificatives doivent nous être envoyées dans un délai de 7 jours à compter de la date de livraison de votre commande.

Dès réception de ces informations, nous reviendrons vers vous dans les meilleurs délais afin de vous proposer une solution adaptée.

Nous vous présentons une nouvelle fois toutes nos excuses pour cet incident et vous remercions sincèrement pour votre compréhension et votre coopération.

Bien cordialement,

L’équipe Brow.X Professionnel ✨
```

## Notes

Pièces jointes (deux depuis la réunion Brow.X du 2026-11-30, confirmé par Simon : « les deux ») : `pieces-jointes/attestation-non-detention-produits.pdf`, l'« Attestation sur
l'honneur de non détention des produits » que Brow.X a envoyée le 2026-11-10 (point 3, D17 ; décision G5, 2026-11-16 ; copie de
`docs/sources/brow-x/attestation-non-detention-produits-2026-11-10.pdf` sans nom d'auteur dans les métadonnées), et `pieces-jointes/attestation-non-conformite-commande.pdf`,
l'attestation de non-conformité de commande que Brow.X veut systématiquement (`core/modeles.ts`, `ATTESTATIONS_T4`). Ni `attestation-honneur-gls.docx`
(retiré par Brow.X, et un .docx ne peut pas être joint). Écarts notés pour Brow.X (`docs/flux-erreur-produit.md` §8) : le texte de l'attestation de non-détention parle de produits non reçus alors que la cliente a reçu un autre produit ; son en-tête porte un exemple pré-rempli.
Envoi : seulement quand le premier message de la cliente est sans pièce jointe (§3 de la spec).

## Statut

Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
T4 est ouvert au routeur depuis le 2026-11-16 (lot 3, `MESSAGES_BLOQUES` vide) ; l'envoi réel reste retenu par les réglages (`envoi_actif`, `mode_flux_3`). En production, R10 n'est pas encore lu (`commande_incomplete_r10`), et la réponse de la cliente avec ses pièces va à l'équipe.

Brow.X, 2026-11-10 (point 12, D12) : délai de réclamation « 24-48h après réception du colis ». Aucune phrase fournie : l'ajout au modèle attend un texte validé par Brow.X.
