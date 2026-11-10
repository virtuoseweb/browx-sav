# Cas de référence 001 · Colis Privé sans mouvement

Source : captures d'écran fournies par Simon le 2026-10-24. Données personnelles retirées (nom, adresse, téléphone, e-mail).

| Élément | Valeur |
| --- | --- |
| Commande Shopify | #15356, passée le 2026-10-09 (boutique en ligne) |
| Statut Shopify | Fulfilled, partiellement remboursée, archivée |
| Fulfillment | #15356-F1, date 2026-10-12 |
| Transporteur / suivi | Colis Privé, `S87300057907` |
| Destinataire | boutique professionnelle, Marseille (code postal 13001) |
| Page de suivi Colis Privé | `detailColis.aspx?numColis=S8730005790713001` |
| Statut transporteur | « Votre colis est en cours de préparation par l'expéditeur. Il nous sera confié prochainement. » |
| Historique transporteur | une seule ligne, 2026-10-12 |
| Replanification | impossible (« Votre colis ne peut être replanifié ») |
| Réclamation transporteur | impossible (« le colis n'est pas encore parti de notre agence ») |

Observation à confirmer **[à vérifier]** : `numColis` de l'URL = n° de suivi + code postal du destinataire
(`S87300057907` + `13001`). Un seul cas : ne pas coder cette règle avant d'avoir comparé d'autres colis.

Message client (paraphrasé) : une semaine sans visibilité, le colis aurait été « pris en charge par Colis Privé
depuis lundi » sans mise à jour, commande urgente.

Résultat attendu : cas C (colis immobile) → ticket Futurlog `15356 - Où est le colis ?` avec n° de commande et n° de suivi,
e-mail client « réclamation en cours », relance planifiée à J+4 ouvrés.
