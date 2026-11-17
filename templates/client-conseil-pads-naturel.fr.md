# Modèle client · Conseil : pads pour un effet naturel (T80)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Conseil produit avant achat.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message et l’intérêt que vous portez à nos produits.

Pour répondre à la demande de vos clientes souhaitant un résultat ultra-naturel et très discret, nous vous recommandons les pads {A_RENSEIGNER:gamme_pads_naturel} de chez Brow.X Professionnel : {A_RENSEIGNER:lien_pads_naturel}

Afin d’obtenir cet effet très doux et d’éviter un rendu « trop relevé », il est essentiel de bien choisir la taille du pad en fonction de la paupière et de la longueur des cils naturels de chaque cliente. Opter pour une taille plus grande que celle habituellement sélectionnée permettra d’adoucir la courbure et d’offrir un galbe parfaitement naturel.

N’hésitez pas si vous avez la moindre question complémentaire.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:gamme_pads_naturel}` (texte) : Le nom de la gamme de pads au rendu le plus naturel
- `{A_RENSEIGNER:lien_pads_naturel}` (texte) : L’adresse https de sa fiche produit
- `{A_RENSEIGNER:produit_pads_naturel}` (condition) : Le produit correspondant dans le catalogue

## Conditions de fait

- Le message demande des pads pour un rendu naturel ou discret (vocabulaire fermé : naturel, discret, doux, pas trop relevé)
- Aucune commande liée, aucune marque tierce citée, une seule question
- Produit renseigné actif au catalogue (relu à l’envoi)
- Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Message suivant : LIMITE_SUIVI_TECHNIQUE une fois, puis équipe.
