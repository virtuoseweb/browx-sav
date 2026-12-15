# Modèle client · article manquant sans numéro de commande

Cas T183, lot ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02). Provenance : décision 47 de Simon du 2026-12-02 (`docs/decisions-delegation.md`, question : « pour un article manquant sans numéro de commande, voulez-vous un seul message […] ou garder l'existant en deux messages ? », réponse : « Oui, un message »). Texte de T4 (erreur de produit, justificatifs) adapté : sans numéro en objet, il demande dans le même message le numéro de commande, les pièces et les deux attestations. Texte tranché par délégation (H9), modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 20 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message et sommes sincèrement désolés pour ce désagrément concernant votre commande.

Afin que nous puissions effectuer les vérifications nécessaires auprès de notre prestataire logistique, pourriez-vous, s’il vous plaît, nous transmettre les éléments suivants :

Le numéro de votre commande ;

Une photo complète des articles reçus, avec le carton d’origine ;

Une photo de l’étiquette d’expédition présente sur le carton ;

Une photo du produit reçu et de son emballage ;

Une photo ou un scan des deux attestations sur l'honneur, complétées et signées : l'attestation de non-détention des produits et l'attestation de non-conformité de la commande (documents disponibles en pièces jointes)

À noter : ces réclamations doivent être faites dans un délai de 2 semaines après la réception du colis.

Dès réception de ces informations, nous reviendrons vers vous dans les meilleurs délais afin de vous proposer une solution adaptée.

Nous vous présentons une nouvelle fois toutes nos excuses pour cet incident et vous remercions sincèrement pour votre compréhension et votre coopération.

Bien cordialement,

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : aucune commande n'est retrouvée, donc aucun prénom sûr : « Bonjour, » (repli de `core/modeles.ts`).

## Notes

Pièces jointes : les deux mêmes que T4 (`ATTESTATIONS_T4` de `core/modeles.ts` : `pieces-jointes/attestation-non-detention-produits.pdf` et `pieces-jointes/attestation-non-conformite-commande.pdf`).
Aucune commande n'est retenue par l'adresse e-mail de l'expéditeur (arbitrage 9, `docs/routage.md`) : le numéro vient de la réponse de la cliente, lue ensuite comme n'importe quel message.

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert ; le cas passe par l'équipe pendant la mesure (décision 47). Signature G2.
Action T183 (`core/route.ts`, `demanderPrecision`) : à la place de T9 `numero_commande` pour un article manquant lu par A et B (erreur de préparation, sous-type produit manquant, article manquant ou quantité), sans aucun n° (ni écrit, ni connu en base, ni non ancré), sous toutes les gardes de T9 (santé, argent, urgence, expéditeur authentifié sans Reply-To différent, vocabulaire fermé, premier message du fil). Une erreur de produit qui n'est pas un article manquant garde T9 puis T4. Aucune donnée de commande révélée.
État après envoi : `attente_numero` (catalogue). La réponse de la cliente est une exception (`reponse_apres_modele`) tant que la mesure n'est pas faite.
