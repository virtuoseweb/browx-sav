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

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Annulation trop tardive (T180 du routeur) : état Futurlog 30, 40, 55 ou 60 relu juste avant le ticket
- Aucun retour déjà annoncé chez Futurlog (relevé des retours), ni ouvert dans Shopify ; commande ni annulée ni remboursée
- Ticket ouvert par CreateSupportRequest, un seul par commande, LinkedEntities = la commande ; une issue inconnue n’est jamais rejouée
- Identité par la voie 1, 2 ou 3 du routeur (gardes de T180)

## Statut

`actif_ombre`, branché par F9-TICKET-RETOUR-1202 (2026-12-02) : action F9 de la liste fermée (`CodeAction`, contrainte `tickets_code_action`, migration 0080), geste « retour » (voie et étape `ticket_f9`, `core/gestes.ts`), exécuteur `jobs/actions.ts` (relecture avant l'appel, ticket réservé avant, un seul appel, issue inconnue jamais rejouée, un seul ticket par commande). Position `geste_retour` réglée dans l'application, « à confirmer » par défaut ; l'automatique reste réservé à Simon. T180 part après le ticket créé. Quand le colis revient (relevé des retours, états 215 ou 300), l'équipe est prévenue une fois : « Colis revenu : remboursement à décider ». Premier ticket réel réservé à Simon.
État après envoi : `attente_retour_colis`, attente de l'événement (retour du colis à l'entrepôt).
