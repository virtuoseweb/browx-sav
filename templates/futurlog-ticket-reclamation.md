# Modèle ticket Futurlog · réclamation colis

Formulaire : centre d'aide Futurlog, « Envoyer une demande » (champs observés : Sujet, Description,
Numéro de commande, N° de suivi, Pièces jointes).

| Champ | Valeur |
| --- | --- |
| Sujet | `{order_number} - Où est le colis ?` |
| Description | `{order_number} - Où est le colis ? FAIRE UNE RECLAMATION, merci.` |
| Numéro de commande | `{order_number}` (sans le `#`) |
| N° de suivi | `{tracking_number}` |
| Pièces jointes | aucune |

Équivalent API (`POST /v2/Support/CreateSupportRequest/{merchantCode}`, voir `docs/flux-ou-est-mon-colis.md` §6) :
`Subject` = Sujet ; `Message` = Description, suivie des lignes `Numéro de commande : …` et `N° de suivi : …` ;
`LinkedEntities` = `[{ "Reference": "{order_number}", "Type": "order" }]`.

Variables : `order_number` = n° Shopify sans `#` (ex. 15356) ; `tracking_number` = n° du fulfillment.
Un seul ticket par commande. Le champ « Numéro de commande » propose un historique en autocomplétion :
ne jamais le valider sans relire la valeur.
