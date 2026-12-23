# Ticket Futurlog · relance réclamation colis (où est le colis)

Flux `docs/flux-ou-est-mon-colis.md`. Relance du ticket F1 (`templates/futurlog-ticket-reclamation.md`), écrite le 2026-12-01 et raccourcie le 2026-12-23 (demande de Brow.X) ; seules les accolades sont remplacées par des variables. Aucun texte libre généré, aucune date promise.

Objet : `Relance – Réclamation commande {numero_commande} – Ticket {numero_ticket}`

```
Bonjour,

Toujours pas de réponse à notre réclamation pour la commande {numero_commande} (n° de suivi : {numero_suivi}), ouverte sous la référence {numero_ticket}.

Merci de nous dire où elle en est et ce que vous savez du colis.

L’équipe Brow.X Professionnel
```

## Notes

Canal : `ReplySupportRequest` sur le ticket ouvert (pas de champ objet : l'objet ci-dessus est repris en tête du message). Décision de Brow.X du
2026-11-30 (remplace H10 c) : le service relance le ticket tous les 4 jours tant que Futurlog n'a pas répondu (délai réglable, `delai_relance_futurlog_jours`),
au plus 10 fois depuis la dernière réponse (`relance_futurlog_max`), puis la réclamation revient à l'équipe (`core/relance-futurlog.ts`).
`numero_suivi` est relu dans Futurlog au moment de la relance (un seul colis) ; sans lui, rien ne part et l'équipe est prévenue.
