# Modèle client · colis disponible au point relais

Cas T12, réponse type n° 3 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 17 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Bonne nouvelle ! Votre commande n° {numero_commande} est disponible dans votre point relais. 📦

Pour rappel, vous avez 5 jours pour récupérer votre colis en point relais ; passé ce délai, celui-ci nous est retourné. Merci de vous y rendre rapidement avec votre pièce d’identité pour éviter son retour.

Vous pouvez consulter les informations de retrait ici : {lien_suivi}.

Merci pour votre confiance et belle découverte de vos produits !

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Absent ou douteux : « Bonjour, » (comme le modèle A2 : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : `#` et 5 chiffres, comme les autres modèles (la typographie « n° #… » reste la question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).
- `{lien_suivi}` : `Parcels[].TrackingUrl` de Futurlog validée (`core/route/lien-suivi.ts`), insérée telle quelle, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
Action T12. Branchée le 2026-11-15 en ombre et en brouillon : état 70 (Disponible au point de retrait), tous les colis à 70, intention suivi ou point relais, identité par la voie 1, 2 ou 3. Pour cette seule route, la mention « point relais » de la cliente ne déclenche pas le signal `evenement_transporteur` ; les autres mots du signal bloquent toujours. `{lien_suivi}` : même source et mêmes conditions que T11. Ouverte au routeur le 2026-11-16 (lot 3) : état et lien relus dans Futurlog juste avant l'envoi, comme T11 ; l'envoi réel reste retenu par les réglages.
