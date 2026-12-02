# Modèle client · colis pris en charge par le transporteur, sans mouvement ni date

Cas T187, lot SUIVI-SANS-LIEN-1202 (2026-12-02), complément de la décision 49 de Simon (`docs/decisions-delegation.md`, lecture de l'assistant, à confirmer par Simon) : « tu donnes ce que tu peux obtenir des transporteurs ». Texte tranché par délégation (H9), modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message.

Votre commande n° {numero_commande} a bien été préparée et remise au transporteur, qui l'a prise en charge.

Si vous avez la moindre question, répondez simplement à ce message.

L’équipe Brow.X Professionnel ✨
```

Avec un lien de suivi conforme, paragraphe ajouté après celui qui commence par `Votre commande n°` : `Vous pouvez consulter son suivi ici : {lien_suivi}.`
Avec le transporteur nommé et le numéro de suivi du colis donnés par Futurlog, paragraphe ajouté après celui qui commence par `Votre commande n°` : `Le transporteur est {nom_transporteur} et le numéro de suivi du colis est {numero_colis}.`
Avec le transporteur nommé seul : même paragraphe : `Le transporteur est {nom_transporteur}.`
Avec le numéro de suivi du colis seul : même paragraphe : `Le numéro de suivi du colis est {numero_colis}.`

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3, comme T11).
- `{lien_suivi}` : `Parcels[].TrackingUrl` de Futurlog validée (`core/route/lien-suivi.ts`), insérée telle quelle ; le paragraphe n'existe que si un lien conforme est donné, jamais un lien vide.
- `{nom_transporteur}` : nom du transporteur d'après le code transporteur commun à tous les colis (table fermée de `core/modeles.ts`, `NOM_TRANSPORTEUR` : jamais l'adresse d'un lien ni un texte du message) ; absent si les colis ont plusieurs transporteurs ou un code hors de la table : la phrase correspondante n'existe pas.
- `{numero_colis}` : `TrackingNumber` de Futurlog, seulement quand la commande n'a qu'un colis et qu'il tient dans `[A-Za-z0-9-]{5,40}` ; sinon absent : la phrase correspondante n'existe pas. Aucune adresse de suivi n'est jamais écrite dans ce texte.

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T187 (`core/route.ts`, branche de l'état 40, 55 ou 60) quand l'historique de mouvement manque ou ne prouve rien (`historique_insuffisant`, `mouvement_recent_cas_b` hors veto d'argent, `preuve_transporteur_absente`) : tous les colis dans ce groupe, identité par la voie 1, 2 ou 3, aucun mot d'argent, aucun mot de délai. Le texte dit seulement que la commande est remise au transporteur et prise en charge : il ne dit JAMAIS qu'elle avance, ni depuis quand, et n'annonce aucune date ni aucune réclamation. La règle « colis immobile » (ligne C) garde la priorité quand elle s'applique avec ses preuves.
