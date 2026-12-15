# Modèle client · commande trop avancée pour être annulée ou modifiée

Cas T13, réponse type n° 4 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 13 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message ! 💗

Votre commande n° {numero_commande} étant déjà à un stade avancé de préparation ou d'expédition, nous ne sommes malheureusement plus en mesure de l'annuler ou de la modifier.

Pour recevoir vos produits plus vite, vous pouvez aussi passer une nouvelle commande sur le site.

Merci pour votre compréhension et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Sans prénom sûr : « Bonjour, » (repli de `core/modeles.ts`, comme `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : `#12345` (`^#\d{5}$`, format des autres modèles), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
Code T13 déclaré au lot 1 (fichier, variables `{prenom}` et `{numero_commande}`, flux 1). Statut : branché le 2026-11-16 (lot 5) : annulation ou modification sur une commande colisée depuis au plus 1 jour ouvré (Shopify `UNFULFILLED`), ou en route (40, 55, 60) avec un mouvement récent daté, tous les colis dans ces états, identité par la voie 1, 2 ou 3, aucun signal de R8 ; un changement d'adresse ou de point relais, une modification sans changement de contenu ou qui parle du lieu, de l'envoi ou d'une consigne de livraison, un colis immobile, un retour ou un remboursement restent à l'équipe (`docs/routage.md` §3.1, §5.3). Faits relus juste avant l'envoi (revue du lot 5) : suivi Futurlog, commande Shopify, âge rejoué (`trop_tard_a_revoir`, `commande_deja_traitee`, `etat_change`). Envoi réel retenu par les réglages du flux 1.
