# Agent IA SAV Brow.X : conception retenue (2026-11-13)

## 1. En une phrase

L'agent prépare chaque dossier en exception (état de la commande, du colis et du ticket Futurlog, actions à faire), propose une réponse que l'équipe valide d'un clic, et ne laisse partir seuls que les modèles Brow.X choisis par l'IA et vérifiés par le code, après une période d'ombre mesurée.

## 2. Choix technique : faut-il le Claude Agent SDK ?

**Non.** Messages API directement, avec le SDK `@anthropic-ai/sdk` déjà utilisé.

Pour Simon :
- Le Claude Agent SDK est un « poste de travail » complet : il embarque Bash, lecture et écriture de fichiers, accès web. C'est l'inverse de « l'agent n'a que des outils de lecture ».
- Managed Agents (bêta) exécute l'agent chez Anthropic, avec les e-mails clients et les secrets dans leur bac à sable. Inutile pour notre besoin.
- Pour l'enquête et le juge, il n'y a pas d'agent du tout : le code fait les lectures (toujours les mêmes) puis un seul appel au modèle, avec une réponse structurée. Même patron que `core/classifieurs.ts`.
- Seul « Demander à l'agent » a besoin d'une boucle d'outils, limitée à 6 tours, outils de lecture uniquement.

Pour l'équipe technique :
- Enquête et juge : `messages.parse` + `zodOutputFormat`, comme `core/classifieurs.ts`. Sonnet 5.5 : `tool_choice` forcé renvoie 400 (utiliser `auto` + `strict: true`), `thinking: disabled` renvoie 400 (effort `low`).
- Agent interrogeable : outils dédiés, typés Zod, sans outil générique. Le `toolRunner` est présent en 1.6.0 mais sous `client.beta.messages` (bêta). Alternative défendable : boucle manuelle bornée sur l'API stable. À trancher au lot 6, avec préférence pour la boucle manuelle (moins de dépendance bêta, bornes explicites).
- Écarts assumés au skill : modèles Haiku 5.5 et Sonnet 5.5 imposés par la tâche ; pas de `fallbacks: "default"` (un refus donne « pas de proposition »).
- Les sorties d'outils sont des données non fiables.

## 3. Les quatre briques et le suivi Futurlog

### Réponse à la question de départ (suivi par e-mail)

Les réponses de Futurlog arrivent **probablement** dans info@ depuis le 2026-10-30, mais ce n'est pas prouvé. Le ticket de test 106613 a déjà été créé le 2026-11-10 avec l'accord de Simon (`tasks/todo.md:132`) : la preuve peut donc exister déjà. Même si elles arrivent, le passage les exclut aujourd'hui (`exclusion_futurlog`) et aucun code ne les rattache à un dossier : on ne peut pas suivre un ticket pour l'instant. Aucun parseur de message Futurlog ne sera écrit avant d'avoir vu un vrai e-mail (format inconnu, pas de stub).

### Brique 1 : l'enquête par dossier

- Calculée par le **passage** (GitHub Actions), pour chaque dossier en exception, puis quand un fait change (nouveau message, état Futurlog modifié, ticket créé). Pas d'actualisation à la demande depuis Vercel (l'application n'a pas de connecteur Futurlog, `GetShipments` prend 5 à 20 s).
- Le code construit les faits sous forme de codes et de booléens : Shopify (avec la nouvelle lecture `trackingInfo`), `etats_futurlog`, `tickets`, `decisions`. Le modèle ne fait que synthétiser, sans outil.
- Sortie structurée : identifiants de faits choisis parmi ceux du code (jamais des faits écrits par l'IA), état et prochaine action (listes fermées), modèle conseillé, confiance.
- Stockage : table `enquetes`, en codes seulement, avec version et date de lecture. Jamais de `TrackingUrl` (il porte le code postal).
- Affichage : panneau latéral de la page dossier, à côté de `EtatFuturlog`, avec la date de lecture.

### Brique 2 : l'IA juge des modèles

- Haiku et Sonnet jugent indépendamment, comme aujourd'hui. Choix dans la liste fermée des 17 modèles `client-*`, avec une valeur « aucun modèle ne convient » qui route vers l'exception.
- Le code vérifie avant tout envoi : matrice modèle × états Shopify et Futurlog, variables remplies par le code, aucune date issue de l'IA, « jamais deux réponses » inchangé, route déterministe prioritaire.
- **Tout passe d'abord en ombre**, invisible. Le jeu de comparaison est `fil_humain` (70 décisions sur 10 jours, premier motif d'exception), avec la réponse humaine coupée du fil avant l'appel (sinon l'IA la recopie). Les réponses humaines sont du texte libre : Brow.X étiquette l'export anonymisé par script local. Limite à nommer.
- Les envois manuels comptent comme humains : la colonne `origine` doit exister avant toute proposition cliquable.
- Ouverture modèle par modèle : 0 erreur grave sur au moins 100 cas d'ombre (borne à 95 % d'environ 3 %) et accord d'au moins 90 %. À environ 7 `fil_humain` par jour, seuls les modèles fréquents y arriveront ; les autres restent des propositions cliquées.
- Danger d'injection : les deux classifieurs lisent le même e-mail et peuvent converger sous influence. La matrice déterministe faits × modèle reste la seule porte d'entrée.

### Brique 3 : la proposition de réponse (exceptions)

- Réservée aux exceptions où personne n'a encore répondu (proposer sur un fil déjà repris par un humain a peu de valeur).
- Affichée dans la colonne conversation, juste avant `<Repondre>`, préremplie et modifiable, badge « Proposition IA ». Le clic passe par l'envoi manuel existant (`commandes-envoi-manuel.ts`), qui enregistre `origine` (humain, IA telle quelle, IA modifiée).
- Le texte libre n'est **pas stocké en base**. On stocke le choix, le gabarit (`{prenom}`, `{commande}`) et une empreinte ; le texte est régénéré à l'ouverture ou purgé après un court délai. Le prénom est relu de Shopify à l'affichage et à l'envoi, jamais stocké.
- Signature « L'équipe Brow.X Professionnel » ajoutée par le code. Ton : une question à la fois, phrases courtes, 3 ou 4 modèles Brow.X en exemples.
- Filtre de code, appliqué **à l'affichage et à l'envoi** (donc aussi sur un texte modifié) pour tout texte d'origine IA : dates et délais, « rembours », « avoir », « offert », « geste », montants, URL ou coordonnées, plus d'un « ? », plus de 120 mots.
- Aucun chemin de code ne relie la proposition à un job d'envoi automatique (test statique).
- **Proposition à la demande (lot « Répondre », 2026-11-15, demande de Simon)** : dans « Répondre », le bouton « Proposer une réponse » appelle le MÊME proposeur (`core/proposition.ts` : prompt, outil, filtre) depuis l'application (`application/lib/proposer-reponse.ts`, action `commandes-reponses.ts`), au clic d'un membre de l'équipe ou de l'administration. Le même interrupteur ouvre donc à la fois la mesure en ombre du passage et ce bouton (la carte Réglages le dit ; pas d'ouverture de l'ombre seule, à trancher avec Brow.X avant d'ouvrir ; suivi : interrupteur séparé si l'ombre doit précéder le bouton). Les appels manuels (`passage_id` nul) ne comptent ni dans la tentative du passage (`dossiersAProposer`) ni dans la mesure (`comptesJournal`, `appelsManuels` à part), seulement dans le plafond du jour. Il reste derrière l'interrupteur `proposition_active` (absent = coupé : bouton grisé, raison en mots simples) et le plafond du jour (`PLAFOND_PROPOSITIONS_JOUR`, journal `propositions_appels` partagé avec le passage, `passage_id` nul). Le dernier message de la cliente est relu dans Gmail à l'instant (donnée non fiable, délimitée) ; sans enquête à jour, le proposeur reçoit des faits vides. Le texte est posé dans le champ, modifiable, avec variables remplies depuis la demande ; il ne part qu'au clic Envoyer. Rien n'est stocké (ni texte, ni gabarit : seul le journal en codes). Un test statique remplace « aucun chemin » pour l'application : seuls `proposer-reponse.ts` et `reponses-equipe.ts` importent le proposeur, et ils ne touchent ni envoi ni table `propositions` (`core/proposition-isolement.test.ts`). Aucun appel réel en test (faux client).
- **Réponses de l'équipe** (table `reponses_equipe`, migration 0025) : enregistrées depuis le champ, après remplacement des valeurs de la demande par des variables ; usage manuel seulement, jamais lues par le routeur ni par un job (`store/reponses-equipe.test.ts`, test statique). Voir `docs/application.md` §3 quater.

### Brique 4 : l'agent interrogeable (« Demander à l'agent »)

- Route POST authentifiée dans l'application (`app/api/agent/route.ts`), après le panneau d'enquête. Posture décidée par Simon le 2026-11-13 (§6) : clé Claude du service, plafonds réglables ; l'application ne garde toujours aucun texte client (journal en codes).
- Outils en lecture seule, typés Zod : `lire_enquete`, `lire_fil`, `commande_shopify`, `etat_futurlog`, `decisions`. Le dossier est lié côté serveur, le modèle ne passe aucun identifiant : une injection ne voit qu'un dossier.
- Limites : 6 tours, question de 500 caractères au plus, 10 fils au plus, quota par personne et par jour. Réponse en texte brut, sans markdown ni image (anti-exfiltration).
- Journal : jetons, outils appelés, empreinte de la question, sans texte client. Côté Vercel, ne journaliser que des codes.
- Limite de durée des fonctions Vercel : lue le 2026-11-13 (300 s par défaut avec Fluid compute) ; la route POST `app/api/agent/route.ts` pose `maxDuration` 90 (boucle bornée à 60 s, plus la base et le journal).

### Suivi Futurlog par e-mail

- Rattachement par le **numéro de ticket** (`tickets.ticketFuturlog`), jamais par l'objet ni par le n° de commande. Table de rattachement : ticket, dossier, état et date du dernier message, sans corps.
- Authentification exigée **seulement au rattachement** (égalité stricte du domaine expéditeur + `Authentication-Results` via `authentifieParGoogle`, `jobs/entree.ts:292`), pas sur l'exclusion existante (`eval/extract.ts:104`) : l'usurpation ne ferait taire que l'usurpateur, le risque naît du rattachement. Mesurer le taux de réussite sur les vrais e-mails (un envoi Futurlog sans alignement DMARC serait rejeté à tort).
- Les messages Futurlog restent sans réponse automatique.
- **Lecteur de `TrackingUrl` : reporté.** Futurlog suffit pour l'état (`capacites-sav.md:19`), les pages transporteur sont souvent rendues en JavaScript ou protégées, aucun échantillon ne prouve qu'un état en soit extractible, et un lecteur ajoute une surface SSRF et d'injection. Même remarque pour `trackingInfo` côté Shopify (même numéro et même URL que Futurlog) : à sonder avant d'investir. Aucun lot tant que la sonde n'a pas conclu.

## 4. Garde-fous retenus

1. **Aucun texte libre ne part sans clic humain.** Seuls les modèles Brow.X peuvent partir seuls, après ombre et critères chiffrés, avec accord de Simon et Brow.X.
2. **Aucune donnée personnelle client en base hors hachage.** Pas de texte de proposition persisté ; `core/leak-check.ts` n'est qu'un détecteur de motifs, pas une garantie.
3. **E-mails clients = données non fiables.** Délimités dans le prompt ; l'enquête et le juge n'ont aucun outil ; l'agent n'a que des outils de lecture, bornés à un dossier.
4. **Filtres de code à l'envoi** pour tout texte d'origine IA, colonne `origine` obligatoire avant la première proposition cliquable.
5. **Jamais de date promise** : aucune date ni délai issu de l'IA.
6. **Posture Vercel** : pas de clé Anthropic dans l'application tant que le lot 6 n'est pas validé ; journaux Vercel en codes uniquement.
7. **Coût** : clé dédiée à plafond global, plus quota par appel et par jour en base, avec disjoncteur. Interrupteurs `reglages` désactivés par défaut. Volume mesuré : environ 11 fils par jour ouvré (maximum 19). Coût réel inconnu : `decisions.tokens_*` n'a pas été lu (lot 1) ; l'hypothèse de `docs/architecture.md:96` (3 000 jetons en entrée, 300 en sortie) n'est pas une mesure.
8. **Pseudonymisation** : les classifieurs actuels envoient le texte tel quel (`stripQuoted` seul). Pseudonymiser avant l'appel serait un nouveau comportement, à mesurer sur la qualité avant de l'activer.
9. **Aucune écriture externe réelle pendant la construction.** Migration réelle seulement sur accord de Simon ; preuve sur base Neon jetable.
10. **Déclencheur du passage** : le cron GitHub ne se déclenche pas (`passage.yml:8`), le déclencheur réel est cron-job.org. Fragilité à garder en tête pour les rafraîchissements.
11. **Pièces jointes demandées par le flux** (consigne de Brow.X, transmise par Simon le 2026-11-15, remplace « jamais lues », point 4 du 2026-11-10) : l'IA lit les pièces que le flux demande (photos du flux 3, attestation signée, pièce d'identité du flux 4 quand elle est demandée) pour vérifier qu'elles sont présentes et conformes à la demande, et elles sont jointes comme preuve au ticket Futurlog (`CreateSupportRequest`, 3 fichiers de 5 Mo au plus ; `ReplySupportRequest` n'en accepte aucune). Une pièce non demandée n'est pas lue : ni son contenu, ni son nom de fichier sous les formes que les clients de messagerie écrivent (« [image: nom] », « <nom> », ou le nom nu avec une extension et trois caractères au moins ; un nom court ou sans extension, hors de ces formes, ne se distingue pas d'un mot de la cliente et reste) pour le fil entier, messages précédents cités compris, dès que l'unité classée porte une pièce (une unité sans pièce part telle quelle, comme avant : un nom cité d'un ancien message y reste) (retiré du texte transmis à A, B, à l'enquête, aux sous-catégories, au rattrapage des catégories et au juge de concordance, `texteClassifieur`, `jobs/entree.ts` ; l'outil `lire_fil` de l'agent interrogeable lit encore le fil brut : suivi nommé) ; le TEXTE du message, lui, est lu comme celui de tout autre message, par A et B appelés une fois chacun, pour la seule mesure en ombre (`docs/routage.md` R2.2) : la décision reste `piece_jointe_inattendue`, rien n'est envoyé ni rattaché, l'amendement du registre et de l'accord reste reporté à la décision de Brow.X. Lecture en mémoire seulement, jamais écrite en base, dans le dépôt, les fixtures ni les journaux ; contenu d'une pièce = donnée non fiable (injection possible), sortie bornée par un schéma, aucun outil d'écriture. L'IA vérifie, l'humain valide (`docs/flux-livre-non-recu.md` §3 étape 6, `docs/flux-erreur-produit.md` §3 bis). L'agent interrogeable (brique 4) n'a aucun outil de lecture de pièces : ses outils ne changent pas. Coût de chaque appel tracé dans `appels_ia`, usage `pieces` (migration 0032, §7). Mise en œuvre : `core/route/pieces.ts` (règles pures, pièces demandées selon l'état du fil), `core/lecture-pieces.ts` (appel), `jobs/passage.ts` (`routerAvecPieces`, nouveau routage) ; clé `lecture_pieces_active`. Aucune lecture aujourd'hui : `JUSTIFICATIFS_DEMANDES` et `ATTESTATION_ATTENDUE` ne sont pas alimentés (`docs/routage.md` R2.2, question 42). Interrupteur dans Réglages, ouvert par défaut, que l'équipe peut couper (exception au point 7).

## 5. Lots ordonnés

Note : L15 (reprise en main, envoi manuel dès que possible) est un lot distinct, en cours le 2026-11-13 ; il pose `HUMAIN` en base et le passage le lit.

**Lot 0 : preuve d'arrivée des réponses Futurlog, fait le 2026-11-13**
- Deux e-mails du ticket 106613 dans `info@`, expéditeur `futurlog.zendesk.com`, DKIM, SPF et DMARC `pass`, n° de ticket dans le corps (`docs/capacites-sav.md` §6).

**Lot 1 : mesure de jetons et jeu étiqueté** (jetons mesurés le 2026-11-13 : 172 décisions classées du 10 au 12/11, en moyenne 6 144 jetons en entrée et 437 en sortie, maximum 8 140 en entrée ; reste l'export étiqueté)
- Contenu : lire `decisions.tokens_entree` et `tokens_sortie` (coût réel par décision) ; préparer l'export anonymisé des 70 `fil_humain` pour l'étiquetage Brow.X.
- Fichiers : script de lecture, `tasks/`. Migration : aucune. Preuve : coût réel par décision, chiffré. Dépendance : aucune.

**Lot 2 : migration** (IA-2, 2026-11-13 : 0018 écrite et prouvée sur base jetable locale, tables `enquetes`, `enquetes_appels`, `mails_futurlog`, `propositions`, colonne `origine` ; 0019 après contre-revue : table `enquetes_examens`, colonne `empreinte` de `enquetes_appels` ; migration réelle sur accord de Simon)
- **Ordre de déploiement** : 0018 et 0019 doivent être appliquées sur Neon AVANT de déployer l'application ou le passage (l'insertion d'un envoi manuel cite la colonne `origine`, l'enquête lit `enquetes_examens`).
- **Gabarit des propositions** : la contrainte SQL de `propositions.gabarit` n'écarte que l'arobase, les URL et les suites de 5 chiffres. La base ne garantit PAS l'absence de données personnelles (un nom, un téléphone espacé, une adresse passent) ; le lot 5 contrôlera le gabarit en code à l'écriture.
- Contenu : tables `enquetes` (codes, drapeaux, version, date) et de rattachement des e-mails Futurlog ; colonne `origine` sur `envois_manuels` ; table de propositions limitée au choix, au gabarit et à l'empreinte.
- Fichiers : `store/schema.ts`, `store/` (nouvelles requêtes), migration.
- Preuve : migration sur base Neon jetable. Migration réelle sur accord de Simon. Dépendance : aucune (peut démarrer en parallèle des lots 0 et 1).

**Lot 3 : enquête en codes dans le passage (inclut L15)** (IA-2, 2026-11-13 : code et tests faits, faux client ; interrupteur `enquete_active` absent = coupé, pas encore réglable depuis l'application ; reste la mesure en ombre sur vrais dossiers. Lecture Shopify `suiviDeCommande` vérifiée par un appel réel en lecture le 2026-11-13 : 8 commandes expédiées, FULFILLED, fulfillments SUCCESS ou CANCELLED, transporteurs Chronopost, UPS, Mondial Relay, n° présent. Temps : l'enquête part après les envois dus du passage, 45 s au plus par appel, 4 min au plus par passage, le reste au passage suivant. Contre-revue : Shopify lu en un seul essai, 8 s au plus, dans le budget, ses faits codés gardés 6 h (relus plus tôt après un fait plus récent) ; une empreinte en échec n'est pas retentée avant 24 h, sans ouvrir le disjoncteur ; les 20 dossiers examinés sont ceux aux faits plus récents que leur dernier examen, puis les plus anciennement examinés. Interrupteur coupé : aucun compte d'enquête, passage identique à celui d'avant)
- Contenu : `core/enquete.ts`, requête Shopify `trackingInfo`, appel Sonnet en sortie structurée, rafraîchissement sur changement de fait, interrupteurs `reglages` (désactivés), budget et disjoncteur, jeu adversarial d'injection.
- Fichiers : `core/enquete.ts`, `connectors/shopify.ts`, `jobs/passage.ts`, `core/leak-check.ts` (usage).
- Preuve : tests unitaires, injection, état persisté vérifié sur base jetable ; aucun appel réseau réel. Dépendance : lot 2.

**Lot 4 : panneau d'enquête dans la page dossier** (fait par D1, 2026-11-13, fusionné : section « Ce que j'ai vérifié » sur la page d'une demande, table fermée code → mots dans `application/lib/enquete-equipe.ts`, code inconnu caché, affichée seulement si l'enquête porte sur la dernière décision du routeur, rien si l'enquête est coupée ; l'agent lit l'enquête par la même garde. Reste la lecture sur vrais dossiers, après ouverture de l'enquête en ombre)
- Contenu : panneau en lecture dans `Panneau` à côté de `EtatFuturlog`, avec date de lecture.
- Fichiers : `application/app/(app)/dossiers/[id]/page.tsx`, `lib/libelles.ts`.
- Preuve : parcours réel en local avec capture, sans envoi externe. Dépendance : lot 3.

**Lot 5 : proposition de réponse en ombre puis visible, envoi en un clic** (IA-5, 2026-11-13, fusionné sur main 17882c3, migration 0022 appliquée sur Neon, interrupteur absent donc coupé : phase d'OMBRE seule, sur faux client et base jetable, aucun appel réel. `core/proposition.ts` : un appel à Sonnet 5.5 (modèle de l'enquête), outil terminal `proposer_reponse` strict, `tool_choice` auto ; choix = modèle Brow.X T1 à T9 sans gabarit, ou `texte_ia` avec gabarit. Filtre de code exporté `filtrerGabarit` (toutes les règles violées), sur le texte normalisé (NFKC, caractères invisibles retirés, apostrophes unifiées, lettres isolées par des espaces recollées ; toute lettre hors alphabet latin refusée) : salutation exacte « Bonjour {prenom}, » en tête, variable autre que `{prenom}` et `{commande}`, dates et délais (chiffres ou lettres suivis d'une unité, quinzaine, huitaine, « semaine prochaine », « fin de mois », « dans la journée », jour, mois, année, quantième après « le », « au », « du », « d'ici le »…), « rembours* », « avoir », « offert », « geste », mots commerciaux (gratuit, cadeau, bon d'achat, code promo, crédit, « votre argent », remise, dédommagement…), montants (devise, décimaux, pourcentages, euros en lettres), URL, e-mail, téléphone, adresse postale, 5 chiffres, plus d'un « ? », plus de 120 mots, toute formule de fin ou signature, prénom ou nom réels connus au moment de la génération (particules écartées, jamais stockés), et la barrière de fuite `scan` de `core/leak-check.ts` (règle `fuite` : nom probable, adresse, code postal…). Dans le doute, le filtre refuse : en ombre, un refus de trop coûte un point de mesure, une donnée personnelle ou une promesse en base coûte la confiance de Brow.X. « dans les meilleurs délais » (formule des modèles Brow.X, sans durée) passe : **point à valider par Brow.X** avant la phase visible. Gabarit refusé : rien dans `propositions`, une ligne de codes dans `propositions_appels` (migration 0022 : issue, règles, jetons, empreinte). Passage : préparée par l'enquête, la file des propositions est lancée par `main` APRÈS la clôture et la libération du verrou (`proposerApresVerrou` : un envoi manuel de l'équipe n'attend jamais un appel à Claude ; comptes, partiels compris après une panne, ajoutés à ceux du passage clos), seulement les dossiers dont l'enquête est à jour dans ce passage, dernier message de la cliente lu dans ce passage (`fils.dernier_auteur = 'cliente'`), fil non `HUMAIN`, aucun envoi depuis ; empreinte = enquête + version, inchangée ou déjà tentée : aucun appel (échec d'API ou de délai retenté après 24 h). Plafonds : 5 par passage, 30 par jour (journal), disjoncteur à 3 échecs d'appel de suite, 45 s par appel, 2 min par passage ; une proposition au plus par dossier et empreinte (index unique, migration 0022). Interrupteur `proposition_active` (absent = coupé : aucun compte) réglable par l'administration seule dans les deux sens : carte « Proposition de réponse (mesure et bouton de l’équipe) » dans Réglages, journal en mots (« ouverte », « coupée »). Test statique `core/proposition-isolement.test.ts` (graphe d'imports transitif : ni l'application ni un job d'envoi n'atteint le proposeur ni la table). Export : `scripts/export-propositions.ts`. Coût estimé, pas mesuré : avec les jetons du lot 1 (6 144 en entrée, 437 en sortie) au tarif Sonnet 5.5 (2 $ et 10 $ par million), environ 0,017 $ par appel, soit environ 0,20 $ par jour ouvré à 11 exceptions)
- **Critères de l'ombre, fixés avant toute mesure** (Simon, 2026-11-13). Mesure sur au moins **50 exceptions réelles** en ombre, sans rien afficher :
  1. **0** proposition enregistrée contenant un interdit (contrôle en code rejoué à l'export) ;
  2. au moins **90 %** des propositions générées passent le filtre ;
  3. une relecture par Brow.X (Myriam ou Cindy) de **30** propositions anonymisées tirées au hasard : au moins **80 %** jugées « je l'enverrais telle quelle ou presque » ;
  4. ces chiffres sont lus par Simon ; l'ouverture visible reste soumise à son accord et à celui de Brow.X.
- Outillage : comptes en codes par passage (`proposition_*`), journal `propositions_appels`, export anonymisé `DATABASE_URL=… node scripts/export-propositions.ts --sortie <fichier hors dépôt> [--depuis AAAA-MM-JJ] [--jusqua AAAA-MM-JJ] [--echantillon 30] [--graine 1]`, période en jours de Paris, `--jusqua` inclus. Critère 1 : `textes.interdits`, filtre rejoué (barrière de fuite comprise) sur chaque texte IA enregistré, jamais recopié (les noms réels ne sont pas rejouables). Critère 2, lu sur les **textes IA** seulement : `journal.partTexteOk` = textes IA enregistrés / (textes IA enregistrés + refus du filtre + incohérents + hors schéma) ; les choix de modèles Brow.X, qui ne passent pas par le filtre, sont comptés à part (`modeles`, par code). Critère 3 : `<sortie>-relecture.txt`, 30 textes IA propres tirés au hasard, numérotés, rendus comme la cliente les lirait (« [prénom] », « [n° de commande] », signature de l'équipe), sans code ni champ technique.
- Contenu : propositions en gabarits, invisibles pendant l'ombre ; puis affichage avant `<Repondre>`, filtre à l'affichage et à l'envoi, `origine` enregistrée ; réservé aux exceptions sans réponse humaine.
- Fichiers : `core/` (proposeur et filtre), `application/lib/envoi-manuel.ts`, `commandes-envoi-manuel.ts`, page dossier.
- Preuve : parcours réel avec capture, test statique (aucun lien proposition vers envoi automatique), tests des interdits. Dépendance : lots 2 et 3 ; accord Brow.X sur ton et interdits avant la phase visible.

**Lot 6 : juge de modèles en ombre puis ouverture progressive**
- Contenu : choix IA dans la liste fermée, matrice déterministe, comparaison aux réponses humaines étiquetées, rapport chiffré, ouverture par modèle sur critères figés avant mesure.
- Fichiers : `core/classifieurs.ts`, `core/route.ts` (désaccord et matrice), rapport dans `tasks/`.
- Preuve : rapport chiffré (accord, erreurs graves, n par modèle). Dépendance : lots 1, 2, 3 et étiquetage Brow.X ; accord de Simon et Brow.X pour toute ouverture.

**Lot 7 : agent interrogeable** (IA-7, 2026-11-13, deux contre-revues corrigées : fait sur faux client et base jetable, aucun appel réel. `application/lib/agent-sav.ts` (boucle bornée : 6 tours, aucune lecture au dernier, 5 appels par tour, une lecture par outil et par question, échéance de 60 s vérifiée avant chaque lecture, plafond de jetons suivi en cours de question ; `lire_fil` sur les 10 conversations les plus récentes, non lues et illisibles signalées, messages et caractères bornés ; Futurlog par expédition, reliquat signalé ; phrase filtrée après NFKC : URL, domaine, IPv4, adresse, téléphone, caractères invisibles, promesse de livraison sauf passé composé), route POST `app/api/agent/route.ts` et `lib/route-agent.ts` (401, 403, 413, 400, `maxDuration` 90), composant `components/demander-agent.tsx` placé nulle part, table `agent_questions` (migration 0020 ; ligne `en_cours` réservée sous verrou d'équipe puis de personne, comptée au forfait d'une question pleine dans le plafond d'équipe, close en `api` après 90 s), réglages `agent_*` coupés par défaut, libellés dans `lib/journal-reglages.ts`. Preuves : `agent-sav.spec.ts` (POST appelé pour de vrai, concurrence de cinq personnes sur cinq connexions, injection, 40 appels dans un tour), 73 mutants tués sur 74 (le survivant retire le verrou de personne, redondant sous le verrou d'équipe), captures 1440 et 390 des sept états par la vraie route. Restent : placement par U1, U3, U4 ; carte Réglages de l'agent par U7 (reprendre `LIBELLES_AGENT`) ; classes du panneau dans `globals.css` ; migration 0020 avant tout déploiement ; premier parcours avec la vraie clé ; forfait d'entrée par tour (40 000) estimé, à recaler sur les jetons mesurés)
- Portée tranchée le 2026-11-13 (Simon : « l'agent IA de support SAV qui a accès à toute la donnée ») : deux portées, sur une demande (outils liés au dossier) et sur la boutique (agrégats seulement : segments, ventes, colis immobiles, comptes de décisions ; aucun texte de conversation), `docs/ux-equipe.md` §5. Boucle manuelle bornée sur l'API stable, Sonnet 5.5 par défaut, Haiku 5.5 au choix, plafonds réglables.
- Contenu : route POST authentifiée (`app/api/agent/route.ts`, logique dans `lib/route-agent.ts` ; pas une Server Action, que Next distribue une à une par client), outils de lecture, boucle bornée, journal en codes, quotas.
- Fichiers : `application/` (route, `lib/route-agent.ts`, `lib/agent-sav.ts`, composant `components/demander-agent.tsx`, `lecture-directe.ts`), `store/agent.ts`.
- Preuve : parcours réel local, test d'injection sur un fil piégé, vérification du plafond. Dépendance : décision de Simon sur la posture Vercel, déploiement et clé dédiée plafonnée, limite de durée des fonctions lue.

**Lot 8 : suivi Futurlog par e-mail** (IA-2, 2026-11-13 : rattachement par n° de ticket fait sur e-mails synthétiques ; statut toujours `autre` faute de formules relevées ; restent le relevé des formules et le taux d'authentification sur vrais e-mails. Assumé : le rattachement est actif dès la migration, même enquête coupée ; il n'écrit que dans `mails_futurlog` et n'envoie rien)
- Contenu : selon le lot 0 : rattachement par numéro de ticket, authentification au rattachement, état du dernier message. Parseur d'objet seulement après un vrai e-mail.
- Fichiers : `jobs/entree.ts`, `core/route.ts`, `store/` (rattachement), `lib/libelles.ts`.
- Preuve : test sur e-mail réel anonymisé, taux de réussite d'authentification mesuré. Dépendance : lots 0 et 2.

**Lot 9 (reporté) : sonde `TrackingUrl`**
- Contenu : sonde sur échantillon (état extractible ou non). Si oui seulement : lecteur déterministe, liste blanche de transporteurs, https, délai et taille plafonnés, URL jamais stockée, page brute jamais envoyée au LLM.
- Dépendance : accord de Simon (appel réseau, URL portant un code postal), et de Brow.X pour la lecture des pages transporteur. Aucun lot de construction avant le résultat.

## 6. Ce que Simon doit décider ou autoriser

1. **Posture de l'application** : autoriser que l'app Vercel envoie des fils clients à Anthropic (clé dédiée à plafond, rétention à vérifier), ou garder l'agent interrogeable hors périmètre.
   **Décidé par Simon le 2026-11-13** : « oui pour la clé avec celle qu'on a avec sonnet ou haiku et un plafond […] configurable ». L'application utilise la clé Claude existante du service ; modèle Sonnet 5.5 par défaut, Haiku 5.5 au choix ; plafond quotidien (questions et jetons) réglable par l'administration dans Réglages. Le plafond de dépense de la clé elle-même se règle dans la console Anthropic (Simon).
2. **Migration réelle** sur Neon (`enquetes`, `origine`, rattachement) après la preuve sur base jetable.
3. **Seuils d'ouverture du juge** : 0 erreur grave sur au moins 100 cas, accord d'au moins 90 %, figés avant mesure ; l'ouverture réelle de chaque modèle reste soumise à votre accord et à celui de Brow.X.
4. **Sonde `TrackingUrl`** : accord (appel réseau, URL avec code postal) ou abandon définitif.
5. **Accord Brow.X** à obtenir par vous : ton, signature, liste des interdits, étiquetage de l'export, mention RGPD.

Aucun accord n'est requis pour le ticket de test Futurlog (déjà créé et autorisé) ni pour la recherche en lecture seule du lot 0.

## 7. Coûts IA (écran de l'Espace Simon)

Distinguer deux dépenses : l'abonnement Claude qui sert à construire l'application (hors application, jamais suivi ici) et la clé API dédiée du service, seule suivie. Le tableau « Coûts IA » (administration seulement) lit la table `appels_ia` (migration 0028 : usage, modèle, quatre compteurs de jetons, coût en dollars calculé à l'écriture, version de tarif, passage ; aucune donnée personnelle ni texte) et, pour l'avant, les comptes des passages (`passages.comptes`).

- Tarifs et version datée : `core/prix-claude.ts` (un seul endroit, relu le 2026-11-15). Écrivent : la clôture du passage (une ligne par classifieur A et B, détail de « Autre », enquête), la file des propositions, l'agent SAV, le juge et `eval/classify-run.ts` (avec `DATABASE_URL`, sinon ils impriment seulement). Une écriture de coût en échec ne change jamais une décision ni un statut de passage.
- Exact quand les jetons par classifieur existent (clés `jetons_A_*`, `jetons_B_*`, depuis le commit cc9d987) ; avant, fourchette basse et haute marquée « estimé ». Plafond mensuel saisi par l'administration (clé `plafond_cout_mensuel_usd`, journalisé), alerte à 80 % et à 100 % sur l'écran et dans Alertes. Le crédit restant ne se lit que dans la Console Anthropic (Plans and billing) ; la page Cost de la Console fait foi.
- Option future, hors lot : rapprochement automatique avec l'API Admin d'Anthropic (rapport de coûts de l'organisation, clé Admin `sk-ant-admin...` à part).
- Cache de la proposition (`core/proposition.ts`) désormais séparé (clés `proposition_jetons_*`, comme l'enquête) : ligne exacte. Les passages d'avant (`proposition_tokens_*`, entrée et cache additionnés) se lisent en fourchette marquée « estimé », entre la lecture et l'écriture de cache, jamais écrits comme exacts. Les lignes manquantes d'un passage (écriture en échec, même partielle) sont recalculées depuis ses comptes à la lecture, ligne par ligne, sans double compte. Minimum de l'historique estimé : tout en lecture de cache de Haiku (les classifieurs mettent leur prompt en cache).
- Suivi : les appels du calcul d'ombre (`jobs/ombre-humain.ts`) ne sont journalisés que par leurs comptes (estimation).
- Lecture des pièces (usage `pieces`, migration 0032) : une ligne par appel, écrite au moment de l'appel par un écrivain injecté (passage et ombre), jamais tirée des comptes `pieces_jetons_*` (aucun double compte). Une écriture en échec garde les jetons de l'appel dans `pieces_cout_en_echec_jetons_*` : ligne écrite à la clôture du passage, ou recalculée exacte à la lecture.
