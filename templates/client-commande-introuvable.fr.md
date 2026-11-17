# Modèle client · Commande introuvable : demande du n° (T23)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 6 · Numéro de commande introuvable (COMMANDE_INTROUVABLE).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous ne retrouvons pas de commande portant le numéro indiqué. Pourriez-vous nous transmettre le numéro qui figure dans l’e-mail de confirmation de votre commande ?

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) ; absent ou douteux, la ligne devient « Bonjour, » (repli de core/modeles.ts)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Aucune commande Shopify à l’adresse de l’expéditrice
- Numéro cité absent (commandeParNom, sans borne de date) ou d’une autre identité ; rien n’en est révélé
- Aucune demande de précision ni de pièce déjà envoyée dans le fil (garde seconde_demande, C11)
- Une seule demande dans le message (message mixte : équipe)

## Statut

`actif_ombre`.
État après envoi : étape `attente_numero`, attente de `cliente`, relance `T27`. N° strict lu dans la réponse, puis routeur normal ; sans réponse après la relance : règle de fin d’attente.
