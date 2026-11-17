# Plan vers 90 % de demandes traitées seules

Source canonique du chantier ouvert le 2026-11-17 (décisions : `docs/propositions-brow-x.md` section H). Suivi : `tasks/todo.md`.
Base : lecture étape par étape de 81 demandes anonymisées (143 étapes), puis critique adverse en cinq angles et arbitrage.
Le détail (catalogue des 42 modèles, constats, scripts) est hors dépôt : `~/.claude/handoffs/browx-sav-20261117/` (`plan-90.md`, `critique-plan-90.md`, `lectures.json`).

## Définition

Une demande est « traitée seule » quand toute sa suite d'étapes s'est déroulée sans personne : recherches, actions (Futurlog, Shopify),
réponses par modèle, attentes, relances, clôture (H6). Une seule étape laissée à l'équipe suffit à ne pas la compter.

## Chiffres après critique (dossiers sur 81)

| Palier | Sans décision nouvelle | Part |
| --- | --- | --- |
| Aujourd'hui | 0 | 0 % |
| Lot 1, règles trop prudentes | 6 | 7,4 % |
| Lot 2, modèles à créer | 25 | 30,9 % |
| Lot 3, suivi de conversation et réclamations | 36 | 44,4 % |
| Lot 4, données et outils manquants | 52 | 64,2 % |
| Lot 5, 21 dossiers conditionnés à une décision | 73 | 90,1 % |

- 52 sur 81 est le plafond sous les règles écrites aujourd'hui. Les 21 dossiers suivants dépendent de décisions (remboursement par le service,
  écritures Shopify, douane, gestes, partenariat).
- 73 sur 81 laisse une marge nulle. À 95 % de réussite par étape, l'espérance est de 67 dossiers (82,8 %).
- 8 dossiers restent à l'équipe par nature (négociation, contrat, risque santé, expertise).
- Ces chiffres sont des bornes hautes : l'étiquette « automatisable » est un jugement de lecture, 32 dossiers ne sont pas terminés dans le corpus,
  21 modèles sur 42 ne reposent que sur un dossier. La seule mesure qui vaut est l'ombre, sur des demandes postérieures au gel des modèles.

## Arbitrages (Claude, 2026-11-17, sur délégation de Simon ; à infirmer si besoin)

1. Un dossier où la bonne action est de ne rien répondre (agenda, démarchage, clôture par la cliente) compte comme traité seul, affiché à part.
   Raison : le service a pris seul la bonne décision ; H1 mesure toutes les demandes.
2. T15 et T18 restent des attentes, non comptées. Raison : après elles, une personne doit encore agir ; les compter serait tricher.
3. La validation humaine avant F2 et F3 est levée en ombre seulement (déjà prévu en H).
4. Les variables des modèles s'élargissent une par une, chacune avec sa source vérifiable par le code.
5. Les règles écrites tiennent : pas de réponse automatique à une offre de distribution, pas de décision automatique sur photo.
6. Les 90 % se lisent sur une fenêtre postérieure au gel des modèles, avec l'intervalle de confiance, pas sur le corpus qui a servi à les écrire.

## Décisions qui ne sont pas les miennes

- Brow.X : le service peut-il rembourser seul, dans une limite chiffrée ? (7 dossiers)
- Brow.X et Simon : ouvrir la création de facture de complément, de code promo, la duplication de commande ? (5 dossiers)
- Simon : une question ouverte portée par un modèle écrit par Brow.X (demande de pièce, choix entre deux options) est-elle permise au-delà de T9 ?
- Brow.X : seuils et règles de gestes, douane, renvoi, annulation (lot 5).
- Brow.X : valider chaque texte de modèle (les brouillons sont tirés de leurs réponses mais réécrits).

## Lots, dans l'ordre

| Lot | Contenu | Critère de mesure en ombre |
| --- | --- | --- |
| 0 | Mesure : dénominateur complet (non simulées comptées), une décision par dossier et par rang, agrégat par dossier, « réclamation en cours » tant que l'issue n'est pas vue | L'onglet Simulé reproduit le point de départ et donne le compte « traité seul de bout en bout ». État 2026-11-17 : codé ; prouvé sur les fonctions pures et le rendu (46 tests) et sur base jetable (`lib/simule-base.spec.ts`, 18 tests sur 18, CI base 1114 tests) ; le parcours dans l'interface réelle et le chiffre de production (attendu : 0 sur 81) ne sont pas mesurés, la portée du dénominateur (`simuleeEnBase`) reste à trancher par Simon |
| 1 | Règles trop prudentes, modèles existants lus à la bonne étape (T3, T10, T11), classement sans réponse | Accord avec la réponse réelle de l'équipe, zéro « répond » là où l'équipe a fait autre chose |
| 2 | Modèles sans engagement financier, chacun avec la source de ses variables | Texte validé par Brow.X, accord sur au moins une demande postérieure |
| 3 | États d'attente alimentés, échéances, lecture des réponses Futurlog, `GetReturns`, F4 et F5, puis parcours par ordre de risque | Suite complète simulée, zéro second envoi imprévu, zéro doublon avec un envoi humain |
| 4 | Tables datées de l'équipe, source des factures, outillage Shopify et Futurlog, lecture d'image | Valeur lue égale à celle de l'équipe |
| 5 | Règles chiffrées de Brow.X, un interrupteur par règle | Zéro erreur financière en ombre avant tout envoi |

Les lots 2 et 3 se livrent ensemble pour produire un gain : la plupart des conversations ont besoin des deux.
