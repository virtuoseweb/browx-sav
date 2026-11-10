# Modèle client · colis en cours d'acheminement

Cas T11, réponse type n° 2 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Bonne nouvelle ! 💗

Votre commande n° {numero_commande} a bien été préparée et remise au transporteur. Elle est actuellement en cours d'acheminement vers sa destination.

Vous pouvez suivre son évolution ici : {lien_suivi}.

Nous vous souhaitons une belle réception et vous remercions encore pour votre confiance !

L'équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : format ouvert (question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).
- `{lien_suivi}` : nouvelle variable, source et regex non figées, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Action proposée : T11. Bloquée : à brancher (états autorisés, source et regex des variables à figer, dont `{lien_suivi}`).
