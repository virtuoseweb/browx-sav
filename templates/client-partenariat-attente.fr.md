# Modèle client · partenariat, réponse d'attente

Cas T18. Provenance : la phrase de fond est celle que la section F.5 de `docs/propositions-brow-x.md` propose (« nous étudions chaque proposition et
revenons vers vous si elle correspond à nos projets »), validée par la décision G1 de Simon du 2026-11-16 ; le reste reprend les formules des brouillons
F.1 et F.2 ; signature G2. Aucune date, aucun engagement. Aucun texte libre généré.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message et pour l’intérêt que vous portez à Brow.X Professionnel.

Nous étudions chaque proposition de partenariat et revenons vers vous si elle correspond à nos projets.

Bien cordialement,

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom selon `docs/routage.md` §4 bis.1 (une demande de partenariat arrive souvent sans commande) ; absent ou douteux : « Bonjour, ».

## Statut

Validé le 2026-11-16, ombre d'abord. Réponse d'attente : la demande reste à l'équipe après l'envoi. Code T18 déclaré (lot 1) : aucune règle du routeur
ne l'émet encore. Flux `partenariat` (`store/db.ts`, `FLUX_DU_CODE`), réglable à part.
