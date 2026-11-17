# Modèle client · Conformité réglementaire d’une marque (T40)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Conformité réglementaire d'une marque.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous vous confirmons que les produits de la marque {A_RENSEIGNER:marque_conforme} sont parfaitement conformes aux normes européennes en vigueur.

Vous trouverez en pièce jointe la notification {A_RENSEIGNER:nom_notification} attestant de cette conformité.

Nous restons à votre entière disposition pour tout renseignement complémentaire et vous souhaitons une excellente journée.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; pièce jointe : fichier_notification

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:marque_conforme}` (texte) : Le nom de la marque (sert aussi à reconnaître la demande)
- `{A_RENSEIGNER:nom_notification}` (texte) : Le nom de la notification, tel qu’il figure sur le document
- `{A_RENSEIGNER:fichier_notification}` (piece_jointe) : Le PDF de la notification, celui que l’équipe envoie déjà aux clientes

## Conditions de fait

- Le message demande seulement la conformité ou les normes, sans substance, ingrédient ni allergie
- Aucun dossier de défaut ouvert dans le fil
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- La marque renseignée est citée dans le message, aucune autre marque

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Tout nouveau message repart dans le moteur.
