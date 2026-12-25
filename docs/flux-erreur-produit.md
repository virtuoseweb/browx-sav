# Flux « Erreur de produit dans une commande » · spécification

Statut : brouillon. Procédure de Brow.X reçue par Simon le 2026-10-19 (« Workflow SAV – erreur de produit dans une commande »),
transmise le 2026-10-29 avec le modèle d'attestation. Troisième flux dans l'ordre de Brow.X.
Mêmes garde-fous que `flux-ou-est-mon-colis.md` §8. La procédure décrit un humain (« Simon ») ; cette spec dit, étape par étape,
ce que le service fait seul et ce qui reste en exceptions.

**Documents par la voie C (`DOCUMENTS-IA-1223`, Simon, 2026-12-23)** : quand T4 ne s'applique pas et que l'IA répond, le code joint les mêmes attestations, demande les photos qui manquent et pose la même attente. Article manquant sans n° de commande : le n° et les justificatifs dans un seul message (T183). La réclamation F2 garde
la validation de l'équipe : référence, quantités et produit reçu ne se lisent pas sûrement sur une photo (`docs/decisions-delegation.md`).

## 1. Périmètre

| Sous-type | Exemple | Dans ce flux |
| --- | --- | --- |
| `mauvais_produit` | article reçu différent de l'article commandé | oui |
| `quantite` | lot de 50 commandé, 1 pièce reçue | oui |
| `produit_manquant` | article facturé absent du colis | oui |
| `conditionnement` | conditionnement reçu différent de l'attendu | oui |
| produit défectueux, abîmé, cassé | — | non : exceptions (flux à venir) |
| client qui s'est trompé en commandant | — | non : flux rétractation |

Règle de Brow.X : l'erreur de préparation reste une hypothèse tant que l'analyse n'est pas confirmée. Le service ne l'affirme jamais.

## 2. Ce que disent les données (cas de référence #15325, lu le 2026-10-29, lecture seule)

- Shopify : ligne `LL1274980`, variante « 50 », quantité 1. Le produit a deux variantes : « 50 » (`LL1274980`) et « 100 » (`CR1017602`).
- Futurlog `GetShipments` : `OrderLines` et `ParcelLines` portent tous deux `LL1274980` × 1 ; commande « Livrée ».
- Futurlog `GetProductInfo` : libellé « … Extensions de Cils 50 », code-barres marchand `3760448450177`, 173 en stock.

Conséquences :
1. **L'unité Futurlog est le lot.** `LL1274980` × 1 = un lot de 50. La quantité à réexpédier se lit directement dans la commande
   (1 × `LL1274980`), sans calcul « 49 pièces » : la règle de conditionnement de la procédure est couverte par les données.
2. **Les données ne prouvent pas une erreur de picking** quand la ligne figure dans `ParcelLines` : seules les preuves du client comptent.
3. **Une ligne commandée absente de `ParcelLines`** prouve en revanche un manque côté préparation, avant toute photo.
4. Le code-barres attendu est connu (`GetProductInfo`) : il figure sur la fiche de validation, l'humain le compare à la photo du code-barres reçu.

## 3. Étapes et autonomie

| Étape de la procédure | Service | Condition |
| --- | --- | --- |
| 1. Analyser la demande | classification du sous-type ; lecture Shopify (lignes, SKU, variante) et Futurlog (`OrderLines`, `ParcelLines`, `GetProductInfo`) | identité confirmée (`flux-ou-est-mon-colis.md` §5), sinon exceptions |
| 2. Demander les justificatifs | e-mail n° 1 avec les deux attestations jointes (non-détention et non-conformité, Brow.X, 2026-11-30) | premier message **sans** pièce jointe. Avec pièces jointes : directement à la validation humaine (étape 3 bis), qui juge ce qui manque |
| 3. Constituer le dossier | rattachement des pièces reçues au dossier ; préparation de la fiche de validation : photos, code-barres attendu (`GetProductInfo`), lignes commandées et expédiées | jamais de troisième demande automatique |
| **3 bis. Valider les preuves** | **humain** (Brow.X, 2026-10-29) : vérifie photos, code-barres et autres pièces, puis valide ou refuse | refus : réponse humaine au client (exceptions) ; le service ne juge jamais une photo seul |
| 4. Contacter Futurlog | ticket `CreateSupportRequest` avec le texte du modèle n° 2, pièces jointes, commande liée | dossier validé par l'humain ; une seule fois par (commande, motif) |
| 4 bis. Informer le client | e-mail n° 4 | juste après la création du ticket |
| 5. Suivre Futurlog | attente suivie (Journal du jour, rapport) ; relance `ReplySupportRequest` avec le modèle n° 3 (F4) par le service tous les 4 jours sans réponse de Futurlog (décision de Brow.X du 2026-11-30, qui remplace H10 c ; simulée en ombre) | H10 c (2026-11-17) : aucune relance ni échéance vers Futurlog, la demande n'est jamais close par l'inactivité tant qu'elle attend Futurlog |
| 6 à 8. Solution, e-mails n° 5 et 6, clôture | exceptions | les modèles contiennent `[DÉTAIL DE LA SOLUTION]` en texte libre et engagent Brow.X (renvoi, remboursement) : interdit sans liste fermée de solutions (§8 du flux 1) |

Le service prépare le dossier pour les étapes 6 à 8 (lignes commandées et expédiées, preuves, réponse de Futurlog) afin que l'humain
n'ait qu'à décider.

**Commande de renvoi** (réponse de Brow.X, 2026-10-29) : après l'accord de Futurlog, Brow.X crée la commande de remplacement
**dans Shopify** ; elle part seule chez Futurlog par Primiweb (`capacites-sav.md` §1). Pas de commande `BIS`. Depuis H13 (fin,
2026-11-21), le service peut créer lui-même cette commande de renvoi à 0 € (orderCreate, une seule fois, après relecture de la commande d'origine),
selon la position du renvoi dans Réglages, à partir du constat d'une personne (« Futurlog reconnaît l'erreur de préparation ») ; sans la preuve du
premier appel, une personne la crée dans Shopify et donne son numéro, relu par le service (`docs/decisions-delegation.md`, H13, fin). Il fournit
aussi dans le dossier ce qu'il faut pour la saisir : référence et quantité manquantes lues dans la commande
d'origine (unité Futurlog = le lot, §2), n° de commande d'origine (l'adresse s'y lit, le service ne la recopie pas).
Le ticket Futurlog et l'e-mail n° 4 partent dès la validation humaine (3 bis), sans seconde action (décision de Simon, 2026-10-29).

**Historique (revue adverse du 2026-11-17, corrigé le 2026-11-22, `VALIDATION-FICHE-INATTEIGNABLE` fermé)** : la revue avait relevé que la fiche ne s'ouvrait pas, le routeur ne rendant `pieces_rattachees` qu'à l'état `JUSTIFICATIFS_DEMANDES` ou `ATTESTATION_ATTENDUE`. Le passage pose désormais ces états : `etatDAttente` (`jobs/entree.ts`) rend `JUSTIFICATIFS_DEMANDES` quand le dernier envoi du fil est T4 et `ATTESTATION_ATTENDUE` quand c'est T7, avec la commande du dossier, et `construireEntree` les place dans l'état du fil.

La validation se fait dans l'application, bloc « Réclamation Futurlog à valider » de la page de la demande (`components/fiche-validation.tsx`,
`lib/validation-dossier.ts`, migration 0038 `validations_dossier`, 2026-11-17). Elle s'ouvre seulement quand la dernière décision du routeur
d'une conversation a rattaché les pièces demandées (motif `pieces_rattachees`, action `fiche_validation_humaine`) avec un n° de commande retenu :
le code (F2) et la commande viennent de cette décision, jamais d'un choix de l'équipe. L'équipe ouvre chaque pièce, en retient 3 au plus
(jpg, png ou pdf de 5 Mo au plus, vérifiés sur le contenu téléchargé ; une pièce HEIC, webp, trop lourde ou illisible reste listée avec sa
raison, sans conversion ni fusion), saisit la référence (SKU), la quantité, le produit et la quantité commandés puis reçus, choisit le message de la cliente repris dans la réclamation (`{message_client}`, relu dans Gmail au moment de la réclamation, jamais gardé en base), confirme et valide. Le clic écrit la ligne (une par demande et par réclamation), puis
lance un passage de la conversation ; refusé si la demande est prise en main, si la cliente a écrit après la décision, si une réponse est en
cours ou déjà partie. Le passage décide `VALIDE_HUMAIN` (`dossier_valide_f2_t5`) ; avant la réclamation, le module d'écriture relit les réglages, la
conversation (aucun message après le message vu, relue encore après le téléchargement des pièces) et, dans la réservation même de la réclamation, l'état de la conversation (pas reprise par l'équipe) et la validation (toujours en cours, même saisie), retélécharge chaque pièce (taille et signature
inchangées), relit en dernier la commande dans Shopify (absente, annulée, remboursée, avec un retour ou un article remboursé :
`ticket_commande_deja_traitee` ; lecture en échec : `ticket_commande_illisible` ; aucune ligne de réclamation, la validation n'est pas consommée ;
revue adverse du 2026-11-17, tour 2 ; le routeur refuse déjà ces faits quand il les lit, `commande_deja_traitee`), puis crée la réclamation (T5 ensuite) ; tout écart est une exception nommée, jamais une réclamation. Une réclamation par
(commande, motif) ; une réclamation d'issue inconnue n'est jamais rejouée. Tant que l'envoi du flux est coupé (ombre), la validation est gardée
et rien ne part : la fiche le dit (« Gardée : l'envoi est coupé »). Ne pas valider est le refus humain : rien ne part.

## 4. États du dossier

`justificatifs_demandes` → `justificatifs_recus` → `a_valider` (humain) → `ticket_ouvert` → `relance` → `solution_recue` (humain :
commande Shopify de remplacement ou remboursement, e-mail n° 5 ou 6) → `clos`. Refus à la validation : `refuse` (humain) → `clos`.

Contrairement aux flux 1 et 2, la réponse du client avec ses photos est l'étape attendue : elle fait avancer le dossier au lieu de
partir en exceptions. Brow.X ne prévoit pas de relance du client qui n'envoie rien : aucune relance n'est faite (point ouvert).

## 5. Contraintes techniques

- **Pièces jointes Futurlog** : `CreateSupportRequest` et `ReplySupportRequest` acceptent 10 fichiers de 10 Mo, 50 Mo en tout (documentation relue le 2026-12-25 ; elle disait 3 fichiers de 5 Mo, sans pièce en réponse) ; la fiche de validation en propose 3 de 5 Mo.
  Jusqu'à 5 pièces sont demandées (6 avec les deux attestations de T4 depuis le 2026-11-30) : elles sont regroupées à la création (par exemple photos et attestations dans un seul PDF) ; le service ne joint aujourd'hui que 3 photos au plus.
- **Message du client** recopié dans le ticket : `Message` limité à 10 000 caractères, tronqué avec mention si besoin.
- **Dédoublonnage** : clé (n° de commande, motif), pas le seul n° de commande, car une commande peut avoir un ticket « où est le colis »
  et un ticket « erreur de préparation ».
- **Réponses de Futurlog** : elles partent vers l'e-mail de l'utilisateur API (`capacites-sav.md` §6). Les étapes 5 à 8 dépendent
  donc de l'utilisateur API dédié dont l'e-mail est la boîte SAV.
- **Canal** : la procédure parle d'e-mails à Futurlog ; le service passe par les tickets API, avec le même texte.

## 6. Données personnelles

Photos, attestation signée et, le cas échéant, pièce d'identité : jamais dans le dépôt, les fixtures ou les journaux. Elles transitent
de Gmail vers le ticket Futurlog ; Gmail reste l'archive. La base ne garde que des références (id de message, n° de ticket).
Lecture par l'IA (consigne de Brow.X, transmise par Simon le 2026-11-15 ; remplace « aucune pièce lue », point 4, Brow.X, 2026-11-10, question 4 de `propositions-brow-x.md`) : « le système IA doit les lire pour vérifier, pour les utiliser quand nécessaire lorsque dans le flux on le demande et si nécessaire apporter la preuve dans le ticket Futurlog » (formulation de Simon). Les photos que l'e-mail n° 1 demande, l'attestation signée et, quand elle est demandée, la pièce d'identité peuvent être lues par l'IA pour vérifier qu'elles sont présentes et conformes à la demande ; le résultat alimente la fiche de validation (étape 3). L'IA ne décide rien : l'humain valide à l'étape 3 bis et le service ne juge toujours pas une photo seul. Les pièces sont jointes au ticket à l'étape 4 comme preuve. Une pièce que le flux n'a pas demandée (premier message avec pièces jointes, étape 2) est lue aussi depuis la décision G4 de Simon (2026-11-16 ; G6 : Brow.X porte la conformité), avec une consigne neutre, seulement quand le texte mène à une réponse type de la liste fermée (`docs/routage.md` R2.2 (3 quater)) : une erreur de produit avec photos mène à T4, hors de cette liste, donc la photo du premier message n'est toujours pas lue et la demande va à l'équipe comme avant ; une photo montrant un défaut renvoie toujours la demande à l'équipe. Garde-fous : ceux de `flux-livre-non-recu.md` §7 (lecture en mémoire seulement, contenu non fiable, sortie bornée par un schéma, aucun outil d'écriture, coût dans `appels_ia`, interrupteur dans Réglages, ouvert par défaut, que l'équipe peut couper, ticket réel autorisé par Simon action par action).
Pièce d'identité : Brow.X ne la demande que pour un colis perdu ou une contestation de livraison (point 4, 2026-11-10). La politique publique
la demande avec l'attestation (le modèle n° 1 ne la mentionne pas) : à aligner avec Brow.X avant la mise en service. La signature du PDF
de Brow.X doit ressembler à celle de la carte d'identité (question 3 de la fiche d'appel, section E de `propositions-brow-x.md`).

## 7. Délais

Brow.X (point 12, 2026-11-10) : la réclamation se fait « 24-48h après réception du colis ». Ce délai remplace les 24 h notées jusqu'ici
(la politique publique lue le 2026-10-29 dit 24 h : à aligner par Brow.X). Le service ne refuse rien automatiquement : il note le délai
dans le dossier ; un refus est une décision de Brow.X. Aucune phrase n'est fournie pour le dire au client : l'ajout au modèle n° 1
attend un texte validé par Brow.X.

## 8. Modèles

- Client : `templates/client-erreur-produit-justificatifs.fr.md` (n° 1), `client-erreur-produit-prise-en-charge.fr.md` (n° 4),
  `client-erreur-produit-reexpedition.fr.md` (n° 5), `client-erreur-produit-resolution.fr.md` (n° 6).
- Futurlog : `templates/futurlog-erreur-preparation.md` (n° 2), `futurlog-erreur-preparation-relance.md` (n° 3).
- Pièces jointes (deux depuis la réunion Brow.X du 2026-11-30, confirmé par Simon : « les deux » ; Brow.X veut l'attestation de non-conformité de commande
  systématiquement) : (1) `templates/pieces-jointes/attestation-non-detention-produits.pdf` (tranchée au lot 1, 2026-11-16, décision G5), copie de
  `docs/sources/brow-x/attestation-non-detention-produits-2026-11-10.pdf`, l'« Attestation sur l'honneur de non détention des produits » que Brow.X a
  envoyée le 2026-11-10 en réponse au point 3 (« Remplacer par le modèle en pièce jointe ») ; seules les valeurs d'auteur des métadonnées (`/Author`,
  `dc:creator`, nom d'une personne du prestataire) sont remplacées par des espaces de même longueur : texte visible, taille et offsets inchangés ;
  (2) `templates/pieces-jointes/attestation-non-conformite-commande.pdf` (source `.md` voisine), sans la mention « Modèle à valider par Brow.X » retirée le
  2026-11-30. Empreintes enregistrées dans `core/modeles.ts` (`ATTESTATIONS_T4`, `EMPREINTES`) : une pièce altérée n'est jamais jointe. Le modèle n° 1 les nomme
  toutes les deux. Écarté : le formulaire GLS `attestation-honneur-gls.docx` (remplacé par Brow.X, et `piece()` ne joint que des PDF).
  **Complétude de la lecture des pièces (inchangée par le 2026-11-30)** : un dossier de ce flux est conforme quand une photo du produit reçu est lue avec une
  étiquette lisible (`issueDesPieces`, `core/route/pieces.ts`) ; aucune attestation n'est exigée et aucune ne rend le dossier incomplet ni « pièce inattendue »
  (type `attestation` : jamais lu comme non conforme par sa seule présence). Les attestations reçues ne sont pas jointes au ticket F2 (`piecesPourTicket`,
  `flux_3` : photos seulement, 3 au plus) ; elles restent dans Gmail. À décider avec Brow.X : exiger ou joindre les attestations au ticket.
  **Écarts à signaler à Brow.X (notés, non bloquants)** : (1) le texte de l'attestation est celui d'une non-réception (« ne pas avoir reçu les produits
  de la commande »), alors que la cliente d'une erreur de produit a reçu un autre produit ; (2) son en-tête porte un exemple pré-rempli (nom et
  adresse fictifs), non retouché. T4 est ouvert au routeur depuis le 2026-11-16 (lot 3, décision G1), retenu à l'envoi par les
  réglages ; question 19 (R10) de `routage.md` : « incomplète ou stock insuffisant » est lu depuis la vague 3 (`GetOrderErrors`, une fois par passage), mais le manque de lignes ne vaut preuve que si le réglage `manque_prouve_par_lignes` est ouvert (fermé par défaut, question 19 ouverte) : sinon T4 sort en `commande_incomplete_r10`
  en production. Ouvert, avec `renvoi_sur_manque_lignes` (administration seule), un manque prouvé livré dans l'Union mène au renvoi par le service puis à T64 et T48, sans photo (`decisions-delegation.md`, lot V2). Après T4, la réponse de la cliente avec ses pièces va à l'équipe (`piece_jointe_inattendue`), échec fermé.

Signature (point 5, Brow.X, 2026-11-10) : « L'équipe Brow.X Professionnel » pour tous les e-mails, y compris les modèles n° 1, 4, 5 et 6
(« Le service client » jusqu'au 2026-11-10). Futurlog : même signature. Décision G2 de Simon (2026-11-16) : les modèles clients finissent par
« L’équipe Brow.X Professionnel ✨ » (contrôlé à l'enregistrement, `core/modeles.ts` `SIGNATURE_MODELE`) ; les tickets Futurlog, adressés au
prestataire, gardent la signature sans ✨.

Textes utilisés tels que fournis (décision de Simon, 2026-10-29). Améliorations notées pour le rendez-vous de livraison (`tasks/todo.md`).

## 9. Mesures

Précision du sous-type contre les décisions de l'équipe ; part des dossiers complets au premier envoi ; délai de réponse de Futurlog ;
issue (renvoi, remboursement, refus) ; références récurrentes (signal demandé par Brow.X : erreurs répétées sur une même référence).
