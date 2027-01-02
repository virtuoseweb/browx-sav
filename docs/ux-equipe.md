# Spécification UX retenue : l'application SAV Brow.X pour Myriam et Cindy

Version du 2026-11-13. Synthèse de l'audit, des conceptions A (« coéquipière ») et B (« tableau de bord simple ») et de leur contre-lecture.
Les neuf défauts prouvés par la critique sont intégrés. Les lots U0 à U8 sont fusionnés sur `main` (`tasks/todo.md`) : les mentions
[existe] décrivent le code livré, les autres restent à construire ou attendent un accord.

**Repères de faisabilité**, posés sur chaque élément :
- **[existe]** : donnée et geste déjà présents dans l'application ;
- **[lecture]** : lecture de données à ajouter, sans écriture externe ;
- **[accord]** : dépend d'une décision de Simon ou de Brow.X, ou d'un lot IA d'`docs/agent-ia.md` ; rien n'est construit avant.

**Voix.** L'équipier parle en « je » dans les phrases rédigées : accueil, « En bref », réponses de l'agent. Il vouvoie. Les boutons,
étiquettes et titres restent neutres. Une phrase dit une chose ; une question à la fois (leçon de Cindy, `AGENTS.md`). Les clientes sont
au féminin, comme dans les deux conceptions.

**Sujets.** Une liste fermée, la même partout (filtre, titres, chiffres, agent) : les libellés de `LIBELLE_INTENTION` (`lib/libelles.ts`),
déjà en mots simples, soit Suivi de colis, Livré non reçu, Rétractation, Erreur de produit, Produit défectueux, Annulation, Modification
de commande, Facture, Point relais, Suivi d'un retour ; plus Question avant achat (catégorie prospect) et Autre (hors SAV, sans demande,
autre demande SAV). Dans un titre, le sujet passe en minuscule initiale (« Camille E., suivi de colis »).

## 1. Principes

1. **On parle des clientes, pas de la machine.** Un titre donne le nom et le sujet (« Camille E., suivi de colis »), jamais un numéro de
   dossier. Codes, identifiants, modes, règles et empreintes ne sont **pas rendus côté serveur** pour l'équipe. L'administration les
   retrouve dans un bloc « Détails techniques ». Seule exception admise (tranché le 2026-11-15 sur délégation de Simon) : l'adresse d'un lien interne vers la fiche
   par empreinte (`/clients/[empreinte]`, « Voir sa fiche »). L'empreinte est un HMAC, illisible sans la clé, et n'est jamais écrite à l'écran.
2. **Ce qui attend une personne passe avant tout le reste.** Une seule action principale en encre par écran. Les chiffres viennent après
   les demandes.
3. **Vrai ou rien.** Chaque fait affiché a une source et une heure de lecture. Une donnée absente se dit absente, jamais supposée. Les
   phrases d'état suivent les réglages lus en base, et distinguent ce que fait le service seul de ce que font vos clics.
4. **L'équipier lit et propose, vous décidez.** Aucun texte écrit par l'IA ne part sans clic. Aucune date de livraison n'est promise.
   L'application n'envoie aucun e-mail marketing : Shopify Email s'en charge.
5. **Un mot par idée, partout.** Le dictionnaire du §4 fait foi, et un test le vérifie sur les pages rendues. Le design de
   `docs/design.md` reste inchangé : rayon 6 px, aucune pilule, graisse 600 au plus, encre pour l'action principale, dégradé seulement
   sur la connexion, mono seulement pour les identifiants.

## 2. Navigation par rôle

Le rôle vient de `roleDe(adresse, autorisee, ADRESSES_ADMIN)` (`store/reglages.ts`). Le layout le calcule (`roleCourant()`,
`lib/role.ts`) et passe à la coquille le menu de ce rôle (`menuDe(role)`) ; `components/navigation.tsx` ne filtre rien. Hypothèse :
Myriam et Cindy ont le rôle `equipe`. La liste des adresses admin reste à trancher par Simon.

### Équipe : dix entrées, un seul groupe sans intitulé

| Entrée | Route | Contient | Remplace |
|---|---|---|---|
| Aujourd'hui | `/`, `/journal` | ce qui attend votre réponse, la journée du service, un chiffre utile ; le journal du jour (§3.1 bis), sans entrée à lui : « Aujourd'hui » reste active sur `/journal` | Tableau de bord, Exceptions |
| Demandes | `/dossiers`, `/dossiers/[id]` | toutes les conversations, filtrées par état et par sujet | Dossiers, File (pour l'équipe) |
| À confirmer | `/remboursements` | ce qui attend un clic : actions préparées par le service (annulation, changement d'adresse, renvoi ; H12 b, lot F, D7), puis fiches de feu vert des remboursements ; compteur = remboursements à valider + actions à confirmer (`compteurRemboursements` ; une lecture en échec : « ? » en rouge, précédé du compte connu, jamais « rien ») | « Remboursements » (D7, 2026-11-20) ; lien seul depuis Aujourd'hui |
| Clientes | `/clients`, `/clients/shopify/[id]`, `/commandes/[numero]` | carnet, fiche, commande | Clients, fiche par empreinte |
| Colis revenus | `/colis-revenus` (STOCKS-RETOURS-1202) | retours lus à l'entrepôt par le passage (90 jours) : état en mots d'équipe, dates d'annonce et de retour, transporteur, n° de suivi, articles revenus et abîmés, liens vers la commande et la demande ; lecture seule ; l'état du retour est repris par le n° de commande sur la fiche cliente (colonne « Retour », « N retours en cours » en tête), la page commande (bloc « Retour ») et la page demande (RETOURS-FICHE-1202) | rien (manque) |
| Non expédiées | `/commandes-non-expediees` (COMMANDES-NON-EXPEDIEES-1219, demande de Brow.X du 2026-12-17) | commandes payées que Futurlog n'a pas expédiées depuis plus de 2 jours ouvrés (délai réglable, administration), relevées à chaque tournée sous l'interrupteur `commandes_non_expediees_actives` (coupé par défaut) ; par commande, « Préparer le ticket Futurlog » ouvre un texte prérempli et modifiable, et seul le clic « Envoyer à Futurlog » écrit (chemin des messages de l'équipe à Futurlog, porte `envoi_manuel_actif`) ; une commande dont un ticket existe sort de la liste et n'en reçoit pas un second ; en tête, « À corriger chez Futurlog » (ALERTES-FUTURLOG-1224), toujours relevée : les commandes que Futurlog bloque, leur cause, sans formulaire | rien (manque) |
| Litiges | `/litiges` (LITIGES-FUTURLOG-1222 ; LITIGES-SUIVI-1223, demande de Brow.X) | trois vues par lien, avec compteur : « Avec Futurlog » (tickets du portail non résolus, filtres « En attente de notre réponse », « En cours chez Futurlog », « Tous », un tableau comme la liste de MyFuturLog, une carte par ticket au téléphone : statut « En cours » (avec « À Futurlog de répondre » quand c'est sûr), « En attente de notre réponse », « Résolu », côté cliente en étiquette, liens MyFuturLog et Shopify, montant noté et lien vers sa carte, seul endroit de ses gestes ; puis « Argent à réclamer » : totaux, « À vérifier », litiges à réclamer et réclamés, texte à copier) ; « Avec les clientes » (demandes encore ouvertes qui portent un litige) ; « Réglés » (litiges clos, tickets résolus des 60 derniers jours). Régler la demande ne ferme ni le ticket ni le litige. Rien n'est envoyé par l'application | rien (manque) |
| Stocks | `/stocks` (STOCKS-RETOURS-1202) | stock de chaque produit à l'entrepôt (disponible, réservé), pastilles « Rupture » et « Bas », lots dépliables, date de la dernière lecture ; produit nommé par son code (aucun nom relié) ; lecture seule | rien (manque) |
| Mes chiffres | `/business` | période au choix, comparaison dite, cartes par sujet, à regarder ; pages Ventes, Produits, Clientèle, SAV, Relances | Business |
| E-mails clientes | `/emails` (nouvelle) | préparer un envoi groupé dans Shopify Email | rien (manque) |
| Base de connaissance | `/connaissance`, `/connaissance/[id]`, `/connaissance/nouvelle` | les informations dont le service se sert pour répondre (fiches produits, recherches, ajouts de l'équipe), à vérifier, préciser ou écarter ; questions de clientes sans réponse ; compteur des informations À vérifier (lot K5, 2026-11-19, `compteurConnaissance`) ; questions sans réponse sous le tableau, pour que la recherche reste en haut à 390 px | rien (manque) |
| Parcours | `/parcours` | chaque sujet et ses réponses en blocs « Quand », « Le service vérifie », « Il répond », « Il fait », construits depuis le code (`lib/flux-blocs.ts`) ; liens vers le texte d'une réponse type et vers les positions dans Réglages ; aucune règle nouvelle créée ici (2026-12-15) | rien : il montre et relie |
| Réglages | `/reglages` (rendue selon le rôle) | pause, envoi depuis l'application, réponses types, signature | part de l'équipe des Réglages |

Les routes existantes sont gardées : seuls les libellés, les titres et le contenu changent. « Réponses types » (`/modeles`, vue équipe)
s'ouvre depuis Réglages. Cindy garde l'édition de ses textes (`store/modeles.ts:10`, `modeles/commandes-modeles.ts:15`) : seule
l'activation reste à l'administration quand le sujet est en réponse automatique.

### Administration : les dix entrées, plus « Espace Simon »

Espace Simon : File `/file`, Exceptions `/exceptions`, Alertes `/alertes`, Passages `/passages`, Canvas `/canvas`, Campagnes SAV `/campagnes`,
Coûts IA `/couts-ia`, Mise en service `/mise-en-service` (§3.9 bis). Un seul nom pour l'écran des campagnes (`NOM_CAMPAGNES`, `lib/noms-ecrans.ts`) : menu, titre, onglet, fil d'Ariane, lien des dossiers ; « Relances » seul est l'entrée de Mes chiffres (marketing), sans rapport. Ces pages gardent leur vocabulaire technique. Dans les pages de l'équipe, l'administration voit le même écran que l'équipe, dans les mêmes
mots, plus un bloc replié en bas de page (revue de design du 2026-12-23, `FICHE-COMMUNE-1223`, `CARNET-COMMUN-1223` : l'équipe et Simon partagent un compte) :
« Détails techniques » (classé A et B, motif, règle, modèle, fil, empreinte, « Relancer le flux »).

**Garde serveur.** Masquer une entrée du menu ne protège rien.
- Chaque page de l'Espace Simon appelle `exigerAdmin()` (nouveau `application/lib/role.ts`) en première ligne : le rôle `equipe` est
  renvoyé vers `/`.
- Aucun dossier n'est déplacé : `dossiers/[id]/page.tsx` importe `exceptions/commandes-exceptions.ts`, que l'équipe utilise pour
  « C'est réglé ».
- Une garde de page ne protège pas une server action. Chaque action garde son contrôle de rôle actuel, `reserve_admin` des campagnes
  compris (`lib/campagnes.ts:101`). Campagnes reste réservé à l'administration.

### Barre du haut

```
Brow.X SAV   [ Nom, e-mail ou n° de commande              ]   Je trie, vos réponses partent   Compte
```

- **Recherche** : une seule zone. Un nom, une adresse ou un n° de commande ouvre la fiche [existe, `components/recherche.tsx`]. Une phrase
  ouvre l'agent [accord, §5] ; tant que Simon n'a pas tranché, le texte indicatif reste « Nom, e-mail ou n° de commande ».
- **Phrase d'état** : remplace les trois marqueurs « Arrêt : non · Envoi réel : coupé · Mode : ombre ». Elle ouvre un petit panneau
  (niveau 4) : deux phrases d'explication, l'état par sujet, et le bouton « Mettre en pause ». La pause reste ainsi visible sur toutes les
  pages, pas cachée dans le menu Compte.
- **Téléphone** (`docs/design.md` §8 inchangé) : barre de 56 px, boutons Recherche et Menu de 44 px ; le menu plein écran commence par la
  phrase d'état.

### Phrase d'état : table de vérité

Entrées lues :
- `ReglagesLus` (`store/tableau.ts`) : arrêt, envoi réel, mode des passages, mode et disjoncteur de chaque flux ;
- `reglagesEnvoiManuel` (`store/db.ts`) : arrêt et `envoi_manuel_actif`, que `ReglagesLus` ne lit pas ;
- `jetonDeclencheur(process.env)` (`lib/declencheur.ts`) et `departPrevu` (`lib/envoi-manuel.ts`) : quand vos réponses partent.

« Vos réponses partent dans quelques minutes » n'est écrit que si `departPrevu` est immédiat (L15 fusionné) **et** si le jeton de
déclenchement existe. Sinon la même ligne dit « Vos réponses partent avec la tournée de 11 h ou de 19 h 30 », comme au §3.3.

Le service répond seul à un sujet si `modeEffectif` (`store/db.ts:222`, plus bas du mode des passages et du mode du sujet) vaut
`envoi`, si l'envoi réel est actif et si le disjoncteur du sujet est fermé. Le lot U1 le confirme par test contre `jobs/actions.ts`.

| Arrêt | Réponses du service | Envoi depuis l'application | Phrase courte (barre) | Phrase longue (panneau, accueil) |
|---|---|---|---|---|
| actif | sans objet | sans objet | En pause, rien ne part | Le service est en pause : rien ne part, ni mes réponses ni les vôtres. Seul Simon peut le relancer. |
| non | j'observe partout | ouvert, départ immédiat et jeton présent | Je trie, vos réponses partent | Je lis et je trie vos e-mails. Je ne réponds pas encore seule. Vos réponses partent dans quelques minutes. |
| non | j'observe partout | ouvert, sans jeton ou avant L15 | Je trie, vos réponses partent | Je lis et je trie vos e-mails. Je ne réponds pas encore seule. Vos réponses partent avec la tournée de 11 h ou de 19 h 30. |
| non | j'observe partout | coupé | Je trie, rien ne part | Je lis et je trie vos e-mails. Rien ne part pour l'instant, ni de moi ni de vous. Simon peut ouvrir vos envois. |
| non | je prépare (au moins un sujet) | ouvert ou coupé | Je prépare des réponses d'essai | Je prépare pour essai les réponses au suivi de colis : vous les voyez en brouillon dans Gmail, adressées à la boîte SAV. Elles ne partent jamais vers la cliente. (Sujets cités d'après les modes lus ; le brouillon a pour destinataire la boîte SAV elle-même, `connectors/gmail-brouillons.ts`. Puis la ligne « vos réponses » selon l'envoi depuis l'application.) |
| non | je réponds seule (au moins un sujet) | ouvert ou coupé | Je réponds aux demandes simples | Je réponds seule au suivi de colis. Je vous laisse les autres demandes. (Sujets cités d'après les modes lus.) |
| non | un sujet mis en pause automatiquement | indifférent | ajoute « , un sujet en pause » | Le suivi de colis est en pause automatique après des erreurs. Simon regarde. |
| illisible | | | État inconnu, rien ne part | Je n'arrive pas à lire les réglages. Par prudence, considérez que rien ne part. Réessayez dans une minute. |

Une valeur illisible s'écrit, elle ne se suppose jamais (`lib/etat-service.ts`, règle actuelle conservée). Les compteurs « répondu seule »
n'apparaissent que si au moins un sujet est en réponse automatique (défaut 2 de la critique).

## 3. Écrans

Chaque écran garde le squelette de chargement, l'état vide et l'état « source indisponible » de `docs/design.md` §7 et §8, reformulés
selon le §4.

### 3.1 Aujourd'hui (`/`)

**But.** Savoir en dix secondes ce qui attend une réponse, et ce que le service a fait sans vous.

**Contenu, dans l'ordre.**
1. Salutation et date. Le prénom vient de la session Google (`session.user.name`, à vérifier), sinon « Bonjour ».
2. Phrase longue d'état (§2).
   Puis la carte **Synthèse de la dernière tournée** : ses chiffres, les validations en attente, « Voir la synthèse » (§3.1 ter). Absente sans tournée.
3. **À vous de répondre** : demandes en exception non réglées, les plus anciennes d'abord. Chaque ligne : nom, sujet en mots simples,
   extrait de deux lignes du dernier message, ancienneté (la même date que la liste ; « lue il y a … » quand Gmail ne la donne pas), bouton « Lire et répondre ». Au plus cinq, puis « Voir les 12 ».
4. **Depuis 24 h** : une phrase rédigée selon le mode. En observation : « J'ai lu 14 e-mails : 3 attendent votre réponse, 2 publicités
   ignorées. » En réponse automatique seulement : « J'ai répondu seule à 9 clientes. »
5. **Un chiffre utile** : ventes des 30 jours jusqu'au dernier jour calculé (« Ventes des 30 jours jusqu’au 12 novembre » ; en lecture directe, « Ventes des 30 derniers jours » et la mise en garde) [existe], avec la comparaison quand elle existe [lecture], lien « Mes chiffres ».
   Colis immobiles depuis 5 jours ou plus [lecture], lien vers la liste.

**Actions.** Principale : « Lire et répondre » sur la première ligne. Secondaires : « Voir les 12 », « Mes chiffres ».

**Données.**
- Demandes en exception : `requeteExceptions` et `exceptions_traitees` (`store/tableau.ts`) [existe].
- Noms : `nomsDesClientes` (`lib/noms-clients.ts`) [existe].
- Extrait : lecture Gmail bornée de `lib/lecture-directe.ts`, sans rien écrire en base [existe pour un dossier, à borner pour cinq].
- Comptes sur 24 h : `decisions` et `ecartes` [existe].
- Ventes : `lireVentes` [existe] ; comparaison [lecture, lot U2].
- Colis immobiles : `observations_colis` et `etats_futurlog` avec `vu_le`, sur toute la boutique [lecture].

```
Bonjour Cindy                                                jeudi 13 novembre
Je lis et je trie vos e-mails. Je ne réponds pas encore seule.
Vos réponses partent dans quelques minutes.

À vous de répondre
  Camille E.    Suivi de colis                                     il y a 3 h
                « Bonjour, je n'ai toujours rien reçu et… »       [Lire et répondre]
  Sonia B.      Produit défectueux, 2 photos                             hier
  Salon Lumière Question avant achat                                     hier
                                                                 Voir les 12

Depuis 24 h, j'ai lu 14 e-mails : 3 attendent votre réponse, 2 publicités ignorées.

Ventes des 30 derniers jours : 18 400 €                          Mes chiffres
4 colis n'ont pas bougé depuis 5 jours                           Les voir
```

**Vide.** « Rien ne vous attend. Je vous préviens ici dès qu'une cliente a besoin de vous. »

### 3.1 bis Journal du jour (`/journal`, tranche 4 du plan H9)

**Entrée.** Lien « Voir le journal du jour : tout ce que le service a fait » sous « Depuis 24 h » d'Aujourd'hui ; aucune entrée de menu (la
coquille garde ses huit entrées), « Aujourd'hui » est active sur `/journal` (`application/lib/role.ts`).

**Contenu.** Une journée de Paris, de minuit à minuit, les lignes du rapport du soir (`store/journal-jour.ts`) : à faire par l'équipe, ce que le
service a fait ou aurait fait seul, demandes en attente, anomalies. Le jour même seulement : l'attente, les réclamations à valider, les sujets en pause
et la phrase du mode d'observation (photos du présent). Sous chaque ligne, les demandes concernées, nommées comme le titre de leur page (« Camille E.,
suivi de colis » ; sans nom vérifié « Demande, suivi de colis »), douze au plus puis « et N autres ». Jamais un numéro de demande (principe 1).
Navigation : « Jour précédent », « Jour suivant » (absent aujourd'hui), « Revenir à aujourd'hui ». Un jour refusé ou futur montre aujourd'hui et le dit.

**Mots.** `JOURNAL` de `application/lib/vocabulaire-equipe.ts` ; les lignes viennent de `composerJournal`, contrôlées par la garde des mots
(`scripts/verifier-mots-equipe.ts`). L'intro dit que le rapport du soir couvre de 20 h 15 à 20 h 15, la page de minuit à minuit.

### 3.1 ter Synthèse d'une tournée (`/synthese`, SYNTHESE-TOURNEE-1224)

**Entrée.** « Voir la synthèse » dans la carte d'Aujourd'hui ; aucune entrée de menu. La dernière tournée par défaut, `?tournee=<n>` pour une autre ;
« Tournée précédente », « Tournée suivante ». Une tournée est un passage terminé qui a traité au moins une demande.

**Contenu.** Les chiffres, puis **À valider** (état du moment, toutes tournées : remboursements, actions préparées, réclamations Futurlog, avec le lien où
l'on valide), **À vous de répondre ou de décider** (urgentes, réclamations, remboursements d'abord), **Traitées par le service**, **Avancées depuis**. Chaque
demande dit ce que la cliente veut, ce que le service a répondu (ou pourquoi non) et ce qu'il reste à faire. La décision vient d'une liste fermée
par sujet (`application/lib/vocabulaire-synthese.ts`, `A_DECIDER`) : elle nomme le choix, n'affirme jamais qu'un remboursement est dû. Lecture seule.

### 3.2 Demandes (`/dossiers`)

**But.** Retrouver une conversation, et voir d'un coup d'œil qui s'en occupe.

**Contenu.**
- Recherche par nom, e-mail ou n° de commande [existe].
- Un contrôle segmenté : À vous de répondre, À confirmer, À Futurlog de répondre, À la cliente de répondre, Le service a répondu (non exclusif, SERVICE-A-REPONDU-1225), Réglées, et Autres demandes quand cet onglet n'est
  pas vide (le « reste » ne se cache plus). Chaque demande est dans un seul onglet (`groupeDemande`, `lib/demandes-base.ts`, première règle qui s'applique) :
  1. À vous de répondre : la cliente attend une réponse (envoi d'issue inconnue, exception du jour sans suite, prise par « Je m'en occupe », réponse prévue sans suite). Depuis `A-CONFIRMER-1225` (2026-12-25), une
     demande déjà répondue où il reste un geste, un simple merci et une question de Futurlog n'y sont plus ;
     « À confirmer », juste après : la cliente a sa réponse, il reste un geste de l'équipe (le service a annoncé une suite, `reponse_attente_suite_equipe`), ou Futurlog attend une réponse. Mêmes demandes en tête de la page
     « À confirmer » (`lib/a-confirmer.ts`), sauf celles qui y ont déjà leur fiche ;
  2. Réglées : close, ou dernière décision marquée « C'est réglé » ;
  3. Traitées par le service (depuis le 2026-12-25, jamais sur la seule ombre) : la dernière décision du routeur avait choisi une réponse type ou une réclamation, ou le service a une réponse partie ou prévue
     (`envois`) ou une réclamation Futurlog prévue ou ouverte (`tickets`), ou la ligne d'ombre de la DERNIÈRE décision du routeur de la demande (`routes_ombre`, `decision_id` égal à cette
     décision ; `meme_message` dit seulement que le message relu au calcul est celui de la décision, jamais que la cliente n'a pas récrit depuis : une ombre calculée sur un
     message plus ancien ne compte pas) dit une réponse type ou une réclamation ; une ombre qui laisserait la demande à l'équipe n'en fait pas une demande traitée ;
  4. À la cliente de répondre : une réponse de l'équipe est partie, prévue ou tapée dans Gmail depuis son dernier message (application ou Gmail), sans traitement ci-dessus ; une
     réponse du service (table `envois`) passe avant, dans « Traitées par le service ». En tête de cet onglet, « Ce que le service attend »
     (2026-11-19, `VUE-ATTENTES-CONVERSATION`) lit les réclamations ouvertes, les gestes de l'équipe et les événements (`store/attentes.ts`
     `dossiersEnAttente`, règle de clôture de la liste `closEnSql`) et, pour « Réponse de la cliente », la lecture même de cet onglet
     (`demandesEnAttenteCliente`, lot C `ATTENTES-ONGLET-COHERENCE`, sous les mêmes filtres Sujet et « Demandes non réglées » : le compteur et le bloc
     disent le même nombre, le Journal du jour aussi sans filtre, et la phrase de l'écran ne le cite que sans filtre) : comptes par attente ; sur
     l'onglet, « Réponse de la cliente » est comptée sans être listée (la liste dessous la montre, une seule fois), les autres attentes en lignes
     (cadre `onglet` ; la fiche d'une cliente, cadre `fiche`, liste tout sans la phrase de l'onglet), une ligne par demande avec le nom court de la cliente lu dans Shopify (lot C `ATTENTES-NOMS`, squelette pendant la lecture, sujet seul
     si Shopify ne répond pas), son sujet, jamais un numéro, son ancienneté et, sur sa propre rangée qui passe à la ligne à 390 px
     (`ATTENTES-LIGNE-390`), « votre équipe s'en occupe » si la conversation est gelée, triée par `tri` (défaut de la page : les plus récentes d'abord) [existe, `components/attentes-conversation.tsx`] ;
  5. Autres demandes : le reste (notification, message sans demande). Une phrase sous le contrôle dit ce que contient l'onglet ouvert.
  Ancien paramètre `vue=service` : mène à `traitees`.
- Étiquettes d'état (réunion du 17/12, la cliente les lisait mal) : chaque libellé dit qui doit agir (« À vous de répondre », « À la cliente de répondre », « À Futurlog de répondre ») ; une seule table de couleurs, `lib/demandes-etat.ts` `FAMILLE_GROUPE` : à vous en bleu, on attend quelqu'un en gris, traitée par le service en vert, réglée ou autre en discret, « Urgente » en rouge en plus de l'état. Le sens de chaque étiquette est en infobulle et dans la légende repliable « Que veulent dire les étiquettes ? » sous les onglets (`components/marqueur-etat.tsx`, `SENS_ETATS`).
- **Simulé, mesure honnête (lot 3, tranche 1)** : le parcours ne compte une étape « seule » que si elle suit l'état chaîné du rang précédent (`chaine`), si elle est décidée
  sur des faits datés (`faitsNonDates` faux), et si le juge l'a trouvée concordante (`jugement` lu dans `concordances.ecart`). Raisons ajoutées (`SIMULE.causes`) : sans état (aussi le rang 1 d'une conversation qui en suit une autre du même dossier : l'état n'est pas chaîné entre fils ; garde posée avant tout arrêt affiché),
  divergence (issue `diverge`, hors « laissées »), faits non datés (lecture de commande postérieure de plus d'un jour au message, lecture Shopify vide comprise), non comparable, non jugée. Une réclamation ouverte à l'issue inconnue est une issue à part (`reclamationOuverte`), jamais comptée seule.
  La note `SIMULE.noteBaisse` dit en clair que le nombre peut baisser. Un seul `version_ombre` par dossier (le plus récent) ; un fil sans ligne à cette version est un trou, non un repli. Écart connu : la page du dossier montre encore les rangs des versions plus anciennes que l'onglet ne lit pas (`simule-base.spec.ts` B15, suivi 11).
- **Simulé, filtre « À vérifier »** (JUGE-A-VERIFIER, `verifier=1`, onglet Simulé seulement, perdu en changeant d'onglet) : contrôle « Voir : Toutes / À vérifier » sous les onglets (« Voir », jamais
  « Afficher », déjà le bouton du filtre Sujet juste à côté) ; il liste les demandes dont une étape est une carte à vérifier de la semaine (graves soupçonnées sans avis, plus, parmi cinq cartes « même issue » ou
  « compatible » tirées par empreinte de la clé et de la semaine, celles encore sans avis : le tirage se fait avant de retirer les cartes vues, un avis n'en fait entrer aucune autre, `cartesAVerifier`), lues sur
  les mêmes lignes que la page Mise en service (`lireSimuleesDeLaVue`, qui passe toujours les cibles de `lireCiblesAVerifier` à `lireLignesSimulees`). Sous ce filtre, le bilan de l'onglet n'est pas affiché.
  Une liste vide ne montre aucune demande : « Rien à vérifier cette semaine. », ou « Rien à vérifier cette semaine sur ce sujet. » avec un sujet (`phraseVideSimule`).
- **Simulé** (lot L3, `vue=simule`, dernier onglet) : le mode ombre rendu visible, « comme s'il faisait, mais il ne fait pas ». Vue NON exclusive : elle n'a pas de groupe
  (`GroupeDemandes`, `groupeEnBase`, les comptes et les phrases des cinq onglets ne la connaissent pas), son compte et sa lecture sont dans `lib/simule-base.ts`. Contenu : toutes
  les demandes non ignorées qui ont une décision du routeur, une ligne chacune (nom court de la cliente par la même lecture Shopify que les autres onglets, sujet, ce que le service
  aurait fait). Pour chacune, le parcours se lit sur TOUS ses rangs simulés (lot 0 : table `simulations`, un rang par réponse de l'équipe, au plus `RANG_MAX` = 8),
  conversation par conversation (ordre de leur première décision), un rang par (conversation, rang) : le calcul le plus récent, puis le masque du rang 1 sans réponse de
  l'équipe. Une conversation sans simulation visible prend sa dernière décision qui a vraiment lu le message (ni `fil_humain`, ni `lecture_impossible`) comme étape 1 (repli par
  conversation, jamais par demande) ; une conversation qui n'a que `fil_humain` n'a aucune étape. Une décision appartient à la demande par son dossier ou, quand elle
  n'en a pas (décisions du 10/11 d'avant la création des dossiers), par un fil de la demande, comme les cartes de la page. Ce que le service aurait fait à chaque étape suit la route permise AUJOURD'HUI
  (`route_aujourdhui`) : une réponse prévue mais pas encore ouverte est « laissée ». La marche s'arrête au PREMIER défaut (`lireParcours`, `lib/simule.ts`) : étape laissée ou réponse
  d'attente (T15, T18) ou fiche de validation humaine (`fiche_validation_humaine`, le clic de l'équipe manque) = « arrêtée avant la fin », cause et étape dites ; rang manquant, fil repris depuis la dernière simulation, ou plafond de 8 rangs atteint (cause « plafond », rien n'est simulé au-delà) = « non mesurable » (un rang manquant
  avant une étape laissée ne donne jamais « arrêt » : l'arrêt n'est dit que si les données le prouvent) ; sinon « traité seul de bout en bout » (réponses, réclamations Futurlog, « rien » : une demande
  où la bonne décision est de ne rien envoyer compte seule, affichée à part « sans aucune réponse à envoyer » (un T1 reporté au jour ouvré suivant n'en est pas une) ; une réclamation dont l'issue n'est pas observée est une issue à part, jamais comptée seule). Le
  nombre d'étapes qu'une demande aura n'est pas connu d'avance : le compte porte sur les rangs observés, l'interface le dit. Le DÉNOMINATEUR est le total des demandes de l'onglet, non simulées comprises.
  En tête : « Si le service avait agi seul, il aurait traité de bout en bout N demandes sur TOTAL. Rien n'a été envoyé. », puis les comptes (« qu'il aurait traitées seul, de bout en bout », dont « sans aucune réponse à envoyer » et dont
  « une réclamation Futurlog qu'il aurait ouverte, issue inconnue », « où il aurait fait autre chose que votre équipe » (divergence : issue à part, hors des arrêts) ; « qu'il vous aurait laissées avant la fin » ; « non mesurables jusqu'au bout » ; « pas encore simulées »), les notes d'honnêteté, puis « Où le service se serait arrêté, et ce qui n'est pas simulé »
  (étape et cause : raison en clair de `RAISONS_SIMULEES` de `lib/vocabulaire-categories.ts`, réponse d'attente, fiche à valider, étape pas simulée, plafond). L'explication dit que chaque étape est simulée sur les vrais messages de la cliente, qui répondait à l'équipe et non au service. « de bout en bout » figure partout : ce n'est pas la mesure « l'aurait traitée seule » de Mes chiffres.
  Chaque ligne : sujet, ce que le service aurait fait (traité seul en N étapes, arrêt à l'étape k pour telle raison, non mesurable au-delà de l'étape n), puis, seulement pour une demande qui n'est pas arrêtée, sans « rien à envoyer » ni réclamation et dont une étape est lue, « Dernière étape connue » (à la place, la phrase de la réclamation quand il y en a une), lien vers la demande. Filtre Sujet
  seul (ni affichage par cliente, ni tri, ni filtre « non réglées »). Non simulé, dit tel quel : la réponse de Futurlog, la relance après quelques jours, la solution finale d'un
  remboursement. Concordance du compte avec une requête SQL indépendante et des cartes de la page : `lib/simule-base.spec.ts`.
- Dans « Traitées par le service », sous chaque ligne : ce que le service a fait ou aurait fait (« Le service aurait envoyé la réponse type « … » », « aurait ouvert
  une réclamation Futurlog (…) », « l'aurait laissée à l'équipe : raison » ; « a envoyé … le … » seulement quand une ligne d'envoi ou de réclamation existe), puis ce que
  l'équipe a fait (« Vous avez répondu dans Gmail hier à 8 h 16. » ; une réponse prévue depuis l'application mais pas partie dit « Votre réponse va partir depuis l'application. »). L'état d'une seule demande s'écrit au singulier (« Traitée par le service », « Réglée »). Les noms des réponses types sont ceux du vocabulaire (jamais le code T1 ou F1)
  (`lib/traitement-service.ts`, `lib/vocabulaire-equipe.ts` `TRAITEMENT`).
- Cohérence liste et page (lot L0) : « la cliente a écrit en dernier » est un seul fait (`clienteAttendEnBase`, `clienteApresReponseGmailEnBase` de `lib/demandes-base.ts`, `fils.dernier_auteur`). Sur un fil HUMAIN dont la cliente a récrit, l'en-tête dit « La cliente a écrit après votre réponse dans Gmail… : à vous de répondre » (plus « Vous avez répondu dans Gmail »), le motif `fil_humain` ne dit « avant ma lecture » que sans lecture antérieure du même fil (`filDejaLu`), « C'est réglé » demande une confirmation quand la cliente attend (`components/geste-regle.tsx`), `classification_absente` se lit « Lecture automatique en échec : à lire », sa lecture n'est jamais le sujet (SQL `lectureSql`, fonction `sansLectureEnPanne`), et la carte du service dit « Commande retrouvée par l'adresse e-mail » quand aucun n° n'est cité.
- Deux filtres : Sujet, avec la liste fermée de l'en-tête, et « Demandes non réglées » (Toutes, 2 ou plus, 3 ou plus ; paramètre `nonreglees`, liste blanche,
  `lib/demandes-etat.ts`). Il garde les clientes qui ont au moins N demandes non réglées, c'est-à-dire « À vous de répondre », « À la cliente de répondre » ou
  « Traitées par le service » : les réglées et les autres demandes ne comptent pas. Le compte porte sur TOUTES les demandes non ignorées de la cliente, pas seulement
  celles de l'onglet ouvert ; il vaut en Par demande comme en Par cliente, et les pastilles des onglets, le total et l'historique restent vrais (une cliente retenue
  garde tout son historique). Limite dite sous le contrôle : deux adresses que seule la commande citée relie sont comptées à part (« Une cliente qui écrit depuis deux adresses
  peut manquer à ce filtre. »). Sans résultat : « Aucune cliente n'a au moins N demandes non réglées ici. » ; avec un sujet en plus, la phrase cite les deux filtres. Aucune action en masse : ce sont des filtres de lecture.
- En Par cliente, une ligne de bilan sous le résumé de l'onglet dit toutes ses demandes en parts disjointes, les mots des marqueurs (« Toutes ses demandes : 1 à vous de
  répondre, 2 en cours, 2 réglées » ; « en cours » ne compte jamais « à vous de répondre »), lue en base sur
  toutes ses demandes, jamais déduite des lignes affichées. Le tri « Le plus de demandes non réglées d'abord » (`tri=nombre`, Par cliente seulement ; en Par demande il
  retombe sur « Plus récentes d'abord ») ordonne les cartes par ce nombre, puis la plus récente d'abord.
- Lignes : nom, sujet, dernier message (date), état en mots. La date est celle du dernier message de la cliente chez Gmail (`fils.dernier_message_le`, seulement si
  l'auteur du dernier message est la cliente et relevé après la dernière lecture, sur la conversation de la DERNIÈRE décision du routeur : sur une demande à plusieurs
  conversations, la date d'une conversation plus ancienne ne se fait pas passer pour celle du dernier message) ; à défaut « lu » et l'heure où le service a lu le message : une date ne se fait jamais passer pour l'autre
  (`dateDemandeEnBase`, la même pour la liste, la vue par cliente, la page de la demande et Aujourd'hui). Seule exception, l'onglet « À la cliente de répondre »
  (Par demande et Par cliente, pas l'historique) : le dernier message du fil y est le nôtre, donc l'heure de lecture n'apprenait rien ; la ligne dit « répondu 13 nov., 11 h 08 »
  (`repondueLeEnBase`, infobulle « Date de votre dernière réponse (Gmail ou application). »), la plus récente entre la réponse tapée dans Gmail (`reponseGmailLeEnBase`) et les
  envois de l'équipe (`envois_manuels`) ou du service (`envois`) partis (statut `envoye`) depuis la dernière décision du routeur. Une réponse planifiée ou prévue,
  pas encore partie, n'est pas « répondu ». Aucune réponse partie datée : l'affichage d'avant, jamais une date inventée. Le tri de l'onglet reste celui de `dateDemandeEnBase`. Au téléphone, une carte par ligne, cible de 44 px.

Les colonnes Décisions, Envois, Tickets, les neuf états du fil et les filtres Route, Intention et Exclusion passent dans l'Espace Simon
(`/file`). Les e-mails ignorés (publicité, robots, nos propres adresses) n'apparaissent pas pour l'équipe ; l'administration les voit
dans `/file`.

- **Affichage** (retour de Simon, 2026-11-15) : « Par demande » (défaut, la liste ci-dessus) ou « Par cliente » (`affichage=clientes`), qui
  garde le segment et le sujet. Une carte par cliente : nom, « 2 demandes, sur 2 commandes différentes », dernier message, « Voir sa fiche » ;
  ses demandes du segment sur un rail, dans l'ordre du temps (date, n° de commande, sujet, état) ; « Voir l'historique » déplie ses autres
  demandes, réglées comprises (20 au plus, dit à l'écran). Clé d'une cliente : client Shopify de la commande citée, puis identité gardée au
  passage, puis l'adresse ; deux adresses du même client Shopify font une seule carte. Borne : des clientes entières jusqu'à 100 demandes,
  la coupe dite à l'écran (`lib/demandes-clientes.ts`, `lib/demandes-base.ts` `lireDemandesParCliente`).
- **Trier par** (`tri=attente`) : « Plus récentes d'abord » (défaut) ou « En attente depuis le plus longtemps » (le dernier message le plus
  ancien d'abord ; « Plus anciennes d'abord » dans Réglées). Par cliente, les cartes suivent la demande la plus pertinente de chacune.

**Actions.** Ouvrir une demande. Aucune action en masse.

**Données.** `listeDossiers`, `filtreDossiers` (`store/vue-client.ts`), `ETATS_FIL` regroupés en trois états par `vocabulaire-equipe.ts`,
noms par `components/dossiers-nommes.tsx` [existe].

```
Demandes                                    [ Nom, e-mail ou n° de commande ]
[ À vous de répondre 3 | À la cliente de répondre 6 | Traitées par le service 11 | Réglées ]   Sujet [Tous ▾]

Camille E.      Suivi de colis        hier, 18 h 12      À vous de répondre
Sonia B.        Produit défectueux    hier, 9 h 40       À vous de répondre
Léa M.          Suivi de colis        aujourd'hui, 8 h   Traitées par le service
                Le service aurait envoyé la réponse type « Colis en attente chez le transporteur ».
                Vous avez répondu dans Gmail aujourd'hui à 8 h 16.
```

### 3.3 Page d'une demande (`/dossiers/[id]`)

**But.** Comprendre la demande, vérifier les faits, répondre une fois, et dire si c'est réglé.

**Contenu, au bureau en deux colonnes.**
- **En-tête** : « Camille E., suivi de colis », état en mots, « Elle a écrit hier à 18 h 12. C'est sa 3e commande. »
- **Colonne gauche, la conversation** : messages de la cliente et réponses envoyées, du plus ancien au plus récent. Les pièces jointes
  s'annoncent en mots (« 2 photos jointes ») [existe : marqueur seul] ; les vignettes demandent une lecture Gmail des pièces [accord].
  La conversation est à gauche, à côté de la réponse, pour qu'elle soit lue avant d'écrire (critique, B).
- **Colonne droite, « Ce que j'ai vérifié »** : seulement les faits qui ont une source.
  - « Commande #15400 du 5 novembre, expédiée » : statut d'expédition Shopify, `EXPEDITION_SHOPIFY` [existe] ;
  - « Remise à Colis Privé le 8 novembre » : `dateExpedition` de Futurlog (`store/schema.ts`, `ColisGarde`) [existe] ;
  - « Pas de mouvement depuis 5 jours » : immobilité calculée par `observations_colis` [existe en base, à afficher] ;
  - « Réclamation envoyée à Futurlog le 12 novembre » : `tickets` [existe] ;
  - « Futurlog vérifié il y a 2 h » : `vu_le` d'`etats_futurlog` [existe].
  - Jamais « Payée » ni « Préparée le » : `connectors/shopify.ts` ne lit aucun paiement.
  - Livraison et suivi (Lot A, 2026-11-15), pour la commande de la cliente seulement, jamais pour celle d'une autre adresse : adresse complète
    ou point relais, facturation si elle diffère, contact, état des expéditions, « livrée le » (`deliveredAt` de Shopify, quand Shopify le donne)
    et lien « Suivre le colis », cliquable seulement s'il vient de Shopify et passe la liste fermée de domaines de `core/route/lien-suivi.ts`
    (`components/livraison-vue.tsx`). Les colis Futurlog restent en faits « Remise à … le … ».
- **En bref** : trois lignes au plus tirées par le code du sujet et de l'enquête du passage (`lib/resume-demande.ts`) : sa demande (« Elle demande où est son colis. »), la situation, puis la raison ou l'action [existe en libellés]. Pièce jointe non demandée (R2.2) : la raison est « Pièce jointe non demandée » (libellé `FIXES`, `lib/vocabulaire-categories.ts`) et, sous elle, la ligne « Le texte parle de : <sujet en mots d'équipe>. » (`texteParleDe`, `data-texte-parle-de`) seulement quand A et B s'accordent sur un sujet nommé et que le texte a donné une lecture fiable (rien pour « Autre », des lectures différentes, un texte trop court, une preuve absente) ; le sujet du dossier, sa catégorie, la sous-catégorie (« Pièce jointe non demandée »), la colonne « Demande » des listes, le filtre par sujet et l'enquête ne reprennent pas cette lecture (la pièce n'est jamais lue, seul le texte l'est, pour la mesure). La synthèse
  rédigée par l'IA arrive avec l'enquête des lots IA 3 et 4 [accord].
- **Répondre** : champ de texte prérempli de la signature d'équipe (« Belle journée à vous, » puis « L’équipe Brow.X Professionnel »),
  modifiable (lot L15, code partagé avec les campagnes) ; sous le champ, « Votre signature est déjà écrite en bas du message. » ; un
  message réduit à la signature est refusé ; bouton « Envoyer ».
- **Enregistrer comme réponse type** (2026-11-17) : sur chaque message de l'équipe de la conversation (auteur « nous », envoyé depuis l'application ou depuis Gmail ; jamais la cliente, un tiers ni une réponse automatique du service, `reponseDeLEquipe`, `lib/conversation.ts`), un bouton discret ouvre le panneau d'enregistrement (`components/enregistrer-reponse.tsx`, le même que celui du bloc Répondre) avec une zone modifiable préremplie du texte propre du message (sans l'historique cité), le nom, « Voir l'aperçu », les refus puis « Enregistrer cette réponse ». Sous l'aperçu : « Vérifiez qu'il ne reste aucun nom ni détail propre à cette cliente. » Le serveur refait tous les contrôles (aperçu obligatoire côté page, texte inchangé depuis l'aperçu) ; refus ajouté : tout lien autre que celui du portail (`lien`). Aucun identifiant Gmail dans la page. Dans la carte « Le service aurait… », sous « Ce qu'a fait votre équipe », le lien « Enregistrer la réponse de votre équipe » mène à l'ancre du message, seulement quand cette réponse existe.
- **Réponse proposée** [accord, lot IA 5, puis accord de Brow.X sur le ton] : quand elle existe, elle préremplit le champ, marquée
  « Proposée, à relire ». Sans proposition, ce qui sera le cas général jusque-là, le champ reste vide et rien n'est annoncé. La
  proposition n'est jamais affichée deux fois et ne contient ni date ni signature, sinon le filtre de la brique 3 la refuse.
- **Demander sur cette demande** [accord, lot IA 7] : sous la zone Répondre, pas sous « Relancer », qui passe chez Simon (§5).
- **Le service aurait…** (2026-11-15), sous la conversation, avant « Répondre » : une carte par réponse de l'équipe, qui rejoue ce que le service aurait fait juste avant elle.
  Rien n'est envoyé et aucun brouillon n'est créé. La carte dit l'action complète en une phrase : « Le service aurait répondu : … » avec le texte du modèle actif tel
  qu'il partirait, « Le service aurait ouvert une réclamation chez Futurlog : … » avec son sujet et sa description, suivie de « Aucune relance planifiée : Futurlog répond toujours. La réclamation reste en attente, suivie avec son ancienneté ; si besoin,
  une personne de l’équipe relance Futurlog elle-même. » (H10 c), ou « Le service vous l'aurait laissée. » avec la raison (« Je vous la laisse : photos à regarder. ») et ce qui l'a arrêté. Viennent ensuite « Pourquoi »,
  « Ce que le service a vérifié » et, quand le juge a lu la vraie réponse de l'équipe, « Ce qu'a fait votre équipe » en mots. Les variables que la base ne garde pas
  (prénom, lien de suivi, transporteur) restent visibles comme « lu à l'envoi » : jamais inventées. À partir de la deuxième réponse de l'équipe : « Simulé sans vos
  réponses précédentes ». Quand un sujet n'est pas encore ouvert à la réponse seule, la carte dit « laissée » puis ce qu'il aurait préparé une fois ouvert. Une décision
  réelle du service s'affiche dans la même carte (« Ce que le service a décidé »), avec ce qui est vraiment parti.
  Lot L3 : quand le service vous l'aurait laissée, la carte la plus récente ajoute « Ce qui manque pour qu'il réponde seul » (la raison en clair, la même que l'onglet « Simulé »)
  et le bouton « Voir la réponse que le service aurait écrite » : le même proposeur et les mêmes gardes que « Proposer une réponse » (interrupteur, plafond du jour, filtre),
  mais le texte s'affiche en lecture seule, marqué « Simulation : rien n'est parti, rien n'est enregistré », sans bouton d'envoi, jamais posé dans le champ Répondre ni gardé ;
  interrupteur coupé : « Réponses IA coupées dans Réglages. » (`components/reponse-simulee.tsx`, `simulerReponseDuService` de `lib/proposer-reponse.ts`). Les étapes qu'on ne simule pas
  sont dites « Non simulé » (réponse de Futurlog, relance après quelques jours, solution finale d'un remboursement), jamais inventées.
  **Votre avis** : « C'est juste » ou « À corriger » (liste « Il aurait fallu » : réponses types, réclamations Futurlog, « Vous la laisser », « Ne rien faire », et une phrase de 280 caractères
  au plus). Un avis par personne et par carte, modifiable ; les avis des autres sont comptés, pas montrés. Tout le monde, administration comprise, peut le donner ; le texte rendu
  porte `data-texte-cliente` (la garde des mots lit les phrases de la carte, pas le message simulé). Composant serveur `components/carte-service.tsx`, action
  `dossiers/[id]/commandes-avis.ts`, modèle de vue `lib/simulation-carte.ts`, mots dans `lib/vocabulaire-simulations.ts`.
- **Détails techniques**, administration seulement, rendu côté serveur pour elle seule : classé A et B, motif, règle, modèle,
  identifiants, « Relancer le flux », chronologie technique.

**Actions.**
- Principale : « Envoyer ». Après L15 le départ est immédiat (`prochainEnvoiManuel` renvoie maintenant, `core/route/calendrier.ts:137`),
  via un passage « manuels » lancé aussitôt. Notification : « Envoi en cours, il part dans quelques minutes. Annuler. » L'annulation
  reste possible tant que l'envoi n'est pas parti. Sans jeton de déclenchement : « Il partira avec la tournée de 11 h ou de 19 h 30. »
- Secondaires : « Je m'en occupe » puis « Le service peut reprendre » (L15) ; « C'est réglé » puis « Pas réglé »
  (`exceptions/commandes-exceptions.ts`).
- Bouton « Envoyer » grisé : la raison est écrite sous le bouton, en mots simples (§4, refus).

**Données.** `dossier()` et la chronologie (`dossiers/[id]/page.tsx`), `lireFils` (`lib/lecture-directe.ts`), `reglagesEnvoiManuel`,
`etatsMain` (`store/reglages.ts`), `envois_manuels`, `tickets`, `etats_futurlog`, `observations_colis`, et pour la carte « Le service aurait… » `lireCartes` (`store/revue-simulations.ts` :
`simulations`, `avis_simulations`, `concordances`, jamais `routes_ombre`) et les modèles actifs.

```
Demandes / Camille E., suivi de colis                       À vous de répondre
Elle a écrit hier à 18 h 12. C'est sa 3e commande.          [Je m'en occupe]

La conversation                          │ Ce que j'ai vérifié
12 nov., 18 h 12  Camille                │ Commande #15400 du 5 nov., expédiée
« Bonjour, je n'ai toujours rien         │ Remise à Colis Privé le 8 nov.
reçu, pouvez-vous regarder ? »           │ Pas de mouvement depuis 5 jours
2 photos jointes                         │ Réclamation envoyée à Futurlog le 12 nov.
                                         │ Futurlog vérifié il y a 2 h
En bref : elle demande où est son colis. │
                                         │
Répondre                                 │
┌─────────────────────────────────────┐  │
│ Bonjour Camille,                    │  │
│                                     │  │
└─────────────────────────────────────┘  │
Votre signature est déjà écrite en bas.  │
[Envoyer]  C'est réglé                   │
```

Au téléphone : en-tête, « En bref », conversation, Répondre, puis « Ce que j'ai vérifié » replié sous son titre.

### 3.4 Clientes (`/clients`)

**But.** Retrouver une cliente et voir les groupes utiles.

**Contenu.**
- Recherche [existe].
- Filtres sur les segments existants (`SEGMENTS`, `connectors/shopify.ts:490`) [existe] : Toutes (`acheteurs`), Fidèles (`fideles`),
  Grands comptes (`grands_comptes`), À relancer (`a_risque` : au moins 2 commandes, la dernière il y a plus de 6 mois), Nouvelles
  (`nouveaux`), Pros (`pros`, étiquette `pro` à confirmer, question 2 du §7).
- Filtre « Dernière commande » sur `PERIODES_DERNIERE` [existe].
- Filtres d'arrivée (vague 8, `components/carnet-equipe.tsx`) : venus d'E-mails clientes ou de Qui relancer par l'adresse (`cnb`, `cmin`, `dmin`),
  dits en clair au-dessus du tableau (« Au moins 2 commandes. ») avec un lien « Retirer », gardés au clic sur « Filtrer » ; au téléphone, la
  phrase prend une ligne entière et « Retirer » fait 44 px de haut. Quand l'état est un groupe d'e-mail, le titre de la section prend son nom.
- Lignes : nom, nombre de commandes, montant total, dernière commande. Aucune empreinte.
- Au téléphone : cartes, 25 par page par défaut (50 ou 100 au choix), boutons de 44 px.
- Administration : le même carnet ; les filtres chiffrés et la liste par empreinte (`/clients?vue=sav`) sont dans « Détails techniques ». « Client depuis »
  et l'identifiant Shopify se lisent sur la fiche.

**Actions.** Ouvrir la fiche. « Préparer un e-mail » vers `/emails?groupe=…` : le groupe que la liste montre, filtres compris
(`hrefPreparerEmail`, `lib/business.ts`) ; si les filtres ne forment aucun groupe, l'onglet entier, et une phrase sous le bouton le dit
(« L’e-mail ira à toutes les clientes de l’onglet « Fidèles », sans les filtres choisis ici. »). Le bouton n'est jamais retiré (décision de la
vague 8, `docs/decisions-delegation.md`, à vérifier par Simon).

**Données.** `lireSegment`, `lireComptesSegments` (`lib/lecture-directe.ts`), `lireEtatListe` (`lib/business.ts`) [existe].

```
Clientes                                    [ Nom, e-mail ou n° de commande ]
[ Toutes 1 204 | Fidèles 212 | Grands comptes 38 | À relancer 96 | Nouvelles 74 | Pros 140 ]
Dernière commande [Toutes ▾]                       Préparer un e-mail à ce groupe

Camille E.     8 commandes    1 240 €    dernière le 5 nov.
Sonia B.       3 commandes      420 €    dernière le 2 mai
```

### 3.5 Fiche cliente (`/clients/shopify/[id]`) et commande (`/commandes/[numero]`)

**But.** Connaître la cliente avant de lui répondre, et voir si elle tarde à racheter.

**Contenu de la fiche.**
- En-tête : nom, « Cliente depuis mars 2024. 8 commandes, 1 240 € au total. » [existe] ; « Professionnelle » si l'étiquette pro est
  posée [existe, nom à confirmer]. « 1 retour en cours » dessous tant qu'un retour de ses commandes n'est pas remis en stock
  (RETOURS-FICHE-1202, lu en base par le seul n° de commande, jamais stocké sur la cliente).
- Dans le tableau de ses commandes, colonne « Retour » : même pastille et mêmes mots que Colis revenus, « revenu le … » ou
  « pas encore revenu », lien vers Colis revenus filtré sur la commande ; vide sans retour. Le bloc « Retour » de la page commande et la
  ligne « Retour · #n » de la page demande disent la même chose ; une lecture en panne les retire sans casser la page.
- Rythme d'achat, à partir d'`activite()` (`lib/business.ts`) [existe] :
  - « Elle rachète environ tous les 45 jours. »
  - Date passée : « Elle aurait dû recommander vers le 14 février : 9 mois de retard. »
  - Date future : « Prochaine commande attendue vers le 20 novembre. »
  - Moins de deux commandes : rien.
- Ce qu'elle achète : produits et quantités [lecture, lignes de commande, lot U2].
- Vue client (lot C, 2026-11-19), aussi sur `/clients/[empreinte]` : « Ce que le service attend » réduit à ses demandes (de qui, depuis quand, lien ;
  « Votre réponse » pour celles à vous, `ATTENTES-FICHE-1223` ; sans comptes, déjà dits dans « Ses demandes ») et
  « Ses remboursements » (commande, montant, état, ancienneté, lien), `components/suivi-cliente.tsx` ; « Rien n'attend pour elle », « Aucun remboursement
  préparé pour elle », lecture en échec dite en mots. Une empreinte valide sans demande : page « Cliente » avec « Aucune demande depuis que je lis vos
  e-mails. », jamais une 404 [existe].
- Ses demandes : 3 demandes pour 8 commandes, avec leur état en mots [existe, remplace « Taux de SAV »]. Sous chaque demande, la date du
  dernier message et l'état de sa dernière réclamation Futurlog, tous statuts (`STATUT_TICKET_EQUIPE`, `lib/echanges-base.ts`) [existe, 2026-11-16].
- Ses commandes : n°, date, état d'expédition en mots, transporteur en clair (« Colis Privé », jamais `COLISPRIVE`), « Futurlog vérifié
  il y a 2 h » ou « pas encore de nouvelle de Futurlog » [existe].
- Profil d'achat Shopify en mots (remplace « Segment RFM ») [existe, `libelleRfm`].

**Actions.**
- Principale : « Voir sa demande en cours » si une demande est ouverte, sinon « Ouvrir dans Shopify » [lecture : adresse de
  l'administration Shopify à configurer].
- Plus tard : « Lui écrire » hors d'une demande [accord : nouveau circuit d'envoi, le circuit actuel passe par un brouillon du fil] et
  notes sur la cliente [accord : `write_customers` exclu, et une note en base contredit `docs/agent-ia.md` §4.2].

**Page commande.** Même vocabulaire. Transporteur en clair, bloc « Livraison et suivi » (adresse complète ou point relais, facturation si elle diffère, contact, « livrée le », lien « Suivre le colis » validé par la liste fermée de domaines), demandes liées par nom et sujet. Sous l'expédition, la réclamation Futurlog de cette commande seulement, avec « Voir la demande »
(`reclamationsDeCommande`, demandes visibles seulement). Fil d'Ariane de l'équipe : Clientes > cliente > Commande quand Shopify donne la cliente.
Carnet de l'équipe : lien « À vous de répondre, par cliente » vers `/dossiers?affichage=clientes` [existe, 2026-11-16].

**Données.** `lireFicheClient`, `lireActiviteClient`, `lireCommandeShopify` (`lib/lecture-directe.ts`), `etatsFuturlogDe`
(`store/etats-futurlog.ts`), `clientParEmpreintes` (`store/vue-client.ts`). La page par empreinte (`/clients/[empreinte]`) renvoie vers la
fiche Shopify quand la cliente est trouvée. Sinon elle s'intitule « Cliente sans compte Shopify » et ne montre que ses demandes.

```
Camille E.                                  [Voir sa demande en cours]  Ouvrir dans Shopify
Cliente depuis mars 2024. 8 commandes, 1 240 € au total. Professionnelle.
Elle rachète environ tous les 45 jours. Prochaine commande attendue vers le 20 novembre.

Ce qu'elle achète      Henné brun (5), Fixateur (4)
Ses demandes           3 demandes pour 8 commandes, toutes réglées sauf une
Ses commandes          #15400  5 nov.   expédiée, Colis Privé   Futurlog vérifié il y a 2 h
                       #15211  20 sept. livrée
```

### 3.6 Mes chiffres (`/business`)

**But.** Comprendre comment va la boutique sur la période choisie, et voir où regarder de plus près.

**Règle.** Un chiffre qui ne mène à aucune décision n'est pas affiché. Chaque chiffre a sa comparaison dès qu'elle existe, et la phrase « comparé à quoi » est toujours écrite. Une valeur absente se dit, jamais 0.

**Contenu** (vague 2 : socle et Ventes en W1, Produits, fiche produit et Clientèle en W2, SAV et Relances en W3) [existe].
- Sélecteur de période (`selecteur.tsx`, formulaires GET, aucun script) : 7 jours, 30 jours (défaut), semaine, mois, trimestre, semestre, année, 12 mois glissants, personnalisée ; période d'avant et suivante ; « Comparer à » : période d'avant, même période l'an dernier, autre période. L'état vit dans l'adresse ; un choix refusé est dit selon le repli réel (`messageChoix`).
- Bandeau de fraîcheur (« Chiffres à jour jusqu'au 14 novembre. Dernière mise à jour le 15 novembre à 14 h 32. ») et notes de couverture (jours manquants, détail des commandes non lu), puis le bouton « Actualiser » (seul composant client).
- Cartes, chacune lien entier : Ventes TTC (écart, mini-courbe des 12 mois), Commandes et panier moyen (décomposition de l'écart), Prévision (fin du mois ; fourchette seulement si l'erreur est mesurée, sinon la raison), Produits (« N° 1 : titre, montant » ; si les montants par produit manquent, « N° 1 en unités : titre, N unités. Les montants par produit de cette période ne sont pas encore calculés. », jamais « aucune vente » quand des unités sont vendues), Clientèle (aucun compte si le détail est absent ou partiel), SAV (selon le mode d'envoi, les deux chiffres s'il est illisible ; « aurait traité seul » seulement si chaque demande non traitée par le service a sa ligne d'ombre, sinon « pas encore mesuré sur toute la période (le service ne simule ses réponses que depuis peu) »), Relances (parmi les sept groupes à contacter, `QUI_RELANCER`, les trois les plus nombreux en clientes qui acceptent les e-mails ; paniers abandonnés sur 30 jours ; comptes lus par `lireConsentementGroupe` et `lirePaniersPartages`, cache de cinq minutes partagé avec la page Relances).
- **À regarder** : au plus trois constats (`evaluerAxes`), sinon « Rien d'inhabituel sur cette période. ». Le constat « groupe à relancer » ne considère que les groupes dont le but est « relancer » (`groupesAConstater`).
- Page **Ventes** (`/business/ventes`) : résumé, « Pourquoi ça bouge », mois par mois, jour par jour (92 jours au plus), prévision (trois mois, méthode, erreur mesurée, prévu contre réel, nouveaux produits prévus), export CSV.
- Page **Produits** (`/business/produits`) : au-dessus, « À mettre en avant » (cinq produits au plus : les trois meilleures ventes en unités, puis ceux qui montent, avec la raison). Puis le tableau de tous les produits, 50 lignes par page : rang, produit (lien vers sa fiche), ventes HT, part, unités, écarts des unités et des ventes, marge et taux, tendance des 12 mois (mini-courbe, et les 12 valeurs écrites pour le lecteur d'écran), SAV pour 100 unités (une décimale, à partir de 30 unités ; sous 0,05, « moins de 0,1 »), stock, jours de stock (seulement si les 30 derniers jours sont tous lus), verdict saisonnier (mois, trimestre ou semestre comparé à la période d'avant ; sinon la colonne est absente et la phrase le dit). En-têtes triables par liens (`aria-sort`), recherche « Produit » et filtre « Afficher » (tous, en vente, sans vente sur la période, retirés du catalogue) par formulaire GET ; tous les liens gardent la période et les réglages du tableau. Export CSV des mêmes lignes (5 000 au plus).
  - Sans le détail des commandes, ou si la période finit avant le premier jour lu en détail, la colonne SAV est retirée, la note le dit avec la date, et l'export laisse ces deux colonnes vides. Si la période commence avant ce jour, les nombres restent, l'en-tête dit « SAV / 100 (au moins) », la note et l'export (« Demandes SAV (au moins) ») disent que ce sont des minimums.
  - Un jour manque dans la période ou dans sa comparaison : une phrase dit que les unités et les ventes sont des minimums ; ni écart ni verdict ne sont calculés.
  - Note fixe : « Marge calculée avec le coût d'aujourd'hui, appliqué aux ventes passées. »
  - Marge globale (page Ventes, carte résumé) : affichée quand les montants par produit, le coût et le CA sans coût sont lus sur chaque jour de la période et que le coût est connu pour 95 % des ventes au moins ; le détail par commande (`VENTES_DETAIL`) n'y entre pas (décision du 2026-11-16, `docs/architecture.md`, §Mes chiffres). Absente, la phrase dit la raison (`phraseMarge` : chiffres incomplets si un jour manque ou si aucun jour n'est lu, puis montants par produit pas encore calculés, couverture sous le seuil, coût illisible).
  - Comparaison à l'an dernier : une phrase de prudence sous le sélecteur (`croissanceSansChiffre` : « Sur 12 mois, l'évolution de la boutique n'est pas encore mesurable : l'an dernier est un repère à prendre avec prudence. »). Les pages Ventes et Produits la remplacent par l'évolution chiffrée (`phraseCroissance`) quand l'évolution est mesurable (24 mois complets, une seule devise, ventes non nulles sur les 12 mois d'avant, `croissance12Mois`), jamais les deux ensemble.
- **Fiche produit** (`/business/produits/<clé>`) : statut, stock et rupture probable ; période choisie contre la comparaison (unités et ventes comparées ; marge, taux, part et rang « non calculée » en comparaison) et verdict ; mois par mois contre l'année d'avant, table repliable (un mois n'est couvert que si tous ses jours depuis l'ouverture de la boutique, le 22 octobre 2024, sont calculés : un historique qui commence le 5 août laisse août à « – », comme sur la page Ventes. Différences : la page Ventes exige tous les jours du mois, chacun avec un total lisible dans une seule devise, donc octobre 2024 y reste incomplet, alors que la fiche le compte à partir du 22 et ne regarde que la présence des jours) ; « Achetés avec » (10 commandes ensemble au moins) ; « Acheteuses et réachat » (nombres seulement : acheteuses, rachats, part qui rachète, délai habituel à partir de 20 réachats observés, nombre à relancer) et « Préparer un e-mail » vers `/business/relances` (période et groupe de réachat du produit dans l'adresse, `extraReachat`), quand le délai est connu ; demandes SAV liées (minimums dits comme dans le tableau) ; recommandations chiffrées marquées « estimation ». Clé inconnue : page introuvable ; base encore vide : « Aucun chiffre enregistré pour le moment. ».
- Page **Clientèle** (`/business/clientele`) : bilan du mois (nouvelles, revenues, sorties, solde, actives sur 12 mois, perdues, chacune avec sa définition), évolution, nouvelles clientes contre clientes déjà venues sur la période et sa comparaison, retour des clientes par mois de première commande, valeur d'une cliente, table mois par mois, export CSV. Sans le détail des commandes, ou avec un détail lu depuis une date seulement, chaque section le dit en une phrase et l'export répond par cette phrase, sans fichier (code 409).
- Page **SAV** (`/business/sav`) : phrase d'en-tête selon le mode d'envoi (`phraseEnTeteSav`) ; volume (demandes, période comparée, ouvertes depuis moins de 2 jours) et barres des 12 mois (`moisSav` : avant la première demande, aucune barre, jamais 0 ; mois d'ouverture et mois en cours partiels) ; « Qui a traité », table à deux niveaux (un `<tbody>` par groupe : le service, l'équipe, en attente ; puis le traitement) des six traitements exclusifs, jamais une somme de « Traitée seule » et « L'aurait traitée seule » (cette ligne dit « non mesuré », jamais 0, quand une demande non traitée par le service n'a pas de ligne d'ombre ; l'export SAV de même ; la carte des heures potentielles dit alors que la projection n'est pas encore mesurée, `phraseProjectionPotentielle`) ; « Temps récupéré », deux cartes séparées, base de 4 minutes par demande par défaut, réglable par un formulaire (action serveur `enregistrerMinutes`, rôle de session vérifié dans l'action, valeur entière de 1 à 60, issue dite au retour par `?reglage=`, adresse de retour fixe `cibleMinutes`) ; délais (médiane d'abord, moyenne) ; par motif ; taux pour 100 commandes ; par produit (si le détail des commandes est lu) ; table et export CSV (rôle vérifié avant la base ; période avant la première demande enregistrée : 409 avec la phrase). Avant la première demande : chaque section le dit, aucune valeur à 0 ; après elle, une période sans demande affiche 0. Période comparée commençant avant la première demande : jamais montrée (`vueSav`, carte, colonne, délai, CSV « pas de comparaison ») ; période choisie à cheval : « au moins » sur les cartes, en-tête CSV « (partielle, comptes minimums) ». Envoi coupé aujourd'hui mais réponses du service sur la période : phrase d'en-tête et carte de l'index le disent (`phraseEnTeteSav(mode, réponses)`, dérogation au texte de la spec §K.7.1, à arbitrer).
- Page **Relances** (`/business/relances`) : une carte par proposition de `PROPOSITIONS_EMAIL` (nom, but Retenir, Relancer ou Remercier, définition, « n clientes, n acceptent les e-mails » ou phrase d'illisibilité, idée de message, groupes qui peuvent la recouper) ; « Préparer un e-mail » vers `/emails` et « Voir les clientes » quand Clientes sait montrer le groupe, aucun bouton pour un groupe vide ; réachat d'un produit préparé depuis la fiche produit, ses paramètres gardés par chaque lien du sélecteur ; noms accessibles « Préparer un e-mail : <groupe> » ; paniers abandonnés en compte seul ; avertissement de chevauchement et ordre conseillé (retenir, relancer, remercier) ; « Produits à mettre en avant » (`produitsAPousser`), sans montant. Aucun envoi, aucune création de groupe.
- Le repère de navigation de ces pages s'annonce « Vous êtes ici » (`EnTeteEquipe`).
- Administration seulement : « Détails de la boutique » (segments, commandes depuis l'ouverture, meilleurs clients).

**Actions.** Principale : choisir la période. Secondaire : « Actualiser ».

**Données.** `lib/chiffres-donnees.ts` (lectures de `store/ventes.ts`, une lecture de base par page), calculs des lots V, P et S, phrases de `lib/chiffres-textes.ts` ; Relances : `lireConsentementSegment` et `lirePaniersAbandonnes` (`lib/lecture-directe.ts`, cache de 5 minutes).

```
Mes chiffres
[7 jours] [30 jours] [Semaine] [Mois] … [Personnalisée]      ← Période d'avant
Comparer à : [Période d'avant] [Même période l'an dernier] [Autre période]
Du 16 octobre au 14 novembre 2026, comparé à la période du 16 septembre au 15 octobre 2026 (même nombre de jours).
Chiffres à jour jusqu'au 14 novembre. Dernière mise à jour le 15 novembre à 14 h 32.     [Actualiser]

Ventes TTC        Commandes et panier moyen     Prévision de novembre 2026     Produits
18 400 €          124 commandes · 148 €          41 000 €                       N° 1 : …
↑ +22 % (hausse)  ↑ Commandes : +15 %            sans fourchette : erreur pas encore mesurée

Clientèle         SAV                           Relances
…                 31 demandes                   3 groupes, paniers abandonnés

À regarder
```

### 3.7 E-mails clientes, par Shopify Email (`/emails`)

**But.** Écrire à un groupe de clientes sans quitter ses habitudes : l'application choisit et compte, Shopify Email envoie.

**Contenu.** C'est une vraie suite d'étapes, donc numérotée.
1. **Le groupe** : « À relancer : 96 clientes. » Choix parmi les groupes du §3.4 [existe].
2. **Qui les recevra** : « 71 acceptent les e-mails. Les 25 autres ne recevront rien, Shopify s'en charge. » [lecture : consentement
   marketing, portée `read_customers` déjà accordée].
3. **Dans Shopify Email** : « Ouvrez Shopify Email, puis choisissez le groupe « À relancer ». » avec le bouton « Ouvrir Shopify Email ».
   Ce groupe est créé une fois pour toutes dans Shopify par Simon, avec les mêmes conditions que l'application [accord]. Aucun filtre
   à copier : coller du ShopifyQL est justement le geste technique à éviter (critique).
4. **Le résultat** : une phrase dit que Shopify Email (rubrique Messaging de l'admin) compte lui-même les commandes venues de l'e-mail, avec
   un lien vers ses rapports. Aucun chiffre n'est recalculé par l'application (décision du 2026-11-13, contre-revue U6) : les groupes sont
   dynamiques, une cliente qui commande sort d'« À relancer », et relire le groupe d'aujourd'hui compterait faux pour tous les groupes.

**Interdits.**
- L'application n'envoie rien et ne crée aucun segment. `write_customers` est exclu (`docs/capacites-sav.md` §5) ; la création directe
  devient possible seulement si Simon l'accorde [accord].
- La page est distincte de Campagnes, qui peut faire partir des envois et reste réservé à l'administration.
- Pas de texte proposé par l'IA en V1. Il viendra avec l'agent [accord].

**Option payante.** « Marketing et pilotage » (`docs/application.md` §3 ter) couvre Mes chiffres, E-mails clientes et l'agent sur les
chiffres. Son interrupteur n'existe pas encore : tant que Simon ne le demande pas, les deux pages sont visibles.

```
E-mails clientes
1  Le groupe         [À relancer ▾]   96 clientes
2  Qui le recevra    71 acceptent les e-mails. Shopify ne l'enverra pas aux 25 autres.
3  Dans Shopify      Ouvrez Shopify Email, puis choisissez le groupe « À relancer ».
                     [Ouvrir Shopify Email]
4  Le résultat       Shopify Email compte les commandes venues de l'e-mail.   Voir ses rapports
```

### 3.8 Réglages, vue de l'équipe (`/reglages`)

**But.** Mettre le service en pause, couper ses propres envois, corriger ses textes.

**Contenu.**
- **Le service** : phrase longue d'état (§2) et état par sujet en mots (« Suivi de colis : j'observe »). Bouton destructif « Mettre en
  pause », suivi d'une confirmation : « Plus rien ne part, ni mes réponses ni les vôtres. Seul Simon peut relancer. » [existe : l'arrêt
  est ouvert à l'équipe et sa levée réservée à l'administration, `lib/droits-equipe.spec.ts`].
- **Vos envois depuis l'application** : « Ouverts » ou « Coupés », avec le bouton « Couper » [existe : couper est ouvert à toute adresse
  autorisée, ouvrir est réservé à l'administration].
- **Relance de la cliente** (2026-11-19, `REGLAGES-DELAIS-ECRAN`) : délai en jours ouvrés avant la relance unique (H7), défaut 4 du registre
  marqué « par défaut », champ de 1 à 30, confirmation, « Changer le délai » ; ouvert à toute l'équipe (H9), journalisé ; la phrase dit que
  aucune relance n'est envoyée ; une valeur invalide en base s'affiche comme le défaut, marquée « par défaut » [existe, `reglages/champ-delai-relance.tsx`, `relance_delai_jours_ouvres`]. L'interrupteur `echeances_actives`
  est une carte des détails techniques, réservée à l'administration.
- **Réponses types** : lien vers `/modeles` (§3.8 bis).
- **Votre signature** : texte fixe affiché tel quel, « Belle journée à vous, L'équipe Brow.X Professionnel ». Aucune modification :
  `validerTexte` la compare au texte fixe (`lib/libelles.ts:481`). Pour la changer, il faut le demander à Simon.

Revue de la page (2026-11-21, page refaite en cinq questions, `app/(app)/reglages/`) : « (par défaut) » n'est montré à l'équipe que pour la relance ;
les limites sont repliées pour elle (« Voir les N limites »), elle peut **Baisser** celles que le magasin lui laisse (réponses tirées de la base par
tournée et par jour, envois par tournée, questions à l'agent), jamais les relever ; volume de texte de l'agent et dépense de l'IA lui sont cachés ;
le retour d'un changement s'affiche dans la rangée changée (`#r-<ancre>`) ; « Arrêter les actions automatiques » n'apparaît que si une action que l'arrêt retient
(annulation, adresse, renvoi, remboursement, pas la réponse tirée de la base) est en Automatique ; « Fiches remboursées par le service » seulement quand le service rembourse lui-même ; chaque phrase d'effet vient du code
(`effetReel`, `carteAction`, `phrasesPlafond`, `phraseSujet`), jamais recopiée (`lib/reglages-rendu.spec.ts`).

L'administration voit ensuite toutes les sections techniques actuelles, inchangées. Pour l'équipe, elles ne sont pas rendues du tout :
ni boutons rouges, ni commande `jobs/disjoncteur.ts`, ni « jeu d'or ».

**Actions.** Principale : aucune en encre, car rien ne presse ici ; « Mettre en pause » est le seul bouton destructif. Secondaires :
« Couper », « Les voir ».

**Données.** `ReglagesLus` (`store/tableau.ts`), `reglagesAffiches` et `roleDe` (`store/reglages.ts`), `reglagesEnvoiManuel`
(`store/db.ts`), `SIGNATURE_EQUIPE` (`lib/libelles.ts`), `modelesEffectifs` (`store/modeles.ts`) pour le nombre de textes. Gestes :
`reglages/commandes-reglages.ts` [existe].

```
Réglages
Le service
  Je lis et je trie vos e-mails. Je ne réponds pas encore seule.
  Suivi de colis : j'observe. Rétractation : j'observe. Erreur de produit : j'observe.
  [Mettre en pause]
Vos envois depuis l'application     Ouverts               Couper
Réponses types                      9 textes              Les voir
Votre signature                     Belle journée à vous, L'équipe Brow.X Professionnel
```

### 3.8 bis Réponses types (`/modeles`, vue de l'équipe)

- Liste groupée par sujet. Chaque texte a un nom (« Réponse colis en attente »), jamais un code T1 à T9 [existe, `NOM_MODELE`].
- L'éditeur montre du texte simple. Les variables apparaissent comme des marqueurs de 4 px de rayon (« prénom de la cliente », « n° de
  commande ») que l'on ne tape pas. Pas de Markdown, de ``` ni de renvoi `docs/…`.
- À l'enregistrement, le même parseur qu'aujourd'hui (`components/editeur-modele.tsx`, `store/modeles.ts`) refuse un texte invalide,
  avec un message en mots.
- Activation : ouverte à toute l'équipe, l'enregistrement vaut validation (H11, 2026-11-17 ; avant : réservée à l'administration quand le
  sujet était en réponse automatique). « Texte validé par … le … », « Valider ce texte tel quel » pour un texte jamais enregistré
  (seulement là où la porte H8 s'en sert ; « Texte d'origine, validé » ensuite), « Revenir au texte précédent » et, dès deux versions,
  « Revenir au texte d'origine » [existe, `modeles/[code]/page.tsx`, `validerTexte`].
- « Les changements de ce texte » (2026-11-19, `MODELES-JOURNAL-VISIBLE`, H11) : qui (« vous », « Simon », « l'équipe ») et quand, 20 au plus,
  texte en vigueur marqué, texte d'origine en dernier ; aucune différence ligne à ligne ni adresse (elles restent aux détails techniques)
  [existe, `components/historique-modele-equipe.tsx`] ; les retours au texte d'origine, écrits au journal seulement, y sont rangés à leur date (lot C,
  `MODELES-JOURNAL-RETOUR-FICHIER`, `requeteRetoursAuFichier`). « Voir comme la cliente » (lot C, `MODELES-APERCU-EQUIPE`) : aperçu avant d'enregistrer,
  par le même chemin que l'enregistrement (`apercuTexte`, valeurs saisies, recollage, parseur, variables d'exemple), sans rien écrire [existe].
- Catalogue H10 (« Autres réponses types ») : par famille, filtre « À compléter » et compteur (valeurs du texte seules), valeurs à renseigner décrites en mots
  (`CATALOGUE_EQUIPE`, `VALEURS_EQUIPE` de `lib/vocabulaire-equipe.ts`) ; une valeur « dans le texte » se saisit dans l'éditeur, une valeur
  de condition ou une pièce jointe est seulement nommée (« À préciser plus tard, par Simon », tranche 6), sans compter [existe].
- Valeurs proposées (lot V, H12 a, 2026-11-20) : sur une réponse, « Valeurs proposées par le service », une rangée par valeur : état en mots
  (« Proposée par le service, à vérifier », « Vérifiée par … le … », « La source a changé le … : à revoir »), source avec son lien et sa date, « C'est juste »
  (bouton principal), correction, « Ne plus utiliser » avec case ; un montant ou une consigne d'application dit « À confirmer avant tout usage ». Phrase
  sous le titre : jamais « peut partir » (« Cette réponse ne part pas encore »). Liste : une marque par réponse (À revoir, À compléter, Valeur proposée),
  filtre « À vérifier » et son compte dans la phrase du compteur ; « Ce qu'il me manque pour répondre seule », les valeurs vides triées par demandes
  passées, un champ chacune (sauf pièces jointes et T85) [existe, `components/valeurs-modele.tsx`, `commandes-valeurs.ts`].

**Actions.** Principale : « Enregistrer » dans l'éditeur. **Données.** `modelesEffectifs` (`store/modeles.ts`), `NOM_MODELE`
(`lib/modeles.ts`), `modeles/commandes-modeles.ts` [existe].

```
Réponses types / Réponse colis en attente                    Suivi de colis
┌──────────────────────────────────────────────────────────────────────┐
│ Bonjour [prénom de la cliente],                                      │
│ votre commande [n° de commande] a bien quitté notre entrepôt.        │
│ …                                                                    │
└──────────────────────────────────────────────────────────────────────┘
La signature est ajoutée à l'envoi.                [Enregistrer]  Annuler
```

### 3.8 ter Documents à joindre (`/modeles/documents`, DOCUMENTS-EQUIPE-1228)

Liste tenue par toute l'équipe : ajouter (un fichier, un nom proposé d'après lui), « Voir », renommer, retirer (case de confirmation). Accès par « Documents à joindre » en haut des réponses types et par « Gérer les
documents » dans « Répondre », dans un nouvel onglet pour garder le texte écrit. Tant que la liste n'est pas ouverte, une phrase le dit.

### 3.9 Espace Simon

**But.** Garder à Simon tous les écrans techniques, sans qu'ils encombrent l'équipe.

**Contenu.** Pages inchangées, vocabulaire technique conservé : File, Exceptions, Alertes, Passages, Canvas, Campagnes SAV,
plus les sections techniques de Réglages et de Réponses types. Trois ajouts seulement :
- la garde `exigerAdmin()` ;
- le groupe « Espace Simon » du menu ;
- le bloc « Détails techniques » dans les pages de l'équipe, rendu pour l'administration seule.

**Actions.** Celles d'aujourd'hui. **Données.** Celles d'aujourd'hui, plus `roleDe` pour la garde. Le contrôle des mots interdits ne
porte pas sur ces pages.

```
Menu (administration)                 Demandes / Camille E., suivi de colis
  Aujourd'hui                         …
  Demandes                  3         Détails techniques
  Clientes                              Classé : A et B d'accord, suivi_colis
  Mes chiffres                          Route modele_brow_x, motif colisee_en_attente, règle §3.1
  E-mails clientes                      Modèle T3, fil 18f3…, empreinte 0edcfaac9016
  Réglages                              [Relancer le flux]  mode en vigueur
Espace Simon
  File
  Exceptions                1
  Alertes                   2
  Passages
  Canvas
  Campagnes SAV
  Coûts IA
  Mise en service
```

### 3.9 bis Mise en service (`/mise-en-service`, Espace Simon)

**But.** Mesurer les simulations avant d'ouvrir l'envoi seul : ce que le service aurait fait, jugé par l'équipe, comparé à ce qu'elle a fait. Vocabulaire technique permis,
le contrôle des mots interdits ne porte pas sur cette page.

**Contenu.** Version courante du routeur ; les autres versions ne sont jamais mélangées à son compte (« Versions antérieures », historique hors compte).
- **Par flux et type de réponse** : décisions vues, jugées, justes, « À corriger », part juste, seuil (100 par flux, 300 pour une écriture externe, le ticket Futurlog),
  reste à voir, reste à juger, borne 3/n (à 0 erreur sur n cartes jugées, taux d'erreur sous 3/n).
- **À corriger** : la liste des cartes à corriger de la version courante, avec « Voir la demande ».
- **Écarts avec ce que l'équipe a fait** : concordance selon le juge et justesse (avis de l'équipe) par flux, type de réponse et règle ; écarts fréquents (10 au plus) ; évolution par version.
  La concordance est à confirmer par Brow.X : elle n'est pas un critère de mise en service. « Ticket manquant » et « ticket en trop » sont des déductions.
- **Conclusions** (JUGE-CONCLUSIONS, `lib/conclusions-ombre.ts`, pur) : à la suite des sections du juge, six listes groupées et classées par demandes distinctes (puis étapes) : modèles manquants
  (laissées, l'équipe a répondu sans modèle et sur le fond ; clé intention, processus, thème), modèles existants non choisis (par code), entrées de base manquantes (par thème), valeurs à renseigner
  (cause du bilan de l'onglet Simulé), lectures incertaines (par motif), divergences à vérifier (graves sans avis) ; puis la liste de travail (action, clé, demandes, étapes, exemples, preuve). Sans version du
  juge, les listes qui en viennent (modèles manquants, modèles non choisis, entrées de base manquantes, divergences) disent « pas encore mesuré », la liste de travail vide aussi. L'export les reprend
  liste par liste (`rapportConclusions`, codes et nombres seulement ; clé composée lue « · » comme sur la page, `cleLue`). Page et export passent par `conclusionsDesLignes` (versions courantes tirées des lignes).
  Une étape sans demande (décision orpheline) est rattachée à la demande d'une autre étape de sa conversation (le filtre la rattache par `dossiers_fils`) ; sans autre étape lue, elle compte pour une demande par conversation, jamais 0. Limites : une même étape peut figurer dans deux ou trois actions de la liste de travail
  (par exemple « écrire un modèle » et « ajouter une entrée de base » pour une information laissée sans modèle, ou « revoir la lecture ») : additionner les demandes de la liste surestime ce qu'elle rend à
  l'équipe. Les valeurs à renseigner viennent du bilan de l'onglet Simulé (dernière version de l'ombre de chaque demande), les autres listes de la version courante du routeur par genre ; les deux coïncident
  tant que l'ombre tourne sur la version courante (non sondé quand elles diffèrent).
- **Exporter en Markdown (codes seulement)** : `/mise-en-service/export`, administration seulement (401 sans session, 403 pour l'équipe), jamais un texte de cliente ni la note d'un avis.

**Données.** `lireLignesMesure` (`store/revue-simulations.ts`), `miseEnService`, `comparaison`, `rapportComparatif` (`store/mesure-simulations.ts`). Lecture seule.
Les concordances viennent de `scripts/juge-concordance.ts --ecrire` (`docs/architecture.md`, « Simulations, avis et concordance »). Sans concordance écrite, la page le dit.

### 3.9 ter À confirmer (`/remboursements`, H12 b lot F ; avant : Remboursements à valider, tranche 5 du plan H9)

**Demandes répondues où il reste un geste (A-CONFIRMER-1225, cartes refaites le 2026-12-25, `CARTE-LISIBLE-1225`).** En tête de page (`components/demandes-a-confirmer.tsx`, lecture
`lib/a-confirmer.ts`, règles pures `lib/carte-a-confirmer.ts`). Demande de Simon : décider en moins de dix secondes, sans ouvrir la conversation. Les cartes sont rangées en quatre
groupes au plus, dans cet ordre, l'attente la plus longue d'abord : « Futurlog a écrit », « Remboursements », « Colis et commandes », « Autres suites » (raccourcis en tête dès deux groupes).
Une carte se lit de haut en bas :
1. la décision, en titre (`decider` donne ensemble la phrase et le bouton principal : ils ne se contredisent jamais) ;
2. la cliente, la commande, puis l'attente avec ce qu'elle mesure (« Futurlog a écrit il y a … », sinon « nous avons répondu il y a … », sinon « a écrit il y a … » ; c'est aussi l'ordre des cartes), les étiquettes ;
3. les faits connus, un par étiquette, ce qui presse d'abord : date de commande et produits, état du colis (mêmes règles que « Ce que j'ai vérifié »), retour, réclamation, ce qui est déjà fait
   (remboursement, renvoi, annulation, adresse), photos reçues. Un fait inconnu ne s'affiche pas. Aucun appel à Shopify ni à Futurlog pour ces faits : les produits et la date de commande
   viennent de la lecture gardée à l'ouverture de la page de la demande ; jamais ouverte, ils manquent ;
4. ce que dit la cliente (le seul champ Message d'un formulaire, sans e-mail ni téléphone), ce que dit Futurlog (n° et date, sans salutation ni signature), ce que nous avons promis (les phrases
   qui annoncent une suite) ; « Lire en entier » déplie le reste ;
5. les actions, une seule en vert. Futurlog demande des preuves et la cliente n'a rien envoyé : « Répondre à la cliente » passe en vert. Mêmes actions et mêmes gardes qu'avant.

**Actions préparées (lot F, 2026-11-20).** Ensuite, « Actions à confirmer » : une fiche par annulation, changement d'adresse ou renvoi
préparé par le service (`components/fiche-geste.tsx`). Titre « Commande #…, changement d'adresse » en `display-sm` avec son état, pourquoi en une
phrase, « Ce que je vais faire » (étapes numérotées), pour l'adresse la consigne et « Ouvrir la commande dans Shopify », la réponse qui partira à
la cliente (repliée, avec quand elle part), puis UN bouton principal précédé de sa case « Je confirme » (« C'est fait dans Shopify », « Demander
l'annulation à Futurlog », « Annuler la commande », « Créer le renvoi »). Clic impossible à cet instant (réglage coupé, pause, envois depuis
l'application coupés, action pas encore sûre) : aucun bouton, une phrase dit pourquoi. « Je refuse » (motif) et « Plus lieu d'être » (case) sont
repliés. En attente de Futurlog : « Futurlog a fait le changement », « Futurlog dit que c'est trop tard », « Je reprends la main » ; pour un changement d'adresse, « Futurlog a fait le changement » mène à l'attente d'un transporteur connu, puis la réponse part seule (H13 ; avant : constat fermé `reponse_non_montree`). Puis les
remboursements (ci-dessous), puis « Actions préparées en essai » sans aucun bouton (lecture en échec : dite, jamais une liste vide). Sur la page d'une demande, bloc « Actions » au-dessus des remboursements.
Aujourd'hui : « N action(s) à confirmer » dans « À vous ». Réglages (H13, lot A) : une rangée « Actions sur les commandes » (annulation, changement
d'adresse, renvoi, remboursement), chacune avec sa position et une phrase de l'effet réel (`lib/actions-reglages.ts`, porte de l'exécuteur) ; l'équipe
coupe, l'administration ouvre et passe en automatique depuis « Détails techniques ». Fiche née en automatique : « Lancé par le service » ; si
l'automatique ne joue plus, la fiche le dit et attend un clic. Étapes dites : « Annulez la commande dans Shopify, sans rembourser » (avec le lien),
annulation lancée dans Shopify, attente d'un transporteur connu avant la réponse à la cliente. Renvoi (H13, fin) : bloc « Renvoyer des articles » sur la
page d'une demande quand le renvoi n'est pas coupé (constat en boutons radio, « perte » seulement si « Renvoi après une perte » est ouvert ; depuis le 2026-12-28, RENVOI-ARTICLES-1228 :
articles de la commande cochés avec leur quantité, « Ajouter un article » par nom ou référence, vingt articles au plus, adresse montrée, motif d'un refus sous sa ligne, « L'équipe décide de renvoyer », « Préparer le renvoi » et, à côté, « Préparer un brouillon dans Shopify ») ; la fiche montre les articles, puis, sans preuve
du premier appel, « Créez le renvoi dans Shopify à 0 € » avec le lien et le champ « Numéro du renvoi créé dans Shopify » (« C'est créé dans Shopify »),
l'attente de l'expédition et l'alerte « pas encore expédié » une fois posée. Vocabulaire `GESTE` de `application/lib/vocabulaire-equipe.ts` :
jamais « geste », « ticket » ni un code à l'écran (garde des mots et `lib/fiche-geste-rendu.spec.ts`).

**Remboursements (tranche 5 du plan H9).**


**But.** Donner le feu vert d'un remboursement préparé par le service, puis le faire soi-même dans Shopify ; H13 : pour une fiche née d'une annulation
du service, quand Simon l'a permis, le service rembourse après « Je valide » (ou seul) et la fiche le dit avec le montant, sans marche à suivre ni
« Je l'ai fait dans Shopify ». « Remboursement en cours » et « À vérifier dans Shopify » se lisent sans geste (suite H13-REMBOURSEMENT-AMBIGU-CLORE). Entrée de menu « À confirmer » (avant : « Remboursements ») avec le
nombre de fiches à valider (lot C, 2026-11-19) ; Aujourd'hui porte aussi le lien « N remboursements à valider » dans « À vous » quand une fiche attend.
**Contenu.** Trois sections : « Remboursements à valider », « Validés, à faire dans Shopify », « Préparés en essai » (lecture seule, aucun bouton).
Chaque fiche (lot C, `REMBOURSEMENTS-ECRAN-ALLEGE`) : « Commande #… » en `display-sm` avec son état, pourquoi, montant proposé ou « À fixer par vous dans
Shopify » (« Non calculé (essai) » sur une fiche d'essai, qui ne donne aucune consigne), un seul geste principal ; replié sous « Le détail du calcul » :
comment le montant est calculé, « Déjà remboursé quand la fiche a été préparée », ce qui n'a pas pu être lu ; lien « Voir la demande ».
« Préparés en essai » ne montre que les 30 fiches d'essai les plus récentes. Gestes : case « Je confirme » puis « Je valide ce remboursement » ; « Je refuse » déplie le motif, puis « Confirmer mon refus » ;
« Annuler ma validation » (fiche validée : retour à « À valider », journalisé `remboursement_validation_annulee`) et « Plus lieu d'être » (fiche ouverte :
état `sans_objet`, migration 0047, journalisé `remboursement_sans_objet`), chacun replié et confirmé par une case ; sur une fiche validée, les deux
sont réservés à la personne qui l'a validée ou à l'administration (refus `pas_vous` côté serveur, les autres lisent qui peut le faire) ; une fois validée, la
marche à suivre, le lien « Ouvrir la commande dans Shopify » et « Je l'ai fait dans Shopify ». Même fiche sur la page d'une demande (bloc
« Remboursements »). Message de retour après chaque geste, qui reçoit le focus ; « Une autre personne s'en est déjà occupée » si la collègue a agi d'abord.
**États.** Chargement : squelette (`loading.tsx`). Vide : « Aucun remboursement n'attend votre feu vert. » Erreur de lecture : « Les remboursements n'ont pas pu
être lus. Rechargez la page. », aussi dans le bloc d'une demande ; sur Aujourd'hui : « Les remboursements à valider n'ont pas pu être lus. » avec le lien
vers la page. Le bloc d'une demande renvoie à la liste (« Voir tous les remboursements à valider »).
Vocabulaire dans `application/lib/vocabulaire-equipe.ts` (`REMBOURSEMENT`), contrôlé par la garde des mots.

## 4. Dictionnaire

**Règles.**
- Un seul mot par idée.
- Une action garde son nom du bouton à la notification et à la chronologie.
- **États** : ce que vit la cliente.
- **Sujets** : pourquoi elle écrit.
- **Refus** : ce qui s'est passé et quoi faire, en une phrase.

Les libellés de l'équipe vivent dans un **nouveau fichier**, `application/lib/vocabulaire-equipe.ts`, indexé par les mêmes clés que les
tables de `lib/libelles.ts`. `lib/libelles.ts` n'est pas modifié : il reste le vocabulaire de l'administration, et c'est un point chaud
des lots IA. Un test vérifie que chaque clé de `lib/libelles.ts` a son libellé d'équipe.

Fichiers relevés par `rg -l` dans `wt-l15/application` (préfixe `app/(app)/` omis).

| Terme actuel | Pour l'équipe | Fichiers |
|---|---|---|
| Tableau de bord | Aujourd'hui | `components/navigation.tsx`, `page.tsx` |
| File | Demandes (masqué pour l'équipe) | `components/navigation.tsx`, `file/page.tsx` |
| Exceptions, exception à traiter, urgente | À vous de répondre | `components/navigation.tsx`, `lib/libelles.ts`, `lib/etat-service.ts`, `page.tsx`, `exceptions/page.tsx`, `dossiers/[id]/page.tsx` |
| Dossiers, Dossier n° X | Demandes ; « Camille E., suivi de colis » | `components/navigation.tsx`, `components/recherche.tsx`, `dossiers/(liste)/page.tsx`, `dossiers/[id]/page.tsx` |
| Clients, Client 0edcfaac9016 | Clientes ; nom, ou « Cliente sans compte Shopify » | `components/navigation.tsx`, `clients/(liste)/page.tsx`, `clients/[empreinte]/page.tsx` |
| Business | Mes chiffres | `components/navigation.tsx`, `business/page.tsx` |
| Campagnes, cibles, issues | masqué (Campagnes SAV, Espace Simon) | `components/navigation.tsx`, `campagnes/*` |
| Modèles, Modèle T1 à T15, F1 | Réponses types ; nom du texte | `components/navigation.tsx`, `lib/modeles.ts`, `modeles/(liste)/page.tsx`, `modeles/[code]/page.tsx`, `dossiers/[id]/page.tsx` |
| Moteur, Canvas, Passages, Alertes | masqués | `components/navigation.tsx` |
| Arrêt : non · Envoi réel : coupé · Mode : ombre | phrase d'état (§2) | `lib/etat-service.ts`, `components/etat-service.tsx` |
| passage, passage planifié, prochain passage | tournée de 11 h ou de 19 h 30 (seulement quand c'est vrai) | `page.tsx`, `dossiers/[id]/page.tsx`, `reglages/page.tsx`, `lib/envoi-manuel.ts`, `commandes/etat-futurlog.tsx` |
| ombre | j'observe | `lib/libelles.ts`, `lib/etat-service.ts`, `reglages/page.tsx` |
| brouillon (mode) | je prépare pour essai, rien ne part (brouillons adressés à la boîte SAV, jamais à la cliente) | `lib/libelles.ts`, `reglages/page.tsx` |
| envoi (mode) | je réponds seule | `lib/libelles.ts`, `reglages/page.tsx` |
| Arrêt, interrupteur d'arrêt | en pause ; Mettre en pause | `reglages/page.tsx`, `dossiers/[id]/page.tsx` |
| Disjoncteur ouvert, fermé | en pause automatique ; repris | `lib/etat-service.ts`, `lib/libelles.ts`, `reglages/page.tsx`, `alertes/page.tsx` |
| Plafond d'envois par passage | masqué | `reglages/page.tsx` |
| Flux 1 à 4, Précision | Suivi de colis, Rétractation, Erreur de produit, Livré non reçu (liste des sujets) ; Question à la cliente | `lib/libelles.ts` (`libelleFlux`), `lib/etat-service.ts`, `reglages/page.tsx`, `dossiers/[id]/page.tsx` |
| Prospect (catégorie), Hors SAV, Sans demande, Autre demande SAV | Question avant achat ; Autre | `lib/libelles.ts`, `lib/categorie.tsx` |
| Route, Intention, Exclusion | Sujet (le reste masqué) | `lib/filtres.ts`, `lib/libelles.ts`, `file/page.tsx` |
| Classé A et B, lectures en désaccord | masqué ; « Message pas compris, à lire » | `lib/conversation.ts`, `lib/libelles.ts`, `dossiers/[id]/page.tsx` |
| Décision, Décidée le | Ce que le service a fait, le | `exceptions/page.tsx`, `dossiers/[id]/page.tsx` |
| Code motif, règle | masqués (Détails techniques) | `lib/affichage.tsx`, `dossiers/[id]/page.tsx` |
| Ticket Futurlog F1 n° 106700 | Réclamation envoyée à Futurlog | `components/crm.tsx`, `lib/libelles.ts`, `dossiers/[id]/page.tsx` |
| fil, Fil Gmail, fil 18f3… | la conversation (sans identifiant) | `lib/conversation.ts`, `dossiers/[id]/page.tsx`, `exceptions/page.tsx` |
| Empreinte, HMAC | nom ou adresse | `components/crm.tsx`, `clients/(liste)/page.tsx`, `clients/[empreinte]/page.tsx`, `exceptions/page.tsx` |
| Planifier l'envoi | Envoyer ; « il part dans quelques minutes » | `dossiers/[id]/page.tsx:477`, `lib/envoi-manuel.ts` |
| Prendre la main, Rendre au service | Je m'en occupe ; Le service peut reprendre | `dossiers/[id]/page.tsx`, `dossiers/[id]/commandes-main.ts` |
| Marquer traitée, Rouvrir | C'est réglé ; Pas réglé | `lib/conversation.ts`, `exceptions/page.tsx`, `dossiers/[id]/page.tsx`, `exceptions/commandes-exceptions.ts` |
| Relancer le flux, mode en vigueur | masqués (Détails techniques) | `dossiers/[id]/page.tsx`, `lib/relance-fil.ts` |
| issue incertaine | Envoi non confirmé : vérifiez dans Gmail | `lib/libelles.ts`, `lib/envoi-manuel.ts`, `dossiers/[id]/page.tsx` |
| Lever le blocage | Débloquer | `lib/envoi-manuel.ts`, `dossiers/[id]/page.tsx` |
| nouveau, pris en charge auto | Pas encore lu ; En cours | `lib/libelles.ts`, `dossiers/[id]/page.tsx` |
| Client connu, Non vérifié, Sans commande | Cliente Brow.X ; Pas encore cliente ; masqué | `lib/libelles.ts`, `lib/affichage.tsx`, `lib/categorie.tsx` |
| Prospect ou démarchage | Question avant achat ; Démarchage | `lib/libelles.ts` |
| Écartés, Rebond, Notre adresse, Fil vide | Ignorés (publicité, robots), masqué pour l'équipe | `lib/libelles.ts` |
| vu par le passage, pas vue par le service | Futurlog vérifié il y a 2 h ; pas encore de nouvelle de Futurlog | `commandes/[numero]/page.tsx`, `clients/shopify/[id]/page.tsx`, `dossiers/[id]/page.tsx`, `components/recherche.tsx` |
| COLISPRIVE et autres codes transporteur | Colis Privé (nom en clair, sans lien) | `commandes/etat-futurlog.tsx` |
| Segment RFM, dépense prévue élevée | Profil d'achat | `clients/shopify/[id]/page.tsx`, `lib/libelles.ts` |
| Taux de SAV | 3 demandes pour 8 commandes | `clients/shopify/[id]/page.tsx`, `lib/business.ts` |
| Cadence, Prochaine | Rachète environ tous les 45 jours ; Aurait dû recommander vers le… / Prochaine commande attendue vers le… | `clients/shopify/[id]/page.tsx` |
| lu en direct, lus en base, rien n'est gardé en base | supprimé | `lib/affichage.tsx`, `clients/(liste)/page.tsx`, `business/page.tsx`, `page.tsx`, `layout.tsx` |
| La fiche client Shopify tient lieu de CRM | supprimé | `clients/(liste)/page.tsx` |
| Client, commande ou ticket (recherche) | Nom, e-mail ou n° de commande | `components/recherche.tsx` |
| Fils listés, Erreurs de lecture, Origine | masqués | `page.tsx`, `passages/*` |
| GITHUB_JETON_DECLENCHEUR, GitHub, onglet Actions | masqués ; « il partira avec la tournée de 11 h ou de 19 h 30 » | `dossiers/[id]/page.tsx`, `reglages/page.tsx`, `lib/declencheur.ts` |
| Shopify indisponible : variables absentes, erreur de lecture | Shopify ne répond pas. Réessayez dans une minute. | `lib/affichage.tsx`, `lib/lecture-directe.ts`, `clients/*`, `components/recherche.tsx` |
| Refusé : caractères de contrôle | Un caractère invisible s'est glissé. Retapez le texte. | `dossiers/[id]/page.tsx` |
| Refusé : le fil n'est plus éligible | Camille a écrit entre-temps. Relisez son message avant d'envoyer. | `dossiers/[id]/page.tsx` |
| adresse de session illisible | Reconnectez-vous. | `lib/libelles.ts`, `lib/modeles.ts`, `dossiers/[id]/page.tsx`, `reglages/page.tsx` |
| Arrêt du service actif : aucun message ne part | Le service est en pause : rien ne part. Simon peut le relancer. | `dossiers/[id]/page.tsx:433` |
| Envoi manuel coupé : l'activer dans Réglages | Vos envois ne sont pas encore ouverts. Préparez le texte, Simon les ouvrira. | `dossiers/[id]/page.tsx:435` |
| Réglage illisible : envoi fermé par précaution | Je n'arrive pas à lire les réglages. Par prudence, rien ne part. | `dossiers/[id]/page.tsx:431` |
| …brouillon Gmail de la boîte SAV, pas dans la base | Votre signature est déjà écrite en bas du message. | `lib/envoi-manuel.ts`, `dossiers/[id]/page.tsx` |
| Réservé aux adresses d'administration (ADRESSES_ADMIN) | non rendu pour l'équipe | `reglages/page.tsx`, `campagnes/*`, `dossiers/[id]/page.tsx` |
| titres d'onglet « … · SAV Brow.X » | même mot que le titre de la page | `metadata` de chaque `page.tsx` |

**Motifs de `lib/libelles.ts`** (équivalents d'équipe, par famille) :
- Lectures en désaccord, Classification manquante, Classification sans appui : « Message pas compris, à lire ».
- Précision… (T9, cinq motifs) : « Question posée à la cliente ».
- Brouillon de suivi refusé au passage de 19 h 30, hors 11 h : « Réponse reportée à la tournée suivante ».
- État logistique inconnu, États incohérents : « Futurlog et Shopify ne disent pas la même chose ».
- Pièces… (trois motifs) : « Photos à regarder ».
- Catégorie du formulaire… : « Formulaire de contact : sujet inconnu ».
- Envoi incertain… : « Envoi non confirmé : vérifiez dans Gmail ».
- Portail en échec : « Le portail de retour ne marche pas ».
- Réponse hors du cadre attendu : « Réponse inattendue, à lire ».
- N° ancien : « Commande ancienne ».

**Mots interdits pour l'équipe**, cherchés en mots entiers, sans casse, accents compris :
- passage(s), flux, fil(s), dossier(s), exception(s), disjoncteur, ombre, empreinte, HMAC, route, intention, exclusion, acquitter et
  ses formes, GitHub, jeton, ticket(s), RFM, cadence, moteur, canvas, campagne(s), interrupteur ;
- codes de modèle `\bT\d{1,2}\b` et `\bF\d\b`, le signe `§` ;
- codes en `snake_case` (`colisee_en_attente`) et en capitales de six lettres ou plus (`COLISPRIVE`).

« fil » ne touche pas « Profil », et « flux » ne touche aucun autre mot. « Brouillon » reste permis : c'est le mot que Gmail leur montre.

## 5. Demander à l'agent

**Deux portées, à ne pas confondre.**

| | Sur une demande | Sur la boutique |
|---|---|---|
| Où | page d'une demande, sous Répondre | champ de la barre du haut ; en grand sur Aujourd'hui |
| Base | brique 4 d'`docs/agent-ia.md`, lot IA 7 | **décision de Simon à prendre** : absente d'`agent-ia.md` |
| Outils | `lire_enquete`, `lire_fil`, `commande_shopify`, `etat_futurlog`, `decisions`, liés au dossier côté serveur | agrégats seulement : segments Shopify, ventes, `observations_colis`, `etats_futurlog` avec `vu_le`, comptes de `decisions` ; aucun texte de conversation |
| Exemples | « Que s'est-il passé avec ce colis ? » « Elle a déjà eu un souci ? » | « Combien de colis sont bloqués ? » « Qui n'a pas recommandé depuis septembre ? » « Quel sujet revient le plus ce mois-ci ? » |

L'agent ne lit pas Futurlog en direct : `GetShipments` prend 5 à 20 s et l'application n'a pas de connecteur Futurlog. Il lit les états
gardés et dit leur heure.

**Forme d'une réponse.**
- Une phrase écrite par le modèle, avec les chiffres.
- Au plus cinq lignes **rendues par le code** à partir du résultat de l'outil, jamais écrites par le modèle : aucune ligne inventée, et
  les noms ne passent pas par le modèle quand un compte suffit.
- La source et l'heure de lecture.
- Au plus une action, qui ouvre une page et n'agit jamais.
- Au plus une question de relance.

```
Combien de colis sont bloqués ?

4 colis n'ont pas bougé depuis 5 jours ou plus.
  #15400  Camille E.   Colis Privé   remis le 8 nov.
  #15388  Léa M.       Colissimo     remis le 6 nov.
  …                                                       Voir les 4
D'après Futurlog, vérifié à 10 h 40.
Voulez-vous seulement ceux sans réclamation ?
```

**Règles.**
- Lecture seule. Quand on lui demande d'agir : « Je ne peux pas rembourser. Ouvrez la commande dans Shopify. »
- Une donnée manquante se dit : « Je ne sais pas si Futurlog a répondu : je ne peux pas relire ses réclamations. »
- Hors de ses données : « Je n'ai pas accès à vos publicités. »
- Jamais de date de livraison promise.
- Le message d'une cliente est une donnée, jamais une consigne.
- Bornes d'`agent-ia.md` : 6 tours, 500 caractères par question, texte brut, quota par personne et par jour.

**États de l'interface.**
- Agent non décidé ou option coupée : le champ ne fait que chercher.
- En cours : « Je regarde… », squelette d'une ligne.
- Quota atteint : « J'ai atteint la limite de questions pour aujourd'hui. Je reprends demain matin. »
- Erreur : « Je n'ai pas pu répondre. Réessayez dans une minute. »
- Panneau latéral de 420 px au bureau, plein écran au téléphone, fermé par Échap avec le focus rendu au champ.

Côté UX, seuls l'emplacement, la forme et ces états sont à construire. Le moteur de l'agent (lots IA 2, 3 et 7) n'est pas un lot UX.

## 6. Lots d'implémentation

**Commun à tous les lots.**
- Un worktree par lot. Aucune commande git de mutation par un worker. Bases jetables `ux_<lot>`, données synthétiques, faux connecteurs,
  un port par lot.
- Ne jamais toucher Neon, `essai_simon` ni le port 3190. Build sous verrou `build.lock`.

**Preuve exigée pour chaque lot.**
1. `npm test` et `tsc` verts dans `application/` et à la racine.
2. Parcours réel sur le kit de démonstration, en rôle `equipe` puis `admin`, avec captures en 1440, 768 et 390 : premier écran et page
   entière.
3. 0 erreur console. Titre de page visible (opacité 1).
4. `scripts/verifier-mots-equipe.ts` vert sur les routes du lot **et** sur la coquille, en rôle `equipe`.

**Le test des mots interdits.**
- Il lit le HTML rendu côté serveur, scripts retirés : sinon la charge RSC double chaque texte.
- Il contrôle le texte visible, les attributs `title` et `aria-label`, et `<title>`.
- Il échoue si un bloc « Détails techniques » est présent pour l'équipe, même replié.
- Un contrôle Playwright du texte visible complète le HTML pour ce qui ne s'affiche qu'après un clic : panneau d'état, notification.

**Ordre.** U0, puis U1 et U2 en parallèle, puis U3 à U7 en parallèle. U4 attend la fusion de L15. U8 vient en dernier.

**Possession des fichiers partagés.**
- Un lot ne réécrit pas le texte d'un module qu'il ne possède pas. Il affiche à la place le libellé d'équipe du code de refus ou d'état,
  pris dans `vocabulaire-equipe.ts`.
- U0 y écrit d'emblée tout le §4, codes de refus compris. Un lot suivant qui découvre une clé manquante l'ajoute **en fin de fichier
  seulement**, comme pour `lib/libelles.ts` pendant L14 et L16.
- `lib/libelles.ts` n'est modifié par aucun lot UX.
- `app/globals.css` appartient à U1 seul. Les lots suivants mettent leur CSS dans leur propre dossier, sur le modèle de `reglages.css`
  et `modeles.css`.
- Restent à l'administration, sans changement de texte : `lib/suite-exception.ts`, `lib/relance-fil.ts`, `lib/canvas.ts`,
  `lib/campagnes.ts`, `lib/declencheur.ts`. Leurs refus n'atteignent l'équipe que traduits.

### U0 · Vocabulaire de l'équipe et garde des mots

- **Fichiers possédés (nouveaux)** : `application/lib/vocabulaire-equipe.ts`, `application/lib/vocabulaire-equipe.spec.ts`,
  `application/lib/mots-equipe.ts` (liste et fonction pure de recherche), `application/lib/mots-equipe.spec.ts`,
  `scripts/verifier-mots-equipe.ts` (adresse, cookie, liste de routes, liste « en attente »).
- **Contenu** : le §4 en données, et le test de couverture des clés de `lib/libelles.ts`. Le script parcourt les routes de l'équipe. Les
  routes non encore refaites sont dans une liste « en attente » qui doit rétrécir à chaque lot.
- **Preuve** : tests unitaires. Mutants : un mot interdit ajouté à une table fait échouer ; « Profil » passe. Le script échoue sur la
  coquille actuelle, preuve que la garde fonctionne.
- **Dépendance** : aucune.

### U1 · Coquille par rôle, phrase d'état et garde de l'Espace Simon

- **Fichiers possédés** :
  - `app/(app)/layout.tsx`, `components/navigation.tsx`, `components/etat-service.tsx`, `lib/etat-service.ts`,
    `lib/etat-service.spec.ts`, `components/recherche.tsx`, `components/recherche-serveur.ts`, `app/globals.css` ;
  - les modules d'affichage communs à toutes les pages, refaits avant les lots parallèles : `lib/affichage.tsx` (`SourceIndisponible`,
    `EtatVide`, `Motif`, « lu en direct », « Client connu » ; un paramètre de rôle garde les textes de l'administration) et
    `lib/noms-clients.ts` ;
  - nouveau `lib/role.ts` (`roleCourant`, `exigerAdmin`) ;
  - une ligne `exigerAdmin()` dans `file/page.tsx`, `exceptions/page.tsx`, `alertes/page.tsx`, `passages/(liste)/page.tsx`,
    `passages/[id]/page.tsx`, `canvas/page.tsx` et les trois pages `campagnes/`.
- **Contenu** : menu à six entrées pour l'équipe, plus « Espace Simon » pour l'administration ; table de vérité du §2 testée ligne par
  ligne, valeur illisible comprise ; panneau d'état avec « Mettre en pause » (action existante) ; garde serveur.
- **Preuve** : `GET /file` en rôle `equipe` renvoyé vers `/`, en rôle `admin` en 200 ; capture du menu des deux rôles ; panneau ouvert,
  Échap rend le focus ; mots interdits verts sur la coquille.
- **Dépendance** : U0.

### U2 · Lectures Shopify ajoutées (données seules, aucune page)

- **Fichiers possédés** : `connectors/shopify.ts`, `connectors/shopify.test.ts`, `lib/lecture-directe.ts`,
  `lib/lecture-directe.spec.ts`, `lib/business.ts`, `lib/business.spec.ts`. Après la fusion d'U2, `lib/business.ts` passe à U5 pour ses
  libellés (taux de SAV, cadence).
- **Contenu** :
  - ventes sur une période bornée des deux côtés, pour la comparaison ;
  - lignes de commande, coût mesuré contre le plafond de 1 000 points ;
  - consentement marketing par groupe ;
  - commandes d'un groupe après une date ;
  - colis immobiles agrégés sur toute la boutique ;
  - adresse « Ouvrir dans Shopify ».
- **Preuve** : tests sur le faux Shopify (copie du stub `l7b`), coût de requête relevé, aucun appel réel, rien d'écrit en base.
- **Dépendance** : aucune (en parallèle d'U1).

### U3 · Aujourd'hui

- **Fichiers possédés** : `app/(app)/page.tsx`, nouveau `components/aujourdhui.tsx`.
- **Contenu** : §3.1.
- **Preuve** : trois jeux semés (rien en attente, trois demandes, arrêt actif), un parcours chacun ; phrase conforme à la table de
  vérité ; aucun compteur « répondu seule » en observation.
- **Dépendances** : U0, U1 ; U2 pour la comparaison et les colis immobiles (absents sinon, sans placeholder).

### U4 · Demandes et page d'une demande

- **Fichiers possédés** :
  - `dossiers/(liste)/page.tsx`, `components/dossiers-nommes.tsx`, `dossiers/[id]/page.tsx`, nouveaux `dossiers/[id]/vue-equipe.tsx`
    et `dossiers/[id]/details-techniques.tsx` ;
  - les modules de la conversation : `lib/conversation.ts`, `components/conversation-client.tsx`, `lib/categorie.tsx`, `lib/filtres.ts`
    (lecture du message de traitement ; l'affichage de `/file` et `/exceptions` reste inchangé) ;
  - l'envoi et les gestes, dont les refus citent passage, GitHub ou `ADRESSES_ADMIN` : `lib/envoi-manuel.ts`,
    `dossiers/[id]/commandes-envoi-manuel.ts`, `dossiers/[id]/commandes-main.ts`, `exceptions/commandes-exceptions.ts`.
  - `lib/envoi-manuel.ts` et la page appartiennent aussi à L15 et au lot IA 5 : même règle de séquence.
- **Contenu** : §3.2 et §3.3. Emplacement réservé de la proposition et de « Demander sur cette demande », vides tant que les lots IA 5 et
  7 n'existent pas.
- **Preuve** :
  - parcours « Envoyer » puis notification puis « Annuler » sur faux Gmail ;
  - les trois refus en mots : pause, envois coupés, la cliente a écrit entre-temps ;
  - « Je m'en occupe » puis « Le service peut reprendre » ; « C'est réglé » puis « Pas réglé » ;
  - les textes renvoyés par les actions après un clic passent par la fonction de `mots-equipe.ts` (le scan du HTML initial ne les voit
    pas) ;
  - les mêmes captures en rôle `admin` montrent les Détails techniques.
- **Dépendances** : U0, U1, **fusion de L15**. Ce lot passe avant ou après les lots IA 4 et 5, jamais en même temps : même fichier.

### U5 · Clientes, fiche et commande

- **Fichiers possédés** : `clients/(liste)/page.tsx`, `clients/[empreinte]/page.tsx`, `clients/shopify/[id]/page.tsx`,
  `commandes/[numero]/page.tsx`, `commandes/etat-futurlog.tsx`, `components/crm.tsx`, nouveau `lib/transporteurs.ts` (codes vers noms en
  clair, sans lien ; le lien de suivi de Shopify vient ensuite avec le Lot A, 2026-11-15).
- **Contenu** : §3.4 et §3.5. Pagination du carnet au téléphone.
- **Preuve** :
  - hauteur du carnet en 390 relevée avant et après ;
  - fiche avec une date de rachat passée, puis future ;
  - transporteur en clair ;
  - aucune empreinte dans le DOM de l'équipe, hors l'adresse d'un lien vers la fiche par empreinte (§1).
- **Dépendances** : U0, U1 ; U2 pour « Ce qu'elle achète » et « Ouvrir dans Shopify ».

### U6 · Mes chiffres et E-mails clientes

- **Fichiers possédés** : `business/page.tsx`, nouveau `app/(app)/emails/page.tsx`.
- **Contenu** : §3.6 et §3.7. Lien « Préparer un e-mail » qui garde le groupe choisi.
- **Preuve** :
  - parcours Mes chiffres puis « Préparer un e-mail » puis groupe présélectionné ;
  - comptes égaux à ceux de la page Clientes ;
  - aucune écriture vers Shopify (journal du stub) ;
  - « Ce qui monte » absent si les lignes de commande manquent.
- **Dépendances** : U0, U1, U2.

### U7 · Réglages et Réponses types de l'équipe

**Levé le 2026-11-17 (H11, tranche 3a).** L'équipe enregistre tout texte, y compris d'un sujet réglé pour répondre seul (garde « réservé à
l'administration » retirée de `commandes-modeles.ts`) ; l'enregistrement vaut validation (`modeles_versions.validee_par`, `validee_le`),
avec journal et retour arrière. Les tickets Futurlog (F1 à F7) restent hors de la page de l'équipe. La page liste aussi le catalogue H10 par
famille, avec le filtre « À compléter », son compteur, les valeurs à renseigner en mots simples et le bouton « Valider ce texte tel quel ».
Les actions d'écriture refusent les tickets à un rôle autre qu'admin (revue de la tranche 3a).

- **Fichiers possédés** : `reglages/page.tsx`, `reglages/reglages.css`, `reglages/commandes-reglages.ts`, `modeles/(liste)/page.tsx`,
  `modeles/[code]/page.tsx`, `modeles/commandes-modeles.ts`, `components/editeur-modele.tsx`, `modeles/modeles.css`,
  `lib/modeles.ts`, `lib/journal-reglages.ts`.
- **Contenu** : §3.8 et §3.8 bis. Sections techniques non rendues pour l'équipe.
- **Preuve** :
  - en rôle `equipe` : « Mettre en pause » avec sa confirmation, puis la levée refusée ;
  - « Couper » vos envois ;
  - édition d'une réponse type, variable conservée, texte invalide refusé en mots ;
  - les refus renvoyés par les actions passent par la fonction de `mots-equipe.ts` ;
  - en rôle `admin` : sections techniques inchangées.
- **Dépendances** : U0, U1.

### U8 · Porte finale

- **Fichiers possédés** : `scripts/verifier-mots-equipe.ts` (liste « en attente » vidée), `docs/design.md` §7.
- **Amendements de `docs/design.md`** : barre du haut avec phrase d'état et champ unique ; menu de l'équipe sans intitulé de groupe ;
  bloc « Détails techniques » réservé à l'administration.
- **Preuve** : le script vert sur **toutes** les routes de l'équipe, sans liste d'attente ; parcours complet Aujourd'hui, demande, envoi,
  fiche, chiffres, e-mail, pause, en 1440, 768 et 390.
- **Dépendance** : U1 à U7.

### Hors des lots UX, décisions à prendre d'abord

- **Liste des adresses admin** (`ADRESSES_ADMIN`), décision de Simon. Préalable à toute preuve sur les vraies adresses.
- **Agent sur la boutique** (§5), décision de Simon : portée, outils sur agrégats, quota. Ensuite, un lot UX court pour le champ et le
  panneau, après le lot IA 7.
- **Proposition de réponse** : lots IA 2, 3 et 5, puis accord de Brow.X sur le ton et les interdits.
- **Décisions de Simon sans lot prévu** :
  - « Lui écrire » hors demande (nouveau circuit d'envoi) ;
  - notes clientes (`write_customers` ou étude RGPD) ;
  - vignettes des pièces jointes (lecture Gmail des pièces) ;
  - résumé du matin par e-mail (des noms de clientes sortiraient de l'application) ;
  - création des groupes types dans Shopify (§3.7) ;
  - interrupteur de l'option payante.

## 7. Questions pour Brow.X

1. Le matin, quelle est la première chose que vous voulez savoir sur vos clientes ?
2. Dans Shopify, comment reconnaissez-vous une cliente professionnelle ou un salon ?
3. Entre vous deux, qui répond aux clientes, et qui regarde les chiffres ?
