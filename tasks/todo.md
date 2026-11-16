# Suivi · Brow.X SAV

## En cours

- [x] 2026-11-16 : diagnostic des 64 demandes laissées à l'équipe (corpus anonymisé, 5 familles, chaque correction contre-vérifiée). 42 étaient justes à laisser ; 7 attendent un modèle de Brow.X (questions avant achat 60, 55, 57, 71 ; produit défectueux, photos 61 ; non-retrait 38 ; accès à une formation 28) ; 2 une politique de partenariat (36, 31) ; 5 incertaines ; 8 sont des défauts de mesure de l'ombre (4 de couverture, 4 de code : seul le 29 pourrait devenir traitable, après un rejeu non prouvé) ; total 64. 0 gain prouvé par le code (toutes les corrections proposées réfutées : elles déplaçaient des chiffres sans servir une cliente). Corrigé : (1) garde T12 `retrait_en_difficulte` (code de retrait absent, colis introuvable ou refusé, déplacement fait : 5 tournures sur 5 menaient à T12 « disponible, récupérez-le »), sans annulation par négation, propre à l'état 70, échecs simples compris (« impossible de retirer », « pas pu récupérer ») ; raison « à regarder par une personne » dans l'onglet Simulé ; aucun dossier ne la porte encore (ombre non recalculée), rien d'observable dans l'application ; `core/route.ts` change la version du routeur, l'ombre se recalcule dans la limite de `OMBRE_MAX` ; (2) anonymiseur et contrôle de fuite : n° de commande au pluriel, à espace de milliers ou en liste (le corpus en gardait deux en clair, fichier supprimé).
- [ ] Défauts de mesure de l'ombre, non corrigés (aucune cliente servie de plus, à faire avant de lire les chiffres d'ombre comme définitifs) : (1) fait le 2026-11-16 : les décisions orphelines du 10/11 sont lues par le fil de la demande dans l'onglet Simulé (test sur base, mutant tué ; Neon en lecture : « pas encore simulée » 16 puis 6) ; (2) rangs d'ombre 2 et suivants : l'unité hérite des pièces anciennes de la cliente (`jobs/ombre-rangs.ts`, hors `fichiersDeVersion`) ; (3) l'ombre lit Futurlog et Shopify au moment du calcul, pas à la date du message.
- [ ] Brow.X, modèles à écrire (seul levier prouvé pour que le service traite plus seul) : questions avant achat, produit défectueux (demande de photos), non-retrait du colis, accès à une formation achetée ; politique des demandes de partenariat. E-mail prêt avec brouillons à corriger : `docs/propositions-brow-x.md` section F (à envoyer par Simon). Ensuite seulement : T13 à T15 branchés avec leurs gardes d'état, en ombre.

- [x] 2026-11-16 : onglet « Simulé » et corrections du dossier 54 (lots L0, L3, L2, L1, revue adverse d'intégration ; commits 6c723cc à 54d9272, non poussés). L0 : en-tête « La cliente a écrit après votre réponse dans Gmail… à vous de répondre » seulement dans « À vous », « avant ma lecture » seulement sans lecture antérieure du fil (en-tête, journal, Aujourd'hui, cartes), « Lecture automatique en échec : à lire », confirmation de « C'est réglé » quand la cliente attend, sujet jamais pris d'une lecture en panne, « Commande retrouvée par l'adresse e-mail ». L3 : onglet « Simulé » non exclusif (64 demandes sur Neon, les quatre onglets inchangés à 24, 40, 0, 0), trois comptes et raisons, nom de la cliente par ligne, « Ce qui manque » sur la carte la plus récente (sa propre raison), « Voir la réponse que le service aurait écrite » en lecture seule derrière `proposition_active` (coupé). L2 : ombre étendue aux fils devenus HUMAIN sans flux réel et rang ouvert (dernier message de la cliente) ; une cible élargie sans réponse Gmail n'écrit rien (`elargies_sans_reponse`, abandon compté après 3 tentatives). L1 : un nouvel essai du lecteur A sur sortie vide, JSON illisible ou hors schéma, compte `echec_classifieur_<A|B>_hors_schema_<champ>` ; change `versionRouteur` (seuls fichiers décisifs : `core/classifieurs.ts`, `jobs/passage.ts`). Preuves : racine 2603, application 1474, tsc 0, base CI 1037 sur 52 fichiers, build Turbopack, parcours Chrome du 54 et de l'onglet.
- [ ] Suites de « Simulé » : (1) Simon, disjoncteur : depuis le nouvel essai, une sortie hors schéma n'entre pas dans « 2 passages consécutifs en échec » (moins sensible, `docs/application.md`) ; (2) après le push, relire sur Neon les simulations du 54 (rang ouvert) et le compte `elargies_sans_reponse` ; (3) le 54 reste laissé à l'équipe : aucun modèle Brow.X pour un colis DPD retourné (question Brow.X : remboursement ou renvoi) ; (4) intention « remboursement » (garde santé d'abord, mesure sur fixtures) ; (5) relance J+4/5 ; (6) rapprocher un n° de suivi cité ; (7) fait : fixtures de `avis-action.spec.ts` et du test L0 de `store/revue-simulations.test.ts` réécrites dans la forme de production (simulation sur la première décision de son fil, avec réponse) ; (8) test de performance Gmail instable sous forte charge (passe seul, 40 sur 40).

- [x] 2026-11-16 : refonte « Mes chiffres » (vague 2) fusionnée sur main : index /business et pages ventes, produits (et fiche), clientèle, SAV, relances ; sélecteur de période sans JS (8 périodes, perso, M-1, N-1, autre période), Actualiser, exports CSV, docs (`mode-emploi.md` §9 et §10, `ux-equipe.md` §3.6, `application.md`, `design.md`). Interrupteur `VENTES_DETAIL` (seul « oui » ouvre, coupé par défaut, absent de `passage.yml` et de Vercel) : sans lui, aucune commande pseudonymisée n'est écrite et les pages disent « en attente de validation par Brow.X » au lieu d'un 0. Le remplissage historique lancé à tort le 2026-11-15 a été purgé de Neon (1 846 commandes, 8 424 lignes ; agrégats gardés).
- [ ] Brow.X : valider la finalité « pilotage commercial » (clé client hachée, registre `docs/rgpd/registre-traitement.md`), et dire si une relance de panier abandonné existe déjà. Ensuite seulement : `VENTES_DETAIL=oui` (Vercel et pas Ventes et Maturité de `passage.yml`), remplissage `--detail` puis `--verifier`. Un trou de détail (ouvert puis coupé) fait dire « absent » aux pages jusqu'au recalcul (`--reecrire`).
- [x] 2026-11-16 : Neon, agrégats seuls (détail coupé, 0 commande relue après) : `jobs/ventes.ts --rattrapage 61` (61 jours) puis `ventes-histo --reecrire` du 2026-09-16, pour remplir les montants par produit, remises et coûts (colonnes 0035). Marge globale lue sur ces colonnes, sans exiger le détail par commande (décision prise en session, comme la marge par produit ; 86 225 € et 61 % égaux au SQL). « Aurait traité seul » : non mesuré tant que l'ombre (depuis le 2026-11-15) ne couvre pas toute la période.
- [x] 2026-11-16 : Mes chiffres, relecture des docs contre le code : « L'aurait traitée seule », ses heures, sa projection et le CSV disent « non mesuré » sans simulation sur toute la période ; avertissement « an dernier » chiffré quand l'évolution est mesurable (`phraseCroissance`, Ventes et Produits) ; marge d'une plage incomplète ou vide : « chiffres incomplets ». Tests et 4 mutants tués ; docs alignées. Choix d'interface à revoir si besoin : sur Ventes « an dernier », la phrase de croissance figure deux fois (sous le sélecteur et au-dessus des mois).
- [x] 2026-11-16 : vague de livraison (audit des écarts en 5 lentilles, 20 écarts « faisables seuls » contre-vérifiés). Fait : pages d'erreur `(app)/error.tsx` et `global-error.tsx` (Réessayer par `retry`, jamais le message), 404 selon le rôle, titre « Clientes » au chargement ; fiche cliente : dernier message et réclamation Futurlog de chaque demande (tous statuts) ; page commande : réclamation de cette commande seulement, fil d'Ariane Clientes > cliente ; carnet : lien « À vous de répondre, par cliente » ; test de dérive de `.env.example` ; `tsconfig.json` racine et `tsc` du service en CI ; tests sur base Postgres jetable en CI (`scripts/tests-base-ci.sh`, plancher par fichier, total 1014) ; runbook `docs/exploitation.md` (250 phrases vérifiées, 16 écarts corrigés) ; build Turbopack vérifié sur un checkout propre installé comme Vercel. Vue équipe vérifiée dans Chrome (second serveur sur 3192 avec `ADRESSES_ADMIN` vide).
- [x] 2026-11-16 : CI de `ad48a31` verte sur GitHub (run 43856635168) : application 1435 tests, racine 2593, tsc racine et application, tests sur base Postgres du service : 51 fichiers, 1014 passés (plancher 1014), contrats 54.
- [ ] Suites de la vague de livraison, non faites : (fait le 2026-11-16 : les 161 erreurs de types des `*.test.ts` sont corrigées sans toucher une assertion, tsconfig inclut les tests) ; page d'erreur rendue le 2026-11-16 sur une vraie erreur (vue équipe, base absente : /dossiers affiche « Cette page n'a pas pu s'afficher », Réessayer, Revenir à l'accueil, référence, aucun texte technique ; Mes chiffres se dégrade en phrase) ; aucune réclamation en base réelle pour voir son rendu ; bouton « Ouvrir dans Gmail » retiré (règle « aucun identifiant Gmail dans la page » : une route serveur de redirection serait la voie) ; écartés car règle de routeur, migration ou décision : R15 a (rebond de nos envois, ombre d'abord), audit de dérive (après ouverture), mesure d'adoption des propositions IA (migration), alerte « accès coupé » (contrainte CHECK, migration), « Cindy s'en occupe » (à confirmer avec l'équipe), garde des mots en CI (le fournisseur `dev` n'existe pas en production : il faudrait `next dev`).
- [ ] Mes chiffres, à arbitrer par Simon : 4 minutes par demande pour le temps récupéré ; variante de la phrase d'en-tête SAV quand le service a répondu (§K.7.1) ; propriété de `application/.env.example` laissée au lot GARDE.
- [x] 2026-11-16 : Mes chiffres à 390 px sur les données réelles : HTML serveur des 7 vues (index, ventes, ventes « an dernier », produits, clientèle, SAV, relances) rendu dans une iframe `srcdoc` de 390 px avec les feuilles de style, 0 débordement horizontal, cartes sur deux colonnes (rendu sans JS ; la fenêtre Chrome ne se redimensionne pas).
- [ ] Vercel : aucun lien `.vercel` ni statut de déploiement sur les commits de main (vérifié le 2026-11-16) ; projet, variables (`VENTES_DETAIL` absente attendue) et déploiement restent à la mise en service de Simon (`docs/livrables-et-jalons.md` §6).
- [x] 2026-11-15 : piste texte, pièce non demandée : A et B lisent le texte (jamais la pièce ni son nom, fil entier, citation et objet « Re: » compris), décision inchangée `piece_jointe_inattendue`, sous-raison `texte_<motif>`, ligne « Le texte parle de : … » (`docs/routage.md` R2.2, 3 ter). Arbitrages tranchés : A et B appelés pour tout fil avec pièce, « Merci » compris ; libellé « Pièce jointe non demandée » partout ; un nom nu n'est retiré qu'avec une extension et 3 caractères au moins.
- [ ] Piste texte, avant la mesure d'ombre : (1) rejouer l'ancienne version contre elle-même pour chiffrer le bruit de A et B, puis `compare-versions.ts` selon le critère de `docs/routage.md` ; (4) Outlook et iOS Mail (formes de nom en ligne) non confirmés.
- [x] 2026-11-15 : piste texte, points (2) et (3) du suivi précédent. (2) sous-raison du texte par simulation : colonne `simulations.texte_inattendu` (migration 0034, nullable, contrainte : jamais remplie hors du motif `piece_jointe_inattendue`), écrite par `jobs/ombre-humain.ts`, comparée à la réponse de l'équipe par `ecartTexteDe` (`store/ecarts.ts`) dans le rapport de `scripts/juge-concordance.ts`, verdicts des autres fils inchangés. (3) `lire_fil` retire les noms de pièces du fil (objet et texte) comme `texteClassifieur`. Tests rouges puis verts, mutants tués. **Migration 0034 non appliquée sur Neon (appliquée depuis : Neon a les 36 migrations jusqu'à 0035, relu le 2026-11-16).** CONTRAINTE D'ORDRE : appliquer 0034 sur Neon AVANT de pousser `main` (et avant tout déploiement Vercel de `main`). Raison : le code lit et écrit `simulations.texte_inattendu` sans condition (`lireCartes` de `store/revue-simulations.ts`, `requeteLignesJuge`, `ecrireSimulation`) ; sans la colonne, les cartes « Le service aurait… » de la page dossier (mise en service), son export et le script du juge échouent (colonne inexistante, prouvé sur base jetable). Fusionner revient aussi à appliquer : `jobs/passage.ts` appelle `appliquerMigrations` à son premier créneau après le push, donc 0034 serait appliquée seule ; sinon, accepter une fenêtre sans cartes ni avis jusqu'au prochain passage. La mesure ne porte que les simulations calculées après 0034 (version de l'ombre inchangée : les lignes déjà écrites restent à `null`, comptées « non mesurées » par le rapport du juge).
- [x] 2026-11-15 : lot ventes et produits, agrégat quotidien (migration 0033, `jobs/ventes.ts`, `store/ventes*.ts`, page Mes chiffres, Aujourd'hui et agent via `lireVentesEquipe`). Tests rouges puis verts, mutants tués, docs alignées (`architecture.md` §12, `application.md`, `ux-equipe.md` §3.6, `capacites-sav.md` §5, `mode-emploi.md` §9).
- [x] 2026-11-15 : ventes, sonde Shopify en lecture seule (seau 2 000 points, `read_all_orders` accordée, 84 remboursées et 2 annulées lues, hypothèse `updatedAt` confirmée), migration 0033 sur Neon, rattrapage 61 jours (9 009 lignes, 370 produits), page Mes chiffres et Aujourd'hui vérifiées dans Chrome.
- [x] 2026-11-15 : ventes fusionné sur main (0033 sans conflit d'idx). Le cron GitHub tourne encore sur l'ancien code tant que main n'est pas poussé (décision de Simon).
- [ ] Ventes, suites de la contre-revue : (1) `read_all_orders` est une précondition (sortie 1 sans elle) ; (2) une commande supprimée n'est vue qu'au recalcul de son jour : prévoir, si l'exactitude l'exige, un rattrapage hebdomadaire planifié (`--rattrapage 30`) ; (3) relancer la sonde (échantillon refait, tri par création) avant la mise en service.
- [ ] Ventes : parcours UI capturé le 2026-11-15 ; reste (page Next non lancée, authentification) ; les chiffres vont jusqu'à la veille du dernier calcul (week-end et lundi avant 11 h : jusqu'au jeudi), et les trois écrans le disent.

- [x] 2026-10-28 : Gmail opérationnel. Refresh token obtenu pour `info@browxprofessionnel.com` (portée `gmail.modify` seule, rafraîchissement testé, lecture réelle réussie). Constats : cette boîte reçoit les e-mails du formulaire (expéditeur shopify.com, objet « Nouveau message de client le … », variantes it/es/en), étiquettes existantes dont `Futurlog` et `COLIS À PROBLEME`, plus de 1 500 messages reçus en 90 jours (tous types). Format du formulaire et catégories relevés le 2026-10-28 (`formulaire-contact.md`).
- [x] 2026-10-29 : droits Futurlog ouverts et vérifiés (toutes les méthodes passent, `docs/capacites-sav.md` §6). `CreateSupportRequest` et `ReplySupportRequest` confirmées par le ticket de test 105169 (à faire clôturer par Futurlog). Clé Claude valide (organisation à confirmer).
- [ ] Source de suivi : Futurlog donne les états transporteur (`docs/capacites-sav.md` §1) ; 17TRACK seulement en repli. Vérifier Simple Invoice (avoir automatique).
- [x] 2026-10-29 : réexpédition (erreur de produit) : Brow.X crée la commande de remplacement dans Shopify, après validation humaine des preuves (`flux-erreur-produit.md` §3).
- [x] 2026-10-29 : horaires Futurlog : préparation de 21 h la veille à 15 h, enlèvement après 16 h. Règle d'annulation selon l'état Futurlog notée (`capacites-sav.md`).
- [ ] Mesurer la correspondance des états d'annulation de Brow.X avec `GetStates` (« préparée » sans colis « Colisé » existe-t-il dans l'API ?) avant de coder la règle.
- [x] 2026-10-29 : le ticket Futurlog (erreur de produit) part dès la validation humaine des preuves, sans seconde action (Simon).

- [ ] Simon : demander à Brow.X un accord écrit pour une étude de cas publique (`docs/etude-de-cas-et-certification.md` §3).
- [ ] Simon : poser les 4 questions au programme partenaires et vérifier les prérequis de l'examen sur la page officielle.

- [x] Exécution confirmée par Simon (2026-11-10) : dépôt GitHub privé `virtuoseweb/browx-sav` (Actions, 14 secrets posés ; privé et non
  public : journaux lisibles par tous et planification coupée après 60 jours sans activité sur un dépôt public), Neon projet dédié
  `browx-sav` (Francfort, base `sav`), distinct de Waimia OS. Accord de traitement : signé à la livraison (Simon, 2026-11-10), Brow.X
  a donné les accès.
- [x] Page contact lue et e-mails réels du formulaire analysés (`formulaire-contact.md`).

- [ ] Poser les questions de `docs/00-cadrage.md` à Brow.X (priorité : droits support de la clé Futurlog, seuil colis immobile, politique « perdu », file d'exceptions).
- [x] Accès renseignés dans `.env` : Gmail info@ (envoi compris), utilisateur API Futurlog dédié info@, clé Claude, Shopify, Neon.

- [x] Livraison sous forme d'application (Simon, 2026-11-11 ; construite le 2026-11-12, mise en service ci-dessous) : tableau de bord qui centralise Gmail, Futurlog et Shopify (la fiche
  client Shopify tient lieu de CRM) ; lancer en manuel ou configurer l'automatique depuis l'app, par flux : horaires, textes, scénarios ;
  voir chaque e-mail reçu, son tri et sa classification par les classifieurs, et l'orchestration du support en direct. Conception :
  `docs/application.md`. Les briques de service (envoi réel, ticket F1 automatique, disjoncteur, récapitulatif) en sont le socle.
- [ ] Application, phase 3 : limites de la phase 1 (revue du 2026-11-11), chacune figée par un test de `jobs/passage.test.ts`.
  - [x] C14 (lot 3, 2026-11-11) : plafond d'envois sur les envois RÉELS (envoyés ou ambigus), T1 d'abord, brouillons exclus ; il vit dans
    `jobs/actions.ts` (`executerDus`), `plafondParPassage` reste null pour le routeur. Prouvé par `jobs/actions.test.ts` (plafond, T1 d'abord, refus sûr non compté).
  - [x] C11 et seconde T9 (`modeleDejaEnvoye`) : nos Message-ID (envois prevu, envoye, ambigu) ou l'id Gmail rendu reconnaissent notre envoi,
    le fil n'est plus HUMAIN (`jobs/entree.ts`, `estNotreEnvoi`) ; tests de règle réelle dans `jobs/passage.test.ts`, chemin complet dans `jobs/actions.test.ts`.
    Reste à vérifier avec une vraie boîte que Gmail conserve notre Message-ID (`docs/routage.md` §10 question 16) ; la reconnaissance par id Gmail couvre le cas inverse.
  - [x] Table code de message → flux (`fluxDeDecision`, `docs/application.md` §2 phase 3) : T6 et T9 (route `modele_brow_x`) rangés par leur code,
    T6 au flux 4, T9 sous la clef `precision` (décision de Simon, 2026-11-11).
  - [ ] R15 a, `ticketF1Ouvert` → urgente : `rebondNotreEnvoi` figé à false jusqu'à la reconnaissance des rebonds de nos envois.
- [x] Application, phase 4 (lot 4, 2026-11-11) : table `alertes` (0006), disjoncteur automatique et CLI (`jobs/disjoncteur.ts`), veille (`jobs/veille.ts`),
  récapitulatif (`jobs/recapitulatif.ts`), `.github/workflows/veille.yml`, courrier interne par `jobs/actions.ts` seul. Conception et limites : `docs/application.md` phase 4.
  - [x] Migrations 0004 à 0008 jouées sur la branche Neon d'essai (2026-11-11) : `store/migrer.ts` rc 0, passage 11 en ombre rc 0 (3 décisions, 3 dossiers
    rattachés, aucune ligne `envois` ni `tickets`), `jobs/veille.ts` et `jobs/recapitulatif.ts` rc 0 (alertes coupées). Jamais exécutées sur Postgres :
    les requêtes du seul mode envoi (`requeteEnvoisDus`, `requeteDecision`, réconciliation), à jouer au premier passage en envoi.
  - [ ] Simon : plancher d'échantillon des seuils du disjoncteur (aujourd'hui aucun : 2 preuves invalides sur 30 décisions ouvrent tous les flux).
  - [ ] Simon : alertes envoyées aussi sous un passage en ombre (oui aujourd'hui, si `alertes_actives` = oui) ; âge maximal d'envoi d'une alerte (2 jours) ; panne passagère du classifieur comptée comme échec API.
  - [ ] Récapitulatif (`jobs/recapitulatif.ts`) : exécution retardée par GitHub au-delà de 18 h (Paris) = « hors heure », rc 0, aucune ligne en base ni alerte ; la veille
    (16 h à 17 h) a 40 min de marge et rien ne la surveille. Élargir la plage exige un marqueur du jour en base (sinon les deux crons de 15 h 45 et
    16 h 45 UTC enverraient chacun un récapitulatif) : non fait, décision de Simon (marge, marqueur, ou contrôle indépendant du planificateur).
  - [ ] Disjoncteur : le ticket F1 Futurlog se crée à la décision (`apresDecision`), donc avant le contrôle d'avant les envois dus (ses réglages relisent l'état précédent) ; un contrôle par décision, ou le contrôle avant `executerPassage`, reste à décider. Alertes `controle_en_echec` sans dédoublonnage (une par passage en échec). Aucun `tsc` dans le dépôt : l'interface `DepotDisjoncteur` n'est vérifiée que par les tests.
  - [ ] Simon : rouvrir un seul flux (`--fermer N`) tant que le critère global tient sur ses 3 jours le fait se rouvrir au contrôle suivant ; seul `--fermer tous` repart de zéro (2026-11-11, fenêtre par flux).
  - [ ] Contrôle de 11 h 20 (deux crons de plus) : un passage de 11 h manqué n'est vu aujourd'hui qu'à 16 h 20 ; contrôle indépendant du planificateur GitHub (`docs/routage.md` question 27).
- [x] Application, phase 4 bis (lot 5, 2026-11-11) : dossiers (0008, `store/dossiers.ts`), rattachement par le passage hors rejeu, vue client en lecture
  (`store/vue-client.ts`). Règle, clôture à 30 jours et limites : `docs/application.md` phase 4 bis. À trancher par Simon : 30 jours, dossiers sans
  commande, reprise d'un fil après clôture, R11 f entre deux demandeurs, `doublon_non_authentifie` rattaché à l'élu. Rattachement joué sur la branche Neon d'essai (passage 11) ; l'ordre « non clos, dernier message, id » de `requeteDecision` ('fil') n'est testé que sur son texte (mode envoi seulement). Clôture par état CLOS : sans producteur tant que `CLOS_ACTIF` vaut false (l'état AUTO, lui, vient de `entree.fil.etat`).
- [ ] Cron GitHub du passage jamais déclenché (2026-11-11) : aucun run `schedule` depuis la création de `passage.yml` (15 h 07 UTC le 10, 9 h 07 et
  10 h 07 UTC le 11), workflow actif, sur la branche par défaut. Passage 10 lancé à la main en ombre à 12 h 38 : réussi, migrations 0002 à 0008
  appliquées en production, 16 décisions, 16 dossiers, aucune ligne `envois` ni `tickets`. Relire le cron de 16 h ; sinon déclencheur externe
  (`workflow_dispatch` par API, jeton limité au dépôt), qui rendrait aussi la veille indépendante (question 27).
  - [x] Choix de Simon : déclencheur externe. Mode `planifie` du workflow (vaut le cron) et `tache` de la veille (2026-11-11).
  - [x] Jeton GitHub à grain fin (Actions en écriture, dépôt seul) et trois tâches cron-job.org actives : Passage 11 h 07 et 16 h 07,
    Veille 16 h 20, Récapitulatif 17 h 45, du lundi au vendredi, Europe/Paris. Test de chacune : 204, run arrivé, bon job, « hors heure » (2026-11-11).
  - [x] Premier passage planifié relu (11/11) : passage 13 lancé par cron-job.org à 16 h 07 min 28 s, réussi, ombre, 8 fils, 7 décisions (toutes en exception), aucun envoi ni ticket ; veille de 16 h 20 : aucun passage manquant. Le cron GitHub ne s'est toujours pas déclenché.
  - [ ] Avant le 10/03/2028 : l'en-tête `X-GitHub-Api-Version: 2022-11-28` des trois tâches est déprécié, le mettre à jour.
- [x] Application, phases 5 à 7 (2026-11-12, `application/`, Next 16) : lot 0 (paquet séparé, connexion Google à liste blanche), L1 lecture
  (tableau de bord, file, exceptions, passages, alertes), L2 vue client (recherche par empreinte, fiche, dossier, commande ; Gmail et Shopify
  en direct), L3 commandes (réglages au sens de sûreté, admin pour tout ce qui peut faire partir un envoi, journal, lancement d'un passage ;
  état Futurlog gardé par le passage, 0012), L4a canvas généré du routeur (test de couverture), L5a modèles versionnés (0013). Revue et reprise
  par lot ; intégration Neon 18/18 et deux passages en ombre sur la branche jetable ; CI 1697/1697.
- [x] Application L6, envoi manuel (Simon, 2026-11-12 : par le prochain passage) : texte gardé dans un brouillon Gmail de la boîte (jamais en base),
  intention `envois_manuels` (0014), envoyé par jobs/actions.ts avec les contrôles des envois, passage `manuels` lancé par l'application (ne décide
  aucun fil), réglage `envoi_manuel_actif` (coupé par défaut, admin pour l'ouvrir). Revue en trois lentilles puis deux, reprises ; intégration Postgres
  14/14, parcours UI sur base jetable. Non rejoué sur Gmail réel (accord de Simon requis pour un envoi de test).
- [x] Application, lots du 2026-11-12 (décisions de Simon « tu tranches », appliquées) :
  - L7a : bouton « Lancer le passage maintenant » = mode en vigueur (`courant`, plus de passage ombre ou brouillon qui consommerait les fils) ;
    « Relancer le flux » d'un fil (mode `fil`, admin, jamais deux réponses) ; envoi manuel `ambigu` bloquant, levée admin journalisée ;
    péremption de 3 jours gardée.
  - L7b : CRM sur les clients Shopify (liste, recherche en POST, fiche, toutes les adresses d'un client réunies), cache des jetons.
  - L8a et L8b : design (barre d'état du service, menu groupé, mobile plein écran, libellés français), dossier lu comme une conversation.
  - L9 : campagnes SAV sur une sélection de dossiers (message ou relance, 50 au plus, chacune dans son fil, admin) ; Marketing §3 ter non construit.
  - L10 : rapport de passage sur les modèles effectifs. L11 : exception « traitée » (dérivée ou marquée, migration 0016), alerte acquittée.
  - Préparation Vercel (`application/vercel.json`, modèles tracés), horaires fixés (11 h 07, 16 h 07), mode d'emploi `docs/mode-emploi.md`.
- [ ] Simon, mise en service (`docs/livrables-et-jalons.md` §6, dans l'ordre) : client OAuth Google de l'application ; projet Vercel et variables ;
  envoi de test (accord requis) ; ouverture de l'envoi flux par flux ; accord de traitement (texte chiffré des messages) ; suppression de la
  branche Neon `essai-ecriture-20261111` ; remise à Brow.X avec le mode d'emploi.
- [ ] Lecture incrémentale : `deja_decide_sans_lecture` jamais observé en production (passages 14 et 15 : 0) ; 18 fils portent un historyId.
  Aucun fil relisté inchangé depuis : à relire sur quelques passages avant de conclure.
- [x] Application, décisions de Simon (2026-11-11) : stockage des messages réglable, fluidité, actions CRM, module « Marketing et pilotage » en option (`docs/application.md` §3 et §3 ter).
- [x] Routeur, doublons (Simon, 2026-11-11), fait sur la branche `doublons-lecture` : second fil (même demandeur, même commande ou sans n°, même
  intention) avant l'envoi du premier : `doublon_rattache` au dossier du premier, sans réponse ni exception (compte `doublon_planifie_rattache`) ;
  garde-fous de mise en œuvre : expéditeur authentifié, aucun signal, famille étrangère ni urgence R9, ligne non T9, pas de n° apporté à une T6 ;
  relance après envoi limitée à la même commande (autre commande = nouveau dossier), prouvée sur Postgres réel (branche jetable, rouge sur l'ancien
  code). L'ombre ne produit ni ligne `planifie` ni envoi parti : ces règles ne s'y observent pas ; mesurées au passage en mode envoi (Simon, 2026-11-11).
- [ ] Couverture : passage 13 (16 h 07), 7 décisions sur 7 en exception (4 fils humains, facture, autre SAV, n° divergent). Objectif de Simon :
  100 % des demandes traitées ; prioriser les intentions hors des 4 flux (M1 : `autre_sav` 22 à 27 %, `point_relais` 8 à 11 %, `modification` 9 à 11 %).
- [x] Lecture incrémentale (1), Simon 2026-11-11 : `fils.history_id` (migration 0011) garde le historyId de la dernière lecture complète
  (`threads.get`) ; un fil listé avec le même historyId et déjà décidé n'est plus lu (compte `deja_decide_sans_lecture`, hors plafond) ; tout
  changement (message, réponse de l'équipe, notre envoi) le fait relire ; aucun historyId écrit sur un échec ou un report. Aller-retour prouvé sur Postgres réel.
- [ ] Lecture approfondie (2) : sur un doute (A ≠ B, précision requise), un troisième appel lit le fil complet, nos réponses comprises, avant T9 ou
  l'exception ; mesuré d'abord en ombre (exceptions évitées, coût), comme toute règle qui décide.
- [x] Revue ciblée du chemin d'écriture (2026-11-11) : 6 lentilles, 3 réfutateurs par constat, 13 constats confirmés ; 9 bugs corrigés (08e45cf), décisions de Simon appliquées (89d5247), 2 contrôles et 330 mutants sur copie ; intégration sur branche Neon jetable : migrations 0009 et 0010, 17 scénarios d'écriture réels sur Postgres (faux Gmail et Futurlog), veille et récapitulatif. Sur `main`, CI 1530 réussis.
- [x] Décisions de Simon (2026-11-11, revue du chemin d'écriture), appliquées (89d5247) :
  - 429 de Gmail à l'envoi (rien n'est parti) : attente de quota (Retry-After, sinon 61 s) et nouvel essai dans le même passage, comme les lectures ;
    toujours refusé : le passage arrête ses envois, les lignes restent `planifie` (la table `envois` est la file) et repartent au passage suivant ; alerte si une ligne attend plus d'un jour ouvré.
  - Application, vue client (Simon) : un même client vu comme dans un CRM, tous ses dossiers et commandes réunis ; relier aussi deux adresses d'un même client par le client Shopify de la commande (phase 5).
  - Objectif : traiter 100 % des demandes (≈ 40 par jour selon Brow.X), pas 10. Plafond par passage = frein d'urgence à 60 (`PLAFOND_ENVOIS_DEFAUT`) ; la sûreté vient du disjoncteur.
  - Doublon (même demandeur, même commande) : un envoi `planifie` compte déjà, une seule réponse ; deux commandes restent deux dossiers.
  - Fil qui bouge avant l'envoi : réponse automatique ignorée (l'envoi part), rebond = annulation et exception, vrai message client = annulation, traité au passage suivant.
- [x] 429 de Gmail tranché par Simon (ci-dessus). Péremption à 3 jours tranchée le 2026-11-12 (gardée). Restent ouverts : exception au 3e report ; C9 (état de commande relu à l'envoi) non fait.
- [x] Test de performance « 500 Ko de HTML » (`connectors/gmail.test.ts`) : échec en CI (211 ms) sur 066e40d ; meilleur de 3 mesures (2026-11-11).
- [x] Test instable `connectors/gmail.test.ts:583` rendu déterministe (4045bdc), 60 exécutions sans échec. Le test de performance « 500 Ko » échoue encore sous forte charge de la machine (charge 44) : sans effet en CI.

- [x] Expérience équipe (`docs/ux-equipe.md`, lots U0 à U8) : U0 à U8, P1 (agent sur la barre et Aujourd'hui), D1 (enquête IA-4 et agent
  sur la page d'une demande), E1 (réponse tapée dans Gmail hors de « À vous de répondre », migration 0021) et IA-5 (proposition de réponse
  en ombre, coupée par défaut, migration 0022) fusionnés après contre-revue (2026-11-13, main 17882c3) ; migrations 0021 et 0022 appliquées sur Neon.
- [ ] À confirmer sur plusieurs jours (observée au passage réel 17 du 2026-11-13 : 163 fils `in:sent` listés, 10 relus, 15 auteurs relevés, 7 réponses humaines vérifiées par en-têtes) : association des fils `in:inbox` / `in:sent` par la recherche Gmail (relecture E1).
- [ ] Mesure en ombre des réponses types sans aucun point (2026-11-13) : sur 326 décisions réelles, 291 exceptions, 35 sans action, 0 orientée
  vers un modèle envoyé seul (3 T9 renvoyés à l'équipe). Motifs en tête : `fil_humain` 77, `intention_autre_sav_sans_flux` 35,
  `piece_jointe_inattendue` 23, `divergence_ab` 14, `precision_divergente` 13. L'ouverture flux par flux (livrables §6 étape 4) n'a donc
  aucune mesure à lire : analyser pourquoi aucun suivi de colis n'atteint un modèle avant de fixer une date.
  - [x] Cause structurelle : une réponse de l'équipe dans Gmail passe le fil en HUMAIN, et la première décision de 50 fils est déjà `fil_humain`.
    Route d'ombre « première lecture » construite (2026-11-13, `jobs/ombre-humain.ts`, migration 0023 additive : `routes_ombre`, `essais_ombre`),
    contre-revue (7 constats confirmés, corrigés : mesure par version, flux attendus listés, mémoire des tentatives, lot de 1, délai de lecture,
    5 minutes au plus), puis contre-vérification des correctifs (18 défauts confirmés : 16 corrigés avec test et mutant tué, dont tentative par
    cible espacée de 12 h, cibles perdues comptées, version sans les modes, débit par version, délai depuis la réponse, verrou propre à l'ombre,
    job à part non lancé après annulation ; 2 couverts par construction sans test : citations croisées entre fils d'un lot, retour de version
    A puis B puis A). Workflow non validé par actionlint (absent) : à relire au premier run planifié (deux jobs, migration 0023, ombre `coupe`).
    Interrupteur `ombre_humain_active` absent, donc coupé.
  - [x] Mesure sur branche Neon jetable `ombre-mesure-20261113` (2026-11-13, rattrapage, 48 fils, 78 appels) : 46 exceptions, 2 T9, aucun cas
    résolu seul. 18 demandes sans flux (autre SAV, annulation, facture, point relais, produit défectueux...), 11 gardes, 8 lectures incertaines,
    9 écartés avant l'IA. Les 3 `fil_humain` de l'ombre sont des fils ouverts par l'équipe (vérifié sur Gmail, forme seulement).
  - [x] `ombre_humain_active` = oui sur main (2026-11-13 18 h 40, accord de Simon : option « Route d'ombre ») ; table créée par 0023 au passage
    de lundi 11 h 07.
  - [x] Premier passage en production lancé à la main (`courant`, 2026-11-15, passages 18 et 19) : migration 0023 appliquée, ombre réussie, 6 lignes.
    Coût exact : 0,22 centime par demande classée dans l'ombre (cache lu à plus de 90 %), 0,37 centime sur les deux passages. Juge sur ces 6 lignes :
    4 sur 4 même intention, 2 sans classifieur ; toutes des exceptions (autre SAV, pièce jointe, langue).
  - [ ] Faire tourner l'ombre plusieurs jours (passages planifiés) puis relancer mesure et juge ; jeton GitHub de l'application à fournir (Simon).
  - [x] Coût des classifieurs : jetons par modèle et par nature dans `comptes` (cc9d987) ; estimation 0,4 à 1,3 centime par demande classée,
    1 à 4,5 $ par mois ; à recouper avec la console Anthropic (Simon) et les passages d'ombre. Tarif de lecture du cache de Sonnet corrigé (0,05 x).
  - [x] Juge de concordance aveugle (`scripts/juge-concordance.ts`, 947ab46 puis règle « flux existant » à deux conditions) sur la branche :
    39 comparables, 34 même intention, 3 différentes ; par le processus seul 15 sur 18 (4 sur 7 quand meme_message est vrai) ; les 2 T9 divergent
    (l'équipe a répondu sans demander de précision) ; 8 exceptions où un flux existait (gardes à revoir). Coût du juge 0,16 $ pour 45 lignes.
    Aucun recoupement indépendant (team-label 1 cas, aucun message Futurlog dans ces fils).
  - [ ] Brow.X : trancher les 2 T9 et les 8 gardes ; confirmer T2 (enquête ou suivi) et T6 (précision ou procédure) dans le juge ; qui juge la
    « divergence grave ».
  - [ ] Simon : supprimer la branche jetable `ombre-mesure-20261113` quand le juge aura tourné sur les données de production.
  - [ ] Suivi : dépendance d'ordre des tests (`jobs/main-fil.test.ts` échoue après `jamais-deux-reponses.test.ts` en `--test-concurrency=1`).
- [x] R1 (2026-11-13) : une demande orientée vers une réponse, sans envoi prévu ni réponse depuis, est « À vous de répondre » (sans lire le mode).
- [x] Décision tranchée (2026-11-13, délégation de Simon) : une demande à laquelle l'équipe a répondu directement dans Gmail (dernier message du fil
  envoyé par la boîte SAV, hors envoi du service) sort de « À vous de répondre » sans attendre « C'est réglé » ; elle reste dans les exceptions
  jusqu'au geste. Fait par E1 (fils.dernier_auteur, migration 0021, relecture bornée `in:sent`).

## Ensuite (jalons détaillés dans `docs/livrables-et-jalons.md`)

- [ ] Avant toute mutation Shopify : boutique de développement dans l'organisation Brow.X, vérifier `orderCreate` avec le jeton `client_credentials` et la transmission par Primiweb d'une commande à 0 €.
- [x] 2026-11-06 : M1 mesurée, rapport `eval/reports/m1-volumes.md`. 1829 fils actifs sur 90 jours, 742 gardés (164 formulaires, 578 e-mails), contrôle de fuite à 0 après filet d'anonymisation (4 % des mots masqués en moyenne). Classification Haiku 5.5 (0,07 $) et Sonnet 5.5 (1,05 $), 0 exception, concordance entre les deux 84,9 %.
  Lecture : les 4 flux couvrent ≈ 33 % des fils (suivi 16 à 18 %, erreur de préparation 11 %, livré non reçu 3,5 %, rétractation 2 %). Premier poste : `autre_sav` (22 à 27 %), puis `point_relais` (8 à 11 %), `modification` (9 à 11 %), `hors_perimetre` (8 à 11 %).
  Écarts principaux entre modèles : `hors_perimetre`/`autre_sav` (27), `point_relais`/`modification` (15), `point_relais`/`suivi_colis` (11) : définitions à préciser dans `core/intents.ts` avant l'ombre.
  Volume : 713 fils ouverts dans la fenêtre, ≈ 11 par jour ouvré (médiane 7 par jour calendaire, maximum 19 ; lundi : médiane 10, maximum 16), contre « ≈ 20 tickets/jour » d'`AGENTS.md` (qui compte sans doute aussi les relances). Base du plafond C14 du routage.
  Réponses de l'équipe (1294, agrégats) : 1057 recouvrent moins de 10 % d'un modèle de `templates/`, 6 seulement plus de 50 %. Entre elles, seules 108 forment des groupes de 5 quasi-doublons ou plus (9 groupes, Jaccard des trigrammes ≥ 0,25). L'équipe réécrit donc presque chaque réponse, ou se sert de modèles absents du dépôt. Suite : demander à Brow.X sa bibliothèque de réponses types (elle comblerait aussi les cas A, B, E, G, H du flux 1) ; la concordance avec l'équipe relève de l'étiquetage humain de M2.
  Demandes de précision (Myriam, 2026-11-06 : « les demandes ne sont pas toujours claires » ; question au client pour confirmer le routage : « ça peut être une idée », à tester pour l'améliorer). Mesure par mots-clés sur les premières réponses de l'équipe (approximative) : précision demandée dans 135 fils sur 676 (20 %), photos 101, n° de commande 27 ; 32 % des premières réponses demandent quelque chose. Le désaccord Haiku/Sonnet ne prédit pas ces fils (18,4 % contre 20,2 %) : il signale une frontière floue entre intentions, pas un message flou. Après une demande de précision, 73 % des clients écrivent de nouveau, contre 40 % sinon. Décision de Simon attendue (question de précision ouverte, modèle Brow.X, testée en ombre ?).
  Réserve : « 0 détection après filet » n'est pas « aucune fuite ». Le filet et la barrière partagent les règles de noms ; résidus connus non masqués : un prénom seul en début de phrase, « je suis <nom> » en minuscules.
- [x] 2026-11-06 : routeur déterministe `core/route.ts` (+ `core/route/`), pur, joué sur les 171 scénarios avec annotations A/B figées (`fixtures/routage/classifications.json`). `npm test` : 418 verts, code 0. Revue contradictoire : 29 constats confirmés, corrigés avec un test et un mutant chacun (43 sur 44 tués, le dernier équivalent). Fixtures : `urgente` contenait la règle dans 86 scénarios (déplacé vers `regle`), route d'aujourd'hui `exception` ajoutée aux cinq CLOS (R12 d).
- [ ] Routeur, décisions de Simon : r020 (« ça bloque » = annulation ? « bloque » et « bloquée » sont identiques une fois repliés, r102 attend F1) ; r028 (« je n'ai rien reçu » sans « livré » : T6 ou exception ?) ; r081 (F3 et T8 ensemble, alors que §5.3 T8 les sépare) ; 25 scénarios atteignent leur route par une autre règle que celle citée (`REGLES_DIVERGENTES` dans `core/route.test.ts`) ; message postérieur à une validation humaine (santé, autre n°) non distingué dans l'entrée ; une réponse concaténée au message d'origine peut franchir un veto lexical.
  Suivis du routeur : flux d'un dossier validé déduit de `t4EnvoyeIlYaJours` ; corroboration passée en booléen d'entrée ; liste de mots réels à la place du dictionnaire (question 20) ; schéma d'annotation sans passage par signal, ni `code_postal` ; fil `CLOS` rouvert -> exception (spec muette) ; code postal de la commande supposé égal à celui fourni ; R12 c (citation et signature) non géré ; R2.2 en ombre non traité.
- [ ] Décisions de Simon (2026-11-06) à reporter dans `docs/routage.md` et le routeur **après l'appel du point 9 avec Cindy** : aucune demande laissée à l'équipe sauf remboursement ; T9 dès que le service n'est pas sûr (renverse l'arbitrage 15 : divergence A/B, vetos lexicaux hors santé, menace, injection). Adresse d'équipe : `info@` seule n'est plus acquise (réponse ambiguë de Brow.X, point 15 : R11 b inchangé). Recensement des motifs d'exception (118 avec les motifs dynamiques) : restent humains santé, menace, fil humain, adresse injoignable, remboursement, preuves du flux 3, flux 4 tant que le ticket exige date de livraison et signature ; ≈ 66 % des fils M1 n'ont aucun modèle Brow.X.
  Défauts trouvés par la contre-vérification : (1) la garde santé n'est pas en tête (`intention_*_sans_flux` et `sans_demande_non_close` passent avant, `veto_defaut` masque `veto_sante`, `core/route.ts:129-132, 509-535`) : aujourd'hui sans effet, `urgenceR9` (`core/route.ts:190`) marque la santé urgente sur tout chemin, mais le motif est faux, et la garde devra passer en tête dès qu'une de ces intentions aura un modèle ; (2) aucune intention « remboursement » : un « remboursez-moi » simple tombe en `retractation` (T3 automatique). Pièce d'identité : transmission sans lecture par `CreateSupportRequest` proposée (question 4 de l'e-mail), accord RGPD et proposition A à réécrire si Brow.X accepte.
- [ ] M1, suites : sous-types de `autre_sav` (classification fine, anonymisée) ; 1006 fils `propre_adresse` dont 180 portent le marqueur du formulaire (réponses de l'équipe envoyées dans un fil neuf ?) : rattacher la réponse au formulaire d'origine pour M2 ; rejouer l'extraction avec le parseur corrigé (libellés de catégorie it, es, en ; 48 formulaires sans catégorie).
- [x] Simon / Futurlog : créer un utilisateur API dédié dont l'e-mail est la boîte SAV (`info@`), avec les mêmes droits que `myriam.bendjillali` : les réponses aux tickets partent vers l'e-mail de l'utilisateur API (`browxgroup@gmail.com` aujourd'hui), invisible pour le service.
  État au 2026-10-30 : `.env` utilise le compte de la boîte SAV, la lecture fonctionne. Droits ouverts par Futurlog, mesurés le 2026-11-06 à 10 h 37 (`capacites-sav.md` §6). Fait le 2026-11-13 : les e-mails du ticket 106613 sont arrivés dans la boîte SAV (`futurlog.zendesk.com`, authentifiés, n° de ticket dans le corps ; `docs/capacites-sav.md` §6). Login `info@browxprofessionnel.com-test` : dans `.env`, refusé avec la clé de production, il lui faut sa propre clé.

- [x] 2026-10-28 : sondes en lecture faites (Futurlog `GetShipments` et `GetReturns`, Gmail, Shopify). #15356 : Colis Privé expédié le 12/10, toujours en 40 « Expédiée » le 28/10.
- [ ] Tester l'hypothèse `numColis = suivi + code postal` sur d'autres colis, si la page publique est nécessaire.
- [x] 2026-11-10 : ticket de test Futurlog 106613 (libellé TEST, sur #14967), accord de Simon. Création et relance prouvées ; l'API ne
  ferme ni ne lit un ticket et MyFuturLog ne change pas le statut côté marchand : fermeture demandée dans le fil, toujours « En cours »
  à 19 h 20, non confirmée (le 105169, demandé de même, est fermé par Futurlog depuis le 3 novembre).
- [x] 2026-11-10 : rejeu (passages 6 et 7, brouillons à la boîte SAV puis effacés, `nettoyer --verifier` = 0) et simulation sur commandes
  réelles (un cas par état, message synthétique, vrais classifieurs, sans écriture ; détail dans `data/simulations/`).
  Rapport : `eval/reports/essais-2026-11-10.md`. Passage 8 en ombre sur GitHub Actions réussi, cron planifié actif. Défauts corrigés :
  MJML et conditionnels Outlook composés, libellés traduits du formulaire, TikTok en notification, échelle propre des colis Futurlog
  (35 → 30, 50 → 55), R13 a (Authentication-Results, chaque message de l'unité). Simulation : T1 (fr, es), T7 (CPR, UPS), T3 et F1 rendus
  sans variable vide ; 55, 60 en `historique_insuffisant`, 70 en `point_relais_modele_a_ecrire`, C en T2 bloqué (exception aujourd'hui).
  Limites : le rejeu ne prouve pas le flux 1 (Futurlog est lu aujourd'hui, A2 exige une observation antérieure) ; `comparerEquipe` ne
  donne aucun signal (l'équipe réécrit ses réponses) ; « n° #14371 » dans T7 (question 14).
- [x] 2026-11-11 : la concordance ne compare que les sous-types lus par le routeur (`SOUS_TYPES_LUS` : `portail_en_echec`,
  `article_en_trop`, `colis_vide`), décision de Simon ; avant, 4 divergences sur 44 décisions classées par passage venaient de
  synonymes libres (`produit_manquant` contre `article_manquant`). L'effet est prouvé par les tests (mutants tués). Le rejeu 9 (ombre,
  14 jours, 59 décisions) ne l'isole pas : la base ne garde pas les sous-types de A et B (le « 4 sur 44 » était lui aussi indirect :
  divergences à intention identique), et les classifieurs varient d'un passage à l'autre (`preuve_invalide` 2 → 5, `mixed` 4 → 2).
  Divergences à intention identique 3 → 1 : l'une passe au contrôle des signaux (`signal_colis_recu_sans_contenu`), plausiblement
  grâce au changement ; l'autre tient à un échec du classifieur A, sans rapport. Deux `classification_absente` sans motif connu :
  compte `echec_classifieur_<A|B>_<motif>` ajouté au passage (hors schéma : `_hors_schema_<champ>`, avec un nouvel essai depuis le 2026-11-16).
- [ ] Flux 1 en direct : relire en base les passages planifiés de 11 h et 16 h (ombre) dès qu'un suivi client y est décidé.
- [ ] Rassembler des e-mails passés anonymisés, fixer les critères de mise en service, mesurer (rejeu puis ombre).
- [ ] Construire le service (règles en code, liste fermée d'actions, limites de débit, interrupteur, journal, file d'exceptions), puis autonomie sur le cas C.

## Pour le rendez-vous de livraison (Simon, 2026-10-29)

Décision : les modèles sont utilisés tels que Brow.X les a fournis ; les améliorations sont présentées au rendez-vous, pas appliquées avant.

Réponses de Brow.X du 2026-11-10 (`docs/propositions-brow-x.md` section D) : état de chaque point.

- [x] Modèle rétractation, « deux options » : remplacé par « Les frais de retour dépendent de votre pays : » (accord de Brow.X).
- [ ] Modèle rétractation : rappeler les conditions de la politique publique (produits non ouverts, non utilisés, emballage d'origine).
- [ ] Formulaire de contact : propositions classées dans `docs/formulaire-contact.md`.
- [ ] Erreur de produit, attestation : Brow.X demande de remplacer le formulaire GLS par « le modèle en pièce jointe » et joint une
  « attestation sur l'honneur de non détention des produits » (`docs/sources/brow-x/`). Rattachement à confirmer à l'appel (fiche,
  question 3) ; T4 reste bloqué (et question 19, R10).
- [ ] Erreur de produit, e-mail n° 1 : délai « 24-48h après réception » (Brow.X) ; phrase à faire valider (fiche, question 6). Pièce
  d'identité : la politique publique la demande, le modèle non ; la signature du PDF doit ressembler à celle de la carte d'identité.
- [x] Signature unique « L'équipe Brow.X Professionnel » dans tous les modèles, Futurlog compris.
- [ ] Erreur de produit, cas #15325 : Futurlog a bien enregistré 1 × `LL1274980` (lot de 50) dans le colis ; si la cliente a reçu une
  pièce seule, l'écart vient du stock ou du picking, pas de la commande. Le demander à Futurlog (procédure, étape 4).
- [x] E-mail B du flux livré non reçu, « canal sécurisé » : l'e-mail est le canal (Simon, 2026-11-06 ; Brow.X, point 4). Les pièces
  sont jointes au ticket Futurlog (lues par l'IA en mémoire depuis la consigne du 2026-11-15, `core/lecture-pieces.ts`) ; pièce d'identité seulement pour colis perdu ou contestation de livraison.
- [ ] Lecture des pièces par l'IA (R2.2) : dormante. Seules les pièces demandées par le flux sont lues (registre, accord de sous-traitance),
  or `JUSTIFICATIFS_DEMANDES` et `ATTESTATION_ATTENDUE` ne sont pas alimentés (`jobs/entree.ts`, `etatApresEnvoi`) : les 28 simulations
  `piece_jointe_inattendue` (premier message) ne bougent pas. Décision de Simon (routage.md question 42) : alimenter ces états, ou faire
  réécrire le registre et l'accord pour lire au premier message. Version « premier message » du lot : sauvegarde hors dépôt à archiver par
  l'orchestrateur (chemin dans le rapport du lot).
- [ ] Lecture des pièces : le chemin `decide` du passage (`routerAvecPieces`) et le budget partagé de l'ombre (plafond de 10 par exécution,
  arrêt sur erreur fatale) n'ont aucun test de bout en bout tant que les états d'attente ne sont pas alimentés (mesurés une fois par mutant
  temporaire le 2026-11-15 : 10 appels au lieu de 100, une erreur de clé = 1 appel puis échec). Écrire ces tests avec l'alimentation des états.
- [ ] Branche `pieces-ia` : fusionner main (62195e2 corrige `jobs/ombre-humain.test.ts` « a + h + g », rouge sur la branche), puis rejouer ce
  fichier sur base jetable ; juger le lot par `git diff $(git merge-base main HEAD)`.
- [ ] Livré non reçu, formulaire DPD : adresse de retour vide, pas de réponse de Brow.X ; T7 pour DPD part en exception
  `attestation_dpd_incomplete` en attendant.
- [x] Langues (Simon, 2026-11-10) : fr, en, es, it, de compris, réponse toujours en français avec les modèles de Brow.X ; autre langue en
  exception. Vetos et signaux traduits (`core/route/lexique-*.ts`) ; preuves exigées pour agir restées françaises (exceptions plus
  fréquentes au début pour les messages étrangers, à mesurer en ombre). Deux revues adversariales (25 puis 26 constats). Rejeu de la seconde
  contre le code (2026-11-10) : 21 corrigés, 2 partiels, 3 limites assumées. Limites : réponse d'un ou deux mots dans une langue hors
  liste dans un fil d'attente (« Iptal 15400 » donne T7) ; variantes des signaux de R8 (« phoned the courier », « parcel locker »,
  « two orders » donnent T7) ; « but » et « Auch » envoient en exception une réponse française, et la signature « Bruch » un faux
  défaut (sens sûr). Liste italienne du détecteur élargie au rejeu (« La scatola era vuota » sortait « incertaine »). `npm test` : 723 verts. Le
  lexique reste un filet (le français a les mêmes trous de formulation, « je suis allée à l'hôpital »), la preuve viendra du mode ombre.
- [x] Remboursements, rétractation (Simon, 2026-11-10) : politique de Brow.X appliquée telle quelle (frais initiaux non remboursés), Brow.X
  porte le risque ; question au juriste retirée.
- [x] Livré non reçu en point relais Mondial Relay : pas de version point relais de l'e-mail B ; Brow.X veut un ticket Futurlog de
  réclamation Mondial Relay. Exception `livre_non_recu_mondial_relay` tant que le point 9 n'est pas tranché.
- [x] E-mail B, « Nous vous tiendrons informée » : remplacé par « Nous revenons vers vous dès que nous avons du nouveau. ». T7 débloqué
  (après ombre), hors Mondial Relay et DPD. T2 reste bloqué (« rester informée », non couvert).
- [ ] Preuve de livraison du ticket F3 (flux 4 et Mondial Relay) : d'abord la question 2 de l'appel (Futurlog retrouve-t-il la preuve
  lui-même ?). Sinon, lecteur du `TrackingUrl` (Playwright, analyseur par transporteur, contrôles en code), après vérification des
  conditions d'utilisation et une sonde de ≈ 20 colis (`capacites-sav.md` §3, point 8).
- [ ] Appel avec Cindy (avant midi en semaine) : fiche en section E de `docs/propositions-brow-x.md` (point 9, attestation, adresses,
  textes manquants, facture, lien de suivi, week-end, DPD). Facture : piste Simple Invoice (ligne 7).

## Fait

- [x] 2026-10-28 : app Shopify passée en `sav-complet-v3` (accord de Simon) : 11 portées accordées et vérifiées dans le jeton, relecture de #15356 réussie. `read_legal_policies` retirée (permission « Policies » absente du compte staff).
- [x] 2026-10-28 : Shopify opérationnel. App « Brow.X SAV » créée dans le Dev Dashboard de l'organisation Brow.X (version `brow-x-sav-1`, portée `read_orders` seule, non intégrée à l'admin), installée sur `08c87b-80`. Identifiants dans `.env`. Échange client_credentials testé (jeton valable 24 h, à renouveler par le service), lecture réelle de #15356 réussie (statuts, e-mail et code postal présents, fulfillment avec suivi). `read_all_orders` non demandée : à ajouter seulement si l'historique au-delà de 60 jours est nécessaire.
- [x] 2026-10-24 : propriété de l'infrastructure décidée (comptes de l'agence au départ).
- [x] 2026-10-24 : dossier, garde-fous, spec du flux, propositions formulaire, modèles, cas de référence.
- [x] 2026-10-24 : API Futurlog lue (création/relance de tickets confirmées ; ni lecture de tickets ni webhook) ; décision d'autonomie de bout en bout intégrée à la spec.
