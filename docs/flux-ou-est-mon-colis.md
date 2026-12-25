# Flux « Où est mon colis » · spécification

Décision de Simon (2026-10-24) : **automatisation de bout en bout, sans validation humaine** des actions courantes.
Les cas hors périmètre ne disparaissent pas : ils vont dans une file d'exceptions notifiée (voir §8), ce qui est
un humain *sur* la boucle, pas *dans* la boucle.

Statut : brouillon de cadrage, rien n'est validé. Les points marqués **[à vérifier]** reposent sur
un seul cas observé, sur une hypothèse ou sur la seule lecture de la documentation Futurlog.

## 1. Processus manuel actuel (observé sur le cas de référence)

1. Un e-mail arrive (formulaire de contact, n° de commande dans l'objet).
2. Shopify > Orders : ouvrir la commande, lire le fulfillment et « Colis Privé tracking : <n°> ».
3. Ouvrir la page de suivi Colis Privé. Cas bloquant : le bordereau existe mais le statut reste
   « en cours de préparation par l'expéditeur, il nous sera confié prochainement », sans mouvement.
   La même page indique que la réclamation côté transporteur est impossible tant que le colis n'a pas quitté
   l'agence : la réclamation passe donc par Futurlog.
4. Futurlog (centre d'aide, « Envoyer une demande ») : ouvrir un ticket.
   - Sujet : `<n° commande> - Où est le colis ?`
   - Description : `<n° commande> - Où est le colis ? FAIRE UNE RECLAMATION, merci.`
   - Champ « Numéro de commande » : le n° ; champ « N° de suivi » : le n° de suivi.
5. Répondre au client avec le modèle validé (`templates/client-reclamation-en-cours.fr.md`).
6. Quatre à cinq jours plus tard, Futurlog répond : il faut revérifier le suivi (livré ou perdu).

Variante décrite par Simon le 2026-10-29 (commande colisée, pas encore enlevée) : le client n'a pas reçu l'e-mail de suivi, car Shopify
ne passe la commande en « traitée » et n'envoie le n° de suivi qu'une fois le colis scanné par le transporteur (fin de journée, parfois
début de soirée). L'équipe cherche la commande dans MyFuturLog (Commandes > Visualiser > filtre n° de commande), constate l'état « Colisé »
et le bordereau, puis répond avec le modèle `client-colisee-en-attente.fr.md`. Mesure API du 2026-10-29 (lecture seule) : 54 commandes
« Préparée », colis « Colisé », n° de suivi présent dans 53, aucune `ShippingDate`, 53 `UNFULFILLED` dans Shopify ; 52 passées depuis moins
de 2 jours, 2 depuis 4 à 7 jours (colis immobiles, cas C).

### 1 bis. Règles confirmées par Simon pour la V1 (2026-11-29, deux vidéos de l'équipe)

- Cas général (ligne C) : commande traitée, bordereau créé, colis sans mouvement ou jamais parti ; la cliente demande où il est. Ticket Futurlog
  tout de suite (sujet « n° - Où est le colis ? », demande de réclamation, n° de commande et n° de suivi de Shopify) ; Futurlog saisit le transporteur
  et revient sous 4 à 5 jours (livré ou perdu). Conforme à `templates/futurlog-ticket-reclamation.md` et à la suite du §7.
- Variante (ligne A2) : la cliente n'a pas reçu l'e-mail de suivi ; normal tant que le transporteur n'a pas scanné le colis. Vérifier chez Futurlog
  l'état « colisé » et le bordereau, puis répondre par `client-colisee-en-attente.fr.md` ; aucun ticket.
- Écarts à trancher par Simon : seuil d'immobilité (« 7 jours » dans son message, « quelques jours » dans la vidéo, 2 jours ouvrés en route et
  1 jour ouvré colisé dans le code, validés par Brow.X le 2026-11-10) ; la vidéo ne dit pas ce qu'on répond à la cliente dans le cas général
  (le service envoie `client-reclamation-en-cours.fr.md`). Rien n'est changé dans le code tant que ce n'est pas tranché.
- Preuve du jour : `core/route.test.ts`, `core/futurlog-constat.test.ts`, `jobs/parcours/futurlog.test.ts`, `jobs/parcours/socle.test.ts`, 608 sur 608.

## 2. Déclencheur

- Cible : soumission du formulaire avec catégorie « Livraison / suivi de colis » (voir `formulaire-contact.md`).
- Repli : tout e-mail entrant de la boîte SAV, classé par le LLM comme demande de suivi
  (le client écrit sans passer par la bonne catégorie, ou écrit en réponse).
- Extraction du n° de commande : champ structuré si disponible, sinon objet, sinon corps du message.
- Exclus avant tout traitement : réponses automatiques, rebonds (bounces), `no-reply`, e-mails de notre propre domaine
  (prévention des boucles d'envoi).

## 3. Pipeline

```
e-mail → extraction (LLM) → identité → lecture Shopify + Futurlog → décision (règles, code)
       → exécution automatique (ticket Futurlog, réponse client) → journal → relance planifiée
                                         └── cas hors périmètre ou doute → file d'exceptions
```

| Étape | Qui | Détail |
| --- | --- | --- |
| Classification et extraction | LLM | intention (suivi / autre), n° de commande, ton (colère, menace, litige). Sortie JSON validée par schéma, avec score de confiance. |
| Identité | Code | voir §5 |
| Commande | Code, API Shopify | statut, date de fulfillment, transporteur, n° de suivi, code postal de livraison (pour le contrôle) |
| Expédition et suivi | Code, API Futurlog | `GET /v2/Order/GetShipments/{merchantCode}/{dateFromUtc}` : `State`, `Parcels` (`CarrierCode`, `TrackingNumber`, `TrackingUrl`, `ShippingDate`, `State`). La doc ne décrit pas d'événements transporteur détaillés : si `State` ne distingue pas « colis jamais scanné », lire la page publique via `TrackingUrl` (à tester sur #15356). L'interrogation se fait par date de modification : filtrer sur `OrderNumber`. Conçu multi-transporteurs. |
| Suivi transporteur | Code, Shopify et page Colis Privé | `SUIVI-COLIS-1202` (décisions 27, 42 et 46 du 2026-12-02) : fait « suivi transporteur » (source, étape en liste fermée, date du dernier événement, date de livraison si livré) lu dans les événements d'expédition Shopify (UPS) ou sur la page publique du lien Colis Privé, seulement si l'état compte (suivi, point relais, non-réception, réclamation ouverte), au plus 15 pages par passage ; panne ou page sans ligne : un compteur, jamais un échec. Le routeur s'en sert, en ombre seule, quand l'état Futurlog n'est pas relu (`etat_non_relu`) ou que l'état 90 ne sert pas T150 (`suivi_90_ambigu`) : T11 en route, T12 au relais, T150 avec la date de livraison passée (`{livre_le}`, jamais `estimatedDeliveryAt`), l'équipe pour une tentative échouée (`suivi_tentative_echouee`) ou un état lu contraire à Futurlog (`suivi_transporteur_contredit`). Rejeu : aucun événement postérieur au message rejoué. Aucun lecteur pour les autres transporteurs. |
| Décision | Code | table §4 |
| Exécution | Code | ticket Futurlog par API, réponse client par Gmail, dans le fil, à partir de modèles fixes |
| Journal | Code | entrées, règle appliquée, actions, identifiants (n° de ticket, id de message) |

Le LLM ne reçoit aucun outil d'écriture. Il produit des données ; le code exécute une liste fermée d'actions avec des paramètres validés.

## 4. Table de décision (déterministe)

Paramètres : `STALE_AFTER_BUSINESS_DAYS` = 2 pour un colis en route (validé par Brow.X, 2026-11-10) et 1 jour ouvré pour un colis colisé
non enlevé (validé, même date), jours ouvrés français (jours fériés inclus), mesurés depuis la date de fulfillment ou du dernier
événement transporteur. Les congés, ponts et jours fériés de Brow.X ne suspendent pas les envois au client (Brow.X, 2026-11-10,
§4 bis) ; tous les délais de suivi restent comptés en jours ouvrés, sauf la fenêtre d'âge de la ligne A (créée il y a 15 jours calendaires au plus, fenêtre R6 de `routage.md`, à recaler avec M1).

| Cas | Condition | Action automatique |
| --- | --- | --- |
| A. Pas encore colisée | Futurlog : commande « Reçue informatiquement » ou « En préparation », ou « Préparée » (30) sans aucun colis ; Shopify non traitée ; créée il y a 15 jours au plus ; intention suivi ou « où est ma commande » ; identité par n° et code postal, raison sociale ou e-mail identique (T10 divulgue le n°) | modèle T10 `client-commande-en-preparation.fr.md`, reçu de Brow.X le 2026-11-10, **branché le 2026-11-15 en ombre et en brouillon** (arbitrage de Simon, à confirmer par Brow.X : `routage.md` §3.1, §5.1, §10 questions 37 et 41) ; `{prenom}` avec le repli « Bonjour, » comme A2, `{numero_commande}` au format des autres modèles. Le texte ne promet aucune date. Un colis colisé (35, lu 30) garde A2. Au-delà de 15 jours, exception |
| **A2. Colisée, en attente d'enlèvement** | le client demande si sa commande est partie ; Futurlog : commande « Préparée », colis « Colisé » avec n° de suivi, sans `ShippingDate` ; Shopify non traitée (`UNFULFILLED`) ; colisée depuis au plus 1 jour ouvré | modèle `client-colisee-en-attente.fr.md` (T1, « sera récupérée par votre transporteur aujourd'hui ») ; aucun ticket. Enlèvement après 16 h (Simon, 2026-10-29) : le passage de 11 h précède l'enlèvement, celui de 19 h 30 (Brow.X, 2026-11-30, remplace celui de 16 h) le suit : T1 n'est jamais envoyé après 16 h 30, et un T1 qui devrait attendre le passage de 19 h 30 sort en exception pour l'équipe. T1 n'est jamais envoyé un jour non ouvré de Futurlog : aucun enlèvement ce jour-là, « aujourd'hui » serait faux (§4 bis). Au-delà de 1 jour ouvré sans enlèvement (seuil validé par Brow.X, 2026-11-10) : cas C |
| B. En transit normal | dernier événement récent, statut en mouvement : état 40 avec `ShippingDate` de moins de 2 jours ouvrés, ou état 55 ou 60 (50 lu 55) dont le dernier changement d'état, daté par nos passages, a moins de 2 jours ouvrés ; tous les colis dans ce groupe ; identité comme A | état Futurlog 40, 55 ou 60 : modèle T11 `client-colis-en-acheminement.fr.md` ; état 70 « Disponible au point de retrait » : modèle T12 `client-colis-point-relais.fr.md` (la mention « point relais » de la cliente ne bloque pas cette seule route ; une cliente qui dit ne pas pouvoir retirer le colis, code absent, colis introuvable ou refusé, déplacement déjà fait, reste en exception `retrait_en_difficulte`, 2026-11-16). Modèles reçus de Brow.X le 2026-11-10, **branchés le 2026-11-15 en ombre et en brouillon** (arbitrage de Simon, à confirmer par Brow.X). `{lien_suivi}` : `TrackingUrl` de Futurlog, seulement si son hôte est dans la liste fermée de 7 transporteurs, si elle contient le n° de suivi et si les colis ont un seul lien ; sinon exception `lien_suivi_absent` ou `lien_suivi_non_conforme`. Aucune date promise. Au-delà de 2 jours ouvrés, la ligne C ne change pas |
| **C. Colis immobile** | fulfilled + aucun mouvement depuis > N jours ouvrés (ex. « préparation par l'expéditeur » seulement) | ticket Futurlog (API) + modèle client « réclamation en cours » + relance planifiée |
| D. Indiqué livré, non reçu | statut livré mais le client déclare ne pas avoir reçu | flux `flux-livre-non-recu.md` (procédure de Brow.X du 2026-10-20) |
| E. Anomalie transporteur | adresse, point relais, retour expéditeur, incident | ticket Futurlog avec le contexte + accusé de réception au client |
| F. Ticket déjà ouvert | un cas existe pour cette commande | aucun nouveau ticket ; réponse au ticket existant si le délai est dépassé |
| G. Identité non confirmée | voir §5 | réponse demandant la confirmation, sans aucune donnée de commande |
| H. Commande introuvable | aucun résultat Shopify | réponse demandant le n° de commande |
| X. Hors périmètre ou doute | confiance faible, statut inconnu, ton menaçant (litige, avocat, contestation de paiement), pièce jointe inattendue | aucune réponse sur le fond ; file d'exceptions + notification |

Un cas qui ne correspond clairement à aucune ligne passe en X : le système ne devine jamais.

Modèles T10 à T12 (Brow.X, 2026-11-10) : textes recopiés au caractère près, émojis compris (`templates/`), avec `{prenom}`,
`{numero_commande}` et, pour T11 et T12, `{lien_suivi}`. Ils divulguent le n° de commande : la garde d'identité du §5 s'applique avant tout
envoi (la corroboration seule ne suffit pas : aucune variante sans n°). `{lien_suivi}` : source arrêtée le 2026-11-15 (`Parcels[].TrackingUrl`, liste fermée de 7 hôtes, n° de suivi contenu, un seul lien ;
`routage.md` §5.1). Le format de `{numero_commande}` reste la question 14 du §10 de `routage.md`. Aucun envoi réel tant que le lien n'est pas relu à l'exécution. T13 (commande trop avancée), la facture (T14) et la
question produit (T15) relèvent de `capacites-sav.md` §2.

**Lien de suivi pour T1 et T2 (Brow.X, réunion du 2026-11-30 : « se servir du lien tracking pour répondre avec précision quand le lien est généré ; état colisé = il y a forcément un lien »)** : les réponses `client-colisee-en-attente.fr.md` (T1) et `client-reclamation-en-cours.fr.md` (T2) ajoutent le paragraphe « Vous pouvez suivre son évolution ici : {lien_suivi}. » (phrase de T11, aucune date promise) quand le lien de Futurlog est conforme (même validateur, `core/route/lien-suivi.ts`). Sans lien conforme (absent, hôte hors liste, n° de suivi absent du lien, lecture du suivi en échec), le message part comme avant, sans la phrase : jamais de lien vide, jamais de message bloqué pour cette raison (contrairement à T11 et T12, où le lien est obligatoire). Le lien est relu dans Futurlog à l'envoi (`jobs/actions.ts`) ; le brouillon le prend dans la commande lue au passage. Le paragraphe est décrit dans le fichier du modèle (ligne « Avec un lien de suivi conforme… »), lue par le rendu (`core/modeles.ts`). La lecture des pages de statut des transporteurs reste un lot séparé.

### 4 bis. Fermetures et jours non ouvrés (Brow.X, 2026-11-10)

Brow.X accepte les envois pendant ses congés, les jours fériés et les ponts. La fermeture déclarée par Brow.X et les jours fériés ne
bloquent donc plus les envois au client. Restent : T1 interdit un jour non ouvré de Futurlog (aucun enlèvement) ; tous les délais comptés
en jours ouvrés. Le week-end n'a pas été demandé : inchangé, question ouverte.

## 5. Identité

Brow.X vend à des professionnels : l'expéditeur du message peut différer de l'e-mail de commande.
Le message est rattaché à la commande si l'une de ces conditions est vraie :
1. l'adresse expéditrice correspond à l'e-mail de la commande ; ou
2. n° de commande + code postal de livraison (ou raison sociale) fournis dans le message correspondent.

Sinon : cas G. Aucune information de commande n'est divulguée avant confirmation.

**Shopify n'est pas nécessaire pour démarrer.** L'identité ne bloque que lorsqu'une donnée de commande est divulguée (cas A, B, D, E). Le modèle du cas C
ne divulgue rien. `GetShipments` fournit déjà n° de commande, état, transporteur, n° de suivi, URL de suivi et date d'expédition. Le premier périmètre
autonome (cas C, G, H) peut donc reposer sur Futurlog et Gmail. Shopify (e-mail de commande, code postal, remboursements ou annulations, lignes de commande
pour les flux suivants) s'ajoute quand un de ces besoins se confirme ; à vérifier d'abord ce que `GetShipments` renvoie réellement pour #15356.

## 6. Ticket Futurlog par API

Source : documentation technique Futurlog (`futurlog.com/en/documentation-api-technique`), lue le 2026-10-24
**[à confirmer par un appel réel]**. Base : `https://jws.futurlog.com`.

- Authentification, mode 2 recommandé : `/v2/{Application}/{Action}/{MerchantCode}/…` avec les en-têtes
  `X-FuturLog-Login` et `X-FuturLog-Key`. Éviter le mode 1 (login et clé dans l'URL, donc dans les journaux).
- Les réponses sont toujours en HTTP 200 : le succès se déduit de l'absence de l'objet `Error` (`Message`, `Code`, `Data`).
  Conserver `LogId` pour tout échange avec le support Futurlog.
- **Création** : `POST /v2/Support/CreateSupportRequest/{merchantCode}`, corps `SupportTicket` :
  `Subject` (≤ 200 car.), `Message` (≤ 10 000 car.), `Attachments` (≤ 10 fichiers de 10 Mo, 50 Mo en tout ; png, jpg, pdf, csv, txt : relu le 2026-12-25), `LinkedEntities`
  (`Reference`, `Type` = `order` …). Retourne le n° du ticket : à stocker.
- **Relance** : `POST /v2/Support/ReplySupportRequest/{merchantCode}` (`TicketId`, `Message`, `Attachments` aux mêmes bornes). Une réponse rouvre un ticket résolu ;
  un ticket clos est refusé.
- **Pas de lecture de ticket** dans la doc, **pas de webhook** : tout est en interrogation (pull ; lecture par le portail : §6 bis). Conséquences :
  l'état « ticket déjà ouvert » vient uniquement de notre base (source de vérité, à sauvegarder) ;
  les réponses de Futurlog sont lues dans Gmail si elles arrivent par e-mail **[à vérifier : où arrivent-elles ?]**.
- **Droits** : l'utilisateur authentifié doit avoir accès au support dans MyFuturLog ; un compte d'intégration technique
  n'y a généralement pas accès **[à vérifier avec la clé fournie]**.
- Correspondance avec le formulaire web : le sujet et la description suivent `templates/futurlog-ticket-reclamation.md` ;
  « Numéro de commande » et « N° de suivi » sont repris dans `Message`, et la commande est liée par `LinkedEntities`.
  Vérifier que `OrderNumber` Futurlog = n° Shopify avec ou sans `#`.
- **Test** : un appel de création crée un vrai ticket chez Futurlog. Pendant la construction, un seul ticket de test clairement
  libellé, avec l'accord de Simon, ou un environnement de test demandé à Futurlog. Les lectures (`GetShipments`) ne demandent rien.

### 6 bis. Lecture des tickets par le portail MyFuturLog (2026-11-22)

- **Aucune lecture dans l'API officielle** : huit chemins candidats, en v1 et en v2, répondent 404 (vérifié le 2026-11-22). L'API crée et relance,
  elle ne lit pas.
- **Lecture par l'interface du portail, non documentée** : relevée le 2026-11-22 dans une session connectée (formes seulement, aucune valeur).
  Trois chemins : `POST /api/User/LogIn` (connexion, cookie de session), `POST /api/SupportRequest/GetAllSupportRequests` (liste paginée, 10 par
  page), `GET /api/SupportRequest/GetById?supportRequestId=<n°>` (détail), avec les en-têtes `MerchantId` et `IsTest: false`. Lecture seule : aucune
  réponse, aucun ticket créé par ce chemin (`connectors/futurlog-portail.ts`).
- **Corps de la connexion** : `{ Email, Password, Remember: false }` (`corpsConnexion`), lu le 2026-11-23 dans le code public du portail après un premier essai réel refusé avec `{ Login, Password }`.
  L'ordre par défaut de la liste et le format exact des dates (`CreatedAt` sans fuseau lu en UTC) sont aussi des hypothèses ouvertes.
- **Ce qui est gardé** (migration 0061, `tickets_portail`) : n° du ticket, statut normalisé, commande liée si elle est unique, dates, nombre de
  messages, date et auteur (Futurlog ou nous) du dernier message public, empreinte de ce message. Jamais l'objet, la description, le corps d'un
  message ni l'objet `User` (seuls trois booléens sont lus : auteur Futurlog si `IsLogisticProvider`, `IsExtendedOperationsUser` ou `IsSuperAdmin` vaut
  true ; mesure du 2026-11-23 sur 2 353 messages : `IsLogisticProvider` est faux pour tous, `IsAdmin` vrai des deux côtés ; migration 0066 : détails relus).
- **Pagination** : `TotalRequests` est faux (49 annoncés pour au moins 500 tickets rendus, 2026-11-23) ; la liste s'arrête sur une page courte ou vide, ou
  à 60 pages (compte `portail_futurlog_pages_restantes_inconnues`), jamais sur le total ; 30 détails au plus par passage, le reste aux passages suivants.
- **Effet** : la fiche du dossier montre la ligne « Ticket Futurlog n° X » (Détails techniques) ; une dernière réponse de Futurlog postérieure au
  ticket vaut « Futurlog a répondu » pour la réclamation (`store/db.ts`, `mailDepuis`), comme un e-mail de Futurlog. Le relevé ne décide rien et
  n'envoie rien.
- **Garde-fous** : actif par défaut depuis le 2026-11-23 (décision de Simon ; `portail_futurlog_actif`, administration : seul « non » coupe, une
  valeur illisible coupe aussi) ; sans `FUTURLOG_PORTAIL_LOGIN` ou sans `FUTURLOG_PORTAIL_MOT_DE_PASSE`, aucun appel, aucune alerte, un compte
  `portail_sans_identifiants` ; `FUTURLOG_PORTAIL_MARCHAND_ID` facultatif : absent, le marchand est découvert après la connexion par
  `GET /api/Merchant/GetAll?isTest=false` (forme supposée `{ Data: [{ Id, Code }], Error }`, non relevée) : celui dont `Code` égale
  `FUTURLOG_MERCHANT_CODE`, sinon l'unique marchand, sinon `marchand_introuvable` (compté, alerté, passage jamais en échec) ; une connexion par passage, au plus 20 pages et 30 détails (seuls
  les tickets dont la date de mise à jour a changé sont relus) ; une panne ne fait jamais échouer le passage (compte et alerte interne, une par
  code et par jour, `jobs/portail-futurlog.ts`). Variables `FUTURLOG_PORTAIL_*` dans `.env.example`.

Dédoublonnage : un seul ticket par (n° de commande, motif), clé unique dans la base locale, vérifiée avant l'appel. Le motif distingue ce
ticket d'une réclamation « erreur de préparation » sur la même commande (`flux-erreur-produit.md`).

## 7. Suivi après la réclamation et clôture

**Décision de Brow.X du 2026-11-30 (remplace H10 c)** : « Il suit la procédure et renvoie des tickets à Futurlog : relance tous les 4 jours, autant de fois que nécessaire. » Sans réponse de Futurlog, le service relance le ticket F1 par le modèle F8
(`templates/futurlog-ticket-reclamation-relance.md`) tous les 4 jours calendaires (réglable), au plus 10 fois depuis la dernière réponse, puis la réclamation revient
à l'équipe ; jamais le samedi, ni sur un fil repris, ni quand la réponse de Futurlog n'a pas pu être lue ; en ombre, simulée (`docs/decisions-delegation.md`). Entre deux relances, le service suit :
la demande reste « En attente de Futurlog » (Journal du jour, rapport quotidien, avec son ancienneté) et n'est jamais close par l'inactivité tant
qu'une réclamation est ouverte (G13 : notée dans la conversation, ou ticket `cree` (ou d'issue inconnue, `prevu` ou `ambigu`, qu'aucun geste ne lève aujourd'hui) dont le dernier mail Futurlog de SON numéro n'est pas un « resolue » reçu après lui ;
`ATTENTE-FUTURLOG-TICKET-CLOTURE`, décidée le 2026-11-19). La page de la demande dit « relancée N fois, dernière relance le …, prochaine le … ».
Signaux : réponse de Futurlog lue dans Gmail (ou, à défaut, uniquement l'état du suivi) et nouvelle lecture de `GetShipments`. Le tableau ci-dessous
est la cible d'origine ; sa ligne « relancer Futurlog » est remplacée par la relance tous les 4 jours (2026-11-30).

| Résultat | Action automatique |
| --- | --- |
| Livré | e-mail client avec la date de livraison ; demande de confirmation de réception |
| En transit | e-mail de statut factuel ; nouvelle relance planifiée |
| Pas de mouvement ni de réponse | relance F8 tous les 4 jours sans réponse (2026-11-30), puis l'équipe après le plafond ; humain (une perte n'existe que confirmée officiellement par Futurlog) |
| Perdu | Futurlog confirme officiellement la perte : cas humain (file d'exceptions), aucun modèle fourni ; voir la politique ci-dessous |

**Politique « perdu » (Brow.X, 2026-11-10)** : quand Futurlog confirme officiellement la perte, l'équipe contacte la cliente et lui propose
deux options, la réexpédition de sa commande ou le remboursement intégral ; la décision dépend uniquement de son choix. Aucun modèle
n'est fourni : cas humain. **Le service ne rembourse jamais** et aucun remboursement automatique ne passe par Shopify : toute demande
de remboursement va à l'équipe, pour validation et traitement manuels. Réexpédition : commande créée par l'équipe dans Shopify. Reste à
écrire avec Brow.X : conditions, montant maximal, une fois par client, et ce qui est « confirmé officiellement » en données lisibles
(l'API ne lit pas les tickets).

## 8. Autonomie : garde-fous sans validation

Sans humain qui relit chaque action, la sûreté vient du système :

- **Liste fermée d'actions** exécutées par le code : créer un ticket, répondre à un ticket, envoyer l'un des modèles. Rien d'autre.
- **Aucun texte généré** (décision de Simon, 2026-11-06) : chaque message envoyé est un modèle écrit par Brow.X, choisi par le système,
  avec des variables validées. Le LLM classe et extrait, il ne rédige jamais. Un cas sans modèle (E, G, H tant que leurs modèles
  ne sont pas écrits avec Brow.X ; A et B tant que T10 à T12 ne sont pas branchés) part en exceptions. C'est aussi ce qui garde chaque échange humain : les mots sont ceux de l'équipe.
  Contrôle automatique avant envoi : variables autorisées, aucune date inventée, aucune donnée de commande dans G.
- **Confiance** : sous le seuil (à fixer par évaluation), le cas passe en X.
- **Limites de débit** : plafond d'envois par heure et par jour ; dépassement = pause automatique et notification.
- **Interrupteur d'arrêt** (kill switch) unique, testé ; pause automatique si le taux d'erreurs ou de cas X dépasse un seuil.
- **Idempotence** : un fil Gmail = un cas ; retraiter un message ne crée ni second ticket ni second envoi.
- **Boucles** : jamais de réponse à une réponse automatique, à un rebond ou à notre propre adresse.
- **Journal complet** et **récapitulatif quotidien** envoyé à Brow.X (cas traités, tickets ouverts, exceptions).
- **File d'exceptions** : les cas X arrivent dans une étiquette Gmail dédiée avec notification. C'est le seul point de contact humain ;
  il est inévitable (litiges, menaces, situations inédites) et ne valide aucune action courante.
- Contenu du client traité comme donnée : jamais exécuté comme instruction.

## 9. Mise en service (preuve avant autonomie)

L'autonomie se gagne par une mesure, pas par une relecture humaine de chaque action :

| Étape | Contenu | Écriture externe |
| --- | --- | --- |
| 0. Rejeu et ombre | rejeu sur des e-mails passés anonymisés, puis analyse en direct sans rien envoyer, comparée aux décisions humaines réelles | aucune |
| 1. Seuil de mise en service | critères chiffrés fixés avant (précision par cas, zéro erreur grave sur les cas A à H) | aucune |
| 2. Autonomie sur le cas C | tickets Futurlog et modèle « réclamation en cours », limites de débit basses au début | ticket, e-mail client |
| 3. Autres cas et relance | B, G, H, puis A, D, E ; relance unique de la cliente (H7), relance de Futurlog tous les 4 jours (2026-11-30) | idem |
| 4. Formulaire structuré | catégories, n° de commande validé, webhook | thème Shopify (après accord) |
| 5. Politique « perdu » | aucune action du service : cas humain (choix de la cliente, réexpédition créée par l'équipe, remboursement traité par l'équipe) | aucune |

Cette ligne concerne le service une fois construit. Pendant la construction, mes propres actions d'écriture réelles
(un ticket de test, un envoi de test) restent soumises à ton accord explicite, une par une.

## 10. Mesures

Précision de la classification et de la décision (contre l'action humaine), part des tickets de ce type,
temps de traitement avant/après, réclamations ouvertes puis résolues (livré/perdu), délai de réponse Futurlog,
taux de cas X, taux de relances client après réponse (signal de mauvaise réponse), coût IA par ticket.
Modèle et seuils à trancher par évaluation sur de vrais e-mails passés.

## 11. Cas de référence n° 1

`fixtures/001-colis-prive-sans-mouvement.md` (commande #15356, données personnelles retirées).
