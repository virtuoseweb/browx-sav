# Modèle client · colis disponible au point relais, sans lien de suivi

Cas T185, lot SUIVI-SANS-LIEN-1202 (2026-12-02), complément de la décision 49 de Simon (`docs/decisions-delegation.md`, lecture de l'assistant, à confirmer par Simon). Variante de T12 sans la phrase du lien de suivi, pour quand Futurlog n'en donne pas de conforme. Texte repris du modèle T12, tranché par délégation (H9), modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 17 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Bonne nouvelle ! Votre commande n° {numero_commande} est disponible dans votre point relais. 📦

Pour rappel, passé le délai de retrait en point relais, votre colis nous est retourné. Merci de vous y rendre rapidement avec votre pièce d’identité pour éviter son retour.

Merci pour votre confiance et belle découverte de vos produits !

L’équipe Brow.X Professionnel ✨
```

Avec le transporteur nommé et le numéro de suivi du colis donnés par Futurlog, paragraphe ajouté après celui qui commence par `Bonne nouvelle !` : `Le transporteur est {nom_transporteur} et le numéro de suivi du colis est {numero_colis}.`
Avec le transporteur nommé seul : même paragraphe : `Le transporteur est {nom_transporteur}.`
Avec le numéro de suivi du colis seul : même paragraphe : `Le numéro de suivi du colis est {numero_colis}.`

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3, comme T12).
- `{nom_transporteur}` : nom du transporteur d'après le code transporteur commun à tous les colis (table fermée de `core/modeles.ts`, `NOM_TRANSPORTEUR` : jamais l'adresse d'un lien ni un texte du message) ; absent si les colis ont plusieurs transporteurs ou un code hors de la table : la phrase correspondante n'existe pas.
- `{numero_colis}` : `TrackingNumber` de Futurlog, seulement quand la commande n'a qu'un colis et qu'il tient dans `[A-Za-z0-9-]{5,40}` ; sinon absent : la phrase correspondante n'existe pas. Aucune adresse de suivi n'est jamais écrite dans ce texte.

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T185 (`core/route.ts`, branche de l'état 70, mêmes gardes que T12 : tous les colis à 70, identité par la voie 1, 2 ou 3, aucun mot d'argent, aucun retrait en difficulté, intention suivi ou point relais) quand Futurlog ne donne aucun lien de suivi (`lien_suivi_absent`) ou un lien non conforme (`lien_suivi_non_conforme`). Texte de T12 sans la phrase du lien.
Aucune date promise ni estimée. `jobs/actions.ts` ne planifie pas ce code (route du jour exception) : sa relecture à l'envoi reste à écrire avant toute ouverture.
