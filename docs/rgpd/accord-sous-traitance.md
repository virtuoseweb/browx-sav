# Accord de sous-traitance de données personnelles (article 28 du RGPD)

**Projet à faire relire par un juriste avant signature.**

**Répartition des comptes au 2026-11-30 (précision de Simon).** Sont dans les comptes de Brow.X, gérés par l'Agence : la console Anthropic (clé comprise), l'application interne Google, la Search Console et l'application interne Shopify ; Anthropic est donc un sous-traitant direct de Brow.X. Neon, Vercel et GitHub (compte `virtuoseweb`) sont à ce jour sur les comptes de l'Agence, donc ses sous-traitants ultérieurs ; transfert sur des comptes de Brow.X ou refacturation : non décidé. La version à envoyer, à jour sur ce point, est `docs/rgpd/accord-sous-traitance-client.md` ; les lignes ci-dessous qui disent autre chose sont antérieures.

Version : projet du 2026-11-06, mis à jour le 2026-11-10 pour les pièces jointes et la pièce d'identité (Brow.X, 2026-11-10, point 4). **L'accord reste à valider par Brow.X**, y compris ces passages. Mis à jour le 2026-11-15 pour la lecture des pièces par un modèle d'IA, la pièce d'identité comprise (consigne de Brow.X, transmise par Simon le 2026-11-15) : la consigne écrite de Brow.X est à archiver avec l'accord. Mis à jour le 2027-01-02 pour la lecture de toutes les photos et de tous les PDF reçus, demandés ou non (accord de Brow.X, déclaré reçu par Simon le 2027-01-02, pièce hors dépôt, à archiver avec l'accord). Les champs entre crochets sont à compléter. Les mentions « à valider » sont des propositions qui ne reprennent aucune règle déjà écrite dans les spécifications.
Sources des faits techniques et contractuels sur les sous-traitants ultérieurs : `docs/rgpd/sources.md` (lues le 2026-11-06).

## Parties

**Le responsable de traitement** : Brow.X Professionnel, société à responsabilité limitée au capital de 500 euros, immatriculée au RCS de Montpellier sous le numéro SIREN 988 826 954 [à confirmer par Brow.X : le numéro de TVA affiché sur son site, FR 21931232110, porte un autre SIREN], dont le siège est situé 104 rue Le Tintoret, 34000 Montpellier, représentée par [nom, fonction du signataire]. Ci-après « Brow.X ». Source : mentions légales du site de Brow.X, relevées le 2026-11-30.

**Le sous-traitant** : Simon Beros, entrepreneur individuel exerçant sous le nom commercial Waimia, SIREN 890 426 307 (SIRET 890 426 307 00058), établi 221 avenue de la République, 33200 Bordeaux. Ci-après « l'Agence ». Source : mentions légales de waimia.com (extrait URSSAF du 2026-11-02).

Contact protection des données côté Brow.X : [nom ou fonction], info@browxprofessionnel.com [adresse des mentions légales, à confirmer]. Contact côté Agence : Simon Beros, bonjour@waimia.com. Délégué à la protection des données : [oui, coordonnées / non désigné].

## Article 1. Objet

Le présent accord encadre le traitement de données à caractère personnel que l'Agence réalise pour le compte de Brow.X afin de construire et d'exploiter un service automatisé de service après-vente (« le Service »), conformément à [contrat ou devis de référence, date]. Il complète ce contrat. En cas de contradiction sur la protection des données, le présent accord prévaut.

Le Service lit les demandes reçues dans la boîte SAV de Brow.X, les classe, vérifie la commande dans Shopify et l'état du colis chez Futurlog, puis applique une liste fermée d'actions : réponse au client à partir d'un modèle, ouverture ou relance d'un ticket Futurlog, mise en file d'exceptions pour un humain (`docs/flux-ou-est-mon-colis.md` §8, `docs/capacites-sav.md`).

## Article 2. Durée

L'accord prend effet à la signature et dure autant que le contrat de référence. Il s'applique aussi à toute donnée que l'Agence détient encore après la fin du contrat, jusqu'à sa restitution et sa suppression (article 11).

**Effet depuis la première lecture réelle.** L'accord s'applique à tous les traitements de données personnelles que l'Agence a réalisés pour le compte de Brow.X depuis le **2026-10-28**, date de la première sonde en lecture seule sur des données réelles : ceux décrits à l'article 3, rubrique « Pendant la construction ». Les parties confirment que ces traitements ont eu lieu sur instruction de Brow.X et dans les limites du présent accord. [À faire relire par un juriste : portée d'un effet antérieur à la signature.]

## Article 3. Nature et finalité du traitement

- **Finalité** : traiter les demandes de service après-vente des clients de Brow.X (suivi de colis, rétractation avec retour, erreur de produit, livré non reçu) sans réponse inventée, et mesurer le service (volume, temps, cas résolus seuls, exceptions, coût).
- **Opérations** : réception et lecture de messages, classification et extraction par un modèle d'IA, lecture par ce modèle des pièces que le flux demande (consigne de Brow.X, transmise par Simon le 2026-11-15) et, depuis le 2026-11-16, des pièces non demandées, décrites seulement (décisions G4 et G6 de Simon) ; depuis le 2027-01-02, de toutes les photos et de tous les PDF reçus dans une demande (accord de Brow.X, déclaré reçu par Simon le 2027-01-02, pièce hors dépôt), lecture de commandes et d'expéditions, décision par règles en code, envoi de réponses, création de tickets, journalisation, relances, récapitulatif quotidien à Brow.X.
- **Pendant la construction** (depuis le 2026-10-28) :
  - sondes en lecture seule sur les systèmes de Brow.X, avec des accès délégués : boîte SAV (agrégats, puis lecture de messages), commandes et transactions Shopify, expéditions et retours Futurlog ; un ticket de test a aussi été créé dans le support Futurlog [contenu à confirmer : aucune donnée de client attendue] ;
  - anonymisation locale des messages par des scripts de l'Agence, avant toute lecture en session d'assistance (article 7) ;
  - mesure de qualité « M1 » : classification, par l'API d'Anthropic, d'environ 600 fils d'e-mails de 90 jours **après** anonymisation locale. Cette mesure est **prévue** ; elle n'est pas réalisée à la date du projet [à confirmer avant signature] ;
  - ensuite, rejeu de messages passés, puis « mode ombre » (analyse sans aucun envoi), pour mesurer la qualité avant toute mise en service autonome.
- **Aucune finalité propre à l'Agence.** L'Agence n'utilise pas les données pour son compte, ne les croise pas avec celles d'autres clients et ne s'en sert pas pour entraîner un modèle. Seul un export dont les données personnelles ont été retirées peut nourrir l'étude de cas, avec l'accord écrit de Brow.X (`docs/etude-de-cas-et-certification.md`).

## Article 4. Catégories de personnes et de données

**Personnes concernées** : clients de Brow.X, pour l'essentiel des professionnels, y compris les entrepreneurs individuels et les interlocuteurs désignés par une société ; destinataires et utilisateurs du Service chez Brow.X (équipe SAV, destinataires du récapitulatif) ; le cas échéant, personnes citées dans un message.

| Catégorie de données | Exemples | Origine | Remarque |
| --- | --- | --- | --- |
| Identité et contact | nom, prénom, raison sociale, adresse e-mail, téléphone s'il figure dans le message | e-mail, Shopify | l'identité d'un expéditeur est contrôlée par code (e-mail de la commande, ou n° de commande et code postal) |
| Adresse | adresse et code postal de livraison | Shopify, Futurlog | le code postal sert de second facteur d'identité |
| Commande et livraison | n° de commande, lignes, transporteur, n° et état de suivi, dates | Shopify, Futurlog | |
| Contenu des échanges | texte du message, objet, fil, ton (colère, menace, litige) | Gmail | donnée non fiable : jamais exécutée comme instruction |
| Dossiers de réclamation | n° de ticket, motif, décisions, dates, issue | base du Service | références seulement (voir ci-dessous) |
| Pièces jointes | photos de produit, attestations signées | client, par e-mail | archivées dans Gmail ; dans le Service **en mémoire seulement**, lues par le modèle d'IA quand le flux les demande puis jointes au ticket (voir ci-dessous ; consigne de Brow.X, transmise par Simon le 2026-11-15 ; jusqu'au 2026-11-15 : sans être ouvertes pour le flux 4) |
| Pièce d'identité (exception) | copie de pièce d'identité, demandée seulement en cas de colis perdu ou de contestation de livraison | client, dans le fil, sur demande de Brow.X | comme les autres pièces : **en mémoire seulement**, lue par le modèle d'IA quand elle est demandée puis jointe au ticket (voir ci-dessous ; consigne de Brow.X, transmise par Simon le 2026-11-15 ; jusqu'au 2026-11-15 : sans être ouverte) |
| Données techniques | identifiants de message, journal des actions, `LogId` Futurlog | Service | |

Données sensibles (article 9) : le Service n'en cherche aucune. Si un message en contient (par exemple de santé), il est traité comme hors périmètre et dirigé vers la file d'exceptions [à valider : politique de purge de tels messages].

**Photos et attestations.** Elles restent dans la boîte Gmail de Brow.X, qui fait office d'archive. Le Service peut les joindre au ticket Futurlog qu'il crée (`CreateSupportRequest`, paramètre `Attachments`), parfois regroupées en un seul PDF (`docs/flux-livre-non-recu.md` §3 et §7, `docs/flux-erreur-produit.md` §3 et §5). Pour les pièces du flux 4 (livré non reçu), Brow.X avait accepté le 2026-11-10 (point 4) que le Service ne les ouvre pas et que personne ne les lise ; **depuis le 2026-11-15 (consigne de Brow.X, transmise par Simon le 2026-11-15)**, le modèle d'IA peut lire les pièces que le flux demande pour vérifier qu'elles sont présentes et conformes à la demande, puis elles sont jointes au ticket comme preuve. L'équipe peut les voir dans l'application (aperçu des pièces jointes en cours de construction). Une pièce que le flux n'a pas demandée est lue aussi (paragraphe « Avis sur chaque pièce » ci-dessous). Au flux 3, le Service les joint après validation humaine du dossier (étape 3 bis, `docs/flux-erreur-produit.md`). Pendant la création du ticket, elles passent **en mémoire de la machine d'exécution** (annexe 1.2). Elles sont transmises au modèle d'IA en mémoire seulement ; elles ne sont jamais enregistrées dans la base du Service, dans les journaux, dans le dépôt de code ni dans les jeux de test. Le contenu d'une pièce est une donnée non fiable (injection possible) : la sortie du modèle est bornée par un schéma et il n'a aucun outil d'écriture. Le coût de chaque appel est tracé dans la table `appels_ia`. La lecture par le modèle est un interrupteur dans Réglages, ouvert par défaut, que l'équipe peut couper. La base ne garde que des références (identifiant de message, n° de ticket). Si Futurlog répond que les documents sont incomplets, une personne de Brow.X intervient : l'API ne lit pas les tickets, et toute réponse de Futurlog est lue par un humain. Le format d'envoi des pièces n'est pas testé : un ticket de test reste à autoriser par Simon (action par action).

**Avis sur chaque pièce (depuis le 2027-01-02, accord de Brow.X, déclaré reçu par Simon le 2027-01-02, pièce hors dépôt).** Après chaque passage, le modèle d'IA lit chaque photo ou PDF lisible d'une demande des 30 derniers jours qui n'a pas encore d'avis, demandé ou non, 25 au plus par passage, avec une consigne neutre (aucun nom ni numéro attendu). Une pièce d'identité envoyée sans demande est donc lue aussi. La base garde pour l'équipe des codes fermés seulement (type de pièce, défaut visible, étiquette lisible, attestation remplie, signée, datée, n° et nom concordants, présence d'une pièce d'identité) ou la raison de la non-lecture, rattachés à l'identifiant du message, pendant 30 jours : jamais le contenu, le nom du fichier, un nom ni un numéro. Cet avis ne décide rien. Couper « Lecture des pièces » dans Réglages l'arrête.

**Pièce d'identité (exception).** [Règle du point 4 de Brow.X (2026-11-10), qui remplace la proposition A de `docs/propositions-brow-x.md` ; **l'accord reste à valider par Brow.X**.]
- Elle n'est demandée que dans deux cas : colis perdu ou contestation de livraison (Brow.X, 2026-11-10, point 4). Pour une contestation de livraison, elle est demandée dans l'e-mail B du flux 4 (`templates/client-livre-non-recu-verifications.fr.md`), modèle de Brow.X envoyé par le Service, « uniquement si elle est requise pour l'enquête ». Pour un colis perdu : [canal de la demande, à confirmer].
- Le Service ne la conserve pas. Depuis le 2026-11-15 (consigne de Brow.X, transmise par Simon le 2026-11-15, la pièce d'identité comprise), le modèle d'IA peut la lire, en mémoire seulement, quand elle est demandée, pour vérifier qu'elle est présente et conforme à la demande ; une pièce d'identité envoyée sans demande peut être lue depuis le 2026-11-16 (G4, G6), avec une consigne neutre et sans prénom attendu, quand le texte mène à une réponse type : elle renvoie alors toujours la demande à l'équipe ; depuis le 2027-01-02, elle est lue dans tous les cas pour l'avis montré à l'équipe (paragraphe ci-dessus). Jusqu'au 2026-11-15, le Service ne la lisait pas, ne l'ouvrait pas et ne la transmettait pas au modèle d'IA. Pour une contestation de livraison, il peut la joindre au ticket Futurlog à sa création (`CreateSupportRequest`, `Attachments`), **en mémoire seulement** pendant cette création, comme les autres pièces du flux 4 ; colis perdu : [à confirmer]. Jusqu'au 2026-11-15, personne ne la lisait, pas même l'IA ; l'équipe peut désormais la voir dans l'application (aperçu des pièces jointes en cours de construction). Si Futurlog répond que les documents sont incomplets : intervention humaine.
- `ReplySupportRequest` n'accepte aucune pièce jointe. Une pièce reçue après la création du ticket ne peut donc pas être jointe par le Service : cas humain, canal de versement [MyFuturLog ou réponse à l'e-mail de Futurlog, à confirmer].
- Une fois la pièce transmise et le dossier clos, la personne de Brow.X qui suit le dossier la supprime de Gmail, **corbeille comprise**, puis note « pièce reçue le …, transmise le … ». C'est une exception à la règle « Gmail reste l'archive » ci-dessus. Cette règle est inchangée par la consigne de Brow.X du 2026-11-15 ; mais la copie lue par le modèle d'IA reste chez Anthropic jusqu'à 30 jours, 2 ans si le contenu est signalé (ligne « Contenu côté Anthropic » ci-dessous et annexe 1.1) : la suppression de Gmail ne l'efface pas. La même règle vaut si un client l'envoie sans qu'on la lui ait demandée [repérage d'une pièce non demandée : non résolu].

**Décision automatisée.** Aucune décision produisant un effet juridique ou significatif n'est prise sans intervention humaine : le Service ne refuse jamais une demande seul, ne juge pas seul une photo ou une pièce (la lecture par le modèle d'IA alimente la fiche, l'humain valide), et envoie à un humain tout cas ambigu, conflictuel ou hors liste (`docs/flux-livre-non-recu.md` §3, `docs/flux-erreur-produit.md` §3 bis). [Un juriste confirmera que l'article 22 n'est pas applicable.]

## Article 5. Obligations de Brow.X

Brow.X, en tant que responsable de traitement : (a) a une base légale pour les traitements confiés [à préciser : exécution du contrat de vente et intérêt légitime à répondre aux demandes] ; (b) informe les personnes concernées, notamment du recours à un prestataire et à un modèle d'IA pour le traitement des demandes [mention à ajouter à la politique de confidentialité et au formulaire de contact ; elle couvre la lecture par ce modèle des pièces que le flux demande, consigne de Brow.X, transmise par Simon le 2026-11-15, et, depuis le 2027-01-02, de toutes les photos et de tous les PDF reçus] ; (c) documente ses instructions par écrit ; (d) accorde et peut révoquer à tout moment les accès délégués (Shopify, Futurlog, Gmail) ; (e) reste responsable du choix de ses prestataires propres (Google Workspace, Shopify, Futurlog).

## Article 6. Obligations de l'Agence

### 6.1 Instructions documentées

L'Agence traite les données uniquement sur instruction documentée de Brow.X, y compris pour les transferts hors Union européenne, **sauf si le droit de l'Union ou d'un État membre auquel elle est soumise l'y oblige** ; dans ce cas, elle informe Brow.X de cette obligation juridique avant le traitement, sauf si ce droit interdit cette information pour un motif important d'intérêt public. Sont des instructions : le présent accord, ses annexes, la **version figée des spécifications du Service remise à Brow.X et validée par lui (annexe 2)** et toute demande écrite ultérieure de Brow.X. L'Agence ne modifie pas seule ces spécifications : toute modification qui change les données traitées, les opérations, les destinataires ou les sous-traitants ultérieurs requiert l'accord écrit de Brow.X et donne lieu à une nouvelle version de l'annexe 2. Brow.X autorise les transferts décrits à l'annexe 1. L'Agence informe immédiatement Brow.X si elle estime qu'une instruction viole le RGPD ou une autre règle de protection des données.

### 6.2 Confidentialité

L'Agence veille à ce que les personnes autorisées à traiter les données s'engagent à la confidentialité ou y soient tenues par une obligation légale. L'accès est limité à [nombre ou liste de rôles] personnes, selon le besoin d'en connaître.

### 6.3 Sécurité (article 32)

L'Agence met en œuvre les mesures de l'article 7 et les maintient à un niveau adapté au risque.

### 6.4 Sous-traitance ultérieure

Brow.X donne à l'Agence une **autorisation générale** de recourir aux sous-traitants ultérieurs listés à l'annexe 1. L'Agence :
- informe Brow.X par écrit de tout ajout ou remplacement : **dès réception de l'avis du fournisseur et sous [3] jours ouvrés**, et au plus tard **[X] jours** avant que le nouveau sous-traitant ait accès aux données lorsque l'Agence est à l'origine du changement. Brow.X peut s'y opposer pour un motif raisonnable lié à la protection des données, sous [Y] jours ; ce délai, ajouté à celui de l'Agence, reste dans le délai d'objection du fournisseur (annexe 1 : 15 jours à compter de son avis chez Anthropic, préavis de 30 jours chez GitHub et chez Neon) ;
- répercute à chaque sous-traitant ultérieur les obligations de protection de l'article 28 par le contrat de ce fournisseur (addendum de traitement), dont les conditions standard sont résumées à l'annexe 1. Brow.X reconnaît que ces conditions s'appliquent telles quelles aux offres en libre-service, qu'elles peuvent différer du présent accord (audit, délais de violation, suppression) et que les écarts connus figurent à l'annexe 1 [conformité à l'article 28.4 : à faire relire par un juriste] ;
- reste pleinement responsable envers Brow.X de l'exécution de leurs obligations.

Google Workspace, Shopify et Futurlog **ne sont pas des sous-traitants de l'Agence** : ce sont des prestataires de Brow.X, avec lesquels Brow.X contracte directement. L'Agence y accède par des accès délégués et révocables. Brow.X conserve la responsabilité de ces relations (accord de sous-traitance avec chacun, transferts éventuels).

### 6.5 Droits des personnes

L'Agence aide Brow.X à répondre aux demandes d'accès, de rectification, d'effacement, de limitation, d'opposition et de portabilité, par des moyens techniques et organisationnels appropriés. Si une personne s'adresse directement à l'Agence, celle-ci transmet la demande à Brow.X sous **[5] jours ouvrés** sans y répondre elle-même. L'identification des données d'une personne se fait par n° de commande ou adresse e-mail dans la base du Service, qui est conçue pour permettre l'extraction et l'effacement d'un dossier.

### 6.6 Assistance : sécurité, violations, analyse d'impact

L'Agence aide Brow.X à respecter les articles 32 à 36 : sécurité, notification des violations, analyse d'impact (AIPD) et consultation préalable. Elle fournit sur demande la description des traitements, des flux et des mesures nécessaire à une AIPD. [À décider avec Brow.X : AIPD à réaliser avant la mise en service autonome, en raison de l'usage d'un modèle d'IA et du volume ; ce point relève du responsable de traitement.]

### 6.7 Notification des violations

L'Agence notifie à Brow.X toute violation de données à caractère personnel **dans les 48 heures** suivant le moment où elle en a connaissance, par e-mail à [adresse] et par téléphone au [numéro]. La notification décrit, dans la mesure du possible : la nature de la violation, les catégories et le nombre approximatif de personnes et d'enregistrements, les conséquences probables, les mesures prises ou proposées. Brow.X décide de la notification à l'autorité de contrôle et aux personnes. Les sous-traitants ultérieurs s'engagent sur d'autres délais (annexe 1) : le délai de 48 heures court à partir de la connaissance de l'incident par l'Agence, quelle qu'en soit la source.

### 6.8 Registre

L'Agence tient le registre prévu à l'article 30.2 du RGPD (`docs/rgpd/registre-traitement.md`) et le met à disposition de l'autorité de contrôle sur demande.

### 6.9 Audits

L'Agence met à disposition de Brow.X les informations nécessaires pour démontrer le respect du présent accord et permet les audits, inspections comprises, menés par Brow.X ou un auditeur qu'il mandate, sous préavis de **[15] jours**, une fois par an sauf violation avérée, aux frais de Brow.X [à valider]. Pour les sous-traitants ultérieurs, l'Agence ne garantit que les rapports que ceux-ci mettent à disposition selon leurs propres conditions (annexe 1) ; elle les transmet à Brow.X lorsqu'elle les obtient, sous réserve de la confidentialité qui s'y attache. Les audits chez eux sont possibles dans les limites des conditions de chacun (annexe 1).

## Article 7. Mesures techniques et organisationnelles

| Mesure | Description | Référence |
| --- | --- | --- |
| Anonymisation avant lecture humaine | Pendant la construction, les données brutes sont traitées par des scripts locaux et ne sont lues en session d'assistance qu'après anonymisation, suivie d'un contrôle de fuite. L'anonymisation repose sur des motifs (e-mails, téléphones, adresses, noms connus) et aucune table de correspondance n'est conservée [à confirmer], mais l'irréversibilité n'est pas démontrée : un détail rare d'un texte libre peut subsister. **Tant qu'elle ne l'est pas, les textes obtenus sont traités comme des données pseudonymisées, donc personnelles**, et les traitements qui les reçoivent (outil d'assistance, mesure M1) sont déclarés à l'annexe 1 [choix à confirmer par Brow.X et l'Agence avant signature] | engagement de l'Agence |
| Aucune donnée personnelle dans le dépôt | Jeux de test fictifs ou anonymisés ; aucune pièce jointe, aucun message réel | engagement de l'Agence |
| Minimisation | Le modèle d'IA reçoit le contenu textuel utile à la classification et à l'extraction, et les pièces jointes ou pièces d'identité seulement quand le flux les demande, en mémoire seulement (consigne de Brow.X, transmise par Simon le 2026-11-15 ; remplace « jamais les pièces jointes ni les pièces d'identité ») ; depuis le 2026-11-16 (G4, G6), aussi une pièce non demandée quand le texte mène à une réponse type de la liste fermée, avec une consigne neutre ; depuis le 2027-01-02, toutes les photos et tous les PDF reçus dans une demande, même consigne neutre (§ « Avis sur chaque pièce ») ; les champs de commande transmis au modèle sont limités à une liste fermée [à figer à l'implémentation] | `docs/flux-livre-non-recu.md` §7 |
| Modèle sans outil d'écriture | Le modèle ne fait que classer, extraire et, depuis le 2026-11-15, vérifier la présence et la conformité des pièces demandées (depuis le 2026-11-16, décrire une pièce non demandée, sans jamais décider seule), avec une sortie bornée par un schéma ; la décision est une règle en code ; le contenu du client est traité comme donnée non fiable | spécifications figées (annexe 2) |
| Liste fermée d'actions | Créer un ticket, répondre à un ticket, envoyer un modèle ; limites de débit ; seuil de confiance ; file d'exceptions | `docs/flux-ou-est-mon-colis.md` §8 |
| Interrupteur d'arrêt | Un interrupteur unique, testé, stoppe les actions ; pause automatique au-delà d'un seuil d'erreurs | idem |
| Journal | Journal par cas (entrées, règle, actions, identifiants) ; export anonymisable ; récapitulatif quotidien | `docs/architecture.md` §7 |
| Accès restreints | Application Shopify aux portées strictement listées ; clé IA dédiée avec plafond de dépense ; boîte Workspace dédiée ; utilisateur Futurlog dédié ; aucun connecteur personnel utilisé pour les données de Brow.X ; aucun serveur MCP en production | engagement de l'Agence, `docs/capacites-sav.md` §5 |
| Secrets | Dans les secrets chiffrés de la plateforme d'exécution et dans un fichier local ignoré par git ; jamais dans le dépôt, une conversation ou un journal ; rotation en cas de départ ou de soupçon de fuite | engagement de l'Agence |
| Chiffrement | En transit (HTTPS). Au repos : Neon (« stored data is encrypted at rest », mesures de sécurité du Schedule du 2026-10-14) et Anthropic (AES-256 minimum, mesures de sécurité de l'addendum, section E) ; **GitHub : chiffrement au repos non trouvé** [à confirmer]. Disque du poste local [à confirmer] | `docs/rgpd/sources.md` (Anthropic, GitHub, Neon) |
| Séparation des clients | Un projet de base de données par client ; aucune mutualisation avec un autre client | `docs/architecture.md` §8 |
| Journaux d'exécution | Aucune donnée personnelle écrite dans les journaux d'exécution ; durée de conservation réduite (article 9) | proposition |
| Détection d'échec | Chaque échec d'authentification ou de passage déclenche une alerte ; un récapitulatif absent vaut alerte | `docs/architecture.md` §5 et §11 |
| Pas d'écriture externe de test | Les mutations s'essaient sur une boutique de développement ; aucune écriture externe réelle de test sans accord explicite de Brow.X | engagement de l'Agence |
| Poste local | Pendant la construction, le rejeu et le mode ombre tournent sur un poste de l'Agence [chiffrement du disque, verrouillage, à confirmer] | `docs/architecture.md` §5 |

## Article 8. Localisation et transferts hors Union européenne

La base de données est hébergée à Francfort (Allemagne) [proposé]. Les autres traitements s'appuient sur des prestataires américains ou susceptibles de traiter des données aux États-Unis (annexe 1). Chaque transfert est encadré par les clauses contractuelles types de la Commission (décision d'exécution (UE) 2021/914, module 3 dans la chaîne de sous-traitance), et, lorsque le sous-traitant ultérieur est certifié, par le Data Privacy Framework. Brow.X autorise ces transferts par le présent accord. L'Agence réalise, ou aide Brow.X à réaliser, l'analyse d'impact du transfert (TIA) [à décider].

Choix de localisation de l'inférence du modèle d'IA : voir annexe 1, ligne Anthropic ; décision de Brow.X et de l'Agence à consigner ici : [inférence « global » (par défaut) / inférence « us » à tarif majoré de 10 % / autre].

## Article 9. Durées de conservation

Seules les règles de la première partie sont déjà écrites dans les spécifications. **Tout le reste est une proposition « à valider ».**

### Reprises des spécifications

| Donnée | Règle | Source |
| --- | --- | --- |
| Photos et attestations | jamais dans la base, le dépôt, les fixtures ni les journaux ; lues par le modèle d'IA seulement quand le flux les demande (consigne de Brow.X, transmise par Simon le 2026-11-15) ; restent dans Gmail, qui est l'archive de Brow.X ; en mémoire seulement pendant la lecture et la création du ticket | `docs/flux-erreur-produit.md` §6, `docs/flux-livre-non-recu.md` §7 |
| Base du Service | références seulement (identifiants de message, n° de ticket), aucune pièce ; avis sur une pièce en codes fermés : 30 jours | idem, `docs/flux-livre-non-recu.md` §4 |
| Données personnelles de clients dans le dépôt | aucune | engagement de l'Agence |
| Export pour l'étude de cas | données personnelles retirées | `docs/architecture.md` §7 |

### Propositions (à valider par Brow.X)

| Donnée | Durée proposée | Justification |
| --- | --- | --- |
| Dossier de réclamation ouvert (état, ticket, dates) | jusqu'à la clôture, puis [12] mois | relance J+4/5, récurrences, preuve en cas de litige |
| Journal par cas (règle appliquée, actions, identifiants) | [12] mois, puis suppression ou anonymisation irréversible | mesure avant/après, rejeu, preuve de ce que le Service a fait |
| Texte intégral des messages dans la base | [aucun : références et champs extraits seulement] ou [90 jours] si le rejeu l'exige | minimisation ; question 9 du cadrage (`docs/00-cadrage.md`) restée ouverte |
| Résultat d'extraction du modèle (intention, n° de commande, confiance) | même durée que le journal | rejeu et mesure de précision |
| Journaux d'exécution de la plateforme planifiée | [7] jours, au lieu de 90 jours par défaut | aucune donnée personnelle attendue dans ces journaux |
| Sauvegardes de la base | durée de l'historique de restauration du fournisseur, sans copie supplémentaire | pas de copie hors base |
| Jeux de rejeu hors production | anonymisés ; sans limite si l'anonymisation est irréversible, sinon [6] mois | construction |
| Pièce d'identité (exception, point 4 de Brow.X) | demandée seulement en cas de colis perdu ou de contestation de livraison (contestation : e-mail B du flux 4, modèle de Brow.X envoyé par le Service ; colis perdu : [canal de la demande, à confirmer]) ; jointe au ticket par le Service en mémoire seulement, après lecture par le modèle d'IA quand elle est demandée (consigne de Brow.X, transmise par Simon le 2026-11-15 ; jusqu'au 2026-11-15 : sans être ouverte), ou versée par un humain si elle arrive après la création du ticket ; **supprimée de Gmail, corbeille comprise**, une fois transmise et le dossier clos, avec la note « pièce reçue le …, transmise le … » (inchangé ; la copie lue par le modèle d'IA reste chez Anthropic jusqu'à 30 jours, 2 ans si le contenu est signalé (ligne « Contenu côté Anthropic » ci-dessous et annexe 1.1) : la suppression de Gmail ne l'efface pas) | règle de prudence sans durée officielle ; règle du point 4 de Brow.X (2026-11-10), qui remplace la proposition A (`docs/propositions-brow-x.md` D), l'accord restant à valider par Brow.X |
| Statistiques d'étude de cas | sans limite, ne contiennent aucune donnée personnelle | accord écrit de Brow.X requis |
| Contenu côté Anthropic (informatif, non choisi par l'Agence) | suppression sous 30 jours selon le centre de confidentialité ; 2 ans si le contenu est signalé par ses systèmes de sécurité ; obligation légale | `docs/rgpd/sources.md` |

## Article 10. Suspension du Service

Brow.X peut suspendre le Service à tout moment (interrupteur d'arrêt ou révocation des accès). L'Agence suspend le traitement sans délai sur demande écrite de Brow.X.

## Article 11. Sort des données à la fin du contrat

Au choix de Brow.X, notifié dans les [30] jours qui suivent la fin du contrat, l'Agence restitue puis supprime, ou supprime, toutes les données personnelles :
1. **Restitution** : export complet de la base (`pg_dump` ou format équivalent), transmis par un canal sécurisé [à préciser], sous [15] jours ;
2. **Suppression** : suppression de la base, des sauvegardes accessibles, des jeux de rejeu non anonymisés et des copies locales, ainsi que révocation des clés et accès créés pour le Service, sous [30] jours après la confirmation de réception de l'export ;
3. **Attestation écrite** de suppression, avec la liste des sous-traitants ultérieurs dont l'Agence a supprimé ou fermé les comptes ;
4. **Exceptions** : conservation limitée à ce que le droit de l'Union ou d'un État membre impose, avec information de Brow.X avant le traitement, sauf interdiction de ce droit pour un motif important d'intérêt public.

La fin du contrat laisse intacts les accès délégués de Brow.X, qu'il garde ou révoque seul. Les sous-traitants ultérieurs appliquent leurs propres délais de suppression (annexe 1).

## Article 12. Responsabilité

Chaque partie répond de ses manquements au RGPD selon l'article 82. Les limites de responsabilité figurent dans [contrat de référence, article]. [Clause à faire relire : répartition des frais d'un incident ou d'une demande de l'autorité.]

## Article 13. Droit applicable et juridiction

Droit français. Tribunal compétent : [tribunal de commerce de ...]. Autorité de contrôle compétente : la CNIL (siège de Brow.X à Montpellier d'après ses mentions légales).

## Signatures

Fait à [lieu], le [date], en deux exemplaires.

| Pour Brow.X Professionnel | Pour Waimia |
| --- | --- |
| [nom, fonction] | [nom, fonction] |
| [signature] | [signature] |

---

## Annexe 1. Sous-traitants ultérieurs de l'Agence

Tous les faits ci-dessous sont sourcés dans `docs/rgpd/sources.md` (lecture du 2026-11-06). « non trouvé » signifie que la source officielle n'a pas pu être lue ou ne le dit pas.

### 1.1 Anthropic (API Claude : classification, extraction et lecture des pièces reçues)

| Rubrique | Contenu |
| --- | --- |
| Statut dans le projet | utilisé |
| Rôle | modèle d'IA appelé à chaque message : intention, n° de commande, ton, confiance. Pendant la construction : mesure M1, classification d'environ 600 fils anonymisés (prévue, non réalisée à la date du projet). Depuis le 2026-11-15 (consigne de Brow.X, transmise par Simon le 2026-11-15) : lecture des pièces que le flux demande, pour vérifier leur présence et leur conformité, la pièce d'identité comprise ; depuis le 2027-01-02, de toutes les photos et de tous les PDF reçus, pour un avis à l'équipe |
| Entité contractante | Anthropic Ireland, Limited pour un client établi dans l'EEE, la Suisse ou le Royaume-Uni ; sinon Anthropic, PBC (conditions commerciales du 2025-06-17) |
| Données | contenu textuel des messages et variables de commande autorisées ; **pièces jointes et pièces d'identité seulement quand le flux les demande** (consigne de Brow.X, transmise par Simon le 2026-11-15 ; jusqu'au 2026-11-15 : ni pièces jointes, ni pièces d'identité) ; depuis le 2026-11-16 (décisions G4 et G6 de Simon), aussi une pièce non demandée quand le texte mène à une réponse type de la liste fermée ; depuis le 2027-01-02, toutes les photos et tous les PDF reçus dans une demande. Conservation côté fournisseur : voir la ligne ci-dessous, jusqu'à 30 jours, 2 ans si le contenu est signalé |
| Localisation | stockage au repos : États-Unis seulement (« workspace geo us », seule valeur disponible). Inférence : « global » par défaut (zones non précisées) ou « us » à un tarif majoré de 1,1. L'Europe n'est pas proposée |
| Mécanisme de transfert | clauses contractuelles types, module 2 ou 3, incorporées dans l'addendum de traitement (droit irlandais) ; **Data Privacy Framework : non trouvé** (l'addendum ne le cite pas ; avis tiers : non certifié) |
| Conservation côté fournisseur | entrées et sorties de l'API supprimées sous 30 jours, sauf contenu signalé (jusqu'à 2 ans) ou obligation légale ; la documentation de l'API dit aussi que le contenu n'est pas conservé par défaut. Retenir « jusqu'à 30 jours ». Entraînement sur les données clients : interdit par les conditions commerciales |
| Violation | notification sous 48 heures |
| Suppression en fin de contrat | sous 30 jours |
| Sous-traitants ultérieurs du fournisseur | liste à `anthropic.com/subprocessors` : **non trouvé** (page rendue en JavaScript). Nouveau sous-traitant : « préavis raisonnable » (sans durée chiffrée) avant l'accès, objection motivée **sous 15 jours** à compter de l'avis, sinon accord réputé donné (addendum, section C.3) |
| Audit | rapports de certification sur demande (`trust.anthropic.com`) ; audit du client sur demande écrite, périmètre convenu d'un commun accord, au plus une fois par 12 mois sauf indice de non-conformité ou demande d'une autorité ; aux frais du client sauf si la loi l'impose ou après une violation (addendum, section F) |
| **Condition de validité** | l'Agence n'est le client d'Anthropic, donc Anthropic n'est son sous-traitant, que si la clé et l'espace de travail appartiennent à l'organisation Claude Platform de l'Agence. Si la clé est dans l'organisation de Brow.X (point resté ouvert dans `docs/00-cadrage.md` et `docs/capacites-sav.md` §1), Anthropic est un sous-traitant direct de Brow.X, et cette ligne passe dans les prestataires de Brow.X, hors du présent accord. Choix retenu : [organisation de l'Agence / organisation de Brow.X] |
| Modèles | le modèle est choisi par évaluation entre Haiku 5.5 et Sonnet 5.5 (`docs/architecture.md` §8). Ils ne figurent pas parmi les « modèles couverts » qui imposent 30 jours de conservation. Vérifier à chaque changement de modèle |

### 1.2 GitHub (exécution planifiée, GitHub Actions) [proposé, non créé]

| Rubrique | Contenu |
| --- | --- |
| Statut dans le projet | **proposé** (`docs/architecture.md` §2 et §5), à confirmer avant création du compte |
| Rôle | exécute le passage planifié deux fois par jour, du lundi au vendredi ; héberge les secrets chiffrés et les journaux d'exécution. Les données traitées transitent par la machine d'exécution |
| Entité contractante | GitHub, Inc. |
| Données | tout ce que le passage lit en mémoire (messages, commandes, expéditions) pendant son exécution ; en principe rien d'écrit dans les journaux ; **pièces reçues du client (photos, attestations, pièce d'identité), lues par l'appel au modèle d'IA quand le flux les demande puis jointes par le Service en mémoire seulement pendant la création du ticket Futurlog (consigne de Brow.X, transmise par Simon le 2026-11-15 ; jusqu'au 2026-11-15 : sans être ouvertes pour le flux 4, pièce d'identité jamais ouverte)** |
| Localisation | machines d'exécution sur AWS ou Azure ; **région exacte non trouvée** (non configurable pour les machines standard). Stockage possible aux États-Unis |
| Mécanisme de transfert | addendum de protection des données de GitHub : auto-certification Data Privacy Framework et/ou clauses contractuelles types (modules 2 et 3, droit néerlandais) ; GitHub est inscrit au registre du Data Privacy Framework (participant 6174) |
| Conservation côté fournisseur | journaux et artefacts de workflows : 90 jours par défaut, réglable ; à réduire |
| Violation | « sans délai injustifié » (pas de durée chiffrée) |
| Suppression en fin de contrat | suppression ou restitution « selon la politique de conservation de GitHub », sans durée chiffrée |
| Sous-traitants ultérieurs du fournisseur | liste publique ; préavis de 30 jours ; résiliation sans pénalité si refus (addendum, section 9) : aucune marge pour l'Agence au-delà de ce délai |
| Audit | rapports (SOC 1 et 2 de type 2, ISO 27001) sur demande ; **audit seulement si Brow.X doit répondre à une demande d'un régulateur**, avec un auditeur accrédité, sur préavis de 30 jours et aux frais du client (addendum, section 5) |
| Chiffrement au repos | non trouvé (l'addendum ne cite que le chiffrement des données en transit sur réseaux publics) |
| **Conditions de validité** | (1) L'addendum de GitHub s'applique aux offres Enterprise Cloud, Enterprise, **Teams** et Copilot : **pas à l'offre gratuite**. L'exécution planifiée n'est un sous-traitant ultérieur couvert que sur [plan GitHub Team ou supérieur, organisation de l'Agence] ; l'offre gratuite retenue dans `docs/architecture.md` §2 ne l'est pas. (2) Les conditions d'usage des exécutions hébergées interdisent « toute autre activité sans rapport avec la production, le test, le déploiement ou la publication du projet logiciel » du dépôt : une tâche d'exploitation métier planifiée sur ces machines est exposée à ce risque. Solution à arbitrer avant création : machine d'exécution autohébergée, ou autre plateforme d'exécution. Cette ligne est à remplacer si GitHub n'est pas retenu |

### 1.3 Neon, filiale de Databricks (base de données Postgres) [proposé, non créé]

| Rubrique | Contenu |
| --- | --- |
| Statut dans le projet | **proposé** (`docs/architecture.md` §2 et §8), à confirmer avant création du compte |
| Rôle | héberge la base du Service : cas, actions, relances, journal, interrupteur ; un projet par client |
| Entité contractante | Databricks, Inc., société mère de Neon, LLC (société américaine) |
| Données | références de dossier, identifiants de message et de ticket, n° de commande, extraits utiles, journal ; **aucune pièce jointe** |
| Localisation | région AWS Europe (Francfort), `aws-eu-central-1`, choisie à la création du projet et non modifiable ensuite. Disponibilité sur l'offre gratuite : aucune restriction trouvée, à confirmer à la création. Des services d'infrastructure sont fournis par Grafana Labs, situé aux États-Unis (Schedule du 2026-10-14), en plus des sous-traitants de la liste de Databricks (**liste non trouvée** par lecture automatique). Ce sont les seuls faits retenus sur les accès depuis les États-Unis ; tout transfert est encadré par les clauses types et le Data Privacy Framework ci-dessous |
| Mécanisme de transfert | clauses contractuelles types, modules 2 et 3, incorporées dans l'addendum de traitement de Databricks (droit irlandais) ; Data Privacy Framework : Databricks, Inc. et Neon, LLC couvertes |
| Conservation côté fournisseur | fenêtre de restauration de 6 heures sur l'offre gratuite ; suppression de données demandée par le client sous 30 jours |
| Violation | notification sous 72 heures (l'Agence s'engage à 48 heures à compter de sa propre connaissance) |
| Sous-traitants ultérieurs | liste publique du fournisseur, préavis de 30 jours pour un nouveau, avec droit d'objection : aucune marge pour l'Agence au-delà de ce délai |
| Audit | pas d'audit sur site : le Schedule le remplace par la remise, **sur demande et à titre confidentiel**, du rapport SOC 2 et de synthèses de tests d'intrusion. Offre gratuite : page des plans « Compliance and security : Not available » ; disponibilité de ces rapports à confirmer par écrit |
| Chiffrement au repos | « stored data is encrypted at rest » (mesures de sécurité du Schedule du 2026-10-14) |
| **Condition de validité** | la page des tarifs du fournisseur classe « conformité et sécurité (SOC 2, ISO, GDPR) » comme **non disponible sur l'offre gratuite** et disponible sur l'offre Scale. L'applicabilité de l'addendum de traitement à l'offre gratuite est à confirmer par écrit avant la mise en service : [offre retenue : Free / Launch / Scale]. Seuls le Schedule du 2026-10-14 et l'addendum de Databricks sont retenus : les anciens termes d'une société « Neon Inc. » (fichier PDF) ne le sont pas. N'en retenir que la version en vigueur à la signature |

### 1.4 Prestataires de Brow.X, hors sous-traitance de l'Agence

L'Agence n'a **aucun contrat** avec les prestataires ci-dessous. Ils traitent les données pour Brow.X, qui est seul responsable de ces relations :

| Prestataire | Rôle pour Brow.X | Accès de l'Agence |
| --- | --- | --- |
| Google Workspace | boîte SAV, archive des messages et pièces jointes | application interne de Brow.X, portée limitée ; accès révocable par Brow.X |
| Shopify | boutique, commandes, clients | application « Brow.X SAV » aux portées de `docs/capacites-sav.md` §5 ; accès révocable |
| Futurlog | logistique, tickets du service client | utilisateur d'API, clé propre ; accès révocable |

Les tickets envoyés à Futurlog contiennent des données de clients de Brow.X (message, n° de commande, pièces reçues du client) : ce transfert est effectué pour Brow.X vers son propre prestataire.

### 1.5 Outil d'assistance au développement (Anthropic) [déclaré tant que l'anonymisation n'est pas démontrée irréversible]

| Rubrique | Contenu |
| --- | --- |
| Statut dans le projet | utilisé pendant la construction : l'Agence lit en session d'assistance des textes de messages après anonymisation locale (article 7) |
| Qualification | tant que l'irréversibilité de l'anonymisation n'est pas démontrée, ces textes sont traités comme **pseudonymisés, donc personnels** ; si elle l'est, cette ligne et la mesure M1 de la ligne 1.1 sortent de l'accord [à confirmer avant signature] |
| Régime contractuel | **non vérifié** : il dépend du compte utilisé par l'Agence (abonnement ou clé API) et n'a pas été lu dans ce lot. Régime applicable, conservation et entraînement à vérifier avant toute lecture de textes dont l'irréversibilité n'est pas démontrée |
| Données | textes anonymisés de messages, jamais de pièce jointe ni de pièce d'identité |

### 1.6 Agrégateur de suivi de colis [prévu, exclu tant qu'il n'est pas déclaré]

Un pilote de 17TRACK ou, à défaut, de Ship24 est envisagé avec 20 colis réels (`docs/capacites-sav.md` §3, point 1) : seuls le n° de suivi et le code postal seraient envoyés. **Il est exclu tant qu'il n'est pas ajouté à la présente annexe selon l'article 6.4** : prix officiel, addendum de traitement et hébergement ne sont pas vérifiés. Futurlog donne déjà les états transporteur (`docs/capacites-sav.md` §1) ; l'agrégateur n'est qu'un repli.

### 1.7 Moyens non sous-traitants

Le poste local de l'Agence (rejeu et mode ombre pendant la construction) est un moyen de l'Agence, pas un sous-traitant.

---

## Annexe 2. Spécifications figées du Service (instructions de Brow.X)

Version remise à Brow.X le [date] et validée par lui le [date]. Les fichiers sont ceux du dossier du Service. Les empreintes SHA-256 ci-dessous sont celles des fichiers au **2026-11-06** ; elles sont **à recalculer** (`shasum -a 256 <fichier>`) au moment de la remise, et la version validée est celle dont les empreintes sont inscrites ici. Toute modification des spécifications suit l'article 6.1.

| Spécification | Empreinte SHA-256 au 2026-11-06 |
| --- | --- |
| Flux « Où est mon colis » (`docs/flux-ou-est-mon-colis.md`) | `40711db2122219d137bd772698db4711c82990d7ee51b50eee328405ce1e5b4f` |
| Flux rétractation avec retour (`docs/flux-retractation.md`) | `c6e0bd16f0f3490dd68d9632814afb8e24b97bbadc53ae9984dc4043b85011dc` |
| Flux erreur de produit (`docs/flux-erreur-produit.md`) | `e72ac13896c94ddce71a1e42d31bd6f9b3114dd2dcaa002c1851001927d3c509` |
| Flux livré non reçu (`docs/flux-livre-non-recu.md`) | `2487c634476cccbd0c2b3f2dfac59b8b323087921603388c2b23a2007f4b874d` |
| Capacités du service (`docs/capacites-sav.md`) | `00feb09b6a38c006611bd53ad034980d8d0f3b845e2a3cc093146d0474aeba69` |
