# Modèle client · Article manquant : justificatifs (T200)

PRODUIT-MANQUANT-1228 (Brow.X, 2026-12-28, commande #19451 : « réponse par le service non conforme à notre politique, voilà la bonne réponse »). Texte de Brow.X ; « document disponible à la fin de l’article » devient « en pièce jointe » : le document part avec l’e-mail. Le service l’envoie à la place de T4 quand la cliente signale un article manquant ; l’équipe le modifie dans l’application, et le service envoie le texte modifié. Sujet : Réclamation et erreur.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Tout d’abord, nous vous remercions sincèrement pour votre commande et pour la confiance que vous accordez à notre marque. 💖

Nous sommes désolés d’apprendre qu’il manque un ou plusieurs produits dans votre colis.

Afin de nous permettre d’ouvrir une réclamation et de trouver une solution dans les meilleurs délais, nous vous invitons à nous transmettre les éléments suivants :

• Une photo de l’ensemble des articles reçus dans le colis d’origine ;
• Une photo de l’étiquette d’expédition présente sur le colis ;
• Une photo ou un scan de l’attestation sur l’honneur de non-détention du produit, complétée et signée (document en pièce jointe).

⏱ Ces pièces justificatives doivent nous être envoyées dans un délai de 7 jours à compter de la date de livraison de votre commande.

Dès réception de ces documents, nous procéderons aux vérifications nécessaires et reviendrons vers vous dans les plus brefs délais afin de vous apporter une solution adaptée.

Nous vous remercions par avance pour votre coopération et restons à votre entière disposition si vous avez la moindre question.

Belle journée à vous,
L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité ; absent ou douteux : « Bonjour, ».

## Valeurs à renseigner (H10)

Aucune.

## Pièce jointe

`pieces-jointes/attestation-non-detention-produits.pdf`, ajoutée par le code. L’attestation de non-conformité reste réservée au produit reçu par erreur (T4).

## Conditions de fait

- Les deux lectures disent « erreur de préparation », article manquant
- Conditions de T4 (commande reconnue, colis entre les mains de la cliente, aucun document déjà demandé)

## Statut

`feu_vert`.
État après envoi : celui de T4 (étape `attente_pieces`, attente de `cliente`).
