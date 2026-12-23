# Architecture · note de décision

Statut : exécution décidée par Simon le 2026-11-10 (GitHub Actions, dépôt privé `virtuoseweb/browx-sav` ; Neon, projet dédié `browx-sav`, Francfort). Dernière mise à jour : 2026-11-10 (§12 : base, mode brouillon, tickets de test). Cadence de deux passages par jour : 2026-10-29.
Objectif double : faire fonctionner le SAV de Brow.X de bout en bout, et produire une étude de cas réelle en production, réutilisable pour les prochains projets et les rendez-vous de prospection.

## 1. Exigences qui décident

1. **Tourner sans le Mac, du lundi au vendredi** (réponse de Brow.X, 2026-10-29 : système 5/7, commandes préparées du lundi au vendredi). Un e-mail du samedi est traité le dimanche à 11 h (passage ajouté par Brow.X le 2026-12-17), celui du dimanche matin au passage de 11 h ou de 19 h 30. Les congés, ponts et jours fériés de Brow.X ne bloquent pas les envois au client (Brow.X, 2026-11-10) ; le week-end n'a pas été demandé : inchangé, question ouverte.
2. **Deux passages par jour, du dimanche au vendredi** (décision de Simon, 2026-10-29 : un chargé de SAV humain fait deux sessions par jour, pas un traitement continu ; horaires fixés par Brow.X le 2026-11-30 : 11 h et 19 h 30 du lundi au vendredi et 19 h 30 le dimanche, plus de passage à 16 h ; 11 h aussi le dimanche depuis la décision de Brow.X du 2026-12-17 : 11 h et 19 h 30 du dimanche au vendredi).
   Chaque passage lit Gmail et Futurlog par interrogation (Futurlog n'a pas de webhook ; ≈ 20 e-mails/jour) et applique tous les process.
3. **Dédoublonner de façon transactionnelle** : Futurlog ne permet pas de relire les tickets (doc), donc notre base est la seule garantie contre deux tickets pour une commande.
4. **Logique testable et rejouable** : la table de décision doit se rejouer sur des e-mails passés pour mesurer avant la mise en service.
5. **Réutilisable** : cœur de logique commun à tout e-commerce ; connecteurs propres à Brow.X.
6. **Mesure dès le premier jour** : volume, temps de traitement, cas résolus seuls, exceptions, relances client, coût IA ; journal par cas, export anonymisable pour l'étude de cas.

## 2. Décisions proposées

| Question | Verdict | Raison |
| --- | --- | --- |
| Mac local en production | **Non** (oui pour rejeu et mode ombre) | la veille du Mac arrête le SAV ; exigence 1 |
| Offre gratuite AWS en production | **Non** | la page AWS lue le 2026-10-24 indique un compte qui se ferme après 6 mois ou à épuisement des crédits (≈ 100 à 200 $), sauf passage au plan payant ; un SAV client ne peut pas reposer sur cela. Un compte AWS payant reste possible, avec plus d'exploitation (réseau, mises à jour) pour un petit service. |
| Exécution | **Tâche planifiée deux fois par jour**, pas de conteneur toujours actif **[proposé : GitHub Actions, dépôt privé]** | exigence 2. GitHub Actions : planification native, secrets chiffrés, quelques minutes par jour dans l'offre gratuite ; la doc du 2026-10-29 prévient qu'une tâche planifiée « can be delayed during periods of high loads », acceptable à cette cadence ; exécution hors UE (sous-traitant à déclarer). Vercel Hobby était exclu pour le moteur : « restricted to non-commercial personal use only » (fair use, lu le 2026-10-29) ; le moteur reste sur GitHub Actions. Pour l'application de pilotage, l'hébergement retenu est Vercel Hobby, par décision de Simon du 2026-11-11, en connaissance de cause (`docs/application.md` §5). |
| Google Sheet comme base d'état | **Non** | pas de contrainte d'unicité ni de transaction : doublons de tickets possibles (exigence 3). Acceptable seulement comme vue en lecture pour Brow.X ; le récapitulatif quotidien par e-mail suffit probablement. |
| Base de données | **Postgres hébergé, Neon Free en région Francfort** **[proposé]** | une tâche planifiée n'a pas de disque persistant, et la base contient des données clients : ni dans git, ni dans un cache CI. Avec deux réveils par jour, la suspension après 5 minutes de Neon devient un atout : quelques CU-heures par mois sur les 100 gratuites, 1 Go par projet (page tarifs lue le 2026-10-29). Francfort et Londres sont proposées ; disponibilité en offre gratuite à confirmer à la création. Contraintes d'unicité et transactions couvrent l'exigence 3 ; Postgres sert aussi le futur cockpit. Shopify n'est pas la base : étiquette et note sur la commande comme vue pour l'équipe seulement. |
| n8n | **Pas en couche principale** | voir §3 |
| Couche de code | **Un service TypeScript** + tâche planifiée | une seule couche à maintenir ; tests et rejeu possibles |
| Formulaire du site | **Accélérateur, pas prérequis** | voir `formulaire-contact.md` ; la mise en service commence sur les e-mails tels qu'ils arrivent |
| Claude Platform (API Messages) | **Oui** | une seule étape LLM par e-mail : intention + extraction, sortie JSON validée (sorties structurées, pas d'outil forcé) |
| Claude Managed Agents | **Non en V1** | voir §8 |
| CRM léger sur Google Sheet | **Non** | la base Postgres est déjà le registre des cas ; voir §2 (ligne Google Sheet) |
| Application avec interface | **Oui** (décision de Simon, 2026-11-11) | application de pilotage dans `application/` : conception et phases dans `docs/application.md`, pile et lancement au même endroit ; le moteur reste sans interface |

## 3. n8n : conditions

La table de décision, le contrôle d'identité et le dédoublonnage doivent vivre dans du code testé et rejouable, avec l'état dans une vraie base.
Placer n8n devant ajouterait une couche de liaison sans rien retirer. À préférer seulement si quelqu'un d'autre que Simon doit modifier
les flux visuellement, ou pour un prototype jetable. Le serveur MCP n8n ne s'est pas connecté pendant cette session : à relancer si n8n est retenu.
Les conditions de licence de n8n pour un hébergement au service d'un client : non vérifiées ici.

## 4. Forme du système

```
core/          logique commune : types de cas, table de décision, identité, dédoublonnage, modèles de messages, mesures
connectors/    propres à Brow.X : shopify, futurlog, gmail
jobs/          un seul passage (deux fois par jour) : Gmail, Futurlog, colis immobiles, récapitulatif ; échéances des conversations (jobs/echeances.ts, en ombre, non branché)
store/         Postgres : cases, messages traités, actions, relances, paramètres (dont interrupteur d'arrêt)
eval/          rejeu sur e-mails anonymisés, critères de mise en service, export pour l'étude de cas
```

Le LLM n'est appelé que par `core` (classification et extraction) et ne reçoit aucun outil d'écriture. Il ne rédige aucun message : seuls les modèles écrits par Brow.X partent (décision de Simon, 2026-11-06).
Modèle et coûts : à trancher par évaluation, avec le skill `claude-api` chargé avant d'écrire un identifiant de modèle.

## 5. Hébergement par phase

| Phase | Où | Pourquoi |
| --- | --- | --- |
| Sondes, rejeu, mode ombre | Mac local | lecture seule, aucune exigence de continuité |
| Autonomie (cas C d'abord) | tâche planifiée à 11 h et à 19 h 30 du dimanche au vendredi, heure de Paris (deux sessions par jour, décision de Simon, 2026-10-29 ; horaires de Brow.X, 2026-11-30, qui remplacent 11 h et 16 h, puis 11 h aussi le dimanche, 2026-12-17) ; le passage du lundi reprend le samedi grâce au curseur ; planification à exprimer en heure de Paris ou à recaler aux changements d'heure si la plateforme ne connaît que l'UTC, sur les comptes de l'agence | exigences 1 et 2 ; proposition : GitHub Actions + Neon Free, à confirmer avant création des comptes |

Conséquences d'une exécution par passages :
- **Curseur persistant** : `GetShipments` et Gmail repartent de la dernière exécution réussie enregistrée en base, jamais de « maintenant moins 12 h ». Un passage retardé ou manqué ne perd rien.
- **Spam** (SPAM-REMONTE-1223, demande de Brow.X) : avant de lister la boîte de réception, le passage lit le Spam des 14 derniers jours (`jobs/spam.ts`), sort (`messages.modify`, SPAM retiré, INBOX ajouté, portée `gmail.modify` déjà accordée) les seuls messages reconnus comme venant d'une cliente et les décide au même passage, hors curseur. Mémoire sans migration (`curseurs`, `spam:remonte` : identifiants et codes). Réglage `spam_remonte` (absent = ouvert), rien n'est écrit en ombre. `getThread` écarte tout message en Spam pour **tous** ses appelants : un message laissé en Spam n'est ni montré ni gardé.
- **Verrou en base** : un passage refuse de démarrer si un autre tourne (relance manuelle et passage planifié). La clé d'intention d'écriture reste obligatoire.
- **Précision du dernier mouvement** : environ une demi-journée, puisque le changement d'état Futurlog est daté au passage qui le voit. Compatible avec le seuil de 2 jours ouvrés.
- **Un seul passage pour tout** : e-mails, colis immobiles et récapitulatif dans la même exécution, sans autre tâche planifiée. Relance : une seule, vers la cliente, à échéance (H7, `jobs/echeances.ts`, en ombre et pas encore branché au passage) ; aucune vers Futurlog (H10 c).
- **Passage manquant** : plus aucun processus ne tourne pour le remarquer. Un récapitulatif absent vaut alerte (mode d'emploi), et l'échec d'une exécution déclenche la notification d'échec de la plateforme.
- **Fermetures et jours fériés** (Brow.X, 2026-11-10) : Brow.X accepte les envois pendant ses congés, ses ponts et les jours fériés ; ni la fermeture déclarée ni un jour férié ne bloquent plus un envoi. T1 reste interdit un jour non ouvré de Futurlog (aucun enlèvement, « aujourd'hui » serait faux), et tous les délais restent comptés en jours ouvrés. Le calendrier du service est aligné (`routage.md` R15 b, C2).
- **Cas urgents** (annulation, changement d'adresse) : règle de Brow.X (2026-10-29) selon l'état Futurlog, dans `capacites-sav.md` (ligne « Annulation ») : « transmise logistique » → annulation directe par Brow.X ; « en préparation » ou « préparée » → ticket Futurlog ; « Colisé » → trop tard. Futurlog prépare de 21 h la veille à 15 h : une commande passée après 15 h reste « transmise logistique » jusqu'à 21 h, et le passage de 19 h 30 (depuis le 2026-11-30 ; avant : 16 h) est le dernier à pouvoir l'annuler directement. Aucun passage du matin ne précède la préparation.

## 6. Propriété de l'infrastructure (décidée)

Le compte qui héberge (Brow.X ou l'agence) détermine :
- le rôle RGPD (l'hébergeur est sous-traitant de Brow.X, accord de traitement à signer) ;
- la passation en fin de mission et la facturation des coûts de fonctionnement ;
- qui paie l'API Claude, l'hébergement et la base.

**Décision de Simon (2026-10-24) : (a) comptes de l'agence au départ**, coûts refacturés à Brow.X. L'option (b), comptes de Brow.X avec accès délégué, reste possible plus tard.

Conséquences :
- l'agence est sous-traitant de Brow.X : accord de traitement des données à signer avant le premier traitement de données réelles, liste des sous-traitants ultérieurs (hébergeur, base, API Claude, Google) ;
- coûts de fonctionnement à refacturer (hébergement, base, API Claude) : suivre la dépense par client dès le début ;
- portabilité : aucune dépendance propre à un hébergeur dans `core` ; configuration par variables d'environnement ; export de la base documenté, pour pouvoir passer en (b) ;
- les accès clients (Shopify, Futurlog, Gmail) restent des accès délégués et révocables par Brow.X.

## 7. Mesure et étude de cas

- Avant (à relever sur Brow.X) : tickets « où est mon colis » par semaine, temps moyen par ticket, délai de première réponse.
- Après : cas traités seuls, exceptions, relances client après réponse, délai de première réponse, coût IA par cas, tickets Futurlog ouverts puis résolus.
- Journal par cas (entrées, règle, actions, identifiants) ; export avec données personnelles retirées.

## 8. Pile retenue et pourquoi pas Managed Agents

| Couche | Choix | Remarque |
| --- | --- | --- |
| Exécution | TypeScript lancé par une tâche planifiée deux fois par jour (GitHub Actions proposé) | une seule application, aucun serveur à maintenir ; exécution hors UE à déclarer comme sous-traitant |
| Base | Postgres, Neon Free en région Francfort (proposé) | un projet Neon par client : isolation simple, export `pg_dump` pour la passation ; ORM Drizzle (dialecte Postgres) |
| LLM | API Messages, sorties structurées ; Haiku 5.5 pour tous les appels (`TOUT-HAIKU-1219`, Brow.X, 2026-12-19) | ordre de grandeur : ≈ 3 000 tokens en entrée, 300 en sortie par e-mail, ≈ 600 e-mails/mois : environ 0,3 $/mois avec Haiku 5.5 et 5 $/mois avec Sonnet 5.5 aux prix de la page API du 2026-10-06 (hypothèses de tokens à mesurer) |
| E-mail | API Gmail, boîte dédiée, étiquettes `SAV/…` comme machine à états | le formulaire natif envoie un e-mail à champs nommés : parseur déterministe, LLM en repli pour les e-mails libres |
| Données commande | API Shopify Admin, app personnalisée en lecture | aucun remboursement par le service, jamais (Brow.X, 2026-11-10) ; autre écriture seulement si une politique l'exige |
| Logistique | API Futurlog (expéditions, tickets) | voir `flux-ou-est-mon-colis.md` §6 |
| Tests | Vitest ; rejeu sur e-mails anonymisés | critères de mise en service chiffrés avant |

Pas de Managed Agents en V1 : il sert à faire tourner une boucle d'agent ouverte dans un bac à sable hébergé (bash, fichiers). Ici le travail
est un pipeline déterministe avec une seule étape LLM, et une liste fermée d'actions exécutées par du code. Donner une boucle d'agent
autonome contredit ce garde-fou et ajoute une dépendance bêta. À réexaminer plus tard pour des tâches ouvertes (rapport hebdomadaire d'analyse
des tickets, tri des exceptions).

Écriture avant appel (au plus un ticket par commande) : avant d'appeler Futurlog, le service écrit une intention d'action avec une clé unique
(commande + type d'action). Si le processus s'arrête entre l'appel et l'enregistrement du résultat, l'intention reste sans résultat : le cas passe
en exceptions au lieu d'être rejoué, puisque Futurlog ne permet pas de relire les tickets.

## 9. Schéma

```
Client ─ e-mail ─▶ Gmail (boîte SAV dédiée)
                     │  passage planifié, deux fois par jour
                     ▼
        ┌────────── service TypeScript (tâche planifiée) ────┐
        │ 1. lire le fil, écarter réponses auto/rebonds    │
        │ 2. LLM : intention + n° de commande (JSON validé)│
        │ 3. lire Shopify et Futurlog                      │
        │ 4. core : identité + table de décision (code)    │
        │ 5. écrire l'intention d'action (clé unique)      │
        │ 6. exécuter : ticket Futurlog / réponse Gmail    │
        └──────┬──────────────────────────────┬────────────┘
               ▼                              ▼
        Postgres (Neon)               hors périmètre ou doute
        (cas, actions, relances,      → étiquette Gmail + alerte
         journal, interrupteur)
 récapitulatif : dans le même passage ─▶ e-mail à Brow.X (aucune relance Futurlog à échéance, H10 c)
```

## 10. Réutilisation

`core/` ne connaît ni Shopify ni Futurlog ni Gmail, seulement des interfaces (« commande », « expédition », « message »). Les connecteurs de Brow.X
les implémentent. Pas d'effort de généralisation avant le deuxième client : seulement cette frontière et le journal par cas.

## 11. Connexions persistantes (configurées une fois)

Le service n'utilise **aucune session de navigateur** (ni MyFuturLog, ni le portail support Futurlog, ni l'admin Shopify) : des cookies
expirent et un robot de navigation casse au moindre changement d'écran. Il n'utilise que des identifiants d'API, posés une fois dans
les secrets du service :

| Système | Identifiant | Durée | Renouvellement | Ce qui peut le couper |
| --- | --- | --- | --- | --- |
| Gmail | refresh token (app Interne, `gmail.modify`) | sans expiration (app Interne, pas en « Testing ») | jeton d'accès d'une heure redemandé automatiquement | changement du mot de passe de la boîte, révocation, désactivation du compte, six mois sans usage |
| Shopify | ID client et secret de l'app « Brow.X SAV » | permanents | jeton d'accès de 24 h redemandé automatiquement (`client_credentials`) | désinstallation de l'app, rotation du secret |
| Futurlog | login `myriam.bendjillali` (puis utilisateur dédié) et clé | permanents | aucun | désactivation de l'utilisateur, nouvelle clé |
| Claude | clé API | permanente | aucun | révocation, plafond de dépense atteint |

Vérifié le 2026-10-29 : le refresh token Gmail créé la veille et l'échange Shopify fonctionnent toujours sans intervention.
Une coupure ne doit jamais être silencieuse : chaque échec d'authentification arrête les actions du système concerné, part en
alerte immédiate (e-mail à Simon) et figure dans le récapitulatif quotidien, avec la marche à suivre (relancer
`scripts/gmail-authorize.mjs`, réinstaller l'app, demander une clé à Futurlog).
Le statut des tickets Futurlog, visible seulement dans l'interface MyFuturLog, n'est pas lu par le service : il s'appuie sur les
réponses reçues par e-mail (d'où l'utilisateur API dédié dont l'e-mail est la boîte SAV) ; une méthode d'API de lecture des tickets
est à demander à Futurlog.

## 12. Base, mode brouillon et tickets de test (2026-11-10)

### Schéma (`store/schema.ts`, migrations `store/migrations/`)

Aucun texte client en base : identifiants Gmail, n° de commande, codes, empreintes, dates et états. Migrations : `0000_init`, puis
`0001_brouillons_et_r4`, purement additive (régénérée hors ligne avec `drizzle-kit generate` avant toute application ; dernière
régénération le 2026-11-10 pour `brouillons.fil_gmail_cree`, seule différence avec la version précédente), `0002_envois_et_tickets`,
additive, et `0003_mode_envoi`, qui remplace seulement la contrainte `passages_mode` (ajout de `envoi`). Seuls
`store/migrer.ts` (`node --env-file=.env store/migrer.ts`) et le passage planifié migrent ; les CLI manuels vérifient que leurs tables
existent (`exigerTables`, `store/db.ts`) et sinon s'arrêtent sur la commande à lancer.

| Table | Rôle | Écrite par |
| --- | --- | --- |
| `passages` | une exécution : statut, `mode` (ombre, brouillon ou envoi depuis 0003 : plafond du passage), comptes, erreur courte | `jobs/passage.ts` |
| `curseurs`, `parametres` | dernier instant lu par source ; réglages : `interrupteur_arret`, `plafond_envois_passage`, `mode_cron`, `mode_flux_N`, `envoi_actif`, `disjoncteur_flux_N` (phase 2 ci-dessous) | `jobs/passage.ts` (curseurs) ; réglages posés à la main ou par l'application (phase 6) |
| `fils` | état du fil (machine à états), dernier message traité, `echecs` : passages de suite où le fil n'a pu être lu ou routé (remis à 0 par une décision) | `jobs/passage.ts` |
| `decisions` | une décision par (message, version du routeur) ; colonnes ajoutées par 0001 : `numeros_extraits` (n° lus dans le fil, R4, R11 f), `demandeur_hache` (HMAC à clé de l'adresse, jamais l'adresse), `variante`, `modele`, `prenom_present` (le prénom n'est jamais stocké) | `jobs/passage.ts` |
| `observations_colis` | dernier état Futurlog vu par commande (immobilité) | `jobs/passage.ts` |
| `intentions_action` | écriture avant appel, une par (commande, type) | `jobs/ticket-essai.ts` seulement aujourd'hui |
| `brouillons` | un brouillon Gmail créé ou tenté par décision : statut (`cree`, `variable_manquante`, `erreur`, `supprime`, `envoye`), `detail` court (`hors_fil`, `deja_absent`, `envoi_possible`, `acquitte`, `creation_verifiee`…), id Gmail, `fil_gmail_cree` (fil où Gmail l'a rangé, nullable), `empreinte` (HMAC à clé du corps normalisé, jamais le texte) | `jobs/brouillons.ts`, `jobs/nettoyer.ts` |
| `tickets_simules` | ticket F1 à F5 qu'aurait ouvert le service, rendu mais jamais envoyé ; `modele` null si une variable manque | `jobs/brouillons.ts` |
| `tickets_test` | ticket Futurlog de test réellement ouvert, suivi de la demande de fermeture | `jobs/ticket-essai.ts` |
| `alertes` | journal des alertes (0006) : `type` (`disjoncteur_ouvert`, `disjoncteur_ouvert_manuel`, `disjoncteur_ferme`, `passage_manquant`, `controle_en_echec` (0007)), `flux` (null : global), `detail` court sans donnée client, `envoyee_le`, `acquittee_le` ; écrite même e-mail coupé | `jobs/disjoncteur.ts`, `jobs/veille.ts` ; `envoyee_le` par `jobs/actions.ts` |

### Réglages par flux et mode du cron (phase 2, 2026-11-11)

Réglages en base (`parametres`), absents = position sûre, valeur inconnue = erreur qui nomme la clé, jamais une position supposée
(`store/db.ts`) :

| Clé | Valeurs | Absente |
| --- | --- | --- |
| `mode_cron` | `ombre`, `brouillon`, `envoi` : mode du passage planifié, lu après le verrou, l'interrupteur et les migrations | ombre |
| `mode_flux_N` (`mode_flux_1` à `mode_flux_4`) | `ombre`, `brouillon`, `envoi` | ombre |
| `envoi_actif` | `oui` (seul à ouvrir), `non` | envoi coupé |
| `disjoncteur_flux_N` | `ouvert` (flux coupé), `ferme` | fermé |
| `alertes_actives` | `oui` (seul à ouvrir l'e-mail d'alerte et de récapitulatif), `non` | e-mail coupé |
| `alertes_destinataires` | liste d'adresses de l'équipe, séparées par virgule ou point-virgule | aucun envoi |

Le mode du passage (`--mode`, entrée du workflow manuel, ou `mode_cron`) est un plafond : `ombre < brouillon < envoi`. Le mode effectif
d'une décision est le plus bas du passage et de `mode_flux_N`, N lu dans le préfixe `flux_N` de sa route (`flux_1_A2` et `flux_1_C`
donnent `flux_1`). Route hors flux (`modele_brow_x`, `exception`, `aucune_action`) : ombre, aucune action ; T6 (e-mail A) et T9 sortent
sur `modele_brow_x` et ne reçoivent donc plus de brouillon. Le cron n'a plus de mode imposé par le code : il suit `mode_cron`.
`envoi_actif` et `disjoncteur_flux_N` ne sont lus aujourd'hui par aucun écrivain : `reglagesAvantEcriture(db, flux)` les relit en une
requête avec `interrupteur_arret` et `mode_flux_N`, pour le module d'écriture de la phase 3, juste avant chaque appel. En envoi effectif,
rien n'était écrit tant que ce module n'existait pas ; `jobs/actions.ts` existe depuis le lot 3 et le disjoncteur est calculé automatiquement depuis le lot 4 (`docs/application.md`, phase 4).

### Mode brouillon

Passage manuel (`node --env-file=.env jobs/passage.ts --mode brouillon`, ou le lancement manuel du workflow avec `mode: brouillon`),
ou cron avec `mode_cron` à brouillon. Le brouillon exige aussi `mode_flux_N` à brouillon ou envoi pour le flux de la décision : sans
réglage, aucun brouillon. Après chaque décision qui porte un modèle et dont le mode effectif est brouillon, `jobs/brouillons.ts` rend le modèle et pose un
brouillon Gmail dans le fil d'origine, adressé à la boîte SAV seule (From et To), corps qui commence par la ligne de test ; jamais
envoyé, aucune fonction d'envoi dans `connectors/gmail-brouillons.ts`. La ligne `brouillons` est écrite avant `drafts.create`, avec
l'empreinte du corps, puis complétée ; une création sans résultat connu (coupure, 5xx, réponse 2xx illisible ou sans id) garde un
détail `creation_…` et un id null. Les tickets de la route sont seulement simulés (`tickets_simules`). Plafond : 80 créations par passage.

Empreintes à clé (`core/hachage.ts`) : `brouillons.empreinte` et `decisions.demandeur_hache` sont des HMAC-SHA256 avec la clé
`SAV_CLE_HACHAGE` (environnement et secret du workflow, 32 caractères au moins, jamais en base ni dans un journal). Un sha256 nu se
retrouvait par dictionnaire : le corps d'un brouillon porte le prénom, et l'adresse se devine. La clé n'est exigée qu'à l'appel
(importer `store/db.ts` ne la demande pas). La changer invalide les empreintes en cours : `jobs/nettoyer.ts` refuserait de supprimer
les brouillons existants (`brouillon_etranger`) et R4 ne rapprocherait plus un demandeur de ses décisions passées ; nettoyer avant
toute rotation.

Preuve de propriété avant suppression (`supprimerBrouillon`) : le brouillon relu n'a qu'un destinataire, la boîte, ni Cc ni Bcc, son
texte commence par la ligne de test et son empreinte égale celle de la création. Normalisation identique des deux côtés : fins de ligne
en LF, espaces de fin de ligne retirés, blancs de tête et de fin retirés, NFC (Gmail peut rendre du CRLF, `decoderMessage` retire les
blancs extrêmes). Toute autre retouche, même d'une ligne, fait refuser la suppression (`brouillon_etranger`, aucun DELETE).

### Rejeu (`--rejeu <jours>`, 2026-11-10)

Un passage ordinaire sur des fils déjà traités décide surtout `fil_humain` (35 fils sur 50 au premier essai réel) : l'équipe a
répondu, aucun modèle n'est choisi. Le rejeu décide chaque fil comme au moment du message de la cliente, puis le rapport le compare à
ce que l'équipe a répondu. `--rejeu N` (N de 1 à 30), avec `--mode brouillon` ou `--mode ombre` (le brouillon suit `mode_flux_N`), lancé à la main seulement :
`GITHUB_EVENT_NAME=schedule` le refuse, et le workflow manuel ne le propose pas.

- Liste `in:inbox` des N derniers jours (sans curseur), au plus 60 fils (`choisirFils` : les plus anciens si le plafond est atteint,
  donc les plus récents manquent avec un N large).
- Chaque fil, sans nos brouillons de test, est coupé par `couperAvantReponse` (`jobs/entree.ts`) : messages gardés jusqu'au dernier
  message client qui précède le premier message de l'équipe (adresse ou domaine de la boîte, ou libellé SENT, brouillon de l'équipe
  compris) postérieur à une demande ; une réponse automatique ou un rebond n'est pas une demande. Les messages de l'équipe qui ouvrent
  le fil restent (le fil reste alors HUMAIN). Fil sans réponse : inchangé.
- Aucune lecture ni écriture de l'état stocké : ni `fils.etat` ni `echecs` (un fil illisible compte `erreur_lecture`, jamais
  `lecture_impossible`), pas de `deja_decide`, ni R4 (n° connus du demandeur) ni R11 f (cas enregistrés) lus en base ; seuls les fils
  du passage nourrissent R4, R11 f et les doublons. `observations_colis` est lu et écrit comme d'habitude : c'est l'observation réelle
  du jour.
- Décisions enregistrées avec la version `<version>-rejeu` (pas de conflit d'unicité avec un passage ordinaire du même message) ;
  `passages.comptes` porte `rejeu: 1` et `jours`. Aucun curseur écrit (`clotureDuPassage`).
- Mode brouillon : le brouillon est posé dans le fil réel, il s'affiche donc après les réponses de l'équipe (voulu).
- Rapport : la décision de rejeu est comparée à la seule première réponse de l'équipe après le message décidé ; l'en-tête donne le
  mode, le rejeu, les jours et la limite des lectures du jour.

Limites :
- `maintenant` reste l'instant réel : Futurlog et Shopify sont lus le jour du passage. L'état du colis, l'immobilité, les
  remboursements et retours sont ceux d'aujourd'hui, pas ceux du jour du message.
- R4 et R11 f ne voient pas les décisions antérieures au message en base, et portent sur toute la fenêtre du rejeu : deux fils à trois
  semaines d'écart se traitent comme un même passage (exceptions en plus, `commande_deja_traitee`, doublons).
- Les décisions `-rejeu` restent en base : `numerosDuDemandeur` et `requeteAutreCas` (`store/db.ts`) ne filtrent pas la version, les
  passages ordinaires suivants les lisent en R4 et R11 f. Un rejeu peut créer la ligne `fils` d'un fil jamais vu (état NOUVEAU, sans
  dernier message), sans effet sur sa décision ordinaire.
- Relancer le même rejeu sans nettoyer réécrit la décision (même message, même version), la rattache au nouveau passage et repose
  les brouillons.

Procédure d'un essai sur des données réelles :
1. `node --env-file=.env jobs/passage.ts --mode brouillon --rejeu N --force` (après `store/migrer.ts` sur une base neuve ; `--force`
   hors créneau). Sans `--rejeu`, le même passage décide les fils comme le cron.
2. `node --env-file=.env jobs/rapport.ts --passage <id>` : écrit `data/rapports/rapport-passage-<id>.md` (ignoré par git ; peut
   contenir des n° de commande et de suivi) : totaux, routes, motifs, coûts, tableau par décision (brouillon, tickets simulés, réponse
   de l'équipe comparée au modèle), tickets simulés re-rendus, tickets de test. Lectures seulement.
3. L'équipe relit les brouillons dans Gmail, sans les envoyer.
4. `node --env-file=.env jobs/nettoyer.ts` : vérifie d'abord par `users.getProfile` que le jeton est celui de `SAV_MAILBOX` (sinon arrêt
   sans DELETE ni mise à jour), supprime chaque brouillon `cree` après la preuve de propriété et le marque `supprime`. Un brouillon déjà
   absent fait relire son fil d'origine, puis son fil réel (`fil_gmail_cree`, s'il diffère : brouillon `hors_fil`), puis les fils
   trouvés par une recherche dans toute la boîte (`in:sent "<ligne de test>"`, une fois par nettoyage). Preuve d'un envoi (statut
   `envoye`, journal explicite, à signaler à Simon) : un message SENT qui commence par la ligne de test et dont l'empreinte (HMAC du
   texte) égale celle de la ligne, dans ses deux fils s'il est daté (`internalDate`) après `cree_le`, ou dans un fil trouvé par la
   recherche. Envoi possible (statut `envoye`, détail `envoi_possible`, journal « envoi possible : vérifier à la main que ce n'est pas
   notre brouillon ») : un message SENT à ligne de test postérieur à `cree_le` d'une autre empreinte (brouillon retouché), dans ses
   fils ou un fil trouvé ; à défaut, un message SENT de ses fils postérieur à `cree_le` (ligne de test retirée ; une réponse de l'équipe
   ne s'en distingue pas). Un message rattaché à une autre ligne (son empreinte, ou retenu comme preuve exacte pour une autre ligne de
   ce nettoyage) ne compte jamais ; un envoi possible peut alerter plusieurs lignes, c'est le sens sûr. Sinon `deja_absent`. Une
   recherche ou une relecture en échec compte un échec et garde la ligne.
5. `node --env-file=.env jobs/nettoyer.ts --verifier` : compte les lignes restantes, celles encore présentes dans Gmail, les créations
   sans résultat connu et les envois non acquittés. Sortie 0 seulement si tout est nul. Deux commandes, base seule (ni Gmail ni clé),
   soldent ce qui compte :
   - envoi prouvé ou possible, après vérification dans les messages envoyés et signalement à Simon s'il s'agit de notre brouillon :
     `node --env-file=.env jobs/nettoyer.ts --acquitter <id>` pose `detail` `acquitte` (statut `envoye` inchangé, trace de
     l'incident) ;
   - création sans résultat connu (détail `creation_…`, aucun id Gmail), après recherche à la main dans les brouillons de la boîte
     (ligne de test en tête ; un brouillon trouvé se supprime à la main) : `node --env-file=.env jobs/nettoyer.ts --solder <id>` pose
     `detail` `creation_verifiee` (statut inchangé) ; la ligne cesse de compter.

   Les sorties listent les ids à acquitter et à solder. Jusque-là, le nettoyage et `--verifier` sortent en 1. Le rapport (`jobs/rapport.ts`) liste les envois, acquittés ou non, avec le
   fil réel ; le tableau des fils montre le détail (`envoi_possible`, `creation_…`).

### Route d'ombre fil_humain (`jobs/ombre-humain.ts`, migration 0023, 2026-11-13)

Une décision réelle `exception`/`fil_humain` (R11 a) masque ce que le routeur aurait choisi : l'équipe a répondu avant le passage.
Pour chaque fil dont c'est la PREMIÈRE décision du routeur (ni exécuteur `envoi:`, `ticket:`, `decision:`, `manuel:`, ni `-rejeu`, ni
`+fil:`), décidée depuis moins de 3 jours, l'ombre recalcule la route sur le fil coupé avant la réponse de l'équipe (`couperAvantReponse`) et
l'écrit dans `routes_ombre` (`store/schema-ombre.ts`, hors de la version du routeur), une ligne par décision, jamais réécrite.

- Job `ombre` de `.github/workflows/passage.yml`, après le job du passage dans le même run (cron, `planifie`, `courant` ; jamais après une
  annulation), `continue-on-error`, pas `Ombre fil_humain` limité à 5 minutes (tué au-delà ; la ligne `passages` restée `en_cours` est
  close par le passage suivant). Les 20 minutes du passage restent les siennes.
  Interrupteur `ombre_humain_active` en base : `oui` exact ouvre, absent ou toute autre valeur coupe ; posé par l'administration seule
  (absent des réglages de l'application). Coupé, ou arrêt global, ou table absente : ni verrou, ni écriture, ni appel externe. Ouvert : un
  verrou propre à l'ombre (clé distincte de celle du passage) est tenu tout le calcul, une seconde exécution (rattrapage local) sort sans rien.
- `executerPassage` en rejeu, sans extension d'écriture : le stockage n'offre que `observer` (lecture seule de `observations_colis`) et
  `enregistrer` (`routes_ombre`) ; toute autre méthode lève. Aucune ligne `decisions`, aucun état de fil, curseur, envoi, brouillon ni
  ticket. Ligne `passages` marquée `rejeu`, `ombre_humain` dès l'ouverture (vues, veille et disjoncteur l'écartent). Verrou du passage
  tenu le seul temps d'ouvrir cette ligne : le calcul ne retarde aucun passage `manuels`, `fil` ou `campagne`.
- Au plus `ombre_fils_par_passage` fils par exécution (réglage de la page Réglages, 1 à 100, `store/ombre-fils.ts` : sa valeur de départ y vit seule, `docs/exploitation.md` §3.6 ; le job la lit à chaque exécution en chaîne, illisible ou lecture en échec = exécution arrêtée avec une erreur) (≈ 2 appels de classifieur par fil, 0 quand le routeur sort sans classifieur), un appel d'`executerPassage`
  par fil (lot de 1 : doublons et citations croisées ne dépendent jamais de la composition du lot), Futurlog lu une fois par exécution.
- Tentatives (`essais_ombre`, même migration) : une tentative est comptée juste avant le calcul de chaque cible (une cible jamais atteinte ne
  compte rien), au plus une par 12 heures (une panne globale ou le cron doublé n'en brûlent pas plusieurs). Les cibles jamais tentées passent
  d'abord ; une cible sans issue (fil illisible, classification reportée, plantage) cède sa place, et sort des cibles à 3 tentatives ou
  quand sa décision quitte la fenêtre de 3 jours (cible perdue, comptée par la mesure ; un rattrapage peut encore la calculer). Échec définitif du classifieur : ligne `classification_absente`. Erreur fatale : passage en échec.
- Version de l'ombre : fichiers décisifs et modèles effectifs, sans les réglages `mode_<flux>` (l'ombre calcule sans mode : ouvrir un flux
  ne remet pas la mesure à zéro).
- `meme_message` faux : la cliente a réécrit après la réponse de l'équipe, l'ombre a décidé un autre message ; à exclure de la mesure.
- Lecture par l'application (lot « Demandes justes ») : l'onglet « Traitées par le service » et le journal d'une demande lisent la dernière ligne d'ombre d'une demande (`meme_message` vrai) par les deux seules sorties de `store/ombre-humain.ts` (`ombreDuDossierSql`, `lireOmbreDesDossiers`) ; l'application ne nomme pas la table (garde `jobs/ombre-isolement.test.ts`). Lecture seule, hors décision, envoi et disjoncteur ; la migration 0023 doit être appliquée (comme pour toute table lue par la liste).
- Rattrapage des fils plus anciens : `node --env-file=.env jobs/ombre-humain.ts --rattrapage <jours ≤ 30> --max <fils ≤ 50>`, source
  `rattrapage`, refusé au cron et sur GitHub, jamais lancé sans accord de Simon.
- Mesure : `node --env-file=.env scripts/mesure-ombre.ts --sortie data/mesure-ombre.md` (lecture seule) : par flux et par source (jamais
  agrégées), pour la version courante de l'ombre seulement (le compte repart à zéro à chaque changement de version du routeur ; les
  versions antérieures sont listées en historique) : actions simulées vers un modèle, dont lues plus de 24 h après la décision, reste à
  observer (100, 300 pour `flux_1_A2`), débit sur 10 jours ou depuis le premier calcul de la version courante, durée restante. Tous les flux attendus sont listés, même à 0. Cibles
  abandonnées ; motifs de l'ombre ; feuille de revue avec version et délai de lecture compté depuis la réponse de l'équipe (ou la décision,
  si plus ancienne) (le verdict de Brow.X est écrit par l'avis sur la carte d'une simulation, voir « Simulations, avis et concordance » ; la feuille de revue de cette mesure reste sans verdict). Coût exact des classifieurs sur les passages d'ombre : chaque passage compte depuis
  le 2026-11-13 les jetons de A (Haiku 5.5) et de B (Sonnet 5.5 jusqu'au 2026-11-29, Haiku 5.5 depuis `TRI-B-HAIKU-1129`) par nature (`jetons_A_entree`, `_cache_ecriture`, `_cache_lecture`,
  `_sortie`, échecs compris), valorisés par `coutDesComptes` (eval/classify-run.ts, tarifs officiels) ; les passages d'avant ne
  portent que le total A+B (`tokens_entree`, `tokens_sortie`). `coutDesComptes` chiffre B au prix de Sonnet faute de modèle dans les comptes : majorant depuis le passage à Haiku (voir `docs/decisions-delegation.md`, `TRI-B-HAIKU-1129`) ; l'écran « Coûts IA » lit, lui, le modèle de chaque ligne `appels_ia`.

- Juge de concordance (`core/juge-concordance.ts`, `scripts/juge-concordance.ts`) : `node --env-file=.env scripts/juge-concordance.ts --sortie data/juge.md [--max 60]`
  (`--max` plafonne les requêtes envoyées à Claude, réessais compris, au plus 100 ; lecture seule de la base et de Gmail ; blanc par défaut : sans `--ecrire`, aucune écriture en base, voir « Simulations, avis et concordance »). Pour chaque ligne d'ombre dont l'équipe a répondu, un
  appel Sonnet 5.5 lit la vraie réponse de l'équipe et dit quel processus elle a exécuté (liste fermée) et quel besoin elle a traité ; la comparaison
  avec la route de l'ombre se fait en code (`comparer`). Le juge est aveugle : ni la route, ni le motif, ni le code de modèle, ni A et B, ni le flux
  n'entrent dans son prompt (test sur les paramètres envoyés). Exclus : fils déjà humains avant la demande (motif `fil_humain`) et lignes sans réponse
  de l'équipe lisible ; les lignes `meme_message` faux restent, marquées. Un désaccord est une divergence possible, à trancher par Brow.X, jamais
  une faute affirmée ; ce n'est pas un critère de mise en service. Limites : un seul tirage d'un modèle, aucune mesure de sa justesse (les
  indices team-label et message Futurlog ne la remplacent pas), un code de modèle sans processus attendu connu est non comparable (T2 admet enquête ou suivi, T6 précision ou livré non reçu : à confirmer par Brow.X ; les tickets F* ne sont pas stockés par la route d'ombre),
  le coût du juge est compté à part de celui du routeur.

Ne mesure pas : la divergence grave (jugement humain de Brow.X), l'état avant la réponse de l'équipe (Gmail, Futurlog et Shopify lus au
moment du calcul : quelques minutes après le passage pour la chaîne, plus tard pour une retentative, l'arriéré ou le rattrapage), R4 et
R11 f, l'envoi, la variance de A et B (un seul tirage).

### Ombre : fils repris par l'équipe et rang ouvert (lot L2, 2026-11-16)

- **Cibles élargies** (`store/ombre-humain.ts`, `requeteCiblesOmbre`) : en plus des fils dont la première décision est `fil_humain`, tout fil dont l'état est `HUMAIN`
  (réponse de l'équipe dans Gmail, ou prise de main depuis l'application : la lecture du fil les distingue) quelle que soit sa première décision, tant qu'aucun envoi
  (`planifie`, `prevu`, `envoye`, `ambigu`), ticket (`prevu`, `cree`, `ambigu`) ni brouillon (`cree`, `envoye`) réel n'existe sur le fil ou sur le dossier : le flux réel n'est jamais doublé.
  Envois manuels et campagnes (gestes de l'équipe) n'écartent pas. Une cible élargie n'écrit jamais `routes_ombre` ni l'intention affichée (la mesure de la première lecture
  reste celle de `fil_humain`) ; sa simulation de rang 1 ne remplace sa décision réelle (juge `requeteLignesJuge`, cartes `lireCartes`, `lireLignesMesure`) que quand elle a sa réponse de
  l'équipe. Sans réponse dans Gmail (prise de main depuis l'application), `jobs/ombre-humain.ts` n'écrit rien (compte `elargies_sans_reponse`) : un rang 1 sans réponse ne se
  fermerait jamais. La tentative reste comptée : la cible revient au plus `ESSAIS_OMBRE_MAX` fois, espacées de `ESPACEMENT_ESSAIS_H` heures, et une réponse arrivée entre-temps la
  simule ; au-delà (réponse Gmail plus d'un jour et demi après la prise de main), la mesure la compte en abandon (`requeteAbandonsOmbre`), rattrapable. Par sûreté, une telle ligne
  n'aurait ni carte, ni compte, ni rôle dans l'onglet Simulé (`lireCartes`, `lireLignesMesure`, `application/lib/simule-base.ts`) : la décision reste jugée, vue et comptée. Plafonds inchangés ; `compterCiblesOmbre` et les comptes du passage
  (`cibles_eligibles`, `cibles_laissees`, `cibles_elargies`) disent combien de fils le plafond laisse de côté.
- **Rang ouvert** (`jobs/ombre-rangs.ts`) : la cliente a écrit après la dernière réponse de l'équipe : un rang de plus en fin de liste, fil sans les messages de l'équipe, sans réponse
  associée (au-delà de `RANG_MAX`, compté en `horsRang`). Sa ligne est la seule que `ecrireSimulation` remplace (rang > 1 sans `reponse_equipe_le`) : la cliente réécrit, ou l'équipe répond
  (alors, entrée inchangée, `fermerRangOuvert` ne pose que les deux colonnes de réponse, sans appel d'IA). Le fil redevient cible quand `fils.dernier_message_le` dépasse la date du message simulé (`message_le`, à défaut le calcul) d'une ligne ouverte.
  Une ligne ouverte remplacée perd ses avis et son jugement (ils visaient un autre contenu) ; sa carte dit « Dernier message de la cliente, pas encore de réponse de votre équipe ».
- `scripts/mesure-ombre.ts` compte les fils HUMAIN couverts et non couverts.

### Simulations, avis et concordance (migration 0031, 2026-11-15)

Décision de Simon : le mode ombre est une simulation, et chaque simulation doit être visible pour être corrigée, comparée à ce que l'équipe a
réellement fait, puis itérée. Rien n'est envoyé, aucun brouillon, aucun ticket, aucune écriture externe : tout reste dans trois tables
(`store/schema-simulations.ts`), hors de la version du routeur.

- **Une simulation avant chaque réponse de l'équipe** (rang k, 1 à `RANG_MAX` = 8 ; les réponses au-delà sont comptées, jamais simulées).
  `jobs/ombre-rangs.ts` (`rangsDuFil`, pur) coupe le fil : rang 1, exactement `couperAvantReponse` ; rang k > 1, tous les messages de la cliente
  jusqu'à cette réponse, SANS les messages de l'équipe (le routeur ne simule pas un fil déjà repris : tout message de l'équipe pose HUMAIN). Une réponse ne
  fait un rang que si la cliente a écrit depuis la précédente. Chaque ligne garde le rang et `contexte_equipe_retire` ; la carte et le rapport disent
  « simulé sans vos réponses précédentes » dès k > 1. `jobs/entree.ts` et `core/` ne sont pas modifiés.
- **`simulations`** : une ligne par (conversation, rang, version de l'ombre), premier calcul gagnant, jamais réécrite (une version corrigée écrit ses
  propres lignes, ce qui permet de comparer les versions sur les mêmes conversations). Des faits structurés, en codes : route idéale et route d'aujourd'hui
  (`exception` si le sujet est bloqué), code de modèle, actions, motif, règles, étape d'arrêt, lectures A et B, n° de commande retenu, présence du prénom,
  signaux, familles, identité, version du routeur. Jamais un texte de cliente ni un nom (`codesBornes` borne chaque code). Le rang 1 double la première lecture
  (`routes_ombre`) par construction ; l'application ne lit jamais `routes_ombre`.
  Colonne `texte_inattendu` (migration 0034, nullable) : route, motif et `lu` du texte d'un fil à pièce jointe non demandée (`docs/routage.md` 3 ter) ; contrainte : jamais remplie hors du motif `piece_jointe_inattendue`, et aucune clé hors `route`, `motif`, `lu`.
- **`avis_simulations`** : « C'est juste » ou « À corriger » (attendu dans une liste fermée : T1 à T12, F1 à F5, `laisser`, `rien`, une note de 280 caractères au plus, refusée si elle contient `@`, `http:`, `https:`, `www.` ou cinq chiffres de suite : même motif en code et en contrainte de base),
  un avis par personne et par cible, modifiable. La cible est EXCLUSIVEMENT une simulation ou une décision réelle (`decision_id` XOR `simulation_id`, contraintes
  en base) : ce choix remplace un champ `genre`. Une contrainte refuse un « À corriger » sans attendu.
- **`concordances`** : ce que l'équipe a réellement fait selon le juge (`scripts/juge-concordance.ts --ecrire`), avec l'écart calculé EN CODE
  (`store/ecarts.ts`) : concordant, autre réponse, ticket manquant, ticket en trop, laissée mais automatisable, rien mais l'équipe a répondu, non comparable.
  « Ticket manquant » et « en trop » sont des déductions : l'API Futurlog ne lit pas les tickets. Une ligne par cible et par version du juge, remplacée à chaque nouveau jugement de cette version (supprimer puis insérer dans une transaction).
- **Écriture** : seul le pas d'ombre (`jobs/ombre-humain.ts`) écrit les simulations ; au plus deux par conversation du réglage `ombre_fils_par_passage` par exécution en chaîne (aucune constante séparée ; `RATTRAPAGE_MAX_SIMULATIONS` = 100 au rattrapage),
  les rangs non atteints sont repris à l'exécution suivante, sans nouvel appel pour un rang déjà simulé. Rattrapage de plusieurs réponses, jamais lancé sans accord de Simon :
  `node --env-file=.env jobs/ombre-humain.ts --rattrapage <jours ≤ 30> --max <fils ≤ 50> [--max-simulations <n ≤ 100>]`.
- **Carte « Le service aurait… »** sur la page d'une demande (`components/carte-service.tsx`, `lib/simulation-carte.ts`) : une par réponse de l'équipe, sous la conversation et avant
  « Répondre » (un seul point d'insertion dans `vue-equipe.tsx`). L'action complète est énoncée : réponse rendue avec le modèle actif, réclamation rendue (sujet et description), suivie de la phrase
  « Aucune relance planifiée : Futurlog répond toujours… » (H10 c, `CARTE.relance`), ou « il vous l'aurait laissée » avec la raison et l'étape d'arrêt. Quand le sujet est bloqué aujourd'hui, la carte dit « laissée »
  puis ce qu'il aurait préparé une fois ouvert. Les variables que la base ne garde pas (prénom, lien de suivi, transporteur, état Shopify et Futurlog) restent visibles comme « lu à l'envoi » : jamais
  inventées. Pour une décision réelle du routeur, la carte dit ce qui est vraiment parti ; la décision `fil_humain` d'une conversation qui a des simulations est remplacée par elles.
- **Avis** : Server Action `donnerAvis` (`dossiers/[id]/commandes-avis.ts`) : session et rôle relus côté serveur, la carte doit appartenir à la demande affichée, l'auteur est la session
  (jamais le formulaire). Un avis n'est lu ni par le routeur, ni par un envoi, ni par le disjoncteur (garde `jobs/ombre-isolement.test.ts`).
- **Mise en service** (Espace Simon, `/mise-en-service`, export `/mise-en-service/export`) : par flux et type de réponse, pour la version courante seulement (`store/mesure-simulations.ts`) : décisions vues,
  jugées, part juste, liste « À corriger » avec liens, reste à voir, seuils de 100 par flux et 300 pour une écriture externe, borne 3/n (à 0 erreur sur n cartes, taux d'erreur sous 3/n). En plus :
  concordance et exactitude, écarts fréquents (10 au plus), évolution par version, export Markdown en codes.
- **Juge** : `node --env-file=.env scripts/juge-concordance.ts --sortie data/juge.md [--max 60] [--ecrire]`. Il juge les simulations, puis les décisions réelles laissées à l'équipe (`exception`, hors `fil_humain` dont les simulations prennent la place, hors exécuteur et rejeu).
  Blanc par défaut : sans `--ecrire`, aucune écriture et toutes les lignes sont rejugées ; avec `--ecrire`, une concordance par ligne, les lignes déjà jugées par cette version du juge sont sautées,
  et un refus de la base fait sortir en 1. Pour un rang k > 1, le juge lit la demande que le routeur a vue.
- **Limites** : rang k > 1 simulé sans les réponses précédentes de l'équipe ; faits Shopify et Futurlog non relus dans la carte ; la réponse de l'équipe est liée à la simulation (rang) ; pour une décision réelle laissée à l'équipe, le juge prend la première réponse de l'équipe après le message décidé ;
  le juge ne mesure pas sa propre justesse ; un écart de concordance n'est pas un critère de mise en service, les avis le sont.

### Agrégat quotidien des ventes (`jobs/ventes.ts`, migrations 0033 et 0035, 2026-11-15)

Pourquoi : la page « Mes chiffres » lisait les commandes en direct, en 5 s et 40 pages, donc en « lecture partielle » (350 et 50 commandes lues),
avec des produits faux et sans évolution. Décision : un agrégat quotidien en base, sans donnée personnelle, alimenté par une lecture Shopify
incrémentale en lecture seule. ShopifyQL et `read_reports` ne sont pas retenus.

- **Tables** (`store/schema-ventes.ts`, migration 0033 écrite à la main : les snapshots drizzle s'arrêtent à 0024, journal idx 33) :
  `ventes_jours` (jour de Paris, commandes, annulées, total en centimes, devise, remboursé, `a_refaire`, `calcule_le`) et
  `ventes_jours_produits` (jour, clé produit `p:<id>` ou `t:<titre>`, titre, quantité). Curseur `ventes:maj` dans `curseurs`.
  Aucun nom, e-mail, adresse ni numéro de commande : les documents GraphQL du job n'en demandent pas (garde `jobs/ventes-isolement.test.ts`).
- **Règle de calcul** (`store/ventes-calcul.ts`, pur) : jour de Paris (journée de 23 à 25 h), `totalPriceSet`, commande annulée exclue des
  montants et comptée à part, quantité = `currentQuantity` (remboursements et retraits déduits), toutes les lignes lues (relecture
  `lineItems` au-delà de 10).
- **Lecture** : `commandesMisesAJour` (`updated_at:>=` le curseur, tri `UPDATED_AT`) donne les jours à recalculer ; `commandesDuJour` relit
  chaque jour entier. Un jour n'est écrit que complet, dans une transaction qui remplace le jour et ses produits ; sinon il reste `a_refaire`.
  Le curseur n'avance qu'après le marquage des jours touchés (reprise après coupure sans trou). **Limite connue** : une commande supprimée n'apparaît plus
  dans la lecture `updated_at:>=` ; son jour n'est pas marqué, et l'agrégat la garde jusqu'à ce que ce jour soit recalculé (une autre commande du jour
  change) ou rattrapé (`--rattrapage`). Le remboursement et l'annulation, eux, passent par `updatedAt` (hypothèse à sonder, voir plus bas). Coût : 20 commandes par page = 542 points,
  la taille de page est calculée pour rester sous la capacité du seau moins 400 points de réserve.
- **Jours suivis** : aujourd'hui moins 60 jours à aujourd'hui, soit 61 jours ; hors rattrapage, seuls ces jours sont marqués et recalculés. Un jour
  manquant est marqué `a_refaire`. La page exige le jour aujourd'hui moins 60 (D moins 59) : `read_all_orders` est donc une **précondition**. Sans elle, Shopify omet
  en silence les commandes de plus de 60 jours : ce jour reste `a_refaire`, jamais écrit vide, le résumé le dit, la page reste sur la lecture directe et le
  lancement sort en erreur (1, hors rattrapage).
- **Job** (`jobs/ventes.ts`, job séparé de `passage.yml`, `continue-on-error`, aucune ligne dans `passages`) : verrou consultatif propre
  `browx-sav:ventes`, budget 4 min et 200 pages ; un second déclenchement dans l'heure sans jour à refaire (dans la fenêtre suivie) sort en « rapide ». Le délai est un signal
  passé à tous les appels Shopify, échange du jeton compris : un appel bloqué est coupé au budget (sortie 0, borne). Quota Shopify
  épuisé : sortie 0, reprise au lancement suivant. Seuls `DATABASE_URL`, `SAV_CLE_HACHAGE` et `SHOPIFY_*` lui sont transmis.
- **Rattrapage** : `node --env-file=.env jobs/ventes.ts --rattrapage <jours 1 à 90>` (15 min, 1 000 pages).
  Sonde, avant la mise en service : `node --env-file=.env jobs/ventes.ts --sonde` (vérifie qu'un remboursement ou une annulation fait avancer
  `updatedAt`, les noms de champs et la capacité réelle du seau). Échantillon : jusqu'à 100 commandes remboursées, puis 100 annulées, créées dans les 60 derniers jours,
  triées par création (jamais par `updatedAt`, qui est la variable testée). Un échantillon sans aucun événement n'est pas un feu vert (sortie 1). Elle n'a pas été exécutée à la livraison (aucun appel réel).
- **Lecture par la page** (`application/lib/ventes-agregees.ts`) : une seule fonction pour Mes chiffres, Aujourd'hui et l'agent. Dernier jour
  servi D = veille du jour de Paris de (`ventes:maj` moins 10 min) ; période courante [D-29, D], précédente [D-59, D-30]. L'agrégat n'est servi
  que si les 60 jours sont présents et ont tous été calculés au moins une fois ; sinon l'ancien chemin (`lecture-directe.ts`) sert de repli, annoncé. Un jour déjà calculé mais
  marqué `a_refaire` garde ses chiffres : la page reste sur l'agrégat et dit le plus ancien calcul de ces jours, pas `ventes:maj`. Un produit supprimé dans Shopify
  (`product` nul) change de clé (`t:<titre>` au lieu de `p:<id>`) : à la lecture, la clé `t:` est fusionnée dans la clé `p:` de même titre. Les trois écrans disent
  la période réelle (« 30 jours jusqu’au 12 novembre ») : l'agrégat s'arrête à la veille du dernier calcul (job lancé après chaque passage, dimanche à vendredi : le samedi et le dimanche avant 11 h,
  jusqu'au jeudi ; un lancement après minuit, 7 jours sur 7, est une option non retenue).
- **Niveau commande, ligne et catalogue (migration 0035, chantier « Mes chiffres »)** : `ventes_jours` gagne remises, port, taxe, CA HT des lignes, coût
  d'achat, CA au coût inconnu et `detail_le` ; `ventes_jours_produits` gagne CA et coût. Nouvelles tables : `ventes_commandes` (commandes NON annulées d'un jour
  calculé, remplacées avec lui), `ventes_commandes_lignes` (rang, clé produit, variante, `currentQuantity`, CA HT estimé, coût), `catalogue_produits` et
  `catalogue_variantes` (instantané relu au plus une fois par 24 h par `jobs/ventes-catalogue.ts`, curseur `ventes:catalogue`). Toute colonne nouvelle est
  nullable : `NULL` = « non lu », jamais 0 ; un jour calculé avant 0035 garde `detail_le` nul jusqu'à son recalcul.
- **Aucune donnée personnelle en clair** : une commande n'est connue que par `commande_cle` (HMAC-SHA256 de `SAV_CLE_HACHAGE` sur `ventes-commande:<numéro>`)
  et `client_cle` (HMAC sur `ventes-client:<gid client>`, nulle sans compte), 64 hexadécimaux imposés par `CHECK`. Le calcul (`store/ventes-calcul.ts`) reste pur :
  le hacheur lui est passé (`hacheurDeLEnvironnement`, `store/ventes.ts`). Une rotation de la clé impose `jobs/ventes-histo.ts --reecrire` sur toute la plage.
  `SAV_CLE_HACHAGE` est exigée par `jobs/ventes.ts` et `jobs/ventes-histo.ts` avant toute lecture (sortie 1).
- **Interrupteur RGPD du détail par commande (`VENTES_DETAIL`)** : finalité « pilotage commercial » (`docs/rgpd/registre-traitement.md`,
  paragraphe 2 bis). **État actuel : ouvert depuis le 2026-12-04** (décision de Simon après l'accord de Brow.X ; `oui` dans le workflow, Vercel posé par Simon). Seule la valeur exacte `oui` autorise l'écriture de `ventes_commandes` et `ventes_commandes_lignes` (ni `Oui`, ni `true`, ni `1`).
  Une seule fonction pure décide (`detailAutorise`, `store/ventes-calcul.ts`), lue par `jobs/ventes.ts` (par `optionsDuCli(env)`, la décision du pas CLI du cron, testée), `jobs/ventes-histo.ts` et `jobs/ventes-actualiser.ts` (aucun appelant ne peut imposer la décision : l'option `detail` d'`actualiserVentes` n'existe plus) et passée
  explicitement à `ecrireJour(…, { detail })` (le store ne lit jamais l'environnement ; `detail` absent = coupé). Coupé : le jour et les produits s'écrivent comme avant,
  aucune ligne de commande, `detail_le` nul, aucune clé de commande ni de cliente calculée (le hacheur n'est même pas appelé), et un jour recalculé perd le niveau commande
  qu'il portait. `jobs/ventes-histo.ts` saute alors un jour dès que `calcule_le` est posé (reprenable), refuse `--detail` (sortie 2, message), garde `--maturite`,
  `--verifier`, `--essai` et `--catalogue` sur les agrégats et dit une fois « détail des commandes non écrit (VENTES_DETAIL) ». `Couverture.detailAbsent` (lecture du store)
  le rend lisible par les pages (commandes, lignes et `lireProduitsDesCommandes` vides ne veulent pas dire « aucune commande »). `detailAbsent` est global : l'état mixte (détail
  ouvert un temps puis coupé, ou la variable posée d'un côté seulement, car un jour recalculé coupé perd son niveau commande) le laisse faux ; la Couverture donne alors
  `trousDetail` et `premierTrouDetail` (jours calculés sans détail après `premierJourDetail`, avec `dernierJourDetail`) et `lireJoursSansDetail(de, a)` rend les jours d'une plage
  sans niveau commande : une page qui lit une plage doit lire les deux, jamais afficher 0 commande sur ces jours. Le workflow `passage.yml` ne pose pas la
  variable : à ajouter seulement après la validation de Brow.X ; passer de coupé à `oui` n'écrit le détail qu'aux jours recalculés (`--reecrire`, `--detail`, rattrapage) ; mais le mode par défaut `remplir` ne saute que les jours qui ont `calcule_le` ET
  `detail_le` : une fois l'interrupteur ouvert, il relit donc depuis Shopify tous les jours calculés pendant la coupure, sur tout l'historique (coût Shopify important, à lancer borné et hors heures de pointe).
- **Règles du niveau ligne** : CA de ligne = `discountedTotalSet(withCodeDiscounts: true)` × `currentQuantity` / `quantity` (par défaut Shopify exclut les codes promo ; il exclut toujours les remises de niveau commande : le CA des lignes reste surestimé de la part des remises automatiques de niveau commande, écart à mesurer par `jobs/ventes-histo.ts --essai`, ligne « rapprochement »), hors taxe selon `taxesIncluded` (taxes incluses : × (total − taxe)
  / total, approximation proportionnelle : la taxe du port est répartie sur les lignes ; illisible : nul) ; ligne à quantité restante nulle ni écrite ni comptée ; coût = quantité × `unitCost` du catalogue au moment du calcul du jour (instantané de moins de 24 h, figé dans la ligne ; rien ne recalcule un jour après un changement de coût, une même période peut donc mêler plusieurs coûts), nul si inconnu ou d'une autre devise.
  `ecrireJour` remplace en une transaction le jour, ses produits, ses commandes (paquets de 500) et leurs lignes (paquets de 2 000).
- **Marge globale (décision de Simon, 2026-11-16)** : `agregerPlage` (`lib/chiffres-ventes.ts`) l'affiche dès que `caProduitsCentimes`, `coutCentimes` et `caSansCoutCentimes` sont lus sur chaque jour
  de la plage et que la couverture des coûts (1 − CA sans coût / CA des lignes) atteint `SEUIL_COUVERTURE_COUT` (95 %). Elle n'exige plus le niveau commande (`detail_le`, `VENTES_DETAIL`) :
  ces trois colonnes du jour sont calculées depuis les lignes et écrites par `ecrireJour` même interrupteur coupé, comme la marge par produit. Raison : le détail par commande est coupé
  en attendant la validation de Brow.X, et la règle « jamais calculée si un jour n'a pas de détail » privait l'équipe de la marge pour une donnée qui n'est pas personnelle. Elle remplace cette règle.
  Absente, la phrase (`phraseMarge`, `lib/chiffres-textes.ts`) dit, dans cet ordre : chiffres incomplets (plage dont un jour manque ou sans aucun jour lu, `etat` `incomplet` ou `absent`), montants par produit pas encore calculés (jours d'avant la migration 0035), couverture des coûts sous le seuil, coût illisible.
  Jours calculés après le premier jour de détail mais sans niveau commande (interrupteur ouvert puis coupé) : `couvertureFiable` (`lib/chiffres-donnees.ts`) ramène `premierJourDetail` à nul,
  les pages traitent le détail comme absent jusqu'au recalcul de ces jours (`--reecrire`) ; la marge globale n'en dépend pas.
- **« Aurait traité seul » (SAV)** : `lib/chiffres-sav.ts` ne le mesure que si chaque demande de la période non traitée par le service (ni `traite_seul` ni `service_puis_equipe`) a sa ligne d'ombre
  (`routes_ombre` de sa dernière décision, `ombreLue`). Sinon la part, les heures potentielles et la projection sont nulles : jamais 0 ; la carte et le CSV disent « non mesuré », la note de projection le dit (`phraseProjectionPotentielle`). L'ombre ne date que du 2026-11-15, donc toute période
  qui commence avant et contient une demande sans ombre n'est pas mesurée.
- **Historique** (`jobs/ventes-histo.ts`, lancement manuel) : remplit du plus récent au plus ancien jusqu'au 2024-10-22 (première commande), jamais dans la fenêtre
  du cron (aujourd'hui moins 60 à aujourd'hui), saute les jours à `calcule_le` et `detail_le` non nuls, budget 45 min par défaut (240 au plus), même verrou que le
  cron. Modes : `--maturite --max-jours N` (jours sortis de la fenêtre, remboursements tardifs ; second pas du job `ventes` du workflow, 10 jours, échec sans
  effet), `--detail` (jours hors fenêtre calculés avant 0035), `--essai AAAA-MM-JJ` (un jour, rien d'écrit : coûts, `ordersCount`, rapprochement des lignes),
  `--verifier` (mois par mois, commandes et annulées de l'agrégat contre `ordersCount` ; sortie 1 si un écart), `--catalogue`. Sans `read_all_orders` : sortie 1,
  aucun jour écrit. Après 0035, la fenêtre du cron se refait par `node --env-file=.env jobs/ventes.ts --rattrapage 61` (61 jours suivis : `--rattrapage 60`
  laisse le jour aujourd'hui moins 60 sans détail, mesuré sur base jetable).
- **Actualiser** (`jobs/ventes-actualiser.ts`, pour une server action de la vague 2) : connexion courte propre (jamais la connexion de l'application, qui
  garderait le verrou), interrupteur, anti-rafale atomique de 120 s pour toute l'équipe (`ventes:actualise`, un seul `INSERT … ON CONFLICT DO UPDATE … WHERE`),
  verrou, puis le chemin du cron sur les 3 derniers jours forcés (20 s, 12 pages). Verrou rendu et base fermée dans un `finally` ; erreur ramenée à un code court
  (`shopify_auth`, `shopify_quota`, `shopify`, `base`, `delai`, `usage`, `interne` en dernier recours ; le signal de l'appelant coupe aussi la lecture).
- **Lectures** (`store/ventes.ts`, contrat de §D.9 de la spec « Mes chiffres ») : `lireJours`, `lireCouverture`, `lireProduitsPeriode`, `lireProduitsParMois`,
  `lireCommandes`, `lireLignes`, `lireCatalogue`, `lireProduitsDesCommandes` (500 numéros au plus, hachés avant la requête), `joursAMaturer` ; plages de 1 200 jours au plus.
- **Conséquence** : `connectors/shopify.ts` entre dans l'empreinte du routeur ; sa modification change la version des décisions suivantes.
  `store/schema-ventes.ts`, `store/ventes.ts`, `store/ventes-calcul.ts`, `jobs/ventes.ts`, `jobs/ventes-histo.ts`, `jobs/ventes-catalogue.ts` et
  `jobs/ventes-actualiser.ts` restent hors de cette empreinte (garde d'isolement).

### Montants lus et relecture du remboursement (lot D, migration 0049, 2026-11-19)

- Connecteur : `connectors/shopify.ts` étend le fragment du passage (statut financier, pays, intitulés d'expédition, dates des
  remboursements, titres de ligne ; tout champ illisible vaut null sans faire échouer la commande) et ajoute `montantsDeCommande`
  (`REQUETE_MONTANTS`, une requête, mêmes gardes de nom que `commandeParNom`). Champs, sources et coûts : `docs/capacites-sav.md` §5.
- Calcul pur : `core/remboursement.ts` (`incoherenceDe`, `montantsPourFiche`, `constatRelecture`), jamais importé par le routeur ni
  le moteur ; la condition `commande_payee` du moteur lit `core/route/statuts-financiers.ts`.
- Ombre : `jobs/ombre-humain.ts` lit les montants de la fiche simulée, 10 commandes au plus par exécution (`MONTANTS_PAR_EXECUTION`).
- Gestes : « Je valide » et « Je l'ai fait dans Shopify » (`application/app/(app)/remboursements/commandes-remboursement.ts`) relisent
  la somme déjà remboursée par `lib/lecture-directe.ts` `lireMontantsShopify` ; `store/remboursements.ts` pose la condition dans la mise à
  jour même (somme gardée égale à la validation, en hausse à « Je l'ai fait ») et écrit `difference_relue_centimes`.
- Version : `connectors/shopify.ts` et `core/route/*.ts` font partie de la version du routeur ; ce lot la change (l'ombre repart du rang 1).

### CLI `jobs/ticket-essai.ts`

Un ticket Futurlog de test par appel, avec l'accord de Simon ticket par ticket :
`node --env-file=.env jobs/ticket-essai.ts --type F1 --commande '#NNNNN' [--confirmer]`. Sans `--confirmer`, aperçu seulement
(lecture `GetShipments`, aucun écrit). Avec : intention dans `intentions_action`, `CreateSupportRequest`, n° du ticket imprimé
aussitôt (« Ticket <n> créé (LogId …) »), ligne `tickets_test`, puis `ReplySupportRequest` qui demande la fermeture sans traitement,
même si l'écriture en base a échoué (l'erreur remonte ensuite, sortie 1). Issue inconnue (`ticket_ambigu`) : LogId imprimé, intention
gardée, jamais de rejeu. Seul F1 part par défaut : F3 exige `--type-reel-autorise` (décision : aucun ticket F3 de test sur une commande
cliente) ; F2, F4 et F5 ne sont pas pris en charge.
