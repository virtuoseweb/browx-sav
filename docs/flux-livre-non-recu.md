# Flux « Commande non reçue déclarée livrée » · spécification

Statut : brouillon. Procédure de Brow.X « Litiges de livraison », version consolidée du 2026-10-20 (elle reprend celle du 19 octobre
et y ajoute le choix de l'attestation, la relance Futurlog et le contrôle du suivi), transmise par Simon le 2026-10-29 avec la précision
de Myriam : les attestations sur l'honneur diffèrent d'un transporteur à l'autre. Quatrième flux. Remplace le cas D de
`flux-ou-est-mon-colis.md`. Mêmes garde-fous que ce flux, §8.

Réponses de Brow.X du 2026-11-10 (`propositions-brow-x.md` §D, numéros de nos points) appliquées ici : pièces transmises sans lecture
(point 4, remplacé le 2026-11-15 : voir le paragraphe suivant), signature (point 5), « informée » (point 6), Mondial Relay (point 10). Dépendance : ce qui reste à l'équipe, dont la date de
livraison et la signature du ticket, attend l'appel entre Simon et Cindy (point 9, rien n'est tranché ici).

Consigne de Brow.X, transmise par Simon le 2026-11-15 : elle remplace « pièces transmises sans lecture » et « personne ne les lit » (point 4, Brow.X, 2026-11-10). L'IA peut lire les pièces que ce flux demande (attestation signée et, quand elle est demandée, pièce d'identité) pour vérifier qu'elles sont présentes et conformes à la demande, et elles sont jointes comme preuve au ticket Futurlog (§3 étapes 6 et 7, §7). La pièce d'identité est incluse. L'historique ci-dessous est conservé.

## 1. Périmètre

| Message | Dans ce flux |
| --- | --- |
| « indiqué livré mais rien reçu », « livré avec signature mais je n'ai rien signé », « remis à quelqu'un d'autre » | oui, avec ou sans signature |
| colis en transit, en retard | non : `flux-ou-est-mon-colis.md` (cas B, C) |
| colis disponible en point relais (état 70, pas « Livré ») | non : `flux-ou-est-mon-colis.md` cas B, modèle T12 (bloqué : à brancher) |
| colis Mondial Relay (`MRE`) indiqué livré mais non reçu | oui, mais sans e-mail B : exception humaine, motif `livre_non_recu_mondial_relay` (§3, étape 4) |
| retour expéditeur | non : exceptions |
| message ambigu, colère, menace, langue hors de fr, en, es, it, de | exceptions |

Principes de Brow.X repris tels quels : jamais de ticket sans commande fiable, statut « Livré » vérifié et justificatifs ; un dossier par
commande et incident, lié au fil Gmail ; jamais d'annonce de ticket, de remboursement ou de réexpédition avant qu'ils soient effectifs ;
un refus du transporteur n'éteint pas les droits de la cliente (examen humain).

## 2. Ce que disent les données (lecture seule, 2026-10-29)

- `GetShipments` sur 30 jours : 1 758 commandes. Colis par transporteur : Mondial Relay `MRE_24R` 1 085 (62 %, livraison en point relais),
  Colis Privé `CPR_72A` 188, UPS 164, Chronopost 142 (`CHR_18P`, `CHR_13P`, `CHR_RTE`, `CHR_AER`), Colissimo 98, GLS 28 (`GLS_DEU` 27,
  `GLS_DFR` 1), DHL 26, `ENL_COL` 3. **Aucun DPD.** L'attestation générique couvre les transporteurs hors GLS, DPD et Mondial Relay ; Mondial Relay (62 %) n'a plus
d'e-mail B (point 10 de Brow.X, 2026-11-10, §3 étape 4), donc ce flux n'automatise plus la majorité des colis.
- 2 commandes à plusieurs colis en 30 jours.
- Champs d'un colis : `CarrierCode`, `TrackingNumber`, `TrackingUrl`, `State`, `StateCode` (90 = Livrée), `ShippingDate`. **Ni date de
  livraison ni information de signature.**
- Shopify : le suivi d'une commande vient de Futurlog (même transporteur, même n°). `deliveredAt` n'est rempli que pour UPS (1 sur
  7 transporteurs testés) ; Shopify nomme DHL « TRANSPORT ». Le code transporteur se lit donc dans Futurlog.

## 3. Étapes et autonomie

| Étape de la procédure | Service | Condition |
| --- | --- | --- |
| 1. Détecter | classification `livre_non_recu` | sinon autre flux ou exceptions |
| 2. N° de commande | n° lu dans le message ou le fil ; à défaut, proposition à valider en ombre : l'e-mail de l'expéditeur correspond à une seule commande livrée sur 30 jours (lecture de « avec certitude ») | sinon e-mail A, `EN_ATTENTE_NUMERO_COMMANDE`, une seule fois par fil. N° erroné ou introuvable après l'e-mail A : `A_VERIFIER`, jamais de second e-mail A |
| 3. Vérifier le suivi | `GetShipments` : un seul colis, `StateCode` 90 ; Shopify : la commande existe et correspond au client | identité selon `flux-ou-est-mon-colis.md` §5, sinon exceptions. Plusieurs colis, code inconnu ou données contradictoires : humain (`A_VERIFIER`). Autre état : table du §1 |
| 4. Choisir l'attestation | table du §5 | modèle absent ou transporteur incertain : envoi bloqué, humain. **DPD (`DPD_*`, `DPC_*`)** : exception `attestation_dpd_incomplete` tant que Brow.X n'a pas envoyé le formulaire complet (point 16), comme le fait le routeur. **Mondial Relay (`CarrierCode` `MRE_*`)** : pas d'e-mail B ni de version point relais (Brow.X ne la veut pas, point 10, 2026-11-10). Brow.X attend un ticket Futurlog qui ouvre une réclamation auprès de Mondial Relay. Tant que le point 9 (date de livraison et signature du ticket) n'est pas tranché, ce cas est une exception humaine, motif `livre_non_recu_mondial_relay` ; le texte du ticket n'est pas écrit |
| 5. E-mail B | modèle (T7) avec l'attestation choisie, `DOCUMENTS_DEMANDES` | une seule fois par dossier, même si le client réécrit. T7 devient actif après ombre pour les transporteurs connus autres que Mondial Relay ; la note « bloquant pour la mise en service » est levée (l'e-mail est le canal : décision de Simon du 2026-11-06, confirmée par Brow.X au point 4, 2026-11-10) |
| 6. Contrôler les justificatifs | **humain** : fiche de validation (présence des pièces reçues, lien de suivi, date de livraison et signature à saisir si l'API ne les donne pas), puis valide, demande ce qui manque ou clôt. Ce que l'humain valide encore à cette étape (date, signature) dépend du point 9, en attente | l'IA lit les pièces que ce flux demande (attestation signée, pièce d'identité quand elle est demandée) pour vérifier leur présence et leur conformité à la demande ; le résultat alimente la fiche, l'IA ne valide rien (consigne de Brow.X, transmise par Simon le 2026-11-15 ; remplace « aucune pièce n'est ouverte ni lue, ni par le LLM ni par une personne », point 4, 2026-11-10). Une pièce non demandée n'est pas lue par l'IA ; colis retrouvé : clôture sans ticket |
| 7. Ticket Futurlog | `CreateSupportRequest` dès la validation, pièces jointes comme preuve (`Attachments`, 3 fichiers de 5 Mo au plus ; `ReplySupportRequest` n'en accepte aucune), `TICKET_FUTURLOG_OUVERT` | une seule fois par (commande, motif). Si Futurlog répond que les documents sont incomplets : intervention humaine. Plus de 3 pièces ou plus de 5 Mo : humain, sans fusion (règle conservée ; son motif « fusionner obligerait à ouvrir les fichiers » ne vaut plus depuis le 2026-11-15, aucune règle de fusion n'est écrite). Format d'envoi des pièces non testé (ticket de test à autoriser par Simon) |
| 8. Relance | §6 | — |
| 9. Décision | réponse de Futurlog lue par l'humain : favorable et validée → e-mail C envoyé par le service ; refusée, contestée ou ambiguë → humain | jamais de refus automatique au client |
| 10. Clôture | humain, après remboursement ou réexpédition effectifs. Réexpédition : Brow.X crée la commande de remplacement dans Shopify, comme au flux 3 (Simon, 2026-10-29) ; depuis H13, quand le réglage `renvoi_apres_perte` vaut oui, le constat « perte confirmée » d'une personne ouvre le renvoi, créé par le service selon la position du renvoi, sinon par une personne dans Shopify | — |

La validation humaine de l'étape 6 découle des données, pas d'un choix : le ticket exige la date de livraison et la signature, que l'API
ne donne pas (date dans Shopify pour UPS seulement, signature jamais, §2) ; la procédure demande des validations humaines et interdisait de
passer les pièces d'identité à une IA (règle remplacée le 2026-11-15, §7). La lecture par l'IA n'enlève pas la validation humaine. Comme au flux 3, le ticket part dès la validation, sans seconde action.

**Limite (revue adverse du 2026-11-17, `VALIDATION-FICHE-INATTEIGNABLE`, `tasks/todo.md`)** : en production la fiche ne s'ouvre pas. Le routeur ne rend `pieces_rattachees` que pour une conversation à l'état `JUSTIFICATIFS_DEMANDES` ou `ATTESTATION_ATTENDUE`, et le passage ne pose jamais ces états (`jobs/entree.ts`, `etatApresEnvoi` : `NOUVEAU` ou `AUTO` seulement) ; F2 et F3 ne partent donc pas, et le parcours décrit ici n'est prouvé qu'à partir d'une validation posée par le test. Mise à jour du 2026-11-21 (lot L5) : le passage ouvre la fiche sur `pieces_rattachees` ; aucun parcours de bout en bout ne le prouve encore pour le flux 4 (suivi `C-P4-F3-PARCOURS`).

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
| `DPD_*`, `DPC_*` | `attestation-non-reception-dpd.pdf`, tant que Brow.X n'a pas envoyé le formulaire complet (point 16) : exception `attestation_dpd_incomplete`, aucun envoi |
| `MRE_*` (Mondial Relay) | aucune : pas d'e-mail B, exception humaine `livre_non_recu_mondial_relay` (§3, étape 4) |
| autre code connu (`CPR`, `UPS`, `CHR`, `COL`, `DHL`) | `attestation-non-reception-generique.pdf` |
| code inconnu (`ENL_COL`…), absent, ou plusieurs colis | aucune : envoi bloqué, humain |

Jamais l'attestation générique pour DPD ou GLS, jamais un formulaire DPD ou GLS pour un autre transporteur. Les trois fichiers sont les
annexes A, B et C de la procédure, extraits tels quels (métadonnées vidées). L'annexe B est le même formulaire GLS que celui joint au flux 3, que Brow.X retire du flux 3 dans le principe (`flux-erreur-produit.md` §8, point 3).

## 6. Relance Futurlog

**Décision H10 c (2026-11-17, `docs/decisions-delegation.md`)** : aucune relance ni échéance vers Futurlog. Le service attend et suit : la
réclamation reste ouverte, la demande reste dans « En attente de Futurlog » (Journal du jour, rapport quotidien) avec son ancienneté, et elle
n'est jamais close par l'inactivité tant que la réclamation est ouverte (garde G13, `store/dossiers.ts` : colonne `reclamation_depuis` de la
conversation, ou ticket `cree` (ou d'issue inconnue, `prevu` ou `ambigu`, qu'aucun geste ne lève aujourd'hui) dont le dernier mail Futurlog de SON numéro n'est pas un « resolue » reçu après lui ; `ATTENTE-FUTURLOG-TICKET-CLOTURE`, décidée le 2026-11-19). Le modèle
`futurlog-livre-non-recu-relance.md` (F5) reste disponible : il part seulement à la demande d'une personne de l'équipe, jamais à échéance (aucun bouton ne l'envoie aujourd'hui, suite `RELANCE-FUTURLOG-EQUIPE`). Le job
d'échéance des conversations (`jobs/echeances.ts`) ignore toute attente de Futurlog ; la base refuse une échéance sur une telle attente
(contrainte `conversations_futurlog`, migration 0044).

Historique, remplacé par H10 c : une relance au 4e jour ouvré dans le ticket existant (`ReplySupportRequest`), puis une alerte.

## 7. Données personnelles

Attestations signées et pièces d'identité : jamais dans le dépôt, les fixtures, les journaux ni la base (règle de Brow.X pour les pièces d'identité,
étendue à toute pièce jointe). Elles restent dans Gmail ; le service les lit en mémoire seulement et les joint au ticket Futurlog.

Historique : jusqu'au 2026-11-15, elles étaient jointes sans être ouvertes, « personne ne les lit, ni l'IA ni l'équipe » (point 4, Brow.X, 2026-11-10).

**Consigne de Brow.X, transmise par Simon le 2026-11-15** (remplace la règle ci-dessus) : « le système IA doit les lire pour vérifier, pour les utiliser quand nécessaire lorsque dans le flux on le demande et si nécessaire apporter la preuve dans le ticket Futurlog » (formulation de Simon). La pièce d'identité est incluse. Portée : les pièces que ce flux demande (attestation signée et, quand elle est demandée, pièce d'identité) peuvent être lues par l'IA pour vérifier qu'elles sont présentes et conformes à la demande, puis jointes comme preuve au ticket (`CreateSupportRequest`, 3 fichiers de 5 Mo au plus ; `ReplySupportRequest` n'en accepte aucune). L'équipe peut les voir dans l'application (aperçu des pièces jointes en cours de construction). Une pièce non demandée est lue aussi depuis la décision G4 de Simon (2026-11-16 ; G6 : Brow.X porte la conformité), avec une consigne neutre, quand le texte mène à une réponse type de la liste fermée (`docs/routage.md` R2.2 (3 quater)) : avec la photo du colis ou de l'étiquette, l'e-mail B (T7) part comme sans pièce ; une attestation ou une pièce d'identité envoyées spontanément au premier message rendent T7 redondant (il les redemanderait) : la demande reste à l'équipe (`piece_jointe_inattendue`, sous-raison `veto_redondante`).

Garde-fous qui restent : pièces lues en mémoire seulement, jamais écrites dans la base, le dépôt, les fixtures ni les journaux ; contenu d'une pièce = donnée non fiable (injection possible), sortie de l'IA bornée par un schéma, aucun outil d'écriture pour l'IA ; coût de chaque appel tracé dans `appels_ia` ; lecture par l'IA = un interrupteur dans Réglages, ouvert par défaut, que l'équipe peut couper ; tout ticket réel reste une écriture externe autorisée par Simon action par action pendant la construction ; suppression de la pièce d'identité de Gmail après transmission et dossier clos (inchangée ; la copie lue par l'IA reste chez Anthropic jusqu'à 30 jours, `rgpd/accord-sous-traitance.md` article 9). L'accord RGPD et le registre (`rgpd/`) en tiennent compte depuis le 2026-11-10 et ont été mis à jour le 2026-11-15 ; la consigne écrite de Brow.X est à archiver avec l'accord.

## 8. Modèles

- Client : `templates/client-livre-non-recu-numero.fr.md` (A), `client-livre-non-recu-verifications.fr.md` (B),
  `client-livre-non-recu-litige-accepte.fr.md` (C).
- Futurlog : `templates/futurlog-livre-non-recu.md` (ticket), `futurlog-livre-non-recu-relance.md` (relance à la demande de l'équipe seulement, H10 c).
- Attestations : §5.

Textes utilisés tels que fournis (décision de Simon, 2026-10-29). Points pour le rendez-vous de livraison : `tasks/todo.md`.
Signature de tous les e-mails, clients et Futurlog : « L'équipe Brow.X Professionnel » (point 5, Brow.X, 2026-11-10). T7 : « Nous revenons
vers vous dès que nous avons du nouveau. » remplace « Nous vous tiendrons informée. » (point 6) ; « via le canal sécurisé indiqué » reste.
Canal (Simon, 2026-11-15) : « ça passe par email et basta ». Le canal est l'e-mail professionnel (Google Workspace) ; la mention « canal sécurisé » n'a pas à être résolue autrement. Cela vaut pour la cliente vers Brow.X ; le versement d'une pièce à Futurlog après la création du ticket reste ouvert (`rgpd/accord-sous-traitance.md` article 4).

**Langues (Simon, 2026-11-10)** : messages compris en français, anglais, espagnol, italien et allemand ; e-mails A et B toujours en
français (modèles de Brow.X). Autre langue : exception (§1).

## 9. Tests de recette (liste de Brow.X)

N° absent ou erroné ; livraison avec ou sans signature ; DPD, GLS, autres transporteurs ; Mondial Relay (exception humaine, aucun e-mail B) ;
documents jugés incomplets par Futurlog (humain) ; plusieurs colis ; attestation manquante ; colis
retrouvé ; échec API ; accusé automatique seul ; attente de Futurlog sans relance ni clôture à J+31 (H10 c, `store/conversations.test.ts`) ; indemnisation acceptée ou refusée.
Rejeu sur les e-mails passés, puis mode ombre, comme les autres flux.
