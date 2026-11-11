# Application de pilotage du SAV

Demande de Simon (2026-11-11) : livrer le service avec une application. Elle centralise Gmail, Futurlog et Shopify (la fiche client
Shopify tient lieu de CRM). Depuis l'application, on lance un traitement à la main ou on configure l'automatique, flux par flux :
horaires, textes, scénarios. On y voit, pour chaque e-mail reçu, son tri et sa classification, et l'orchestration du support en
direct.

## 1. Principes

- Le moteur reste celui du dépôt : `core/` décide, `jobs/` exécute, `store/` garde l'état. L'application est une vue et une
  télécommande ; elle n'a pas sa propre logique de décision.
- Aucun texte client en base (test de schéma `store/db.test.ts`). L'application lit Gmail, Shopify et Futurlog côté serveur au moment
  de l'affichage, par identifiant de fil et n° de commande. La base ne garde que décisions, comptes, empreintes et états.
- Toute écriture externe (e-mail, ticket, étiquette) passe par un seul module d'écriture, relit les réglages juste avant l'appel,
  écrit son intention en base avant l'appel et ne réessaie jamais une issue ambiguë.
- Réglages en base, absents = position sûre : un flux sans réglage est en ombre, l'envoi est coupé, le disjoncteur est fermé.

## 2. Phases

| Phase | Contenu | Preuve |
| --- | --- | --- |
| 1. Entrées réelles du routeur | Table des envois et des tickets ; `historiqueEnvois`, `modeleDejaEnvoye`, `ticketF1`, `ticketF1Ouvert`, plafond lus en base au lieu des valeurs figées de `jobs/entree.ts` | un test par règle réveillée (R4, doublon 7 jours, C11, C14, `ecriture_futurlog_ambigue`) |
| 2. Réglages par flux | Mode par flux (`ombre`, `brouillon`, `envoi`) en base, absent = ombre ; mode du passage = plafond ; cron lu en base, ombre par défaut | tests et mutants sur chaque garde |
| 3. Écritures | Module d'écriture unique : envoi Gmail dans le fil (Message-ID choisi, destinataire relu dans le fil), ticket F1 puis e-mail, fenêtre 10 h 30 à 17 h 30 revérifiée, aucun envoi en rejeu | faux connecteurs, mutants ; aucun envoi réel sans accord de Simon |
| 4. Disjoncteur, alertes, récapitulatif | Disjoncteur par flux (`docs/routage.md` §8.4), alerte de passage manquant, récapitulatif quotidien en comptes seuls ; destinataire Simon pendant la construction | tests sur données de base |
| 5. Application, lecture | Tableau de bord : passages, file des e-mails avec classification A et B, route, motif, modèle prévu, état Futurlog et Shopify, exceptions ; essai d'intégration Next.js avec `store/` d'abord | parcours réel, captures |
| 6. Application, commandes | Lancer un passage (`workflow_dispatch`), interrupteur, mode par flux, horaires, disjoncteur ; journal de qui a changé quoi | parcours réel et état relu en base |
| 7. Textes et scénarios | Modèles versionnés en base (auteur, date), validés par le parseur de `core/modeles.ts`, aperçu rendu ; version du routeur incluant les modèles ; scénarios en lecture (table de décision) | aperçu, refus d'un modèle invalide |

La brique F1 reste inerte tant que le modèle T2 est bloqué (« rester informée ») : la ligne C sort en exception, et un ticket sans
réponse à la cliente n'est pas voulu.

## 3. Décisions

- Hébergement : Vercel Hobby (Simon, 2026-11-11), en connaissance de cause : les conditions de Vercel réservent Hobby à un usage
  personnel non commercial.
- Accès : Simon et l'équipe Brow.X, connexion Google limitée à une liste d'adresses (Simon, 2026-11-11).
- Plafond de départ : 10 envois automatiques par passage, réglable dans l'application (Simon, 2026-11-11).
- Ouvert : destinataires des alertes et du récapitulatif (cadrage, question 4) ; Simon seul pendant la construction.
- Ouvert : horaires configurables. Un cron fréquent les jours ouvrés lit les créneaux en base ; chaque exécution consomme des minutes
  GitHub Actions (`npm ci` compris), à vérifier sur le compte.
