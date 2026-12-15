# Modèle client · colis indiqué livré par le transporteur, sans lien de suivi

Cas T186, lot SUIVI-SANS-LIEN-1202 (2026-12-02), complément de la décision 49 de Simon (`docs/decisions-delegation.md`, lecture de l'assistant, à confirmer par Simon). Variante de T150 sans la phrase du lien de suivi, pour quand Futurlog n'en donne pas de conforme. Texte repris du modèle T150, tranché par délégation (H9), modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fils 5, 10 et 22 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Après vérification, votre commande {numero_commande} est indiquée comme livrée par le transporteur.

Merci de vérifier votre boîte aux lettres (avis de passage), votre entourage et vos voisins. Si le colis reste introuvable, répondez simplement à ce message : nous déclarerons la perte au transporteur et demanderons une enquête. Une attestation sur l’honneur vous sera alors demandée, ainsi que le partage de votre pièce d’identité.

Merci de votre compréhension et de votre patience.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

Avec le transporteur nommé et le numéro de suivi du colis donnés par Futurlog, paragraphe ajouté après celui qui commence par `Après vérification` : `Le transporteur est {nom_transporteur} et le numéro de suivi du colis est {numero_colis}.`
Avec le transporteur nommé seul : même paragraphe : `Le transporteur est {nom_transporteur}.`
Avec le numéro de suivi du colis seul : même paragraphe : `Le numéro de suivi du colis est {numero_colis}.`

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3, comme T150).
- `{nom_transporteur}` : nom du transporteur d'après le code transporteur commun à tous les colis (table fermée de `core/modeles.ts`, `NOM_TRANSPORTEUR` : jamais l'adresse d'un lien ni un texte du message) ; absent si les colis ont plusieurs transporteurs ou un code hors de la table : la phrase correspondante n'existe pas.
- `{numero_colis}` : `TrackingNumber` de Futurlog, seulement quand la commande n'a qu'un colis et qu'il tient dans `[A-Za-z0-9-]{5,40}` ; sinon absent : la phrase correspondante n'existe pas. Aucune adresse de suivi n'est jamais écrite dans ce texte.

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T186 (`core/route.ts`, branche de l'état 90 du suivi, mêmes gardes que T150 : intention `suivi_colis`, commande et tous les colis à 90, identité par la voie 1, 2 ou 3, ni remboursement, ni retour, ni article remboursé, message sans non-réception, sans mot d'argent, sans signalement ni urgence, vocabulaire fermé de T150) quand Futurlog ne donne aucun lien de suivi ou un lien non conforme (`suivi_90_ambigu`), et qu'aucun suivi du transporteur n'est lu. Le texte dit que le transporteur INDIQUE la livraison : elle n'est jamais affirmée comme prouvée, et aucune date n'est citée.
Aucune date promise ni estimée. `jobs/actions.ts` ne planifie pas ce code (route du jour exception) : sa relecture à l'envoi reste à écrire avant toute ouverture.
