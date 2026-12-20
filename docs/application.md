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
| 3. Écritures | Module d'écriture unique, n'agit que sur un mode effectif `envoi` (`modeEffectif`) ; une décision bloquée aujourd'hui (`routeAujourdhui` hors flux, ex. T2) est plafonnée à `brouillon`, donc jamais envoyée : envoi Gmail dans le fil (Message-ID choisi, destinataire relu dans le fil), ticket F1 puis e-mail, fenêtre 10 h 30 à 20 h 30 (le dimanche 19 h 00 à 20 h 30) revérifiée, aucun envoi en rejeu ; reconnaissance de nos Message-ID (réveille C11, seconde T9, R15 a urgente) ; C14 sur le rang d'envoi, T1 d'abord, brouillons exclus | faux connecteurs, mutants ; aucun envoi réel sans accord de Simon |
| 4. Disjoncteur, alertes, récapitulatif | Disjoncteur par flux (`docs/routage.md` §8.4), alerte de passage manquant, récapitulatif quotidien en comptes seuls ; destinataire Simon pendant la construction | tests sur données de base |
| 4 bis. Dossiers | Table `dossiers` : un cas de support (fil Gmail, flux, n° de commande s'il est connu, état du §2 étape 2 et R3, ouvert le, clos le), relié à ses décisions, envois et tickets ; client identifié par l'empreinte de son adresse (`demandeur_hache`), jamais par son adresse en clair | un client à deux commandes et trois dossiers reconstitué en test |
| 5. Application, lecture | Tableau de bord : passages, file des e-mails avec classification A et B, route, motif, modèle prévu, état Futurlog et Shopify, exceptions ; essai d'intégration Next.js avec `store/` d'abord | parcours réel, captures |
| 6. Application, commandes | Lancer un passage (`workflow_dispatch`), interrupteur, mode par flux, horaires, disjoncteur ; journal de qui a changé quoi | parcours réel et état relu en base |
| 7. Canvas, textes et réglages | Canvas des flux (lecture : lot L4a, §3 bis) généré depuis `core/route/graphe.ts` avec compteurs ; modèles versionnés en base (auteur, date), validés par le parseur de `core/modeles.ts`, aperçu rendu ; réglages par nœud journalisés ; version du routeur incluant modèles et réglages | test de couverture graphe ↔ routeur ; aperçu ; refus d'un modèle invalide |

Phase 3, état (lot 3, 2026-11-11) : `jobs/actions.ts` est le seul module qui écrit dehors (Gmail `messages.send` via `connectors/gmail-envoi.ts`, ticket Futurlog F1 via `connectors/futurlog-support.ts`), liste blanche vérifiée par les tests de garde.
Trois temps : planification à la décision (ligne `envois` `planifie` avec `au_plus_tot`, jamais en rejeu, jamais pour une décision bloquée aujourd'hui), exécution des envois dus en début de passage (après verrou, interrupteur, migrations) et après les décisions, réconciliation des envois `prevu` ou `ambigu` par notre Message-ID dans le fil.
Juste avant chaque appel : âge de la ligne (périmée au-delà de 3 jours après `au_plus_tot` : annulée ; 3 jours gardés, tranché le 2026-11-12, comme pour un message manuel), réglages relus (interrupteur, `envoi_actif`, mode du flux, disjoncteur : 2 reports au plus sur la ligne, puis annulation et exception, C1 repli A), fil relu (Simon, 2026-11-11 : réponse automatique et notre propre message ignorés, l'envoi part ; rebond : annulation et exception ; vrai message du client : annulation sans exception, le passage suivant relit le fil), destinataire relu (jamais notre boîte), prénom relu (son empreinte doit être celle de la décision), fenêtre revérifiée à l'instant. Intention `prevu` écrite avant l'appel, issue `envoye`, `echec` (refus sûr) ou `ambigu` (jamais renvoyé).
Plafond C14 : sur les envois réels (envoyes ; un refus sûr ne compte pas, un ambigu coupe le passage), T1 d'abord ; il vit dans `actions`, `plafondParPassage` reste null pour le routeur. Valeur par défaut : 60 (Simon, 2026-11-11, `PLAFOND_ENVOIS_DEFAUT`).
Limite de débit de Gmail à l'envoi (Simon, 2026-11-11) : un 429 ou un 403 de débit n'a rien envoyé, donc nouvel essai sûr : la ligne `prevu` redevient `planifie` (jamais `echec`, aucun report C1), attente du `Retry-After` (sinon `reessais.attenteQuotaMs` de `connectors/gmail.ts`, 61 s), puis nouvel essai de la ligne entière (fil, destinataire, réglages et fenêtre relus) dans le même passage, 2 attentes au plus pour tout le passage (`REESSAIS_ENVOI_MAX`, jamais par ligne : le job GitHub est tué à 20 minutes). Encore refusé, ou limite quotidienne (aucune attente ; reconnaissance technique, non décidée par Simon : `dailyLimitExceeded`, `quotaExceeded`, ou un 429 dont le `Retry-After` dépasse 61 s, Google annonçant alors une reprise à l'heure) : le passage arrête ses envois comme `coupe`, la ligne et les suivantes restent `planifie` et repartent au passage suivant, les plus anciennes d'abord (la péremption de 3 jours reste). La veille (`jobs/veille.ts`, migration 0010) écrit l'alerte `envoi_en_attente` pour une ligne `planifie` en attente depuis plus d'un jour ouvré après son `au_plus_tot` : une alerte par ligne et par échéance, sans doublon.
R4 et doublon 7 jours : un envoi `planifie` d'un autre fil compte comme un envoi, par (demandeur, commande) (`envoisRecents`, instant `cree_le`) ; sa propre ligne `planifie` ne compte pas. Une ligne `planifie` compte seulement si sa commande est une de celles que le fil cite (ou si l'un des deux côtés n'a pas de n°) ; un envoi parti compte, lui, par demandeur OU commande (inchangé). Deux fils du même demandeur sur la même commande avant le premier envoi : une seule réponse ; deux commandes différentes restent deux dossiers (Simon, 2026-11-11). Le second fil sort aujourd'hui en exception `relance_apres_envoi` pour l'équipe (règle R4 du routeur, inchangée), jamais en « doublon rattaché » sans suite : à soumettre à Simon.
Fil relu à l'envoi (Simon, 2026-11-11) : mêmes filtres qu'à l'analyse du fil (`analyserFil`) : nos envois et les réponses automatiques ne comptent pas, un rebond annule avec l'exception `envoi_annule_rebond`, un vrai message du client annule sans exception et le passage suivant reprend le fil (le dernier message décidé n'est plus le dernier du fil : jamais `deja_decide`). L'exécuteur relance `analyserFil` sur le fil relu : si son dernier message client n'est plus celui de la décision (notifications, Futurlog et listes exclues comprises tant qu'un autre message client existe), annulation sans exception ; sinon l'envoi part.
Décision d'envoi effectif sans ligne ni exception (Simon, 2026-11-11) : toute erreur de `planifier` avant la ligne (réglages ou réservation du ticket illisibles, base) écrit au mieux l'exception `decision:<id>` (`planification_en_echec`) avant de relancer l'erreur ; un rendu impossible dès la décision écrit `envoi_non_planifie_rendu` ; et la réconciliation reprend les décisions d'envoi effectif sans F1 d'un passage `interrompu` (processus tué) ou clos en échec `exception_non_ecrite` (l'exception n'a pu s'écrire : un passage n'est jamais « réussi » dans ce cas), sans ligne `envois` posée depuis elles ni exception à leur clé, dont le flux est encore en envoi (`planification_interrompue`, sous le verrou). Un passage en échec ordinaire (lecture partielle) n'est pas repris : la table ne garde pas le mode du flux à la décision, et son `planifier` a écrit son exception.
Flux d'une décision : préfixe `flux_N` de la route, sinon le code du message. Table code → flux (décision de Simon, 2026-11-11) : T1, T2 → flux_1 ; T3 → flux_2 ; T4, T5 → flux_3 ; T6, T7, T8 → flux_4 ; T9 → clef `precision` (le mode d'une demande de précision se règle à part). T6 et T9 passent par la route `modele_brow_x`, qui n'a pas de flux : sans cette table ils resteraient en ombre.
Toute issue non nominale écrit au moment même une exception du fil (décision `exception`, clé `envoi:<Message-ID>`, `ticket:<id>:<décision>` ou `decision:<id>`, une par épisode, `numeros_extraits` vide ; l'issue et son exception s'écrivent dans une seule transaction) : annulation (sauf `nouveau_message`), refus, ambigu, ligne non replanifiée, ticket sans e-mail ; un ticket F1 déjà ouvert sans e-mail de T2 : `ticket_ouvert_email_a_faire`, urgente, sauf si l'e-mail est peut-être parti (issue ambiguë) : `ecriture_ambigue_jamais_de_renvoi`, urgente aussi. Un ticket `prevu` d'un passage coupé devient `ambigu` à la réconciliation (exception urgente `ecriture_futurlog_ambigue`). Un ticket `cree` d'un passage antérieur sans ligne envois de son e-mail (T2 après F1, T5 après F2 ; F3 n'en attend aucun depuis le lot C du 2026-11-21) ni exception (processus coupé avant la planification de l'e-mail) reçoit à la réconciliation `ticket_ouvert_email_a_faire`, urgente, clé `ticket:<id>:<décision>`. Un demandeur non haché à la décision annule l'envoi (`destinataire_non_verifie`) ; avec F1, la décision est refusée dès la planification (`demandeur_non_verifie`), avant tout ticket. Un fil qui porte un de nos envois (hors T9) est AUTO : la réponse de la cliente sort en exception `reponse_apres_modele` (les états d'attente de C11 ne sont pas alimentés : décision de Simon).
Limite connue : R15 a (`rebondNotreEnvoi`) reste figé à false ; le prénom n'étant pas en base, il est relu dans Shopify à l'envoi.

Phase 4, état (lot 4, 2026-11-11) : table `alertes` (migration 0006 : id, cree_le, type, flux, detail ≤ 200, envoyee_le, acquittee_le), journal que l'application lira ; toute alerte y est écrite, e-mail coupé ou non.
Disjoncteur automatique (`jobs/disjoncteur.ts`), calculé hors rejeu à partir de la base seule : les critères de classification une première fois avant les envois dus du passage (`controleAvantEnvoi`, sinon un envoi dû partirait avant l'ouverture), tous les critères en fin de passage sur les deux chemins de clôture (réussi et échec), les passages consécutifs en échec exigeant le passage clos : A ≠ B > 25 % sur 3 jours, preuves invalides > 3 % (ces deux taux exigent au moins 2 cas depuis le 2026-12-01 ; un cas isolé est une « Alerte sans ouverture », sans changement d'état), 2 passages consécutifs en échec API ou JSON invalide (comptes `echec_classifieur_*` ; depuis le nouvel essai du 2026-11-16, un JSON invalide n'est compté qu'après deux sorties mal formées, et une sortie hors schéma, `echec_classifieur_<A|B>_hors_schema_<champ>`, n'entre pas dans ce critère : le critère est donc un peu moins sensible, à trancher par Simon avant l'ouverture des envois ; panne passagère `classification_reportee`, arrêt `classifieur_api` ou `classifieur_json_invalide`). Les deux premiers se mesurent globalement (tous les flux, `precision` compris) et par flux ; le troisième est global. Un flux déjà ouvert n'alerte pas de nouveau. La fenêtre repart de la dernière réouverture journalisée : celle du flux ou la globale pour un flux, la globale seule pour le critère global ; rouvrir un flux seul ne remet donc pas à zéro les autres. Un contrôle en échec écrit l'alerte `controle_en_echec` (le disjoncteur serait aveugle), sans changer le code de sortie du passage ; si le contrôle d'avant les envois échoue, les envois dus de la fin ne partent pas (ils restent dus pour le passage suivant) ; les envois dus du début de passage passent par le même contrôle (`debutDePassage`), qui lit la base seule : contrôle en échec, rien ne part non plus au début. Ouverture et réouverture manuelles : `jobs/disjoncteur.ts --ouvrir N|precision|tous`, `--fermer N|precision|tous --accord-simon` (accord noté dans l'alerte ; le jeu d'or à 0 erreur et les 20 actions en ombre de §8.4 restent à vérifier à la main).
Veille (`jobs/veille.ts`, `.github/workflows/veille.yml`, 19 h 50 Paris du dimanche au vendredi, deux crons UTC) : un créneau (11 h et 19 h 30 du dimanche au vendredi) sans passage réussi démarré entre 10 min avant et 2 h après son début donne l'alerte `passage_manquant` (absent, non terminé ou en échec ; interrupteur actif noté). Rapport quotidien (`jobs/recapitulatif.ts`, 20 h 15 Paris du lundi au vendredi, même workflow ; tranche 4 du plan H9, 2026-11-17) : fenêtre « depuis le dernier rapport » (repère `rapport_quotidien` dans `parametres`), contenu composé par `store/journal-jour.ts` (`lireJournal`, `composerJournal`), le même que la page « Journal du jour » ; comptes seuls, chaque ligne filtrée (`@`, `#` suivi d'un chiffre, 5 chiffres de suite), une ligne refusée omise et comptée au lieu de refuser tout le rapport. Détail : `docs/exploitation.md` §3.1.
Envoi : `jobs/actions.ts` seul (`diffuserAlertes`, `diffuserRecapitulatif`, `connectors/gmail-envoi.ts` `envoyerCourrier`), de la boîte SAV vers `alertes_destinataires` (liste), seulement si `alertes_actives` = oui (absent = coupé). `envoyee_le` est posé avant l'appel, remis à null sur un refus sûr seulement, jamais sur une issue ambiguë. Coupé : l'alerte reste en base et dans GITHUB_STEP_SUMMARY.
À trancher par Simon : plancher d'échantillon en proportion (le minimum est fixé à 2 cas depuis le 2026-12-01, sans plancher sur le nombre de décisions) ; alertes envoyées aussi sous un passage en ombre ; âge maximal d'une alerte envoyable (2 jours) ; pas de contrôle à 11 h 20 (un passage de 11 h manqué n'est vu qu'à 19 h 50, deux crons de plus pour l'avancer) ; panne passagère comptée comme échec API. Limites : la veille tourne sur le planificateur qui porte le passage (R15 d, question 27) ; un passage de 19 h 30 encore en cours à 19 h 50 est signalé non terminé ; les requêtes SQL du lot n'ont pas été jouées sur Postgres (aucun accès réseau), seulement leur texte.

Phase 4 bis, état (lot 5, 2026-11-11) : tables `dossiers` et `dossiers_fils` (migration 0008, additive) et `dossier_id` nullable sur `decisions`, `envois` et `tickets`. `dossiers` : demandeur haché (null si le fil n'a pas de demandeur lisible), commande et flux (null tant qu'aucun fil du dossier ne les porte), état du dernier fil, ouvert le, dernier message, clos le. Un dossier couvre plusieurs fils ; la clé de `dossiers_fils` est le couple, car un fil qui reprend après la clôture de son dossier en ouvre un autre (son dossier courant est le plus récent).
Rattachement (`store/dossiers.ts`, `rattacher`, écrit par le passage hors rejeu dans la transaction de la décision, de l'état du fil et des liens ; un rejeu n'écrit aucun dossier) :
1. la décision a déjà son dossier (même message rejoué) : elle le garde, sans changer ni état ni date ;
2. le fil est déjà dans un dossier non clos : il y reste (un fil qui passe à CLOS dans un dossier clos y reste aussi : un « merci » n'ouvre rien ; sans effet aujourd'hui, voir la clôture) ; le dossier courant d'un fil est son dossier non clos, sinon celui au dernier message le plus récent, puis le plus grand id (`dossierCourant` ; jamais le plus grand id seul, sinon un fil rejoint dans un dossier ouvert plus ancien que son dossier clos en recevrait un second) ;
3. le fil est un doublon (`doublon_rattache`, `doublon_non_authentifie`, tout fil non élu d'un groupe de doublons) : il rejoint le dossier de l'élu de son groupe, même clos, sans en changer l'état ni la clôture ; le passage décide l'élu avant ses doublons (`elusDesDoublons`) ;
4. même demandeur + même commande + même flux, dossier non clos : ce dossier ; un flux inconnu (null) d'un côté s'accorde à tout flux (un fil en exception `commande_deja_traitee`, R11 f, sans flux, rejoint le dossier de la commande), le flux exact l'emporte, puis le plus récent ;
5. sinon un nouveau dossier.
Demandeur ou commande null : jamais de fusion par clé. Le dossier garde sa première commande et son premier flux connus.
Clôture : un fil à l'état CLOS clôt son dossier, mais cette règle n'a pas de producteur : `CLOS_ACTIF` (`core/route.ts`) vaut false, le passage ne transmet jamais CLOS, et un « merci » sort en exception. Seule la clôture par inactivité agit. L'état du dossier est celui que le routeur a vu pour le fil (`entree.fil.etat` : AUTO après un de nos envois hors T9, HUMAIN, NOUVEAU), pas l'état écrit pour le fil (HUMAIN ou NOUVEAU seulement). Un dossier sans message depuis `JOURS_CLOTURE_DOSSIER` jours (30) est clos au rattachement suivant (`clos_le` daté de l'échéance). `envois.dossier_id` et `tickets.dossier_id` viennent de la décision, relus en base à l'écriture ; une exception de `jobs/actions.ts` prend le dossier courant du fil (même règle, redite en SQL dans `requeteDecision` : dossiers non clos par `clos_le` seulement, l'inactivité de 30 jours n'étant posée qu'au rattachement suivant).
Vue (`store/vue-client.ts`, lectures seules, aucun appel externe, aucune colonne de texte client) : `empreinteDeRecherche(email)` appelle `hacherDemandeur` (la normalisation du passage), `clientParEmpreinte` (dossiers, commandes citées, comptes de décisions, envois et tickets, dernier état), `dossier(id)` (chronologie : décisions avec intentions A et B, route, motif, modèle ; envois ; brouillons ; tickets ; alertes), `commande(n°)` (dossiers dont la commande est ce n°, ou dont une décision, un envoi ou un ticket le cite).
À trancher par Simon : les 30 jours de clôture ; les dossiers sans commande (un dossier par fil, jamais fusionné) ; un fil qui reprend après la clôture ouvre un nouveau dossier ; R11 f quand le demandeur est différent (pas de fusion : seule la vue `commande(n°)` les relie) ; `doublon_non_authentifie` rattaché à l'élu. Limites : les alertes liées au dossier sont celles de son flux créées pendant sa vie (aucune alerte n'a de fil ni de dossier) ; les requêtes ont été jouées sur une base Postgres locale jetable hors dépôt, pas sur Neon.

Phase 6, état (lot L3, 2026-11-12) : page `/reglages` et lancement d'un passage, sur `store/reglages.ts` (migration 0012, additive : tables
`journal_reglages` et `etats_futurlog`).
- Réglages modifiables : `interrupteur_arret`, `envoi_actif`, `envoi_manuel_actif` (lot L6), `alertes_actives`, `plafond_envois_passage`, `mode_<flux>` et `disjoncteur_<flux>`
  (flux_1 à flux_4 et `precision`), et depuis le lot L13 `mode_cron` (« Mode du passage planifié », même sens de sûreté que `mode_<flux>`) et
  `alertes_destinataires` (adresses de `ADRESSES_AUTORISEES` seulement, 10 au plus ; la vider est ouvert à l'équipe, la remplir est admin). Chaque valeur est validée par la fonction du moteur qui la lit (`store/db.ts`) ;
  le réglage, sa ligne de journal (auteur, quand, avant, après, motif) et, pour un disjoncteur, son alerte (`disjoncteur_ouvert_manuel` ou
  `disjoncteur_ferme`, qui fait repartir la fenêtre du disjoncteur automatique) s'écrivent dans une seule transaction, sous un verrou par clé.
  Une valeur identique n'écrit rien.
- **Réglages de la vague 3 (2026-11-21)** : `manque_prouve_par_lignes` et `renvoi_sur_manque_lignes` (`non`), `moteur_envoi` (`ombre`), `brouillons_ouverts` (vide), `constat_lu_futurlog` (`non`), `formules_futurlog_erreur_reconnue`, `formules_futurlog_adresse_modifiee` et `futurlog_separateur_historique` (vides). Chacun a sa constante et son lecteur (`core/gestes-positions.ts`, qui n'importe rien), sa protection dans `ecritureProtegee` (ouvrir : administration, panneau, journal ; fermer : toute l'équipe pour `moteur_envoi` et `brouillons_ouverts`, administration dans les deux sens pour les autres), son entrée dans `CLES_REGLABLES` et `valeurEffective` (`store/reglages.ts`), sa carte (`application/app/(app)/reglages/inventaire.ts`) et son libellé de journal (`application/lib/journal-reglages.ts`). `manque_prouve_par_lignes`, `renvoi_sur_manque_lignes`, `moteur_envoi` et `brouillons_ouverts` entrent dans `empreinteConfiguration` (`store/modeles.ts`) seulement ouverts. `REGLAGES_SANS_EFFET` reste vide : toute clé réglable est lue par `jobs/`, `store/` ou `scripts/`. Aucune migration pour ces clés ; la migration 0058 (`constats_lus`) ne sert qu'au constat lu de Futurlog.
- **Sens de sûreté, à trancher par Simon** (règle du lot, pas une décision écrite) : ce qui arrête (interrupteur actif, `envoi_actif` ou
  alertes coupés, mode `ombre`, disjoncteur ouvert, plafond baissé) est permis à toute adresse autorisée ; tout le reste, qui peut faire partir des
  envois (lever l'arrêt, `envoi_actif` = oui, alertes actives, mode `brouillon` ou `envoi`, même en baissant depuis `envoi`, fermer un disjoncteur,
  monter le plafond), est réservé aux adresses de `ADRESSES_ADMIN`. Exceptions ouvertes à toute adresse autorisée (lot L15, 2026-11-13) : relancer un flux, lancer un passage, et prendre la main ou rendre au service sur un fil ou sur tout le dossier (journalisé, la prise de main annule les réponses automatiques programmées du fil, exception « réponse annulée, fil repris »). Remplacer une valeur illisible en base (qui arrête déjà le moteur) est
  aussi réservé, même vers une position d'arrêt, car la corriger peut lever cet arrêt global ; seule exception, l'interrupteur mis à oui.
  Toute modification demande une case de confirmation qui nomme l'effet ;
  fermer un disjoncteur demande en plus de déclarer vérifiés le jeu d'or à 0 erreur et les 20 actions en ombre de `docs/routage.md` §8.4
  (motif `verifications_8_4_declarees` au journal, comme `--accord-simon` de `jobs/disjoncteur.ts`). Rôle, confirmation et case sont revérifiés
  côté serveur dans chaque Server Action (session relue).
- Lancer un passage (`application/lib/declencheur.ts`, seul module du dépôt qui appelle `actions/workflows`, garde racine
  `application/lib/declencheur.test.ts`) : ouvert à toute adresse autorisée depuis le lot L15 (2026-11-13), toujours le mode `courant` depuis le lot L7a (§6 : le mode en vigueur), corps
  `{"ref":"main","inputs":{"mode":"courant","force":"true"}}`. Intention journalisée avant l'appel (`passage_lance`, motif `demande`), issue après : 204
  `accepte`, autre 4xx `refus_HTTP_n`, 5xx, délai (10 s) ou réseau `ambigu`, jamais relancé d'office. Sans `GITHUB_JETON_DECLENCHEUR` : bouton
  désactivé avec la raison.
- État Futurlog : le passage garde, hors rejeu, le dernier état de chaque commande lue par `GetShipments` (aucun appel de plus), par upsert jamais
  en arrière (`vu_le`) ; un échec d'écriture compte `etats_futurlog_en_echec` sans faire échouer le passage. Gardé : état et code de chaque entrée
  du n° (un reliquat en donne plusieurs, toutes gardées), et par colis transporteur, n° de suivi, état, date d'expédition ; ni lien de suivi (il
  porte souvent le code postal) ni lignes de produits.
- Lectures Futurlog du passage (lot R10a, vague 3) : `GetOrderErrors` est lu une seule fois par passage, à côté de `GetShipments` (`Sources.lireErreursCommandes`, absent : lecture « non lue », donc prudente), et l'ombre mémorise la même lecture (`lectureFuturlogUnique`). L'application n'en lit aucune. Les lignes de produits (`ParcelLines`, `OrderLines`) servent à `manquePur` (lot R10b) au moment de la décision et ne sont pas gardées en base.
- Fermeture par flux seulement : comme `--fermer N` de `jobs/disjoncteur.ts`, elle ne remet pas à zéro le critère global (sa fenêtre repart
  de la seule fermeture globale) ; tant qu'il tient sur ses 3 jours, le flux se rouvre au contrôle suivant. Fermeture globale : `jobs/disjoncteur.ts
  --fermer tous --accord-simon`, absente de l'application (la carte du disjoncteur le dit).
À trancher par Simon : le sens de sûreté ci-dessus et la liste `ADRESSES_ADMIN` ; un 5xx de GitHub compté ambigu ; la confirmation exigée aussi
pour un arrêt (design §7, bouton destructif).

Phase 7, état (lot L5a, 2026-11-12) : modèles versionnés en base, page `/modeles`, version du routeur incluant modèles et modes (migration
0013, additive : table `modeles_versions`, colonne `modele_empreinte` sur `envois`, `brouillons`, `tickets` et `tickets_simules`).
- **Table** `modeles_versions` : code (messages du routeur T1 à T13, T15, T16, T18 et tickets F1 à F5, contrainte en base ; T10 à T18 ajoutés par la migration 0037 ; depuis 0043, la base ne contrôle que la forme `T<n>` ou `F<n>` et la liste fermée vit dans `core/modeles.ts`), contenu (le `.md` entier, au format du fichier de `templates/`),
  empreinte (sha256 du contenu), auteur, créé le, active ; une seule active par code (index unique partiel). Aucune version active pour un
  code : le fichier de `templates/` fait foi (position sûre, comportement d'avant inchangé).
- **Parseur** (`core/modeles.ts`) : `rendreMessageDe` et `rendreTicketDe` rendent un contenu fourni par les mêmes règles que le fichier ;
  le parseur refuse en plus une donnée personnelle écrite en dur dans le texte envoyé (bloc, objet, sujet et description de F1, phrase de
  variante) : adresse e-mail, téléphone (préfixe `+33`, `0033`, `(0)`, `0` ou aucun, 9 chiffres en paires séparées ou non par espace, point
  ou tiret), n° de commande (`#` suivi d'un chiffre ou 5 chiffres de suite, comme le récapitulatif). Avant tout enregistrement,
  `validerModele` juge aussi le `.md` entier, prose comprise : adresse e-mail et téléphone refusés partout (rien n'entre dans l'historique,
  gardé sans limite de durée). **À trancher par Simon : le n° de commande dans la prose du `.md`** (non jugé aujourd'hui : les notes de T7,
  F1 et F2 citent des n° en exemple). Variables permises par code (`VARIABLES_PERMISES`) : celles de son fichier de référence, plus
  `{lien_portail}` pour un message ; l'aperçu et la validation ne fournissent qu'elles (T6 et T9 sans `{numero_commande}`, F2 sans la date
  de F3 ; F1 ne remplit que `order_number` et `tracking_number`). Un message est aussi validé sans prénom (R13 d : `{prenom}` hors de la ligne
  « Bonjour {prenom}, » refusé), T3 dans ses deux variantes. **À trancher par Simon : élargir une liste de variables.** Les 14 fichiers
  de l'époque passaient ; depuis la tranche 3a, les 91 codes (94 fichiers, dont 3 sans code) passent (`core/catalogue-modeles.test.ts`). Sont refusés aussi : bloc absent ou double, résidu, taille (20 000 caractères).
- **Moteur** : `jobs/brouillons.ts` (brouillon et ticket simulé) et `jobs/actions.ts` (rendu de la planification, du ticket F1 et de l'envoi)
  relisent le contenu actif au moment du rendu (`store/modeles.ts`, `sourceModelesReelle` : version active, sinon fichier). Une version en
  base que le parseur refuse lève `ErreurModele` comme un fichier invalide (brouillon `erreur`, `envoi_non_planifie_rendu`, annulation
  `rendu:` avec exception) ; une lecture en base en échec remonte : jamais de repli vers le fichier. Une version enregistrée entre la décision
  et l'envoi part (texte actif à l'instant). `jobs/rapport.ts` re-rend les tickets simulés et compare les réponses de l'équipe sur les modèles effectifs (version active, sinon fichier), lus une fois au début du rapport ; une lecture en base qui échoue fait échouer le rapport (pas de repli vers le fichier) et la section « Modèles utilisés » donne la source de chacun (version n° et empreinte, ou fichier).
- **Empreinte du modèle rendu** : à l'envoi, colonne additive `envois.modele_empreinte`, posée dans le même UPDATE que l'intention `prevu`
  (choix le plus simple ; une ligne rendue `planifie` par une limite de Gmail la garde jusqu'au `prevu` suivant). À la décision, par le champ
  existant `decisions.version_routeur` : `versionDuRouteur` (`jobs/passage.ts`) inclut l'empreinte des 14 modèles effectifs et des réglages
  `mode_<flux>` (`empreinteConfiguration`, qui reçoit aussi les réglages de décision ouverts, dont les positions `reponse_reclamation_en_cours` et `cloture_sur_remerciement` ; fermés, rien n'est ajouté), calculée une fois par passage après les migrations ; changer un modèle ou un mode change la version
  enregistrée (`deja_decide` ne dépend pas de la version : aucun fil n'est redécidé). La version est calculée au début du passage : le texte
  réellement rendu se lit dans `brouillons.modele_empreinte`, `tickets_simules.modele_empreinte` et `tickets.modele_empreinte` (F1 réel,
  remplacée à la reprise d'un ticket `echec`), écrits avec la ligne.
- **Écriture** (`store/modeles.ts`) : contenu validé avant la base, puis une transaction sous un verrou par code : empreinte effective relue
  (base, sinon fichier) et comparée à celle que la page a vue (champ caché `attendue`) ; différente ou absente : refus `version_changee`,
  rien d'écrit (jamais d'écrasement silencieux de la modification d'une autre personne) ; identique au contenu = rien d'écrit ; sinon
  l'ancienne active est désactivée, la nouvelle insérée active et la ligne `journal_reglages` écrite (clé `modele_<code>`, avant et après =
  empreintes, motif `enregistrement`, `retour_version_<id>` ou `retour_fichier`). Retour à une version antérieure en un clic : nouvelle
  version au même contenu, revalidée et journalisée. Retour au texte du fichier : la version active est désactivée (aucune copie en base,
  même identique au fichier), journalisée (avant = empreinte de l'active, après = celle du fichier) ; le fichier refait foi, corrections
  futures par Git comprises.
- **Catalogue H10 (tranche 3a, 2026-11-17, `docs/decisions-delegation.md`)** : 66 modèles nouveaux (T14 facture, T23 à T85, tickets F6 et F7),
  un gabarit par code dans `templates/` et une entrée par modèle dans `core/catalogue-modeles.ts` (nom, famille, variables, valeurs à
  renseigner, conditions de fait, statut), généré hors dépôt depuis le registre. Code `T<n>` ou `F<n>` ; la liste fermée est dans le code
  (`estCodeModele`), la base ne vérifie que la forme (migration 0043, `FORMAT_CODE_MODELE_BASE` de `store/schema.ts`) : ajouter un modèle
  ne demande plus de migration. Les nouveaux codes n'entrent pas dans l'empreinte de configuration ni dans le corpus du rapport
  (`CODES_ENVOYABLES`). Valeur à renseigner (H10) : marqueur `{A_RENSEIGNER:nom}` ; `remplir` lève `valeur_a_renseigner` à l'envoi (jamais
  parti), l'aperçu le montre « à renseigner : nom », l'enregistrement l'accepte si le nom est déclaré pour ce code (sinon `marqueur_inconnu`).
  Validation H11 : `enregistrerModele` pose `validee_par` (auteur) et `validee_le` ; `validerTexteEnVigueur` valide d'un clic le texte en
  vigueur (version active non validée, ou copie du fichier en version validée), journal `validation_version_<id>` ou `validation_fichier`,
  seulement pour les codes où la porte H8 s'en sert (`validationUtile` : fiches du moteur T19 à T22, catalogue H10) ; ailleurs la copie
  figerait le fichier (limite de la copie : suite `VALIDATION-FICHIER-FIGE`). Revue de la tranche 3a : `validerModele` refuse un lien hors
  https (`lien_non_https`), une balise HTML (`balise_html`), une date de livraison promise (`date_promise`, garde lexicale bornée) et un
  fragment de marqueur (`valeur_a_renseigner:fragment`) ; `enregistrerModele` refuse une valeur à renseigner effacée sans valeur
  (`valeur_effacee`, `valeursEffacees`, sous le verrou) ; `enregistrerTexte` refuse un lien saisi hors https (`valeurLienRefusee`).
  Les tickets F1 à F7 restent hors de la page de l'équipe ; `enregistrer`, `revenir`, `validerTexte` et `enregistrerTexte` les refusent à
  un rôle autre qu'admin (prouvé par appel des actions, `lib/droits-modeles.spec.ts`).
- **Page** `/modeles` (catalogue H10 en plus, section « Autres réponses types » : par famille, filtre « À compléter » et compteur sur les seules valeurs du texte,
  valeurs de condition listées à part, valeurs manquantes en mots simples) : les modèles du routeur et les tickets (14 au lot L5a, 25 depuis 0037 et 0039), version active (n°, auteur, date) ou fichier, empreinte, flux et mode (lien `/reglages`).
  `/modeles/<code>` : éditeur du `.md`, aperçu rendu par le serveur sur des variables fictives (rien n'est écrit), refus lisible, case de
  confirmation revérifiée côté serveur, historique (auteur, date, empreinte, diff ligne à ligne avec la précédente ou le fichier), retours.
  Vue de l'équipe (2026-11-19) : « Les changements de ce texte », qui et quand seulement (`components/historique-modele-equipe.tsx`).
  Server Actions de `app/(app)/modeles/commandes-modeles.ts`, session relue. Aucun appel à un LLM, aucune aide à la rédaction.
- **Canvas** : chaque nœud de sortie qui porte un code de message affiche son modèle (n° de version ou fichier) et le mode de son flux
  (`fluxDeDecision`), avec un lien vers `/modeles/<code>` et `/reglages` ; rien ne s'édite dans le canvas.
- **Droits** : toute adresse autorisée enregistre une version (Brow.X écrit ses modèles). Activation : tranché par H11 (2026-11-17),
  toute l'équipe, l'enregistrement vaut validation (voir « Catalogue H10 » ci-dessous). À trancher encore : la règle de donnée personnelle (5 chiffres de suite refusés, même un
  montant ; n° de commande dans la prose) ; une version enregistrée entre la décision et l'envoi part sans nouvelle décision.
- **Preuves** : suite racine (`core/modeles.test.ts`, `store/modeles.test.ts`, mutants : envoi ou brouillon qui ignore la base, repli
  silencieux, donnée personnelle non jugée dans le bloc ou dans la prose, variables non restreintes par code, validation sans prénom
  retirée, ancien motif de téléphone, conflit non contrôlé, retour au fichier sans désactivation, empreinte non posée sur l'envoi (assertion
  `toSQL` de `requeteMarquerPrevu`), le brouillon, le ticket simulé ou le ticket F1) ; base locale jetable (enregistrements, retour,
  journal, deux enregistrements simultanés sérialisés, seconde active refusée par l'index, mutant index retiré : accepté ; chemin réel
  `depotReel` + source en base jusqu'à `envois.modele_empreinte`) ; parcours `next start` équipe et admin, captures bureau et téléphone.
  Limites : rien n'a été joué sur Neon ; les fichiers de `templates/` sont lus par le serveur de l'application depuis `process.cwd()/../templates`
  (`application/lib/dossier-modeles.ts`), tracés pour Vercel par `outputFileTracingIncludes` (§7).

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
- **Fluidité** (Simon, 2026-11-11) : un client ou un dossier s'ouvre tout de suite, sans recharger ; Brow.X ne doit plus avoir besoin d'aller
  dans Gmail, ou presque. Chaque interaction est visible (messages, décisions, envois, tickets, commandes).
- **Messages en base, réglable dans l'application** (Simon, 2026-11-11) : texte chiffré, fil reconstruit et gardé, durée de conservation
  réglable ; ou métadonnées seules (date, sens, type, classification, n° de commande). Le passage ne lit alors dans Gmail que les messages
  nouveaux. Clé de chiffrement côté serveur, purge à l'échéance ; l'accord de traitement avec Brow.X doit couvrir ce stockage.
- **Un client, plusieurs adresses (lot L7b, 2026-11-12 ; historique complet depuis le 2026-11-13).** Deux adresses d'un même client sont reliées par le client Shopify : la fiche
  `/clients/shopify/<id>` réunit l'adresse du client et celles de ses commandes, hache chacune (`hacherDemandeur`, même normalisation que le
  passage) et lit les dossiers de toutes ces empreintes en une requête. Une adresse n'est jamais gardée.
  **Portée `read_all_orders` accordée (sonde du 2026-11-13) : l'historique complet est lisible ; la fenêtre de 60 jours reste une
  décision de routage.** Les adresses secondaires viennent des commandes lues par la fiche (250 au plus, voir CRM business). La fiche
  n'affiche plus d'écart de fenêtre.
- **CRM sur les clients Shopify (lot L7b, 2026-11-12, demande de Simon).** « La fiche client Shopify tient lieu de CRM. »
  - `/clients` : les clients Shopify, du plus récemment modifié au plus ancien, 25 par page, pagination par curseur (`?apres=`, un curseur
    de date, jamais un nom). Colonnes : nom, commandes, montant dépensé, tags, dossiers SAV (ouverts / total), dernier dossier, dernière
    commande. Les dossiers sont joints par l'empreinte de l'adresse du client Shopify, en une seule requête pour la page
    (`resumeParEmpreintes`). Un client Shopify n'est joint que par son adresse principale ; la fiche réunit toutes les adresses.
  - Onglet « Avec un dossier SAV » : la liste tirée de la base (les 50 derniers clients actifs), enrichie du nom Shopify retrouvé par les
    commandes que leurs dossiers citent, en une requête groupée. Le nom n'est affiché que si l'empreinte de l'adresse de la commande est
    celle du client (une commande citée peut être celle d'un autre). Shopify indisponible : la liste de la base reste lisible, par empreinte.
  - `/clients/shopify/<id>` : identité, adresses e-mail, téléphone, tags, commandes (20 plus récentes) avec l'état Shopify et l'état Futurlog
    gardé en base, dossiers SAV de toutes ses adresses (ouverts puis clos). `/clients/<empreinte>` renvoie à cette fiche quand un client
    Shopify est retrouvé.
  - Limites de lecture : le téléphone n'est demandé que par la fiche (donnée client protégée : un refus ne casse pas la liste) ; la
    recherche retire les opérateurs booléens de Shopify (« - » en tête, OR, AND, NOT) ; l'onglet « Avec un dossier SAV » lit au plus 40
    numéros de commande par page (au-delà, les derniers clients restent sans nom) et écarte un n° cité qui n'est pas une commande Shopify.
  - Recherche (barre et page) : nom, adresse e-mail, téléphone ou n° de commande, en POST (Server Action), comme avant. La saisie ne
    sert que de variable GraphQL : jamais dans une URL, jamais journalisée ; le résultat ne porte que le nom affiché, l'identifiant et le
    nombre de commandes. Seul l'identifiant numérique du client Shopify est permis dans une URL. Une recherche n'a pas de page suivante
    (affiner la saisie : 8 résultats au plus).
  - Données personnelles : nom, adresses, téléphone ne vivent que le temps du rendu côté serveur (mode « métadonnées seules »), rien en
    base ni en journal. Lectures `query` seules ; portées `read_customers` et `read_orders` déjà accordées. Noms de champs de la
    documentation Admin GraphQL 2026-01, pas encore vérifiés par un appel réel.
- **CRM business (lot L17, 2026-11-13).** Segments, tri, filtres et fiche chiffrée sur les clients Shopify, et page `/business`. Segments
  et fiche lus en direct dans Shopify, rien de personnel n'est gardé en base. Les ventes et les produits viennent depuis le 2026-11-15
  d'un agrégat quotidien sans donnée personnelle (`ventes_jours`, `ventes_jours_produits`, `docs/architecture.md` §12), avec repli sur la
  lecture directe annoncé comme tel tant qu'il est vide ou incomplet.
  - Segments (`SEGMENTS`, libellés dans `application/lib/libelles.ts`) : **Acheteurs** (au moins une commande) ; **Fidèles** (3 commandes
    ou plus au total, dont une dans les 12 derniers mois) ; **Grands comptes** (montant dépensé de 1 000 € ou plus, `SEUIL_GRAND_COMPTE`) ;
    **À risque** (2 commandes ou plus, aucune depuis 180 jours) ; **Nouveaux** (première commande il y a moins de 90 jours) ; **Pros**
    (étiquette Shopify `pro`, constante `ETIQUETTE_PRO`).
  - Mesure du 2026-11-13 sur les vraies données : Shopify accepte toutes les conditions de segment. Compteurs affichés : acheteurs
    10 073, fidèles 1 177, grands comptes 88, à risque 829, nouveaux 2 654. Le segment Pros vaut 0 : le nom de l'étiquette Shopify des
    professionnels est à confirmer par Brow.X.
  - Liste : onglets par segment, compteur exact, tri par clic sur l'en-tête, filtres en haut. Sur téléphone, l'en-tête est masqué : pas de tri.
  - Fiche (`/clients/shopify/<id>`, bloc Activité) : nombre de commandes, montant dépensé, panier moyen réel, cadence entre commandes
    ((dernière − première) ÷ (n − 1)), jours depuis la dernière commande, taux de SAV (dossiers ÷ commandes, en %). Elle lit 250 commandes
    au plus ; au-delà, la mention « partiel » s'affiche.
  - Page `/business` : remplacée par Mes chiffres (vague 2, 2026-11) : socle et Ventes, Produits et fiche produit, Clientèle, SAV et Relances,
    lus dans la base de l'application : les ventes ne sont pas lues dans Shopify à l'affichage. Les comptes des relances (groupes, paniers abandonnés) sont lus dans Shopify, gardés cinq minutes ; « Actualiser » relit les commandes dans Shopify ; « Détails de la boutique » (administration, index) y lit segments, nombre de commandes et meilleurs clients.
    Description et règles : `docs/ux-equipe.md` §3.6 ; mode d'emploi : `docs/mode-emploi.md` §9.
  - Limites : le tri par date de création n'a pas été sondé (lot L17) ; une condition refusée affiche « ? » pour ce seul segment.
    « Fidèles » compte 3 commandes au total, dont une dans les 12 derniers mois, et non 3 commandes sur 12 mois. Le panier de la liste
    est un proxy (montant dépensé ÷ commandes), celui de la fiche est réel. Le seuil de 1 000 € est à confirmer par Simon.
- **Actions CRM** (Simon, 2026-11-11) : envoyer depuis l'application un message manuel hors flux (écrit par un membre de l'équipe, jamais
  par l'IA) ; lancer un flux à la demande. Chaque action est journalisée (qui, quand, quoi).
  - **Envoi manuel, fait (lot L6, 2026-11-12, décision de Simon : « par le prochain passage »).** Le formulaire « Répondre » de la page
    dossier n'envoie rien : l'application écrit le message dans un **brouillon Gmail marqué** du fil (To = From = la boîte SAV, jamais la
    cliente ; première ligne `LIGNE_MANUEL`, `connectors/gmail-brouillons.ts`), enregistre l'intention dans `envois_manuels` (migration 0014 :
    auteur, empreinte HMAC du texte, identifiants, statut ; **jamais le texte**, qui attend l'accord de traitement) et lance un passage
    **« manuels seulement »** (mode `manuels` de `passage.yml`, `force` ; §6). Le module d'écriture unique (`jobs/actions.ts`, `traiterManuels`) envoie la ligne au début de tout passage non
    rejeu, quel que soit son mode, avec les contrôles d'un envoi automatique : brouillon relu (marqueur, To = la boîte, fil, empreinte du
    texte), fil relu (aucun message depuis celui auquel on répond : sinon annulé avec exception, l'équipe relit), destinataire relu et même
    demandeur que le dossier, sans fenêtre horaire (lot L15 : un message de dossier part au prochain passage, week-end et jours fériés compris), plafond C14 partagé, `prevu` avant l'appel (C16), issue ambiguë jamais renvoyée. Une
    seule ligne en attente par fil (index unique partiel). Le mode du passage, le mode du flux et le disjoncteur ne s'appliquent pas
    (décision humaine, hors flux) ; l'interrupteur d'arrêt et le réglage `envoi_manuel_actif` (absent = coupé, ouvrir : administration,
    couper : toute adresse autorisée) s'appliquent. Annulation depuis la page tant que la ligne est `planifie`. Le routeur ne décide pas
    un fil qui a une ligne en attente (compte `message_manuel_en_attente`, curseur retenu pour le relire). La chronologie montre statut,
    auteur, date, motif d'annulation. Variables : `SAV_MAILBOX` et les accès Google de l'application ; le jeton `gmail.modify` de
    `scripts/gmail-authorize.mjs` suffit (un jeton en lecture seule fait refuser avec `brouillon_non_cree`). L'application n'appelle que la
    lecture, `drafts.create` et `drafts.delete`, jamais `messages.send`.
    **Passage manuels et suivi** : la ligne `passages` porte `manuels_seulement` dès son ouverture. La veille (`passage_manquant`), le
    disjoncteur (2 passages de suite en échec classifieur) et la carte « Dernier passage » l'écartent : il ne lit ni ne décide aucun fil.
    Le groupe de concurrence de `passage.yml` est distinct pour `manuels`, sinon GitHub remplace le run planifié en attente par le dernier
    manuels mis en file.
    **Envoi manuel d'issue incertaine (lot L7a, Simon, 2026-11-12 : « tu tranches »)** : une ligne `ambigu` (le message est peut-être parti, avec
    retard) bloque le fil comme une ligne en attente (`STATUTS_MANUEL_BLOQUANT`) : le routeur ne le décide pas (compte `message_manuel_incertain`,
    curseur retenu pour le relire), l'application refuse un nouveau message (`envoi_manuel_incertain`) et la relance du flux, `executerUn`
    laisse attendre l'envoi automatique (compte `envoi_manuel_incertain` ; périmé à 3 jours, il est annulé avec exception). Pas de durée :
    le blocage dure jusqu'à sa levée. Levée par la réconciliation (notre Message-ID trouvé dans le fil : `envoye`), ou par un geste humain :
    bouton « Lever le blocage » sur la ligne de la chronologie, administration seulement, case « J'ai vérifié dans Gmail que ce message n'est
    pas parti » (revérifiée côté serveur). Forme retenue : le statut existant `annule`, `annule_par` = l'admin, détail
    `leve_par_equipe_non_parti`, sans migration (la contrainte de statut et l'index unique ne bougent pas, la réconciliation s'arrête d'elle-même) ;
    ligne de journal `envoi_manuel_leve` dans la même transaction. Une ligne `ambigu` sortie de la fenêtre de réconciliation n'est plus jamais
    réconciliée : seule la levée la libère. Tant qu'elle dure, le curseur de Gmail reste avant le fil bloqué : les fils plus récents sont relistés
    à chaque passage, sans être relus s'ils n'ont pas changé (lecture incrémentale). L'index unique ne couvre pas `ambigu` : la barrière d'un
    nouveau message est le contrôle de l'application (une ligne passe de `prevu`, couvert par l'index, à `ambigu`, lu par le contrôle).
    **Jamais deux réponses dans un même dossier** (lot L12, revue finale du 2026-11-12) : les contrôles ci-dessous valent pour le fil ET pour
    ses fils frères, c'est-à-dire les autres fils du MÊME dossier (`dossiers_fils`, jamais l'empreinte du demandeur : deux commandes font deux
    dossiers, donc deux réponses permises). Un envoi en cours (automatique `planifie`, `prevu`, `ambigu` ; ligne manuelle en attente ou `ambigu`) ou parti après le message de la cliente sur un fil frère bloque le message manuel
    (`reponse_en_cours_autre_fil`, `reponse_deja_partie_autre_fil`), la cible d'une campagne et la relance du flux. Depuis le lot L14
    (2026-11-13), un ticket F1 `prevu` ou `ambigu` ne bloque que la relance (mention gardée), pas le message manuel ; au passage, `executerUn`
    annule l'automatique avec exception, et le geste humain l'emporte sur un automatique encore planifié (`executerUnManuel` ne refuse que si
    l'autre réponse est peut-être partie). Preuve : `jobs/jamais-deux-reponses.test.ts` (sondes de la revue, vrais dépôts sur base jetable).
    **Fils frères, lecture et levée (lot L14, 2026-11-13).** La règle du fil s'applique à chaque fil frère, en base et dans Gmail, sur
    l'union des dossiers. Un fil frère supprimé dans Gmail (404) est compté ; il ne bloque ni l'application ni le passage. Une panne de
    Gmail, si (`gmail_indisponible`). `envoye_le` est l'heure réelle de l'envoi. La levée par l'administration s'applique aussi à un
    envoi automatique `ambigu`. Limites : tickets F1 sans lien symétrique entre fils frères ; relecture Gmail en 1 + N lectures, sans
    plafond ; un envoi `ambigu` sans `dossier_id` ne se lève pas (documenté) ; une réponse tapée dans Gmail sur un fil sans ligne en base
    n'apparaît pas dans le dossier de ce fil.
    **Levée d'une réclamation Futurlog incertaine (lot C, 2026-11-19, `LEVEE-TICKET-AMBIGU`).** Un ticket `ambigu`, ou `prevu` depuis plus d'une heure,
    se lève dans les détails techniques de la demande (bouton « Lever la réclamation », administration seulement, case « J'ai vérifié dans MyFuturLog
    qu'aucun ticket n'existe pour cette commande ») : statut `leve` (migration 0048), journal `ticket_futurlog_leve` dans la même transaction
    (`store/reglages.ts` `leverTicketAmbigu`). Levé, il n'est plus une réclamation ouverte (G13, attentes, Journal du jour) ni un blocage de relance, et
    `requeteReserverTicket` ne le reprend jamais (seul `echec` est repris). Aucun appel à Futurlog. Le détail d'origine reste sur le ticket ; le journal
    garde dans `avant`, en JSON, le statut, le détail et la date d'issue d'avant la levée. Un ticket réellement créé chez Futurlog mais resté sans
    numéro chez nous ne se lève pas ainsi : suite `LEVEE-TICKET-EXISTANT`.
    **Rattachement tardif lu (lot C, `RATTACHEMENT-TARDIF-LECTURE`).** `dossiers.rattache_a` est lu dans les deux sens (`store/dossiers.ts`
    `lireRattachements`) et rendu en liens dans « Ce que j'ai vérifié » (`components/rattachements.tsx`), jamais un numéro de demande.
    **Enquête, dernier e-mail par ticket (lot C, `ENQUETE-MAIL-PAR-TICKET`).** Chaque e-mail Futurlog est lu avec le code du ticket qui le porte ; un seul
    ticket : fait `mail_futurlog_dernier` inchangé (empreinte stable) ; plusieurs : `mail_futurlog_dernier_<code>` par ticket (`core/enquete.ts`).
    Le nombre de tickets est celui du dossier, pas celui des e-mails : un ticket sans e-mail vaut `aucun`, un e-mail sans ticket du dossier
    `mail_futurlog_dernier_sans_ticket` (revue adverse du lot C).
    **Jamais deux réponses à la même cliente, sur un fil** (relecture du lot) : l'application refuse (`reponse_automatique_en_attente`) un message sur
    un fil qui a un envoi automatique planifié, prévu ou d'issue inconnue ; le contrôle du fil (application et passage) refuse aussi quand un
    de NOS envois, automatiques compris, est parti après le message de la cliente (`reponse_deja_partie`, annulé avec exception au passage) ;
    `executerUn` laisse attendre un envoi automatique tant qu'une ligne manuelle attend sur le fil (compte `envoi_manuel_en_attente`), puis
    il est annulé (`nouveau_message`) si le message manuel est parti. Envoi manuel coupé : la ligne attend, mais le fil est relu à chaque
    passage ; un message arrivé ou une réponse automatique partie l'annule avec exception (compte `manuel_annule`). Une exception n'est écrite que
    si la ligne a vraiment changé (une ligne que l'équipe vient d'annuler ne laisse aucune alerte). Brouillon rangé hors du fil par Gmail : refusé
    tout de suite, brouillon supprimé. Réglage illisible : envoi manuel fermé, la page du dossier reste lisible. Texte : ZWJ et ZWNJ (émojis
    composés) acceptés, comme le décodeur de Gmail ; les autres caractères de contrôle ou de format sont refusés. Après l'envoi de la demande,
    l'écran annonce l'heure de départ réelle (prochain passage, sans fenêtre horaire, pour un message de dossier ; fenêtre d'envoi C2 pour une campagne ; âge de 5 minutes du message de la cliente (30 jusqu’au 2026-12-20)), pas « dans quelques minutes ».
    **Prise de main et rendu au service (lot L15, 2026-11-13)** : un membre de l'équipe prend la main sur un fil ou sur tout le dossier, et le rend au service. Ouvert à toute adresse autorisée, journalisé. Prendre la main annule dans sa transaction les envois automatiques `planifie` et `prevu` du fil (exception `envoi_annule_fil_repris`, « réponse annulée, fil repris », version `main-prise`) ; un envoi `ambigu` reste en place, son issue étant inconnue. Rendre au service est refusé si une réponse est en cours (automatique ou manuelle) ou si l'équipe a répondu dans Gmail, avec le motif affiché.
    **Signature et coupures (lot L15)** : le formulaire « Répondre » est prérempli avec « Belle journée à vous, » puis « L’équipe Brow.X Professionnel », modifiable. Un message réduit à la signature est refusé. Un bouton désactivé affiche la raison de la coupure (arrêt, envoi manuel coupé, réglage illisible, fil bloqué, jeton absent) ; le champ reste toujours saisissable.
    **Catégorie (lot L15)** : la catégorie est affichée sur chaque décision du dossier.
    **Péremption d'une ligne manuelle** (Simon, 2026-11-12) : 3 jours après sa création, comme les envois automatiques ; une ligne périmée est
    annulée avec exception (`envoi_perime`, `jobs/actions.ts`, `executerUnManuel`).
  - **Flux relancé à la demande pour un fil, fait (lot L7a, 2026-11-12, Simon : « tu tranches »)**. Usage : un dossier sorti en exception ou en
    ombre ; l'équipe a corrigé la cause (modèle, état, réglage) et veut que le service redécide ce fil. Bouton « Relancer le flux » de la page
    dossier (fil choisi s'il y en a plusieurs), ouvert à toute adresse autorisée depuis le lot L15 (2026-11-13) ; une re-décision peut faire partir un envoi, et les contrôles d'envoi restent la dernière barrière, case de confirmation qui
    nomme l'effet. L'application contrôle d'abord (`application/lib/relance-fil.ts`) : identifiant du fil (16 caractères hexadécimaux), arrêt
    général, fil du dossier, puis **jamais deux réponses** (`jobs/relance-fil.ts`, règle commune avec le passage) : refus nommé si le fil a un
    envoi automatique `planifie`, `prevu` ou `ambigu` (`envoi_automatique_en_attente`), une ligne manuelle en attente (`message_manuel_en_attente`)
    ou `ambigu` (`message_manuel_incertain`), un ticket F1 né d'une décision du fil `prevu` ou `ambigu` (`ticket_f1_en_cours`), ou un de nos
    envois dans le fil après le dernier message de la cliente (`reponse_deja_partie`, fil relu dans Gmail). Puis l'intention est journalisée
    (`journal_reglages`, clé `relance_fil`, avant = empreinte du fil, sha256 tronqué à 16 comme les journaux du passage, jamais une adresse ;
    après = `fil`), le passage **`fil`** est lancé (§6), et l'issue de l'appel GitHub est notée sur la même ligne. Le passage refait les mêmes
    contrôles avant de décider (compte `relance_refusee_<motif>`) ; les contrôles d'`executerUn` restent la dernière barrière (C4, C16).
    Re-décision : une décision de plus pour le même message, sous la version `<version du routeur>+fil:<n° du passage>` (`decisions` est unique
    sur message et version) ; l'état du fil est réécrit, donc le passage suivant compte `deja_decide` ; le dossier reste le même ; la décision
    s'affiche dans la chronologie. Dans les compteurs (canvas, disjoncteur), elle remplace la décision d'origine : seule la plus récente décision
    non rejeu d'un message compte (`decisionLaPlusRecente`, `store/db.ts`). En mode `envoi`, un ticket Futurlog (F1) peut être ouvert tout de suite,
    pendant le passage `fil`, après un contrôle du disjoncteur (contrôle en échec : aucune décision, passage en échec) ; l'e-mail qu'elle planifie
    part au passage suivant : le passage `fil` n'exécute aucun envoi dû.
  - **Campagnes SAV sur une sélection de dossiers, fait (lot L9, Simon, 2026-11-12)**. Une campagne agit sur des dossiers EXISTANTS, chacun
    dans son propre fil avec la cliente : jamais un envoi en masse hors fil, jamais une adresse qui n'a pas écrit au SAV. Les campagnes marketing
    (§3 ter) sont un autre écran, `/marketing`. Pages `/campagnes` (liste, issues comptées), `/campagnes/nouvelle` (critères et aperçu),
    `/campagnes/<id>` (cibles, issue, lien vers chaque dossier) ; la chronologie d'un dossier montre ses campagnes. Administration seulement.
    Critères en listes fermées : flux, état (ouvert ou clos), route et motif de la dernière décision, exception, période de dernière activité
    (`dossiers.maj_le` : décision, rattachement ou relance, pas la date du message ; jours de Paris), commande citée. Une valeur hors liste est refusée, jamais ignorée. Fil retenu : celui de la dernière décision, sinon le plus
    récent. Exclusions affichées avec leur motif : aucun fil, demandeur inconnu, fil déjà ciblé (un fil rattaché à deux dossiers :
    le plus récent seul), même cliente (deux dossiers d'une cliente : le plus récent seul, même s'il est bloqué), puis la règle de la relance
    d'un fil (L7a). Au plus 50 cibles ;
    au-delà de 100 dossiers, affiner. À la création, la sélection est recalculée par le serveur ; la case de confirmation nomme l'effet et le
    nombre de cibles, et ce nombre est revérifié (`selection_changee`). Arrêt général refusé ; `envoi_manuel_actif` exigé pour un message.
    Tables `campagnes` et `campagnes_cibles` (migration 0015), `envois_manuels.campagne_id` ; aucun texte en base, seulement son empreinte.
    Journal : `journal_reglages`, clé `campagne`, avant = type, après = `<id>:<nombre de cibles>`, auteur ; une relance du passage depuis la
    page : avant = `reprise`, après = `<id>:<cibles sans issue>`, issue de l'appel GitHub en motif.
    Type **`message`** : texte écrit par l'équipe, jamais par l'IA, le même pour chaque cible. Une Server Action par cible, appelée en boucle
    par le navigateur avec une barre de progression : droits refaits, empreinte du texte comparée à celle de la campagne, cible prise de façon
    atomique, puis exactement le chemin de l'envoi manuel (L6, mêmes contrôles et mêmes refus, `campagne_id` posé). Puis UN passage `manuels`. Les campagnes gardent la fenêtre d'envoi 10 h 30 - 20 h 30 en semaine, 19 h 00 - 20 h 30 le dimanche, jamais le samedi (lot L15, 2026-11-13 ; fenêtre étendue par Brow.X le 2026-11-30, avant : 10 h 30 - 17 h 30, jours ouvrés) ; seul le message de dossier part sans fenêtre.
    Un refus passager (arrêt, envoi manuel coupé, Gmail indisponible) arrête la boucle et libère la cible. Reprise depuis la page de la
    campagne : texte ressaisi, vérifié contre l'empreinte ; une cible restée `en_cours` plus de 2 minutes est reprise ; une ligne manuelle déjà
    écrite pour la cible n'est jamais doublée. La fin (`terminee`, puis le passage `manuels`) est refusée (`cibles_restantes`) tant qu'une
    cible est à traiter ou en cours : une cible prise par un onglet fermé n'est jamais abandonnée sous une campagne close. Type **`relance`** : le passage `campagne` (§6) redécide le fil de chaque cible dans le mode en
    vigueur, avec les contrôles de la relance d'un fil ; une issue par cible. Une cible reste sans issue si la lecture Gmail échoue de façon
    passagère, si le lancement est incertain ou refusé, sans jeton, ou si le verrou n'est pas obtenu : la campagne reste en cours et la page
    de la campagne offre « Relancer le passage » (journalisé, ouvert à toute adresse autorisée depuis le lot L15). **Jamais deux réponses** : les contrôles L6 et L7a s'appliquent à
    chaque cible au moment de l'envoi ou du passage, pas seulement à l'aperçu.
  - **Reste à faire** : pièces jointes dans un message manuel ; texte chiffré. **À trancher par Simon** : lancement d'un passage `manuels` par une
    adresse non administratrice (le lot le permet, journalisé `envoi_manuel` dans `journal_reglages`).
    **Bouton « Lancer le passage maintenant » (lot L7a, corrigé)** : il lance le passage dans le mode en vigueur (`courant`, §6), plus un mode
    choisi. Un passage lancé en `ombre` alors que `mode_cron` serait `envoi` consommait les fils nouveaux : ils seraient restés `deja_decide`,
    sans réponse automatique.

## 3 quinquies. Journal du jour (tranche 4 du plan H9, 2026-11-17)

Page `/journal` (`application/app/(app)/journal/page.tsx`, rendu `components/journal-jour.tsx`, fonctions pures `lib/journal.ts`, chargement
`journal/loading.tsx`) : les lignes du rapport quotidien, pour un jour de Paris de minuit à minuit (`?jour=AAAA-MM-JJ`, validé strictement ; refusé ou
futur : aujourd'hui, et la page le dit ; l'e-mail couvre de 20 h 15 à 20 h 15, les comptes ne coïncident pas), avec la navigation jour précédent, jour
suivant et retour à aujourd'hui. Même composition que l'e-mail (`store/journal-jour.ts`, `composerJournal`, même filtre) ; sous chaque ligne, un lien vers
chaque demande concernée, nommé comme le titre de sa page (« Camille E., suivi de colis », nom par la même lecture que la liste des demandes,
`lib/noms-clients.ts`, rendu d'abord sans nom sous `Suspense` ; jamais le n° de la demande, `docs/ux-equipe.md` §1), douze au plus puis « et N autres »
sans lien (suite `JOURNAL-ET-AUTRES-LIEN`). Ce qui est une photo du présent (attente, réclamations à valider, sujets en pause, mode d'observation) n'est
montré que le jour même (`present` de `composerJournal`) ; un jour passé renvoie au journal d'aujourd'hui. Page de l'équipe, sans garde d'administration ;
pas d'entrée de menu en plus (le menu de l'équipe garde six entrées, `docs/ux-equipe.md` §2) : « Aujourd'hui » est active sur `/journal` (`lib/role.ts`,
`aussi`), et l'écran Aujourd'hui porte le lien « Voir le journal du jour ». Route ajoutée à la garde des mots (`scripts/verifier-mots-equipe.ts`).
Lecture en échec : « Le journal n'a pas pu être lu », jamais une page vide. Fiches de feu vert de remboursement (tranche 5) : voir §3 sexies ; aucune action d'argent n'est exécutée par le service. Tranche 3c : « Modèle prêt, valeur à renseigner, « … » : n (simulation). À compléter dans Réponses types. » dans À faire
(simulations d'étape `moteur_valeur_a_renseigner` de la fenêtre) et, le jour même, « Suivi des conversations (en essai, rien n’est envoyé), en attente » par type et
ancienneté (`store/conversations.ts`, `attentesParType`), absente tant qu'aucune conversation n'attend.
L'ordre des sections suit le brief de la tranche 4 (ce qui attend un clic, ce que le service a fait, l'attente, les anomalies) ; `decisions.md` de H9
prévoyait aussi « actions d'argent » et « modèles incomplets », absents tant que leurs mécanismes n'existent pas.

## 3 sexies. Fiche de feu vert du remboursement (tranche 5 du plan H9, 2026-11-19)

Table `fiches_remboursement` (migration 0046, `store/schema-remboursements.ts`, magasin `store/remboursements.ts`, règles pures `core/remboursement.ts`).
Une fiche dit pourquoi (règle de montant du registre, `docs/decisions-delegation.md`), pour quelle commande, le montant proposé en centimes et ce qui
manque pour le calculer ; jamais un texte de la cliente. États : à valider, à faire dans Shopify, faite, refusée, sans objet (migration 0047, `sans_objet_par`, `sans_objet_le`). Une fiche ouverte au plus par commande
(index unique partiel), une seule par commande et règle ; une fiche simulée (ombre) reste à valider et n'accepte aucun geste (CHECK).
Création : aujourd'hui en ombre seulement (`jobs/ombre-humain.ts`, `ficheDeRang`, compte `ombre_fiche_remboursement_*` du bilan), quand la demande de
remboursement est lue (ni question de suivi « où en est », « quand serai-je remboursée », ni refus explicite), la commande ancrée, la voie 1 tenue et rien
n'est déjà remboursé. Règles conclues : annulation avant expédition (commande annulée, UNFULFILLED, aucun colis, état Futurlog 1, 25 ou 6), sinon
« sans règle » ; jamais « colis non retiré, revenu » sur l'état 70, qui veut dire « Disponible au point de retrait » (revue argent du 2026-11-19).
Montant : aucun montant ferme quand une partie est déjà remboursée (manque `deja_rembourse_partiel`) ; le total payé est un manque quand la règle ne le
lit pas (plafond non vérifié). Une fiche réelle ouverte retient sa demande : jamais close par l'inactivité (`store/dossiers.ts`,
`ficheRemboursementOuverteDe`, dans `estClos`, `closEnSql` et `requeteCloreInactifs`). La fiche réelle, née dans la transaction d'envoi, est une suite
(`tasks/todo.md`, REMBOURSEMENT-FICHE-TRANSACTION-ENVOI).
Écrans : page `/remboursements` (équipe et administration ; sections à valider, à faire dans Shopify, essais ; états vide et illisible), bloc
« Remboursements » de la page d'une demande, lien sur Aujourd'hui (fiches réelles à valider), attente « Un geste de votre équipe »
(`store/attentes.ts`, `dossiersEnAttente`), entrée de menu « À confirmer » (D7, H12 b : remboursements à valider et actions à confirmer) avec leur nombre, fiches de la cliente sur sa fiche
(`components/suivi-cliente.tsx`, `fichesDesDossiers`). Composant pur `components/fiche-remboursement.tsx`. Actions serveur
`app/(app)/remboursements/commandes-remboursement.ts` : « Je valide ce remboursement » (case de confirmation), « Je refuse » (motif de 3 à 500
caractères), « Je l'ai fait dans Shopify », « Remettre à valider » (`annulerValidation` : fiche validée remise à valider, qui l'avait validée gardé au
journal `remboursement_validation_annulee`), « Clore ce remboursement » (`classerSansObjet` : fiche ouverte close sans objet, journal
`remboursement_sans_objet`), chacun avec sa case de confirmation ; mises à jour conditionnelles sur l'état attendu (double clic ou deux personnes : une seule écriture, la seconde
lit « déjà »). Lot D (`docs/architecture.md`, montants lus et relecture) : « Je valide » et « Je l'ai fait dans Shopify » relisent la somme déjà remboursée (`perimee`, `rien_rembourse`, différence écrite, `validee_non_relue` et `faite_non_relue` quand Shopify ne répond pas). Valider n'exécute rien : aucun appel d'écriture Shopify n'existe (exécution après le clic : suite REMBOURSEMENT-EXECUTION-APRES-CLIC,
accord de Simon). Rapport quotidien et Journal du jour : fiches créées, validées, refusées, faites, en essai ; à valider et à faire dans Shopify avec
l'ancienneté de la plus ancienne (`lireFichesJournal`).

## 3 quater. « Répondre » : réponses types, proposition, réponses de l'équipe (Simon, 2026-11-15)

Dans la section « Répondre » d'une demande (`application/app/(app)/dossiers/[id]/`, composant `components/reponses-types.tsx`), trois gestes posent du texte dans le champ « Votre réponse », toujours modifiable ; aucun n'envoie.
- **Réponses types** : un sélecteur liste les neuf messages de Brow.X (version active, `store/modeles.ts`) puis les réponses enregistrées par l'équipe. Choisir remplace le texte du champ, variables remplies depuis la demande (prénom et nom Shopify ou en-tête Gmail, n° de commande s'il n'y en a qu'une, n° de suivi s'il n'y en a qu'un, e-mail de la cliente). Une variable sans valeur reste écrite (`{prenom}`), est dite sous le champ en mots simples et COUPE le bouton Envoyer ; le serveur la refuse aussi (`variable_restante`, `lib/envoi-manuel.ts`, donc aussi pour les campagnes). Sans source gardée : téléphone, adresse, lien de suivi (il porte souvent le code postal).
- **Proposer une réponse** : voir `docs/agent-ia.md`, brique 3 (même proposeur, interrupteur, plafond, filtre). Lot K6 (2026-11-19) : si `geste_reponse_base` vaut `confirme`, le bouton tente d'abord la réponse tirée de « Base de connaissance » (`docs/agent-ia.md`, brique 5 ; `lib/proposer-base.ts`) et reste ouvert même si le proposeur d'avant est coupé (`etatBoutonProposer`) ; étiquette « Tirée de ce que le service sait, à relire », liste « Informations utilisées » avec liens, id de la ligne `reponses_base` dans un champ caché `proposition_base`. Le serveur recalcule l'origine de l'envoi (`origineEnvoi` : `base_telle_quelle` si le texte est le gabarit rempli, `base_modifiee` sinon, `humain` pour un id d'un autre dossier, simulé ou illisible ; chaque variable bornée à sa forme, une phrase ajoutée compte `base_modifiee`). Une réponse déjà prête n'est reposée qu'après l'admissibilité rejouée (sortie, dernier message, premier message).
- **Enregistrer comme réponse type** : depuis le bloc Répondre (texte en cours de frappe) ou depuis un message de l'équipe de la conversation (application ou Gmail ; jamais le service, la cliente ni un tiers ; zone modifiable préremplie du texte propre, sans citation ; `components/enregistrer-reponse.tsx`), et lien « Enregistrer la réponse de votre équipe » dans la carte « Le service aurait… ». Titre, puis aperçu du texte avec les valeurs de la demande remplacées par des variables ; refusé si un e-mail, un téléphone, un n° de commande hors variable, un prénom écrit après « Bonjour », un mot de l'équipe (`lib/mots-equipe.ts`) ou une promesse (date, délai, remboursement, geste : règles du filtre de `core/proposition.ts`) reste lisible, ou tout lien autre que celui du portail (`lien`, un lien de suivi porte souvent le code postal), (`lib/reponses-equipe.ts`). Rappel sous l'aperçu : « Vérifiez qu'il ne reste aucun nom ni détail propre à cette cliente. » Le serveur refait tout au clic, sur le texte du champ. Table `reponses_equipe` (migration 0025).
- **Gestion** : la page /modeles liste les réponses de l'équipe (qui, quand), renommer et supprimer (`modeles/commandes-reponses-equipe.ts`). Droits : équipe et administration.
- Usage manuel seulement : le routeur et les envois automatiques ne les lisent jamais (test statique `store/reponses-equipe.test.ts`).
- **Modèles appris à personnaliser** (voie C, 2026-11-24 ; `components/modeles-appris.tsx`) : section « Appris par le service » de /modeles. Un modèle non coupé dont le gabarit porte au moins un marqueur « [à personnaliser : … ] » (détection `marqueursAPersonnaliser` de `core/a-personnaliser.ts`, importée : aucune seconde expression) est compté en tête de la section (« n modèles à personnaliser »), filtrable (« Tous » / « À personnaliser », paramètre `appris-voir=a-personnaliser`, distinct de `voir` du catalogue et de `appris` des retours), étiqueté « À personnaliser » (famille attention). Dans le texte, chaque marqueur est une case `.rt-a-renseigner` qui montre son libellé seul ; sous le texte, « À remplir dans le texte : » liste les libellés, puis « Ce modèle ne peut pas partir tant qu'une case à personnaliser reste dans le texte. » Un modèle appris n'a pas de page à lui : sa ligne tient lieu de fiche. Une correction acceptée qui retire le dernier marqueur fait passer un modèle né inactif à cause de ses marqueurs à « Essayé en observation » (`store/redactions.ts corrigerAppris`, `core/redaction.ts etatApresCorrection`) ; un marqueur restant le laisse « Appris » ; un accusé de pièce reste « Appris » même corrigé. Chaque ligne dit son état en une phrase (`lib/modeles-appris-etat.ts`), et le retour « Modèle corrigé. » dit où le lire (VOIEC-APPRIS-PLAFOND-1124, `docs/decisions-delegation.md`). Preuve : `lib/modeles-appris.spec.ts` (gabarits produits par `controlerRedaction`).

## 3 octies. « Mise en service » : mesure par conversation entière (2026-11-24)

Section en tête de `/mise-en-service` (Espace Simon ; `components/mesure-fil.tsx`, lecture `lib/mesure-fil-base.ts`, calcul `lib/mesure-fil.ts`). Elle lit la DERNIÈRE exécution `executions_mesure` réussie en mode `rejeu` (jamais une exécution en échec, en cours ni du banc) et ses `verdicts_fil`, agrégés en SQL (aucun identifiant de conversation ne sort de la requête : comptes seulement). Même sens que le rapport `scripts/rapport-rejeu-fil.ts` : verdicts, causes et sujets sur l'échantillon de mesure ; le contrôle donne un compte et l'accord du second jugement ; une cause ne compte que les conversations non justes qui ont une étape de rupture.
- Libellés (`MESURE_FIL`, `lib/vocabulaire-simulations.ts`, clés égales aux listes fermées de `store/schema-mesure.ts`) : vert « Même réponse que l'équipe », ecart « Répond autrement », rouge « Réponse à côté », bloque « Laissé à l'équipe », mis_de_cote « Mis de côté », non_mesurable « Non comparable », panne « Juge en panne », non_joue « Non joué » ; une phrase par cause de rupture (14).
- Contenu : date et étiquette, population (jugées, mesure, contrôle, accord), verdicts avec leur part, causes de rupture (avec la répartition des verdicts), première étape qui diffère, sujets (`FLUX_EQUIPE`, « Sans sujet »), puis l'évolution sur les 8 dernières exécutions réussies (une ligne par exécution, chiffres seulement).
- Table absente (code 42P01, base sans la migration 0068) ou aucune exécution réussie : état vide ; toute autre erreur : « n'a pas pu être lue ». Jamais de levée.
- Preuves : `lib/mesure-fil.spec.ts` (calcul, libellés, rendu), `lib/mesure-fil-base.spec.ts` (base jetable, écrite par le vrai écrivain `store/mesure-fil.ts`). Parcours `next dev` sur base locale synthétique, 1200 et 390 px.
- Non fait (`SUITES-S6`) : la mesure par type de suite. `simulations.suite_type`, `suite_source` et `suite_issue` (migration 0063) ne sont lus par aucun lecteur ; il faut décider la mesure (type × issue × jugement à la version courante de l'ombre, ou étapes de `etapes_mesurees` jointes à `simulations` par `simulation_id`) avant de l'écrire.

## 3 septies. « Base de connaissance » (H12 c et d, lot K5, 2026-11-19)

Entrée de menu pour l'équipe et l'administration, avant Réglages, avec le compteur des informations À vérifier (`compteurConnaissance`, « ? » si la lecture échoue).
- `/connaissance` : quatre chiffres (ajoutées cette semaine, à vérifier, vérifiées, questions sans réponse), « Ajouté cette semaine » (cartes), « Toutes les informations » (tableau, cartes sous 600 px ; recherche par début de mot, produit, état, origine : paramètres d'adresse sur liste fermée, `lib/connaissance.ts` ; nombre d'informations sous le tableau), puis « Questions sans réponse » (« Répondre moi-même » ; les 20 plus récentes, le total dit quand il y en a plus). États vide, filtre vide, erreur de lecture et chargement. Gestes : version vue postée (`version_vue`), contrôlée avec l'empreinte du texte ; boutons grisés pendant l'envoi ; un double envoi identique ne crée ni ne réécrit rien (revue adverse du lot K).
- `/connaissance/[id]` : formulaire de l'information, Vérifier, Écarter (case de confirmation), Rétablir, sources, « Les changements de cette information » et « Revenir à cette version » ; « Détails techniques » pour l'administration seule. `/connaissance/nouvelle` (et `?question=<id>`, question préremplie, question marquée trouvée à l'ajout).
- Gestes : actions serveur (`app/(app)/connaissance/commandes-connaissance.ts`) : rôle relu (équipe ou administration), empreinte de la version vue exigée (conflit : « Quelqu'un vient de modifier cette information »), auteur pris de la session, produit relu dans la liste connue, contrôles refaits par le magasin (`store/connaissance.ts`). Retour par `?info=<code>` (liste fermée). Le champ des sources est vérifié aussi dans la page (`components/champ-sources.tsx`, même règle que le serveur, `lib/sources-page.ts`) pour ne pas perdre la saisie. Preuves : `lib/connaissance.spec.ts`, `lib/droits-connaissance.spec.ts` (appels réels des actions sur base jetable), parcours réel à 1440 et 390 px.

## 3 ter. Module « Marketing et pilotage » (option, Simon, 2026-11-11)

Proposé à Brow.X en option payante ; Simon l'active ou le coupe, et coupé il disparaît de l'application. Listes tirées de l'historique des
commandes et des clients (portée `read_customers`, déjà accordée), campagnes, tableau de bord business (ce qui marche ou non), interrogation
des données pour le pilotage. À trancher avant de le construire : base légale des envois marketing (clients professionnels, désinscription
à chaque envoi), outil d'envoi distinct de la boîte SAV (délivrabilité), `write_customers` seulement si le module écrit des étiquettes,
hébergement (Vercel Hobby exclut l'usage commercial).

**Lot M1, construit (décision client du 2026-11-24 : « vercel, outil d'envoi gmail avec quota 30 / jour […] campagne marketing avec des
listes pré établit pertinente pour augmenter les ventes de browx dans un écran différent des clientes SAV »).** Resend ou Amazon et un tarif
par e-mail viendront plus tard, non construits.

- Réglages (groupe « Marketing », administration seule, journalisés) : `marketing_actif` (défaut non : l'entrée de menu disparaît et toutes
  les routes `/marketing` répondent « introuvable »), `marketing_envoi` (`ombre` par défaut ; `envoi` derrière le panneau qui nomme l'effet,
  réservé à Simon), `marketing_quota_jour` (30, maximum 30), `marketing_frequence_jours` (14). `interrupteur_arret` arrête aussi la file.
  Clés lues par `core/marketing-reglages.ts` ; une valeur abîmée vaut la position sûre (coupé, ombre).
- Listes prédéfinies (`connectors/shopify-marketing.ts`, ShopifyQL composé par `requeteSegment`) : « À relancer pour un réachat » (deux
  commandes ou plus, la dernière entre 60 et 180 jours), « Une seule commande, jamais revenue » (une commande, il y a 3 à 12 mois),
  « Meilleures clientes » (1 000 € ou plus, une commande dans les 12 mois), « Inactives depuis longtemps » (dernière commande il y a plus d'un an),
  « Nouvelles clientes du mois » (première commande dans les 30 derniers jours, `first_order_date >= -30d`, revenue depuis ou non ; lot M2). L'écran montre le critère en clair, le nombre de clientes et
  le nombre joignable ; les exclusions sont comptées par raison : non abonnée aux e-mails (`emailMarketingConsent`), opposition reçue
  (désinscription), dossier SAV ouvert, e-mail reçu depuis moins de `marketing_frequence_jours`, adresse absente ou invalide, adresse de la
  boîte, fiche introuvable à la relecture. Une liste dont Shopify ne rend pas tout est marquée partielle, jamais complétée.
- Campagnes (`/marketing/campagnes`) : objet et texte libres écrits par l'administration, seule variable `{prenom}` (retirée proprement si
  inconnue), refus de `[à personnaliser]` et de toute autre accolade, aperçu tel qu'il partira (pied et lien de désinscription), confirmation
  qui exige la case et le nombre de destinataires recalculé par le serveur (« nombre changé » sinon), avec le nombre de jours de quota.
  Planifier fige les destinataires (une ligne par cliente, unique par campagne) ; Arrêter retire la file. Avancement : envoyés, simulés,
  en attente, échecs, exclusions par raison. Aucun code promo créé ni offert, aucune date promise : le texte est celui de l'administration.
- File (`jobs/marketing.ts`, workflow `.github/workflows/marketing.yml` en `workflow_dispatch` seul) : verrou consultatif, jour de Paris, quota
  du jour compté en base (envois et simulations), relecture de la fiche Shopify au moment d'envoyer (une exclusion nouvelle est notée, jamais
  envoyée), une ligne réservée `en_cours` avant l'appel, issue inconnue ou ligne périmée = `echec` jamais rejoué, refus passager (429, jeton)
  rendu en attente. En ombre aucun appel Gmail (issue `simule`). Une campagne jouée en ombre n'est pas rejouée quand l'envoi s'ouvre :
  en créer une nouvelle.
- Désinscription : jeton HMAC par destinataire (`SAV_CLE_HACHAGE`), jamais l'adresse dans le lien ; en-têtes `List-Unsubscribe` et
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click` ; page publique `/desinscription/<jeton>` (lecture seule) et `POST .../confirmer`
  (un clic : 200 ; formulaire : 303 vers `?fait=1`), idempotente, exclue du proxy d'authentification. URL publique :
  `MARKETING_URL_PUBLIQUE` (sans elle, rien ne part). L'opposition reste locale (`marketing_oppositions`, empreinte) : le consentement Shopify
  reste « abonnée », non écrit par le service.
- Preuves : `jobs/marketing.test.ts`, `core/marketing.test.ts`, `connectors/shopify-marketing.test.ts`, `store/migration-0071.test.ts`,
  `connectors/gmail-envoi.test.ts` (bloc marketing), `application/lib/desinscription.spec.ts`, `application/lib/role.spec.ts` (menu) ;
  parcours réel sur base jetable (module coupé 404, réglage, listes, refus, brouillon, avancement, arrêt, désinscription).
- Suites : `MARKETING-M3-VENTES-ATTRIBUEES` (ventes attribuées à une campagne), `MARKETING-REPONSES-SAV` (réponse d'une cliente à un
  e-mail marketing dans la boîte SAV), dans `tasks/todo.md`.

**Lot M2, construit : atelier de contenu (Simon, 2026-11-24 : « outil in app inspiré des tool populaires pour écrire article/revoir
contenu/améliorer le seo/site web avec l'IA et checklist pour le contenu que l'agent IA marketing doit suivre et qu'on peut connecter à son
crm (shopify) »).** Troisième onglet de `/marketing` (« Contenu »), administration seule, introuvable quand le module est coupé.

- Types : article de blog, fiche produit, page du site (titre, corps, titre SEO, description SEO), e-mail de campagne (objet et corps).
  Un contenu a un brief court (sujet, public, objectif, mots-clés dont le premier est le principal, au plus 5 produits choisis parmi les
  fiches relevées par la base de connaissance, liste M1 pour un e-mail). Statuts : brouillon, prêt, archivé (jamais supprimé).
- Gestes (un formulaire, un bouton par geste ; le formulaire est enregistré d'abord) : « Écrire » depuis le brief et les fiches,
  « Revoir » un texte collé ou saisi (version améliorée et liste des changements), « Vérifier » (verdicts seuls, aucune réécriture),
  « Enregistrer » (aucun appel). Corps en texte brut : « ## » pour un intertitre, ligne vide entre paragraphes.
- Checklist (`/marketing/contenu/checklist`, `core/marketing-contenu.ts` `CHECKLIST_DEFAUT`) : versions en ajout seul (`marketing_checklists`,
  journal `marketing_checklist`), version 0 = celle du code, marque de cosmétiques professionnels. Chaque exigence : code, libellé, mode
  « par le code » (contrôle écrit : vouvoiement, sans superlatif, mot-clé dans le titre et le premier paragraphe, titre SEO ≤ 60, description
  SEO ≤ 155, intertitres, un seul appel à l'action, liens vers les produits cités, santé avec le lexique du routeur, promesse chiffrée,
  prix et remise, code promo, date de livraison, donnée de cliente) ou « par l'agent » (public professionnel, fidèle aux fiches). Les six
  interdits restent actifs et bloquants. Trois états affichés : respectée, non respectée (avec l'extrait), non vérifiable.
- Le code est souverain : les contrôles du code sont recalculés à chaque enregistrement ; un verdict de l'agent ne vaut que pour une
  exigence « par l'agent », pour le texte qu'il a jugé (empreinte) et si son extrait figure dans le texte. « Prêt » rejoue la checklist
  courante : une exigence bloquante non respectée ou non vérifiable le refuse. Un texte modifié repasse brouillon.
- Agent (`lib/marketing-contenu.ts`) : modèle du réglage de l'agent (`claude-sonnet-5-5` par défaut), sortie structurée relue par le code,
  coût écrit en `appels_ia` (usage `marketing_contenu`). Avant tout appel : clé présente, plafond mensuel des dépenses IA non atteint
  (atteint ou illisible : aucun appel ; aucun plafond posé : permis), fiches lues dans Shopify (indisponible : aucun appel), réservation du
  plafond du jour `marketing_contenu_max_jour` (défaut 50, 1 à 200) sous verrou. Brief, fiches et texte collé sont des données entre
  balises neutralisées ; une instruction injectée ne change ni la checklist ni les verdicts du code.
- Shopify : lecture seule. Fiches choisies par `nodes(ids:)` avec `seo { title description }` (`read_products`) ; pour un e-mail, la liste M1
  en clair (nom, critère, nombre d'abonnées), jamais une cliente. Le blog n'est pas lu (`read_content` non accordé) : coller le texte.
  Aucune publication : copier ou télécharger le texte brut ou le HTML simple (construit et échappé par le code).
- Pont vers les campagnes : un e-mail prêt ouvre « Nouvelle campagne » préremplie (objet, texte, liste), seulement s'il passe
  `validerTexteCampagne` ; rien ne part sans planification.
- Preuves : `core/marketing-contenu.test.ts`, `store/migration-0072.test.ts`, `connectors/shopify-fiches.test.ts`,
  `application/lib/marketing-contenu-base.spec.ts` (base jetable, agent et Shopify doublés, actions appelées).
- Suites : `MARKETING-M2-LECTURE-BLOG` (lire les articles du blog, `read_content`), `MARKETING-M2-PUBLICATION` (publier dans Shopify,
  écriture), dans `tasks/todo.md`.

**Lot M3, construit : ventes attribuées et réponses aux campagnes (Simon, 2026-11-26).** Exploitation : `docs/exploitation.md` §3.10.

- Attribution (`core/marketing-attribution.ts`, règle pure) : une commande de la cliente destinataire, passée après l'envoi et au plus N jours après
  (`marketing_attribution_jours`, 1 à 30), compte pour la campagne. Défauts **à confirmer par Brow.X** : fenêtre de 7 jours ; la dernière campagne reçue
  avant la commande l'emporte ; commande annulée ou intégralement remboursée exclue ; chiffre = total de la commande moins les remboursements ; commande
  sans compte client jamais reliée (le seul lien est l'identifiant Shopify). Réel et ombre jamais mêlés : en mode « J'observe », l'écran dit « commandes qui
  auraient été attribuées » et que rien n'est parti.
- Lecture : les commandes du jour par la lecture existante des ventes (`commandesDuJour`), dans le job ; seules des sommes par jour et campagne sont gardées.
- Écrans : liste des campagnes (commandes, chiffre, taux = commandes / destinataires envoyés ou simulés, réponses, règle en clair) et fiche d'une campagne
  (section « Ventes attribuées et réponses », date de la dernière relecture).
- Réponses SAV (`core/marketing-reponses.ts`, hors du routeur) : l'e-mail de campagne parti garde son fil Gmail (`threadId` de l'envoi) ; une réponse de la
  cliente arrive dans ce fil, relevée par le job (messages extérieurs, ni automatiques ni rebonds, après l'envoi). Marque « Réponse à l'e-mail marketing
  « … » » sur la demande et la fiche cliente (module actif seulement ; lien vers la campagne pour l'administration), comptée sur la fiche de la campagne.
  Une demande de désinscription en réponse (lexique court FR, EN, ES, sur la partie écrite, citations et pied retirés) désinscrit par le chemin existant.
  Aucune décision, aucun modèle, aucun envoi du SAV ne change.
- Preuves : `core/marketing-attribution.test.ts`, `core/marketing-reponses.test.ts`, `store/migration-0073.test.ts`, `jobs/marketing.test.ts` (base jetable,
  Gmail et Shopify doublés), `application/lib/marketing-ventes.spec.ts`.
- Suites dans `tasks/todo.md` (section M3).

## 3 nonies. « Parcours » : flux en blocs (Simon, 2026-12-15)

Écran `/parcours` de l'équipe (entrée juste avant Réglages ; « flux » est un mot interdit pour l'équipe) : chaque sujet (flux 1 à 4 d'abord, puis les autres
sujets, puis « Autres réponses » pour les codes hors `FLUX_DU_CODE`) et chacune de ses réponses en quatre blocs, construits depuis le code par
`application/lib/flux-blocs.ts` (`CODES_MODELE`, `FLUX_DU_CODE`, `core/catalogue-modeles.ts`, `core/gestes-positions.ts`, ancres de `reglages/inventaire.ts`).
Première version : lecture seule ; l'édition passe par les écrans existants (texte dans Réponses types, mode du sujet et position des actions dans Réglages,
marche d'un flux sur le Canvas pour l'administration). Aucune règle de routage n'est créée depuis l'écran. Limites : les actions sont montrées pour tout
l'écran (aucune table code → action dans le code), les conditions de fait du registre (en codes) ne sont pas montrées, les réponses du routeur hors
registre (T1 à T13…) n'ont pas encore de bloc « Le service vérifie » détaillé.

## 3 bis. Canvas des flux (Simon, 2026-11-11)

Chaque flux se lit dans un canvas, en diagramme d'étapes à la manière de n8n ou d'un éditeur de séquences e-mail : déclencheurs,
conditions, niveaux, options et sorties à chaque étape.

- **Structure fixe, générée depuis le code** (décision de Simon) : les nœuds et les branches viennent d'une description déclarative des
  règles du routeur (`core/route/graphe.ts`, à écrire), reliée aux identifiants de règle et de motif que chaque décision enregistre. Un
  test vérifie que chaque motif et chaque règle du routeur ont leur nœud : le canvas ne peut pas mentir sur le code.
- **Compteurs en direct** : combien d'e-mails sont passés par chaque nœud sur la période ; un clic ouvre la liste des dossiers concernés.
- **Réglages éditables** (périmètre tenu, 2026-11-12) : texte des modèles et leurs variables (page `/modeles`, aperçu rendu, versions),
  mode de chaque flux et du passage planifié, plafond d'envois, disjoncteurs, interrupteur, alertes et leurs destinataires (page `/reglages`) ;
  depuis le 2026-11-19, délai de relance de la cliente (équipe) et interrupteur `echeances_actives` (administration).
  Chaque réglage est validé par le code et journalisé (qui, quand, avant, après). Ne sont PAS réglables dans l'application : les horaires
  (fixes, §5), les délais et seuils autres que le délai de relance ci-dessus (jours ouvrés, seuils du disjoncteur) et l'activation d'une branche : ils restent dans le code,
  avec leurs tests, car ce sont des garde-fous. Le canvas affiche ces réglages, il ne les édite pas (sauf la marche des flux, ci-dessous).
- **Marche et arrêt des flux (Simon, 2026-11-22)** : seul réglage éditable du canvas, un interrupteur par flux au-dessus des étapes (bouton de rôle
  `switch`, cible de 44 px, état écrit « En marche » ou « Arrêté », `components/interrupteurs-flux.tsx`). Action serveur
  `app/(app)/canvas/commandes-flux.ts` (session et rôle relus, `changerReglage` du magasin, journal avec l'auteur) ; couper : toute l'équipe ;
  remettre en marche : administration. Réglages garde une ligne qui renvoie vers le canvas. Le canvas reste réservé à l'administration
  (`exigerAdmin`) : l'équipe ne voit pas l'interrupteur tant que ce choix n'est pas revu.
- **Non éditable** : les garde-fous (vetos, doublons, preuves, idempotence, fenêtre d'envoi, liste fermée d'actions). Une nouvelle
  branche ou un nouveau flux passe par le code, avec ses tests.

État (lot L4a, 2026-11-12), lecture seule : la page `/canvas` existe, sans édition (modèles versionnés et réglages par nœud après le lot L3).

- **Graphe** : `core/route/graphe.ts`, carte sans logique de décision. 17 étapes dans l'ordre du routeur (chacune liste les valeurs de
  `diag.etape` qu'elle couvre ; « Avant tout envoi » regroupe les contrôles d'`avecEnvoi`, communs à toute sortie d'action), 134 nœuds
  (condition en français court), 176 sorties. Une sortie est la clé que la base garde : (route, code du message, motif, règle). La table
  `decisions` n'a pas l'étape : une même clé émise à deux endroits du routeur (`moins_de_3_mots`, `consigne_ia`, `t6_deja_envoye`…) a un
  seul nœud et un seul compteur, l'autre endroit est nommé (« Aussi »). Les nœuds propres à une intention portent leur branche.
- **Test de couverture** (`core/route/graphe.test.ts`, suite racine) : lecture statique du source de `core/route.ts` et de
  `core/route/*.ts` (hors tests et hors graphe). Chaque appel `exception`, `aucuneAction`, `clos`, `avecEnvoi` et `fin` est analysé ;
  une valeur doit être un littéral, un ternaire de littéraux, une constante exportée du routeur (`REGLE_DOUBLON_PLANIFIE`) ou un gabarit
  `${…}` dont le domaine est tiré du code (union `Exclusion`, `SIGNAUX`, `SOUS_TYPES_LUS`, liste `aucuneIntentionAction`, familles de
  `familleEtrangere`, `FAMILLES_ADMISES_T9`, affectations de `doute`). Une valeur d'une autre forme ou un gabarit sans domaine fait
  échouer le test. Hors de ces appels, des contrôles de forme font aussi échouer : une propriété `motif:`, `regle:`, `route:` ou
  `codeMessage:` (sauf déclaration de type et relais `p.…` de `fin` et `avecEnvoi`), une sortie décomposée (`...exception(`) ou appelée
  comme méthode, une affectation `.motif =` ou `['regle'] =`, un `Object.assign`. Les clés obtenues doivent être exactement celles du
  graphe, dans les deux sens, et chaque `diag.etape` doit avoir son étape. Mutants : dans la suite (exception ajoutée, règle ou route
  changée, nœud retiré, et une sortie de chaque forme ci-dessus à côté de la ligne d'origine gardée : rouge) et sur le fichier réel (une
  exception ajoutée à `core/route.ts` : code 1, puis fichier restauré). Limites : le domaine d'un gabarit est une sur-approximation
  possible (le test prouve qu'une valeur est permise par le code, pas qu'elle est atteignable) ; une sortie bâtie par une voie que ces
  contrôles ne connaissent pas (propriété calculée `[cle]:`, `Reflect`, autre fonction rendant une `Sortie`) n'est vue que par la revue.
- **Compteurs** (`store/canvas.ts`) : décisions hors rejeu depuis le début de la période (aujourd'hui à Paris, 7 ou 30 jours glissants),
  groupées par clé de sortie ; une re-décision (lot L7a) remplace celle d'origine du même message. Une clé absente du graphe reste visible « hors du graphe » : exceptions du passage
  (`formulaire_non_conforme`, `lecture_impossible`, `doublon_non_authentifie`), décisions d'une version antérieure du routeur, et toutes
  les exceptions de `jobs/actions.ts`, y compris celles dont la clé est celle d'une sortie du routeur (ticket F1 ambigu, `§6` ; envoi
  Gmail ambigu, `§6 Gmail ambigu`). Sans migration, leur discriminant est la clé posée en `message_gmail` par `decisionException`
  (préfixes `envoi:`, `ticket:`, `decision:`, `PREFIXES_EXECUTEUR` de `store/tableau.ts`, relus dans `jobs/actions.ts` par un test).
  Nœuds et reste font le total de la période, celui de la file.
- **Clic** : un nœud ouvre `/file` filtrée sur son motif (avec sa règle quand le motif est partagé) ou sur sa règle quand elle lui est
  propre, avec sa route quand il n'en a qu'une, et `origine=routeur` (sans les exceptions de l'exécuteur, comme les compteurs) ; chaque
  sortie d'un nœud multiple a son lien (motif, règle et route), étiquetée par sa route quand deux sorties ont la même règle. Filtres
  `motif` et `regle` de la file : listes fermées du graphe, refusées sinon (`store/tableau.ts`, `application/lib/filtres.ts`). Les motifs
  hors du graphe ne sont pas filtrables. Un nœud filtré sans route ou sans règle (plusieurs sorties) peut lister une décision d'une clé
  voisine hors du graphe : le compteur fait foi.
- **Vues** : ensemble, ou un flux (`flux_1` à `flux_4`, `precision`). Le flux d'un nœud vient de ses sorties (`fluxDeDecision`) et de
  sa branche, dont le flux est celui des envois de ses nœuds (aucune table écrite à la main) ; les contrôles communs sont regroupés en
  une carte par étape. Rail : étape atteinte et arête parcourue en encre quand des décisions sortent à cette étape ou plus loin.
- **À trancher par Simon** : le classement des nœuds en garde-fous (veto, doublon, preuve, idempotence, fenêtre, liste fermée) est une
  lecture du code, pas une décision écrite ; le rattachement des exceptions d'une branche (ex. `preuve_transporteur_absente`) au flux de
  cette branche dans la vue par flux.
- **Mesures** (base locale synthétique, `next start`) : `/canvas` 0,1 à 0,56 s, 330 Ko de HTML (charge RSC comprise) ; vue d'un flux
  84 Ko ; téléphone 390 px sans débordement, cibles de 44 px.
- **File, catégories (lot L16, 2026-11-13).** La File classe chaque e-mail : demande SAV par flux, prospect, sans demande, spam,
  automatique, exception, urgente, pris par l'équipe, écartés. Les compteurs suivent les filtres. Filtres : intention, exclusion, client.
  - Écartés : rebonds, réponses automatiques, nos propres messages ; aucune réponse n'y part (`categorieDe`, `store/categories.ts`).
    Avec cette catégorie, les filtres de décision sont ignorés ; les écartés sont triés par identifiant.
  - Client connu : au moins une commande Shopify pour l'expéditeur dans les 60 derniers jours (`FENETRE_JOURS`). Le champ `client_connu`
    reste vide en rejeu et pour les décisions antérieures à la migration 0017.
  - Pris par l'équipe : l'état courant du fil.

## 4. Style visuel (Simon, 2026-11-11)

Langage visuel sobre « encre sur blanc », fourni par Simon, adapté à une application dense (tableaux, chronologies). Jetons complets,
composants et arbitrages : `docs/design.md`. Résumé :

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
- Ventes et produits (lot ventes-produits, 2026-11-15) : un agrégat quotidien en base plutôt que la lecture en direct en 5 s ; ShopifyQL et
  `read_reports` écartés ; rattrapage manuel de 90 jours au plus. Détail : `docs/architecture.md` §12.
- Plafond de départ : 60 envois automatiques par passage, réglable dans l'application (Simon, 2026-11-11) : le but est de traiter 100 % des demandes (≈ 40 par jour), le plafond n'est qu'un frein d'urgence.
- Destinataires des alertes et du récapitulatif : réglables dans `/reglages` (lot L13, admin) ; leur choix reste à Simon (cadrage, question 4), Simon seul pendant la construction.
- Horaires (tranché le 2026-11-12, Simon : « tu tranches ») : fixes, 11 h 07 et 19 h 37 du dimanche au vendredi (décision de Brow.X du 2026-11-30, remplace 11 h 07 et 16 h 07 les jours ouvrés ; 11 h 07 aussi le dimanche depuis le 2026-12-17), dans le cron externe. Pas de
  créneaux réglables dans l'application : un cron fréquent coûterait des minutes GitHub Actions à chaque exécution (`npm ci` compris) pour
  un volume que deux passages couvrent ; « Lancer le passage maintenant » couvre l'urgence. Changer un horaire : `docs/livrables-et-jalons.md` §6.

## 6. Déclenchement (Simon, 2026-11-11)

Le cron de GitHub ne s'est jamais déclenché (10 et 11 novembre) : GitHub ne garantit pas ses tâches planifiées. Deux voies, une seule
porte d'entrée, l'API `workflow_dispatch` du dépôt :

- **Planifié** : un service de cron externe (cron-job.org) lance `passage.yml` à 11 h 07 et à 19 h 37 du dimanche au vendredi, heure de Paris (créneau de 19 h 30 : 19 h 00 inclus à 20 h 30 exclu ; aucun passage le samedi), avec
  le mode `planifie` : le passage se comporte comme le cron (mode lu en base, `mode_cron`, ombre si absent ; filtre horaire ; jamais de
  rejeu). Il lance aussi `veille.yml` à 19 h 50 du dimanche au vendredi (`tache` = veille) et à 20 h 15 du lundi au vendredi (`tache` = recapitulatif). Le cron GitHub reste en secours ;
  un second passage planifié ne repasse pas dans un créneau où un passage planifié a déjà réussi (colonne `passages.planifie`, même jour et même créneau de Paris), et le verrou et les fils déjà décidés protègent le reste ; un lancement manuel (force) ne bloque rien et n'est pas bloqué.
- **Ventes** : job `ventes` de `passage.yml`, après le passage et l'ombre (`needs: passage`, `continue-on-error`, 5 min), sur les mêmes
  déclenchements planifiés ; il ne touche ni `passages` ni le verrou du passage. Rattrapage à la main : `--rattrapage <jours ≤ 90>`.
- **Manuel, depuis l'application** (phase 6, lot L7a) : bouton « Lancer le passage maintenant » des réglages, qui affiche le mode en vigueur
  (`mode_cron`) et lance le passage **`courant`** tout de suite (`force`) ; plus de choix ombre, brouillon ou envoi dans l'application (le
  lancement à la main depuis GitHub garde ses options, pour le développement). L'appel part du serveur de l'application, jamais du navigateur.
  Le mode envoi n'écrit rien tant que `envoi_actif`, le mode du flux et le disjoncteur ne l'autorisent pas en base ; l'application demande une
  confirmation et journalise qui a lancé quoi (`passage_lance`, après = `courant`).
  Le formulaire « Répondre » d'un dossier (lot L6, §3) lance un passage **`manuels`** (`force`), sans confirmation (le message est déjà
  écrit) : la ligne `journal_reglages` porte `avant` = `envoi_manuel`, `apres` = `manuels`, l'auteur et l'issue de l'appel. Sans jeton, ou si
  GitHub n'a pas accepté, le message attend le prochain passage planifié (message affiché en conséquence). Le bouton des réglages n'offre pas
  `manuels`. Le bouton « Relancer le flux » d'un dossier (§3) lance un passage **`fil`**.
- **Passage `manuels`** (`node jobs/passage.ts --mode manuels`, ou l'entrée `mode` de `passage.yml`) : même verrou, même interrupteur d'arrêt,
  mêmes migrations ; ligne `passages` en mode `ombre`, `planifie` faux, compte `manuels_seulement` = 1 ; puis réconciliation des envois tentés et
  envois manuels (`jobs/actions.ts`, `traiterManuels`), et la clôture ordinaire (statut, disjoncteur calculé, alertes diffusées). Il ne fait rien
  d'autre : aucune liste de fils, aucun routage ni classifieur, aucun curseur avancé, aucun état Futurlog, aucun envoi automatique dû, aucun
  contrôle du disjoncteur avant envois (il ne protège que les envois automatiques). Hors filtre horaire, jamais en rejeu. Il laisse donc les fils
  nouveaux de la boîte au passage planifié suivant, qui les décide dans le mode alors en vigueur.
- **Passage `courant`** (`--mode courant`, lot L7a) : le passage dans le mode en vigueur, lu en base comme le cron (`mode_cron`, ombre si absent,
  plafonné flux par flux), mais forcé (hors filtre horaire, jamais bloqué par un créneau déjà réussi) et `passages.planifie` faux (il ne bloque pas
  le planifié suivant). Il décide les fils, curseur compris, comme le planifié : il reste dans le groupe de concurrence `passage`. Jamais en rejeu.
- **Passage `fil`** (`--mode fil --fil <id Gmail>`, entrées `mode` et `fil` de `passage.yml` ; `fil` passe par l'environnement, `PASSAGE_FIL`,
  jamais interpolé dans la commande) : identifiant validé (16 caractères hexadécimaux) par l'application et par le passage ; même verrou,
  interrupteur et migrations ; ligne `passages` marquée `fil_seulement` = 1 dès l'INSERT, écartée comme `manuels` de la veille, du disjoncteur
  et de la carte « Dernier passage » ; origine « application » dans les listes. Il lit ce seul fil (aucune liste, aucun curseur lu ni écrit),
  le décide dans le mode en vigueur en ignorant `deja_decide` pour ce fil seulement (§3), et ne touche aucun autre fil : ni réconciliation, ni
  envois manuels, ni envois dus ; en envoi, contrôle du disjoncteur avant de décider. Groupe de concurrence par fil (`passage-fil-<id>`) :
  dans un groupe unique, GitHub remplacerait en silence une relance en attente par la suivante. Deux relances, ou une relance et le planifié,
  se rencontrent donc sur le verrou en base : le passage `fil` l'attend (essais toutes les 30 s, 10 minutes au plus), puis sort en échec
  (code 1, run rouge) s'il ne l'a pas eu. Le message « accepté » de l'application ne promet pas la décision. Jamais en rejeu.
  Passage planifié et `courant` (lot L12) : ils attendent aussi le verrou, 5 minutes au plus, puis sortent en échec (code 1, « verrou tenu »)
  au lieu de finir en vert sans rien faire ; le créneau est relu après la prise du verrou (pas de second passage du cron de secours).
Mode **`campagne`** (lot L9) : `--mode campagne --campagne <id>` (entrée `campagne` de `passage.yml`, identifiant entier validé), lancé par
l'application à la création d'une campagne `relance` (§3). Même cadre que `fil` : ligne `passages` marquée `campagne_seulement` = 1 dès
l'INSERT, écartée de la veille, du disjoncteur et de la carte « Dernier passage » ; attente du verrou (10 minutes au plus) ; jamais en
rejeu. Il lit les cibles sans issue de la campagne, les décide comme `fil` (même contrôle de la relance, `deja_decide` ignoré pour ces fils
seulement), écrit une issue par cible et clôt la campagne quand plus rien ne reste. Un échec de lecture passager ne pose aucune issue : la cible est
relue au passage `campagne` suivant (relancé depuis la page de la campagne), et devient `lecture_impossible` au troisième échec de suite. Groupe de concurrence par campagne
(`passage-campagne-<id>`), pour la même raison que `fil`.

Jeton : un jeton GitHub à grain fin, limité au dépôt `browx-sav`, permission « Actions : lecture et écriture » seule (il ne peut ni lire
ni modifier le code). Le même jeton sert au cron externe et à l'application (variable d'environnement côté serveur). Il ne passe jamais
par le chat ni par un fichier suivi.

Mise en place (Simon) :

1. GitHub, Settings, Developer settings, Fine-grained tokens, Generate new token : nom `browx-sav-declencheur`, propriétaire
   `virtuoseweb`, Only select repositories : `browx-sav`, Repository permissions : Actions, Read and write. Copier le jeton.
2. cron-job.org, un compte, puis quatre tâches, fuseau Europe/Paris, aux jours indiqués, méthode POST, en-têtes
   `Authorization: Bearer <jeton>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, notification d'échec par
   e-mail :

| Tâche | Jours et heures | URL | Corps |
| --- | --- | --- | --- |
| Passage du matin | dimanche à vendredi, 11 h 07 (dimanche ajouté le 2026-12-17, à poser dans cron-job.org) | `https://api.github.com/repos/virtuoseweb/browx-sav/actions/workflows/passage.yml/dispatches` | `{"ref":"main","inputs":{"mode":"planifie"}}` |
| Passage du soir | dimanche à vendredi, 19 h 37 | même URL que le passage du matin | `{"ref":"main","inputs":{"mode":"planifie"}}` |
| Veille | dimanche à vendredi, 19 h 50 | `https://api.github.com/repos/virtuoseweb/browx-sav/actions/workflows/veille.yml/dispatches` | `{"ref":"main","inputs":{"tache":"veille"}}` |
| Récapitulatif | lundi à vendredi, 20 h 15 | même URL que la veille | `{"ref":"main","inputs":{"tache":"recapitulatif"}}` |

GitHub répond 204 sans corps quand le lancement est accepté. Preuve attendue : un run `workflow_dispatch` dans l'onglet Actions à
l'heure dite, et la ligne `passages` du créneau en base.

## Lecture incrémentale de Gmail

Un fil listé dont le `historyId` (nombre rendu par `threads.list`) est celui gardé en base à sa dernière lecture complète, et déjà décidé, n'est pas relu : compte `deja_decide_sans_lecture`, hors plafond. Toute autre situation relit le fil comme avant (nouveau message, réponse de l'équipe, envoi de notre part, `historyId` absent, échec, plafond, rejeu) ; le `historyId` est réécrit avec chaque décision, et quand une relecture d'un fil déjà décidé rend un `historyId` différent ; jamais sur un échec ni un report, et jamais un texte client (Simon, 2026-11-11 : ne pas relire ce qui n'a pas changé).

## 7. Application, pile et lancement (lot 0, 2026-11-12)

Paquet séparé `application/` (son `package.json` et son `package-lock.json`) : Next.js 16.4.6 (App Router, Turbopack), React 19.3.1,
TypeScript 5.9.3, `next-auth` 5.0.0-beta.32 (Auth.js v5, encore en bêta : c'est la version que décrit la protection par `proxy.ts` d'authjs.dev),
`geist` 1.9.2. Rien de tout cela n'entre dans le `package.json` racine : le passage et la CI font `npm ci` à la racine seulement.

- **Imports du moteur** : le code serveur importe `../store/*.ts` et `../core/*.ts` avec leur extension (`allowImportingTsExtensions`,
  avec `noEmit` déjà posé par Next). `turbopack.root` et `outputFileTracingRoot` valent la racine du dépôt, et les deux valeurs
  restent égales. Sources : la doc Turbopack de Next (« use `turbopack.root` when your application directly imports files outside the
  detected root », nextjs.org/docs/app/api-reference/config/next-config-js/turbopack) et la doc `output` de Next (« Caveats »,
  `outputFileTracingRoot` pour tracer hors du dossier). Le contrôle de types de `next build` couvre ainsi `store/db.ts`,
  `store/schema.ts`, `store/dossiers.ts` et `core/` en mode strict : 0 erreur au lot 0.
- **Une seule copie de drizzle-orm et de postgres** : `application/` ne les déclare pas. Ils se résolvent depuis `node_modules`
  de la racine (`npm ls` dans `application/` : vide ; carte de source du chunk serveur : `../../../../../node_modules/drizzle-orm`
  et `.../postgres`, soit la racine). Turbopack les embarque dans le bundle serveur, sans `serverExternalPackages` (postgres n'est pas
  dans la liste par défaut de Next, `pg` seul y est).
- **Lectures** : toutes dans `store/` (`store/tableau.ts` pour le tableau de bord, la file, les exceptions, les passages et les alertes ;
  `store/vue-client.ts` pour la recherche, la fiche client, le dossier et la commande), testées par la suite racine ; l'application ne fait
  que les appeler. Exception au sens de l'application : une décision dont la route du jour vaut `exception` (les T2 bloquées et les « merci »
  comptés) ; le rapport quotidien compte de même la route du jour (`route_aujourdhui`, `store/journal-jour.ts`), l'écart d'avant la tranche 4 est fermé.
- **Lectures en direct** (`application/lib/lecture-directe.ts`, lot L2) : messages du fil (Gmail `threads.get`), fiche de commande et client
  (Shopify, `ficheDeCommande`, portées `read_orders` et `read_customers`), lus côté serveur à l'affichage, en Suspense, jamais écrits en base
  (mode « métadonnées seules »). Sans leurs variables, la section affiche « indisponible ».
  Lot L7b : liste, fiche et recherche des clients Shopify (`lireClientsShopify`, `lireFicheClient`, `lireNomsClients`,
  `rechercherClientsShopify`), même bornage (`borner`, 8 s), même règle (source indisponible affichée telle quelle).
  **Cache des jetons** : le jeton d'accès Shopify (24 h) et celui de Gmail (1 h) sont gardés dans la mémoire du processus (sur `globalThis` :
  Next charge le module dans plusieurs bundles serveur), jusqu'à leur expiration moins 2 minutes. Jamais sur disque ni en base. Deux
  affichages simultanés ne font qu'un échange. Un refus d'authentification (HTTP 401 ou 403 de Shopify, 401 de Gmail ; ni un ACCESS_DENIED GraphQL en HTTP 200, ni un 400 ou 403 de fil Gmail) vide le cache ; si le jeton venait du cache, la lecture est
  rejouée une fois avec un jeton neuf. Mesure (faux `fetch` compté, 3 affichages Shopify et 3 Gmail) : 3 échanges Shopify et 3 Gmail avant,
  1 et 1 après ; sur le parcours réel du lot (deux navigateurs, une trentaine de lectures), 1 échange Shopify au total.
- **État Futurlog** (lot L3) : lu en base (`etats_futurlog`, `store/etats-futurlog.ts`), écrit par le passage ; la commande et le dossier
  affichent « vu le … » et, s'il date, « pas vue par le service depuis N jours » ; une commande absente n'a pas été vue depuis le premier état
  gardé (le passage lit les commandes modifiées sur 60 jours). Plus aucune lecture Futurlog dans l'application, plus de variable `FUTURLOG_*`.
- **Commandes** (lot L3, phase 6) : Server Actions de `app/(app)/reglages/commandes-reglages.ts` (le nom évite la garde d'import de
  `jobs/actions.ts`), qui relisent la session et le rôle ; règles dans `store/reglages.ts`. Variables serveur : `ADRESSES_ADMIN` (même format
  que `ADRESSES_AUTORISEES`, vide = personne, un admin doit aussi être autorisé) et `GITHUB_JETON_DECLENCHEUR` (jeton du §6), jamais
  `NEXT_PUBLIC_`.
- **Envoi manuel** (lot L6) : `app/(app)/dossiers/[id]/commandes-envoi-manuel.ts` (Server Actions `repondre` et `annuler`, session revérifiée), règles
  dans `application/lib/envoi-manuel.ts` (texte de 5 000 caractères au plus, sans caractère de contrôle ; arrêt et `envoi_manuel_actif` relus ;
  fil relu en direct dans Gmail ; contrôle partagé avec le passage : `jobs/envoi-manuel.ts`). Variable en plus : `SAV_MAILBOX`, avec le jeton Google `gmail.modify`
  déjà utilisé par le passage. Liste blanche des écritures Gmail (`connectors/gmail-brouillons.test.ts`) : `drafts.create` et `drafts.delete` depuis ce seul
  module applicatif, `messages.send` dans `connectors/gmail-envoi.ts` importé par `jobs/actions.ts` seul. Build : sous un worktree dont
  `node_modules` est un lien hors du dépôt, Turbopack refuse la racine ; `next build --webpack` passe.
- **Base** : une seule connexion par serveur, `ouvrir` de `store/db.ts`, gardée sur `globalThis` (`application/lib/base.ts`, `server-only`).
  `max: 1` : les lectures d'une page passent l'une après l'autre. `DATABASE_URL` côté serveur seulement. Next lit les `.env*` de
  `application/` seulement : le `.env` racine (Neon) n'est jamais chargé par l'application.
- **Connexion** : Google, puis liste blanche `ADRESSES_AUTORISEES` (virgules, casse et espaces ignorés, vide = personne), et adresse
  vérifiée par Google exigée. La liste est relue à chaque requête du déploiement : sur Vercel, une variable changée ne vaut qu'après un
  redéploiement (retirer une adresse : la changer puis redéployer, `docs/livrables-et-jalons.md` §6 étape 2). Le proxy
  (`application/proxy.ts`, ex-`middleware.ts` depuis Next 16) protège tout sauf `/api/auth`, `/connexion` et les fichiers de Next. Le
  layout de l'application revérifie la session. Sources : authjs.dev/getting-started/session-management/protecting (« Next.js Proxy »)
  et nextjs.org/docs/app/guides/authentication (« Optimistic checks with Proxy »).
- **Accès de développement** : fournisseur Credentials `dev`, présent seulement si `NODE_ENV !== 'production'` et `ACCES_DEV=oui`,
  soumis à la même liste blanche. `next start` et Vercel posent `NODE_ENV=production` : l'accès y est refusé.
- **Tests** : `npm test` dans `application/` (`node --test "lib/**/*.spec.ts"`). Le suffixe `.spec.ts` sort ces fichiers des motifs
  par défaut de `node --test` : le `npm test` racine ne les lance pas. La CI a un job `application` (lot L13, `.github/workflows/tests.yml`) :
  `npm ci` des deux paquets, `npm test`, `tsc --noEmit` et `next build` dans `application/`, sur Node 24 (`engines.node`, version acceptée par
  Vercel ; premier run vert le 2026-11-12, Node 24.22).
- **Vercel (non déployé)** : Root Directory = `application`. Par défaut, le build voit les fichiers hors de ce dossier (« Include files
  outside the root directory in the Build Step », vercel.com/docs/builds/configure-a-build#root-directory), mais l'installation se fait
  dans le Root Directory seul : `application/vercel.json` pose `installCommand` = `npm ci --prefix .. && npm ci` (dépendances du moteur à la
  racine, puis celles de l'application). Les fichiers de `templates/`, lus à l'exécution, sont tracés par `outputFileTracingIncludes`
  (`next.config.ts`) : tous les fichiers de `templates/` (28 au 2026-11-12) figurent dans le `.nft.json` de chaque page (build du 2026-11-12). Le dossier de travail d'une fonction
  Vercel n'est pas garanti : `lib/dossier-modeles.ts` retient `../templates`, sinon `templates` sous le dossier de travail. Non essayé sur
  Vercel. Variables : celles de `application/.env.example`, sans `ACCES_DEV` ni `AUTH_TRUST_HOST`.
- **Modèles** (lot L5a) : `core/modeles.ts` situe `templates/` par `import.meta.url`, qui dans l'application est celui du bundle Turbopack
  (une URL littérale `new URL('../templates/', import.meta.url)` y casse même le build : « Module not found »). Le chemin du cœur est donc
  construit hors de la forme analysée, et l'application passe son propre dossier (`application/lib/dossier-modeles.ts`, `process.cwd()` =
  `application/` sous `next start`) à chaque lecture de fichier de modèle. Aucune variable nouvelle.
- **Option `agentRules: false`** : sans elle, `next dev` écrit un `AGENTS.md` dans `application/`.

Commandes (depuis `application/`) : `npm ci`, puis `npm run dev`, `npm run build`, `npm start`, `npm test`. En local, les variables
de `.env.example` se posent dans `application/.env.local` (ignoré par git).

Limites (lots 0, L1, L2, L3) :

- Le menu reste une rangée défilante sur téléphone, pas encore un menu plein écran.
- La connexion Google n'a pas été essayée : il faut le client OAuth de l'application (Simon). Les parcours ont été faits par l'accès de
  développement ou une session de test, sur une base locale synthétique.
- Une page introuvable sous `loading.tsx` répond 200 avec « noindex » (le flux a commencé avant `notFound()`).
- Le cache des jetons est par processus : sur Vercel, chaque instance serverless fait son premier échange (0,3 à 0,5 s), puis garde le jeton tant qu'elle vit.
- L'état Futurlog et Shopify n'est pas dans la file (il l'est sur la commande et le dossier).
- Futurlog ne se lit pas en direct : `GetShipments` liste les commandes modifiées sur une fenêtre (mesuré le 2026-11-12 : 5 s pour 3 jours,
  20 s pour 60 jours). Fait au lot L3 : l'état vu par le passage est en base (page commande et dossier sous 60 ms en local) ; il a l'âge du
  dernier passage, et le lien de suivi du transporteur n'est plus affiché (non gardé). Gmail (≈ 1 s) et Shopify (0,5 à 0,8 s) se lisent en direct.
- Le lancement d'un passage n'a pas été essayé contre GitHub : appel prouvé par un fetch simulé (en-têtes, corps, issues), parcours fait sans
  jeton (bouton désactivé, refus `jeton_absent` côté serveur). Horaires : fixes, tranché au §5 (pas de créneaux réglables).
