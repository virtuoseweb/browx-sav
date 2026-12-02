# Ticket Futurlog · Demande de retour d’un colis parti (F9)

Lot MODELES-MANQUANTS-1202 (2026-12-02), décision 28 de Simon : pour une annulation trop tardive, le service ouvre la réclamation Futurlog de retour. Texte tranché par délégation (H9), sur le modèle de F6 (`templates/futurlog-ticket-annulation.md`) ; aucun ticket de retour dans le corpus.

Objet : `{order_number} - Demande de retour`

```
Bonjour,

Nous vous contactons concernant la commande n°{order_number}. La cliente a demandé l’annulation de sa commande, déjà colisée ou expédiée. Pourriez-vous, s’il vous plaît, demander le retour du colis à notre entrepôt et nous prévenir dès son arrivée ?

Merci d’avance.

L’équipe Brow.X Professionnel
```

## Variables

{order_number} : n° Shopify sans « # », forme 12345 (comme F6).

## Statut

Non branché : ni action (`CodeAction` s'arrête à F7, contrainte `tickets_code_action` en base), ni exécuteur, ni position réglée. Aucun appel réel possible. Pour l'ouvrir « à confirmer » comme F6 : action F9, migration de la contrainte, geste et exécuteur (`jobs/actions.ts`), puis la preuve du premier appel réservée à Simon (`tasks/todo.md` MODELES-MANQUANTS-1202).
