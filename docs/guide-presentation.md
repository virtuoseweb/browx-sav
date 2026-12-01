# Guide de présentation · réunion Brow.X

Pour Simon, réunion de suivi du 30 novembre 2026. Deux parties : valider la V1 (les quatre flux du cadrage), puis ouvrir la discussion sur ce qui
est hors cadrage. Les chiffres viennent de `docs/preuves/` ; les prix et les gains de temps restent à poser par Simon (repérés « à chiffrer »).

## Avant la réunion (10 minutes)

1. Lancer `./start-demo.sh` à la racine du dépôt, attendre « Démonstration prête », se connecter avec le compte Google d'administration.
2. Vérifier que les étiquettes sont visibles : vert « Opérationnel · inclus V1 » sur les quatre flux, violet « Bêta · proposition » sur le reste.
3. Ouvrir à l'avance, dans des onglets : Aujourd'hui, Demandes, une demande de chaque flux si la base en porte une, Clientes, Preuves.
4. Attention au partage d'écran : la base est réelle, des noms et adresses de clientes sont à l'écran. Partager l'onglet, pas le bureau.
5. Le service est en ombre : il lit, trie et prépare, rien ne part. Le dire dès le début pour éviter toute confusion.

## Partie 1 · validation de la V1 (25 minutes)

### 1. Rappel du cadrage (2 minutes)

Quatre demandes répétitives que l'équipe traitait à la main, chacune décrite par Brow.X (vidéos et e-mails des 19 et 20 octobre) :
où est mon colis, rétractation avec retour, erreur de produit, colis indiqué livré mais non reçu.
Promesse : le service répond avec les mots de l'équipe, vérifie les faits avant de répondre, et passe la main dès qu'il doute.

### 2. Tour de l'application (5 minutes)

| Écran | Ce qu'on montre | Phrase à dire |
| --- | --- | --- |
| Aujourd'hui | ce que le service a fait, ce qui attend l'équipe | « Vous ouvrez cette page le matin, elle dit où regarder. » |
| Demandes | la liste, l'étiquette verte sur les quatre flux | « Chaque demande porte son flux et son état. » |
| Une demande | le message, la commande, le suivi, la réponse préparée | « Tout ce que Myriam ouvrait dans trois outils est sur une page. » |
| Réglages | un interrupteur par flux, l'arrêt général | « Vous ouvrez un flux quand vous le décidez, et vous coupez tout en un geste. » |

### 3. Les quatre flux, un par un (12 minutes)

Pour chacun : la demande type, ce que le service lit, ce qu'il décide, ce qu'il répond, ce qui part à l'équipe.

**Flux 1 · Où est mon colis**
- Colis colisé, pas encore enlevé, pas d'e-mail de suivi : vérification de l'état « colisé » et du bordereau chez Futurlog, réponse « votre commande
  a été colisée… », aucun ticket. Jamais envoyé un jour sans enlèvement.
- Colis immobile (2 jours ouvrés en route, 1 jour ouvré colisé non enlevé) : ticket Futurlog « n° - Où est le colis ? » avec demande de réclamation,
  numéro de commande et numéro de suivi ; réponse « réclamation en cours » ; le service suit la réponse de Futurlog.
- À l'équipe : commande introuvable, identité non confirmée, ticket déjà ouvert, transporteur inconnu.

**Flux 2 · Rétractation avec retour**
- Réponse de Brow.X telle quelle : délai de 14 jours, lien du portail de retour, frais (5,99 € France, 7,99 € Union européenne, 25 € hors Union).
- Prénom et numéro de commande repris quand ils sont sûrs.
- À l'équipe : produit défectueux, erreur de préparation, retour déjà posté, portail en échec. Aucun remboursement automatique.

**Flux 3 · Erreur de produit**
- Demande des justificatifs en une fois (photos du colis, de l'étiquette, du produit, du code-barres, attestation de non-détention), sans redemander
  ce qui est déjà reçu.
- Dossier complet : réclamation chez Futurlog avec référence et quantités, puis information de la cliente.
- La réexpédition ou le remboursement ne sont annoncés qu'une fois validés par une personne.

**Flux 4 · Indiqué livré, non reçu**
- Numéro absent : demande du numéro. Statut « livré » vérifié : vérifications à faire par la cliente et attestation du bon transporteur
  (GLS, DPD, générique pour tous les autres, Mondial Relay compris : décision de Brow.X du 30 novembre).
- Pièces reçues : ticket Futurlog, suivi, puis proposition (réexpédition ou remboursement) après validation de Brow.X.
- À l'équipe : transporteur inconnu ou plusieurs transporteurs, colis dont les états sont mêlés, refus du transporteur (Mondial Relay, DPD, plusieurs colis livrés d'un même transporteur et demande de remboursement suivent la procédure depuis le 30 novembre ; le remboursement reste validé par une personne).

### 4. Les garde-fous (3 minutes)

- Les textes sont ceux de Brow.X ; le service ne promet jamais de date.
- Jamais deux réponses à la même demande, jamais de réponse à un automate.
- Remboursement et réexpédition : toujours une personne.
- Interrupteur général, journal de tout ce qui est fait, file d'exceptions avec notification.

### 5. Les preuves (3 minutes), écran « Preuves »

- Les quatre flux joués avec les vrais modèles sur 43 scénarios : 43 sur 43 au réglage actuel (`docs/preuves/validation-flux-2026-11-29.json`).
  Dire ce que c'est : des scénarios écrits d'après les procédures, pas des messages réels.
  La demande du n° de commande du flux 4 (4 scénarios de plus) concorde aussi depuis la correction du 30 novembre.
- 178 scénarios en tout, dont 110 qui doivent partir à l'équipe : 177 concordent. Le seul écart va vers l'équipe : une demande de partenariat
  rangée sous « Question sur un produit », que le service laisse à une personne (règle gardée).
- Suite de tests du dépôt : 5 508 tests verts côté service, 2 098 côté application.
- Coût d'IA du tri : environ 0,05 $ pour 178 messages.

### 6. Ce qui reste pour ouvrir (question à poser)

Le service tourne en ombre. Pour ouvrir un flux : une décision de Brow.X, flux par flux, et quelques jours d'ombre relus ensemble.
Question à poser : « Par quel flux voulez-vous commencer, et qui relit les premières réponses ? »
Recommandation : commencer par la rétractation (une réponse, aucun ticket, aucun argent), puis le colis colisé non enlevé.

## Partie 2 · évolutions hors cadrage (20 minutes)

### Transition

« Les quatre flux couvrent ce que vous m'avez décrit. En construisant, le service a aussi lu tout le reste de la boîte. Voici ce qu'il a vu. »

### La mesure (écran « Preuves », bloc du rejeu)

167 conversations réelles rejouées, dont 113 hors des quatre flux : questions sur un produit, facture, partenariat, formation, annulation,
modification d'adresse. Répartition des 130 mesurées : 13 où le service répond comme l'équipe, 26 où il répond presque (à personnaliser),
11 en désaccord, le reste non mesurable ou mis de côté. Dire clairement : ce n'est pas prêt, c'est le potentiel et le travail restant.

### Les modules (étiquette violette)

| Module | Ce qu'il apporte | État |
| --- | --- | --- |
| Clientes (carnet et fiche) | une cliente, ses commandes Shopify, tous ses dossiers sur une page | utilisable, à éprouver avec l'équipe |
| Ce que le service sait | fiches produits et règles, modifiables par l'équipe | 508 fiches, à relire par Brow.X |
| Réponses hors flux | réponses par modèle aux demandes hors cadrage | en ombre, mesure insuffisante |
| Mes chiffres | ventes, volumes de demandes, délais | utilisable |
| Campagnes SAV | relances groupées décidées par l'équipe | construit, fermé |
| E-mails clientes | envois marketing avec désinscription | construit, fermé |

### Valeur (à chiffrer avec Brow.X, aucun chiffre inventé)

- Temps par demande hors flux aujourd'hui : à demander à Myriam et Cindy.
- Volume mensuel hors flux : à lire ensemble dans l'écran Mes chiffres.
- Gain attendu = volume × temps × part que le service saurait traiter après mesure.

### Formes d'offre (prix à poser par Simon)

1. Forfait par module, livré et mesuré : à chiffrer.
2. Abonnement mensuel : exploitation, suivi des mesures, plafond d'IA inclus : à chiffrer.
3. Lot « hors flux » au résultat : payé à la part de demandes réellement traitées seules après mesure : à chiffrer.

### Objections attendues

| Objection | Réponse |
| --- | --- |
| « Et si le service se trompe ? » | Il n'envoie que des textes de Brow.X, vérifie les faits avant, et passe à l'équipe au moindre doute. Chaque flux s'ouvre après une période d'ombre relue. |
| « Combien coûte l'IA ? » | Le tri coûte quelques centimes par jour ; un plafond mensuel coupe les appels s'il est atteint. |
| « Et les données de nos clientes ? » | Aucune adresse gardée en base, accès propres à Brow.X, registre dans `docs/rgpd`. |
| « Et si vous n'êtes plus là ? » | Le dépôt, le mode d'emploi et le runbook d'exploitation sont remis ; l'application tourne sans intervention. |
| « Pourquoi payer pour le hors cadrage ? » | Parce que c'est là qu'est le volume : 113 conversations sur 130 mesurées n'entrent pas dans les quatre flux. |

## Après la réunion

Noter : le flux à ouvrir en premier, la personne qui relit, les modules qui intéressent
Brow.X et le temps par demande donné par l'équipe.
