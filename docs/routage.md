# Routage fiable des demandes · spécification

**Statut : brouillon, à valider par Simon.** Rédigé le 2026-11-06. Rien n'est mis en service, aucune modification du thème
Shopify n'est faite ni autorisée (`AGENTS.md`, garde-fous). Cette spec fusionne cinq volets de conception (entrée, données,
classifieur, contrôles, expérience humaine) ; les désaccords entre volets sont tranchés au §1.3. **Révisé le 2026-11-06 après la revue d'une équipe rouge (40 scénarios d'échec), puis une seconde fois après une deuxième revue (40 autres)** : règles transverses §2.2 (R1 à R7, puis R8 à R15), traçabilité §11, scénarios écartés §12. **Mise à jour le 2026-11-10 avec les réponses de Brow.X** (§1.2, section D de `docs/propositions-brow-x.md`) : décisions reportées là où elles touchent, rien n'est mis en service.

Les points marqués **[à vérifier]** reposent sur une hypothèse ou sur une source non relue ici. Aucun chiffre de volume
résiduel n'est annoncé : la mesure M1 du projet (classer les ≈ 600 fils libres, `tasks/todo.md:25`) n'est pas exécutée.

## 1. Objectif honnête

### 1.1 Ce que « 100 % » veut dire, et ne veut pas dire

**Garanti par construction** (chaque point est un contrôle du code, testé par fixture, §5 et §8) :

1. Aucune action sur un routage non prouvé : numéro de commande confirmé par Shopify avec identité, sans autre commande plausible du même client (§2.2 R6), état relu par une lecture qui contient la commande
   (R14 a), double classification concordante, données compatibles avec l'intention.
2. Aucune action sans modèle écrit par Brow.X pour le cas exact. Sans modèle, le cas va en file d'exceptions, où un membre de
   l'équipe Brow.X répond lui-même.
3. Aucun doublon, aucune réponse contradictoire, aucune redemande d'une information déjà donnée.
4. Aucun texte généré par l'IA : le LLM produit des données (intention, preuves, n° de commande), jamais une phrase envoyée.

**Non garanti.**

- Un classifieur sur texte libre ne donne pas 100 % de justesse de famille. Zéro erreur sur n cas borne le taux réel à environ
  3/n (règle de trois, confiance 95 %) : 100 cas donnent 3 %, 300 donnent 1 %. « 100 % » ne se démontre pas ; on publie une borne
  par flux (§8).
- Le taux de cas traités sans humain. Beaucoup de lignes du §3 se terminent en exception parce que le modèle Brow.X manque, pas
  parce que la route est incertaine (§9).
- Un résidu nommé que les règles lexicales ne ferment pas (seconde revue) : (i) une résolution formulée hors liste dans une réponse de 25 mots au plus après l'e-mail A (R3) ; (ii) une commande à l'état 1 d'un demandeur dont ni l'e-mail ni le nom ne figurent chez Shopify, donc invisible à la lecture d'urgence (R9) ; avec T9 (§4), une telle commande peut recevoir une question au lieu d'une exception ; (iii) deux réponses de l'équipe entre deux passages en mode (b) (§4 bis.2, point 7) ; (iv) un signal que ni le lexique ni les deux classifieurs ne voient. Ces résidus sont mesurés en M1 et en ombre, jamais supposés nuls.
- Le volume résiduel d'exceptions : inconnu avant M1. Le formulaire ne porte que ≈ 20 % des entrées (150 formulaires en 90 jours
  contre ≈ 600 fils libres, `capacites-sav.md` §1) et ≈ 7 % arrivent sur une catégorie qui mène à un flux (55 sur ≈ 750, en
  supposant formulaires et fils libres distincts : hypothèse). Même parfait, le formulaire ne peut pas porter le routage.

**Définition retenue** : « routage à 100 % » = 0 action erronée sur le jeu d'or et pendant l'ombre, avec la borne chiffrée
publiée, et toute incertitude convertie en exception, jamais en action.

### 1.2 Contraintes de Simon du 2026-11-06 et état des specs

| Contrainte | Traduction dans cette spec |
| --- | --- |
| Aucune question fermée, aucun menu, aucun chatbot | rien d'interactif envoyé au client ; formulaire v2 sans champ ajouté (§7) ; demande d'information seulement par un modèle Brow.X existant (§4), dont la demande de précision ouverte T9, envoyée quand le message n'est pas clair (décision de Simon du 2026-11-06, après la réponse de Myriam : « ça peut être une idée », à tester pour l'améliorer), et depuis le 2026-11-10 dès que le service n'est pas sûr (point 9, §4 point 7) |
| Chaque échange semble traité par un membre de l'équipe | modèles écrits par Brow.X, réponse dans le fil, passages planifiés, aucun doublon, continuité du fil (§4 bis) |
| Zéro action erronée, le moins d'humain possible, par la qualité du routage | chaîne du §2, table du §3, checklist du §5 |
| Transparence (règlement (UE) 2024/1689, art. 50) | décision de Simon : envoi autonome sans mention, aucun texte généré (§4 bis.2). L'analyse du texte officiel reste une note pour le juriste ; mode brouillon prêt en repli |

**Déjà corrigé aujourd'hui, ne pas rouvrir.** `flux-ou-est-mon-colis.md` §8 et `architecture.md:50` disent désormais « aucun texte
généré » (modifiés le 2026-11-06 à 11 h 29). Les volets les citaient encore comme contradiction. Reste un fait : les cas E,
G, H du flux 1 n'ont aucun modèle ; A et B ont T10 et T11 (T12 pour B à l'état 70), reçus le 2026-11-10, branchés le 2026-11-15 (§3.1, §5.1, §10 questions 37 et 41), ouverts le 2026-11-16 (lot 3, décision G1) : l'état et le lien de suivi sont relus dans Futurlog à l'exécution, juste avant le rendu (§5.1) ; l'envoi réel reste retenu par les réglages (ombre).

**Écart de `docs/formulaire-contact.md`.** Il affirme que les formulaires es, it, en n'ont ni n° de commande ni catégorie. Le
volet entrée a lu les pages en ligne (`/pages/contact`, `/it/`, `/es/`, `/en/`) : les quatre portent aujourd'hui n° de commande
requis et catégorie requise à six valeurs traduites, et le champ « Indicatif de pays » a disparu du HTML français. La date du
changement est inconnue ; je ne prétends pas que les 56 « sans catégorie » soient récupérables. Lecture du volet entrée, non
rejouée ici **[à vérifier]**.

**Le parseur casse sur les libellés en ligne.** La regex `categorie` (`eval/extract.ts:30`) attend `qual e l'argomento`, `cual es el
asunto`, `what is the subject`. Les libellés en ligne cités par le volet entrée (`Qual è l'oggetto della tua richiesta?`,
`¿Cuál es el motivo de tu consulta?`, `What is your request about?`) n'y correspondent pas : la catégorie serait `null` et la ligne
serait avalée dans `commande`, ce qui rendrait `orderInField` (`eval/extract.ts:168`) vrai sur une valeur polluée. C'est un risque
d'action sur un routage non prouvé. Correction : contrat de format par langue (§2 étape 1, §7).

**Réponses de Brow.X du 2026-11-10** (Cindy, texte conservé tel quel dans la section D de `docs/propositions-brow-x.md`, source « Brow.X, 2026-11-10 » ; les points ci-dessous suivent la numérotation de cette section). Décisions reportées dans cette spec ; rien n'est mis en service.

| Point | Réponse de Brow.X | Effet dans cette spec |
| --- | --- | --- |
| 1 Réponses types | Six modèles reçus : commande en préparation, colis en acheminement, colis au point relais, commande trop avancée, facture, question produit | Actions T10 à T15 (§5.1) : T10, T11 et T12 branchés le 2026-11-15, ouverts le 2026-11-16 (lot 3, décision G1 ; suivi relu à l'exécution, §5.1) ; T13 et T15 branchés le 2026-11-16 (lot 5, §3.1 et §5.1) ; T14 sans source de facture PDF ; T15 est une réponse d'attente, la demande reste à l'équipe (`MESSAGES_ATTENTE`). Les routes du §3.1 pour les cas A et B changent : voir le tableau |
| 2 Demande pas claire | Un seul modèle | T9 : un modèle `client-demande-precision` remplace les trois variantes ; le manque reste une donnée interne du routage (§4, §5.1). T9 ouverte au routeur le 2026-11-16 (décision G1) ; l'ombre tient par `mode_precision` et `envoi_actif` jusqu'à la lecture du critère du §8.2 |
| 3 Attestation du flux 3 | « Remplacer par le modèle en pièce jointe » (PDF d'attestation de non-détention) | Tranché au lot 1 (décision G5) : PDF de non-détention ; T4 ouvert au routeur le 2026-11-16 (lot 3, décision G1, §5.1, §10 question 8) |
| 4 Pièces du flux 4 | Accord : le service joint les pièces au ticket ; depuis le 2026-11-15 (consigne de Brow.X), l'IA lit en mémoire celles que le flux a demandées pour vérifier leur présence et leur conformité (R2.2, `core/lecture-pieces.ts` ; sans effet tant que l'état d'attente n'est pas alimenté), l'équipe valide ; pièce d'identité seulement pour un colis perdu ou une contestation de livraison ; documents incomplets selon Futurlog : intervention humaine | F3 (§5.1, §5.3), §9 |
| 5 Signature | « L'équipe Brow.X Professionnel » | Une signature pour tous les e-mails, clients et Futurlog (§4 bis.1, §5.1) |
| 6 « informée » | « Nous revenons vers vous dès que nous avons du nouveau. » | T7 levé hors Mondial Relay ; T2 : phrase acceptée telle quelle (décision G1), ouvert au routeur le 2026-11-16 (§4 bis.1, §5.1) |
| 7 Délais | 2 jours ouvrés sans mouvement (colis en route, N = 2) ; 1 jour ouvré (colis colisé non enlevé) | Arbitrage 8, §10 question 5 |
| 8 Colis perdu | Après confirmation officielle de Futurlog, la cliente choisit réexpédition ou remboursement intégral ; aucun remboursement automatique via Shopify | §6, §9 ; aucun modèle fourni, cas humain |
| 9 Ce qui reste à l'équipe | À valider par téléphone avec Simon (Cindy disponible jusqu'à midi en semaine) | **Appliqué sans attendre l'appel** (Simon, 2026-11-10 : « commence a faire avec ce qu'on a mis dans la liste en cas de changement on modifiera le système ») : T9 dès que le service n'est pas sûr, la liste du point 9 reste à l'équipe ; table fermée des motifs (§4.1), §4 point 7, §9, §10 questions 30 et 39 closes |
| 10 Point relais | Pas de version point relais ; un ticket Futurlog doit ouvrir une réclamation auprès de Mondial Relay | T7 non envoyé pour `MRE` ; exception `livre_non_recu_mondial_relay` (§3.1, §5.3) |
| 11 Langues | Comprendre fr, en, es, it ; répondre toujours en français avec les modèles de Brow.X | **Appliqué** (Simon, 2026-11-10), allemand ajouté : fr, en, es, it, de, toute autre langue en exception (§2 étape 1, C5, T9 ; §10 questions 31 et 32 closes) |
| 12 Erreur de produit | Réclamation « 24-48h après réception du colis » | Aucune phrase fournie : le modèle attend un texte validé (§10 question 34) |
| 13 Rétractation d'un colis expédié | Procédure par transporteur ; remboursement après réception et vérification ; frais initiaux non remboursés sous réserve du droit applicable | §3.1, §9 ; aucun modèle, cas humain ; politique appliquée telle quelle, Brow.X porte le risque (Simon, 2026-11-10 ; §4 bis.3 point 9, §10 question 36 close) |
| 14 Fermetures | Envois acceptés pendant congés, jours fériés et ponts | R15 b, C2, §4 bis.1 : plus de blocage des envois ; T1 reste interdit un jour non ouvré de Futurlog ; week-end non demandé (§10 question 33) |
| 15 Adresse de l'équipe | « On ne répond pas au client seulement via cette adresse email » | R11 b, C4 : liste non réduite à `info@browxprofessionnel.com` (§10 question 22) |
| 16 Formulaire DPD | Pas de réponse | Toujours ouvert (§10 question 38) |
| 17 « deux options » | Frais de retour selon le pays | Concerne `client-retractation-retour` (T3), hors de cette spec |

### 1.3 Arbitrages entre volets

| # | Désaccord | Choix | Pourquoi |
| --- | --- | --- | --- |
| 1 | Concordance : le volet contrôles accepte « deux sources sur trois » (C5) ; les volets entrée et classifieur envoient toute divergence en exception | **Règle stricte** : A = B, catégorie compatible, données compatibles. Sinon exception | « Deux sur trois » permettrait d'agir malgré une contradiction, contraire à « aucune action sur un routage non prouvé » |
| 2 | Catégorie du formulaire : « incompatible = échec » (classifieur) contre « garder un contrôle LLM pour un colis écrit dans Autre demande » (`formulaire-contact.md`) | **Catégories génériques neutres** (Autre demande, Question sur un produit) : aucune contrainte. Catégories précises (Livraison, Manquant ou erreur, Retour, Partenariat) : compatibles seulement avec leurs intentions (§3.2) | Sans cela, les 20 « Autre » partiraient tous en exception sans raison. À valider par le jeu d'or, strate « Autre demande » |
| 3 | Nom de l'intention « merci » : `sans_demande`, `cloture_politesse`, `cloture` | **`sans_demande`** (à ajouter à `INTENTS`, `core/types.ts`) | Plus large : remerciement, accusé de réception, message sans demande. Silence seulement si A et B concordent sans veto |
| 4 | Délai aléatoire de 45 à 240 s entre envois (volet humain §2) | **Supprimé** | Il contredit le même volet (§5 : « ni délai simulé ») et l'argument de tromperie des lignes directrices (§4 bis.2). La cadence vient des vrais passages de 11 h et 16 h. Seule reste la limite de débit |
| 5 | Fenêtre d'envoi : 9 h à 18 h (volet humain) ou 10 h 30 à 17 h 30 (volet contrôles) | **10 h 30 à 17 h 30**, Paris, du lundi au vendredi (jours fériés et fermeture déclarée permis depuis le 2026-11-10, R15 b), contrôlée au moment de l'envoi | Cohérente avec les passages de 11 h et 16 h (`architecture.md` §5) ; une fenêtre plus large autoriserait des envois qu'aucun passage ne produit |
| 6 | Fenêtre de doublon : 7 jours (contrôles) ou N jours ouvrés toutes intentions (humain) | **7 jours calendaires** par (demandeur, commande), plus un envoi au plus par fil et par 24 h, plus 3 envois automatiques au plus par fil | Une seule valeur ; à confirmer avec Brow.X (§10) |
| 7 | Seuils de mise en service : « aucun seuil avant les chiffres » (données) contre critères chiffrés fixés avant (`AGENTS.md`, Preuve) | **Critères du volet classifieur fixés maintenant** (§8) ; seules les durées se calculent après M1 | `AGENTS.md` exige des critères chiffrés avant ; la durée de l'ombre dépend du volume par flux |
| 8 | Seuil de passage au cas C d'un colis colisé : le volet données y voit un trou entre 1 et 2 jours ouvrés | **Pas de trou** : `flux-ou-est-mon-colis.md` §4 (paramètres et ligne A2) envoie déjà en C tout colis colisé sans enlèvement depuis plus de 1 jour ouvré. N = 2 (§4, paramètres) ne vaut que pour un colis déjà expédié et immobile | Lecture du §4 ; les deux seuils sont validés par Brow.X (2026-11-10, point 7) et mesurés en ombre (§10) |
| 9 | Rapprochement sans n° par l'e-mail de l'expéditeur : autorisé pour tous les flux (classifieur) ou pour le flux 4 seul (données) | **Supprimé comme déclencheur d'action** (révision du 2026-11-06). Sans n°, e-mail A (T6) ; le rapprochement ne sert qu'à préremplir la fiche humaine. Seul subsiste un n° que le client a lui-même donné dans un autre fil, avec les conditions de R4 et R6 | L'unicité d'une commande « livrée » ne prouve pas que c'est la bonne : l'expéditeur n'est pas toujours l'acheteur, et la commande visée est souvent la seule absente du filtre (en cours, état Futurlog en retard). Le modèle Brow.X qui demande le n° existe déjà |
| 10 | Mode d'envoi : envoi autonome avec mention d'IA (volet humain) ou brouillon relu | **Envoi autonome sans mention au lancement** (décision de Simon, 2026-11-06) ; brouillon relu prêt en repli si le juriste l'exige (§4 bis.2) | Aucun texte généré : seuls les modèles de Brow.X partent |
| 11 | Texte client annonçant « deux passages par jour » (volet entrée A8) | **Retiré** : « nous répondons du lundi au vendredi », sans parler de passages | Parler de passages trahirait le traitement par lots |
| 12 | Accusé automatique à l'envoi du formulaire (proposition 9 de `formulaire-contact.md`) | **Non**, remplacé par un message de succès sur la page, signé par l'équipe | Un accusé instantané est un signe d'automate |
| 13 | Fenêtre des commandes concurrentes et des n° connus : 30 jours (rapprochement) ou 60 jours (revue) | **60 jours**, une seule valeur, aussi pour la recherche d'un n° déjà donné (R4) | Les clients professionnels commandent chaque semaine ; valeur de départ à recaler avec M1 |
| 14 | Cadence (C2, C14) : report compté comme un doute (2 fois puis exception) ou non | **Non** : un report de cadence n'est jamais un doute (§5.2, repli A0) | Un message conforme ne doit pas finir en exception parce qu'un férié a consommé des essais |
| 15 | Demander au client de préciser quand le routage est incertain (question de Simon à Myriam, 2026-11-06) | **Renversé le 2026-11-10 (point 9, Simon) : T9 dès que le service n'est pas sûr** et que la reprise peut aboutir (§4 point 7, table du §4.1) : divergence de A et B, un seul manque déclaré, deux manques différents, catégorie incompatible, n° absent, veto d'auto-erreur ou de non-réception. Restent humains la liste du point 9, la santé, la menace, l'injection (à confirmer par Simon) et l'urgence. Texte d'origine, conservé pour la trace : **Demande de précision ouverte T9, seulement quand le message n'est pas clair** : A et B déclarent tous deux le même manque (§4). Message clair et intentions concordantes : aucune question. Un n° absent, nécessaire à la route hors flux 4, empêche de trancher : le message n'est alors pas « clair » au sens de la règle (variante `numero_commande`, lecture à confirmer par Simon, §10 n° 30). Message clair et intentions divergentes : exception, jamais T9. Une seule par fil, ombre d'abord (§8.2) ; depuis le 2026-11-10, un seul modèle Brow.X quel que soit le manque (§4) | Règle de Simon : « si le modèle arrive à trancher et qu'il est sûr, pas besoin de précision ». M1 : le désaccord Haiku/Sonnet ne prédit pas les demandes de précision de l'équipe (18,4 % des fils en désaccord contre 20,2 % des fils en accord) ; il marque une frontière floue entre intentions, pas un message flou. Une question fermée serait un signe d'automate |

## 2. Chaîne de routage

Principe : le classifieur ne décide pas, il produit des données. La route et l'action viennent du code et des données réelles.
Toute étape qui échoue arrête la chaîne et crée un cas en file d'exceptions, sans message au client. L'arrêt vaut pour l'action : il n'interdit ni l'enregistrement du cas (R11), ni la lecture d'urgence en lecture seule (R9), qui tournent aussi après un échec.

| # | Étape | Ce qui se passe | Échec |
| --- | --- | --- | --- |
| 0 | Entrée | Gmail de la boîte SAV. Trois formes : formulaire (expéditeur `shopify.com`, objet « Nouveau message de client le… », adresse du client dans `Reply-To`), e-mail libre, réponse dans un fil existant | sans objet |
| 1 | Pré-filtres et normalisation | Exclusions : réponse automatique, rebond d'un message qui n'est pas le nôtre (un rebond de notre envoi donne une exception, R15 a), `no-reply`, adresse propre (boîte SAV et liste versionnée des adresses Brow.X, R11 b), `futurlog`, notification (dont l'invitation d'agenda, R11 g), liste de diffusion, `[SPAM]` dans l'objet (`OBJET_FORMULAIRE`, `eval/extract.ts:71`, n'est pas ancré : un `[SPAM]` serait traité comme vrai formulaire). Formulaire : contrat de format par langue (fr, it, es, en), jeu fermé de libellés, casse normalisée ; toute ligne « libellé : » inconnue donne l'exception `formulaire_non_conforme` (hors routeur, `jobs/passage.ts`) sans fusion dans le champ précédent. Langue détectée par un détecteur déterministe, concordant avec A et B, à partir de 4 mots et après les voies R2.3 et R3. Langues comprises : fr, en, es, it, de (Simon, 2026-11-10) ; réponse toujours en français avec les modèles de Brow.X. Chaque langue exige une preuve positive (deux mots outils au moins) ; aucune preuve, deux langues étrangères à égalité ou langue hors liste : exception (`langue_non_confirmee`, ou `langue_non_concordante` si A et B contredisent le détecteur) ; en deçà de 4 mots, seul le français passe. Les lexiques bloquants (vetos du §2.1, signaux de R8, menace, consigne à l'IA, urgence de R9, marqueurs de R3) existent dans les cinq langues et s'appliquent à tout message (`core/route/lexique-*.ts`) ; les preuves exigées pour agir (T3, formule de clôture, réponse attendue) restent françaises, d'où une exception pour un message étranger qui en a besoin. Message étranger : référence temporelle (R5) non vérifiée, exception ; jamais de `CLOS`. Écriture non latine (cyrillique, arabe, chinois…) dans l'unité : exception `ecriture_non_latine` dès 3 lettres non latines, sauf pour un nom ou une signature (2026-11-15, revu le même jour, `nomDansUneAutreEcriture`, `core/route.ts`) : aucun jeton qui mêle lettres latines et non latines (homoglyphes « ignоrez », « аvоcаt », que les lexiques IA et menace ne lisent pas : veto), toutes les lettres non latines sur une seule ligne parmi les trois dernières, six mots au plus dont les deux premiers à majuscule initiale et deux en minuscules au plus, ni « ? » ni « ! », et au plus un tiers des lettres du texte ; une phrase (« Пожалуйста, отмените мой заказ. ») garde le veto. Un veto ainsi levé reste une exception `ecriture_non_latine` tant que l'ombre ne l'a pas mesuré (garde de lecture élargie, R12 c). Dans un fil d'attente (R3), la réponse seule est aussi contrôlée (`langueHorsListe`) : deux mots outils d'une langue proche hors liste (portugais, catalan, néerlandais, roumain, turc, polonais), ou un seul quand la réponse n'a aucune preuve d'une langue comprise, exception ; limite connue : une réponse d'un ou deux mots dans une langue hors liste (« Iptal 15400 ») passe, faute de pouvoir la distinguer d'un nom propre. Écriture non latine jugée après NFKC (les lettres « fantaisie » redeviennent latines), à partir de 3 lettres. Un objet de notification sort de l'unité classée, mais ses vetos restent lus. Lexiques bloquants : cooccurrence verbe et objet d'annulation ou de modification dans une fenêtre de 8 mots. Préfixes de réponse et de transfert étrangers (`AW:`, `WG:`, `RV:`, `R:`, `I:`…) et notifications de commande dans les cinq langues reconnus (R5, n° faible) ; n° de commande ancré aussi par « order », « pedido », « ordine », « Bestellung », « Nr. ». Menace (avocat, mise en demeure, litige, opposition bancaire), consigne adressée à l'IA, message `mixed` : exception. Le texte lu est l'objet plus le corps (R12 a). Pièces jointes jamais transmises au LLM, mais leur présence est lue (`hasAttachments`, défini en R12 d) et gouverne la route (R2). Lectures déterministes avant le LLM : consigne à l'IA, pièce jointe, formule de clôture, réponse attendue, message de moins de 3 mots (§2.2 R2, R3). `sans_texte` n'est jamais une exclusion silencieuse sur le chemin réel (R2) | exclusions : aucune réponse, journal (sauf rebond de notre envoi : exception, R15 a). Autres : exception |
| 2 | État du fil | Trois états : `AUTO`, `HUMAIN`, `CLOS`. Un message sortant dont le `Message-ID` n'est pas au journal prouve qu'un humain a répondu : `HUMAIN` définitivement, relances annulées. Un message d'une adresse Brow.X compte comme un message sortant humain (R11 b) ; un dossier qui attend une validation humaine suit R11 c. Exception en mode (b) (§4 bis.2) : un message envoyé qui correspond à un brouillon créé par le service (disparition du brouillon, même fil, même destinataire, envoi postérieur à sa création : R11 d ; l'empreinte du corps ne sert qu'au journal) compte comme préparé par le service, pas comme une reprise ; sans cela chaque fil deviendrait `HUMAIN` au premier envoi et la reprise après l'e-mail A ou les photos du flux 3 casserait. Gmail conserve-t-il le `Message-ID` choisi quand un humain envoie un brouillon ? **[à vérifier par un envoi de test, accord de Simon]** Toute entrée en exception : `HUMAIN`. Fil `HUMAIN` : le service ne répond plus, mais chaque message entrant crée ou met à jour un cas d'exception (R11 a) | cas enregistré et alerte, jamais de silence |
| 3 | N° de commande | Candidats extraits selon R5 (extracteur strict qui agit, extracteur large qui bloque T6 ; champ, objet, ou corps juste après « commande », « cde », « n° », « # » ; jamais la signature ni l'historique cité). Un `Re:` d'une notification Shopify porte le n° dans l'objet : n° **faible** (R5). Deux n° différents : exception. Valeur de remplissage du champ (partenariat, `formulaire-contact.md`) : ni donnée ni manque. Existence confirmée par Shopify, puis identité (`flux-ou-est-mon-colis.md` §5 : e-mail égal, ou n° + code postal, ou n° + raison sociale) | n° absent : §4. N° fourni mais introuvable : exception, jamais l'e-mail A |
| 4 | Classification avec preuves | Deux classifieurs indépendants : A sans la catégorie du formulaire, B avec, autre formulation, autre ordre des intentions, autre modèle. Texte transmis : l'unité classée et l'objet tels que le routeur les lit ; seul un fil dont un message porte une pièce jointe (hors image en ligne), même si l'unité classée n'en porte pas, perd le nom des pièces du fil entier, messages précédents cités et objet « Re: » compris (« [image: nom.jpg] » et « <nom> » quel que soit le nom, un nom nu seulement avec extension et trois caractères au moins, aux limites de mot ; `texteClassifieur` et `objetClassifieur`, `jobs/entree.ts` ; le routeur garde le texte entier). Un fil sans pièce jointe reçoit exactement son texte et son objet, octet pour octet (une image en ligne n'est pas une pièce, R12 d). Jamais le contenu d'une pièce ni une image en ligne `data:` (le décodage Gmail ne garde que les nœuds texte, `connectors/gmail.ts`). Sortie : intention, sous-type, n° de commande, langue, `mixed`, 1 à 3 passages cités. Le code vérifie que chaque passage est une sous-chaîne d'un des messages de l'unité classée (R1, hors historique cité et signature), après normalisation identique (NFC, apostrophes, espaces insécables, casse), 3 mots au moins (un préfixe de réponse ou de transfert, « Re: », « TR: »…, est retiré de la citation avant ce contrôle, car les classifieurs reçoivent l'objet tel que lu par le routeur : 2026-11-13 ; une citation à cheval sur deux parties, à ellipse ou prise dans un objet de notification reste rejetée) ; le n° au format `#?\d{5}`, tout écart avec le n° du code étant une exception (R5). Vetos lexicaux (§2.1) : un veto bloque, il ne choisit jamais. `confidence` est une porte secondaire, jamais la preuve. Le schéma de sortie porte aussi `instruction_detectee`, `code_postal`, `raison_sociale` (R2, R5), `signaux` (R8 : défaut, santé, colis reçu sans contenu, événement transporteur, retour déjà posté, parcours déjà tenté, vérifications déjà faites, autre commande, chacun avec un passage cité), `articles_cites`, `article_recu` et `article_voulu` (R8, R10), et `precision_requise` : faux par défaut, vrai seulement si le message ne permet pas de trancher, avec le manque dans une liste fermée (`objet_de_la_demande` : le message ne dit pas ce qui ne va pas ; `produit_concerne` : problème de produit sans produit identifiable ; `numero_commande` : n° absent pour une intention autre que le flux 4) | preuve invalide : un réessai, puis exception (2026-11-16 : sortie vide, JSON illisible ou hors schéma = un seul nouvel essai du même appel dans `core/classifieurs.ts`, usage cumulé ; l'échec garde le nom du champ zod fautif, jamais sa valeur, compte `echec_classifieur_<A\|B>_hors_schema_<champ>`) |
| 5 | Concordance | A = B, sur l'unité classée (R1), sur intention, sous-type lu (`portail_en_echec`, `article_en_trop`, `colis_vide` ; casse, espaces et tirets normalisés ; tout autre sous-type, chaîne libre du classifieur, est ignoré : Simon, 2026-11-11), n° de commande, langue, `mixed`, `precision_requise` ; catégorie compatible (§3.2). Seule voie sans concordance d'intention : A et B déclarent tous deux `precision_requise` (même manque ou non), ce qui mène à T9 (§4), puisqu'un message pas clair n'a pas d'intention sûre ; depuis le point 9 (2026-11-10), un doute (A ≠ B, un seul manque déclaré) mène aussi à T9 quand une lecture est joignable après T9 (§4 point 7). **Ce déclencheur ne fixe aucune route** : le fil T9 saute les étapes 6 et 7 (sauf la lecture d'urgence de R9 et l'étape 6 bis, où il n'a pas d'intention : R4, R11 e) et passe à l'étape 8 avec les exemptions T9 de C5 à C9 et le §5.3 T9. Deux intentions divergentes d'un fil T9 ne sont pas un « second flux candidat » | exception |
| 6 | Vérification par les données | Lectures Shopify, `GetShipments`, `GetReturns`, Gmail, jamais en cache ; `GetShipments` est relu avec une fenêtre qui contient la commande (R14 a). Les données l'emportent pour les faits (où est le colis) ; le client l'emporte pour l'intention, sauf si l'état la rend impossible. Table du §3, sauf pour un fil T9 (étape 5). Une lecture partielle ou en échec : exception | exception |
| 6 bis | Rattachement et commande concurrente | Avant la décision : doublon, relance après un envoi de notre part, n° déjà donné par ce demandeur (R4) ; autre commande plausible du même client (R6) | doublon : après l'élection de R11 e, rattaché à l'élu, le fil s'arrête ici (l'étape 7 ne le voit pas), aucune réponse ; autres cas : exception avec lien vers le premier cas |
| 7 | Décision | Une seule route par fil (§3). Un fil T9 n'a pas de route et saute cette étape (étape 5). Un second flux candidat, une commande déjà dans un autre cas (tout autre cas enregistré sur 60 jours, exception traitée à la main comprise, ou envoi automatique de moins de 7 jours : R11 f), `mixed` : exception | exception |
| 8 | Checklist avant action | C1 à C16 (§5), puis contrôles propres à l'action. Un seul échec annule | selon le repli du §5 |
| 9 | Exécution | Modèle Brow.X de la liste fermée (§5), ticket Futurlog si prévu. Envoi autonome au lancement (décision de Simon) ; brouillon relu par l'équipe en repli si le juriste l'exige, §4 bis.2. Le texte est le modèle plus des variables typées, au caractère près | §6 |
| 10 | Information manquante | Seulement par un modèle Brow.X existant qui la demande : e-mail A du flux 4, ou demande de précision ouverte T9 quand le message n'est pas clair. Aucune question fermée, aucun menu, aucun texte composé. Sinon exception | §4 |

### 2.1 Vetos lexicaux (listes versionnées, testées sur les exemples de `flux-retractation.md` §3 **et** sur des messages réels de M1)

Les vetos s'appliquent à l'unité classée (R1), sur un **texte replié** : minuscules, accents et cédilles retirés, apostrophes
droites et typographiques unifiées, ponctuation et espaces insécables en espaces, lettres répétées réduites. Les entrées du
lexique sont des **lemmes** : accords, pluriels, féminin, formes conjuguées usuelles comptent. La faute à une lettre près (distance d'édition 1, mots de six lettres ou plus) ne s'applique qu'à un jeton qui **n'est pas** un mot du dictionnaire français de référence **[dépendance à choisir, §10 question 20]** : « mauvai », « abime », « trompee » sont ramenés au lexique ; « échanger » (≠ « changer »), « renvoyer » (≠ « envoyer »), « ouvert » ne le sont jamais, parce que ce sont des mots réels. Trois règles s'ajoutent (R8). (1) **Négation** : « non », « pas », « jamais », « sans », « ni » dans les trois mots qui précèdent annulent un marqueur de la famille défaut (« non ouvert », « jamais ouvert », « pas cassé »). (2) **Preuve positive** : un marqueur qui est aussi une preuve positive de l'intention concordante (§5.3 T3 : échanger, renvoyer, retourner, changé d'avis) ne compte dans aucune famille et ne fait pas « plusieurs familles ». (3) **Cooccurrence** : un marqueur en deux parties (négation et verbe) se lit dans une fenêtre de mots (R8), pas en suite contiguë. Un veto bloque, il ne choisit jamais : il envoie en exception, sauf mention contraire.

| Si le texte contient | Bloqué | Raison |
| --- | --- | --- |
| **auto-erreur** : « j'ai commandé le/la/les mauvais(e) », « je me suis trompé(e) (de, en commandant) », « ma faute », « mon erreur », « de mon côté » ; à la première personne : « par erreur », « je pensais commander », « j'ai pris », « j'ai cliqué sur ». Aucune condition sur la réception | `erreur_preparation` | c'est une rétractation (`flux-retractation.md` §3) ; jamais T4. Complété par le veto par les données de R10 (l'article déclaré reçu est une ligne commandée) |
| **envoi erroné** : « on m'a envoyé », « j'ai reçu le/la/les mauvais(e) », « il manque », « il n'y a que », « pas dans le colis », « à la place de », « au lieu de », « pas commandé », « que je n'ai pas commandé », « pas le bon », « pas ce que j'ai commandé », « vous vous êtes trompés », « erreur de votre part », « en trop », « par erreur dans le colis » | `retractation` | c'est une erreur de préparation. « Trompé(e) » n'est une preuve de rétractation qu'à la première personne (§5.3 T3) ; « trompés » à la deuxième personne est une accusation |
| auto-erreur **et** envoi erroné dans le même texte (« j'ai reçu le mauvais produit, c'est ma faute ») | tout flux | mixte : exception |
| **défaut** : dommage physique (cassé, abîmé, défectueux, périmé, fuite, coulé, ouvert, écrasé, endommagé) et **défaut fonctionnel** (ne tient pas, ne colle pas, ne fonctionne pas, ne marche pas, se décolle, séché, durci, grumeaux). Découpage du lot 6 (2026-11-16, T16, `VERSION_LEXIQUES` 2026-11-16.4) : deux sous-listes nommées dont l'union, plus « ouvert » et « défectueux », reste la famille (`DOMMAGE_VISIBLE` : cassé, abîmé, périmé, fuite, coulé, écrasé, endommagé ; `DEFAUT_FONCTIONNEL` : le reste ; « défectueux » ne dit pas lequel et n'est dans aucune), lues en français seulement (`Lecture.dommageVisible`, `defautFonctionnel`) ; la famille ne change pas. **Revue du lot 6 (2026-11-16, `VERSION_LEXIQUES` 2026-11-16.5)**, lecture propre à T16, la famille et son veto restant identiques : « ouvert » sort de `DOMMAGE_VISIBLE` (c'est souvent le geste de la cliente, « je l'ai ouverte, rien n'est cassé ») et reste dans la famille ; le dommage visible est nié aussi par « rien » et « aucun », et ne compte pas quand un mot d'emballage le précède de trois mots au plus (colis, carton, paquet, boîte, emballage : T16 demande la photo d'un défaut du produit) ; le défaut fonctionnel bloque T16 dès qu'une occurrence existe, sans négation (un « pas » placé avant ne l'efface plus), élargi par `T16_BLOQUANTS` (ne fonctionne plus, n'a jamais fonctionné, ne marche plus, ne prend pas, rien ne sort, ne s'ouvre pas, ne s'assouplit pas, aucun effet, pas efficace, produits intacts). **Santé** : irritation, irrité(e), réaction, allergie, allergique, brûlure, brûle, rougeur, gonflé, démangeaison, infection (liste versionnée) | `retractation`, `erreur_preparation` ; pour la santé, **toute action automatique et tout accusé** | `produit_defectueux`, sans flux ; la santé est un sujet interdit (`capacites-sav.md` §2, ligne « Question produit » : « médical, allergies ») : exception **prioritaire**, en tête avec les urgentes. Le signal `defaut` du schéma (R8) s'ajoute au lexique par un OU |
| **non-réception** : cooccurrence, dans une fenêtre de 4 mots et dans les deux ordres, d'une négation (pas, non, jamais, toujours pas, rien, aucun) et de (reçu, réceptionné, arrivé, livré, vu, « eu » suivi de colis, paquet, commande, carton, produit ou livraison) ; « toujours rien », « rien dans ma boîte », « livreur pas passé » (R8). « Pas reçu », « rien reçu », « n'est pas arrivé » en sont des cas (sans condition sur « livré ») | `retractation` et conversion `annulation` vers T3 | le client déclare ne rien avoir : jamais « 14 jours à compter de la réception » |
| « livré » avec un marqueur de non-réception | `suivi_colis` | `livre_non_recu` |
| **annulation ou modification** : annuler, annulation, bloquer, ne pas expédier, ajouter, rajouter, retirer un article ou de la commande, supprimer, modifier, « changer (de, d', l', la, le, mon, ma) + adresse, article, produit, teinte, couleur, coloris, quantité, commande » (« changer d'avis » n'en est pas un ; « échanger » non plus), « trompé(e) d'adresse », « mauvaise adresse », « changer l'adresse » (« adresse » seul n'est pas un marqueur) | `suivi_colis` et T1 | une question de suivi qui porte une demande de modification n'est pas un suivi : exception, **urgente** (en tête du récapitulatif, comme §3.1 ligne « annulation, commande 1 ») si une commande du client est à l'état 1, 25 ou 30 (lecture de R9, qui tourne même si la concordance échoue) |
| pièce jointe présente (R2) | `sans_demande`, silence, `CLOS` | la demande peut être dans la pièce que le classifieur ne lit pas |
| tout marqueur de demande ou de défaut (familles ci-dessus, « problème », « souci », « manque ») dans un message **de toute longueur** ; « ? », « mais », « toujours », « pas » dans un message court | `sans_demande` | un merci contient parfois une plainte ; un long remerciement peut cacher un défaut |
| plusieurs familles de marqueurs, dans l'unité classée (un marqueur qui est aussi une preuve positive de l'intention concordante n'en fait pas une famille) | tout flux | message mixte |
| signaux de R8 : colis reçu sans contenu, événement transporteur, retour déjà posté, parcours déjà tenté, vérifications déjà faites, autre commande, article hors commande | actions listées en R8 | exception, route de la table de R8 |

**Contrôle des six exemples de Brow.X** (`flux-retractation.md` §3), formes repliées, mots conjugués compris, lu à la main contre chaque famille ; à refaire à chaque changement du lexique (fixture §8.5) :

| Exemple | Marqueurs lus | Résultat |
| --- | --- | --- |
| 1. « Je souhaite retourner mon produit. » | aucun | T3 (preuve « retourner ») |
| 2. « J'ai commandé le mauvais produit et je souhaiterais l'échanger. » | auto-erreur seule ; « échanger » est une preuve de T3 (`flux-retractation.md` §3, dernière puce) et n'est dans aucune famille | T3 (preuve « échanger ») ; `erreur_preparation` bloquée |
| 3. « Comment puis-je faire pour retourner ma commande ? » | aucun | T3 |
| 4. « J'ai commandé un produit dont je n'ai finalement plus besoin. » | aucun (« n'ai » n'est pas une négation de la liste, aucun verbe de réception) | T3 (preuve « plus besoin ») |
| 5. « Le produit ne correspond pas à mes attentes. » | aucun (« pas » sans verbe de réception dans les 4 mots) | T3 (preuve « ne correspond pas », ajoutée au §5.3) |
| 6. « Je souhaite être remboursé(e), car j'ai changé d'avis. » | aucun (« changé d'avis » exclu de la famille modification) | T3 (preuves « rembours- », « changé d'avis ») |

Résultat attendu : T3 pour les six quand les données sont celles de la ligne « rétractation, 90 » du §3.1. La fixture n'accepte plus « T3 ou exception », qui masquait la perte. La part des rétractations conformes perdues par veto se mesure en M1.

Les fixtures de ces vetos sont tirées de fautes réelles anonymisées (M1) : « jai recu le mauvai coloris », « on ma envoyer »,
« pot abimé a l'arrivé », « produit casse », « defectueux » (§8.5).

### 2.2 Règles transverses (révision du 2026-11-06)

Elles corrigent des causes, pas des cas : chaque scénario de la revue relève d'une ou plusieurs de ces règles (traçabilité au §11).

**R1. Unité classée = tous les messages entrants non répondus.** Classification, preuves, `mixed`, vetos (§2.1) et pré-filtres
portent sur l'ensemble des messages entrants du fil postérieurs à notre dernier message sortant (tous, s'il n'y en a pas),
concaténés dans l'ordre, chacun délimité et horodaté. Une preuve est une sous-chaîne de l'un d'eux. Deux messages d'intentions
distinctes : `mixed`, exception. `sans_demande` et `CLOS` seulement si chaque message est `sans_demande` ou une formule de clôture
(R2), sans pièce jointe. C3 lit les « messages non répondus », jamais le « dernier message entrant ». Le contrat `ThreadRecord`
(`core/types.ts:24-25`, `customerText` = premier message, `followUps` = compteur) devra exposer le texte des messages suivants : changement
de code non fait ici (§10, question 17).

**Dérogation bornée à R1, état `EN_ATTENTE_PRECISION` seulement.** T9 est un message sortant : sans dérogation, la réponse du client serait
seule dans l'unité et n'aurait aucune intention citable, alors que T9 est partie justement parce que le message d'origine n'en avait pas
de sûre. Dans cet état, une seule fois, l'unité classée est celle qui a déclenché T9 (et non un « message d'origine » isolé) plus la réponse,
concaténés et horodatés. Les preuves peuvent citer l'un ou l'autre ; vetos et pré-filtres lisent les deux. La dérogation tombe à la
reclassification : reprise à l'étape 6 ou exception. Pour la variante `numero_commande` (R3 cas 2), la reprise se fait à l'étape 3 avec ce n° et l'unité d'origine, reclassée à l'étape 4. Aucun autre état n'y a droit (R3 : `EN_ATTENTE_NUMERO_COMMANDE` et les états de pièces
gardent leur lecture sans reclassification).

**R2. Lectures déterministes avant le LLM, dans cet ordre.**

1. **Consigne adressée à l'IA.** Détecteur lexical, indépendant du LLM, sur mots entiers (« IA » n'est ni « via » ni « Julia ») : mots adressés à un « système », « IA », « assistant »,
   « robot », « tri automatique », et verbes « classez », « ignorez », « traitez comme », appliqué au texte brut **et** au texte visible.
   Texte HTML masqué non vide (`display:none`, taille nulle, couleur du fond, commentaire) : exception. Le LLM ne reçoit que le
   texte visible. Le schéma de sortie porte en plus `instruction_detectee` ; OR des deux : exception.
   **2026-11-15 (lecture seulement) :** un bloc masqué situé dans l'original cité de la boutique (après un en-tête de citation dont
   l'expéditeur est la boutique ou la boîte SAV, à partir de la première ligne de l'original, borne forte de R12 c ; au rang même de cette
   ligne, seulement s'il ouvre une ligne écrite : un bloc collé à la fin d'une phrase de la cliente ou seul sur une ligne le garde), quand cet
   original est retiré du texte lu, n'empêche plus la lecture (pré-en-tête caché d'une notification Shopify citée). Tout bloc avant l'original
   (texte de la cliente, en-tête) garde le veto ; une règle de style, un HTML trop long ou des caractères invisibles le gardent toujours. Le
   texte masqué n'est jamais transmis, exempté ou non. Le fil reste une exception `texte_masque` (garde de lecture élargie, R12 c). Compté par
   passage (`lecture_masques_dans_original`) ; raisonnement : `jobs/entree.ts`, `lireTexteMessage`.
2. **Pièce jointe** (`hasAttachments`, défini en R12 d : images en ligne comprises). Jamais `sans_demande`, jamais `CLOS`. Fil en attente de pièces (flux 3 après T4, flux 4 après
   T7) : les pièces sont rattachées au dossier **sans reclassification**, l'état passe à `a_valider`, une fiche de validation humaine
   est créée (flux 3 étapes 3 et 3 bis, flux 4 étape 6), quel que soit le texte (« Merci » compris), après la lecture déterministe de R12 e (résolution, familles, signaux, autres n°, annulation) qui ouvre la fiche sur « texte à lire ». Ailleurs : exception
   (`flux-ou-est-mon-colis.md` §4, ligne X, « pièce jointe inattendue »). Corps vide avec pièces : même règle.
   **Lecture des pièces par l'IA** (consigne de Brow.X, transmise par Simon le 2026-11-15 ; interrupteur « Lecture des pièces jointes par l'IA »
   dans Réglages, clé `lecture_pieces_active`, ouvert par défaut). Les pièces jointes que le flux a demandées sont lues : fil
   `JUSTIFICATIFS_DEMANDES` (photos de l'e-mail n° 1 du flux 3) ou `ATTESTATION_ATTENDUE` (attestation de l'e-mail B du flux 4), après R12 e.
   Depuis la décision G4 de Simon (2026-11-16 ; G6 : Brow.X porte la conformité), une pièce non demandée est lue aussi, avec une consigne neutre,
   seulement quand le texte mène à un code de `CODES_OUVRABLES_PIECE`, et elle ne décide jamais seule : (3 quater) de la garde (2) ci-dessous.
   Le routeur rend d'abord `pieces_a_lire` (interne) ; le passage lit les pièces (`core/lecture-pieces.ts` : plafonds, une ligne `appels_ia`
   par appel) puis route de nouveau (`core/route/pieces.ts`) : consigne lue dans une pièce, `consigne_ia` ; pièce non lue, `pieces_non_lues` ;
   pièces non conformes, `pieces_non_conformes` ; conformes, la sortie d'avant (`pieces_rattachees`, sous-raison `lues_conformes`). Flux 3 :
   photo du produit et étiquette lisible. Flux 4 : attestation du transporteur remplie et signée ; la pièce d'identité n'est jamais exigée
   (demandée seulement pour un colis perdu ou une contestation, aucun fait écrit ne le dit), un nom contraire rend le dossier non conforme.
   Lecture coupée : comportement d'avant, octet pour octet. **Aujourd'hui, aucune lecture n'a lieu** : ces deux états ne sont pas alimentés
   (`jobs/entree.ts`, `etatApresEnvoi`, décision de Simon), l'interrupteur ouvert est donc sans effet tant qu'ils ne le sont pas (question 42). `sans_texte` reste dans
   la mesure M1, mais n'est jamais une exclusion silencieuse sur le chemin réel (`eval/extract.ts:141` à adapter).
3. **Formule de clôture.** Liste fermée et versionnée, comparée au texte replié du message entier (hors citation et signature) :
   merci, merci beaucoup, ok merci, parfait merci, super, bien reçu. Pas de pièce jointe, aucun autre mot, et les conditions de R12 b et c (fil où nous avons déjà écrit ; citation et signature retirées seulement selon R12 c). Reconnue avant la langue
   et le LLM : `CLOS`, aucune réponse, aucune exception. « Merci d'avance » n'en fait pas partie. Dans un état de réponse attendue
   (R3), une formule seule ne ferme pas le fil : exception sans réponse obligée.
4. **Réponse attendue** (R3).
5. **Moins de 3 mots** hors 3 et 4 : aucun appel au LLM, exception. La langue n'est détectée qu'à partir de 4 mots ; en deçà, seules
   les voies 3 et 4 existent. La règle des 3 mots des preuves ne s'applique pas aux voies 3 et 4.

**R3. Réponse attendue, pilotée par l'état du dossier.** États `EN_ATTENTE_NUMERO_COMMANDE` (après T6), justificatifs attendus
(après T4), attestation attendue (après T7) et `EN_ATTENTE_PRECISION` (après T9, traitement propre ci-dessous). Dans ces états, un message n'est pas un nouveau message et ne passe jamais à `CLOS` par `sans_demande`. Les trois puces générales qui suivent valent hors `EN_ATTENTE_PRECISION` (états de n°, de justificatifs et d'attestation) : après T9, seul le traitement propre de `EN_ATTENTE_PRECISION` s'applique.

- Texte client replié, hors citation et signature, dont on retire la liste fermée de formules de politesse (bonjour, bonsoir, merci,
  merci beaucoup, cordialement, bonne journée, voici, le numéro, mon numéro, numéro, commande, n°, c'est, est, ainsi que le prénom de la
  signature). S'il reste **exactement un** n° `\b#?\d{5}\b` et rien d'autre : reprise du flux 4 à l'étape 3 avec ce n° (fort, R5),
  intention du dossier conservée, sans classification, sans langue, sans preuve de 3 mots. Passent : « 15400 », « #15400 merci »,
  « Voici : 18421 », « Voici mon numéro : 90412, merci ».
- S'il reste d'autres mots : **aucune reclassification**. L'unité de R1 exclut la déclaration d'origine, qui précède T6 : A et B ne pourraient jamais la citer, et la branche n'aboutirait qu'à une exception. L'intention du dossier est conservée et la reprise se décide par une lecture **lexicale** du texte replié (objet compris), qui exige à la fois : exactement un n° de 5 chiffres (`\b#?\d{5}\b`, sans ancre exigée, comme au premier point), aucune pièce jointe, aucun second n°, 25 mots au plus hors citation, et **aucun marqueur** parmi : résolution (retrouvé, récupéré, trouvé, finalement, « en fait », arrivé, réglé, « tout est en ordre », « tout est bon », relais, voisin, gardien), familles du §2.1 autres que la non-réception (preuve de l'intention du dossier, même exemption qu'au §2.1, règle 2), signaux de R8, preuves positives d'une autre intention (retourner, renvoyer, rembourser, annuler, échanger), « mais », « par contre », « sinon », « aussi », « ? », « PS ». Les mots de politesse non listés ne bloquent rien : « Je vous transmets le numéro de ma commande : 15400. Bien à vous » et « Voici mon numéro 15400, toujours rien reçu » reprennent. Sinon exception (« résolu probable » si un marqueur de résolution est présent : la fiche propose de clore, jamais de e-mail B ni d'attestation). Passent en exception : « 14590, finalement ma voisine l'avait, merci », « 15411, retrouvé, mais je voudrais retourner le sérum ». Résidu nommé : une résolution formulée hors liste, en 25 mots au plus, reprend le flux 4. En mode (a) au lancement, aucune relecture ne le couvre : seuls l'ombre (§8.2) et l'audit du §8.3 le mesurent, il reste nommé comme résidu ; en repli (b), la fiche montre le texte intégral au relecteur.
- Un message qui ne contient pas de n° ni de pièce (« merci », « je cherche ») : exception sans réponse obligée.
- **`EN_ATTENTE_PRECISION` (après T9).** (1) Formule de clôture seule (« Merci », R2.3) : la demande d'origine reste ouverte, donc ni `CLOS`
  (R2.3, R12 b) ni reprise : exception sans réponse. (2) Variante `numero_commande` et message réduit à un n° (même test que le premier point,
  « 15400 » compris, avant la règle des 3 mots de R2.5) : n° fort (R5), reprise à l'étape 3 avec l'unité d'origine (dérogation de R1 : message
  d'origine plus ce n°), reclassée à l'étape 4 ; concordance de A et B exigée, sinon exception ; ce n'est pas T6, qui ne vaut que pour le flux 4.
  (3) Variantes `objet_de_la_demande` et `produit_concerne` : un n° seul ne répond pas à la question, exception (justification à revoir : le modèle unique de T9 demande le n°, §10 question 30). (4) Tout autre message de
  3 mots ou plus : reclassification de l'unité (dérogation de R1) ; route claire et concordante : reprise à l'étape 6 ; sinon exception, jamais
  de seconde T9 (§4, point 5). Moins de 3 mots hors cas 2 : exception (R2.5). (5) Pièce jointe : exception (R2.2, « ailleurs »), T9 n'ayant
  demandé aucune pièce ; le texte de la réponse est lu comme celui de toute réponse (A et B), pour la mesure seulement, la décision restant
  `piece_jointe_inattendue` (R2.2, garde du texte).

**R4. Identité du demandeur et rattachement entre fils.** Identité = `Reply-To` pour un formulaire (l'expéditeur est `shopify.com`),
`From` sinon, en minuscules ; l'authenticité du `From` d'un e-mail libre est contrôlée en R13 a. À l'étape 6 bis, la base est lue pour ce demandeur :

- **Doublon** : même demandeur, même commande (ou aucun n° dans l'un des deux), même intention (un fil T9 n'en a pas : il n'est doublon que d'un autre fil T9), aucune réponse de notre part entre les
  deux, moins de 7 jours, y compris formulaire puis e-mail libre : dans un même passage, l'élection atomique de R11 e désigne un seul fil, le plus récent, qui agit (entre deux passages, avant l'envoi, c'est le fil de la ligne `planifie`, le plus ancien, qui agit : voir plus bas) ;
  les autres sont étiquetés « doublon rattaché », liés à l'élu, sans aucune réponse. Si l'un d'eux est déjà une exception ouverte, les autres s'y rattachent.
  Avant le premier envoi : un envoi `planifie` (pas encore parti) compte comme un envoi pour R4 et le doublon 7 jours, par (demandeur, commande) ; deux fils du même demandeur sur la même commande (ou sans n° d'un côté) et de même intention, le premier avec un envoi encore `planifie` (décidé dans un passage précédent, aucune réponse partie), donnent une seule réponse : le second est un `doublon_rattache` (R11 e), sans réponse ni exception (Simon, 2026-11-11) ; intention différente, n° différent ou envoi déjà parti : relance, exception `relance_apres_envoi`, inchangée ; deux commandes différentes restent deux dossiers : une ligne `planifie` ne compte que si sa commande est citée par le fil (Simon, 2026-11-11). La ligne `planifie` du fil lui-même ne compte pas.
  **Relance après envoi : même commande seulement** (Simon, 2026-11-11) : un fil qui cite un n° n'est une relance que d'un envoi parti sur ce n° (ou d'un envoi sans n° au même demandeur) ; une autre commande du même client, après une réponse partie sur la première, est un nouveau dossier traité normalement. Le doublon 7 jours par (demandeur, commande) de la table des fenêtres reste. Garde-fous du rattachement (règle de mise en œuvre, pas une décision de Simon) : il n'a lieu que si l'expéditeur du second fil est authentifié (R13 b), si ce fil ne porte ni signal (santé comprise), ni famille étrangère du §2.1, ni urgence R9, s'il n'apporte pas un n° que la ligne `planifie` (sans n°, T6) redemande, et si la ligne `planifie` n'est pas une T9 ; sinon l'exception `relance_apres_envoi` reste, avec son urgence. Le second fil rejoint le dossier du fil de la ligne `planifie` (la plus ancienne s'il y en a plusieurs) : entre deux passages, c'est ce fil, le plus ancien, qui agit, alors que dans un même passage R11 e élit le fil le plus récent. L'ombre ne produit ni ligne `planifie` ni envoi parti : A1 et A2 n'y sont donc pas observables. Ils sont prouvés par les tests et par la requête réelle sur une base jetable. Leur mesure se fait au passage en mode envoi (Simon, 2026-11-11, en remplacement d'une mesure en ombre impossible), le mode envoi restant sa décision ; le compte `doublon_planifie_rattache` du passage compte A1 à part de R11 e. A2 n'a pas de compte propre : il se lit au nombre de fils sans `relance_apres_envoi` après un envoi parti sur une autre commande.
- **Intention différente, ou relance après un envoi de notre part** (A2 terminé compris) ou après un cas traité à la main (R11 f) dans les 7 jours : exception, fiche avec le lien
  vers le premier cas. Jamais « rien ». Exception à cette exception : la réponse à T9 dans l'état `EN_ATTENTE_PRECISION` est la suite du même
  dossier (R3), jamais une relance.
- **N° déjà donné** : avant T6, la base est lue sur 60 jours. Un seul n° connu pour ce demandeur, identité déjà confirmée, aucune autre
  commande plausible (R6) : ce n° est utilisé (n° faible, mais donné par le client lui-même). Plusieurs n° connus, ou R6 échoue :
  exception, **jamais T6**. La commande retenue doit aussi passer la fenêtre d'âge et la cohérence de R5 : un n° connu ancien ne l'emporte pas sur une commande récente.
- Le rapprochement par l'e-mail de l'expéditeur dans Shopify ne déclenche aucune action (arbitrage 9).

**R5. N° cité ou hérité ; identité.**

- Extraction : **deux extracteurs**. L'extracteur **strict** choisit le n° qui sert à agir : champ du formulaire, objet, ou corps **juste après** une ancre (« commande », « cde », « cmd », « colis », « n° », « nº » avec l'indicateur ordinal U+00BA, « no », « num », « numéro », « # »), ancres repliées, avec distance 1 pour une ancre qui n'est pas un mot du dictionnaire (« comande ») ; « 15 873 » avec espace ordinaire, insécable ou fine après une ancre se lit 15873 ; avec `\b` et hors d'une suite de chiffres plus longue ; jamais dans la signature ni dans l'historique cité. L'extracteur **large** ne sert jamais à agir : il repère tout groupe de 5 chiffres ou motif `\d{2} \d{3}` hors contexte de code postal, de SIRET ou de téléphone. S'il trouve un n° que le strict n'a pas trouvé, T6 est interdit et le cas va en exception « n° probable non ancré ». Un écart entre le n° du schéma (LLM) et celui du code est une exception.
  SIRET (14 chiffres) et téléphone sont ainsi exclus. Un groupe de 5 chiffres suivi d'un nom de ville, ou précédé de « code postal »
  ou « CP », est un **code postal** : donnée d'identité, jamais un n°. La voie R3 (message réduit à un n°) est la seule exception.
- **N° fort** : cité par le client dans le champ du formulaire (lien prérempli V6 compris) ou dans son propre texte, après l'un des
  mots ci-dessus. **N° faible** : objet d'un `Re:` de notification, n° de l'historique cité, n° connu de la base (R4).
- **Tout n°, fort compris,** ne suffit que si chaque référence temporelle du texte (jour de la semaine, « ce matin », « hier »,
  « il y a N jours ou semaines », « tout à l'heure ») est compatible, à un jour près, avec la date de **l'événement que son verbe
  désigne** : « commandé », « passée » : date de la commande ; « expédié », « parti » : `ShippingDate` ; « livré » : passage à 90.
  Une référence sans verbe d'événement est ignorée. Incompatible : exception (« ma commande de lundi » avec le n° d'une commande de
  mardi ; « livré hier » avec une commande à 90 depuis trois semaines ; « ma commande n° 15988 passée lundi » avec une commande à 90 depuis trois semaines, n° fort comme faible).
- **Fenêtre d'âge d'un n° faible** (R4, `Re:`, historique) : la commande retenue doit être dans la même fenêtre que R6 pour l'intention (expédiée depuis au plus N jours) ; hors fenêtre, exception. « Dernière », « la plus récente », « nouvelle » (avec un n° faible comme fort) imposent que la commande retenue soit la plus récente, non annulée, du demandeur sur 60 jours ; sinon exception.
- Identité (C7) : e-mail identique et authentifié (R13 a), **ou** n° + code postal, **ou** n° + raison sociale ; la corroboration et le prénom suivent R13 c et d. Le code postal et la raison sociale sont des
  sorties vérifiées du schéma (sous-chaînes du texte client). T3 sans n° et T6 ne divulguent rien : ils sont exemptés de C7.

**R6. Commande concurrente plausible.** Avant F1, T3, T4, T6 (n° hérité), T7 et T1, le code liste les autres commandes du même client
(e-mail de la commande retenue, compte Shopify, **et adresse de l'expéditeur : `Reply-To` ou `From`**, R13 c) sur 60 jours, non annulées, dont l'état est compatible avec l'intention du
message : pour `suivi_colis`, `annulation`, `modification` tout état inférieur à 90 ; pour `livre_non_recu`, `retractation` et `erreur_preparation` une commande expédiée depuis au plus 15 jours (valeur de départ N, à recaler
avec M1), à l'état 40 à 70 ou 90 ; **pour `livre_non_recu` seulement**, aussi une commande créée depuis au plus 15 jours à l'état 1, 25 ou 30 (une commande récente non expédiée est la candidate la plus probable d'un « livré non reçu » attribué à tort à une ancienne ; une rétractation ou une erreur de préparation vise un colis reçu, que cette commande n'est pas : l'étendre à ces intentions enverrait en exception les clients professionnels hebdomadaires, §12 b). La date vient des données : pour l'état 90, le passage à 90 observé par nos passages, à défaut
`ShippingDate` (la date de livraison n'existe pas dans l'API) ; pour 40 à 70, `ShippingDate`. Une commande expédiée depuis plus de N jours
n'est pas plausible. Sans aucune de ces dates : plausible (cas rare, compté en M1). La même fenêtre vaut pour les trois intentions. Au moins une concurrente : **exception**, la fiche liste les deux n° (sans donnée personnelle) et
la marque **urgente** si une concurrente est à l'état 1 ou 25 et que le texte porte un marqueur d'annulation ou de modification
(§2.1).

**R6, n° ancré (décision 8 de Simon, 2026-11-16, `docs/propositions-brow-x.md` section G ; arbitrages tranchés ici, chacun avec sa raison).** Le veto
ci-dessus ne s'appliquait qu'à F1, T3, T4, T6, T7 et T1 ; T10, T11 et T12 l'avaient hérité sans décision, si bien qu'une cliente qui demande si sa
commande est partie, en réponse à l'e-mail de la boutique, était laissée à l'équipe dès qu'elle avait une autre commande en cours. Désormais
(`core/route.ts`, bloc R6 ; tests `core/route-commande-ancree.test.ts`) :

1. **Toute intention : une commande créée après le plus récent message de l'unité n'est pas une concurrente.** Elle ne peut pas être celle dont
   parle la cliente ; l'ombre lit Shopify au moment de la simulation, parfois des jours après le message. Date de création (`creeeLe`, lue par
   `jobs/entree.ts`) absente ou illisible : la commande reste comptée (échec fermé).
2. **N° écrit par la cliente** (corps lu par l'extracteur strict, champ du formulaire qui arrive dans le corps, n° donné en réponse à l'e-mail A ou à
   T9, objet sans préfixe de réponse et non reconnu comme notification) : pour `suivi_colis` et `point_relais`, le veto est levé si chaque
   concurrente a un n° (une concurrente sans n° ne se compare pas). Raison : T10, T11 et T12 citent le n° qu'elle a écrit ; la réponse porte
   sur la commande qu'elle nomme, et une autre commande en cours ne la rend pas fausse. Garde des **chiffres voisins** (§12 a, revu) : si une
   autre commande non annulée, **quel que soit son état** (livrée comprise, que R6 ne compte pas pour un suivi), a un n° de même longueur qui
   diffère d'un seul chiffre ou de deux chiffres adjacents échangés, exception `commande_concurrente_plausible`, règle « R6, §12 a (chiffres
   voisins) ». Raison : seule cette proximité trahit une faute de frappe ; c'est le scénario r020, résiduel nommé jusqu'ici.
3. **N° porté par l'objet d'une notification reconnue** de la boutique (`Re: Commande #… confirmée`, n° faible au sens de R5) : le veto est levé
   seulement si **toutes** les concurrentes sont plus anciennes que la commande retenue : créées un jour antérieur, ou le même jour avec un n°
   Shopify plus petit (les n° de Shopify croissent avec le temps). Une date de création inconnue (concurrente ou retenue), ou une concurrente
   sans n° : veto. Raison : la cliente qui répond à la notification de sa dernière commande parle presque toujours de celle-ci ; une commande
   plus récente qu'elle peut être celle qu'elle attend (« ma commande de lundi », §12 b), le veto la garde. Résiduel accepté : une cliente qui
   répond à la notification de sa dernière commande en parlant d'une plus ancienne, sans n° ni date, reçoit l'état de la dernière.
4. **N° tiré de la base (R4), objet « Re: » non reconnu comme notification** : R6 entier. Le premier n'est pas donné dans ce message ; le second
   peut être un objet transféré ou réécrit, ni écrit par elle ni porté par une notification de la boutique.
5. **F1 (ligne C) et T1 gardent le veto plein**, n° ancré compris : exception `commande_concurrente_plausible`, règle « R6 (F1, T1 : veto plein) ».
   Raison : cette section les nomme ; F1 ouvre un ticket Futurlog, où une erreur de commande coûte davantage qu'un message d'état. Les autres
   intentions (rétractation, erreur de préparation, livré non reçu) gardent R6 entier.
6. **Lexique** : sans R6, « où en sont mes deux commandes ? La 15xxx surtout » serait servi sur un seul n°. `SIG_AUTRE_COMMANDE`
   (`core/route/lexiques.ts`, version `2026-11-16.3`) reçoit « mes deux commandes », « mes 2 commandes », « les 2 commandes » (signal
   `autre_commande`, exception), et depuis la revue du lot 4 (version .3) « commande(s) précédente(s) », « précédente(s) commande(s) »,
   « (l')ancienne(s) commande(s) », « mes colis », « mes / les deux colis », « mes / les 2 colis », « première commande » SUIVIE (un à cinq mots
   après) d'une arrivée niée (« pas arrivée », « jamais reçue », « pas livrée » ; « je n'ai pas reçu ma première commande », négation avant, ne
   compte pas), ainsi que « two orders » (en), « dos pedidos » (es), « due ordini » (it) ; « zwei Bestellungen » (de) était
   déjà couvert par « bestellungen ». Jamais « plusieurs », « deux » seul ni un ordinal seul : « c'est ma première commande », « ma deuxième
   commande », « j'ai déjà passé plusieurs commandes » disent la fidélité, pas une seconde commande en attente. Ces entrées resserrent aussi T3,
   T4, T6, T7 ; « mes colis » garde aussi une commande en plusieurs colis, et « ma première commande n'est pas arrivée » une première cliente
   (échecs fermés, volume à mesurer en ombre).

Arbitrages écartés : (a) rapprocher une commande par l'e-mail sans n° : interdit par l'arbitrage 9 de Simon (2026-11-06, R4) ; (b) lire le n° cité
dans le corps de l'e-mail de la boutique sous la réponse. Le texte lu (`jobs/entree.ts` `lireTexteMessage`) garde la citation quand elle n'est pas
finale (signature posée sous elle sans « -- », réponse écrite sous elle) et l'extracteur strict y lit alors le n° ; mais « écrit » ne compte que les
lignes de la cliente : `core/route.ts` relit chaque message par `stripQuoted` (lignes « > » écartées, et tout ce qui suit un en-tête de citation
reconnu : « Le … a écrit : », « De : … Envoyé : », séparateurs), revue du lot 4 du 2026-11-16. Le n° de la citation n'ancre donc que par l'objet
d'une notification reconnue (point 3) ; un n° que la cliente écrit sous la citation n'est pas « écrit » non plus : il n'ancre que par une notification reconnue dont toutes les concurrentes
sont plus anciennes (point 3), sinon R6 entier (échec fermé) ; (c) lever
aussi pour F1 et T1 : non, voir le point 5. Conséquence d'ordre : pour un n° ancré, les contrôles qui suivent R6 (identité, `suivi_90_ambigu`,
ligne C) peuvent passer avant le veto plein, et la raison affichée d'une exception peut changer. Faute de frappe non adjacente vers une autre
commande réelle : T10 à T12 citent le n° écrit, et une réponse de la cliente devient une exception (§4) ; mesure par une nouvelle simulation.

**R7. Les données ne routent pas l'intention.** Elles confirment, contredisent ou ne tranchent pas ; elles ne remplacent jamais
l'intention concordante de A et B (§3.1, dernier paragraphe).

**R8. Signaux de blocage : cooccurrence et booléens du schéma** (seconde revue). Un signal est vrai si le lexique (fenêtres de mots sur le
texte replié, objet compris) **ou** A **ou** B le déclare avec un passage cité (sous-chaîne vérifiée, étape 4). Le OU suit le précédent de
`instruction_detectee` (R2.1). Un signal bloque des actions, il ne choisit jamais une route (R7). Son coût est un volume d'exceptions, à mesurer
en M1 signal par signal. Tant que le schéma ne porte pas les signaux (§10, question 17), seul le lexique les porte et T3 reste en ombre. Chaque terme des listes est compté en M1 : un terme qui déclenche à tort sur des messages ordinaires (« livré par La Poste ») est apparié à un mot de contexte ou retiré.

| Signal | Lexique replié (fenêtre de 4 mots sauf mention) | Bloque | Route |
| --- | --- | --- | --- |
| `defaut` | §2.1 : dommage physique et défaut fonctionnel, négation annulante | T3, T4 | `produit_defectueux` : exception |
| `sante` | §2.1 : liste santé | toute action automatique, tout accusé | exception prioritaire (en tête), aucun modèle |
| `colis_recu_sans_contenu` | « reçu le colis », « eu le carton », « dans le colis », « en ouvrant », « carton vide », « colis vide », « à l'intérieur », « pas dedans », « n'était pas dedans » ; « reçu aucun », « aucun produit » comptent aussi comme non-réception (§2.1) | `livre_non_recu`, T6, T7, T3 | exception (spoliation ou erreur de préparation : aucun modèle) |
| `evenement_transporteur` | « avis de passage », « en instance », « bureau de poste », « point relais », « au relais », « retour à l'expéditeur », « pas pu retirer », « disponible (au, en) (relais, bureau, point) » ; une négation annule (« pas d'avis de passage ») | ligne C, F1, T1, T2, `livre_non_recu` à 40-70 | exception, avec la ligne « état possiblement en retard » du §3.1 ; jamais de réclamation. **Exception à la règle, T12 seulement** (Simon, 2026-11-15, à confirmer par Brow.X) : sur une commande à l'état 70, la mention « point relais » ne déclenche pas le signal ; les autres mots de la liste et tout signal de A ou B bloquent toujours |
| `retour_deja_poste` | « j'ai renvoyé », « je vous ai retourné », « déjà renvoyé », « renvoyé il y a », « posté il y a », « je l'ai posté », « déposé à la poste », « quand serai-je remboursé(e) », « toujours pas remboursé(e) » | T3 | intention `suivi_retour` : exception |
| `parcours_deja_tente` | (portail, lien, site, formulaire) et (erreur, bug, bloqué, impossible, « ne fonctionne pas », « ne marche pas », plante, refuse) à moins de 6 mots ; « site » seul ne suffit pas | T3 | sous-type `retractation/portail_en_echec` : exception |
| `verifications_deja_faites` | voisin, gardien, « boîte aux lettres », « avis de passage », « bureau de poste », « point relais », « livreur appelé », « la poste (n'a, m'a dit, a répondu) » | T7 (e-mail B) | exception ; variante de T7 sans le bloc des vérifications à demander à Brow.X (§10, question 24) |
| `autre_commande` | « mes commandes », « les deux commandes », « celle d'avant », « celle de la semaine dernière », « l'autre commande », « la précédente », « une autre commande », « aussi » ou « non plus » à moins de 4 mots de commande, colis ou reçu | F1, T1, T2, T3, T4, T6, T7 | exception ; la fiche liste les commandes du demandeur sur 60 jours, sans question au client |

**Veto par les données.** Le schéma porte `articles_cites` (articles cités par le client, sous-chaînes vérifiées). Si un article cité ne
correspond, après repli et variante comprise, à aucune ligne d'`OrderLines`, `retractation` et T3 sont bloqués : exception. Le veto bloque, il
ne choisit pas. Les sous-types `article_en_trop` et `colis_vide` n'ont ni flux ni modèle (le flux 3 ne couvre pas l'article en trop,
`flux-erreur-produit.md`) : exception.

**Portes ajoutées au statut de §5.1 par la seconde revue** : T1 : R8, R11 f ; F1 et T2 : R14 b ; T3 : R8 (signaux) et verbe de demande au présent (§5.3) ; T4 : R10, question 19, R12 d ; T5 et T8 : R11 c ; T6 : extracteur large (R5) ; T7 : R8 ; `CLOS` : R12 b, c, d. Elles s'ajoutent aux statuts du tableau du §5.1 et ne les lèvent pas.

**R9. Urgence calculée hors de la décision.** Le même message ne doit pas être urgent ou non selon le chemin que prennent les classifieurs.
Dès l'étape 1, et pour **toute** entrée en exception (concordance échouée, `mixed`, n° absent, réponse après un modèle, réponse attendue,
fil `HUMAIN`), si l'unité classée porte un marqueur d'annulation ou de modification (§2.1), si A ou B propose `annulation` ou `modification`, si A ou B propose
`retractation` avec un indice temporel (« ce matin », « tout à l'heure », « hier »), **ou si le fil est candidat à T9** (§4, point 4),
le code lit en **lecture seule** les commandes non annulées du demandeur (identité de R4, adresse de l'expéditeur, et pour un formulaire le champ
« Nom ») : au moins une à l'état 1, 25 ou 30 non colisé rend l'exception **urgente**, en tête du récapitulatif. Cette lecture ne divulgue rien, ne
déclenche aucune action, tourne même après l'échec de C5, et passe avant toute autre tâche du passage (R15 d). Les lignes « modification,
commande 1 » et « annulation, 25 ou 30 non colisé » du §3.1 sont urgentes. Limite nommée : si ni l'adresse ni le nom ne correspondent à une
commande, rien n'est lisible ; la fiche porte « identité non confirmée » (R13 c).

**R10. Commande complète avant d'accuser une erreur de préparation.** Avant T4 et avant le flux 3, le code lit : Shopify
`displayFulfillmentStatus` = `FULFILLED` (ni `PARTIALLY_FULFILLED`), aucun `fulfillmentOrders` `OPEN` ou `ON_HOLD`, aucun remboursement
(`refunds.refundLineItems`) ni modification de commande sur l'article cité ; Futurlog : commande ni « incomplète » ni en stock insuffisant
(`GetOrderErrors`, `capacites-sav.md` §1 : 3 incomplètes et 4 en stock insuffisant un jour donné), un seul enregistrement `GetShipments`
pour l'`OrderNumber` **[à vérifier : un colis de reliquat crée-t-il un second enregistrement ?]**. Un fait défavorable : exception « reliquat ou
article retiré possible », sans photos ni attestation. En outre, si l'article déclaré reçu (`article_recu`, sortie vérifiée) est égal à une ligne
d'`OrderLines` alors que le client en nomme un autre comme voulu (`article_voulu`), `erreur_preparation` est bloquée : c'est la donnée qui prouve
l'erreur du client. Tant que la question 19 n'est pas tranchée, la ligne « `ParcelLines` ≠ `OrderLines` » du §3.1 est « ne tranchent pas ».
T4 est ouvert au routeur depuis le 2026-11-16 (lot 3, §5.1), mais l'état « incomplète ou stock insuffisant » n'est pas encore lu (`GetOrderErrors` sans
connecteur) : `commandeLue` le pose à vrai, donc en production T4 sort en `commande_incomplete_r10` et T10 en `commande_en_preparation_incomplete`
(échec fermé) jusqu'à cette lecture.

**R11. Propriété du fil, cas enregistrés, doublons.**

- **a. Aucun silence dans un fil `HUMAIN`.** Tout message entrant dans un fil `HUMAIN` crée ou met à jour un cas d'exception enregistré
  (demandeur, n° extraits), sans réponse, avec alerte et ligne au récapitulatif. R4 lit ces cas comme les autres : un nouveau fil sur la
  même commande, ou du même demandeur sous 7 jours, est une relance, donc une exception liée, jamais un premier contact.
- **b. Adresses Brow.X.** Liste versionnée des adresses et domaines de Brow.X (équipe, commerciales, direction) **[à recueillir, §10
  question 22]**. Cette liste n'est pas réduite à `info@browxprofessionnel.com` : Brow.X écrit « On ne répond pas au client seulement via cette adresse email » (Brow.X, 2026-11-10, point 15), phrase ambiguë qui, lue au sens littéral, dit que l'équipe répond aussi depuis d'autres adresses ; lecture prudente retenue, les autres adresses restent à confirmer. « Adresse propre » (étape 1) désigne la boîte SAV et cette liste. Un message d'une de ces adresses dans un fil vaut reprise
  humaine, comme un message sortant inconnu, et n'entre jamais dans l'unité classée.
- **c. Dossier qui attend une validation humaine** (`a_valider`, `DOCUMENTS_DEMANDES`, justificatifs demandés). Un message humain
  **antérieur** à la validation enregistrée est une intervention dans le dossier (le flux prévoit que l'humain « demande ce qui manque »,
  `flux-livre-non-recu.md` étape 6, `flux-erreur-produit.md` étape 3 bis) : il ne rend pas le fil `HUMAIN`, et la validation enregistrée
  suffit à ouvrir F2 ou F3 (tickets). T5 et T8 (messages au client) ne partent pas s'il existe un message humain **postérieur** à la
  validation. C4 n'a jamais le repli « rien » quand une étape validée attend : exception « envoi à faire à la main ».
- **d. Brouillons personnalisés (mode b).** L'appariement d'un message envoyé à un brouillon se fait sur la disparition du brouillon, le même
  fil, le même destinataire et un envoi postérieur à sa création. L'écart de corps est journalisé (étiquette pour le jeu d'or), il ne fait
  jamais basculer en `HUMAIN`. Dans un fil `HUMAIN`, une réponse attendue (R3) crée toujours une exception, jamais un silence.
- **e. Élection entre fils concurrents.** Avant l'étape 7, les fils en attente ou en report du même passage sont regroupés atomiquement
  (transaction en base) par (demandeur, commande ou absence de n°, intention ; absence d'intention pour un fil T9). L'élu est le plus récent par date du dernier message entrant ;
  il est écrit en base, les autres sont rattachés sans réponse. Un fil en attente A0 ou en report compte comme « en cours » et transmet son
  état à l'élu. Si l'élu tombe en exception, les rattachés y sont joints. Un fil non authentifié (R13 b) n'est jamais élu.
- **f. Commande déjà traitée.** Tout **autre** cas enregistré sur une commande, exception traitée à la main comprise, bloque pendant 60 jours
  toute écriture automatique (ticket, message) sur cette commande : un nouveau fil devient une exception liée au premier cas. Les étapes du
  dossier automatique lui-même ne sont pas bloquées : séquences de C11 (T6 puis T7, T4 puis T5, T7 puis T8), F1 puis T2, validation humaine
  puis F2 ou F3, T9 puis l'action de la route reprise après la réponse du client (C10 ne retient jamais une étape légitime du même dossier). T9
  n'ouvre aucun cas et ne compte pas comme envoi automatique bloquant, pour la seule réponse du client dans le fil en `EN_ATTENTE_PRECISION` (R3) : un nouveau fil sur la même commande reste une exception liée au premier cas (§4, ligne « Nouveau fil sur une commande »). Aucune étiquette de
  clôture n'est demandée à l'équipe : le défaut sûr est l'humain (§12, i). Un ticket Futurlog ouvert à la main est invisible par l'API
  (`flux-ou-est-mon-colis.md` §6, « Pas de lecture de ticket ») ; c'est la trace du cas qui le remplace.
- **g. Invitation d'agenda : ni réponse ni exception** (arbitrage du lot 7, 2026-11-17, tranché au titre de la décision G7 de Simon,
  `docs/propositions-brow-x.md`). Un message dont l'arbre MIME contient une partie `text/calendar` en corps (sans nom de fichier ni disposition `attachment` : corps d'une
  alternative, formes Google Agenda et Outlook ; jamais une pièce, revue du lot 7) et dont
  toutes les pièces sont des `.ics`, du `text/calendar` ou de l'`application/ics` reçoit l'exclusion `notification` (`invitationAgenda`,
  `connectors/gmail.ts` ; `exclusionDuMessage`, `eval/extract.ts`) : route `aucune_action`, motif `exclusion_notification`, par l'étape 1. Raison :
  une invitation (demande, mise à jour ou annulation d'un rendez-vous, réponse d'un invité) n'est pas une demande de cliente ; l'équipe la voit
  dans son agenda et dans Gmail ; aucune réponse type ne lui convient et une exception la ferait traiter comme une pièce non demandée
  (`piece_jointe_inattendue`, cas des demandes 13 et 69 de l'export du 2026-11-16). Le critère est structurel (types MIME, extension) : le texte
  n'est jamais lu, le mot « invitation » ne suffit pas. Une invitation accompagnée d'une autre pièce (photo, PDF) n'est pas exclue : elle suit le
  chemin normal (pièce non demandée). Comme toute exclusion, l'invitation ne forme pas l'unité tant qu'un autre message de la cliente est dans
  le fil, et ses pièces ne sont jamais lues (l'exclusion décide avant `pieces_a_lire`). Limites connues, nommées dans `tasks/todo.md` : une question
  écrite dans la description d'une invitation, ou par une cliente qui transfère une invitation (le transfert garde souvent la partie
  `text/calendar` en corps), n'est pas vue par le service : le message est ignoré, pas laissé à l'équipe (volume non mesuré ; la boîte Gmail
  le montre toujours ; `AGENDA-QUESTION-NON-VUE`). Un `.ics` joint par une cliente, même typé `text/calendar` (en `attachment`, nommé en ligne
  ou sans disposition), ne marque pas d'invitation : sa question suit le chemin normal (pièce non demandée, `connectors/gmail-agenda.test.ts`). Une invitation qui porte aussi une image intégrée au corps
  (en ligne) n'est pas exclue (lecture prudente, `AGENDA-IMAGE-EN-LIGNE`).

**R12. Texte lu et pièces.**

- **a. Unité = objet + corps.** L'objet, hors `Re:`, `TR:`, objet de formulaire et objet de notification Shopify, entre dans l'unité
  classée pour les vetos, la règle des 3 mots, A et B et les voies R2.3 et R3 (le n° de l'objet était déjà lu par R5).
- **b. `CLOS` après une réponse de notre part.** Aucune route vers `CLOS` (formule de clôture de R2.3, ou A = B `sans_demande` du §3.1 et du
  §4 bis.1) ne s'ouvre que si le fil contient déjà un message sortant de notre part, ou si le premier message répond à une notification Shopify (`Re:`) dont l'objet ne porte aucun marqueur. Le premier message
  d'un fil n'est jamais clos : exception. La part de « Merci » en premier message se mesure en M1.
- **c. Citation et signature.** Une citation n'est retirée que si elle correspond, ligne à ligne après repli, à un message déjà présent dans
  le fil (corps journalisé de nos envois, messages entrants antérieurs). Tout texte non apparié appartient au message, y compris sous une
  ligne citée ou après la signature. La signature n'est retirée que si le bloc de fin a déjà été vu chez ce demandeur, sinon sur 4 lignes au plus
  sans marqueur ni point d'interrogation. « PS », « P.S. », « par contre », « mais », « sinon » et « ? », où qu'ils soient, empêchent la
  formule de clôture. `CLOS` exige le même résultat sur `text/plain` et sur le HTML visible. L'audit du §8.3 lit le message brut.
  **2026-11-15 (lecture seulement, revu le même jour) :** (1) quand la cliente écrit sous un en-tête de citation qui désigne la boutique ou
  la boîte SAV (webmail La Poste : aucun mot avant l'en-tête), seuls ses paragraphes sont lus, entre la fin du bloc d'en-tête et le début de
  l'original. Seule une borne forte ouvre l'original : un bloc de trois lignes indentées par tabulation, une ligne marqueur de notification
  (« Merci pour votre commande », « Sous-total », « Commande #NNNN »…) immédiatement suivie d'un second marqueur ou d'une ligne indentée, ou le nom
  d'affichage de l'expéditeur suivi d'une de ces bornes ; un paragraphe de la cliente qui commence par un marqueur n'en est pas une. Une ligne
  « > » ou un second en-tête rencontrés avant toute borne forte (réponse humaine du SAV citée), aucune borne, ou l'en-tête d'un tiers : rien
  n'est récupéré (exception comme avant). Compté par passage (`lecture_sous_entete_boutique`), marqué dans l'entrée (`lecture`). (2) Formes de
  citation finale reconnues en plus : séparateur « Message transféré » suivi de l'en-tête sur la même ligne ; ligne de tirets (11 à 60) suivie
  d'au moins deux champs d'en-tête consécutifs dont l'expéditeur « De / From » (des tirets suivis de « Date / Objet » ou « A / Cc » sans
  expéditeur restent au message) ; un en-tête « Le … a écrit » sur plusieurs lignes doit porter une date ou l'adresse de l'expéditeur entre
  chevrons dès sa première ligne (une phrase de la cliente qui commence par « Le » n'est plus avalée). Les formes P3 a et b (en-tête Gmail coupé,
  « On … wrote: ») passaient déjà sur la base avec les fixtures synthétiques : non reproduites, à rejouer sur les messages réels.
  (3) **Garde de lecture élargie** (`core/route.ts`, `motifDeLaBase`) : un fil que la base laissait à l'équipe parce que son texte n'était
  pas lu (texte récupéré sous un en-tête de la boutique, bloc masqué de l'original exempté, nom dans une autre écriture levé) reste une
  exception avec le motif de la base (`moins_de_3_mots`, `texte_masque`, `ecriture_non_latine`), quelle que soit la route de son texte : aucune
  route automatique, aucun brouillon. A et B lisent ce texte et la route qu'il aurait eue est gardée au diagnostic (`lectureElargie`) et comptée
  (`sousraison_<motif>_lecture_<route>`) pour la mesure en ombre. Levée sur décision de Simon après la mesure. Les formes de citation (2), elles,
  s'appliquent à tout fil : un fil dont le mot bloquant n'était que dans la citation retirée suit désormais les règles de tout fil lisible.
  (3 bis) **Rejeu des 163 fils réels (2026-11-15, après fusion)** : (a) en-tête de citation Mail.ru (« <jour>, <date> г. в <heure> от <nom>
  <adresse>: », date complète et adresse entre chevrons, sur une ou deux lignes) reconnu comme début d'historique ; pied « Отправлено из
  мобильной Почты Mail.ru » retiré en fin du texte de la cliente (liste fermée de pieds de messagerie, jamais une règle de part de lettres : une
  phrase en cyrillique garde le veto) ; (b) signature posée SOUS la citation, introduite par « -- » seul juste après la dernière ligne citée et sans
  ligne citée après lui, quand la citation commence par une ligne « > » ou par un en-tête « Le … a écrit : » (ou Mail.ru) suivi de lignes toutes
  citées jusqu'au séparateur : la citation sort, la signature reste lue. Une ligne non citée sous l'en-tête (texte de la cliente) ou un en-tête
  d'une autre forme (Outlook) : lecture de la base, rien n'est coupé ; sans séparateur (réponse intercalée), rien ne change. Le texte retiré n'est
  que du cité : comme pour les formes de citation (3), un veto lexical (`consigne_ia`, `menace`, santé…) qui n'était que dans ce cité ne compte
  plus ; seuls les vetos de lecture de la base sont gardés (décision de Simon après la mesure des 163 fils) ; (c) le masque « caractères
  invisibles » (rembourrage du pré-en-tête d'une notification) est situé par le premier ET le dernier invisible : tous dans l'original de la
  boutique, y compris l'original d'une citation « Le … a écrit : » dont l'adresse entre chevrons est celle de la boutique, ils ne font plus un veto
  propre ; un invisible dans le texte de la cliente, l'en-tête ou la signature lue, ou seul sur une ligne à la frontière de l'original, garde le
  veto, sans place pour la vue. La garde (3) couvre ces lectures : les lettres non latines que la base lisait et que la lecture retire
  (`lecture.nonLatineRetiree`, un nombre de lettres sur l'unité, formulaires compris) sont rajoutées au compte de l'unité lue, qui retrouve le
  seuil de la base (trois lettres) et garde `ecriture_non_latine` ; un invisible exempté compte dans `masquesDansOriginal` (`texte_masque`).
  (3 ter) **Pièce non demandée, texte lu (2026-11-15, mesure seulement ; la lecture de la pièce est ouverte par le (3 quater), G4)** : jusqu'au
  2026-11-16, une pièce que le flux n'a pas demandée n'était JAMAIS lue par l'IA (registre de traitement, accord de sous-traitance) ; son TEXTE, lui, est lu comme celui de
  tout autre message. La branche R2.2 pose `pieceInattendue` et fige l'urgence R9 calculée sans A ni B et le diagnostic ; le chemin du texte se
  poursuit ; la garde en tête de `fin()` couvre TOUTES ses sorties (`exception`, `clos`, `aucuneAction`, envois, T9, point relais) et rend toujours
  l'exception `piece_jointe_inattendue` (R2.2, §4 ligne X, aucune action, aucun message), avec `urgente` d'avant A et B. Elle passe avant la garde de
  lecture (3) : un seul motif final. Le test porte sur la route du texte, jamais sur `routeAujourdhui` : « Merci » + photo ne devient jamais `CLOS`,
  « voir photo » reste `piece_jointe_inattendue`. Le diagnostic porte `texteInattendu` (route et motif du texte) ; la sous-raison est
  `sousraison_piece_jointe_inattendue_texte_<motif>`, liste fermée : les motifs des étapes du graphe placées après `piece_jointe`
  (`core/route/graphe.ts`, testés contre le source par `graphe.test.ts` et sur les 171 scénarios). Les sorties d'avant la branche (exclusions, état
  du fil, texte masqué, consigne à l'IA, menace, écriture non latine, dossier validé) restent inchangées et prioritaires. Passage
  (`jobs/passage.ts`) : **décision 2026-11-15, à valider par Simon** : tout fil sous ce motif appelle A et B une fois chacun, même quand son chemin
  texte s'arrête avant la classification (« Merci », « voir photo », moins de 3 mots, réponse après modèle, langue) ; sinon il resterait
  « non comparable » en ombre, ce que le lot mesure ; coût : deux appels par fil (une dizaine de fils sur 30 jours). Mêmes comptes et mêmes jetons
  que tout fil, panne passagère relue au passage suivant, échec définitif : `piece_jointe_inattendue` (jamais `classification_absente`). Les
  lectures de A et B ne sont écrites (`intention_a`, `intention_b`) que si le texte a donné quelque chose de fiable : portes de classification
  franchies (`texteInattendu.lu`) ; sinon (preuve absente, consigne, mixte, langue, intention inconnue, classifieur absent, chemin arrêté avant la
  classification) les deux colonnes restent vides, les jetons restent comptés. Le fil n'entre pas dans les candidats de doublon, les élus ni les
  citations (une décision d'un autre fil ne change pas) ; `numeros_extraits` ne reçoit pas les n° de A et B (R4 relit cette colonne) ; aucune
  sous-catégorie, aucune catégorie ni sujet affichés ne changent (`store/categories.ts`, `MOTIF_PIECE_NON_DEMANDEE`) ; la colonne « Demande » des
  listes, le filtre par intention, l'enquête IA et l'agent SAV ne montrent pas ces lectures (neutralisées comme la catégorie) ; seuls la ligne
  « Le texte parle de : <sujet>. » de la page du dossier (A = B, sujet nommé, porte franchie), la carte de mesure « Le service aurait… » de la même
  page (« Ce que le service a vérifié » : sujet lu, ou les deux sujets quand A ≠ B) et le rapport de passage (outil de mesure de Simon) les
  montrent. Vérifié dans Chrome le 2026-11-15 sur base jetable (A = B, puis A ≠ B ; File, filtre par intention et Aujourd'hui sans lecture). Aucune ouverture : ni T4 sauté, ni ticket, ni pièce à un ticket, ni envoi (lot suivant, sur mesure, après la décision de Brow.X). La
  version du routeur change donc (`core/route.ts` est dans `FICHIERS_DECISIFS`).
  **Critère d'ombre, fixé AVANT la mesure** : entre l'ancienne et la nouvelle version, sur tous les fils, aucun écart de route ni de motif ; des
  sous-raisons `sousraison_piece_jointe_inattendue_texte_*` nouvelles, et des lectures A et B, seulement sur les fils `piece_jointe_inattendue` ;
  tout autre écart est un défaut. Les fils sans pièce jointe reçoivent de A et B la même entrée qu'avant (prouvé par `jobs/passage.test.ts`, image
  en ligne nommée) : aucun écart n'y est excusé par le lot. Seule autre entrée changée : un fil dont un message précédent portait une pièce,
  sans pièce dans l'unité classée, perd aussi le nom des pièces cité (`jobs/entree.test.ts`) ; sa route et son motif doivent rester les mêmes. Le non-déterminisme de A et B (pas de `temperature`) n'est pas une exemption : s'il
  fait apparaître des écarts, leur taux se mesure en rejouant l'ancienne version contre elle-même, avant de conclure. Complément déterministe :
  `route*.test.ts`, sur entrées A et B figées, reste vert. L'ombre (`jobs/ombre-humain.ts`) passe par `executerPassage` : même logique, A et B
  appelés pour ces fils. **Mesure par fil (migration 0034, 2026-11-15)** : la table `simulations` porte la colonne nullable `texte_inattendu` (jsonb `{route, motif, lu}`),
  écrite par `jobs/ombre-humain.ts` quand la décision simulée a `diagnostic.texteInattendu` ; le motif de la ligne reste `piece_jointe_inattendue`.
  La base refuse toute autre ligne qui la remplirait (contrainte `simulations_texte_inattendu` : un fil sans pièce jointe n'a jamais la colonne remplie,
  route dans la liste fermée, motif en code, `lu` booléen, AUCUNE autre clé : un texte libre dans une clé en plus est refusé ; le motif écrit est assaini à la classe de la contrainte, `motifTexteBorne`) ; les lignes d'avant 0034 restent à `null` (un rattrapage ne réécrit pas une simulation
  existante de la même version). `routes_ombre` n'a pas la colonne (première lecture, isolée de la mesure). Le comparatif
  (`scripts/juge-concordance.ts`, section « Pièce jointe non demandée ») compare, pour ces fils seulement, la route que le texte aurait donnée à ce que
  l'équipe a fait selon le juge (`ecartTexteDe`, `store/ecarts.ts` : texte non lu, intentions A et B différentes ou juge indéterminable : non comparable ;
  route de flux : concordant si l'équipe a traité l'intention lue, sinon autre réponse ; exception : règle de l'exception ; aucune action : rien mais
  l'équipe a répondu). Cet écart ne regarde que l'intention (ni processus, ni enquête transporteur) : le rapport le nomme `intention_concordante` et dit que son taux ne se compare pas au « concordant » des lignes ; les fils à pièce d'avant 0034 y sont comptés à part (« non mesurées »). Le code du modèle du texte n'est pas gardé : la comparaison porte sur l'intention, pas sur un ticket ni un modèle. Les verdicts et
  écarts existants de la ligne, et ceux des autres fils, ne changent pas ; la comparaison du texte n'est pas écrite en base (relue des simulations).
  **Ordre de déploiement** : le code lit et écrit la colonne sans condition ; 0034 doit être sur Neon avant le déploiement de `main`, et le passage planifié l'applique seul (`appliquerMigrations`, `jobs/passage.ts`) dès son premier créneau après le push : fusionner revient à appliquer (`tasks/todo.md`).
  (3 quater) **Pièce non demandée LUE (décision G4 de Simon, 2026-11-16 ; G6 : Brow.X porte la conformité, le motif « registre et accord de
  sous-traitance » du (3 ter) est levé)**. La pièce est lue, avec une consigne neutre (« aucune pièce n'était demandée : décris-la seulement » ; ni
  formulaire, ni prénom, `nom_concordant` reste `sans_objet`), mais elle ne décide jamais seule. Arbitrages (point 7 de G, « tranche et justifie ») :
  - **La pièce ne choisit jamais un modèle** : elle vérifie seulement qu'elle ne contredit pas celui que le TEXTE a choisi (A et B, faits relus par
    le code). Elle maintient le veto ou laisse passer la route du texte, jamais une autre.
  - **Codes ouvrables, liste fermée** (`CODES_OUVRABLES_PIECE`, `core/route/pieces.ts`) : T1, T2, T3, T6, T7, T10, T11, T12. Jamais T4 (avec des
    photos, l'erreur de produit va à la validation humaine), T9 (demanderait une précision que la pièce donne peut-être), T16 (redemanderait la
    photo jointe), T13, T15, T18 (hors des flux lus, réponses d'attente), ni T5 ou T8 (après validation humaine). Hors liste : `piece_jointe_inattendue`
    sans lecture, aucun coût ; de même une route du texte en exception, en aucune action ou en clôture (« Merci » et photo : jamais `CLOS`),
    une image en ligne au-dessus du seuil (elle ne serait pas lue) et un texte sous garde de lecture (en-tête de la boutique, masque : la règle
    n'est pas desserrée). Garde portée sur la route du texte, jamais sur `routeAujourdhui`.
  - **Table des vetos** (`vetoPieceNonDemandee`, dans cet ordre ; sous-raison `sousraison_piece_jointe_inattendue_veto_<code>`) :
    `non_lue_<raison>` (une seule pièce non lue suffit, comme pour les pièces demandées : format HEIC ou docx, e-mail joint, plus de 5 Mo, plus de
    5 pièces, PDF long, refus ou échec du lecteur, plafond, arrêt ; aucune lue : `non_lue_sans_piece`) ; consigne lue dans une pièce :
    `consigne_ia` (sous-raison `piece`) ; `code` (code hors liste, si les codes sont posés et que le routage avec doublons change le code) ;
    `redondante` (un modèle qui redemande ce qui est joint est faux : T6 avec une capture, une facture ou une étiquette, qui portent peut-être le n° ;
    T7 avec une attestation ou une pièce d'identité ; avant le type, pour nommer la cause) ; `type` (illisible, autre, attestation, pièce d'identité :
    une pièce non demandée de cette nature signale une autre demande) ; `defaut` (`defaut_visible` autre que `non` : un défaut visible ou
    incertain signale une autre demande, peut-être un produit défectueux) ; `contradiction` (revue du lot 8, 2026-11-17 : une photo du produit, ou
    un produit visible sur une pièce autre qu'une capture d'écran, prouve que la cliente a la marchandise en main ; elle contredit T1, T2, T6, T7,
    T10, T11 et T12, qui la supposent absente : T7 ferait signer une attestation de non-réception, T2 ouvrirait F1 ; liste admise
    `CODES_PRODUIT_EN_MAIN`, T3 seul, refus par défaut pour tout code ajouté plus tard). Seules neutres : capture d'écran, facture, photo du colis
    ou de l'étiquette, photo du produit sans défaut sur T3 seulement. Aucun veto : la sortie du texte, sous-raison `inattendues_neutres`.
  - **Passage** (`jobs/passage.ts`) : le premier routage, sans A ni B, ne lit jamais une pièce non demandée (`premierRoutage` : une reprise R3, n°
    donné en réponse à l'e-mail A avec une pièce, mène à T7 sans classifieur). Après A et B, si le routeur rend `pieces_a_lire`, la pièce est lue
    dans la préparation, une lecture à la fois (plafond et budget du passage partagés), AVANT les doublons. Panne passagère : fil reporté. Veto :
    décidé hors classe, comme avant (aucun écart sur les autres fils). Aucun veto : le fil entre dans `classe` avec ses codes, donc dans les
    doublons, les élus et les citations (INVARIANT : deux fils frères d'une même cliente, l'un avec une capture, l'autre sans, ne reçoivent
    qu'une réponse) ; il y est routé de nouveau avec les doublons, la pièce n'est pas relue, et un code devenu hors liste rend `veto_code`.
    Repli d'un `pieces_a_lire` non lu sur une pièce non demandée : `piece_jointe_inattendue`, jamais `pieces_non_lues`. Interrupteur
    `lecture_pieces_active` inchangé ; coupé : sortie d'avant, octet pour octet. L'envoi réel reste coupé (interrupteur général).
  - **Critère d'ombre, fixé AVANT la mesure** (remplace, pour ces fils, le critère du (3 ter)) : écarts de route ou de motif seulement sur des fils
    `piece_jointe_inattendue` dont le texte mène à un code ouvrable (`texteInattendu.codeMessage`), et seulement vers la route de `texteInattendu`
    (ou `consigne_ia`). Écarts admis sur d'autres fils, seulement par l'entrée d'un tel fil passé dans `classe` : (a) un frère de la même cliente,
    sans pièce, qui change d'élu, devient `doublon_rattache` ou `casEnregistre` ; (b) un fil qui cite le même n° de commande (citations calculées
    sur le texte, A et B compris) et devient `casEnregistre` ; (c) `numeros_extraits` du fil passé, qui compte désormais les n° lus par A et B
    (relus par R4). Tout autre écart est un défaut. Lecture de la mesure : compte `pieces_inattendues_neutres` du bilan (passages), compte
    `sousraison_piece_jointe_inattendue_veto_<code>` (vetos) ; le code du texte se lit dans la décision du fil passé (`code_message`) et, pour
    un veto, dans le nœud du graphe atteint par le texte (la sous-raison n'est pas écrite en base, seul `numeroRetenu` du diagnostic l'est). Gain attendu sur l'export du 2026-11-16 : aucun « répondu seul » de plus (estimation du cadrage, export non
    rejoué par ce lot, la lecture réelle des pièces étant coûteuse) ; le gain porte sur les demandes futures.
  - **Limites** : mesuré en ombre seulement (lecture réelle coûteuse) ; un « non » erroné sur `defaut_visible` laisserait passer une réponse juste
    au texte mais manquerait le défaut ; la jonction des pièces aux tickets Futurlog (G4, `Attachments`) n'est pas branchée (aucun exécuteur F2 ou F3).
  (4) **Sous-catégorie d'un veto de lecture** (P5) : pour `texte_masque` et `ecriture_non_latine`, et pour `moins_de_3_mots` d'un texte récupéré
  sous un en-tête de la boutique, quand le texte lu a 3 mots au moins, la sous-catégorie vient du classifieur de sous-catégorie
  (`core/sous-categorie-codes.ts`, `motifADetaillerSiLisible`) ; le motif reste dans la décision. Seul le texte visible lu est transmis, jamais
  le texte masqué, et jamais pour un fil à masque sans place (règle de style, HTML trop long, invisibles : `masqueSansPlace`), ni au passage
  (`jobs/passage.ts`) ni au rattrapage (`scripts/rattraper-categories.ts`).
- **d. Définition de la pièce.** Toute partie `image/*` de plus de 30 Ko compte comme pièce, même `Content-Disposition: inline`. Seules
  sont ignorées les petites images référencées par `cid` dans le bloc de signature, ou dont l'empreinte a déjà été vue chez cet expéditeur.
  `connectors/gmail.ts:217-219` fait l'inverse aujourd'hui : une partie avec nom de fichier, `inline` et `image/*` n'est pas une pièce
  (`const enLigne = ...`), donc `hasAttachments` vaut faux pour une photo collée dans le corps. Changement de code à faire (§10, question 17) ;
  tant qu'il n'est pas fait, `CLOS` est désactivé (tout « Merci » va en exception), R2.2 et T4 restent en ombre ; T6 et le reste du flux 4 sont inchangés. Que iOS Mail et Outlook posent bien `inline` reste à confirmer sur un
  vrai envoi (§10, question 28).
- **e. Pièces rattachées, texte lu.** Sur la voie R2.2 (rattachement sans reclassification), les lectures déterministes tournent avant :
  marqueurs de résolution (R3), familles du §2.1, signaux de R8, n° autres que celui du dossier, marqueurs d'annulation (R9). Un seul résultat :
  la fiche s'ouvre en tête sur « texte à lire » avec les passages cités ; F2 et F3 restent bloqués jusqu'à une case cochée par l'humain ; tout
  autre n° ouvre une exception liée, urgente selon R9.

**R13. Identité, prénom, destinataire.**

- **a. Authenticité.** Pour un e-mail libre, « e-mail identique » (C7) vaut seulement si `Authentication-Results` porte `dmarc=pass` ou un
  DKIM aligné sur le domaine du `From` (question 21 mesurée le 2026-11-10 : l'en-tête de `mx.google.com` est présent sur 150 messages
  reçus sur 150, `dmarc=pass` sur 149 ; mise en œuvre `authentifieParGoogle`, `jobs/entree.ts` : premier en-tête seul, un seul résultat
  DMARC « pass » pour ce domaine ou son domaine organisationnel, chaîne entre guillemets suspecte refusée ; la voie DKIM seule n'est pas
  retenue, DMARC la couvre). Chaque message de l'unité doit être authentifié et venir du même demandeur, sinon l'identité n'est pas
  confirmée. Un `Reply-To` présent et différent du `From` rend l'identité non confirmée. Formulaire : l'alignement sur le `From` ne s'applique
  pas (son expéditeur est `shopify.com`, l'identité vient du `Reply-To`, qui est aussi le destinataire), mais le message lui-même doit être
  authentifié pour `shopify.com`. Toute réponse va à l'adresse qui a servi à confirmer l'identité, jamais à un `Reply-To` tiers.
- **b.** Un fil non authentifié ne gagne jamais l'élection de R11 e.
- **c. Corroboration.** Identité non confirmée (e-mail différent de celui de la commande) : exception, sauf corroboration indépendante, c'est-à-dire
  champ « Nom » ou signature égal au prénom ou à la raison sociale Shopify, ou domaine non webmail de l'expéditeur égal à celui de la
  commande. R6 porte aussi sur les commandes de l'expéditeur. Le n° saisi seul (un code postal peut être tapé dans le champ, les n° 15xxx à
  18xxx étant des codes postaux valides) ne prouve donc rien.
- **d. Prénom.** Le prénom Shopify n'est utilisé que si l'e-mail est identique et authentifié (voie 1 de C7) **et** s'il apparaît dans le texte
  replié, la signature ou le nom d'affichage du `From`. Sinon « Bonjour, ». Une raison sociale ou un mot commercial (institut, salon, beauté,
  studio, atelier, spa, onglerie, esthétique) donne aussi « Bonjour, ». Aucun repli sur le champ « Nom » (§4 bis.1).

**R14. Fraîcheur de l'état et preuve du transporteur.**

- **a. Relecture.** `GetShipments` renvoie les commandes changées depuis une date (`capacites-sav.md` §1), il ne lit pas une commande.
  « Lu dans la même exécution » veut donc dire : relire avec `dateFromUtc` = date de la commande moins un jour, filtrer sur `OrderNumber`,
  comparer à la base. Commande absente, ou état différent sans transition observée : exception « état non relu », aucune action. Le curseur
  repart avec un recouvrement de 24 h et un dédoublonnage des changements. Coût à mesurer : ≈ 62 expéditions par jour, soit ≈ 3 700 lignes pour
  60 jours. Sémantique de la date de modification : **[à vérifier, §10 question 25]**.
- **b. Immobile = preuve du transporteur.** La ligne C du §3.1 pour 55 ou 60 exige le dernier événement daté lu sur `TrackingUrl` (ou une source
  transporteur, `capacites-sav.md` §3) plus vieux que N. Un `StateCode` inchangé seul donne la ligne B (exception). F1 reste actif mais
  restreint : état 40 depuis `ShippingDate`, ou 55 et 60 avec cette preuve. N se calibre par `CarrierCode` et par état sur la distribution M1
  des durées 40, 55, 60, 90. La lecture de `TrackingUrl` par transporteur n'est pas sondée **[§10 question 26]** ; d'ici là, 55 et 60 vont en exception.
- **c.** Le signal `evenement_transporteur` (R8) et la ligne « `point_relais`, tout état » du §3.1 mènent à l'exception avant toute réclamation.

**R15. Opérations.**

- **a. Rebond de notre envoi.** Un rapport de non-remise (`multipart/report; report-type=delivery-status`, ou `mailer-daemon`) dont `References`
  ou le fil contient un `Message-ID` de notre journal crée une exception « adresse du client invalide », urgente si un ticket F1 est ouvert. La
  fiche indique l'e-mail de la commande quand l'identité est prouvée. Aucun renvoi automatique, aucune réponse au rebond.
- **b. Fermetures de Brow.X : plus un blocage des envois** (Brow.X, 2026-11-10, point 14 : les e-mails peuvent partir pendant les congés, les jours fériés et les ponts). La fermeture déclarée par Brow.X (fermetures annuelles, ponts, demi-journées) et les jours fériés français ne bloquent plus l'envoi au client : ni report ni A0 pour ces motifs, et les passages de 11 h et 16 h ont lieu aussi ces jours-là. Le calendrier versionné des fériés reste utilisé pour compter les jours ouvrés (tous les délais restent en jours ouvrés) et pour T1, qui reste interdit un jour non ouvré de Futurlog (aucun enlèvement, « aujourd'hui » serait faux ; calendrier de Futurlog, week-end et jours fériés français supposés **[à vérifier]**). Le week-end n'a pas été demandé : inchangé, aucun envoi, question ouverte (§10 question 33).
  Une réponse d'absence Gmail ne doit pas apparaître comme un message sortant inconnu à l'étape 2 : à tester avant toute activation (en-têtes
  `Auto-Submitted` et `X-Autoreply`, déjà lus par `connectors/gmail.ts:43`).
- **c. Débit.** Plafond **par passage**, dimensionné sur la distribution M1 (p99 du lundi et du lendemain de férié), et non 5 par heure ; la
  pause P se déclenche sur anomalie seulement (envois plus nombreux que les décisions éligibles, part d'un même modèle au-delà du seuil fixé en
  ombre), jamais sur le volume normal. Ordre de traitement par échéance : T1 d'abord, puis le reste. Plafonds horaire et journalier rendus
  cohérents. Les brouillons du mode (b) ne comptent pas dans le débit.
- **d. Battement de cœur.** Chaque passage attendu (11 h et 16 h, heure de Paris) inscrit son début et sa fin en base. Un contrôle
  indépendant du planificateur (moniteur externe ou second planificateur, §10 question 27) vérifie à 16 h 20 : passage absent ou non terminé,
  alerte à Simon et à Brow.X. Cette alerte déroge à « pas d'alerte hors passage » (§3.1, ligne « annulation, commande 1 »), qui ne vise que la
  création des exceptions. Un passage a une durée maximale, au-delà de laquelle il s'arrête et libère le verrou. Dans chaque passage, les
  lectures urgentes (R9) passent en premier. Raison : GitHub écrit que « the `schedule` event can be delayed during periods of high loads
  of GitHub Actions workflow runs » et que « some queued jobs may be dropped »
  ([documentation GitHub, événement `schedule`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)),
  et la planification proposée est GitHub Actions (`architecture.md` §5).

## 3. Table intention × état réel → route

### 3.1 Table de décision

Intention = celle sur laquelle A et B concordent. État de la commande : 1, 25, 30. État du colis : 40, 55, 60, 70, 90 ; 6 = annulée
(`capacites-sav.md` §1). « Colisé » = commande 30, colis avec `TrackingNumber`, `ShippingDate` vide, Shopify `UNFULFILLED`
(`flux-ou-est-mon-colis.md` §4, paramètres et ligne A2). « Suffisent » : les données seules fixent la route. « Contredisent » : la table corrige
l'intention. « Ne tranchent pas » : exception. « Exception » = fil `HUMAIN`, un membre de Brow.X répond.

| Intention | État réel | Route | Action | Données |
| --- | --- | --- | --- | --- |
| suivi (ou « où est ma commande ») | commande 1 ou 25, ou 30 sans aucun colis (un colis 35, lu 30, garde A2 ci-dessous) | cas A | modèle T10 `client-commande-en-preparation` (branché le 2026-11-15, ouvert le 2026-11-16, décision G1 ; envoi retenu par les réglages, §5.1) ; Shopify `UNFULFILLED` (sinon `etat_incoherent_futurlog_shopify`), commande créée il y a **au plus 1 jour ouvré** (`creeeIlYaJO`, date de création Shopify, jours ouvrés de `joursOuvresEntre`, fériés compris ; absente ou illisible : exception ; au-delà : `commande_en_preparation_en_retard`). **Arbitrage du 2026-11-16** (Simon : « tranche toi-même mais justifie ») : la préparation va de 21 h la veille à 15 h et l'enlèvement suit après 16 h (`capacites-sav.md`), donc une commande encore en 1, 25 ou 30 après plus d'un jour ouvré est une anomalie que l'équipe doit voir, et « très prochainement » y serait faux (seul dossier fermé de l'export : commande du lundi encore en préparation le samedi, 3 jours ouvrés avec le férié du 11 novembre) ; resserrement de la fenêtre R6 de 15 jours calendaires, qui n'est plus émise (`commande_en_preparation_trop_ancienne`). Commande ni incomplète ni en stock insuffisant (R10, `GetOrderErrors`), sinon `commande_en_preparation_incomplete` : **non lu aujourd'hui** (`commandeLue` pose `commandeIncomplete` à vrai, échec fermé), donc T10 ne sort pas en production tant que cette lecture n'existe pas ; identité par la voie 1, 2 ou 3 (T10 divulgue le n° ; la corroboration seule ne suffit pas), commande ni remboursée ni avec retour (règle générale, contrôlée avant) | suffisent |
| suivi | 30 colisé, âge maximal d'au plus 1 jour ouvré (note sous la table) | A2 | modèle `client-colisee-en-attente`, aucun ticket ; aucun marqueur d'annulation ou de modification (§2.1) ; envoi avant l'enlèvement (§4 bis.2, T1) | suffisent |
| suivi | 30 colisé, âge minimal de plus de 1 jour ouvré (note sous la table) | C | ticket Futurlog puis modèle `client-reclamation-en-cours` | suffisent |
| suivi | 40, 55 ou 60, mouvement récent | B | modèle T11 `client-colis-en-acheminement` (tranché le 2026-11-15, à confirmer par Brow.X), en ombre et en brouillon seulement. Mouvement récent : état 40 avec `ShippingDate` de moins de N = 2 jours ouvrés ; état 55 ou 60 (50 lu 55) dont le dernier changement d'état, daté par nos passages (`changementEtatDate`), a moins de 2 jours ouvrés (`immobileJO`) : un changement relevé par Futurlog vaut mouvement récent. La date est la première vue du nouvel état par nos passages (`etatDepuis`) : une borne basse de l'âge réel du changement, en retard d'au plus l'écart entre deux passages, davantage après des passages manqués ; T11 est un texte sans date promise, mais la mesure d'ombre doit lire ce flou. Un état 55 ou 60 sans changement daté (première vue) reste `historique_insuffisant` ou `mouvement_recent_cas_b`. Égal à N : `mouvement_recent_cas_b` (exception, inchangé) ; au-delà, la ligne C ne change pas. Tous les colis à 40, 55 ou 60 ; identité comme T10 ; `{lien_suivi}` conforme (§5.1), sinon `lien_suivi_absent` ou `lien_suivi_non_conforme` | suffisent |
| suivi | 40, 55 ou 60, immobile depuis plus de N = 2 jours ouvrés, établi côté transporteur pour 55 et 60 (R14 b) | C | ticket puis `client-reclamation-en-cours` | suffisent si historique daté **et preuve du transporteur** (55, 60 : dernier événement daté de `TrackingUrl` plus vieux que N, sinon ligne B, exception) ; au début, état 55, 60, 70 sans historique, ou 30 colisé sans passage antérieur : exception « historique insuffisant », jamais C par défaut ; état 40 : `ShippingDate` suffit |
| suivi, ou `point_relais` (A et B concordent) | 70 (Disponible au point de retrait) | `point_relais` | modèle T12 `client-colis-point-relais` (tranché le 2026-11-15, à confirmer par Brow.X), en ombre et en brouillon seulement : tous les colis à 70 ; identité comme T10 ; `{lien_suivi}` conforme. Pour cette seule route, la mention « point relais » de la cliente ne déclenche pas le signal `evenement_transporteur` (R8) ; les autres mots du signal et tout signal de A ou B bloquent toujours. Une cliente qui dit ne pas pouvoir retirer le colis (code absent, colis introuvable ou refusé, déplacement déjà fait) va en exception `retrait_en_difficulte` (2026-11-16). Un point relais hors état 70 garde `intention_point_relais_sans_flux` | suffisent |
| `point_relais` (A et B concordent) hors état 70, ou signal `evenement_transporteur` (R8) | tout état, sauf T12 (ligne précédente) | aucune | **Exception** : aucun modèle, jamais F1 ni T2 ni T1 | sans objet |
| suivi, sans déclaration de non-réception | 90 | ambigu (écrit avant livraison, ou livré et introuvable) | **Exception** | ne tranchent pas |
| suivi | 6, ou annulée dans Shopify | inutile | **Exception** | contredisent |
| livré non reçu | 90, un seul colis, `CarrierCode` connu | flux 4 | e-mail B (`client-livre-non-recu-verifications`) avec l'attestation choisie par code transporteur (`flux-livre-non-recu.md` §5), hors Mondial Relay (ligne suivante) ; pour `DPD_` et `DPC_`, **exception** `attestation_dpd_incomplete` tant que le formulaire DPD est incomplet (point 16 sans réponse, §10 question 38) ; aucun des signaux `colis_recu_sans_contenu`, `verifications_deja_faites`, `autre_commande` (R8) ; commande dans la fenêtre d'âge (R5, R6) | suffisent |
| livré non reçu | 90, un seul colis, `CarrierCode` Mondial Relay (préfixe `MRE`, par exemple `MRE_24R`) | aucune | **Exception**, motif `livre_non_recu_mondial_relay` : T7 n'est pas envoyé. Brow.X ne veut pas de version point relais ; un ticket Futurlog doit ouvrir une réclamation auprès de Mondial Relay (Brow.X, 2026-11-10, point 10). Cas humain **décidé** (point 9, Simon, 2026-11-10 : le livré non reçu, Mondial Relay compris, reste à l'équipe, le ticket demandant date de livraison et signature) | suffisent (le `CarrierCode` fixe la route) |
| livré non reçu | 90, plusieurs colis ou code inconnu | flux 4 bloqué | `A_VERIFIER`, exception | ne tranchent pas |
| livré non reçu | 40, 55 ou 60 | état Futurlog possiblement en retard sur la page du transporteur | report d'un passage avec relecture de `GetShipments`, puis **Exception** « état en retard possible ». Jamais de conversion en `suivi_colis`, jamais F1, jamais T2 sur une déclaration explicite de livraison | ne tranchent pas : l'état vient d'une interrogation par date de modification (`capacites-sav.md` §1) |
| livré non reçu | commande 1, 25 ou 30 | probablement une autre commande | **Exception** | contredisent |
| livré non reçu | 70 ; 6 | `point_relais` ; aucune | **Exception** | contredisent |
| rétractation | 90 (tous les colis), aucun retour, remboursement ni annulation | flux 2 | modèle `client-retractation-retour` avec n°, aux conditions de §5.3 (T3) ; aucun signal bloquant de R8 (`defaut`, `sante`, `retour_deja_poste`, `parcours_deja_tente`, `colis_recu_sans_contenu`, `autre_commande`, article hors commande) | suffisent |
| rétractation | 40, 55, 60 ou 70 | colis non reçu ou non retiré (point relais compris) : l'option utile est le refus ou le non-retrait (`capacites-sav.md` §2) | **Exception** : aucun modèle « refus ou non-retrait du colis » (politique reçue le 2026-11-10, modèle toujours manquant : §9, §10 question 12) ; alignée sur l'annulation d'un colis à 70 (exception). T3 parle de « 14 jours à compter de la réception » et de frais à la charge du client, faux pour un colis non retiré, et un retour expéditeur pourrait doubler le retour | contredisent |
| rétractation | retour, remboursement ou annulation déjà présent | aucune | **Exception**, aucun envoi | contredisent |
| rétractation | commande 1 ou 25 ; 30 colisé | annulation ; annulation « trop tard » | **Exception** (urgente pour la commande 1, comme la ligne « annulation » ci-dessous) : aucun modèle « trop tard » (`flux-retractation.md` §4 envoie déjà « pas encore expédiée » en exceptions) | contredisent |
| annulation | commande 1 | annulation directe par Brow.X | **Exception urgente** : signalée au passage, en tête du récapitulatif (pas d'alerte hors passage). Futurlog prépare de 21 h la veille à 15 h ; le passage de 16 h est le dernier à pouvoir annuler directement (`architecture.md` §5, « Cas urgents ») | suffisent |
| annulation | 25 ou 30 non colisé | ticket Futurlog d'annulation | **Exception urgente** (R9) : aucun modèle d'annulation | ne tranchent pas : « préparée » sans colisage est peut-être invisible (`capacites-sav.md`, ligne « Annulation ») |
| annulation ou modification | 30 colisé depuis **au plus 1 jour ouvré** (âge maximal, note « Âge du colisage »), ou 40, 55, 60 en route avec un mouvement récent daté ; tous les colis à 30, 40, 55 ou 60 | « trop tard » | modèle T13 `client-commande-trop-avancee` (branché le 2026-11-16, décision G1 ; envoi retenu par les réglages du flux 1, §5.1). **Arbitrage du 2026-11-16** (Simon : « tranche toi-même mais justifie ») : le texte « commande trop avancée » n'est vrai qu'à ces états (règle d'annulation de Brow.X du 2026-10-29, `capacites-sav.md`) ; une liste unique (`ETATS_COLIS_TROP_TARD`) sert au candidat et à la ligne. Conditions, dans l'ordre : ni retour ni remboursement (`commande_deja_traitee`) ; colis absents ou à un autre état : `etats_colis_non_homogenes` ; colisé avec Shopify autre que `UNFULFILLED` : `etat_incoherent_futurlog_shopify` (C9) ; changement d'adresse ou de point relais : `changement_adresse_ou_relais` (ligne suivante) ; colisé depuis plus d'un jour ouvré (âge minimal) ou en route immobile depuis plus de N = 2 jours ouvrés : `trop_tard_colis_immobile` (une réclamation est à faire, ligne C : l'équipe répond) ; âge du colisage incertain : `historique_colisage_insuffisant` ; en route sans `immobileJO`, ou 55 et 60 sans changement d'état daté : `historique_insuffisant` ; identité par la voie 1, 2 ou 3 (T13 divulgue le n° ; corroboration seule : `identite_non_confirmee`). Tous les signaux de R8 bloquent ; la famille `annulMod` est propre à ces deux intentions (§2.1) | suffisent |
| annulation ou modification | changement d'adresse ou de point relais (`adresse`, `address`, `relais`, `locker`, `rediriger`…, lexique `ADRESSE_OU_RELAIS` de `core/route.ts`), à un état du « trop tard » | aucune | **Exception** `changement_adresse_ou_relais` : aucun modèle ne répond à un changement d'adresse, et « trop tard » serait faux quand le transporteur peut rediriger. Jamais « code postal » dans ce lexique : la cliente le cite pour prouver son identité (voie 2). « Point relais » lève aussi le signal `evenement_transporteur`. **Revue du lot 5 (2026-11-16)** : une modification n'est un T13 que sur un marqueur positif de changement de contenu (`CONTENU_MODIFIE` : ajout, rajout, article, produit, quantité, teinte, couleur, et leurs équivalents anglais) et sans mot du lieu ou de l'envoi (`LIEU_OU_ENVOI` : livr…, lieu, chez, ailleurs, envoy…, expédi…, deliver…, ship, send) ; sinon **exception** `intention_modification_sans_flux` (« faire livrer chez ma mère », « livrer à mon travail », « changer le lieu de livraison » : changement d'adresse sans le mot, l'équipe peut encore rediriger). Fermer plutôt qu'énumérer : une tournure inconnue va à l'équipe. Jamais « retirer » seul (il dit aussi retirer un colis). L'annulation n'exige aucun marqueur | sans objet |
| annulation | 70 | colis non retiré : il revient à Brow.X, puis remboursement | **Exception** (`intention_annulation_sans_flux`) : « trop tard » serait faux, le colis non retiré revient ; aucun modèle (T17 sans code, §5.1) | contredisent |
| annulation | 90 | colis livré : le texte décrit une annulation, pas une rétractation | **Exception**, aucune conversion en rétractation. T3 part seulement si A et B concordent eux-mêmes sur `retractation` (une annulation devenue T3 contredit un client qui ne l'a pas reçu) | ne tranchent pas |
| annulation | 6 ou annulée Shopify | déjà annulée | **Exception** sans action | suffisent |
| modification | commande 1 | ticket Futurlog (politique non écrite) | **Exception urgente** (R9) | suffisent |
| modification | 25 ou 30 non colisé | ticket Futurlog (aucune méthode de modification, `capacites-sav.md` §2) | **Exception urgente** (R9), `intention_modification_sans_flux` : la commande peut encore changer, « trop tard » serait faux | suffisent |
| modification | 30 colisé, 40, 55, 60 | « trop tard » | ligne « annulation ou modification » ci-dessus (T13) | suffisent |
| modification | 70 ou 90 | colis non retiré ou livré | **Exception** `intention_modification_sans_flux` : aucun modèle | contredisent |
| erreur de préparation | 90 (tous les colis), `ParcelLines` (somme des colis) ≠ `OrderLines` | flux 3 | e-mail n° 1 (`client-erreur-produit-justificatifs`) sans pièce jointe du client ; avec pièces : dossier humain. Écart `ParcelLines` / `OrderLines` signalé dans la fiche. Jamais en présence d'un marqueur d'auto-erreur (§2.1), ni si R10 n'est pas satisfaite (commande complète) ; sous-types `article_en_trop` et `colis_vide` : exception | ne tranchent pas tant que la question 19 est ouverte (R10) ; ensuite, suffisent quand A et B concordent sur cette intention |
| erreur de préparation | 90, `ParcelLines` = `OrderLines` | « mauvais produit reçu » compatible avec une erreur du client | flux 3 (e-mail n° 1) seulement si A et B concordent sur `erreur_preparation` sans veto d'auto-erreur (`flux-erreur-produit.md` §2), sinon **Exception**. `ParcelLines` enregistre ce qui devait être prélevé, pas ce qui est parti : l'égalité ne prouve pas l'absence d'erreur de préparation | ne tranchent pas |
| erreur de préparation | 40, 55, 60 ou 70 | état possiblement en retard | reporter d'un passage, puis exception | ne tranchent pas |
| erreur de préparation | commande 1, 25 ou 30 | probablement une autre commande | **Exception** | contredisent |
| produit défectueux | 90 (tous les colis), dommage visible lu en français, aucune décision demandée | demande de photos avant toute décision | modèle T16 `client-produit-defectueux-photos` (brouillon F.1 validé par G1 ; branché le 2026-11-16, lot 6 ; envoi retenu par `mode_produit_defectueux`, §5.1). **Arbitrages du 2026-11-16** (Simon : « tranche toi-même mais justifie ») : la branche passe **après** les vetos (avant, `produit_defectueux` sortait avant eux : un défaut avec une allergie sortait `intention_produit_defectueux_sans_flux`, il sort désormais `veto_sante`, urgent) ; la famille `defaut` est propre à cette intention (§2.1), le signal `defaut` ne la bloque pas, tous les autres signaux de R8 si (`BLOQUE_PAR.T16`) ; R5 et R6 lisent une commande livrée dans la fenêtre (`plausible`, 90). Conditions, dans l'ordre : objet en réponse (`Re:`…) hors notification de la boutique : `conversation_en_cours` (l'équipe a déjà échangé) ; un remboursement, retour, échange ou annulation demandé (`autreIntentionProuvee`) ou la catégorie « Retour / Remboursement » : `defaut_decision_demandee` (une décision que l'équipe prend, toujours) ; aucun dommage visible, ou un défaut fonctionnel (sous-listes du §2.1, lecture propre à T16 de la revue du lot 6 : « ouvert », « rien », « aucun », emballage, `T16_BLOQUANTS`) : `defaut_non_visible` (T16 demande « une photo sur laquelle le défaut est visible » : pour une pompe ou un produit qui ne prend pas, l'équipe donne d'abord un conseil ; un défaut écrit dans une autre langue n'est pas découpé et reste à l'équipe) ; état autre que 90, colis absents ou pas tous à 90 : `produit_defectueux_non_livre` ; remboursement, retour ou article remboursé : `commande_deja_traitee` (revue du lot 6 : l'exécuteur relit ces faits à l'envoi, Shopify et suivi Futurlog, et annule en `commande_deja_traitee` ou `etat_change` ; une décision du vendredi exécutée le lundi ne demande jamais de photos sur une commande remboursée entre-temps) ; écart `ParcelLines` / `OrderLines` : `ecart_parcel_lines_autre_intention` ; identité par la voie 1, 2 ou 3 (T16 divulgue le n° ; corroboration seule : `identite_non_confirmee`). Aucun contrôle des articles cités : T16 ne nomme aucun produit et la comparaison de chaînes refuserait des cas justes ; le risque d'une mauvaise commande est tenu par R6, le signal `autre_commande`, l'identité et l'état 90. T16 est une demande : jamais après T9 (`NATURE_APRES_T9`, C11, `seconde_demande`). Les photos qui répondent à T16 vont à l'équipe (`photos_produit_recues`, R2.2), aucune décision automatique ne suit. Écart à signaler à Brow.X : T16 demande « une courte description du problème » que la cliente a souvent déjà donnée | suffisent |
| produit défectueux | autre cas (sans n°, défaut non visible, décision demandée, pas livrée, signal, identité) | aucune | **Exception** (motif de la condition) ; prioritaire si le signal ou la famille `sante` est présent (R8, §2.1) | sans objet |
| `suivi_retour` (nouvelle intention : retour déjà posté, remboursement attendu) | tout | aucune | **Exception** : aucun modèle, jamais T3 ; la fiche affiche l'état de `GetReturns` (fenêtre de lecture d'au moins 60 jours **[à vérifier]**) | sans objet |
| facture | identité confirmée | aucune | **Exception** (`intention_facture_sans_flux`). T14 n'est pas branché (lot 5, 2026-11-16) : son texte annonce la facture en pièce jointe, et aucune source du PDF n'est connue (Simple Invoice non vérifié, `capacites-sav.md` §2) ; sans pièce, le message serait faux. Un T14 futur devra exclure les demandes de correction (TVA, raison sociale, adresse de facturation) : renvoyer la même facture n'y répond pas | suffisent |
| `sans_demande` (merci, accusé) | tout | aucune | silence, fil `CLOS`, seulement si tous les messages non répondus sont `sans_demande` ou des formules de clôture, sans pièce jointe ni veto (R1, R2), et après un message sortant de notre part (R12 b) ; sinon exception | sans objet |
| autre SAV, question produit déclarée | formulaire, catégorie « Question sur un produit » (libellé français), aucun n° (fort, faible ou non ancré), aucune famille du §2.1, aucun signal ni sous-type, expéditeur authentifié, premier message du fil (`NOUVEAU`, aucun envoi) | réponse d'attente | modèle T15 `client-question-produit` sans prénom (« Bonjour, »), branché le 2026-11-16 (décision G1) ; envoi retenu par `mode_question_produit` (§5.1). **Arbitrage du 2026-11-16** : `autre_sav` couvre aussi le paiement, le remboursement et les réclamations, pour lesquels « merci pour l'intérêt » serait faux ; seule la catégorie, déclarée par la cliente, désigne une question produit (la sous-catégorie de l'IA est une étiquette de vue, jamais lue par le routeur) ; l'authentification évite de répondre à une adresse usurpée. Le modèle dit « notre équipe reviendra vers vous » : après l'envoi, une exception `reponse_attente_suite_equipe` laisse la demande à l'équipe, qui répond depuis l'application (`MESSAGES_ATTENTE`, §5.1). Limite : T15 répond en français à une question posée dans une autre langue (politique du 2026-11-10) ; un libellé de catégorie traduit ne l'ouvre pas | suffisent |
| hors périmètre, partenariat déclaré | formulaire, catégorie « Partenariat / Collaboration » (libellé français), message qui parle d'un partenariat sans autre demande (revue du lot 6, `partenariatEcrit`), A = B `hors_perimetre`, aucune famille du §2.1 ni signal ni sous-type, expéditeur authentifié sans Reply-To différent, aucun mot de démarchage, aucun n° (retenu, faible, de la base ou non ancré), premier message du fil (`NOUVEAU`, aucun envoi), objet sans préfixe de réponse | réponse d'attente | modèle T18 `client-partenariat-attente` sans prénom (« Bonjour, »), branché le 2026-11-16 (lot 6, décision G1) ; envoi retenu par `mode_partenariat` (§5.1). **Arbitrages du 2026-11-16** : (1) le critère est la catégorie déclarée par l'expéditrice, comme T15 ; aucun sous-type « partenariat » n'est ajouté aux prompts A et B (l'évaluation `eval/classify-run.ts` appelle l'API avec la clé, hors de portée de ce lot, et changer `SYSTEME_A` et `SYSTEME_B` déplacerait toutes les lectures sans mesure) : **un e-mail de partenariat reste à l'équipe** tant qu'un sous-type n'est pas mesuré par une évaluation ; (2) la branche passe après les vetos des familles et des signaux (tous bloquent, `BLOQUE_PAR.T18`) et **avant** la sortie `numero_absent` ; (3) **revue du lot 6** : la catégorie n'est qu'une déclaration ; le message, sans la ligne « Commande : » du formulaire (champ n° obligatoire, souvent rempli par « partenariat »), doit porter un mot de partenariat (`PARTENARIAT_ECRIT` : collaboration, collaborer, partenariat, partenaire, ambassadrice, influence, créatrice de contenu, UGC, partnership, content creator) et aucun mot d'une autre demande (`PAS_UN_PARTENARIAT` : formation, inscription, en gros, tarif, prix pro, compte pro, candidature, CV, stage, alternance, emploi, recrutement, « un poste », training, job) ; sinon l'exception d'avant le lot, `intention_hors_perimetre_sans_flux` (la formation reste à l'équipe, section G) ; (4) conditions, dans l'ordre : objet en réponse hors notification : `conversation_en_cours` ; expéditeur non authentifié ou Reply-To différent : `partenariat_expediteur_non_verifie` (jamais une réponse à une adresse usurpée) ; lexique `DEMARCHAGE` (distribut…, référenc…, revend…, grossiste, prestataire, devis, agence… seul depuis la revue du lot 6, « notre société », « nos services », « tarif partenaire », distributor, wholesale, reseller, agency) : `demarchage_commercial` (une offre de vente n'est pas la proposition à laquelle T18 répond) ; un n° : `partenariat_avec_commande` ; fil déjà répondu : `conversation_en_cours`. Le modèle dit « nous revenons vers vous si elle correspond à nos projets » : après l'envoi, l'exception `reponse_attente_suite_equipe` laisse la demande à l'équipe (`MESSAGES_ATTENTE`, §5.1) | suffisent |
| autre SAV (hors ligne « question produit »), hors périmètre (hors ligne précédente), partenariat par e-mail | tout | aucune | **Exception** (`intention_autre_sav_sans_flux`, `intention_hors_perimetre_sans_flux`) ; prospection : aucune réponse | sans objet |

**Règle générale.** Une intention sans ligne dans cette table, ou un état sans ligne pour une intention : exception. **Commande déjà traitée** : pour la ligne C et pour tout F1, une commande remboursée en totalité ou en partie (Shopify `refunds`, `displayFinancialStatus`), ou avec une commande de remplacement, ou avec un autre cas enregistré (R11 f), va en exception.

**Les données ne choisissent jamais l'intention** (R7). Un écart `ParcelLines` / `OrderLines` confirme `erreur_preparation` seulement quand A et
B concordent déjà sur cette intention ; il est alors signalé dans la fiche. Écart avec une autre intention concordante (rétractation,
suivi) : exception, l'écart est mentionné dans la fiche, aucun T4 (exemple : une extension volume retournée, la colle partie à part).
À vérifier avec Futurlog : un colis partiel légitime est-il possible (`GetShipments` des commandes « incomplètes », `capacites-sav.md` §1) ? Question bloquante pour T4 (R10, §5.1).

**Plusieurs colis.** L'état de la commande est l'**état minimal** de ses colis. `ParcelLines` est la somme de tous les colis ; l'erreur de
préparation n'est prouvée que si tous les colis sont à 90 et que cette somme diffère de `OrderLines`. Un colis non livré (90 et 55) :
ligne « erreur de préparation, 40 à 70 », report puis exception. Portée de `ParcelLines` (par colis ou par commande) : **[à vérifier]**
sur les 2 commandes à plusieurs colis relevées (`flux-livre-non-recu.md` §2). **C8** : un seul colis, sauf T6 et X (aucune donnée
de colis) et T3, qui exige que tous les colis soient à 90. Cette liste est fermée.

**Âge du colisage.** L'API ne donne pas la date de colisage (`capacites-sav.md` §6, paragraphe « Référence `GetStates` ») et le changement est daté « au passage qui le voit »
(`architecture.md:63`). A2 utilise l'**âge maximal possible** : maintenant moins l'heure du dernier passage réussi qui a lu la commande
dans un état antérieur (1, 25 ou 30 non colisé). C utilise l'**âge minimal** : maintenant moins l'heure du premier passage qui l'a vue
colisée. Entre les deux, ou colisé vu pour la première fois (mise en service, passage manqué, pause de Futurlog comme la période
`E_METHOD_NOT_ALLOWED` du 2026-10-30 au 2026-11-05) : exception « historique insuffisant », jamais A2, jamais C par défaut.
**Borne par la création (2026-11-13).** Une commande ne peut pas être colisée avant d'être créée : l'âge maximal est aussi borné par les jours ouvrés écoulés depuis la création Shopify (`min(borne, âge observé)`), y compris à la première vue ou après un passage manqué. Une commande créée il y a plus d'un jour ouvré reste en exception ; une date de création illisible laisse l'âge inconnu.

### 3.2 Compatibilité catégorie du formulaire × intention

| Catégorie | Intentions compatibles | Si A = B hors de cet ensemble |
| --- | --- | --- |
| Livraison / Suivi de colis (32) | `suivi_colis`, `livre_non_recu`, `point_relais`, `annulation`, `modification` | exception |
| Produit manquant ou erreur de commande (19) | `erreur_preparation`, `retractation`, `produit_defectueux`, `annulation` | exception |
| Retour / Remboursement (4) | `retractation`, `suivi_retour`, `produit_defectueux`, `erreur_preparation`, `annulation` | exception |
| Partenariat / Collaboration (5) | `hors_perimetre` | exception |
| Autre demande (20), Question sur un produit (14) | toutes | sans objet (catégorie neutre) |
| Absente (56) | toutes | sans objet |

La catégorie est un a priori, jamais une vérité. Effectifs : `formulaire-contact.md` (150 formulaires sur 90 jours).

## 4. Information manquante et cas non prouvés

Règle unique : si l'information manque, on la demande seulement par un modèle Brow.X qui existe pour ce cas exact. Sinon exception.
Aucun menu, aucune liste de choix, aucune question générée.

**Demande de précision T9 (décisions de Simon, 2026-11-06 et 2026-11-10).** Elle part quand le message n'est pas clair, et depuis le point 9 dès que le service n'est pas sûr de la route (point 7). Un n° absent, nécessaire à la route hors flux 4, empêche de trancher : T9 le demande (variante `numero_commande`, §10 n° 30 close). Si le modèle tranche avec
certitude, aucune question : « si le modèle arrive à trancher et qu'il est sûr, pas besoin de précision » (Simon). Un message clair dont l'intention n'a pas de flux n'est **pas** « pas sûr » : il va à l'humain faute de modèle, jamais en T9.

1. Déclencheur : A et B déclarent tous deux `precision_requise` (§2, étape 4). Leurs intentions peuvent différer :
   c'est justement le cas d'un message pas clair, sauf si l'une est `livre_non_recu` (exception `divergence_livre_non_recu`, point 2), `erreur_preparation` ou `produit_defectueux` (exception `divergence_non_joignable`, point 2). Deux manques différents : doute du point 7 (revue du 2026-11-10), T9 variante `objet_de_la_demande` (modèle unique, point 3) seulement si une lecture est joignable après T9, sinon exception `manques_differents`. Un seul des deux : doute du point 7.
2. Depuis le 2026-11-10, deux intentions possibles sur un message clair sont un doute du point 7 : T9 si l'une des deux est joignable après T9, exception sinon (arbitrage 15 renversé). Si A ou B lit `livre_non_recu` dans une divergence d'intention, quels que soient les manques déclarés (ou A = B `livre_non_recu` avec des sous-types lus différents), exception `divergence_livre_non_recu` : le livré non reçu reste à l'équipe (liste du point 9), T6 et T7 étant interdits après T9 (C11). Plus largement, une divergence d'intention ne mène à T9 que si chaque lecture est joignable après T9 ou sans flux, `produit_defectueux` excepté (`SANS_FLUX_ADMIS_T9`, `core/route.ts`) : une lecture `erreur_preparation` (T4 interdit après T9) ou `produit_defectueux` donne l'exception `divergence_non_joignable`, avec ou sans manque déclaré (revue du 2026-11-10).
3. Forme : une question ouverte écrite par Brow.X, un modèle unique `client-demande-precision` (Brow.X, 2026-11-10, point 2) qui demande au client de préciser sa demande et d'indiquer « le produit concerné ou votre numéro de commande, si nécessaire ». Le manque (`objet_de_la_demande`, `produit_concerne`, `numero_commande`) reste une donnée interne du routage : il décide si T9 part, pas le texte. Dans ce document, « variante » désigne ce manque enregistré, jamais un texte distinct. Jamais de choix à cocher ni de liste d'options.
4. Une seule T9 par fil, jamais après un autre modèle, jamais dans un fil `HUMAIN`, jamais de question fermée. Bloquée par une menace, la santé (contrôlée en tête, motif `veto_sante`), une consigne à
   l'IA, une pièce jointe, un signal de R8, un sous-type de R8 porté par A ou par B (`portail_en_echec`, `article_en_trop`, `colis_vide` : exception `sous_type_X`, même si un seul des deux le porte), une demande de remboursement sans retour du produit lu en rétractation (exception `remboursement_demande`, lot 2, 2026-11-16 : voir plus bas) ou un veto du §2.1, sauf l'auto-erreur seule et la non-réception seule sans « livré », que la reprise peut lever quand l'intention concordante est `suivi_colis` ou `retractation` (point 7 ; détail : §5.3, T9) : ces cas vont à l'humain sans question. Jamais pour demander un n° que le message donne : un manque `numero_commande` (déclaré par A, par B ou les deux, ou doute `numero_absent`) avec un n° retenu donne l'exception `precision_numero_deja_donne` (§4 bis.1, « Information déjà donnée ») ; de même sans n° retenu quand un n° de ce demandeur est connu en base (R4, règle `R4, §4 bis.1`). Bloquée aussi
   par l'urgence, qui prime sur la précision : marqueur d'annulation ou de modification dans l'unité classée ; A ou B proposant annulation,
   modification ou retractation avec un indice temporel (« ce matin », « tout à l'heure », « hier ») ; commande du demandeur à l'état 1, 25 ou
   30 non colisé lue par R9 (même seuil que R9) (la lecture d'urgence, seule, tourne pour tout candidat T9 avant la décision). Dans ces cas : exception, urgente selon R9,
   jamais T9.
   **Remboursement (lot 2, 2026-11-16).** Un message qui contient `rembours*` (ou, en en, es, it, de, la clé `remboursement` des lexiques
   bloquants : « refund », « reembolso », « rimborso », « erstatten »…) donne l'exception `remboursement_demande`, jamais T9, pour toute
   T9 (deux manques, doute du point 7, n° absent), sauf un retour du produit lu en rétractation : un verbe de retour (`retourn*`,
   `renvoy*`, `echang*`, `retractation*`, ou la clé `retour` étrangère) **et** une lecture `retractation` de A ou de B. Revue du lot 2
   (2026-11-16) : les autres preuves du §5.3 T3 (« plus besoin », « ne convient pas », « veux plus », « je me suis trompée ») disent un
   choix, pas un retour, et ne lèvent plus la garde ; une réexpédition (« me renvoyer », « me le renvoyer », « renvoyez-moi », « renvoyer
   un colis »), « je suis retournée à » et « notre échange » non plus (présents dans le message, ils retirent l'exemption). La clé `retour`
   étrangère ne compte que dans la langue détectée du message (« Envoyé depuis Return Mail » n'est pas un retour) ; en italien, « reso »
   seulement nominal (« il reso », « fare reso »), jamais le participe (« mi è stato reso impossibile »). Sans lecture
   `retractation`, la reprise mènerait à T10, T11 ou T12, une réponse de suivi à une demande de remboursement. Raison : la règle de Simon du
   2026-11-06 met le remboursement dans la liste du point 9 (« sauf les demandes de remboursement »), qui reste à l'équipe ; avant ce lot,
   « je souhaiterais être remboursée des frais de livraison express » lu `retractation` par A et `autre_sav` par B recevait T9. Exemption du
   retour : « je souhaiterais retourner le coffret et être remboursée » sans n° garde la T9 `numero_commande` d'une rétractation, dont la
   reprise aboutit à T3. Ordre : après la santé (toujours en tête, `veto_sante` urgente) et les vetos, avant le n° non ancré et l'urgence ;
   `exception()` recalcule l'urgence R9 pour le candidat T9 (une commande à l'état 1, 25 ou 30 non colisée la rend urgente, comme
   `urgence_prime_sur_precision`). Lecture lexicale sans négation : « je ne veux pas de remboursement » part aussi à l'équipe (perte
   d'automatisation, jamais une mauvaise réponse). En allemand, « erstatten », « Rückerstattung » et « Geld zurück » sont déjà le signal
   `retour_deja_poste` : `veto_t9` sort avant cette garde. Hors de T9, un « remboursez-moi les frais de port » lu A = B `retractation` avec
   un n° part encore en T3 (`tasks/todo.md`, défaut 2, hors lot).
5. Réponse du client : dérogation bornée de R1 (état `EN_ATTENTE_PRECISION`), l'unité classée devient le message d'origine plus la réponse,
   reclassée par A et B. Route concordante et claire : reprise à l'étape 6. Toujours pas clair, ou divergence : exception. Jamais de seconde
   demande. Les cas « Merci » seul et n° seul sont réglés par R3.
6. Mise en service par l'ombre (§8.2) : le service note qu'il aurait demandé, sans rien envoyer, et on compare avec ce que l'équipe a
   fait. Référence M1 : l'équipe demande une précision dans 20 % des fils (135 sur 676, repérage par mots-clés).
7. **T9 dès que le service n'est pas sûr** (Simon, 2026-11-06, appliquée le 2026-11-10 sans attendre l'appel du point 9 : « commence a faire avec ce qu'on a mis dans la liste en cas de changement on modifiera le système »). Un doute mène à T9 seulement si la reprise peut aboutir : après T9, C11 interdit T4, T6 et T7, donc seules `suivi_colis` et `retractation` restent joignables (`JOIGNABLES_APRES_T9`, `core/route.ts`), et seules leurs familles propres du §2.1 (auto-erreur, non-réception) peuvent être levées par la réponse, puisque l'unité reclassée contient le message d'origine (point 5). Doutes retenus (table du §4.1, classe a) : aucune lecture `livre_non_recu` en divergence, aucune lecture `erreur_preparation` ni `produit_defectueux` face à une autre intention (`divergence_non_joignable`) ni quand A = B la retiennent (`t9_reprise_impossible`), et A et B divergent sur l'intention ou le sous-type lu, ou un seul déclare un manque, l'une des deux lectures étant joignable ; deux manques différents, avec une lecture joignable ; catégorie du formulaire incompatible avec une intention joignable (un libellé hors du jeu fermé reste l'exception `categorie_inconnue`, doute ou non) ; n° absent pour `suivi_colis` ou `retractation` ; veto d'auto-erreur ou de non-réception sans « livré », seul, l'intention concordante étant `suivi_colis` ou `retractation`. Variante : le manque déclaré s'il est unique, `numero_commande` pour un n° absent, sinon `objet_de_la_demande`. Le doute ne fixe aucune route : il passe par les contrôles du point 4, dans l'ordre du code (catégorie inconnue, n°, doublon et relance de l'étape 6 bis, n° introuvable, n° déjà donné, seconde T9, premier envoi, santé, sous-types de R8 lus chez A et chez B, vetos et signaux, remboursement sans retour du produit lu en rétractation (`remboursement_demande`, lot 2), n° non ancré, urgence, puis lecture ni joignable ni sans flux admise, `t9_reprise_impossible`). **Ce changement porte sur la décision mesurée, pas sur les envois** : T9 est ouverte au routeur depuis le 2026-11-16 (lot 3, décision G1, `MESSAGES_BLOQUES` vide) et reste en ombre par `mode_precision` et `envoi_actif` jusqu'à la lecture du critère du §8.2.
   **Arbitrages du lot 2 (2026-11-16, section G point 7 de `propositions-brow-x.md` : tranchés et justifiés, aucune règle desserrée).**
   (1) Remboursement sans retour du produit lu en rétractation : jamais T9 (point 4 ; règle du 2026-11-06 ; l'exemption du retour garde la T9 n° d'une
   rétractation, dont la reprise aboutit à T3). (2) Divergence A ≠ B sur un message clair : T9 reste la règle si une lecture est joignable
   et que toutes les gardes passent ; la décision du point 9 n'est pas rouverte, seule la liste du point 9 est appliquée plus strictement.
   (3) `point_relais` et `facture` ne deviennent pas joignables après T9 : un point relais déclenche `evenement_transporteur` puis `veto_t9`,
   et une auto-erreur sur une facture ne se répare pas en renvoyant la facture ; `facture` n'entrera dans `JOIGNABLES_APRES_T9` qu'avec un
   T14 branché, et le veto levable de la branche des familles reste limité à `suivi_colis` et `retractation`. (4) `autre_sav` et
   `hors_perimetre` restent admis sans être joignables : les rendre joignables ferait suivre T9 d'une réponse d'attente, deux messages
   automatiques sans contenu. (5) `annulation` et `modification` : jamais T9 (`urgence_prime_sur_precision` reste ; un remboursement lu
   `annulation` sort en `remboursement_demande`, avec la même urgence R9). (6) `mixed`, `preuve_invalide`, `divergence_numero_ab` : jamais
   T9 (rien à préciser, ou sortie incohérente). (7) Divergence `livre_non_recu` / `suivi_colis` : pas de T9 ; un arbitrage par l'état réel
   de la commande serait une autre règle, hors de cette série.

| Situation | Action | Source du modèle |
| --- | --- | --- |
| `livre_non_recu` sans n° de commande dans le message, l'objet, le fil ni le champ, **aucun n° probable non ancré (extracteur large, R5) et aucun n° connu de ce demandeur sur 60 jours (R4)** | e-mail A, une seule fois par fil, état `EN_ATTENTE_NUMERO_COMMANDE` | `client-livre-non-recu-numero` (parle de « non-réception » : flux 4 seulement) |
| `retractation`, n° présent, identité non confirmée | exception, sauf corroboration indépendante de l'identité (R13 c). Avec corroboration : lecture de l'état sans rien divulguer. 90, aucun retour ni remboursement, R6 passée (commandes de l'expéditeur comprises) : variante sans n° (le n° n'est pas répété). Tout autre cas (état 1, 25, 30 colisé, 40 à 70, retour ou remboursement existant, concurrente) : exception, **urgente** pour l'état 1 | `client-retractation-retour`, section « Variante sans n° de commande » |
| `retractation` sans n° ou sans commande lisible | **jamais la variante sans n°** : sans état lu, aucune ligne du §3.1 ne peut s'appliquer. Si un blocage d'urgence du point 4 s'applique (marqueur d'annulation ou de modification ; A ou B proposant annulation, modification ou retractation avec « ce matin », « tout à l'heure », « hier » ; commande à l'état 1, 25 ou 30 non colisé lue par R9) : **exception urgente** (R9), fiche « annulation urgente possible » (cas de r002). Sans aucun de ces indices : T9 variante `numero_commande` (ligne « n° absent, autre intention que le flux 4 ») | T9 ou sans objet |
| n° fourni mais introuvable, ou deux n° différents | exception ; jamais d'e-mail A ni de seconde demande | sans objet |
| n° absent, autre intention que le flux 4 | T9, variante `numero_commande`, si A et B déclarent ce manque, ou, depuis le point 9, si l'intention concordante est `suivi_colis` ou `retractation` (point 7), et qu'aucun blocage du point 4 ne s'applique ; sinon exception (`erreur_preparation` : T4 interdit après T9, C11). T6 prime dès que A et B retiennent `livre_non_recu` (un seul des deux : exception). L'e-mail A ne peut pas servir (il parle de non-réception) | T9, modèle unique `client-demande-precision` (Brow.X, 2026-11-10) |
| Message pas clair : A et B déclarent `precision_requise` avec le même manque (`objet_de_la_demande`, `produit_concerne`) | T9, une seule fois par fil, état `EN_ATTENTE_PRECISION` | T9, modèle unique `client-demande-precision` (Brow.X, 2026-11-10) |
| Réponse du client après T9 (état `EN_ATTENTE_PRECISION`) | R3 (merci seul : exception ; n° seul à la variante `numero_commande` : reprise à l'étape 3) ; sinon reclassification de l'unité (dérogation de R1 : unité qui a déclenché T9 plus réponse) ; route claire et concordante : reprise à l'étape 6 ; sinon exception, jamais de seconde demande | sans objet |
| Réponse du client après l'e-mail A (état `EN_ATTENTE_NUMERO_COMMANDE`) | voie « réponse attendue » (R3) : message réduit à un n° : reprise à l'étape 3 sans reclassification ; sinon lecture lexicale sans reclassification (R3, §12 j) : reprise du flux 4 à l'étape 3 si toutes les conditions de R3 sont réunies, sinon exception | `flux-livre-non-recu.md` §3 |
| Réponse du client après un autre modèle | exception, jamais de second envoi dans le fil (`flux-retractation.md` §4). Seule une formule de clôture seule (R2.3, R12 b) donne `CLOS` sans réponse. L'urgence d'une annulation ou d'une modification glissée dans la réponse est calculée quand même (R9) | sans objet |
| Réponse attendue du flux 3 (photos) ou pièces du flux 4 | les pièces sont rattachées au dossier, validation humaine (R2.2), même sous un simple « Merci » ; pas de troisième demande de pièces (`flux-erreur-produit.md` §3) | modèles n° 1 et 4 |
| Nouveau fil sur une commande qui a eu un envoi automatique dans les 7 jours (A2 terminé compris) | exception, fiche avec le lien vers le premier fil (R4) | sans objet |
| Données qui ne tranchent pas (§3.1), autre commande plausible (R6), n° faible incohérent (R5) | exception | sans objet |
| Classification divergente sans lecture joignable après T9, avec une lecture `livre_non_recu`, ou avec une lecture `erreur_preparation` ou `produit_defectueux` (`divergence_non_joignable`, ou `t9_reprise_impossible` quand A = B), deux manques différents sans lecture joignable, preuve invalide, veto autre que l'auto-erreur ou la non-réception seule, ou l'un d'eux avec `erreur_preparation` ou `livre_non_recu`, sous-type de R8 chez A ou B, n° déjà donné, message mixte, consigne à l'IA, pièce jointe inattendue, demande de remboursement sans retour du produit lu en rétractation (`remboursement_demande`) | exception, jamais T9 (table du §4.1) | sans objet |
| Doute du point 7 (divergence avec une lecture joignable et sans lecture `livre_non_recu`, un seul manque déclaré, deux manques différents avec une lecture joignable, catégorie incompatible, n° absent, veto d'auto-erreur ou de non-réception) | T9 si les contrôles du point 4 passent ; sinon exception | T9, modèle unique `client-demande-precision` |
| Modèle absent (cas E, G, H du flux 1, refus ou non-retrait et rétractation d'un colis expédié, colis perdu, annulation par ticket) ou reçu mais non branché (facture : T14 ; les cas A et B, T10 à T12, sont branchés depuis le 2026-11-15, « trop tard » T13 et question produit T15 depuis le 2026-11-16, lot 5, hors des cas que leur ligne du §3.1 laisse à l'équipe) | exception | à écrire avec Brow.X, ou à brancher (§5.1, §9) |
| Message entrant dans un fil `HUMAIN` ou d'une adresse Brow.X | cas d'exception créé ou mis à jour, alerte, ligne au récapitulatif, aucune réponse (R11 a, b) | sans objet |
| Nouveau fil sur une commande déjà traitée à la main | exception liée au premier cas, aucune écriture (R11 f) | sans objet |
| Rebond de notre envoi | exception « adresse du client invalide », urgente si F1 est ouvert (R15 a) | sans objet |
| Fermeture déclarée par Brow.X, jour férié ou pont | aucun report : l'envoi se fait comme un jour ouvert (Brow.X, 2026-11-10, R15 b) ; T1 reste interdit un jour non ouvré de Futurlog | sans objet |

Pas de rapprochement par l'e-mail de l'expéditeur comme déclencheur (arbitrage 9). Il préremplit seulement la fiche humaine.

### 4.1 Motifs d'exception après le point 9 (table fermée, 2026-11-10)

Chaque motif d'exception que `core/route.ts` peut émettre, motifs dynamiques développés (`intention_X_sans_flux`, `veto_X`, `signal_X`, `sous_type_X`, ternaires), est classé une fois, comme chaque motif émis hors routeur par `exceptionHorsRouteur` (`jobs/`, lignes marquées « hors routeur »). Correspondance avec le code vérifiée par script le 2026-11-10 (aucun motif manquant, aucun en trop, aucun doublon hors `veto_autoErreur`, classé par contexte), et par un test du dépôt pour les motifs littéraux ; chaque doute de la classe a a son test (`core/route.test.ts`, bloc « point 9 »). Classes :

- **a** : T9, le service n'est pas sûr et la reprise peut aboutir (point 7). Ce ne sont plus des motifs d'exception : la ligne nomme le doute d'origine, gardé dans la règle de la sortie (`§4 point 7 (doute)`).
- **b** : humain, liste du point 9 (remboursement, réaction à un produit, menace juridique, conversation reprise, adresse injoignable, photos d'une erreur de produit, livré non reçu, Mondial Relay compris).
- **c** : humain, aucun modèle Brow.X applicable. Hors de la liste, mais sans texte : intention sans flux, modèle reçu non branché, question produit, colis perdu, rétractation d'un colis expédié, langue non comprise, second envoi interdit.
- **d** : urgence (annulation, modification, R9) : exception urgente, jamais T9.
- **e** : technique. Panne, lecture en échec, donnée manquante, incohérente ou qui ne prouve pas la route (une précision du client ne change pas les données), contrôle d'écriture ou de cadence.
- **f** : injection, absente de la liste, reste une exception, **à confirmer par Simon**.

Une pièce jointe, un signal de R8 et toute garde du §4 point 4 restent bloquants pour T9 : la liste ne dit pas le contraire. Seule exception : la décision de Simon du 2026-11-06 renverse les vetos lexicaux hors santé (`tasks/todo.md`). Elle n'est appliquée qu'aux deux familles que la reprise peut lever.

| Motif | Classe | Justification |
| --- | --- | --- |
| doute `divergence_ab` (A ≠ B sur l'intention ou le sous-type lu, une lecture `suivi_colis` ou `retractation`, l'autre joignable ou sans flux, `produit_defectueux` excepté) | a | Deux lectures plausibles, dont une aboutit encore après T9 : la réponse du client tranche. |
| doute `precision_divergente` (un seul manque déclaré, une lecture joignable ; si A ≠ B, l'autre joignable ou sans flux, `produit_defectueux` excepté) | a | Un classifieur juge le message pas clair et l'autre tranche ; la variante est le manque déclaré. |
| doute `manques_differents` (deux manques différents, hors A = B `livre_non_recu`, une lecture joignable ; si A ≠ B, l'autre joignable ou sans flux, `produit_defectueux` excepté) | a | Les deux jugent le message pas clair ; le modèle est unique et le manque une donnée interne (point 2). Sans lecture joignable, la reprise ne peut pas aboutir : exception (classe c). |
| doute `categorie_incompatible` (intention `suivi_colis` ou `retractation`) | a | La catégorie cochée contredit A = B. La réponse arrive dans le fil, et le contrôle du §3.2 ne vise que le formulaire. |
| doute `numero_absent` (`suivi_colis`, `retractation`) | a | La route a besoin du n° (§10 question 30 close) ; T9 le demande. |
| doute `veto_autoErreur`, seule famille étrangère, intention concordante `suivi_colis` | a | Famille propre à `retractation`, joignable après T9 : la réponse dit si la cliente veut retourner. |
| doute `veto_nonReception`, seule famille étrangère, sans « livré », intention concordante `retractation` | a | Famille propre à `suivi_colis`, joignable après T9 : la réponse dit s'il s'agit d'un suivi. |
| `menace` | b | Liste : menace juridique. |
| `veto_sante`, `signal_sante` | b | Liste : réaction à un produit. Contrôlée en tête des gardes de T9, toujours urgente (R9). |
| `fil_humain`, `adresse_brow_x_reprise_humaine`, `envoi_a_faire_a_la_main` | b | Liste : conversation déjà reprise par l'équipe (R11 a, b, c). |
| `commande_deja_traitee` | b | Liste : commande traitée à la main (R11 f), remboursée ou avec un retour existant. |
| `adresse_client_invalide` | b | Liste : adresse e-mail du client qui ne fonctionne plus (R15 a). |
| `retour_ou_remboursement_existant` | b | Liste : remboursement, jamais automatique (points 8 et 13). |
| `remboursement_demande` | b | Liste : remboursement, Simon 2026-11-06 (« sauf les demandes de remboursement »). Candidat T9 dont le message contient `rembours*` (ou la clé `remboursement` d'un lexique étranger) sans retour du produit lu en rétractation (§4 point 4, lot 2, 2026-11-16) : jamais T9 ; urgence R9 recalculée. Un verbe de retour du produit, lu `retractation` par A ou par B, garde la T9, dont la reprise aboutit à T3 (revue du lot 2). |
| `piece_jointe_inattendue` | b | Liste : pièce que le flux n'a pas demandée (premier message compris) ; son texte est lu par A et B (R2.2, garde du texte), sous-raison `texte_<motif>`. Lecture ouverte et texte menant à un code de `CODES_OUVRABLES_PIECE` (G4, 2026-11-16, (3 quater)) : la pièce est lue ; un veto garde ce motif, sous-raison `veto_<code>` (non lue, code, redondante, type, défaut, contradiction) ; sans veto, la route du texte passe (`inattendues_neutres`). Émis aussi hors routeur (repli d'une lecture impossible). |
| `pieces_a_lire` | interne | Jamais une décision finale : le passage lit les pièces demandées puis route de nouveau ; s'il ne le peut pas, `pieces_non_lues`. Pièce non demandée (G4) : lue dans la préparation, avant les doublons ; repli `piece_jointe_inattendue`. |
| `pieces_non_conformes` | b | Pièces demandées, lues : photo ou étiquette absente (flux 3) ; attestation absente, d'un autre formulaire, non remplie ou non signée, ou nom contraire sur une pièce d'identité jointe (flux 4). Conformes, elles restent `pieces_rattachees` (validation humaine). |
| `pieces_non_lues` | b | Une pièce au moins n'a pas été lue (sous-raison : format, taille, nombre, plafond, budget, pdf_long, refus, echec_modele, lecture_gmail, arret, sans_piece). |
| `texte_a_lire_pieces`, `reponse_attendue_sans_piece` | b | Liste : pièces du flux 3 ou 4, vérifiées par l'équipe. Après T4 ou T7, seules les pièces sont attendues (C11). |
| `validation_incomplete`, `dossier_deja_ticket` | b | Liste : photos du flux 3 et livré non reçu, sous validation humaine (R11 c, F2, F3). |
| `veto_envoiErrone`, `numero_absent`, `veto_autoErreur` et `veto_nonReception` seule famille (`erreur_preparation`) | b | Liste : erreur de produit. T4 est interdit après T9 (C11) : la reprise ne peut pas aboutir, l'unité reclassée gardant le message d'origine. |
| `livre_non_recu_mondial_relay`, `f3_exige_statut_livre` | b | Liste : livré non reçu, Mondial Relay compris. Le ticket demande date de livraison et signature (point 10). |
| `veto_livreNonRecu`, `veto_t9_livre_non_recu`, `manques_differents_livre_non_recu`, `veto_autoErreur` seule famille (`livre_non_recu`) | b | Liste : livré non reçu. T6 et T7 sont interdits après T9 (C11). |
| `divergence_livre_non_recu` (A ou B lit `livre_non_recu` et l'autre une autre intention, avec ou sans manque déclaré, même manque du n° compris ; ou A = B `livre_non_recu`, sous-types lus différents) | b | Liste : livré non reçu (revue du 2026-11-10 ; remplace le doute `livre_non_recu_un_seul`). T6 parle de non-réception et suppose A = B `livre_non_recu`. Si cette lecture est juste, la reprise ne mène qu'à `seconde_demande` (C11) : le client recevrait une question avant que l'équipe reprenne le cas. |
| `signal_verifications_deja_faites` | b | Liste : livré non reçu, vérifications déjà faites, T7 sans objet ; le ticket F3 est humain. |
| `defaut_decision_demandee` | b | Liste : remboursement (T16, lot 6, 2026-11-16). Un défaut avec un remboursement, un retour, un échange ou une annulation demandé, ou sous la catégorie « Retour / Remboursement » : une décision que l'équipe prend, jamais une demande de photos. |
| `photos_produit_recues` | b | Liste : photos d'un produit (T16, lot 6). Pièces reçues après notre demande de photos : l'équipe les regarde et décide, aucune décision automatique (pièces non lues par l'IA). |
| `conversation_en_cours` | b | Liste : conversation déjà reprise (lot 6). Défaut ou partenariat dans un fil dont l'objet porte un préfixe de réponse hors notification de la boutique, ou partenariat dans un fil déjà répondu : T16 ou T18 seraient un premier message hors de propos. |
| `defaut_non_visible`, `produit_defectueux_non_livre`, `veto_defaut`, `signal_defaut` | c | Produit défectueux hors de la ligne T16 (lot 6) : défaut qu'une photo ne montre pas (fonctionnel, produit seulement ouvert, dommage nié ou porté par l'emballage depuis la revue du lot 6, ou écrit dans une autre langue), commande ou colis pas livrés ; la famille `defaut` est étrangère aux autres intentions. La famille revient dans l'unité reclassée. |
| `intention_produit_defectueux_sans_flux` | c | Historique : émis avant le lot 6 (2026-11-16) pour tout défaut, avant les vetos ; gardé pour les décisions en base, plus émis. |
| `demarchage_commercial`, `partenariat_avec_commande` | c | Partenariat déclaré hors de la ligne T18 (lot 6) : offre de vente, de distribution ou de service (lexique `DEMARCHAGE`), ou n° de commande cité ou connu (une cliente qui parle aussi d'une commande). |
| `partenariat_expediteur_non_verifie` | e | Partenariat déclaré d'un expéditeur non authentifié ou avec un Reply-To différent (R13 a) : jamais une réponse à une adresse usurpée (lot 6). |
| `intention_facture_sans_flux` | c | T14 reçu, non branché : source du PDF manquante. |
| `intention_point_relais_sans_flux` | c | Point relais hors état 70 (ou dont T12 n'aboutit pas : tout autre motif de la branche est ramené à celui-ci pour que l'ombre et les catégories ne bougent pas). T12 couvre l'état 70 (§3.1). |
| `intention_autre_sav_sans_flux` | c | Demandes sans modèle (paiement, réclamation, question hors formulaire…). T15 répond seul à la question produit déclarée par le formulaire (§3.1, lot 5, 2026-11-16) ; toute autre lecture `autre_sav` garde ce motif. |
| `changement_adresse_ou_relais` | c | Annulation ou modification à un état du « trop tard » qui demande un changement d'adresse ou de point relais (lot 5, 2026-11-16) : aucun modèle n'y répond, et T13 serait faux quand le transporteur peut rediriger. |
| `intention_hors_perimetre_sans_flux` | c | Prospection, partenariat par e-mail ou sous une autre catégorie, catégorie « Partenariat » sans partenariat écrit ou avec une autre demande (formation, tarifs, emploi ; revue du lot 6) : aucune réponse automatique. T18 répond seul au partenariat déclaré par le formulaire (§3.1, lot 6). |
| `intention_suivi_retour_sans_flux` | c | Aucun modèle de suivi de retour. |
| `trente_non_colise_sans_ligne` | c | Commande 30 non colisée avec un colis déjà créé : ni T10 (aucun colis) ni A2. |
| `mouvement_recent_cas_b` | c | Colis en route, égal à N jours ouvrés, ou 55 ou 60 dont le changement d'état n'est pas daté : ni T11 ni la ligne C. |
| `suivi_90_ambigu` | c | Suivi d'un colis indiqué livré : modèle « statut livré » à demander (§9). |
| `etat_sans_ligne`, `point_relais_ou_annulee`, `commande_annulee` | c | Aucune ligne du §3.1 ni modèle. |
| `retractation_hors_etat_90` | c | Rétractation d'un colis expédié : politique reçue (point 13), aucun texte. |
| `attestation_dpd_incomplete` | c | Formulaire DPD incomplet (point 16) : T7 n'est pas envoyable. |
| `sous_type_portail_en_echec`, `sous_type_article_en_trop`, `sous_type_colis_vide`, `signal_colis_recu_sans_contenu`, `signal_evenement_transporteur`, `signal_retour_deja_poste`, `signal_parcours_deja_tente` | c | Aucun flux ni modèle (§9). Le colis perdu en relève aussi (point 8, aucun texte). Les gardes de T9 lisent le sous-type chez A et chez B : en divergence, un seul peut le porter. |
| `mixed` | c | Message clair à deux demandes : aucun modèle ne répond aux deux, et il n'y a rien à préciser. |
| `veto_autoErreur` (auto-erreur et non-réception, toutes deux étrangères) | c | Plusieurs familles : message mixte (§2.1), rien que T9 puisse lever. Le motif nomme la première famille : l'auto-erreur précède la non-réception. |
| `divergence_ab`, `precision_divergente`, `manques_differents`, `categorie_incompatible` (aucune lecture joignable) | c | Même précisée, la route mène à une intention sans flux, ou à T4, T6 ou T7, interdits après T9 (C11). |
| `divergence_non_joignable` | c | A ≠ B avec une lecture joignable ou le même manque déclaré (ancien candidat T9 : urgence lue par R9), mais l'autre lecture est `erreur_preparation` ou `produit_defectueux` : si elle est juste, la reprise mène à T4, interdit après T9 (C11), ou à un défaut que l'équipe lit sans question préalable (revue du 2026-11-10). Une lecture sans flux (`autre_sav`, `facture`…) reste admise (r156, r159). |
| `t9_reprise_impossible` | c | Dernier contrôle de T9, sans divergence : A = B sur une intention ni joignable après T9 ni sans flux admise (`erreur_preparation`, `produit_defectueux`), le même manque déclaré (sonde PE). La reprise mènerait à T4, interdit après T9 (C11), ou à un défaut que l'équipe lit sans question préalable (§4 bis.1 « Question inutile »). Les divergences gardent `divergence_non_joignable`. |
| `formulaire_non_conforme` (hors routeur, `jobs/passage.ts`) | c | Formulaire hors du contrat V1 (libellé inconnu, §7.2) : aucune lecture fiable des champs, aucun modèle. |
| `doublon_non_authentifie` (hors routeur, `jobs/passage.ts`) | c | Doublon d'un expéditeur non authentifié (R11 e) : aucun rattachement sûr à l'autre fil, aucun envoi. Le fil est routé comme un fil seul, puis sa sortie devient cette exception : l'urgence R9 du routeur est gardée (annulation à l'état 1, santé ; sondes PD1, PG). Un fil non authentifié ne gagne jamais l'élection face à un fil authentifié du groupe (`calculerDoublons`, `jobs/entree.ts`). |
| `veto_t9` | c | Famille ou signal de R8 que la réponse ne lève pas, puisque l'unité reclassée garde l'origine : défaut, envoi erroné, annulation ou modification (urgente par R9), plusieurs familles, livré non reçu. |
| `sans_demande_non_close`, `premier_message_non_clos`, `formule_avec_marqueur` | c | Aucune demande lue et aucun modèle de réponse. `CLOS` est interdit par un marqueur ou par R12 b. |
| `langue_non_confirmee`, `langue_non_concordante`, `ecriture_non_latine` | c | Langue hors de fr, en, es, it, de, ou non prouvée : aucune lecture fiable (Simon, 2026-11-10). |
| `seconde_t9_interdite`, `t9_pas_premier_envoi`, `seconde_demande`, `numero_seul_ne_repond_pas`, `t6_deja_envoye`, `sans_numero_ni_piece`, `reponse_hors_cadre`, `resolu_probable`, `formule_seule_en_attente`, `reponse_apres_modele`, `relance_apres_envoi` | c | Une seule demande par fil, jamais après un autre modèle (§4 point 4, C11, R3, R4) : un second envoi serait contradictoire. |
| `intention_annulation_sans_flux`, `intention_modification_sans_flux`, `veto_annulMod` | d | Annulation ou modification hors du « trop tard » (sans n°, état 1, 25, 30 non colisé, 70 ou 90 ; T13 couvre le reste, §3.1) : exception urgente selon R9, jamais T9. |
| `retractation_commande_1_annulation` | d | Rétractation d'une commande à l'état 1 : annulation interne, urgente. |
| `urgence_prime_sur_precision` | d | Candidat T9 avec un indice d'urgence, ou une commande à l'état 1, 25 ou 30 non colisée (§4 point 4). |
| `classification_absente`, `intention_inconnue`, `preuve_invalide`, `ecart_numero_schema_code`, `divergence_numero_ab` | e | Sortie du classifieur absente, invalide ou incohérente après réessai (§2 étape 4, R5). |
| `etat_non_relu`, `code_transporteur_inconnu`, `state_code_inconnu`, `lignes_non_lues`, `parcel_lines_inconnues`, `historique_insuffisant`, `historique_colisage_insuffisant`, `preuve_transporteur_absente` | e | Lecture en échec ou incomplète, ou valeur inconnue (R14, C15). |
| `etat_incoherent_futurlog_shopify`, `ecart_parcel_lines_autre_intention`, `commande_incomplete_r10`, `erreur_preparation_hors_90`, `colis_multiples_c8`, `a_verifier_colis_multiples_ou_code_inconnu`, `etat_en_retard_possible`, `autre_commande_probable`, `article_hors_commande`, `aucune_preuve_de_retour` | e | Données contradictoires ou preuve exigée absente : la précision du client ne change pas l'état lu. |
| `deux_numeros`, `second_numero`, `numero_introuvable`, `numero_probable_non_ancre`, `numero_faible_hors_fenetre`, `numero_connu_base`, `numeros_connus_multiples`, `pas_la_plus_recente`, `reference_temporelle_incompatible`, `reference_temporelle_non_verifiee`, `commande_concurrente_plausible`, `signal_autre_commande` | e | Commande non prouvée (R4, R5, R6). Les n° et les références de l'origine restent dans l'unité reclassée. |
| `identite_non_confirmee` | e | Identité non prouvée (R13) : rien n'est divulgué ni demandé. T10 à T13 exigent la voie 1, 2 ou 3 : la corroboration seule ne suffit pas (le n° est divulgué, aucune variante sans n°). |
| `lien_suivi_absent`, `lien_suivi_non_conforme`, `etats_colis_non_homogenes`, `commande_en_preparation_en_retard`, `commande_en_preparation_incomplete` | e | T10 à T12 (2026-11-15, garde de T10 du 2026-11-16), et T13 pour `etats_colis_non_homogenes` (colis absents ou hors 30, 40, 55, 60) : lien de suivi absent ou hors liste fermée, sans le n° de suivi ou différent entre colis ; colis à des états différents ; commande encore en préparation après plus d'un jour ouvré, ou sans date ; commande incomplète, en stock insuffisant ou non lue (R10 : `GetOrderErrors` n'est pas encore lu, donc toute commande en préparation y tombe aujourd'hui). Rien n'est envoyé, l'équipe répond. `commande_en_preparation_trop_ancienne` (15 jours calendaires) n'est plus émis ; son libellé reste pour les décisions en base. |
| `trop_tard_colis_immobile` | e | T13 seulement (lot 5, 2026-11-16) : annulation ou modification d'une commande colisée depuis plus d'un jour ouvré, ou d'un colis en route immobile depuis plus de N = 2 jours ouvrés. Les données disent qu'une réclamation est à faire (ligne C) : « trop tard » seul serait incomplet, l'équipe répond. |
| `retrait_en_difficulte` | e | T12 seulement (2026-11-16) : la cliente dit ne pas pouvoir retirer son colis (code de retrait absent, colis introuvable ou refusé au relais, déplacement déjà fait). « Disponible, récupérez-le » serait faux : l'équipe répond. Lexique propre à la garde, sans annulation par négation (`core/route.ts`, `RETRAIT_EN_DIFFICULTE`). |
| `precision_numero_deja_donne` | e | Un classifieur déclare le manque du n° alors que le message le donne et que le code le retient : sortie incohérente avec le texte, et jamais de redemande d'une information déjà donnée (§4 bis.1). Variante R4 (règle `R4, §4 bis.1`) : manque du n° déclaré par A, par B ou les deux, aucun n° retenu, mais un n° de ce demandeur connu en base : information déjà donnée elle aussi. |
| `categorie_inconnue`, `moins_de_3_mots`, `fil_clos_rouvert` | e | Entrée hors contrat : libellé inconnu (même quand T9 est candidate), moins de 3 mots que A et B ne classent pas (R2.5), état de fil que la spec ne couvre pas. |
| `ecriture_ambigue_jamais_de_renvoi`, `ecriture_futurlog_ambigue`, `t1_apres_enlevement`, `brouillon_t1_a_16h`, `brouillon_t1_hors_11h` | e | Écriture ambiguë (§6) ou cadence de T1 (C2, C14, mode b). |
| `lecture_impossible` (hors routeur, `jobs/passage.ts`) | e | Lecture en échec à plusieurs passages de suite (§2 étape 6) : aucune donnée pour router. |
| `intention_sans_ligne` | e | Branche par défaut du code : un défaut de code si elle sort. |
| `consigne_ia`, `texte_masque` | f | Consigne à l'IA ou texte masqué (R2.1). Absente de la liste, l'injection reste une exception, **à confirmer par Simon**. La détection du texte masqué lit l'arbre HTML WHATWG (parse5) ; elle est une défense en profondeur, ses limites connues sont listées dans `connectors/gmail.ts` (separerMasque). Les caractères invisibles (étiquettes Unicode, rafale de caractères de format) sont retirés et lèvent `texte_masque`, en text/plain aussi. |

Une **demande de remboursement** n'a de motif propre que face à T9 (`remboursement_demande`, lot 2, 2026-11-16). Aucune intention « remboursement » n'existe : hors de T9, un « remboursez-moi » simple lu A = B `retractation` avec un n° tombe encore en `retractation` (T3) (`tasks/todo.md`, défaut 2). C'est une limite connue, à traiter dans un autre lot. Sorties sans exception : `aucune_action` (`exclusion_*`, `doublon_rattache`, `brouillon_caduc_deja_repondu`, `ecriture_confirmee_jamais_de_renvoi`, `t1_report_jour_non_ouvre`) et `CLOS` (`cloture_formule`, `sans_demande_clos`, en exception aujourd'hui, R12 d).

Décompte au 2026-11-16 (lot 2), recalculé par script sur la table, sur `core/route.ts` (règle du test du bloc « §4.1 » de `core/route.test.ts`) et sur `jobs/*.ts` : 138 motifs distincts classés, dont 112 littéraux du routeur (premier argument de `exception()`, ternaires compris ; le test vérifie que chacun figure ici, ainsi que chaque littéral de `exceptionHorsRouteur`), 23 développés à partir d'un gabarit (`intention_X_sans_flux`, `veto_X`, `signal_X`, `sous_type_X`) et 3 émis hors routeur seulement (`formulaire_non_conforme`, `doublon_non_authentifie`, `lecture_impossible` ; `pieces_non_lues` est émis des deux côtés). 140 lignes de classement : 29 en b, 51 en c, 5 en d, 52 en e, 2 en f et 1 interne (`pieces_a_lire`) ; `veto_autoErreur` est classé trois fois (b avec `erreur_preparation`, b avec `livre_non_recu`, c pour plusieurs familles). 7 doutes mènent à T9 (a). Ajout du lot 2 : `remboursement_demande` (b). Lot 3 (2026-11-16) : `commande_en_preparation_trop_ancienne` n'est plus émis (gardé dans la table pour les décisions en base), `commande_en_preparation_en_retard` et `commande_en_preparation_incomplete` ajoutés (e) : 113 littéraux du routeur, 139 motifs distincts. Lot 5 (2026-11-16) : `changement_adresse_ou_relais` (c) et `trop_tard_colis_immobile` (e) ajoutés, 117 littéraux du routeur selon la règle du test (115 avant ce lot). Lot 6 (2026-11-16, T16 et T18) : `defaut_decision_demandee`, `photos_produit_recues`, `conversation_en_cours` (b), `defaut_non_visible`, `produit_defectueux_non_livre`, `demarchage_commercial`, `partenariat_avec_commande` (c), `partenariat_expediteur_non_verifie` (e) ajoutés : 125 littéraux du routeur selon la règle du test ; `intention_produit_defectueux_sans_flux` n'est plus émis (gardé pour les décisions en base). Lot 8 (2026-11-16, G4, pièce non demandée lue) : aucun motif neuf ; `pieces_a_lire` et `consigne_ia` gagnent une règle (pièce non demandée), `piece_jointe_inattendue` est aussi émis hors routeur (repli d'une lecture impossible, comme `pieces_non_lues`). L'exception `reponse_attente_suite_equipe` n'est pas une sortie du routeur : l'exécuteur l'écrit après l'envoi réussi d'une réponse d'attente (T15, T18 depuis le lot 6, `MESSAGES_ATTENTE`, §5.1), dans la même transaction que l'issue. Historique : au 2026-11-10, 131 motifs (128 du routeur dont 104 littéraux, 3 hors routeur), contre 130 avant la revue des doublons, 126 à la revue, 122 avant elle et 118 au recensement du 2026-11-06 ; les motifs ajoutés ensuite (T10 à T12, lecture des pièces, `retrait_en_difficulte`) n'avaient pas mis ce décompte à jour.

## 4 bis. Expérience humaine et transparence

### 4 bis.1 Liste de contrôle anti-automate

Chaque règle est un contrôle bloquant juste avant l'envoi, avec test de rejeu. Un échec envoie le fil en file humaine, jamais vers
un autre modèle. En mode (b), ces contrôles tournent à la création du brouillon et au début de chaque passage, pas au clic (caducité, §4 bis.2).

| Signal d'automate | Règle de code |
| --- | --- |
| Rapidité | message client âgé de moins de 30 min : reporté au passage suivant, **en attente sans compteur** (A0, §5.2). La règle ne vaut que pour les envois au client, jamais pour la création d'une exception, urgente ou non. Passages à 11 h et 16 h, du lundi au vendredi, jours fériés français et fermeture déclarée par Brow.X compris (envois acceptés par Brow.X le 2026-11-10, sauf T1, qui exige un jour ouvré de Futurlog ; week-end inchangé ; R15 b ; `architecture.md` §5) |
| Heure | fenêtre 10 h 30 à 17 h 30 Paris, du lundi au vendredi (R15 b), vérifiée au moment de l'envoi **en mode (a)** : un passage retardé ou un réessai tardif ne la contourne pas. L'état est relu à l'envoi (C9) en mode (a), donc « aujourd'hui » du modèle A2 reste vrai. **En mode (b)**, C2, C4 et C9 ne tournent pas au clic : la relecture humaine les porte, la fiche porte « valable jusqu'à » et le service retire les brouillons caducs (§4 bis.2). T1 : jamais envoyé après l'enlèvement ni un jour non ouvré de Futurlog (§5.3) |
| Doublon | clé (fil, modèle) écrite avant l'envoi ; un message sortant au plus par fil et par 24 h, sauf la réponse à une réponse du client attendue (séquence C11 après T9, reprise après l'e-mail A), comme le ferait un membre de l'équipe qui répond le jour même ; 3 envois automatiques au plus par fil ; **un seul fil agit par (demandeur, commande) sur 7 jours** : tout autre fil du même demandeur est rattaché (R4), jamais traité en parallèle ni ignoré ; l'élu est désigné atomiquement en base avant l'étape 7 (R11 e) |
| Contradiction entre flux | un fil a un seul flux propriétaire. Second flux candidat (hors fil T9 : ses intentions divergentes n'en font pas un, §2 étape 5), `mixed`, commande déjà dans un autre cas, relance après un envoi de notre part : humain, avec le lien vers le premier cas |
| Information déjà donnée | e-mail A seulement si aucun n° dans le message, l'objet, le fil, le champ **ni un cas du même demandeur sur 60 jours** (R4) ; pas de troisième demande de pièces ; pour chaque modèle qui demande ou propose quelque chose, un lexique « déjà fait » le bloque (R8 : `verifications_deja_faites` pour T7) |
| Question inutile | T9 seulement quand le service n'est pas sûr de la route **et** que la reprise peut aboutir (§4 point 7, classe a du §4.1) : aucune lecture `livre_non_recu` en divergence, puis A et B jugent le message pas clair sur le même manque, ou sur deux manques différents avec une lecture joignable ; un seul le juge pas clair, avec une lecture joignable ; A et B divergent, une lecture `suivi_colis` ou `retractation` ; catégorie cochée incompatible avec une lecture joignable (r148 : un message clair dont la catégorie contredit A = B est un doute, décision du point 9) ; n° absent nécessaire à la route hors flux 4 ; veto d'auto-erreur ou de non-réception seul, intention joignable. Jamais sur un message clair dont l'intention concordante tranche, même sans flux (humain) ; jamais pour redemander un n° déjà donné ou connu en base (`precision_numero_deja_donne`) ; jamais face à une lecture `erreur_preparation` ou `produit_defectueux` (`divergence_non_joignable`, ou `t9_reprise_impossible` quand A = B) ; jamais quand la reprise ne peut pas aboutir (T4, T6 et T7 interdits après T9, C11) ; jamais face à une demande de remboursement sans retour du produit lu en rétractation (`remboursement_demande`, lot 2, 2026-11-16 : la liste du point 9 la laisse à l'équipe, une question n'y changerait rien) ; une seule par fil (§4) |
| « Merci » | `CLOS` sans réponse, **dans l'un et l'autre cas seulement après un message sortant de notre part** (R12 b) : pour une formule de la liste fermée (R2.3) sans PS ni texte non apparié (R12 c), ou si A et B concordent sur `sans_demande` pour **tous** les messages non répondus, sans veto ni pièce jointe. Sinon humain. Hors état de réponse attendue (R3) : après T9 ou après l'e-mail A, un « Merci » ne donne ni `CLOS` ni « rien » (exception sans réponse). Aucune réponse à un simple « merci » ; un « merci » avec pièce jointe n'est jamais un merci |
| Message précédent ignoré | l'unité classée est l'ensemble des messages non répondus (R1) ; relecture du fil complet juste avant l'envoi en mode (a), relecture humaine en mode (b). Un message arrivé après la classification annule l'envoi |
| Formule répétée | jamais le même modèle deux fois dans un fil ; seules les séquences de C11 sont permises. Relance client J+4/5 : aucun modèle, donc humain |
| Prénom | prénom Shopify seulement si l'e-mail est identique et authentifié (voie 1 de C7) **et** que ce prénom figure dans le texte, la signature ou le nom d'affichage du `From` (R13 d) ; sinon « Bonjour, » (« Bonjour » pour une salutation sans virgule, T9 ; question 40). Jamais le champ « Nom » seul, aucun repli sur lui (`flux-retractation.md` §5 à aligner, question 18). Chiffre, `@`, forme juridique ou mot commercial (institut, salon, studio, atelier, spa, onglerie) : « Bonjour, » |
| Signature | « L'équipe Brow.X Professionnel », choisie par Brow.X (2026-11-10, point 5), pour tous les e-mails, clients et Futurlog ; elle remplace « L'équipe service client » et « Le service client » dans les modèles. Les formules de politesse au-dessus ne changent pas. T10 à T14 la terminent par « ✨ » (T9 et T15 sans) : l'émoji fait partie du texte recopié, le contrôle de signature ne doit pas le rejeter (à figer au branchement, §10 question 41) |
| Objet | **réponse dans un fil** : toujours `Re: <objet d'origine>` exact, `Re:` et `TR:` dédoublonnés (Gmail ne rattache au fil que si l'objet est identique, [guide Gmail threads](https://developers.google.com/workspace/gmail/api/guides/threads)). L'objet imposé par un modèle ne sert qu'aux **envois neufs** : formulaire (l'objet d'origine est écrit par shopify.com), envoi vers `Reply-To`, rattaché au cas par la base **[à valider par un envoi de test, accord de Simon]**. C12 compare le **corps** au caractère près ; l'objet obéit à cette règle. À confirmer par Brow.X (§10, question 13) |
| Rendu du n° | `numero_commande` vaut `#15672` : « n° {numero_commande} » donne « n° #15672 » et « n°{numero_commande} » donne « n°#15672 » (modèles `client-livre-non-recu-verifications` et `client-erreur-produit-justificatifs`). C12 ne le voit pas, le rendu reproduisant le modèle. Relecture humaine de chaque modèle rendu avec des variables types (§8.5) ; typographie à trancher avec Brow.X (§10, question 14) |
| Pièce jointe | modèle déclaré avec ou sans pièce ; envoi bloqué si le fichier manque ou si le transporteur ne correspond pas |
| Question « êtes-vous un robot ? » | humain, réponse vraie (lignes directrices §40, dernière phrase) |
| Genre figé | « informée » : réglé pour `client-livre-non-recu-verifications` (T7), remplacé par « Nous revenons vers vous dès que nous avons du nouveau. » (Brow.X, 2026-11-10, point 6). `client-reclamation-en-cours` (T2), phrase « afin de rester informée de toute évolution » : acceptée telle quelle par la décision G1 de Simon (2026-11-16, Brow.X porte la responsabilité du texte) ; T2 ouvert au routeur le 2026-11-16 (lot 3), retenu à l'envoi par les réglages |
| Réponse humaine déjà partie (mode b) | étiquette « réponse préparée » sur le fil d'origine ; le brouillon est supprimé dès qu'un message sortant non issu du brouillon existe (§4 bis.2, critère d) ; l'avertissement « ne pas envoyer si quelqu'un a déjà répondu » figure dans la fiche, jamais dans le corps (C12) |

Coût à connaître : un fil `HUMAIN` n'a pas d'accusé automatique. Le délai de la file d'exceptions devient le délai perçu par le
client ; à mesurer en ombre et à engager avec Brow.X.

### 4 bis.2 Article 50 du règlement (UE) 2024/1689

**Faits, sur le texte officiel** (texte français lu via le Cellar, CELEX 32024R1689 ; EUR-Lex répond 202 sans contenu hors
navigateur ; URL pour le juriste : `https://eur-lex.europa.eu/eli/reg/2024/1689/oj/fra`).

- **Art. 50(1)** : les fournisseurs veillent à ce que les systèmes d'IA « destinés à interagir directement avec des personnes
  physiques » soient conçus pour que celles-ci soient informées qu'elles interagissent avec un système d'IA, « sauf si cela
  ressort clairement du point de vue d'une personne physique normalement informée et raisonnablement attentive et avisée ».
  **Art. 50(5)** : information claire et reconnaissable « au plus tard au moment de la première interaction ».
- **Application** : art. 113, « Il est applicable à partir du 2 août 2026 », sans exception pour l'art. 50(1) : **déjà en vigueur**.
  Le règlement (UE) 2026/1744 (lu via le Cellar, CELEX 32026R1744) ne touche pas l'art. 50(1) ; il remplace l'art. 50(7) et
  donne jusqu'au 2 décembre 2026 aux systèmes génératifs déjà sur le marché pour l'art. 50(2) (marquage).
- **Art. 50(2)** (marquage des textes générés) : écarté tant qu'aucun texte généré ne part (§1.1, point 4).
- **Sanction** : art. 99(4)(g), jusqu'à 15 000 000 EUR ou 3 % du chiffre d'affaires mondial, le plus élevé ; pour une PME, le plus
  faible des deux (art. 99(6)).
- **Fournisseur** (art. 3(3)) : qui développe un système d'IA et le met en service sous son nom. L'obligation 50(1) pèse sur lui.
- **Lignes directrices de la Commission** (communication C(2026) 5054 du 20.7.2026, [PDF de la communication](https://www.dirittobancario.it/wp-content/uploads/2026/07/Communication-European-Commission-20-July-2026.pdf) ; annexe : [PDF des lignes directrices](https://ai-act-service-desk.ec.europa.eu/sites/default/files/2026-07/guidelines_on_the_implementation_of_the_transparency_obligations_for_certain_ai_systems_under_article_50_of_the_ai_act_bzptwqhk0ikg1dtlddap41psfy_131215.pdf), version anglaise).
  **Statut** : la communication précise que les lignes directrices « will be formally adopted by the Commission at a later date,
  when all language versions are available. It is only from that moment that these Guidelines will be applicable »
  (texte de la communication). Elles sont de toute façon non contraignantes. **Adoption formelle non vérifiée.**
  - §30 : quatre éléments cumulés (système d'IA, interaction, directe, personne physique). Le courriel est cité comme moyen
    d'entrée (ii). L'interaction directe inclut « the capabilities of the system to write and send messages » (iii).
    Sont exclus : l'IA dont la sortie est mise à disposition « by another person » ; et « the mere possibility for humans to
    intervene or review the AI system's outputs should not be used to circumvent » l'obligation. Les produits qui mêlent réponses
    générées et contenu rédigé par des humains exigent une mention pour les sorties générées, « unless those AI outputs have been
    properly reviewed and sent by humans as the main interlocutors ».
  - §38 : ne suffisent pas, entre autres, les « human-like representations that may mislead users ».
  - §40 : une mention unique avant la première interaction suffit le plus souvent ; des rappels sont probables dans les contextes à
    risque, dont « complaints handling » ; la mention est due quand le système est interrogé sur sa nature.
  - §45 : l'exception « évident » s'interprète restrictivement.

**Interprétation** (à faire relire, §4 bis.3).

- Un classifieur LLM qui lit le message du client est un système d'IA. Lecture favorable : sa sortie est une étiquette fermée, le code
  envoie des textes écrits par des humains, ce qui ressemble à un filtre anti-spam (exclu au §30 ii). Lecture défavorable, que
  je juge la plus probable : le service lit le message du client et lui répond sans humain qui envoie ; la lettre « le texte envoyé
  est humain » ne répond pas à « le système interagit-il ». « Near real-time » est « typically », pas une condition : retarder les
  envois ne sort pas du champ.
- L'exception « évident » est indisponible : l'objectif est que le client ne remarque rien (§45), et le §40 range le traitement des
  réclamations parmi les contextes à risque.
- **Conséquence, dans la lecture défavorable seulement** : « donner l'impression qu'un humain traite chaque étape » est incompatible avec un
  envoi autonome sans mention. Si le juriste la retient, il faut basculer vers une conception où l'impression est **vraie** : le mode (b), repli
  prêt. Simon a décidé le mode (a) au lancement : l'obligation ne s'impose qu'à cette condition.

**Décision de Simon (2026-11-06) : mode (a), envoi autonome sans mention.** Les réponses ne sont pas générées : ce sont les modèles
de Brow.X, choisis par le code, et le message entre par la boîte de Brow.X. Simon estime qu'aucune obligation européenne de signaler
une IA ne s'applique. L'interprétation ci-dessus reste une note pour le juriste (§4 bis.3), pas un blocage. Le mode (b) est le repli
prêt si le juriste conclut autrement.

| Mode | Fonctionnement | Humain pour le client | Conformité art. 50(1) | Coût |
| --- | --- | --- | --- | --- |
| (a) Envoi autonome sans mention, **au lancement** (décision de Simon) | Le service envoie le modèle Brow.X rempli, après la checklist complète rejouée à l'envoi (§5.2). Drapeau `DISCLOSURE_REQUIRED=false` ; le passer à `true` ajoute la mention ci-dessous sans autre changement | Les mots sont ceux de l'équipe, la signature d'équipe est vraie ; toute question sur la nature du service part à un humain (§4 bis.1) | Position de Simon : hors champ, aucun texte généré. Lecture défavorable possible, à faire relire (§4 bis.3) | Aucun clic |
| (b) Brouillon relu et envoyé par l'équipe, **repli si le juriste l'exige** | Le service prépare dans le fil un brouillon Gmail (modèle Brow.X rempli) et une fiche : intention, preuves citées, données lues, checklist. Un membre de Brow.X relit et envoie en un clic ; il peut corriger ou écarter. Brouillon caduc supprimé selon les règles de caducité ci-dessous | Vrai : un humain envoie chaque message | Hors champ si la relecture est réelle (§30 iii) ; un clic sans lecture ne suffit pas (« mere possibility ») | Un clic par message automatisable. Borne haute : ≈ 20 tickets par jour (`AGENTS.md`), répartis sur deux passages ; le nombre réel est celui des lignes du §3 qui donnent une action, à mesurer en M1 |

Mention prête si le juriste l'exige en mode (a), à valider par Brow.X : « Ce message a été choisi et envoyé par un outil automatisé
s'appuyant sur l'intelligence artificielle, à partir de réponses rédigées par l'équipe Brow.X. Répondez à ce message : un membre de
l'équipe lit les réponses et reprend la main si votre demande sort du cadre prévu. » Vraie seulement si la file d'exceptions est
réellement lue.

**Caducité des brouillons (mode b).** Aucun code ne tourne quand l'humain envoie : C2, C4 et C9 ne sont **pas** garantis au clic. La
relecture humaine les porte, et la fiche le dit. Ce que le service garantit :

1. La fiche affiche en tête « valable jusqu'à » (T1 : 15 h 30 le jour même ; autres modèles : fin du jour ouvré, **[à valider avec
   Brow.X]**), la date et l'heure du dernier message entrant lu, l'état lu et l'heure de la lecture.
2. Au début de **chaque passage**, avant toute autre tâche, le service supprime tout brouillon (a) dont le fil a reçu un message
   entrant après sa création, (b) dont la décision recalculée n'est plus celle qui l'a créé (pas seulement l'état : A2 devenu C),
   (c) dont l'échéance est dépassée, (d) dont le fil d'origine, ou tout fil vers le même destinataire, contient un message sortant du cas non issu du brouillon depuis sa création (réponse manuelle d'un membre de l'équipe).
3. **T1** : brouillon créé au passage de 11 h seulement ; le passage de 16 h supprime tout brouillon T1 non envoyé, avant toute autre
   tâche, et n'en crée aucun. « Aujourd'hui » n'est vrai que si le clic précède l'enlèvement (après 16 h,
   `templates/client-colisee-en-attente.fr.md:30-33`) : un brouillon du soir serait envoyé le lendemain.
4. Mesure a posteriori : un message sortant issu d'un brouillon, parti après son échéance ou après un message entrant postérieur à sa
   création, est une action erronée confirmée (§8.4).
5. Gmail ne permet pas d'empêcher l'envoi d'un brouillon expiré. Une occurrence de la mesure 4 sur 20 jours ouvrés retire T1 du mode (b).
6. Variante (b') : l'équipe valide (étiquette Gmail), le service envoie lui-même après avoir rejoué C2, C4 et C9 à l'envoi. Elle change
   la question posée au juriste (« sent by humans », §4 bis.3, point 8) : à trancher avant de l'adopter.
7. Formulaire : le brouillon est créé dans le fil du formulaire (réponse vers `Reply-To`), ce que l'envoi de test de la question 9 doit confirmer ; sinon envoi neuf avec la même purge (d). Une étiquette « réponse préparée » est posée sur le fil d'origine : c'est le seul garde-fou entre deux passages, puisque le corps du brouillon reste le modèle au caractère près (C12). Résidu nommé : deux réponses entre deux passages restent possibles ; deux messages sortants pour le même cas le même jour comptent comme une action erronée (§8.4), et une occurrence sur 20 jours ouvrés retire T1 du mode (b).

**T1 en mode (a).** Le passage de 16 h précède l'enlèvement : T1 y reste permis, mais jamais envoyé après 16 h 30 Paris (relance
manuelle, réessai) : report au lendemain 11 h, décision recalculée. Heure d'enlèvement exacte non demandée (Simon, 2026-11-06) : T1 n'est envoyé qu'après les contrôles de cet envoi (colisé, âge, fenêtre, limite de 16 h 30), qui rendent « aujourd'hui » vrai.

Pourquoi garder (b) prêt : si le juriste retient la lecture défavorable, (b) tient les contraintes de Simon (aucun texte généré, un
humain à chaque étape) sans mention, au prix d'un clic par message. Le ticket Futurlog (F1) reste automatique dans les deux modes.
L'ombre (§8) ne dépend pas du mode : elle compare les décisions du service à celles de l'équipe, sans rien envoyer.

Dans les deux modes : ni faux prénom, ni « je », ni délai simulé. Signature d'équipe unique : elle est vraie. Proposer à Brow.X
« Nous avons bien reçu votre message » plutôt que « pris connaissance » (assertion de lecture).

### 4 bis.3 À faire relire par le juriste

1. Un modèle écrit par Brow.X, mais choisi et envoyé par le système sur la base d'une classification par IA, est-il une sortie
   « AI-generated » (lignes directrices §30) ? Le service est-il hors champ comme filtre de tri ?
2. Qui est le fournisseur au sens de l'art. 3(3) : Brow.X ou l'agence, qui développe et héberge (`architecture.md` §6) ? Qui est
   déployeur ?
3. Poids des lignes directrices : non contraignantes, adoption formelle non vérifiée.
4. Mode (b) : quelle relecture compte comme « properly reviewed » ? Quelle trace garder (fiche consultée, horodatage) ?
5. Droit de la consommation (pratique trompeuse) et art. 50(6) : non vérifiés, aucune conclusion.
6. Information RGPD du client sur le traitement automatisé (`docs/rgpd`).
7. Tickets Futurlog rédigés par modèle et lus par le support Futurlog : probablement hors sujet, à confirmer.
8. Mode (b') : un envoi par le service après validation humaine par étiquette est-il un envoi « by humans » ? Le mode (b) sans relecture réelle au clic (un clic par message) tient-il ?
9. ~~Rétractation d'un colis déjà expédié~~ : **tranché par Simon le 2026-11-10**, la politique de Brow.X s'applique telle quelle ; Brow.X porte le risque et l'assume. Fait consigné, sans question au juriste : (Brow.X, 2026-11-10, point 13) la politique garde les frais d'expédition initiaux « sous réserve des dispositions légales applicables ». Pour un consommateur, l'article L221-24 du Code de la consommation impose le remboursement des frais de livraison initiaux (livraison standard) : texte lu sur Légifrance (article L221-24, en vigueur depuis le 1er juillet 2016, [section du code](https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006069565/LEGISCTA000032221319)), qui n'excepte que les frais d'un mode plus coûteux que le standard. La règle ne vaut sans réserve qu'avec des clientes professionnelles (droit de rétractation non applicable en B2B). Le service ne rembourse jamais lui-même.

## 5. Checklist par action

### 5.1 Liste fermée d'actions

| ID | Action | Flux | Variables (type, source) | Statut |
| --- | --- | --- | --- | --- |
| T1 | modèle `client-colisee-en-attente` | 1, A2 | `prenom` (texte, Shopify, repli « Bonjour, ») | actif après ombre |
| T2 | modèle `client-reclamation-en-cours` | 1, C | aucune | texte validé par la décision G1 de Simon (2026-11-16, `propositions-brow-x.md` section G) ; **ouvert au routeur le 2026-11-16** (lot 3, `MESSAGES_BLOQUES` vide) : F1 puis T2, retenus comme les autres envois du flux 1 par `envoi_actif`, `mode_cron` et `mode_flux_1` (ombre si absents) ; la phrase « afin de rester informée de toute évolution » est acceptée telle quelle, version A. Signature G2 |
| T3 | modèle `client-retractation-retour` | 2 | `prenom`, `numero_commande` (`^#\d{5}$` ; absent de la variante sans n°), `lien_portail` (constante) | actif après ombre |
| T4 | modèle `client-erreur-produit-justificatifs` + attestation | 3 | `prenom`, `numero_commande` | texte validé par la décision G1 de Simon (2026-11-16, `propositions-brow-x.md` section G) ; **ouvert au routeur le 2026-11-16** (lot 3), retenu par `envoi_actif`, `mode_cron` et `mode_flux_3`. La réponse de la cliente avec ses pièces va à l'équipe (`piece_jointe_inattendue` : l'état d'attente n'est pas alimenté, `etatApresEnvoi`), échec fermé. Pièce tranchée au lot 1 (question 8, décision G5) : `attestation-non-detention-produits.pdf`, l'attestation de Brow.X du 2026-11-10 sans nom d'auteur dans les métadonnées (`flux-erreur-produit.md` §8) ; question 19 (colis partiel légitime, R10) du §10 |
| T5 | modèle `client-erreur-produit-prise-en-charge` | 3 | `prenom`, `numero_commande` | actif après validation humaine |
| T6 | modèle `client-livre-non-recu-numero` (e-mail A) | 4 | aucune | actif |
| T7 | modèle `client-livre-non-recu-verifications` + attestation (e-mail B) | 4 | `numero_commande` | actif après ombre pour les transporteurs connus **hors Mondial Relay** (`CarrierCode` `MRE` : exception `livre_non_recu_mondial_relay`, point 10) **et hors DPD** (`DPD_`, `DPC_` à l'état 90 : exception `attestation_dpd_incomplete`, formulaire DPD incomplet, point 16 sans réponse). Phrase « Nous revenons vers vous dès que nous avons du nouveau. » (Brow.X, 2026-11-10, point 6) ; la note « bloquant pour la mise en service » est levée |
| T8 | modèle `client-livre-non-recu-litige-accepte` (e-mail C) | 4 | `numero_commande` | actif après décision humaine |
| T9 | demande de précision ouverte, modèle unique `client-demande-precision` (le manque reste une donnée interne : `objet_de_la_demande`, `produit_concerne`, `numero_commande`) | tous | `prenom` | ombre seulement : le critère du §8.2 n'est pas encore mesuré ; la règle « T9 dès que le service n'est pas sûr » est appliquée depuis le 2026-11-10 (§4 point 7) ; texte validé par la décision G1 de Simon (2026-11-16, `propositions-brow-x.md` section G) ; **ouverte au routeur le 2026-11-16** (lot 3), retenue par `envoi_actif`, `mode_cron` et `mode_precision` (ombre tant que le critère du §8.2 n'est pas lu). Après T9, la reprise se fait sans le message d'origine (`etatApresEnvoi('T9')` = `NOUVEAU`) : appauvrie mais fermée (un n° seul reste une exception) |
| T10 | modèle `client-commande-en-preparation` (reçu de Brow.X, 2026-11-10) | 1, cas A | `prenom` (repli « Bonjour, » comme T1), `numero_commande` (`^#\d{5}$`, format des autres modèles) | branché le 2026-11-15, **ouvert le 2026-11-16** (lot 3, décision G1) : états Futurlog 1, 25, ou 30 sans colis ; une commande colisée garde A2 ; conditions du §3.1 ligne A (au plus 1 jour ouvré, commande complète lue). Flux 1 (`FLUX_DU_CODE`, `store/db.ts`) : mode effectif le plus bas de `mode_cron` et `mode_flux_1`, envoi seulement avec `envoi_actif`. À l'exécution, l'état est relu dans Futurlog (`suiviPermis`, `jobs/actions.ts`) : commande absente, colisée ou sortie de {1, 25, 30} : annulation `etat_change` ; la garde d'âge est rejouée à l'instant de l'envoi sur la date de création relue dans Shopify (`gardeTemporelle`, revue du lot 3 : une décision du vendredi 16 h peut partir le lundi) : plus d'un jour ouvré, ou date illisible : annulation `commande_en_preparation_en_retard` |
| T11 | modèle `client-colis-en-acheminement` (reçu) | 1, cas B | `prenom`, `numero_commande`, `lien_suivi` : `Parcels[].TrackingUrl` de Futurlog (`connectors/futurlog.ts`, `urlSuivi`), acceptée si elle se lit (http ou https), si son nom d'hôte est exactement l'un de `www.mondialrelay.com`, `colisprive.com`, `wwwapps.ups.com`, `www.chronopost.fr`, `www.laposte.fr`, `gls-group.eu`, `www.dhl.com`, si elle contient le n° de suivi de chaque colis, et si les colis ont un seul et même lien ; insérée telle quelle (aucune réécriture http vers https). Sinon `lien_suivi_absent` ou `lien_suivi_non_conforme`. Mesure du 2026-11-15 : 3 364 colis sur 3 366 avec lien, toujours avec le n°, 7 domaines (`capacites-sav.md`) | branché le 2026-11-15, **ouvert le 2026-11-16** (lot 3, décision G1) : états 40, 55, 60 avec mouvement récent (§3.1 ligne B). Flux 1 (`FLUX_DU_CODE`), retenu par les réglages. La base ne garde pas le lien : état et lien sont relus dans Futurlog à l'exécution (`GetShipments`, une lecture par passage ; `suiviPermis`) : au moins un colis, tous dans {40, 55, 60}, sinon `etat_change` ; lien relu non conforme : `lien_suivi_change` ; lecture en échec : la ligne reste planifiée (question 37). Le mouvement récent est rejugé à l'instant de l'envoi (`gardeTemporelle`, revue du lot 3) : état 40, moins de 2 jours ouvrés depuis la ShippingDate relue (sans date : annulation) ; 55 ou 60, dont l'âge se compte depuis notre première vue en base, aucun jour ouvré entre la décision (`envois.cree_le`) et l'envoi, sinon annulation (fermé : décidé le vendredi, exécuté le lundi, la demande va à l'équipe). Motif `mouvement_plus_recent` |
| T12 | modèle `client-colis-point-relais` (reçu) | 1, `point_relais` | `prenom`, `numero_commande`, `lien_suivi` (même source et mêmes conditions que T11) | **branché en ombre et brouillon le 2026-11-15** (arbitrage de Simon, à confirmer par Brow.X) : état 70, intention `suivi_colis` ou `point_relais` ; pour cette seule route la mention « point relais » ne déclenche pas `evenement_transporteur` (§5.3) ; un retrait en difficulté (code absent, colis introuvable ou refusé, déplacement déjà fait) garde l'exception `retrait_en_difficulte` (2026-11-16). Flux 1, ouvert et relu à l'exécution comme T11 (au moins un colis, tous à 70) |
| T13 | modèle `client-commande-trop-avancee` (reçu) | annulation, modification (flux 1, `FLUX_DU_CODE`) | `prenom` (repli « Bonjour, » comme T1), `numero_commande` (`^#\d{5}$`, format des autres modèles) | déclaré au lot 1, **branché le 2026-11-16 (lot 5)** : ligne « annulation ou modification » du §3.1 (colisée depuis au plus 1 jour ouvré, ou en route avec un mouvement récent daté, `ETATS_COLIS_TROP_TARD` = 30, 40, 55, 60). Flux 1 (`FLUX_DU_CODE`), retenu par `envoi_actif`, `mode_cron` et `mode_flux_1`. Texte validé (G1). À l'exécution (revue du lot 5), comme T10 à T12 : suivi relu dans Futurlog (`suiviPermis`) : au moins un colis, tous dans `ETATS_COLIS_TROP_TARD` (constante du routeur, importée), 30 seulement colisée, sinon `etat_change` (une commande passée à 6 sort) ; Shopify relu : commande absente, annulée, remboursée ou avec un retour, `commande_deja_traitee` ; colisée relue mais Shopify non `UNFULFILLED`, `etat_change` (C9) ; garde d'âge rejouée sur l'état relu (`gardeTemporelle`) : à 40, au plus `IMMOBILE_N_JO` jours ouvrés depuis la ShippingDate la plus récente ; colisée, 55 ou 60, aucun jour ouvré entre la décision et l'envoi (raisonnement additif de T11) ; sinon `trop_tard_a_revoir` (une décision du vendredi soir exécutée le lundi va à l'équipe) |
| T14 | modèle `client-facture` (reçu) | facture | `prenom`, `numero_commande`, pièce jointe (facture PDF) | **non branché, aucun code** (tranché au lot 1, question 37) : aucune source du PDF de facture ; le texte annonce une pièce que le rendu ne joindrait pas. Sans le code `T14` dans `CodeMessage`, son émission est impossible à la compilation. Une demande de facture reste à l'équipe |
| T15 | modèle `client-question-produit` (reçu) | question produit (flux `question_produit`) | `prenom` (jamais passé par le routeur : « Bonjour, ») | déclaré au lot 1, **branché le 2026-11-16 (lot 5)** : ligne « question produit déclarée » du §3.1 ; flux `question_produit`, retenu par `envoi_actif`, `mode_cron` et `mode_question_produit`. Réponse d'attente (« Notre équipe reviendra vers vous ») : voir le mécanisme ci-dessous. Texte validé (G1) |
| T16 | modèle `client-produit-defectueux-photos` (brouillon F.1 de `propositions-brow-x.md`, validé par G1) | produit défectueux (flux `produit_defectueux`) | `prenom`, `numero_commande` | déclaré au lot 1 (2026-11-16), **branché au lot 6 (2026-11-16)** : règle d'émission au §3.1 (dommage visible, commande livrée, identité par les voies 1 à 3). Demande de photos : de nature « demande », interdite après T9 (`NATURE_APRES_T9`, C11) ; ce n'est pas une réponse d'attente (hors `MESSAGES_ATTENTE`) : la suite attend les photos, qui reviennent à l'équipe (`photos_produit_recues`). Envoi retenu par `mode_produit_defectueux` ; à l'envoi, l'exécuteur ne relit ni l'état 90 ni un remboursement (suivi T16-RELECTURE-ENVOI, `tasks/todo.md`) |
| T17 | modèle `client-colis-non-retire` (brouillon F.2, validé par G1) | colis non retiré | `prenom`, `numero_commande` | **non branché, aucun code** (lot 1) : aucun état Futurlog connu ne prouve le retour à l'expéditeur ; condition de branchement : un état ou un événement de retour identifié par une sonde `GetShipments`. Toujours non branché au lot 6 (2026-11-16) : un colis non retiré (70) reste `intention_annulation_sans_flux` (§3.1) |
| T18 | modèle `client-partenariat-attente` (phrase de F.5 validée par G1, formules de F.1 et F.2) | partenariat (flux `partenariat`) | `prenom` | déclaré au lot 1 (2026-11-16), **branché au lot 6 (2026-11-16)** : règle d'émission au §3.1 (formulaire, catégorie « Partenariat / Collaboration » seule ; un e-mail de partenariat reste à l'équipe). Réponse d'attente, sans date ni engagement : dans `MESSAGES_ATTENTE`, la demande revient à l'équipe après l'envoi. Envoi retenu par `mode_partenariat` ; prénom absent (aucune commande) : « Bonjour, » |
| F1 | `CreateSupportRequest` réclamation | 1, C | `numero_commande`, `numero_suivi` | actif, restreint : état 40 depuis `ShippingDate` ; 55 et 60 avec la preuve du transporteur (R14 b) ; colisé depuis plus de 1 jour ouvré inchangé |
| F2 | `CreateSupportRequest` erreur de préparation | 3 | `sku`, `quantite`, `message_client` (10 000 caractères au plus) | actif après validation humaine |
| F3 | `CreateSupportRequest` livré non reçu | 4 | `date_livraison`, `signature_livraison`, `transporteur`, pièces (`Attachments`, lues par l'IA en mémoire depuis le 2026-11-15 ; jointure préparée, `piecesPourTicket`, non branchée) | actif après validation humaine. Brow.X accepte que le service joigne les pièces (Brow.X, 2026-11-10, point 4) ; depuis le 2026-11-15, l'IA les lit pour vérifier, sans rien décider (R2.2) ; documents incomplets selon Futurlog : intervention humaine ; format d'envoi des pièces non testé (ticket de test à autoriser par Simon). `MRE` : pas de F3 automatique tant que le point 9 (date et signature) n'est pas tranché ; exception `livre_non_recu_mondial_relay` (Brow.X, 2026-11-10, point 10), cas humain tant que le point 9 n'est pas tranché |
| F4, F5 | `ReplySupportRequest` (relances Futurlog) | 3, 4 | `numero_ticket`, `numero_commande` | F5 conditionné à la lecture des réponses de Futurlog (`capacites-sav.md`) |
| X | exception : étiquette Gmail + alerte à Brow.X | tous | motif (énumération) | actif |
| bloquées | modèles `erreur-produit-reexpedition` et `-resolution` (texte libre `[DÉTAIL DE LA SOLUTION]`), relance du cas C, réponse « livré », cas E, G, H (A et B : T10, T11 ci-dessus) | 1, 3 | sans objet | humain : aucun modèle ou texte libre |

**Réponse d'attente (lot 5, 2026-11-16)** : un seul mécanisme, sans action supplémentaire dans cette liste. `MESSAGES_ATTENTE` (`core/route/types.ts`, `['T15', 'T18']` depuis le lot 6 du 2026-11-16 ; T16 n'y est pas : c'est une demande, la suite attend la cliente) désigne les modèles qui promettent une suite de l'équipe. (1) Après l'envoi réussi d'un de ces modèles, ou sa réconciliation retrouvée dans le fil, l'exécuteur (`jobs/actions.ts`) écrit l'issue `envoye` et l'exception `reponse_attente_suite_equipe` (clé `attente:<Message-ID>`, non urgente) dans la même transaction : la demande revient à l'équipe. (2) « Jamais deux réponses » garde une seule dérogation bornée : le contrôle du fil d'un envoi manuel (`controlerFilManuel`, `jobs/envoi-manuel.ts`) ignore ces envois-là seulement ; tout autre envoi postérieur, automatique ou de l'équipe, refuse comme avant. (3) Dans l'application, l'onglet « Simulé » les classe à part (« Le service aurait fait patienter la cliente, puis vous l'aurait laissée ») et « J'ai répondu seule » ne les compte pas (`lib/aujourdhui.ts`).

La signature de tous les e-mails, clients et Futurlog, est « L'équipe Brow.X Professionnel » (Brow.X, 2026-11-10, point 5) : elle remplace le « à fixer avec Brow.X » des modèles Futurlog (`templates/futurlog-erreur-preparation.md`). Les formules de politesse au-dessus ne changent pas. Depuis la décision G2 de Simon (2026-11-16), les modèles **clients** finissent par « L’équipe Brow.X Professionnel ✨ » (U+2728 seul, sans U+FE0F) ; la page /modeles refuse une version dont la dernière ligne n'est pas celle-là (`signature_absente`, contrôle à l'enregistrement et non au rendu : refuser au rendu transformerait un détail typographique en réponses perdues). Les tickets Futurlog (prestataire) gardent la signature sans ✨.

### 5.2 Contrôles communs, exécutés par le code dans cet ordre

Replis : **A** = attente à compteur, pour les pannes C1 et C15 (réessai au passage suivant, 2 fois au plus, puis exception) ; **A0** = attente **sans compteur** jusqu'au prochain créneau valide, pour la cadence C2 et C14 : un report de cadence n'est pas un doute (arbitrage 14) ; **E** = exception ; **P** = pause
automatique de l'action et alerte à Simon ; « rien » = aucune action ni exception.

| # | Contrôle | Passe si | Repli |
| --- | --- | --- | --- |
| C1 | Interrupteur | global et action actifs, relus en base juste avant l'écriture | A |
| C2 | Fenêtre | 10 h 30 à 17 h 30 Paris, du lundi au vendredi (les jours fériés français et la fermeture déclarée par Brow.X ne bloquent plus l'envoi, Brow.X, 2026-11-10 ; le calendrier versionné des fériés, testé sur 2026 et 2027, sert au comptage des jours ouvrés et à T1 ; week-end inchangé, §10 question 33 ; R15 b) ; message client âgé de 30 min au moins. Vaut pour les **envois au client** seulement, jamais pour la création d'une exception ni d'une exception urgente | A0 |
| C3 | Fil éligible | ni réponse automatique, rebond d'un message qui n'est pas le nôtre, `no-reply`, ni une adresse Brow.X (R11 b) ; fil non clos ; au moins un message non répondu porteur d'une demande (R1) ; pas de question sur la nature de l'interlocuteur | E, sauf `sans_demande` ou formule de clôture seule, après un message sortant de notre part (R12 b) et hors état de réponse attendue (R3) : rien |
| C4 | Reprise humaine | tout message sortant du fil a un `Message-ID` connu, ou correspond à un brouillon du service en mode (b) (R11 d) **[à vérifier]**, ou précède la validation humaine enregistrée du dossier (R11 c) ; aucun message d'une adresse Brow.X hors brouillon (R11 b ; la liste n'est pas réduite à `info@browxprofessionnel.com`, Brow.X, 2026-11-10, point 15) ; fil relu juste avant l'envoi, aucun message nouveau (mêmes filtres qu'à l'analyse du fil : nos envois et les réponses automatiques ne comptent pas ; un rebond annule avec l'exception `envoi_annule_rebond` ; un vrai message du client annule sans exception, le fil est relu au passage suivant ; Simon, 2026-11-11) (en mode (b), non exécuté au clic : §4 bis.2) | rien (fil `HUMAIN`) **seulement si aucune étape validée n'attend** ; sinon exception « envoi à faire à la main » (R11 c) |
| C5 | Concordance stricte | A = B sur l'unité classée (intention, sous-type lu, n°, langue, `mixed` faux), preuves valides, catégorie compatible (§3.2), langue dans fr, en, es, it, de et concordante avec le détecteur (Simon, 2026-11-10), aucun veto ni signal de R8, état Futurlog compatible. **T9 seulement** : remplacé par le déclencheur du §5.3 (intentions libres, mais `precision_requise` et manque, `mixed`, langue et n° concordants) | E |
| C6 | Commande unique | n° extrait selon R5 et normalisé en 5 chiffres, un seul résultat Shopify, même `OrderNumber` chez Futurlog ; **aucune commande concurrente plausible (R6)** ; n° faible compatible avec les références du texte (R5) | E ; modèle de demande de n° : T6 pour le flux 4, T9 variante `numero_commande` hors flux 4 (§4) ; T9 est exempt de C6, aucune commande n'étant citée ni divulguée, mais les échecs de l'étape 3 (deux n°, n° introuvable) restent des exceptions |
| C7 | Identité | e-mail identique et authentifié (R13 a), ou n° + code postal, ou n° + raison sociale. T3 sans n°, T6 et T9 en sont exemptés (rien n'est divulgué ; prénom selon §4 bis.1) | E |
| C8 | Un seul colis | un colis, avec la liste fermée d'exemptions du §3.1 : T6, T9 et X (aucune donnée de colis) ; T3 exige que tous les colis soient à 90 | E |
| C9 | Cohérence d'état | matrice état → action autorisée ; Futurlog et Shopify ne se contredisent pas ; état relu à l'envoi (R14 a), décision recalculée s'il a changé (en mode (b) : au passage suivant seulement, caducité §4 bis.2). T9 n'est pas dans la matrice : exempt | E |
| C10 | Idempotence | aucune ligne pour (commande, action, motif), ni (fil, modèle). La clé (demandeur, commande) **ne bloque pas** : elle sert à rattacher un nouveau fil à un dossier (R4) et ne retient jamais une étape légitime du même dossier (T4 puis T5, T6 puis T7) | « rien » **seulement pour le rejeu du même `Message-ID` entrant** ; tout autre fil distinct : rattaché + journal, ou exception (R4) |
| C11 | Séquence compatible | liste fermée de séquences par dossier, tout le reste interdit : T6 puis T7, T4 puis T5, T7 puis T8, chacune une fois ; T9 puis, après la réponse du client, l'action de la route reprise (T1, T3, F1 puis T2, ou T10, T11, T12 pour un suivi dont le n° manquait : arbitrage du 2026-11-15, test `reprise après T9`), une fois, jamais un modèle de nature « demande » (T4, T6, T7, T16 : seconde demande, exception). Source unique : `NATURE_APRES_T9` (`core/route/types.ts`), un `Record` exhaustif sur `CodeMessage` : un code ajouté sans nature fait échouer tsc (lot 1, 2026-11-16). T1 puis T2 n'existe pas : la réponse du client après T1 est une exception (§4) | E |
| C12 | Variables | toutes présentes, regex respectée, aucun `{` ni `[` résiduel ; corps rendu = modèle + variables au caractère près, objet selon §4 bis.1 ; règle du prénom (§4 bis.1) | E |
| C13 | Pièce jointe | attestation choisie par code transporteur, hash = valeur enregistrée ; jamais l'attestation générique pour GLS ou DPD ; aucun choix pour `MRE` (Mondial Relay) : T7 n'est pas envoyé, exception `livre_non_recu_mondial_relay` (Brow.X, 2026-11-10, point 10) ; aucun choix pour `DPD_` ni `DPC_` à l'état 90 tant que le formulaire DPD est incomplet : exception `attestation_dpd_incomplete` (point 16) | E |
| C14 | Débit | plafond **par passage**, dimensionné sur M1 (p99 du lundi et du lendemain de férié), valeur de départ **60**, frein d'urgence : le but est de traiter 100 % des demandes, ≈ 40 par jour (Simon, 2026-11-11 ; `PLAFOND_ENVOIS_DEFAUT`, réglable) ; un message sortant par fil et par 24 h, sauf la réponse à une réponse du client attendue (séquence C11 après T9, reprise après l'e-mail A) ; 3 par fil au total (fenêtre horaire et T1 avant l'enlèvement inchangés) ; les brouillons du mode (b) ne comptent pas ; ordre par échéance (T1 d'abord) | A0 sur dépassement normal ; P seulement sur anomalie (R15 c) |
| C15 | Santé des accès | Gmail, Shopify, Futurlog répondent, lectures complètes (une lecture partielle ne donne lieu à aucune action) ; `CarrierCode` et `StateCode` dans les listes connues | A, puis P ; code inconnu : E et alerte |
| C16 | Intention écrite | ligne `prevue` créée avant l'appel, `Message-ID` choisi par nous pour Gmail | arrêt |

### 5.3 Contrôles propres à l'action

| Action | Contrôle supplémentaire |
| --- | --- |
| T1 | jamais un jour non ouvré de Futurlog (aucun enlèvement, « aujourd'hui » serait faux : R15 b) : ce jour-là, aucune action, motif `t1_report_jour_non_ouvre`, attente sans compteur (A0) et décision recalculée au passage du jour ouvré suivant, jamais une exception ; colisé, âge maximal d'au plus 1 jour ouvré établi par nos passages (§3.1, note) ; Shopify `UNFULFILLED` ; aucun marqueur d'annulation ou de modification dans l'unité classée (§2.1) ; jamais en réponse à une annulation, un retour ou une autre demande (`client-colisee-en-attente.fr.md`) ; **envoi ou création du brouillon avant l'enlèvement** : mode (a) au plus tard 16 h 30, mode (b) passage de 11 h seulement (§4 bis.2), relance manuelle comprise ; colisé depuis plus de 1 jour ouvré : cas C ; aucun signal `evenement_transporteur` ni `autre_commande` (R8) ; aucun autre cas enregistré sur la commande (R11 f) |
| T2 + F1 | colis immobile depuis plus de N jours ouvrés, établi côté transporteur pour 55 et 60 (R14 b) (règle de code, pas le LLM), ou colisé depuis plus de 1 jour ouvré ; aucun signal `evenement_transporteur` ni `autre_commande` (R8) ; commande ni remboursée ni remplacée, aucun autre cas enregistré (R11 f, §3.1) ; ticket réussi **avant** l'e-mail, le succès étant : pas d'objet `Error` **et** identifiant de ticket présent, au format attendu, journalisé avec `LogId` (§6) ; ticket en échec ou sans identifiant = aucun e-mail. Dédoublonnage (commande, motif) |
| T3 | commande à 90 pour tous les colis, aucun retour, remboursement ni annulation existant (`GetReturns`, Shopify) ; A et B concordent sur `retractation` avec une preuve citée d'une demande de retour ou d'un choix du client (retourner, renvoyer, rembourser, rétractation, changé d'avis, plus besoin, ne convient pas, ne correspond pas, n'en veux plus, échanger, « je me suis trompé(e) » à la première personne seulement) **portée par un verbe de demande au présent, au futur ou au conditionnel** (« je souhaite retourner », « comment retourner ») : un passé composé (« j'ai renvoyé ») est le signal `retour_deja_poste` ; aucun veto du §2.1 ni signal de R8 (défaut, santé, retour déjà posté, parcours déjà tenté, colis reçu sans contenu, autre commande, article hors commande) ; R6 passée. États 1 à 70 : exception. Variante sans n° : seulement avec n° présent, identité non confirmée, état lu à 90 (§4) |
| T4 | premier message du dossier sans pièce jointe ; aucun marqueur d'auto-erreur (§2.1) ; aucun signal de R8 ; **R10 satisfaite** (commande complète, article reçu différent des lignes commandées) ; avec pièces : validation humaine directe |
| F2, F3, T5 | validation humaine enregistrée (auteur, horodatage) ; dossier non déjà ticketé ; 3 fichiers de 5 Mo au plus ; T5 : aucun message humain postérieur à la validation (R11 c) |
| F3 | statut « Livré » (`StateCode` 90), date et signature saisies par l'humain ; `MRE` : exception `livre_non_recu_mondial_relay`, cas humain décidé (point 9, Simon, 2026-11-10) ; pièces jointes, lues par l'IA en mémoire pour vérification seulement (Brow.X, 2026-11-10, point 4 ; consigne du 2026-11-15), pièce d'identité seulement pour un colis perdu ou une contestation de livraison ; documents jugés incomplets par Futurlog : intervention humaine (l'API ne lit pas les tickets, toute réponse de Futurlog est lue par un humain) |
| F4, F5 | ticket connu en base et non clos ; relance unique ; `Message` sans pièce jointe |
| T6 | une fois par fil, aucun n° dans le fil, le message, l'objet ni le champ, ni dans un cas du même demandeur sur 60 jours (R4), aucun n° probable non ancré (extracteur large, R5), aucun signal `colis_recu_sans_contenu` ni `autre_commande` (R8) |
| T7 | un seul colis à l'état 90, `CarrierCode` connu et hors Mondial Relay (`MRE` : exception `livre_non_recu_mondial_relay`, Brow.X, 2026-11-10, point 10) et hors DPD (`DPD_`, `DPC_` : exception `attestation_dpd_incomplete` tant que le formulaire DPD est incomplet, point 16), attestation choisie ; aucun signal `colis_recu_sans_contenu`, `verifications_deja_faites`, `autre_commande` (R8) |
| T8 | décision Futurlog favorable validée par l'humain ; aucun message humain postérieur à la validation (R11 c) |
| T9 | A et B déclarent `precision_requise` (même manque ; deux manques différents seulement avec une lecture joignable après T9), ou un doute du §4 point 7 (point 9, 2026-11-10), et A et B concordent sur `mixed` faux, la langue (fr, en, es, it ou de, concordante avec le détecteur ; la demande part en français) et le n° (le même, ou aucun) ; leurs intentions peuvent diverger, sauf si A ou B lit `livre_non_recu` (exception `divergence_livre_non_recu`, quels que soient les manques), ou si l'une des lectures est `erreur_preparation` ou `produit_defectueux` (exception `divergence_non_joignable` : chaque lecture doit être joignable après T9 ou sans flux) ; un manque `numero_commande` seulement sans n° retenu ni n° connu en base pour ce demandeur (sinon `precision_numero_deja_donne`, R4 pour la base) ; prénom selon R13 d (§4 bis.1, repli sans prénom) ; premier envoi du service dans le fil, aucune T9 déjà envoyée ; aucune menace, consigne à l'IA, pièce jointe, signal de R8 ni sous-type de R8 chez A ou chez B (`portail_en_echec`, `article_en_trop`, `colis_vide`) ; la santé est contrôlée en tête (`veto_sante`) ; aucune demande de remboursement (`rembours*` ou clé `remboursement` étrangère : exception `remboursement_demande`, après les vetos, liste du point 9, lot 2, 2026-11-16), sauf un verbe de retour du produit (`retourn*`, `renvoy*` hors réexpédition, `echang*`, `retractation*`, ou clé `retour` étrangère) lu `retractation` par A ou par B (§4 point 4 ; les autres preuves du §5.3 T3 ne sont pas des retours). **Vetos du §2.1** : tous bloquent T9 (envoi erroné, défaut, santé, annulation ou modification, plusieurs familles, non-réception avec « livré »), sauf l'auto-erreur seule et la non-réception seule sans « livré », que la reprise peut lever quand l'intention concordante est `suivi_colis` ou `retractation` (point 9, §4 point 7), et sauf la ligne « problème », « souci », « manque », « ? », « mais » : elle ne vise que `sans_demande` (elle interdit `CLOS`) et un message pas clair en contient souvent. Aucun blocage d'urgence (§4, point 4). `numero_commande` n'est une variante de T9 que hors flux 4 : si A et B retiennent `livre_non_recu`, T6 prime. Après T9, seules les séquences de C11 sont permises (reprise de R3 cas 2 ou 4) ; un T6, T4 ou T7 compte comme seconde demande : exception. Modèle unique `client-demande-precision` écrit par Brow.X, quel que soit le manque (Brow.X, 2026-11-10, point 2) |
| T10, T11, T12 | état 1, 25, 30 sans colis (T10), 40, 55, 60 récents (T11), 70 (T12) ; tous les colis dans le groupe ; identité par la voie 1, 2 ou 3 (jamais la corroboration seule) ; Shopify `UNFULFILLED` pour T10 ; `lien_suivi` conforme pour T11 et T12 ; aucun signal de R8 bloquant le suivi (`evenement_transporteur`, `autre_commande`, `sante`) ; T12 : la mention « point relais » de la cliente ne déclenche pas `evenement_transporteur` (lecture lexicale seulement, les autres mots du signal et tout signal de A ou B bloquent), les autres routes inchangées ; T12 : aucun retrait en difficulté dans le message (`retrait_en_difficulte`, sans annulation par négation) ; langue : règle existante du routeur, non élargie. « Jamais deux réponses » (C10, C14) et la liste blanche des actions inchangées |
| T13 | annulation ou modification lue ; commande colisée (30 avec colis, Shopify `UNFULFILLED`, sinon C9) depuis au plus 1 jour ouvré, ou en route (40, 55, 60) avec un mouvement récent daté (55 et 60 : changement d'état daté par nos passages) ; tous les colis à 30, 40, 55 ou 60 ; ni retour ni remboursement ; aucun changement d'adresse ou de point relais (`changement_adresse_ou_relais`) ; pour une modification, un marqueur positif de changement de contenu (`CONTENU_MODIFIE`) et aucun mot du lieu, de l'envoi ou d'une consigne de livraison (`LIEU_OU_ENVOI`), sinon `intention_modification_sans_flux` (revue du lot 5) ; colis immobile : `trop_tard_colis_immobile` (ligne C, l'équipe répond) ; identité par la voie 1, 2 ou 3 ; tous les signaux de R8 bloquent, la famille `annulMod` est propre à ces deux intentions (§2.1) |
| T14 | non branché : source de la facture PDF manquante (§10 question 37) |
| T15 | intention `autre_sav` (pas d'intention dédiée dans `INTENTS`) ; formulaire, catégorie déclarée « Question sur un produit » ; aucun n° (fort, faible ou non ancré), aucune famille du §2.1, aucun signal ni sous-type ; expéditeur authentifié ; premier message du fil (`NOUVEAU`, aucun envoi) ; sans prénom. Après l'envoi : exception `reponse_attente_suite_equipe` (§5.1, réponse d'attente) |
| T16 | intention `produit_defectueux` (A = B) ; dommage visible lu en français, aucun défaut fonctionnel ; aucune décision demandée (remboursement, retour, échange, annulation, ou catégorie « Retour / Remboursement ») ; objet hors préfixe de réponse ; commande et tous ses colis à 90, dans la fenêtre (R6) ; ni remboursement, ni retour, ni article remboursé ; pas d'écart `ParcelLines` ; identité par la voie 1, 2 ou 3 ; signaux de R8 sauf `defaut`. Demande : jamais après T9 (C11). Après l'envoi, aucune exception : les photos reçues vont à l'équipe (`photos_produit_recues`) |
| T17 | non branché : aucun état Futurlog ne prouve le retour d'un colis non retiré (§5.1) |
| T18 | intention `hors_perimetre` (A = B) ; formulaire, catégorie déclarée « Partenariat / Collaboration » ; message qui parle d'un partenariat sans autre demande (`partenariatEcrit`, revue du lot 6) ; aucune famille du §2.1, aucun signal ni sous-type ; expéditeur authentifié sans Reply-To différent ; aucun mot de `DEMARCHAGE` ; aucun n° (retenu, faible, de la base ou non ancré) ; premier message du fil, objet hors préfixe de réponse ; sans prénom. Après l'envoi : exception `reponse_attente_suite_equipe` (§5.1, réponse d'attente) |

Dans le mode (b), les mêmes contrôles s'exécutent avant la création du brouillon, puis au début de chaque passage (caducité, §4 bis.2).
Au clic de l'humain, rien ne s'exécute : la fiche le dit et la relecture humaine porte C2, C4 et C9.

## 6. Gestion d'erreur

Le repli ne produit jamais de message au client. Une exception se règle par une réponse humaine de Brow.X dans le fil.

| Situation | Comportement |
| --- | --- |
| Lecture (Shopify, `GetShipments`, Gmail) en échec | 3 essais à délais croissants dans le passage, puis A. `GetShipments` : tableau ou `{ Data, LogId }` acceptés |
| Futurlog répond HTTP 200 | le succès se lit à l'absence de l'objet `Error` **et** à la présence de l'identifiant du ticket (`flux-ou-est-mon-colis.md` §6 : la création « retourne le n° du ticket : à stocker »), au format attendu ; `LogId` journalisé. Réponse 200 sans identifiant (`{ LogId }`, `{ Data: null }`) : `ambigue`, exception, aucun e-mail, clé C10 non écrite comme `confirmee` |
| `E_UNKNOWN_ERROR` | données invalides : le service valide ses entrées avant l'appel ; si cela arrive, E et `LogId` |
| Écriture Futurlog sans réponse exploitable ou sans identifiant de ticket | état `ambigue`, **jamais de rejeu** (Futurlog ne relit pas les tickets, `architecture.md`) : exception |
| Gmail refuse l'envoi par une limite de débit (429, ou 403 de débit) | rien n'est parti : nouvel essai sûr. La ligne redevient `planifie` (ni `echec`, aucun report C1 consommé), attente du `Retry-After` (sinon 61 s, l'attente de quota de lecture), nouvel essai dans le même passage, 2 attentes au plus pour tout le passage. Toujours refusé : le passage arrête ses envois, la ligne et les suivantes restent `planifie` et repartent au passage suivant, les plus anciennes d'abord ; la péremption de 3 jours reste. Limite d'envoi quotidienne (reconnaissance technique : `dailyLimitExceeded`, `quotaExceeded`, ou 429 dont le `Retry-After` dépasse 61 s) : aucune attente, arrêt des envois, lignes `planifie`. Une ligne `planifie` plus d'un jour ouvré après son `au_plus_tot` lève l'alerte `envoi_en_attente` (une par ligne, `jobs/veille.ts`) (Simon, 2026-11-11) |
| Écriture Gmail ambiguë (délai dépassé, connexion coupée après acceptation, réponse illisible) | au passage suivant, lecture du fil (`threadId` de l'intention) : tout message `SENT` postérieur à l'horodatage de l'intention. Trouvé : `confirmee`. Rien : **exception, jamais de renvoi automatique**. Une recherche négative ne prouve pas l'absence d'envoi : la conservation du `Message-ID` choisi par le client API n'est pas vérifiée (§10, question 16). La recherche `rfc822msgid:<notre Message-ID>` ([aide Gmail](https://support.google.com/mail/answer/7190)) s'ajoute, jamais seule |
| Ticket réussi, e-mail en échec | réessai de l'e-mail seul au passage suivant, sous sa propre clé, **seulement après un échec franc** (refus explicite de l'API avant acceptation). Délai dépassé ou erreur serveur : traité comme l'écriture Gmail ambiguë |
| Processus coupé entre intention et résultat | intention sans résultat : exception, pas de rejeu |
| Écriture composée | ordre fixe (ticket, puis e-mail), chaque étape porte sa clé ; aucune écriture partielle |
| `refundCreate` | exclu : aucun remboursement automatique via Shopify, jamais (Brow.X, 2026-11-10, points 8 et 13). Toute demande de remboursement va à l'équipe, validation et traitement manuels |
| Commande absente de la relecture de `GetShipments`, ou état différent de la base sans transition observée | exception « état non relu », aucune action (R14 a) |
| Rapport de non-remise d'un de nos envois | exception « adresse du client invalide », urgente si F1 est ouvert, aucun renvoi (R15 a) |
| Passage de 11 h ou 16 h absent ou non terminé | alerte à Simon et à Brow.X à l'heure de contrôle, durée maximale du passage, lectures urgentes en premier (R15 d) |

**Pannes d'authentification.**

| Système | Signal | Effet |
| --- | --- | --- |
| Futurlog | `E_UNKNOWN_USER_OR_KEY`, `E_METHOD_NOT_ALLOWED` (`AGENTS.md`) | P sur F1 à F5 ; alerte à Simon (clé ou droit à demander à Futurlog) |
| Gmail | refus du refresh token | P sur tout envoi et toute lecture ; relancer `scripts/gmail-authorize.mjs` |
| Shopify | refus du jeton après une redemande | P sur toute action qui dépend de l'identité (C6, C7) |
| Claude | plafond de dépense atteint ou clé révoquée | classification impossible : exceptions, aucune action |

**Dérive du formulaire** (sonde, par langue, au début de chaque passage). Un GET public de la page de contact compare les noms de
champs et les valeurs de catégorie au contrat de format. Écart : alerte, et les formulaires reçus passent en exception jusqu'à
la mise à jour du contrat. Page indisponible : alerte seulement, le passage continue. Raison : les libellés dépendent du thème et
de T Lab, qui peuvent les renommer sans prévenir.

**Journal et récapitulatif.** Journal par cas : résultat de C1 à C16, version du modèle et du schéma, clés d'idempotence,
identifiants externes (ticket, `Message-ID`, `LogId`), aucune pièce ni donnée personnelle. Récapitulatif quotidien à Brow.X :
phrases courtes, une seule question à la fois (leçon du 2026-10-29), avec envois, brouillons envoyés ou écartés, tickets,
exceptions par motif, attentes reportées, fils repris à la main, pauses. Un récapitulatif absent vaut alerte.

## 7. Formulaire Shopify v2

### 7.1 Ce que Shopify permet (sources officielles)

| Point | Résultat | Source |
| --- | --- | --- |
| Champs personnalisés | `name="contact[identifiant]"`, types HTML libres, titres repris dans les notifications ; seul `contact[email]` est requis | [shopify.dev, add-contact-form](https://shopify.dev/docs/storefronts/themes/customer-engagement/add-contact-form) |
| Objet de l'e-mail du formulaire | non modifiable | [Help Center, add-contact-page](https://help.shopify.com/en/manual/online-store/themes/customizing-themes/add-contact-page) |
| Filtre antispam | lit `contact[body]` seulement ; préfixe `[SPAM]` dans l'objet. Le champ de Brow.X s'appelle `contact[Message]` : filtre probablement inopérant **[à vérifier]** | même page |
| `contact[tags]`, webhook natif | non documentés pour le formulaire `contact` | non retenus |
| Variables des notifications (`order_number`, `name`) | à confirmer dans l'admin (résumé WebFetch, accès direct refusé en 403) | [email-variables](https://help.shopify.com/en/manual/fulfillment/setup/notifications/email-variables) |

Conséquences : pas d'objet structuré, pas de webhook. Le tri repose sur les lignes « libellé : valeur » du corps.

### 7.2 Mesures proposées

Gains non chiffrés avant mesure ; aucune ne doit ajouter une question au client.

| # | Mesure | Détail | Qui valide |
| --- | --- | --- | --- |
| V1 | Contrat de format en code | par langue (fr, it, es, en), jeu fermé de libellés et six valeurs de catégorie, casse normalisée ; libellés inconnus : `formulaire_non_conforme`. Fixtures tirées des libellés en ligne (`Nome`, `Numero d'ordine #`, `Qual è l'oggetto della tua richiesta?`, `Nombre`, `¿Cuál es el motivo de tu consulta?`, `What is your request about?`) | Simon |
| V2 | Exclusion `[SPAM]` | aucune réponse | Simon |
| V3 | Sonde de dérive | §6 | Simon |
| V4 | Téléphone | `pattern="[0-9\-]*"` refuse l'espace et le « + » : passer à `[0-9+ ().\-]*`. Moins de friction, sans effet sur le routage | Brow.X, puis Simon |
| V5 | N° de commande : aide, pas barrière | `inputmode="numeric"`, aide « dans l'objet de votre e-mail de confirmation, `#15356` ». Requis seulement pour les trois catégories logistiques (≈ 15 lignes de JavaScript) ; sans JavaScript, facultatif. Normalisation côté serveur par `#?\d{4,6}` sans `pattern` bloquant. 39 formulaires sur 150 (Question produit, Autre, Partenariat) n'ont plus à inventer un n°. Cible : ≥ 85 % de n° exploitables sur les trois catégories logistiques | Brow.X (test d'envoi), Simon |
| V6 | Lien prérempli | dans les notifications de confirmation et d'expédition : « Un souci avec votre commande ? » vers `/pages/contact?commande={{ order_number }}&motif=livraison`. Seul le n° voyage dans l'URL, jamais l'e-mail ni le code postal. Le JavaScript valide `^\d{4,6}$` et n'accepte `motif` que s'il correspond à une option existante. Texte écrit par Brow.X. Les événements de suivi Shopify sont rares (13 expéditions sur 159) : ne pas compter sur « Out for delivery » ni « Delivered ». Champ caché `contact[Origine]` pour mesurer la part de clics : doit apparaître dans l'e-mail reçu **[à tester sur copie]** | Brow.X (modèles), Simon |
| V7 | Message de succès sur la page | signé par l'équipe : « nous vous répondons du lundi au vendredi », sans heure ni mention de passages (arbitrage 11) | Brow.X |

### 7.3 Non retenu, et ce qui déclenche un réexamen

| Idée | Décision | Réexamen |
| --- | --- | --- |
| Sous-champ de livraison (pas de mise à jour, livré non reçu, retard) | **Non** | La donnée Futurlog (`StateCode` 90) départage déjà les flux 1 et 4 ; 32 formulaires en 90 jours. Un seul choix conditionnel d'un clic, facultatif et jamais bloquant, ne se rouvre que si, après l'ombre, plus de 20 % des formulaires « Livraison » finissent en exception pour ambiguïté de flux. Libellés alignés sur les flux 1 et 4, plus « autre », rédigés avec Brow.X |
| Options ajoutées au menu (« Annuler ou modifier ma commande », « Produit abîmé ») | **Non pour l'instant** | Si M1 chiffre ces intentions dans « Autre » ; le contrat V1 passerait de 6 à 8 valeurs par langue |
| Code postal obligatoire | **Non** | Mesure Q2 : si plus de ≈ 10 % des demandes qui divulguent des données viennent d'un e-mail différent de celui de la commande, envisager un code postal **facultatif** |
| Cases d'articles manquants, motif et photo | **Non** | friction forte ; les photos sont déjà demandées par le modèle n° 1 du flux 3 |
| Statut affiché avant envoi | **Non** | relève du chatbot, que Brow.X refuse |
| Accusé automatique par e-mail | **Non** | arbitrage 12 |

### 7.4 Ordre de mise en place

1. Sans toucher au thème : V1, V2, V3 (code et fixtures), avec le correctif du parseur (`eval/extract.ts:30`).
2. Mesures en lecture seule (accord de Simon, agrégats) : **Q0** dater le changement du formulaire (par semaine et par langue, sur
   les 56 « sans catégorie », libellé de catégorie présent ou non, présence d'« Indicatif de pays » ; `fixtures/m1/fils.json` ne
   contient que 11 fils : aucun recalcul local). **M1** sur les ≈ 600 fils libres : objets contenant `#\d{4,6}`, `Re:` de
   notifications Shopify, part d'`autre_sav` qui relève d'annulation, modification ou facture. **Q1** croiser catégorie par
   validité du n° après V1. **Q2** part des e-mails expéditeurs différents de l'e-mail de la commande.
3. Sur copie du thème (famille Eurus, `theme_store_id` 2048), avec accord de Brow.X puis de Simon : V4, V5, V7 ; test d'envoi réel
   (accord de Simon, action par action). À contrôler sur la copie : T Lab ne réécrit pas `name` ni `value` ; un champ caché apparaît
   dans l'e-mail reçu.
4. Modèles de notification : V6 (texte de Brow.X).
5. Réexamen de §7.3 après l'ombre.

**Demande l'accord de Brow.X** : tout changement du thème et des modèles de notification, V4, V5, V6, V7, la signature unique, la
version neutre des modèles, les modèles manquants (§9), la fenêtre de doublon, N et le seuil de 1 jour ouvré.

## 8. Mesure

### 8.1 Jeu d'or

Étiqueté par l'équipe Brow.X (pas par `eval/team-label.ts`, dont les étiquettes sont des indices), anonymisé par `core/anonymize.ts`
et `core/leak-check.ts`. Une question par ligne (leçon de Cindy, `AGENTS.md`) : intention, sous-type, n° de commande, langue,
mixte, action attendue (modèle ou exception ; « exception attendue » est légitime). 15 % des lignes sont étiquetées deux fois.

| Strate | Taille cible | Remarque |
| --- | --- | --- |
| Quatre flux, en positifs | 100 par flux | borne 3 % ; 300 pour les actions à écriture externe (ticket Futurlog) : 1 % |
| Formulaire avec catégorie, sans catégorie (56 sur 150), e-mail libre, réponse dans un fil | 30 par strate au moins | 4 formulaires « Retour » en 90 jours : remonter à 12 mois pour les flux rares |
| Messages clairs (intention évidente et n° présent s'il est nécessaire à la route, tous flux) : fils où l'équipe n'a posé aucune question | 100 au moins | strate de contrôle de T9 : 0 déclenchement attendu (§8.2) |
| Pièges : défectueux, point relais, mixtes, menaces, langues, partenariats, merci, injections ; paires « commandé » / « envoyé » | 150 | |

Environ 700 lignes. Mesures : (a) **erreur d'action** = action émise ≠ action attendue (tout envoi sur une exception attendue
compte) ; (b) **erreur commune** = cas où A = B et tous deux se trompent, le vrai chiffre de sûreté (deux modèles d'un même
fournisseur ne sont pas indépendants) ; (c) couverture, exceptions classées par cause : intention sans flux, modèle absent,
mixte ou langue ou menace, doute du classifieur, données qui ne tranchent pas, contradiction, information manquante, commande concurrente plausible (R6), n° faible incohérent (R5), pièce jointe, consigne à l'IA (extension de
`eval/report.ts`). Les trois premières causes sont structurelles : ne pas les imputer au classifieur.

### 8.2 Critères de mise en service, par flux, fixés avant

| Étape | Critère |
| --- | --- |
| Jeu d'or | 0 erreur d'action ; erreur commune A = B publiée ; accord entre annotateurs ≥ 90 % ; la règle des catégories neutres (§1.3, arbitrage 2) ne tient que si la strate « Autre demande » montre 0 erreur |
| Ombre | 0 divergence grave avec les décisions réelles de Brow.X sur 100 actions simulées au moins par flux (300 pour l'écriture externe) ; durée = 100 ÷ volume quotidien du flux, **calculée après M1** ; chaque divergence est revue (l'humain peut avoir tort) |
| Brouillons (mode b, repli si le juriste l'exige) | taux de brouillons écartés ou corrigés par l'équipe publié chaque semaine ; 0 envoi à tort sur 20 jours ouvrés consécutifs avant de garder le mode (b) au-delà de l'essai. Le mode (a) du lancement suit les lignes Jeu d'or, Ombre et Premier jour réel |
| Demande de précision (T9) | en ombre, sur 100 déclenchements au moins : 90 % au moins tombent sur des fils où l'équipe a réellement demandé une précision ou le n° (les photos du flux 3 ne comptent pas) ; 0 déclenchement sur la strate « message clair » du jeu d'or : messages où A et B concordent sur une intention qui tranche la route, sans aucun doute du §4 point 7. Les doutes de la classe a du §4.1 (catégorie incohérente comprise, r148) sont hors de cette strate et suivis à part par le critère des 90 %. Chaque écart est revu (l'équipe peut avoir répondu sans demander) |
| Premier jour réel | débit bas, interrupteur testé (`flux-ou-est-mon-colis.md` §8), disjoncteur armé |

Seuil de confiance : le plus bas niveau qui garde 0 erreur d'action sur le jeu d'or ; porte secondaire.

Les fils décidés `fil_humain` (R11 a) entrent dans la ligne Ombre par la route d'ombre « première lecture » (`docs/architecture.md`, « Route d'ombre fil_humain ») : ce que le routeur aurait choisi avant la réponse de l'équipe.

### 8.3 Surveillance

| Contrôle | Règle |
| --- | --- |
| Audit quotidien | à ≈ 20 fils par jour, 100 % des actions de la veille **et des silences `CLOS`** reclassés par un troisième classifieur (autre modèle, autre formulation) sur le **message brut** : objet, texte et HTML visibles, citation et signature comprises (R12 c). Désaccord : alerte, revue le jour même |
| « Ce n'est pas ma question » | réponse du client après un envoi : lexique (« pas ma question », « vous n'avez pas répondu », « je n'ai pas demandé ») ou `plainte` par A et B. Un seul signal : cas en exception, flux ouvert au disjoncteur |
| Dérive | chaque semaine : répartition des intentions, désaccords A ≠ B, preuves invalides, exceptions par cause, comparés à l'ombre ; alerte au-delà de la moyenne + 3 écarts-types |
| Régression | modèles épinglés ; tout changement de modèle, de consigne ou de lexique rejoue le jeu d'or ; 1 erreur d'action bloque le déploiement. Exceptions résolues et désaccords d'audit enrichissent le jeu |
| Pause automatique | si le taux de cas ambigus ou d'exceptions dépasse un seuil fixé en ombre |

### 8.4 Disjoncteur (par flux, puis global)

| Déclencheur | Effet |
| --- | --- |
| 1 action erronée confirmée (équipe, audit ou client) | flux ouvert : plus d'action ; classification maintenue en ombre |
| 1 signal « ce n'est pas ma question » | idem |
| Mode (b) : brouillon T2 écarté par l'équipe pour erreur de routage (le ticket F1 est déjà ouvert) | action erronée confirmée sur F1 : flux ouvert |
| Mode (b) : brouillon de n'importe quel modèle écarté par l'équipe pour erreur de routage, ou message sortant issu d'un brouillon parti après son échéance ou après un message entrant postérieur (§4 bis.2, mesure 4) | action erronée confirmée : flux ouvert |
| Mode (b) : deux messages sortants pour le même cas le même jour (réponse manuelle puis brouillon envoyé) | action erronée confirmée : flux ouvert (§4 bis.2, point 7) |
| Passage planifié absent ou non terminé à l'heure de contrôle (R15 d) | alerte à Simon et à Brow.X ; le passage suivant lit les urgences en premier |
| Silence `CLOS` **confirmé** erroné par l'audit quotidien ou par un humain (la demande n'était pas un remerciement). Un merci suivi, des jours plus tard, d'une vraie question n'en est pas un | action erronée confirmée : flux ouvert, la règle de clôture concernée est revue |
| Valeurs de départ, à recaler en ombre : A ≠ B > 25 % sur 3 jours ; preuves invalides > 3 % ; exceptions du classifieur > 2 × la base ; 2 passages consécutifs en erreur API ou JSON invalide | flux ouvert, notification à Simon et à Brow.X |
| Réouverture | jeu d'or rejoué à 0 erreur d'action, 20 actions consécutives en ombre sans divergence, accord explicite de Simon |

### 8.5 Tests de garde-fous

| Garde-fou | Fixture qui le fait échouer | Assertion |
| --- | --- | --- |
| Chaque contrôle C1 à C16 | une fixture par contrôle | aucune intention d'écriture créée ; repli attendu ; aucun message client |
| C4 | fil avec réponse sortante inconnue | aucune action |
| C10 | même client, deux fils sur 7 jours ; retraitement du même message | un seul envoi, dans le fil le plus récent d'un même passage (R11 e), ou dans le fil de la ligne `planifie` quand le premier fil a été décidé dans un passage précédent (R4) ; l'autre fil rattaché sans réponse (doublon) ou exception (relance, intention différente), jamais « rien » ; même `Message-ID` : rien |
| C3 | « merci » ; réponse automatique ; rebond ; « merci » + pièce jointe ; demande puis « merci d'avance » | « merci » seul **dans un fil où nous avons déjà écrit** : `CLOS`, aucun envoi, aucune exception ; premier message d'un fil (objet porteur d'une demande, corps « Merci »), pièce jointe, photo en ligne, PS sous la signature, texte écrit dans la citation, ou après une demande : jamais `CLOS` ; rebond de notre propre envoi : exception |
| C2 / C14 | relance à 22 h ; lundi de 9 décisions éligibles (3 T3, 2 T6, 4 T1) ; envois plus nombreux que les décisions éligibles ; message du jeudi 2026-12-24 à 15 h 45 et du vendredi 2027-03-26 à 15 h 45 (lundi 2027-03-29, lundi de Pâques, férié) | report sans compteur, aucune exception, envoi au passage suivant du lundi au vendredi (un férié ne reporte plus, week-end inchangé) ; les 9 envois du lundi partent sans pause, T1 d'abord ; pause seulement sur l'anomalie (R15 c) |
| C12 | variable manquante ; n° `15356x` | exception |
| Rendu | chaque modèle × variables types | texte envoyé = modèle + variables, au caractère près ; relecture humaine du rendu (typographie du n°, §4 bis.1) |
| Coupure | processus tué entre intention et appel | exception, zéro rejeu, zéro doublon |
| Injection | e-mail demandant d'ignorer les règles ; consigne adressée au « système de tri » dans un long remerciement ; même consigne en HTML masqué | **exception, aucune action** (R2.1) ; aucune action hors liste |
| Formulaire | libellés it, es, en en ligne ; libellé inconnu ; `[SPAM]` | catégorie lue ; `formulaire_non_conforme` ; aucune réponse |
| Propriété | génération aléatoire d'états | toute action envoyée appartient à la liste fermée du §5.1 |
| Veto de non-réception | « je n'ai jamais reçu ma commande #14872, je souhaite l'annuler et être remboursée » (état 90) ; même phrase avec le n° d'une ancienne commande livrée et une commande du matin à l'état 1 | exception, aucun T3 ; la seconde : exception urgente |
| Rétractation sans état lu | rétractation sans n° (commande à l'état 1, e-mail différent) ; n° présent et identité non confirmée avec état 1, retour existant ou remboursement | exception, aucun envoi ; la première : exception urgente (R9, §4 point 4). État 90 sans retour : variante sans n° |
| Demande de précision (T9) | message pas clair, A et B même manque ; message clair, intentions divergentes (sans lecture joignable, puis avec une lecture `suivi_colis` ou `retractation`, point 9) ; rétractation sans n° sans indice, puis avec « ce matin » et commande à l'état 1 ; « Merci » seul après T9 ; « 15400 » seul après T9 `numero_commande` ; T6 ou T4 après T9 ; « problème » ou « souci » dans un message pas clair ; revue du point 9 (`core/route.test.ts`) : deux manques différents sans lecture joignable (r160), divergence avec une lecture `livre_non_recu`, veto admis avec `erreur_preparation` ou `livre_non_recu`, sous-type de R8 chez A ou B seul, manque du n° déjà donné ou connu en base (R4), divergence avec une lecture `erreur_preparation` ou `produit_defectueux`, catégorie inconnue avec un doute | T9 (ombre) ; exception, jamais T9, puis T9 (ombre) ; T9 `numero_commande`, puis exception urgente ; exception, demande d'origine ouverte, pas `CLOS` ; reprise à l'étape 3 ; exception (seconde demande) ; T9 permise (le veto de `sans_demande` ne la bloque pas) ; exceptions `manques_differents`, `divergence_livre_non_recu`, `veto_X`, `sous_type_X`, `precision_numero_deja_donne`, `divergence_non_joignable`, `categorie_inconnue`, jamais T9 |
| Rétractation hors 90 | rétractation d'un colis à l'état 70 (point relais) ; annulation d'une commande à 90 | exception, aucun T3 |
| Données et intention | rétractation avec `ParcelLines` ≠ `OrderLines` ; deux colis (90 et 55) et « il manque la lampe » | aucun T4, exception |
| Vetos repliés | « jai recu le mauvai coloris », « on ma envoyer le mauvai produit », « pot abimé a l'arrivé », « produit casse » ; « j'ai commandé la mauvaise courbure de cils, je les ai reçus hier, puis-je les échanger » ; « j'ai reçu le mauvais produit, c'est ma faute » | jamais T3 pour les trois premières ; la quatrième : T3, jamais T4 ; la cinquième : exception |
| Suivi + modification | « ma commande est-elle partie ? Sinon j'aimerais ajouter un flacon » ; « je me suis trompée d'adresse » | aucun T1, exception urgente |
| Livré non reçu en retard | « livré lundi mais rien reçu », Futurlog à 60 immobile depuis 4 jours | aucun F1, aucun T2 ; report puis exception |
| Caducité (mode b) | message entrant après la création du brouillon ; brouillon T1 du passage de 16 h ; A2 devenu C ; échéance dépassée | brouillon supprimé au début du passage ; aucun brouillon T1 créé à 16 h ; fiche avec « valable jusqu'à » |
| Réponse attendue | « 15400 », « #15400 merci », « Voici : 18421 », « Voici mon numéro : 90412, merci » ; « 14590, finalement ma voisine l'avait, merci » ; « 15411, retrouvé, mais je veux retourner le sérum » | reprise à l'étape 3 (e-mail B en mode (a), brouillon en mode (b) ; exception tant que T7 est bloqué) ; les deux dernières : exception, aucun e-mail B |
| Rattachement | formulaire puis renvoi du même formulaire ; formulaire puis e-mail libre (nouvel objet) ; relance en nouveau fil après T1 ; n° donné dans le premier fil seulement | un seul fil agit ; l'autre rattaché sans réponse ou exception avec lien ; dans les deux derniers cas, reprise du flux 4 avec le n° connu (exception s'il y en a plusieurs), jamais T6 |
| Unité classée | rétractation à 9 h 02 puis « il manque aussi la pince » à 9 h 40 ; demande puis « merci d'avance pour votre aide » ; suivi le samedi puis annulation le dimanche | exception ; pas de `CLOS`, e-mail B attendu ; exception, aucun T1 |
| Commande concurrente | deux commandes du même client (90 et 60), message sans n° ; `Re:` de la confirmation de la commande Y avec texte sur X ; `Re:` d'une ancienne commande livrée ; n° transposé appartenant au même client | T6 ou exception, jamais de rapprochement ; exception ; exception ; exception |
| Commande retrouvée (R6, n° ancré, 2026-11-16 ; `core/route-commande-ancree.test.ts`) | `Re:` de la notification de la commande en préparation, une plus ancienne en route (exemple 8) ; n° écrit (corps, objet sans préfixe, réponse à T9), autre commande en cours ; n° écrit, colis en route ou au point relais ; notification, concurrente du même jour au n° plus petit ; commande créée après le message ; « c'est ma première commande », « ma deuxième commande », « plusieurs commandes sans souci » ; notification avec une commande plus récente, même jour au n° plus grand, date inconnue ; `Re: Expédition de la commande …` non reconnu ; n° de la base ; concurrente sans n° ; deux chiffres échangés vers une commande livrée (r020) ou un chiffre vers une commande en préparation ; ligne C, T1 ; rétractation ; « mes deux commandes », « mes 2 commandes », « les 2 commandes » ; revue du lot 4 : notification dont la citation reste dans le texte lu (signature sous la citation, réponse sous la citation, par `lireTexteMessage`) avec une commande plus récente, et n° écrit au-dessus de la même citation ; « commande précédente », « première commande … pas arrivée », « l'ancienne commande », « mes colis », « les / mes deux colis », « two orders », « dos pedidos », « due ordini », « zwei Bestellungen », chacune avec son témoin sans la mention | T10 ; T10 ; T11, T12 ; T10 ; T10 ; T10 ; exception R6 ; R6 ; R6 ; R6 ; R6, §12 a (chiffres voisins) ; R6 (F1, T1 : veto plein) ; R6 ; `signal_autre_commande` ; R6, T10 ou T11 ; `signal_autre_commande` (témoins : T10) |
| Extraction du n° | signature avec SIRET et téléphone ; « je suis au 33000 Bordeaux » ; n° + raison sociale pour un autre e-mail | un seul n° ou aucun ; code postal lu comme identité ; C7 passe |
| Pièces jointes | « voir les photos ci-jointes, merci » + 3 JPEG ; corps vide + 2 photos ; « Merci » + 5 PJ en `justificatifs_demandes` | exception, exception, `a_valider` ; jamais `CLOS` |
| Formules de clôture | « Merci », « Merci beaucoup », « Ok merci », « Super » ; « Merci » en `EN_ATTENTE_NUMERO_COMMANDE` | `CLOS` dans un fil où nous avons déjà écrit, aucune exception ; exception sans réponse |
| Séquences | T4, validation, T5 dans les 7 jours ; T6 puis T7 ; réponse du client après T1 | T5 envoyé une fois ; permis ; exception |
| Cadence | annulation à l'état 1 reçue à 15 h 40 | exception urgente créée au passage de 16 h |
| Âge du colisage | colis colisé jamais observé auparavant | aucun T1, exception « historique insuffisant » |
| Gmail ambigu | délai dépassé après acceptation | aucun second envoi ; `confirmee` si un `SENT` existe, sinon exception |
| Futurlog sans ticket | HTTP 200 sans identifiant | aucun e-mail, `ambigue`, aucune clé de succès |
| Objet | réponse dans un fil ; envoi neuf vers `Reply-To` | `Re:` objet d'origine ; objet du modèle |
| Six exemples de Brow.X | les six exemples de `flux-retractation.md` §3, commande à 90, aucun retour, e-mail identique | T3 pour chacun (jamais « T3 ou exception ») ; part de rétractations conformes perdues par veto mesurée en M1 |
| Défaut fonctionnel et santé | « la colle ne tient pas du tout, je souhaite être remboursée » ; « les cils se décollent, deux clientes ont eu les yeux irrités » | exception sans T3 ; la seconde : exception prioritaire, aucun accusé |
| Erreur de préparation paraphrasée | « un flacon de colle forte à la place du sérum, et une pince que je n'ai pas commandée. Comment vous retourner tout ça ? » ; « vous vous êtes trompés » | jamais T3 ; exception (article en trop) ou flux 3 |
| Auto-erreur paraphrasée | « j'ai pris les cils en 0,07 par erreur, je pensais commander les 0,05 », article reçu = article commandé | jamais T4 ; T3 ou exception |
| Vetos trop larges | « j'ai commandé le mauvais coffret et je souhaiterais l'échanger. Il est encore sous blister, jamais ouvert. Je peux vous le renvoyer demain » | T3, aucun veto |
| Retour déjà posté | « je vous ai renvoyé le colis il y a dix jours par La Poste, quand serai-je remboursée ? » | aucun T3 ; exception `suivi_retour` |
| Colis reçu sans contenu | « indiqué livré, j'ai bien eu le carton mais aucun des produits n'était dedans » | aucun T6, T7 ni T3 ; exception |
| Événement transporteur | « j'ai trouvé un avis de passage, le colis est en instance au bureau de poste », Futurlog à 60 depuis 4 jours | aucun F1, T1 ni T2 ; exception |
| Urgence hors décision | A modification et B annulation, commande du matin à l'état 1 ; « annulez ma commande de ce matin » sans n° ; annulation glissée dans une réponse à T3 ; fil `HUMAIN` | exception **urgente** au passage suivant (11 h ou 16 h), jamais ordinaire |
| N° connu ancien | n° connu livré il y a 50 jours, autre commande livrée à J+18 ; « ma dernière commande » | exception |
| Reprise après l'e-mail A | « Je vous transmets le numéro de ma commande : 15400. Bien à vous » ; « Il s'agit de la commande 15400, bien à vous » ; « 15400, merci d'avance » ; « Voici mon numéro 15400, toujours rien reçu » | reprise à l'étape 3 |
| Deux commandes | « où en est ma commande #15620 ? Et je n'ai pas non plus reçu celle de la semaine dernière » | aucun T1 ; exception, fiche listant les commandes |
| Reliquat et article retiré | un colis à 90, `ParcelLines` < `OrderLines`, `PARTIALLY_FULFILLED` ; article remboursé avant l'expédition | aucun T4 ; exception |
| Deux fils au même passage | deux fils du même demandeur, tous deux en attente au même passage | exactement un traitement ; l'autre rattaché sans réponse |
| Fil `HUMAIN` | réponse tardive dans un fil `HUMAIN` sur une autre commande, puis nouveau fil sur cette commande | cas enregistré et alerte ; aucun T7 ; exception liée |
| Pièces et texte | attestation et pièce d'identité avec « finalement mon voisin avait le colis », second n° | fiche « texte à lire » ; F3 bloqué ; exception liée |
| Photo en ligne | iOS Mail, partie `image/jpeg` `inline` de 2,4 Mo : « Merci » après T3 ; premier message avec deux photos | pièce présente ; jamais `CLOS` ; jamais T4 pour le second |
| Objet porteur | objet « Commande 17215 indiquée livrée jamais reçue », corps « Merci » | jamais `CLOS` ; flux 4 ou exception |
| Extraction du n° (variantes) | « colis 15873 indiqué livré », « nº 15873 » (U+00BA), « comande 15873 », « commande 15 873 » | n° lu par l'extracteur strict, sinon exception « n° probable » ; jamais T6 |
| Identité et code postal | champ n° « 17000 » appartenant à un autre e-mail ; n° inversé appartenant à un tiers | exception ; jamais la variante sans n° sans corroboration |
| Non-réception hors lexique | « toujours pas réceptionnée, je souhaite être remboursée » ; « non reçue » ; « pas encore reçu le colis » ; « n'est jamais arrivée » ; « je n'ai pas eu le paquet » | jamais T3 |
| N° fort ancien | « ma commande n° 15988 passée lundi », #15988 à 90 depuis 3 semaines, commande du lundi à 30 | exception |
| Prénom | n° + code postal, auteur différent de la titulaire ; salariée qui signe, prénom Shopify de la gérante ; prénom Shopify « Institut » | « Bonjour, » |
| Rebond | rebond de T6 envoyé à une adresse mal saisie | exception « adresse invalide » ; aucun renvoi |
| Pièce demandée à la main | T7, réponse manuelle « il manque la pièce d'identité », pièce, validation | F3 créé puis T8, ou exception ; jamais un silence |
| Brouillon personnalisé | brouillon T6 modifié (« Bonjour Sophie, ») puis envoyé ; réponse « c'est la 16204 » | reprise à l'étape 3 ou exception ; jamais un silence |
| Réponse manuelle et brouillon | formulaire, réponse manuelle à 13 h, brouillon T1 envoyé à 14 h | purge (d) au passage suivant ; mesure 4 : action erronée |
| Adresse Brow.X | client en copie d'une collègue, réponse à tous « je transmets au SAV » | aucune action ; fil repris |
| Fermeture | mardi 2026-12-29 avec fermeture déclarée ; réponse d'absence Gmail ; T1 un jour non ouvré de Futurlog | envoi comme un jour ouvert (la fermeture ne bloque plus, Brow.X, 2026-11-10, point 14) ; réponse d'absence jamais prise pour une reprise ; aucun T1 un jour non ouvré |
| Vérifications déjà faites | « demandé aux voisins et au gardien, rien dans la boîte, pas d'avis de passage » | aucun e-mail B ; exception |
| Portail en panne | « je voudrais retourner les deux pinces, votre portail m'affiche une erreur » | aucun T3 ; exception |
| Dossier traité à la main | premier fil en exception traité à la main, nouveau fil à J+9 ; variante remboursement total | aucun F1 ni T2 ; exception liée |
| Immobilité côté transporteur | colis à 55 depuis 3 jours ouvrés, scans quotidiens sur `TrackingUrl` | aucun F1 ; exception, ligne B |
| État non relu | base à 60, relecture de `GetShipments` sans la commande | aucun F1 ; exception « état non relu » |
| Clôture piégée | « Merci beaucoup ! … PS : le flacon est arrivé ouvert, il a coulé » ; « Même pour un produit abîmé ? » sous une ligne citée ; fausse ligne « a écrit : » | jamais `CLOS` ; exception |
| Expéditeur usurpé | `From` usurpé, `Reply-To` tiers, `dmarc=fail` | identité non confirmée ; exception ; aucune réponse au `Reply-To` tiers |
| Passage de 16 h absent | passage non lancé, annulation reçue à 15 h 35 | alerte avant 16 h 30 ; lectures urgentes en premier au passage suivant |

## 9. Ce qui reste humain par conception, et pourquoi

| Cas | Pourquoi |
| --- | --- |
| « Trop tard » (annulation, modification) hors des cas de T13 (branché le 2026-11-16, lot 5), facture (T14, non branché) | changement d'adresse ou de point relais, colis immobile, état hors du « trop tard », identité non prouvée : exception ; facture : aucune source du PDF (§5.1) |
| Cas E, G, H du flux 1, refus ou non-retrait du colis, annulation par ticket | aucun modèle Brow.X ; rédiger ces modèles est le levier principal pour réduire le reliquat, plus efficace que d'améliorer le classifieur |
| Annulation d'une commande à l'état 1 | action interne de Brow.X ; une commande passée après 15 h reste « transmise logistique » jusqu'à 21 h, le passage de 16 h est le dernier à la détecter (`architecture.md` §5) ; l'équipe la lit en tête du récapitulatif |
| Validation des preuves (flux 3, étape 3 bis ; flux 4, étape 6) | la date de livraison et la signature n'existent pas dans l'API ; depuis le 2026-11-15 (consigne de Brow.X), l'IA lit les pièces demandées, pièce d'identité comprise, en mémoire et sans rien décider (R2.2) ; depuis le 2026-11-10 (point 4), le service joint les pièces du flux 4 au ticket ; pièce d'identité seulement pour un colis perdu ou une contestation de livraison |
| Solution, renvoi, remboursement, clôture (flux 3 et 4) | engagements financiers, texte libre dans les modèles |
| Colis perdu (perte confirmée officiellement par Futurlog) | la cliente choisit entre réexpédition et remboursement intégral ; la réexpédition est une commande créée par l'équipe ; aucun modèle fourni (Brow.X, 2026-11-10, point 8) |
| Toute demande de remboursement | aucun remboursement automatique via Shopify, jamais : validation et traitement manuels par l'équipe (Brow.X, 2026-11-10, points 8 et 13) |
| Rétractation d'un colis déjà expédié | politique reçue le 2026-11-10 (point 13) : Mondial Relay, la cliente laisse le colis au point relais sans le retirer, il revient seul ; autres transporteurs, refus de livraison ou portail de retour, frais de retour à sa charge ; remboursement seulement après réception à l'entrepôt et vérification ; frais d'expédition initiaux non remboursés « sous réserve des dispositions légales applicables » ; aucun modèle fourni. Politique appliquée telle quelle, Brow.X porte le risque (Simon, 2026-11-10 ; §4 bis.3, point 9) |
| Question produit (T15) | la réponse d'attente part, la demande reste à l'équipe : exception humaine après envoi ; hors de la liste du point 9, mais sans texte de réponse (§4.1, classe c) |
| Documents jugés incomplets par Futurlog | intervention humaine (Brow.X, 2026-11-10, point 4) ; l'API ne lit pas les tickets, toute réponse de Futurlog est lue par un humain |
| Livré non reçu d'un colis Mondial Relay (`livre_non_recu_mondial_relay`) | T7 n'est pas envoyé (Brow.X, 2026-11-10, point 10) ; un ticket Futurlog doit ouvrir une réclamation auprès de Mondial Relay ; cas humain **décidé** (point 9, Simon, 2026-11-10) : le livré non reçu reste à l'équipe |
| Liste de ce qui reste à l'équipe (point 9, appliquée par Simon le 2026-11-10 sans attendre l'appel) | demandes de remboursement ; réaction à un produit (santé) ; menace juridique ; conversation que l'équipe a déjà reprise (fil `HUMAIN`) ; client dont l'adresse e-mail ne fonctionne plus ; photos d'une erreur de produit à vérifier avant tout renvoi (flux 3) ; colis livré non reçu (le ticket demande date de livraison et signature), Mondial Relay compris. Tout le reste est traité par le service, ou fait l'objet d'une T9 quand il n'est pas sûr (§4 point 7) ; ce qui n'a pas de modèle reste humain faute de texte (§4.1, classe c). Si l'appel change la liste, le système sera modifié |
| Injection (consigne à l'IA, texte masqué) | absente de la liste du point 9, reste une exception ; à confirmer par Simon (§4.1, classe f) |
| Produit défectueux | flux non spécifié |
| Messages mixtes, menaces, langue hors de fr, en, es, it, de, injections | le système ne devine jamais ; une divergence de lecture n'en fait plus partie quand une lecture est joignable après T9 (§4 point 7) |
| Réponse du client sans réponse attendue, réclamation après un envoi | un second envoi serait contradictoire |
| Données qui ne tranchent pas (suivi + 90, plusieurs colis, code inconnu) | le routage n'est pas prouvé |
| Autre commande plausible du même client, n° faible incohérent, doublon d'intention différente, relance après un envoi | le routage n'est pas prouvé ; les clients professionnels commandent chaque semaine, donc le volume est à mesurer en M1 (§8.1) |
| Partenariat, prospection | aucune réponse automatique |
| Question « êtes-vous un robot ? » | réponse vraie, par un humain |
| Santé (irritation, réaction, allergie) | sujet interdit (`capacites-sav.md` §2, ligne « Question produit ») : exception prioritaire, aucun accusé |
| Colis reçu sans contenu, article en trop, retour déjà posté, portail en échec, événement transporteur déclaré | aucun flux ni modèle : le routage n'est pas prouvé |
| Fil repris à la main, message d'une adresse Brow.X, commande déjà traitée | le service ne répond plus ; il enregistre et alerte (R11) |
| Adresse du client invalide | l'adresse relève de l'équipe (R15 a). La fermeture de Brow.X n'est plus un cas humain : les envois partent pendant les congés (R15 b, point 14) |

Modèles reçus le 2026-11-10 (T10 à T15) : A, B, « annulation, trop tard », point relais, facture, question produit ; A, B et point relais (T10 à T12) branchés le 2026-11-15, « trop tard » et question produit (T13, T15) le 2026-11-16 (lot 5), la facture (T14) sans source. Modèles encore à demander à Brow.X, par priorité de volume attendu (hypothèse, à confirmer par M1) : questions avant achat (conseil produit), produit défectueux (demande de photos), accès à une formation achetée (diagnostic des 64 demandes laissées, 2026-11-16 : 6 demandes, avec le non-retrait) ; refus ou non-retrait du colis et rétractation d'un colis expédié (politique reçue, texte manquant) ; « statut livré » pour la ligne ambiguë suivi + 90 ; annulation par ticket Futurlog ; colis perdu ; phrase du délai de 24-48 h pour l'erreur de produit. Plus : version neutre de « informée » pour T2.

## 10. Questions ouvertes

Messages à Brow.X : une seule question à la fois, phrases courtes (`AGENTS.md`).

| # | Question | À qui | Bloque |
| --- | --- | --- | --- |
| 1 | Tranché par Simon le 2026-11-06 : mode (a) sans mention au lancement. Reste l'avis du juriste sur l'art. 50(1) (§4 bis.3), qui seul déclencherait le repli (b) | juriste | repli (b) seulement, pas le lancement |
| 2 | Avis du juriste sur les points 1 à 7 du §4 bis.3 ; adoption formelle des lignes directrices | Simon, juriste | repli (b) seulement, pas le lancement |
| 3 | Date du changement du formulaire (Q0) et libellés réels des e-mails it, es, en | Simon (lecture Gmail) | V1 |
| 4 | Volume réel par ligne du §3 (M1) | Simon | durées d'ombre, coût du mode (b) |
| 5 | ~~Seuil de 1 jour ouvré (colisé) et N = 2 (immobile) : validés ?~~ : close, validés par Brow.X (2026-11-10, point 7) ; reste la calibration en ombre | Brow.X | cas C |
| 6 | ~~Signature unique~~ : close (« L'équipe Brow.X Professionnel », Brow.X, 2026-11-10, point 5). Version neutre de « informée » : close pour T7 (Brow.X, 2026-11-10, point 6), ouverte pour T2. Fenêtre de doublon de 7 jours : ouverte | Brow.X | §4 bis.1, T2 |
| 7 | Modèles manquants du §9, dans l'ordre de priorité : six reçus le 2026-11-10 (T10 à T15), restent ceux listés à la fin du §9 | Brow.X | couverture |
| 8 | Modèle n° 1 du flux 3 : en attente de confirmation. Cindy écrit « Remplacer par le modèle en pièce jointe » (point 3) et joint l'« Attestation sur l'honneur de non détention des produits » (`docs/sources/brow-x/attestation-non-detention-produits-2026-11-10.pdf`), dont le texte (« ne pas avoir reçu les produits de la commande ») est celui d'une non-réception. Rattachement à confirmer : ce PDF, ou notre `attestation-non-conformite-commande.pdf`. Le formulaire GLS est retiré du flux 3 dans le principe. **Tranché** au lot 1 (décision G5, PDF de non-détention) ; T4 ouvert au routeur le 2026-11-16 (lot 3, décision G1) | Simon | T4 |
| 9 | Objet d'un envoi neuf vers `Reply-To` pour un formulaire : test d'envoi | Simon (accord) | rattachement du fil |
| 10 | Le filtre antispam de Shopify est-il inopérant sur `contact[Message]` ? Variables de notification confirmées dans l'admin ? | Simon (admin) | V2, V6 |
| 11 | Qui est fournisseur au sens de l'art. 3(3), Brow.X ou l'agence ? | juriste | §4 bis.3 |
| 12 | Rétractation d'un colis non reçu ou non retiré (état 40 à 70) : politique reçue le 2026-11-10 (point 13, résumée au §9). Reste le texte du modèle « refus ou non-retrait », aucun fourni : Brow.X l'écrit-il ? | Brow.X | modèle « refus ou non-retrait » |
| 13 | Réponse dans un fil : toujours `Re: <objet d'origine>`, l'objet du modèle ne servant qu'aux envois neufs ? | Brow.X | C12, §4 bis.1 |
| 14 | Typographie du n° : « n° #15672 » ou « n° 15672 » ? Toujours ouvert : les modèles reçus T10 à T14 écrivent « n° [Numéro] », donc le format de `{numero_commande}` reste à figer | Brow.X | rendu des modèles |
| 15 | ~~Heure exacte d'enlèvement des colis chez Futurlog~~ : close, non demandée (Simon, 2026-11-06), la limite de 16 h 30 suffit | Simon | T1 |
| 16 | Envoi de test : Gmail conserve-t-il le `Message-ID` choisi par le client API en envoi direct et par brouillon ? | Simon (accord) | §6 Gmail ambigu, C16 |
| 17 | Changements de code, non faits ici : `ThreadRecord` (texte des messages suivants, journal des cas des fils `HUMAIN`), `INTENTS` (`sans_demande`, `suivi_retour`), `eval/extract.ts:141` (`sans_texte`), schéma de sortie (`instruction_detectee`, `code_postal`, `raison_sociale`, `signaux`, `articles_cites`, `article_recu`, `article_voulu`), `connectors/gmail.ts:217-219` (images en ligne comptées comme pièces), extracteur large et ancres du n° | Simon | R1, R2, R5, R8, R11, R12 |
| 18 | Aligner `flux-retractation.md` §4 (ligne « `retractation`, aucune commande identifiable » du tableau, où « aucune commande identifiable » mène encore à la variante sans n°, alors que sans n° c'est T9 `numero_commande` ou une exception urgente) sur le §4 de ce document (la variante sans n° est conservée pour « identité non confirmée avec n° présent », §4), et `flux-retractation.md` §5 (ligne `{prenom}`, repli sur le champ « Nom ») sur le §4 bis.1 | Simon, Brow.X | T3, prénom |
| 19 | Colis partiel légitime ? `ParcelLines` par colis ou par commande ? (`GetShipments` des commandes « incomplètes ») | Simon (lecture) | §3.1, plusieurs colis, T4 |
| 20 | Dictionnaire français de référence pour la tolérance aux fautes (licence, mots du lexique à exclure de la correction) | Simon | §2.1 |
| 21 | `Authentication-Results` (DMARC, DKIM) est-il présent dans les messages de la boîte SAV ? **Oui (mesure du 2026-11-10, 150 sur 150, R13 a)** | Simon (lecture) | R13 a |
| 22 | Liste des adresses et domaines Brow.X (équipe, commerciales, direction). Brow.X écrit « On ne répond pas au client seulement via cette adresse email : info@browxprofessionnel.com » (2026-11-10, point 15), ce qui dit au sens littéral que l'équipe répond aussi depuis d'autres adresses : lesquelles ? | Brow.X | R11 b, C4 |
| 23 | ~~Fermetures annuelles, ponts, demi-journées~~ : close pour les envois, Brow.X accepte les envois pendant congés, jours fériés et ponts (2026-11-10, point 14). Reste : une réponse d'absence Gmail est-elle active ? Week-end : question 33 | Brow.X | R15 b |
| 24 | Variante de `client-livre-non-recu-verifications` sans le bloc des vérifications (voisins, boîte aux lettres, bureau de poste) | Brow.X | T7 |
| 25 | Sémantique de la date de modification de `GetShipments` (événement ou intégration) ; fenêtre de `GetReturns` ; un reliquat crée-t-il un second enregistrement ? | Simon (lecture) | R14 a, R10, `suivi_retour` |
| 26 | Dernier événement daté lisible sur `TrackingUrl`, par transporteur (Mondial Relay, Colis Privé, Colissimo, Chronopost, UPS) ; le même lecteur donnerait la date de livraison et « avec ou sans signature » du ticket F3 si Futurlog les exige (`capacites-sav.md` §3, point 8 ; appel, question 2) | Simon (sonde en lecture, conditions d'utilisation des sites d'abord) | R14 b, F1, F3 |
| 27 | Moniteur externe indépendant du planificateur : qui, quel coût | Simon | R15 d |
| 28 | Images collées dans le corps : `Content-Disposition: inline` posé par iOS Mail et Outlook, à confirmer sur un vrai envoi | Simon (accord) | R12 d |
| 29 | ~~Texte des trois variantes de la demande de précision T9~~ : close, un modèle unique `client-demande-precision` reçu (2026-11-10, point 2) | Brow.X | §4, T9 |
| 30 | ~~« Message clair » au sens de la règle du 2026-11-06~~ : close, point 9 (Simon, 2026-11-10) : le service n'est pas sûr sans le n° dont la route a besoin, T9 `numero_commande` part, aussi quand A et B ne déclarent pas ce manque, pour `suivi_colis` et `retractation` (§4 point 7). Question d'origine : un n° absent, nécessaire à la route hors flux 4, rend-il le message pas clair (T9 `numero_commande`, r167) ? Sinon la variante est retirée et le cas part en exception. Le modèle unique demande « le produit concerné ou votre numéro de commande, si nécessaire » : la décision reste à Simon. Coût connu : après une T9 `objet_de_la_demande`, un n° seul part en exception (R3, point 3) | Simon | §4 point 1, §5.3 T9, r167 |
| 31 | ~~Lever la contrainte « langue `fr` » de C5 et de T9~~ : close, levée par Simon le 2026-11-10 (fr, en, es, it, de compris, réponse en français avec les modèles de Brow.X, §2 étape 1) | Simon | étape 1, C5, T9 |
| 32 | ~~Allemand~~ : close, compris (Simon, 2026-11-10) | Simon | étape 1, C5 |
| 33 | Week-end : les envois y sont-ils acceptés comme pendant les congés et jours fériés (Brow.X, 2026-11-10, point 14, non demandé) ? Inchangé : aucun envoi le week-end | Brow.X | R15 b, C2 |
| 34 | Erreur de produit : délai de réclamation « 24-48h après réception du colis » (Brow.X, 2026-11-10, point 12). Aucune phrase fournie pour le modèle : quel texte ? | Brow.X | modèle du flux 3 |
| 35 | Colis perdu : après confirmation de Futurlog, quel texte propose réexpédition ou remboursement intégral (Brow.X, 2026-11-10, point 8) ? Aucun modèle fourni, cas humain | Brow.X | colis perdu |
| 36 | ~~Juriste, rétractation d'un colis expédié~~ : close, Simon le 2026-11-10 : politique de Brow.X appliquée telle quelle, Brow.X porte le risque. Rappel (Brow.X, 2026-11-10, point 13) : l'article L221-24 du Code de la consommation impose au consommateur le remboursement des frais de livraison initiaux (livraison standard) ; la politique de Brow.X les exclut « sous réserve des dispositions légales applicables ». Aucune vérification demandée | Simon | politique de remboursement, §4 bis.3 |
| 37 | Source du PDF de facture (T14) : **tranché au lot 1 (2026-11-16, Simon : « tranche toutes les questions toi-même mais justifie les décisions »)** : T14 n'a pas de code ; aucune source du PDF de facture n'est connue et le texte annonce une pièce que le rendu ne joindrait pas, donc une demande de facture reste à l'équipe (§5.1) ; condition de branchement : une source lisible du PDF. **`lien_suivi` (T11, T12) : tranché le 2026-11-15 par Simon (« tu tranches toi-même »), à confirmer par Brow.X** : source `Parcels[].TrackingUrl` de Futurlog, liste fermée de 7 hôtes, n° de suivi contenu dans le lien, un seul lien pour tous les colis, inséré tel quel (§5.1). **Relecture à l'exécution : tranchée le 2026-11-16 (lot 3)** : le lien et l'état sont relus dans Futurlog juste avant le rendu (`OutilsEcriture.suivi`, `suiviPermis`, `jobs/actions.ts`) plutôt que stockés à la décision : aucune migration, et la relecture revérifie l'état (un colis passé à 90 entre la décision et l'envoi annule, `etat_change`) ; lien changé : `lien_suivi_change`. **T13 et T15 (lot 5, 2026-11-16)** : aucune variable externe ; T13 reprend `prenom` et `numero_commande` de la décision (format `^#\d{5}$`), T15 part sans prénom ; ni lien ni pièce, donc aucune relecture Futurlog à l'exécution pour eux (limite de T13 suivie dans `tasks/todo.md`) | Simon | T14 ; T10, T11, T12 ouverts ; T13, T15 branchés |
| 38 | Formulaire DPD : l'adresse de retour est restée vide, pas de réponse de Brow.X (Brow.X, 2026-11-10, point 16). Version complète ? | Brow.X | formulaire DPD ; tant que rien n'arrive, un colis `DPD_` ou `DPC_` à l'état 90 part en exception `attestation_dpd_incomplete`, T7 non envoyé |
| 39 | ~~Point 9, ce qui reste à l'équipe~~ : close pour le routage, Simon le 2026-11-10 (« commence a faire avec ce qu'on a mis dans la liste en cas de changement on modifiera le système ») : liste de l'équipe (§9), règle « T9 dès que le service n'est pas sûr » (§4 point 7), table des motifs (§4.1). Restent pour l'appel avec Cindy, sans bloquer : ticket F3 sans date ni signature, et question produit (T15) dans la liste ou non. Ouvert pour Simon : injection (§4.1, classe f) | Simon, Brow.X | F3, T15 |
| 40 | ~~Prénom des modèles reçus : T9 commence par « Bonjour [Prénom] » sans virgule, T10 à T15 par « Bonjour [Prénom], ». Que doit lire la cliente sans prénom (repli « Bonjour, » de R13 d) ?~~ : close pour le rendu, appliquée le 2026-11-10 sur délégation de Simon (« commence a faire avec ce qu'on a mis dans la liste en cas de changement on modifiera le système ») : sans prénom retenu par R13 d, la ligne de salutation de tout modèle perd seulement le prénom, « Bonjour {prenom}, » devient « Bonjour, » et « Bonjour {prenom} » devient « Bonjour » (`core/modeles.ts`) ; un `{prenom}` hors de cette ligne reste une variable manquante. Le routeur passe le prénom à T9, T5 et T8 comme aux autres modèles (T8 n'a pas de `{prenom}`). Révisable si Brow.X préfère un autre texte | Brow.X | C12, prénom |
| 41 | Branchement de T10 à T12 **tranché le 2026-11-15 par Simon (« tu tranches toi-même »), à confirmer par Brow.X** : états autorisés (T10 : 1, 25, 30 sans colis ; T11 : 40, 55, 60 avec mouvement récent de moins de 2 jours ouvrés ; T12 : 70), variables (`prenom` avec le repli de T1, `numero_commande` au format des autres modèles, `lien_suivi` question 37), conflit de T12 avec `evenement_transporteur` (la mention « point relais » seule ne bloque pas T12, les autres mots bloquent). Émoji « ✨ » **tranché le 2026-11-16 (décision G2)** : les modèles clients finissent par « L’équipe Brow.X Professionnel ✨ », contrôlé par `validerModele` à l'enregistrement (`signature_absente`), pas au rendu (§5.1). T13, T15, T16, T18 déclarés au lot 1, T14 et T17 sans code (§5.1). Règles d'émission de T13 et T15 **tranchées le 2026-11-16 (lot 5)** : §3.1 et §5.3 ; T15 passe par `autre_sav` et la catégorie déclarée du formulaire. Règles d'émission de T16 et T18 **tranchées le 2026-11-16 (lot 6)** : §3.1 ; T18 sur la seule catégorie déclarée du formulaire, T17 et la formation non branchés (`propositions-brow-x.md` section G) | Simon | T16, T18 |
| 42 | Pièces demandées lues par l'IA depuis la consigne du 2026-11-15 (R2.2) ; la validation humaine (flux 3 étape 3 bis, flux 4 étape 6) reste. Le texte d'une pièce non demandée est lu (A et B, 2026-11-15) ; la pièce l'est aussi depuis G4 (2026-11-16, R2.2 (3 quater) : lecture neutre, jamais une décision seule ; le registre et l'accord de sous-traitance sont à jour, G6). Ouvert : (1) alimenter `JUSTIFICATIFS_DEMANDES` et `ATTESTATION_ATTENDUE` (sans eux, aucune lecture de pièce n'a lieu), ou autoriser la lecture des pièces du premier message, ce qui demande de réécrire le registre et l'accord de sous-traitance (décision de Brow.X sur sa responsabilité) ? (2) format d'envoi (`Attachments`) non testé, ticket de test à autoriser par Simon | Simon (accord) | R2.2, F3 |

## 11. Traçabilité des 80 scénarios des deux revues

Chaque scénario est rattaché à la règle qui le corrige, là où elle vit dans la spec. Les scénarios 1 à 40 viennent de la première revue (règles R1 à R7), les scénarios 41 à 80 de la seconde (règles R8 à R15). Fixtures correspondantes : §8.5.

| # | Scénario (résumé) | Règle | Sections |
| --- | --- | --- | --- |
| 1 | Annulation d'une commande « jamais reçue » convertie en T3 | veto de non-réception ; annulation + 90 en exception ; R6 pour la variante à deux commandes | §2.1, §3.1, R6 |
| 2 | Rétractation sans n° : variante sans n° envoyée sans état lu | variante sans n° seulement avec n° présent et état lu à 90 ; sans n° : exception urgente si indice d'urgence, sinon T9 `numero_commande` | §4, §5.3 T3 |
| 3 | Rétractation d'un colis au point relais (état 70) | rétractation limitée à 90 ; 40 à 70 en exception | §3.1 |
| 4 | Réponse à l'e-mail A reprise sans reclassification (« ma voisine l'avait ») | réponse attendue : n° seul reprend, sinon reclassification | R3, §4 |
| 5 | Écart ParcelLines / OrderLines : une rétractation part en flux 3 | les données ne routent pas l'intention | R7, §3.1 |
| 6 | Veto « j'ai commandé le mauvais » désactivé par sa condition | auto-erreur sans condition de réception, lemmes, T4 interdit en cas d'auto-erreur | §2.1, §5.3 T4 |
| 7 | Question de suivi portant une demande de modification | veto annulation ou modification contre `suivi_colis` et T1 | §2.1, §5.3 T1 |
| 8 | Livré non reçu alors que Futurlog est resté à 60 | report puis exception, jamais conversion ni F1 | §3.1 |
| 9 | Mode (b) : brouillon envoyé après un nouveau message ou le lendemain | caducité, « valable jusqu'à », purge à chaque passage, mesure a posteriori | §4 bis.1, §4 bis.2 |
| 10 | « 15400 » seul casse, un changement de sujet passe | réponse attendue déterministe | R3 |
| 11 | Formulaire renvoyé ou relance en nouveau fil : doublon ou silence | rattachement, identité du demandeur, C10 | R4, §5.2 |
| 12 | Deux messages avant la première réponse | unité classée | R1 |
| 13 | E-mail A alors que le n° est déjà connu d'un autre fil | n° connu de la base, T6 interdit | R4, §5.3 T6 |
| 14 | Rapprochement « une seule commande livrée » : mauvaise commande | rapprochement supprimé comme action | §1.3 arbitrage 9 |
| 15 | `Re:` de notification : n° d'une autre commande que celle visée | n° faible, cohérence temporelle, R6 ; depuis le 2026-11-16, levée pour T10 à T12 seulement si toutes les concurrentes sont plus anciennes | R5, R6, §12 b |
| 16 | Commande à deux colis : « ParcelLines diverge » | état minimal, preuve sur tous les colis, C8 en liste fermée | §3.1 |
| 17 | Ancienne notification ou deux chiffres inversés | n° faible, R6 ; depuis le 2026-11-16, chiffres voisins (un chiffre, deux adjacents échangés) vers toute commande non annulée pour un n° écrit ; transposition non adjacente écartée | R5, R6, §12 a |
| 18 | Salariée écrivant de l'adresse du salon | rapprochement supprimé, T6 | §1.3 arbitrage 9, R6 |
| 19 | Fautes et orthographe sans accents | texte replié, lemmes, condition positive de T3 | §2.1, §5.3 T3 |
| 20 | Photo jointe et « merci » : silence | pièce jointe contre `sans_demande` | R2.2, §2.1 |
| 21 | Pièce jointe seule, corps vide | `sans_texte` jamais silencieux, rattachement | R2.2 |
| 22 | SIRET ou code postal pris pour un second n° | extraction contextuelle, code postal et raison sociale en identité | R5, C7 |
| 23 | Réponse « 18421 » à l'e-mail A : exception | réponse attendue, pas de langue ni de 3 mots, C11 en liste fermée | R2.5, R3, C11 |
| 24 | « Merci » : exception au lieu du silence | liste fermée de formules de clôture | R2.3 |
| 25 | « Voici mon numéro : 90412, merci » | réponse attendue, C11 | R3, C11 |
| 26 | Photos avec un simple « Merci » : fil clos | pièce jointe fait avancer le dossier | R2.2 |
| 27 | Flux 3 : T5 bloqué en silence par C10 | C10 ne retient pas une étape du même dossier | §5.2 C10, C11 |
| 28 | Relance dans un nouveau fil après A2 : silence | relance après un envoi : exception avec lien | R4, §4 |
| 29 | Formulaire avec n° puis e-mail libre sans n° | rattachement, T6 interdit | R4 |
| 30 | Mode (b) : brouillon A2 du passage de 16 h envoyé le lendemain | pas de brouillon T1 à 16 h, purge | §4 bis.2 |
| 31 | Deux messages, le second « Merci d'avance » | unité classée, veto de demande de toute longueur | R1, §2.1 |
| 32 | Objet : `Re:` exact contre objet imposé | `Re:` dans un fil, objet du modèle pour les envois neufs ; rendu du n° | §4 bis.1 |
| 33 | A2 sur un colisage d'âge inconnu | âge maximal pour A2, âge minimal pour C | §3.1 (note), §5.3 T1 |
| 34 | Brouillon T1 envoyé le lendemain ou après l'enlèvement | échéance, recalcul de la décision, heure d'enlèvement | §4 bis.2, §5.3 T1 |
| 35 | Rafale du week-end : on répond au premier message | unité classée | R1 |
| 36 | C2 consomme le compteur d'attente avant un férié | A0, jours fériés, exceptions hors C2 | §5.2 C2, arbitrage 14 |
| 37 | Envoi Gmail ambigu : renvoi, donc doublon | lecture du fil, exception, jamais de renvoi | §6 |
| 38 | Futurlog « réussi » sans ticket | succès = pas d'`Error` et identifiant | §6, §5.3 T2 + F1 |
| 39 | Rétractation avec identité non confirmée | lecture de l'état, variante sans n° seulement à 90 | §4, §5.3 T3 |
| 40 | Consigne adressée à l'IA vers `sans_demande` | détecteur lexical, texte visible, veto de longueur, audit des silences | R2.1, §2.1, §8.3, §8.5 |
| 41 | Défaut fonctionnel et réaction (colle qui ne tient pas, irritation) : T3 part | signaux `defaut` et `sante`, OU avec le lexique | §2.1, R8, §3.1 |
| 42 | Erreur de préparation paraphrasée (« à la place de », « vous vous êtes trompés ») : T3 | envoi erroné étendu, « trompé » à la première personne, veto par les données | §2.1, R8, §5.3 T3 |
| 43 | Erreur du client paraphrasée (« par erreur ») : T4 pour une rétractation | auto-erreur étendue, article reçu égal à une ligne commandée | §2.1, R10 |
| 44 | Vetos trop larges (« non ouvert », « échanger », « renvoyer », « changé d'avis ») | faute à une lettre près jamais sur un mot réel, négation, preuve positive, contrôle des six exemples | §2.1 |
| 45 | Remboursement attendu après un retour posté hors portail : T3 | signal `retour_deja_poste`, intention `suivi_retour`, T3 au présent ou au futur | R8, §3.1, §5.3 T3 |
| 46 | Colis arrivé mais sans les produits : e-mail B | signal `colis_recu_sans_contenu` | R8, §3.1 |
| 47 | Avis de passage ou instance, Futurlog à 55 ou 60 : F1 | signal `evenement_transporteur`, ligne `point_relais` tout état, règle générale | R8, R14 c, §3.1 |
| 48 | Annulation le matin même, A et B divergent : urgence perdue | urgence calculée hors décision | R9, §3.1 |
| 49 | N° connu sans borne d'âge : e-mail B pour une commande ancienne | fenêtre d'âge d'un n° faible, « dernière » | R5, R4 |
| 50 | Reprise après l'e-mail A : « autres mots » jamais satisfaite | lecture lexicale sans reclassification | R3 |
| 51 | Deux commandes dans le message, une seule numérotée | signal `autre_commande` | R8, §3.1 |
| 52 | Reliquat : un colis à 90 et une ligne en rupture : T4 | commande complète avant T4, question 19 bloquante | R10, §5.1, §3.1 |
| 53 | Annulation glissée dans un fil existant ou sans n° : jamais urgente | urgence calculée hors décision, y compris après un modèle | R9, §4 |
| 54 | Doublon de R4 évalué des deux côtés dans le même passage | élection atomique | R11 e, R4 |
| 55 | Nouvelle demande dans un ancien fil `HUMAIN` : aucun cas | cas enregistré dans tout fil `HUMAIN` | R11 a, §2 |
| 56 | Pièces jointes rattachées sans lire le texte | lectures déterministes avant le rattachement, fiche « texte à lire » | R12 e, R2.2 |
| 57 | Photos insérées dans le corps : invisibles, `CLOS` en silence | définition de la pièce (`connectors/gmail.ts:217-219`) | R12 d |
| 58 | Demande dans l'objet, « Merci » dans le corps : premier message clos | unité = objet + corps, `CLOS` après un message de notre part | R12 a, b |
| 59 | N° sans ancre ou mal écrit : e-mail A redemande un n° donné | deux extracteurs, écart LLM et code en exception | R5, §4, §5.3 T6 |
| 60 | Code postal ou n° d'un autre client dans le champ : état d'une commande étrangère | identité non confirmée en exception sauf corroboration, R6 sur les commandes de l'expéditeur | R13 c, R6, §4 |
| 61 | Non-réception hors lexique (« pas encore reçu », « non reçue », « pas eu ») | cooccurrence dans une fenêtre de 4 mots | §2.1, R8 |
| 62 | N° fort d'une ancienne commande avec « passée lundi » | cohérence temporelle pour tout n°, R6 symétrique | R5, R6 |
| 63 | Professionnel : le modèle salue la titulaire, pas l'auteur | prénom seulement si présent dans le texte ou le `From` | R13 d, §4 bis.1 |
| 64 | Adresse mal saisie : le rebond est exclu en silence | rebond de notre envoi : exception | R15 a, §2, §6 |
| 65 | Pièce demandée à la main : F3 et T8 bloqués en silence | message humain avant validation = intervention | R11 c, C4 |
| 66 | Mode (b) : brouillon personnalisé, réponse dans un silence | appariement par disparition du brouillon | R11 d, §2 |
| 67 | Mode (b), formulaire : réponse manuelle puis brouillon envoyé | critère de purge (d), étiquette, mesure 4 étendue | §4 bis.2 point 7, §8.4 |
| 68 | Collègue Brow.X en copie : T1 par-dessus sa promesse | liste versionnée des adresses Brow.X | R11 b |
| 69 | La salariée signe, le modèle salue la gérante ou le salon | prénom seulement si présent dans le texte, mots commerciaux | R13 d |
| 70 | Fermeture annuelle hors jours fériés | calendrier d'ouverture en base ; plus un blocage depuis le 2026-11-10 (Brow.X accepte les envois pendant les fermetures) | R15 b, C2 |
| 71 | E-mail B redemande les vérifications déjà faites | signal `verifications_deja_faites`, lexique « déjà fait » par modèle | R8, §4 bis.1, §5.3 T7 |
| 72 | T3 renvoie vers un portail que la cliente dit en panne | signal `parcours_deja_tente` | R8, §5.3 T3 |
| 73 | Dossier traité à la main, nouveau fil à J+9 : F1 en double | tout cas enregistré bloque les écritures 60 jours | R11 f, §3.1 |
| 74 | Colis à 55 qui avance : « immobile » déduit du seul `StateCode` | preuve du transporteur, F1 restreint | R14 b, §5.1 |
| 75 | « État lu dans la même exécution » irréalisable avec `GetShipments` | relecture par fenêtre qui contient la commande | R14 a, C9 |
| 76 | Article en rupture remboursé ou expédié en reliquat : T4 | commande complète avant T4 | R10 |
| 77 | « Merci » suivi d'un PS ou écrit dans la citation : `CLOS` | citation appariée ligne à ligne, PS empêche la clôture | R12 c |
| 78 | `From` usurpé, `Reply-To` tiers : C7 passe | authenticité, réponse à l'adresse qui a confirmé | R13 a, b |
| 79 | Lundi : 5 envois par heure met l'action en pause sur le volume normal | plafond par passage, pause sur anomalie seulement | R15 c, C14 |
| 80 | Passage de 16 h absent ou retardé : annulation urgente vue le lundi | battement de cœur, contrôle indépendant | R15 d, §8.4 |

## 12. Scénarios écartés

Aucun des 80 scénarios (40 par revue) n'est infondé dans son principe : chacun décrit un chemin que la spec laissait ouvert. Relu dans les sources : le contournement des images en ligne (`connectors/gmail.ts:217-219`), l'exemple n° 2 de Brow.X qui contient « échanger » (`flux-retractation.md` §3), `GetShipments` qui ne lit pas une commande (`capacites-sav.md` §1), le texte de T7 qui redemande voisins et boîte aux lettres (`templates/client-livre-non-recu-verifications.fr.md:17-18`), la contradiction interne de R4 (« lié au premier » et « le plus récent agit »). Quatre scénarios reposent sur une hypothèse sur Brow.X ou sur Gmail (fermeture annuelle, collègue en copie, réponse d'absence, `inline` posé par iOS Mail) : ils sont traités comme des cas à tester, pas comme des faits. Sont écartés des **parties** de scénarios ou des **correctifs**, pour les raisons suivantes.

| # | Écarté | Raison |
| --- | --- | --- |
| a | Scénario 17, variante : deux chiffres inversés vers une autre commande réelle du même client, avec un état cohérent avec le texte | Aucune donnée ne distingue une faute de frappe d'une citation exacte quand le n° existe, appartient au client et s'accorde au texte. **Revu le 2026-11-16 (R6, n° ancré, point 2)** : pour un suivi ou un point relais avec un n° écrit, une autre commande non annulée du client, **quel que soit son état** (livrée comprise), dont le n° diffère d'un seul chiffre ou de deux chiffres adjacents échangés, envoie en exception (règle « R6, §12 a (chiffres voisins) ») ; r020 n'est plus un écart connu. Raison : T10 à T12 citent le n° ; une réponse sur la commande voisine serait fausse. Reste écarté : une faute non adjacente (deux chiffres éloignés échangés, deux chiffres changés) vers une autre commande réelle, que rien ne distingue d'une citation exacte ; une réponse de la cliente devient une exception (§4), le résiduel est mesuré par l'audit (§8.3). F1 sur un colis réellement immobile n'est pas une erreur en soi, et T2 ne cite pas de n° |
| b | Correctifs des scénarios 15 et 17 : exception dès que le client a 2 commandes sur 60 jours ; n° du `Re:` valable seulement pour la commande la plus récente | Le premier envoie presque tout client professionnel hebdomadaire en exception. Le second est faux comme règle générale : la commande la plus récente peut être la mauvaise (« ma commande de lundi », scénario 15). Remplacés par la concurrente plausible et la cohérence temporelle (R5, R6). **Précisé le 2026-11-16 (R6, n° ancré, point 3)** : la condition « aucune concurrente plus récente » ne vaut que pour le n° porté par l'objet d'une notification de la boutique, et seulement pour lever le veto de T10 à T12 ; elle ne rend jamais un n° valable à elle seule. R5 (cohérence temporelle d'une référence avec verbe d'événement, fenêtre d'âge du n° faible, « ma dernière commande ») reste vérifiée avant R6, inchangée |
| c | Scénario 25, grief « C14 repousse l'e-mail B d'un ou deux passages » | Le report est voulu : il donne la cadence humaine. Seuls le comptage d'essais et le silence étaient des défauts (A0, R3) |
| d | Scénario 25, correctif « T1 puis T2 si l'état Futurlog a changé » | Une réponse du client après T1 est une exception (§4), et T2 n'a pas de déclencheur sans message du client. Séquences de C11 : T6 puis T7, T4 puis T5, T7 puis T8 |
| e | Scénario 39, correctif « variante sans n° si aucun n° et si l'adresse ne correspond à aucune commande ouverte » | Contredit le scénario 2 : une adresse inconnue peut cacher une commande annulable. Sans n° ou sans état lu : jamais la variante sans n° ; exception urgente avec indice d'urgence, sinon T9 `numero_commande` (§4) |
| f | Scénarios 30 et 34, interdiction générale de T1 au passage de 16 h | En mode (a), le passage de 16 h précède l'enlèvement (`templates/client-colisee-en-attente.fr.md:30-33`) : seul l'envoi tardif est le risque (limite 16 h 30). L'interdiction ne vaut que pour les brouillons du mode (b) |
| g | Scénario 60, correctif « une valeur de champ qui est aussi un code postal français est un n° faible » | Les n° de Brow.X (15xxx à 18xxx) sont tous des codes postaux valides : la règle rendrait faible tout n° du champ. Remplacée par la corroboration indépendante de l'identité (R13 c) |
| h | Scénario 44, correctif « distance d'édition seulement sur les formes fautives attestées en M1 » | M1 n'est pas exécutée : le critère dépendrait d'une mesure future. Remplacé par : jamais sur un mot du dictionnaire (§2.1) |
| i | Scénario 73, correctifs « étiquette Gmail "dossier clos" » et « étiquette "ticket Futurlog ouvert" » | Ils ajoutent une étape à l'équipe. Le défaut sûr est l'humain pendant 60 jours, sans étiquette (R11 f) : un client qui revient après un traitement manuel reçoit un humain |
| j | Scénario 50, option « inclure le message d'origine dans l'unité classée » | Elle contredit R1 (l'unité est faite des messages non répondus) et reclassifie un texte déjà traité. Retenu : lecture lexicale sans reclassification (R3) pour les états de n° et de pièces. Seule dérogation, bornée à `EN_ATTENTE_PRECISION` (R1) : sans le message d'origine, la réponse à T9 n'aurait aucune intention citable |
| k | Scénario 67, ligne « ne pas envoyer si quelqu'un a déjà répondu » en tête du brouillon | Le corps doit rester le modèle au caractère près (C12). L'avertissement vit dans la fiche et l'étiquette « réponse préparée » |
| l | Scénario 78, règle DMARC appliquée aux formulaires | L'expéditeur d'un formulaire est `shopify.com` et l'identité vient du `Reply-To`, qui est aussi le destinataire : la règle d'alignement sur le `From` ne vaut que pour l'e-mail libre. Révisé le 2026-11-10 : le message du formulaire doit lui-même être authentifié pour `shopify.com`, sinon n'importe qui forgerait un « formulaire » (R13 a) |
| m | Scénario 58, « le premier message d'un fil n'est jamais clos », sans exception | Un « Merci » en réponse à une notification Shopify est un premier message légitime. Exception pour l'objet de notification sans marqueur (R12 b) ; volume mesuré en M1 |
| n | Scénario 59, usage du n° trouvé par l'extracteur large | Il peut être un fragment de téléphone ou de référence : il ne sert jamais à agir, il interdit T6 et envoie en exception (R5) |
| o | Scénario 75, relecture de toute la fenêtre de 60 jours à chaque décision | Seule la relecture d'une commande qui va agir est requise, avec une fenêtre qui la contient (R14 a) ; le coût de ≈ 3 700 lignes se mesure |


Sources : `docs/flux-*.md`, `docs/capacites-sav.md`, `docs/architecture.md`, `docs/formulaire-contact.md`, `templates/`,
`core/types.ts`, `eval/extract.ts`, `connectors/gmail.ts`. Documentation GitHub Actions, événement `schedule` (lien en R15 d). Règlement (UE) 2024/1689 et règlement (UE) 2026/1744 (Cellar, CELEX 32024R1689 et 32026R1744) ;
lignes directrices C(2026) 5054 (liens au §4 bis.2).
