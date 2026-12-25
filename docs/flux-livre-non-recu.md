# Flux « Commande non reçue déclarée livrée » · spécification

Statut : brouillon. Procédure de Brow.X « Litiges de livraison », version consolidée du 2026-10-20 (elle reprend celle du 19 octobre
et y ajoute le choix de l'attestation, la relance Futurlog et le contrôle du suivi), transmise par Simon le 2026-10-29 avec la précision
de Myriam : les attestations sur l'honneur diffèrent d'un transporteur à l'autre. Quatrième flux. Remplace le cas D de
`flux-ou-est-mon-colis.md`. Mêmes garde-fous que ce flux, §8.

**Réunion Brow.X du 2026-11-30 (elle prime sur ce qui suit quand le texte dit le contraire)** : Mondial Relay (`MRE*`) n'est plus une exception, il suit la
procédure (T7) avec l'attestation générique (« à utiliser pour tous les transporteurs, exception GLS / DPD ») ; DPD (`DPD_*`, `DPC_*`) n'est plus une exception,
le formulaire est confirmé (identique à `attestation-non-reception-dpd.pdf`) ; plusieurs colis suivent T7 quand tous sont livrés (90) et qu'un seul code
transporteur connu les porte ; une demande de remboursement écrite suit la procédure (le remboursement reste validé par une personne, H13). Motifs supprimés du
routeur : `livre_non_recu_mondial_relay`, `attestation_dpd_incomplete`, `livre_non_recu_remboursement_demande`. L'historique ci-dessous est conservé.

**Non-réception sans commande identifiée (2026-12-01, r028)** : quand T9 est refusée par le seul vocabulaire fermé (`veto_t9_vocabulaire`, ex. « Bordeaux » après un code postal) sur un message qui dit la non-réception, sans n° (ni écrit, ni de la base, ni non ancré), lu `suivi_colis` ou `point_relais` par A et B (même lecture, manque `numero_commande` déclaré par A et B, par un seul ou par aucun, sans sous-type ni autre doute que `numero_absent`), au premier message d'un fil neuf, l'e-mail A (T6, qui ne demande que le n°) remplace l'exception. Toute autre T9 garde sa route (la reprise d'un suivi mène à T1, T2, T10 à T12, pas à T7). A = B `livre_non_recu` sans n° reçoit déjà T6 ; une divergence A ≠ B avec `livre_non_recu` est départagée par le lexique (paragraphe suivant). Trace au diagnostic : `concordance` = `non_reception_sans_numero`. Tests : `core/route-flux4-gardes.test.ts`.

**Départage de la non-réception (mandat de Simon du 2026-12-01, décision prise par délégation, à valider)** : A ≠ B, une lecture `livre_non_recu`, l'autre `suivi_colis`, `point_relais` ou `autre_sav` (une demande de remboursement se lit `autre_sav`), même sous-type lu, ET le lexique du code confirme la non-réception (`familles.nonReception` : « pas réceptionnée », « jamais reçu », « rien reçu », « toujours pas reçu », « jamais arrivée »…) : la route retient `livre_non_recu` et tous les vetos et gardes du flux 4 s'appliquent (état 90 sur tous les colis, transporteur connu, pièces, fil repris, santé…). Sans confirmation lexicale, ou avec toute autre paire (`retractation`, `erreur_preparation`…), la divergence reste `divergence_livre_non_recu`. Cause mesurée le 2026-12-01 : r075 lu `autre_sav` par A (« remboursée ») et `livre_non_recu` par B partait à l'équipe malgré la décision de Brow.X du 2026-11-30. Trace : `concordance` = `non_reception_departagee`. Invite des classifieurs précisée (une non-réception avec demande de remboursement reste `livre_non_recu`). Scénarios r179 à r182 (Mondial Relay, DPD, colère avec menace d'avis, divergence départagée).

**Les faits de la commande tranchent suivi_colis / livre_non_recu (2026-12-01, mandat de Simon, à valider)** : commande lue, tous les colis à 90 : `livre_non_recu` (T7) pour une divergence A ≠ B, ou A = B `suivi_colis` avec mot de non-réception (ex. `suivi_90_ambigu`) ; sinon `suivi_colis` (flux 1, r027) pour A = B ou A ≠ B `livre_non_recu` quand le message n'écrit pas « livré ». Le départage lexical contre `autre_sav` et `point_relais` exige en plus la livraison. T7 : le signal `evenement_transporteur` des seuls modèles est ignoré (tracé `signal_evenement_modele_seul`) ; seul le lexique déterministe le fait bloquer. r028 : départage sans commande ni n° lu comme A = B `livre_non_recu` (T6). Tests : `core/route-flux4-gardes.test.ts`.

Réponses de Brow.X du 2026-11-10 (`propositions-brow-x.md` §D, numéros de nos points) appliquées ici : pièces transmises sans lecture
(point 4, remplacé le 2026-11-15 : voir le paragraphe suivant), signature (point 5), « informée » (point 6), Mondial Relay (point 10). Dépendance : ce qui reste à l'équipe, dont la date de
livraison et la signature du ticket, attend l'appel entre Simon et Cindy (point 9, rien n'est tranché ici).

**Documents par la voie C (`DOCUMENTS-IA-1223`, Simon, 2026-12-23 ; prime sur la validation humaine du ticket F3 quand le texte dit le contraire)** : quand T7 ne s'applique pas et que l'IA répond, le code joint la même attestation et
pose la même attente, pour un seul colis et jamais dans une conversation reprise par l'équipe ; incomplète au retour, elle est redemandée une seule fois ; remplie, signée et datée, avec un nom ou un n° qui concorde, et un message qui ne fait que l'accompagner (`core/accompagnement.ts`), F3 s'ouvre sans clic,
sauf si la commande a déjà eu un ticket Futurlog (même résolu) ou si une pièce d'identité est dans le même fichier (`docs/decisions-delegation.md`).

**Question en plus (`QUESTION-EN-PLUS-1223`, 2026-12-23)** : T7 part toujours ; si la cliente pose aussi une question que T7 ne traite pas, parle d'une autre commande ou dit avoir déjà fait une réclamation, la demande revient à l'équipe avec l'envoi (`core/question-en-plus.ts`).

Consigne de Brow.X, transmise par Simon le 2026-11-15 : elle remplace « pièces transmises sans lecture » et « personne ne les lit » (point 4, Brow.X, 2026-11-10). L'IA peut lire les pièces que ce flux demande (attestation signée et, quand elle est demandée, pièce d'identité) pour vérifier qu'elles sont présentes et conformes à la demande, et elles sont jointes comme preuve au ticket Futurlog (§3 étapes 6 et 7, §7). La pièce d'identité est incluse. L'historique ci-dessous est conservé.

## 1. Périmètre

| Message | Dans ce flux |
| --- | --- |
| « indiqué livré mais rien reçu », « livré avec signature mais je n'ai rien signé », « remis à quelqu'un d'autre » | oui, avec ou sans signature |
| colis en transit, en retard | non : `flux-ou-est-mon-colis.md` (cas B, C) |
| colis disponible en point relais (état 70, pas « Livré ») | non : `flux-ou-est-mon-colis.md` cas B, modèle T12 (bloqué : à brancher) |
| colis Mondial Relay (`MRE`) indiqué livré mais non reçu | oui, e-mail B (T7) avec l'attestation générique (Brow.X, 2026-11-30 ; avant : exception humaine `livre_non_recu_mondial_relay`) |
| retour expéditeur | non : exceptions |
| message ambigu, colère, menace, langue hors de fr, en, es, it, de | exceptions |

Principes de Brow.X repris tels quels : jamais de ticket sans commande fiable, statut « Livré » vérifié et justificatifs ; un dossier par
commande et incident, lié au fil Gmail ; jamais d'annonce de ticket, de remboursement ou de réexpédition avant qu'ils soient effectifs ;
un refus du transporteur n'éteint pas les droits de la cliente (examen humain).

## 2. Ce que disent les données (lecture seule, 2026-10-29)

- `GetShipments` sur 30 jours : 1 758 commandes. Colis par transporteur : Mondial Relay `MRE_24R` 1 085 (62 %, livraison en point relais),
  Colis Privé `CPR_72A` 188, UPS 164, Chronopost 142 (`CHR_18P`, `CHR_13P`, `CHR_RTE`, `CHR_AER`), Colissimo 98, GLS 28 (`GLS_DEU` 27,
  `GLS_DFR` 1), DHL 26, `ENL_COL` 3. **Aucun DPD.** Depuis le 2026-11-30, l'attestation générique couvre tous les transporteurs hors GLS et DPD, Mondial Relay (62 %) compris : ce flux
automatise de nouveau la majorité des colis (jusqu'au 2026-11-30, Mondial Relay était une exception, point 10 de Brow.X du 2026-11-10).
- 2 commandes à plusieurs colis en 30 jours (suivent T7 depuis le 2026-11-30 quand tous les colis sont livrés et d'un même transporteur connu).
- Champs d'un colis : `CarrierCode`, `TrackingNumber`, `TrackingUrl`, `State`, `StateCode` (90 = Livrée), `ShippingDate`. **Ni date de
  livraison ni information de signature.**
- Shopify : le suivi d'une commande vient de Futurlog (même transporteur, même n°). `deliveredAt` n'est rempli que pour UPS (1 sur
  7 transporteurs testés) ; Shopify nomme DHL « TRANSPORT ». Le code transporteur se lit donc dans Futurlog.

## 3. Étapes et autonomie

| Étape de la procédure | Service | Condition |
| --- | --- | --- |
| 1. Détecter | classification `livre_non_recu` | sinon autre flux ou exceptions |
| 2. N° de commande | n° lu dans le message ou le fil ; à défaut, proposition à valider en ombre : l'e-mail de l'expéditeur correspond à une seule commande livrée sur 30 jours (lecture de « avec certitude ») | sinon e-mail A, `EN_ATTENTE_NUMERO_COMMANDE`, une seule fois par fil. N° erroné ou introuvable après l'e-mail A : `A_VERIFIER`, jamais de second e-mail A |
| 3. Vérifier le suivi | `GetShipments` : un seul colis, `StateCode` 90 ; Shopify : la commande existe et correspond au client | identité selon `flux-ou-est-mon-colis.md` §5, sinon exceptions. Plusieurs colis : permis seulement si tous sont à 90 et portés par un seul code transporteur connu (`carrierCode` est le code commun à tous les colis, vide sinon) ; états de colis mêlés, code inconnu, absent ou plusieurs transporteurs, ou données contradictoires : humain (`A_VERIFIER`, motif `a_verifier_colis_multiples_ou_code_inconnu`). Autre état : table du §1 |
| 4. Choisir l'attestation | table du §5 | modèle absent ou transporteur incertain : envoi bloqué, humain. **DPD (`DPD_*`, `DPC_*`)** : formulaire confirmé par Brow.X (2026-11-30), T7 avec `attestation-non-reception-dpd.pdf` (plus d'exception `attestation_dpd_incomplete`). **Mondial Relay (`CarrierCode` `MRE_*`)** : T7 avec l'attestation générique (Brow.X, 2026-11-30 : « à utiliser pour tous les transporteurs, exception GLS / DPD ») ; plus d'exception `livre_non_recu_mondial_relay`. Le ticket Futurlog qui ouvre la réclamation suit les étapes 6 et 7, comme pour les autres transporteurs ; le point 9 (date de livraison et signature du ticket) reste en attente |
| 5. E-mail B | modèle (T7) avec l'attestation choisie, `DOCUMENTS_DEMANDES` | une seule fois par dossier, même si le client réécrit. T7 devient actif après ombre pour tous les transporteurs connus, Mondial Relay et DPD compris depuis le 2026-11-30 ; la note « bloquant pour la mise en service » est levée (l'e-mail est le canal : décision de Simon du 2026-11-06, confirmée par Brow.X au point 4, 2026-11-10) |
| 6. Contrôler les justificatifs | **humain** : fiche de validation (présence des pièces reçues, lien de suivi, date de livraison et signature à saisir si l'API ne les donne pas), puis valide, demande ce qui manque ou clôt. Ce que l'humain valide encore à cette étape (date, signature) dépend du point 9, en attente | l'IA lit les pièces que ce flux demande (attestation signée, pièce d'identité quand elle est demandée) pour vérifier leur présence et leur conformité à la demande ; le résultat alimente la fiche, l'IA ne valide rien (consigne de Brow.X, transmise par Simon le 2026-11-15 ; remplace « aucune pièce n'est ouverte ni lue, ni par le LLM ni par une personne », point 4, 2026-11-10). Une pièce non demandée n'est pas lue par l'IA ; colis retrouvé : clôture sans ticket |
| 7. Ticket Futurlog | `CreateSupportRequest` dès la validation, pièces jointes comme preuve (`Attachments`, 10 fichiers de 10 Mo au plus, aussi dans `ReplySupportRequest` : documentation relue le 2026-12-25), `TICKET_FUTURLOG_OUVERT` | une seule fois par (commande, motif). Si Futurlog répond que les documents sont incomplets : intervention humaine. Plus de 3 pièces ou plus de 5 Mo : humain, sans fusion (règle conservée ; son motif « fusionner obligerait à ouvrir les fichiers » ne vaut plus depuis le 2026-11-15, aucune règle de fusion n'est écrite). Format d'envoi des pièces non testé (ticket de test à autoriser par Simon) |
| 8. Relance | §6 | — |
| 9. Décision | réponse de Futurlog lue par l'humain : favorable et validée → e-mail C envoyé par le service ; refusée, contestée ou ambiguë → humain | jamais de refus automatique au client |
| 10. Clôture | humain, après remboursement ou réexpédition effectifs. Réexpédition : Brow.X crée la commande de remplacement dans Shopify, comme au flux 3 (Simon, 2026-10-29) ; depuis H13, quand le réglage `renvoi_apres_perte` vaut oui, le constat « perte confirmée » d'une personne ouvre le renvoi, créé par le service selon la position du renvoi, sinon par une personne dans Shopify | — |

La validation humaine de l'étape 6 découle des données, pas d'un choix : le ticket exige la date de livraison et la signature, que l'API
ne donne pas (date dans Shopify pour UPS seulement, signature jamais, §2) ; la procédure demande des validations humaines et interdisait de
passer les pièces d'identité à une IA (règle remplacée le 2026-11-15, §7). La lecture par l'IA n'enlève pas la validation humaine. Comme au flux 3, le ticket part dès la validation, sans seconde action.

**Historique (revue adverse du 2026-11-17, corrigé le 2026-11-22, `VALIDATION-FICHE-INATTEIGNABLE` fermé)** : la revue avait relevé que la fiche ne s'ouvrait pas, le routeur ne rendant `pieces_rattachees` qu'à l'état `JUSTIFICATIFS_DEMANDES` ou `ATTESTATION_ATTENDUE`. Le passage pose désormais ces états : `etatDAttente` (`jobs/entree.ts`) rend `JUSTIFICATIFS_DEMANDES` quand le dernier envoi du fil est T4 et `ATTESTATION_ATTENDUE` quand c'est T7, avec la commande du dossier, et `construireEntree` les place dans l'état du fil. Aucun parcours de bout en bout ne le prouve encore pour le flux 4 (suivi `C-P4-F3-PARCOURS`).

La validation se fait dans l'application, bloc « Réclamation Futurlog à valider » de la page de la demande (`components/fiche-validation.tsx`,
`lib/validation-dossier.ts`, migration 0038 `validations_dossier`, 2026-11-17). Elle s'ouvre seulement quand la dernière décision du routeur
d'une conversation a rattaché les pièces demandées (motif `pieces_rattachees`, action `fiche_validation_humaine`) avec un n° de commande retenu :
le code (F3) et la commande viennent de cette décision, jamais d'un choix de l'équipe. L'équipe ouvre chaque pièce, en retient 3 au plus
(jpg, png ou pdf de 5 Mo au plus, vérifiés sur le contenu téléchargé ; une pièce HEIC, webp, trop lourde ou illisible reste listée avec sa
raison, sans conversion ni fusion), saisit la date de livraison indiquée (jamais future, écrite JJ/MM/AAAA) et « avec signature » ou « sans signature » ; transporteur et n° de suivi viennent du colis unique de l'expédition lue (plusieurs colis : exception), confirme et valide. Le clic écrit la ligne (une par demande et par réclamation), puis
lance un passage de la conversation ; refusé si la demande est prise en main, si la cliente a écrit après la décision, si une réponse est en
cours ou déjà partie. Le passage décide `VALIDE_HUMAIN` (`dossier_valide_f3_t8`) ; avant la réclamation, le module d'écriture relit les réglages, la
conversation (aucun message après le message vu, relue encore après le téléchargement des pièces) et, dans la réservation même de la réclamation, l'état de la conversation (pas reprise par l'équipe) et la validation (toujours en cours, même saisie), l'état Futurlog 90 relu, retélécharge chaque pièce (taille et signature
inchangées), relit en dernier la commande dans Shopify (absente, annulée, remboursée, avec un retour ou un article remboursé :
`ticket_commande_deja_traitee` ; lecture en échec : `ticket_commande_illisible` ; aucune ligne de réclamation, la validation n'est pas consommée ;
revue adverse du 2026-11-17, tour 2 ; le routeur refuse déjà ces faits quand il les lit, `commande_deja_traitee`), puis crée la réclamation, seule (lot C, 2026-11-21 : F3 sans e-mail à l'ouverture ; T8 suit la décision favorable de Futurlog, sur le clic d'une personne, étape 9) ; tout écart est une exception nommée, jamais une réclamation. Une réclamation par
(commande, motif) ; une réclamation d'issue inconnue n'est jamais rejouée. Tant que l'envoi du flux est coupé (ombre), la validation est gardée
et rien ne part : la fiche le dit (« Gardée : l'envoi est coupé »). Ne pas valider est le refus humain : rien ne part.
Pièce d'identité (point 4, Brow.X, 2026-11-10) : demandée seulement en cas de colis perdu ou de contestation de livraison.
La procédure ne prévoit aucun e-mail au client à l'ouverture du ticket : le service n'en envoie pas. La demande de pièces manquantes
n'a pas de modèle : elle reste humaine.

## 4. États (noms de Brow.X)

`EN_ATTENTE_NUMERO_COMMANDE` → `SUIVI_A_VERIFIER` → `DOCUMENTS_DEMANDES` → (`DOCUMENTS_INCOMPLETS`) → `TICKET_FUTURLOG_OUVERT` →
`EN_ATTENTE_TRANSPORTEUR` → (`RELANCE_FUTURLOG_EFFECTUEE`) → `INDEMNISATION_ACCEPTEE` ou `INDEMNISATION_REFUSEE` → `CLOTURE`.
`A_VERIFIER` : toute étape bloquée (humain).

Champs du dossier : commande, fil Gmail, transporteur, n° et lien de suivi, statut constaté avec date et heure de vérification, attestation
envoyée (nom et version), ticket et date d'ouverture, accusé automatique, réponse de fond, date de relance, décision, validation, résolution,
date de clôture. Aucune donnée personnelle au-delà de ce que la base garde déjà (références, pas de pièces).

## 5. Choix de l'attestation

| `CarrierCode` | Pièce jointe (`templates/pieces-jointes/`) |
| --- | --- |
| `GLS_*`, `GLD_*` (nom de GLS dans `GetCarriers`) | `attestation-non-reception-gls.pdf` |
| `DPD_*`, `DPC_*` | `attestation-non-reception-dpd.pdf` (formulaire confirmé par Brow.X, 2026-11-30) |
| `MRE_*` (Mondial Relay) et autre code connu (`CPR`, `UPS`, `CHR`, `COL`, `DHL`) | `attestation-non-reception-generique.pdf` (Brow.X, 2026-11-30 : « tous les transporteurs, exception GLS / DPD ») |
| plusieurs colis, tous à 90, un seul code connu | l'attestation de ce transporteur (même ligne que ci-dessus) |
| code inconnu (`ENL_COL`…), absent, plusieurs transporteurs, états de colis mêlés | aucune : envoi bloqué, humain |

Jamais l'attestation générique pour DPD ou GLS, jamais un formulaire DPD ou GLS pour un autre transporteur. Les trois fichiers sont les
annexes A, B et C de la procédure, extraits tels quels (métadonnées vidées). L'annexe B est le même formulaire GLS que celui joint au flux 3, que Brow.X retire du flux 3 dans le principe (`flux-erreur-produit.md` §8, point 3).

**En aval (2026-11-30, constaté dans le code)** : la lecture des pièces (`core/route/pieces.ts` `formulaireAttendu`) attend maintenant l'attestation générique pour Mondial Relay et celle de DPD pour DPD ; la fiche de validation et le ticket F3 lisent le colis unique de l'expédition (`jobs/actions.ts`, `{transporteur}` et `{numero_suivi}`) : pour une commande à plusieurs colis, le ticket n'a pas de transporteur ni de n° de suivi uniques et reste refusé (`ticket_rendu_impossible`), donc à l'équipe. T7 part ; l'ouverture de la réclamation Futurlog de ces commandes reste humaine tant que Brow.X n'a pas dit quel colis nommer.

## 6. Relance Futurlog

**Décision de Brow.X du 2026-11-30 (remplace H10 c, `docs/decisions-delegation.md`)** : « Il suit la procédure et renvoie des tickets à Futurlog : relance tous les 4 jours, autant de fois que nécessaire. » Sans réponse de Futurlog depuis le dernier
envoi du service, le ticket F3 est relancé par F5 tous les 4 jours calendaires (réglable), au plus 10 fois depuis la dernière réponse, puis l'équipe ; en ombre, simulé. Entre deux relances : la
réclamation reste ouverte, la demande reste dans « En attente de Futurlog » (Journal du jour, rapport quotidien) avec son ancienneté, et elle
n'est jamais close par l'inactivité tant que la réclamation est ouverte (garde G13, `store/dossiers.ts` : colonne `reclamation_depuis` de la
conversation, ou ticket `cree` (ou d'issue inconnue, `prevu` ou `ambigu`, qu'aucun geste ne lève aujourd'hui) dont le dernier mail Futurlog de SON numéro n'est pas un « resolue » reçu après lui ; `ATTENTE-FUTURLOG-TICKET-CLOTURE`, décidée le 2026-11-19). Le modèle
`futurlog-livre-non-recu-relance.md` (F5) est celui de la relance. Le job
d'échéance des conversations (`jobs/echeances.ts`) ignore toute attente de Futurlog ; la base refuse une échéance sur une telle attente
(contrainte `conversations_futurlog`, migration 0044).

Historique : une relance au 4e jour ouvré dans le ticket existant (`ReplySupportRequest`), puis une alerte ; remplacée par H10 c (aucune relance), elle-même remplacée le 2026-11-30 par la relance tous les 4 jours calendaires.

## 7. Données personnelles

Attestations signées et pièces d'identité : jamais dans le dépôt, les fixtures, les journaux ni la base (règle de Brow.X pour les pièces d'identité,
étendue à toute pièce jointe). Elles restent dans Gmail ; le service les lit en mémoire seulement et les joint au ticket Futurlog.

Historique : jusqu'au 2026-11-15, elles étaient jointes sans être ouvertes, « personne ne les lit, ni l'IA ni l'équipe » (point 4, Brow.X, 2026-11-10).

**Consigne de Brow.X, transmise par Simon le 2026-11-15** (remplace la règle ci-dessus) : « le système IA doit les lire pour vérifier, pour les utiliser quand nécessaire lorsque dans le flux on le demande et si nécessaire apporter la preuve dans le ticket Futurlog » (formulation de Simon). La pièce d'identité est incluse. Portée : les pièces que ce flux demande (attestation signée et, quand elle est demandée, pièce d'identité) peuvent être lues par l'IA pour vérifier qu'elles sont présentes et conformes à la demande, puis jointes comme preuve au ticket (`CreateSupportRequest`, 10 fichiers de 10 Mo au plus, aussi dans `ReplySupportRequest` : documentation relue le 2026-12-25). L'équipe peut les voir dans l'application (aperçu des pièces jointes en cours de construction). Une pièce non demandée est lue aussi depuis la décision G4 de Simon (2026-11-16 ; G6 : Brow.X porte la conformité), avec une consigne neutre, quand le texte mène à une réponse type de la liste fermée (`docs/routage.md` R2.2 (3 quater)) : avec la photo du colis ou de l'étiquette, l'e-mail B (T7) part comme sans pièce ; une attestation ou une pièce d'identité envoyées spontanément au premier message rendent T7 redondant (il les redemanderait) : la demande reste à l'équipe (`piece_jointe_inattendue`, sous-raison `veto_redondante`).

Garde-fous qui restent : pièces lues en mémoire seulement, jamais écrites dans la base, le dépôt, les fixtures ni les journaux ; contenu d'une pièce = donnée non fiable (injection possible), sortie de l'IA bornée par un schéma, aucun outil d'écriture pour l'IA ; coût de chaque appel tracé dans `appels_ia` ; lecture par l'IA = un interrupteur dans Réglages, ouvert par défaut, que l'équipe peut couper ; tout ticket réel reste une écriture externe autorisée par Simon action par action pendant la construction ; suppression de la pièce d'identité de Gmail après transmission et dossier clos (inchangée ; la copie lue par l'IA reste chez Anthropic jusqu'à 30 jours, `rgpd/accord-sous-traitance.md` article 9). L'accord RGPD et le registre (`rgpd/`) en tiennent compte depuis le 2026-11-10 et ont été mis à jour le 2026-11-15 ; la consigne écrite de Brow.X est à archiver avec l'accord.

## 8. Modèles

- Client : `templates/client-livre-non-recu-numero.fr.md` (A), `client-livre-non-recu-verifications.fr.md` (B),
  `client-livre-non-recu-litige-accepte.fr.md` (C).
- Futurlog : `templates/futurlog-livre-non-recu.md` (ticket), `futurlog-livre-non-recu-relance.md` (relance par le service tous les 4 jours sans réponse, 2026-11-30).
- Attestations : §5.

Textes utilisés tels que fournis (décision de Simon, 2026-10-29). Points pour le rendez-vous de livraison : `tasks/todo.md`.
Signature de tous les e-mails, clients et Futurlog : « L'équipe Brow.X Professionnel » (point 5, Brow.X, 2026-11-10). T7 : « Nous revenons
vers vous dès que nous avons du nouveau. » remplace « Nous vous tiendrons informée. » (point 6) ; « via le canal sécurisé indiqué » reste.
Canal (Simon, 2026-11-15) : « ça passe par email et basta ». Le canal est l'e-mail professionnel (Google Workspace) ; la mention « canal sécurisé » n'a pas à être résolue autrement. Cela vaut pour la cliente vers Brow.X ; le versement d'une pièce à Futurlog après la création du ticket reste ouvert (`rgpd/accord-sous-traitance.md` article 4).

**Langues (Simon, 2026-11-10)** : messages compris en français, anglais, espagnol, italien et allemand ; e-mails A et B toujours en
français (modèles de Brow.X). Autre langue : exception (§1).

## 9. Tests de recette (liste de Brow.X)

N° absent ou erroné ; livraison avec ou sans signature ; DPD, GLS, autres transporteurs ; Mondial Relay et DPD (T7, générique et formulaire DPD) ;
documents jugés incomplets par Futurlog (humain) ; plusieurs colis (T7 si tous livrés d'un même transporteur, sinon humain) ; demande de remboursement écrite (T7) ; attestation manquante ; colis
retrouvé ; échec API ; accusé automatique seul ; attente de Futurlog sans clôture à J+31 (`store/conversations.test.ts`), relancée tous les 4 jours (`jobs/actions-relances.test.ts`) ; indemnisation acceptée ou refusée.
Rejeu sur les e-mails passés, puis mode ombre, comme les autres flux.
