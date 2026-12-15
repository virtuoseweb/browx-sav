# Modèle client · colis indiqué livré par le transporteur, lien de suivi pour vérifier

Cas T150, lot SUIVI-LIVRE-1126 (2026-11-26). Provenance : texte tranché par délégation (H9, `docs/decisions-delegation.md`, section « SUIVI-LIVRE-1126 »), sur la réponse que l'équipe donne à chaque fois dans les fils relus (colis indiqué livré, lien de suivi pour vérifier) ; modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fils 5, 10 et 22 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Après vérification, votre commande {numero_commande} est indiquée comme livrée par le transporteur. Vous pouvez consulter le détail de la livraison avec ce lien : {lien_suivi}

Merci de vérifier votre boîte aux lettres (avis de passage), votre entourage et vos voisins. Si le colis reste introuvable, répondez simplement à ce message : nous déclarerons la perte au transporteur et demanderons une enquête. Une attestation sur l’honneur vous sera alors demandée, ainsi que le partage de votre pièce d’identité.

Merci de votre compréhension et de votre patience.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

Avec une date de livraison lue chez le transporteur, ligne qui commence par `Après vérification` remplacée par : `Après vérification, votre commande {numero_commande} a été livrée le {livre_le} selon le transporteur. Vous pouvez consulter le détail de la livraison avec ce lien : {lien_suivi}`

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3, comme T12).
- `{lien_suivi}` : `Parcels[].TrackingUrl` de Futurlog validée (`core/route/lien-suivi.ts`), insérée telle quelle, même contrôle que T12.
- `{livre_le}` (SUIVI-COLIS-1202, 2026-12-02) : jour de la livraison lue chez le transporteur (événements Shopify, page Colis Privé), JJ/MM/AAAA, seulement passé ou du jour (`core/suivi-transporteur.ts`, `dateLivraisonCitable`) ; jamais une date estimée ou promise. Absente : la phrase d'origine, sans date.

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T150, branche de l'état 90 du suivi (`core/route.ts`) : intention `suivi_colis` seulement, commande et tous les colis à 90, identité par la voie 1, 2 ou 3, lien conforme, ni remboursement, ni retour, ni article remboursé, et un message sans non-réception, sans mot d'argent, sans signalement ni urgence, dont chaque mot est dans le vocabulaire fermé de T150 (`core/route/lexiques.ts`). Sinon l'exception d'avant (`suivi_90_ambigu`). État après envoi : `AUTO`. Aucun délai, aucune promesse ; une seule date possible, celle d'une livraison déjà faite et lue chez le transporteur (`colis_livre_date_lue`, SUIVI-COLIS-1202, ombre seule).
