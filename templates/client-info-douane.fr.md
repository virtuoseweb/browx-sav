# Modèle client · question sur les frais de douane pour une livraison en Suisse

Cas T20, lot 12 (2026-11-17). Provenance : brouillon construit sur la réponse de l'équipe lue dans le dossier témoin (`docs/propositions-brow-x.md`, section H, entrée « Lot 12 ») ; **texte à valider par Brow.X avant toute ouverture d'envoi**. Aucun texte libre généré par l'IA : les réponses sont les modèles de Brow.X.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Pour une livraison hors Union européenne, des frais de douane peuvent être à régler si votre colis fait l’objet d’un contrôle douanier lors de son arrivée. Ce n’est pas automatique, mais il est possible que votre colis soit contrôlé.

Nous restons à votre disposition si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : aucune commande lue, « Bonjour, ».

## Statut

Brouillon, ombre d'abord : aucun réglage d'envoi ouvert (`mode_flux_1` ou `mode_question_produit` absents ou en ombre). Signature G2.
Action T20 : A et B lisent `autre_sav`, mot de douane et pays de la liste fermée `PAYS_TIERS_DOUANE`, aucune commande ni n°, premier message ; flux `question_produit`. État après envoi : `AUTO`, clôture. « hors Union européenne » remplace « en dehors de l’Union européenne » de la spécification : le filet d'anonymisation masque une majuscule collée à une élision (« l’Union »), ce qui casserait son test sur les modèles. **Formulation à confirmer par Brow.X contre les CGV** (absentes du dépôt) ; liste des pays à valider.
