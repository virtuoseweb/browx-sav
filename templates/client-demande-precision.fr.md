# Modèle client · demande de précision (message pas clair)

Cas T9, point 2 de Brow.X (« Demande pas claire »). Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 2). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom}
Merci pour votre message !
Afin de mieux vous aider, pourriez-vous préciser votre demande et nous indiquer le produit concerné ou votre numéro de commande, si nécessaire ?
Merci pour votre retour !
L'équipe Brow.X Professionnel
```

## Variables

- `{prenom}` : prénom selon `docs/routage.md` §4 bis.1 (T9 est exempté de C7 : souvent aucune commande n'est encore identifiée). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).

## Statut

T9 : un seul modèle Brow.X (point 2) remplace les trois variantes par manque (D6). Le manque reste une donnée interne du routage.
T9 reste en ombre seulement : le critère du §8.2 n'est pas tenu. La règle « T9 dès que le service n'est pas sûr » n'est pas encore reportée : elle attend l'appel du point 9.
Garde « Bonjour {prenom} » sans virgule, tel que Brow.X l'a écrit. Règle du prénom (repli) à figer.
