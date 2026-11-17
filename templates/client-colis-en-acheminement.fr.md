# Modèle client · colis en cours d'acheminement

Cas T11, réponse type n° 2 de Brow.X. Provenance : Brow.X, 2026-11-10 : texte de Brow.X (Cindy), reçu le 2026-11-10 (`docs/propositions-brow-x.md`, section D, point 1). Aucun texte libre généré. Les réponses sont les modèles de Brow.X, pas du texte IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Bonne nouvelle ! 💗

Votre commande n° {numero_commande} a bien été préparée et remise au transporteur. Elle est actuellement en cours d'acheminement vers sa destination.

Vous pouvez suivre son évolution ici : {lien_suivi}.

Nous vous souhaitons une belle réception et vous remercions encore pour votre confiance !

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Absent ou douteux : « Bonjour, » (comme le modèle A2 : `client-colisee-en-attente.fr.md`).
- `{numero_commande}` : `#` et 5 chiffres, comme les autres modèles (la typographie « n° #… » reste la question 14 du §10 de `docs/routage.md`), après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).
- `{lien_suivi}` : `Parcels[].TrackingUrl` de Futurlog validée (`core/route/lien-suivi.ts`), insérée telle quelle, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
Action T11. Branchée le 2026-11-15 en ombre et en brouillon : états 40 (ShippingDate de moins de 2 jours ouvrés), 55 ou 60 (dernier changement d'état daté de moins de 2 jours ouvrés), tous les colis dans ce groupe, identité par la voie 1, 2 ou 3. `{lien_suivi}` : `Parcels[].TrackingUrl` de Futurlog, insérée telle quelle, acceptée si son hôte est exactement dans `www.mondialrelay.com`, `colisprive.com`, `wwwapps.ups.com`, `www.chronopost.fr`, `www.laposte.fr`, `gls-group.eu`, `www.dhl.com`, si elle contient le n° de suivi de chaque colis et si les colis ont un seul lien (`core/route/lien-suivi.ts`). Ouverte au routeur le 2026-11-16 (lot 3) : l'état et le lien sont relus dans Futurlog juste avant l'envoi (`etat_change`, `lien_suivi_change`) ; l'envoi réel reste retenu par les réglages.
