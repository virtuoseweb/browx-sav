# Modèle client · commande en cours de préparation

Cas T10, réponse type n° 1 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 21 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre commande et votre confiance ! 💗

Votre commande n° {numero_commande} est actuellement en cours de préparation par notre équipe logistique. Nos commandes sont préparées sous 24 à 48 h ouvrées, hors week-end et jours fériés.

Vous recevrez très prochainement un email contenant votre numéro de suivi dès son expédition.

Belle journée à vous !

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Absent ou douteux : « Bonjour, » (comme le modèle A2 : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : `#` et 5 chiffres, comme les autres modèles (la typographie « n° #… » reste la question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
Action T10. Branchée le 2026-11-15 en ombre et en brouillon (`docs/routage.md` §3.1 ligne A, §5.1, §10 questions 37 et 41) : états Futurlog 1, 25, ou 30 sans colis, Shopify non traitée, commande créée il y a au plus 1 jour ouvré (garde du 2026-11-16, `commande_en_preparation_en_retard` au-delà), commande lue complète (R10, `commande_en_preparation_incomplete` sinon ; non lue aujourd'hui, donc T10 ne sort pas en production), identité par la voie 1, 2 ou 3. Ouverte au routeur le 2026-11-16 (lot 3) ; l'état est relu dans Futurlog juste avant l'envoi (`etat_change`), l'envoi réel reste retenu par les réglages. `{prenom}` : repli « Bonjour, » comme A2 (règle de `core/modeles.ts`). `{numero_commande}` : `^#\d{5}$`, comme les autres modèles.
