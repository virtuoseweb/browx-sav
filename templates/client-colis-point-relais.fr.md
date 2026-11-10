# Modèle client · colis disponible au point relais

Cas T12, réponse type n° 3 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Bonne nouvelle ! Votre commande n° {numero_commande} est disponible dans votre point relais. 📦

Nous vous invitons à la récupérer dès que possible, en respectant le délai de garde indiqué par le transporteur.

Vous pouvez consulter les informations de retrait ici : {lien_suivi}.

Merci pour votre confiance et belle découverte de vos produits !

L'équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : format ouvert (question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).
- `{lien_suivi}` : nouvelle variable, source et regex non figées, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Action proposée : T12. Bloquée : à brancher (états autorisés, source et regex des variables à figer, dont `{lien_suivi}`).
Point 10 (Brow.X, 2026-11-10) ne porte que sur le modèle de non-réception. Source du lien : question 10 de la fiche d'appel (section E de `docs/propositions-brow-x.md`).
