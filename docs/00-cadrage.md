# Cadrage · Brow.X SAV

Dernière mise à jour : 2026-11-10 (réponses de Brow.X : seuils, colis perdu).

## Contexte

Brow.X Professionnel : boutique Shopify (administration `admin.shopify.com/store/08c87b-80`), logistique Futurlog,
transporteurs multiples (Colis Privé dans le cas observé ; l'aide Futurlog liste aussi UPS, Chronopost, DPD).
Volume annoncé dans la proposition : ≈ 20 tickets/jour, ≈ 8 min par ticket. Support par Gmail, sans outil de ticketing dédié.
Proposition initiale (`~/Downloads/browx_proposition_ia_automation_rdv.pptx`, préparée par Waimia) : offres 1.5 (copilote SAV interne,
validation humaine) et 2 (chatbot site en plus).

## Accès annoncés par Brow.X (non encore vérifiés)

| Accès | Usage prévu | Recommandation |
| --- | --- | --- |
| Compte Shopify | lecture commandes et fulfillments | app personnalisée en lecture seule plutôt que la connexion du compte |
| Futurlog : clé API (+ session) | expéditions/suivi, création et relance de tickets | API REST confirmée par la doc (`flux-ou-est-mon-colis.md` §6) ; la session (cookie) devient inutile. Vérifier que l'utilisateur de la clé a accès au support MyFuturLog. |
| Claude Platform (crédits de test) | classification, extraction, texte des réponses hors modèle | clé dédiée au projet, plafond de dépense |
| Google Workspace (e-mail) | lecture des demandes, réponses, lecture des réponses Futurlog | boîte dédiée, portées minimales : lecture, étiquettes, envoi (autonomie) |

Les valeurs vont dans `.env` (voir `.env.example`), jamais dans le chat. Ne pas se connecter avec les comptes personnels du client ;
si seul un accès humain existe, créer d'abord un accès restreint dédié.

## Accès : liste précise (2026-10-24)

Le service en production appelle les API directement. Les serveurs MCP (Shopify, Gmail) servent seulement à moi, pour explorer pendant la construction ; un service qui tourne seul ne doit pas en dépendre.

| Accès | Ce qu'il faut | Remarque |
| --- | --- | --- |
| Futurlog | `MerchantCode`, login (`X-FuturLog-Login`), clé API (`X-FuturLog-Key`), base `https://jws.futurlog.com` | le login doit correspondre à un utilisateur MyFuturLog **ayant accès au support**, sinon la création de ticket échoue. Idéal : un utilisateur dédié dont l'e-mail est la boîte SAV, pour que les réponses de Futurlog y arrivent **[à confirmer chez Futurlog]**. À demander aussi : environnement de test, IP autorisées, limites de débit. |
| Shopify (**fait le 2026-10-28** : app Dev Dashboard, portées SAV de `capacites-sav.md` §5, installée, jeton par `client_credentials`, durée 24 h, le service le renouvelle ; `flux-ou-est-mon-colis.md` §5) | un accès Admin API en lecture : portée `read_orders`, plus `read_all_orders` pour l'historique au-delà de 60 jours | depuis le 2026-01-01 les apps personnalisées se créent dans le Dev Dashboard (page d'aide Shopify lue le 2026-10-24) ; un membre du personnel a besoin de la permission « App development > Develop » ; un collaborateur n'y accède pas. Le jeton obtenu (Admin API ou identifiants client à échanger) décide du code d'authentification : à noter à la création. Un accès staff « admin/dev » qui voit les commandes n'est pas un accès API. |
| Gmail | une application Google pour la boîte SAV dédiée, portée `gmail.modify` (lire, étiqueter, répondre) | piège : une application « Externe » en statut « Testing » voit son refresh token expirer en 7 jours (page Google OAuth2 lue le 2026-10-24), et `gmail.modify` est une portée restreinte soumise à vérification. Options : (1) projet Google Cloud créé dans l'organisation Workspace de Brow.X, application « Interne », consentement unique de la boîte dédiée **[comportement des apps Internes à confirmer à l'écran de consentement]** ; (2) compte de service avec délégation à l'échelle du domaine, autorisée par l'administrateur de Brow.X (accès large au domaine, à justifier). À éviter : une application externe dans ton compte, en test. **Statut (2026-10-28) : le projet Google Cloud « automation-ia-et-sav » existe dans l'organisation de Brow.X (indiqué par Simon) : option (1) retenue.** Fait le 2026-10-28 : API Gmail activée, écran de consentement « Interne », portée `gmail.modify`, client OAuth « Application de bureau » créé. Consentement fait le 2026-10-28 via `scripts/gmail-authorize.mjs` (boîte `info@browxprofessionnel.com`, qui reçoit aussi les e-mails du formulaire). |
| Claude Platform | clé API dédiée au projet, dans un espace de travail « SAV » de l'organisation Claude Platform de Brow.X, avec plafond de dépense | à confirmer : la clé vient-elle de leur organisation ? Si oui, usage et facturation sont chez eux. Pas besoin de Claude app (claude.ai) pour ce système. |

## Périmètre

- Premier flux : « Où est mon colis » (`flux-ou-est-mon-colis.md`).
- Suivants probables, d'après les catégories du formulaire : produit manquant ou erreur de commande ; retour / remboursement.
  Les questions produit relèvent plutôt d'une base de connaissances ; partenariats et « autre » restent humains.
- Cible (décision de Simon, 2026-10-24) : autonomie de bout en bout, sans validation humaine des cas courants.
- Hors périmètre : chatbot public, modification du thème sans accord, remboursement par le service (jamais, Brow.X, 2026-11-10 : colis perdu = cas humain, la cliente choisit réexpédition ou remboursement intégral, l'équipe traite).

## Points à challenger

- Complexité : un service léger avec règles en code, pas un hub. Le LLM sert à classer et extraire ; la décision reste déterministe.
- « Sans humain » ne peut pas vouloir dire « sans file d'exceptions » : litiges, menaces et cas inédits doivent aller quelque part.
  Le système les met de côté et notifie ; il ne valide aucune action courante. À accepter explicitement.
- L'autonomie se gagne par une mesure (rejeu sur e-mails passés, puis analyse en direct sans envoi), avec critères de mise en service fixés avant. Sinon un défaut se découvre chez les clients de Brow.X.
- Étude de cas : mesure avant/après dès le premier jour, journal par cas avec export anonymisable, cœur de logique séparé des connecteurs Brow.X pour réutiliser le système (`architecture.md`).
- Futurlog ne permet pas de lire les tickets ni de recevoir un webhook : notre base devient la source de vérité des tickets ouverts, à sauvegarder.
- Hébergement : la proposition évoque Vercel et Supabase ; non tranché ici.

## Questions pour Brow.X

1. Futurlog : la clé fournie appartient-elle à un utilisateur ayant accès au support MyFuturLog (sinon `CreateSupportRequest` échoue) ? Y a-t-il un environnement de test ? Où arrivent les réponses de Futurlog aux tickets (Gmail, portail) ? `OrderNumber` Futurlog = n° Shopify avec ou sans `#` ?
2. Seuil « colis immobile » : **répondu** (Brow.X, 2026-11-10, point 7) : 2 jours ouvrés sans mouvement pour un colis en route, 1 jour ouvré pour un colis colisé non enlevé. Reste ouvert : la relance (4 ou 5 jours ouvrés ?).
3. Le suivi : l'API Futurlog donne-t-elle les événements transporteur ? Quels transporteurs sont utilisés, dans quelles proportions ?
4. Qui reçoit la file d'exceptions et le récapitulatif quotidien, et sous quel délai ? Quels cas Brow.X refuse-t-il d'automatiser (menaces, litiges, B2B sensibles) ?
5. Quelle adresse Gmail reçoit les demandes ? Peut-on créer une étiquette ou une boîte dédiée ?
6. Quel outil fait tourner le formulaire de contact, et qui peut le modifier ?
7. Texte de la variante neutre du modèle client (« informée » → formulation sans accord) : accord de Brow.X ?
8. Politique « colis perdu » : **reçue** (Brow.X, 2026-11-10, point 8) : après confirmation officielle de Futurlog, la cliente choisit réexpédition ou remboursement intégral ; aucun remboursement par le service. Cas humain, aucun modèle fourni. Reste à écrire : conditions, montant maximal, une fois par client (`flux-ou-est-mon-colis.md` §7).
   « Indiqué livré, non reçu » : procédure reçue le 2026-10-29 (`flux-livre-non-recu.md`).
9. Données : accord RGPD pour envoyer des données de commande à un modèle d'IA (minimisation : le strict nécessaire), durée de conservation des journaux.
10. Existe-t-il des e-mails passés de ce type (anonymisables) pour construire le jeu d'évaluation ?

## Décisions ouvertes (à Simon)

- Propriété de l'infrastructure : **décidée**, comptes de l'agence au départ, coûts refacturés, accord de traitement des données à signer (`architecture.md` §6).
- Fournisseur d'hébergement et de base de données, une fois la propriété décidée (proposition : tâche planifiée deux fois par jour sur GitHub Actions + Neon Free, `architecture.md` §2 et §5).
- Quand créer les accès restreints (app Shopify, clé Claude dédiée, boîte Workspace) et qui les crée.
