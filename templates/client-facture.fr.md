# Modèle client · demande de facture

Cas T14, réponse type n° 5 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message ! 💗

La facture de votre commande n° {numero_commande} est disponible dans votre espace client, sur notre site, dans le détail de la commande.

Nous restons à votre disposition si vous avez besoin d’informations complémentaires.

Belle journée à vous !

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : format ouvert (question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

`actif_ombre`. Réécrit le 2026-11-23 (Simon, flux manquants) : « disponible dans votre espace client » ; plus de pièce jointe annoncée. Une facture au nom d’une société ou à corriger va à T92 (informations demandées) ou T93 (facture à refaire, à l’équipe).
État après envoi : étape `close`, attente de `aucune`. Signature G2.
