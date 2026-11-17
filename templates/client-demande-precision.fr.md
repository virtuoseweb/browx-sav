# Modèle client · demande de précision (message pas clair)

Cas T9, point 2 de Brow.X (« Demande pas claire »). Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 2). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom}
Merci pour votre message !
Afin de mieux vous aider, pourriez-vous préciser votre demande et nous indiquer le produit concerné ou votre numéro de commande, si nécessaire ?
Merci pour votre retour !
L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom selon `docs/routage.md` §4 bis.1 (T9 est exempté de C7 : souvent aucune commande n'est encore identifiée). Règle du repli sans prénom à figer (le modèle A2 utilise « Bonjour, » : `client-colisee-en-attente.fr.md`).

## Statut

T9 : un seul modèle Brow.X (point 2) remplace les trois variantes par manque (D6). Le manque reste une donnée interne du routage.
Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
T9 reste en ombre : le critère du §8.2 n'est pas encore mesuré. La règle « T9 dès que le service n'est pas sûr » est appliquée depuis le 2026-11-10 (`docs/routage.md` §4 point 7).
Garde « Bonjour {prenom} » sans virgule, tel que Brow.X l'a écrit. Règle du prénom (repli) à figer.
