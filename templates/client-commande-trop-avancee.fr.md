# Modèle client · commande trop avancée pour être annulée ou modifiée

Cas T13, réponse type n° 4 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message ! 💗

Votre commande n° {numero_commande} étant déjà à un stade avancé de préparation ou d'expédition, nous ne sommes malheureusement plus en mesure de l'annuler ou de la modifier.

Merci pour votre compréhension et votre confiance.

L'équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : format ouvert (question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Action proposée : T13. Bloquée : à brancher (états autorisés, source et regex des variables à figer).
