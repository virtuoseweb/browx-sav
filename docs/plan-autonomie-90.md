# Plan vers 90 % de demandes traitées seules

Source canonique du chantier ouvert le 2026-11-17 (décisions : `docs/propositions-brow-x.md` section H). Suivi : `tasks/todo.md`.
Base : lecture étape par étape de 81 demandes anonymisées (143 étapes), puis critique adverse en cinq angles et arbitrage.
Le détail (catalogue de travail, constats, scripts) est hors dépôt ; le catalogue tranché compte 71 modèles (`docs/decisions-delegation.md`, H9) : `~/.claude/handoffs/browx-sav-20261117/` (`plan-90.md`, `critique-plan-90.md`, `lectures.json`).

## Définition

Une demande est « traitée seule » quand toute sa suite d'étapes s'est déroulée sans personne : recherches, actions (Futurlog, Shopify),
réponses par modèle, attentes, relances, clôture (H6). Une seule étape laissée à l'équipe suffit à ne pas la compter.

## Chiffres (dossiers sur 81), couverture H10 du 2026-11-17

Source : `docs/decisions-delegation.md`, « Couverture attendue », calcul étape par étape sur 143 étapes. Une étape ne bascule que quand tous ses
manques sont levés (valeur, lecture, écriture, garde). Ce tableau remplace les estimations précédentes du même jour.

| Palier | Dossiers traités seuls | Condition |
| --- | --- | --- |
| Aujourd'hui, avec le code du dépôt | 0 | aucune version de modèle n'est validée en base et le moteur est coupé (`moteur_actif`) : rien ne part |
| Moteur construit, valeurs vides | 19 (23 %), dont 4 sauf le clic de remboursement | moteur de conversation (tranches 3a à 3c du plan de construction, hors dépôt ; 3b et 3c construites en ombre le 2026-11-18 : sources des variables, état de conversation, relance unique, job d'échéance non branché, aucun envoi ; suites dans `tasks/todo.md`), validation F2 et F3 levée après mesure, lexique « colis reçu par erreur » ; les 4 « sauf le clic » supposent en plus la fiche de feu vert du remboursement (tranche 5) |
| Toutes les valeurs renseignées | 27 (33 %), dont 4 sauf le clic | les 36 valeurs à renseigner remplies (8 dossiers de plus : 19, 21, 23, 33, 44, 53, 57, 71). Seules les 17 valeurs du texte se saisissent aujourd'hui dans l'application ; les 19 autres (conditions, pièces jointes, réglages partiels) attendent leur saisie (tranche 6, suite `VALEURS-CONDITION`), et 6 des 8 dossiers en dépendent |
| Lectures ajoutées, écritures construites | 42 (52 %), dont 10 sauf le clic | lectures et écritures de `docs/decisions-delegation.md`, chaque premier appel d'écriture autorisé par Simon |
| Toutes les gardes levées | 55 (68 %), dont 10 sauf le clic | chaque garde levée par une mesure d'accord contre les réponses de l'équipe |

« Presque toutes les situations » n'est pas atteint : 25 dossiers gardent une étape à l'équipe dans tous les cas, dont 10 par nature (santé,
litige, négociation). 78 et 87 sont la même cliente comptée deux fois ; 72 n'est compté dans aucun scénario.

Estimations abandonnées, gardées pour mémoire : lecture initiale 74 sur 81, critique 52 sur 81 sous les règles écrites (36 après le lot 3),
spécification des lots 1 et 2 : 4. Elles comptaient comme faisables des étapes que le code arrête avant : gardes de prudence au premier message
(pièce jointe inattendue, désaccord des deux lectures, message mêlant deux sujets, texte masqué), fil déjà repris par l'équipe, variable sans source.

Ce qui retient réellement les demandes, par ordre de poids :

1. Ce qui manquait de Brow.X est tranché par délégation (H9) : textes des modèles, règles d'argent (`docs/decisions-delegation.md`). Restent les
   valeurs à renseigner (H10 : zones, liens de formation, compositions…), que l'équipe saisit dans l'application, et les plafonds d'argent, réglages vides.
2. Les gardes de prudence du premier message. Chacune ne se lève qu'avec une mesure d'accord contre les réponses réelles de l'équipe.
3. Le rejeu du passé : une conversation où l'équipe a déjà répondu à sa manière ne se rejoue pas honnêtement. La mesure qui vaut porte sur les
   demandes arrivées après la mise en place.

Conséquence : les 90 % ne se lisent pas sur ce corpus. Ils se construisent par allers-retours avec Brow.X, modèle par modèle et garde par garde,
et se mesurent sur une fenêtre postérieure.

## Arbitrages (Claude, 2026-11-17, sur délégation de Simon ; à infirmer si besoin)

1. Un dossier où la bonne action est de ne rien répondre (agenda, démarchage, clôture par la cliente) compte comme traité seul, affiché à part.
   Raison : le service a pris seul la bonne décision ; H1 mesure toutes les demandes.
2. T15 et T18 restent des attentes, non comptées. Raison : après elles, une personne doit encore agir ; les compter serait tricher.
3. La validation humaine avant F2 et F3 est levée en ombre seulement (déjà prévu en H).
4. Les variables des modèles s'élargissent une par une, chacune avec sa source vérifiable par le code.
5. Les règles écrites tiennent : pas de réponse automatique à une offre de distribution, pas de décision automatique sur photo.
6. Les 90 % se lisent sur une fenêtre postérieure au gel des modèles, avec l'intervalle de confiance, pas sur le corpus qui a servi à les écrire.

7. Une réclamation ouverte dont l'issue n'est pas observée ne compte pas dans les 90 % ; elle s'affiche à part. Raison : le dossier n'est pas clos.
8. Une étape décidée sur un fait modifiable non daté, divergente de l'équipe ou non comparable n'est jamais « seule » ; la chaîne s'arrête là.
9. La section H remplace la décision ancienne « états d'attente non alimentés » (`jobs/entree.ts`).

## Décisions qui ne sont pas les miennes

- Réglé (H9) : le remboursement n'est jamais seul ; il attend toujours le clic d'une personne dans Shopify (7 dossiers).
- Brow.X et Simon : ouvrir la création de facture de complément, de code promo, la duplication de commande ? (5 dossiers)
- Brow.X : seuils et règles de gestes, douane, renvoi, annulation (lot 5).
- Réglé (H9, H11) : les textes sont tranchés par délégation, et l'équipe les corrige dans l'application ; l'enregistrement vaut validation.

## Lots, dans l'ordre

| Lot | Contenu | Critère de mesure en ombre |
| --- | --- | --- |
| 0 | Mesure : dénominateur complet (non simulées comptées), une décision par dossier et par rang, agrégat par dossier, « réclamation en cours » tant que l'issue n'est pas vue | L'onglet Simulé reproduit le point de départ et donne le compte « traité seul de bout en bout ». État 2026-11-17 : codé ; prouvé sur les fonctions pures et le rendu (46 tests) et sur base jetable (`lib/simule-base.spec.ts`, 18 tests sur 18, CI base 1114 tests) ; parcours vérifié dans l'application locale sur les données réelles en lecture (0 demande sur 85, 79 arrêtées à l'étape 1, 6 non simulées) ; la portée du dénominateur (`simuleeEnBase`) reste à trancher par Simon |
| 1 | Règles trop prudentes, modèles existants lus à la bonne étape (T3, T10, T11), classement sans réponse | Accord avec la réponse réelle de l'équipe, zéro « répond » là où l'équipe a fait autre chose |
| 2 | Modèles sans engagement financier, chacun avec la source de ses variables | Texte tranché par délégation (H9) et validé dans l'application (H11), accord sur au moins une demande postérieure |
| 3 | États d'attente alimentés, échéances, lecture des réponses Futurlog, `GetReturns`, F4 et F5, puis parcours par ordre de risque | Suite complète simulée, zéro second envoi imprévu, zéro doublon avec un envoi humain |
| 4 | Tables datées de l'équipe, source des factures, outillage Shopify et Futurlog, lecture d'image | Valeur lue égale à celle de l'équipe |
| 5 | Règles chiffrées de Brow.X, un interrupteur par règle | Zéro erreur financière en ombre avant tout envoi |

Le lot 3 ne produit aucun gain seul ; il rend les modèles des lots 4 et 5 ajoutables sans branche de routeur. Sa conception, critiquée, est hors dépôt :
`~/.claude/handoffs/browx-sav-20261117/lot3/conception-moteur-conversation.md` (quatre tranches : rejeu chaîné, remise au moteur, conversation aux messages
suivants, suivi des réclamations).

Tranche 1 PARTIELLE (2026-11-17, revue adverse corrigée le même jour) : rejeu chaîné et mesure honnête. Manquent (voir `tasks/todo.md`) : cibles par dossier, chaînage entre les fils d'un même dossier, journalisation de l'écart `message_le` / `calcule_le`, compte « seul » avant et après sur la même fenêtre. L'ombre rejoue le rang n dans l'état que le service aurait laissé après le rang n-1
(`etat_simule`, migration 0040, réversible) ; un rang sans état précédent n'est pas simulé (« sans état »). Une étape décidée sur une lecture de commande faite plus d'un jour
après le message (`faits_non_dates` : l'état Futurlog est relevé au calcul, y compris une lecture Shopify aboutie mais vide), non comparée à la réponse de l'équipe, non comparable ou divergente n'est plus « seule » et arrête la chaîne ; une réclamation
ouverte dont l'issue n'est pas observée s'affiche à part. Le compte « traité seul » peut BAISSER : rien n'est compensé. Mesure du lot 0 : 0 demande « seule » sur 85, donc
la baisse réelle attendue est nulle ; ce qui peut changer est la répartition des raisons, non démontré sans mesure sur données réelles. Une divergence avec l'équipe a son propre compte (« où il aurait fait autre chose »), elle n'est pas un arrêt. Le premier rang d'une conversation qui en suit une autre du même dossier est « non mesurable (sans état) » tant que l'état n'est pas chaîné entre fils. Changement de version : `jobs/entree.ts` et `jobs/passage.ts` sont des racines de l'empreinte, donc nouvelle `versionRouteur` et nouvelle `versionOmbre` : l'ombre resimule depuis le rang 1 ; le stock d'avant 0040 se lit « sans état » ou non mesurable jusqu'à resimulation. Garde « A différent de B ou nul » de la conception §7 : non codée (le juge n'est pas dans le job d'ombre), voir suite 8 du suivi. Reste aux tranches suivantes : champ de diagnostic
du routeur pour les faits lus (remplace l'approximation par excès de `faitsModifiablesLus`), horloge par rang (tranche 4), juge de concordance dans le job d'ombre,
état chaîné entre fils d'un même dossier.

Tranche 2 PARTIELLE (2026-11-17, remise au moteur, `docs/routage.md` §3.3) : codée et prouvée sur doublures, branchée dans l'ombre seule, interrupteur
`moteur_actif` coupé par défaut et sans carte dans l'application. Coupé, sorties identiques (178 scénarios, 7 entrées « sans flux » et 6 demandes de
remboursement en suivi) contre une référence de l'arbre de travail d'avant la tranche, qui n'est pas le commit 8e46d0d : elle comprend le veto
remboursement de T1, T10, T11 et T12 du lot voisin. Écart au plan : le mutant « garde de `fin()` retirée » ne rougit pas (garde inatteignable,
défense en profondeur, `MOTEUR-GARDE-FIN`). Ouvert, une demande « sans flux » d'un premier message peut recevoir, en ombre, T20, T21 ou T22 choisi par l'IA
dans une liste calculée par le code ; aucun envoi possible (porte H8 sans écran de validation, codes encore dans `MESSAGES_BLOQUES`, étape `moteur_*`
refusée par l'exécuteur). Gain mesuré : aucun (aucune exécution sur données réelles). Coût : la version du routeur change (`core/route/` entre dans
l'empreinte), l'ombre resimule depuis le rang 1. Hors tranche : messages suivants (tranche 3), suivi des réclamations (tranche 4), écran de
validation H8, affichage dans l'onglet Simulé d'un choix de l'IA. Suites nommées dans `tasks/todo.md` (`MOTEUR-*`).

## Gain recalculé après le lot 12 (2026-11-17, T19 à T22 branchés en ombre, textes à valider par Brow.X)

Sur le corpus des 81 dossiers : 2 dossiers entiers (60 et 84), 3 avec le témoin conditionnel 55 (commande postérieure au message). L'estimation de 4 faisait
compter 13 et 69 par l'agenda Google (L1-1) : l'hypothèse est fausse (`docs/routage.md` R11 g, limite `AGENDA-GOOGLE-REEL`), ces deux dossiers restent à l'équipe.
Bornes hautes (un seul dossier chacun) ; T19 ne rapporte rien sur le corpus (35 reste bloqué par `texte_masque`) mais couvre une situation fréquente ; la seule mesure qui vaut est l'ombre.

## Moteur partout (2026-11-23)

Décision de Simon : le moteur est consulté sur les demandes que le routeur laisse à l'équipe, hors exclusions de sûreté. Le détail est dans `docs/decisions-delegation.md`, section « Moteur partout ». Le lot est construit en ombre seulement : quatre levées (`veto_famille`, `vocabulaire_t13`, `numero_introuvable`, `piece_neutre`) derrière le réglage `moteur_levees`, absent par défaut, avec un plafond de 200 appels par jour et le disjoncteur du moteur.

**Gain non mesuré** : la mesure de départ (passage d'ombre 58, 70 simulations, 8 traitées, 2 sans action, 60 laissées à l'équipe) n'a pas été rejouée, car la base distante est hors du périmètre de construction. Elle reste à rejouer après la pose de `moteur_levees` (suite `MOTEUR-LEVEES-MESURE`).

**Critère d'ouverture de l'envoi, par couple (code, levée)** :
- un juge jugé fiable : 50 couples et 90 % d'accord ;
- au moins 100 choix du moteur, sans divergence grave, avec au moins 90 % de même issue ou d'issue compatible ;
- au moins 30 cartes jugées, aucune « à corriger » ;
- aucune consigne suivie sur le jeu d'injection.
