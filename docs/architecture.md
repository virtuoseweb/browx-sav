# Architecture · note de décision

Statut : exécution décidée par Simon le 2026-11-10 (GitHub Actions, dépôt privé `virtuoseweb/browx-sav` ; Neon, projet dédié `browx-sav`, Francfort). Dernière mise à jour : 2026-11-10. Cadence de deux passages par jour : 2026-10-29.
Objectif double : faire fonctionner le SAV de Brow.X de bout en bout, et produire une étude de cas réelle en production, réutilisable pour les prochains projets et les rendez-vous de prospection.

## 1. Exigences qui décident

1. **Tourner sans le Mac, du lundi au vendredi** (réponse de Brow.X, 2026-10-29 : système 5/7, commandes préparées du lundi au vendredi). Un e-mail du week-end est traité le lundi à 11 h. Les congés, ponts et jours fériés de Brow.X ne bloquent pas les envois au client (Brow.X, 2026-11-10) ; le week-end n'a pas été demandé : inchangé, question ouverte.
2. **Deux passages par jour** (décision de Simon, 2026-10-29 : un chargé de SAV humain fait deux sessions par jour, pas un traitement continu).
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
| Exécution | **Tâche planifiée deux fois par jour**, pas de conteneur toujours actif **[proposé : GitHub Actions, dépôt privé]** | exigence 2. GitHub Actions : planification native, secrets chiffrés, quelques minutes par jour dans l'offre gratuite ; la doc du 2026-10-29 prévient qu'une tâche planifiée « can be delayed during periods of high loads », acceptable à cette cadence ; exécution hors UE (sous-traitant à déclarer). Vercel Hobby est exclu : « restricted to non-commercial personal use only » (fair use, lu le 2026-10-29) ; Vercel Pro (20 $/mois) et un conteneur Fly.io (≈ 4 $/mois) ne se justifient plus. |
| Google Sheet comme base d'état | **Non** | pas de contrainte d'unicité ni de transaction : doublons de tickets possibles (exigence 3). Acceptable seulement comme vue en lecture pour Brow.X ; le récapitulatif quotidien par e-mail suffit probablement. |
| Base de données | **Postgres hébergé, Neon Free en région Francfort** **[proposé]** | une tâche planifiée n'a pas de disque persistant, et la base contient des données clients : ni dans git, ni dans un cache CI. Avec deux réveils par jour, la suspension après 5 minutes de Neon devient un atout : quelques CU-heures par mois sur les 100 gratuites, 1 Go par projet (page tarifs lue le 2026-10-29). Francfort et Londres sont proposées ; disponibilité en offre gratuite à confirmer à la création. Contraintes d'unicité et transactions couvrent l'exigence 3 ; Postgres sert aussi le futur cockpit. Shopify n'est pas la base : étiquette et note sur la commande comme vue pour l'équipe seulement. |
| n8n | **Pas en couche principale** | voir §3 |
| Couche de code | **Un service TypeScript** + tâche planifiée | une seule couche à maintenir ; tests et rejeu possibles |
| Formulaire du site | **Accélérateur, pas prérequis** | voir `formulaire-contact.md` ; la mise en service commence sur les e-mails tels qu'ils arrivent |
| Claude Platform (API Messages) | **Oui** | une seule étape LLM par e-mail : intention + extraction, sortie JSON validée (sorties structurées, pas d'outil forcé) |
| Claude Managed Agents | **Non en V1** | voir §8 |
| CRM léger sur Google Sheet | **Non** | la base Postgres est déjà le registre des cas ; voir §2 (ligne Google Sheet) |
| Application avec interface | **Non en V1** | un service sans interface ; récapitulatif quotidien par e-mail ; tableau de bord en lecture seule plus tard si utile |

## 3. n8n : conditions

La table de décision, le contrôle d'identité et le dédoublonnage doivent vivre dans du code testé et rejouable, avec l'état dans une vraie base.
Placer n8n devant ajouterait une couche de liaison sans rien retirer. À préférer seulement si quelqu'un d'autre que Simon doit modifier
les flux visuellement, ou pour un prototype jetable. Le serveur MCP n8n ne s'est pas connecté pendant cette session : à relancer si n8n est retenu.
Les conditions de licence de n8n pour un hébergement au service d'un client : non vérifiées ici.

## 4. Forme du système

```
core/          logique commune : types de cas, table de décision, identité, dédoublonnage, modèles de messages, mesures
connectors/    propres à Brow.X : shopify, futurlog, gmail
jobs/          un seul passage (deux fois par jour) : Gmail, Futurlog, colis immobiles, relances J+4/5, récapitulatif
store/         Postgres : cases, messages traités, actions, relances, paramètres (dont interrupteur d'arrêt)
eval/          rejeu sur e-mails anonymisés, critères de mise en service, export pour l'étude de cas
```

Le LLM n'est appelé que par `core` (classification et extraction) et ne reçoit aucun outil d'écriture. Il ne rédige aucun message : seuls les modèles écrits par Brow.X partent (décision de Simon, 2026-11-06).
Modèle et coûts : à trancher par évaluation, avec le skill `claude-api` chargé avant d'écrire un identifiant de modèle.

## 5. Hébergement par phase

| Phase | Où | Pourquoi |
| --- | --- | --- |
| Sondes, rejeu, mode ombre | Mac local | lecture seule, aucune exigence de continuité |
| Autonomie (cas C d'abord) | tâche planifiée deux fois par jour, à 11 h et 16 h heure de Paris (décision de Simon, 2026-10-29), du lundi au vendredi (Brow.X, 2026-10-29) ; le passage du lundi reprend le week-end grâce au curseur ; planification à exprimer en heure de Paris ou à recaler aux changements d'heure si la plateforme ne connaît que l'UTC, sur les comptes de l'agence | exigences 1 et 2 ; proposition : GitHub Actions + Neon Free, à confirmer avant création des comptes |

Conséquences d'une exécution par passages :
- **Curseur persistant** : `GetShipments` et Gmail repartent de la dernière exécution réussie enregistrée en base, jamais de « maintenant moins 12 h ». Un passage retardé ou manqué ne perd rien.
- **Verrou en base** : un passage refuse de démarrer si un autre tourne (relance manuelle et passage planifié). La clé d'intention d'écriture reste obligatoire.
- **Précision du dernier mouvement** : environ une demi-journée, puisque le changement d'état Futurlog est daté au passage qui le voit. Compatible avec le seuil de 2 jours ouvrés.
- **Un seul passage pour tout** : e-mails, colis immobiles, relances J+4/5 et récapitulatif dans la même exécution, sans autre tâche planifiée.
- **Passage manquant** : plus aucun processus ne tourne pour le remarquer. Un récapitulatif absent vaut alerte (mode d'emploi), et l'échec d'une exécution déclenche la notification d'échec de la plateforme.
- **Fermetures et jours fériés** (Brow.X, 2026-11-10) : Brow.X accepte les envois pendant ses congés, ses ponts et les jours fériés ; ni la fermeture déclarée ni un jour férié ne bloquent plus un envoi. T1 reste interdit un jour non ouvré de Futurlog (aucun enlèvement, « aujourd'hui » serait faux), et tous les délais restent comptés en jours ouvrés. Le calendrier du service est aligné (`routage.md` R15 b, C2).
- **Cas urgents** (annulation, changement d'adresse) : règle de Brow.X (2026-10-29) selon l'état Futurlog, dans `capacites-sav.md` (ligne « Annulation ») : « transmise logistique » → annulation directe par Brow.X ; « en préparation » ou « préparée » → ticket Futurlog ; « Colisé » → trop tard. Futurlog prépare de 21 h la veille à 15 h : une commande passée après 15 h reste « transmise logistique » jusqu'à 21 h, et le passage de 16 h est le dernier à pouvoir l'annuler directement. Aucun passage du matin ne précède la préparation.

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
| LLM | API Messages, sorties structurées ; modèle tranché par évaluation entre Haiku 5.5 et Sonnet 5.5 | ordre de grandeur : ≈ 3 000 tokens en entrée, 300 en sortie par e-mail, ≈ 600 e-mails/mois : environ 0,3 $/mois avec Haiku 5.5 et 5 $/mois avec Sonnet 5.5 aux prix de la page API du 2026-10-06 (hypothèses de tokens à mesurer) |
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
 relances J+4/5 et récapitulatif : dans le même passage ─▶ e-mail à Brow.X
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
