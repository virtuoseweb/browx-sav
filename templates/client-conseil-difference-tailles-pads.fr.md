# Modèle client · Conseil : tailles des pads (T81)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Conseil produit avant achat.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message et l’intérêt que vous portez à nos produits.

La différence entre les tailles réside principalement dans la forme du pad et le niveau de courbure (ou l’effet bombé) souhaité pour le rehaussement. La taille S convient aux cils courts, pour offrir une courbure nette et redressée dès la racine. Les tailles {A_RENSEIGNER:tailles_suivantes} offrent des variantes au niveau de la forme, permettant d’obtenir un rendu légèrement plus bombé ou une courbure plus douce selon la morphologie de l’œil et le résultat recherché.

N’hésitez pas si vous avez d’autres questions.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:tailles_suivantes}` (texte) : Les noms des tailles au-delà de S, séparés par « et »
- `{A_RENSEIGNER:gamme_pads_tailles}` (condition) : La gamme de pads concernée dans le catalogue

## Conditions de fait

- Le message demande la différence entre les tailles de pads de la gamme renseignée
- Aucune commande liée, aucune marque tierce citée, une seule question
- Produit renseigné actif au catalogue (relu à l’envoi)
- Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Message suivant : LIMITE_SUIVI_TECHNIQUE une fois, puis équipe.
