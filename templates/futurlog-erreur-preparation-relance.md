# Ticket Futurlog · relance réclamation erreur de préparation (n° 3)

Flux `docs/flux-erreur-produit.md`. Texte de la procédure Brow.X (e-mail à Simon du 2026-10-19), raccourci le 2026-12-23 (demande de Brow.X : l’essentiel d’abord) ; les
crochets sont remplacés par des variables. Aucun texte libre généré.

Objet : `Relance – Réclamation commande n°{numero_commande} – SKU {sku}`

```
Bonjour,

Commande : {numero_commande}
SKU : {sku}

Pour rappel, la cliente a reçu {probleme_constate} au lieu de {attendu}.
Toujours pas de réponse à notre réclamation, transmise le {date_premiere_demande}.

Merci de nous dire où en est votre vérification et si la réexpédition sans frais est validée.

L’équipe Brow.X Professionnel
```

## Notes

Canal : `ReplySupportRequest` sur le ticket ouvert (pas de champ objet ni de pièce jointe : l'objet ci-dessus est repris en tête du message). Délai (décision de Brow.X du 2026-11-30, qui remplace H10 c : « relance tous les 4 jours, autant de fois que nécessaire ») : le service envoie cette relance seul, tous les 4 jours sans réponse de Futurlog depuis son dernier envoi (`delai_relance_futurlog_jours`), au plus 10 fois depuis la dernière réponse (`relance_futurlog_max`), puis la réclamation revient à l’équipe (`core/relance-futurlog.ts`, `jobs/actions.ts` relancerFuturlog). En ombre, la relance est seulement simulée.
