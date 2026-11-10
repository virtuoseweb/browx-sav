# Modèle client · question concernant un produit

Cas T15, réponse type n° 6 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l'intérêt que vous portez à nos produits et à notre boutique Brow.X Professionnel ! 💗

Notre équipe reviendra vers vous dès que possible afin de répondre à votre demande et de vous apporter toutes les informations nécessaires.

En attendant, n'hésitez pas à consulter notre blog Brow.X Professionnel, où vous retrouverez de nombreux conseils, nos nouveautés, des recommandations ainsi que des informations sur les spécificités et l'utilisation de nos produits selon vos prestations.

Merci pour votre patience et votre confiance !

Belle journée à vous ✨

L'équipe Brow.X Professionnel
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Une question produit arrive souvent sans commande : règle du prénom (§4 bis.1 de `docs/routage.md`) à figer au branchement. Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).

## Statut

Action proposée : T15, réponse d'attente. La demande reste à l'équipe : exception humaine après envoi.
Cas à ajouter à la liste de l'équipe, à confirmer à l'appel du point 9 (Simon et Cindy, disponible jusqu'à midi en semaine).
Bloquée : à brancher (états autorisés, source et regex des variables à figer).
