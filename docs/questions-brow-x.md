# Questions pour Brow.X · réunion du 30 novembre 2026

Une question à la fois, phrases courtes, sans détail technique. Noter la réponse sous chaque question.

## Pour ouvrir la V1

1. Par quel flux voulez-vous commencer ?
2. Qui relit les premières réponses, et pendant combien de jours ?
3. Qui reçoit les alertes quand une demande part à l'équipe ?
4. Tout le monde se connecte avec info@, ou chacune avec son adresse ?

## Règles des quatre flux

5. Une cliente écrit « je n'ai pas eu le paquet, remboursez-moi » alors que le colis est indiqué livré : on lance la procédure « livré non reçu »,
   ou l'équipe répond ?
6. Colis immobile : la réclamation s'ouvre après 2 jours ouvrés sans mouvement (1 jour si le colis n'est pas enlevé). Ce délai vous convient ?
   (déjà décidé, à faire confirmer seulement)
7. Mondial Relay en « livré non reçu » : vous gardez ces demandes pour l'équipe ? (décision du 10 novembre, à faire confirmer seulement)
8. DPD : pouvez-vous nous envoyer le formulaire complet d'attestation ?
9. Réglée le 2026-12-01 par la page publique des retours : 5,99 € France, 7,99 € Union européenne, 25 € hors Union.
10. Réglée le 2026-12-01 par la page publique des retours : 5 à 10 jours ouvrés.

## Informations manquantes dans les réponses types

11. Quelles zones livrez-vous, et sous quels noms ? (T33)
12. Quels tarifs pour la zone principale et les îles ? (T76)
13. Quel est le lien de BrowRenaissance Academy ? (T37)
14. Quel est le lien de la vidéo du protocole ? (T39)
15. Quelles gammes sont ouvertes à la distribution ? (T69)

## Hors cadrage (partie 2 de la réunion)

16. Combien de temps prend aujourd'hui une demande hors des quatre flux (Myriam, Cindy) ?
17. Quels modules vous intéressent : fiche cliente, base de connaissance, réponses hors flux, chiffres, campagnes ?
18. Qui relit les 508 fiches de « Ce que le service sait » ?
19. Êtes-vous d'accord pour que le service garde le détail des commandes (clientes repérées par un code, sans nom ni adresse) ?
    Sans cet accord, « Achetés avec », « Acheteuses et réachat » et « Demandes SAV liées » restent vides (`VENTES_DETAIL`).

## Après la réunion (relevé du 1er décembre 2026, rejeux sur le courrier réel)

Les questions 11 à 18 restent ouvertes : sans elles, les réponses hors des quatre flux ne peuvent pas partir seules.

20. Une cliente reçoit un colis vide : c'est un vol pendant le transport, ou une erreur de préparation ? (aujourd'hui : l'équipe répond)
21. Erreur de préparation sur une commande partie en plusieurs colis : on ouvre une réclamation par colis, ou une seule ?
22. Quel texte voulez-vous pour la réponse « réclamation ouverte chez le transporteur » ?
23. Relance de Futurlog tous les 4 jours : jusqu'à combien de relances avant de vous prévenir ?

24. (2026-12-02) Suivi des transporteurs : Shopify ne reçoit l'état de livraison et les étapes que pour UPS. Pouvez-vous demander à Futurlog de rétablir cette remontée pour Mondial Relay, Colissimo, Chronopost, Colis Privé, GLS et DHL, ou d'ajouter à leur API (`GetShipments` ne les donne pas, vérifié dans leur documentation le 2026-12-02) le dernier événement du transporteur, sa date, la date de livraison et la preuve de livraison ? (message complet remis à Simon le 2026-12-02 ; sans cela, les colis bloqués de ces transporteurs restent à l'équipe)

Sources : `tasks/todo.md` (questions 9 à 15), `docs/guide-presentation.md` (1, 2, 16, 17), `docs/demo-client.md` §4 bis (5 à 8).
