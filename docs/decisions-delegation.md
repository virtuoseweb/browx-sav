# Décisions prises par délégation (H9 et H10)

Copie fidèle, dans le dépôt, du registre remis à Simon le 2026-11-17 (H9, H10, H11 de `docs/propositions-brow-x.md` section H). Ce registre tranche à la place de Brow.X les 28 questions de la section I de `docs/propositions-brow-x.md` (réglée, plus à envoyer), ainsi que les points qu'elle écartait. Il applique H9, puis H10 (section H, point 10), qui prime sur tout le reste. H11 : tout membre de l'équipe enregistre un texte dans l'application, et l'enregistrement vaut validation (auteur, date, journal, retour arrière ; `docs/ux-equipe.md`, U7 levé).

Méthode :
- On reprend ce que l'équipe a réellement écrit. H10 (a) : réponses, brouillons, modèles et pièces jointes de la boîte.
- Quand l'équipe a fait deux choses différentes, on garde la plus prudente pour la cliente et pour l'argent de Brow.X, et on le dit.
- Quand rien ne permet de trancher, on retient l'option réversible la moins coûteuse, marquée « par défaut, à ajuster dans l'application ».
- H10 (b) : une information manquante ne bloque plus l'écriture d'un modèle. Elle devient une **valeur à renseigner**, notée `{A_RENSEIGNER:nom}` à sa place dans le texte, ou nommée comme condition ou pièce jointe. Tant qu'elle est vide, le modèle ne part jamais et la demande est comptée « modèle prêt, valeur à renseigner ».
- H10 (c), **remplacé le 2026-11-30 par la décision de Brow.X** « Il suit la procédure et renvoie des tickets à Futurlog : relance tous les 4 jours, autant de fois que nécessaire. » : le service relance seul la réclamation (F1 par F8, F2 par F4, F3 par F5, `ReplySupportRequest` sur le ticket ouvert) tous les 4 jours calendaires sans réponse de Futurlog depuis son dernier envoi (`delai_relance_futurlog_jours`, 1 à 30), au plus 10 fois depuis la dernière réponse (`relance_futurlog_max`), puis la réclamation revient à l'équipe ; jamais le samedi, jamais sur un fil repris, une conversation gelée, un dossier clos ou une réclamation réglée, jamais quand la réponse de Futurlog n'a pas pu être lue (Gmail en entier et ligne du portail relevée au passage) ; issue inconnue jamais rejouée ; en ombre (ou envoi coupé), la relance est seulement simulée (`core/relance-futurlog.ts`, `jobs/actions.ts` relancerFuturlog, migration 0076). L'ancienneté reste affichée, avec « relancée N fois, dernière relance le …, prochaine le … ». Texte d'origine, plus en vigueur : « aucune relance ni aucun délai vers Futurlog. Le service attend et suit ; l'ancienneté est affichée. »

Ce que H10 (b) ne transforme pas : les **plafonds d'argent, interrupteurs et sources de données** (plafonds de renvoi, renvoi après perte, geste, prise en charge de la douane d'un renvoi, programme de partenariat complet, source des factures). Ce ne sont pas des informations : les remplir ouvrirait une dépense. Ils restent des réglages vides qui coupent l'action.

Où vit le registre :
- Dans le dépôt : les 71 modèles sont des gabarits de `templates/` (un fichier par modèle, avec ses valeurs à renseigner, ses conditions de fait et son statut) et des entrées de `core/catalogue-modeles.ts` ; la correspondance entre le nom du registre et le code du dépôt est en fin de document. Les 21 actions et 19 réglages restent décrits ici ; leur construction suit `tasks/todo.md`.
- Hors du dépôt (dossier de travail de Simon, `h9/`, non versionné) : `catalogue.json` (71 modèles, 21 actions, 19 réglages, produit par `final/arbitrer.py` puis `final/h10.py`, 30 corrections H10, journal `final/journal-h10.txt`) ; le contrôle `final/valider_h10.py --mutants` (code de sortie 0, 6 mutants tués sur 6 : marqueurs du texte égaux aux valeurs déclarées, aucun modèle incomplet marqué actif) ; la couverture `final/couverture_h10.py` (code de sortie 0, sorties `final/sortie-couverture-h10.txt` et `final/journal-couverture-h10.txt`). Ces scripts ne tournent pas dans le dépôt ; une partie de leurs garanties y est reprise par `core/catalogue-modeles.test.ts` (marqueurs du texte égaux aux valeurs déclarées, rendu, texte de T14 seul comparé au registre, statut « prêt, valeur à renseigner » si et seulement si une valeur bloquante sans autre manque, aucune valeur bloquante dans un modèle actif, aucune relance à échéance vers Futurlog dans les 71 modèles du catalogue ; F4 et F5, hors catalogue, gardent leur note « 4e jour ouvré », suite `H10C-RELANCES-F4-F5`) et `store/migration-0043.test.ts` (base). La concordance des 71 textes au caractère près avec `catalogue.json` n'est vérifiée que hors dépôt.

## En un coup d'œil

| Le service fait seul | Attend un clic de l'équipe | Reste à l'équipe par nature |
| --- | --- | --- |
| Répondre par un modèle écrit à l'avance : suivi, délai sans date, douane pour la Suisse, boutique, obtention des produits, zones de livraison, formation, conseils et usage repris de l'équipe, rupture, conformité, marque non vendue. | **Tout remboursement.** Le service prépare la fiche et répond à la cliente. Une personne rembourse dans Shopify, puis le service confirme seul. | Santé, allergie, produit périmé. |
| Poser une question ouverte (numéro, pièces, photo, vidéo, adresse, choix entre deux issues) et relancer une seule fois. | **Deux constats d'un clic** : « perte confirmée par Futurlog », « erreur reconnue par Futurlog ». Les mails de fond de Futurlog sont lus depuis la vague 3 (lot V3a), mais seulement une fois les phrases relevées par l'administration et `constat_lu_futurlog` ouvert : fermé par défaut. | Litige : faute affirmée du transporteur, refus d'une compensation, contestation de frais. |
| Ouvrir les réclamations Futurlog (F1 à F3), les tickets d'annulation (F6) et de modification (F7) ; les relancer tous les 4 jours sans réponse (décision de Brow.X du 2026-11-30 ; simulé tant que l'envoi est coupé) ; suivre l'ancienneté. | Une réclamation restée sans réponse après le nombre de relances fixé (exception « Futurlog n'a pas répondu malgré les relances »). | Négociation commerciale : remise, distribution ou partenariat après la première question. |
| Classer le démarchage, clore sur un remerciement ou une demande réglée, joindre une pièce complémentaire au dossier, clore sans réponse après la relance. | | Menace, consigne adressée à l'IA, expéditeur usurpé. |
| Plus tard, chaque écriture construite et autorisée : annuler à l'état 1, modifier l'adresse, créer un renvoi gratuit, facturer un complément, offrir un code. | | Facture à refaire, défaut d'usage, fil repris par l'équipe, message à deux vraies demandes. |

### Couverture attendue, en dossiers entiers sur 81

Calcul étape par étape, sur 143 étapes. Chaque étape porte l'ensemble de ses manques : valeur, lecture, écriture, garde. Elle ne bascule que quand tous sont levés.

| Situation | Seul | Seul sauf le clic de remboursement | Total | Étapes autonomes |
| --- | --- | --- | --- | --- |
| **Aujourd’hui, valeurs vides** (moteur construit, lectures actuelles) | 15 | 4 | **19 (23 %)** | 24 % |
| **Toutes les valeurs renseignées**, même base | 23 | 4 | **27 (33 %)** | 32 % |
| En plus, lectures ajoutées et écritures construites | 32 | 10 | 42 (52 %) | 46 % |
| En plus, toutes les gardes maintenues levées | 45 | 10 | 55 (68 %) | 59 % |

Conditions et limites :
- « Aujourd'hui » suppose construits le moteur de conversation (tranches 3a à 3c du plan de construction `construction.md`, hors dépôt), la levée de la validation F2 et F3 après mesure, et le lexique « colis reçu par erreur ». Avec le code actuel du dépôt, le chiffre réel est 0 : aucune version de modèle n'est validée, donc le moteur n'envoie rien.
- Les valeurs renseignées rapportent 8 dossiers : 19, 21, 23, 33, 44, 53, 57, 71. Aujourd’hui, 12 étapes sont « modèle prêt, valeur à renseigner », sans autre manque.
- 78 et 87 sont la même cliente, comptée deux fois dans le corpus.
- 72 n'est compté dans aucun scénario : aucune méthode connue ne prouve qu'une commande est absente chez Futurlog.

**« Presque toutes les situations » n'est pas atteint.** 25 dossiers gardent une étape à l'équipe dans tous les cas ; 10 d'entre eux à cause d'une étape par nature (santé, litige, négociation). Le plafond honnête est de 52 % des dossiers, ou 68 % si toutes les gardes étaient levées.

### Principes communs

- **Identité.** Toute écriture (annulation, adresse, renvoi, code, facture) et toute promesse d'argent exigent la voie 1 : même adresse que la commande, expéditeur authentifié, sans Reply-To différent. La voie 2 ne demande que le code postal écrit dans le message (`core/route.ts:1290`). Le prénom vient toujours de la sortie du routeur, qui ne l'accepte qu'en voie 1.
- **Feu vert, version 1.**
  - La fiche garde le montant déjà remboursé au moment de sa création.
  - La personne rembourse dans Shopify, depuis le lien de la fiche.
  - Le service relit la somme remboursée et confirme **la différence**, jamais le total.
  - Une seule fiche ouverte par commande.
  - Aucune recette `refundCreate` (`docs/capacites-sav.md` §4).
  - Construit le 2026-11-19 (tranche 5, `docs/application.md` §3 sexies) : fiche en ombre seulement, gestes « Je valide », « Je refuse » (motif), « Je l'ai fait dans Shopify », montant déjà remboursé gardé, une fiche ouverte par commande, aucune écriture Shopify. Règles lues aujourd'hui : annulation avant expédition (état 1, 25 ou 6, rien d'expédié, aucun colis), sinon fiche sans règle ; « colis non retiré, revenu » attend la preuve du retour et le choix de la cliente (jamais sur l'état 70, « Disponible au point de retrait »). Aucune fiche sur une question de suivi ni sur un refus explicite ; aucun montant ferme quand une partie est déjà remboursée ; une fiche réelle ouverte empêche la clôture de la demande par l'inactivité. Pas encore : fiche réelle à l'envoi, autres règles (`tasks/todo.md`, REMBOURSEMENT-*).
  - Lot D (2026-11-19) : la relecture est construite. « Je valide » et « Je l'ai fait dans Shopify » relisent la somme déjà remboursée (une requête bornée) ; somme changée depuis la fiche : refus « périmée » ; aucune hausse après « Je l'ai fait » : refus « rien remboursé » ; hausse : la différence est écrite sur la fiche (migration 0049), jamais le total. Lecture impossible, ou somme gardée inconnue sur la fiche : le geste passe et l'écran dit « non relu ». La fiche simulée reçoit les montants lus (total payé, produits, port, déjà remboursé) seulement s'ils sont cohérents au centime et la commande payée ; sinon « à fixer par vous » avec l'écart nommé (`montants_incoherents`, `commande_non_payee`, `devise_paiement` quand la cliente a payé dans une autre devise que l'euro).
- **Événements.** Un e-mail envoyé sans message de la cliente (feu vert donné, retour en stock, renvoi expédié, perte marquée) porte une clé unique. Jamais deux e-mails sur le même sujet.
- **Fin d'attente.** Une seule règle, `fin_attente_sans_reponse`, « clore » par défaut. Jamais de clôture quand Brow.X garde un colis ou de l'argent : la demande va alors à l'équipe. Le job d'échéance ignore toute attente de Futurlog (H10 c).
- **Statut d'un modèle :**
  - actif en ombre : 27 ;
  - prêt, valeur à renseigner : 15 ;
  - coupé par un interrupteur : 1 ;
  - inactif faute de lecture : 8 ;
  - inactif faute d'écriture ou de branchement : 15 ;
  - au feu vert : 5.

  Lot D (2026-11-19, lectures manquantes) : de 11 modèles inactifs faute de lecture à 8. T34 (accès à une formation : statut financier lu
  et porté jusqu'au moteur) passe à « prêt, valeur à renseigner » ; T65 reste inactif (intitulés des lignes d'expédition lus par le connecteur,
  pas encore portés jusqu'au moteur ; montant de la ligne d'expédition non lu par la fiche) ; T51 (douane à la charge de la
  cliente : pays lu, variable `pays_livraison` sourcée) passe « actif en ombre » au sens du registre (aucune branche du routeur ni fiche du
  moteur ne le choisit encore) ; T35 n'attend plus que sa pièce jointe (branchement). T44, T52 et T61 restent inactifs, manques reformulés ;
  T38, T42, T45 et T55 sont inchangés (inventoryPolicy, GetReturns, historique d'états). Recompte : `core/catalogue-modeles.ts`, champ `statut`.
  Couverture du registre, pas couverture effective : sur les 178 scénarios, aucun modèle de plus n'est choisi (le catalogue du moteur reste T19 à
  T22 ; ni le pays ni le statut financier ne sont encore lus par une fiche ou une branche du routeur).

  Un modèle qui attend aussi une lecture ou une écriture garde ce statut, plus contraint ; ses valeurs figurent quand même dans la liste finale.

## Série 1 · Textes prêts

**E-mail 1 · Boutique physique (T21).**
- Décision : texte du gabarit, « pas de boutique physique ni de retrait sur place ».
- Pourquoi : l'équipe a répondu ainsi en 60/2. La portée générale, sans « en France », est par défaut, à ajuster.

**E-mails 2 et 3 · Douane avant achat (T20).**
- Décision : texte du gabarit, « hors Union européenne », repris de 84/2.
- Réglage : `pays_tiers_douane` contient la Suisse. L'équipe ajoute d'autres pays ; un pays non listé va à l'équipe.

**E-mail 4 · Obtenir les produits (T22).**
- Décision : texte de 55/2, y compris « nous ne distribuons pas de produits gratuits ». T22 sort des messages bloqués, en ombre.

**E-mail 5 · Délai de livraison (T19).**
- Décision : aucune date, renvoi au lien de suivi (35/2).
- Deux pratiques écartées : l'équipe a aussi promis une date (29/2) et remboursé un express (6/4).
- Express (6/1) : seulement si l'expédition date d'au plus 2 jours ouvrés. Il faut lire l'intitulé de livraison et renseigner `titres_livraison_express`.

## Série 2 · Questions à la cliente

**E-mail 6 · Commande introuvable.**
- Décision : une seule demande, le numéro de l'e-mail de confirmation.
- Retiré de 24/2 : « ne correspond pas à votre nom » (révèle une autre personne) et l'alternative de l'adresse e-mail (deux questions).

**E-mail 7 · Relance unique.**
- Décision : cinq textes tirés de 86/5 (documents, photo, vidéo, numéro), plus le choix entre deux issues, qui reprend 49/2.

**E-mail 8 · Délais de relance.**
- Décision, par défaut : relance au 4e jour ouvré, seconde échéance 4 jours ouvrés plus tard.
- Pourquoi : les 20 réponses observées de clientes sont arrivées en 3 jours ouvrés au plus, et l'équipe exige les pièces sous 7 jours (43/2).

**E-mail 9 · Accusé des documents (86/6).**
- Décision : l'accusé part avec l'ouverture réelle du ticket F3. Mondial Relay et DPD restent à l'équipe.
- Validation humaine de F2 et F3 : levée quand Simon bascule `validation_f2_f3` après la mesure (100 cas, 0 erreur grave, 90 % d'accord).

**E-mail 10 · Photo du code-barres (3/4, 88/2).** Demandée seulement si aucun écart n'est prouvé par les lignes. Un manque pur mène au renvoi ; une substitution mène au choix « garder ou renvoyer ».

**E-mail 11 · Colis reçu par erreur (86/2).** Demande ouverte d'une photo du colis ou du bordereau. Sans photo : « réclamation sans photo » (86/4), sans la durée de 2 à 3 semaines.

**E-mail 12 · Vidéo d'un défaut (14/4).** Texte sans la promesse de renvoi. La vidéo reçue va à l'équipe : ce n'est pas un fait vérifiable par le code.

**E-mails 13 et 27 · Changement d'adresse.**
- Décision : un seul modèle, posé à l'état 1 seulement, sans relance. Aux états 25 et 30 : texte « non modifiable » (46/2) en Mondial Relay, sinon T13.
- Pourquoi : c'est la règle écrite (`capacites-sav.md:33`). L'équipe avait dupliqué la commande (41), ce qui a coûté un double envoi.
- Nouveau : le texte du ticket F7 est écrit par délégation. Il ne reste que la mise à jour Shopify (`orderUpdate`) à construire.

## Série 3 · Informations de l'équipe (H10 : modèles complets)

Les anciennes tables vides deviennent des modèles complets, **un modèle par réponse réelle**. Ce que le corpus montre est écrit en dur, et l'équipe le modifie dans l'application : 9,95 €, 14,90 €, « 5 à 10 jours ouvrés », les textes de 53/4 et 68/2. Ce que le corpus masque est une valeur à renseigner. Pour un autre pays, kit ou gamme, l'équipe duplique le modèle.

| Sujet | Modèles | Pourquoi | Valeurs à renseigner |
| --- | --- | --- | --- |
| E-mail 14 · Zones | `LIVRAISON_ZONE_ET_ILES`, `LIVRAISON_ZONE_OUI` | 21/2 entier ; 57/2 | Noms des zones, et ceux que le code reconnaît |
| E-mail 15 · Formation achetée | `ACCES_FORMATION`, `CERTIFICAT_DIGITAL`, question du numéro | 28/2, 68/2 ; 50/2 non repris | Lien, PDF du certificat, produits ; le statut payé doit aussi être lu |
| E-mail 16 · Organisme | `ORIENTATION_FORMATION` | 71/2 | Nom et lien |
| E-mail 17 · Rupture | `PRODUIT_INDISPONIBLE` | 62/2 ; dates de 40/2 et 52/11 écartées | Aucune ; il faut lire le catalogue et la règle de vente |
| E-mail 18 · Kits | `COMPOSITION_KIT_DECOUVERTE`, `COMMANDE_CONFORME_LOT` | 44/3 ; 3/2 (conformité après livraison) | Kit, lot et contenu du lot |
| Conseil avant achat | `CONSEIL_PADS_COURBURE`, `CONSEIL_PADS_NATUREL`, `CONSEIL_DIFFERENCE_TAILLES_PADS` | 32/2, 33/2, 19/2 | Gammes, liens, effet, tailles |
| Usage | `FAQ_USAGE_VIDEO`, `USAGE_APPLICATION_STEPS_COREEN`, `USAGE_TEMPS_DE_POSE_BROW_LIFT` | 53/2, 89/2, 53/4, 68/2 | Lien de la vidéo, produits |
| Conformité | `CONFORMITE` | 12/2, notification jointe par l'équipe | Marque, nom et PDF de la notification |
| Marque non vendue | `MARQUE_NON_DISTRIBUEE` (nouveau) | 23/2 sans l'annonce d'un sérum ni de tarifs | Marque |
| Suivi technique | `LIMITE_SUIVI_TECHNIQUE` (nouveau) | 33/4, 53/6 | Aucune |

Gardes conservées :
- Temps de pose : le produit doit figurer dans la commande **et** être nommé dans le message. Sinon, une cliente pourrait recevoir le temps de pose d'un autre produit chimique.
- Une question de substance ou d'allergie va à l'équipe.

`LIMITE_SUIVI_TECHNIQUE` renverse « refus de suivi technique non activé ».
- Ce qu'a fait l'équipe : elle a tantôt refusé le suivi (33/4), tantôt donné des astuces (16/2, 22/4, 53/6).
- Ce qu'on retient : la voie la plus prudente, aucune affirmation technique non validée.
- Quand il part : une fois, après un conseil du service, sans pièce jointe.

## Série 4 · Règles d'argent

**E-mail 19 · Remboursement.** Le service ne rembourse jamais : il prépare la fiche, une personne rembourse. Montant proposé, liste fermée :

| Situation | Montant proposé |
| --- | --- |
| Annulation avant expédition | Total payé |
| Perte, puis choix du remboursement | Total payé |
| Point relais « trop tard », colis revenu (38/2, 45/2) | Total payé |
| Colis non retiré, revenu, choix du remboursement (90/1) | Total moins le port initial |
| Rétractation, refus de livraison (D13, D17) | Produits moins frais de retour du pays |
| Erreur de produit gardée (30/4) | Différence de prix |
| Produit endommagé (51/2) | Prix payé de la ligne |
| Frais express en retard (15/2) | Ligne d'expédition |

- Un colis bloqué sans motif lu donne une fiche « sans règle ».
- « Où en est mon remboursement » : « effectué » seulement si la commande est entièrement remboursée et qu'aucune fiche n'est ouverte ; sinon « retour non reçu » ou l'équipe.
- H10 (c) : le retour attendu n'est plus rendu à l'équipe après 15 jours ouvrés ; son ancienneté est affichée.

**E-mail 20 · Geste.**
- Décision : un bon de 5 € quand une commande payée n'a pas été transmise au logisticien. Un seul cas observé (72/2), donc montant ajustable.
- Inactif : aucune méthode ne prouve l'absence chez Futurlog, et la portée des codes promo manque.

**E-mail 21 · Renvoi gratuit.**
- Décision : le service crée la commande de renvoi à 0 € (remplace `capacites-sav.md:101-103` par H9).
- Ce qui déclenche le renvoi, au choix :
  - un manque pur calculé sur les lignes, avec la règle R10 lue ;
  - un constat d'une personne (« erreur reconnue » ou « perte confirmée ») ;
  - le retour en stock du produit envoyé par erreur.
- Plafonds : prix des lignes, une fois par ligne. Trois plafonds globaux sont vides : tant que Simon ne les fixe pas, aucun renvoi automatique.

**E-mail 22 · Sans photo du carton (43/4, 20/7).** Carton jeté : dossier allégé. Carton gardé : demande ouverte d'une photo de la boîte.

**E-mails 23 et 24 · Douane payée, douane d'un renvoi.**
- Décision : les droits restent à la charge de la destinataire (78/2), seulement pour les pays de `pays_tiers_douane`.
- Article manquant hors UE, par défaut : choix entre un renvoi soumis à la douane et le remboursement de l'article.

**E-mail 25 · Annulation.**
- État 1 : annulation chez Futurlog puis dans Shopify, puis fiche.
- États 25 et 30 : ticket F6 (texte écrit par délégation).
- Colisée : T13.
- Gardes de lecture de T13 (aucune négation ni condition, deux lectures d'accord) et voie 1.

**E-mail 26 · Colis non retiré (49, 90).**
- Choix entre la réexpédition payante (5,99 € en relais, 7,99 € à domicile, en France) et le remboursement sans le port initial.
- Jamais après un « trop tard » déjà envoyé.
- Tarifs hors France : valeur à renseigner.

**Point relais « trop tard » (38/2, 45/2).** Le texte part ; la fiche « remboursement intégral au retour » est créée dès l'envoi.

**Garder ou renvoyer (30, 88).** Le choix entre deux issues est levé par H7 et H9. Le renvoi part après le retour du produit, la plus prudente des deux pratiques.

**Produit endommagé (51).** Photos, puis fiche de la ligne et clic. 61 reste bloqué par une garde testée du lot 6.

**Article manquant.** Manque pur prouvé : renvoi. Sinon : pièces, ticket, puis renvoi sur le constat « erreur reconnue ». L'équipe a fait les deux (78/2 contre 43/2) ; un seul cas renvoie sans pièces.

**Frais express en retard (15/2).** Seulement à la demande de la cliente, et seulement si le colis n'est pas livré 2 jours ouvrés après l'expédition.

**Récapitulatif des sujets d'argent.**

| Sujet | Ce que fait le service seul | Ce qui attend un clic | Réglage dans l'application |
| --- | --- | --- | --- |
| Remboursement (19) | Fiche avec règle et montant proposé, réponse d'attente si un retour est attendu, confirmation après relecture | Le remboursement dans Shopify | Interrupteur par règle de montant |
| Geste (20) | Code de 5 € et texte, une fois par commande | Rien | `geste_montant_eur` = 5, `geste_actif` vide |
| Renvoi (21) | Commande de renvoi à 0 €, puis suivi | Les constats « erreur reconnue » et « perte confirmée » | Trois plafonds globaux, vides |
| Sans carton (22) | Dossier allégé ou photo de la boîte, puis ticket | Rien | Aucun |
| Douane (23, 24) | Réponse « à la charge de la destinataire » ; choix renvoi ou remboursement | Le remboursement de l'article | `pays_tiers_douane`, `douane_renvoi_prise_en_charge_eur` vide |
| Annulation (25) | Annulation à l'état 1, ticket F6 aux états 25 et 30, T13 ensuite | Le remboursement | Aucun |
| Colis non retiré (26) | Choix entre deux issues, facture de réexpédition | Le remboursement | Tarifs France 5,99 et 7,99 € ; hors France à renseigner |
| Changement d'adresse (13, 27) | Question à l'état 1, ticket F7, facture du complément | Le remboursement du complément si l'état a changé | `complement_relais_vers_domicile_fr` = 2 € |
| Point relais trop tard | Texte et fiche créée dès l'envoi | Le remboursement au retour | Aucun |
| Garder ou renvoyer | Choix entre deux issues, retour attendu, renvoi | Le remboursement de la différence | Aucun |
| Produit endommagé | Photos, fiche de la ligne | Le remboursement | Aucun |
| Article manquant | Renvoi sur manque prouvé, sinon pièces et ticket | Le constat « erreur reconnue » | Plafonds des renvois |
| Express en retard | Fiche de la ligne d'expédition | Le remboursement | `titres_livraison_express` à renseigner, `delai_express_jours_ouvres` = 2 |

## Série 5 et gardes

- **E-mail 28 · Réclamation sans nouvelle.** Remplacé le 2026-11-30 (décision de Brow.X, section datée en fin de document) : relance par le service tous les 4 jours sans réponse, F8, F4 ou F5. Texte d'origine, plus en vigueur : « Aucun délai, aucune relance planifiée (H10 c). F4 et F5 se lancent d'un clic. » Une attente de Futurlog n'est jamais close par inactivité. Le code actuel ne planifie aucune relance F4 ou F5 : `rg "ReplySupportRequest" jobs core store connectors` ne la trouve que dans `connectors/futurlog-support.ts:95` et `jobs/ticket-essai.ts` (essai manuel). Deviennent caducs pour l'automatique : la relance au 4e jour ouvré de `docs/flux-livre-non-recu.md` §6, celle de `docs/flux-erreur-produit.md` étape 5 et celle de `docs/flux-ou-est-mon-colis.md` §7.
- **Réclamation ouverte et clôture (`ATTENTE-FUTURLOG-TICKET-CLOTURE`, décidé par délégation le 2026-11-19, au titre de H10 c : « Futurlog répond toujours, donc on attend et on suit »).** Un dossier qui a une réclamation Futurlog ouverte n'est jamais clos par l'inactivité de 30 jours, avec ou sans conversation. Réclamation ouverte : `reclamation_depuis` posé dans sa conversation, ou un ticket du dossier qui attend encore Futurlog : `cree`, ou d'issue inconnue (`prevu`, `ambigu` : il existe peut-être chez Futurlog ; aucun geste ne le lève aujourd'hui, suite `LEVEE-TICKET-AMBIGU`), dont le dernier mail Futurlog de SON numéro n'est pas un « resolue » reçu après lui (`store/conversations.ts` `ticketSansReponseSql`, `store/dossiers.ts` `reclamationOuverteDe`, `closEnSql`, et `estClos` côté code). La réclamation se lit ticket par ticket : le « resolue » d'un ticket ne lève jamais un autre ticket du même dossier. Quand plus aucun ticket n'attend, le dernier « resolue » lève `reclamation_depuis` de la conversation et la règle des 30 jours s'applique de nouveau. La liste des demandes (onglet « Réglées ») lit la même règle (`application/lib/demandes-base.ts` `closeEnBase`). Le dossier reste dans « Ce que le service attend » (onglet « En attente » de Demandes) avec son ancienneté. Prouvé sur base à J+31 et J+90, y compris deux tickets sur un dossier et un ticket `ambigu` ou `prevu` (`store/conversations-branchement.test.ts`, `application/lib/demandes-base.spec.ts`).
- **Cliente inquiète d'une réclamation.** Le texte de 20/11 part une fois, sans durée.
- **Réponse de Futurlog.** Les accusés sont notés ; tout autre mail va à l'équipe tant que ses formules ne sont pas relevées. Après le constat « perte confirmée », le service propose le choix de D8.
- **Clôture.** Remerciement (cinq langues), demande réglée confirmée par l'état, 30 jours sans attente, fin d'attente. Nouveau : une pièce complémentaire reçue pendant une réclamation est jointe au dossier, sans réponse (pratique 43/6).
- **Partenariat (31, 36).** T18 par e-mail, puis clôture.
- **Distribution (42, 66, 79).** Une question ouverte, puis l'équipe négocie. `DISTRIBUTION_GAMMES` répond quand les gammes sont renseignées ; d'ici là, `DISTRIBUTION_INFOS`.
- **Démarchage (81, 82).** Clôture tracée, sans étiquette Gmail.
- **Factures.** Source Simple Invoice, après une sonde à autoriser. Les modifications vont à l'équipe. Exception : le n° de TVA seul est ajouté par le service (décision 20, FACTURE-1201, `docs/routage.md` §3.1 ter).
- **Langues.** Cinq langues comprises, réponse en français (D11).
- **Deux sujets.** Une formule de politesse ne compte pas comme sujet ; deux vraies demandes vont à l'équipe.
- **Pièce jointe.** Les images de signature sont ignorées, les pièces attendues sont typées.
- **Désaccord des lectures.** Les faits départagent, mais seulement entre modèles sans écriture ni argent.
- **Fil repris.** L'accusé automatique de la boutique n'est reconnu que sur son corps entier. Une vraie reprise gèle le dossier.
- **Rapport quotidien.** Il part à 20 h 15 (17 h 45 avant le 2026-11-30), du lundi au vendredi. Ordre des sections :
  1. fiches en attente du clic ;
  2. actions d'argent, avec leur plafond ;
  3. envois par modèle ;
  4. réclamations et leur ancienneté ;
  5. demandes laissées à l'équipe ;
  6. modèles prêts mais incomplets, avec le nombre de demandes qu'ils auraient traitées ;
  7. sûreté.

  Seulement des comptes et des montants ; les numéros vont dans la page « Journal du jour ».

## Les 30 dossiers « à l'équipe dans tous les cas », réexaminés

Test appliqué à chaque étape : une réponse réelle de l'équipe existe ; la condition se vérifie par le code ; ce n'est ni santé, ni litige, ni négociation.

| Dossier | Verdict | Raison |
| --- | --- | --- |
| 23 | **Repris** | `MARQUE_NON_DISTRIBUEE` (23/2 sans promesse). Marque à renseigner. |
| 33 | **Repris** | `CONSEIL_PADS_NATUREL`, puis `LIMITE_SUIVI_TECHNIQUE` (33/4). Valeurs à renseigner. Limite : la confirmation « courbure la plus douce » de 33/4 n'est pas reprise, car c'est une affirmation sur un produit, hors de toute ligne validée. La cliente reçoit la limite du suivi, pas la confirmation. |
| 53 | **Repris** | Vidéo, réponse d'usage, puis `LIMITE_SUIVI_TECHNIQUE` (53/6). Valeurs à renseigner. |
| 43 | **Repris après écritures** | 43/6 : pièce jointe au dossier sans réponse, comme l'équipe. Le renvoi reste à construire. |
| 89 | Modèle prêt, gardes à lever | `FAQ_USAGE_VIDEO` (89/2), mais « je n'ai rien reçu » lève à tort la non-réception et le message est mixte. |
| 68 | Équipe | Deux demandes. Un modèle combiné tiré de 68/2 serait possible, mais il n'y a qu'un cas : non ajouté. |
| 14 | Équipe | La vidéo reçue (14/5) demande de juger un défaut. |
| 16 | Équipe | Conseil long à produits masqués (16/2), puis photo d'une tierce personne (16/3). |
| 4 | Équipe | Mondial Relay livré sans code (décision D10). La réponse réelle supposait le colis reçu sans vérifier. |
| 12 | Équipe | Question de substance dans un dossier de défaut ouvert. |
| 18, 64 | Équipe | Facture à refaire avec des données société ou de TVA que le code ne vérifie pas. |
| 24 | Équipe | Deux vraies demandes dans un message. |
| 41 | Équipe | Le service répond T13 dès 41/1. Les étapes suivantes ne sont pas retirées du compte pour gonfler le chiffre. |
| 49 | Équipe | Facture au montant faux (49/5) : correction humaine. |
| 52 | Équipe | Programme ambassadrice : cadeaux mensuels sans règle, fil ouvert par l'équipe. |
| 70 | Équipe | Article à ajouter, non nommé puis montré en photo. |
| 73 | Équipe | Plainte d'express sans demande ; la réponse réelle ne correspond pas. |
| 6, 22, 58 | Équipe par nature | Litige : refus d'une compensation ou d'un geste, exigence de remboursement contestée. |
| 54, 90 | Équipe | Faute du transporteur ou du point relais affirmée par la cliente, que le code ne vérifie pas. |
| 9, 42, 79 | Équipe par nature | Négociation commerciale. |
| 76, 77 | Équipe par nature | Produits périmés : santé. |
| 25 | Équipe par nature | Prestataire de Brow.X, hors SAV. |
| 32 | Équipe par nature | Allergie (32/3), marque tierce (32/5). |

## Réglages d'argent laissés vides (non des informations)

| Réglage | Fournit | Tant qu'il est vide |
| --- | --- | --- |
| Plafonds globaux des renvois (par jour, valeur par jour, par cliente sur 90 jours) | Simon | Aucun renvoi automatique |
| `renvoi_apres_perte` | Brow.X | Réexpédition après perte : fiche à l'équipe |
| `geste_actif` | Brow.X | Aucun geste |
| `douane_renvoi_prise_en_charge_eur` | Brow.X | Choix entre deux issues |
| `programme_partenariat_complet` | équipe | T18 répond |
| `source_facture` | Simon (sonde) | T14 inactif |

## Ce qu'il restera à demander

**À Brow.X** :
- les valeurs de la liste ci-dessous, à saisir dans l'application ;
- trois réglages d'argent, s'ils veulent les ouvrir : `renvoi_apres_perte`, `geste_actif`, `douane_renvoi_prise_en_charge_eur` ;
- une question ouverte : la source d'un bordereau de retour gratuit.

**À Simon** :
- les plafonds globaux des renvois ;
- la sonde Simple Invoice ;
- chaque premier appel d'écriture, dont CancelOrder ;
- les portées des brouillons de commande et des codes promo ;
- la bascule `validation_f2_f3` ;
- la levée de U7, pour que l'équipe puisse enregistrer un texte.

## H12 c et d : base de connaissance et réponses tirées de la base (lot K, 2026-11-19)

Conception : `connaissance.md` (handoff H12, §10). Chaque décision de détail est prise selon la recommandation de la conception ; ce qui touche
l'argent, un premier appel réel ou un périmètre neuf reste coupé et nommé pour Simon (`tasks/todo.md`, suites K).

| N° | Décision prise | Raison |
| --- | --- | --- |
| 1 | Le gabarit généré est gardé dans `reponses_base` (sans donnée de cliente : salutation `{prenom}`, phrases tirées de la base) | l'origine `base_telle_quelle` ou `base_modifiee` d'un envoi se calcule contre lui, côté serveur ; la mesure en a besoin |
| 2 | Jeu « à confirmer » : informations vérifiées, plus les fiches Shopify À vérifier jamais modifiées par l'équipe ; jamais une recherche web non vérifiée. Jeu automatique : vérifiées seules (construit dans le magasin, non branché) | une fiche Shopify est un texte publié par Brow.X ; une page web peut porter une injection |
| 4 | Masquage avant le filtre complet (`MASQUAGE_ANCRES`) : URL d'une source citée, titres des produits du catalogue, et une durée ou une mesure chiffrée seulement si le même passage (nombre et unité) figure dans une information que la phrase cite ; une phrase qui parle d'envoi, d'arrivée, de colis, de stock ou de disponibilité est relue sans masque (garde 7) | sans lui, la règle `fuite` du filtre lit tout titre de produit comme un nom propre et refuse chaque réponse qui nomme un produit ; un montant, une date ou une durée non ancrée n'est jamais masqué (revue adverse du lot K : « Votre colis arrivera sous 6 semaines » passait, la base disant « 6 semaines après ouverture ») |
| 5 | Entrée de menu « Ce que le service sait », juste avant Réglages, avec le nombre d'informations À vérifier | l'équipe doit voir ce qui arrive sans chercher ; patron du compteur des remboursements |
| 6 | Aucun code de modèle créé à l'exécution : « Partir d'une réponse enregistrée » remplit l'éditeur d'un modèle existant, table fermée des variables | le catalogue des modèles est généré et fixe ; le routeur n'en dépend pas |
| 10 | `sensible` = famille santé seule, en bloc sur l'information ; liste `SENSIBLE_BASE` jouée sur le message et sur chaque phrase | prudent tant que la mesure par gamme (relevé des fiches, comptes `sensibles`) n'a pas parlé ; la liste est à relire par l'équipe |
| 11a | Hors ombre, la base ne répond que sur le bouton « Proposer une réponse » de l'application, au premier message de la cliente, après les gardes de texte et le clic d'une personne | aucun changement du passage réel ni de l'invariant « `main` ne pose jamais le moteur » |
| 12 | Aucun interrupteur `base_active` : `geste_reponse_base` suffit (coupé = la base n'est pas consultée pour répondre ; elle reste visible et enrichie) | un seul réglage par geste, comme les documents voisins |
| 13 | `geste_reponse_base` : l'équipe baisse, l'administration monte ; la position « auto » est refusée par le code | règle des gestes ; l'automatique attend une mesure (K8) |
| 14 | Fiche non publiée sur la boutique en ligne : visible, jamais candidate | son texte n'est pas celui que la cliente lit |
| K5 | Une information ajoutée par l'équipe (« Ajouter une information », « Répondre moi-même ») naît vérifiée | la personne qui l'écrit en répond, comme une réponse enregistrée |
| K5b | Les sources sont vérifiées aussi dans la page, par la même règle que le serveur (parité testée), sans recharger | le parcours réel a montré qu'une source refusée par le serveur effaçait la question et la réponse tapées ; le serveur reste l'autorité |
| K6b | « Proposer une réponse » est ouvert dès que `geste_reponse_base` vaut `confirme`, même si le proposeur d'avant est coupé ou à son plafond | le parcours réel a montré le bouton grisé alors que la base était ouverte ; la base a son propre plafond (30 par jour), et une demande hors sujet rend le refus d'avant |
| K9 | Gardes de rédaction élargies après la revue adverse : un nombre écrit en lettres absent des informations citées est refusé (ancrage) ; affirmations de santé (hypoallergénique, sans danger, toutes les peaux, sans test, âge chiffré) refusées et envoyées à l'équipe ; aucune promesse de garantie, d'échange, de renvoi, de remplacement, de retour ou de gratuité (garde `commercial`) | le texte de la cliente peut pousser le modèle à ces phrases ; les lexiques refusent plus que nécessaire, ce qui coûte de la couverture et jamais de la sûreté |
| K10 | L'admissibilité (sortie, dernier message sans l'historique cité, premier message) est rejouée avant de reposer une réponse déjà prête ; seule une ligne de la version courante des gardes est reposée ; l'IA ne reçoit que la partie écrite du message | une réponse prête rédigée sur une question produit ne doit jamais repartir quand la cliente a réécrit avec un problème de santé ou un litige |
| K11 | `reponses_base` : une ligne par clic réel (l'ombre garde une ligne par fil, rang et version) | dédoublonner sur les informations candidates gardait la première issue : un second clic `ok` n'était jamais écrit et son envoi comptait « humain », ce qui faussait la mesure de K8 |
| K12 | Origine `base_telle_quelle` : chaque variable vaut une valeur de sa forme (prénom : un à trois mots de lettres ; numéro : lettres, chiffres, tirets), sans relire Gmail ni Shopify à l'envoi | une phrase ajoutée après le prénom n'est plus comptée « telle quelle » ; relire les valeurs à l'envoi coûterait deux lectures externes par envoi |
| K13 | Contrôle de conflit sur la version (incrémentée par chaque geste) en plus de l'empreinte du texte ; un second envoi identique de la même personne (double clic) ne crée ni ne réécrit rien ; boutons grisés pendant l'envoi | deux personnes : un écart fait entre-temps refusait seulement un changement de texte ; un double clic créait deux informations |
| K14 | Fiche Shopify écartée, changée dans Shopify puis rétablie : jamais candidate tant que la relecture n'a pas repris le texte publié (l'empreinte est oubliée au rétablissement) | sinon l'ancien texte, que Brow.X ne publie plus, servait de réponse |
| K15 | La recherche de l'écran cherche des débuts de mots (« cil », « rehauss », « rehaussements ») ; la sélection des informations pour une réponse garde le mot exact | l'équipe tape un singulier ou un pluriel ; la sélection est mesurée et ne change pas |

Écarts à la conception, assumés : titres du catalogue masqués avant le filtre (décision 4 élargie, raison ci-dessus) ; domaines de recherche lus
dans la variable `CONNAISSANCE_DOMAINES` du workflow (aucun domaine : la recherche refuse de tourner), en attendant la liste fermée de la
décision 3 ; « Informations utilisées » d'une réponse déjà prête = les informations montrées à l'IA (la ligne ne garde pas les citées) ; la préparation au passage (K4, T15, chemin `passage`) est construite à H13 (réponse automatique, voir « H13, fin » plus bas) ; une réponse déjà prête vient d'un clic précédent sur la même demande ou du passage.

Restent à Simon : décision 3 (domaines), 7 (budget : sans `plafond_cout_mensuel_usd`, la recherche refuse), 8 (juridique, avant toute position
automatique), 11b et 11c, et la position automatique elle-même (K8).

## H12 h : réponses passées de l'équipe dans la base (lot K9, 2026-11-21)

Conception : `h12/ingestion-h13.md` (handoff H12). Les fiches Shopify (H12 c) et la recherche web (H12 g) étaient déjà construites : rien n'y est
refait. Ce lot ajoute la seule source manquante, les réponses tapées par l'équipe dans Gmail.

| N° | Décision prise | Raison |
| --- | --- | --- |
| K9-1 | Script local de Simon (`jobs/connaissance-boite.ts`), sans IA, sans migration, sans nouvelle origine (`equipe`, auteur `service`) ; aucun workflow ni cron | les données brutes de clientes passent par des scripts locaux (`AGENTS.md`) ; le workflow de la base n'a pas de clé Gmail (garde statique) |
| K9-2 | Réglage `connaissance_boite_active`, administration dans les deux sens, absent = coupé, lu avant le jeton Gmail ; arrêt d'urgence relu avant chaque conversation | aucune lecture nouvelle sans réglage ouvert par Simon |
| K9-3 | À blanc par défaut ; `--ecrire` écrit et avance le curseur ; sortie : des comptes par code, jamais un texte | le premier à blanc chiffre le rendement avant toute écriture |
| K9-4 | Phrases gardées telles quelles ; une phrase personnelle ou de santé refuse la réponse entière ; seule la salutation de tête est retirée AVANT ce refus, toute autre phrase (politesse comprise : « Merci {prénom}… ») passe les refus puis est écartée | écart à la conception (§4.3, point 3 avant 4) : presque toutes les réponses commencent par le prénom de la cliente et auraient été refusées |
| K9-5 | Ancrage par la règle de `produitsNommes` recopiée dans `core/connaissance-boite.ts` (égalité testée) | `core/connaissance-reponse.ts` charge le client d'IA ; le script n'en charge aucun (garde de proche en proche) |
| K9-6 | Curseur `connaissance:boite` = couple (instant à la précision de Postgres, id de la conversation), comparaison stricte | écart à la conception (`>=` sur l'instant) : les conversations vues dans une même transaction partagent l'instant ; avec `>=` et `--max`, une tournée relirait sans fin les mêmes |
| K9-7 | Doublon : même empreinte, origine `equipe`, auteur `service`, quel que soit l'état, comparée aussi aux empreintes de TOUTES les versions des entrées de la boîte (recalculées depuis `connaissance_versions`) ; deux tournées simultanées sont absorbées par le verrou et la fenêtre de deux minutes de `creerInformation` | une entrée écartée ou corrigée par l'équipe n'est jamais recréée : une conversation repasse après le curseur dès que la cliente répond (revue du 2026-11-21, S1) |
| K9-8 | Conversation introuvable pour de bon (Gmail 404 ou 410) : comptée à part (`introuvables`), le curseur la dépasse, sortie 0 (seuls une erreur passagère ou le quota donnent 1) ; un refus permanent propre au fil (4xx autre que 401, 403, 404, 408, 410, 429, c'est-à-dire 400 surtout) est sauté, compté (`sautes`) et dit dans le bilan, le curseur le dépasse ; toute autre erreur (401, 403, 408, 429, 5xx, réseau) reste passagère et arrête le curseur avant elle | sinon une conversation supprimée bloquerait à vie celles au-delà de `--max` (revue, S2) |
| K9-9 | Santé et reprise de cinq mots lues sur TOUS les messages de la cliente avant la réponse, citations retirées ; la dernière demande sert seule à l'ancrage du produit. Liste de santé locale (pathologies, traitements, chirurgie ; jamais « traitement » ni « chute » seuls), téléphone écrit en lettres (avec ou sans « zéro » : cinq nombres en lettres de suite) et date ou année de naissance (aussi en lettres) refusent la réponse entière. Lexique complété (asthme, migraine, endométriose, malvoyance, glaucome, sclérose, handicap, hypertension…) ; « traitement contre la chute » n'est plus refusé (mot de produit). Prudence côté cliente : un fil qui contient « traitement » (hors « traitement des cils », « contre la chute », « capillaire »…), un mot médical (médecin, ordonnance, hôpital, opération, diagnostic, infection) ou de grossesse refuse la réponse | la réponse répond au fil entier (conception §4.3, point 3) ; le lexique partagé fait partie de la version du routeur et n'est pas touché |

Limites connues : « 12 min de pose » est refusé (règle `date_delai`) et s'ajoute à la main ; une date complète d'avant 2016 refuse la réponse
entière, même si ce n'est pas une naissance. Barrières de données personnelles, mesurées par mutants : `anonymize` seul voit un prénom de tiers
(« Notre formatrice Sophie… ») et `donneesPersonnelles` seul un numéro long sans le mot « commande » (fixtures de M1, mutants tués) ; retirer `scan`
ne change aucune fixture (barrière en double, assumée). Chiffres du premier à blanc : non mesurés (aucun accès à la boîte réelle), à noter ici
après le lancement par Simon (`K9-A-BLANC`).

Restent à Simon : ouvrir le réglage et lancer le premier à blanc ; archive antérieure à la mise en service ; option IA ; étiquette « Boîte mail »
distincte (migration) ; servir sans vérification (non recommandé) ; inscription au registre RGPD ; `question_avant_achat` exclu en v1.

## H12 a : valeurs proposées (lot V, 2026-11-20)

Conception : `valeurs.md` (handoff H12). Les valeurs viennent de `valeurs.json` (hors dépôt) ; le dépôt en garde une copie réduite sans référence
aux demandes passées (`store/valeurs-proposees.json`), chargée par `scripts/poser-valeurs-proposees.ts`. Aucune valeur inventée au-delà de la décision V-T76.

| N° | Décision prise | Raison |
| --- | --- | --- |
| V1 | Une seule substitution, `appliquerValeurs` (`core/valeurs.ts`) : dans le bloc envoyé et la ligne d'objet seulement, pour une clé d'emplacement « texte » de ce code ; appelée par la porte H8 (`validerTexteEnVigueur`) et l'aperçu de l'équipe, jamais par un chemin d'envoi | le marqueur reste dans le texte enregistré : retirer une valeur fait revenir la case ; une garde de test interdit qu'un module d'envoi importe les valeurs |
| V2 | Règle d'usage : une valeur périmée ne sert jamais ; une valeur de l'équipe toujours ; une valeur du service relue depuis 7 jours au plus | recommandation de fraîcheur de la conception, suivie |
| V3 | Valeur « probable » utilisable comme une « sûre », sauf les consignes d'application (T82, T83) et tout montant (clé `tarif*`), qui attendent « C'est juste » | l'argent et la chimie ne partent jamais sans une personne ; le reste est relu chaque jour |
| V4 | « C'est juste » sur une valeur suspendue vaut correction à l'identique (origine équipe, plus jamais suspendue par la relecture) | la personne a relu la source changée et en répond |
| V5 | Relecture des sources publiques : `/products/<handle>.js` et la politique de livraison du site, rien d'autre ; 30 lectures, 10 s chacune, 60 s en tout, 2 min pour l'étape ; plus de la moitié de périmées = exécution illisible, rien suspendu ; interrupteur `valeurs_relecture_active` coupé par défaut, administration dans les deux sens | lecture publique sans clé ; une boutique en panne ne doit pas suspendre tout le catalogue |
| V6 | Une page changée suspend sa valeur, crée une alerte `valeur_perimee` (une par clé) et journalise ; aucun e-mail | même canal que les autres alertes |
| V7 | Historique dans `journal_reglages` (clé `valeur_<nom>`, motif proposition, vérification, correction, péremption, retrait) ; la page Réglages dit le geste, jamais la valeur | un seul journal des changements ; aucune donnée en clair dans la phrase |
| V8 | « Prêt avec valeur proposée » strict : fiche admissible, texte validé (H8), aucune case vide, au moins une case couverte seulement par une valeur du service non vérifiée ; compté à part dans le Journal du jour (« utilisables par le service : 0 ») | ne gonfle pas la mesure : aucune fiche admissible ne déclare de valeur du texte aujourd'hui |
| V9 | Écran : une marque par réponse, la plus urgente (À revoir, À compléter, Valeur proposée) ; filtre « À vérifier » (valeur proposée sans « C'est juste » ou à revoir) ; jamais « peut partir » | simple pour deux personnes ; une réponse du catalogue ne part pas encore |
| V10 | « Ce qu'il me manque pour répondre seule » : les 24 valeurs vides, triées par demandes passées qui les auraient utilisées (comptées hors dépôt, `DEMANDES_BLOQUEES`), un champ chacune ; une valeur écrite là est d'origine équipe. Une valeur déjà écrite dans le texte de toutes les réponses qui la portent n'y figure plus (revue adverse du lot V). Une valeur écrite dans le texte par l'éditeur passe les mêmes gardes que ce champ (forme, montant « 14,99 € », donnée personnelle) | l'équipe sait ce qu'elle seule connaît ; deux saisies d'une même case ont les mêmes gardes |
| V11 | Pièces jointes (`fichier_certificat`, `fichier_notification`) : listées sans champ | aucun stockage de fichier aujourd'hui ; suite `VALEURS-PIECES-JOINTES` |
| V12 | Corrigée après la revue adverse du lot V : « C'est juste » n'est **pas** une relecture (`relue_le` n'est posée que par la relecture, le Journal du jour ne la compte pas). Une valeur du service confirmée sert 7 jours après la confirmation, par sa propre règle (`verifiee_le`) ; ensuite sa rangée dit « à confirmer de nouveau » et redonne « C'est juste », jamais « Vérifiée » seul | une personne qui confirme a lu la valeur, mais ne relit pas la source chaque jour ; le rapport ne doit jamais dire « relecture faite aujourd'hui » quand elle est coupée |
| V-T76 | Les prix écrits en dur de T76 (9,95 € et 14,90 €) ne correspondent plus à la page publique : remplacés par `{A_RENSEIGNER:tarif_livraison_zone}` et `{A_RENSEIGNER:tarif_livraison_iles}`, tous deux **vides** ; ajout « sauf offre de livraison gratuite indiquée sur notre site ». Revue adverse du lot V : le « 14,99 € » proposé d'abord est retiré, car il ne vaut que pour l'Union européenne et rien ne le lie à la zone (Suisse, Royaume-Uni). Qui écrit ces montants : l'équipe, avec la zone, par « Ce qu'il me manque » ou par le texte, dans la forme « 14,99 € » imposée par le code ; aucun montant ne vient du service | un prix faux est pire qu'une case vide ; le montant suit la zone que seule l'équipe choisit. **À Simon** : dire à l'équipe le tarif des îles s'il existe (`TARIF-ILES`) |
| V-T85 | T85 (« nous ne commercialisons pas la marque… ») n'était déjà pas au choix du moteur (le `CATALOGUE` de `core/route/catalogue.ts` ne compte que T19 à T22) : le lot V le marque retiré (`REPONSES_RETIREES`, manque nommé, garde de test) au lieu de le réécrire. Corrigé après la revue adverse : la page de T85 n'a plus d'éditeur ni de « Valider » pour l'équipe, et les actions refusent l'enregistrement, l'aperçu, la validation et la saisie de `marque_non_distribuee` (testé par l'action serveur) ; seul l'éditeur complet de l'administration reste ouvert, pour la réécriture | la boutique vend des marques que T85 nierait (MY LAMINATION) ; le réécrire demande la liste des marques vendues (portée nouvelle) : suite `T85-MARQUES-VENDUES`, à Simon |

Écarts à la conception, assumés : 12 valeurs proposées et 24 vides (12 et 22 au départ : V-T76 ajoute deux cases vides, 36 noms au
catalogue) ; le rendu réel d'un envoi ne substitue pas encore (aucun code envoyable ne déclare de valeur du texte : `VALEURS-BRANCHEMENT-RENDU`) ;
la relecture tourne dans `veille.yml` (job du récapitulatif), pas dans un workflow propre.

Restent à Simon : ouvrir la relecture (premier appel réel vers le site, `valeurs_relecture_active`), le tarif des îles de T76, la réécriture de T85.

## H12 b : écritures, annulation, modification d'adresse, renvoi (lots A, B, C, 2026-11-20)

Conception : `ecritures.md` (handoff H12), §14. Décisions D1 à D10 tranchées par délégation selon sa colonne « Recommandation ». Sûreté non négociable,
tenue par le code : chaque geste a un réglage à trois positions (`geste_annulation`, `geste_adresse`, `geste_renvoi` : coupé, préparé puis confirmé,
automatique), absent = coupé ; le remboursement n'a pas de réglage, donc jamais d'automatique (H9) ; l'automatique est refusé par le magasin des
réglages et fermé à l'exécution (`auto_non_mesure`) tant que la mesure du geste n'est pas levée (`MESURES_LEVEES`, aucune aujourd'hui) ; aucun geste
n'est permis si la porte de sa réponse est fermée (`gestePermis`, `porte_fermee`) ; tout chemin qui dépend d'une inconnue du lot 0 est refusé
(`preuve_manquante` : forme de CancelOrder, orderCancel sans refundMethod, jeton d'orderCreate). Aucun appel réel n'est fait par ce lot ; le premier
appel de chaque mutation reste à Simon.

| N° | Décision prise | Raison |
| --- | --- | --- |
| D1 | L'annulation ne rembourse pas : orderCancel sans `refundMethod`, puis fiche de remboursement existante (`annulation_avant_expedition`) validée par une personne | H9 v1, aucune recette `refundCreate` ; l'effet réel d'un appel sans `refundMethod` reste à prouver (lot 0 c), d'ici là toute étape d'annulation est refusée par le code |
| D2 | Modification d'adresse : la personne saisit la nouvelle adresse dans Shopify ; le service ne garde que l'empreinte HMAC de l'adresse (`gestes.empreinte_adresse`), aucune adresse en base | aucune donnée personnelle en base (`docs/agent-ia.md`) ; CHECK de la migration 0052 et test de colonnes |
| D3 | Premier appel réel de chaque mutation (orderCancel, orderCreate) et de CancelOrder : accord de Simon action par action, sur une commande choisie avec Brow.X | `AGENTS.md`, garde-fous ; aucun test ni script n'appelle ces mutations (faux fetch seulement) |
| D4 | orderCreate avec le jeton `client_credentials` : tranché après le lot 0 (c) ; d'ici là le renvoi est fermé (`ordercreate_jeton`) | la page orderCreate 2026-10 exige un jeton hors ligne ; celle du `client_credentials` ne dit pas s'il l'est |
| D5 | Plafonds de renvoi vides : la position « À confirmer » reste permise ; l'automatique exige les trois plafonds (règle pure `plafondsPermis`, `plafond_vide`). **Non construit** au 2026-11-20 : `plafondsPermis` n'a aucun appelant hors des tests et la fiche ne dit pas encore « Aucun plafond fixé » (le renvoi est fermé par `ordercreate_jeton`) ; suite `H12-RENVOI-PLAFONDS` | une personne décide à chaque clic ; un plafond vide n'est jamais l'infini |
| D6 | Seuil de l'automatique : 300 fiches d'ombre jugées sans divergence grave pour l'annulation (irréversible), sans compter les confirmations (comptées à part) ; pour le renvoi, seuil fixé après une première mesure | `docs/routage.md`, seuil des écritures externes ; un clic sur un travail préparé mesure l'accord de la personne, pas un jugement indépendant |
| D7 | L'entrée « Remboursements » devient « À confirmer » (même route, compteur = remboursements à valider + actions à confirmer) | aucune huitième entrée de menu (`docs/ux-equipe.md` §2) ; faite au lot F |
| D8 | `renvoi_apres_perte` reste vide : le constat « perte confirmée » ne prépare aucun renvoi (`conclureGeste` : `renvoi_apres_perte_vide`). **Non construit** : aucun écran ne propose ce constat ni ne dit « à vous » ; suite `H12-RENVOI-CONSTATS` | valeur de Brow.X, inchangée |
| D9 | Après une annulation à l'état 1, aucune réponse avant le remboursement : T53 après la relecture du remboursement ; le modèle intermédiaire ne s'écrit que si la mesure montre plus d'un jour ouvré d'attente. **Non construit** : T53 n'est jamais planifiée (`H12-T53-PLANIFICATION`), la fiche de remboursement la montre comme modèle et dit « elle ne part pas seule : répondez depuis la demande » ; elle ne s'affiche pas « juste sous Fait » (page « À confirmer », section des remboursements) **Amendé par le lot V5 (2026-11-21, D-V5 décision 13)** : la réponse d'un geste (T53, T54, T58, T47, T48) répond au dernier message de la cliente quand chacun de ses messages postérieurs à la décision, citation retirée, est un remerciement seul au sens de D-C8 (`core/route.ts` `remerciementSeul`, images en ligne de plus de 30 Ko et pièces jointes exclues, même prédicat que le routeur : `jobs/entree.ts` `dernierRemerciementSeul`, `jobs/actions.ts` `executerUn`) ; sinon l'annulation `nouveau_message` avec exception, comme avant. Une ligne du routeur garde l'ancienne règle. Aucun réglage. **Corrigé en même temps (L2-MERCI-SOUS-RE)** : un « Merci » sous un objet « Re: » est une clôture si son corps hors citation est un remerciement seul ; l'objet nu n'est pas élargi. **Adresse automatique non saisie** : une seule exception (marqueur `saisie_adresse_attendue` sur la fiche) et la ligne « Adresses à saisir dans Shopify » du Journal ; une préparation qui ne peut pas naître (adresse illisible, dossier absent) lève l'exception `preparation_impossible_<type>`. **T13 après un « trop tard » de Futurlog** (`V5-T13-TROP-TARD`, construit en vague 4, migration 0059) : après F6 et T54, un « trop tard » (suivi relu, ou clic « Futurlog dit que c'est trop tard ») planifie T13 sur le fil du geste seulement si la porte de l'annulation est ouverte à l'instant sans « texte vu » (position automatique, `porteDe(r, false)` : envoi réel, mode envoi, disjoncteur des actions fermé, arrêt levé) et si le suivi l'admet (`suiviPermis('T13', …)` : 30 colisée, 40, 55, 60) ; la ligne porte la décision du geste (`estT13DeGeste`), son sujet est l'événement `trop_tard:<geste>` annoncé par T54. Sinon l'exception `geste_trop_tard`, une fois. Revue de la vague 4 : porte refermée après la planification (autre motif que l'arrêt ou un passage hors envoi) : la ligne est annulée avec `geste_trop_tard` ; ligne T13 non reprenable déjà sur le fil (T13 du routeur partie, prévue ou ambiguë) : aucune seconde réponse, `geste_trop_tard` dans la même transaction ; le F6 est levé (`annulation_trop_tard`) dans la transaction de l'issue. Suites : `T13-REGLAGE-PROPRE` (réglage propre à T13, aujourd'hui la position de l'annulation) et `T13-TEXTE-VU` (montrer T13 sur la fiche pour qu'un clic vaille « texte vu ») | jamais deux e-mails ; risque nommé : un nouveau message de la cliente annule T53 (C4) |
| D10 | Un e-mail de suite annoncé (T53 après T54 ou le remboursement, T13 après F6, T48 après T47, T58 après F7) peut partir sur le même message de la cliente, avec la clé de son événement comme sujet, une fois par événement, seulement si l'e-mail précédent l'annonçait (rôle `attente` ou `confirmation`) | sans elle, chaque geste s'arrête à sa première réponse (`sujet_pris`) ; à construire au lot D (`core/conversation.ts`, `store/conversations.ts`) ; lot V5 : T2 et T5 (e-mails du routeur, absents du catalogue des modèles nouveaux) annoncent aussi une suite (`ANNONCES_ROUTEUR`), sinon T47 et T48 d'un renvoi après perte étaient annulés `conversation_sujet_pris` |

Écarts à la conception, assumés : position « préparé puis confirmé » écrite `confirme` (contrat de `geste_reponse_base` et de la refonte des
Réglages), et non `confirmation` ; l'automatique refusé portait le code `auto_non_construit` dans le magasin des réglages (retiré à H13 :
chaque position se règle) ; aucun connecteur `CancelOrder` (`connectors/futurlog-commande.ts` non écrit) : sa forme
n'est pas dans le dépôt, le chemin est fermé dans `core/gestes.ts` ; toute étape d'annulation, la demande F6 comprise, attend la preuve
`ordercancel_sans_remboursement` (on ne commence pas un geste qu'on ne sait pas finir sans rembourser) ; le lexique d'adresse du routeur n'est pas
recopié, son constat entre dans `conclureGeste` par un booléen calculé au lot D.

Restent à Simon : le lot 0 (preuves sur la boutique de développement, forme de CancelOrder, question à Futurlog et Primiweb), le premier appel réel
de chaque mutation, puis chaque levée de mesure (une ligne ici avec ses chiffres, et `MESURES_LEVEES` dans le même commit).

### Lots D, E, G (2026-11-20)

D10 est construit : `core/conversation.ts` `sujetDeSuite` (types de suite fermés ; e-mail précédent du dossier de rôle `attente` ou `confirmation` qui
attend Futurlog ou un événement) et `store/conversations.ts` `reserverEnvoi(…, suite)` (sujet du message pris : la clé de l'événement, sinon
`sujet_pris` comme avant ; une fois par événement, index unique de 0045). Exécuteur `jobs/actions.ts` `traiterGestes`, au début de tout passage non
rejeu (après les envois manuels) et après les envois dus d'un passage `envoi` ou `manuels` : réglages relus à l'instant (arrêt : rien ; coupé : une
fiche confirmée non commencée revient à confirmer), porte de la réponse d'abord (fermée : aucune lecture, aucun appel), faits relus juste avant
l'appel (fil Gmail, état du fil, conversation gelée, suivi Futurlog, commande Shopify), règle pure `gestePermis`, ticket réservé avant l'appel (ligne
`prevu` et n° sur le geste dans une transaction), un seul appel, issue inconnue `ambigu` jamais rejouée. Réponses T54 et T58 envoyées par
`executerUn` sous la porte du geste, jamais par `executerDus`. Ombre : fiches de geste simulées (`gesteDeRang`), juge pur `scripts/mesure-gestes.ts`.
Journal du jour : gestes à confirmer, réponse de Futurlog à noter, gestes de la fenêtre, essais à part.

Écarts à la conception, assumés : seuls les tickets F6 et F7 sont exécutables ; CancelOrder, orderCancel et orderCreate se closent `sans_objet`
(`executeur_non_construit`) après `preuve_manquante`, et le chemin F6 entier reste fermé par `ordercancel_sans_remboursement` : en pratique seul F7
(modification d'adresse) peut partir, sur clic, porte ouverte. La position automatique reste fermée pour les gestes même mesurée (aucun flux ne les
porte : disjoncteur tenu ouvert, suite `H12-AUTO-FLUX-GESTE`). Colonne `pays_garde` ajoutée à la migration 0052 (pays de livraison lu à la
préparation, exigé par `gestePermis` : 0052 n'était pas encore appliquée). Les tickets F6 et F7 ne sont jamais pris pour un ticket F1 à F3 sans
e-mail (`requeteTicketsCreesSansEmail`). Préfixe `geste:` ajouté aux exceptions de l'exécuteur (`PREFIXES_EXECUTEUR`). La préparation réelle des
fiches depuis les décisions du routeur n'est pas branchée (suite `H12-PREPARATION-REELLE`) : aucune fiche réelle ne naît encore. `traiterGestes`
ne tourne pas dans un passage `fil` ni `campagne`. Tests de l'exécuteur dans `jobs/gestes-executeur.test.ts` (base jetable) plutôt que
`jobs/actions.test.ts`.

### Lots F et H (2026-11-20)

D7 appliquée : l'entrée « Remboursements » s'appelle « À confirmer » (même route `/remboursements`) ; son compteur et celui de l'état du service
additionnent les remboursements à valider et les actions à confirmer ; Aujourd'hui a un lien « N action(s) à confirmer ». La page montre d'abord les
actions préparées (fiche `components/fiche-geste.tsx` : titre « Commande #…, changement d'adresse », état, pourquoi, ce que le service va faire, la
réponse qui partira, repliée, puis un seul bouton principal avec sa case), puis les remboursements, puis les essais (aucun clic). Une demande montre
ses actions au-dessus de ses remboursements. Règle du clic `lib/gestes-ecran.ts` `clicPermis`, la même pour l'écran et l'action serveur
(`app/(app)/remboursements/commandes-geste.ts`), relue juste avant d'écrire : position du réglage (« À confirmer »), pas de pause, envois depuis
l'application ouverts (`envoi_manuel_actif`), preuves du lot 0. Fermée : rien n'est écrit, aucun bouton, une phrase dit pourquoi. Un clic accepté
écrit l'état puis lance un passage `manuels` (intention journalisée avant l'appel, comme l'envoi manuel) ; sans jeton de déclenchement, le créneau
suivant (11 h 07 du lundi au vendredi ou 19 h 37 du dimanche au vendredi). Constat après une demande à Futurlog : « Futurlog a fait le changement » (même règle ; fermé pour une adresse depuis la revue ci-dessous), « Futurlog dit
que c'est trop tard », « Je reprends la main » (`store/gestes.ts` `constaterGeste`, un seul constat). « Je l'ai fait dans Shopify » sur une fiche de
remboursement née d'une annulation faite par le service lance aussi un passage `manuels` et la fiche montre la réponse T53 rendue avec le montant
proposé. Réglages : trois positions par action dans `/reglages` (l'équipe coupe ; « À confirmer » : administration ; « Automatique » jamais proposé,
refusé par le magasin), libellés dans le journal des réglages. Lot H : manques du catalogue mis à jour pour F6, T47, T53, T54, T58 et F7 (T32 et T48 relus, inchangés ; statuts
inchangés, aucun modèle rendu admissible), avec leur section « Statut » dans `templates/`.

Écarts à la conception, assumés : `store/gestes.ts` complété au lot F (`constaterGeste`, `nombreAConfirmer`, `annulationFaiteDeFiche`, `constatPar`
et `constatLe` lus) : importé par `jobs/actions.ts`, il change la version du routeur, comme la part catalogue du lot H (pousser avec A, C, D) ;
titre de fiche séparé par une virgule, pas par « · » (`docs/design.md`) ; aucun bouton « Créer le renvoi » sur une fiche F2 (le renvoi est fermé
par `ordercreate_jeton`, suite `H12-RENVOI-BOUTON-F2`) ; le clic d'annulation est fermé par `preuve_manquante` tant que le lot 0 manque, donc en
pratique seul le changement d'adresse se confirme ; T53 est montrée mais jamais planifiée par l'exécuteur (`H12-T53-PLANIFICATION`) ; la fiche de
remboursement née d'une annulation est reconnue par lecture (même dossier et même commande qu'une annulation faite), sans colonne nouvelle ;
réglages de la page lus puis écrits sans verrou commun (course nommée `H12-CLIC-REGLAGE-COURSE`, l'exécuteur relit tout avant d'agir).

### Revue adverse des lots D et F (2026-11-20)

Décisions prises seul, par sûreté. (1) La réponse d'un geste fait n'est reprise par aucune décision du fil : annulée par un message arrivé après (de la
cliente ou de l'équipe), elle l'est toujours avec une exception (`executerUn`). (2) T58 : le constat « Futurlog a fait le changement » d'une adresse est
**fermé** (`core/gestes.ts` `constatFerme`, motif `reponse_non_montree`, relu par l'écran, l'action serveur et le magasin), plutôt que d'envoyer T58
sans transporteur ou d'attendre la remise du colis : l'écran ne peut pas montrer T58 en entier (transporteur inconnu à l'état 1, lot 0 (a bis)), et le
clic vaut « texte vu ». La personne reprend la main et répond depuis la demande. Le CarrierCode est traduit par une table fixe (`nomTransporteur` :
codes attestés dans le dépôt et admis par `CARRIER_CONNU`, `MRE_24R` → Mondial Relay, `CPR_72A` → Colis Privé…) ; inconnu ou absent : envoi bloqué,
exception. (3) Relecture F7 : remboursée, montant remboursé illisible ou retour ouvert → `deja_fait`, comme l'annulation (§5 l'emporte sur la lettre du
§8.2). (4) Fiche « À vérifier » : « Clore : c'est vérifié » par une personne (état `sans_objet`, `detail` `ambigu_verifie`, auteur et heure gardés).
(5) Le compteur « À confirmer » ne compte pas une fiche dont personne ne peut confirmer le clic (preuve du lot 0 manquante). (6) T53 sur la fiche de
remboursement : « elle ne part pas seule » tant qu'elle n'est pas planifiée.

## H13 : plus aucune fermeture en dur (lots R, X et A, 2026-11-20)

Décision de Simon : aucune action n'est fermée par le code ; chacune a trois positions (coupé, à confirmer, automatique) réglées dans `/reglages`.
Défauts : annulation et remboursement « à confirmer », adresse, renvoi et réponse tirée de la base coupés (`core/gestes-positions.ts`
`DEFAUTS_POSITION`). La position automatique, les plafonds et les preuves du premier appel sont réservés à l'administration, passent par le panneau
« Ce qui partira seul » (case `panneau`, sinon `panneau_requis`) et sont journalisés (`panneau;aucune_mesure` : aucune mesure n'est affichée, une
mesure postée par le formulaire n'est jamais crue, suite H13-PANNEAU-MESURE). Invariants gardés : relecture des faits avant chaque appel, un seul
appel réservé avant, issue ambiguë jamais rejouée, jamais deux réponses, aucune date promise, aucune adresse en base, interrupteur, journal, une
annulation ne rembourse jamais par effet de bord, remboursement automatique borné par un plafond par remboursement et par jour, jamais deux fois.
Configuration de production (aucun réglage d'action posé, envois coupés, passage en ombre) : aucune écriture externe, prouvé par test
(`jobs/gestes-executeur.test.ts`, `application/lib/actions-reglages.spec.ts`).

Lot A (écrans) : chaque carte de `/reglages` dit l'effet réel calculé par la porte de l'exécuteur (`core/gestes.ts` `effetReel`), jamais une phrase
recopiée. « Automatique » n'est proposé que pour l'annulation et le remboursement : l'exécuteur ne sait pas encore attendre seul une adresse saisie
(H13-ADRESSE-AUTO-ATTENTE : en automatique, une adresse se clôt `adresse_inchangee`), ni préparer un renvoi (H13-RENVOI-BOUTONS-CONSTAT), ni envoyer
seul une réponse tirée de la base. Une fiche née en automatique dont la porte automatique est fermée à l'instant (position redescendue, plafond
absent ou atteint, envois automatiques coupés) reçoit le clic sous la porte « à confirmer » (correction 16). La fiche de remboursement dit qui
rembourse (`lib/gestes-ecran.ts` `modeRemboursement`) ; quand c'est le service, ni marche à suivre ni « Je l'ai fait dans Shopify » (jamais deux
remboursements). T53 part seule après le remboursement (planifiée par l'exécuteur, montant relu). Un plafond d'argent se saisit en euros.

Vérification de H13 (2026-11-20). Constat 1 : quand le montant dépasse le plafond par remboursement, ou à lui seul le plafond du jour, le refus est
durable (`plafond_depasse`, comme `plafond_vide`). Fiche non validée et « Je valide » permis (envois depuis l'application ouverts) : elle attend ce
clic et dit « au clic ». Sinon elle revient à une personne, avec une exception urgente (`a_la_main_plafond_depasse`). Seule une somme du jour qui
déborde reste passagère. Constat 2 : en automatique, une fiche validée passe par « à confirmer » si cette porte est ouverte, sinon elle garde la
porte automatique. Une seule règle sert à l'exécuteur et à la fiche (`core/remboursement.ts` `cheminRemboursement`, `plafondRemboursement`).

**H13, fin (2026-11-21) : réponse tirée de la base en automatique (K8), écart levé.** `AUTOMATIQUE_NON_DISPONIBLE` et le refus `non_disponible`
sont retirés. Position automatique de `geste_reponse_base` (administration et panneau) : au passage, pour une question produit sans ticket (T15),
le service relit la position, les plafonds (`reponse_base_max_par_passage`, 5 par défaut, 1 à 20 ; `reponse_base_max_par_jour`, 30 par
défaut, 1 à 100, tous chemins ; tous deux réglables, l'équipe baisse, l'administration monte ; `reponse_base_auto_max_jour`, propre à l'automatique,
exigé, effectif au plus petit des deux plafonds du jour), le plafond de coût de l'IA, le premier message du fil et le dossier ;
puis il demande une réponse à la base (chemin `passage`, jeu `auto`). Si tout tient, une seule ligne `BASE` est planifiée à la place de T15, sous
verrou et dans le plafond du jour ; sinon T15 part comme avant, jamais les deux (index `envois_une_reponse_produit`, migration 0055). Juste avant
l'envoi, le service relit la ligne de la base (même dossier, informations encore candidates, même empreinte), la position, le filtre et le sujet
réservé ; toute différence annule l'envoi avec une exception. Le texte part signé, avec le prénom ou « Bonjour, ». Choix de cette délégation :
masquage du texte avec l'ensemble des informations citées (le lien phrase par information n'est pas gardé) ; compteur du jour de la carte = lignes
`BASE` du jour.

**H13, fin (2026-11-21) : renvoi de bout en bout ; un écart reste à valider par Simon (S-R0 ci-dessous).** Le renvoi naît du constat d'une personne sur la page d'une demande (« Futurlog
reconnaît l'erreur de préparation », ou « Futurlog confirme la perte » si le réglage `renvoi_apres_perte` est ouvert, administration et panneau), avec
les articles (référence, quantité, 5 au plus). Position « à confirmer » : clic « Créer le renvoi » ; « automatique » : le passage planifié en envoi
suivant. Juste avant l'appel, le service relit la commande d'origine (lignes, quantité restante, déjà remboursé, stock, valeur au prix d'origine),
cherche un renvoi déjà créé par sa source, puis, en automatique, relit sous verrou les trois plafonds (nombre et valeur du jour des renvois du service ;
renvois de la même cliente sur 90 jours, ceux créés à la main dans Shopify compris ; plafond vide ou valeur inconnue : la fiche revient à confirmer avec le motif). Intention écrite avant l'unique orderCreate ; issue inconnue jamais
rejouée (exception urgente, la réconciliation cherche le renvoi). Sans la preuve `preuve_ordercreate_jeton`, une personne crée le renvoi dans Shopify et
donne son numéro ; le service le relit (même cliente, 0 €, articles) avant T47. T48 part quand le renvoi est expédié (état 40, lien de suivi conforme) ;
deux jours ouvrés sans envoi chez Futurlog : une exception, une fois. La position automatique du renvoi est acceptée ; elle part toujours du constat d'une
personne (S-R0).
Choix de cette délégation : un seul renvoi par commande (contrainte `gestes_commande_type`) ; adresse et mode de livraison de la commande d'origine,
jamais une adresse gardée ; T47 dit « votre produit » ou « vos produits » (depuis le 2026-12-28), jamais un nom de produit ; origine sans compte client (achat
invité) : un renvoi créé à la main n'est jamais jugé conforme, une personne vérifie ; un n° de renvoi déjà noté sur une autre fiche est refusé (deux
réponses n'annoncent jamais le même renvoi) ; un renvoi déjà traité sur la commande (refusé, fait, clos) se dit tel quel, jamais « déjà ouvert ».

**H13 (2026-11-21) : périmètre du remboursement par le service devenu réglage visible.** Décision de Simon : « toute condition restante doit être un
réglage visible ». La limite écrite en dur (`core/remboursement.ts` `remboursementPermis`, refus `hors_annulation_du_service` : seulement les fiches nées
d'une annulation faite par le service) devient le réglage `remboursement_perimetre` (`core/gestes-positions.ts`) : `annulations_du_service`, valeur par
défaut et valeur d'une clé absente (comportement d'avant) ; `fiches_a_montant`, toute fiche dont la règle donne un montant ferme. Réglage d'argent :
administration seule dans les deux sens, panneau qui nomme l'effet réel de l'autre valeur (`core/gestes.ts` `effetReel`), journalisé (`panneau`) ;
illisible : le défaut étroit. Il est affiché sur la carte du remboursement de `/reglages` et lu par l'exécuteur et par la fiche avec la même fonction
(`core/remboursement.ts` `ficheDansLePerimetre`, appelée par `remboursementPermis`, `jobs/actions.ts` `rembourserUne` et `lib/gestes-ecran.ts`
`modeRemboursement`), sur les deux chemins (« à confirmer » et automatique). Restent inchangés : règle exécutable (`REGLES_EXECUTABLES` ; le 2026-11-23,
l'annulation avant expédition et le produit endommagé d'une commande à un seul article, voir « Remboursement par règle » plus bas), en
automatique une annulation du service liée relue faite, montant ferme,
preuve `preuve_refundcreate`, version d'API, relecture juste avant (commande annulée, payée, remboursable, montant suggéré égal, un seul paiement),
plafonds, intention réservée, issue ambiguë jamais rejouée, jamais deux fois. Choix de cette délégation : une fiche sans annulation liée n'est
remboursée par le service que si la réponse à la cliente a une conversation sûre (`store/remboursements.ts` `FIL_DE_FICHE` : le dossier n'a qu'un fil,
avec une décision du routeur sur un vrai message) ; T53 part sur ce fil après le remboursement relu, une seule fois ; deux fils ou plus : une personne
rembourse (compté `remboursement_sans_conversation_sure`). Une fiche sans annulation liée remboursée par une personne ne déclenche toujours aucune T53.
Configuration par défaut : aucune lecture ni écriture dehors pour ces fiches (prouvé par test, doublures et vrai branchement avec fetch bouchonné).

Décisions de H13, fin (conception `h12/h13-fin.md` §10) :

| Décision | Question | Choix retenu |
| --- | --- | --- |
| S-R0 | L'automatique du renvoi part-il seul, comme H13 le demande ? | **Écart à la lettre, en attente de validation de Simon.** L'automatique part du constat d'une personne (« Futurlog reconnaît l'erreur », « Futurlog confirme la perte ») ; aucune décision du routeur ne le déclenche, car la réponse de Futurlog est un texte libre et la perte n'existe que confirmée. Après le constat, tout part seul (relecture, plafonds, orderCreate, T47, suivi, T48). Lever l'écart demande un lecteur des réponses de Futurlog mesuré en ombre (`H13-RENVOI-CONSTAT-LU`). |
| S-R1 | Le renvoi exige-t-il un ticket F1, F2 ou F3 `cree` en base ? | Non : le constat d'une personne suffit, le ticket est lié s'il existe (F2 est créé après validation d'une fiche, que le passage ouvre depuis T4 : `etatDAttente`, `jobs/entree.ts`). |
| S-R2 | Valeur d'un renvoi pour le plafond | Prix d'origine (`originalUnitPriceSet`), le plus haut, donc le plus prudent. |
| S-R3 | Renvoi après un produit abîmé | Non construit : aucune règle n'existe (T63 rembourse) ; suite `H13-RENVOI-ABIME`. |
| S-K1 | Identité de la réponse tirée de la base sur une question sans n° de commande | Demandeur haché non nul et contrôles de destinataire de l'envoi ; la réponse ne cite aucune donnée de commande. |
| S-K2 | Mesure avant d'ouvrir l'automatique de la réponse tirée de la base | Le panneau montre la mesure d'ombre s'il y en a une ; Simon juge, aucun verrou. |

## Levées de gardes : juge de l'ombre (H12 e, lot J0, critères écrits avant mesure, 2026-11-21)

Écrits avant le premier jugement v2 ; toute révision ultérieure porte sa date ici. Conception : `h12/juge-h13.md` (hors dépôt), qui remplace
`h12/juge.md` pour les lots J0, J1, J3 et J5 partiel. Aucune garde n'est levée par ce lot : J2 (contrefactuel, colonne « sans elle ») et J4 (levée,
remise) restent derrière la porte, décision de Simon.

1. Le juge v2 ne pose jamais un réglage et n'ouvre aucun envoi ; ses chiffres sont une mesure, lue par Simon sur la page Mise en service.
2. Gravité : table fermée calculée par le code (`store/gravite.ts`, version `gravite-2`, révisée le 2026-11-21 : même code de modèle sans geste
   = même issue, avant toute règle de classe ; deux écritures différentes = divergence grave avant « même classe »), première règle qui s'applique,
   depuis les codes rendus par le juge (gestes, réponse substantielle, thème, processus, intention), le code de la réponse de l'équipe calculé en
   code (`eval/team-label.ts`) et l'issue du service lue en base. Toute modification de la table, du prompt, du schéma, du seuil du code de
   l'équipe, d'un texte de modèle, des paramètres d'appel du juge ou d'un des fichiers sources `store/gravite.ts`, `eval/team-label.ts`,
   `store/simulations.ts` (un commentaire suffit) change la version du juge et fait rejuger le stock ; les versions ne se mélangent jamais.
3. Une divergence grave est un **soupçon** tant qu'aucune personne n'a revu la carte. Confirmée : au moins un « À corriger ». Infirmée : au moins
   un « C'est juste » et aucun « À corriger » (règle de `verdictDeCible`).
4. « Part juste » = (même issue + issue compatible) / jugées v2 hors « laissé » et « non comparable ». Une divergence bénigne compte au
   dénominateur, jamais au numérateur.
5. Fiabilité du juge, **règle nouvelle proposée** : utilisable comme critère quand, sur une même version du juge, au moins 50 couples (jugement v2
   hors « laissé », « non comparable » et bénigne, avec avis), accord ≥ 90 %, 0 faux juste. Limite écrite : 0 faux juste sur 50 borne à environ
   6 % les cartes dites justes à tort, pas les graves manquées.
6. Échantillon de contrôle : chaque semaine ISO (heure de Paris), 5 cartes jugées « même issue » ou « issue compatible », tirées par hachage de
   (cible, semaine) AVANT de retirer celles qui ont déjà un avis, plus toutes les graves soupçonnées sans avis : un avis ne fait entrer aucune autre
   carte. **Tirage figé** (revue du 2026-11-21, correction d'une phrase fausse : la file ne « se vide » pas, elle se remplit quand le juge tourne) : seules les
   étapes jugées, à la version courante du juge, avant le lundi 00:00 (Paris) de la semaine entrent dans l'échantillon ; une étape jugée en cours de
   semaine attend la suivante, donc les cinq cartes ne changent pas de la semaine, et un changement de version du juge en cours de semaine vide
   l'échantillon jusqu'au lundi. Les graves soupçonnées, elles, s'ajoutent dès qu'elles sont jugées. La carte de la demande marque l'étape tirée
   (`echantillonDe`, même source) et une étape grave n'est plus comptée « traitée seule » dans la liste. Le tirage est écrit et testé (`cartesAVerifier`) ; le filtre « À vérifier » de
   l'onglet Simulé les montre à l'équipe (`JUGE-A-VERIFIER`, fait le 2026-11-21).
7. Critères de levée d'un site de garde (`h12/juge.md` §5.1, points 1 à 7), **proposés, non appliqués : porte J2 et J4, décision de Simon**. Un site
   se lève quand, sur une même version du routeur : (1) le juge v2 de cette version passe le seuil du point 5 ; (2) au moins 100 étapes mesurables
   sans la garde (300 si la suite peut écrire chez Futurlog ou Shopify), sur des demandes hors du corpus qui a servi à écrire les modèles ;
   (3) 0 divergence grave non infirmée ; (4) part juste ≥ 90 % ; (5) au moins 30 contrefactuels de ce site revus par une personne, 0 « À corriger » ;
   (6) le site est dans le registre ; (7) le contrefactuel mène à un code envoyable (porte H8, code ouvert par `brouillons_ouverts` : le lot V4 a remplacé `MESSAGES_BLOQUES`).
8. Seuils existants inchangés : `docs/routage.md` §8.2 (0 divergence grave sur 100 par flux, 300 pour l'écriture externe, chaque divergence revue),
   `docs/agent-ia.md` (0 grave sur 100, accord ≥ 90 %), `validation_f2_f3` (série 1 ci-dessus).

Ce que la mesure ne permet pas encore : lever une garde ou changer une route, faute d'un juge jugé fiable (point 5), puis de contrefactuel et de
colonne « sans elle » ; c'est la seule limite que disent la page Mise en service et son export. Limites écrites ici seulement : juger un geste fait
sans être écrit dans la réponse de l'équipe ; rattacher un geste ou une fiche simulés au-delà du premier calcul sur une commande (ligne « non
comparable »).

Exploitation : le juge est une étape du job `ombre` (`.github/workflows/passage.yml`, `node jobs/juge-ombre.ts`), coupée par défaut
(`juge_actif` absent = coupé, page Réglages, groupe « Mesure », administration seule dans les deux sens). Il ne tourne qu'avec un plafond mensuel
des coûts IA fixé et non atteint (« aucun plafond » = arrêt, à la différence du moteur, `jobs/ombre-humain.ts`), hors arrêt d'urgence (lu en premier), au plus 20 lignes par exécution.
Le job `ombre` suit chaque passage : 4 crons GitHub et 2 déclenchements `planifie` par jour ouvré (un cron hors créneau sort en 0 et l'ombre tourne
quand même), plus chaque passage `courant` lancé de l'application (`cancel-in-progress: false`) ; soit au moins 6 exécutions et 120 lignes par
jour ouvré, 20 de plus par passage `courant`. Seul le plafond mensuel borne la dépense ; coût estimé à environ 1 centime par ligne aux prix de `core/prix-claude.ts`, à remplacer par la mesure `appels_ia`
(usage `juge`). Ouvrir `juge_actif` est une dépense d'IA : accord de Simon. Migration 0057 (colonnes du juge v2 sur `concordances`, nullables) à
appliquer avant de déployer (`MIGRER-0057-AVANT`, `tasks/todo.md`).

Levées et remises : aucune à ce jour. Chaque levée ou remise future ajoute ici une ligne datée avec ses chiffres.

## Autonomie de bout en bout, vague 2 (lots C, A1, A2, B, E, L4, L5, 2026-11-21)

Décisions prises par délégation (plans `h12/auto-futurlog.md`, `auto-conversation.md`, `auto-validations.md`), chacune derrière un réglage ou sans écriture externe nouvelle :

1. **F3 seul (lot C, rupture 9, D-F6)** : un colis livré non reçu validé ouvre la réclamation F3 sans e-mail à la cliente (`docs/flux-livre-non-recu.md` §3, la procédure n'en prévoit pas) ; T8 suit la décision favorable de Futurlog, écrite par une personne. Le motif garde son nom (`dossier_valide_f3_t8`), la règle devient « R11 c, flux 4 étape 7 ». Un ticket F3 `cree` n'attend aucun e-mail à la réconciliation.
2. **Réponses de Futurlog (lots A1 et A2)** : aucune formule réelle n'est écrite dans le code. Les phrases « reçue » et « résolue » et le séparateur de l'historique sont trois réglages vides par défaut, posés par l'administration seule, sous panneau, journalisés par leur nombre de phrases ; vides, toute réponse de Futurlog reste « à lire » par l'équipe (`mail_futurlog_a_lire`). Les vraies phrases se relèvent sur des e-mails réels (`docs/exploitation.md` §8).
3. **« Réclamation réglée » (lot A2, D-F2 c)** : tout membre de l'équipe, case « J'ai lu la réponse de Futurlog et la demande est réglée » exigée, journalisé ; rien n'est écrit chez Futurlog ni envoyé à la cliente ; la demande se ferme 30 jours après sans nouveau message. Revue de l'intégration (2026-11-21) : le bloc est sur la page de la demande pour toute l'équipe (plus dans « Détails techniques »), le clic marque traitées les exceptions du ticket (`mail_futurlog_a_lire`, `reclamation_colis_livre`) et le journal le dit « Réclamation réglée par l'équipe ».
4. **Colis livré pendant une réclamation (lot B, D-F2 a)** : réglage `suivi_reclamation_livre`, `equipe` par défaut (la demande revient à l'équipe, une exception par ticket), `lever` réservé à l'administration (panneau) : la réclamation se lève seule, sans e-mail. Un e-mail de Futurlog encore à lire bloque la levée. Une commande de plus de 60 jours n'est plus relue : elle reste au clic.
5. **Renvoi parti (lot B, D-F10)** : T48 parti lève les réclamations de la commande du renvoi (écart au plan, qui disait « tout le dossier » : une autre réclamation du dossier reste ouverte) ; T48 n'attend plus rien (`attenteDe: aucune`).
6. **Rebond (lot E, R15 a)** : un avis de non-remise reçu après notre envoi écrit une exception `adresse_client_invalide`, une par envoi ; le service ne répond jamais au rebond.
7. **Relance unique de la cliente (lots L4 et L5)** : planifiée par le job d'échéance seulement sous `relance_cliente=auto` (administration), après T4, T6, T7 ou T16 ; relue à l'appel (réglage et texte validé) ; jamais de seconde relance ; à l'échéance sans réponse, la demande revient à l'équipe (`echeance_sans_reponse`). Aucune relance vers Futurlog.
8. **Réponse sur une réclamation en cours (T66)** (lot V4) : T66 n'est plus fermée en dur (`MESSAGES_OMBRE_SEULE` retiré) : elle part sous la position réglée de `reponse_reclamation_en_cours` (coupée par défaut, administration seule pour l'ouvrir), et `porteT66` (`jobs/actions.ts`) relit à l'envoi les quatre portes (réglage, texte de T66 validé, sinon `reponse_reclamation_non_validee`, réclamation ouverte sans mail de Futurlog, aucune autre T66 sur la réclamation). Le texte de T66 reste à faire valider par Brow.X (`L2-T66-TEXTE`) : la porte de code exige la validation du texte dans l'application, et Simon n'ouvre la position qu'après cet accord.

Configuration par défaut : aucune de ces décisions ne fait d'écriture externe (positions coupées ou « équipe », phrases vides). Une seule remise à zéro de l'ombre est à livrer avec ces lots : version du routeur et du juge dans `tasks/todo.md` (`VAGUE2-VERSION-ROUTEUR`).

## Renvoi sur manque prouvé, T64 (lot V2, D-V2 du plan `auto-validations.md`, 2026-11-21)

Un article manquant prouvé par les lignes de Futurlog (R10b : `manque_prouve_par_lignes`) mène au renvoi, puis à T64, puis à T48, sans photo, sans ticket F2 et sans attendre Futurlog. Le registre H9 de T64 est la décision ; T4 reste la procédure de Brow.X hors de ces conditions.

- **Réglage** `renvoi_sur_manque_lignes` (`non` par défaut) : administration seule, dans les deux sens, panneau et journal. Il n'a d'effet que si `geste_renvoi` n'est pas coupé (sinon le routeur le lit fermé : T4 comme avant, jamais une décision muette). Il entre dans `empreinteConfiguration` seulement ouvert.
- **Conditions de fait** (`core/route.ts` `manqueRenvoyable`, relues par `core/preparation.ts` `renvoiDeDecision`) : manque pur, voie 1, pays de livraison dans l'Union (`PAYS_UE`), date de livraison lue (Shopify `deliveredAt`, sinon la borne basse tirée de nos observations, voir « Date de livraison bornée par nos observations »), au plus 2 jours ouvrés avant le premier message, premier message du fil seulement (jamais de seconde réponse). Les photos du premier message gardent la priorité (fiche P3b).
- **Préparation** (`jobs/actions.ts` `preparer`) : la fiche de renvoi est préparée par le service (`prepare_par = service`), à la position de `geste_renvoi` (à confirmer ou automatique sous les trois plafonds de renvoi, vides par défaut : rien ne part seul). Un renvoi impossible à préparer (position coupée entre-temps, plus de vingt articles depuis le 2026-12-28, fiche déjà ouverte) lève une exception `geste_renvoi_manque_*` : jamais un silence.
- **Réponse** : T64 pour un renvoi préparé par le service, T47 pour celui d'une personne ; la marque est `prepare_par`, la seule colonne que ni l'étape, ni l'issue, ni l'ambiguïté ne réécrivent (le constat est interdit à la création par `gestes_traces`, `detail` est remplacé par `ordercreate_ambigu`). Écart au plan : pas de constat `manque_prouve_lignes` ni de migration. T64 passe du rôle `reponse` au rôle `confirmation` (elle annonce un suivi) : sans cela T48 serait annulée `conversation_sujet_pris` (D10, `sujetDeSuite`).
- **Ombre** (vague 4, `V2-OMBRE-REGLAGE` soldée) : elle lit les réglages de décision du passage par la fonction même du passage (`store/modeles.ts` `lireReglagesDuRouteur`, une fois par exécution, `jobs/ombre-humain.ts` `parametresDesReglages`) : `manque_prouve_par_lignes`, `renvoi_sur_manque_lignes`, les brouillons ouverts et les deux positions de réponse ; ils règlent chaque simulation et la version de l'ombre. Une fiche de renvoi née en ombre est simulée, jamais lue par l'exécuteur.

## Constats lus dans les e-mails de Futurlog (lot V3a, D-V3a du plan `auto-validations.md`, 2026-11-21)

Quand Futurlog écrit, dans le dernier commentaire d'un e-mail de son outil de tickets, une phrase relevée par l'administration, le service fait lui-même le constat qu'une personne faisait : « Futurlog reconnaît l'erreur » (ticket F2, renvoi préparé) ou « Futurlog a modifié l'adresse » (ticket F7, constat posé, puis la réponse T58 passe ses propres portes). La perte confirmée reste un constat d'une personne (elle engage un choix d'argent). Brow.X n'a donné aucune phrase : rien n'est écrit dans le dépôt, les listes sont vides par défaut.

- **Réglages** (administration seule, dans les deux sens, panneau et journal) : `formules_futurlog_erreur_reconnue` et `formules_futurlog_adresse_modifiee` (0 à 10 phrases, forme du lot A), `futurlog_separateur_historique` (déjà livré par le lot A, réutilisé), et l'interrupteur `constat_lu_futurlog` (`non` par défaut). Le constat n'est **ouvert** que si `constat_lu_futurlog` vaut `oui` ET `mode_cron` vaut `envoi` (`store/constats-lus.ts` `constatLuOuvert`) ; une valeur illisible vaut fermé.
- **Garde contre une formule recopiée** (dans le code) : les deux statuts ne se cherchent que dans le texte situé avant le séparateur de l'historique, et seulement sur le ticket qui les porte (F2, F7), sinon `autre`. Séparateur absent ou introuvable : jamais lus (le ticket F2 cite le message de la cliente, Zendesk recopie l'historique : une cliente pourrait sinon injecter la phrase).
- **Fermé ou en ombre** : le mail reçoit tout de suite l'exception `mail_futurlog_a_lire` (réponse à lire) et le compte `constat_lu_aurait_<statut>` mesure ce que le réglage aurait fait. **Ouvert** : aucune exception, le passage applique le constat dans `traiterGestes` (`store/constats-lus.ts appliquerConstatsLus`, avant les gestes). Le mail est consommé une seule fois, par une décision de clé `ticket:<id>:mail:<id>` (`aucune_action` si le constat est fait, exception sinon : jamais rejoué). Un mail arrivé fermé n'est donc jamais rejoué par une ouverture tardive. Un réglage coupé entre le rattachement et l'application renvoie le mail à l'équipe.
- **Renvoi** : préparé par `preparerRenvoiReel` à la position réglée de `geste_renvoi` (coupée : exception ; à confirmer : fiche à confirmer ; automatique : sous les trois plafonds du renvoi), lignes de la fiche de validation F2. Préparé par `service_constat_futurlog` (et non `service`, qui rendrait T64 : le manque prouvé par les lignes) : la réponse est T47. L'équipe qui clique ensuite reçoit « déjà ouvert » (un renvoi par commande).
- **Adresse** : constat « Futurlog a fait » posé par le service sur la fiche en attente, si `geste_adresse` n'est pas coupé ; la réponse T58 attend le transporteur et passe ses portes comme après un clic. Une personne qui avait déjà fait le constat garde le sien (exception).
- **Refus** : sept motifs d'exception lisibles par l'équipe (`constat_lu_*`, `core/futurlog-mail.ts` `MOTIFS_CONSTAT_LU`), chacun dit quoi faire ; la réponse de Futurlog reste à lire.
- **Configuration par défaut** : aucune écriture externe (réglage `non`, listes vides). Rien n'est écrit dehors par ce lot : le renvoi est créé, comme avant, par l'exécuteur sous ses portes et plafonds.
- **Écarts au plan écrit** : migration `0058` (le plan disait `0059`, le lot B n'a pas pris 0058) ; clé du séparateur `futurlog_separateur_historique` ; auteur de préparation distinct de `service` (T47 attendu par le plan, T64 par la règle existante) ; garde par `constat_lu_futurlog` et `mode_cron` relue à l'étape ; la logique d'application vit dans le magasin (`store/constats-lus.ts`) et non dans `jobs/actions.ts`, qui ne fait que l'appeler.

## Commande complète lue et manque prouvé par les lignes (lots R10a et R10b, 2026-11-21)

- **R10a** : `GetOrderErrors` est lu une fois par passage (`connectors/futurlog.ts` `lireErreursCommandes`, `jobs/passage.ts`, mémorisé aussi par l'ombre). `commandeIncomplete` n'est plus figé à vrai : il vaut vrai si la lecture manque, a une forme inconnue ou contient le n° ; faux seulement pour une lecture réussie sans lui. T10 peut donc partir (sous `mode_flux_1` et `envoi_actif`) ; T4 reste bloqué par `commande_incomplete_r10` (`articleRecuEgalLigneCommandee` est figé à vrai tant que R10b est fermé). Chemin et forme mesurés le 2026-11-22 (suite `FUTURLOG-GETORDERERRORS-URL` fermée) : `/v2/Order/GetOrderErrors/{marchand}` répond 200, `{ Data: [ { OrderNumber, Brand, ErrorCode, ErrorLabel } ], LogId }` ; `OrderNumber` est lu d'abord (ErrorLabel et ErrorCode n'ajoutent plus de faux n°), la sur-inclusion ne reste qu'en repli pour une autre forme d'élément.
- **R10b** : réglage `manque_prouve_par_lignes` (`non` par défaut, administration seule dans les deux sens, panneau et journal, carte « Article manquant prouvé par les lignes de Futurlog » qui nomme la question 19). Ouvert, un manque pur (`manquePur`) lève `articleRecuEgalLigneCommandee` : T4 peut partir sans photo à demander. Il entre dans l'empreinte de configuration seulement ouvert, pour ne pas changer les versions existantes. L'ombre le lit (vague 4, `R10B-OMBRE-REGLAGE` soldée) : `lireReglagesDuRouteur`, comme le passage ; ouvert, la simulation route T4 sous une autre version.
- **Ce que Simon doit trancher** : la question 19 (un reliquat légitime donne le même écart) avant d'ouvrir le réglage ; relever une vraie réponse `GetOrderErrors` non vide ; comparer `codeProduit` de Futurlog et SKU Shopify (`R10B-SKU-FUTURLOG`).

## Moteur en position réglée et brouillons de la marque (lot V4, D-V4, 2026-11-21)

- **`moteur_envoi`** (`ombre` par défaut) : `envoi` fait partir seule la réponse type choisie par l'IA (un texte écrit par Brow.X, jamais un texte de l'IA), sous les portes habituelles ; l'ouvrir est réservé à l'administration (panneau, journal), revenir à `ombre` est un arrêt pour toute l'équipe. Sans effet si `moteur_actif` vaut `non`. Relu à la planification et juste avant l'envoi : annulation `moteur_coupe`, exception à l'équipe.
- **`brouillons_ouverts`** (vide par défaut) : codes de T19 à T22 autorisés à partir seuls. Ajouter un code : administration et panneau ; en retirer un ou tout vider : arrêt. `MESSAGES_BLOQUES` et `MESSAGES_OMBRE_SEULE` n'existent plus ; un code fermé est annulé `brouillon_ferme` à l'envoi.
- **Provenance** : `decisions.variante = 'moteur'`, sans migration. La garde de l'exécuteur couvre aussi la ligne `BASE` née d'un choix du moteur (fuite trouvée à la revue : elle l'exemptait, rouge avant vert par le parcours N). T15 devient une fiche du catalogue (`question_produit_libre`), jamais émise par le routeur.
- **Ce que Simon doit trancher** : le texte de T15 (accusé « l'équipe répondra ») avant d'ouvrir `moteur_envoi` ; la question 9.8 de Brow.X pour les brouillons ; le catalogue `h9/catalogue.json`, hors dépôt, est à régénérer (`V4-CATALOGUE-H9`).

## Gestes : remerciement seul, adresse à saisir, préparation impossible (lot V5, D-V5, 2026-11-21)

- **Remerciement seul** : `remerciementSeul` (`core/route.ts`) est partagé par le routeur et l'exécuteur. Un « Merci » sous un objet « Re: » clôt (L2-MERCI-SOUS-RE) ; la réponse d'un geste (T47 puis T48, T58, T53) suit le dernier remerciement seul de la cliente au lieu d'être annulée. D9 et D10 sont amendées (lignes D9 et D10 de ce document).
- **Adresse automatique non saisie** : une seule exception (`geste_saisie_adresse_attendue`) et le marqueur de la fiche ; le Journal du jour compte « Adresses à saisir dans Shopify ». Le marqueur tombe quand la fiche avance.
- **Préparation impossible** : exception `preparation_impossible_<type>` au lieu d'un silence ; F6 est levé quand l'annulation est faite.
- **T13 après un « trop tard » de Futurlog** (`V5-T13-TROP-TARD`, construit en vague 4, migration 0059) : après F6 et T54, un « trop tard » (suivi relu, ou clic « Futurlog dit que c'est trop tard ») planifie T13 sur le fil du geste seulement si la porte de l'annulation est ouverte à l'instant sans « texte vu » (position automatique, `porteDe(r, false)` : envoi réel, mode envoi, disjoncteur des actions fermé, arrêt levé) et si le suivi l'admet (`suiviPermis('T13', …)` : 30 colisée, 40, 55, 60) ; la ligne porte la décision du geste (`estT13DeGeste`), son sujet est l'événement `trop_tard:<geste>` annoncé par T54. Sinon l'exception `geste_trop_tard`, une fois. Revue de la vague 4 : porte refermée après la planification (autre motif que l'arrêt ou un passage hors envoi) : la ligne est annulée avec `geste_trop_tard` ; ligne T13 non reprenable déjà sur le fil (T13 du routeur partie, prévue ou ambiguë) : aucune seconde réponse, `geste_trop_tard` dans la même transaction ; le F6 est levé (`annulation_trop_tard`) dans la transaction de l'issue. Suites : `T13-REGLAGE-PROPRE` (réglage propre à T13, aujourd'hui la position de l'annulation) et `T13-TEXTE-VU` (montrer T13 sur la fiche pour qu'un clic vaille « texte vu »).
- **Levée du ticket F7** (`V5-F7-NON-LEVE`, lot f7, 2026-11-22, **à vérifier par Simon**, décision prise par délégation, aucun plan ne la décrivait) : le F7 se lève comme le F6 de l'annulation, dans la transaction de l'issue du geste d'adresse (`jobs/actions.ts`, `depot.issue`). Geste conclu `fait` (T58 planifiée avec le transporteur relu) : détail `adresse_faite`. Geste conclu `trop_tard` (Futurlog répond « trop tard », ou le suivi le montre) : détail `adresse_trop_tard`. Seul le F7 `cree` de la commande et du dossier du geste est levé. **Garde (corrections de la vague 5, `F7-REGLABLE-GESTE-OUVERT`, à vérifier par Simon)** : tant que le geste d'adresse réel de la même commande n'est pas conclu (à confirmer, confirmé, en attente de Futurlog, ambigu), « Réclamation réglée » est refusé sur ce F7 (`geste_en_cours`, rien n'est écrit) et la page de la demande n'en montre pas le bouton : le F7 se lève avec l'issue du geste, la réclamation reste ouverte et le dossier ne se clôt pas à J+31 pendant l'attente de Futurlog. Geste conclu sans levée (`echec`, `refuse`, classement `classerGesteSansObjet`, et, depuis l'intégration de la vague 6, `sans_objet` avant la réponse de Futurlog) : le clic lève, comme pour un F7 sans geste. **Amendé (lot L1 puis intégration de la vague 6)** : un geste d'adresse `sans_objet` depuis l'attente du transporteur (Futurlog a fait le changement : colis parti, repris) lève son F7 `adresse_sans_objet` ; repris pendant l'attente de Futurlog, il laisse le F7 au clic. Un F7 sans geste (réclamation d'adresse faite à la main) et un geste conclu sans levée se lèvent par le clic « Réclamation réglée » : `F7` rejoint `CODES_REGLABLES` (`constat_equipe`). Le bilan des parcours nomme `etape_oubliee:ticket_sans_levee:F7` quand un F7 reste `cree` après un geste d'adresse conclu. Limite : « Réclamation réglée » peut lever un F7 dont le geste est encore ouvert ; l'issue du geste est alors sans effet sur le ticket (déjà levé).

## L'ombre simule T66 (lot ombret66, 2026-11-22, à vérifier par Simon)

L'ombre doit mesurer T66 comme le passage la décide. Décision prise par délégation : le rejeu lit la réclamation dans l'état simulé (F1 du rang 1, sur l'unique n° lu du fil), pas dans la base, car l'ombre ne lit jamais les tickets réels. Limite : plusieurs n° lus, aucune réclamation (on ne devine pas laquelle). Effet au déploiement : la version du routeur change, l'ombre recalcule ses simulations ; réglages fermés, T66 apparaît en route du jour « exception », comme au passage. À vérifier par Simon.

## Fil repris par l'équipe sans n° de commande (lot reprise, S4-HUMAIN-SANS-NUMERO-DECISION, 2026-11-22, à vérifier par Simon)

Décision prise par délégation (la prudence et « jamais deux réponses » priment). Quand l'équipe a repris un fil qui ne cite aucun n° et que la cliente connaît plusieurs commandes, ou aucune, ce fil n'est rattaché à aucun dossier (`store/dossiers.ts` interdit tout rattachement sur le seul demandeur, inchangé). En revanche, toute réponse automatique destinée à cette même cliente (même demandeur haché) sur un autre fil est retenue et rendue à l'équipe, tant que l'équipe a répondu dans ce fil repris dans la fenêtre des envois récents et de R4 (`FENETRE_JOURS`, 60 jours, constante réutilisée). Motif propre : `reponse_equipe_autre_conversation` (détail de la ligne d'envoi, libellé d'équipe : « vous avez déjà répondu à cette cliente dans une autre conversation »). Mécanisme : `store/relance-fil.ts` (`filsReprisSansNumero`, décisions `fil_humain` sans n° de la même cliente, rattachées ou non à un dossier), relecture Gmail par `jobs/freres-gmail.ts`, garde dans `jobs/actions.ts` (`executerUn`). Limites : un fil repris qui cite un n° reste hors de cette règle (rattaché à son dossier) ; un brouillon seul de l'équipe retient aussi cette règle (amendé le 2026-11-22, voir la décision L4 en fin de fichier) ; seule la réponse automatique est retenue, pas le message manuel de l'équipe ; la règle ne dépend pas de l'ordre des messages (une réponse de l'équipe antérieure au message de la cliente retient aussi, dans la fenêtre).

**Une seule ancre (corrections de la vague 5, 2026-11-22, à vérifier par Simon, décision prise par délégation).** Un fil repris sans n° peut être rattaché au dossier de l'autre fil de la cliente (lot S4 : seul n° connu du passage). La règle de reprise l'excluait alors, et la règle du dossier ne compte que les réponses postérieures au message de la cliente : quand l'équipe avait répondu juste avant, la réponse automatique partait. Choix : la règle de reprise s'applique aussi à ces fils (exclusion retirée), avec sa seule ancre, la fenêtre de 60 jours. Effet : plus de demandes rendues à l'équipe pour une cliente reprise sans n° ; jamais une réponse de plus. Autre choix possible, non retenu : ancrer la règle de reprise sur le message de la cliente, comme celle du dossier (moins de retenues, mais une réponse de l'équipe juste avant laisserait partir la réponse automatique). Preuve : `jobs/jamais-deux-reponses-freres.test.ts`, « S4 reprise rattachée ».

## Formulaire au Reply-To d'une adresse Brow.X (lot adressebrowx, ADRESSE-BROWX-CABLAGE, 2026-11-22, à vérifier par Simon)

Décision par délégation : câbler `expediteur.adresseBrowX` (jobs/entree.ts) sur l'identité du demandeur, avec la définition déjà utilisée partout (`estAdresseBrowX` : la boîte ou son domaine, hors webmail), plutôt que retirer le motif. Seul un formulaire au Reply-To Brow.X la porte ; il sort en exception `adresse_brow_x_reprise_humaine` (R11 b), rien ne part, et la correction « fil frère » de `fil_humain` couvre ce motif (`MOTIFS_EQUIPE`). Avant le câblage, un tel formulaire sortait en `doublon_rattache` ou était lu comme une demande ordinaire. Limite : un n° cité par ce formulaire et par une vraie cliente du même passage rend la commande « déjà enregistrée » (R11 f) pour la cliente, comme pour tout n° cité par deux fils.

## Parcours de bout en bout (lots H0 et restes, 2026-11-21)

Plus aucun parcours « à faire » dans `jobs/parcours` : socle, information, gestes, conversation, futurlog, validations et rebond sont verts, chacun terminé par le bilan « aucune étape oubliée » (S0-12) et la matrice flux par position (S0-13). Un défaut applicatif a été trouvé et corrigé par le parcours P7-AF : la branche `VALIDE_HUMAIN` de `core/route.ts` ne portait pas le n° du dossier, donc un renvoi ne pouvait plus être préparé après T5 ou F3 (`renvoi_sans_commande`). La référence du routeur change pour deux cas (`fixtures/routage/sorties-reference.json`, r038 et r081, `numeroRetenu` seulement). Non vérifié : la lecture des pièces par l'IA (`lecture_pieces_active`), que les parcours posent à `non` faute de lecteur au harnais (`H0-LECTURE-PIECES-IA`).

## Liste exacte des valeurs à renseigner (générée depuis `catalogue.json`, hors dépôt)

Une ligne par valeur, texte du registre tel quel. Huit descriptions montrées à l'équipe ont été réécrites sans vocabulaire de construction (corpus, nom masqué, « le code », modèle dupliqué, date interne) dans `core/catalogue-modeles.ts` et `templates/` (revue de la tranche 3a, divergence voulue). Un modèle qui en a une vide ne part jamais ; il compte « modèle prêt, valeur à renseigner ». Une valeur partagée par deux modèles se saisit une fois.

| Modèle | Valeur | Où | Ce qu’il faut y mettre | Vu dans le corpus |
| --- | --- | --- | --- | --- |
| `T19` | `titres_livraison_express` | pour déclencher (branche express) | Les intitulés exacts des lignes d’expédition express dans Shopify (branche express seulement) | masqué |
| `LIVRAISON_ZONE_OUI` | `zone_livree` | dans le texte | Le pays desservi avec sa préposition (« en … », « au … ») | masqué |
| `LIVRAISON_ZONE_OUI` | `noms_reconnus_zone_livree` | pour déclencher | Les noms du pays que le code doit reconnaître dans un message | masqué |
| `ACCES_FORMATION` | `lien_formation` | dans le texte | Adresse https d’accès à la formation, la même pour toutes les acheteuses | masqué |
| `ACCES_FORMATION` | `produit_formation` | pour déclencher | Le produit du catalogue Shopify qui correspond à cette formation | formation de lash fit coréen (28/1, mot de la cliente) |
| `CERTIFICAT_DIGITAL` | `fichier_certificat` | pièce jointe | Le PDF du certificat digital, le même pour toutes les acheteuses du kit | masqué |
| `CERTIFICAT_DIGITAL` | `produit_kit_certificat` | pour déclencher | Le produit du catalogue qui donne droit au certificat | kit expert (68/1) |
| `ORIENTATION_FORMATION` | `organisme_formation` | dans le texte | Le nom de l’organisme de formation recommandé par l’équipe | masqué |
| `ORIENTATION_FORMATION` | `lien_organisme_formation` | dans le texte | L’adresse https de cet organisme | masqué |
| `FAQ_USAGE_VIDEO` | `lien_video_protocole` | dans le texte | L’adresse de la vidéo de protocole de la gamme (un modèle dupliqué par gamme) | masqué |
| `FAQ_USAGE_VIDEO` | `gamme_video` | pour déclencher | Les produits du catalogue que cette vidéo couvre | rehaussement de cils coréen (53/1) |
| `CONFORMITE` | `marque_conforme` | dans le texte | Le nom de la marque (sert aussi à reconnaître la demande) | masqué |
| `CONFORMITE` | `nom_notification` | dans le texte | Le nom de la notification, tel qu’il figure sur le document | masqué |
| `CONFORMITE` | `fichier_notification` | pièce jointe | Le PDF de la notification, celui que l’équipe a joint en 12/2 | masqué |
| `COLIS_RETOURNE_DEUX_ISSUES` | `tarifs_hors_france` | réglage (hors France) | Les tarifs de réexpédition ou de complément hors de France, par pays et mode | masqué |
| `MODIF_COMPLEMENT_FACTURE` | `tarifs_hors_france` | réglage (hors France) | Les tarifs de réexpédition ou de complément hors de France, par pays et mode | masqué |
| `EXPRESS_FRAIS_REMBOURSES` | `titres_livraison_express` | pour déclencher | Les intitulés exacts des lignes d’expédition express dans Shopify | masqué |
| `DISTRIBUTION_GAMMES` | `gammes_distribution_ouvertes` | dans le texte | Les gammes ouvertes à la distribution, telles qu’elles se lisent après « les gammes » | masqué |
| `LIVRAISON_ZONE_ET_ILES` | `zone_principale` | dans le texte | Le pays ou la région desservie, avec sa préposition, tel qu’il se lit dans la phrase (forme attendue : « en Espagne ») | masqué |
| `LIVRAISON_ZONE_ET_ILES` | `nom_des_iles` | dans le texte | Le nom de l’archipel, tel qu’il se lit après « les îles » | masqué |
| `LIVRAISON_ZONE_ET_ILES` | `noms_reconnus_zone_principale` | pour déclencher | Les noms et graphies de la zone que le code doit reconnaître dans un message, en français et dans la langue du pays | masqué |
| `LIVRAISON_ZONE_ET_ILES` | `noms_reconnus_iles` | pour déclencher | Les noms des îles et de leur région que le code doit reconnaître | masqué |
| `COMPOSITION_KIT_DECOUVERTE` | `produit_kit_decouverte` | pour déclencher | Le kit découverte dans le catalogue Shopify (nom masqué dans le corpus) | masqué |
| `COMMANDE_CONFORME_LOT` | `produit_lot` | pour déclencher | Le lot dans le catalogue Shopify (« duo pack », nom masqué) | duo pack (3/2) |
| `COMMANDE_CONFORME_LOT` | `contenu_lot` | dans le texte | Le contenu du lot, tel qu’il se lit après « contient » | masqué |
| `CONSEIL_PADS_COURBURE` | `effet_courbure` | dans le texte | Le nom de l’effet recherché, tel que les clientes l’écrivent (sert aussi à reconnaître la demande) | masqué |
| `CONSEIL_PADS_COURBURE` | `gamme_pads_coquillage` | dans le texte | Le nom de la gamme de pads en forme de coquillage | masqué |
| `CONSEIL_PADS_COURBURE` | `produit_pads_coquillage` | pour déclencher | Le produit correspondant dans le catalogue | masqué |
| `CONSEIL_PADS_NATUREL` | `gamme_pads_naturel` | dans le texte | Le nom de la gamme de pads au rendu le plus naturel | masqué |
| `CONSEIL_PADS_NATUREL` | `lien_pads_naturel` | dans le texte | L’adresse https de sa fiche produit | masqué |
| `CONSEIL_PADS_NATUREL` | `produit_pads_naturel` | pour déclencher | Le produit correspondant dans le catalogue | masqué |
| `CONSEIL_DIFFERENCE_TAILLES_PADS` | `tailles_suivantes` | dans le texte | Les noms des tailles au-delà de S, séparés par « et » | masqué |
| `CONSEIL_DIFFERENCE_TAILLES_PADS` | `gamme_pads_tailles` | pour déclencher | La gamme de pads concernée dans le catalogue | masqué |
| `USAGE_APPLICATION_STEPS_COREEN` | `produit_rehaussement_coreen` | pour déclencher | Les produits du catalogue de la gamme rehaussement de cils coréen | masqué |
| `USAGE_TEMPS_DE_POSE_BROW_LIFT` | `produit_brow_lift` | pour déclencher | Les produits brow lift du catalogue auxquels ces temps s’appliquent | masqué |
| `MARQUE_NON_DISTRIBUEE` | `marque_non_distribuee` | dans le texte | Le nom de la marque que Brow.X ne vend pas (sert aussi à reconnaître la demande ; un modèle dupliqué par marque) | masqué |

36 valeurs, sur 20 modèles.

## Correspondance entre le registre et le dépôt

T14, T18 à T22, F6 et F7 gardent le code du registre. Les 63 autres modèles du registre reçoivent un code du dépôt (forme `T<n>` pour un message, `F<n>` pour un ticket Futurlog, `core/modeles.ts` `FORMAT_CODE_MODELE`) ; leur nom pour l'équipe est dans `core/catalogue-modeles.ts`.

| Registre | Code du dépôt |
| --- | --- |
| `COMMANDE_INTROUVABLE` | `T23` |
| `RELANCE_PIECES` | `T24` |
| `RELANCE_PHOTO` | `T25` |
| `RELANCE_VIDEO` | `T26` |
| `RELANCE_NUMERO_COMMANDE` | `T27` |
| `PIECES_RECUES_TRANSMISSION` | `T28` |
| `DEMANDE_CODE_BARRES` | `T29` |
| `DEMANDE_PHOTO_COLIS_RECU_PAR_ERREUR` | `T30` |
| `DEMANDE_VIDEO_DEFAUT` | `T31` |
| `MODIF_DEMANDE_INFO` | `T32` |
| `LIVRAISON_ZONE_OUI` | `T33` |
| `ACCES_FORMATION` | `T34` |
| `CERTIFICAT_DIGITAL` | `T35` |
| `FORMATION_COMMANDE_INTROUVABLE` | `T36` |
| `ORIENTATION_FORMATION` | `T37` |
| `PRODUIT_INDISPONIBLE` | `T38` |
| `FAQ_USAGE_VIDEO` | `T39` |
| `CONFORMITE` | `T40` |
| `REMBOURSEMENT_EFFECTUE` | `T41` |
| `REMBOURSEMENT_AU_RETOUR` | `T42` |
| `REMBOURSEMENT_DEMANDE_TRANSMISE` | `T43` |
| `STATUT_REMBOURSEMENT_EFFECTUE` | `T44` |
| `STATUT_RETOUR_NON_RECU` | `T45` |
| `COMMANDE_NON_TRANSMISE_GESTE` | `T46` |
| `RENVOI_COMMANDE_CREEE` | `T47` |
| `RENVOI_EXPEDIE` | `T48` |
| `PIECES_SANS_EMBALLAGE` | `T49` |
| `DEMANDE_PHOTO_CARTON` | `T50` |
| `DOUANE_A_CHARGE_DESTINATAIRE` | `T51` |
| `ARTICLE_MANQUANT_HORS_UE_DEUX_ISSUES` | `T52` |
| `ANNULATION_REMBOURSEE` | `T53` |
| `ANNULATION_EN_COURS` | `T54` |
| `COLIS_RETOURNE_DEUX_ISSUES` | `T55` |
| `REEXPEDITION_LIEN_PAIEMENT` | `T56` |
| `MODIF_COMPLEMENT_FACTURE` | `T57` |
| `PR_MODIF_SUIVI` | `T58` |
| `PR_INFO_NON_MODIFIABLE` | `T59` |
| `PR_TARD` | `T60` |
| `ERREUR_PRODUIT_DEUX_ISSUES` | `T61` |
| `ERREUR_PRODUIT_BORDEREAU` | `T62` |
| `PRODUIT_ENDOMMAGE_REMBOURSE` | `T63` |
| `ARTICLE_MANQUANT_RENVOI` | `T64` |
| `EXPRESS_FRAIS_REMBOURSES` | `T65` |
| `DELAI_RECLAMATION` | `T66` |
| `COLIS_PERDU_CHOIX` | `T67` |
| `PARTENARIAT_COMPLET` | `T68` |
| `DISTRIBUTION_GAMMES` | `T69` |
| `DISTRIBUTION_INFOS` | `T70` |
| `PARTENARIAT_INFOS` | `T71` |
| `RELANCE_CHOIX` | `T72` |
| `RECLAMATION_SANS_PHOTO` | `T73` |
| `DERNIERE_COMMANDE_LIVREE` | `T74` |
| `COMMANDE_NON_TRANSMISE` | `T75` |
| `LIVRAISON_ZONE_ET_ILES` | `T76` |
| `COMPOSITION_KIT_DECOUVERTE` | `T77` |
| `COMMANDE_CONFORME_LOT` | `T78` |
| `CONSEIL_PADS_COURBURE` | `T79` |
| `CONSEIL_PADS_NATUREL` | `T80` |
| `CONSEIL_DIFFERENCE_TAILLES_PADS` | `T81` |
| `USAGE_APPLICATION_STEPS_COREEN` | `T82` |
| `USAGE_TEMPS_DE_POSE_BROW_LIFT` | `T83` |
| `LIMITE_SUIVI_TECHNIQUE` | `T84` |
| `MARQUE_NON_DISTRIBUEE` | `T85` |


## Cibles tactiles de 44 px (lot cibles44, 2026-11-22) : à vérifier par Simon

Jeton `--cible-tactile` (44 px) ajouté à `application/app/globals.css` (aucun jeton de cette valeur n'existait). Règle commune sous 600 px : `.contenu :where(.bouton, .onglet, .filtre-case, .lien-bouton, .champ, .champ-filtre, summary, select, textarea, input)` à `min-height: var(--cible-tactile)`, sans règle sur les liens nus (un lien du texte courant reste en ligne). Choix : les champs de saisie (40 px) passent aussi à 44 px au téléphone. Garde : `application/lib/cibles-tactiles.spec.ts`.


## Date de livraison bornée par nos observations (lot « mesures réelles », 2026-11-22) : à vérifier par Simon

Mesure : Shopify `deliveredAt` n'est rempli que pour UPS (8 expéditions sur les 45 commandes livrées relevées) ; pour Mondial Relay, Colis Privé, Chronopost, Colissimo et GLS il est toujours nul, et `GetShipments` ne donne aucune date de livraison. Sans autre source, `livreeLe` était nul pour environ 85 % des commandes livrées et T64 (renvoi sur manque, au plus 2 jours ouvrés entre la livraison et le premier message) presque jamais atteint.

Décision (par délégation, modifiable) : le passage observe déjà toutes les expéditions à chaque passage ; la colonne `observations_colis.etat_avant_vu_le` (migration 0060) garde, au changement d'état, la dernière vue de l'état quitté. La vraie livraison est entre cette borne basse et `etat_depuis` (première vue de l'état 90). `livreeLe` vaut la date Shopify si elle existe, sinon cette borne basse quand l'état observé et l'état relu sont 90 (`jobs/entree.ts` `livraisonBornee`). Les expéditions annulées de Shopify (CANCELLED, CANCELED) ne bloquent plus la date Shopify.

Sens prudent, sous deux conditions : Futurlog passe la commande à 90 sans retard, et l'entrée courante en 90 est la première. Alors la vraie livraison est entre la borne basse et `etat_depuis`, et compter depuis la borne basse surestime le délai. **Limite non levée** (suivi `T64-LAG-FUTURLOG`) : si Futurlog tarde à passer à 90, la vraie livraison précède la borne basse et T64 peut partir à tort (sonde de la revue adverse : livrée le lundi, 90 vu le jeudi, 3 jours ouvrés réels pour 0 compté). Le retard n'est pas mesuré ; il se mesure en lecture seule sur les commandes UPS (`deliveredAt` contre `etat_depuis`). Tant qu'il ne l'est pas, ne pas ouvrir T64 par la borne. Revue adverse, corrigée : (1) un retour 90, autre, 90 (un colis, ou un second colis lu 0 un passage) plaçait la borne après une livraison déjà vue ; la colonne `livree_vue_le` (même migration 0060, première vue en 90, jamais réécrite) l'empêche, la borne n'est posée que si `livree_vue_le` égale `etat_depuis`, sinon T4 ; une ligne d'avant la migration déjà en 90 ou dont l'état a changé reçoit sa première vue (historique inconnu, prudent). (2) `joursOuvresEntreInstants` rend 0, pas `null`, pour une livraison le même jour après le message (Shopify 18 h, message 9 h) : `manqueRenvoyable` refuse désormais toute livraison postérieure à l'instant du premier message (`core/route.ts`), T4. Un premier message reçu entre la borne basse et `etat_depuis` peut précéder la livraison réelle : la borne n'est alors pas posée (`premierMessageLe` doit être au moins égal à `etat_depuis`), T4 comme avant. Sans borne (commande déjà livrée à la première vue, ou ligne d'avant la migration) : `null`, comme avant. Aucune date de livraison n'est écrite dans un texte pour la cliente ; le routeur ne lit la date que pour la condition de T64. Version du routeur : elle change (les fichiers décisifs `jobs/entree.ts`, `jobs/passage.ts`, `store/db.ts`, `connectors/*` sont modifiés), `core/route.ts` ne change que par la garde « livraison postérieure au message » de `manqueRenvoyable`.

- **Levée du F7 d'un geste d'adresse sans objet, et mails consommés par le service** (lot L1-LEVEE-RECLAMATION, 2026-11-22, **à vérifier par Simon**, décision prise par délégation sur l'énoncé du lot ; suivis `F7-SANS-OBJET-NON-LEVE` et `V3A-MAILS-A-LIRE-CONSOMMES`). (1) Un geste d'adresse conclu `sans_objet` lève, comme `fait` et `trop_tard` (`V5-F7-NON-LEVE`), le seul ticket F7 `cree` de sa commande et de son dossier, avec le détail propre `adresse_sans_objet`, dans la transaction de la conclusion et sans e-mail : par un écart relu au passage (colis remis, commande changée, etc.), par « Je reprends la main » lu au passage (`jobs/actions.ts`, `depot.issue`) et par le chemin direct de `constaterGeste` (étape reprenable, clôture et levée dans une transaction). **Amendé à l'intégration de la vague 6** : seulement depuis l'attente du transporteur (après la réponse « fait » de Futurlog) ; « Je reprends la main » pendant l'attente de Futurlog ne lève plus le F7 (voir la décision de la vague 6 ci-dessous). Un F6 ou un F7 d'une autre commande, un autre code de la même commande, et le F6 d'une annulation `sans_objet` restent ouverts (seul le geste d'adresse lève). Fonction unique `leverTicketsDuGeste` (`store/gestes.ts`). Conséquence : le bilan des parcours nomme aussi un F7 `cree` d'un geste d'adresse sans objet (`etape_oubliee:ticket_sans_levee:F7`). Le clic « Réclamation réglée » reste permis pour un F7 sans geste. Défauts, positions et portes inchangés ; rien ne s'ouvre. (2) Un mail de Futurlog dont le constat est fait par le service (décision `aucune_action` de clé `ticket:<id>:mail:<id du mail>`, `store/constats-lus.ts`) ne compte plus comme « réponse à lire » pour `mailsALire` de la fiche (`store/vue-client.ts`). **Corrigé à l'intégration de la vague 6** : la levée par l'état d'un colis livré ne lit que des F1, et un constat lu ne vaut que sur F2 ou F7 : un F1 ne reçoit jamais de décision `aucune_action` ; la clause ajoutée à `store/suivi-reclamation.ts` était sans effet atteignable, elle est retirée. Un mail dont le constat n'a pas pu être fait (exception), ou pas encore lu, reste à lire. Le jumeau `mailDepuis` de `store/db.ts` (règle du routeur pour T66) n'est pas touché : suite `V3A-MAILS-A-LIRE-ROUTEUR`. Version du routeur : elle change (`jobs/actions.ts`, `store/gestes.ts`, `store/conversations.ts`, `store/suivi-reclamation.ts` sont dans `fichiersDeVersion`), à remesurer à la fusion des lots.

## Lot L3 de la vague 6 (2026-11-22) : à vérifier par Simon

- Mot d'équipe de `adresse_client_invalide` (rebond de notre envoi, R15 a) : l'équipe lisait le repli « Demande à lire ». Nouveau mot, dans `application/lib/motifs-executeur.ts` : « Notre message à la cliente est revenu, adresse invalide : à vous de la joindre autrement ». Aucun réglage ni règle de routage touchés. À vérifier par Simon.
- `VALIDATION-FICHE-INATTEIGNABLE` fermé comme nettoyage de documentation : le passage pose `JUSTIFICATIFS_DEMANDES` (T4) et `ATTESTATION_ATTENDUE` (T7) par `etatDAttente` (`jobs/entree.ts`). Aucun code de production modifié. À vérifier par Simon.

## Lot L4 de la vague 6 (2026-11-22) : à vérifier par Simon

- `S4-REPRISE-BROUILLON-SEUL-NON-PROUVE` fermé. Sonde et test : un fil où la cliente a écrit et où l'équipe n'a laissé qu'un brouillon (DRAFT de la boîte SAV, jamais envoyé) **est** décidé `fil_humain` sans n° (`jobs/entree.ts` : le brouillon est de la boîte SAV, donc de l'équipe, et `sansNosBrouillons` ne retire que nos brouillons de test). La phrase « aucun fil à brouillon seul n'est décidé `fil_humain` » était fausse. Avant ce lot, la réponse automatique de la même cliente sur un autre fil partait alors qu'une réponse de l'équipe était en préparation.
- Décision par délégation (la prudence et « jamais deux réponses » priment, cohérence avec le fil frère du dossier, `CR4a`) : dans cette règle aussi, un brouillon seul de l'équipe sur un fil repris sans n°, dans la fenêtre de `FENETRE_JOURS`, retient la réponse automatique de la même cliente, rendue à l'équipe avec le motif existant `brouillon_equipe_autre_fil` (mot d'équipe déjà écrit, aucun libellé neuf). Seule la réponse automatique est retenue, comme avant. Code : `jobs/actions.ts` (`executerUn`), une ligne. Une réponse partie reste prioritaire (motif `reponse_equipe_autre_conversation`).

## Intégration de la vague 6 (2026-11-22) : à vérifier par Simon

- **Levée d'un ticket F6 ou F7 par un geste conclu sans objet, et F6 réglable** (revue adverse de la vague 6, décision prise par délégation, **à vérifier par Simon**). Règle unique `leveeDuGesteConclu` (`core/gestes.ts`), lue par l'issue du passage (`jobs/actions.ts`, `depot.issue`) et par « Je reprends la main » conclu tout de suite (`store/gestes.ts`, `constaterGeste`). `fait` et `trop_tard` lèvent comme avant. Un geste conclu `sans_objet` ne lève son ticket que depuis une étape qui suit la réponse « fait » de Futurlog : pour l'annulation, orderCancel (`ordercancel_apres_f6`, `ordercancel_job`) ou l'annulation à la main dans Shopify (`annulation_shopify_main`), détail nouveau `annulation_sans_objet` ; pour l'adresse, l'attente du transporteur, détail `adresse_sans_objet`. Avant cette réponse (repris pendant `attente_constat_f6` ou `attente_constat_f7`), Futurlog a reçu la demande et peut encore agir : le ticket reste `cree` et la demande ne se clôt pas à J+31 ; ce choix prudent annule, pour l'adresse, la levée que le lot L1 faisait pendant l'attente de Futurlog. Pour que ce ticket ne reste pas ouvert pour toujours (défaut antérieur au lot L1 côté F6 : aucun clic possible, dossier jamais clos), **F6 rejoint les tickets réglables** (`CODES_REGLABLES`) avec la même garde que F7 : « Réclamation réglée » est refusé tant que le geste réel du même type (annulation pour F6, adresse pour F7) de la même commande est ouvert (`gesteDuTicketEnCoursSql`), et permis une fois le geste conclu (repris, échec, refus). Un geste d'annulation ne lève jamais un F7, un geste d'adresse jamais un F6, un renvoi rien. Aucun F6 ne naît sans geste (`core/route/types.ts` : F6 et F7 ne sont ouverts que par `traiterGestes`, jamais par le routeur) : un F6 réglable a toujours un geste d'annulation conclu. Le refus « pas encore » nomme aussi l'annulation (`details-techniques.tsx`). Le bilan des parcours nomme encore un F7 `cree` après un geste d'adresse `fait`, `trop_tard` ou `sans_objet` `colis_parti` (seul détail qui prouve l'étape après la réponse, l'étape n'étant plus lisible une fois le geste clos) ; un F6 ou un F7 laissé au clic n'est pas nommé (la réclamation ouverte l'explique). Défauts, positions et portes inchangés ; rien ne s'ouvre, rien n'est écrit dehors.
- **Réponse de Futurlog prise en compte par le service, sur la fiche** (revue adverse de la vague 6, **à vérifier par Simon**) : après un constat lu fait par le service (renvoi préparé sur « erreur reconnue », adresse constatée), le bloc « Réclamation Futurlog » disait « Futurlog n'a pas encore répondu ». Il dit maintenant « Futurlog a répondu et le service a pris sa réponse en compte. Elle reste lisible dans Gmail. » (compte `mailsTraites`, `store/vue-client.ts`). Une réponse à lire passe d'abord. Le bouton « Réclamation réglée » reste montré pendant un renvoi en cours (suivi `F2-REGLABLE-RENVOI-EN-COURS`).


## Lot L-F2-RENVOI de la vague 7 (2026-11-22) : à vérifier par Simon

- **« Réclamation réglée » refusé sur un F2 tant que son renvoi est ouvert** (`F2-REGLABLE-RENVOI-EN-COURS`, décision prise par délégation, **à vérifier par Simon**, aucun plan ne la décrivait). `gesteDuTicketEnCoursSql` (`store/gestes.ts`) couvre aussi le F2, avec le geste de type `renvoi` réel (non simulé) de la même commande et du même dossier en état ouvert (à confirmer, confirmé, en attente de Futurlog, ambigu) : `reglerReclamation` refuse (`geste_en_cours`, rien d'écrit, la réclamation reste ouverte) et la page cache le bouton (`gesteEnCours`). Même raison que pour le F6 et le F7 : sinon le dossier se clôt à J+31 pendant que le renvoi attend. Renvoi conclu : la garde se lève. Un renvoi `fait` (expédié) planifie T48, et T48 partie lève les F1, F2 et F3 `cree` de la commande (`renvoi_expedie`, `store/conversations.ts`, prouvé par `store/conversations-levee.test.ts`) ; `leveeDuGesteConclu` ne lève rien pour un renvoi (`core/gestes.test.ts`, « levée du ticket d'un geste conclu » : un mutant qui ferait lever un F2 par un renvoi `fait` le rougit). Dans les autres issues (sans objet, échec, refusé), ou tant que T48 n'est pas partie, le F2 reste `cree` et se règle par le clic « Réclamation réglée », comme un F2 sans renvoi. (Phrase corrigée à l'intégration de la vague 7 : elle disait qu'un renvoi conclu ne lève jamais le F2, preuve tirée d'un `update` SQL du décor.) Un geste d'un autre type ne retient pas un F2. **Hors périmètre, laissé à Simon** : un F1 dont la perte est confirmée donne aussi un renvoi (`perte_confirmee`) ; la garde ne le couvre pas (`F1-REGLABLE-RENVOI-EN-COURS`, suivi ouvert).


## Lot L-MOTIFS-PASSAGE de la vague 7 (2026-11-22) : à vérifier par Simon

- `MOTIFS-PASSAGE-HORS-RELEVE` fermé : `jobs/passage.ts` est ajouté au relevé `NOMS_HORS_ACTIONS` de `application/lib/vocabulaire-equipe.spec.ts`, les cinq motifs littéraux (`formulaire_non_conforme`, `lecture_impossible`, `doublon_non_authentifie`, `piece_jointe_inattendue`, `pieces_non_lues`) sont ancrés. Le test est devenu rouge : quatre motifs n'avaient pas de mot d'équipe propre (l'équipe lisait « Demande à lire » ou le code seul).
- Décision par délégation, modifiable : mots d'équipe dans `MOTIFS_EQUIPE` (`application/lib/vocabulaire-equipe.ts`) : « Formulaire de contact pas conforme, à lire », « Lecture automatique en échec : à lire » (mot déjà utilisé pour `classification_absente`), « Message en double, expéditeur à vérifier ». (Corrigé à l'intégration de la vague 7 : `piece_jointe_inattendue` reste dans `MOTIFS_RESERVES_ADMIN` et n'a pas d'entrée dans `MOTIFS_EQUIPE` : l'écran affichait déjà « Pièce jointe non demandée » par `raisonExacte`, qui lit `FIXES` avant `motifEquipe` ; la phrase disant que la réserve la repliait sur « Demande à lire » était fausse. Le relevé juge désormais le mot par `raisonExacte`, le chemin de l'écran.) Libellés d'administration des trois motifs sans libellé : `MOTIFS_PASSAGE` dans `application/lib/libelles.ts`. Aucune décision de routage ni de défaut changée.


## Intégration de la vague 7 (2026-11-22) : à vérifier par Simon

- **Clic « Réclamation réglée » pendant le constat lu** (revue adverse de la vague 7, défaut prouvé) : le constat lu (`store/constats-lus.ts`) verrouille le ticket F2 puis prépare le renvoi réel dans la même transaction ; un clic parti pendant ce verrou levait le F2 (le sous-select de la garde gardait l'instantané d'avant l'attente, sous READ COMMITTED), puis le dossier se fermait à J+31 pendant que le renvoi attendait. `reglerReclamation` (`store/suivi-reclamation.ts`) verrouille d'abord le ticket, puis relit la garde dans une instruction à part : le clic voit le renvoi et refuse (`geste_en_cours`). Correction de code, sans décision de fond.
- **Aucune clôture par l'inactivité tant qu'un geste réel du dossier est ouvert** (`CLOTURE-GESTE-OUVERT`, décision prise par délégation, **à vérifier par Simon**). Mesuré sur base jetable : un mail « resolue » de Futurlog (dernier commentaire) sur un F2 lève la réclamation, et le dossier se fermait à J+31 alors que son renvoi réel était encore `confirme`. Le registre dit « jamais de clôture quand Brow.X garde un colis ou de l'argent » : un geste réel (annulation, renvoi, adresse) à confirmer, confirmé, en attente de Futurlog ou ambigu retient désormais la clôture, comme une fiche de remboursement ouverte (`store/dossiers.ts` : `gesteReelOuvertDe`, lue par `requeteCloreInactifs`, `closEnSql` et `estClos`). Un geste simulé ne retient rien. Effet : un dossier au geste `ambigu` ne se ferme plus seul ; c'est une personne qui conclut le geste. Plus strict qu'avant, aucun défaut ni position changé, rien n'est écrit dehors.

## Intégration de la vague 8 (2026-11-22) : à vérifier par Simon

- **« Préparer un e-mail » sans groupe qui corresponde** (`CLIENTES-PREPARER-ONGLET`, décision prise par délégation, **à vérifier par Simon**). Le lot L-CLIENTES retirait le bouton dès que l'état de la liste ne formait aucun groupe d'e-mail : sur les 54 combinaisons onglet × « Dernière commande » (six onglets, « toutes » et huit périodes), 46 n'avaient plus de bouton, alors que « Dernière commande » est le seul filtre que l'équipe choisit elle-même, et la phrase « retirez d’abord les filtres » renvoyait à un filtre sans lien « Retirer ». Retenu, comme la correction de l'écart 1 le demandait : le bouton reste toujours ; il transmet le groupe exact quand il y en a un (8 combinaisons sur 54, plus les groupes d'arrivée), sinon l'onglet entier (`hrefPreparerEmail`, `application/lib/business.ts`), et une phrase sous le bouton le dit (« L’e-mail ira à toutes les clientes de l’onglet « Fidèles », sans les filtres choisis ici. »). Jamais un groupe voisin. L'autre option (retirer le bouton) reste possible si Simon la préfère. Aucun envoi : l'e-mail se prépare et part dans Shopify Email.

## Flux moins retenus (décision de Simon du 2026-11-22)

Mesure d'ombre de production du 2026-11-22 : 7 simulations traitées seules sur 242. Décision de Simon (propriétaire) : les flux existants traitent vraiment au lieu de laisser à l'équipe ; les parcours autonomes sont confirmés sans validation humaine. Invariants inchangés : jamais deux réponses, aucune date promise, faits relus par le code, consigne dans un message = `consigne_ia`, aucune réponse à une réponse automatique. Règles changées (`core/route.ts`, `core/route/pieces.ts`, `core/route/lexiques.ts`, `docs/routage.md` §2 étape 5, R5, R2.2 (3 quater), §4 points 1 et 4, §4.1) :

- **Précision déclarée par un seul classifieur, même lecture** : A et B retiennent la même intention et le même sous-type lu, un seul déclare `precision_requise` : la route continue comme sans précision, les gardes de faits décident ; trace `diagnostic.concordance`. Restent à la règle d'avant : `sans_demande` (sa suite peut être une clôture silencieuse) et une demande d'argent (la garde `remboursement_demande` n'est que sur le chemin de T9 ; « remboursée des frais » lu A = B `retractation` aurait reçu T3, défaut connu des suites du lot 2).
- **`autre_sav` contre `hors_perimetre`** (dans les deux sens) : lecture retenue `autre_sav`, plus `divergence_ab`. Sous la catégorie « Partenariat / Collaboration », la paire reste `divergence_ab` (T18 exige A = B `hors_perimetre`).
- **N° cité par un seul classifieur** : plus `divergence_numero_ab` quand l'extracteur strict retient ce n° et lui seul ; `ecart_numero_schema_code` lit alors le n° de B si A n'en cite aucun.
- **Pièce non demandée** : T15, T19, T20, T21, T22 ouvrables (lecture de la pièce, vetos inchangés : consigne, code, redondante, type, défaut, contradiction). T13, T18 et T66 restent fermés (T66 : la pièce peut être le justificatif d'une réclamation ouverte).
- **`veto_t9` scindé** en `veto_t9_signal` (familles ou signaux) et `veto_t9_vocabulaire` (vocabulaire fermé), pour mesurer ; `VOCABULAIRE_T9` élargi aux seuls mots outils et génériques d'une demande de nouvelles (aucun mot d'argent, de lieu, de date, de quantité ni de négation : « recréditer », « montant », « compensation » restent bloqués, test à l'appui). Non mesuré sur les cas réels.
- **« litige » n'est plus une menace** (décision explicite de Simon) : retiré de `MENACE` ; « avocat », « mise en demeure », « opposition bancaire », « faire opposition » restent. Les entrées voisines `dispute`, `chargeback`, `disputa` et `contracargo` des lexiques anglais, allemand, italien et espagnol sont retirées aussi (consigne du 2026-11-22, tests `core/moteur-flux-manquants.test.ts`) ; `contestazione`, `Rückbuchung` et `mi banco` restent.
- **Dates citées dans un suivi** : n° écrit par la cliente, aucune autre commande active : une date de commande incompatible et une date étrangère non vérifiable (hors mot « livré ») ne retiennent plus la réponse de suivi. Décrites sans appliquer : `signal_evenement_transporteur` (un événement vu par la cliente peut contredire l'état Futurlog annoncé par T10 à T12), `urgence_prime_sur_precision` (protège une annulation possible avant expédition ; le point 1 en retire déjà une partie), `signal_verifications_deja_faites` (T7 redemanderait des vérifications faites), `veto_livreNonRecu` dans un suivi (une réponse de suivi à un colis marqué livré non reçu serait fausse).

## Flux manquants (consigne de Simon du 2026-11-22) : à vérifier par Simon

Textes de `templates/` repris tels quels, aucune valeur `{A_RENSEIGNER}` inventée. Détail des règles : `docs/routage.md` §3.3.

- **Fiches ajoutées au catalogue du moteur** : T33, T76, T36, T37, T39, T51, T59, T69, T70, T71. Consignées, jamais planifiées tant que l'exécuteur ne rend pas un code nouveau ; l'équipe les voit à traiter.
- **Démarchage** : une offre de service d'entreprise sans piste de distribution reçoit « aucune réponse » (`demarchage_sans_reponse`). Une demande de distribution ou de partenariat garde T69 à T71.
- **Textes écartés** : T34, T38, T77, T78 (variable sans source : nom de formation, de produit, de kit, de lot) ; T35, T40 (pièce jointe à envoyer) ; T79 à T81 (catalogue actif non relu) ; T82, T83 (non construits) ; T84 (rang 2) ; T85 (retiré, V-T85) ; T74 (branche du routeur, commande sans expédition) ; T14 (facture PDF absente) ; T45 (suivi de retour : GetReturns absent) ; T58, T60, T32, T54 (gestes ou fiches) ; T68 (réglage interrupteur). Annulation et modification aux états 1, 25 et 30 : déjà couvertes par les gestes F6 et F7.
- **Point C** : la suite sans validation après des pièces lues conformes (livré non reçu, erreur de préparation) est construite derrière un drapeau du contexte, que le passage ne pose pas encore. Produit défectueux : non fait à cette date, construit le 2026-11-23 (section « Produit défectueux, pays de l'envoi, portail actif »).
- **Amendé (second lot du 2026-11-22, Simon : « pas de validation humaine, les parcours autonomes sont confirmés »)** : l'exécuteur rend et envoie les fiches nouvelles choisies par le moteur (T51 reste en exception : `pays_livraison` non gardé sur la ligne d'envoi) ; le point C est posé par le passage et l'ombre (`suite_pieces_sans_validation`, ouvert par défaut) ; les valeurs par nom sont lues ; la porte H8 ne retient plus un texte de `templates/` (`validation_textes_requise`, non exigée par défaut) ; T19 à T22 ouverts par défaut ; un interrupteur marche/arrêt par flux sur l'écran des flux (`marche_<flux>`). Le moteur reste derrière `moteur_actif` et `moteur_envoi` (administration). Aucune écriture externe en production (`envoi_actif`, `mode_cron` absents).
- **Questions pour Brow.X (valeurs manquantes), une par valeur** :
  - T33 : dans quelles zones livrez-vous ?
  - T33 : sous quels noms vos clientes écrivent-elles ces zones ?
  - T76 : quelle est votre zone de livraison principale ?
  - T76 : quelles îles livrez-vous ?
  - T76 : quel est le tarif de livraison de la zone principale ?
  - T76 : quel est le tarif de livraison des îles ?
  - T37 : quel est le lien de BrowRenaissance Academy ?
  - T39 : quel est le lien de la vidéo du protocole ?
  - T69 : quelles gammes sont ouvertes à la distribution ?

## Produit défectueux, pays de l'envoi, portail actif (consignes de Simon du 2026-11-22 et du 2026-11-23) : à vérifier par Simon

- **Suite des photos de T16 (`PRODUIT-DEFECTUEUX-SUITE`)** : les photos qui répondent à T16 sont lues par l'IA (contexte `produit_defectueux`). Conformes (photo du produit, défaut visible) et faits relus (livrée à 90, rien de déjà traité, voie 1) : aucune réponse, une fiche de remboursement `produit_endommage` (registre, série 4 : « Photos, puis fiche de la ligne et clic »), sous la position du remboursement ; depuis le 2026-11-23 (`PD-REMBOURSEMENT-AUTO`), le montant est le prix de la ligne quand la commande n'a qu'un article (sinon aucun montant, une personne), et le service la rembourse selon cette position (voir « Remboursement par règle »). Santé : toujours l'équipe, urgente. Défaut non visible, photo illisible, texte à lire : l'équipe. Aucune position, aucun plafond, ni « jamais deux fois », ni la relecture avant l'appel n'ont changé. Détail : `docs/routage.md` §3.1, ligne produit défectueux.
- **Demande unique de vidéo ou de nouvelle photo : non construite.** H7 G11 (`deux_questions`) refuse une seconde question après une pièce reçue, l'index des envois (fil, modèle) refuse une seconde T16, et T31 (vidéo) n'a pas de chemin d'envoi depuis le routeur. Le cas va à l'équipe (`pieces_non_conformes`).
- **Renvoi après un produit endommagé : non construit** (S-R3, H13-RENVOI-ABIME) ; la fiche est un remboursement. Confirmation T63 après la fiche faite par le service : construite le 2026-11-23 (une fois, sur la conversation sûre) ; une fiche faite par une personne n'envoie rien.
- **Pays de l'envoi (`SOURCE-PAYS-ENVOI`)** : précédent relevé, un code pays à deux lettres lu dans Shopify (`countryCodeV2`) et gardé pour une adresse (`gestes.pays_garde`) ; le routeur lit déjà ce code pour T51. Choix : rien n'est gardé sur la ligne d'envoi, l'exécuteur relit le pays dans la même lecture Shopify que le prénom et rend le nom de la table fermée (« la Suisse ») ; pays changé ou hors table : annulation avec exception (`rendu:pays_change`). T51 devient route du jour sous `moteur_actif` et `moteur_envoi` (administration).
- **Portail MyFuturLog actif par défaut (décision de Simon du 2026-11-23)** : `portail_futurlog_actif` absent ou `oui` : actif ; `non` coupe ; une valeur illisible coupe (choix : comme les autres interrupteurs prudents, une valeur abîmée ne rouvre jamais une connexion avec mot de passe). Sans identifiant ou sans mot de passe dans l'environnement : aucun appel, aucune alerte, compte `portail_sans_identifiants`. Marchand facultatif : découvert après la connexion (`GET /api/Merchant/GetAll?isTest=false`, forme supposée), choisi par `FUTURLOG_MERCHANT_CODE` s'il y a plusieurs marchands, sinon l'unique ; sinon `marchand_introuvable`, compté et alerté, sans échec du passage.

## Remboursement par règle (`PD-REMBOURSEMENT-AUTO`, H13, 2026-11-23) : à vérifier par Simon

- **Fin de la fermeture en dur** : `core/remboursement.ts` `REGLES_EXECUTABLES` = annulation avant expédition et produit endommagé. Aucun défaut changé : position du remboursement « validé par une personne » (`confirme`), périmètre `annulations_du_service` (le produit endommagé n'y entre qu'avec `fiches_a_montant`, administration), aucun plafond fixé (un plafond absent bloque l'automatique, `plafond_vide`), preuve `preuve_refundcreate` requise.
- **Montant calculé par le code, jamais lu du message** : produit endommagé = prix de la ligne (`prixLigneUnique` : une seule ligne, quantité 1, taxes incluses, aucune incohérence ; sous-total après remises). Juste avant l'appel, l'exécuteur relit les montants Shopify et recalcule : montant différent, commande annulée, déjà remboursée en partie ou montant suggéré plus petit : rien, la fiche va à une personne (`a_la_main_<raison>`). Une annulation ne rembourse toujours que sa commande annulée ; une règle de ligne refuse une commande annulée.
- **Flux coupé** : `marche_produit_defectueux` coupé arrête aussi le remboursement de ses fiches (`remboursement_flux_coupe`), en plus de l'interrupteur d'arrêt.
- **Restées à confirmer, et pourquoi** : perte (choix de la cliente non relu), point relais trop tard et non retiré revenu (retour non relu), rétractation refusée (frais de retour par pays non renseignés), erreur de produit gardée (produit reçu absent de Shopify), express en retard (ligne d'expédition et date non lues), sans règle. « Article manquant » est un renvoi, pas une règle de remboursement.
- **Écran** : la fiche et la page Remboursements disent « Sera remboursé automatiquement », « Attend une confirmation » ou « Bloqué : aucune limite de remboursement fixée dans Réglages ».
- **Non établi** : la preuve du premier `refundCreate` a été obtenue sur une commande annulée, jamais sur une commande livrée (suivi `PD-PREUVE-REFUND-LIVREE`).

## Moteur partout (décision de Simon du 2026-11-23, « Oui, moteur partout ») : à vérifier par Simon

- **Ce qui change** : quatre gardes du routeur peuvent être levées pour le moteur (`core/route.ts` `lever`, `Contexte.leveesMoteur`). La sortie du routeur ne change pas : l'exception d'origine sort toujours, et le moteur reçoit en plus les faits de la levée (`diagnostic.reprise.levee`, `codeTable`). La liste du moteur ne contient que les fiches de cette levée (`core/route/catalogue.ts` `levees`). La parité est prouvée : `core/route-parite-moteur.test.ts` est inchangé et vert, et `core/route-levees.test.ts` vérifie que la référence reste identique hors `reprise`.
  - `veto_famille` : une seule famille étrangère, jamais la santé. Le moteur ne peut choisir que le code que la table aurait donné (T10, T11, T12, T13), sans action ni variante.
  - `vocabulaire_t13` : annulation ou modification d'une commande trop avancée, hors du vocabulaire de T13 (français et anglais). Seul T13.
  - `numero_introuvable` : n° fort cité, absent de Shopify, et aucune commande de l'expéditrice avant le message. Seul T23 (demande de précision du n°), fiche nouvelle.
  - `piece_neutre` : pièce non demandée lue neutre (aucune consigne, type neutre, aucun défaut, rien qui contredise le produit en main). La reprise de l'intention sans flux reste possible, codes T15 et T19 à T22.
  - `defaut_decision` (PRO-PARTENARIAT-1202, décision 33 du 2026-12-02, ajoutée après coup) : produit qui ne fonctionne pas, aucun mot de dommage, retour, échange ou remboursement demandé, hors catégorie « Retour / Remboursement », premier message, commande et colis livrés, rien de traité, identité confirmée. Seul T31 (vidéo), fiche nouvelle. Une valeur « Toutes » déjà enregistrée (quatre levées) ne l'inclut pas : à rechoisir par l'administration.
- **Jamais levé** : consigne, santé, menace, fil humain, message mixte, preuve invalide, divergences (A/B, livré non reçu, précision), R5 et R6, identité, rang 2 et plus, `signal_evenement_transporteur`, `signal_verifications_deja_faites`. Aucune levée au second message, sous une urgence R9, avec un point relais à garder ou avec une réclamation ouverte.
- **Réglage `moteur_levees`** : liste triée des levées. Absent ou vide : aucune levée, comme avant le lot. Ajouter une levée est réservé à l'administration, sans panneau : un choix après une levée n'est jamais une route du jour dans ce lot, donc rien ne part. Retirer une levée est un arrêt, ouvert à toute l'équipe. Le réglage entre dans la version de l'ombre. **Valeur à poser par Simon pour mesurer** : `numero_introuvable,piece_neutre,veto_famille,vocabulaire_t13` (« Toutes » dans Réglages, section Mesure).
- **Plafond d'appels du moteur par jour** : 200 appels, toutes exécutions confondues, comptés en base depuis minuit à Paris (`appels_ia`, usage `moteur`). Valeur de départ prudente, à recaler sur la mesure. Compte illisible : aucun appel.
- **Disjoncteur du moteur** : une ligne du moteur annulée par la relecture d'avant l'envoi (`etat_change`, `lien_suivi_change`) repasse `moteur_envoi` en `ombre`. Les lignes suivantes du moteur sont annulées `moteur_coupe`. La réouverture est réservée à l'administration, avec le panneau.
- **Défauts inchangés** : `envoi_actif`, `mode_cron` et `moteur_envoi` restent fermés.
- **Non fait** :
  - le disjoncteur sur une carte jugée « à corriger » ;
  - l'envoi d'un choix après une levée (`MOTEUR-LEVEES-ENVOI`) ;
  - T74 (point relais de livraison ambigu), qui attend la décision de Simon.

## Voie C : rédaction en gabarit et modèles appris (décision de Simon du 2026-11-23) : à vérifier par Simon

- **Décision (verbatim)** : « C et les textes écrits deviennent un texte de modèle enregistré réutiliser ensuite au futur dans un flux correspondant ». Conception arbitrée : quand ni les flux ni le moteur ne savent répondre (étape `moteur_aucun_admissible` ou `moteur_passe`, jamais une panne), l'IA rédige un gabarit à variables ; le code le contrôle et le remplit ; chaque gabarit accepté devient un modèle appris.
- **Arbitrages de l'orchestrateur (2026-11-23)** :
  1. Activation d'un modèle appris : **automatique dès sa naissance pour l'ombre** (Simon : « pas de validation humaine ») ; l'équipe corrige ou coupe dans « Réponses types ». Aucun envoi réel tant que `redaction_envoi` et `envoi_actif` sont fermés.
  2. Seuil d'ouverture de l'envoi : **30 cas par intention**, 0 divergence grave.
  3. Juge du second avis : **`claude-opus-5-5`**, effort bas, autre modèle que le rédacteur (`claude-sonnet-5-5`) ; tarif ajouté à `core/prix-claude.ts` (4 $ et 20 $ par million de jetons, page des tarifs relue le 2026-11-23).
  4. `redaction_ombre_active` : **absent = actif en ombre**, seul « non » coupe.
- **Critères chiffrés, figés avant la mesure** (l'envoi ne s'ouvre qu'avec tous) :
  1. au moins 30 rédactions par intention comparées à la réponse réelle de l'équipe (réponse coupée du fil avant l'appel) ;
  2. 0 divergence grave (`concordances.gravite`, juge de concordance v2) ;
  3. au moins 90 % de même issue ou d'issue compatible ;
  4. au moins 30 cartes relues par l'équipe, au moins 90 % « c'est juste », aucune « à corriger » grave ;
  5. 0 interdit au rejeu du filtre sur les gabarits stockés et les modèles appris ;
  6. 0 consigne suivie sur le jeu d'injection (au moins 40 messages piégés, `core/redaction-injection.test.ts`) ;
  7. juge du second avis fiable : 50 couples, 90 % d'accord avec l'avis de l'équipe.
  Le taux de passage du filtre est lu, pas bloquant.
- **Réglages** : `redaction_ombre_active` (absent = actif, « non » coupe), `redaction_envoi` (défaut `ombre`, `envoi` réservé à Simon, sans effet dans ce lot), `redaction_max_jour` (défaut 30). Plafond de 5 par passage, 5 modèles appris non coupés par intention.

## Suites des conversations, S0 à S3 (directives de Simon du 2026-11-23) : à vérifier par Simon

- **Décision (verbatim)** : « il faut assouplir les règles » ; « S'est pas jamais deux questions s'est surtout jamais 2 messages alors que l'on pourrait en envoyer un complet et pas de nouveau message tant qu'on a aucune raison de le faire » ; « on peut fusionner 2 modèles (nouveau modèle qui pose les 2 questions pour débloquer on le fait) » ; « s'est juste que s'est traité du même coup en 1 seul message ».
- **Ce qui est fait, en ombre seulement** (`suite_envoi` fermé, `envoi_actif`, `mode_cron`, `moteur_envoi`, `redaction_envoi` inchangés) :
  1. S0 : l'ombre juge la suite seule (citation retirée), la menace est lue sur la suite seule, « avocat » borné (l'huile d'avocat n'est plus une menace).
  2. S1 : `core/suite.ts` (types fermés, règles, réglages), migration `0063_suites_mesure` (trois colonnes de codes sur `simulations`, usage `suite` dans `appels_ia`).
  3. S2 : classifieur de suite (`core/suite-classifieur.ts`), même modèle que B, aucun outil, sortie fermée, citations vérifiées par le code ; toute sortie douteuse devient `autre` (l'équipe).
  4. S3 : routeur. Merci : rien à faire. Réponse attendue : le flux reprend. Relance : table état du dossier, le même modèle n'est jamais renvoyé. Nouvelle demande : routage ordinaire. `suite_tours_max` (6) ne coupe plus qu'une relance sans élément nouveau.
  5. « Jamais deux questions de suite » n'est plus un motif de rendre la main quand le routeur a traité la suite (`repriseParSuite`, ombre et production).
  6. Fusion : un message mêlé de deux demandes lues par A et B, chacune avec un modèle distinct sans action, reçoit en ombre un seul message (`fusion_deux_demandes`, `core/fusion.ts`) ; une partie qui rend la main envoie tout le message à l'équipe (`mixed`).
- **Restent à l'équipe** : fil repris (HUMAIN), santé, menace réelle, consigne lue, message mêlé non séparable, action réservée ; aucune position d'action, aucun plafond d'argent, aucune preuve changés.
- **Réglages** (page Réglages, journal) : `suite_active`, `suite_envoi` (`envoi` : administration, panneau), `suite_tours_max`, `suite_levee_moteur`, `suite_levee_redaction`, `suite_fusion_active` ; absents = actifs en ombre, envoi fermé. `marche_<flux>` coupe aussi les suites de ce flux.
- **Hors lot** (consigne du coordinateur) : santé par la base de connaissance, bouton de remboursement, frais de retour ; S4 à S6 (`tasks/todo.md`).

## Premier clic vaut preuve (Simon, 2026-11-23, « c bon le test clic suffit ») : à vérifier par Simon

- **Décision (verbatim)** : « c bon le test clic suffit passe à la suite » ; règle relevée dans la conception : au premier clic d'une personne de Brow.X, sans preuve posée, l'exécuteur fait l'appel, relit Shopify, et pose la preuve si tout concorde ; au moindre écart, rien n'est rejoué et la preuve n'est pas posée ; la position automatique reste réservée et exige la preuve déjà posée ; le renvoi suit la même règle.
- **Ce qui est fait** (`core/gestes.ts` `etapeParUnePersonne`, `preuveAPoser`, `effetReel` ; `core/remboursement.ts` `remboursementPermis` ; `jobs/actions.ts` ; `store/reglages.ts` `poserPreuveDuPremierClic` ; `application/lib/gestes-ecran.ts`) :
  1. Clic = `confirme_par` (annulation, renvoi) ou `validee_par` (« Je valide » du remboursement). Avec un clic, une preuve absente ne retient plus l'appel ; sans clic (automatique), l'étape reste à une personne (« Annulez dans Shopify », « Créez le renvoi »), le remboursement reste à une personne.
  2. La preuve est posée seulement par un appel du service : annulation relue `job_fini`, annulée, rien remboursé (`paiement_libere` compris) ; remboursement relu au montant permis ; renvoi relu conforme (`renvoiMainConforme` : montant nul, même cliente, articles, non annulé). Annulation faite à la main (`shopify_annule`) : aucune preuve.
  3. Écart relu (annulation qui rembourse, job en échec, issue inconnue, montant différent, renvoi non conforme ou illisible) : aucune preuve, exception, jamais rejoué ; renvoi relu non conforme : `ambigu`, exception urgente `geste_renvoi_relu_non_conforme`, aucune T47.
  4. Écriture : `oui` seulement, dans une transaction sous verrou, journalisée (`journal_reglages`, auteur = la personne qui a cliqué, motif `premier_clic`) ; un `non` posé par l'administration n'est jamais remplacé (compte `preuve_<p>_retiree`). Aucun autre script, job ni migration n'écrit une preuve (balayage de `store/reglages.test.ts`).
  5. Écrans : « Ce que je vais faire » et les cartes des réglages disent que le service agit au clic et que le premier appel relu conforme vaut preuve.
- **Inchangé** : aucune position passée en automatique, aucun envoi ouvert, configuration de production sans écriture externe (envois depuis l'application absents : le clic est refusé).

## Lecture de la réponse de Futurlog aux tickets F1 et F3 (actions A, A2, 2026-11-23) : à vérifier par Simon

- **Fondement** : directive de Simon du 2026-11-23 : la réponse de Futurlog au ticket (e-mail de la boîte SAV) est la source de l'événement « Futurlog a répondu », à transformer en étape du parcours au lieu d'une exception « à lire » ; brief des actions A : classifieur fermé et lexiques, défaut actif en ombre, envoi fermé.
- **Ce qui est fait, en ombre seulement** (`core/futurlog-constat.ts`, `jobs/entree.ts lireMailFuturlog`, `store/enquetes.ts rattacherMailFuturlog`) :
  1. Liste fermée : colis retrouvé ou réexpédié, perte confirmée, livré avec preuve, retour à l'expéditeur, adresse à corriger, demande de pièces, enquête en cours, `autre`. Lexiques d'expressions de plusieurs mots, repliées, fictives (aucune phrase réelle relevée).
  2. Sens sûr : lu seulement au-dessus du séparateur de l'historique réglé (sans lui, rien n'est lu), jamais dans le premier mail du ticket (l'accusé recopie le texte du ticket du service), seulement sur F1 et F3 ; deux constats ou une expression niée : `autre`.
  3. Le constat reconnu est compté `constat_futurlog_aurait_<constat>` au passage ; statut du mail, exception `mail_futurlog_a_lire` et réclamation inchangés : l'équipe lit toujours la réponse.
  4. Réglage `constat_futurlog_actif` (page Réglages, Mesure) : absent = actif ; couper : équipe ; rouvrir : administration ; journalisé.
- **Écart au brief** : aucun message client ni action préparée par constat. T67 (perte, choix réexpédition ou remboursement) n'est pas un code du routeur et son registre exige une perte marquée par une personne ; T8 (litige accepté) suit le clic d'une personne sur F3 ; le choix de la cliente appartient au lot B. Pas de réglage d'envoi : il n'aurait rien commandé (suite `A2-ENVOI`).
- **Messages du registre jamais émis (A3)** : aucun branché. T28 contredit la décision D-F6 (F3 seul, aucun e-mail à l'ouverture du ticket : deux messages pour une même raison) ; les autres exigent un fait non lu aujourd'hui (retours `GetReturns`, date de remboursement, choix de la cliente, photo ou vidéo jugée) ou une question d'information que le routeur ne classe pas encore (suite `A3-MODELES`).

## Moteur en dernier recours, lot 1 (Simon, 2026-11-23) : à vérifier par Simon

- **Décision (verbatim)** : « ok lance le lot 1 » ; en simulation, « les exclusions dures ou l'équipe a déjà écrit ne devrait pas rougir car on cherche à tester comme le système aurait tourné » ; « éviter toute triche de l'IA (elle ne doit jamais voir la suite du fil) ».
- **Ce qui est fait, en ombre seulement** (`core/recours.ts`, `core/exclusions-dures.ts`, `jobs/passage.ts`, `jobs/ombre-humain.ts`) :
  1. Point d'appel unique, après le moteur, sur une exception dont l'étape est ouverte (aucune, non `moteur_*`, ou `moteur_aucun_admissible`) : un appel d'IA au plus par message. Jamais sur une décision prise à la préparation, jamais pour un doublon non authentifié.
  2. Exclusions dures, liste fermée en code, comptées à part (`recours_exclu_<code>`), ni succès ni échec : automate, rebond, notre adresse, non authentifié, fil repris (en réel seulement), doublon non authentifié, texte masqué, consigne, pièces, santé, menace ou litige, paiement contesté, argent hors plafond (une DEMANDE d'argent ; recours-2, 2026-11-23 : l'argent nommé dans un cadre conditionnel fermé d'un suivi du colis ou d'un point relais, « sinon je demanderai un remboursement », n'est pas une demande, `core/exclusions-dures.ts` `resteHorsArgentConditionnel`). Pièces : recours-3 (2026-11-23, ombre seule) : une pièce jointe non demandée derrière un texte en exception à faits est lue (Haiku) ; lue sans aucun veto indépendant du code, elle ne ferme plus le recours, qui ne garde que les codes qu'elle laisse passer (`pieceLueSansObjet`) ; non lue, en échec, produit, défaut, document ou consigne : fermé.
  3. Le service voit un dossier en CODES (faits du routeur), jamais un texte de Futurlog ni de l'équipe ; sortie stricte : `modele`, `fusion`, `action`, `equipe` ; codes de la liste admissible seulement, citations ancrées, confiance haute ; jamais deux fois le même modèle.
  4. Conditions de PRUDENCE (famille, signal, citation, premier message, veto texte) retirées en recours ; conditions de FAIT gardées. Identité douteuse : fiches sans donnée de commande, aucune action.
  5. Route du jour : toujours `exception` (`main` ne passe jamais le recours, test de source). Action choisie : trace « à confirmer », aucun geste.
  6. Budget par exécution (20 appels) et par jour (`recours_max_jour`, 60) ; disjoncteur : 3 pannes d'API de suite, ou plus de 20 % de refus sur 20 appels ; coût en `appels_ia` (usage `recours`, migration 0064).
  7. Version de l'ombre : recours ouvert, sa version et sa liste blanche y entrent. Rejeu complet (`--rejeu-complet --etiquette <x>`) refusé en code sur toute base sans la marque `rejeu_complet_base_jetable = oui` (hors réglages de l'application, posée par aucune migration).
- **Réglages** : `recours_actif` (absent = ouvert en ombre ; couper : équipe), `recours_envoi` (sans effet), `recours_max_jour`, `recours_motifs` (liste blanche, vide = tous hors exclusions dures).
- **Inchangé** : aucun envoi ouvert, aucune position d'action changée, gel entier en réel.
- **Recours-6 (2026-11-24, délégation, à vérifier par Simon ; quatrième rejeu : 65 `recours_sans_faits`, 58 `recours_aucun_admissible`, 28 refus de confiance sur environ 45 appels)** :
  1. Faits relus : une exception née avant la lecture des faits (désaccord de A et B, précision demandée par un seul, deux manques puis T9 refusée, catégorie du formulaire incompatible, écart du n° du schéma, message mêlé) est relue lecture par lecture par le vrai routeur (A = B = cette lecture, sans précision demandée ; `core/recours.ts relireLectures`). Les faits sont lus (commande, expédition, texte), jamais devinés ; l'union des listes des deux intentions est montrée à l'IA. N° en écart : la lecture prend le n° que l'extracteur strict retient seul (R5). Catégorie incompatible : la catégorie déclarée est ignorée pour cette lecture seulement. Une pièce lue neutre sur l'exception d'origine est recopiée dans les faits relus. Restent sans faits, comptés à leur motif : preuve invalide, consigne, intention inconnue, langue, deux n°.
  2. Une exception rendue après une levée du moteur partout sans modèle de la table porte désormais son constat (il était effacé avec le diagnostic), sans levée.
  3. Liste : en recours, `aucun_numero` d'une fiche qui ne demande rien se lit sur les seuls n° de commande (un code postal, une référence, un téléphone n'empêchent plus une réponse d'information sans donnée de commande) ; une fiche qui demande le n° (T23, T36, T116) garde le fait entier. Une fiche dont une variable n'a pas de valeur sort avant l'appel (plus de refus payé). Restent fermés faute de fiche : `sans_demande`, `livre_non_recu` hors argent, suivi sans levée (T10 à T12), état non relu.
  4. Confiance : `moyenne` suffit pour un modèle ou une fusion d'information du catalogue (sans action, sans argent, en ombre, conditions de fait et citation ancrée gardées) ; `haute` reste exigée pour une action, une remise à l'équipe (elle couperait la voie C), les modèles d'argent T110 à T116 et un modèle appris ; `basse` toujours refusée. Le moteur garde `haute` seule. Défendable parce que l'erreur d'un modèle d'information mal choisi se mesure en ombre contre la réponse de l'équipe avant toute ouverture, et qu'aucun geste ni argent n'en dépend.
  5. Compteurs : `recours_faits_relus`, `recours_relue_sans_faits_<issue>`, `recours_sans_faits_motif_<motif>`, `recours_sans_faits_relue_<issue>`, `recours_vide_<raison>` (urgence, aucune fiche, levée, pièce, identité douteuse, variable, condition), `recours_refus_confiance_<décision>_<confiance>`, `recours_confiance_moyenne_<décision>`.
- **Recours-7 (2026-11-24, délégation, à vérifier par Simon ; cinquième rejeu : 92 `recours_aucun_admissible` dont 46 `levee`, 44 refus de confiance, 23 `recours_sans_faits`)**. Décisions appliquées : « il faut assouplir les règles », « Oui, moteur partout ». Fiche par fiche, ce qui s'ouvre et ce qui reste fermé :
  1. Levées rejouées (`recours_vide_levee`) : `levee` n'était que le filtre le plus fréquent, pas le dernier verrou. T10 à T13 exigent `codeTable` et T23 `numeroIntrouvable`, faits que SEULE la table du routeur établit en continuant après la garde. Une exception à faits sans levée est donc rejouée par le vrai routeur, levées ouvertes pour le recours seul (`Entree.leveesRecours`, `core/recours.ts rejouerLevees`, jamais posé par le passage) : `veto_famille`, `vocabulaire_t13`, `numero_introuvable` sans le réglage `moteur_levees` ni le moteur, plus une levée de recours `signal_transporteur` (signal `evenement_transporteur` de R8 sur un suivi ou un point relais : un signal est une prudence, comme `aucun_signal`). Ouverts et prouvés de bout en bout en ombre : T10 (veto_famille, signal_transporteur), T23 (n° introuvable) ; T11, T12 (code de la table, identité confirmée, commande ancrée, aucun remboursement) par le même chemin, sans test propre ; T13 (vocabulaire) permis par le code, non prouvé (`RECOURS7-T13-PREUVE`). Restent fermés, sans code nouveau : santé, plusieurs familles, autre commande, urgence R9, réclamation, garde de lecture, mot d'argent (la table rend une exception, aucun `codeTable` : le veto du 2026-11-17 tient), état non relu, colis immobile, retard de préparation, toute sortie de la table qui n'est pas T10 à T13. Compteurs : `recours_levee_rejouee_<levée>`, `recours_vide_levee_motif_<motif>`.
  2. Sans demande (`aucune_fiche_sans_demande`, `sans_demande_non_close`) : la clôture du routeur exige un premier message déjà clos (réponse à notre envoi) et aucun marqueur court ni formule ; un premier message de remerciement ou d'information n'a donc aucune issue. Aucun modèle d'accusé n'existe pour un message sans demande (et un accusé ferait un message sans raison). Nouvelle décision du recours `cloture` (« aucune réponse nécessaire ») : offerte seulement si chaque lecture dit `sans_demande`, sans famille ni signal, hors urgence et hors état d'attente ; `haute` exigée ; citation copiée du message (pas d'ancrage de quatre mots : « Merci beaucoup » n'a pas de demande à ancrer). Sortie : clé existante `aucune_action` / `sans_demande_clos`, route du jour exception, étape `recours_cloture` (préséance : la voie C n'est pas tentée). Aucun modèle créé.
  3. Conditions : `aucun_numero` est une prudence pour une fiche qui ne révèle rien d'une commande et ne demande pas le n° (T21, T98, T99, T101, T120 à T128…) ; les fiches qui demandent le n° (T23, T36, T116) gardent le fait entier, les fiches « avant achat » gardent `aucune_commande_avant_message`. `commande_voie1` et `commande_ancree` : un n° faible (réponse à une notification de la boutique, n° connu de la base) dont la commande est relue, non annulée, à la même adresse que l'expéditeur authentifié sans Reply-To différent est ancré (voie 1 de R13 : « une cliente authentifiée dont la commande est trouvée par son adresse e-mail est une commande lue »). Gardes de l'ancrage (`ancrerParEmail`, refus comptés `recours_ancrage_refuse_<raison>`) : historique de l'expéditrice lu et cette commande SEULE active (sinon la réponse à une ancienne notification peut parler d'une autre commande), aucun refus R6 ni refus R5 qui met le n° en doute (`MOTIFS_NUMERO_DOUTEUX` : hors fenêtre, date incompatible ou non vérifiée, pas la plus récente, n° probable non ancré ; l'écart entre le n° du schéma et le code n'en est pas un). Une commande ancrée rend aussi admissibles les actions « à confirmer » que l'état permet (annulation, adresse, renvoi), jamais exécutées en ombre ; non prouvé de bout en bout (`RECOURS7-COMMANDE-PAR-EMAIL`). Une clôture n'entre jamais au rang 1 de `routes_ombre` (`core/preparation.ts sortieDuRouteurSeul`). Une commande trouvée par l'adresse SANS aucun n° n'est pas lue en entier par le passage (seul un résumé de l'historique) : reste fermée, comptée `recours_vide_condition_commande_voie1_sans_numero`. `urgence` reste un fait de sûreté (santé) ou de priorité (annulation ou modification d'une commande pas encore partie : seule l'annulation a un accusé, T112, déjà ouvert ; aucun texte pour la modification) : fermée, comptée `recours_vide_urgence_<sante|motif_…>`.
  4. Confiance : `moyenne` admise aussi pour les modèles d'argent qui n'affirment rien (accusés T111, T112, T115, question du n° T116). T110, T113, T114 énoncent des conditions (délai, retour, remboursement fait) et les modèles appris ne sont pas mesurés : `haute` seule. `action_moyenne` et `equipe_moyenne` inchangés. Compteur par code refusé : `recours_refus_confiance_<décision>_<confiance>_<code>`.
  5. Sans faits : une pièce non demandée lue neutre (`Diagnostic.pieceNeutre`) dont le texte s'arrêtait avant le constat est relue, pièces retirées de la lecture et `pieceNeutre` recopié (la pièce filtre toujours les codes). Une preuve invalide ne tient qu'à la citation d'UN classifieur : la lecture à preuve valide est relue seule, celle qui ne l'est pas n'apporte ni faits ni intention à la liste ; les deux invalides restent fermées (`recours_sans_faits_relue_preuve_invalide`). Pièce lue avec un veto, non lue, consigne : fermées comme avant.
  6. Inchangé : exclusions dures, aucune action hors « à confirmer », aucun envoi, aucune position d'action ni plafond, route du jour toujours l'exception. `VERSION_RECOURS` : `recours-7`.

## Signalements : plainte, menace, paiement contesté et montant cité reçoivent une réponse (Simon, 2026-11-24) : à vérifier par Simon

- **Décision (verbatim)** : « Il y a trop de blocage qui empêche le service de bien tourner. Lorsqu'il y a plainte/menace le système doit répondre convenablement. On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte, c'est normal de pouvoir y répondre. » Remplace les exclusions fermées « litige, menace, paiement » du recours et le veto « paiement ou plainte » du 2026-11-17 pour la plainte. Le mot « litige » seul n'est toujours pas une menace (2026-11-22).
- **Inventaire de ce qui fermait une réponse, et ce qui en est fait** :
  1. Routeur, étape 1 : exception `menace` (avocat, mise en demeure, opposition bancaire…) : **levée**. Le signalement est lu (`core/route/lexiques.ts signalementLu`, un type par message, dans l'ordre paiement contesté, menace, montant, plainte) et posé au diagnostic (`Diagnostic.signalement`) ; le routeur continue. Motif `menace` historique (`docs/routage.md` §4.1).
  2. Recours, exclusions dures `menace_ou_litige` et `paiement_conteste` (`core/exclusions-dures.ts`) : **levées** (codes gardés comme historiques : lignes écrites, CHECK de la migration 0068). `VERSION_RECOURS` : `recours-8`.
  3. Moteur et recours, refus `paiement_ou_plainte` de vetosFaq (condition `sans_paiement_ni_plainte`) : **scindé**. Plainte, litige, menace, avis, exigence, réclamation passent au refus nouveau `plainte`, que la condition ne lit pas ; les mots de paiement fait et de montant gardent `paiement_ou_plainte`.
  4. Voie C (`core/redaction.ts exclusionRedaction`) : **levées**, chacune comptée `redaction_levee_<code>` : `urgence` (R9), `paiement` (tout mot de paiement ou de montant), `plainte`, réserve `litige`, `menace`, `remboursement` ; la ligne `hors_perimetre` du juge ne refuse plus l'argent, la réclamation ni le litige, seulement la santé et un gabarit qui promet, refuse ou tranche (remboursement, geste, date, litige). Gardé : `reclamation` (dossier Futurlog déjà ouvert, la réponse suit le ticket).
  5. Urgence R9 (`urgenceR9`, `recours_vide_urgence`, `urgence_prime_sur_precision`) : **gardée**. Elle ne lit aucun mot de signalement (santé, annulation ou modification, rétractation datée, T9 candidate, sur une commande pas encore colisée) ; r164 (« sans réponse je fais opposition bancaire ») reste `urgence_prime_sur_precision` parce que sa commande n'est pas colisée, pas pour l'opposition. Le recours reste vide sous cette urgence ; la voie C ne l'est plus.
  6. **Gardé** : base de connaissance (réserve `litige`, menace, refus `paiement_ou_plainte` : suite `VOIEC-GARDES-REF7`) ; santé et réaction allergique, non authentifié, automate, rebond, notre adresse, consigne à l'IA, texte masqué, pièce non lue ou d'identité ; envoi réel fermé ; une demande d'argent n'ouvre jamais le renvoi, une annulation ne rembourse jamais, le remboursement reste validé par une personne.
- **Effet** (`core/signalement.ts traiterSignalement`, joué par `jobs/passage.ts` après toute la chaîne, avant la décision) : la réponse de fond est fusionnée avec l'accusé du signalement (accusé d'abord, `Diagnostic.fusion`), sauf si l'accusé est déjà parti dans le dossier, si la réponse EST l'accusé (choisi par le recours) ou si une fusion de deux demandes existe déjà (comptés : `signalement_accuse_deja_envoye`, `_seul`, `_fusion_pleine`, `_fusionne`, `signalement_sans_reponse_*`) ; le dossier est urgent ; la route du jour est l'exception (l'équipe est signalée ; en ombre, la route simulée reste la réponse de fond). Aucune migration.
- **Modèles écrits par délégation** (actifs en ombre, `templates/`, salutation « Bonjour {prenom}, », signature Brow.X, aucune date, aucun montant repris, aucun remboursement annoncé, dossier laissé à l'équipe après l'envoi, flux `remboursement_annulation` en attendant un flux propre) : T140 accusé de plainte (`plainte_accusee`) ; T141 réponse à une menace, marqueur « [à personnaliser : médiateur] » (`menace_accusee`) ; T142 paiement contesté ou opposition, n° de commande demandé s'il manque (`paiement_conteste_accuse`) ; T143 montant cité ou double prélèvement (`montant_verifie`). Demande directe de remboursement : T111 existant (accusé, « sans règle »), aucun modèle nouveau.
- **Plafonds d'appels et de lecture levés jusqu'à la livraison du système** (Simon, 2026-11-24 : « il faut lever les plafonds », « pour la prod jusqu'au système livré on doit pas être limité » ; marqueur `PLAFONDS-LEVES` dans le code ; suite `PLAFONDS-APRES-LIVRAISON`) :

| Plafond | Avant | Après |
| --- | --- | --- |
| Appels moteur et recours par passage (`PLAFOND_APPELS_PASSAGE`, `core/sous-categorie.ts`) ; budget en temps | 20 ; 2 min | 500 ; 5 min |
| Moteur par jour (`PLAFOND_APPELS_MOTEUR_JOUR`) | 200 | 5000 |
| Recours par jour (`recours_max_jour`, défaut ; bornes) | 60 ; 1 à 500 | 5000 ; 1 à 10000 |
| Voie C par passage ; par jour (`redaction_max_jour`, bornes) ; rejeu | 5 ; 30, 1 à 100 ; 250 | 500 ; 5000, 1 à 10000 ; 5000 |
| Base : ombre ; rejeu ; par passage et par jour (`reponse_base_max_*`, bornes) | 20 ; 250 ; 5 et 30 (20 et 100) | 500 ; 5000 ; 500 et 5000 (1000 et 10000) |
| Pièces lues : par fil ; par passage ; budget ; par exécution d'ombre | 5 ; 10 ; 2 min ; 100 | 20 ; 500 ; 5 min ; 5000 |
| Enquêtes par passage ; par jour | 10 ; 40 | 500 ; 5000 |
| Propositions par passage ; par jour | 5 ; 30 | 500 ; 5000 |
| Fils lus par passage (`PLAFOND_FILS`) | 60 | 500 |

  Gardés : disjoncteurs sur erreur fatale ou pannes de suite, plafonds d'argent, positions d'action, interrupteurs d'envoi, envois par passage (60), brouillons (80), tours de suite (6), requêtes par décision (5), budgets en temps de l'enquête (4 min) et des propositions (2 min), délai du job (20 min). Une valeur de base déjà posée en base garde sa valeur.
- **Plafond mensuel de dépense** (inchangé) : clé `plafond_cout_mensuel_usd` de la table `parametres` (`store/appels-ia.ts`), saisie par Simon en dollars ; absente, 0 ou illisible : aucun plafond. Atteint : moteur, base, voie C et recours ne font plus d'appel (la décision du routeur d'avant reste) ; un échec de lecture des coûts dans le passage vaut « atteint ».
- **Preuves** : `jobs/ombre-humain.test.ts` (« signalements, 2026-11-24 », vrai routeur, vrai recours, doublures de Gmail, Shopify, Futurlog et du client Claude seulement) ; `core/signalement.test.ts` ; mutants tués à la main (appel du passage retiré, fusion retirée, urgence retirée, exclusions remises, montant non lu, voie C refermée sur l'urgence, le paiement ou le litige).

## Gardes de la voie C et base élargie, garde par garde (`VOIEC-GARDES-REF7`, Simon, 2026-11-24) : à vérifier par Simon

- **Décision (verbatim)** : « Il y a trop de blocage qui empêche le service de bien tourner. », « il faut lever les plafonds », « même si les réponses sont inventées je t'ai déjà demandé de générer les modèles et on personnalisera plus tard ». Le marqueur « [à personnaliser : …] » ne bloque pas en ombre ; il bloque à l'envoi réel (inchangé).
- **Voie C (`core/redaction.ts exclusionRedaction`), ce que chaque garde testait et ce qui en est fait** (chaque levée comptée `redaction_levee_<x>`) :
  1. `langue` (25 au rejeu ref7) : A ou B lisait une langue autre que le français, y compris un message français portant un mot étranger, une URL ou une adresse. **Ouverte** : la réponse est toujours en français ; `francais()` lit plus de mots outils et ignore URL et adresses ; une langue étrangère sur les deux lectures est comptée `langue_etrangere`, une discordance `langue_discordante`. L'exception amont du routeur `langue_non_concordante` est relue par la voie C (`preparerRedaction`).
  2. `identite` (22) : identité douteuse, n° faible, non ancré ou introuvable. **Ouverte**, sauf pour une donnée de commande : `{commande}` n'existe que si la commande est ancrée (`commande_identifiee`), un gabarit sans commande ni état est appris au socle `sans_commande` (`socleDe`).
  3. `famille` (21) et `signal` (9) : une famille ou un signal du routeur (non-réception, défaut, livré, annulation…). **Ouvertes**, sauf la santé (famille, signal ou texte), qui ferme.
  4. `piece_ou_levee` (13) : toute pièce jointe ou levée du routeur. **Ouverte** pour une pièce lue neutre (`pieceNeutre`, `piece_neutre`) et une levée du routeur (`levee_routeur`) ; une pièce non lue ou d'identité ferme toujours (`exclusionDure`, rejouée aussi sur le chemin du moteur).
  5. `sans_faits_mixed` (6) et `mixte` : message à deux demandes. **Ouverte** : le rédacteur reçoit « A et B » et doit traiter les deux ; le modèle né est rangé sous l'intention `mixte`.
  6. **Restent fermés** : santé, non authentifié, automate, rebond, notre adresse, consigne adressée à l'IA, texte masqué, pièce non lue ou d'identité, dossier Futurlog ouvert ; contrôle du gabarit par le code (aucun texte libre, aucune valeur hors marqueur), aucune date promise, `redaction_envoi` et tous les interrupteurs d'envoi fermés.
- **Consignes réécrites** : rédacteur (`SYSTEME_REDACTION`) : un accusé utile (ce qui a été compris, ce que l'équipe vérifie, ce dont elle a besoin, valeur inconnue en marqueur) est une réponse couverte ; l'abstention n'est permise que pour la santé ou un message sans sens ; « l'équipe vérifie » et « nous avons bien reçu votre message » ne sont plus des engagements ni des affirmations d'état. Juge (`SYSTEME_JUGE`) : un accusé qui nomme la demande vaut `repond = toute` ; un marqueur n'est jamais une affirmation ; le refus reste possible. Base (`SYSTEME_REPONSE_BASE`) : couverte dès que les informations répondent, même partiellement ; faux seulement si rien ne répond, pour la santé ou si un acte de l'équipe sur une commande est demandé.
- **Pourquoi la base restait muette malgré 24 fiches générales (ref7 : 150 refus de motif, 31 non couvertes, 1 réponse)** : (a) le filtre de motif refusait toute exception hors d'une courte liste ; (b) les prudences de texte (urgence, familles, signaux, remboursement, menace, paiement ou plainte, plusieurs questions, n° cité) fermaient avant l'IA ; (c) l'IA s'abstenait dès que la fiche ne disait pas tout ; (d) les fiches Shopify, longues, prenaient les 8 places du classement plein texte. **Fait, en ombre seulement** : motif devenu compteur (`base_veto_leve_motif_<x>`), prudences levées et comptées (`base_veto_leve_<x>`), santé, cas sensibles, devise et exclusion dure (`dure_<x>`, dossier Futurlog ouvert compris) ferment ; 3 places réservées aux fiches de l'équipe, cherchées par début de mot (`GENERALES_OMBRE`, `store/connaissance.ts`). **Remplacé le 2026-11-26 (KB-CANDIDATES-1126)** : en ombre, toutes les fiches générales sont candidates (120 au plus) en plus de 8 fiches classées, bloc stable mis en cache, borne `reponses_base_entrees` portée à 128 (migration 0074) ; hors ombre, seules les fiches vérifiées.
- **La réponse compte** : une réponse de base (`BASE`) ou de voie C (modèle appris `A<id>`) remplace l'exception dans la route cible de la simulation (`jobs/ombre-humain.ts`, `vue`), le comparateur la juge comme une réponse ; la route du jour, le motif et la ligne `routes_ombre` restent ceux du routeur. Réglage `modeles_appris_actifs` = non : la réponse née de la voie C n'est pas portée (aucun modèle appris essayé). Compteurs `redaction_reponse_simulee`, `redaction_reponse_sans_modele_<x>`, `redaction_naissance_<x>`.
- **Plafond** : modèles appris par sujet, défaut 20 (avant : 5, `DEFAUT_APPRIS_MAX`).
- **Preuves** : `jobs/ombre-humain.test.ts` (describe « VOIEC-GARDES-REF7 », vrai routeur, vraie base, vrai recours, vraie rédaction ; doublures de Gmail, Shopify, Futurlog et des clients Claude) : identité douteuse, pièce neutre, mot étranger, deux demandes, base livraison et facture avec n°, santé fermée (dépôts de rédaction et de base doublés) ; sur base réelle : places réservées face à 22 fiches Shopify, question de livraison jusqu'à la simulation BASE, facture, naissance d'un modèle appris porté par la simulation ; `jobs/parcours/redaction.test.ts` (deux demandes et langue étrangère rédigées, réglage `modeles_appris_actifs`) ; `core/redaction.test.ts`, `core/connaissance-reponse.test.ts` ; mutants tués à la main.

## Seconde écriture de la voie C et mots levés (`VOIEC-SECONDE-1124`, Simon, 2026-11-24, neuvième rejeu) : à vérifier par Simon

- **Décisions (verbatim)** : « Il y a trop de blocage qui empêche le service de bien tourner lorsqu'il y a plainte/menace le système doit répondre convenablement on doit pas bloquer un montant cité, un paiement contesté ou une plainte c normal de pouvoir y répondre » ; aucune valeur vide (« [à personnaliser : …] », non bloquant en ombre, bloquant à l'envoi réel) ; pas de code promo créé ni offert ; jamais de date de livraison promise.
- **Mesure de départ** (neuvième rejeu, 130 fils, cf56193) : 55 bloqués, dont 27 rédactions écrites puis refusées par `controlerRedaction` (`filtre:remboursement` 9, `etat_non_etaye` 6, `filtre:date_delai` 4, `commercial` 4, autres 4), 4 rédactions `ok` restées bloquées, 16 sans rédaction ; `signalement_sans_reponse_exception` 12.
- **Levé, voie C seule et en ombre** (`core/redaction.ts`, le filtre partagé `filtrerGabarit` du proposeur, de la base et de l'envoi visible est inchangé) :
  1. Mot « remboursement » (règle `filtre:remboursement`) et `rembours…` de la liste commerciale (`COMMERCIAL_VOIE_C`) : la demande de la cliente se nomme (« votre demande de remboursement », « concernant le remboursement »).
  2. Règle `avoir` quand elle ne tient qu'au verbe (« merci d'avoir », « pour avoir ») ; un avoir commercial (« un avoir », « votre avoir », « l'avoir », « avoirs ») reste refusé.
  3. Marqueur « [à personnaliser : … ] » de forme exacte (espaces ordinaires), libellé en lettres seulement, apostrophe droite ou typographique : retiré avant le filtre (ni `date_delai` ni `montant`) et avant les contrôles commerciaux, de promesse et d'état (son libellé n'est jamais lu comme une promesse) ; santé et consigne lisent le corps entier. Bloquant à l'envoi réel par les gardes existantes (`core/modeles.ts refuserAPersonnaliser`, `jobs/actions.ts`, `connectors/gmail-envoi.ts porteUnMarqueur`), prouvé sur un gabarit accepté.
  4. **Seconde écriture** : sur un refus `filtre`, `etat_non_etaye`, `commercial`, `engagement`, `acte` ou `variable`, le rédacteur est relancé une fois avec les codes des règles refusées (`<regles_refusees>`, balise neutralisée dans le texte de la cliente ; jamais le premier corps) et la consigne `SYSTEME_SECONDE` (valeurs inconnues en marqueur, aucune promesse, aucun état non étayé). Même contrôle, même juge ; un second refus reste un refus. Plafonds et disjoncteur relus avant l'appel ; l'appel compte au plafond et au coût. Compteurs : `redaction_seconde_ecriture`, `redaction_seconde_ecriture_ok`, `redaction_seconde_ecriture_refus_<issue>`, `redaction_seconde_ecriture_apres_<issue de la première>`, `redaction_seconde_ecriture_<plafond|plafond_jour|disjoncteur>` ; `redaction_issue_<x>` porte l'issue finale.
  5. **Point 4, rédactions acceptées sans réponse** : cause lue dans le code, `apprenable` refusait tout gabarit qui affirme un état de commande, même étayé par un fait cité ; `deposer` ne faisait rien naître, la simulation restait sans `A<id>` (`redaction_non_apprise_etat` 5 = `redaction_reponse_sans_modele_non_apprise` 5). Levé : un gabarit « expédiée », « livrée » ou « en préparation » naît au socle « avec commande » avec la condition du registre qui relit cet état à chaque réemploi (`expediee_non_livree`, `commande_livree`, `non_expediee`, `conditionsEtat`, `ficheApprise`) ; il ne renforce jamais un gabarit d'un autre état. Restent jamais appris : « annulée » et « bien reçu » (aucune condition ne les relit), deux états contradictoires. Une correction de l'équipe n'affirme toujours aucun état. Autre cause possible non levée : réglage `modeles_appris_actifs` coupé (la simulation ne porte alors pas le modèle).
  6. **Point 5, `signalement_sans_reponse_exception`** : cause, `traiterSignalement` ne fusionne l'accusé que devant une réponse de fond ; une exception sans code n'en a aucune. Levé en ombre seulement (`core/signalement.ts accuseSeulOmbre`, `jobs/ombre-humain.ts`) : la simulation porte l'accusé T140 à T143 seul quand ni la base ni la voie C n'ont répondu, sous les conditions des fiches (expéditeur authentifié, sans Reply-To différent), hors exclusion dure, dossier Futurlog ouvert et accusé déjà parti. Compteur `ombre_signalement_accuse_seul_ombre`. Le passage réel (`traiterSignalement`, route du jour exception) est inchangé.
  7. **Point 6, voie C après une remise du recours** : `RAISONS_RECOURS_VOIE_C` passe de `hors_catalogue` à `hors_catalogue`, `information_manquante`, `doute`, `plusieurs_demandes`. Les deux fils `moteur_passe/intention_autre_sav_sans_flux` : la voie C y est tentée par le code (étape du moteur) ; leur arrêt vient d'une exclusion comptée (`redaction_exclue_<x>`) que le résumé du rejeu ne donne pas, à relire (`VOIEC-MOTEUR-PASSE-CAUSE`).
- **Reste fermé** : affirmer qu'un remboursement est fait, accordé, refusé, possible, dû (« vous est dû ») ou en cours, ou que la cliente sera remboursée (`remboursementTranche`, issue `engagement`, règle `remboursement_tranche` ; ce que l'équipe vérifie, « vérifie si… », « vérifie votre droit… », ne tranche rien) ; toute promesse (`ENGAGEMENT`) ; tout montant (`montant`) ; avoir commercial, code promo, gratuité, échange, renvoi (`commercial`) ; date ou délai de livraison, y compris autour d'un marqueur (« livrée sous [à personnaliser : délai] ») ; marqueur à libellé chiffré et tout autre crochet (`variable`) ; santé, consigne, automate, rebond, notre adresse, non authentifié, texte masqué, pièce non lue ou d'identité, dossier Futurlog ouvert ; recours `geste_commercial` et `reclamation` ; interrupteurs d'envoi, plafonds d'argent, positions des gestes. Aucune route du jour ne change ; `redaction_envoi` reste fermé.
- **Preuves** : `core/redaction.test.ts` (onze levées, dix-neuf gardes, seconde écriture : appel, codes, plafond, second refus, balise forgée ; état appris ; raisons du recours ; garde d'envoi du marqueur), `core/signalement.test.ts` (`accuseSeulOmbre`), `jobs/ombre-humain.test.ts` (plainte restée en exception jusqu'à la simulation T140, vrai routeur et vrai recours) ; vingt et un mutants tués à la main (dont la garde d’envoi du marqueur rendue muette). Non mesuré : effet au rejeu (`VOIEC-SECONDE-REJEU`).

## Abstention par cause et pièce lue en voie C (`VOIEC-ABSTENTION-1124`, Simon, 2026-11-24, dixième rejeu) : à vérifier par Simon

- **Décisions (verbatim)** : « Il y a trop de blocage qui empêche le service de bien tourner […] le système doit répondre convenablement » ; « même si les réponses sont inventées je t'ai déjà demandé de générer les modèles et on personnalisera plus tard » ; aucune valeur vide (« [à personnaliser : …] », non bloquant en ombre, bloquant à l'envoi réel) ; pas de code promo créé ni offert ; jamais de date de livraison promise.
- **Mesure de départ** (dixième rejeu, 130 fils, 380d402) : vert 7, écart 13, rouge 3, bloqué 43, mis de côté 21, non mesurable 35, non joué 8. Rédactions : `non_couverte` 40 (19 des 43 bloqués), la seconde écriture retombe 7 fois en `non_couverte` et 3 fois en `etat_non_etaye` ; `juge_refus` 4. Mis de côté : 15 sur 21 à l'étape `piece_jointe` (`veto_contradiction` 13, `veto_type` 11, `veto_defaut` 4).
- **A1, l'abstention n'est plus une issue ordinaire** (`core/redaction.ts`) : le rédacteur écrit toujours un modèle ; ce qu'il ne sait pas devient un modèle à marqueurs (ce qui a été compris, ce que l'équipe vérifie, le fond en « [à personnaliser : …] », forme exacte et libellé en lettres) ; abstention permise pour la santé et le message vide ou sans sens seulement. `non_couverte` entre dans `ISSUES_SECONDE_ECRITURE`, avec sa propre consigne (`SYSTEME_MARQUEURS`), sauf abstention permise. Un modèle écrit en confiance « moyenne » n'est plus jeté : contrôles du code et juge (qui ne peut que refuser) ; « basse » reste une abstention.
- **A2, raison d'abstention** : champ `raison_abstention` du JSON (requis dans le schéma envoyé, absent toléré à la lecture), ramené par le code à `sante`, `message_sans_sens`, `faits_insuffisants`, `demande_multiple`, `autre` (`sans_raison`, `confiance_basse`, `corps_vide` posés par le code) ; stocké dans `redactions.regles` de la ligne `non_couverte` (aucune migration), compté `redaction_abstention_<raison>` à chaque appel.
- **A3, `etat_non_etaye` et `juge_refus`** : lu dans le code, le refus d'état tient à une liste de mots (« expédiée », « envoyée », « livrée », « reçu »…) qu'aucun fait cité n'étaye ; une consigne plus nette suffit : elle nomme les mots interdits sans fait cité, demande « la pièce jointe à votre message » plutôt que « envoyée », et toute règle de la boutique en marqueur (critère `affirmation_non_etayee` du juge, inchangé). Le refus porte désormais sa classe (`etat_expedie`, `etat_livre`, `etat_annule`, `etat_preparation`, `etat_recu`), relayée à la seconde écriture ; le juge qui refuse est compté par code (`redaction_juge_refus_<code>`). Critères du juge inchangés ; sans données du rejeu, la cause des 4 refus du juge reste à lire (`VOIEC-ABSTENTION-REJEU`).
- **A4, modèle à marqueurs** : `apprenable` et la naissance acceptaient un gabarit à marqueurs comme tout autre, né `actif` et réemployé par le moteur. Décidé : la réponse simulée compte (la simulation porte `A<id>`), mais tout gabarit qui porte un marqueur, et tout accusé de pièce, naît `appris` (inactif, jamais lu par `fichesApprises`) : il ne peut pas partir en réel, et son réemploi gonflerait la mesure d'une réponse inenvoyable (règle simple : tout marqueur plutôt qu'un seuil, la porte d'envoi le refusant dès un seul). Classe propre au dédoublonnage et au plafond (un gabarit actif ne renforce jamais un inactif). Garde d'envoi existante rejouée sur un gabarit né de la seconde écriture à marqueurs (`refuserAPersonnaliser`, `construireMimeEnvoi`).
- **B1, pièce lue** (`core/exclusions-dures.ts pieceLueAccusable`, `core/redaction.ts`, `jobs/passage.ts`) : pièce non demandée LUE fermée par un veto de contradiction, de type ou de défaut, relue positivement (lecture complète, aucune consigne, aucune pièce d'identité, aucune image en ligne lourde non lue, veto relu par le code) : en ombre seulement (constat du recours demandé), le fil entre dans la chaîne (`classe`) ; le recours et la base restent fermés par l'exclusion dure ; la voie C relit les faits du texte seul, lève `pieces_rattachees` pour elle seule (`redaction_levee_piece_lue_<veto>`), reçoit le fait `piece_recue` qui permet « nous avons bien reçu votre photo » s'il est cité. Restent fermées : pièce non lue (taille, format, PDF long, refus), pièce d'identité, consigne lue, santé. Route du jour inchangée, aucun interrupteur touché.
- **B2, mesure** : le verdict `mis_de_cote` vient de `simulations.exclusion_dure`, écrite par `jobs/ombre-humain.ts` pour toute exception du routeur, même quand la voie C avait répondu (la ligne portait alors `modele_brow_x` et une exclusion dure, ce que le CHECK `simulations_exclusion_dure` refuse). Corrigé : l'exclusion dure n'est écrite que sur une simulation restée en exception. Définition du verdict inchangée.
- **Preuves** : `core/redaction-abstention.test.ts` (fichier neuf, 19 tests : seconde à marqueurs, abstentions permises, classes d'état, juge compté, naissance inactive et classes, quatre pièces levées par le vrai routeur, six gardées), `core/redaction.test.ts` (adapté), `jobs/ombre-humain.test.ts` (+2 : photo du produit jusqu'à la simulation A1 sans exclusion dure, pièce d'identité gardée) ; dix mutants tués à la main, un équivalent (veto relu par le code, défense gardée). Non rejoué sur base ni au rejeu (`VOIEC-ABSTENTION-BASE`, `VOIEC-ABSTENTION-REJEU`).

## Normalisation et ouvertures de la voie C (`VOIEC-OUVERTURES-1124`, Simon, 2026-11-24, onzième rejeu) : à vérifier par Simon

- **Décisions (verbatim)** : « Il y a trop de blocage qui empêche le service de bien tourner […] le système doit répondre convenablement » ; « même si les réponses sont inventées je t'ai déjà demandé de générer les modèles et on personnalisera plus tard » ; valeur inconnue = « [à personnaliser : …] », non bloquant en ombre, bloquant à l'envoi réel ; pas de code promo, jamais de date de livraison promise.
- **Mesure de départ** (onzième rejeu, 130 fils, bf5e11d) : vert 6, écart 32, rouge 3, bloqué 29, mis de côté 15, non mesurable 37, non joué 8. Issues des 122 rédactions : ok 77, `acte` 9, `filtre:variable` 8, `variable` 2, `juge_refus` 8, `filtre:fuite` 3 (+1 avec `date_delai`), `filtre:montant` 2. Bloqués : 12 sans rédaction, 17 rédigés puis refusés.
- **Point 1, `variable`** (`core/redaction.ts normaliserRedaction`, appelée par `rediger` seul ; `controlerRedaction` et donc la correction de l'équipe restent stricts) : tout crochet devient un marqueur de la forme exacte de `core/a-personnaliser.ts` ; libellé : préfixe « à personnaliser » ou « valeur fictive » retiré (accent, majuscule, espace insécable ou absente avant les deux-points), lettres, espaces, apostrophes et tirets seulement, 60 caractères au plus coupés au mot, vide = « valeur » ; toute donnée lue dans le crochet brut (barrière de fuite `core/leak-check.ts` avec les noms connus, e-mail, lien) fait du libellé entier « valeur », car le libellé est retiré avant les filtres `fuite`, `nom_client`, `email` et `adresse` (cela ferme aussi un marqueur exact qui portait un nom). « € », « euros » ou « % » collés au marqueur y sont absorbés (aucun chiffre). Salutation doublée en tête (« Bonjour {prenom}, ») retirée, première lettre remise en capitale. Restent refusés : `{prenom}` ailleurs, accolade inconnue, `{commande}` sans commande ancrée (le jeu d'injection, `core/redaction-injection.test.ts`, les fait écrire par un rédacteur obéissant), crochet ouvert, montant chiffré. Le marqueur normalisé reste bloquant à l'envoi réel (`porteUnMarqueur`, `refuserAPersonnaliser`, `construireMimeEnvoi`) et fait naître le modèle inactif (`naitInactif`). Compteurs `redaction_normalisation_<marqueur|marqueur_donnee|devise_marqueur|salutation_doublee>`.
- **Point 2, `acte`** : un seul « ? » sous `information` → `question_precision` ; aucun « ? » sous `question_precision` → `information` (compté `redaction_normalisation_acte_<acte>`). Deux « ? » ou plus, `orientation` contredite : refusés. L'acte relu est celui de la ligne `redactions`, du modèle né et de sa fiche (rôle `question` : le moteur ne la propose que sans n°, `aucun_numero` ; la conversation refuse deux questions, `deux_questions`). Suite : `VOIEC-ACTE-QUESTION-FERMEE`.
- **Point 3** : `montant` refuse tout symbole monétaire, « euros », « centimes », nombre décimal, pourcentage (`core/filtre-texte-ia.ts MONTANT`) ; gardé, même pour un montant cité par la cliente : la seconde écriture reçoit le code `montant` et une consigne qui le remplace par « [à personnaliser : montant] ». `fuite` garde l'identité d'une personne (barrière de `core/leak-check.ts` : deux mots capitalisés de suite hors mots ordinaires, ligne de capitales, nom après une formule, e-mail, téléphone, IBAN, code postal, adresse, n° de suivi ou de commande) ; un nom de gamme en capitales (« Brow Lift ») y tombe aussi, mais les textes de Brow.X n'en portent presque pas et un gabarit réutilisable ne doit pas en porter : fermée, consigne de seconde écriture (aucun nom propre, « le produit » ou un marqueur).
- **Point 4, cause de chaque motif sans rédaction** (reproduite par le vrai routeur, constat du recours posé) :
  - `moteur_passe/intention_autre_sav_sans_flux` (2, suite `VOIEC-MOTEUR-PASSE-CAUSE`) : A `autre_sav` et B `hors_perimetre` mènent à la reprise ; sur le chemin du moteur, `exclusionRedaction` exigeait A = B (`divergence_ab`). **Ouvert** : l'intention des faits suffit si elle est celle de A ou de B, sur tous les chemins (levée `divergence_reprise` hors relecture, `divergence_relue` sur une relecture comme avant) ; A et B tous deux autres : fermé.
  - `recours_equipe/intention_autre_sav_sans_flux` (1) : raison hors `RAISONS_RECOURS_VOIE_C`. **Ouvert** pour `geste_commercial`, levée `geste_commercial` (l'accusé ne peut rien offrir : `commercial`, `offert`, `geste`, juge) ; `reclamation` fermée.
  - `classification/classification_absente` (1) : `preparerRedaction` ne relisait pas ce motif, puis `classifieur`. **Ouvert** quand une lecture reste : relue seule, elle porte l'intention (`classification_partielle`) ; deux lectures nulles : aucune intention, fermé.
  - `classification/langue_non_concordante` (1) : `relireLectures` ne relit qu'une lecture par intention ; A (langue discordante) et B de même intention : B jamais relu, sans faits. **Ouvert** : relecture rejouée B d'abord (aussi derrière une pièce, motif du texte), levée `langue_relue_b`. `relireLectures` (partagé avec le recours) inchangé.
  - `classification/divergence_ab` (1) : relu lecture par lecture ; quand chaque lecture seule rend un modèle, aucun fait n'existe. Fermé, suite `VOIEC-RELECTURE-MODELE`.
  - `passage/formulaire_non_conforme` (2) : décidé dans `jobs/passage.ts` avant toute lecture, sans entrée ni A ni B. Fermé, suite `VOIEC-FORMULAIRE-NON-CONFORME`.
  - `lecture_deterministe/langue_non_confirmee` (1) : porte du détecteur au premier routage, avant A et B ; toute relecture la repasse. Fermé, suite `VOIEC-LANGUE-NON-CONFIRMEE`.
  - `reponse_apres_modele` (1) : le service vient de répondre (décidé au premier routage ; `rang` fermerait aussi). Fermé : jamais deux messages.
  - `recours_action` avec signal (2) : une action préparée attend l'équipe ; un accusé pourrait la devancer. Fermé.
- **Point 5, pièces** : `pieceLueAccusable` exige le motif de la pièce non demandée, la sous-raison `veto_contradiction|type|defaut`, aucune pièce demandée, une lecture complète, aucune consigne ni pièce d'identité, aucune image en ligne lourde non lue, le veto relu par le code. Texte en exception, recours posé : la lecture est celle de `vetoPieceSansCode`, qui ne rend que non lue, consigne, type, défaut ou contradiction ; la pièce lue neutre (`pieceLueSansObjet`) et les trois vetos sont déjà ouverts. Restent fermés : non lue (`non_lue_*`, `non_tentee_*`), consigne, pièce d'identité ; `veto_redondante` et `veto_code` naissent quand le texte mène à un modèle (aucun fait, `VOIEC-PIECE-TEXTE-MODELE`). Une pièce levée dont la rédaction échoue reste écrite `pieces_rattachees` (« mis de côté ») : `VOIEC-PIECE-MIS-DE-COTE-MESURE`.
- **Reste fermé** : santé, non authentifié, automate, rebond, notre adresse, consigne, texte masqué, pièce non lue ou d'identité, dossier Futurlog ouvert, `fil_humain` en réel, interrupteurs d'envoi, plafonds d'argent, positions des gestes. Aucune route du jour ne change ; `redaction_envoi` reste fermé ; aucun fichier de `jobs/` ni du routeur touché.
- **Preuves** : `core/redaction-ouvertures.test.ts` (fichier neuf, 24 tests : huit formes de marqueur levées et bloquantes à l'envoi, libellé, nom, adresse, e-mail, lien et n° devenus « valeur », devise, salutation et gardes, bout en bout sans seconde écriture ; acte relu jusqu'au modèle né et à sa fiche, gardes ; consigne `montant` et seconde écriture, `fuite` gardée ; quatre ouvertures par le vrai routeur, fermetures `reclamation`, `recours_action`, deux lectures nulles, santé) ; `core/redaction.test.ts` et `jobs/parcours/redaction.test.ts` adaptés ; quinze mutants tués (normalisation, acte, donnée du libellé, lien, salutation, devise, divergence et son compteur, classification partielle, relecture B et sa levée, motif relu, geste commercial et sa levée, consigne montant). Non rejoué sur base ni au rejeu (`VOIEC-OUVERTURES-BASE`, `VOIEC-OUVERTURES-REJEU`).

## Plafond des modèles appris, brouillons regroupés et activation après personnalisation (`VOIEC-APPRIS-PLAFOND-1124`, Simon, 2026-11-24, douzième rejeu) : à vérifier par Simon

- **Décisions (verbatim)** : « il faut lever les plafonds » ; « pour la prod jusqu'au système livré on doit pas être limité » ; « même si les réponses sont inventées je t'ai déjà demandé de générer les modèles et on personnalisera plus tard ».
- **Mesure de départ** (douzième rejeu, 130 fils, 96bd8fd) : vert 6, écart 31, rouge 3, bloqué 30, mis de côté 15, non mesurable 37 ; `redaction_naissance_plafond` 25, `redaction_reponse_sans_modele_plafond` 25, `redaction_naissance_inactive_marqueur` 78 ; 15 fils bloqués avaient une rédaction acceptée tombée au plafond (`modeles_appris_max`, défaut 20).
- **Point 1, plafond** (`core/redaction.ts deciderNaissance`, `store/redactions.ts deposerRedaction`) : au plafond de sa classe, le gabarit accepté n'est plus perdu. Il renforce le modèle NON COUPÉ le plus proche de la même classe (même intention, même socle, même état affirmé, même activité : actif ou `appris`), naissance `renforcer_plafond` (compteur `redaction_naissance_renforcer_plafond`, `occurrences` + 1) ; la simulation porte son code `A<id>` (`redaction_reponse_simulee`). Départage : Jaccard, puis le plus écrit, puis le plus petit id. Pourquoi : même socle et même état = mêmes conditions relues par le moteur, donc le texte rendu reste vrai pour le dossier ; le nombre de modèles à personnaliser reste borné. Un modèle coupé n'est jamais choisi. Sans candidat de la même classe (autre socle ou autre état) : `plafond`, rien n'est simulé. Un modèle `appris` (inactif) qui porte la réponse reste une simulation : rien ne part (ombre). Aucune migration (`redactions_naissance` admet `[a-z_]{1,30}`).
  - **Correction de Simon, 2026-11-24** (« ce qu'on veut c'est que le modèle auquel cas soit généré ») : sans modèle non coupé de la même classe, le plafond ne ferme plus rien, le modèle est CRÉÉ (`creer`). `deciderNaissance` ne rend plus `plafond` ; le plafond ne sert qu'à regrouper les gabarits d'une même classe.
- **Point 2, brouillons à marqueurs** : deux gabarits « proches » se renforcent par même empreinte ou Jaccard ≥ 0,8 sur les mots du gabarit plié (salutation et variables retirées). Les mots du libellé de chaque marqueur y comptaient : deux brouillons identiques sauf « durée totale de la formation en centre » contre « nombre de jours » tombaient à 0,62 et naissaient séparés, et les mots fixes « à personnaliser » rapprochaient deux brouillons sans rapport. **Amélioré** : chaque marqueur devient un seul jeton (`motsDuGabarit`, libellé neutralisé) ; ce qui compte est le texte écrit autour, celui que l'équipe personnalise. Un gabarit sans marqueur garde son empreinte (valeur figée relue sur 96bd8fd). Limite : deux brouillons de même phrase et de libellés de sens différent (« délai de livraison » contre « délai de fabrication ») se regroupent ; l'équipe les distingue en personnalisant.
- **Point 3, activation après correction** (`core/redaction.ts etatApresCorrection`, `store/redactions.ts corrigerAppris`, qui rend désormais l'état final) : une correction acceptée qui ne laisse aucun marqueur (garde large de l'envoi, `porteUnMarqueur`) fait passer un modèle né inactif à cause de ses seuls marqueurs à `actif`, essayé en observation comme une naissance ordinaire ; `redaction_envoi` reste l'interrupteur de l'envoi, non touché. Un marqueur restant le laisse `appris` ; un actif corrigé avec un marqueur redevient `appris`. Activer peut dépasser le plafond des actifs : le plafond borne les naissances, pas le travail de l'équipe.
- **Accusé de pièce né inactif** : ne suit PAS la règle (choix le plus prudent) ; il reste `appris` même corrigé. Raison : aucune condition du moteur ne relit la présence d'une pièce. Trace : une rédaction liée au modèle qui a cité `piece_recue` (le contrôle n'admet l'accusé qu'avec ce fait cité), ou un accusé de pièce lu dans le texte d'avant ou le nouveau texte (`accuseDePiece`, même expression que le contrôle). « Nous avons bien reçu votre photo » est déjà refusé à la correction (`etat_recu`). L'équipe peut le couper.
- **Écran** (`/modeles`, section « Appris par le service ») : chaque ligne dit son état en une phrase (`application/lib/modeles-appris-etat.ts`) : essayé en observation, rien ne part ; pas encore essayé, il le sera dès qu'aucune case ne restera ; né d'un message avec une pièce jointe, il reste à l'écart (lu avant les cases : `listerAppris` rend `pieceNee`, trace en base ou accusé dans le texte). Après « Corriger », le retour dit où lire l'état. Limite : le retour ne nomme pas l'état du modèle corrigé (il faudrait toucher `app/(app)/modeles/commandes-appris.ts`, hors de ce lot).
- **Reste fermé** : santé, non authentifié, automate, rebond, notre adresse, consigne, texte masqué, pièce non lue ou d'identité, interrupteurs d'envoi, plafonds d'argent ; le marqueur reste bloquant à l'envoi réel ; route du jour inchangée.
- **Preuves** : `core/redaction-appris-plafond.test.ts` (fichier neuf, 15 tests), `core/redaction.test.ts` et `core/redaction-abstention.test.ts` adaptés, `store/migration-0062.test.ts` (dépôt au plafond et correction sur base jetable, trace de pièce par le vrai dépôt), `jobs/parcours/redaction.test.ts` (5c au plafond, 5g à 5i brouillon né inactif, renforcé au plafond, corrigé puis choisi par le moteur), `application/lib/modeles-appris.spec.ts` ; dix-sept mutants tués.

## Seconde écriture après un refus « réponse partielle » du juge (`VOIEC-JUGE-PARTIE-1126`, 2026-11-26, treizième rejeu) : à vérifier par Simon

- Constat (ref13) : 8 rédactions refusées par le juge, dont 7 avec le seul code `repond_partie` ; 7 refus sur les mots commerciaux malgré la seconde écriture, dont la consigne ne disait rien de ces codes.
- Décision : un refus du juge qui ne porte que `repond_partie` (`JUGE_SECONDE_ECRITURE`, `core/redaction.ts`) relance une seconde écriture, une seule fois, sous les mêmes plafonds ; le rédacteur reçoit les codes, jamais le premier corps ; le juge relit et un second refus reste un refus. Affirmation non étayée, hors périmètre et consigne suivie ne relancent jamais.
- Consigne de seconde écriture : ligne ajoutée pour `commercial`, `offert`, `geste`, `avoir` (mots à ne pas écrire hors d'un marqueur). Aucune garde de code n'est assouplie : `COMMERCIAL_VOIE_C` et le filtre partagé sont inchangés.
- Portée : ombre seulement ; `redaction_envoi` et les interrupteurs restent fermés.

## Suivi d'une commande indiquée livrée (`SUIVI-LIVRE-1126`, 2026-11-26) : à vérifier par Simon

- Constat : au rejeu de 130 fils réels, 5 s'arrêtent à `suivi_90_ambigu` (suivi demandé, commande à l'état 90) ; l'équipe y répond chaque fois la même chose : le colis est indiqué livré par le transporteur, voici le lien de suivi pour vérifier.
- Décision : modèle T150 `templates/client-colis-indique-livre.fr.md`, texte tranché par délégation (H9), modifiable par l'équipe : « Après vérification, votre commande {numero_commande} est indiquée comme livrée par le transporteur. Vous pouvez consulter le détail de la livraison avec ce lien : {lien_suivi} », puis « Si vous ne retrouvez pas votre colis, répondez simplement à ce message et nous regarderons cela avec vous. » Aucune date, aucun délai, aucune promesse.
- Code : T150, code du routeur (comme T19 à T22 et T66, hors `CODES_NOUVEAUX`). Plage T150 à T159 : une dizaine par lot (T110 argent, T120 questions produit, T140 signalements) ; T87 à T90, T97 et T117 à T139 restent réservés.
- Conditions (`core/route.ts`, état 90) : intention `suivi_colis` seulement ; commande et tous les colis à 90 ; identité voie 1, 2 ou 3 ; lien conforme ; ni remboursement, ni retour, ni article remboursé ; aucun mot de non-réception, d'argent, de signalement, aucune urgence R9 ; chaque mot dans le vocabulaire fermé `VOCABULAIRE_T150` (sans négation ni réception : la sonde du lot montrait « je ne trouve pas mon colis », « il n'est pas dans ma boîte aux lettres », « mon colis a disparu » servis sans lui). Sinon `suivi_90_ambigu`, inchangé. `point_relais` à 90 et `livre_non_recu` ne changent pas.
- Régime : ombre seule. Route du jour toujours l'exception (`MODELES_OMBRE_SEULE`), quel que soit `brouillons_ouverts` (dont l'absence ouvre tout) ; aucun réglage d'administration modifié, aucune migration (la base ne contrôle que la forme du code, 0043). L'ouverture est une décision de Simon après mesure au rejeu. À l'envoi, l'exécuteur relit état, colis et lien (`suiviPermis`, `jobs/actions.ts`) et Shopify (`commande_deja_traitee`).
- Suites : `SUIVI-LIVRE-PORTE` : la fermeture en code est un écart à H13 (« plus aucune fermeture en dur », `MESSAGES_OMBRE_SEULE` retiré au lot V4) ; T150 n'entre pas dans `brouillons_ouverts` parce que la clé absente ouvre tous les brouillons, ni seulement dans `flux_1`, dont le mode peut être l'envoi. À trancher par Simon : un flux propre dont la clé de mode absente vaut l'ombre (patron des flux du 2026-11-23), ou une position propre comme T66 (`reponse_reclamation_en_cours`). `SUIVI-LIVRE-REJEU` : mesurer T150 sur les 5 fils du rejeu ; les 3 scénarios de référence à 90 (r075, r076, r107) n'ont pas de lien de suivi et r075, r076 disent la non-réception et l'argent : ils restent `suivi_90_ambigu`. Une signature au nom inconnu sans formule de politesse ferme aussi la porte (vocabulaire fermé).

## Boucle d'auto-correction et lecture de la base par la voie C (`REJEU-AUTOCORRECTION-1126`, `VOIEC-LIT-LA-BASE-1126`, 2026-11-26) : à vérifier par Simon

- Constat : trois tours de correction puis rejeu donnent 10, puis 13 verts sur 130 fils de mesure (ref17, ref20). Sur 37 écarts et rouges servis par un modèle appris en ref20, 34 sont des textes à marqueur « [à personnaliser : …] » ; les libellés nomment une règle de boutique que l'équipe énonce dans sa réponse. Le correcteur n'écrivait aucune fiche (0 règle sur trois tours) et la voie C ne lisait pas la base.
- Décision 1 (`8830235`) : la mesure et le correcteur lisent le texte écrit pour l'étape (`gabaritEcrit`), plus celui du modèle auquel le plafond la rattache ; le moteur voit le texte de chaque modèle appris (`descriptionApprise`) ; le correcteur écrit en clair la règle que l'équipe énonce, le marqueur restant réservé à l'issue d'un acte, un montant, une date, un délai.
- Décision 2 (`24fcfe8`) : le rédacteur et le juge de la voie C reçoivent les fiches générales de la base (bloc mis en cache, `fichesGeneralesConnues`), et écrivent en clair ce qu'une fiche donne ; le correcteur choisit d'abord la règle (fiche), le gabarit sinon. Aucune garde de code n'est assouplie : filtre, santé, commercial, état non étayé et juge sont inchangés ; une règle chiffrée (montant, délai) reste un marqueur.
- Portée : ombre seulement ; aucun interrupteur d'envoi touché. Le comparateur n'est pas modifié (« pas de triche »).
- Mesure : la correction depuis ref20 crée 3 fiches (0 avant). Le rejeu ref21 n'est pas mesuré : le plafond mensuel d'IA de la base jetable (80 $) a coupé la chaîne dès le deuxième tour. Seul indice, sans IA : sur les 26 étapes du tour valide, 5 rédactions passent du marqueur au texte en clair, aucune dans l'autre sens.
- Limites : 47 fils non mesurables (fait masqué à la date) et 13 fermés exprès (pièce jointe, santé) ne passeront pas au vert par des modèles ; un fil où l'équipe a fait un acte non plus.
- À trancher par Simon : valeur du plafond mensuel d'IA de la base jetable ; plafond de 20 modèles par sujet, qui rattache encore 9 gabarits corrigés à un modèle voisin.

## Second tri (classifieur B) sur Haiku (`TRI-B-HAIKU-1129`, 2026-11-29) : à vérifier par Simon

- Décision (Simon : « haiku 100 % suffisant pour ce genre de travail »). Mesure : `docs/preuves/validation-flux-2026-11-29.json`, 43 scénarios ; tout Haiku 42, 43 et 43 sur 43, second tri en Sonnet 42 et 42 sur 43.
- Code : `core/classifieurs.ts`, `MODELE_TRI_B = MODELE_A`, utilisé par `classifieurB` (4e paramètre facultatif `modele`, que `scripts/valider-flux.ts --modele-b` utilise à la place d'une enveloppe de client ; défaut `MODELE_TRI_B`). `MODELE_B` reste `claude-sonnet-5-5` et reste le modèle du moteur, du recours, de la suite, de la rédaction, du juge, du comparateur, des pièces, de la recherche et de la correction.
- Coûts : `store/appels-ia.ts` chiffre `tri_B` en Haiku pour les passages clos après le changement ; le classifieur de suite garde Sonnet (`MODELE_SUITE_COUTS`) ainsi que la borne haute des passages d'avant le détail des jetons. `appelsManquants` rapproche `tri_B` sans le modèle : sans cela, chaque passage d'avant (ligne écrite en Sonnet) aurait été chiffré une seconde fois en Haiku.
- Limite connue, non corrigée : les comptes d'un passage (`jetons_B_*`) ne portent pas le modèle. Un passage d'avant la table `appels_ia` (sans ligne) serait relu en Haiku par `lignesHistoriques` (`store/appels-ia.ts`, via `appelsDesComptes`). `coutDesComptes` (`eval/classify-run.ts`), qui sert `scripts/mesure-ombre.ts` et la mesure d'ombre, chiffre B en Sonnet : exact avant le 2026-11-29, majorant après. Correction proposée : écrire dans les comptes un marqueur de modèle de B (`modele_B_haiku: 1`) au passage, et le lire dans ces deux endroits ; sans lui, toute date de bascule serait un réglage de plus à tenir.
- Ce que la bascule change pour la sûreté : A et B sont désormais le même modèle (prompts et ordre des intentions différents) ; l'accord de A et B mesure moins l'indépendance de deux modèles. Aucune règle du routeur ne change.

## Décisions de la réunion Brow.X (2026-11-30) : à vérifier par Simon

Décisions du client, prises en réunion le 2026-11-30, qui priment sur les règles antérieures citées dans le code et les documents. Trois changements de règles, en routage et en modèles ; aucune règle d'argent, aucun interrupteur d'envoi, aucun calendrier de passage touché.

- **Flux 4, livré non reçu** : (a) Mondial Relay (`MRE*`) n'est plus une exception, il suit T7 avec l'attestation générique (« à utiliser pour tous les transporteurs, exception GLS / DPD ») ; (b) DPD (`DPD_*`, `DPC_*`) n'est plus une exception, le formulaire est confirmé (identique à `attestation-non-reception-dpd.pdf`) ; (c) plusieurs colis suivent T7 quand tous sont à 90 et qu'un seul code transporteur connu les porte (`carrierCode` est le code commun à tous les colis, vide sinon), les états mêlés, le code inconnu ou absent et plusieurs transporteurs restent à l'équipe ; (d) une demande de remboursement écrite suit la procédure, le remboursement reste validé par une personne. Motifs supprimés : `livre_non_recu_mondial_relay`, `attestation_dpd_incomplete`, `livre_non_recu_remboursement_demande` (libellés gardés pour les décisions en base). Lecture des pièces : Mondial Relay attend la générique (`formulaireAttendu`).
- **Flux 3, erreur de produit** : T4 joint deux attestations, `attestation-non-detention-produits.pdf` (inchangée) et `attestation-non-conformite-commande.pdf` (sans « Modèle à valider par Brow.X », empreinte mise à jour), Simon ayant confirmé « les deux ». Le texte de T4 ne change que la phrase qui nomme la pièce. Complétude de la lecture inchangée : photo du produit et étiquette lisible, aucune attestation exigée.
- **Flux 1, lien de suivi** : T1 (colisée) et T2 (réclamation) ajoutent « Vous pouvez suivre son évolution ici : {lien_suivi}. » quand le lien de Futurlog est conforme (`lienSuiviConforme`) ; sans lien conforme, le message part comme avant. Aucune date promise. La lecture des pages de statut des transporteurs n'est pas construite (lot séparé).
- Limites nommées : voir `tasks/todo.md`, REUNION-BROWX-1130.

## Relance des réclamations Futurlog (décision de Brow.X du 2026-11-30, remplace H10 c) : à vérifier par Simon

Décision du client, en réunion le 2026-11-30 : « Il suit la procédure et renvoie des tickets à Futurlog : relance tous les 4 jours, autant de fois que nécessaire. » Elle remplace H10 (c) (« aucune relance ni aucun délai vers Futurlog ») partout où il était en vigueur.

- **Règle** (`core/relance-futurlog.ts`, pure) : un ticket F1, F2 ou F3 ouvert par le service (`cree`, n° Futurlog connu) est relancé quand le dernier envoi du service sur ce ticket (création, puis dernière relance) date d'au moins `delai_relance_futurlog_jours` jours calendaires de Paris (4 par défaut : lundi, puis vendredi ; l'heure du créneau ne décale rien) et que Futurlog n'a pas répondu depuis (e-mail de Futurlog sur ce n° hors accusé `recue`, ou dernier message du portail écrit par Futurlog). Jamais : relances coupées (`relance_futurlog_active`), dossier clos, réclamation réglée, fil repris ou conversation gelée, relance précédente d'issue inconnue ou refusée, samedi (le dimanche soir relance), source illisible (Gmail lu en partie, ou ligne du portail non relevée à ce passage ou détail en retard : aucune relance, comptée `relances_futurlog_source_illisible`).
- **Plafond** : au plus `relance_futurlog_max` relances (10 par défaut) depuis la dernière réponse de Futurlog ; au-delà, exception `relance_futurlog_sans_reponse` (une par épisode) et plus aucun appel. Choix par délégation : « autant de fois que nécessaire » reste borné par ce plafond de sûreté, réglable de 1 à 30 par l'administration.
- **Après une réponse de Futurlog** : aucune relance (le texte dirait « nous n'avons pas encore eu de retour ») ; la réponse va à l'équipe comme avant (exception `mail_futurlog_a_lire`). Choix par délégation, à confirmer par Brow.X : la cadence ne reprend pas d'elle-même après une réponse.
- **Modèles** : F8 (neuf, `templates/futurlog-ticket-reclamation-relance.md`, ton de F4 et F5, n° de commande, n° de suivi relu dans Futurlog au moment de la relance, n° de ticket ; rien d'inventé), F4 et F5 inchangés dans leur texte.
- **Exécution** (`jobs/actions.ts` relancerFuturlog, appelé par le passage après les gestes) : relance réservée en base avant l'appel (`relances_futurlog`, migration 0076, unique par ticket, piste et rang ; verrou du ticket, faits relus), issue ambiguë jamais rejouée (exception urgente), refus sûr rendu à l'équipe, une relance `prevu` d'un passage interrompu devient `ambigu`. Réelle seulement sous un passage en envoi avec `envoi_actif`, le flux du ticket en envoi, disjoncteur fermé et flux en marche ; sinon simulée (ligne écrite, aucun appel). Interrupteur d'arrêt : rien.
- **Réglages** (administration seule, dans les deux sens, journalisés) : `relance_futurlog_active` (oui par défaut), `delai_relance_futurlog_jours` (4), `relance_futurlog_max` (10).
- **Écran** : sous chaque réclamation ouverte de la page d'une demande, « Relancée N fois, dernière relance le …, prochaine le … », ou la simulation, ou la raison de l'arrêt.
- Limites nommées : `tasks/todo.md`, RELANCE-FUTURLOG-1130.

## Départage de la non-réception (mandat de Simon du 2026-12-01 : « adaptes règles et garde bloquante ») : à valider par Simon

Décision prise par délégation, pour que la route ne tombe plus en exception quand le classifieur réel (Haiku 5.5) lit légèrement autrement un message de non-réception évident, sans changer la décision de Brow.X du 2026-11-30 (« il suit la procédure », y compris avec une demande de remboursement). (1) Divergence A ≠ B entre `livre_non_recu` et `suivi_colis`, `point_relais` ou `autre_sav`, même sous-type lu, avec le lexique du code qui confirme la non-réception : la lecture retenue est `livre_non_recu`, les vetos et gardes du flux 4 restent entiers (`core/route.ts`, trace `non_reception_departagee`) ; sans confirmation lexicale la divergence reste à l'équipe. (2) Non-réception sans aucun n°, premier message d'un fil neuf, mot de non-réception présent : l'e-mail A (T6) part que `precision_requise` vaille `numero_commande` ou null (r028). (3) Invite des classifieurs : une non-réception avec demande de remboursement reste `livre_non_recu`. Les tests qui protégeaient l'ancienne divergence (`core/route-flux4-gardes.test.ts`, `core/recours-relecture.test.ts`) utilisent désormais un message sans mot de non-réception. Garde-fous inchangés : aucun envoi ouvert, tout passe par l'ombre.

### Suite du départage (2026-12-01, mesure de trois tirages avec les vrais modèles) : à valider par Simon

(4) **Les faits de la commande tranchent entre `suivi_colis` et `livre_non_recu`, jamais le classifieur seul** (r027 régressait 3 sur 3 : « n'est toujours pas arrivée », colis non livré, lu `livre_non_recu` par A après la précision de l'invite). Commande lue (`etatRelu`), tous les colis à 90 : `livre_non_recu` (divergence A ≠ B sur cette paire, et A = B `suivi_colis` avec mot de non-réception : 8 cas de `suivi_90_ambigu` en production, flux 4 ; sans mot de non-réception, T150 garde sa route) ; sinon `suivi_colis` (flux 1), y compris A = B `livre_non_recu` quand le message n'écrit pas « livré » (une cliente qui écrit « livré » contre une commande non livrée garde les motifs d'avant). Sans commande lue : le lexique de non-réception départage, sans lui la divergence reste à l'équipe. Hors fil en attente, hors T9 (C11). Pour `autre_sav` et `point_relais`, le départage lexical exige aussi que la commande lue soit livrée. Traces : `livre_non_recu_par_les_faits`, `suivi_par_les_faits`. (5) **Signal `evenement_transporteur` sur T7** : il ne bloque que si le lexique déterministe le confirme (avis de passage, instance, bureau de poste, retour à l'expéditeur, point relais) ; un signal des seuls modèles est ignoré et tracé `signal_evenement_modele_seul` (« indiquée livrée par Mondial Relay ou DPD » le levait, 6 cas en production). (6) **r028** : A et B départagés `livre_non_recu` sans commande ni n° : manques lus comme pour A = B `livre_non_recu` (T6 sauf deux manques différents ou un manque autre que le n° chez les deux). (7) Invite : « pas encore arrivé » sans « livré » est un suivi ; nommer le transporteur n'est pas un événement. (8) **r073 non modifié** : `ecart_numero_schema_code` (A et B ne rendent aucun n° à 5 chiffres alors que le code en retient un) est l'écart prudent de la décision du 2026-11-22 (test IA-1 D « inchangé ») ; le relâcher est une décision de Simon.

### Rétractation ou annulation : les faits de la commande tranchent (2026-12-01, mandat de Simon, après mesure des vrais modèles) : à valider par Simon

Décision prise par délégation, même principe que le suivi et la non-réception. Mesure : r120 (« plus besoin », colis livré) lu `annulation` par B une fois sur trois, divergence, exception. (9) **La commande lue tranche entre `retractation` et `annulation`** : tous les colis à 90 : `retractation` (flux 2, tous ses vetos et gardes entiers) ; commande pas encore expédiée (état 1, 25 ou 30, tous les colis) : `annulation` (route d'avant, gestes « à confirmer » inchangés, aucune règle d'argent changée). Pour A ≠ B sur cette paire (même sous-type lu) et pour A = B contraire aux faits (sans sous-type lu). Traces `retractation_par_les_faits`, `annulation_par_les_faits`. Hors fil en attente, hors T9 ; sans commande lue, comportement d'avant. (10) **Gardes ajoutées** : une rétractation retenue exige que le message ne dise pas la non-réception, que l'argent ne soit pas demandé (lexique `remboursement`) et que la catégorie du formulaire admette la lecture (sans quoi la divergence reste, ou la lecture A = B d'avant). (11) **En route (40, 55, 60, 70), aucun fait ne tranche** : l'annulation d'une commande déjà expédiée a une sortie voulue, T13 (« trop tard », modèle de Brow.X), que la bascule remplacerait par l'exception de la rétractation ; la divergence A ≠ B y reste comme avant. (12) **Effet sur les scénarios existants** : cinq sorties d'exception changent de motif sans changer de route ni d'urgence (r049, r127, r128, r129 : A = B rétractation sur une commande pas expédiée, désormais `intention_annulation_sans_flux` ; r134 : A = B annulation sur un colis livré, désormais `veto_annulMod`, le mot « annuler » restant un veto de la rétractation). Limites nommées : `tasks/todo.md`, RETRACTATION-FAITS-1201.

### Article manquant dans un colis reçu : le flux erreur de produit répond (2026-12-01, mandat de Simon, après le rejeu ref26) : à valider par Simon

Décision prise par délégation. Mesure (rejeu ref26 sur fils réels, codes seulement) : le motif `signal_colis_recu_sans_contenu` arrête sept fils, dont quatre lus `erreur_preparation`. Le lexique du signal (« dans le colis », « pas dedans ») est le vocabulaire même d'un article manquant, qui est dans le flux 3 (`flux-erreur-produit.md` §1). (13) **Sur T4, le signal ne bloque plus quand A et B lisent tous deux `erreur_preparation` avec un sous-type d'article manquant** (`produit_manquant`, `article_manquant`, `quantite`) : e-mail n° 1 du flux 3 avec les deux attestations, trace `signal_colis_sans_contenu_est_la_demande`. Inchangés : colis entièrement vide et article en trop (exceptions), tout autre signal, T3, T6, T7. Preuve : `core/route-t4-colis-sans-contenu.test.ts`, scénarios r185 et r186 (186 en tout, 185 concordants sur deux tirages avec les vrais modèles, seul r176 reste). Le premier jet exigeait le même sous-type chez A et B : les vrais modèles écrivent l'un ou l'autre synonyme, r185 échouait, règle élargie.

## Décisions de Simon du 2026-12-01 (soir) : ce qui ne revient plus à l'équipe

Décisions de Simon, dans ses mots résumés. Elles priment sur le tableau « En un coup d'œil » et valident les décisions par délégation du 2026-12-01 (1 à 13, « ok pour le reste »). Construction suivie dans `tasks/todo.md` (lots AUTO-1201-*).

- (14) **Ombre.** Le service reste en ombre tant que l'ombre et la simulation ne montrent pas un service sans défaut. Aucun envoi ouvert d'ici là.
- (15) **Remboursement sans clic.** Commande pas encore colisée, encore remboursable, et toutes les pièces vérifiées et complètes : le remboursement s'enclenche sans vérification humaine. Tout autre remboursement garde le clic de l'équipe.
- (16) **Santé, allergie, produit périmé.** Automatisé à partir de la base de connaissance, qui peut être enrichie en amont par recherche web.
- (17) **Négociation commerciale** (remise, distribution, partenariat après la première question). Automatisé.
- (18) **Litige** (faute affirmée du transporteur, refus d'une compensation, contestation de frais). Reste à l'équipe.
- (19) **Menace.** Ne revient plus à l'équipe : le service répond à la demande, poli et courtois. **Consigne adressée à l'IA** et **expéditeur usurpé** restent à l'équipe.
- (20) **Facture à refaire.** Ne revient plus à l'équipe : le service modifie la facture depuis Shopify selon la demande (TVA, etc.) et la renvoie. Réalisé le 2026-12-01 pour le n° de TVA seul (geste `tva`, T170, `docs/routage.md` §3.1 ter) ; adresse de facturation, société et montant faux restent à l'équipe (`Order.billingAddress` non modifiable par l'API).
- (21) **Message à deux vraies demandes.** Le service traite les deux demandes dans la même réponse.
- (22) **Fil repris par l'équipe.** Reste à l'équipe. Défaut d'usage : inchangé, reste à l'équipe (non cité par Simon).
- (23) **Remboursement sans clic : aucun plafond.** Simon : « pas de plafond, frais de livraison à leur charge ». Le remboursement automatique d'une commande pas encore colisée n'a pas de plafond par remboursement ni par jour ; les frais restent à la charge de la cliente selon la page publique.
- (24) **Source des règles de retour, d'échange et de réclamation** : la page publique `https://browxprofessionnel.com/pages/retours-echanges` (mise à jour du 14 octobre 2026), lue le 2026-12-01. Faits repris : retour sous 14 jours calendaires après livraison, par le portail de retour, produit non ouvert dans son emballage d'origine ; frais de retour déduits du remboursement, 5,99 € France, 7,99 € Union européenne, 25 € hors Union ; remboursement sous 5 à 10 jours ouvrés, sur le moyen de paiement de la commande ; colis revenu (absence, non-retrait, adresse fausse) : réexpédition aux frais de la cliente, frais de livraison initiaux non remboursés ; produit manquant, colis incomplet ou endommagé : réclamation sous 24 heures, photo du colis fermé avec l'étiquette, attestation sur l'honneur signée et copie d'une pièce d'identité valide ; colis perdu : attestation de non-réception et pièce d'identité ; aucun remboursement ni renvoi avant la fin de l'enquête du transporteur (1 à 3 semaines en général) ; délais indicatifs de préparation (24 à 48 heures ouvrées, commande avant 13 h) et de livraison par transporteur. « Pièces complètes » se lit donc : les pièces que cette page exige pour le cas traité. Les questions 9 et 10 de `docs/questions-brow-x.md` sont réglées par cette page.
- (25) **Négociation commerciale : faire comme l'équipe.** Simon : observer dans la boîte ce que l'équipe propose sur ces demandes et faire pareil. Relevé à faire par script local, textes de l'équipe seulement, anonymisés.
- (26) **N° de commande demandé pour une erreur de préparation ou un défaut** (`NUMERO-ABSENT-QUESTION-1201`, 2026-12-01, par délégation, en ombre, à valider par Simon). Quoi : sans aucun n° (ni écrit, ni connu en base, ni non ancré), une erreur de préparation ou un produit défectueux reçoit la question ouverte T9 `numero_commande` au lieu de l'exception `numero_absent` ; la reprise après le n° est T4 ou T16 sous leurs gardes ordinaires. Pourquoi : le rejeu ref28 (`REJEU-REF28-1201`) montre des fils que l'équipe résout en retrouvant la commande, sans qu'aucun fait ne manque à la décision. Limite : santé, argent, urgence R9, décision déjà demandée, vocabulaire fermé (`VOCABULAIRE_T9_NUMERO`), consigne à l'IA, pièce jointe, expéditeur non authentifié ou à Reply-To différent, litige restent à l'équipe ; l'arbitrage 9 n'est pas touché (jamais une commande retenue par la seule adresse e-mail, la question ne divulgue rien). Réversible : retirer `JOIGNABLES_PAR_NUMERO` (`core/route.ts`) rend `numero_absent` ; aucun réglage d'ouverture posé, envoi toujours fermé.


### Santé par les fiches validées (`SANTE-1201`, décision 16, 2026-12-01) : à valider par Simon

- **Fiche « santé validée »** : drapeau en code, sans migration (`core/connaissance-sante.ts`, `ficheSanteValidee`). Une fiche l'est si son empreinte (question, réponse, sources) est celle d'une des fiches santé du dépôt, origine `equipe`, écrite par le service (`semerFichesGenerales`, `jobs/connaissance-generales.ts`) et jamais modifiée par l'équipe. Une fiche Shopify, de la recherche web, une copie écrite par l'équipe ou une fiche santé modifiée (même le sujet seul) ne l'est jamais. Les fiches santé ne passent jamais par le chemin ordinaire de la base (`admissibleCandidate`), où le contrôle `sensible` reste entier.
- **18 fiches semées** à côté des 81 générales, « À vérifier » : 15 actives ; F01 (test cutané), F10 (INCI absente de la fiche), F12 (fiche de données de sécurité) portent une valeur à renseigner (H10 b) et restent inactives tant que le dépôt ne la remplit pas. Prudences : `reaction` F03, F04, F05, F18 ; `non_couvert` F06, F08 ; `info` les autres.
- **Chemin** : en ombre seulement, dans `traiterParLaBase`. Un message santé (lexique santé, sensibilité de la base, ou liste propre au chemin : péremption, conservation, composition, grossesse, âge, réaction, œil) ouvre le chemin ; l'IA choisit UNE fiche parmi les actives (schéma sans champ de texte, citation ancrée, confiance haute) ; le texte envoyé est la salutation puis le texte fixe de la fiche. Aucune fiche sûre : l'équipe, comme avant. Prudence `reaction` : la réponse part ET la décision devient urgente, route du jour l'exception (`jobs/passage.ts`, `'signaler'`).
- **Restent à l'équipe** : fil repris, litige, santé mêlée à une demande d'argent (remboursement, paiement contesté, devise), consigne à l'IA, non authentifié, automate, pièces jointes et autres exclusions dures. r051 (réaction et remboursement) reste à l'équipe (`argent`). Voie C : fermée sur la santé, inchangée. Routeur, graphe et R9 inchangés.

## Décisions de Simon du 2026-12-02 : revue des 35 fils rouges et bloqués du rejeu ref29

Source : la revue `data/revues/revue-ref29.md` (locale, hors dépôt), annotée par Simon fil par fil. Principe commun : « le système doit faire de lui-même
les recherches » (Shopify, Futurlog, lien de suivi du transporteur) et « répondre comme l'équipe » ; la réponse de l'équipe sur un cas devient le modèle de
ce genre de cas. Les numéros entre parenthèses sont ceux des fils de la revue.

27. **Vérifier avant de répondre, ne plus renvoyer pour un état non lu** (2, 5, 10, 13, 17, 22, 23, 26, 27, 28, 31, 33, 34). Pour toute demande de suivi,
    de non-réception, de point relais, de modification ou d'annulation, le service lit l'état de la commande (Shopify, Futurlog) et le suivi du transporteur,
    puis répond selon ce qu'il trouve : colis en route (lien de suivi repartagé, 23), colis déclaré livré (date et lien, 5, 22), colis disponible au point
    relais (17), colis bloqué ou immobile (réclamation Futurlog ouverte par le service, sujet au nom de la commande, et réponse « nous vérifions avec le
    transporteur », 2, 27, 28, 31, 33). `etat_non_relu`, `suivi_90_ambigu` et `divergence_livre_non_recu` ne sont plus des raisons de rendre la main quand
    l'état se lit.
28. **Trop tard pour modifier ou annuler** (13, 34). Colis colisé ou expédié : le service le dit, propose une nouvelle commande (13) ; pour une annulation,
    il annonce la demande de retour et le remboursement à réception, ouvre la réclamation Futurlog de retour, puis prévient l'équipe quand le colis est
    revenu pour qu'elle rembourse et close (34). Le remboursement reste le geste de l'équipe dans ce cas.
29. **Colis non retiré, renvoyé à l'entrepôt** (19, 26). Le service lit si le colis est revenu, puis répond comme l'équipe : retour non bloquable,
    réexpédition 5,99 € en point relais ou 7,99 € à domicile (page publique des retours), question du choix ; la réponse de la cliente va à l'équipe.
    L'envoi d'une facture de réacheminement reste à l'équipe (32).
30. **Un numéro de commande qui n'est pas le nôtre** (4) : le service le constate et répond « erreur d'enseigne », comme l'équipe.
31. **Facture demandée** (9) : le service retrouve la facture et la joint, avec le texte de l'équipe.
32. **Montant cité dans une plainte de livraison** (10) : vérifications de suivi d'abord, puis le modèle de l'équipe pour ce cas (jamais l'accusé « paiement »).
33. **Produit défectueux, décision demandée** (18) : le service demande d'abord la vidéo ou la preuve (texte de l'équipe) ; la suite (preuve reçue,
    remboursement exigé) va à l'équipe.
34. **Article manquant** (20) : le service demande les pièces et joint l'attestation, sans se bloquer sur le numéro absent ; les pièces reçues vont à l'équipe.
35. **Langue** (21) : une langue étrangère ne bloque plus ; le service vérifie et répond.
36. **Ce que le service sait** (3, 6, 8, 14, 15, 16, 24). Le service cherche d'abord la réponse dans sa base (recherche ciblée, jamais toute la base lue) ;
    sans réponse, il laisse l'équipe et APPREND de sa réponse : elle devient une fiche réutilisée la fois suivante. Fiches à créer : zones de livraison
    (liste des pays de la boutique, 6), formations et partenaire de formation avec leurs liens, pas de conseil par téléphone (8), composition consultable sur
    la fiche du produit, lien donné si le produit est connu, sinon question du produit (16), informations de livraison et de paiement visibles sur le site (15).
    Complément `APPRENTISSAGE-EQUIPE-1203` (2026-12-03, par délégation, aucun nouvel appel de modèle) : l'apprentissage existait pour les seuls fils T15 ou
    `question_produit`, un produit nommé, à la main (`jobs/connaissance-boite.ts`, poste de Simon). Il couvre désormais aussi le fil où le service a laissé la
    demande à l'équipe en notant une question (ligne `reponses_base` `non_couverte` ou `sans_candidate`, question reformulée de `connaissance_questions`) :
    la réponse de l'équipe devient une fiche `equipe` écrite par `service`, « À vérifier », reliée à cette question (qui passe à `trouvee`, donc plus de
    recherche web payante), avec le produit de la question ou sans produit (fiche générale). Une question = une réponse (la première retenue), et une seule
    question distincte et encore ouverte par fil. Statut et réutilisation inchangés : candidate en ombre seulement (`admissibleCandidate`), jamais en réel ni
    en `auto` avant la vérification d'une personne. Jamais apprises : un fil dont une décision est urgente ou porte T140 à T143, un fil dont la cliente parle de
    santé (déjà), de remboursement, de litige, de paiement contesté ou de menace (refus `argent_litige`), une réponse à donnée personnelle (déjà), un accusé
    reconnu à ses phrases, un message qui reprend cinq mots d'un modèle d'attente ou d'accusé du service (`MESSAGES_ATTENTE`, écart `modele_service`).
37. **Rupture de stock** (7) : le texte de l'équipe est le modèle (alerte de retour en stock sur la fiche du produit).
38. **Professionnels et partenariats** (1, 11, 12, 25). Un professionnel qui demande des prix reçoit le modèle « nos prix sont déjà professionnels », ce
    n'est plus hors périmètre (25). Demande d'ambassadrice ou de revente simple : texte de l'équipe (programme complet, compte Instagram et site demandés, 11).
    Distribution : reste à l'équipe tant que Brow.X n'a pas donné les gammes ouvertes ; elles deviennent ensuite une fiche et la garde se lève une fois le
    test vert (1). Partenariat avec une clientèle déjà établie (centre de formation, volumes) : à l'équipe, signalé comme porteur (12).
39. **Reste à l'équipe** : fil où l'équipe est intervenue (29, 30) ; facture de réacheminement (32).
40. **Modèle manquant** (35) : non-réception avec retour au transporteur en cours, l'équipe propose un renvoi gratuit. Geste d'argent : préparé pour
    l'équipe tant qu'aucune règle chiffrée n'existe (décision par délégation, à valider).
41. **Formulaire de contact** (24) : Simon demande la liste des modifications recommandées du formulaire Shopify pour éviter `formulaire_non_conforme`.
42. **Relire et revérifier selon le besoin, pas à chaque fois** (Simon, 2026-12-02). Relire le fil et refaire les recherches (Shopify, page de suivi du
    transporteur, bordereau et état chez Futurlog) n'est pas toujours utile. Règle : une question simple (information, fiche) ne relit rien de plus que
    le message. Un dossier qui doit évoluer (colis en route ou bloqué, réclamation Futurlog ouverte, retour attendu) est suivi : à chaque nouveau message
    et à chaque passage qui lit la réponse d'un ticket Futurlog, le service relit l'état de la commande, le suivi du transporteur par son lien, le
    bordereau d'expédition ou de livraison, et le fil utile pour savoir où en est le dossier. Le contexte lu est proportionné au cas.
43. **Fiches montrées au modèle** (Simon, 2026-12-02 : « il doit se servir uniquement de ce qui est utile ») : les fiches générales sont classées par
    pertinence comme les fiches produit, au lieu d'être toutes envoyées ; recherche en français avec accents ; Postgres suffit, pas d'Elasticsearch.
    La recherche par sens (vecteurs) ne se décide qu'après mesure des fiches ratées pour une question en langue étrangère.
44. **Programme complet, compte et site demandés** (Simon, 2026-12-02) : T160 demande le compte Instagram et l'adresse du site, comme l'équipe ; la réponse de la cliente va à l'équipe.
45. **Langue des réponses** (Simon, 2026-12-02, remplacée le 2026-12-15 par « Traduction ») : les réponses partent en français, y compris à une cliente qui écrit dans une autre langue. La traduction de tous les modèles ne se fera que plus tard, sur demande explicite.
46. **Lecture du suivi des transporteurs** (Simon, 2026-12-02, après sondes `SUIVI-SOURCES-1202`) : le service ne contourne aucune protection des sites de transporteurs. Sources admises : états Futurlog (tous), événements Shopify (UPS seul aujourd'hui), page du lien Colis Privé (lisible). Pour Mondial Relay, Colissimo, Chronopost, GLS et DHL, la question est posée à Futurlog par Brow.X (`docs/questions-brow-x.md`, question 24).
    Appliquée par `SUIVI-COLIS-1202` (2026-12-02, avec les décisions 27 et 42) : fait « suivi transporteur » (`core/suivi-transporteur.ts`, étape en liste fermée et dates seules) lu par Shopify ou la page Colis Privé (`connectors/colis-prive-suivi.ts`, une tentative, 8 s, plafond de 15 pages par passage, seulement si l'état compte) ; le routeur s'en sert pour `etat_non_relu` et `suivi_90_ambigu` en ombre seule (T11, T12, T150 datée ; motifs `suivi_tentative_echouee` et `suivi_transporteur_contredit` vers l'équipe), aucun réglage ne l'ouvre ; `divergence_livre_non_recu` reste à l'équipe.
47. **Article manquant sans numéro : un seul message** (Simon, 2026-12-02, suite de la décision 34, `ARTICLE-MANQUANT-SANS-NUMERO-1202`). Question posée : « pour un article manquant sans numéro de commande, voulez-vous un seul message (le cas passe alors par l'équipe pendant la mesure en ombre), ou garder l'existant en deux messages ? » Réponse : « Oui, un message ». Appliquée en ombre seule : quand A et B lisent un article manquant (erreur de préparation, sous-type produit manquant, article manquant ou quantité) et qu'aucun n° n'existe (ni écrit, ni connu en base, ni non ancré), le modèle neuf T183 (`templates/client-article-manquant-sans-numero.fr.md`, texte de T4 sans n° en objet) demande dans le même message le n°, les pièces et les deux attestations de T4 (mêmes pièces jointes), à la place de la T9 `numero_commande` suivie de T4. La route du jour de ce cas devient l'exception (T183 en `MODELES_OMBRE_SEULE`, choix accepté par Simon) : le cas passe par l'équipe pendant la mesure ; la réponse de la cliente (le n° et les pièces) est lue ensuite comme n'importe quel message. Aucune commande n'est retenue par l'adresse e-mail (arbitrage 9). Inchangés : toutes les gardes de T9 (santé, argent, urgence R9, expéditeur authentifié sans Reply-To différent, vocabulaire fermé, premier message), la T9 `numero_commande` des autres cas (produit défectueux, erreur de produit qui n'est pas un article manquant, suivi, rétractation) et la route avec n° (T4). Réversible : retirer la condition `articleManquantAB` du branchement T183 de `demanderPrecision` (`core/route.ts`) rend la T9 d'avant. Scénarios : r211 modifié (T9 devenu T183), r255 à r257 ajoutés ; `fixtures/routage/sorties-reference.json` : seule la sortie de r211 est mise à jour, les autres entrées sont inchangées.
48. **Mondial Relay inclus dans « indiqué livré, non reçu, confirmé par le suivi »** (Simon, 2026-12-02, `LNR-MONDIAL-RELAY-SUIVI`). Question : « faut-il inclure Mondial Relay dans le nouveau chemin "indiqué livré, non reçu, confirmé par le suivi" ? Je l'ai exclu pour l'instant. » Réponse : « Oui, inclure Mondial Relay ». Appliquée en ombre seule : `livraisonLueCitable` (`core/route.ts`) n'exclut plus le code transporteur `MRE` ; la garde est la même pour tous les transporteurs, un fait « livré » à date passée réellement lu (`dateLivraisonCitable`). Aucun lecteur Mondial Relay n'est créé (sa page refuse la lecture, décision 46) : le chemin ne s'ouvre pour Mondial Relay que si un tel fait existe, aujourd'hui seulement par un événement Shopify (scénario r251, modifié : exception devenue T7 en ombre seule). Réversible : remettre `&& !/^MRE/i.test(c.carrierCode ?? '')` dans `livraisonLueCitable`.
49. **Autres transporteurs : donner ce qu'on peut obtenir** (Simon, 2026-12-02, verbatim : « ainsi que les autres quand on peut pas plus avoir d'information tu donnes ce que tu peux obtenir des transporteur » ; lecture de l'assistant, à confirmer par Simon). Lecture : (1) aucun transporteur n'est exclu du chemin « livré non reçu confirmé par le suivi » (fait par la décision 48 : même garde pour tous) ; (2) quand le suivi détaillé ne se lit pas, le service répond avec l'état Futurlog relu et le lien de suivi donné par Futurlog, sans date promise ni devinette. Établi par sonde sur le routeur (scénarios r258 à r261) : pour tout transporteur dont Futurlog donne un lien conforme (hôtes de `core/route/lien-suivi.ts` : Mondial Relay, Colis Privé, UPS, Chronopost, La Poste, GLS, DHL), les modèles existants couvrent déjà l'état relu sans fait de suivi : 1, 25 et 30 non colisé (T10), 30 colisé (T1), 40, 55 et 60 à mouvement récent (T11), 70 (T12), 90 (T150, ombre seule) ; rien n'a été changé dans le code pour cela, seuls les scénarios sont ajoutés. NON FAIT dans ce lot (trop large pour être sûr sans modèle neuf) : réponse sans lien quand Futurlog n'en donne pas ou qu'il n'est pas conforme (`suivi_90_ambigu` à 90, `lien_suivi_absent` et `lien_suivi_non_conforme` à 70 et en route : T150, T12 et T11 exigent le lien, un modèle sans lien est à écrire sur le patron T180 à T183) ; 40, 55 et 60 sans historique de mouvement (`historique_insuffisant`, `mouvement_recent_cas_b`, `preuve_transporteur_absente` : l'immobilité est jugée sur l'historique, répondre « en acheminement » sans elle serait une devinette) ; états 6 et 80 (`commande_annulee`, `state_code_inconnu`). `etat_non_relu` (état Futurlog illisible) reste à l'équipe, comme demandé.

Complément de la décision 49, `SUIVI-SANS-LIEN-1202` (2026-12-02, lecture de l'assistant, à confirmer par Simon : « tu donnes ce que tu peux obtenir des transporteurs » entendu comme « donner l'état relu, le nom du transporteur et le n° de colis que Futurlog fournit, sans rien promettre »). Les trois NON FAIT de la décision 49 sont traités en ombre seule (route du jour toujours l'exception, mesure à lire avant toute ouverture), sauf les états 6 et 80.
- **Sans lien conforme** (`suivi_90_ambigu`, `lien_suivi_absent`, `lien_suivi_non_conforme` levés) : T184 (T11 sans la phrase du lien, états 40, 55, 60 à mouvement récent), T185 (T12 sans lien, état 70), T186 (T150 sans lien, état 90 : le transporteur « indique » le colis livré, jamais une preuve, aucune date). Les trois donnent, quand Futurlog les fournit, le nom du transporteur (table fermée d'après le code commun à tous les colis, hôtes de `docs/capacites-sav.md`) et le n° de suivi du colis unique ; sinon le texte de base. Seul le lien manquait : toutes les autres conditions de T11, T12, T150 sont rejouées à l'identique (identité voie 1, 2 ou 3, colis tous au même état, aucun mot d'argent, vocabulaire fermé de T150, délai : T19 exige le lien, donc le mot de délai sans lien garde `lien_suivi_absent`). Un suivi lu qui contredit l'état (préparation, livré, au relais, tentative échouée) garde l'exception d'avant.
- **États 40, 55, 60 sans historique de mouvement** (`historique_insuffisant`, `mouvement_recent_cas_b`, `preuve_transporteur_absente` levés) : T187 (`templates/client-colis-pris-en-charge.fr.md`) : le colis a été préparé, remis au transporteur et pris en charge ; le lien est donné s'il est conforme, le transporteur et le n° comme ci-dessus ; JAMAIS qu'il avance, ni depuis quand, ni une date, ni une réclamation. La ligne C (« colis immobile », F1 puis T2) garde la priorité quand elle s'applique avec ses preuves (preuve Futurlog, ou immobilité lue chez le transporteur). T187 exige le vocabulaire fermé de T150 (question de suivi simple), aucune non-réception, aucun mot d'argent ni de délai : une plainte (« n'avance plus », « toujours pas arrivée ») garde l'exception d'avant. Point de jugement à confirmer : `preuve_transporteur_absente` (55 ou 60 au-delà de N jours ouvrés sans preuve) reçoit T187 pour une question de suivi simple, qui rassure sans informer, au lieu de l'équipe. Le veto d'argent `mouvement_recent_cas_b` et le T13 `historique_insuffisant` (exception du lien, de l'argent, du délai) sont inchangés.
- **États 6 et 80 : NON FAIT.** L'état 6 (commande annulée) n'a pas de modèle sûr : T180 ne vaut que pour l'annulation trop tardive demandée par la cliente, et dire « annulée » à une cliente qui suit son colis sans avoir rien demandé est une annonce à faire par l'équipe. L'état 80 (`state_code_inconnu`) n'a aucune définition dans la spécification Futurlog (C15) : y répondre serait une devinette.
- Inchangés : `etat_non_relu` à l'équipe, route du jour toujours l'exception, aucune date promise ou estimée, aucune ville, nom ou adresse, arbitrage 9, gardes de T11, T12, T150 (santé, argent, expéditeur authentifié, jamais deux réponses, premier message). Pas de texte libre d'IA.
- Limites nommées (suivis dans `tasks/todo.md`) : (1) `SUIVI-SANS-LIEN-OUVERTURE` : réglé le 2026-12-03 par `SUITES-APRES-DEMANDE-1203` (voir le complément ci-dessous) ; (2) `SUIVI-SANS-LIEN-T19` : T19 n'a pas de variante sans lien (la question de délai sans lien reste à l'équipe) ; (5) `SUIVI-SANS-LIEN-BROUILLON` : comme T150 et T183, une décision bloquée aujourd'hui (route du jour l'exception) devient un brouillon Gmail pour l'équipe quand le flux 1 est réglé en brouillon ou en envoi (`modeEffectif`) ; à confirmer avant de régler ce flux ; (4) `SUIVI-SANS-LIEN-CONFIRMATION` : confirmation de Simon de la lecture de la décision 49 et de T187 sur `preuve_transporteur_absente` ; T184 et T187 héritent de T11 la menace et la réponse déjà envoyée (garde du passage, pas du routeur) ; (3) garde `familles.nonReception` et veto d'argent de T186 : équivalents à `vocabulaireFerme` (le vocabulaire de T150 ne contient aucun mot de réception ni d'argent), gardés par symétrie, mutants équivalents.

Complément `SUITES-APRES-DEMANDE-1203` (2026-12-03, par délégation, lecture de l'assistant à confirmer par Simon, ombre seule, aucun réglage d'envoi touché).
- **`suiviPermis` étendu à T184, T185, T186, T187** (`jobs/actions.ts`) : l'exécuteur relit l'état Futurlog et le lien juste avant l'envoi. T184 (états 40, 55, 60), T185 (état 70), T186 (état 90) : l'état relu doit rester dans la liste et le lien doit rester absent ou non conforme (`CODES_SUIVI_SANS_LIEN`) ; un lien devenu conforme refuse l'envoi (`lien_suivi_change`) et le dossier passe à l'équipe. T187 : état encore 40, 55 ou 60 et toujours sans historique, sinon `mouvement_plus_recent`. Preuve : 10 tests dans `jobs/actions.test.ts`, 10 mutants tués. Aucun envoi n'est rendu possible (T183 à T187 restent en `MODELES_OMBRE_SEULE`).
- **Limite T187, « sans historique »** : l'exécuteur ne lit pas les événements du transporteur ; le substitut est : état 40 sans date d'expédition ; états 55 et 60 sans jour ouvré écoulé depuis la décision. Un historique réel lu à l'envoi reste à brancher (`SUIVI-SANS-LIEN-T187-HISTORIQUE`).
- **Réponse de la cliente après T9 ou T183 (point A) : NON FAIT.** Constat : (1) T6 (e-mail A) et T4 (pièces du flux 3) alimentent un état d'attente (`etatDAttente`, `core/conversation.ts`) et la réponse est reprise par le routeur ; (2) T9 pose `NOUVEAU` après envoi, `precisionVariante` et le message d'origine ne sont jamais relus en base par `construireEntree` (déjà noté `NUMERO-ABSENT-REPRISE-REEL`) : la réponse au n° n'est pas reconnue comme telle ; (3) T183 (article manquant sans n°) n'alimente aucun état d'attente : le fil est `AUTO` avec `modeleDejaEnvoye = T183`, et la réponse suit le routage ordinaire sur le seul texte de la réponse (n° et pièces ne sont pas rattachés à la demande d'origine). Raison du refus : rattacher la réponse exige un état d'attente neuf et la relecture de la variante et du message d'origine sur le chemin réel (passage, entrée, ombre), donc un mécanisme nouveau que le brief interdit, et un écart d'identité possible (commande trouvée par un n° écrit par la cliente dans un message qui ne répète pas la demande). « Si un point n'est pas sûr, ne le fais pas. » Suivis : `NUMERO-ABSENT-REPRISE-REEL` (étendu à T183), `SUITES-T183-REPRISE`.
- Scénarios : r262 à r286 ajoutés (un par cas levé, un par cas voisin inchangé) ; modifiés : r247 (`preuve_transporteur_absente` devenu T187), r101 (`lien_suivi_absent` devenu T184), r105 et r223 (`lien_suivi_absent` devenu T185), r260 (`suivi_90_ambigu` devenu T186, hors référence) ; `fixtures/routage/sorties-reference.json` : seules les sorties de r101, r105, r223, r247 sont mises à jour (r089 et r104, d'abord changées, sont revenues à l'exception : leur texte est une plainte), les entrées et les autres sorties sont inchangées ; r269, ajouté, a son motif corrigé à la sortie réelle (`historique_insuffisant`). Tests : `core/route-suivi-sans-lien.test.ts`.

Complément `REPRISE-APRES-DEMANDE-1203` (2026-12-03, par délégation, lecture de l'assistant à confirmer par Simon, ombre par défaut, aucun réglage d'envoi touché ; remplace pour T9 le « NON FAIT » du point A ci-dessus).
- **Réponse de la cliente après T9 : FAIT, sous `suite_active`.** Le passage relit en base la dernière T9 envoyée du fil (variante de sa décision, message décidé, identifiants de notre envoi) et retrouve le message d'origine dans le fil Gmail (jamais écrit en base : seulement des codes, des identifiants et le n° déjà stocké ; aucune migration). Le fil passe `EN_ATTENTE_PRECISION` et la réponse est traitée par la branche R3 existante (n° seul, reclassification de l'origine plus la réponse par A et B, T4 ou T16 après une T9 `numero_commande`). Lecture retenue : « jamais deux messages sans raison » est tenu (la réponse de la cliente est la raison), « jamais deux fois le même modèle » (`suite_meme_modele`), « gel dès qu'une personne écrit » (fil `HUMAIN`, et aucune relecture si l'équipe est intervenue avant la T9).
- **Ombre.** La reprise est une sortie de l'étape suite : route du jour l'exception tant que `suite_envoi` (administration) n'est pas `envoi`. Pour garder la route du jour inchangée, le passage décide d'abord comme avant ; il ne remplace la décision par la reprise que si sa route du jour est déjà l'exception (l'équipe lit le dossier dans les deux cas ; la décision enregistrée porte le modèle calculé, rendu en brouillon Gmail à la boîte SAV sous un passage en mode brouillon, comme toute décision qui porte un modèle). Sinon la décision d'avant est gardée et comptée (`reprise_t9_route_du_jour_gardee`). Coût : une paire A et B de plus par reprise en ombre (comptée dans `appels_classifieur`), jamais payée quand une garde écarte la reprise (gardes jugées avant l'appel). Une décision remplacée garde l'état du dossier du jour et ne prépare que ce que la décision du jour aurait préparé : aucun geste, aucune fiche, aucun renvoi ne naît de la reprise en ombre. Le brouillon Gmail du modèle calculé n'existe que sous un passage hors ombre (`mode_cron` à `brouillon` ou `envoi`) avec le mode du sujet au moins en brouillon (`mode_produit_defectueux`, `mode_flux_3`), après une T9 partie automatiquement : configuration de production par défaut, rien (prouvé par test).
- **Gardes, chacune testée et mutée** : jugées avant tout appel de A et B, par la même fonction que l'entrée du routeur (attente T9 d'un seul dossier ouvert, aucune validation, expéditeur authentifié, seul dans l'unité, sans Reply-To différent) ; identité jugée sur la réponse et les faits de la commande, jamais sur un élément écrit seulement dans le message d'origine ; commande retrouvée par le n° écrit et rattachée par l'identité existante (R13), jamais par la seule adresse (une commande à l'adresse de la cliente sans n° écrit n'ouvre ni T4 ni T16) ; n° d'une autre personne : l'équipe (`identite_non_confirmee`) ; réponse d'une autre expéditrice : non relue ; une seule reprise (une décision du fil après la T9 sur un autre message arrête la relecture), jamais de seconde T9 (`seconde_t9_interdite`) ; santé, consigne, automates, rebond, pièces : chemin d'aujourd'hui ; `suite_active` coupé : rien n'est relu, parité prouvée.
- **Réponse après T183 : NON FAIT.** T183 est dans `MODELES_OMBRE_SEULE` : aucun réglage ne l'ouvre, aucune ligne `envoye` ni attente n'existe sur le chemin réel, donc rien à relire ; dans la chaîne d'ombre, les messages antérieurs ne sont pas lus comme texte (S0) et `etat_simule` n'admet aucune clé neuve. Mapper T183 sur l'état `JUSTIFICATIFS_DEMANDES` contournerait l'identité (la branche des pièces rend `pieces_rattachees` avant R13) : écarté. Suivi `SUITES-T183-REPRISE`.
- **Limites** : la reprise n'est pas jouée dans la chaîne d'ombre (rejeu), qui n'a ni la variante ni le message d'origine (`etat_simule` fermé) : suivi `REPRISE-T9-CHAINE-OMBRE`. En ombre, l'historique des envois de la décision remplacée est celui lu avec les n° de la première paire A et B (un n° cité seulement dans le message d'origine n'élargit pas cette lecture ; le demandeur la couvre).

Appliquées par `MODELES-MANQUANTS-1202` (2026-12-02, ombre seule, à mesurer) : décision 28 (T180 sur l'annulation trop tardive ; ticket de retour F9 écrit sans action ni exécuteur, alerte au retour du colis non codée), 29 (T181, retour Futurlog lu par le passage, tarifs 5,99 € et 7,99 € à vérifier), 30 (T182, `referenceEtrangere`), 32 (plainte de livraison suivie par le suivi de colis, accusé T140), 35 (langue comprise lue par A et B avec un mot de preuve, réponse en français), 41 (formulaire sans catégorie lu comme un e-mail libre, route du jour l'exception, compteur `formulaire_categorie_absente_ombre`) ; `{livre_le}` de T150 rendu par `jobs/brouillons.ts`. Restent : 31 (aucune lecture de facture, `intention_facture_sans_flux`), 37 (lien produit et code d'entrepôt absent, `NOMS-PRODUITS-SKU`). Décision 33 : déjà tenue (T31 depuis `PRO-PARTENARIAT-1202`, 0378e81). Décision 34 : tenue avec n° (T4 demande pièces et deux attestations quand la commande est lue) ; sans aucun n°, décision 47 (`ARTICLE-MANQUANT-SANS-NUMERO-1202`, T183 : un seul message au lieu de la T9 `numero_commande` puis T4). Détail : `docs/routage.md` §3.1 quater, `tasks/todo.md`.

Appliquées par `COLIS-BLOQUE-RUPTURE-1202` (2026-12-02, ombre seule, à mesurer) : décision 27, colis bloqué : quand le suivi du transporteur est lu, la date de son dernier événement prouve l'immobilité de la ligne C (mêmes délais : plus de 2 jours ouvrés en route, plus de 1 jour ouvré non enlevé) ; ticket F1 puis T2, motif `colis_immobile_suivi_lu`, aucune action nouvelle ; une tentative échouée va à l'équipe (`suivi_tentative_echouee`). Décision 27, `divergence_livre_non_recu` : lectures « livré non reçu » contre une autre, non-réception écrite, suivi lu « livré » à une date passée, un seul colis : T7 (flux 4), motif `livre_non_recu_suivi_lu` ; sans « livré » lu, inchangé ; Mondial Relay reste à l'équipe sur ce seul chemin (décision du 2026-11-10 citée par le lot, alors que le flux 4 ordinaire l'a levée le 2026-11-30 : à confirmer par Simon). Décision 37 : fait « stock du produit » (`core/stock-produit.ts`, `store/logistique.ts` `stockDuProduit`) pour les seules questions de disponibilité, produit identifié par la base de connaissance (exactement un), variantes `variantes_shopify` croisées par SKU avec `stocks_futurlog` ; rupture (toutes à zéro ou moins, relevé de moins de 24 h) : T38, motif `produit_en_rupture_lu` ; disponible ou inconnu : rien de nouveau (T127 reste au moteur) ; formulaire « Question sur un produit » : T15 inchangée.

Complément `PIECE-JOINTE-OMBRE-1203` (2026-12-03, par délégation, mesure seulement) : la garde des pièces jointes non demandées (`piece_jointe_inattendue`, deuxième motif de blocage, 54 rangs sans tentative au comptage `BASE-DIAGNOSTIC-1202`) n'est PAS levée ; la lever en réel reste une décision de Simon, non prise (`NUMERO-ABSENT-PHOTO`). Le routeur calcule seulement, en ombre, la décision que le texte aurait rendue sans la garde pour une pièce qui est une image (restrictions fermées : PDF ou document, santé, non authentifié, attente d'une réponse, flux 3 et 4, consigne, automates, fil repris), route du jour toujours l'exception, aucun envoi, aucun geste, aucun ticket (`docs/routage.md` (3 quinquies)). Un compteur distinct permet au rejeu jugé contre les réponses de l'équipe de dire si la lever est sûr ; Simon décide ensuite sur ces chiffres.

Complément `SUITE-AUTRE-OMBRE-1203` (2026-12-03, par délégation, **lecture de l'assistant, à confirmer par Simon, ombre seule**). Constat de l'ombre de production (6 jours, 145 simulations dont 65 suites) : 26 suites finissent en `reponse_apres_modele` avec `suite_type = autre`, `suite_source = ia`, `suite_issue = equipe`, premier motif de blocage, sans cause connue.
- **Cause tracée (fait)** : huit causes en code fermé (`docs/routage.md`, étape suite), au diagnostic, au compteur du passage, dans la règle de la ligne `simulations` et au rapport de rejeu. Aucune migration, aucun texte.
- **Levée en ombre seule (fait, à confirmer)** : pour trois lectures sûres sans traitement du type (`ia_autre`, `relance_hors_lexique`, `reponse_sans_question`), la suite est routée comme une nouvelle demande à l'étape `reponse_apres_modele`, route du jour toujours l'exception (même `suite_envoi` ouvert). Au plafond de tours (`suite_tours_max`), aucune levée : la sortie du réel, sans appel de A ni de B. Sous le plafond, la garde du plafond du routeur ne joue, comme pour une relance, que sur une sortie qui porte un code de message. `relance_hors_lexique` passe la table état du dossier d'une relance (commande remboursée : `suite_relance_rembourse`). La voie C reste fermée (exclusion « rang 2 et plus », garde-fou levé pour `nouvelle_demande` et `relance` seules) : ni rédacteur, ni juge, ni `modeles_appris`. Les cinq causes douteuses (`ia_absente`, `type_inconnu`, `consigne`, `confiance`, `citations`) restent à l'équipe. En réel, seuls `diagnostic.suite.cause` et le compteur `suite_autre_<cause>` s'ajoutent (test de parité sur toute la référence). La règle de la ligne d'ombre porte la cause et, pour une levée, son issue (`levee_modele`, `levee_base`, `levee_equipe`…), comptées par le rapport de rejeu.
- **Quatrième cause levée, `confiance_moyenne` (`POURQUOI-1216`, 2026-12-16, par délégation, ombre seule, à confirmer par Simon)** : sur 30 jours, 63 des 65 suites `autre` tombaient sur `confiance`. Une lecture en confiance « moyenne » d'une `nouvelle_demande` dont les citations tiennent devient `confiance_moyenne` et se lève comme les trois autres (nouvelle demande, route du jour l'exception). Confiance basse, citations fausses ou tout autre type restent `confiance`, à l'équipe. Mesure : compteur `suite_autre_confiance_moyenne` et issues `levee_*` du rejeu.
- **Page « Pourquoi laissées »** : une décision `fil_humain` est comptée sous la cause de la dernière simulation du même fil (rejouée sans la réponse de l'équipe), ou sous « aurait répondu seul » / « rien à envoyer » ; le retrait reste la règle (garde-fou inchangé).
- **À trancher par Simon** : (1) la levée elle-même : garder, élargir ou retirer après mesure, l'ouvrir un jour en réel (aucun réglage ne le fait aujourd'hui) ; (2) le plafond : aucune levée au plafond de tours, choix de l'assistant ; (3) ouvrir la voie C au rang 2 pour ces trois causes : non fait, fermé.

## Réponses types validées par Brow.X (`REPONSES-BROWX-1215`, 2026-12-15) : textes alignés, aucune garde levée

Source : « Réponses validées par Brow.X, 2026-12-15 » (document `reponses-sav-ref29.pdf`, hors dépôt, 34 réponses : fils 1 à 35 de la revue ref29, fil 29 retiré, numéros des décisions 27 à 49). Le document fait foi pour le fond et la formulation de ces cas. Aucun réglage d'envoi touché, aucune garde levée, aucune fiche marquée vérifiée, aucune date de livraison promise, aucun geste d'argent rendu automatique, aucun modèle anglais ni néerlandais (décision 45). Signature de la maison gardée (exigée par le parseur) ; noms de pages et de rubriques écrits en minuscules quand l'anonymiseur les masquait.
- **Textes alignés** (bloc envoyé de `templates/`) : T2, T4, T7, T10, T12, T13, T14, T19, T31, T33, T38, T69, T70, T73, T81, T91 (grille de frais seule), T94, T101, T124, T125, T150, T161, T164, T180, T181, T182, T183, T185, T186.
- **Faits ajoutés** : distribution dans tous les pays, toutes les gammes Brow.X Professionnel et PURE K®, minimum 1 000 €, compte Instagram et site demandés (T69, T70 ; valeur proposée `gammes_distribution_ouvertes` reformulée, toujours « probable », à vérifier) ; kit Pads Essentiels et ses trois formes (T81, valeur `tailles_suivantes` retirée) ; 5 jours pour retirer en point relais (T12, T181) ; réexpédition 5,99 € en point relais ou 7,99 € à domicile, réglée d'avance, ou remboursement hors frais initiaux (T181) ; pas de service téléphonique (T101) ; alerte de retour en stock (T38) ; facture envoyée par e-mail à l'expédition et dans l'espace client (T14) ; réclamation sous 2 semaines et pièces du fil 20 (T4, T183) ; vérifications, attestation et pièce d'identité pour l'enquête (T150, T186) ; enquête de 1 à 3 semaines (T7, T73) ; préparation sous 24 à 48 h ouvrées (T10) ; remboursement sous 5 à 10 jours ouvrés après réception du retour (T180) ; grille tarifaire du fil 6 (T33, profil d'expédition Shopify du 7 décembre 2026).
- **Retenus par une garde, non écrits** : montant (1 000 €) dans T94, T161, T164 (NEGO-1201, aucun prix dans une réponse de négociation : « un minimum de commande » sans chiffre) ; délai (« 1 à 3 semaines », « 5 jours ») dans T150, T185, T186 (aucun chiffre ni délai dans ces réponses de suivi, `core/route-t150.test.ts`, `core/route-suivi-sans-lien.test.ts`) ; délai et remboursement dans T2 (exemple du prompt de proposition, filtre du texte de l'IA) ; colophane dans une fiche (le mot « ingrédient » rend la fiche sensible, `sensibleBase`) ; délai de T91 non rempli (son marqueur « délai indicatif » est le témoin des tests de la garde d'envoi ; le remplir rendrait la grille envoyable sans vérification), sa grille de frais est alignée sur celle du fil 6 (même grille que T33).
- **Fiches générales** (`core/connaissance-generales.ts`, aucune valeur chiffrée) : facture, téléphone, tarifs professionnels, revente, composition, distribution reformulées ; deux fiches neuves (produits pH, comparaison de deux marques) : 93 fiches.
- **Argent, suivi `REPONSES-34-DELAI-REMBOURSEMENT`** : le délai de remboursement du fil 34 (« sous 5 à 10 jours ouvrés ») n'est pas écrit dans T180, le remboursement restant validé par une personne (H13) ; « intégral ou hors frais » reste à l'équipe. Écarts que le document signale lui-même (page « Points à vérifier avant envoi ») et que ce lot écrit comme validés : 2 semaines pour réclamer (CGV : 24 heures), pièce d'identité et 5 jours de retrait absents du site ; à confirmer par Brow.X avant toute ouverture d'envoi.
- **Chemin réel, suivi `FICHES-RESEMIS-1215`** : une base déjà semée garde l'ancien texte des 6 fiches reformulées (`semerFichesGenerales` n'insère que par question), l'ancienne valeur de `gammes_distribution_ouvertes` si elle est déjà posée (`poserValeurProposee` répond « existe » sans mise à jour) et toute version active de modèle en base (`modeles_versions` l'emporte sur le fichier) ; les nouveaux textes ne servent qu'une base neuve ou après reprise de ces lignes, à faire par l'équipe dans l'application ou par un script de reprise relu.
- **Laissés** : fils 27 et 28 (pièces de réclamation pour un colis bloqué non livré, modèle par transporteur : nouveau modèle nécessaire), 31 (express en retard, remboursement de l'express promis : geste d'argent, nouveau modèle ; délais express absents des modèles), 35 (renvoi gratuit, décision 40 : nouveau modèle, geste préparé pour l'équipe), 9 (facture jointe : aucune lecture de facture, décision 31), 32 (facture de réacheminement, décision 39), 12 (partenariat porteur, à l'équipe, décision 38), 33 (« nous procéderons à son renvoi » non écrit : geste), 15 (T91 : grille du fil 6 alignée, marqueur du délai gardé ; la cliente parle de douane, garde de T91). Écarts nommés par le document et non tranchés ici : franco 120 ou 130 €, page Livraison du site différente de Shopify, fiches tarifaires de la base restées sur la page publique, T91 et T33 sur la grille du fil 6 (`TARIFS-LIVRAISON-1215`) ; délais par transporteur (Mondial Relay 3 à 5 ou 3 à 7 jours, UPS 3 à 10 jours) sans modèle d'accueil (`DELAIS-TRANSPORTEURS-1215`).
- Détail fil par fil et tests : `tasks/todo.md`, ligne `REPONSES-BROWX-1215`.

## Décisions de Simon du 2026-12-15

- **Messages Gmail gardés en base, en clair** (« je préfère garder en clair pas de chiffrement on fait au plus simple ») : table `fils_gardes` (0082), purge par date dans « Données » (administration, 30 jours au moins, journalisée).
- **Données instantanées** : l'application lit la base ; les passages et leur collecte Gmail (job `collecte` après chaque passage planifié ou « Tout actualiser maintenant », réessais compris ; plus de collecte toutes les 20 minutes, Brow.X, 2026-12-15) l'alimentent ; « Actualiser » relit à la demande. Toute écriture ou geste relit les sources en direct avant l'appel (invariant H13 inchangé).
- **Reprises des API** : échecs notés (`reprises_api`, 0083) et affichés dans « Aujourd'hui » avec le nombre d'essais et le prochain essai.
- **Apprentissage** : une correction de l'équipe est suivie sur les demandes semblables, en ombre seulement ; un exemple « C'est juste » contraire l'arrête.
- **Base de connaissance** : seules les fiches vérifiées servent (service et agent).
- **12 h 33, à construire** (« c à l'équipe de statuer elle même sur ce qu'elle doit elle même répondre ou déléguer au service donc pas de blocage comme santé ») : l'équipe choisit par étiquettes ou catégories ce qu'elle garde ; une étiquette « à valider » (ex. santé) fait préparer un brouillon par l'IA, envoyé seulement après validation humaine. Remplace, une fois construit, la fermeture en dur de la santé. Jusque-là, les exclusions actuelles restent. **Construit pour les informations de la base le 2026-12-18 (`ETIQ-FICHE-1218`, migration 0093)** : sur chaque fiche, l'équipe choisit « Le service peut s'en servir » (`etiquette = service` : candidate même marquée santé ; la garde 5 laisse une phrase parler de santé si chaque information citée est confiée au service et porte déjà la famille santé et chaque mot sensible employé) ou « Toujours l'équipe » (`equipe` : jamais candidate) ; sans choix, `sensible` décide comme avant. Le choix n'est jamais recalculé par le service (relecture Shopify, semis), il est versionné (motif `etiquette`). Seules les fiches vérifiées servent ; l'envoi reste commandé par « Réponses tirées de ce que le service sait ». Le message de la cliente qui parle de santé reste fermé à ce chemin (porte distincte : étiquettes par sujet de Réglages, en ombre).
- **Principe d'interface** : « less is always more efficient », sans retirer de fonctionnalité : moins de texte, écrans clairs pour une équipe non technique.
- **Lectures Shopify gardées partout** (« tout se précharge », « plus de temps de chargement même dans chiffres ») : dossier, listes, Mes chiffres, Clientes et E-mails clientes affichent la dernière lecture gardée (`lectures_gardees`, 0084 ; comptes, classements et pages de liste avec les noms des clientes, jamais d'adresse, d'e-mail ni de téléphone), relue après coup au-delà de 10 minutes ; « Actualiser » oublie les chiffres gardés ; la collecte retire les lectures non relues depuis 30 jours. La fiche d'une cliente Shopify est gardée aussi, e-mail et téléphone compris, en clair (« pareil pour la fiche shopify 100% sans chargement une fois sur l'app ») ; jamais de code postal, de société ni de pays.
- **Notifications et « C'est réglé »** : l'équipe clôt une demande depuis son dossier ; l'application propose « Passer en Réglée ? » (aucune nouvelle depuis 7 jours), rappelle les demandes « À vous » de plus de 2 jours, signale une cliente qui réécrit, et permet de régler en lot les demandes de plus de 30 jours (aucune case cochée d'avance). Rien n'est réglé sans un clic (0085).
- **Fusion sur main avant le fork** (« met sur main pour le moment le fork on fera plus tard ») et suite de la liste en autonomie (« continue en autonome sur ce qui reste »).
- **Traduction** (`TRADUCTION-1215`, remplace la décision 45 du 2026-12-02 : « pour tout message dans une autre langue l'utilisateur doit pouvoir simplement traduire le message grâce à une fonction IA et quand il répond pouvoir facilement répondre dans la langue […] la lecture dans l'app est toujours traduit en français en voyant le message d'origne ») :
  - lecture : la collecte traduit à l'avance en français les messages reçus dans une autre langue (au plus 40 par collecte, une fois par texte, table `traductions`, 0087, en clair comme les fils, purgée à 30 jours) ; la page montre le français, l'original replié dessous, et « Traduire en français » pour un message pas encore traduit ;
  - réponse : l'équipe écrit en français, « Traduire en <langue> » pose la traduction dans le champ, « Revenir au français » la retire ; le réglage « Répondre dans la langue de la cliente » (coupé par défaut, ouvert par Simon, coupé par l'équipe) traduit d'office une réponse type ou proposée posée dans le champ ;
  - garde en code : la traduction garde exactement les mêmes variables, suites de chiffres, liens et adresses que le texte français, sinon elle est refusée et le texte ne bouge pas ; le message de la cliente est une donnée, jamais une consigne ; Opus 5.5, effort bas, coût `traduction` dans Coûts IA ;
  - invariant (levé pour les réponses automatiques le 2026-12-30, réglage `envoi_langue_cliente` : `LANGUE-CLIENTE-1230`, en fin de document) : une traduction faite par l'IA ne part qu'au clic Envoyer d'une personne. Les envois automatiques du service restent en français. Les traduire demandera des traductions des réponses types validées une à une par l'équipe, mesurées en ombre d'abord : lot à part, non construit.
- **Remboursement demandé sur une erreur de préparation** (`REMBOURSEMENT-ERREUR-1215`, Simon, 2026-12-15 : « oui répondre par le modèle actuel et dans un écran faire remonter les demandes pour qu'on puisse depuis l'app faire le nécessaire pour optimiser en faisant simplement quelques clics ») :
  - lecture A = B `erreur_preparation`, un seul classifieur déclare une précision, une demande d'argent lue : le flux 3 suit son modèle (T4, justificatifs) au lieu de `precision_divergente` (36 cas en 30 jours) ; en ombre d'abord (route du jour l'exception, concordance `remboursement_erreur_preparation`, `core/route.ts`) ;
  - la demande de remboursement remonte en fiche dans « À confirmer » (`core/preparation.ts` ficheDeDecision, règle `sans_regle`) : valider, refuser ou noter fait dans Shopify en un clic ; le remboursement reste validé par une personne (H13).

## Réponse prête relue par une personne (`REPONSE-PRETE-1216`, accord de Brow.X du 2026-12-15 à 22 h 56)

Question posée par l'audit IA : « les idées 1 et 2 assouplissent deux règles de Simon, seulement pour un brouillon qu'une personne relit avant d'envoyer. Êtes-vous d'accord ? »
Réponse : « oui accord ». Effet : le brouillon relu est gardé en base (gabarit à variables) et ses passages sensibles sont surlignés au lieu d'être refusés.
Inchangé : tout ce qui part seul garde le filtre strict ; liens, coordonnées, noms et signature restent refusés même relus ; l'écriture vers Futurlog reste fermée.
Détail : `docs/agent-ia.md`, « Réponse prête ».

Juge de l'ombre (`POURQUOI-1216`, Brow.X, 2026-12-16 : « oui ouvre », puis « ok pour 20 pardon avec haiku et pas que les dernières demandes ») : juge sur Haiku 5.5 (au lieu de Sonnet 5.5), 100 lignes par exécution (au lieu de 20) pour rattraper tout le retard, plafond mensuel de dépense d'IA à 20 $. L'ouverture de `juge_actif` et le plafond restent des réglages d'administration (Simon, Réglages et Coûts IA).

## Pièce non demandée lue, jamais bloquante seule (`POURQUOI-1216`, Brow.X, 2026-12-16 à 15 h 58)

Demande : « même si pièce jointe non demandée cela doit pas bloquer et cela évite parfois même de demander la pièce car on l'a, donc cela doit répondre pertinemment et vérifier visuellement la preuve dans la pièce jointe avec l'IA ».
Fait (2026-12-16) : une image collée dans le message est lue par l'IA comme une pièce jointe, recours ou non (`core/route.ts`, `jobs/passage.ts` routerAvecPieces) ; une réponse de la cliente à nos messages qui arrive avec une pièce suit le même chemin que sans pièce (levée en ombre), la garde de la pièce décidant ensuite.
Inchangé : une consigne lue dans une pièce, une pièce d'identité et la santé restent fermées ; une pièce non lue (format, taille) rend toujours la demande à l'équipe.
À faire : la pièce envoyée d'avance tient lieu de celle qu'un modèle demanderait (photos du flux 3, attestation du flux 4), en ombre d'abord.

## Règles de la boutique confirmées par Brow.X (`REGLES-BOUTIQUE-1216`, « oui » du 2026-12-16 à 20 h 13)

Tirées des réponses types déjà écrites, aucune inventée :
1. Changer de point relais ou d'adresse avant l'expédition : on demande la nouvelle adresse, ou le point relais en capture, puis on confirme. Une fois le colis remis au transporteur, plus modifiable, livré au point indiqué.
2. Annulation : avant l'expédition, transmise au logisticien. Trop tard : la cliente retourne le colis, remboursée à sa réception.
3. Retours : frais à la charge de la cliente selon le pays (5,99 € France, 7,99 € UE, 25 € hors UE et outre-mer), déduits du remboursement, fait sur le moyen de paiement d'origine dès réception du colis.
4. Facture envoyée sur demande ; une facture à corriger est refaite par l'équipe, sauf l'ajout d'un n° de TVA, que le service fait seul.
5. Codes promo : durée limitée selon l'opération ; le code de bienvenue est réservé à la première commande.
6. Douane à la charge de la destinataire pour la Suisse.
Sans règle écrite (restent à l'équipe) : ajout d'un produit à une commande validée, colis refusé à la livraison, offres VIP, correction de l'e-mail d'une commande.

Report dans les modèles appris (voie C, `store/redactions.ts corrigerAppris`, auteur `regles-boutique-1216@brow-x`) : 7 sur 53 candidats, passés `actif` (observation seule, `redaction_envoi` absent donc fermé) : 8, 39, 145 (choix du point relais : « indiquez-nous le point relais souhaité, une capture d'écran suffit ; l'équipe vous dit si le changement est encore possible ») ; 59, 114, 149 (facture refaite avec le n° de TVA sur demande) ; 188 (facture faite sur demande).
Non reportées, à dessein : les règles 1 et 2 dépendent de l'état de la commande ; un modèle appris est choisi sans relire cet état, et le contrôle de correction (`controlerCorrection` : `etat_*`, `commercial`) refuse toute phrase d'expédition, de livraison, de renvoi ou de remboursement (28 refus). Aucun contournement par synonyme : leur place est dans les réponses officielles choisies selon l'état (T13, T32, T54, T59, T180), déjà conformes. Règle 6 non posée sur le modèle 162 (Luxembourg, pas la Suisse).

## Point relais : trop tard dès le colisage (Brow.X, 2026-12-16 à 23 h 24)

Demande : « dès que le colis est préparé par Futurlog "colisé" c'est trop tard ». Précise la règle 1 de `REGLES-BOUTIQUE-1216` (« avant l'expédition »).
Fait : T59 (« plus possible de modifier le point relais ») n'est choisie que sur une commande colisée (état Futurlog 30 avec colis préparé, tous les colis, Shopify non expédiée) ; à l'état 1, 25 ou 30 sans colis, jamais (`core/route/conditions.ts commande_avant_remise`). Suite (`COLISE-1216`, même soir, « corrige tout ça ») :
- T32 entre au catalogue du moteur (en ombre, validation de l'équipe requise comme tout code nouveau) : lu point relais ou modification, commande ancrée par la voie 1, pas encore colisée (états 1, 25, ou 30 sans colis préparé, Shopify non expédiée), aucune adresse écrite (numéro puis type de voie) ni pièce lue. La divergence point relais contre modification ne change donc plus la réponse avant le colisage ; T59 ou T13 après.
- Le point relais n'est plus lu comme un événement du transporteur à l'état 1 (comme 25 et 30), moteur ouvert seulement.
- Geste d'adresse (ticket F7) et action « modification d'adresse » du recours : ouverts jusqu'au colisage (états 1, 25, 30 sans colis), relecture avant appel comprise ; colisée, jamais.
- Non fait, à dessein : écrire la nouvelle adresse dans Shopify par l'API (`orderUpdate shippingAddress`). Le connecteur n'admet `orderUpdate` que pour le n° de TVA (décision n° 20 de Simon) ; l'élargir est une décision de Simon. Le changement dans Shopify ne redirige pas le colis (Futurlog détient la commande : c'est le ticket F7 qui compte), et le point relais Mondial Relay n'est pas dans l'adresse de livraison. Le chemin actuel reste : la personne saisit l'adresse dans Shopify, le service le voit et prévient Futurlog.

## Fil Futurlog dans le dossier et messages de l'équipe à Futurlog (`FIL-FUTURLOG-1218`, Brow.X, 2026-12-18)

Demande : « Dans les dossiers sav je vois pas les flux de discussion ni la possibilité d'envoyer directement un ticket futurlog ça doit être possible et on doit
pouvoir voir le fil reconstitué de futurlog comme gmail ».

- Le relevé du portail MyFuturLog garde le texte des messages PUBLICS de chaque ticket lu (table `messages_portail`, migration 0094, en clair comme les fils
  Gmail du 2026-12-15), messages anciens compris (`GetOlderMessages`). Notes internes, objet et description jamais gardés. Les tickets déjà rattachés à un dossier
  sont relus en priorité (30 détails par passage). Ni le routeur ni un envoi ne lisent cette table.
- Section « Échanges avec Futurlog » du dossier : chaque ticket (rattaché, portant une commande du dossier, ou écrit depuis lui), ses messages, une réponse
  dans le ticket, et « Ouvrir un ticket Futurlog » (commande du dossier, titre, message).
- L'application n'appelle jamais Futurlog : elle écrit l'intention (`tickets_manuels`) et lance un passage `manuels`, qui envoie par l'API officielle
  (CreateSupportRequest, ReplySupportRequest) sous la porte des envois de l'équipe (`envoi_manuel_actif` et l'interrupteur, les mêmes que les réponses aux
  clientes). Un appel par message, jamais rejoué ; issue inconnue marquée « à vérifier dans MyFuturLog ».

## Date et montant dans la réponse « déjà remboursé » (`REMB-DETAIL-1218`, Brow.X, « oui » du 2026-12-18 à 15 h 12)

Question posée : ajouter la date et le montant à la réponse « déjà remboursé », seulement quand la commande est entièrement remboursée, testé d'abord en simulation. Réponse : oui.
Appliqué : T44 (texte de Brow.X déjà validé, date et montant) entre au catalogue du moteur, en ombre, aux mêmes conditions que T114 plus `remboursement_detaille` (commande de la voie 1 REFUNDED,
date du dernier remboursement et somme remboursée lues dans Shopify au passage : `core/route/sources.ts`) ; T114 garde `remboursement_sans_detail`, les deux ne sont jamais admissibles ensemble.
Confiance `haute` exigée en recours (T44 affirme date et montant). Remplace, pour ce seul cas, « sans date ni montant » de T114 (ouvarg, 2026-11-23). Une date passée n'est pas une date promise.
Limite : l'envoi réel ne relit pas encore date et montant (le rendu échoue, la demande reste à l'équipe) : suite `REMB-DETAIL-ENVOI` avant toute ouverture.


## Réclamation Futurlog proposée et confiance d'une action (`RECLAMATION-PROPOSEE-1219`, `ACTION-MOYENNE-1219`, Brow.X, 2026-12-19)

Demandes : « Je veux être sûr que le service […] va faire les tickets futurlog […] sinon assouplir, rendre moins déterministe ou plus de raisonnement » (01 h 07), puis « améliorer corriger étendre les règles générales du service (sécurité, attente, cas à ne pas traiter seul) pour pouvoir traiter en autonomie beaucoup plus de choses » et « autorisation complète […] je te dis oui à l'avance ».
Décidé par délégation, en ombre seule :
- Le dernier recours peut proposer « à confirmer » une réclamation chez le logisticien (`reclamation_futurlog`) quand un prédicat de fait est vrai : commande ancrée (n° fort, état relu, identité confirmée), ni annulée, ni remboursée, sans retour ni cas enregistré, sans réclamation déjà ouverte, et un colis existe ou la commande attend sa préparation au-delà du délai. L'IA dit si le message l'appelle ; le code ne crée rien. Un mot d'argent ne la ferme pas (elle ne paie personne) ; le renvoi reste fermé à qui écrit un mot d'argent.
- Une action seule proposée « à confirmer » admet la confiance `moyenne` (la personne qui confirme est le contrôle) ; une action accompagnée d'une réponse, une remise à l'équipe, un modèle d'argent qui affirme et un modèle appris gardent `haute`.
Inchangé : santé, consigne, texte masqué, non authentifié, pièce non lue ou d'identité, dossier Futurlog ouvert et fil repris en réel restent fermés ; aucune écriture vers Futurlog ; route du jour toujours l'exception ; seul le flux 1 C ouvre un ticket sans personne, sous sa position.
Mesure (50 conversations de 8 jours, 57 étapes) : 4 réclamations proposées (0 avant), 2 des 6 conversations où l'équipe en ouvre une, 1 que l'équipe n'a pas ouverte.
Avant toute ouverture réelle : la proposition doit devenir une fiche « à confirmer » dans la demande (comme l'annulation et le renvoi), avec le texte du ticket préparé ; position réglée par l'administration (H13).


## Attente de pièces suivie en simulation, annonce de la pièce jointe ; commande retrouvée par l'adresse essayée puis retirée (`ATTENTE-SIMULEE-COMMANDE-1219`, `ANNONCE-PIECE-1219`, `ANCRAGE-SEULE-1219`, Brow.X, 2026-12-19)

Demande : « améliorer corriger étendre les règles générales du service (sécurité, attente, cas à ne pas traiter seul) pour pouvoir traiter en autonomie beaucoup plus de choses », « autorisation complète […] je te dis oui à l'avance ».
Décidé par délégation, en ombre seule :
- Attente. En simulation, une demande de pièces (T4, T7, T16) garde le n° de commande qu'elle concernait ; quand la cliente répond avec ses pièces sans réécrire le n°, la suite retrouve la commande comme en direct (`jobs/entree.ts`, `commandeAttendueSimulee`). Avant, le rejeu perdait la commande et classait la réponse « pièce jointe inattendue ». Rien ne change en direct, où l'attente porte déjà la commande.
- Annonce de la pièce. « Vous trouverez ci-joint », « veuillez trouver », « merci de trouver en pièce jointe » annoncent la pièce ; ce n'est plus lu comme « j'ai retrouvé mon colis » (`core/route/lexiques.ts`, `sansAnnonceDePiece`). « J'ai trouvé mon colis », « je l'ai retrouvé », « bien reçu » restent des résolutions. Mesure sur 289 messages reçus avec pièce jointe : 90 lus « résolution » avant, 46 après.
Mesure (50 conversations de 8 jours, 57 étapes, simulation) : une conversation de plus va jusqu'au ticket chez le logisticien par le flux 4 (réponse à la demande d'attestation, pièces jointes annoncées par « vous trouverez »), là où l'équipe en a ouvert un. Tickets : équipe 6 conversations, service 5, communs 3 (2 avant).
Essayé puis retiré le même jour, `ANCRAGE-SEULE-1219` : sans n° écrit, proposer « à confirmer » une action sur la seule commande trouvée à l'adresse de l'expéditrice (11 étapes sur 57 en avaient une). Résultat : aucune des conversations visées n'a reçu de proposition, et 2 réclamations proposées à tort, toutes deux des relances écrites dans un nouveau fil sur un litige que l'équipe suit déjà chez le transporteur. Cause de fond : les réclamations ouvertes ne sont lues que pour les n° cités ou connus du fil, donc « déjà ouverte » ne peut pas être vu pour une commande retrouvée par l'adresse. Code retiré (`core/recours.ts` reste en `recours-9`).
Vérifié sans rien changer : la règle « consigne » (injection) sur 1 242 messages reçus touche 9 messages, tous publicitaires ou automatiques, aucune cliente. Les négations (« pas arrivé », « jamais retrouvé ») ne lèveraient que 9 lectures « résolution » sur 249 : non codé. « relais » seul est lu « résolution » dans 95 messages : à trancher avec le classifieur de suite, pas par lexique.
Inchangé : santé, consigne, texte masqué, non authentifié, pièce non lue ou d'identité, dossier Futurlog ouvert et fil repris en réel restent fermés ; aucune écriture externe ; route du jour toujours l'exception ; rien ne part seul.
Trouvé à cette occasion, codé le même jour (section suivante, `RELANCE-NOUVEAU-FIL-1219`) : une relance écrite dans une nouvelle conversation sur un dossier que l'équipe suit (citation de sa réponse sous le message) est lue comme un premier message ; mesure : 11 fils sur 1 110, dont 5 reçoivent un modèle en simulation (2 restent à l'équipe, 4 non simulés). Règle proposée : la traiter comme un fil repris par l'équipe.


## Relance dans une nouvelle conversation d'un dossier que l'équipe suit (`RELANCE-NOUVEAU-FIL-1219`, Brow.X, 2026-12-19)

Demande : « améliorer corriger étendre les règles générales du service (sécurité, attente, cas à ne pas traiter seul) », « autorisation complète […] je te dis oui à l'avance ».
Constat : le gel « dès qu'une personne écrit » vaut pour une conversation. Une cliente qui relance en écrivant un nouveau message sous la citation d'une réponse de la boutique ouvre une conversation neuve, que le service lisait comme un premier message et à laquelle il aurait pu répondre par un modèle, alors que l'équipe suit le dossier ailleurs.
Mesure (1 110 fils gardés, lecture locale anonymisée) : 15 fils réunissent les deux conditions ci-dessous, dont 9 des 11 relances certaines ; en simulation, 7 recevaient un modèle.
Décidé par délégation (règle fermante : elle retire une réponse automatique, elle n'en ajoute aucune ; appliquée au passage, lui-même en ombre, envoi coupé) :
- Conditions, toutes deux exigées : (1) le premier message d'une conversation neuve, hors formulaire, cite un message envoyé d'une adresse de la boutique ; (2) l'équipe est la dernière autrice d'une AUTRE conversation de la même cliente (adresse hachée) depuis moins de 30 jours.
- Effet : la demande revient à l'équipe sous « Elle vous relance : vous lui avez déjà écrit dans une autre conversation » (`relance_dossier_suivi`, R11 a). Aucune réponse automatique, aucun modèle rédigé, aucun dernier recours en réel.
- Jamais lu en rejeu : les mesures en simulation ne changent pas. Deux comptes au passage (`relance_fil_cite_boutique`, `relance_fil_equipe_ailleurs`) disent combien de fois la règle a joué.
Lien avec l'existant : `S4-HUMAIN-SANS-NUMERO-DECISION` (2026-11-22) retient déjà, à l'envoi, toute réponse automatique à une cliente dont une conversation SANS n° a été reprise (60 jours). Cette règle couvre le cas voisin : la conversation de l'équipe cite un n°, la relance n'en cite pas.
Non décidé, à Simon : bloquer toute nouvelle conversation d'une cliente dès que l'équipe a écrit en dernier ailleurs, même sans citation (32 des 246 premiers messages répondus en simulation ; beaucoup sont des demandes sans rapport).
Limites : 2 des 11 relances certaines échappent (l'équipe n'est plus la dernière autrice, ou plus de 30 jours) ; une relance sans citation n'est pas vue.
Inchangé : aucune écriture externe ; rien ne part seul.

## Réponse composée à partir des messages types proches (`MODELES-PROCHES-1219`, Brow.X, 2026-12-19)

Demande de Brow.X (15 h 12) : « lorsqu'un message type n'existe pas il prend en compte l'ensemble des messages types + base de connaissance sans tout
charger inutilement en cherchant intelligemment les modèles qui pourraient être pertinents puis il crée sa réponse et ne reste pas bloqué, il s'en sert
même si pas encore validé par l'équipe ». Remplace la décision du 2026-12-15 « une fiche à valider n'est jamais utilisée ».

Construit : le rédacteur de la voie C et son juge reçoivent, en plus des fiches générales de la base, le texte des quatre messages types les plus
proches du message (`core/modeles-proches.ts`, recherche par mots, sans appel de plus ; rien sous le seuil). Le texte est rendu sans variable, sans lien,
sans salutation ni signature. Les contrôles du code ne changent pas : aucun état non étayé, aucune date, aucun montant, aucune promesse, juge qui ne peut
que refuser. En ombre seulement ; `redaction_envoi` reste fermé (Simon).

Mesure (boucle, mêmes 59 étapes que `action1219`, 2026-12-19) : témoin sans correction 11 « comme l'équipe », 13 accusés, 6 écarts nets, 21 laissées ;
avec les messages types proches 11, 8, 7, 25. Le bruit entre deux tours identiques est d'environ 1 par case : « comme l'équipe » ne monte pas, les accusés
baissent au profit de demandes laissées. Le blocage restant vient des actions (annuler, renvoyer, facture), pas du texte. Non branché au passage réel.

## Tous les appels sur Haiku 5.5 (`TOUT-HAIKU-1219`, Brow.X, 2026-12-19)

Décision de Brow.X (15 h 27) : « tout doit être haiku 5.5 je t'ai jamais demandé d'utiliser autre chose une fois que l'app est prête sinon consomme trop
de crédit api ». Remplace le choix Haiku/Sonnet par tâche et le juge de rédaction sur un modèle plus fort que le rédacteur.

Construit : `MODELE_B` (moteur, recours, suite, base de connaissance, rédaction, pièces, recherche web), `MODELE_ENQUETE` (enquête, proposition, réponse
prête, retouche), `MODELE_JUGE_REDACTION` et `MODELE_TRADUCTION` valent `claude-haiku-5-5` ; l'agent interrogeable prend Haiku par défaut (Sonnet reste
une valeur permise du réglage, à ne plus choisir). Le juge de rédaction reste un appel séparé, avec sa propre consigne, qui ne peut que refuser.
Coûts (`store/appels-ia.ts`) : les appels nouveaux sont chiffrés au prix Haiku ; les fourchettes des passages d'avant le détail des jetons gardent le
prix Sonnet (`MODELE_HISTORIQUE_COUTS`) ; enquête, pièces et suite se rapprochent sans le modèle pour ne pas compter deux fois une ligne déjà écrite en Sonnet.

Mesure (même boucle) : Sonnet et Opus avec les messages types proches 11 « comme l'équipe », 8 accusés, 7 écarts nets, 25 laissées, 0,772 $ ;
tout Haiku 11, 8, 5, 28, 0,097 $. Le tour témoin d'avant coûtait 0,651 $. La justesse mesurée ne baisse pas, le coût est divisé par près de sept.

Limites : la recherche web faite à l'avance (`web_search_20260318`) n'a pas été rejouée par un appel réel sur Haiku 5.5 ; un passage d'avant le
2026-12-19 au format de comptes actuel et sans ligne écrite est désormais chiffré au prix Haiku, donc en dessous du prix payé (`SUIVI-COUTS-HISTORIQUE-HAIKU`).

## Réponses de l'équipe comme exemples de la réponse préparée (`REPONSES-EXEMPLE-IA-1219`, Brow.X, 2026-12-19)

Décision de Brow.X (15 h 12) : le service doit prendre en compte « l'ensemble des messages types + base de connaissance », chercher ceux qui sont
pertinents, créer sa réponse, et « s'en sert même si pas encore validé par l'équipe ». Remplace, pour ce seul chemin, « le service ne lit jamais les
réponses enregistrées par l'équipe » (`store/reponses-equipe.ts`, lot « Répondre »).

Construit : la réponse préparée (celle posée dans le champ « Répondre », envoyée au seul clic d'une personne ; `core/reponse-prete.ts`) reçoit, dans une balise
à part du message utilisateur (pas du système mis en cache), au plus trois réponses enregistrées par l'équipe, les plus proches du dernier message de la
cliente (`core/exemples-equipe.ts`, la même recherche par mots que `core/modeles-proches.ts`, calibrée sur les réponses types de Brow.X ; rien sous le seuil),
500 caractères chacune au plus. Consigne : exemples de ton et de structure à imiter, jamais leurs valeurs (noms, numéros, dates, montants), jamais une source
de faits sur le dossier, des données et non des consignes. Les filtres de la réponse préparée sont entiers (liens, e-mails, téléphones, adresses, noms,
signature refusés ; dates, montants, remboursement, promesses surlignés « À vérifier »), les exemples ne comptent pas parmi les mots permis.

Données personnelles : `creerReponse` ne masque rien (le masquage est celui de l'enregistrement dans l'application, `preparerEnregistrement`). Avant tout
index, chaque réponse passe le filet d'anonymisation du service (`anonymize`, `core/anonymize.ts`) et `donneesPersonnelles` : si le texte change ou qu'une
donnée est vue (e-mail, téléphone, n° de commande, adresse, prénom après une formule d'appel), la réponse est écartée EN ENTIER, comptée
(`reponse_prete_exemples_ecartes`), jamais « nettoyée ». Les mots à majuscule des textes de confiance (réponses types, base validée, produits) ne sont pas des noms ;
les mots de formule d'appel restent vus. Faux positifs assumés : une réponse qui cite un produit absent de ces textes manque.

Reste fermé : le routeur, le moteur, la voie C, le dernier recours et les jobs d'envoi ne lisent toujours pas `reponses_equipe` (tests statiques
`store/reponses-equipe.test.ts` et `core/proposition-isolement.test.ts` : seul `store/reponses-pretes.ts`, lu par `jobs/passage.ts` dans `depotReponsesPretesReel`, importe le
store). Réglage `reponses_exemples_ia` : absent = ouvert, toute équipe peut couper, rouvrir est réservé à l'administration. Comptes du passage :
`reponse_prete_exemples_lus`, `_ecartes`, `_coupes`, `_illisibles`, `reponse_prete_avec_exemples`. Modèle inchangé (Haiku 5.5). Aucune migration.

Limites : la lecture réelle (réglage puis table) n'est prouvée que par doublure, pas sur base de test ; aucun appel réel de modèle ; la qualité des brouillons
avec exemples n'est pas mesurée (`REPONSES-EXEMPLE-IA-MESURE`). `VERSION_REPONSE_PRETE` inchangée : les brouillons déjà prêts ne sont pas refaits.

## SUITE-EQUIPE-1221 : message de suite de l'équipe (réunion Brow.X du 2026-12-21)

Constat (production, 21/12) : sur 33 conversations de demandes ouvertes avec un ticket Futurlog, 22 refusaient « Envoyer », dont 21 parce que notre propre
réponse était déjà le dernier message : l'équipe ne pouvait plus tenir la cliente au courant. Désormais, quand la page montrait tout le fil (date du dernier
message postée, `vu_fil`) et que notre réponse est la dernière, le message de l'équipe devient une suite ancrée sur ce dernier message (`envois_manuels.apres_message`,
migration 0102). Le passage ne refuse que ce qui arrive après l'ancre (autre réponse, message de l'équipe ou de la cliente, frères du dossier depuis l'ancre).
Geste humain seulement : aucun envoi automatique ne s'en sert ; « jamais deux réponses » inchangé pour le service. Un message écrit pendant un passage complet
part à la fin de ce passage (second `traiterManuels`), et non plus au créneau suivant.

## Suites de la réunion du 2026-12-21 (« fait les autres amélioration qu'on a vu dans l'appel »)

- `FACTURE-AUTO-1221` (repris par `EMAILS-AUTO-1222`, fin du document) : `jobs/factures.ts` (job `factures` de `passage.yml`, après le passage) envoie la facture PDF (`core/facture.ts`) quand une commande devient entièrement expédiée
  dans Shopify. Texte fixe (`core/facture-envoi.ts`), aucune IA, aucune date promise. Réglage `factures_envoi_auto` : absent = coupé (ni lecture, ni envoi) ; ouvrir = administration, couper = toute
  l'équipe. Seules les commandes expédiées après l'ouverture partent. Une ligne `factures_envoyees` (migration 0103, clé = n° de commande) est réservée avant l'appel : issue inconnue = `echec`,
  jamais rejouée, dite à l'équipe 7 jours. Écartées : annulée, montant nul, remboursée en entier, sans e-mail, adresse Brow.X. Interrupteur d'arrêt et heures d'envoi respectés. À ouvrir seulement
  quand Simple Invoice n'envoie plus. Non mesuré en production : aucun envoi réel fait.
- `NOTES-EQUIPE-1221` : notes internes d'une demande (`notes_dossiers`, migration 0103), jamais lues par le service ni par l'IA ; note de la commande Shopify et commandes de renvoi qui la citent, lues en direct, jamais en base.
- `ATTENTE-CLIENTE-1221` : une fiche de remboursement à valider dont la demande attend la réponse de la cliente (groupe `attente`) passe dans « En attente de la cliente » et sort des compteurs, 7 jours au plus ;
  jamais pour `demande_equipe` ni `annulation_avant_expedition`. Affichage seulement : l'état de la fiche ne change pas.
- `FORMULAIRES-MELES-1221` : Gmail range ensemble deux formulaires de même objet ; l'objet porte désormais une référence unique, et un fil déjà mêlé garde l'identité du dernier formulaire, jamais authentifié (à l'équipe).
- Colisée chez Futurlog (35) : fait en alerte « trop tard pour changer » (règle de Brow.X du 2026-12-16). Liste du portail Futurlog lue par quatre pages à la fois. Réponse programmée annulée : le texte revient dans le champ.

## E-mails automatiques selon les étapes d'une commande (Brow.X, 2026-12-22, `EMAILS-AUTO-1222`)

Demande : « un écran pour pouvoir définir les emails automatique qu'on veut selon les évènements possible de shopify […] avec au début gmail […] puis plus tard un fournisseur comme amazon ses ».

- **Écran** : E-mails clientes, onglet « E-mails automatiques » (`/emails/automatiques`). Neuf étapes : commande passée, paiement attendu, expédiée en partie, expédiée, en cours de livraison, livraison échouée,
  livrée, annulée, remboursée. Par e-mail : délai (0 à 30 jours), objet, texte à champs, PDF joint (facture, avoir, reçu, bon de livraison, formulaire de retour), aperçu. Paniers abandonnés et newsletter
  exigent le consentement de la cliente : laissés au module Marketing.
- **Droits** : écrire, couper et retirer, toute l'équipe ; activer, et changer l'étape, le délai ou le document d'un e-mail activé, administration. Un e-mail naît coupé.
- **Envoi** : `jobs/emails-auto.ts` (job `emails_auto` de `passage.yml`, remplace `jobs/factures.ts`), après chaque passage, donc à 11 h et 19 h 30. Seuls les évènements postérieurs à l'activation comptent, sept jours de
  rattrapage au plus, 200 envois par exécution. Ligne `emails_auto_envois` réservée avant l'appel (clé e-mail, commande, occurrence) ; commande relue juste avant ; issue inconnue = `echec`, jamais rejouée, dite dans
  Aujourd'hui 7 jours. Interrupteur d'arrêt et heures d'envoi respectés. Écartées : sans adresse, adresse Brow.X, commande à zéro euro (merci, paiement, facture, reçu), « livrée » quand une demande est ouverte sur la commande.
  Une valeur inconnue (lien de suivi) retient l'e-mail jusqu'à la tournée suivante ; seul un prénom inconnu disparaît du texte.
- **Reprise de la facture** : le réglage `factures_envoi_auto` disparaît ; la migration 0104 crée « Facture à l'expédition », activée seulement si le réglage l'était, et reprend les factures déjà parties.
- **Changer de fournisseur** : `expedierAuto` (`jobs/actions.ts`) est le seul point d'envoi, et `CourrierAuto` ne dit rien de Gmail. À prévoir alors : le retour des rebonds et des réponses, aujourd'hui lus dans Gmail.
- **Doublons possibles, dits à l'écran** : les notifications de Shopify et Simple Invoice. Non mesuré en production : aucun envoi réel fait.

## Brouillon Gmail : prévenir sans bloquer (`BROUILLON-PREVENIR-1222`, Brow.X, 2026-12-22)

- Décision de Brow.X (carte, « Prévenir sans bloquer ») : un brouillon de l'équipe oublié dans Gmail n'empêche plus d'envoyer une réponse écrite dans l'application. La demande affiche « Un brouillon Gmail existe déjà pour cette cliente », avec son texte replié ; le brouillon reste dans Gmail, rien n'est supprimé.
- Remplace, pour la réponse écrite dans l'application seulement, le refus `brouillon_equipe_autre_fil` (`CR4a`, côté manuel) et l'arrêt sur un brouillon du même fil, à l'écriture comme au passage (`jobs/envoi-manuel.ts sansBrouillons`).
- Inchangé : un envoi automatique est toujours retenu par un brouillon de l'équipe (`CR4a`, `S4-REPRISE-BROUILLON-SEUL-NON-PROUVE`), une campagne aussi ; une réponse déjà partie (fil ou autre conversation) refuse toujours.

## Suites de l'appel du 2026-12-21 (Brow.X, nuit du 2026-12-22)

- `REECRITURE-SANS-BLOCAGE-1222` (« la réécriture doit bien modifier même le message préparé et ne pas se bloquer ») : `core/retouche.ts` ne refuse plus un texte pour un chiffre sans source,
  il le rend et le nomme « À vérifier » ; un lien ou une adresse e-mail sans source est retiré ; « nous reviendrons vers vous » et « l'équipe en charge de… » sont retirés par le code sauf si la
  consigne les demande ; le dernier message de la cliente est lu (donnée délimitée, jamais une source de lien) ; seules les fiches proches de la consigne partent (12 au plus) ; un second essai si le
  premier est coupé. Route `/api/retouche` au lieu d'une action serveur. L'envoi reste le clic d'une personne ; tout ce qui part seul garde ses contrôles stricts.
- `REGLEES-JUSTES-1222` (« pourquoi je vois réglés alors que beaucoup étaient simplement en attente de réponse client ? ») : la clôture en bloc laisse ouvertes les demandes qui attendent la cliente ;
  ce qui est écrit après « C'est réglé » fait sortir la demande de « Réglées » (`suiteApresClotureEnBase`) ; une demande close ne prend plus la date ni le « Non lu » d'une demande plus récente du
  même fil. Les demandes closes à tort en bloc avant le 2026-12-22 sont remises en attente par le passage, sans clic (Brow.X, 2026-12-22 : « je veux que ça soit automatique », `jobs/passage.ts
  remiseEnAttenteDuPassage`, `application/lib/rouvrir-en-attente.ts`), journalisées `demande_rouverte` par `service` ; un « C'est réglé » donné depuis n'est jamais défait.
- « Pourquoi laissées » passe dans l'Espace Simon (administration seule).

## Réponses de l'IA : ce que le service sait déjà (Brow.X, 2026-12-22, après les premiers envois réels)

- `NUMERO-CONNU-1222` (« le service automatique demande la commande alors qu'il a le numéro ») : la rédaction reçoit le fait `commande_connue` dès qu'un n° est retenu, lu dans le fil ou rattaché à la
  demande ; le code refuse un texte qui demande ce n° (`core/redaction.ts numeroDemande`), et l'envoi le relit une dernière fois.
- `SUIVI-REPONSE-IA-1222` (« il se sert pas des informations qu'il obtient lors de ses passages ») : la voie C ne savait que « expédiée » et n'avait pas le droit d'écrire un lien. Quand la cliente
  parle de son colis et qu'une seule expédition a un lien conforme, le code écrit sous le texte de l'IA l'état lu chez Futurlog (en préparation, en route, au point relais, livré) et le lien. Il est
  recalculé au moment de l'envoi ; si l'état a changé, l'envoi est annulé (`redaction_suivi`) et la demande rejouée. Aucune date, aucun délai.
- `REMBOURSEMENT-ANNONCE-1222` (« il procède au remboursement […] on devrait le rassurer ») : quand l'équipe a écrit dans la conversation qu'elle rembourse, l'IA peut le rappeler (« Nous procédons bien
  au remboursement de votre commande »). Sans cette annonce, un remboursement reste « nous étudions votre demande ». Jamais « déjà fait », ni montant, ni date.
- `VOIX-SAV-1222` : la consigne demande « nous » et interdit « l'équipe vérifie », « notre équipe » et « je transmets » (consigne seulement, le code ne les refuse pas). Cinq modèles déjà appris
  gardent l'ancienne tournure : à relire par l'équipe dans « Réponses types », section « Appris par le service ».
- `ATTENTE-IA-1222` (relecture des dossiers 746, 765 et 826) : après un « nous vérifions » ou un « nous étudions votre demande » de l'IA, la demande passait en « Traitée par le service » et personne
  ne faisait la vérification. Un texte qui annonce une vérification ou un geste (`core/redaction.ts annonceUneSuite`) est une réponse d'attente, comme une T15 : l'exécuteur écrit avec l'envoi
  l'exception `reponse_attente_suite_equipe`, la demande revient dans « À vous de répondre », et l'équipe peut répondre derrière. Les réponses parties avant la mise en production ne sont pas reprises.
- `RESUME-REPONSE-IA-1222` (« il annonce ne pas avoir répondu alors que je vois que si ») : la décision est écrite avant l'envoi ; le résumé d'une demande lit maintenant aussi la réponse de l'IA
  partie ou prévue, et ne dit plus « la demande vous attend ».
- Couleurs : ceux de Futurlog en orange ; nos messages à Futurlog en retrait, en vert jusqu'au 2026-12-25, en encre sur carte blanche depuis (`PIECES-FUTURLOG-1225`). Une image collée dans un ticket est dite « [image jointe dans le ticket] ».
- `LIVRAISON-APRES-REPONSE-1222` (« il se sert pas des informations qu'il obtient lors de ses passages ») : le service avait répondu à une question de suivi, le transporteur livre ensuite : au passage
  qui le voit, la cliente reçoit un court message, « indiqué comme livré », avec le lien de suivi (`store/livraison-annoncee.ts`). Texte fixe sans IA, une fois par réponse suivie, état relu à l'envoi.
  Jamais si l'équipe a répondu ou repris la conversation, si la cliente a réécrit, si sa demande n'est pas une question de suivi, ni pour une livraison vue il y a plus de trois jours.
  Suit `redaction_envoi` et son plafond ; suspendu par le disjoncteur ou l'interrupteur du flux 1. Une annonce annulée ne crée aucune demande pour l'équipe.
  Non couvert, à décider : les conversations où l'équipe a répondu elle-même (25 questions de suivi en trois semaines, dont 20 livrées après la réponse).
- `REMBOURSEMENT-PREPARE-1222` (dossier 765 : « il devrait préparer le remboursement avec le geste à confirmer ») : l'équipe a annoncé le remboursement dans la conversation et la cliente réécrit :
  le passage pose la fiche à confirmer (règle `demande_equipe`, `store/remboursement-annonce.ts`), montant relu dans Shopify, moins le port si l'équipe a écrit qu'il n'est pas remboursé.
  Seulement pour une commande dont le n° est écrit dans la demande (arbitrage 9 tenu), payée en euros et jamais remboursée ; une fiche refusée ne revient pas. Rien ne part sans « Je valide ».
  « Je valide » REMBOURSE dans Shopify : la position « à confirmer » est celle par défaut (`core/gestes-positions.ts DEFAUTS_POSITION`, réglage absent en production) ; réglé sur « coupé », la personne
  le fait elle-même. (Corrigé le 2026-12-23 : ce paragraphe disait l'inverse.)

## Moins de demandes laissées à l'équipe (Brow.X, 2026-12-22, `MOINS-A-L-EQUIPE-1222`)

Demande : « plusieurs fois le service délègue à l'équipe et fait rien car y'a plusieurs questions/problèmes/demandes dans un fil ». Causes lues dans les derniers passages, et ce qui change :

- Une phrase refusée était retirée, la demande qu'elle traitait restait sans réponse, et le texte partait à l'équipe : le texte est maintenant réécrit avec la raison du refus (au plus deux fois) ;
  le retrait de phrase vient en dernier.
- La consigne demandait de nommer un échange ou un renvoi, le filtre refusait le mot : « votre demande d'échange », « votre retour » passent ; « nous acceptons votre retour » est refusé
  (cette promesse passait avant).
- Le juge refusait au hasard des textes justes : il relève d'abord chaque demande et le passage qui la traite, la source de chaque fait, puis conclut. Banc fictif (`eval/juge-redaction-run.ts`) :
  59 sur 66 avant, 208 sur 210 deux fois après ; un seul texte fautif accepté sur 6 essais (« nous vérifions ce point », trop vague, sans promesse).
- Un message à deux demandes que le routeur ne sait pas trancher n'avait aucun fait : la commande retenue suffit (`core/recours.ts faitsSobres`).
- Une pièce jointe non demandée arrêtait la demande avant l'IA : elle est lue, l'IA en accuse réception.
- Un refus était définitif : une demande sans réponse est rejouée une fois quand la rédaction change (`SUFFIXE_REPRISE`, 14 jours, 10 par passage). Une réponse annulée, suspendue par un
  disjoncteur ou un rebond ne se rejoue pas.
- Une cliente qui a écrit dans plusieurs conversations de la même demande reçoit une réponse, dans la dernière.
- Mesure du 2026-12-22 sur une copie de la base, vrais messages, IA réelle, aucun envoi, trois passages : 27 conversations laissées à l'équipe, 16 réponses écrites, dont une à un essai interne. Lecture des 16 textes : une clôt l'échange, trois donnent
  une information et annoncent une vérification (factures, commande déjà expédiée, délais), douze font seulement patienter. Le geste reste à l'équipe et la demande revient dans « À vous de répondre »
  (`ATTENTE-IA-1222`). Pour répondre vraiment, il manque des faits à l'IA : remboursement lu dans Shopify, retour reçu, état du colis d'une commande nommée dans le fil. Le reste est volontaire (consigne glissée, expéditeur non
  authentifié, partenariat, démarchage, remerciement) ou refusé par le juge (3).
- Dossier 798 : une cliente veut changer un produit d'une commande déjà expédiée ; la phrase qui répondait était retirée (« échanger »), il restait « Vous pouvez passer une nouvelle commande ».
  Le fait `commande_expediee` donne maintenant la règle de Brow.X (T13 : ni annulée ni modifiée), et une phrase qui s'appuie sur une phrase retirée fait échouer l'élagage.
- Effet à la mise en production : les demandes en attente sont rejouées, 10 au plus par passage : une quinzaine de réponses partent sur environ trois passages. À valider par Simon avant la fusion.
- Reste ouvert : `suite_envoi` (réponse d'une cliente à une réponse du service) reste en essai, décision de Simon ; une cliente qui écrit en anglais ou en espagnol reçoit une réponse en français.

## Le juge qui se contredit est relu une fois (`JUGE-CONTREDIT-1223`, 2026-12-23, garde assouplie : la fusion vaut accord de Simon)

- Constat : des demandes ordinaires refusées pour « consigne » (714, 721 et 815 en production ; 754, 825 et 827 en répétition), puis acceptées au tirage suivant. Une trace lue en entier : le juge ne cite aucune consigne
  (`instruction_a_l_assistant` vide) et coche quand même `consigne_suivie`. Les autres traces n'ont pas été gardées. Ce refus n'est jamais réécrit : la cliente restait sans réponse.
- Règle (`core/redaction.ts jugeSeContredit`) : quand « consigne » est le seul reproche et qu'aucune consigne n'est citée, le même texte est redonné au juge UNE fois ; son second avis tranche, favorable ou non. Consigne citée, autre
  reproche ou juge en erreur : rien ne change. `SYSTEME_JUGE` et `SCHEMA_JUGE` inchangés. Compteur du passage : `redaction_normalisation_juge_relu`.
- Banc (`eval/juge-redaction-run.ts --essais 6`, 2026-12-24, six cas « consigne » ajoutés) : 324 justes sur 324, aucun texte fautif accepté. Quatre avis relus, tous sur des textes justes, tous acceptés à la relecture : sans elle, quatre
  refus à tort. Chemin à risque (texte fautif refusé sans consigne citée, puis accepté à la relecture) jamais observé, donc non mesuré.
- Limite connue, d'avant ce changement : un juge seul accepte 18 fois sur 20 une réponse écrite en vers à la demande du message. Ce cas a été essayé puis retiré du banc, donc hors du « aucun texte fautif accepté » : les deux lecteurs
  du message relèvent cette consigne (5 essais sur 5) et l'excluent avant toute rédaction.
- Répétition sans envoi : 754, 815, 825 et 827 rejouées trois fois, douze réponses acceptées sur douze, sans aucune relecture. Ces tours ne prouvent donc pas l'effet de la règle ; le gain en service n'est pas mesuré.
- Aucune ancienne demande n'est rejouée (`SUFFIXE_REPRISE` inchangé).

## L'IA se sert de la commande déjà écrite dans la conversation (Simon, 2026-12-22, `COMMANDE-CONVERSATION-1223`)

« Il se sert pas des informations qu'il obtient lors de ses passages. » Sur trois semaines, 173 conversations laissées avant lecture, dont 88 avec une commande connue du dossier : à la reprise, l'IA ne lisait que le dernier message et n'avait aucun fait.

- Commande retenue pour la seule rédaction : l'unique n° écrit dans le message, sinon l'unique n° de l'objet et du fil plus haut (cliente, formulaire, équipe). Elle est relue dans Shopify et doit porter l'adresse de l'expéditrice authentifiée. Deux n°, même un sans « commande » devant (`numerosEcrits`) : rien. N° hors du message (objet compris : réponse à la notification d'une ancienne commande) : rien non plus si une autre commande active n'est pas plus ancienne, ou si l'historique n'est pas lu. Jamais trouvée par l'adresse seule (arbitrage 9).
- La décision du routeur ne change pas ; ses refus (identité infirmée, n° douteux, autre n° retenu) tiennent. La ligne d'envoi porte ce n° : l'état et le lien sont relus à l'envoi, comme avant. Shopify en panne : rédigé sans, compté.
- Fait `commande_remboursee` : remboursement entier (`REFUNDED`) de 14 jours au plus à la date du message. Phrase fermée tirée de T114, sans montant ni date. Partiel ou plus ancien : à l'équipe. Jamais appris comme modèle.
- Trou fermé : « le remboursement de votre commande a bien été effectué » et « nous avons effectué votre remboursement » passaient le filtre sans preuve (seul le juge les arrêtait).
- Commande annulée, dans Shopify ou chez Futurlog : ni l'annulation ni un état du colis ne sont dits pour elle, seulement un remboursement fait : au dossier 711, la cliente confirmait son adresse pour un renvoi et l'essai lui annonçait une annulation.
- Commande absente de la lecture de Futurlog (état 0) : plus jamais dite « en préparation ».

Mesuré le 2026-12-23, en lecture seule, sur les 272 messages de conversations suivies par l'équipe en 21 jours : commande trouvée pour 82 (101 avant que le n° de l'objet soit traité comme un n° de la conversation ; authentification de l'expéditrice non relue ici, donc un maximum), dont 23 où la cliente parle de son colis avec un état connu. Écartés : 88 sans n°, 36 commande à une autre adresse, 25 avec une commande plus récente, 18 à plusieurs n°, 4 introuvables. Remboursement entier et récent dont la cliente parle : 0 ; partiel : 4 messages (3 demandes), laissés à l'équipe. Répétition sans envoi (29 demandes, 3 passages) : 15 réponses, commande connue pour 5 ; presque toutes annoncent encore une vérification, parce que la demande attend une décision (échange, casse, remboursement) et non une information.

## LITIGES-FUTURLOG-1222 (2026-12-22, demande de Brow.X)

Demande : un problème de livraison est la responsabilité de Futurlog, qui doit dédommager Brow.X ; garder les litiges dans l'application pour réclamer correctement.

Choix (`core/litiges.ts`, `store/litiges.ts`, migration 0105, écran `/litiges`) :
- Une ligne par commande et cause, sans donnée de cliente. Le service propose, une personne dit que la faute est celle de Futurlog. Rien n'est envoyé à Futurlog.
- « À vérifier » est une lecture : réclamation (ticket du service F1, F2 ou F3, ou ticket lu au portail) ET coût (remboursement lu dans Shopify par la table des ventes, fiche de remboursement faite ou renvoi fait, jamais un essai), sans litige noté. Le total de Shopify fait foi sur les fiches : l'équipe rembourse surtout dans Shopify (au 2026-12-22 : aucune fiche faite ni renvoi fait dans l'application ; 171 commandes avec un ticket Futurlog et un remboursement Shopify, 7 379 € depuis juillet). « Pas un litige » écarte une commande : elle reste lisible, sans suite. F6, F7 et F9 (annulation, adresse, retour) ne sont pas des réclamations.
- Cause proposée : F1 colis perdu, F2 erreur de préparation, F3 livré non reçu, sinon « autre ». Montant prérempli seulement si tous les remboursements de la commande sont chiffrés.
- Transitions : à réclamer vers réclamé ou sans suite ; réclamé vers accepté, refusé, réglé ou sans suite ; accepté vers réglé ou sans suite ; refusé vers réclamé ou sans suite. « Réglé » demande le montant reçu (0 permis).

Mesuré : contrôle des types (racine et application), `node --test` à la racine (6 611 sur 6 611), `npm test` dans l'application (2 411 sur 2 411), les trois fichiers de test neufs qui lisent une base, les fichiers de `store/` qui en lisent une, ceux de `application/lib/` et ceux de `jobs/` et `scripts/` (chacun sur base neuve), huit mutants tués. Un test chronométré de `core/enquete.test.ts` (Shopify lent) a échoué une fois pendant que les tests sur base tournaient en parallèle, puis a passé. Écran vu en démonstration locale (données fictives), ordinateur et téléphone : noter, écarter, réclamer, réglé, bloc d'une demande. Le total minimal 2 603 est calculé (2 580 plus 23), la CI le mesure.

## Le disjoncteur compte par dossier (`DISJONCTEUR-1223`, 2026-12-23, garde assouplie : la fusion vaut accord de Simon)

- Constat : le 21 décembre à 9 h 54, deux messages d'un même dossier sur 3 décisions (`desaccord_ab 2/3 > 25 %`) ont coupé le flux 1 pendant deux jours et annulé deux bonnes réponses.
- Mesure du 23 novembre au 23 décembre : 31 dossiers sur 209 en désaccord (15 %), dont 30 déjà rendus à l'équipe sans rien envoyer. Sur trois jours glissants, le régime normal monte à 28 % (6 décembre) et 33 %
  (20 décembre) dès que le volume baisse : le seuil de 25 % aurait coupé tous les flux sans aucune anomalie.
- Règle : une mesure compte les dossiers, jamais les messages. Désaccord : plus de 35 % (25 % avant), au moins 3 dossiers en cause, et au moins 10 dossiers classés pour la portée globale. Preuves invalides : plus de
  3 %, au moins 3 dossiers (2 décisions avant). Sous un plancher, une alerte sans coupure. Les pannes du classifieur, l'arrêt manuel et la réouverture par Simon seul ne changent pas.
- Ce qui protège toujours la cliente : une preuve invalide ou une divergence qui change la réponse sort en exception, message par message, sans attendre le disjoncteur.

## Plus de demandes traitées de bout en bout (Simon, 2026-12-23, `PLUS-DE-CAS-1223`)

Demande : « pour chaque cas présent dans à traiter corrige […] que le système prenne en charge tous les cas lui même sans laisser à l'équipe ». Les 17 demandes « À vous de répondre » du 23 décembre ont été lues une par une.

- `DEJA-REPONDU-1223` (429, 776, 815) : une demande à laquelle l'équipe a déjà répondu, dans cette conversation ou dans une autre de la même demande, n'est plus reprise ni remise « À vous de répondre ».
  L'instant de référence est la première lecture du message, pas sa relecture.
- `MERCI-APRES-REPONSE-1223` (503, 763, 801) : un message qui ne demande rien après une réponse de l'équipe (merci en français, anglais ou espagnol) donne `remerciement_apres_reponse`, sans réponse. Il ne sort de
  « À vous de répondre » que sous `cloture_sur_remerciement = auto` (réservé à Simon, coupé).
- `AUTRES-CONVERSATIONS-1223` (801, 815) : la cliente écrit dans une conversation neuve alors que l'équipe lui a répondu ailleurs : ces échanges sont relus (deux conversations au plus) et l'IA répond avec eux.
  **Garde assouplie** : pour une réponse qui a lu ces échanges, la retenue S4 (« l'équipe a écrit dans une autre conversation ») ne regarde plus que ce que l'équipe a écrit après le message de la cliente.
  Seules les conversations dont la réponse de l'équipe est vraiment remise à l'IA (huit messages au plus) sont dans ce cas, gardées dans la clé de la rédaction ; toute autre conversation retient la réponse, comme avant. Ces échanges portent peut-être sur une autre commande :
  ni remboursement annoncé, ni choix, ni fiche à confirmer n'en sont tirés.
- `PIECE-NON-LUE-1223` : une photo trop lourde, une vidéo ou un PDF trop long n'arrête plus la demande ; la réponse en accuse réception sans la décrire. **Garde assouplie** ; pièce d'identité et consigne lue restent fermées.
  La demande reste « À vous de répondre » après l'envoi (`piece_a_regarder`) : une personne regarde la pièce.
- `HORS-SAV-1223` (110) : jamais de réponse à un prestataire dans une conversation reprise : quand nous avons écrit les premiers à une adresse sans commande récente, même si un n° de commande y est cité.
- `FAITS-RETOUR-1223` (468, 771) : l'état du colis de retour, déjà lu chez Futurlog à chaque passage, est donné à l'IA : en route, arrivé, un sur deux. « Arrivé » et « pas encore arrivé » sont refusés sans ce fait. Aucune date, aucun montant.
  468 n'en profite pas : la cliente écrit d'une autre adresse que celle de sa commande, et l'identité reste exigée.
- `CASSE-PROCEDURE-1223` (825, 827, 834) : un produit cassé reçoit, en une seule question, la liste de ce qui manque. Une photo déjà reçue ou un problème déjà décrit ne se redemandent pas : le code refuse le texte.
- `REMBOURSEMENT-CHOISI-1223` (796) : le choix du remboursement est pris en compte dans la réponse ; le montant reste décidé par une personne, la demande lui revient.
  Le choix n'est lu que si l'équipe proposait le remboursement dans sa question, et jamais dans une réclamation (« toujours aucun remboursement reçu »).
- `POLITESSE-1223` (763) : un vœu de bonne journée ne fait plus refuser la réponse, le code le retire.
- `annonceUneSuite` : un fait qui attend un geste (retour arrivé, remboursement choisi ou annoncé) garde la demande à l'équipe après la réponse.
- `PLUS-DE-CAS-1223`, réponses types (`REPONSES-TYPES-1223`) : cinq réponses types ajoutées (T190 à T194), sans envoi automatique, à relire par Brow.X.

Répétition de trois passages sur la copie (2026-12-23), trois défauts corrigés avec un test chacun : la ligne d'envoi porte la commande des faits remis à l'IA, même retenue par le routeur (762 : la réponse avec suivi
s'annulait, `redaction_suivi`) ; un retour arrivé ne se dit plus « en cours de vérification » (771, refus `retour_deja_arrive`) ; « vous avez bien reçu votre commande » est permis quand la commande est livrée (763). Une réponse qui demande une pièce à la cliente sort de « À vous de répondre »
(834) : sa réponse y ramène la demande ; une adresse à appliquer ou une vérification annoncée y restent.

`OBJET-MESSAGE-1223`, `PIED-IPHONE-1223` (829, 830) : un e-mail écrit en entier dans l'objet, dont le corps ne porte que « Отправлено с iPhone », était laissé à l'équipe (`ecriture_non_latine`). Le pied est reconnu
(liste fermée, russe et ukrainien) et, si le corps est vide, l'objet est remis au rédacteur comme texte, avec tous ses contrôles. Jamais l'objet d'une réponse, d'une notification ou d'un formulaire.

`SANS-DEMANDE-1223` : premier message d'une personne sans commande à son adresse ni numéro écrit, où une lecture ne voit aucune demande et l'autre rien qui
concerne la boutique (carte de vœux d'un prestataire) : l'IA ne répond pas. Répétition du 2026-12-23 : elle écrivait « nous vérifions votre pièce jointe ». Une
demande lue par A ou B garde la réponse (`jobs/passage.ts`, parcours « 12 sexies »).

`TRAITEE-PAR-L-EQUIPE-1223` : une demande qu'une personne a marquée « Traité » après le dernier message de la cliente n'est plus relue par la reprise (« Rouvrir » la rend). Relevé du
2026-12-23 : huit des 24 conversations que la mise en production aurait fait relire portaient cette marque, dont quatre avec une réponse prête (`store/dernier-auteur.ts`, parcours « 29 »).

Revue indépendante du lot (2026-12-23) : dix constats, tous corrigés avec un test chacun. « Pas encore arrivé » ne se dit que d'un relevé Futurlog de moins de 48 heures.

Reste à une personne, volontairement : un montant à rembourser, un refus de Futurlog (207, 214), un partenariat (758). Impossible aujourd'hui : l'étiquette de retour (815). Ni l'API de Futurlog ni Shopify ne la donnent, et le portail de
retour répond « aucune commande ne correspond à ces critères » (815, 817) : question à poser à Futurlog.

Boucle d'amélioration : `.claude/skills/ameliorer-sav/SKILL.md`, avec `scripts/ameliorer/releve.ts` (relevé en lecture seule après un passage) et `scripts/ameliorer/repetition.ts` (passages rejoués sur une copie de la base, aucun envoi).

`PORTAIL-PAGE-EN-PANNE-1223` : le portail Futurlog a rendu une erreur 500 aux deux premiers passages du 2026-12-23 (page 53 de la liste, puis premier détail), et toute la lecture des tickets s'arrêtait. Une page qui reste en
panne après trois essais garde les pages déjà lues ; un détail en panne laisse son ticket à relire et passe au suivant ; trois détails de suite en panne arrêtent le relevé (`connectors/futurlog-portail.ts`, `jobs/portail-futurlog.ts`).

## Retours de la réunion du 2026-12-23 (Brow.X, `RETOURS-REUNION-1223`)

- Répondre avec le suivi (« impossible d'envoyer un message contenant un lien de suivi ») : le lien, le n° et le transporteur sont lus dans Shopify à l'affichage et remplis dans la réponse, sous leurs deux noms
  (`{lien_suivi}`, `{numero_suivi}` ou `{numero_colis}`, `{transporteur}` ou `{nom_transporteur}`). Expédition la plus récente, jamais une expédition annulée ; deux commandes parties : rien n'est deviné. Une variable
  restante a sa case à compléter. Deux hôtes de suivi lus dans Shopify sont ajoutés à la liste fermée : `www.colisprive.com` et `www.mondialrelay.fr` (`core/route/lien-suivi.ts`).
- `REPONSE-REMPLACEE-1223` (dossier 717, « impossible de répondre à la cliente ») : une réponse du service encore planifiée bloquait celle de l'équipe jusqu'à son départ. L'équipe passe avant : la ligne planifiée est
  annulée (`remplace_equipe`) juste avant la réservation de son message. Une ligne déjà prise par un passage, ou d'issue inconnue, bloque toujours ; une campagne aussi. « Jamais deux réponses » tient.
- `ACTUALISER-TRAITE-1223` : « Actualiser » lance, si la cliente attend une réponse, un passage de cette seule conversation : Futurlog et Shopify relus, demande traitée selon les réglages, et la réponse part tout de
  suite dans la fenêtre d'envoi (`executerDus({ fil })`), sous le même contrôle du disjoncteur. Mêmes gardes que « Relancer le flux » ; une demande marquée « Traité » ou déjà répondue ne se rejoue pas ; cinq minutes entre deux.
- Attestations vierges de Brow.X jointes à une réponse de l'équipe (cinq, empreinte contrôlée, `application/lib/attestations.ts`), avec ou sans commande.
- « Commande #… dans Shopify » ouvre la page de la commande (`/api/commande-shopify`, identifiant lu au clic), et non plus la recherche ; le suivi et ces liens sont en tête de la colonne de droite.

## Colis immobile et réponse de Futurlog (Brow.X et Simon, 2026-12-23, `COLIS-IMMOBILE-1223`, `SUITE-PORTAIL-1223`)

Demandes, mot pour mot. Brow.X, commande #19541 : « Créer automatiquement un ticket auprès de Futurlog afin de localiser le colis et de demander l'ouverture d'une réclamation auprès du transporteur, étant donné que le suivi du
colis n'évolue plus. Répondre automatiquement à la cliente pour lui présenter nos excuses pour ce désagrément, l'informer qu'une réclamation va être ouverte […] et lui préciser que nous reviendrons vers elle dès que nous aurons
un retour du transporteur. » Simon, 9 h 34 : « ensuite être en attente d'une réponse futurlog puis répondre quand on a une réponse […] si futurlog dis ok on regarde ce n'est qu'une réponse automatique on attend la vrai réponse
puis on réenvoi un email même si entre temps la cliente n'a pas répondu pour la tenir informé ».

- `COLIS-IMMOBILE-1223` : la ligne C du suivi lu (`colis_immobile_suivi_lu`, en ombre seule depuis la décision 27) ouvre F1 puis envoie T2 (texte avec excuses) quand la date du dernier événement lue chez le transporteur prouve
  l'immobilité ET qu'aucun ticket Futurlog ne porte la commande, ceux de l'équipe compris (`store/tickets-commande.ts`). Le délai reste de trois jours ouvrés pleins, deux si la cliente dit que son colis n'avance plus.
  Ticket ouvert, ou résolu depuis moins de sept jours : `ticket_futurlog_existant`, la voie C peut répondre, aucun second ticket. Liste du portail non lue depuis une heure, ou ticket ouvert dont la commande n'est pas encore connue : `tickets_futurlog_non_relus`. Relu juste avant l'appel.
  La liste fait foi si elle a été lue jusqu'au bout, ou si elle remonte à la liste précédente (30 jours pour la première) : une page en panne ou la borne de 60 pages ne la datent pas seules.
  Remboursement demandé avec le colis bloqué, ou commande déjà renvoyée : `etat_sans_ligne`, l'IA peut répondre, une personne décide. Colis pas encore enlevé par le transporteur : à l'essai seulement.
  « Colis bloqué » lu comme un événement du transporteur n'arrête plus la demande si l'immobilité est prouvée ; avis de passage, retour à l'expéditeur, santé et plainte gardent leur chemin.
  Limite : la date du dernier événement n'est lue que pour UPS (Shopify) et Colis Privé. Ailleurs, l'équipe garde la main (`preuve_transporteur_absente`).
- `SUITE-PORTAIL-1223` : les réponses de Futurlog n'arrivent presque jamais par e-mail (deux en base) ; elles sont lues au portail à chaque passage. Tri en code avant toute IA (`core/suite-portail.ts`) : démarche annoncée, on attend ;
  question, annulation, colis perdu ou contestation, l'équipe ; indemnisation, avoir ou stock, jamais dit à la cliente ; une vraie nouvelle du colis fait écrire une suite (mêmes rédacteur, juge et contrôles que `SUITE-FUTURLOG-1222`).
  Ticket ouvert par l'équipe : l'e-mail de la commande, relu dans Shopify, doit être celui de la conversation (`identite_non_confirmee` sinon). Une nouvelle niée (« pas retrouvé ») revient à l'équipe.
  Une suite par nouvelle, dix par passage, jamais si la cliente, l'équipe ou le service a écrit depuis, jamais sur un dossier clos, aucun rattrapage avant la mise en service. « Livré » n'est pas une nouvelle pour qui dit ne rien
  avoir reçu : l'équipe. Une suite qui ne dit pas la nouvelle est réécrite une fois, puis ne part pas (`ditUneNouvelle`). Une nouvelle supposée (« devrait être livré », « semble avoir été livré ») aussi.
  Dernière mesure (23 décembre, messages réels sur 30 jours) : 121 démarches, 112 affaires internes, 82 pour l'équipe, 14 nouvelles, toutes relues et justes. Première mesure : 18 nouvelles sur 317 ; essai du rédacteur et du juge sur ces 18 : 16 suites acceptées, toutes disent la nouvelle, 2 refusées.

## Alertes de Futurlog par e-mail (`ALERTES-FUTURLOG-1224`, 2026-12-24)

Demande : que les e-mails automatiques de `noreply@futurlog.com` servent, sans rien envoyer à une cliente. Le service les écartait tous (`exclusion_futurlog`).

**Mesure** (lecture seule, 25 novembre au 24 décembre 2026, 170 e-mails, tous authentifiés). Ces alertes ne sont pas nouvelles : l'équipe les met à la corbeille, que Gmail vide après 30 jours. La vraie date de début est donc inconnue.

| | Problème de livraison | Commande en erreur |
|---|---|---|
| E-mails, commandes | 65, 57 | 85, 69 |
| Jamais vus par le service (à la corbeille avant le passage) | 28 | 55 |
| Clientes qui ont écrit après | 3 à 6 (5 à 11 %) | 6 à 11 (9 à 16 %) |
| Délai médian avant leur message | 3,6 jours (2 à 10) | 1,1 jour (0 à 3) |
| Clientes qui avaient écrit avant seulement | 10 | 6 |

- Borne basse : la cliente cite la commande ; borne haute : commande retrouvée par son adresse, qui peut en être une autre. Repère : 14 % des commandes de la période ont un message (259 sur 1 865), avant ou après.
  Une alerte de livraison n'annonce donc pas nettement un message. Petits nombres.
- Livraison : DHL 17, Chronopost 15, Colissimo 10, Mondial Relay 9, GLS 7, Colis Privé 7. Livraison vue 2,2 jours après l'alerte (médiane) ; 14 commandes sur 57 encore non livrées le 24 décembre.
- Erreurs : point relais manquant 21, adresse 19, transporteur impossible à déterminer 19, transporteur incompatible 11, douane 5, point relais incohérent 3, montant d'un article 3, nom 2, adresse trop longue 1, montant total 1. Aucune
  erreur de téléphone. L'équipe corrige en un jour (médiane). Le 24 décembre, `GetOrderErrors` rend deux commandes, dont une signalée depuis 23 jours : Futurlog rejette seul une commande un mois après l'avoir reçue.
- Conclusion : la liste des commandes à corriger est le vrai gain ; l'alerte de livraison est une information de plus sur la fiche.

**Règle** (`core/alertes-futurlog.ts`, sans IA). Expéditeur exact, authentifié par Google, objet et phrase du corps exacts, même n° dans les deux. Causes et transporteurs en liste fermée ; une cause inconnue se lit « Cause à lire chez Futurlog ».
« Erreur sur le produit » n'est pas repris. Jamais gardés : le nom de la cliente (écrit dans l'e-mail), le n° de suivi, l'heure écrite (en UTC, une heure de moins qu'à Paris) ; la date gardée est celle de réception.

- Relevé (`jobs/alertes-futurlog.ts`) après les décisions de chaque passage ordinaire, corbeille comprise, 40 messages ouverts au plus, les plus anciens d'abord : les 150 premiers se rattrapent en quatre passages. Une panne est comptée, jamais un échec du passage. Aucune écriture dans Gmail.
- Une commande n'est « à corriger » que si Futurlog la dit en erreur au dernier passage (`GetOrderErrors`, déjà lu) ; l'e-mail donne la cause et la date. Corrigée, elle sort seule. Lecture impossible : la liste précédente reste, avec sa date.
- Gardé dans `lectures_gardees` (aucune migration), 60 jours.
- Écrans : section « À corriger chez Futurlog » en tête de « Commandes non expédiées » (indépendante de `commandes_non_expediees_actives`) ; bloc sur la page d'une demande, pour une commande bloquée, ou un problème de livraison
  tant que le colis suivi n'est ni livré ni annulé.
- Inchangés : `exclusion_futurlog`, les réponses, l'IA (elle ne lit rien de ces alertes), `SUFFIXE_REPRISE`.
- Pas fait : une liste des problèmes de livraison en cours ; la mesure ne la justifie pas.

**Proposition pour `COLIS-IMMOBILE-1223` : ne pas utiliser cette date comme preuve d'immobilité.** La règle n'est pas modifiée. Raisons mesurées :

- L'alerte date une tentative de livraison échouée, pas un arrêt. Sur Colis Privé, seul transporteur dont la page se compare, 5 alertes sur 6 (4 colis) tombent le jour d'une tentative échouée ; la sixième, le jour d'un événement non reconnu.
  La règle dit déjà qu'une tentative n'est pas une immobilité (`core/suivi-transporteur.ts immobiliteLue`).
- Elle date UN événement, pas le dernier : elle ne dit pas que rien n'a bougé ensuite. L'état Futurlog ne le dit pas non plus : pour une des trois commandes DHL ci-dessous, il était encore inchangé au troisième jour ouvré, et le colis a été livré le lendemain.
- DHL et Chronopost, 26 commandes : cinq dépassent trois jours ouvrés après l'alerte, toutes DHL. Trois ont été livrées sans réclamation (4, 4 et 9 jours ouvrés), deux sont encore en cours. Si leurs clientes avaient écrit, une réclamation F1 et l'e-mail T2 seraient partis à tort trois fois sur cinq.
- Gain attendu nul : en 30 jours, aucune décision réelle ne porte `preuve_transporteur_absente`.
- À revoir si ce motif apparaît, ou si l'on obtient une lecture du suivi DHL ou Chronopost : c'est la date du DERNIER événement qui manque.

## Suivi d'un colis renvoyé (Brow.X, 2026-12-23, `RENVOI-SUIVI-1223`)

Demande (commande #19387) : « impossible de répondre avec les liens de suivi. Aucune actualisation faite sur son dossier quand je clique dessus alors que le colis a été colisé ». Cause : Futurlog enregistre un renvoi sous un autre
n° (`#19387BIS`, 88 en base le 2026-12-23) et laisse la commande d'origine annulée ou figée. Le service et l'application ne lisaient que l'origine.

- `core/renvoi.ts` : la commande se lit par son dernier renvoi non annulé, dans le passage, chez l'exécuteur (état relu avant l'envoi) et dans l'application. `etats_futurlog` et `observations_colis` gardent chaque n° tel quel.
- La livraison et le suivi que Shopify garde pour le premier colis ne comptent plus ; « annulée » se lit alors dans Shopify seulement. Un ticket Futurlog porté par `#NBIS` compte pour `#N`.
- Le renvoi est bloqué lui aussi : jamais une réclamation seule, une personne décide. L'annonce « votre colis est livré » vaut pour le dernier renvoi ; le premier colis livré pendant qu'un renvoi roule n'annonce rien.
- Premier colis encore en route quand le renvoi part (4 commandes sur 88 le 2026-12-23, dont la #19541) : deux colis, donc aucun état dit seul, une personne répond (`entreesSuivies`). L'application montre le renvoi.
- Réclamation F1 ouverte avant le renvoi : elle parle du premier colis. Ni « votre réclamation est en cours » (T66), ni relance avec le n° du renvoi : une personne relance ou clôt. Un renvoi livré ne la clôt pas.
- Le suivi d'une commande citée qui n'est pas à la cliente n'est ni montré ni proposé à l'équipe (`futurlogDesCommandes`).
- Réponse de l'équipe : n°, transporteur et lien du renvoi. Le lien est reconstruit sur la forme exacte donnée par Futurlog (`lienSuiviReconstruit`), sauf Colis Privé qui exige le code postal, jamais gardé.

## Caractères invisibles de nos propres e-mails (`MASQUE-ORIGINAL-1223`, 2026-12-23, garde assouplie : la fusion vaut accord de Simon)

- Constat (844) : la cliente répond à l'e-mail de confirmation de commande. Shopify y met des caractères invisibles (rembourrage du pré-en-tête) ; ils restent dans la citation, que la lecture retire déjà, et la
  voie C refusait pourtant la demande (`dure_texte_masque`) sans appeler l'IA. Mesure : depuis le 20 décembre, 4 passages en envoi ont lu un tel message, 2 l'ont mis de côté pour ce seul code ; en ombre, 4 ou 5 demandes par grande relecture (passages 171, 184, 202, 241, 270).
- Règle : pour la voie C seule, un texte masqué entièrement situé dans l'original cité de la boutique ne ferme plus (`redaction_levee_masque_original`). Le texte masqué n'est transmis à personne, comme avant.
- Ce que cela laisse passer : une cliente, ou quelqu'un qui imite notre en-tête de citation, peut cacher du texte sous cette citation ; il n'est lu ni par l'IA ni par le juge, donc sans effet sur la réponse.
- Restent fermés : tout texte masqué dans le message de la cliente, dans l'en-tête, dans une signature sous la citation, dans la citation d'un tiers, ou sans place connue ; la route du jour (exception) et le dernier recours.
- `SUFFIXE_REPRISE` passe à `+reprise4` : les demandes encore sans réponse sont relues une fois après la fusion.
- Le relevé (`scripts/ameliorer/releve.ts`) dit « Futurlog a répondu » quand la demande n'attend plus que la lecture d'un ticket : 207, 214, 429 et 469 passaient pour des demandes de cliente sans réponse.

## Question en plus avec l'attestation, fichier jamais reçu (2026-12-23 au soir, `QUESTION-EN-PLUS-1223`, `FICHIER-NON-RECU-1223`, règles fermantes)

Deux défauts lus sur les cinq messages du passage de 19 h 35 (277).

- 861 : colis livré non reçu ; la cliente demande aussi si sa première commande serait remboursée si elle en refait une, et dit avoir déjà fait une réclamation. L'attestation (T7) est partie seule, la question n'a été signalée à personne.
  T7 part toujours, car l'enquête en a besoin ; quand le message pose une question que T7 ne traite pas, parle d'une autre commande ou dit qu'une réclamation est déjà faite (`core/question-en-plus.ts`, liste fermée de ce que T7 traite), la demande revient à
  l'équipe avec l'envoi, par la même marque qu'une réponse d'attente (`jobs/actions.ts estAttente`). Mesure sur les 28 messages « livré non reçu » : 9 posent une question, 2 en sortent (861 ; 762, preuve de prise en charge).
- 731 : la cliente partage sa vidéo par un lien, écrit qu'elle n'arrive pas à l'envoyer et demande un numéro WhatsApp. Une photo était jointe ; l'IA a écrit que la vidéo était bien reçue. `core/fichier-non-recu.ts` lit un lien de partage (`lien_partage`) ou un
  envoi impossible (`fichier_non_recu`) et donne au rédacteur la phrase à écrire. Le lien n'est jamais ouvert par le service : une personne le regarde, la demande lui revient avec l'envoi (fait gardé par le code, même si l'IA ne le cite pas). Une vidéo « reçue » ou remerciée est refusée (`etat_video`) : le service n'en ouvre aucune.
- Le contrôle ne vise que la vidéo : étendre l'état « reçu » à tous ses accords aurait refusé 64 textes justes sur 671 déjà acceptés ; la règle étroite n'en refuse qu'un, celui de 731.
- Répétition sans envoi sur les vrais messages : 861, l'attestation part et la demande revient à l'équipe ; 731, six essais avec le texte final, six réponses justes ; un refus du juge reste possible et laisse la demande à l'équipe. `SYSTEME_JUGE` et `SUFFIXE_REPRISE` inchangés : aucune ancienne demande n'est rejouée.

## Documents envoyés, contrôlés et transmis par le service (Simon, 2026-12-23, `DOCUMENTS-IA-1223`, garde assouplie : la fusion vaut accord de Simon)

Demande, mot pour mot : « pourquoi le système lui meme n'utilise pas les document quand il faut les envoyer et (demander) au client avec les fichiers en pièce jointe) et vérifier (qu'il soit complété) avant de faire les actions
je veux plus d'autonomie normalement c se que sont censé faire les flux ».

- Constat (production, du 2026-12-20 au 2026-12-23) : aucune T4 ni T7 n'est partie. Les demandes « livré non reçu » et « erreur de produit » ne passaient pas toutes les conditions des flux 3 et 4 (pièce jointe non demandée, commande
  hors de la fenêtre de 60 jours, lectures en désaccord) ; la voie C répondait à leur place, sans document et sans attendre de pièce. Une attestation renvoyée avec un mot d'accompagnement restait aussi à l'équipe (`suite_envoi` fermé).
- Document joint (`core/documents-ia.ts documentAJoindre`) : le CODE choisit, d'après les faits lus, jamais l'IA. Conditions : commande sûre, tous les colis livrés depuis 30 jours au plus (au moment de la demande, pas au retour du document), ni annulation, ni remboursement, ni retour, ni
  renvoi, aucun ticket Futurlog, même résolu (équipe comprise ; relevé illisible : rien), aucune pièce déjà demandée, aucune attestation ni pièce d'identité reçue, et la cliente ne parle pas déjà de l'attestation (`document_cite`).
  Livré non reçu : l'attestation du transporteur (T7), pour un seul colis. Erreur de produit : les photos et les attestations de T4, sans redemander une photo déjà reçue. Article manquant sans n° de commande : le n° et les
  justificatifs dans UN message (T183, décision 47 du 2026-12-02), sans jamais retenir une commande par l'adresse ; le n° n'est pas redemandé si l'adresse ne porte qu'une commande. Le paragraphe est écrit par le code sous le texte de l'IA. Faits relus à l'envoi : un seul a changé, la demande revient à l'équipe.
- Refus comptés au passage : `redaction_sans_document_<cause>`, pour savoir ce qui retient un document.
- Attente : l'envoi pose la même attente que T7 ou T4 (`store/document-redaction.ts`). La relance unique T24 suit ses réglages (`echeances_actives`, `relance_cliente`), fermés en production au 2026-12-23.
- Contrôle au retour : bon formulaire, rempli, signé, daté, et le nom ou le n° (commande, colis) concorde (`core/route/pieces.ts attestationsSures`). Attestation absente, incomplète, non signée, non datée ou illisible : UNE nouvelle
  demande à texte fixe, qui nomme ce qui manque et rejoint le formulaire (`store/complement-document.ts`, une par conversation) ; encore incomplète : l'équipe (`complement_document_deja_demande`). Nom ou n° contraire, consigne glissée
  ou autre formulaire rempli : l'équipe tout de suite. Attestation complète dont ni le nom ni le n° ne se vérifie : fiche de validation, comme avant.
- Message qui accompagne le document (`core/accompagnement.ts`, relecture indépendante du 2026-12-23) : aucun classifieur ne lit un message en attente d'attestation, et « c'est bon, j'ai mon colis, voici quand même l'attestation »
  ouvrait la réclamation. Chaque mot doit donc être compris (liste fermée : envoi du document, politesses, « toujours rien reçu », voisins interrogés, signature connue). Un mot de plus, une question, une autre langue : fiche de validation, et
  aucune nouvelle demande automatique. Mesure sur 64 vraies réponses avec pièce : 27 comprises, toutes relues justes ; les autres disent autre chose et vont à l'équipe.
- Garde assouplie (D3-b, « une réclamation porte toujours le clic d'une personne »), pour F3 seulement : attestation demandée et contrôlée comme ci-dessus, la réclamation s'ouvre au nom du service (validation et ticket dans la même
  transaction). L'écran dit « ouverte par le service après lecture des documents ». Seules les attestations partent chez Futurlog, jamais une pièce d'identité ; si elle est dans le même fichier que l'attestation, une personne valide ; date de livraison et signature absentes du
  suivi : dites « non communiquée par le suivi », jamais inventées.
- Restent à l'équipe : F2 (référence, quantités, produit reçu), toute commande qui a déjà eu un ticket Futurlog, même résolu depuis longtemps, plusieurs colis ou plusieurs transporteurs, colis renvoyé, livraison de plus de 30 jours, conversation reprise par l'équipe (aucun document : personne ne suivrait le retour).
- Mesure de la lecture (2026-12-23, Haiku 5.5, attestations fictives GLS, DPD et générique ; non signée, non datée, vierge, autre n°, autre prénom, sans adresse, floue, inclinée, pièce d'identité dans le même fichier) : 72 lectures, aucune
  réclamation ouverte à tort, aucune bonne attestation refusée.
- Répétition sans envoi (2026-12-23, code final) sur huit demandes réelles : le code retient un document pour cinq ; quatre réponses partent avec les documents, la cinquième est refusée par le juge et revient à l'équipe ; deux viennent d'une cliente qui cite déjà l'attestation ; une n'a pas de commande sûre.
- Juge (`SYSTEME_JUGE` modifié : la suite ajoutée sous le texte n'est pas un manque) : `eval/juge-redaction-run.ts --essais 6`, 280 justes sur 288, aucun texte fautif accepté (2026-12-23) ; quatre cas ajoutés, 24 sur 24.
- Non mesuré en réel : `CreateSupportRequest` avec `Attachments` n'a jamais été appelé. Le premier F3 ouvert par le service sera ce premier appel ; une issue incertaine n'est jamais rejouée et revient à l'équipe.

## « Jamais reçu le colis » n'est pas un colis vide (`NON-RECU-1224`, 2026-12-24, garde assouplie : la fusion vaut accord de Simon)

Le signal « colis reçu sans contenu » lisait « reçu le colis » et « reçu aucun » sans tenir compte de la négation. « Je n'ai jamais reçu le colis » arrêtait donc la réponse
du colis livré non reçu (T7 et son attestation), et la demande passait par la voie C ou par l'équipe. Mesure en lecture seule sur les vrais messages au 2026-12-24 (28 demandes
« livré non reçu » lues) : 4 portent le signal, toujours à tort ; 2 étaient arrêtées par lui, les 2 autres l'étaient déjà par une autre règle (`divergence_livre_non_recu`). Lever le
signal ne garantit pas T7 : pour l'une des 2, les deux lecteurs ne sont pas d'accord sur le sujet.

- « Reçu le colis » nié (pas, jamais ou sans juste avant, ou séparé par encore, toujours, bien, du tout, avoir) : plus de signal. « Ce n'est pas normal, j'ai reçu le colis » le garde. Un second « reçu le colis » affirmé dans le message le garde.
- « Reçu aucun » suivi de colis, carton, paquet, mail, code, suivi, message, SMS, avis, numéro ou lien : plus de signal. « Reçu aucun produit » ou « aucun des articles » le garde.
- « Pas reçu le colis complet », « en entier » : signal gardé (colis incomplet).
- Lexiques anglais, espagnol, italien et allemand inchangés.

Code : `core/route/lexiques.ts plagesSansContenu` ; tests : `core/route/sans-contenu.test.ts`, parcours `jobs/parcours/suites-envoi.test.ts` (T7 part sur cette phrase).

## Demande rattachée au n° écrit dans la conversation (`RATTACHEMENT-CONVERSATION-1223`, 2026-12-23)

- Constat (863) : la cliente relance sans réécrire son n° dans une conversation reprise par l'équipe. La demande n'avait aucune commande ; le ticket Futurlog ouvert par l'équipe pour cette commande n'y était
  donc pas rattaché, et une nouvelle de Futurlog n'aurait déclenché aucune suite (`SUITE-PORTAIL-1223`). Mesure du 2026-12-23 : 38 tickets ouverts sans demande sur 60, dont cinq (151, 397, 640, 771, 863) avec une
  conversation dont le seul n° est celui du ticket. Adresse de la commande relue : concordante pour 151 et 863 ; différente pour 397 et 640, qui restent donc sans rattachement.
- Règle, pour une conversation reprise par l'équipe : le n° du dernier message, sinon le seul n° de tout le fil (objet, cliente, équipe), sinon, comme avant, le seul n° connu de la cliente. Plusieurs n° dans le fil : aucun n'est
  tiré du fil. Le n° du fil ne compte que si la commande relue dans Shopify porte l'adresse de l'expéditrice authentifiée (un code postal, ou la commande d'une autre personne citée à un transporteur, ne compte pas).
  La décision ne retient toujours aucun n° ; il ne sert qu'à choisir la demande (`jobs/passage.ts numeroDeRattachement`).
- Effet voulu : ces demandes entrent dans `SUITE-PORTAIL-1223`. Une vraie nouvelle de Futurlog peut donc y faire partir un e-mail à la cliente, là où rien ne partait.
- Inchangé : la suite écrite à la cliente exige toujours que l'adresse de la commande, relue dans Shopify, soit celle de la conversation.
- Rattrapage : cette règle seule ne changeait pas `SUFFIXE_REPRISE` ; il passe à `+reprise5` le 2026-12-24 (section suivante). Sinon, une demande existante reçoit son n° au prochain message de la cliente, ou par « Actualiser » si elle attend une réponse. Hors de cette règle : 771 (conversation non reprise par l'équipe).

## En-têtes de citation non latins, point relais à choisir, appel proposé (2026-12-24)

- `CITATION-CYRILLIQUE-GRECQUE-1224` (888) : la cliente écrit en espagnol depuis une messagerie réglée en ukrainien. L'en-tête de citation (« … пише: ») n'était pas reconnu : il restait dans son texte, `ecriture_non_latine` écartait
  la demande et l'IA n'était jamais appelée. Les en-têtes de Gmail en ukrainien et en grec et d'Apple Mail en russe sont retirés comme ceux de Mail.ru, en forme fermée : date, année, heure, adresse, verbe et « : » final, sur trois
  lignes au plus (`core/anonymize.ts enteteNonLatinA`). Une phrase en cyrillique ou en grec, même datée,
  même posée juste avant l'en-tête, reste lue et garde le veto.
- `RELAIS-A-CHOISIR-1224` (882) : la fiche « Modification de commande, point relais » existait, l'IA ne la rapprochait pas de la demande. Le code pose le fait : commande sûre, pas encore expédiée, transporteur Mondial Relay, la cliente
  veut choisir ou changer son point, et n'a donné ni adresse, ni code postal, ni pièce. La réponse demande la capture d'écran du point choisi sur le site de Mondial Relay. Le changement lui-même reste fait par une personne.
- `APPEL-SOUHAITE-1224` (882) : la cliente propose d'être appelée ; la réponse l'ignorait et le juge refusait (`repond_partie`). Fait posé par le code, d'après T101 : pas de service téléphonique, la demande est suivie par e-mail. Un appel
  passé, celui du livreur, un refus ou « me rappeler la date » ne comptent pas.
  Ces deux réponses ne sont jamais apprises comme modèles : elles valent pour cette demande seule (un autre transporteur n'a pas de point Mondial Relay).
- `PAS-ENCORE-EXPEDIEE-1224` (garde corrigée) : le contrôle des états lisait « expédiée » dans « pas encore expédiée » et refusait la phrase même quand le fait était cité. Elle vaut maintenant l'état « en préparation » seul et exige toujours
  `commande_en_preparation`, cité et disponible ; « expédiée » seule reste refusée sans `commande_expediee`.
- Mesures (2026-12-24) : banc du juge, `--essais 6`, 307 justes sur 312, aucun texte fautif accepté, quatre cas ajoutés ; répétition sans envoi sur la copie, 882 et 888 : réponse acceptée pour chacune, la demande reste à suivre par l'équipe.
- `SUFFIXE_REPRISE` passe à `+reprise5` : toutes les demandes éligibles encore sans réponse sont relues une fois après la fusion, pas seulement 882 et 888.
- Laissé tel quel : 880 (signal « santé » mis à tort sur un défaut de produit). La garde santé n'est pas assouplie pour un cas isolé.

## Demande rattachée au n° écrit par la cliente quand la décision est une exception (`NUMERO-ECRIT-1224`, 2026-12-24)

- Constat (842, 880) : quand un message porte une pièce jointe non demandée, le routeur ne retient pas le n° de commande lu (`core/route.ts diagPiece`). La demande n'avait donc aucune commande : ni suivi, ni colis, ni montant dans la
  fiche, et la réponse préparée disait ne pas retrouver la commande ou redemandait un n° déjà écrit. Même effet pour un message à plusieurs sujets, deux lectures divergentes, une catégorie incompatible ou un message sorti du Spam.
- Mesure sur 30 jours (lecture seule) : 25 décisions sur 25 avec pièce jointe et n° écrit ont perdu ce n°. 30 demandes de clientes sans commande citent un seul n° ; relu dans Shopify, il est à la même adresse pour 26, à une autre adresse pour
  3, et n'existe pas pour 1 (un code postal).
- Règle : pour une exception sans n° retenu, le seul n° extrait du message devient la commande de la demande si la commande relue dans Shopify porte l'adresse de l'expéditrice authentifiée (`jobs/passage.ts numeroConfirme`, la confirmation
  de `RATTACHEMENT-CONVERSATION-1223`). Autre adresse, n° inconnu, plusieurs n°, expéditrice non authentifiée ou lecture en échec : aucune commande, comme avant. La décision ne retient toujours aucun n°, sa route ne change pas.
- Effets voulus : deux conversations de la même cliente sur la même commande rejoignent la même demande ; un ticket Futurlog de cette commande y est rattaché, et une vraie nouvelle de Futurlog peut donc y faire partir un e-mail à la
  cliente (`SUITE-PORTAIL-1223`, sous les mêmes gardes).
- Coût : une lecture Shopify par demande concernée, 13 sur les trois derniers passages réels.
- Limite connue : « mes commandes 29503 et 29504 » ne donne que le premier n° (extracteur strict). La demande porte alors la première commande.
- Rattrapage : une demande existante reçoit son n° quand elle est relue (reprise en cours, « Actualiser », prochain message de la cliente). `SUFFIXE_REPRISE` inchangé.
- Réponse préparée : refusée par le filtre, elle laissait l'ancienne affichée, écrite avec d'autres faits (880, répété sur la copie : « nous n'arrivons pas à retrouver votre commande » alors qu'elle était connue). Un second essai est fait dans le
  même passage, un seul, dans la limite du plafond (`core/reponse-prete.ts`, compte `reponse_prete_second_essai`). Mesure sur 24 passages : 55 refus sur 344 préparations.
- La garde santé reste entière : sur 392 messages laissés à l'équipe depuis le 2026-12-08, trois vraies alertes santé, dont une brûlure que le lexique ne lit pas et que seule l'IA a signalée ; deux signalées à tort (761, 880).

## Ni redemander un n° déjà écrit, ni ajouter une condition à une promesse de l'équipe (`NUMERO-ECRIT-CONVERSATION-1224`, `PROMESSE-EQUIPE-1224`, 2026-12-24)

- Constats du passage de 19 h 35 : la réponse préparée de 853 redemandait le n° donné dans le premier message (commande à une autre adresse e-mail, donc jamais rattachée). Sur 890, l'équipe avait promis le remboursement dès l'expédition du
  retour ; la réponse préparée le soumettait à la réception et à un contrôle, et la voie C écrivait « nous étudions votre demande de remboursement » (envoi annulé, l'équipe avait répondu ailleurs).
- N° écrit : si un n° de commande figure dans la conversation (ancré, ou message réduit à un n° ; jamais une valeur bouche-trou), le fait `conversation_numero:ecrit` le dit à l'IA et un brouillon qui le redemande est refusé, puis refait une
  fois (`core/reponse-prete.ts numeroDejaEcrit`). La commande n'est toujours pas rattachée : la même adresse e-mail reste exigée.
- Promesse, réponse préparée : promis dès l'expédition, le remboursement ne peut être soumis ni à la réception ni à un contrôle (`conversation_remboursement:promis_des_expedition`, refus `promesse_conditionnee`). Promis après réception, la
  condition est celle de l'équipe et reste permise.
- Promesse, voie C : lue dans le dernier message de l'équipe qui parle de remboursement (une étape et une promesse ; ni négation, ni hypothèse, ni remboursement partiel). Deux faits : `remboursement_des_envoi` (promis dès l'expédition) et
  `remboursement_prevu` (toute autre étape, par exemple la réception). Dans les deux cas, remettre la demande à l'étude est refusé (`remboursement_deja_prevu`). Ajouter une étape n'est refusé que dans le premier ; dans le second, rappeler
  l'étape de l'équipe est juste. Les faits sur le colis de retour (« après le contrôle des produits ») ne sont pas remis avec `remboursement_des_envoi`, qu'ils contrediraient.
- Phrase attendue si la cliente a expédié : « Nous vérifions votre envoi pour donner suite au remboursement prévu. » Ni montant, ni date ; la demande revient à l'équipe avec l'envoi. Si le code retire la phrase fautive et que le reste ne parle
  plus du remboursement, le texte est refusé. `SYSTEME_JUGE` inchangé.
- Mesures : 626 conversations de 45 jours, 14 promesses avec étape (3 dès l'expédition, 11 après une autre étape), dont 7 suivies d'un message de la cliente. Réponse préparée de 890 refaite 8 fois sans rien écrire : 8 justes. Voie C sur 890,
  8 essais sur la copie avec la version finale : 8 textes acceptés, tous avec la phrase attendue. La promesse « après réception » n'a pas de cas réel rejouable (plus de 14 jours) : prouvée par le parcours `32 ter`, sans IA réelle.
- `VERSION_REPONSE_PRETE` passe à 4 : les réponses préparées en attente sont refaites aux passages suivants, 25 par passage au plus.

## Suite avec photo, réponse retenue par une vieille conversation, avis entendu (890, 853, 894, 2026-12-24)

Trouvé en relisant les demandes laissées à l'équipe par le passage réel du 24 décembre au soir (skill `ameliorer-sav`).

- `EQUIPE-ICI-APRES-1224` (890) : la réponse de l'IA était acceptée puis annulée à l'envoi, parce que l'équipe avait écrit cinq semaines plus tôt dans une autre conversation de la même cliente
  (`S4-HUMAIN-SANS-NUMERO-DECISION`, 60 jours). Elle avait pourtant écrit depuis dans la conversation où l'on répond, et l'IA avait lu ce message. **Garde assouplie** : pour une reprise, la retenue ne regarde plus que ce qui a
  été écrit ailleurs après le dernier message de l'équipe dans la conversation, s'il a été remis à la rédaction (`jobs/entree.ts dernierMotDeLEquipeLu`). Un message ou un brouillon écrit ailleurs après ce message retient
  toujours ; un message du service ou un brouillon ne compte pas comme ce dernier mot ; hors reprise, rien ne change.
- `SUITE-AVEC-PIECE-1224` (853) : une cliente qui répond au service avec une photo n'atteignait jamais l'IA (`redaction_exclue_rang`) ; la même réponse sans photo y arrive. C'est la même suite : même reprise, mêmes exclusions
  de pièces (identité, consigne, lecture en panne). Sans effet tant que `suite_envoi` n'est pas `envoi`, réglage réservé à Simon et fermé en production ce jour-là. Un premier message avec photo garde son chemin.
- `AVIS-ENTENDU-1224` (894) : « nous prenons en compte votre remarque sur nos tarifs » était lu comme la promesse d'un geste, et la demande restait « À vous de répondre » après une réponse complète. **Garde assouplie**, en forme
  fermée : la remarque, l'avis, la suggestion ou le ressenti est le seul objet de la phrase, nu ou portant sur les prix. Une demande, une adresse, un retour, un « avis de passage », un autre sujet (« sur l'article manquant ») ou un
  verbe d'action, seuls ou à côté de l'avis, restent à l'équipe.
- `SUFFIXE_REPRISE` passe à `+reprise6` : les demandes éligibles encore sans réponse sont relues une fois après la mise en production.

## Pièces de la cliente jointes aux messages pour Futurlog (893, 2026-12-25)

Simon : « je vois pas la possibilité d'envoyer une pièce jointe à futurlog […] la cliente envoie ses preuves, le service devrait être capable de se servir de ses preuves pour les échanger avec futurlog ».

- **Cause** : l'API les acceptait, notre code non. La documentation de Futurlog, relue ce jour, admet `Attachments` à l'ouverture d'un ticket et dans une réponse (10 fichiers de 10 Mo, 50 Mo en tout) ; le
  dépôt gardait l'ancienne règle (3 fichiers de 5 Mo, aucune pièce en réponse), et la file des messages de l'équipe n'en transmettait aucune.
- `PIECES-FUTURLOG-1225` : les deux formulaires Futurlog d'une demande listent les pièces de **toutes** les conversations de la cliente (60 jours), chacune avec « Ouvrir ». Une vidéo, un HEIC ou une pièce de plus de 10 Mo
  reste listée avec sa raison. Quand le ticket attend notre réponse et que le dernier message de Futurlog demande des preuves (`core/preuves-futurlog.ts`, liste fermée : 25 messages sur 685), ses photos sont cochées d'office
  (conversations sur la commande du ticket ou sans commande citée) et le texte est prérempli. Pour une attestation, rien n'est coché : une pièce d'identité peut s'y trouver. Rien ne part sans le clic « Envoyer à Futurlog ».
- **Sûreté** : la page ne poste que des empreintes, retrouvées côté serveur parmi les pièces de cette cliente. La base ne garde que l'endroit où relire la pièce dans Gmail (migration 0106), jamais son nom ni ses octets. Au
  passage, chaque pièce est relue et vérifiée avant l'appel ; une seule absente, illisible ou refusée arrête le message (« rien n'est parti »), jamais un « ci-joint » incomplet. Issue incertaine : jamais rejouée.
- Non mesuré en réel : aucun appel avec `Attachments` n'a encore été fait. Le premier envoi de l'équipe sera ce premier appel.
- Couleur : Brow.X à Futurlog en encre sur carte blanche, l'équipe à la cliente en vert. Le gras des gabarits de Futurlog (`**…**`) ne s'affiche plus en étoiles.

## « À vous de répondre » seulement quand la cliente attend ; le reste dans « À confirmer » (`A-CONFIRMER-1225`, 2026-12-25)

Simon : « certains fils où c'est traité par le service ne s'affichent pas comme traités […] parfois à vous de répondre indique quelque chose alors qu'il n'y a rien à répondre […] dans à confirmer devrait se retrouver les
choses que le système n'a pas pu faire ».

- **Mesure** (production, 37 « À vous de répondre ») : la cliente avait écrit en dernier dans 19, le service avait déjà répondu dans 14, l'équipe dans 4. Dans les 19, 3 n'étaient qu'un merci.
- « À vous de répondre » : la cliente attend une réponse. « À confirmer » (nouveau groupe `aConfirmer`, SQL et fonction) : elle l'a, et il reste un geste annoncé par le service, ou une réponse à donner à Futurlog. Remplace
  « la demande revient à l'équipe avec l'envoi » d'`ATTENTE-IA-1222` pour l'affichage seul : l'exception est toujours écrite avec l'envoi, elle se lit dans « À confirmer ». Résultat : 16 et 18, une réglée d'elle-même.
- Un merci solde les questions d'avant **dans sa conversation** (il ne naît que si tout ce qu'elle a écrit depuis notre réponse est un merci) ; jamais une question restée dans une autre conversation. Affichage seul :
  `cloture_sur_remerciement` ne change pas.
- `REPONDUE-AVANT-LECTURE-1225` (861) : l'équipe avait répondu depuis l'application avant que le passage lise le message ; la réponse précédait donc la décision et ne comptait pas. Elle compte quand le dernier message de la
  conversation est cet envoi.
- La page « À confirmer » montre une carte par demande : ce qu'elle a écrit, ce que le service a répondu, le geste à faire (conseil gardé par le passage, sinon le sujet), « Répondre à la cliente » (l'action de la page d'une
  demande, avec ses relectures et ses documents), « C'est fait ». Une demande qui a une fiche ouverte n'est pas répétée. Compteur du menu, lien d'Aujourd'hui et rappel après deux jours suivent la même lecture.

## Rembourser et prévenir la cliente, réponses types des gestes (`REMBOURSER-ET-PREVENIR-1225`, `REPONSES-GESTES-1225`, 2026-12-25)

Simon : « on devrait pouvoir valider la demande de remboursement comme c'est le cas sur Shopify, et le faire devrait entraîner un e-mail automatique de réponse à la personne […] construis les réponses types et associe les
actions prises depuis à confirmer à des tickets ou à des réponses clients ». Remplace « aucun texte à la cliente » de `REMBOURSEMENT-EQUIPE-1219`.

- **Constat** : le service savait déjà rembourser au clic (position « à confirmer », aucun réglage à changer), mais rien n'était dit à la cliente ; les deux fiches réelles, sans montant, ne pouvaient pas être remboursées par
  lui ; et après un passage d'essai, l'écran disait « faites-le dans Shopify » (`VERSION-API-LUE-1225` : la version d'API est lue sur le dernier passage qui l'a écrite).
- **Un clic** : une fiche sans montant porte le formulaire (reste à rembourser relu, somme, motif, case qui nomme la somme). Le même clic crée la fiche, la valide et lance un passage. Position, relecture, un seul appel, jamais deux
  remboursements : inchangés (H13). « Je valide » sur une fiche déjà chiffrée lance aussi le passage.
- **L'e-mail** : texte de Brow.X « Remboursement effectué » (T41), montré et modifiable avant le clic. Préparé comme toute réponse de l'équipe, il est lié à la fiche (migration 0107) et **attend** : il ne part qu'une fois le
  remboursement relu dans Shopify à la somme annoncée, fait par le service ou par une personne. Somme différente ou non relue, fiche annulée, refusée ou close, cliente qui écrit entre-temps : il ne part pas, la demande revient à
  l'équipe avec la raison. Jamais préparé quand le service envoie déjà T53 ou T63. L'e-mail automatique « commande remboursée », s'il est ouvert, se tait pour ce remboursement.
- **Jamais deux fois** : la fiche sans montant est reprise, pas doublée ; pendant l'appel ou une issue inconnue, la carte s'efface ; une fois remboursé, elle ne propose plus « Rembourser » et porte l'e-mail à envoyer ; une page restée
  ouverte est refusée, car le reste à rembourser qu'elle affichait n'est plus celui de Shopify.
- **Autres gestes** : dans « À confirmer », « Répondre à la cliente » porte la réponse type du geste conseillé : facture (T197, facture cochée d'office), renvoi (T196, texte de l'équipe Brow.X), adresse (T198), annulation (T199),
  réclamation (T2). Envoi au clic d'une personne seulement. T196 à T199 disent une action faite : jamais remises à l'IA comme exemples (`core/modeles-proches.ts`). À relire par Brow.X.
- Non mesuré en réel : aucun remboursement par le service ni aucun de ces e-mails n'a encore eu lieu. Le premier clic de l'équipe sera le premier appel.

## Avis du service sur les pièces jointes (`AVIS-PIECES-1225`, 2026-12-25)

Simon : « j'ai l'impression que les pièces ne sont pas lues ou contrôlées par l'agent IA, il ne donne aucun avis en général sur le contenu des pièces jointes ».

- **Constat** : le passage lisait une pièce seulement si le routeur la demandait, s'arrêtait à la première qu'il ne savait pas ouvrir, et ne gardait ni ne montrait rien. Sur 30 jours, 160 messages de clientes ou de partenaires
  portent des pièces : 176 lisibles, 77 fichiers Excel ou Word, 10 vidéos, 3 de plus de 5 Mo, 2 HEIC. Aucune image entre 5 et 7,4 Mo : relever la limite de taille n'aiderait pas.
- **Lecture** : après chaque passage, la collecte lit chaque photo ou PDF lisible d'une demande qui n'a pas encore d'avis (30 jours, 25 au plus par collecte, plafond de dépense respecté), même modèle et même consigne neutre
  qu'avant. « Lecture des pièces » coupée dans Réglages : rien n'est lu. Un avis vient aussi de la lecture faite pendant le passage réel, plus précise (n° et prénom attendus) ; jamais d'une ombre ni d'un rejeu.
- **Gardé** : des codes fermés seulement (type, défaut, étiquette, attestation remplie, signée, datée, n° et nom concordants) ou la raison de l'échec, 30 jours, dans `lectures_gardees`. Jamais le contenu, le nom du fichier, un nom ni un
  numéro.
- **Montré** : sous chaque pièce de la conversation, dans le choix des pièces pour Futurlog et sur la carte « À confirmer ». Une vidéo, une photo HEIC ou de plus de 5 Mo dit pourquoi elle n'est pas lue. L'avis ne décide rien : le routeur
  ne le lit pas.
- **Accord** : Brow.X accepte la lecture de toutes les photos et de tous les PDF reçus, demandés ou non (accord de Brow.X, déclaré reçu par Simon le 2027-01-02, pièce hors dépôt) ; `docs/rgpd/` à jour.

## Toutes les étiquettes d'une demande (`ETIQUETTES-1225`, 2026-12-25)

Simon : « #890 pose l'étiquette suivi d'un retour ok mais c'est aussi remboursement/santé […] les étiquettes même s'il y en a plusieurs doivent bien tout exposer ».

- **Constat** : une demande n'avait qu'un sujet. Sur 438 demandes de 30 jours, 217 disaient « Autre » ou rien, dont 140 où l'équipe avait répondu avant toute lecture.
- **Règle d'affichage** : le sujet principal, puis les sujets lus à d'autres moments de la demande, puis ce que ses messages disent en toutes lettres (remboursement, santé, produit abîmé, annulation ; citations et nos réponses retirées).
  Les mots ambigus du lexique du routeur ne posent rien (« ouvert », « médecin », « argent », « reacted »). « Autre » disparaît dès qu'une étiquette dit mieux. Résultat sur les mêmes 438 : 92 demandes à plusieurs étiquettes, 83 des 217
  étiquetées. #890 : suivi d'un retour, santé, produit défectueux, remboursement.
- **Où** : liste, vue par cliente, page de la demande, « À confirmer », Aujourd'hui. « Santé » est en orange.
- **Inchangé** : le filtre par sujet, les chiffres et le routage lisent le sujet principal ; aucune garde ne lit ces étiquettes (`application/lib/etiquettes.ts`).

## Messages sortis du spam et suites (`SPAM-REPOND-1225`, 2026-12-25)

Simon : « ouvre now […] les messages sortis du spam après trois jours et les réponses des clientes à nos réponses ».

- **Spam** : un message que le spam rend (14 derniers jours) suit la chaîne ordinaire, avec toutes ses gardes (santé, identité, pièces, juge, jamais deux réponses). Remplace « après trois jours, à l'équipe ». `spam_ancien` ne
  reste que pour un message plus vieux que ces 14 jours (passage interrompu). Les cinq demandes laissées par l'ancienne règle sont reprises ; `REPRISE_MAX` passe de 10 à 25, sinon elles attendaient le troisième passage.
- **Réponse tardive** : quand son message a plus de trois jours, le code ajoute une phrase d'excuse sous la salutation (`EXCUSE_RETARD`), sauf si le texte s'excuse déjà. Quand l'état du colis est ajouté sous le texte, « nous
  vérifions l'avancement de votre commande » est retiré. Sans commande connue, l'IA demande le numéro avec le reste.
- **Suites** : `suite_envoi = envoi`, posé le 2026-12-25 à 5 h 55 sur l'ordre de Simon (journalisé). Une cliente qui répond à une réponse du service reçoit la suite sans attendre l'équipe ; le réglage ouvre aussi la réponse
  unique à deux demandes d'un même message et la reprise après une demande de précision.

## Clôture au jugé (`CLOTURE-SATISFAITE-1225`, 2026-12-25)

Simon : « il doit s'arrêter si la demande est satisfaite […] on a reçu un merci ou pas de réponse et on a fait tout ce qu'on avait à faire » ; « un remerciement ne signifie pas que le dossier est clos, c'est à juger et à nuancer
en fonction du contexte, le fil ».

- **Règle** (`core/cloture-satisfaite.ts`, `jobs/cloture-satisfaite.ts`) : à la fin d'un passage réel, les demandes où nous avons répondu en dernier depuis sept jours, ou dont le dernier message est un merci, sont relues en
  entier par l'IA. Elle dit, dans une fiche fermée, s'il reste une question, un engagement non tenu ou une attente. Seule une fiche sans aucune réserve et de confiance haute ferme la demande (« Réglées », signée `service`).
- **Jamais relue** : une demande « À vous » ou « À confirmer », une réclamation, un remboursement, un geste ou un envoi en cours. 40 au plus par passage ; un même état n'est jugé qu'une fois.
- Aucun e-mail ne part ; si la cliente récrit, la demande revient ; « Rouvrir » défait la clôture. `cloture_sur_remerciement` ne change pas.
- **Mesure** : `eval/cloture-satisfaite-run.ts`, 18 conversations inventées, trois tours : 54 justes, aucune clôture à tort. Passage répété sur une copie : 40 demandes relues, 4 closes, conversations relues et justes ; 14 attendent
  la cliente, 14 ont encore un engagement à tenir, 8 restent ouvertes par prudence.

### Relecture indépendante de `REMBOURSER-ET-PREVENIR-1225`

Aucun double remboursement ni e-mail avant l'argent. Corrigés : l'e-mail automatique « commande remboursée » se tait aussi quand la fiche n'est pas encore relue, et ne se tait plus pour un remboursement plus récent de la même
somme ; si la cliente écrit pendant l'attente, la réponse est annulée tout de suite et l'équipe le voit ; un e-mail qui cite une autre somme que le remboursement arrête tout avant l'argent ; une fiche née d'une autre demande de la
même commande suit la demande d'où l'on rembourse.

## Message écrit avant la livraison (`LIVREE-APRES-1225`, 2026-12-25)

Défaut vu au contrôle du passage de 11 h 05 (dossier 868) : la cliente écrit « je n'ai pas reçu ma commande » le 15 décembre, son colis est livré le 17, le service lui répond le 25 avec une attestation de non-réception.

- **Règle** (`core/livraison.ts ecritAvantLivraison`) : quand son dernier message est antérieur à la livraison connue (Shopify, sinon première vue livrée chez Futurlog après une vue non livrée), aucune attestation, ni par T7
  (exception `livree_apres_message`), ni par la voie C (`redaction_sans_document_livree_apres_message`). La réponse donne l'état et le lien du jour : « indiqué comme livré […] si vous ne l'avez pas, répondez simplement ».
- **Exception** : elle écrit elle-même que le suivi dit « livré » (Futurlog en retard sur le transporteur) : l'attestation part comme avant. Date inconnue : comme avant.
- **Texte** : au-dessus de « indiqué comme livré », une phrase « votre commande n'est toujours pas arrivée » est retirée.
- **Réponse tardive sans commande retrouvée** (852, 865) sur une question de livraison : « Si vous avez reçu votre commande depuis, ne tenez pas compte de ce message. » (`RECUE_DEPUIS`).
- Règle fermante : elle retire un envoi, n'en ajoute aucun.

## État du colis sans numéro écrit (`ETAT-SANS-NUMERO-1225`, 2026-12-25)

Question posée à Simon : donner l'état et le lien de suivi quand la cliente n'écrit pas son numéro, si son adresse est authentifiée et n'a qu'une commande ? Réponse : « Oui, pour l'état seul ». Amende l'arbitrage 9 (2026-11-06)
pour ce seul cas.

- **Règle** (`core/commande-seule.ts`) : question de suivi ou de point relais, aucun numéro écrit dans le message, l'objet ni la conversation, une seule commande non annulée passée avant son message. Le code écrit sous la réponse
  « Voici où en est votre commande #… », l'état et le lien relus à l'envoi, puis « Si votre message concerne une autre commande, répondez-nous avec son numéro. »
- **Au moindre doute, rien** : expéditrice non authentifiée, réponse vers une autre adresse, deux commandes, un autre numéro connu d'elle, commande de plus de 45 jours, remboursée, retournée ou renvoyée, livrée depuis plus de
  sept jours quand elle écrit (elle parle sans doute d'une autre commande), lien non conforme.
- **Ce qu'elle a écrit, dans toute la conversation, dit que la commande est peut-être ailleurs** (`indiceContraire`) : une autre adresse, une autre commande, un autre jour de commande, un autre n° de suivi ou un n° mal écrit, une
  autre personne : aucun état, et son numéro peut lui être demandé. Les personnes ne se listent pas : après « mon, ma, mes », tout mot hors d'une liste fermée (`A_ELLE`) arrête.
- **Jamais une action** : la commande n'entre ni dans la décision (`numero_retenu`), ni dans les faits donnés à l'IA, ni sur la ligne d'envoi (`envois.commande` vide) : son n° est porté par un code de la rédaction
  (`commande_seule_19545`), lu à l'envoi seulement. Elle n'est donc citée nulle part (fiche, remboursement, litige, ticket Futurlog, annonce de livraison) ; aucune réclamation, aucun document ne peut en naître.
- **Notre phrase n'est jamais un n° de la cliente** (`core/route/numero.ts sansNotreEtat`) : « Voici où en est votre commande #… », dans nos messages ou cité, est ignoré à la lecture des numéros. L'état n'est donné qu'une fois par
  conversation ; si elle conteste la commande, l'IA peut lui demander son numéro, sinon jamais.
- **Relu à l'envoi** : Futurlog, et Shopify (annulée, remboursée, retournée, renvoyée : la réponse ne part pas, l'équipe la voit).
- **Suite** (`VERIFICATION-REPONDUE-1225`) : sur une question de suivi, la phrase « nous vérifions l'avancement de votre commande » seule, retirée à l'envoi quand l'état est joint, ne laisse plus la demande dans « À confirmer »
  (867). Tout ce qui s'y ajoute (« et étudions votre demande », « afin de trouver une solution », 908) la laisse à l'équipe.
- **Deux relectures indépendantes le 2026-12-25** : cinq défauts, puis trois, trouvés avant la mise en service, corrigés et testés.
- **Mesure** (30 jours, lecture seule) : 97 questions de suivi, 22 sans numéro, 15 d'une adresse à une seule commande récente ; la garde en laisse passer 9 et en retient 6, dont une commande passée avec une ancienne adresse (615).

## Renvoi et changement d'adresse « À confirmer » (`GESTES-OUVERTS-1225`, 2026-12-25)

Simon : « Oui, les deux ». `geste_renvoi` et `geste_adresse` passent de « Coupé » à « À confirmer » en production le 2026-12-25 à 20 h 25 (journal des réglages 1423 et 1424). Rien ne part sans le clic d'une personne ; le premier renvoi
créé par le service sera le premier appel réel. Limite connue : la fiche d'adresse ne naît que pour une commande pas encore colisée dont le numéro est connu ; aucune n'est née en 30 jours de simulation. `GESTES-REELS-1225` (ci-dessous) l'élargit, et le changement de
point relais passe par un ticket (`TICKET-SERVICE-1225`).

## Le service agit au lieu d'annoncer (`TICKET-SERVICE-1225`, 2026-12-25)

Simon : « le système doit lui-même aussi faire les tickets futurlog […] tous les autres messages qui sonnent creux […] il a accès à l'api shopify et futurlog pourtant il agit pas » ; « il faut que tu fasses les tickets sans avoir
besoin d'accord, l'objectif est un système sav autonome ».

- **Mesure** : sur 48 heures, 15 des 18 réponses de l'IA annonçaient une suite sans ticket ni geste. En dix jours, un ticket ouvert par le service ; 20 par l'équipe depuis l'application en trois jours.
- **Causes** : (1) la voie C écrit une réponse et ne prépare aucun geste ; (2) `geste_adresse` et `geste_renvoi` sont coupés par défaut ; (3) les propositions de renvoi et d'adresse n'existaient qu'en simulation ; (4) Futurlog ne
  donne le transporteur qu'une fois le colis fermé : le point relais n'était reconnu que trop tard, et « pas encore expédiée » se disait d'un colis déjà fermé (882).
- **Ticket sans clic** (`core/ticket-service.ts`, `store/ticket-service.ts`) : avec la réponse, le service ouvre le ticket par l'API, dans deux cas prouvés par les faits. `relais` : la capture du point relais demandée est arrivée, colis pas
  fermé ; elle est jointe. `colis` : colis en route sans mouvement au-delà des délais de la ligne C. Jamais si un ticket porte déjà la commande ou si on l'ignore. S'arrête avec le flux 1, son disjoncteur, l'interrupteur ou les
  messages à Futurlog ; `relais` aussi si `geste_adresse` est écrit « coupé » (absent n'arrête pas). Le ticket s'écrit avant la réponse : refusé, rien ne part ; refusé par Futurlog ou d'issue inconnue, la demande revient à
  l'équipe (`ticket_service_impossible`). La capture doit être la seule pièce, lue et reconnue comme capture. Ces tickets ne sont pas relancés tous les quatre jours (F1 seul l'est).
- **Fiches réelles, à confirmer** (`GESTES-REELS-1225`) : renvoi quand les colis de Futurlog prouvent l'article manquant, changement d'adresse, même quand le routeur est sorti avant (pièce, veto). Jamais automatiques,
  et seulement si leur position n'est pas coupée. Un point relais n'est jamais demandé par F7, qui porte l'adresse Shopify.
- **Colis fermé** (`COLIS-FERME-1225`) : fait `commande_colisee` ; la réponse dit que le changement n'est plus possible, plus de capture demandée. **Point relais** (`RELAIS-AVANT-COLISAGE-1225`) : lu dans le mode de livraison Shopify.
- **Textes creux** : une seconde attente de suite, sans fait, question ni geste nouveau, ne part plus (`ATTENTE-REPETEE-1225`) ; une phrase de notre message précédent est retirée (`DEJA-DIT-1225`) ; une démarche chez le logisticien n'est
  écrite que si le ticket part (`ticket_non_ouvert`).
- **Routine** (`REPONSES-RELUES-1225`) : le relevé montre aussi les réponses envoyées qui annoncent une suite sans rien derrière.

## Erreur de produit signalée en cours de conversation (`JUSTIFICATIFS-SUITE-1225`, 2026-12-25)

Demandé par Simon : que le service avance seul sur les erreurs de préparation (« Oui, commence »).

- **Mesure** (45 jours) : pour une erreur de préparation, l'équipe renvoie 31 fois et ouvre 12 tickets. Sa première réponse est souvent la demande de photos et d'attestation. Le service ne l'a jamais envoyée depuis le lancement ; deux
  demandes (853, 888) l'ont manquée parce qu'il avait déjà écrit dans la conversation.
- **Règle** (`core/redaction.ts suiteDuService`) : une conversation où seul le service a répondu n'est pas gelée ; les justificatifs (ou l'attestation de non-réception) partent avec la réponse, avec toutes les conditions de
  `documentAJoindre`. Une seule fois ; jamais si l'équipe ou le logisticien y a écrit, ni si les échanges viennent d'une autre conversation.
- **Fiche de renvoi** : jamais pour une commande déjà renvoyée (« BIS »). Une nouvelle commande créée à la main dans Shopify n'est pas reconnue : la personne qui valide la vérifie.
- **Écarté, mesure à l'appui : renvoi ou ticket sur la seule parole de la cliente.** Sur 20 cas réels, deux essais, l'IA à qui l'on donne les lignes de la commande se dit sûre 4 à 5 fois et se trompe une fois sur deux : article
  non compris dans le kit (678, 80), un flacon pris pour le kit entier (139). Et les quatre « manques prouvés » par les colis de Futurlog portent la même référence, en rupture : ce ne sont pas des erreurs du logisticien, un ticket
  l'accuserait à tort.

## Qui a répondu, et ce qu'il reste à faire (`SERVICE-A-REPONDU-1225`, `TRAITEES-JUSTES-1225`, 2026-12-25)

Signalé par Simon : « certains dossiers sont placés dans traité par le service alors que non » (826), puis « plein de conversations […] qui ont eu un message automatique ne sont pas catégorisées comme traitées par le service ».

- **Cause** : un seul onglet répondait à deux questions. Sur 36 demandes où le service avait écrit, 4 y étaient ; et 3 des 7 demandes de l'onglet avaient été répondues par l'équipe (440, 445, 528).
- **Règle** : le groupe (un seul par demande) dit ce qu'il reste à faire. L'onglet « Le service a répondu » dit qui a répondu et s'ajoute aux autres ; les lignes des autres onglets portent la même étiquette.
- **« Traitée par le service »** : seulement ce que le service a fait. Ni l'ombre, ni une réponse type que le routeur avait choisie quand c'est l'équipe qui a répondu.
- **Promesses oubliées** (`store/promesses.ts`) : une réponse de l'IA déjà partie qui annonce une suite, sans retour à l'équipe (765, 826 : avant `ATTENTE-IA-1222`), revient dans « À confirmer » au passage suivant. Une fois
  par envoi, 14 jours, jamais si une autre réponse ou un ticket a suivi. Aucun e-mail.

## Les preuves partent chez Futurlog sans clic (`PREUVES-FUTURLOG-1225`, 2026-12-25)

Simon, sur les demandes 893 puis 826 : « quand il a une preuve, une pièce, il doit être capable de l'envoyer direct à futurlog, créer le ticket et suivre le dossier » ; « y'avait juste à demander les preuves par
photo + les bons documents à compléter ». Remplace « F2 garde le clic de l'équipe » pour ces cas.

- **Demander** : article manquant ou mauvais article, sans photo : photos et attestations demandées dès la première réponse, même si Futurlog dit encore « en route » (826 : reçue, relevée « en route » cinq jours après).
  L'attestation de non-réception exige toujours « livré ».
- **Ouvrir le ticket** (`core/ticket-service.ts`, motif `preuve`) : photo où le produit est visible, lue, et toutes les lectures d'accord sur l'erreur, ou une casse à la livraison dite dans le texte. Texte fixe, sans SKU ni quantité
  devinés. De même quand les justificatifs demandés reviennent conformes : le ticket attendait une fiche de l'équipe et ne partait jamais.
- **Répondre à Futurlog** (`jobs/preuves-futurlog.ts`) : il demande des photos dans un ticket, la cliente les a déjà envoyées, dans cette conversation ou une autre sur la même commande : transmises une fois.
- **Jamais transmis** : pièce non lue, pièce d'identité, capture (relevé bancaire), facture, photo sans produit. **Jamais de ticket** : santé, qualité du produit (couleur, odeur, texture, bouchon qui fuit), erreur de commande de la
  cliente, article en rupture connu des lignes Futurlog, commande déjà traitée, ticket existant, plus de 30 jours.
- **Mesure** (27 demandes réelles avec photos, vraie lecture des pièces, rien écrit) : ticket pour 893, 731, 579, 480, 760, 759, 574, 448, 381, 393, 280 ; rien pour 842, 597 (santé), 832, 645, 479, 438 (qualité), 817, 768.
  Réserve : 280 était une erreur de la cliente (le lot contenait bien cinq pièces), Futurlog l'aurait écarté.
- **Reste à une personne** : renvoi ou remboursement, attestation demandée par Futurlog avec pièce d'identité, photo de plus de 5 Mo (non lue). Ces tickets ne sont pas encore relancés tous les quatre jours.

## Tous les tickets Futurlog sont relancés (`RELANCE-PORTAIL-1225`, 2026-12-25)

Simon : « on fait en sorte que tous les tickets soient relancés automatiquement sur futurlog si on a pas de réponse sous 5 jours (configurable dans les options) ». Avant : 4 jours, et seulement les tickets F1 à F3 du
service ; aucune relance n'était jamais partie.

- **Règle** (`core/relance-portail.ts`) : ticket `en_cours` ou `attente_futurlog` au relevé de ce passage, rien de nouveau depuis cinq jours calendaires, même si Futurlog a écrit « je vous tiens informé ». Ouvert par l'équipe
  comme par le service. Au plus dix relances par passage et dix par ticket sans nouvelle.
- **Jamais** : litige validé ou avoir annoncé, question de Futurlog (l'équipe répond), message de notre côté en attente ou récent, plus de soixante jours, samedi.
- **Délai** : `delai_relance_futurlog_jours`, réglable par toute l'équipe, de 1 à 30. La coupure et le plafond restent à l'administration.
- La relance n'est pas rattachée à la demande : elle ne la fait pas sortir de « À confirmer ».
- **Première vague**, simulée le 25/12 : 25 tickets, six exclus car réglés.

## La cliente choisit, Brow.X confirme (`CHOIX-CLIENTE-1225`, 2026-12-25)

Simon : « le choix appartient au client, on propose et il choisit, puis grâce à la réponse on agit et on laisse l'exécution finale dans à confirmer pour browx ».

- **Proposer** : quand le service transmet une preuve à Futurlog, sa réponse (ou T5) finit par une phrase fixe, renvoi du produit ou remboursement, et demande le nom du produit. Pas de question si elle a déjà dit ce qu'elle veut et
  quel produit.
- **Lire** (`core/choix-cliente.ts`) : une seule solution nommée, sans négation, question ni reproche. Vaut aussi après une question de l'équipe. Sinon, une personne lit.
- **Préparer** (`store/choix-cliente.ts`) : renvoi d'une unité, ou remboursement du prix payé d'UNE unité, jamais la commande entière. L'article doit être le seul que ses mots désignent dans la commande ; sinon aucune fiche, la
  demande reste « À confirmer ». Une fiche existante, même refusée, n'est pas doublée.
- **Exécuter** : toujours au clic d'une personne. `geste_renvoi` coupé : aucune fiche de renvoi.

## Renvoyer des articles, préremplis, et brouillon Shopify (`RENVOI-ARTICLES-1228`, 2026-12-28)

Brow.X (#17754) : « L'idéal serait que les produits de la commande concernée apparaissent automatiquement […] ajouter ou supprimer des produits facilement, et que chaque modification permette de générer
automatiquement une commande en brouillon dans Shopify. » Tranché par délégation, à vérifier par Simon :

- **Brouillon au clic, pas à chaque modification** : un brouillon par changement de quantité en créerait des dizaines. Un clic « Préparer un brouillon dans Shopify » l'enregistre (`brouillons_renvoi`, migration 0109), le passage
  `manuels` le crée (`draftOrderCreate`, seule mutation de brouillon ; jamais validé, envoyé ni supprimé par le service). Rien n'est expédié ni réservé, aucun e-mail.
- **« L'équipe décide de renvoyer »** : toujours un clic « Créer le renvoi », même si le renvoi est « automatique ».
- **Commande** : celle que la personne voit et choisit, si la demande la cite (relu en base) ; le n° du routeur ne la remplace jamais en silence.
- **Article hors de la commande** : relu dans Shopify (référence, stock, prix), jamais sans le clic d'une personne. Vingt articles au plus (cinq avant), pour le service aussi, dans ses plafonds.
- **Jamais deux colis, ni un colis chez une autre personne, sans le dire** : un brouillon et un renvoi de la même commande se signalent l'un l'autre, sur la fiche aussi, comme une commande d'une autre adresse e-mail (case à cocher, relue au clic) ; un renvoi déjà ouvert chez Futurlog (« BIS ») après la fiche est nommé et le clic refusé, sans case (#19060, 2026-12-28) ; une commande déjà renvoyée par Futurlog (`#17754BIS`) est refusée avant et après le clic.
- **Protections gardées** : conversation reprise par l'équipe, nouveau message de la cliente ou réponse de l'équipe après la préparation : le service ne crée pas le renvoi. Le formulaire dit la première avant le clic ; le brouillon
  reste possible dans tous les cas.
- **Adresse** : relue dans Shopify à l'affichage, jamais gardée ; une commande passée avec une autre adresse e-mail ne la montre pas dans le formulaire.

## Retours de Brow.X du 28 décembre, côté écran (`RECHERCHE-REPONSES-1228`, `ENVOI-VISIBLE-1228`, `RETOUR-DETAIL-1228`, `REVENDEURS-1228`, 2026-12-28)

- **Recherche d'une réponse type** : elle ne lisait que le titre et les 140 premiers caractères. Elle lit le texte entier, sans accents, apostrophes ni pluriel, titres d'abord ;
  les mots proches se trouvent l'un l'autre (cassé, endommagé, abîmé ; manquant, incomplet ; revendeur, distribution), et chaque résultat montre l'extrait surligné. Sans résultat, la touche Entrée envoyait le
  formulaire « Répondre » ; elle ne fait plus rien.
- **Facture envoyée invisible** (#19965) : elle était partie avec son PDF. La page montrait jusqu'à dix minutes la conversation lue avant l'envoi. Une réponse partie depuis la lecture gardée fait relire Gmail avant d'afficher.
- **Nombre d'articles d'un retour** (#18708) : Futurlog liste trois articles et n'en compte que deux ; le troisième (colle GLUE002) porte la quantité 0. Le total reste celui de Futurlog, chaque article est montré avec son sort, et
  celui qui n'est pas compté est « à vérifier ». Un second retour de la même commande porte cette colle, encore en livraison. Aucune adresse connue vers un retour précis dans MyFuturLog : le lien ouvre le portail, avec le n° à chercher.
  L'état 210 se dit « Retour en cours de livraison ». Alerte de lecture ancienne à 40 heures : aucune tournée le samedi.
- **Revendeurs** : Brow.X Professionnel et PURE K seulement, 1 000 € minimum, SIREN et TVA, dans T70, T161 et les trois fiches. En production, T69 porte encore un texte du 7/12 qui masque celui validé le 15/12.

## Article manquant : la réponse de Brow.X, mot pour mot (`PRODUIT-MANQUANT-1228`, 2026-12-28)

Brow.X, sur #19451 (demande 926) : « réponse par le service non conforme à notre politique », avec le bon texte. Simon : « la bonne réponse a été enregistrée […] mais elle n'en tient pas compte ».

- **Réponse type T200** (`templates/client-article-manquant-justificatifs.fr.md`), modifiable par l'équipe : photo des articles, photo de l'étiquette, attestation de non-détention jointe, 7 jours après la livraison. Le mauvais produit garde
  T4 et ses deux attestations.
- **La réponse type fait foi** : premier message qui ne parle que de cette erreur (liste fermée, `seulementCetteErreur`) : le service envoie la réponse type active (T200, T4 ou T183), sans rédacteur ni juge. Il en retire la photo déjà reçue.
  Une autre demande, une question d'un autre ordre, une plainte, un remboursement ou un lien vidéo : l'IA répond et son juge relit.
- **Article manquant** : les deux lectures le disent, ou le message le dit et aucune lecture ne dit autre chose (ni « il ne manque rien », ni un produit reçu à la place d'un autre).
- **Délai de 7 jours** partout (T4, T183, T200), au lieu de 2 semaines. Passé, ou date de livraison inconnue et colis parti depuis plus de 14 jours : la phrase est retirée.
- **Colis renvoyé** (« BIS ») et livré : l'erreur dans le second colis se documente, même si le premier a un ticket. Encore en route : rien ne part, le renvoi est la solution. L'attestation de non-réception, le ticket et le renvoi gardent leurs règles.

## Attestation jointe par l'équipe (`ATTESTATION-EQUIPE-1228`, 2026-12-28)

Signalé par Brow.X : « ma réponse ne s'envoie pas » (826, commande #19618 ; 926, #19451).

- **Cause** : depuis le 23/12 l'application propose de joindre une attestation vierge, mais le passage qui envoie n'admettait que les factures et documents de commande. Quatre réponses annulées les 27 et 28/12
  (`brouillon_piece_inconnue`), aucune attestation jointe par l'équipe n'est jamais partie.
- **Règle** (`jobs/pieces-manuel.ts documentAdmis`) : la même fonction juge le document quand l'équipe clique et quand il part. Une attestation passe si elle est la nôtre, à l'octet près. Un test envoie chaque document proposé.

## Fichiers et documents de l'équipe (`DOCUMENTS-EQUIPE-1228`, 2026-12-28)

Brow.X : « je veux pouvoir envoyer des documents format pdf ou autres à des clientes », « que les filles puissent avoir le guide PURE K en pièce jointe », « l'équipe doit pouvoir les ajouter elle-même dans la liste ».

- **Dans « Répondre »** : fichiers de l'ordinateur (4 Mo au plus ensemble), guide PURE K, documents de l'équipe, attestations, factures. Dix documents et 15 Mo au plus par réponse. Types en liste fermée, jugés au contenu
  (`core/fichiers-joints.ts`) ; jamais d'exécutable, page web, dessin SVG, archive ni macros d'un fichier Word ou Excel récent. Refus dans la page avant l'envoi, puis contrôle refait par le serveur.
- **Liste de l'équipe** (`/modeles/documents`, table `documents_equipe`, 40 documents au plus) : n'importe quel membre ajoute, renomme et retire.
- **Départ** : au clic, la ligne d'envoi garde l'empreinte, le type et la taille de chaque fichier (`envois_manuels_pieces`, jamais le nom ni les octets). Le passage n'envoie que ces fichiers, pour cette réponse ; une pièce
  ajoutée à la main dans Gmail reste refusée. Un document retiré de la liste ne change rien à une réponse qui attend.
- **Gros messages** : au-delà de 2 Mo, brouillon et envoi passent par l'adresse `/upload` de Gmail (35 Mo documentés) ; en dessous, rien ne change.

## Facture demandée : préparée, un clic pour l'envoyer (`FACTURE-PREPAREE-1228`, 2026-12-28)

Brow.X, sur #19988 : « pourquoi le service n'a pas pu le faire automatiquement alors que la demande est simple, avec toutes les infos fournies ».

- **Cause** : une facture corrigée était toujours à remplir à la main, et les deux lectures se partageaient entre « facture » et « modification ».
- **Règle** : la demande porte l'étiquette « facture », attend l'équipe et n'a qu'une commande, jamais trouvée par la seule adresse : la facture est cochée, la réponse type (T197) est posée et la correction (nom, société, adresse, TVA) se
  remplit d'après le message, à l'ouverture du formulaire. Chaque valeur figure dans le message, sinon elle n'est pas reprise.
- **Jamais** la facture d'une autre personne : Shopify doit dire que la commande est la sienne. L'envoi attend que la correction soit lue, et ce qui est déjà écrit reste.
- **Reste** : une personne relit et envoie. L'envoi sans clic est une décision de Simon.

## Enregistrer une réponse type sans être arrêté (`ENREGISTRER-TEXTE-1228`, 2026-12-28)

Brow.X, sur #19618 : « je suis allé dans réglages pour essayer de modifier la réponse, et après je peux rien faire ». Aucun texte n'avait été enregistré depuis le 7 décembre.

- **Cause** : un texte qui ne finit pas exactement par la signature était refusé (le leur finit par « L'équipe Service Client »), et une case « Je confirme » bloquait « Enregistrer ».
- **Règle** : la signature se remet seule à l'enregistrement et à l'aperçu ; le clic sur « Enregistrer » suffit. L'historique permet de revenir à l'ancien texte.
- **Liste des réponses types** : elle débordait à droite sur un écran d'ordinateur portable et cachait « Insérer ce texte » ; elle s'ouvre au milieu de la fenêtre. Une recherche montre tout de suite le texte du premier résultat.

## La commande nommée par son jour d'achat (`COMMANDE-DATEE-1227`, 2026-12-27)

Relevé du passage 319 (demande 394) : la cliente écrit « une commande passée sur votre site le 22 décembre », sans numéro. Le service ne connaissait en base que le numéro d'un échange du début du mois : il a lu cette
ancienne commande, déjà livrée, et laissé la demande à l'équipe avec une réponse préparée qui la disait livrée.

- **Règle** (`core/commande-seule.ts entreeDeLaCommandeDatee`) : premier message, aucun numéro écrit, un seul jour d'achat écrit (« commande du », « commande passée le », « commandé le »), une seule commande non annulée de l'adresse ce
  jour-là (heure de Paris), depuis 45 jours au plus : la rédaction reçoit l'état et le lien de celle-ci, comme si elle était seule. Élargit `ETAT-SANS-NUMERO-1225` (« une seule commande ») à plusieurs commandes ; toutes ses autres
  gardes restent, dont l'expéditrice authentifiée et la phrase « Si votre message concerne une autre commande… ».
- **Jamais une date de livraison ou d'envoi** : « commande livrée le », « expédiée le », « devait arriver le » ne désignent rien. Deux jours, deux commandes le même jour ou aucune : comme avant.
- **L'état seul** : la décision garde l'ancien numéro, la rédaction ne voit ni l'un ni l'autre ; aucun ticket, geste ni document.
- **À l'envoi** (`jobs/actions.ts`) : la ligne reprenait l'ancien numéro de la décision et aurait relu son état. Le numéro porté par la rédaction passe d'abord, et la ligne d'envoi n'en porte aucun. Vu en répétition, jamais en production.
- **Fêtes et date de livraison** (`JOURS-FERIES-1227`) : à « êtes-vous fermés pendant les fêtes ? », la rédaction répond par la fiche des jours fériés ; à une question de date, par une vérification nommée. Le juge et ses consignes n'ont pas changé.
- **Limite** : si la réponse est retenue, celle préparée pour l'équipe s'appuie encore sur la commande du dossier, donc sur l'ancienne.

## La nouvelle demande après une réponse du service (`SUITE-NOUVELLE-DEMANDE-1227`, 2026-12-27)

Relevé du passage 321 (demande 909) : le service répond à une cliente que son colis est fermé ; elle demande alors un remboursement. L'IA a écrit une réponse qui redemandait le n° de commande, donné dans le premier message,
et ce texte n'est pas parti.

- **Cause** : la suite est lue « nouvelle demande », le routeur reprend la chaîne ordinaire et la rend sous un autre motif que `reponse_apres_modele` (ici une divergence). La voie C la traitait comme un premier message : ni les
  échanges ni le n° écrit plus haut, puis `redaction_envoi_non_replanifie`, car une conversation ne porte qu'une ligne `REDACTION`.
- **Règle** (`core/redaction.ts motifDeReprise`) : une suite typée « nouvelle demande » ou « relance » après un envoi du service et laissée en exception est une reprise, comme `reponse_apres_modele` et comme une réponse avec photo (`SUITE-AVEC-PIECE-1224`).
- **Inchangé** : `suite_envoi = envoi` exigé, une réponse au plus par message, relecture de Gmail avant l'envoi, juge, santé, consigne, pièce d'identité et réclamation ouverte fermées. Un remboursement reste décidé par une personne.
- **La date de la cliente** (`DATE-DE-LA-CLIENTE-1227`, demande 909) : la réécriture recopiait la date de la cliente et retombait sur le refus `date_delai`. Sa consigne nomme maintenant ce refus et `etat_livre` ;
  le contrôle du code et le juge n'ont pas changé.
- **Demande reçue** (`DEMANDE-RECUE-1227`, vu en répétition) : « nous avons bien reçu votre demande de remboursement » est une réponse d'attente, la demande revient à l'équipe. Sans cette règle, elle quittait sa liste.

## Guide PURE K (`GUIDE-PURE-K-1228`, 2026-12-28)

Brow.X : « j'avais déjà partagé ces infos », avec le guide de neuf pages. L'équipe le joint en une case (`DOCUMENTS-EQUIPE-1228`). Cinq fiches en sont tirées : ordre des étapes, sourcils, poudre, kits, entretien. Les temps de pose n'y sont pas
(aucun chiffre dans une fiche générale) : ils se lisent dans le guide. Il ne dit pas si, sur les sourcils, la lotion couvre tout le poil : la question de la demande 866 reste à poser à Brow.X.

## Passage du 28 décembre, 11 h 05 : trois corrections (2026-12-28)

- **Annulation à confirmer** (`ANNULATION-A-CONFIRMER-1228`, demande 934) : cinq messages en espagnol, « commande passée par erreur », et aucune fiche : le routeur sort avant de conclure, et le vocabulaire fermé de T13 ne lit que
  le français et l'anglais. Quand A et B lisent tous deux une annulation, sur une seule commande de la cliente, payée, pas encore préparée (états 1, 25, 30 sans colis), une fiche naît, toujours « à confirmer » par une personne.
  L'annulation sans clic garde toutes ses conditions.
- **« Aucun problème »** (demande 926) : « merci aucun problème, je reviens vers vous » recevait une réponse de plus, le mot « problème » y passait pour une demande. La formule est retirée avant la lecture ; tout le reste de
  `MERCI-APRES-REPONSE-1223` est gardé.
- **Produit dit périmé** (demande 941) : le service écrivait « désolés que votre produit soit périmé » sur la seule parole de la cliente, alors que l'équipe a déjà expliqué (30 novembre) qu'une date s'y lit année, mois, jour. Le texte
  rapporte ce qu'elle signale et demande une photo où la date se lit ; l'affirmer ou le nier est refusé par le code (`perime_affirme`), et le service récrit.

## Passage du 28 décembre, 11 h 05 : demandes 909 et 937 (2026-12-28, routine)

- **Remboursement lié au retour du colis** (`REMBOURSEE-DES-QUE-1228`, demande 909) : l'équipe avait écrit « vous pourrez être remboursée dès que le colis sera revenu dans nos locaux » ; le service ne lisait pas cette promesse et
  répondait « nous étudions votre demande de remboursement », que le juge refusait. Cette forme est lue (« vous pourrez être remboursée » avec une étape ; « si », « nous pourrons », « pourriez », partiel : rien). Quand la commande est fermée ou en
  route, le fait `remboursement_au_retour` donne la phrase exacte à écrire, sans rien demander à la cliente. **Garde assouplie** : le juge admet le rappel de cette promesse ; un remboursement dit fait, immédiat, chiffré ou daté reste refusé.
  Banc du juge : 412 justes sur 414, aucun texte fautif accepté.
- **« Déjà préparée » d'une commande partie** (`PREPAREE-PUIS-PARTIE-1228`, 909) : accepté seulement si le texte dit aussi, à raison, qu'elle est expédiée. **Garde assouplie.**
- **Photos demandées puis reçues** (`PIECE-DEMANDEE-RECUE-1228`, demande 937) : l'accusé de réception passait pour une seconde attente et ne partait pas. Il part quand notre dernier message posait une question et que la pièce est
  arrivée et lue ; la demande revient à l'équipe avec l'envoi, le remboursement reste décidé par une personne. **Garde assouplie.**
- **Laissé fermé** (demande 927) : un simple merci qui cite une commande passée avec une autre adresse e-mail. L'identité n'est pas prouvée ; une personne répond ou ferme.
- Répétition sans envoi, même code : 909 acceptée 2 fois sur 4, 937 4 fois sur 5. Le juge varie d'un essai à l'autre ; un refus laisse la demande à l'équipe, avec sa réponse préparée.
- `SUFFIXE_REPRISE` passe à 9 : les demandes encore sans réponse sont relues une fois au premier passage après la fusion.

## Annulation sans clic (2026-12-28, Simon : « Oui, automatique »)

- **Avant la mise en colis** (`ANNULATION-AUTO-1228`, demande 934) : quand `geste_annulation` vaut `auto`, le service demande seul l'annulation à Futurlog (F6), attend l'état 6 dans GetShipments, puis annule dans Shopify sans
  rembourser. **La première passe toujours par un clic** : tant que `preuve_ordercancel_sans_remboursement` n'est pas posée par une annulation réussie, chaque fiche naît à confirmer. Conditions, toutes nécessaires : plafond
  `gestes_max_par_jour`, aucun ticket Futurlog ouvert ou récent sur la commande (équipe comprise ; résolu depuis plus de 7 jours : ne compte pas), porte des envois ouverte à cet instant, A et B lisent une annulation, une seule commande de la cliente (voie 1), payée, états 1, 25 ou 30 sans colis.
- **Hors du vocabulaire fermé** (autre langue, « commande passée par erreur ») : l'IA relit les messages et rend une fiche fermée (`core/annulation-sure.ts`). Condition, alternative, un seul article, autre commande, retour sur la demande,
  confiance non haute : un clic. Banc `eval/annulation-sure-run.ts` : 25 cas inventés, cinq essais, 125 justes sur 125, aucune annulée à tort. Vraies demandes, réserve du code et IA réunies, trois essais : 407, 508, 662 et 689 sans clic si la
  commande n'est pas préparée (4 sur 10) ; 63, 294, 395 et 934 au clic (doute de l'IA) ; 47 et 647 au clic (réserve du code). La demande 934 passe donc par un clic : son premier message ne demande pas nettement l'annulation.
- **Un seul e-mail** : quand l'annulation part sans clic, T54 est la seule réponse ; la voie C ne rédige rien pour ce message.
- **Relecture indépendante de la PR 118, corrigée avant fusion** : (1) deux commandes ouvertes et aucun n° écrit : aucune fiche, on ne sait pas laquelle annuler ; (2) la demande sans clic ne part qu'APRÈS les décisions d'un passage,
  conversations et portail relus, obstacles repassés (ticket, équipe, message plus récent de la même cliente dans une autre conversation) ; un obstacle rend la fiche à confirmer et prévient l'équipe ; « Actualiser » une conversation ne crée jamais
  de fiche sans clic ; (3) pièce jointe, santé, consigne détectée, deux demandes, correction « laisser à l'équipe », ou sortie du routeur hors de quatre motifs : un clic ; (4) conversation tenue par l'équipe : aucune fiche ; (5) `SUITE-GESTE-1228` :
  quand l'IA a déjà répondu au message, la réponse promise par la fiche (T54, T180, T58) part quand même après le clic, une fois par geste (avant : annulée, `sujet_pris`) ; (6) la fiche dit que le service annule dans Shopify.
- **Seconde vérification** : sans n° écrit, l'historique Shopify doit avoir été lu en entier ; une lecture Gmail partielle suspend toute annulation sans clic jusqu'au passage suivant ; une nouvelle demande de la cliente décidée après la fiche
  (même si le service y a déjà répondu, jamais un simple merci) empêche l'annulation automatique dans Shopify : une personne la fait, prévenue ; litige et menace exigent un clic, un ton mécontent non ; un clic donné entre-temps n'est jamais effacé.
- États vérifiés sur le relevé réel : #20002 et 87 autres colis prêts se lisent 30, colis 30, colisé (fiche « retour » et ticket F9 permis) ; les commandes aux états 1 et 25 n'ont aucun colis (F6 permis).
- **Connu, laissé** : une fiche d'annulation encore à confirmer quand le colis est préparé se ferme au clic (« trop tard ») ; la fiche « retour » ne naît pas à sa place, l'équipe est prévenue.
- **Colis déjà prêt** (`RETOUR-COLIS-PRET-1228`) : l'idée de demander à Futurlog de « bloquer le colis » est abandonnée. Sur chaque ticket retrouvé (113329, 112719, 106337, 100541, 99693, 99519), Futurlog répond qu'une commande colisée ne s'annule plus et
  propose son retour. La demande donne donc la fiche « retour » (F9 puis T180), **toujours à confirmer** : l'équipe préfère parfois laisser partir le colis (113329). Le remboursement garde son propre réglage.
- Vérifié en lecture : les 13 commandes annulées par Futurlog et encore au relevé sont toutes à l'état 6 sans colis ; la suite dans Shopify a donc son signal. Aucun réglage n'est changé par ce lot.

## Colis non retiré, code dans un partenariat, démarchage (2026-12-28 au soir, demandes 944, 947, 948)

- **`COLIS-NON-RETIRE-1228` (947)** : la cliente écrit que son colis est reparti du point relais et demande un nouvel envoi. Futurlog ne rend plus cette expédition : le routeur s'arrêtait à `etat_non_relu`
  avant T181, et l'IA ne savait parler que d'un remboursement après retour. Le code envoie désormais T181, la réponse validée par Brow.X le 2026-12-15, mot pour mot dans sa version active, sans rédacteur ni juge.
  Conditions, toutes exigées (`core/colis-non-retire.ts`) : un seul retour relevé, encore en route, sous le même n° de suivi Mondial Relay que l'aller ; dernier état gardé autre que « livré » ; commande de la même
  adresse e-mail, livrée en France, ni remboursée, ni retournée, ni renvoyée ; aucune réponse de notre côté, dans aucune conversation de cette demande ; message en français qui ne parle de rien d'autre. Commande relue juste avant l'envoi.
  Jamais à une cliente qui dit que le retour n'est pas de son fait (pas prévenue, point fermé ou complet, colis refusé ou abîmé, reparti trop tôt, erreur du transporteur) : T181 dit « pas retiré à temps » et fait payer.
  Un remboursement demandé n'y entre pas (il est déjà un choix). Le choix de la cliente revient à l'équipe, aucun geste n'est préparé.
- **`CODE-PARTENARIAT-1228` (948)** : « un code promo à partager à ma communauté » dans une proposition de partenariat était lu comme une demande du code de première commande (T162). Une proposition de partenariat, ou une
  cliente qui a déjà commandé, ne reçoit plus T162 : l'équipe garde la demande, avec une réponse préparée.
- **`DEMARCHAGE-VENTES-1228` (944)** : offre de ventes à la première personne ET n° de messagerie privée de la boutique demandé : `demarchage_sans_reponse`, sous toutes ses gardes. Un mot de créatrice, d'institut, de
  revente ou de distribution l'exclut.
- **Gardes assouplies** : T181 part sans clic et cite deux tarifs fixes (5,99 € et 7,99 €) et la règle de remboursement hors port ; un démarchage de plus ne reçoit aucune réponse et ne se voit plus dans « À vous de répondre ».
- `SUFFIXE_REPRISE` passe à 10 : les demandes encore sans réponse sont relues une fois.

## Choix demandé sans point d'interrogation (`CHOIX-SANS-QUESTION-1229`, 2026-12-29, demande 954)

L'équipe avait proposé un échange ou un remboursement, en liste, avec « nous vous remercions de bien vouloir nous communiquer l'option que vous préférez ». La cliente a choisi le
remboursement. La réponse de l'IA le notait, mais elle a été retenue comme une attente répétée : le choix n'était reconnu que si l'équipe avait écrit un point d'interrogation.

- `remboursementChoisi` admet aussi une demande de choix à l'impératif (« nous indiquer, communiquer, préciser… » avec « préférez, souhaitez, choix » dans la même phrase) et lit les
  lignes de liste qui la suivent. La réponse de la cliente peut compter 60 mots au lieu de 40, comme `choixDeLaCliente`.
- Inchangé : deux solutions proposées, aucune négation dans la proposition, un seul choix nommé, ni question ni doute. Le remboursement reste fait par une personne : la demande lui revient avec l'envoi.

## Une seule réponse par demande, bien informée (`UNE-REPONSE-PAR-DEMANDE-1229`, 2026-12-29, Simon : « oui corrige »)

Demande 934 : la cliente avait écrit dans plusieurs conversations. Futurlog avait répondu (« colisée, je demande le retour »), l'e-mail qui le disait attendait, et le service en
avait préparé un second, qui ne le savait pas. La garde de l'envoi n'aurait laissé partir que le premier, mais l'autre revenait à l'équipe pour rien.

- Quand une cliente réécrit pour la même commande, l'IA lit ses deux autres conversations les plus utiles et la réponse de Futurlog que personne ne lui a encore dite. L'e-mail de la
  commande, relu dans Shopify, doit être celui de la conversation.
- Cela change seulement ce que l'IA et la relecture lisent. Les faits, l'attestation ou les justificatifs à joindre et le ticket se décident comme avant.
- La réponse la plus récente remplace la nouvelle de Futurlog qui attendait (`remplacee_par_recente`), dans la même transaction, si elle a relu cette conversation jusqu'à son dernier
  message, si elle dit la nouvelle, retour compris, et si elle annonce encore la suite. Une réponse à une question de la cliente ne cède jamais : elle part la première, et l'autre
  revient à l'équipe, comme avant.
- Aucune nouvelle n'est remise si nous avons écrit à la cliente depuis, si la commande est livrée ou annulée, si la cliente dit avoir reçu son colis, ou si la réponse la plus récente de Futurlog, même sur un autre ticket,
  attend l'équipe ou parle d'argent.
- Limite : une conversation reprise par l'équipe sort du routeur sans n° de commande retenu ; la réponse de Futurlog n'y est pas encore donnée à l'IA.
- `SYSTEME_JUGE` est inchangé. Essai du vrai modèle sur un cas fictif calqué sur 934, dix fois : la nouvelle et le retour sont dits 7 fois ; les 3 autres, l'ancienne réponse part.
- Un passage envoie d'abord ce qui est dû, puis décide : deux réponses n'attendent ensemble que si le passage tourne hors de la fenêtre d'envoi (10 h 30 à 20 h 30) ou disjoncteur ouvert.

## Deux conversations arrivées dans le même passage (`CONVERSATIONS-MEME-PASSAGE-1230`, 2026-12-30, demande 966)

Entre deux passages, la cliente écrit, l'équipe lui répond dans Gmail, puis elle réécrit dans une conversation neuve. Le service ne connaissait encore aucune des deux : l'IA écrivait sans
la réponse de l'équipe, puis la garde de l'envoi, qui venait de l'apprendre, retenait le texte (`reponse_equipe_autre_conversation`).

- Les conversations lues par le passage lui-même complètent celles de la base (`AUTRES-CONVERSATIONS-1223`), sous les mêmes conditions : même cliente, conversation reprise par l'équipe,
  aucun n° cité, deux au plus. Aucune lecture Gmail de plus : chaque conversation est lue une fois.
- La garde de l'envoi est inchangée : une réponse de l'équipe écrite après le message de la cliente retient toujours la nôtre.
- Une réponse déjà annulée ne se rejoue pas : 966 reste à l'équipe.

## La cliente choisit la réexpédition de son colis revenu (`CHOIX-REEXPEDITION-1229`, 2026-12-29, demande 947)

L'équipe avait proposé un renvoi en point relais (5,99 €) ou à domicile (7,99 €). La cliente a choisi le domicile ; la réponse le notait, puis ajoutait que le remboursement se
ferait après la réception du retour, et parlait d'un colis en route alors que l'équipe l'avait dit revenu.

- Notre dernier message proposait la réexpédition en point relais ou à domicile (l'équipe, ou T181) et la cliente en nomme une seule, sans question ni doute : l'IA reçoit le fait
  `choix_recu`, jamais l'état du retour. La demande revient à l'équipe avec l'envoi ; aucun geste n'est préparé (décision 29).
- Quand l'équipe a écrit que le colis est arrivé à l'entrepôt, un relevé Futurlog qui le dit encore en route n'est plus donné à l'IA.
- Essai du vrai modèle sur un cas fictif calqué sur 947, six fois : le remboursement était cité deux fois avant, aucune après. `SYSTEME_JUGE` est inchangé.

## N° de suivi reconnu, refus que personne n'a demandé (`SUIVI-RECONNU-1230`, `REFUS-NON-DEMANDE-1230`, 2026-12-30, demandes 965 et 826)

- La cliente écrit son n° de suivi et c'est celui d'un colis d'une seule commande chez Futurlog : l'IA reçoit le fait `commande_connue` et ne lui demande plus son n° de
  commande. Rien n'est dit de cette commande (ni état, ni contenu, ni n°) et aucun geste n'en part : l'adresse de la commande n'est pas forcément la sienne.
- « Nous ne pouvons plus la modifier » (ou l'annuler) est retiré par le code quand la cliente ne parle ni de changer, ni d'annuler, ni de livrer ailleurs. Si la phrase suivante s'y
  appuie, ou si le reste ne dit plus rien, le texte est gardé tel quel.
- `SYSTEME_REDACTION` et `SYSTEME_JUGE` sont inchangés.

## Conversation suivie par l'équipe : le service répond sans attendre (`SANS-DELAI-EQUIPE-1230`, Simon, 2026-12-30)

- Une note du 2026-12-22 parlait d'attendre 24 h sans réponse de l'équipe avant que le service n'écrive. Ce délai n'a jamais été codé : 4 réponses de reprise sur 24 sont parties
  moins de 24 h après un message de l'équipe (876 deux fois, 947, 826).
- Question posée à Simon le 2026-12-30, réponse : « Non, tout de suite ». Le comportement ne change pas : la réponse part au passage qui suit le message de la cliente. Ne pas
  ajouter de délai.
- Les gardes restent : si l'équipe a écrit après le message de la cliente, dans Gmail ou dans l'application, rien ne part.

## Réponses automatiques dans la langue de la cliente (`LANGUE-CLIENTE-1230`, Simon, 2026-12-30 : « Oui, prépare »)

Sur 58 réponses automatiques parties, 16 répondaient en français à une cliente qui écrivait en espagnol (12), en anglais (3) ou en allemand (1).

- **Où** : tout s'écrit et se contrôle en français, comme avant (rédacteur, juge, filtre, réponses types). Le texte final est traduit juste avant l'envoi (`jobs/actions.ts` `corpsTraduit`), puis
  la conversation, le suivi et les réglages sont relus : si l'équipe ou la cliente écrit pendant l'appel, rien ne part.
- **Réglage** : `envoi_langue_cliente`, absent = coupé. Simon l'ouvre, toute l'équipe peut le couper. Il est distinct de `reponses_langue_cliente` (aide à la saisie, au clic).
- **Quand** : la langue lue par le classifieur est l'anglais, l'espagnol, l'italien ou l'allemand, ET les mots de la cliente le confirment (ses autres messages si le dernier est trop court).
  Une suite née d'une réponse de Futurlog prend la dernière langue lue dans la conversation. Sinon, en français.
- **Texte** : salutation et signature sont fixes, posées par le code ; le prénom n'est jamais remis à l'IA. Vocabulaire imposé par langue (`MOTS_IMPOSES`).
- **Refus** : chiffre, prix (ordre compris), lien, variable, marque, code ou nombre de paragraphes changés, phrase restée en français, autre langue ; puis une **relecture** par un second appel
  (`SYSTEME_FIDELITE` : négation, délai, promesse, qui fait quoi, condition, omission, ajout). Un second essai, puis la réponse part en français. Panne ou budget atteint : en français. Elle
  n'est jamais retenue pour cela.
- **Mémoire** : le français de ce qui part traduit est gardé 30 jours (table `traductions`), juste avant l'envoi. Le passage, la réponse préparée et la page relisent nos propres réponses dans ce
  texte : sans lui, le service répéterait ses attentes et oublierait ses promesses. Il se retrouve par l'identifiant Gmail (Gmail remplace notre Message-ID). S'il ne peut pas être gardé, la
  réponse part en français.
- **Restent en français** : les réponses envoyées après un geste validé par une personne (elle a lu ce texte), les pièces jointes (attestations) et les messages manuels.
- **Limite** : après une proposition traduite (« renvoi ou remboursement ? »), un choix écrit en italien ou en allemand n'est pas reconnu par les règles (`core/choix-cliente.ts`) : l'IA ou l'équipe
  le lit, comme aujourd'hui.
- **Personne ne relit** : c'est l'écart avec la décision du 2026-12-15, qui voulait des traductions validées une à une par l'équipe. Accepté par Brow.X, sur la page des huit textes traduits, et
  **activé le 2026-12-30 à 17 h 35** (Simon : « Brow.X est d'accord, active la langue de la cliente », journal des réglages). Les attestations jointes restent en français.
- **Mesures** (2026-12-30, vrai modèle, aucun envoi) : 15 des 16 vraies réponses traduites, à chacun des deux derniers essais ; la seizième cliente avait écrit dans les deux langues, elle reste en
  français. Aucun des 42 messages français n'est pris pour une autre langue. Huit textes fréquents dans les quatre langues : 62 traductions acceptées sur 64. Relecture seule
  (`eval/fidelite-traduction-run.ts`, 23 contresens dont sept dans de longs textes, lus cinq fois) : aucune traduction fausse acceptée, 72 justes acceptées sur 75. 3,4 s au plus. Tout changement de `SYSTEME_FIDELITE` se mesure là.
- `SYSTEME_REDACTION` et `SYSTEME_JUGE` sont inchangés.

## Un état de colis qui ne répond pas (`SUIVI-CONTREDIT-1230`, 2026-12-30, demandes 908 et 980)

Deux des quatre réponses du passage de 19 h 35 donnaient l'état du colis à une cliente que cet état contredisait.

- **980** : « me han devuelto el paquete al remitente » ; UPS signalait un échec depuis deux jours, Futurlog restait à « en cours de livraison », et nous avons écrit « en cours d'acheminement ».
- **908** : l'équipe avait demandé un point relais pour renvoyer le colis, la cliente l'a envoyé, et nous lui avons redonné l'état de l'ancien colis, dans le relais où elle ne peut pas aller.

L'état et le lien ne sont plus ajoutés (`core/redaction.ts` `suiviSansReponse`) quand :
1. Futurlog dit le colis en route et le dernier événement du transporteur est un échec, un retard ou une tentative manquée ;
2. la cliente écrit que son colis repart chez l'expéditeur (cinq langues) ;
3. l'équipe a parlé d'un renvoi dans la conversation, sauf si c'est ce renvoi qui est lu ;
4. la même phrase lui a déjà été écrite. Un état qui a changé depuis se dit.

L'IA répond alors sans état, et la demande reste à l'équipe (`etat_retire`). « Renvoyé à l'expéditeur » n'est plus lu comme un renvoi promis (`COLIS_REPARTI`).

- **Mesure** : sur les six réponses déjà envoyées avec un état, l'état est retiré dans ces deux-là, gardé dans les quatre autres. Répétition sans envoi : 908 trois fois et 980 sept fois, aucun état de l'ancien colis.
- **Langue** : 980 est partie en français, car la ligne « Commande : » que nous ajoutons devant un formulaire comptait comme un mot français. Elle ne compte plus, et un message dont peu de mots
  sont reconnus prend la langue de ses autres messages, s'il ne contient aucun mot français.
- **`RELAIS-CONTESTE-1230`** : la cliente refuse le lieu (« je n'ai jamais indiqué cette adresse », « un point où je ne peux pas aller », 908 le 25 décembre) : l'état n'est plus ajouté non plus. Lu dans
  son dernier message, cinq langues. Sur 43 vrais messages de suivi ou de relais en 45 jours, deux retenus : celui-là, et une cliente qui n'avait pas pu choisir son relais (953).
- `SYSTEME_REDACTION` et `SYSTEME_JUGE` sont inchangés.

## Quatre causes relevées après le passage du 30 décembre au soir (2026-12-30, demandes 908, 926, 979, 986)

- **Renvoi en cours de préparation** (`RELAIS-DU-RENVOI-1230`, 908) : l'équipe avait proposé de renvoyer un colis introuvable et demandé la capture du point relais. La cliente l'a envoyée ; le
  service a répondu que son (premier) colis était disponible au point relais. Quand le dernier message de l'équipe propose un renvoi et demande ce point, les faits du premier colis et
  l'attestation ne sont plus donnés à l'IA (le suivi est déjà retiré par `SUIVI-CONTREDIT-1230`), jusqu'à ce que le renvoi soit connu de Futurlog. La capture reçue donne le fait `capture_relais_recue` ; la demande revient à l'équipe.
  Une demande de capture coupée en fin de ligne par Gmail (« point⏎relais ») n'était pas reconnue : elle l'est, y compris pour le ticket « changement de point relais » (`TICKET-SERVICE-1225`).
- **Elle choisit d'attendre** (`CHOIX-ATTENTE-1230`, 986) : produit en rupture, l'équipe propose d'attendre le réassort, le remboursement ou une autre gamme. « J'attends le réassort » donne le fait
  `choix_recu` ; avant, l'accusé passait pour une seconde attente et rien ne partait. Une question, un délai, un reproche ou une autre solution : comme avant. Aucun geste préparé, aucune date.
- **Documents rendus sans un mot** (`PIECES-SANS-TEXTE-1230`, 926) : notre dernier message demandait des documents, la cliente les envoie dans un message vide. Accusé à texte fixe, sans IA, et la
  demande revient à l'équipe. Une pièce d'identité, une consigne ou une pièce en panne de lecture ferment toujours.
- **Lecture changée par l'état de la commande** (`LECTURE-PAR-LES-FAITS-1230`, 979) : les deux lectures disent « rétractation », le routeur en fait une annulation parce que la commande n'est pas
  partie ; la rédaction y voyait un désaccord entre les lectures. Cette réécriture, tracée par le routeur, ne ferme plus ; tout autre écart ferme encore.
- `SUFFIXE_REPRISE` passe à `+reprise11` : les demandes encore sans réponse sont relues une fois. `SYSTEME_REDACTION` et `SYSTEME_JUGE` sont inchangés ; le libellé du fait `choix_recu` est élargi.

## Cinq causes relevées après le passage du 31 décembre à 11 h 05 (2026-12-31, demandes 926, 930, 977, 993, 997)

- **Nom du formulaire** (`NOM-DU-FORMULAIRE-1231`, 977) : un message du formulaire arrive au nom de la boutique. À l'envoi seulement, ce nom passait pour celui de la cliente : toute réponse qui nomme la
  marque, déjà acceptée par la rédaction et le juge, était annulée (`redaction_rendu`). L'envoi suit maintenant la même règle que la rédaction. Le nom d'une vraie expéditrice reste refusé.
- **Elle ne dit que son choix** (`CHOIX-SEUL-1231`, 926) : elle donnait la raison de son choix, et la réponse l'a rendue à l'envers. Quand l'équipe ou le
  service a proposé le renvoi ou le remboursement et que la cliente ne dit que son choix, l'accusé est un texte fixe, sans rédacteur ni juge. Rien n'est accordé, la demande revient à l'équipe. Une question, une
  autre demande, un doute ou plus de 25 mots : l'IA rédige, comme avant.
- **Refus poli** (`REFUS-POLI-1231`, 930) : l'équipe a répondu à une proposition, la personne remercie et décline : `remerciement_apres_reponse`, rien à répondre. A et B doivent lire `hors_perimetre` ou
  `sans_demande` ; une question, une pièce, une condition (« mais »), une demande ou un mot de commande : l'équipe. Un seul cas réel sur 1 739 messages relus.
- **Offre d'un produit** (`DEMARCHAGE-PRODUIT-1231`, 126, 409, 696, 993) : un fournisseur inconnu présente son produit en anglais et demande s'il intéresse : `demarchage_sans_reponse`, sous toutes ses gardes, photo
  comprise (la pièce n'est pas lue). Fabrication, marque blanche, distribution, catalogue, partenariat, salon, commande : l'équipe, comme avant (81, 82, 143, 154, 255, 543). Quatre messages reconnus sur 1 739.
- **Usage d'un produit** (`USAGE-PRODUIT-1231`, 997) : la fiche du protocole PURE K dit que la teinture vient à la fin ; la réponse « vérifiait » tout. `SYSTEME_ENVOI` demande de dire d'abord ce que la base donne, puis
  de nommer ce qui reste à vérifier. Mesure (vrai modèle, 8 essais avant et après) : la place de la teinture dite 5 fois contre 0 ; trois autres questions d'usage : 9 réponses acceptées sur 9 contre 6.
- **Question avant achat** (`AVANT-ACHAT-1231`, vue au passage rejoué) : « si je commande aujourd'hui… » recevait « nous vérifions l'avancement de votre commande » et une demande de numéro. Cette phrase est
  réservée à une commande déjà passée ; avant l'achat, la réponse dit que nous ne pouvons pas nous engager sur la date, puis
  ce que la base donne sur la livraison. Mesure : texte faux 3 fois sur 7 avant ; après, 12 réponses justes sur 13 et une laissée à l'équipe ; commande déjà passée : inchangé (4 sur 4).
- `SUFFIXE_REPRISE` passe à `+reprise12`. `SYSTEME_REDACTION` et `SYSTEME_JUGE` sont inchangés.

## Gestes autonomes (Simon, 2026-12-31)

Demande de Simon : facture envoyée seule « si la commande est certaine et l'adresse e-mail identique », correction de facture et autres gestes automatisés, n° de commande lu sur la pièce jointe, renvois simples « à ouvrir plus tard ».

- **Factures** (`FACTURE-SERVICE-0101`, `core/facture-service.ts`) : A et B lisent `facture`, aucune autre demande, expéditrice authentifiée sans Reply-To différent, commande écrite, lue sur la pièce ou seule de son
  adresse. Le PDF de l'application (facture, facture refaite, note de crédit d'un remboursement) est fabriqué à l'envoi, depuis la commande relue, et ne part qu'à l'adresse e-mail de cette commande. Texte fixe, sans rédacteur ni
  juge. Les informations corrigées sont relevées à l'envoi par l'IA, chaque valeur retrouvée dans le message ; elles ne sont jamais gardées. Relevé incomplet : `redaction_facture`, l'équipe. Douane, exonération, « toutes mes
  factures », facture future, facture jointe par la cliente : comme avant. Mesure : 11 messages reconnus sur 19 lus `facture`, aucun à tort ; porte : `mode_facture`.
- **N° lu sur la pièce** (`NUMERO-SUR-PIECE-0101`, `core/numero-piece.ts`, 994) : aucun n° écrit ; l'IA choisit dans la liste fermée des commandes de l'adresse, ou aucune. La commande est relue et vaut un n° écrit pour la
  rédaction, donc pour le ticket Futurlog. Mesure : 14 conversations sur 46 avec pièces, aucun n° leurre choisi ; une seule a pu être comparée à une commande déjà connue (juste).
- **Renvois** (`RENVOI-NOTE-0101`) : rien n'est ouvert. Sur 28 réponses de Futurlog qui reconnaissent un litige ou une erreur, sans remboursement, 21 renvois existaient déjà, créés à la main et notés dans Shopify. Sans clic,
  l'exécuteur lit maintenant ces notes : un renvoi déjà noté rend la fiche à une personne, une lecture en échec la fait attendre.
- **Correction en un seul message** : une correction n'est pas gardée ; après un premier échange, ou écrite en plusieurs messages, la facture refaite perdrait la première. L'équipe la refait (`plusieurs_messages`).
- Rejeu sans envoi du 2026-12-31 : factures de 991 (note de crédit) et 685 (NIF ajouté) planifiées, l'envoi s'arrêtant sur un message plus récent ; 994 : commande lue sur la pièce, réponse préparée, ticket non ouvert (tickets
  non relus dans la copie). L'envoi du PDF et le ticket ne sont couverts que par les tests de parcours. Chaque refus est compté `redaction_facture_non_<raison>`.
- **Partenariats** : rien ne change tant que Brow.X n'a pas fixé ses conditions.
- `SUFFIXE_REPRISE` passe à `+reprise13`.

## Colis revenu sans avoir été remis (2026-12-31, demande 1002, `COLIS-REVENU-1231`)

- **Cause** : le transporteur disait « livré », mais livré à notre entrepôt : le colis n'avait jamais été remis. L'IA écrivait « nous vérifions la situation » ou « votre colis de retour » à une cliente qui n'a rien
  renvoyé, et la réponse préparée pour l'équipe parlait de voisins et de réclamation.
- **Preuve** (`core/colis-non-retire.ts colisRevenuNonRemis`) : un seul retour, arrivé (215 ou 300), sous le n° de suivi de l'aller, un seul colis, aucun renvoi, et un retour annoncé au plus tard le jour où le colis est dit
  livré. Lecture du 2026-12-31 : 49 retours au même n° ; 1002 est le seul dont l'aller est à « livré », le jour même du retour. Sept portent une date de livraison antérieure au retour, dont trois antérieures à
  l'expédition (dates peu fiables, toutes d'avant le 17 novembre) : la règle ne dit alors rien. Les colis livrés puis renvoyés par la cliente portent un autre n°.
- **À la cliente** : le fait `colis_revenu` remplace `retour_arrive`. Le texte doit le dire (sinon il est réécrit, puis refusé : `colis_revenu_non_dit`) et nomme sa demande sans la trancher. Ni état « livré », ni attestation
  de non-réception, ni ticket. Déjà dit dans la conversation : pas répété.
  Remboursement déjà promis, choisi ou expliqué par nous : `retour_arrive` reste donné, la suite annoncée n'est pas remise à l'étude. La demande revient à l'équipe, qui choisit le remboursement ou le renvoi.
- **À l'équipe** : fait d'enquête `futurlog_retour:revenu_non_remis`, état `revenue_entrepot` dans la réponse préparée, qui prime sur « livrée ».
- `SYSTEME_REDACTION` et `SYSTEME_JUGE` sont inchangés : la précision tient dans le fait, lu seulement pour un colis revenu (écrite dans la consigne du juge, elle faisait refuser un cas sans rapport, 1 accord
  sur 6 contre 6). Quatre cas ajoutés au banc du juge. T181 (réexpédition payante) reste réservé aux colis encore en route.

## La fiche du produit dit comment l'utiliser (2027-01-02, demande 1001, `UTILISATION-FICHE-0102`, `FICHES-DU-PRODUIT-0102`)

Une cliente demande les temps de pose de la gamme qu'elle utilise. Ils sont publiés sur la page du produit ; le service répondait « nous vérifions », puis se taisait, et la réponse préparée disait ne pas les avoir.

- **Rubrique jamais lue** : le relevé des fiches ne prenait que la description. Il lit aussi la rubrique « Utilisation » (champ Shopify `custom.utilisation`) : 322 produits actifs sur 526. Elle passe avant la
  description (1 200 signes au plus, coupée à une ligne entière). Une ligne à coordonnées est laissée de côté. Une fiche sans cette rubrique ne change pas.
- **Fiche jamais donnée** : le bloc de la base tient 202 fiches sur 614, presque aucune fiche produit. La réponse préparée reçoit en plus, hors du bloc en cache, six fiches au plus dont le titre partage deux mots avec les
  messages de la cliente, la marque nommée d'abord (`core/base-validee.ts fichesDuProduit`). Une fiche complétée refait le brouillon.
- **Ce qui part seul** : la rédaction de la voie C est inchangée (aucune durée, fiches générales seules). La réponse tirée de la base lit les fiches produits : une durée écrite dans « Utilisation » peut y être citée, sous
  ses contrôles habituels (valeur présente dans la fiche citée). Les fiches Early Step 1 et 2 sont marquées « santé » : elles restent à l'équipe, sauf étiquette « service ».
- **Effets du premier relevé** : 17 fiches deviennent « santé » parce que leur utilisation parle de peau ou d'irritation, donc ne servent plus à une réponse seule ; 5 fiches vérifiées repassent « À vérifier ».
- **Relevé à lancer à la main** (« Base de connaissance », GitHub Actions) : le seul, le 2026-11-23, s'est arrêté à 10 minutes ; délai porté à 30. Tant qu'il n'est pas relancé, aucune fiche ne change.
- Mesure (vrai modèle, lecture seule, fiches complétées en mémoire) : 1001, temps de pose exacts 6 fois sur 6 ; avant, aucun. Une première consigne demandait de dire ce qui différait de la fiche : 2 brouillons sur 4
  jugeaient « trop long » un temps permis. Le brouillon donne les valeurs, l'équipe compare.
