# Démonstration client · plan technique et trame du guide

Statut : étape 1 livrée (2026-11-26) : lancement, étiquettes et écran Preuves en place. L'étape 2 attend les règles de Simon pour chacun des quatre flux.

## 1. Ce que l'inspection montre

| Sujet | État réel | Conséquence pour la démonstration |
| --- | --- | --- |
| Les quatre flux du cadrage | `flux_1` Suivi de colis (« Où est mon colis »), `flux_2` Rétractation, `flux_3` Erreur de produit, `flux_4` Livré non reçu. Spécifications dans `docs/flux-*.md`, trois au statut « brouillon ». | Les quatre existent dans le code et dans l'application ; leurs règles sont à confirmer flux par flux (étape 2). |
| Lancement local | `./start-demo.sh` (racine) : build au besoin, `next start` sur le port 3210, étiquettes allumées. Essayé sur la base réelle le 2026-11-26 : page de connexion servie, aucune erreur serveur. | La connexion Google reste à faire par Simon. |
| Envois | Fermés : le service lit et trie, rien ne part (« Je trie, rien ne part »). L'ouverture est réservée à Simon. | « Opérationnel » doit dire ce qui est vrai le jour de la démonstration : décision par flux à prendre avant. |
| Rejeu | 167 fils réels rejoués (130 de mesure, 37 de contrôle), pas 200. Dernier bilan : 13 verts, 26 écarts, 11 rouges, 12 bloqués, 13 mis de côté, 47 non mesurables, 8 non joués. Dépense : 78,30 $ sur le mois. | Voir §2 : ces chiffres ne prouvent pas les quatre flux. |
| Répartition du rejeu | 113 des 130 fils sont hors flux ; `flux_1`, `flux_2`, `flux_3` : 0 fil ; `flux_4` : 1. | Le rejeu mesure ce que l'équipe traite à la main aujourd'hui, donc le hors cadrage. |
| Base des résultats | Les verdicts sont dans la branche Neon jetable, pas en production. | Une preuve figée demande un export unique, sans appel d'IA. |
| Production | 76 migrations (0075 appliquée le 2026-11-26 par `store/migrer.ts`, additive), mode ombre, aucun réglage d'envoi ouvert. | La démonstration tourne sur la base réelle (décision de Simon), en ombre. |

## 2. Point à trancher avant tout : ce que le rejeu prouve

Le rejeu ne peut pas être montré comme « 200 tests passés » : 13 fils sur 130 sont verts, et presque aucun ne porte sur les quatre flux.
Proposition, sans rien rejouer :

- Preuve de la V1 : les scénarios de test de chaque flux (suite du dépôt, 5 488 tests verts) et les passages réels en ombre de la production
  (décisions par flux, relues dans le journal). Le décompte par flux est à relever en lecture, à l'étape 2.
- Le rejeu sert la partie 2 : il mesure les demandes hors cadrage que l'équipe traite à la main (113 fils), ce que le service sait déjà y répondre
  (verts), ce qu'il sait presque (écarts à personnaliser) et ce qui reste à l'équipe. C'est l'argument de l'évolution, pas celui de la V1.

Relevé en production le 2026-11-26 (lecture, codes seulement) : 630 décisions réelles (512 exceptions, 114 sans action, 4 modèles) ; en ombre,
1 092 simulations dont 3 en `flux_1`, 4 en `flux_4`, 0 en `flux_2` et `flux_3`. Les passages réels ne prouvent donc pas non plus les quatre flux :
leur preuve viendra des scénarios de test et de la validation de l'étape 2, sur des cas choisis avec Simon.

## 3. Plan technique

### 3.1 Lancement en une commande

`./start-demo.sh` à la racine :

1. vérifie Node, les dépendances et la présence de `application/.env.local`, sans rien afficher de son contenu ;
2. construit l'application une fois si le build manque ou date d'avant le dernier commit (`next build`), puis `next start` sur un port fixe
   (pas de pastille de développement à l'écran) ;
3. ouvre le navigateur sur l'accueil ; `Ctrl+C` arrête tout.

Le script ne lance ni rejeu, ni passage, ni tâche de fond : aucun crédit d'IA n'est dépensé au démarrage. Un essai en direct ne dépense que
ce que l'action déclenchée coûte. Les envois restent dans l'état des réglages : le script n'ouvre rien.

Décidé par Simon (2026-11-26) : base réelle, en ombre, aucun envoi ; les envois restent prêts à ouvrir par les réglages d'administration.
Attention : des données de clientes sont à l'écran pendant un partage.

### 3.2 Preuves figées

1. Export unique depuis la branche jetable : comptes par verdict, par flux et par cause, empreintes de fil seulement, aucun texte de cliente ;
   fichier suivi dans le dépôt.
2. Écran « Preuves » (administration) qui lit ce fichier : bilan, répartition, date et coût de la mesure, mention « mesure figée, non rejouée ».

### 3.3 Étiquettes de périmètre

- Une seule source : une table `périmètre` (flux ou écran → `v1` ou `beta`) et un composant d'étiquette aux jetons du design existant.
- `v1` : « Opérationnel · inclus V1 » sur `flux_1` à `flux_4`, partout où un flux est nommé (demandes, dossier, réglages par flux, journal).
- `beta` : « Bêta · proposition » sur tout le reste : Clientes (carnet et fiche), Mes chiffres, E-mails clientes, Campagnes SAV, Ce que le
  service sait, réponses hors flux (question produit, partenariat, formation, modèles appris), agent de recherche.
- Affichage commandé par un réglage de démonstration, pour ne pas charger l'écran de l'équipe au quotidien.
- Preuve : parcours en navigateur sur base fictive, admin et équipe, 1 280 et 375 px.

## 4. Trame du guide de présentation

Guide rédigé : `docs/guide-presentation.md` (2026-11-29). La trame ci-dessous est son plan d'origine.


### Partie 1 · validation de la V1

1. Rappel du besoin et du cadrage : quatre flux, traités sans que l'équipe y passe du temps.
2. Tour de l'application (cinq minutes) : Aujourd'hui, Demandes, une demande, le journal, l'interrupteur.
3. Les quatre flux, un par un (étiquette verte) : la demande type, ce que le service lit (Shopify, Futurlog, Gmail), ce qu'il décide, ce qu'il
   répond, ce qui part en exception. Scénario en direct à écrire à l'étape 2, d'après les règles de Simon.
4. Les garde-fous : liste fermée de modèles, exceptions notifiées, interrupteur, journal, rien n'est promis sur une date.
5. Les preuves : scénarios de test par flux, passages réels en ombre, coût mensuel d'IA.
6. Ce qui reste pour ouvrir : décision d'ouverture des envois par flux, mise à jour de la production.

### Partie 2 · évolutions hors cadrage

1. Transition : « voici ce que le service voit passer et qui n'est pas dans le cadrage ».
2. La mesure : 113 demandes hors flux relues, réparties entre ce que le service répond déjà comme l'équipe, ce qu'il répond à personnaliser
   et ce qui reste à l'équipe.
3. Les modules (étiquette « Bêta · proposition ») : carnet de clientes sur Shopify, base de connaissance, réponses hors flux, chiffres, campagnes.
4. Valeur : temps d'équipe par demande et volume mensuel, à chiffrer avec les données de Brow.X ; aucun chiffre inventé.
5. Formes d'offre à chiffrer par Simon : forfait par module, abonnement mensuel avec plafond d'IA, ou lot « hors flux » au résultat mesuré.
6. Objections attendues : fiabilité (mesure et garde-fous), coût d'IA (plafond mensuel), données personnelles (rien de personnel gardé,
   `docs/rgpd`), dépendance (dépôt et runbook remis).

## 4 bis. Règles des quatre flux, confirmées par Simon le 2026-11-29

Sources désignées par Simon : deux vidéos de l'équipe (flux 1) et trois e-mails de Brow.X des 19 et 20 octobre 2026 (flux 2, 3, 4, pièces jointes
comprises). Ce sont les sources dont les spécifications du dépôt sont déjà tirées ; relues le 2026-11-29, aucune règle nouvelle.

| Flux | Source | Dans le dépôt | Écarts connus avec la source (décisions postérieures) |
| --- | --- | --- | --- |
| 1. Où est mon colis | vidéos | `docs/flux-ou-est-mon-colis.md` §1 bis | seuil gardé à 2 jours ouvrés (1 colisé), confirmé par Simon le 2026-11-29 |
| 2. Rétractation | e-mail du 19/10 | `docs/flux-retractation.md`, `templates/client-retractation-retour.fr.md` | aucun : texte, lien du portail et frais (5,99 €, 7,99 €, 25 €) repris |
| 3. Erreur de produit | e-mail du 19/10 et attestation | `docs/flux-erreur-produit.md`, six modèles client, deux modèles Futurlog | attestation GLS remplacée par l'attestation de non-détention (Brow.X, 2026-11-10) |
| 4. Livré non reçu | fiche du 20/10, annexes A, B, C | `docs/flux-livre-non-recu.md`, e-mails A, B, C, trois attestations | Mondial Relay (62 % des colis) et DPD suivent la procédure depuis la réunion Brow.X du 2026-11-30 (générique, formulaire DPD confirmé), plusieurs colis livrés d'un même transporteur aussi ; relance Futurlog du 4e jour ouvré retirée (H10 c) |

Tests rejoués le 2026-11-29 : fichiers touchant `flux_2` 1 244 sur 1 244, `flux_3` 1 603 sur 1 603, `flux_4` 1 475 sur 1 475 ; flux 1 : 608 sur 608.
Reste : validation sur cas réels ou joués avec les vrais modèles (étape 2).

## 4 ter. Validation des quatre flux avec les vrais modèles (2026-11-29)

`scripts/valider-flux.ts` joue les 178 scénarios anonymisés de `fixtures/routage` avec les vrais classifieurs Claude, puis `router()` ; aucune base,
aucun envoi. Comptes figés : `docs/preuves/validation-flux-2026-11-29.json`.

| Réglage | Quatre flux (43 scénarios) | Coût d'une passe de 178 |
| --- | --- | --- |
| Tout Haiku (premier et second tri) | 42, 43 et 43 sur 43 (trois passes) | 0,05 $ |
| Second tri en Sonnet (réglage du service) | 42 et 42 sur 43 (deux passes) | 0,33 $ |

Mesure scénario par scénario (même commande avec `--sortie`, tout Haiku) : `docs/preuves/validation-scenarios-2026-11-30.json`. 177 scénarios sur 178
obtiennent la route attendue ; les 43 de route `flux_*` et les 4 de l'e-mail A (T6) concordent, aucun scénario n'entre à tort dans un flux. Seul écart,
vers l'équipe : r176 (partenariat déclaré « Question sur un produit » : les modèles lisent hors périmètre, que la règle de T15 laisse à
l'équipe, `core/route-t13-t15.test.ts` ; règle gardée, décision de Simon du 30 novembre). r143 (signature inconnue, vocabulaire fermé de T16) : scénario
réaligné sur l'équipe le 30 novembre, sans nouvel appel aux modèles (la route obtenue, mesurée, ne change pas). r076 (« pas
eu le paquet… rembourser svp ») n'est plus un écart : le matin du 30 novembre une demande de remboursement écrite sur un livré non reçu partait à l'équipe
(`livre_non_recu_remboursement_demande`), puis Brow.X a tranché à la réunion du soir, « il suit la procédure » (T7) ; le scénario attend désormais le flux 4
(annotation lue « livré non reçu », comme les modèles). r110 (deux colis livrés, un seul transporteur) suit aussi T7 depuis cette réunion. Les 46 scénarios
de route `flux_*` du fichier de fixtures en comptent trois de plus que la passe du 30 novembre (43, mesurée avant ; r075 passe au flux 4 le 1er décembre, attendu aligné sur r076) : non rejoués avec les modèles. Passe du 29 novembre : r016 et r116 partaient à l'équipe au lieu de recevoir
T6, bloqués par deux signaux réservés à T7 (« vérifications déjà faites », « événement du transporteur ») ; corrigé le 30 novembre (`core/route.ts`,
`core/route-flux4-gardes.test.ts`), T6 n'est plus bloqué que par ses signaux (`docs/routage.md` §5.3 T6).
Le canvas (`/canvas`, espace Simon) lit ce fichier : chaque nœud est « vérifié », « vérifié, en écart » ou « non vérifié » (`application/lib/verification.ts`),
et porte son périmètre V1 ou bêta, toujours affiché sur cet écran (les écrans de l'équipe restent commandés par `DEMO_PERIMETRE`). Dans la vue d'un
flux, « Textes de ce flux » ouvre l'éditeur du texte envoyé (le même que `/modeles/<code>`, retour au canvas après l'enregistrement), réponses aux
clientes puis tickets et relances Futurlog du flux (F1 ; F2 et F4 ; F3 et F5).

Deux défauts trouvés et corrigés avant ces passes (41 sur 43 au premier essai) :
- FAITS-HORS-LISTE-1129 : Haiku rendait parfois un fait de type « prenom », hors liste, et toute la classification était rejetée (3 essais sur 5 sur
  un message signé d'un prénom). Le fait hors liste est maintenant écarté, la classification gardée (`core/classifieurs.ts`).
- Définitions du tri précisées : une demande écrite dans l'objet reste une demande ; le seul statut « livré » n'est pas un événement transporteur.

Écarts restants, tous vers l'équipe sauf un : r121 (flux 2, une passe sur trois en Haiku), r010 (flux 4, les deux passes en Sonnet). r076 (« pas eu le
paquet… rembourser svp », commande livrée) : les modèles lisent « livré non reçu » et le service répond par la procédure du flux 4, alors que
l'annotation attendait l'équipe ; tranché ensuite par Brow.X le 30 novembre : la procédure du flux 4 est la bonne réponse. Limite : scénarios écrits à la main, pas des messages réels ; l'ombre de production
reste la mesure sur le réel.

## 5. Ce que l'étape 2 attend de Simon

Pour chacun des quatre flux : la demande type, les conditions d'entrée, ce que le service doit lire et vérifier, la réponse attendue,
les actions (ticket Futurlog, renvoi, remboursement, attestation), les cas qui passent à l'équipe, et l'état voulu le jour de la
démonstration (ombre ou envoi réel).
