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
| 1. Entrées réelles du routeur | Table des envois et des tickets ; `historiqueEnvois`, `modeleDejaEnvoye`, `ticketF1`, `ticketF1Ouvert` lus en base (plafond : réglage seul, non passé au routeur) au lieu des valeurs figées de `jobs/entree.ts` | un test par règle réveillée (R4, doublon 7 jours, `ecriture_futurlog_ambigue`) ; C11, C14 et R15 a urgente reportés en phase 3 |
| 2. Réglages par flux | Mode par flux (`ombre`, `brouillon`, `envoi`) en base, absent = ombre ; mode du passage = plafond ; cron lu en base, ombre par défaut | tests et mutants sur chaque garde |
| 3. Écritures | Module d'écriture unique, n'agit que sur un mode effectif `envoi` (`modeEffectif`) ; une décision bloquée aujourd'hui (`routeAujourdhui` hors flux, ex. T2) est plafonnée à `brouillon`, donc jamais envoyée : envoi Gmail dans le fil (Message-ID choisi, destinataire relu dans le fil), ticket F1 puis e-mail, fenêtre 10 h 30 à 17 h 30 revérifiée, aucun envoi en rejeu ; reconnaissance de nos Message-ID (réveille C11, seconde T9, R15 a urgente) ; C14 sur le rang d'envoi, T1 d'abord, brouillons exclus | faux connecteurs, mutants ; aucun envoi réel sans accord de Simon |
| 4. Disjoncteur, alertes, récapitulatif | Disjoncteur par flux (`docs/routage.md` §8.4), alerte de passage manquant, récapitulatif quotidien en comptes seuls ; destinataire Simon pendant la construction | tests sur données de base |
| 4 bis. Dossiers | Table `dossiers` : un cas de support (fil Gmail, flux, n° de commande s'il est connu, état du §2 étape 2 et R3, ouvert le, clos le), relié à ses décisions, envois et tickets ; client identifié par l'empreinte de son adresse (`demandeur_hache`), jamais par son adresse en clair | un client à deux commandes et trois dossiers reconstitué en test |
| 5. Application, lecture | Tableau de bord : passages, file des e-mails avec classification A et B, route, motif, modèle prévu, état Futurlog et Shopify, exceptions ; essai d'intégration Next.js avec `store/` d'abord | parcours réel, captures |
| 6. Application, commandes | Lancer un passage (`workflow_dispatch`), interrupteur, mode par flux, horaires, disjoncteur ; journal de qui a changé quoi | parcours réel et état relu en base |
| 7. Canvas, textes et réglages | Canvas des flux généré depuis `core/route/graphe.ts` avec compteurs ; modèles versionnés en base (auteur, date), validés par le parseur de `core/modeles.ts`, aperçu rendu ; réglages par nœud journalisés ; version du routeur incluant modèles et réglages | test de couverture graphe ↔ routeur ; aperçu ; refus d'un modèle invalide |

La brique F1 reste inerte tant que le modèle T2 est bloqué (« rester informée ») : la ligne C sort en exception, et un ticket sans
réponse à la cliente n'est pas voulu.

## 3. Vue client (Simon, 2026-11-11)

L'application s'organise autour du client, comme un CRM : un client a plusieurs commandes et plusieurs dossiers de support, avec leur
historique.

- **Fiche client** : nom, adresse, téléphone, historique des commandes et tags lus dans Shopify au moment de l'affichage (la fiche
  Shopify tient lieu de CRM) ; dossiers de support, ouverts puis clos ; derniers échanges Gmail ; tickets Futurlog.
- **Dossier** : le cas de support au sens de `docs/routage.md` (fil, flux, état, R3). Chronologie : messages reçus, classification A et
  B avec les passages cités, route et motif, modèle envoyé ou brouillon, ticket Futurlog, relances, intervention humaine.
- **Commande** : état Futurlog (commande et colis), état Shopify, dossiers qui la citent.
- **Recherche** par adresse e-mail, n° de commande ou n° de ticket. Une adresse saisie est hachée côté serveur avec la clé du service
  pour retrouver les dossiers : la base ne garde jamais l'adresse en clair.

## 3 bis. Canvas des flux (Simon, 2026-11-11)

Chaque flux se lit dans un canvas, en diagramme d'étapes à la manière de n8n ou d'un éditeur de séquences e-mail : déclencheurs,
conditions, niveaux, options et sorties à chaque étape.

- **Structure fixe, générée depuis le code** (décision de Simon) : les nœuds et les branches viennent d'une description déclarative des
  règles du routeur (`core/route/graphe.ts`, à écrire), reliée aux identifiants de règle et de motif que chaque décision enregistre. Un
  test vérifie que chaque motif et chaque règle du routeur ont leur nœud : le canvas ne peut pas mentir sur le code.
- **Compteurs en direct** : combien d'e-mails sont passés par chaque nœud sur la période ; un clic ouvre la liste des dossiers concernés.
- **Réglages éditables dans chaque nœud** : texte du modèle et ses variables (aperçu rendu), horaires des passages, délais et seuils
  (jours ouvrés, relance), plafond d'envois, mode du flux (ombre, brouillon, envoi), activation d'une branche. Chaque réglage est validé
  par le code et journalisé (qui, quand, avant, après).
- **Non éditable** : les garde-fous (vetos, doublons, preuves, idempotence, fenêtre d'envoi, liste fermée d'actions). Une nouvelle
  branche ou un nouveau flux passe par le code, avec ses tests.

## 4. Style visuel (Simon, 2026-11-11)

Langage visuel sobre « encre sur blanc », fourni par Simon, adapté à une application dense (tableaux, chronologies) :

- Couleurs : encre `#171717` pour le texte et l'action principale, fond `#fafafa`, cartes `#ffffff`, filets `#ebebeb`, texte
  secondaire `#4d4d4d`, discret `#888888`. Aucune couleur d'accent de marque. États : lien et information `#0070f3`, erreur `#ee0000`,
  attention `#f5a623`, avec leurs fonds pâles. Le dégradé multicolore n'apparaît qu'en grand (écran de connexion), jamais en petit.
- Typographie : Geist (400, 500, 600 au plus) ; Geist Mono 12 à 13 px pour les étiquettes techniques, les identifiants, les en-têtes de
  tableau en capitales et les codes de motif. Titres en casse de phrase, interlettrage négatif.
- Formes : rayon 6 px pour les boutons et champs de l'application (jamais de pilule dans l'application), 8 à 12 px pour les cartes ;
  ombres empilées légères avec filet intérieur ; espacement sur une base de 4 px.
- Pas de logo ni de marque d'un tiers : seulement ce langage visuel.

## 5. Décisions

- Hébergement : Vercel Hobby (Simon, 2026-11-11), en connaissance de cause : les conditions de Vercel réservent Hobby à un usage
  personnel non commercial.
- Accès : Simon et l'équipe Brow.X, connexion Google limitée à une liste d'adresses (Simon, 2026-11-11).
- Plafond de départ : 10 envois automatiques par passage, réglable dans l'application (Simon, 2026-11-11).
- Ouvert : destinataires des alertes et du récapitulatif (cadrage, question 4) ; Simon seul pendant la construction.
- Ouvert : horaires configurables. Un cron fréquent les jours ouvrés lit les créneaux en base ; chaque exécution consomme des minutes
  GitHub Actions (`npm ci` compris), à vérifier sur le compte.
