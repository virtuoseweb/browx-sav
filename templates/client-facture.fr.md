# Modèle client · demande de facture

Cas T14, réponse type n° 5 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message ! 💗

Vous trouverez en pièce jointe la facture correspondant à votre commande n° {numero_commande}.

Nous restons à votre disposition si vous avez besoin d'informations complémentaires.

Belle journée à vous !

L'équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : format ouvert (question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Action proposée : T14. Bloquée : à brancher, et en plus aucune source de facture PDF connue (capacité manquante). Le modèle annonce une pièce jointe que le service ne sait pas joindre.
