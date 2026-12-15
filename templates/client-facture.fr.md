# Modèle client · demande de facture

Cas T14, réponse type n° 5 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 9 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message ! 💗

La facture de votre commande n° {numero_commande} est disponible dans votre espace client, sur notre site : connectez-vous à votre espace client, puis rendez-vous dans la section de vos commandes.

Vos factures vous sont aussi envoyées par e-mail : la facture d’une commande vous est envoyée au moment de l’envoi de votre colis.

Nous restons à votre disposition si vous avez besoin d’informations complémentaires.

Merci pour votre confiance. Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : format ouvert (question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

`actif_ombre`. Réécrit le 2026-11-23 (Simon, flux manquants) : « disponible dans votre espace client » ; plus de pièce jointe annoncée. Une facture au nom d’une société ou à corriger va à T92 (informations demandées) ou T93 (facture à refaire, à l’équipe).
État après envoi : étape `close`, attente de `aucune`. Signature G2.
