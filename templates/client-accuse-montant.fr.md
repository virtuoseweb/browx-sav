# Modèle client · Montant cité ou double prélèvement : paiement vérifié (T143)

Signalements (Simon, 2026-11-24 : « On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte ») : accusé écrit par délégation sur le ton des modèles Brow.X, actif en ombre, modifiable par l’équipe dans l’application. Le montant écrit par la cliente n’est jamais repris ni confirmé ; réponse après contrôle. Aucune date promise, aucun remboursement annoncé.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous avons bien noté le montant que vous nous indiquez. Notre équipe contrôle le paiement de votre commande et les prélèvements enregistrés de notre côté, et revient vers vous après ce contrôle.

Merci pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Montant écrit (€, euros, CHF) ou double prélèvement supposé (core/route/lexiques.ts signalementLu, type `montant`)
- Expéditeur authentifié, sans Reply-To différent ; aucune donnée de commande révélée
- Jamais deux fois dans un dossier ; après l’envoi, le dossier reste suivi par l’équipe (urgent)

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (le dossier reste à l’équipe).
