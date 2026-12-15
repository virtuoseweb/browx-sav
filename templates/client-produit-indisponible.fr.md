# Modèle client · Produit en rupture de stock (T38)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 17 · Retour en stock d'un produit (réassort).

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 7 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre intérêt. Le produit {nom_produit} est actuellement en rupture de stock et nous travaillons à le rendre de nouveau disponible au plus vite ; nous n’avons pas encore de date confirmée.

Vous pouvez vous inscrire sur la fiche du produit pour recevoir une alerte : cliquez sur le bouton d’alerte de retour en stock et vous recevrez un e-mail dès que le produit sera de nouveau disponible.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

prenom : sortie.prenom du routeur, jamais le prénom Shopify brut ; absent : la salutation devient « Bonjour, » (core/modeles.ts:2-3, seul repli permis ; toute autre variable absente lève variable_manquante, donc aucun envoi) ; nom_produit : titre du produit Shopify (product.title, connectors/shopify.ts:1460), reconnu par le code dans le message, jamais fourni par l'IA

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Un seul produit du catalogue reconnu dans le message, statut actif
- Stock relu à l'envoi : toutes les variantes suivies (tracked vrai) et à zéro ou moins ; une variante non suivie envoie la demande à l'équipe
- Point à vérifier, non lu aujourd'hui : un produit à zéro mais encore vendable par sa règle de vente rendrait le texte faux
- Le produit n'est pas un kit dont un seul composant manque (32/8 : équipe)
- Réglage alerte_retour_stock_sur_fiche à oui
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`inactif_champ_non_lu` ; manques : catalogue non branché au routeur ; inventoryPolicy non lu.
État après envoi : étape `close`, attente de `aucune`. Aucun rappel de retour en stock.
