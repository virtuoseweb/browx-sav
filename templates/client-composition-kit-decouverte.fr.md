# Modèle client · Contenu d’un kit découverte (T77)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 18 · Contenu des kits.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour l’intérêt que vous portez à notre boutique !

Pour répondre à votre question, le {nom_kit} ne contient pas les pads. Il convient de les ajouter séparément à votre commande selon vos besoins.

N’hésitez pas si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {nom_kit} : titre Shopify (product.title, connectors/shopify.ts:1460) du produit renseigné dans produit_kit_decouverte

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:produit_kit_decouverte}` (condition) : Le kit découverte dans le catalogue Shopify

## Conditions de fait

- Le message nomme ce kit (titre reconnu par le code) et demande s’il contient des pads (vocabulaire fermé : pad, pads, coussinet)
- Question avant ou hors commande, sans signalement d’un article manquant
- Aucun mot d’ingrédient, d’allergie ni de santé
- Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Réponse envoyée et inscrite au rapport quotidien ; aucune attente ; dossier clos.
