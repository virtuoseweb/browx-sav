# Modèle client · annulation trop tardive : retour demandé, remboursement à réception

Cas T180, lot MODELES-MANQUANTS-1202 (2026-12-02). Provenance : décision 28 de Simon du 2026-12-02 (`docs/decisions-delegation.md`), sur la pratique de l'équipe relevée dans les fils (34) ; phrases reprises de T13 (Cindy, 2026-11-10) et de T42 (remboursement au retour). Texte tranché par délégation (H9), modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message ! 💗

Votre commande n° {numero_commande} étant déjà à un stade avancé de préparation ou d'expédition, nous ne sommes malheureusement plus en mesure de l'annuler directement.

Nous avons demandé son retour à notre entrepôt. Dès réception du colis retourné, nous procéderons au remboursement de votre commande sur votre moyen de paiement d’origine.

Merci pour votre compréhension et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3, comme T13).

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T180, branche « trop tard » de l'annulation (`core/route.ts`) : mêmes gardes que T13 (colisée depuis au plus 1 jour ouvré, ou en route avec un mouvement récent daté, tous les colis dans ces états, vocabulaire fermé, identité par la voie 1, 2 ou 3, ni remboursement ni retour déjà faits, aucune demande d'argent écrite) ; une modification garde T13.
Ticket de retour F9 et alerte au retour du colis branchés par F9-TICKET-RETOUR-1202 (2026-12-02) : T180 ne part que du geste « retour », après la demande de retour créée chez Futurlog (`jobs/actions.ts`) ; le routeur garde T13 quand ce geste est coupé dans Réglages. Le remboursement reste le geste de l'équipe, prévenue quand le colis est revenu (décision 28).
État après envoi : `attente_retour_colis`, attente de l'événement (retour du colis à l'entrepôt).
