# Modèle client · Conseil : pads pour une courbure marquée (T79)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Conseil produit avant achat.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message et l’intérêt que vous portez à nos produits.

Pour un effet {A_RENSEIGNER:effet_courbure} bien prononcé, nous vous recommandons vivement notre gamme de pads {A_RENSEIGNER:gamme_pads_coquillage} en forme de coquillage. Leur design spécifique est idéal pour apporter une très belle courbure et valoriser le regard de vos clientes.

N’hésitez pas si vous avez d’autres questions, nous restons à votre disposition pour vous conseiller.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:effet_courbure}` (texte) : Le nom de l’effet recherché, tel que les clientes l’écrivent (sert aussi à reconnaître la demande)
- `{A_RENSEIGNER:gamme_pads_coquillage}` (texte) : Le nom de la gamme de pads en forme de coquillage
- `{A_RENSEIGNER:produit_pads_coquillage}` (condition) : Le produit correspondant dans le catalogue

## Conditions de fait

- Le message demande un conseil de pads et nomme l’effet renseigné dans effet_courbure
- Aucune commande liée, aucune marque tierce citée, une seule question
- Produit renseigné actif au catalogue (relu à l’envoi)
- Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Message suivant : LIMITE_SUIVI_TECHNIQUE une fois, puis équipe.
