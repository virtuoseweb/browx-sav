# Modèle client · commande en cours de préparation

Cas T10, réponse type n° 1 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre commande et votre confiance ! 💗

Votre commande n° {numero_commande} est actuellement en cours de préparation par notre équipe logistique.

Vous recevrez très prochainement un email contenant votre numéro de suivi dès son expédition.

Belle journée à vous !

L'équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : format ouvert (question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Action proposée : T10. Bloquée : à brancher (états autorisés, source et regex des variables à figer).
