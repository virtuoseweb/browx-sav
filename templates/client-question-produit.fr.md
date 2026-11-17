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

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Une question produit arrive sans commande lue : le routeur ne passe jamais de prénom, la salutation devient « Bonjour, » (repli de `core/modeles.ts`, tranché au lot 5).

## Statut

Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
Action T15, réponse d'attente : la demande reste à l'équipe après l'envoi. Code T15 déclaré au lot 1 (variable `{prenom}`, flux `question_produit`,
réglable à part). Statut : branché le 2026-11-16 (lot 5) : formulaire, catégorie « Question sur un produit », lecture `autre_sav`, sans n°, famille,
signal ni sous-type, expéditeur authentifié, premier message du fil ; l'exécuteur écrit avec l'envoi l'exception `reponse_attente_suite_equipe`
(`MESSAGES_ATTENTE`, `docs/routage.md` §5.1) et l'équipe répond ensuite depuis l'application. Envoi réel retenu par `mode_question_produit`. Garde le « Belle journée à vous ✨ » écrit par Brow.X.
