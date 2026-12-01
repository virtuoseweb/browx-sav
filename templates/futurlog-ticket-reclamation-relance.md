# Ticket Futurlog · relance réclamation colis (où est le colis)

Flux `docs/flux-ou-est-mon-colis.md`. Relance du ticket F1 (`templates/futurlog-ticket-reclamation.md`), écrite le 2026-12-01 dans le ton des relances F4
et F5 de la procédure Brow.X ; seules les accolades sont remplacées par des variables. Aucun texte libre généré, aucune date promise.

Objet : `Relance – Réclamation commande {numero_commande} – Ticket {numero_ticket}`

```
Bonjour,

Nous revenons vers vous concernant notre réclamation pour la commande {numero_commande} (n° de suivi : {numero_suivi}), ouverte sous la référence {numero_ticket}.

Nous n’avons pas encore eu de retour de votre part. Pourriez-vous nous indiquer où en est la réclamation et ce que vous savez du colis ?

Notre cliente est toujours dans l’attente d’une solution.

Merci d’avance pour votre retour.

Bien cordialement,
L’équipe Brow.X Professionnel
```

## Notes

Canal : `ReplySupportRequest` sur le ticket ouvert (pas de champ objet : l'objet ci-dessus est repris en tête du message). Décision de Brow.X du
2026-11-30 (remplace H10 c) : le service relance le ticket tous les 4 jours tant que Futurlog n'a pas répondu (délai réglable, `delai_relance_futurlog_jours`),
au plus 10 fois depuis la dernière réponse (`relance_futurlog_max`), puis la réclamation revient à l'équipe (`core/relance-futurlog.ts`).
`numero_suivi` est relu dans Futurlog au moment de la relance (un seul colis) ; sans lui, rien ne part et l'équipe est prévenue.
