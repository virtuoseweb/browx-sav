# Capacités nécessaires au SAV autonome

Dernière mise à jour : 2026-11-10 (réponses de Brow.X : remboursement, factures, questions produit, langues). Objet : tout ce que le service doit pouvoir lire et faire pour traiter le SAV de Brow.X
sans intervention humaine, système par système, et ce qu'aucune API ne couvre. Une portée en écriture n'existe que si une
action de la liste fermée l'exige ; une action n'est activée dans le code que si la politique Brow.X correspondante est écrite.

## 1. Constats mesurés (2026-10-28, lecture seule)

| Constat | Source | Conséquence |
| --- | --- | --- |
| Plan Shopify Grow (pas Plus), devise EUR | `shop.plan` | pas de portées réservées à Plus (`read_users`) |
| Paiements 100 % `shopify_payments` (113 transactions sur les 100 dernières commandes expédiées) | `order.transactions` | remboursement par API vers le moyen de paiement d'origine possible techniquement (`refundCreate`), utilisé par le service seulement pour une règle exécutable et selon la position du remboursement (H13, §5 ; défaut : validé par une personne) ; remplace « jamais utilisé » du 2026-11-10 |
| Transporteurs sur 100 commandes expédiées : Mondial Relay 76, Colis Privé 20, Chronopost 16, UPS 13, Colissimo 3, GLS 1 | `fulfillment.trackingInfo.company` | le flux « Où est mon colis » est d'abord un flux **point relais Mondial Relay**, pas Colis Privé |
| Événements de suivi Shopify quasi absents (13 expéditions sur 159 en ont) | `fulfillment.events` | Shopify n'est **pas** une source de suivi : il faut Futurlog (`GetShipments`) et une source transporteur |
| Commandes transmises à Futurlog par **Primiweb** (interface « Primiweb », CMS « Shopify ») | MyFuturLog > Intégration | une commande créée dans Shopify part seule chez Futurlog : la réexpédition passe par Shopify |
| Apps installées utiles au SAV : PrimiwebConnect, Simple Invoice (factures), Knowledge Base (FAQ), Forms, T Lab (traduction), UpPromote (affiliation) | admin > Apps installées | facture d'avoir à vérifier dans Simple Invoice ; FAQ réutilisable pour les questions produit ; boutique multilingue |
| Boîte `info@` sur 90 jours : ≈ 594 fils reçus de domaines grand public (≈ 6,6 par jour), contre ≈ 130 fils venant du formulaire ; 2 293 messages envoyés | Gmail, agrégats | le SAV arrive surtout en **e-mails libres** : la classification par le LLM est le cœur, le parseur de formulaire un cas particulier. Ces fils incluent aussi des pros et fournisseurs sur Gmail : volume SAV réel à mesurer par classification (M1) |
| Un seul e-mail de Futurlog en 90 jours dans cette boîte | Gmail | les réponses de Futurlog aux tickets n'arrivent pas ici (portail support, ou boîte de l'utilisateur Myriam) : à confirmer ; sans relance à échéance (H10 c), ce signal sert au suivi de l'attente |
| Futurlog `GetShipments` (login webservices `myriam.bendjillali`) : 1 422 expéditions du 05/10 au 28/10 (≈ 62 par jour), états transporteur détaillés : 1 Reçue informatiquement, 25 En préparation, 30 Préparée, 40 Expédiée, 55 En acheminement, 60 En cours de livraison, 70 Disponible au point de retrait, 90 Livrée, 6 Annulée | API Futurlog | Futurlog **suffit pour l'état** du colis ; la date du dernier changement s'obtient en interrogeant `GetShipments` à intervalle régulier (il ne renvoie que les commandes changées depuis `dateFromUtc`) et en datant chaque changement dans la base locale |
| #15356 : colis Colis Privé `CPR_72A` expédié le 2026-10-12, toujours en 40 « Expédiée » le 2026-10-28 | API Futurlog | le cas « colis immobile » se détecte sans source externe |
| Réexpéditions actuelles : commandes `99999BIS` (16 en trois semaines) **créées chez Futurlog seulement**, absentes de Shopify | Futurlog et Shopify | pratique observée ; pour l'erreur de produit, Brow.X crée désormais la commande de remplacement dans Shopify (2026-10-29, §4) |
| `GetReturns` : 57 retours du 05/10 au 28/10 (41 « Retournée au stock », 12 « Retour annoncé ») | API Futurlog | les retours reçus sont lisibles pour déclencher le remboursement |
| Clé Claude Platform valide (liste des modèles, HTTP 200) | API Anthropic | organisation propriétaire de la clé à confirmer |
| MyFuturLog du jour : 1 commande en erreur, 3 incomplètes, 4 en stock insuffisant, 376 produits en rupture, 47 colis disponibles en point de retrait | tableau de bord MyFuturLog | ruptures et commandes bloquées sont des causes de SAV à lire avant de répondre |

## 2. Matrice par catégorie du formulaire

H13, fin (2026-11-21) : le renvoi est construit de bout en bout (constat d'une personne sur la page d'une demande, relecture de la commande d'origine,
un seul orderCreate à 0 € sous intention, T47 puis T48 à l'expédition ; sans preuve du premier appel, une personne le crée dans Shopify et donne son
numéro, relu avant T47) ; sa position automatique est disponible sous trois plafonds (`docs/decisions-delegation.md`, H13, fin). Défaut : coupé.
H12 b (2026-11-20, lots A à H, `docs/decisions-delegation.md`) : annulation, changement d'adresse et renvoi sont construits comme des actions
**préparées par le service puis confirmées par une personne** dans « À confirmer » (réglage à trois positions par action dans `/reglages`, absent = coupé).
H13 a levé les fermetures de H12 b : la position automatique de chaque action est acceptée (administration, panneau, plafonds), les fiches réelles
sont préparées depuis les décisions du routeur (annulation, adresse) ou le constat d'une personne (renvoi), et la preuve du premier appel décide
seulement si le service fait l'appel lui-même ou si une personne le fait dans Shopify. Les lignes ci-dessous décrivent la politique.

| Catégorie | Lecture nécessaire | Actions de la liste fermée | Système · portée ou méthode | Politique Brow.X préalable |
| --- | --- | --- | --- | --- |
| Livraison / suivi | commande, expédition, suivi, état Futurlog, état transporteur | réponse modèle ; ticket Futurlog (enquête) ; attente suivie, relance seulement par une personne de l'équipe (H10 c, aucun bouton aujourd'hui) | Shopify `read_orders`, `read_all_orders` ; Futurlog `GetShipments`, `CreateSupportRequest`, `ReplySupportRequest` ; source transporteur (§3) ; Gmail | seuil « immobile » validé (2 jours ouvrés en route, 1 jour ouvré colisé non enlevé, Brow.X, 2026-11-10) ; « perdu » : cas humain ; « livré non reçu » : procédure reçue, `flux-livre-non-recu.md` (réclamation F3 après la fiche de validation de l'application, migration 0038, en ombre tant que `mode_flux_4` n'est pas `envoi` ; la fiche s'ouvre : le passage pose `ATTESTATION_ATTENDUE` après l'envoi de T7 (`etatDAttente`, `jobs/entree.ts`), parcours navigateur encore non fait, `VALIDATION-UI-PARCOURS`) |
| Colis perdu (issue de l'enquête) | réponse Futurlog (lue par un humain), historique client | aucune : cas humain. Quand Futurlog confirme officiellement la perte, l'équipe propose à la cliente la réexpédition ou le remboursement intégral, selon son choix (aucun modèle fourni) | commande Shopify de remplacement créée par l'équipe (§4) ; remboursement traité à la main par l'équipe | politique reçue le 2026-11-10 (Brow.X) ; reste : montant max, une fois par client, preuve |
| Produit manquant / erreur de commande (spec `flux-erreur-produit.md`) | lignes commandées, lignes expédiées (`ParcelLines` Futurlog), stock | ticket Futurlog (erreur de préparation) après validation humaine des preuves (fiche de l'application, migration 0038 ; en ombre tant que `mode_flux_3` n'est pas `envoi` ; la fiche s'ouvre : le passage pose `JUSTIFICATIFS_DEMANDES` après l'envoi de T4 (`etatDAttente`, `jobs/entree.ts`), parcours navigateur encore non fait, `VALIDATION-UI-PARCOURS`) ; remplacement par commande Shopify créée par Brow.X (pas de `BIS`, Brow.X, 2026-10-29) ; remboursement partiel par Brow.X | Futurlog `GetProductInfo`, `CreateSupportRequest`, `ReplySupportRequest` ; Shopify `read_products` | quand renvoyer, quand rembourser |
| Modification avant expédition (adresse, article) | état de la commande chez Futurlog | au-delà des 30 min de blocage Shopify, l'API Futurlog n'a **aucune méthode de modification** (doc lue le 2026-10-29) : ticket Futurlog tant que l'état est 1, sinon réponse « trop tard » ; alternative à décider : `CancelOrder` puis nouvelle commande | Futurlog `CreateSupportRequest` ; Shopify `orderUpdate` pour garder la commande à jour | politique : ticket, annulation-recréation ou refus |
| Annulation | état Futurlog | **règle de Brow.X (2026-10-29, remplace la règle des 30 min)** selon l'état Futurlog : « transmise logistique » → Brow.X annule directement, en interne ; « en préparation » ou « préparée » → ticket Futurlog d'annulation ; colis « Colisé » → trop tard. Correspondance avec `GetStates` à vérifier (§6). Le service lit l'état et oriente ; il répond au client sans promettre, et l'annulation Shopify suit l'accord de Futurlog ou l'annulation interne ; le remboursement est traité par l'équipe, jamais par le service. **Annulation trop tardive, retour demandé (F9-TICKET-RETOUR-1202, décision 28 de Simon, 2026-12-02)** : sur une annulation colisée ou en route (gardes de T13), le service prépare l'action « Demande de retour du colis à Futurlog » (geste `retour`, ticket F9 `futurlog-ticket-retour.md`, n° de commande seul, migration 0080) ; relecture avant l'appel (suivi 30, 40, 55 ou 60, commande ni annulée ni remboursée, aucun retour déjà annoncé chez Futurlog), ticket réservé avant un seul appel, issue ambiguë jamais rejouée, un seul ticket F9 par commande ; T180 (« nous avons demandé son retour ») part après le ticket créé, sous la porte du geste. Position `geste_retour` : « à confirmer » par défaut, « coupé » possible (le routeur rend alors T13), automatique réservé à Simon. Quand le relevé des retours lit le colis revenu (215 ou 300), l'équipe est prévenue une fois par retour (« Colis revenu : remboursement à décider », exception urgente) ; le remboursement reste son geste. Réponse « trop tard » : modèle T13 `client-commande-trop-avancee.fr.md`, reçu de Brow.X le 2026-11-10, **branché le 2026-11-16 (lot 5)** pour une annulation ou une modification sur une commande colisée depuis au plus 1 jour ouvré, ou en route (40, 55, 60) avec un mouvement récent daté, identité prouvée (`routage.md` §3.1, §5.3) ; un changement d'adresse ou de point relais, un colis immobile ou tout autre état reste à l'équipe ; `{numero_commande}` au format `#12345` des autres modèles. `CancelOrder` reste à tester une fois (refus attendu si l'entrepôt est MPO/MPM) | Futurlog `CreateSupportRequest`, `CancelOrder` ; Shopify `write_orders` (`orderCancel`) | T13 (« trop tard ») ; refus du colis ou retour |
| Retour / remboursement | commande, délai de rétractation, retours existants, retours reçus chez Futurlog | création du retour ; retour attendu chez Futurlog ; **remboursement : l'équipe, après réception et vérification à l'entrepôt (Brow.X, 2026-11-10), jamais le service** | Shopify `write_returns` (`returnCreate` ; `returnRefund` coupé) ; Futurlog `CreateNewExpectedReturn`, `GetReturns`, `SetParcelReturnRefundState` | politique de retour (délai, état, frais de retour, qui paie l'étiquette) |
| Facturation (facture, avoir) | commande, remboursements | modèle T14 `client-facture.fr.md` (« Vous trouverez en pièce jointe la facture… », reçu de Brow.X le 2026-11-10) : **bloqué, capacité manquante** (aucune source de facture PDF connue, §3 point 7 ; sans code depuis le lot 1 du 2026-11-16, non branché au lot 5) ; en attendant, exception. **Exception à l'exception (FACTURE-1201, décision n° 20, 2026-12-01)** : le n° de TVA seul d'une cliente est ajouté à la commande par le service (attribut `vat_number` lu par Simple Invoice, geste `tva`, T170, `docs/routage.md` §3.1 ter) ; les « modifications à l'équipe » ne valent plus pour la TVA seule, restent valables pour l'adresse de facturation, la raison sociale et le montant faux | Simple Invoice **[capacité API à vérifier]** ; un lien de facture Shopify ne colle pas au texte « en pièce jointe » | — |
| Question produit | fiche produit, FAQ, politiques | modèle T15 `client-question-produit.fr.md` (réponse d'attente : « Notre équipe reviendra vers vous », reçu de Brow.X le 2026-11-10), **branché le 2026-11-16 (lot 5)** pour une question déclarée par la catégorie « Question sur un produit » du formulaire, sans n°, signal ni famille, expéditeur authentifié, premier message du fil (`routage.md` §3.1). La demande reste à l'équipe : l'exécuteur écrit l'exception `reponse_attente_suite_equipe` avec l'envoi, et l'équipe peut répondre ensuite depuis l'application (`routage.md` §5.1, réponse d'attente). Jamais sur un message de santé (exception prioritaire, `routage.md`) | Shopify `read_products`, politiques publiques de la boutique ; app Knowledge Base **[API à vérifier]** | liste des sujets interdits (médical, allergies) ; le texte de T15 renvoie vers le blog de Brow.X |
| Produit défectueux (aucune catégorie dédiée : intention lue dans le message, souvent sous « Produit manquant ou erreur de commande » ou « Autre demande ») | commande, état Futurlog (livrée, 90), remboursements et retours | modèle T16 `client-produit-defectueux-photos.fr.md` (demande de photos, brouillon F.1 validé par G1), **branché le 2026-11-16 (lot 6)** pour un dommage visible du produit (cassé, abîmé, périmé, fuite, coulé, écrasé, endommagé ; ni « ouvert », geste de la cliente, ni un dommage de l'emballage seul ou nié, revue du lot 6) sur une commande livrée, identité prouvée, sans retour ni remboursement demandé, faits relus juste avant l'envoi (`routage.md` §3.1, §5.3). Photos conformes (défaut visible, lues par l'IA, faits relus) : une fiche de remboursement `produit_endommage` au prix de la ligne quand la commande n'a qu'un article, remboursée selon la position du remboursement (H13, 2026-11-23) ; les autres photos vont à l'équipe ; un défaut d'usage (ne tient pas, ne colle pas, ne fonctionne plus, ne prend pas, rien ne sort…), une commande non livrée, une demande de retour ou de remboursement restent à l'équipe. Jamais sur un message de santé | Shopify `read_orders` ; Futurlog `GetShipments` ; Gmail | remplacement après photos : l'équipe ; remboursement d'une commande à plusieurs articles : l'équipe |
| Partenariat / collaboration | — | modèle T18 `client-partenariat-attente.fr.md` (réponse d'attente, phrase de F.5 validée par G1), **branché le 2026-11-16 (lot 6)** pour une demande déclarée par la catégorie « Partenariat / Collaboration » du formulaire dont le message parle d'un partenariat sans autre demande (formation, tarifs, achat en gros, emploi : à l'équipe ; revue du lot 6), premier message, expéditeur authentifié, sans n° ni mot de démarchage (`routage.md` §3.1). La demande reste à l'équipe : exception `reponse_attente_suite_equipe` avec l'envoi. Un partenariat écrit par e-mail, une offre commerciale (distribution, revente, devis, agence) restent à l'équipe sans réponse automatique | Gmail | destinataire |
| Autre | — | file d'exceptions | Gmail | — |

Langues (Simon, 2026-11-10, d'après le point 11 de Brow.X) : le service comprend le français, l'anglais, l'espagnol, l'italien et
l'allemand, et répond toujours en français avec les modèles de Brow.X (pas de texte généré). Autre langue : exception. Les vetos et
signaux existent dans les cinq langues (`core/route/lexique-*.ts`) ; les preuves exigées pour agir restent françaises (`docs/routage.md`
§2 étape 1).

Identité (toutes catégories) : l'e-mail de l'expéditeur égale l'e-mail de la commande, ou le numéro de commande et le code postal
correspondent (`read_orders` suffit, données client protégées accessibles, vérifié sur #15356).
Historique client (limite « une fois par client », récidive) : étiquettes et notes posées sur les commandes par le service
(`write_orders`), sans `write_customers`.

## 3. Ce qu'aucune API actuelle ne couvre (à traiter, pas à cacher)

1. **Suivi transporteur** : Shopify n'a pas les événements et Futurlog donne un `State` et un `TrackingUrl`. Pour dire
   « disponible en point relais depuis le … » ou « immobile depuis N jours », il faut une source d'événements : API de chaque
   transporteur (Mondial Relay d'abord) ou agrégateur de suivi. À choisir (coût, couverture des six transporteurs).
   Recherche du 2026-10-28 : les API transporteurs sont liées au contrat expéditeur, probablement détenu par Futurlog (seul
   Colissimo, API La Poste Suivi v2, s'utilise sans contrat) ; Mondial Relay limite à 4 à 6 appels par colis et par jour.
   **Mise à jour du 2026-10-28 : Futurlog donne les états transporteur** (§1) ; un agrégateur n'est utile que pour l'historique
   détaillé des événements ou une date « disponible depuis » plus précise que l'intervalle d'interrogation. Option de repli :
   17TRACK. Les six transporteurs figurent dans sa liste officielle (vérifié le 2026-10-28 :
   Mondial Relay, Colis Privé, Chronopost, La Poste/Colissimo, UPS, GLS). Statut « disponible en point relais » normalisé,
   webhooks, ≈ 47 $/mois pour ≈ 2 000 suivis (prix de source secondaire, à confirmer). Pilote sur le quota gratuit
   (200 numéros) avec 20 colis réels, en n'envoyant que le n° de suivi et le code postal. À vérifier : prix officiel, DPA et
   hébergement ; à défaut de DPA, Ship24 (≈ 84 $/mois). Question à Futurlog : transmet-il les événements transporteur (webhook,
   EDI) ? Si oui, aucun agrégateur n'est nécessaire.
   **Mise à jour du 2026-12-02 (décision 46, `SUIVI-COLIS-1202`)** : deux lectures en place, sans contourner aucune protection.
   Shopify : `fulfillments.events` (statut et date seulement, jamais ville, adresse ni message ; rempli pour UPS), demandé par la seule recherche par
   n° (`connectors/shopify.ts`, fragment `SuiviExpeditions`). Colis Privé : la page publique du lien Futurlog
   (`colisprive.com/moncolis/pages/detailColis.aspx?numColis=<n°>`, `connectors/colis-prive-suivi.ts`) : GET unique, délai 8 s, agent utilisateur de
   navigateur, sans cookie ; une réponse autre que 200 ou une redirection hors du domaine est une panne comptée, jamais réessayée ; seules l'étape (liste
   fermée de `core/suivi-transporteur.ts`) et la date de chaque ligne sont gardées. Lue seulement pour un suivi, un point relais, une non-réception
   ou une réclamation ouverte, au plus 15 pages par passage (`PLAFOND_SUIVI_TRANSPORTEUR`) ; compteurs `suivi_transporteur_<source>_<issue>`.
   Aucun lecteur pour Mondial Relay, Colissimo, Chronopost, GLS ni DHL (question 24 posée à Futurlog).
2. **Étiquette de retour** : aucune méthode Futurlog ne la génère. À décider avec Brow.X : étiquette Mondial Relay prépayée,
   retour à la charge du client, ou procédure Futurlog.
3. **Facture d'avoir** (obligatoire en France après un remboursement) : vérifier que Simple Invoice la produit
   automatiquement sur un remboursement Shopify.
4. **Changement d'adresse après transmission à Futurlog** : aucune méthode ; file d'exceptions.
5. **Enquête transporteur** : uniquement par ticket Futurlog, réponse par e-mail dans la boîte SAV.
6. **`{lien_suivi}`** (T11, T12, T19) : nouvelle variable, source à identifier. `TrackingUrl` de `GetShipments` est un candidat à vérifier (page
   publique du transporteur ; lien de retrait pour un point relais), pas une source arrêtée ; regex à figer.
7. **Facture PDF** (T14) : aucune source de facture à joindre n'est connue. Simple Invoice (§1) est à sonder ; l'envoi d'une pièce jointe
   par Gmail est une capacité à ajouter. Sans elle, T14 reste bloqué.
8. **Preuve de livraison du ticket F3** (date de livraison, « avec ou sans signature » : un oui ou non tiré du libellé de l'événement
   final, pas l'image de la signature). L'API ne la donne pas. Elle bloque le flux 4 sans humain et le ticket Mondial Relay du point 10.
   **Voie 1, à demander à l'appel** (`propositions-brow-x.md` E, question 2) : Futurlog, expéditeur sous contrat, retrouve lui-même la
   preuve ; le ticket part alors sans ces deux champs et rien n'est à construire. **Voie 2, seulement si Futurlog refuse** (direction de
   Simon, 2026-11-10) : un lecteur du `TrackingUrl` de `GetShipments`, qui sert aussi à R14 b (`routage.md` §10 question 26).
   - Outil : Playwright sans affichage, analyseur fixe par transporteur, dans cet ordre : l'appel JSON de la page de suivi s'il existe,
     sinon la page rendue lue par sélecteurs et expressions versionnés, sinon humain. Ni Remote Control (outil de Claude Code, pas de
     production) ni computer use comme lecteur principal (lent, non déterministe, page externe = injection possible). Claude seulement
     en second lecteur : capture d'écran, aucun outil, sortie fermée (une date, une valeur d'une liste fermée) ; utile seulement si
     l'analyseur et lui doivent concorder, comme A et B.
   - Contrôles, tous en code ; une valeur n'entre au ticket que s'ils passent tous : n° lu sur la page = `TrackingNumber` ; événement
     final dans une liste fermée de libellés par transporteur (inconnu : humain) ; date après la `ShippingDate`, avant notre premier
     relevé de l'état 90 et dans l'écart de nos interrogations ; accord de l'analyseur et du second lecteur ; capture et hash de la page
     au journal (capture jointe au ticket si les 3 fichiers le permettent).
   - Erreurs : délai ou page muette, 2 réessais puis exception (A) ; page changée, analyseur en échec, exception et alerte, aucune
     action sur une lecture partielle (C15) ; captcha ou blocage anti-robot, arrêt et exception, jamais de contournement ; Mondial Relay
     4 à 6 appels par colis et par jour ; pannes répétées chez un transporteur, disjoncteur par transporteur (§8.4 du routage).
   - « 100 % » veut dire : jamais une valeur fausse dans le ticket. Pas : toujours trouvée.
   - Avant de construire : (1) conditions d'utilisation des sites de suivi (lecture automatisée peut-être interdite, Mondial Relay
     d'abord) ; (2) sonde en lecture seule sur ≈ 20 colis réels (Mondial Relay, Colis Privé, Chronopost, UPS, Colissimo) : date et
     libellé lisibles et stables, par transporteur ? Les pages peuvent montrer la ville ou le nom : script local, sortie anonymisée.

### 3 bis. Réponses d'information (H12 c et d, lot K, 2026-11-19)

Les questions sur un produit ou sur la boutique (contenu d'un kit, mode d'emploi, boutique physique) n'ont pas de modèle Brow.X. Lectures nouvelles :
fiches produit Shopify (`products`, lecture seule, portée `read_products` déjà accordée, `connectors/shopify-fiches.ts`) et recherche web faite à
l'avance sur les seuls domaines permis (`CONNAISSANCE_DOMAINES`, décision 3, non fixée). Aucune écriture externe. Le texte rédigé à partir de
ces informations n'est montré qu'à l'équipe et ne part qu'après son clic (position « à confirmer » de `geste_reponse_base`). Position
automatique (H13, fin, réglée par l'administration derrière un panneau) : au passage, une réponse tirée de la base remplace T15 pour une première
question produit sans ticket, dans les plafonds réglables (par passage, par jour, propre à l'automatique) et le plafond de coût de l'IA ; relue
juste avant l'envoi, sinon annulée avec une exception ; jamais T15 et elle sur le même message (`docs/decisions-delegation.md`, « H13, fin »).
Aucune écriture externe autre que l'envoi Gmail déjà accordé. Détails : `docs/agent-ia.md`, brique 5.
Après la revue adverse : ce texte ne promet ni durée d'envoi ou de disponibilité, ni garantie, échange, renvoi ou gratuité, ni affirmation de santé ;
une question de santé, un âge ou un litige va toujours à l'équipe, même quand une réponse était déjà prête.

## 4. Règles d'écriture

- **Réexpédition** : réponse de Brow.X (2026-10-29, erreur de produit) : Brow.X crée la commande de remplacement dans Shopify,
  transmise à Futurlog par Primiweb ; le service crée ce renvoi à 0 € selon la position du renvoi dans Réglages, à partir du constat d'une personne (H13) ; sans la preuve du premier appel, une personne le crée dans Shopify. Jamais en plus une commande `BIS` chez Futurlog
  (double envoi). Même règle pour le litige « livré non reçu » accepté (Simon, 2026-10-29). Les commandes `BIS` observées (§1) sont l'ancienne pratique.
- **Actions préparées (H12 b)** : `orderCancel` sans `refundMethod` et `orderCreate` à 0 € sont codés (`connectors/shopify-ecriture.ts`), jamais
  appelés par un test ni un script ; H13 (2026-11-20) : plus aucune fermeture en dur, chaque appel dépend de la position réglée dans `/reglages` et de sa
  preuve du premier appel (réglage d'administration posé par Simon seul après avoir relu le premier appel réel ; sans elle, une personne fait l'étape
  dans Shopify). Le premier appel réel de chaque mutation reste une décision de Simon.
  Chaque action passe par une fiche « À confirmer » : le clic n'est permis que si la réponse qu'il fera partir peut partir à cet instant (position
  « À confirmer », pas de pause, envois depuis l'application ouverts) ; sinon rien n'est écrit. L'application n'appelle ni Shopify ni Futurlog :
  elle écrit le clic, puis le passage relit tout et agit.
- **Remboursement** (H13, Simon, 2026-11-20, remplace « le service ne rembourse jamais » du 2026-11-10) : par défaut, validé par une personne
  qui rembourse dans Shopify. `refundCreate` est codé pour les fiches d'une règle exécutable (`core/remboursement.ts` `REGLES_EXECUTABLES`, 2026-11-23 : annulation avant
  expédition ; produit endommagé d'une commande à un seul article, au prix de la ligne recalculé depuis Shopify juste avant l'appel, sous le
  périmètre `fiches_a_montant`), sous la porte de la position
  `geste_remboursement` (« à confirmer » : après « Je valide » ; « automatique » : borné par un plafond par remboursement et par jour, jamais deux fois),
  avec la preuve `preuve_refundcreate` et une version d'API Shopify d'au moins 2026-01 ; la fiche dit qui rembourse.
- Les mutations s'essaient d'abord sur une boutique de développement de l'organisation Brow.X (Dev Dashboard, « Create a
  store »), jamais sur la boutique réelle. Vérifier au même endroit que `orderCreate` accepte le jeton `client_credentials`
  (la doc parle de jetons « offline »).
- Droits accordés ≠ actions actives : chaque action a une position réglée dans `/reglages` (coupé, à confirmer, automatique ; H13), coupée par
  défaut sauf l'annulation, le remboursement, le n° de TVA et la demande de retour du colis (« à confirmer »).

## 5. Portées Shopify de l'app « Brow.X SAV »

**Accordées le 2026-10-28 (version `sav-complet-v3`, contrôlées dans la réponse de jeton)** : `write_orders`, `read_all_orders`,
`write_returns`, `write_order_edits`, `read_customers`, `read_products`, `read_inventory`, `read_locations`, `read_fulfillments`,
`read_merchant_managed_fulfillment_orders`, `read_third_party_fulfillment_orders`. Relecture de #15356 après approbation : e-mail
et code postal toujours présents, nombre de commandes du client lisible, commandes de plus de 60 jours visibles.
`read_legal_policies` a été retirée : son approbation exige la permission « Policies » du compte staff, absente ; les politiques
se lisent sur les pages publiques de la boutique (`/policies/refund-policy`, etc.).
Expéditions : service « Manual », lieu « Brow.x Professionnel » (Primiweb passe par la gestion marchande, pas par un service
d'expédition tiers) ; une commande de remplacement sera donc affectée à ce lieu.

| Portée | Pourquoi |
| --- | --- |
| `write_orders` (inclut la lecture) | annulation, remplacement, étiquettes et notes (remboursement : seulement les règles exécutables, selon sa position, H13) |
| `read_all_orders` | réclamations sur des commandes de plus de 60 jours ; sans validation pour une app d'organisation marchande ; indispensable à l'agrégat des ventes (sans elle, Shopify omet en silence les commandes de plus de 60 jours) |
| `read_orders` (comprise dans `write_orders`) | lecture des commandes pour l'agrégat quotidien des ventes (`jobs/ventes.ts`, `jobs/ventes-histo.ts`, `jobs/ventes-actualiser.ts`), lecture seule. Champs lus (0035) : `id`, `name` (haché avant écriture), `createdAt`, `cancelledAt`, `taxesIncluded`, `customer { id }` seul (haché avant écriture, aucun autre champ client), totaux, remises, port, taxe, remboursé ; lignes : `title`, `quantity`, `currentQuantity`, `product { id }`, `variant { id }`, `discountedTotalSet`. Comptes seuls : `ordersCount` (contrôle `--verifier`), `abandonedCheckoutsCount` (jamais la liste des paniers). **Détail par commande** : variable `VENTES_DETAIL`, seule la valeur exacte `oui` autorise l'écriture des commandes et des lignes (`customer { id }` n'est haché et écrit que dans ce cas) ; état actuel : ouvert depuis le 2026-12-04, sur décision de Simon après l'accord de Brow.X (sans la variable : agrégats du jour et du produit seuls) |
| `read_reports` | **non retenue** : ShopifyQL n'est pas utilisé pour les ventes (agrégat calculé depuis les commandes) |
| `write_returns` | création des retours (le remboursement d'un retour est traité par l'équipe) |
| `write_order_edits` | correction d'une erreur avant expédition |
| `read_customers` | historique d'un client sur plusieurs commandes |
| `read_products`, `read_inventory`, `read_locations` | stock avant réexpédition, réponses produit ; catalogue de Mes chiffres (`jobs/ventes-catalogue.ts`, au plus une fois par 24 h) : variante, `inventoryQuantity`, produit (`id`, `title`, `status`, `createdAt`), `inventoryItem { tracked unitCost }` (coût d'achat d'aujourd'hui) |
| `read_fulfillments` | service d'expédition (Primiweb, Futurlog) d'une commande |
| `read_merchant_managed_fulfillment_orders`, `read_third_party_fulfillment_orders` | état « en attente », « en cours » chez le prestataire ; marquées « validation requise » : vérifier qu'elles sont accordées |

**Lectures du service SAV ajoutées le 2026-11-19 (lot D, aucune portée nouvelle : `read_orders` comprise dans `write_orders`, `read_all_orders` pour les commandes de plus de 60 jours, toutes deux accordées).**
Version d'API : 2026-01, champs vérifiés sur la référence Admin GraphQL de shopify.dev (objet `Order` et ses types). Prouvés sur fixtures
anonymes seulement ; la sonde sur la vraie boutique reste à faire (`tasks/todo.md`, `LOT-D-SONDE-REELLE`).

| Champ | Lu où | Source documentaire (shopify.dev, 2026-01) |
| --- | --- | --- |
| `displayFinancialStatus` | fragment du passage (`CHAMPS`) et lecture des montants | `Order.displayFinancialStatus`, enum `OrderDisplayFinancialStatus` (nullable) |
| `shippingAddress.countryCodeV2` | fragment du passage | `MailingAddress.countryCodeV2`, `CountryCode` (nullable) |
| `shippingLines.title` | fragment du passage, 5 lignes au plus, troncature lue (`pageInfo.hasNextPage`) | `ShippingLine.title` |
| `refunds.createdAt` | fragment du passage, 5 au plus (5 lus : illisible) | `Refund.createdAt` (nullable) |
| `lineItems.title` | fragment du passage | `LineItem.title`, titre du produit à la création de la commande |
| `totalPriceSet`, `subtotalPriceSet`, `totalDiscountsSet`, `totalTaxSet`, `totalRefundedSet`, `currencyCode`, `taxesIncluded` | lecture des montants (`REQUETE_MONTANTS`) | `Order` (`currentTotalPriceSet` n'est pas lu : il retire les retours, le total payé est `totalPriceSet`) |
| `shippingLines.discountedPriceSet` | lecture des montants | `ShippingLine.discountedPriceSet`, après remises (remises de panier comprises depuis 2024-07) |
| `refunds.totalRefundedSet` | lecture des montants | `Refund.totalRefundedSet` |
| `lineItems.discountedTotalSet(withCodeDiscounts: true)` | lecture des montants | `LineItem.discountedTotalSet` (sans l'argument, les remises par code sont exclues ; l'argument est figé par un test) |
| `presentmentCurrencyCode` | lecture des montants (revue adverse du lot D) | `Order.presentmentCurrencyCode`, `CurrencyCode!`, « devise utilisée par la cliente », peut différer de la devise de la boutique |

Coût calculé (scalaire 0, objet 1, connexion 2 + `first` × nœud) : `REQUETE_MONTANTS` 587 points pour trois commandes, sous les 1000
d'une requête ; le fragment du passage passe à 245 points (`REQUETE_PAR_NOM`) et 407 (`REQUETE_DU_CLIENT`), recalculés par
`connectors/shopify-montants.test.ts`. Appels : aucun de plus au passage (mêmes requêtes, fragment étendu) ; l'ombre lit les montants
d'au plus 10 commandes par exécution ; « Je valide » et « Je l'ai fait dans Shopify » en lisent une chacun. Un montant ferme n'est
proposé que si la cliente a payé en euros (`presentmentCurrencyCode`, sinon `devise_paiement` : `shopMoney` reste toujours en devise de
boutique, il ne dit rien d'un paiement en francs suisses), devise de boutique et de chaque `shopMoney` en euros, sous-total + port (+ taxe hors prix) = total au centime, lignes ≥ sous-total avec un écart
au plus égal aux remises, remboursé ≤ total, somme des remboursements = remboursé, et commande payée ; sinon « à fixer par vous »
avec l'écart nommé (`core/remboursement.ts` `incoherenceDe`).

Futurlog : tous les champs documentés de `GetShipments` sont déjà décodés (`connectors/futurlog.ts`) ; aucun champ daté d'historique
d'états n'y existe. L'historique viendra de nos passages (`FUTURLOG-HISTORIQUE-ETATS`) ; `GetReturns` est lu en lecture seule depuis le 2026-12-02 (`connectors/futurlog.ts` `lireRetours`, relevé du passage pour l'écran « Colis revenus », STOCKS-RETOURS-1202), sans encore servir au routage (T42, T45, T55), et `GetStocks` aussi (`connectors/futurlog-stocks.ts`, écran « Stocks »). Le code d'entrepôt Futurlog est le SKU des variantes Shopify (mesuré le 2026-12-02 : 682 des 702 SKU de variantes actives se retrouvent parmi les 843 codes, majuscules et espaces retirés ; le code-barres n'apporte rien de plus ; 1 SKU en double) : le passage relit les variantes (`connectors/shopify-variantes.ts`, lecture seule, `read_products`, aucun prix ni stock ni donnée de cliente) dans la table `variantes_shopify` (migration 0081, remplacée en entier à chaque lecture complète, doublon : variante d'un produit actif), sous le réglage `connaissance_fiches_actives` (coupé par défaut), pour nommer les produits de l'écran « Stocks » (NOMS-PRODUITS-SKU-1202). Le routeur n'en lit rien : T38 reste `inactif_champ_non_lu`.

`write_draft_orders` : demandée le 2026-12-28 par Brow.X (brouillon de renvoi, RENVOI-ARTICLES-1228), accordée le même jour (version `sav-complet-v4`) ; retirée, l’application le dit et rien n’est créé.

Exclues tant qu'aucune politique ne les demande : `write_customers`, `write_discounts` (code de geste
commercial), `write_gift_cards` et transactions de crédit en boutique (avoir en bon d'achat), `write_products`,
`write_inventory`, `write_shipping`, portées « marketplace ». Ajouter une portée = publier une nouvelle version et réapprouver
l'installation.

## 6. Futurlog : droits à demander

Les méthodes d'écriture sont désactivées par défaut (« No user permission is granted by default »). À demander à Futurlog pour
l'utilisateur de l'API : `CreateSupportRequest`, `ReplySupportRequest`, `CancelOrder`, `CreateNewExpectedReturn`,
`SetParcelReturnRefundState`, et la lecture (`GetShipments`, `GetReturns`, `GetStocks`, `CheckStocks`, `GetOrderErrors`).
Utilisateur API : depuis le 2026-10-30, `.env` utilise le compte de la boîte SAV (`info@browxprofessionnel.com`, avec sa propre clé). Du 2026-10-30 au 2026-11-05, `GetStates`, `GetCarriers`, `GetOrderErrors`, `CreateSupportRequest`, `ReplySupportRequest`, `CancelOrder`, `CreateNewExpectedReturn` et `SetParcelReturnRefundState` répondaient `E_METHOD_NOT_ALLOWED`. **Mesure du 2026-11-06 à 10 h 37 : toutes les méthodes passent le contrôle de droit**, avec les mêmes réponses que le compte de Myriam (tableau ci-dessous) : `GetStates` 10 états, `GetCarriers` 30 transporteurs, `GetOrderErrors` 0, `CreateSupportRequest` (corps vide) `E_INVALID_SUPPORT_REQUEST`, donc aucun ticket créé. **Preuve du 2026-11-13 (lecture seule, sortie masquée)** : le ticket de test 106613, créé par l'API le 2026-11-10 avec le compte de la boîte SAV, a produit deux e-mails dans `info@` (accusé de réception, mise à jour). Expéditeur `futurlog.zendesk.com` (outil Zendesk de Futurlog), DKIM, SPF et DMARC `pass`, objet « [Futurlog] Sujet : … », n° de ticket dans le corps (« (106613) », « n° #106613 »). Les réponses aux tickets ouverts par le service arrivent donc dans la boîte SAV et peuvent être rattachées au dossier par le n° de ticket. Les tickets ouverts par l'équipe sur le portail répondent toujours à l'adresse de leur auteur.
Environnement de test Futurlog (doc) : login suivi de `-test` et **clé différente de la production**. `FUTURLOG_LOGIN_TEST` est dans `.env`, mais la clé de production y est refusée (`E_UNKNOWN_USER_OR_KEY`) : clé de test à demander.
Ancien utilisateur : `myriam.bendjillali` (marqué « Utilise les webservices » dans MyFuturLog) ; le tableau ci-dessous mesure ce compte.
Droits mesurés le 2026-10-29 en production, après ouverture par Futurlog (écritures testées avec des identifiants inexistants, donc
sans effet) : **toutes les méthodes passent le contrôle de droit** (plus aucun `E_METHOD_NOT_ALLOWED`).

| Méthode | Résultat | Lecture |
| --- | --- | --- |
| `GetStates`, `GetCarriers`, `GetOrderErrors`, `GetShipments`, `GetReturns`, `GetStocks` | données renvoyées | autorisées |
| `CheckStocks`, `GetProductInfo` | `E_UNKNOWN_PRODUCT_CODE` | autorisées (erreur métier attendue) |
| `ReplySupportRequest` | `E_UNKNOWN_SUPPORT_REQUEST` | autorisée |
| `CancelOrder` | `E_NO_ORDER` | autorisée |
| `SetParcelReturnRefundState` | `E_UNKNOWN_PARCEL_RETURN` | autorisée |
| `CreateNewExpectedReturn`, `CreateNewOrder` | `E_UNKNOWN_ERROR` sur une donnée invalide | droit passé ; comportement réel à confirmer par un premier appel valide |
| `CreateSupportRequest` puis `ReplySupportRequest` | ticket de test n° 105169 créé le 2026-10-29 (accord de Simon), réponse ajoutée | **confirmées** : ticket et réponse visibles dans MyFuturLog > Service client, statut « En cours », catégorie « Autres » |

Échelle des **colis** (`Parcels[].StateCode`, relevé `GetShipments` du 2026-11-10 sur 60 jours, 3 346 commandes) : 35 Colisé (70),
40 Expédiée (22), 50 Prise en charge par le transporteur (73), 55 (2), 60 (113), 70 (76), 90 (2 960), 0 sans libellé (2). Elle
diffère de celle des commandes : `jobs/entree.ts` (`ETAT_DU_COLIS`) lit 35 comme 30 et 50 comme 55 (sens prudent, décision prise
seul le 2026-11-10, à confirmer par Simon) ; tout autre code sort en C15. Sans cette table, une commande « Préparée » sortait
toujours en `state_code_inconnu` et la ligne A2 (T1) était inatteignable. L'observation (`immobileJO`) garde le code brut.
Référence `GetStates` : 1 Reçue informatiquement, 25 En préparation, 30 Préparée, 40 Expédiée, 55 En acheminement, 60 En cours de
livraison, 70 Disponible au point de retrait, 80 En dédouanement, 90 Livrée, 6 Annulée. `GetCarriers` : 30 codes, dont MRE Mondial
Relay, CPS/CPA Colis Privé sans/avec signature, CHR/C2S/CHS Chronopost, COL/CEX/CAC Colissimo, UPS, GLD GLS, DHL, DPC/DPD.
Le code transporteur d'un colis (`MRE_24R`, `CPR_72A`…) combine ce code et un service.
Lien de suivi (`Parcels[].TrackingUrl`, sonde du 2026-11-15 sur 60 jours, 3 460 expéditions, 3 366 colis) : présent pour 3 364 colis,
absent pour 2 (transporteur `ENL`) ; le n° de suivi (`TrackingNumber`) figure dans le lien pour les 3 364. Sept domaines seulement :
`www.mondialrelay.com` (2 144, en http), `colisprive.com` (350), `wwwapps.ups.com` (329, en http), `www.chronopost.fr` (251, en http),
`www.laposte.fr` (192), `gls-group.eu` (53), `www.dhl.com` (45). Shopify donne aussi `www.colisprive.com` et `www.mondialrelay.fr` (lus le 2026-12-23) : ajoutés à la liste. Source de `{lien_suivi}` (T11, T12, T19) : ce lien, accepté seulement si son
domaine est dans cette liste fermée et s'il contient le n° de suivi du colis (question 37, tranchée le 2026-11-15, à confirmer par Brow.X).
Bordereau : aucune source (Lot A, 2026-11-15). Aucune méthode Futurlog ni aucun champ Shopify lu par le service ne donne une étiquette ou un bordereau d'expédition en document ; dans les documents de Brow.X, « le bordereau » désigne le n° de suivi du colis (`flux-ou-est-mon-colis.md`), affiché sur la fiche commande avec le lien de suivi Shopify (`trackingInfo.url`, accepté par la liste fermée de domaines de `core/route/lien-suivi.ts`). Le lien `Parcels[].TrackingUrl` de Futurlog existe mais n'est pas gardé en base.
Fiche commande (Lot A) : adresse de livraison, point relais (reconnu au titre ou au code du mode de livraison, ou à un attribut de commande ; la société de l'adresse seule ne décide jamais, ni une consigne de livraison), facturation si elle diffère, e-mail, téléphone et suivi des expéditions sont lus en direct dans Shopify (`livraisonDeCommande`, champs de la documentation 2026-01, pas encore vérifiés par un appel réel) et jamais gardés. Futurlog : transporteur en clair pour tous les codes de `GetCarriers` ci-dessus, `ENL` = enlèvement à l'entrepôt, sans suivi.
États commande/colis relevés : 90/90 (3 059), 70/70 (123), 60/60 (87), 55/50 (37), 60/50 (20), 40/40 (11), 55/55 (8), 80/80 (3, en dédouanement).
Ni `GetShipments` ni Shopify ne donnent la signature à la livraison ; la date de livraison n'est dans Shopify (`deliveredAt`) que
pour UPS (mesure du 2026-10-29, `flux-livre-non-recu.md` §2 ; confirmée le 2026-11-22 : 8 expéditions UPS datées parmi 45 commandes livrées relevées, aucune pour Mondial Relay, Colis Privé, Chronopost, Colissimo ni GLS). Le service borne donc la livraison par ses propres observations (`observations_colis.etat_avant_vu_le`, `docs/decisions-delegation.md`). Shopify nomme DHL « TRANSPORT » : le transporteur se lit dans Futurlog.
Annulation (Brow.X, 2026-10-29, remplace la règle des 30 min) : « transmise logistique » → annulation directe par Brow.X ; « en préparation » ou « préparée » → ticket Futurlog ; « Colisé » → trop tard. Correspondance supposée avec `GetStates` : « transmise logistique » = 1 Reçue informatiquement, « en préparation » = 25, « préparée » = 30 sans colis « Colisé », « Colisé » = colis colisé avec n° de suivi. Or les 54 commandes « Préparée » mesurées le 2026-10-29 avaient toutes un colis « Colisé » : l'état « préparée » sans colisage est peut-être invisible dans l'API, à mesurer avant de coder la règle. La doc de `CancelOrder` accepte une commande pas encore « en préparation », sauf sur un entrepôt MPO ou MPM où seule Futurlog annule une commande transmise : c'est probablement le cas de BRW, à confirmer par un premier appel réel. Aucune méthode ne modifie une commande intégrée. Préparation des commandes de 21 h la veille à 15 h environ (Brow.X, 2026-10-29) ; enlèvement après 16 h.
`GetShipments` renvoie tantôt un tableau, tantôt `{ Data, LogId }` (observé le 2026-10-29 sur 3 puis 30 jours) : le connecteur accepte les deux. État commande « Préparée » = colis « Colisé » dans MyFuturLog : n° de suivi déjà présent, `ShippingDate` vide jusqu'à l'enlèvement ; aucune date de passage à l'état n'est fournie.
`E_UNKNOWN_ERROR` est la réponse aux données invalides sur certaines écritures : le service doit valider ses propres entrées avant
l'appel et journaliser le `LogId`.

Les messages envoyés par l'API sont signés de l'e-mail de l'utilisateur API : avec l'ancien compte (`browxgroup@gmail.com`), les réponses de Futurlog
partaient vers cette adresse (aucune notification du ticket 105169 dans `info@`) ; avec le compte de la boîte SAV (depuis le 2026-10-30), elles arrivent dans `info@` (preuve du 2026-11-13 ci-dessus). Pour que le service voie
les réponses (suivi de l'attente, issue de l'enquête), **il faut un utilisateur API dédié dont l'e-mail est la boîte SAV** (`info@` ou une
adresse dédiée), avec les mêmes droits ; à défaut, une règle de transfert depuis `browxgroup@gmail.com`, plus fragile.
MyFuturLog affiche le statut des tickets (Ouvert, En attente d'une réponse, Résolu, Fermé) mais l'API ne le lit pas : vérifié sur le
texte intégral de la doc le 2026-10-29 (38 méthodes, dont 2 pour le support : `CreateSupportRequest`, `ReplySupportRequest` ; aucune
lecture de ticket, aucun webhook). Règles de la doc utiles au service : une réponse rouvre un ticket « Résolu » ; une réponse à un
ticket « Fermé » est refusée par un code d'erreur ; aucune protection contre les doublons (deux appels créent deux tickets) : la clé
unique d'intention d'écriture du journal est obligatoire avant chaque création.
Tickets SAV réels visibles le 2026-10-29 : « Où est le colis ? », « Commande toujours pas envoyée », « Annuler commande urgent »,
« Changer e-mail adresse », « Contacter UPS », avec le n° de commande en référence liée (catégorie « Commandes »).
**Pièces jointes d'un ticket (point 4, Brow.X, 2026-11-10)** : `CreateSupportRequest` et `ReplySupportRequest` acceptent `Attachments` (10 fichiers de 10 Mo, 50 Mo en tout : documentation relue le 2026-12-25).
Brow.X avait accepté que le service joigne les pièces du client au ticket sans les ouvrir : personne ne les lisait, ni l'IA. **Remplacé le 2026-11-15** (consigne de Brow.X, transmise par Simon le 2026-11-15) : l'IA lit les pièces que le flux demande, pièce d'identité comprise, pour vérifier leur présence et leur conformité à la demande, puis elles sont jointes comme preuve au ticket ; une pièce non demandée est lue aussi depuis le 2026-11-16 (décisions G4 et G6), avec une consigne neutre, seulement quand le texte mène à une réponse type de la liste fermée, et ne décide jamais seule (`docs/routage.md` R2.2 (3 quater)). Le format d'envoi
n'a pas été testé (ticket de test à autoriser par Simon, action par action). `ReplySupportRequest` n'en accepte pas. L'API ne lit pas les
tickets : toute réponse de Futurlog est lue par un humain, et des documents jugés incomplets mènent à une intervention humaine.
