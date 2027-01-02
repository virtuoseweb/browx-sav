# Registre des activités de traitement, côté sous-traitant (article 30.2 du RGPD)

**Projet à faire relire par un juriste avant signature.** Fiche tenue par l'Agence pour le compte du responsable de traitement ci-dessous. Dernière mise à jour : 2027-01-02. Version du 2026-11-10 pour les pièces jointes et la pièce d'identité (Brow.X, 2026-11-10, point 4). **À valider par Brow.X.** Mise à jour du 2026-11-15 pour la lecture par l'IA des pièces demandées par le flux (consigne de Brow.X, transmise par Simon le 2026-11-15) : la consigne écrite de Brow.X est à archiver avec l'accord. Les champs entre crochets sont à compléter. Rattachée à `docs/rgpd/accord-sous-traitance.md`, dont elle reprend les articles et l'annexe 1.

**Répartition des comptes au 2026-11-30 (précision de Simon).** Sont dans les comptes de Brow.X, gérés par l'Agence : la console Anthropic (clé comprise), l'application interne Google, la Search Console et l'application interne Shopify ; Anthropic est donc un sous-traitant direct de Brow.X. Neon, Vercel et GitHub (compte `virtuoseweb`) sont à ce jour sur les comptes de l'Agence, donc ses sous-traitants ultérieurs ; transfert sur des comptes de Brow.X ou refacturation : non décidé. La version à envoyer, à jour sur ce point, est `docs/rgpd/accord-sous-traitance-client.md` ; les lignes ci-dessous qui disent autre chose sont antérieures.

## 1. Sous-traitant et responsable de traitement (art. 30.2.a)

| Rubrique | Contenu |
| --- | --- |
| Sous-traitant | Simon Beros, entrepreneur individuel, nom commercial Waimia, SIREN 890 426 307, 221 avenue de la République, 33200 Bordeaux, contact : Simon Beros, bonjour@waimia.com |
| Représentant du sous-traitant dans l'Union | sans objet : établi en France (Bordeaux) |
| Délégué à la protection des données | [désigné, coordonnées / non désigné] |
| Responsable de traitement | Brow.X Professionnel, SARL au capital de 500 euros, RCS Montpellier, SIREN 988 826 954 [à confirmer : le numéro de TVA affiché porte un autre SIREN], 104 rue Le Tintoret, 34000 Montpellier, contact : [nom ou fonction], info@browxprofessionnel.com [à confirmer] |
| Délégué du responsable de traitement | [coordonnées / non désigné] |
| Accord applicable | accord de sous-traitance du [date de signature] ; contrat de référence [référence] |

## 2. Fiche de traitement : service après-vente automatisé de Brow.X (art. 30.2.b)

| Rubrique | Contenu |
| --- | --- |
| Traitement | service automatisé de service après-vente : lecture des demandes, classification et extraction par un modèle d'IA, lecture par ce modèle des pièces que le flux demande pour vérifier leur présence et leur conformité (consigne de Brow.X, transmise par Simon le 2026-11-15), et depuis le 2026-11-16 des pièces non demandées, décrites seulement, pour vérifier qu'elles ne contredisent pas la réponse choisie (décisions G4 et G6 de Simon), et depuis le 2027-01-02 de toutes les photos et de tous les PDF reçus, pour un avis montré à l'équipe, contrôle d'identité et décision par règles en code, réponse par modèle, ticket logistique, relance, récapitulatif |
| Flux couverts | 1. « Où est mon colis » ; 2. rétractation avec retour ; 3. erreur de produit ; 4. livré non reçu (`docs/flux-*.md`) |
| Finalité | traiter les demandes de service après-vente de Brow.X sans réponse inventée ; mesurer le service (volume, temps, cas résolus seuls, exceptions, coût) |
| Opérations effectuées pour le compte du responsable | collecte par lecture de la boîte SAV, enregistrement, organisation, consultation, utilisation, communication par transmission (réponse au client, ticket Futurlog), conservation, effacement |
| Personnes concernées | clients professionnels de Brow.X et leurs interlocuteurs, y compris entrepreneurs individuels ; équipe SAV de Brow.X |
| Catégories de données | identité et contact ; adresse et code postal de livraison ; commande et livraison (n° de commande, transporteur, n° et état de suivi) ; contenu des messages ; dossiers de réclamation (références) ; données techniques (identifiants de message, `LogId`) |
| Pièces jointes | photos et attestations signées : archivées dans Gmail ; lues par le modèle d'IA, en mémoire seulement, quand le flux les demande, pour vérifier leur présence et leur conformité à la demande (consigne de Brow.X, transmise par Simon le 2026-11-15 ; interrupteur dans Réglages, ouvert par défaut) ; jointes au ticket Futurlog par le Service, en mémoire de la machine d'exécution seulement, pendant la création du ticket ; au flux 4 (livré non reçu), jusqu'au 2026-11-15 sans être ouvertes (Brow.X, 2026-11-10, point 4), puis lues selon la consigne du 2026-11-15 ; au flux 3, jointes après validation humaine du dossier (étape 3 bis, `docs/flux-erreur-produit.md`) ; une pièce non demandée par le flux est lue aussi depuis le 2026-11-16 (décisions G4 et G6 de Simon : Brow.X en porte la responsabilité), avec une consigne neutre, seulement quand le texte du message mène à une réponse type de la liste fermée, pour vérifier qu'elle ne la contredit pas, jamais pour décider seule ; depuis le 2027-01-02, chaque photo ou PDF lisible d'une demande des 30 derniers jours est lu, demandé ou non, pour un avis à l'équipe (accord de Brow.X, déclaré reçu par Simon le 2027-01-02, pièce hors dépôt) : codes fermés seulement en base, 30 jours ; le contenu : jamais dans la base, le dépôt, les fixtures ni les journaux |
| Pièce d'identité (exception) | demandée seulement en cas de colis perdu ou de contestation de livraison (contestation : e-mail B du flux 4, modèle de Brow.X envoyé par le Service ; colis perdu : [canal de la demande, à confirmer]) ; pour une contestation, jointe au ticket par le Service comme les autres pièces du flux 4 (en mémoire seulement ; lue par le modèle d'IA quand elle est demandée, pour vérifier sa présence et sa conformité, et depuis le 2027-01-02 même envoyée sans demande, pour l'avis à l'équipe : consigne de Brow.X, transmise par Simon le 2026-11-15, la pièce d'identité comprise ; jusqu'au 2026-11-15 : sans être ouverte, jamais transmise au modèle d'IA) ; colis perdu : [à confirmer] ; une pièce reçue après la création du ticket est versée par un humain ; supprimée de Gmail, corbeille comprise, une fois transmise et le dossier clos [règle du point 4 de Brow.X (2026-11-10), qui remplace la proposition A ; inchangée le 2026-11-15 ; à valider par Brow.X] ; la copie lue par le modèle d'IA reste chez Anthropic jusqu'à 30 jours, 2 ans si le contenu est signalé (accord, article 9 et annexe 1.1) : la suppression de Gmail ne l'efface pas |
| Période couverte | depuis le 2026-10-28 (première sonde en lecture seule) : sondes en lecture, anonymisation locale, mesure M1 prévue (accord, articles 2 et 3) |
| Données sensibles (art. 9) | aucune recherchée ; message en contenant : file d'exceptions |
| Décision automatisée | aucune décision à effet juridique ou significatif sans humain : pas de refus automatique, pas de jugement seul d'une photo ou d'une pièce (la lecture par l'IA alimente la fiche, l'humain valide) |
| Destinataires | Brow.X ; sous-traitants ultérieurs listés au paragraphe 4 (dont Anthropic, destinataire des pièces lues par le modèle d'IA : consigne de Brow.X, transmise par Simon le 2026-11-15) ; prestataires de Brow.X : Futurlog (tickets), Google Workspace (messages), Shopify (commandes) |
| Instruments | service TypeScript exécuté par tâche planifiée deux fois par jour (11 h et 16 h, heure de Paris, du lundi au vendredi) ; base Postgres ; poste local de l'Agence pendant la construction (rejeu, mode ombre) |
| Durées de conservation | voir l'article 9 de l'accord. Règles déjà écrites : base limitée à des références, aucune pièce jointe ; avis sur une pièce en codes fermés : 30 jours. Autres durées : **à valider** (dossier clos [12] mois, journal par cas [12] mois, journaux d'exécution [7] jours, texte intégral des messages [aucun ou 90 jours]) |
| Fin de contrat | restitution de l'export de la base puis suppression sous [30] jours, attestation écrite (article 11 de l'accord) |

## 2 bis. Fiche de traitement : pilotage commercial de Brow.X (art. 30.2.b) [à valider par Brow.X]

| Rubrique | Contenu |
| --- | --- |
| Traitement | agrégat des ventes de la boutique Shopify de Brow.X pour la page « Mes chiffres » de l'application (`jobs/ventes.ts`, `jobs/ventes-histo.ts`, `jobs/ventes-actualiser.ts`), lecture seule de Shopify |
| Finalité | pilotage commercial : mesure du chiffre d'affaires, de la clientèle (acquisition, rétention) et du réachat par produit |
| Personnes concernées | clientes de Brow.X (clientes professionnelles et leurs interlocuteurs) |
| Catégories de données | date de commande, montants (total, remises, port, taxe, remboursé), produits achetés (clé produit, variante, quantité), deux clés hachées : clé de commande (HMAC du numéro de commande) et clé de cliente (HMAC de l'identifiant client Shopify), clé `SAV_CLE_HACHAGE` ; aucun nom, e-mail, adresse, téléphone ni numéro de commande en clair (garde `jobs/ventes-isolement.test.ts`, contrainte `CHECK` en base) |
| Nature de la clé | la clé hachée reste une **donnée personnelle pseudonymisée** : quiconque détient `SAV_CLE_HACHAGE` et l'identifiant Shopify peut refaire le rapprochement ; la clé est un secret au même titre que les accès (`.env`, secrets du workflow) |
| Destinataires | équipe de Brow.X dans l'application ; aucune transmission à un modèle d'IA par ce traitement |
| Durée de conservation | **à valider par Brow.X** ; proposition : durée de la boutique pour les montants agrégés, effacement des clés de cliente au bout de 36 mois sans commande |
| Interrupteur | variable d'environnement `VENTES_DETAIL` : seule la valeur exacte `oui` (ni `Oui`, ni `true`, ni `1`) autorise l'écriture des commandes et de leurs lignes (`ventes_commandes`, `ventes_commandes_lignes`), donc des deux clés hachées. **État actuel : ouvert depuis le 2026-12-04** sur décision de Simon, après l'accord de Brow.X qu'il a déclaré reçu le même jour (pièce hors dépôt) : la variable est posée à `oui` dans le workflow (pas Ventes et Maturité) ; côté Vercel elle est posée par Simon, à constater sur Vercel. Coupé (variable absente ou autre valeur) : seuls l'agrégat par jour et par produit sont écrits, `detail_le` reste nul, aucune clé de commande ni de cliente n'est calculée. Un jour recalculé alors que l'interrupteur est coupé perd le niveau commande qu'il portait. Pendant une coupure la requête Shopify lit encore l'identifiant de la cliente et le nom de chaque commande : ils restent en mémoire du job, sans être hachés ni écrits ni journalisés (la minimisation de cette lecture reste à faire trancher par Brow.X). Les pages de clientèle, de réachat et de rattachement SAV par produit doivent dire « Analyse des clientes en attente de validation par Brow.X : seules les ventes par jour et par produit sont calculées. » : texte prévu par le lot des pages (suivi SUIVI-APP-DETAIL), non livré par ce lot ; « variable absente en production » est un état voulu, à constater sur Vercel et dans le workflow, pas vérifié depuis ce dépôt. À ouvrir seulement après la validation ci-dessous |
| Validation | **à valider par Brow.X** avant la mise en service de la page ; sans cette validation, l'interrupteur reste coupé |

## 3. Transferts hors Union européenne (art. 30.2.c)

Garanties documentées dans `docs/rgpd/sources.md` (lecture du 2026-11-06). Aucune dérogation de l'article 49 n'est utilisée.

| Destinataire | Pays | Garantie | Remarque |
| --- | --- | --- | --- |
| Anthropic (Anthropic Ireland, Limited / Anthropic, PBC) | États-Unis (stockage au repos) ; inférence « global » ou « us » | clauses contractuelles types, module 2 ou 3 | Data Privacy Framework : non trouvé, ne pas le citer ; choix de l'inférence à consigner. Concerne l'API (service, mesure M1 et lecture des pièces demandées par le flux, consigne de Brow.X, transmise par Simon le 2026-11-15) ; l'outil d'assistance, s'il reçoit des textes non démontrés anonymes, relève d'un régime à confirmer (accord, annexe 1.5) |
| GitHub, Inc. [si retenu] | États-Unis ; région des machines d'exécution non trouvée. Données en mémoire : messages, commandes, expéditions, et **photos, attestations et pièce d'identité reçues du client, lues par l'appel au modèle d'IA quand le flux les demande puis jointes pendant la création du ticket (consigne de Brow.X, transmise par Simon le 2026-11-15 ; jusqu'au 2026-11-15, sans être ouvertes au flux 4 et pièce d'identité jamais ouverte)** | auto-certification Data Privacy Framework et/ou clauses contractuelles types, module 2 ou 3 | seulement avec un plan couvert par l'addendum de GitHub (pas l'offre gratuite) |
| Neon, LLC / Databricks, Inc. [si retenu] | base à Francfort ; accès possibles depuis les États-Unis | clauses contractuelles types, module 2 ou 3 ; Data Privacy Framework (Databricks, Inc. et Neon, LLC) | applicabilité de l'addendum à l'offre gratuite à confirmer |

Évaluation d'impact du transfert (TIA) : [réalisée le ... / à réaliser avant la mise en service].

## 4. Sous-traitants ultérieurs (information complémentaire)

| Sous-traitant ultérieur | Rôle | Statut au 2026-11-06 |
| --- | --- | --- |
| Anthropic | classification, extraction et lecture des pièces demandées par le flux (consigne de Brow.X, transmise par Simon le 2026-11-15), puis de toutes les photos et de tous les PDF reçus (2027-01-02) | retenu ; condition : clé dans l'organisation de l'Agence |
| GitHub | exécution planifiée | proposé ; condition : plan couvert et conditions d'usage des machines hébergées |
| Neon (Databricks) | base de données, région Francfort | proposé ; condition : offre couverte par l'addendum |
| Agrégateur de suivi (17TRACK ou Ship24) | repli éventuel pour le suivi de colis | **prévu, exclu tant qu'il n'est pas déclaré** (accord, annexe 1.6) |

Google Workspace, Shopify et Futurlog sont des prestataires de Brow.X, pas de l'Agence : ils relèvent du registre de Brow.X.

## 5. Mesures de sécurité (art. 30.2.d, renvoi à l'art. 32.1)

Description générale ; le détail est à l'article 7 de l'accord.

- **Minimisation et anonymisation** : le modèle d'IA ne reçoit une pièce jointe ou une pièce d'identité que si le flux la demande, ou, depuis le 2026-11-16 (G4, G6), une pièce non demandée quand le texte mène à une réponse type de la liste fermée (consigne neutre, aucun prénom transmis) ; depuis le 2027-01-02, toutes les photos et tous les PDF reçus dans une demande, même consigne neutre ; en mémoire seulement, jamais écrite dans la base, le dépôt, les fixtures ni les journaux (consigne de Brow.X, transmise par Simon le 2026-11-15 ; remplace « le modèle d'IA ne reçoit ni pièce jointe ni pièce d'identité ») ; pendant la construction, aucune donnée brute n'est lue en session avant anonymisation ; tant que son irréversibilité n'est pas démontrée, les textes obtenus sont traités comme pseudonymisés, donc personnels (accord, article 7) ; aucune donnée personnelle dans le dépôt, les jeux de test ou les journaux d'exécution.
- **Lecture des pièces par l'IA** (consigne de Brow.X, transmise par Simon le 2026-11-15) : contenu d'une pièce traité comme donnée non fiable (injection possible) ; sortie de l'IA bornée par un schéma ; aucun outil d'écriture pour l'IA ; coût de chaque appel tracé dans `appels_ia` ; interrupteur dans Réglages, ouvert par défaut, que l'équipe peut couper ; tout ticket réel reste une écriture externe autorisée par Simon action par action pendant la construction.
- **Contrôle d'accès** : accès délégués et révocables par Brow.X (Shopify, Futurlog, Gmail) aux portées minimales ; clé d'IA dédiée avec plafond de dépense ; secrets chiffrés, jamais dans le dépôt ni dans les conversations ; aucun connecteur personnel ni serveur MCP en production.
- **Chiffrement** : en transit (HTTPS) ; au repos : Neon et Anthropic (voir `docs/rgpd/sources.md`), GitHub non trouvé [à confirmer] ; disque du poste local [chiffré : à confirmer].
- **Isolation** : un projet de base par client ; clé unique d'intention d'écriture pour éviter les doublons.
- **Maîtrise du système** : liste fermée d'actions, modèles de messages fixes, seuil de confiance, limites de débit, interrupteur d'arrêt testé, file d'exceptions, jamais de réponse à une réponse automatique ou à une adresse propre.
- **Traçabilité** : journal par cas, récapitulatif quotidien, alerte immédiate sur tout échec d'authentification ou de passage.
- **Procédure de violation** : notification à Brow.X sous 48 heures à compter de la connaissance par l'Agence.
- **Essais** : jeux fictifs ou anonymisés ; aucune écriture externe de test sans accord explicite de Brow.X ; mutations d'abord sur une boutique de développement.

## 6. Historique

| Date | Modification | Par |
| --- | --- | --- |
| 2026-11-06 | création du projet de fiche | [nom] |
| 2026-11-06 | corrections de revue : période couverte, pièces jointes et pièce d'identité, agrégateur, chiffrement, anonymisation | [nom] |
| 2026-11-10 | pièces jointes et pièce d'identité : le Service peut les joindre au ticket Futurlog en mémoire seulement, sans les ouvrir au flux 4, la pièce d'identité n'étant jamais ouverte ; pièce d'identité demandée seulement en cas de colis perdu ou de contestation de livraison (Brow.X, 2026-11-10, point 4) | [nom] |
| 2026-11-15 | lecture par l'IA des pièces que le flux demande (photos du flux 3, attestation signée, pièce d'identité du flux 4 quand elle est demandée), pour vérifier leur présence et leur conformité, puis jointes au ticket Futurlog ; Anthropic destinataire de ces pièces ; remplace « sans les ouvrir » et « le modèle d'IA ne reçoit ni pièce jointe ni pièce d'identité » ; suppression de la pièce d'identité de Gmail inchangée (consigne de Brow.X, transmise par Simon le 2026-11-15) | [nom] |
| 2026-11-16 | lecture par l'IA d'une pièce non demandée (décisions G4 et G6 de Simon : Brow.X porte la conformité), avec une consigne neutre, seulement quand le texte mène à une réponse type de la liste fermée ; la pièce ne décide jamais seule (elle maintient le renvoi à l'équipe ou laisse passer la réponse choisie par le texte) ; remplace « une pièce non demandée par le flux n'est pas lue par l'IA » | [nom] |
| 2026-11-15 | nouvelle fiche « pilotage commercial » (paragraphe 2 bis) : agrégat des ventes au niveau commande et ligne, clés de commande et de cliente hachées (HMAC, `SAV_CLE_HACHAGE`), donnée personnelle pseudonymisée ; conservation proposée, **à valider par Brow.X** | [nom] |
| 2026-11-15 | interrupteur `VENTES_DETAIL` (coupé) : le détail par commande de la fiche « pilotage commercial » n'est pas écrit tant que Brow.X n'a pas validé la finalité ; agrégats du jour et du produit seuls | [nom] |
| 2026-12-04 | interrupteur `VENTES_DETAIL` ouvert : décision de Simon après l'accord de Brow.X, déclaré reçu par Simon (pièce hors dépôt) ; le détail par commande (clés hachées) est écrit | Simon |
| 2026-12-21 | envoi de la facture PDF à la cliente à l'expédition de sa commande (réglage coupé par défaut ; en base : n° de commande, état et identifiants Gmail) ; notes internes de l'équipe sur une demande (texte libre, auteur, date ; durée à fixer avec les dossiers) | [nom] |
| 2027-01-02 | lecture par l'IA de toutes les photos et de tous les PDF lisibles reçus dans une demande, demandés ou non, pièce d'identité comprise, pour un avis montré à l'équipe (`AVIS-PIECES-1225`) ; codes fermés en base, 30 jours ; l'avis ne décide rien ; arrêté par « Lecture des pièces » dans Réglages ; remplace « seulement quand le texte mène à une réponse type » (accord de Brow.X, déclaré reçu par Simon le 2027-01-02, pièce hors dépôt) | Simon |
