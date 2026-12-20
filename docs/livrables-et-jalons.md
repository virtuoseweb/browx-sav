# Livrables, jalons et ajout de nouveaux flux

Statut : proposé. Dernière mise à jour : 2026-11-13 (§6, client OAuth dans le projet Brow.X).

## 1. Besoin et réponse

Besoin de Brow.X : que les demandes « où est mon colis » (puis les autres) soient traitées sans que l'équipe y passe du temps.
Réponse : un service en production qui lit la boîte SAV, décide par règles, ouvre le ticket Futurlog, répond au client et relance, avec
un filet de sécurité (exceptions, interrupteur, journal) et une mesure du temps gagné.

## 2. Livrables

| # | Livrable | Contenu | Preuve de livraison |
| --- | --- | --- | --- |
| L1 | Service en production | traite le flux « Où est mon colis » de bout en bout, hébergé, surveillé | cas réels traités seuls, relus dans le journal |
| L2 | Boîte SAV configurée | étiquettes `SAV/…`, accès dédié, modèles d'e-mail validés | boîte utilisable sans toucher au code |
| L3 | Mode d'emploi court (1 à 2 pages) | interrupteur d'arrêt, que faire d'un cas en exceptions, lecture du récapitulatif | Brow.X l'applique sans nous |
| L4 | Récapitulatif quotidien | cas traités, tickets ouverts, exceptions | reçu chaque jour |
| L5 | Rapport de mesure à J+30 | volume, temps avant/après, taux d'exceptions, relances client, coût IA ; base de l'étude de cas | chiffres relevés dans le journal |
| L6 | Dépôt, documentation, accord de traitement des données | code, spec, runbook (`docs/exploitation.md`, 2026-11-16, trous listés en fin), liste des sous-traitants | passation possible |
| L7 | Recommandations formulaire | `formulaire-contact.md` ; modifications du thème seulement avec accord | page ou modèle d'e-mail modifié, sur copie du thème |

## 3. Jalons, chacun avec sa preuve

| Jalon | Contenu | Preuve | Écriture externe |
| --- | --- | --- | --- |
| M0. Accès et cadre | accord de traitement des données ; accès restreints créés ; `.env` | sondes possibles | aucune |
| M1. Sondes et données | lecture Shopify (#15356), `GetShipments`, Gmail ; e-mails passés anonymisés ; volume par catégorie sur 2 à 3 mois | réponses réelles lues ; tableau des volumes | aucune |
| M2. Cœur et rejeu | `core`, connecteurs en lecture, rejeu sur l'historique | précision chiffrée par cas | aucune |
| M3. Mode ombre | analyse en direct sans rien envoyer, comparée à l'action de l'équipe | écart mesuré, seuil de mise en service atteint | aucune |
| M4. Autonomie, cas C | ticket Futurlog + modèle « réclamation en cours », débit limité ; un ticket de test avec ton accord | ticket réel créé, e-mail dans le bon fil, un seul ticket par commande | ticket, e-mail |
| M5. Autres cas et relance | B, G, H, A, D, E ; une relance unique de la cliente à échéance (H7), aucune vers Futurlog (H10 c) ; récapitulatif quotidien | relances exécutées, exceptions notifiées | idem |
| M6. Mesure | rapport J+30, sélection d'un extrait anonymisé pour l'étude de cas | L5 | aucune |

Piste parallèle (formulaire) : ne bloque aucun jalon.

## 4. Un seul flux d'abord, puis les autres

Chaque flux est un **scénario** dans `core/`, composé de :
1. une intention reconnue par l'étape LLM (par exemple `suivi_colis`) ;
2. les données requises (commande, expédition, politique) ;
3. une table de décision en code ;
4. une liste fermée d'actions et des modèles d'e-mail ;
5. des exemples de test anonymisés et un seuil de mise en service.

Ajouter un flux = ajouter un scénario, ses exemples, son seuil, puis passer par rejeu et ombre avant l'autonomie. Une intention inconnue va toujours
en exceptions : le système n'invente pas de flux.

Ordre fixé par Brow.X (décision transmise par Simon le 2026-10-29) : 1. « Où est mon colis » ; 2. rétractation avec retour produits
(`flux-retractation.md`) ; 3. erreur de produit dans une commande (`flux-erreur-produit.md`) ; 4. commande non reçue déclarée livrée (`flux-livre-non-recu.md`). Les suivants seront indiqués par Brow.X. Pistes et contraintes :

| Flux | Particularité |
| --- | --- |
| Rétractation avec retour produits | réponse par modèle et portail de retour, aucune écriture externe hors e-mail ; spec `flux-retractation.md` |
| Erreur de produit (mauvais produit, quantité, manquant, conditionnement) | demande de justificatifs et ticket Futurlog automatiques, attente de Futurlog suivie sans relance à échéance (H10 c) ; validation des preuves et solution par Brow.X (renvoi par commande Shopify, remboursement) ; spec `flux-erreur-produit.md` |
| Commande non reçue déclarée livrée | e-mails A et B (attestation selon le transporteur) automatiques ; validation des justificatifs par Brow.X, puis ticket Futurlog ; attente suivie sans relance à échéance (H10 c) ; décision et solution par Brow.X ; spec `flux-livre-non-recu.md` |
| Produit défectueux ou abîmé | à venir ; photo du client (vision), politique de renvoi |
| Remboursement | forte part de politique commerciale ; le service ne rembourse jamais (Brow.X, 2026-11-10) : la demande va à l'équipe, traitement manuel |
| Question sur un produit | réponse uniquement à partir du catalogue et de la FAQ, sinon exceptions ; risque de texte libre |
| Partenariat / collaboration | accusé de réception et notification à Brow.X, sans réponse sur le fond |
| Autre demande | exceptions |

## 5. Code ou application ?

Du **code** : un service TypeScript, et depuis la décision de Simon du 2026-11-11 une application de pilotage pour l'équipe (`docs/application.md`, §5) ; le récapitulatif quotidien et les étiquettes Gmail restent.
Un tableau de bord en lecture seule (cas, exceptions, interrupteur d'arrêt, mesures) deviendra utile pour l'étude de cas et la confiance du client ; il se greffe
sur la même base plus tard.
Décision de Simon (2026-10-28) : plus tard, un **cockpit SAV complet** pour l'équipe. Une vue par client et par dossier qui réunit
l'e-mail, la commande Shopify, l'expédition et les retours Futurlog, l'historique des cas et des gestes, et les actions en un clic (répondre,
réexpédier, rembourser, ouvrir un ticket). Objectif : ne plus jongler entre Gmail, MyFuturLog et les écrans Shopify. Conçu **après** le
mode ombre, à partir des cas réellement observés et du temps mesuré par cas.

Conséquences dès maintenant, sans écrire d'interface :
- La base du service est déjà le point qui réunit Gmail, Shopify et Futurlog. Son modèle doit être celui d'un **dossier** (client,
  commande, expédition, fils d'e-mails, actions, décisions), pas seulement un journal technique, pour que le cockpit se greffe dessus.
- Toute action du cockpit passe par la même liste fermée d'actions et le même journal que l'automate : un humain et le service
  agissent par le même chemin.
- Faire ou adopter : **faire** (décision de Simon, 2026-10-28). Cockpit maison qui connaît Futurlog, réutilisable pour d'autres
  clients de l'agence ; pas d'outil de SAV du marché (Gorgias, Richpanel…).

## 6. Mise en service de l'application (2026-11-12)

Tout ce qui se construit sans accord de Simon est construit et prouvé (`docs/application.md`, lots L1 à L13). Restent ses actions, dans cet
ordre ; chacune débloque la suivante. Aucune n'est faite par Claude sans son accord explicite (AGENTS.md).

1. **Client OAuth Google de l'application, dans le projet Brow.X existant « automation-ia-et-sav »** (choix de Simon, 2026-11-13).
   Se connecter à Google Cloud avec le compte Brow.X qui a créé ce projet (`info@`), « Identifiants », « Créer des identifiants »,
   « ID client OAuth », type « Application Web », URI de redirection autorisée `https://<domaine>/api/auth/callback/google` (le domaine
   Vercel de l'étape 2, puis le domaine définitif s'il change). Garder l'ID et le secret pour l'étape 2. **Ne rien changer à l'écran de
   consentement** : il reste « Interne » (l'audience vaut pour tout le projet ; en « Externe, En test », le jeton Gmail du passage expirerait
   en 7 jours). Conséquence d'« Interne » : seuls les comptes Google Workspace de Brow.X (`@browxprofessionnel.com`) peuvent se connecter,
   aucune adresse extérieure (pas l'adresse personnelle de Simon). Un compte partagé (`info@`) fonctionne, mais le journal ne distingue
   alors pas qui a fait quoi, et tous ses utilisateurs ont les droits d'administration s'il est dans `ADRESSES_ADMIN` : des comptes
   nominatifs Brow.X sont préférables quand ils existent. Variante, seulement si une adresse extérieure doit entrer : un projet Google Cloud
   distinct, écran « Externe, En test », utilisateurs de test listés, portées `openid`, `email`, `profile` seulement.
   **Fait le 2026-11-13** : client « sav-application-connexion » (Application Web), URI de redirection `http://localhost:3190/api/auth/callback/google`
   pour l'essai local ; identifiants dans `.env` (`AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`). Connexion Google réussie par Simon avec `info@` sur
   l'application locale branchée sur la base Neon (2026-11-13). Reste : ajouter l'URI du domaine Vercel à l'étape 2.
2. **Projet Vercel** (Hobby, décision de Simon du 2026-11-11, usage commercial exclu par les conditions de Vercel). « Add New Project », dépôt
   `virtuoseweb/browx-sav`, Root Directory `application` (l'installation est déjà posée par `application/vercel.json`). Variables (Production)
   : celles de `application/.env.example`, sans `ACCES_DEV` ni `AUTH_TRUST_HOST` ; `DATABASE_URL` = l'URL directe Neon du service (jamais
   l'hôte `-pooler`) ; `AUTH_SECRET` = `npx auth secret` ; `AUTH_GOOGLE_ID` et `AUTH_GOOGLE_SECRET` de l'étape 1 ; `SAV_CLE_HACHAGE`,
   `SAV_MAILBOX`, `GOOGLE_*`, `SHOPIFY_*` et `ANTHROPIC_API_KEY` (agent interrogeable, coupé tant que l'administration ne l'ouvre pas) = les mêmes valeurs que le passage (secrets GitHub) ; `GITHUB_JETON_DECLENCHEUR` = le jeton du
   cron externe (`docs/application.md` §6) ; `ADRESSES_AUTORISEES` = les comptes Brow.X de l'équipe (`info@` compris) ; `ADRESSES_ADMIN` = le compte Brow.X de l'administration (et la responsable SAV
   si Simon le décide). Avant la preuve, vérifier que la base Neon porte toutes les migrations (l'application ne migre pas ; le passage le
   fait à chaque créneau) : sinon `node --env-file=.env store/migrer.ts`. Preuve : connexion Google réussie, tableau de bord lu sur la base
   Neon, page `/modeles` lisible (fichiers tracés).
   Retirer un accès plus tard : enlever l'adresse de `ADRESSES_AUTORISEES` (ou `ADRESSES_ADMIN`) dans Vercel **puis redéployer**
   (« Deployments », « Redeploy ») : un déploiement garde les variables de sa création, la session de la personne est coupée au
   redéploiement suivant, pas avant. Ne pas revenir ensuite à un ancien déploiement (« Instant Rollback ») : il rendrait l'ancienne liste.
   **Fait le 2026-12-03** : projet `browx-sav` dans l'équipe Vercel `simonberos-projects` (plan Pro, pas Hobby), relié à `main`, Root Directory
   `application`, Next.js, Node 24.x ; domaine `browx-sav.vercel.app` (public : la protection Vercel ne couvre que les adresses de déploiement).
   18 variables de Production posées par Simon (`~/.claude/handoffs/browx-outils/vercel-env.sh`, depuis `application/.env.local`, `AUTH_SECRET`
   neuf, `MARKETING_URL_PUBLIQUE` = le domaine). Base Neon : 82 migrations sur 82. Mesuré : build `READY`, pages redirigées vers `/connexion`
   sans session, `/api/auth/providers` 200. URI de redirection du domaine ajoutée par Simon dans Google Cloud le 2026-12-04 : Google
   affiche sa page de connexion, plus de `redirect_uri_mismatch` (mesuré sans se connecter). Connexion Google réelle et tableau de bord sur la
   base Neon confirmés par Simon le 2026-12-04 (capture : accueil admin, file « À vous de répondre », bandeau « Je trie, rien ne part »).
   Fiche cliente avec ses dossiers confirmée par Simon le même jour (sur parole, sans capture). Reste à confirmer : `/modeles`. Tout push sur `main` redéploie la production.
3. **Envoi de test d'un message manuel** (écriture externe : accord de Simon). Simon écrit au SAV depuis sa propre adresse ; au passage
   suivant le fil a un dossier ; Simon (admin) ouvre « Envoi manuel » dans `/reglages`, répond depuis le dossier, et lit la réponse dans sa
   propre boîte. Preuve : ligne `envois_manuels` `envoye`, message reçu dans le bon fil, brouillon marqué supprimé.
4. **Ouverture de l'envoi automatique, flux par flux** (accord de Simon). Critères de mise en service du flux atteints (`docs/routage.md` §8.2,
   fixés avant ; jeu d'or et actions en ombre) ; puis dans `/reglages` (admin) : `envoi_actif` = oui, `mode_flux_1` = envoi, « Mode du
   passage planifié » (`mode_cron`) = envoi. Le bouton « Lancer le passage maintenant » lance alors le passage dans ce mode (plus de passage
   d'essai qui consomme des fils). Alertes : « Destinataires des alertes » (adresses de l'équipe) puis « Alertes par e-mail » activées ;
   sans destinataire, ni alerte ni récapitulatif de 20 h 15 ne part.
5. **Accord de traitement avec Brow.X** pour garder le texte des messages chiffré en base (`docs/application.md` §3). Sans lui, l'application
   reste en « métadonnées seules » : le texte se lit dans Gmail à l'affichage. **Accord de Brow.X reçu, déclaré par Simon le 2026-12-04**
   (pièce hors dépôt). Correction du 2026-12-04 : aucun réglage de stockage du texte n'existe dans `/reglages` (recherche dans le code : ni chiffrement ni écriture du texte) ; l'application fonctionne en « métadonnées seules », rien n'est à poser par Simon. Garder le texte chiffré en base serait un lot à part, non requis pour la mise en service. État lu en base le même jour : aucun
   envoi manuel, `envoi_actif` non posé, disjoncteurs ouverts : rien ne part.
6. **Ménage** : fait le 2026-12-04. Branche Neon `essai-ecriture-20261111` supprimée sur accord de Simon, absence vérifiée dans la liste des branches.
7. **Remise à Brow.X** : mode d'emploi `docs/mode-emploi.md` (livrable L3), une séance de prise en main, adresses autorisées confirmées.

Horaires des passages (§5 de `docs/application.md`, tranché le 2026-11-12) : fixes, 11 h 07 et 19 h 37 du dimanche au vendredi (Brow.X, 2026-11-30 et 2026-12-17 ; avant : 11 h 07 et 16 h 07 du lundi au vendredi), posés dans cron-job.org ;
les changer = modifier les tâches du cron externe (quatre avec la veille et le récapitulatif) (et `jobs/veille.ts`, qui contrôle ces créneaux). Pas de créneaux réglables dans
l'application : chaque exécution GitHub coûte des minutes, et deux passages par jour suffisent au volume (≈ 20 demandes).
