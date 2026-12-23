# Ticket Futurlog · relance litige livraison

Flux `docs/flux-livre-non-recu.md`. Texte de la procédure Brow.X (version consolidée du 2026-10-20, transmise par Simon le 2026-10-29),
raccourci le 2026-12-23 (demande de Brow.X : l’essentiel d’abord) ; les crochets sont remplacés par des variables. Aucun texte libre généré.

Objet : `Relance – Litige livraison commande n° {numero_commande} – Ticket {numero_ticket}`

```
Bonjour,

Commande : {numero_commande}

Toujours pas de nouvelles de notre litige livraison (ticket {numero_ticket}) : la cliente attend.

Merci de nous dire où en est l’enquête du transporteur et si le colis sera indemnisé.

L’équipe Brow.X Professionnel
```

## Notes

Canal : `ReplySupportRequest` sur le ticket ouvert (pas de champ objet : l'objet ci-dessus est repris en tête du message).
Délai (décision de Brow.X du 2026-11-30, qui remplace H10 c : « relance tous les 4 jours, autant de fois que nécessaire ») : le service envoie cette relance seul, tous les 4 jours sans réponse de Futurlog depuis son dernier envoi (`delai_relance_futurlog_jours`), au plus 10 fois depuis la dernière réponse (`relance_futurlog_max`), puis la réclamation revient à l’équipe (`core/relance-futurlog.ts`, `jobs/actions.ts` relancerFuturlog). En ombre, la relance est seulement simulée.
