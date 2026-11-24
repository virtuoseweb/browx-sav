# Modèle client · Plainte ou mécontentement : excuses et prise en charge (T140)

Signalements (Simon, 2026-11-24 : « Lorsqu’il y a plainte/menace le système doit répondre convenablement. On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte ») : accusé écrit par délégation sur le ton des modèles Brow.X, actif en ombre, modifiable par l’équipe dans l’application. Le passage le place devant la réponse de fond (un seul message, core/fusion.ts) ; le dossier est marqué urgent et l’équipe est prévenue. Aucune date promise, aucun montant, aucune faute reconnue, aucun code promo.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message, et toutes nos excuses pour ce désagrément.

Nous comprenons votre mécontentement. Votre dossier est pris en charge par notre équipe, qui vérifie votre commande, son expédition et son suivi pour vous apporter une réponse précise.

Merci pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Plainte ou mécontentement écrit (core/route/lexiques.ts signalementLu, type `plainte`)
- Expéditeur authentifié, sans Reply-To différent ; aucune donnée de commande révélée
- Jamais deux fois dans un dossier ; après l’envoi, le dossier reste suivi par l’équipe (urgent)

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (le dossier reste à l’équipe).
