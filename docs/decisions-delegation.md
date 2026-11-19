# Décisions prises par délégation (H9 et H10)

Copie fidèle, dans le dépôt, du registre remis à Simon le 2026-11-17 (H9, H10, H11 de `docs/propositions-brow-x.md` section H). Ce registre tranche à la place de Brow.X les 28 questions de la section I de `docs/propositions-brow-x.md` (réglée, plus à envoyer), ainsi que les points qu'elle écartait. Il applique H9, puis H10 (section H, point 10), qui prime sur tout le reste. H11 : tout membre de l'équipe enregistre un texte dans l'application, et l'enregistrement vaut validation (auteur, date, journal, retour arrière ; `docs/ux-equipe.md`, U7 levé).

Méthode :
- On reprend ce que l'équipe a réellement écrit. H10 (a) : réponses, brouillons, modèles et pièces jointes de la boîte.
- Quand l'équipe a fait deux choses différentes, on garde la plus prudente pour la cliente et pour l'argent de Brow.X, et on le dit.
- Quand rien ne permet de trancher, on retient l'option réversible la moins coûteuse, marquée « par défaut, à ajuster dans l'application ».
- H10 (b) : une information manquante ne bloque plus l'écriture d'un modèle. Elle devient une **valeur à renseigner**, notée `{A_RENSEIGNER:nom}` à sa place dans le texte, ou nommée comme condition ou pièce jointe. Tant qu'elle est vide, le modèle ne part jamais et la demande est comptée « modèle prêt, valeur à renseigner ».
- H10 (c) : aucune relance ni aucun délai vers Futurlog. Le service attend et suit ; l'ancienneté est affichée.

Ce que H10 (b) ne transforme pas : les **plafonds d'argent, interrupteurs et sources de données** (plafonds de renvoi, renvoi après perte, geste, prise en charge de la douane d'un renvoi, programme de partenariat complet, source des factures). Ce ne sont pas des informations : les remplir ouvrirait une dépense. Ils restent des réglages vides qui coupent l'action.

Où vit le registre :
- Dans le dépôt : les 71 modèles sont des gabarits de `templates/` (un fichier par modèle, avec ses valeurs à renseigner, ses conditions de fait et son statut) et des entrées de `core/catalogue-modeles.ts` ; la correspondance entre le nom du registre et le code du dépôt est en fin de document. Les 21 actions et 19 réglages restent décrits ici ; leur construction suit `tasks/todo.md`.
- Hors du dépôt (dossier de travail de Simon, `h9/`, non versionné) : `catalogue.json` (71 modèles, 21 actions, 19 réglages, produit par `final/arbitrer.py` puis `final/h10.py`, 30 corrections H10, journal `final/journal-h10.txt`) ; le contrôle `final/valider_h10.py --mutants` (code de sortie 0, 6 mutants tués sur 6 : marqueurs du texte égaux aux valeurs déclarées, aucun modèle incomplet marqué actif) ; la couverture `final/couverture_h10.py` (code de sortie 0, sorties `final/sortie-couverture-h10.txt` et `final/journal-couverture-h10.txt`). Ces scripts ne tournent pas dans le dépôt ; une partie de leurs garanties y est reprise par `core/catalogue-modeles.test.ts` (marqueurs du texte égaux aux valeurs déclarées, rendu, texte de T14 seul comparé au registre, statut « prêt, valeur à renseigner » si et seulement si une valeur bloquante sans autre manque, aucune valeur bloquante dans un modèle actif, aucune relance à échéance vers Futurlog dans les 71 modèles du catalogue ; F4 et F5, hors catalogue, gardent leur note « 4e jour ouvré », suite `H10C-RELANCES-F4-F5`) et `store/migration-0043.test.ts` (base). La concordance des 71 textes au caractère près avec `catalogue.json` n'est vérifiée que hors dépôt.

## En un coup d'œil

| Le service fait seul | Attend un clic de l'équipe | Reste à l'équipe par nature |
| --- | --- | --- |
| Répondre par un modèle écrit à l'avance : suivi, délai sans date, douane pour la Suisse, boutique, obtention des produits, zones de livraison, formation, conseils et usage repris de l'équipe, rupture, conformité, marque non vendue. | **Tout remboursement.** Le service prépare la fiche et répond à la cliente. Une personne rembourse dans Shopify, puis le service confirme seul. | Santé, allergie, produit périmé. |
| Poser une question ouverte (numéro, pièces, photo, vidéo, adresse, choix entre deux issues) et relancer une seule fois. | **Deux constats d'un clic** : « perte confirmée par Futurlog », « erreur reconnue par Futurlog ». Les mails de fond de Futurlog ne sont pas encore lus par le code. | Litige : faute affirmée du transporteur, refus d'une compensation, contestation de frais. |
| Ouvrir les réclamations Futurlog (F1 à F3), les tickets d'annulation (F6) et de modification (F7) ; attendre sans relancer ; suivre l'ancienneté. | **La relance d'un ticket Futurlog** (F4, F5), jamais planifiée. | Négociation commerciale : remise, distribution ou partenariat après la première question. |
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

- **E-mail 28 · Réclamation sans nouvelle.** Aucun délai, aucune relance planifiée (H10 c). F4 et F5 se lancent d'un clic. Une attente de Futurlog n'est jamais close par inactivité. Le code actuel ne planifie aucune relance F4 ou F5 : `rg "ReplySupportRequest" jobs core store connectors` ne la trouve que dans `connectors/futurlog-support.ts:95` et `jobs/ticket-essai.ts` (essai manuel). Deviennent caducs pour l'automatique : la relance au 4e jour ouvré de `docs/flux-livre-non-recu.md` §6, celle de `docs/flux-erreur-produit.md` étape 5 et celle de `docs/flux-ou-est-mon-colis.md` §7.
- **Réclamation ouverte et clôture (`ATTENTE-FUTURLOG-TICKET-CLOTURE`, décidé par délégation le 2026-11-19, au titre de H10 c : « Futurlog répond toujours, donc on attend et on suit »).** Un dossier qui a une réclamation Futurlog ouverte n'est jamais clos par l'inactivité de 30 jours, avec ou sans conversation. Réclamation ouverte : `reclamation_depuis` posé dans sa conversation, ou un ticket du dossier qui attend encore Futurlog : `cree`, ou d'issue inconnue (`prevu`, `ambigu` : il existe peut-être chez Futurlog ; aucun geste ne le lève aujourd'hui, suite `LEVEE-TICKET-AMBIGU`), dont le dernier mail Futurlog de SON numéro n'est pas un « resolue » reçu après lui (`store/conversations.ts` `ticketSansReponseSql`, `store/dossiers.ts` `reclamationOuverteDe`, `closEnSql`, et `estClos` côté code). La réclamation se lit ticket par ticket : le « resolue » d'un ticket ne lève jamais un autre ticket du même dossier. Quand plus aucun ticket n'attend, le dernier « resolue » lève `reclamation_depuis` de la conversation et la règle des 30 jours s'applique de nouveau. La liste des demandes (onglet « Réglées ») lit la même règle (`application/lib/demandes-base.ts` `closeEnBase`). Le dossier reste dans « Ce que le service attend » (onglet « En attente » de Demandes) avec son ancienneté. Prouvé sur base à J+31 et J+90, y compris deux tickets sur un dossier et un ticket `ambigu` ou `prevu` (`store/conversations-branchement.test.ts`, `application/lib/demandes-base.spec.ts`).
- **Cliente inquiète d'une réclamation.** Le texte de 20/11 part une fois, sans durée.
- **Réponse de Futurlog.** Les accusés sont notés ; tout autre mail va à l'équipe tant que ses formules ne sont pas relevées. Après le constat « perte confirmée », le service propose le choix de D8.
- **Clôture.** Remerciement (cinq langues), demande réglée confirmée par l'état, 30 jours sans attente, fin d'attente. Nouveau : une pièce complémentaire reçue pendant une réclamation est jointe au dossier, sans réponse (pratique 43/6).
- **Partenariat (31, 36).** T18 par e-mail, puis clôture.
- **Distribution (42, 66, 79).** Une question ouverte, puis l'équipe négocie. `DISTRIBUTION_GAMMES` répond quand les gammes sont renseignées ; d'ici là, `DISTRIBUTION_INFOS`.
- **Démarchage (81, 82).** Clôture tracée, sans étiquette Gmail.
- **Factures.** Source Simple Invoice, après une sonde à autoriser. Les modifications vont à l'équipe.
- **Langues.** Cinq langues comprises, réponse en français (D11).
- **Deux sujets.** Une formule de politesse ne compte pas comme sujet ; deux vraies demandes vont à l'équipe.
- **Pièce jointe.** Les images de signature sont ignorées, les pièces attendues sont typées.
- **Désaccord des lectures.** Les faits départagent, mais seulement entre modèles sans écriture ni argent.
- **Fil repris.** L'accusé automatique de la boutique n'est reconnu que sur son corps entier. Une vraie reprise gèle le dossier.
- **Rapport quotidien.** Il part déjà à 17 h 45, du lundi au vendredi. Ordre des sections :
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
