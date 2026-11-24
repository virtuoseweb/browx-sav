# Modèle client · Paiement contesté ou opposition bancaire : vérification (T142)

Signalements (Simon, 2026-11-24 : « On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte ») : accusé écrit par délégation sur le ton des modèles Brow.X, actif en ombre, modifiable par l’équipe dans l’application. Ce que la cliente peut attendre, ce que l’équipe vérifie, le n° de commande demandé s’il manque (une seule question, ouverte). Aucun montant, aucune date promise, aucun remboursement annoncé : un remboursement reste une action validée par une personne.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous avons bien noté votre contestation du paiement. Notre équipe vérifie le paiement de votre commande et les opérations enregistrées de notre côté. Vous recevrez notre réponse dès cette vérification faite.

Si vous ne nous l’avez pas encore indiqué, pourriez-vous nous transmettre le numéro de votre commande ? Il figure dans l’e-mail de confirmation reçu lors de votre achat.

Merci pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Paiement contesté, opposition bancaire, rétrofacturation ou litige ouvert auprès de PayPal ou de la banque (core/route/lexiques.ts signalementLu, type `paiement_conteste`)
- Expéditeur authentifié, sans Reply-To différent ; aucune donnée de commande révélée
- Jamais deux fois dans un dossier ; après l’envoi, le dossier reste suivi par l’équipe (urgent)

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (le dossier reste à l’équipe).
