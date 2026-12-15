# Cadre juridique du SAV automatisé Brow.X : dossier de travail

**Ce dossier n'est pas un avis juridique et ne le remplace pas.** Il a été préparé par un assistant d'IA à partir des textes et des positions officielles lus le 2026-11-17, pour Simon et son agent juriste. Il sert à préparer une consultation d'avocat (questions en section 11), pas à s'en passer. Aucune interprétation n'y est présentée comme une certitude : chaque réponse porte un niveau de certitude, et les zones non lues sont dites « non trouvé ».

Fichier non suivi par git. Aucune donnée personnelle de cliente.

## 0. Comment lire ce dossier

Chaque question sépare trois niveaux :

- **Texte** : ce que dit l'acte lui-même (règlement, loi), cité.
- **Autorités** : ce qu'en disent la Commission, la CNIL, le CEPD, un juge. Les lignes directrices de la Commission ne lient pas le juge ; elles disent comment les autorités de contrôle liront le texte.
- **Interprétation** : le raisonnement appliqué au service Brow.X. C'est la partie fragile, celle qu'un avocat doit confirmer ou infirmer.

Niveaux de certitude : **élevé** (le texte ou une autorité le dit presque mot pour mot), **moyen** (lecture la plus probable, sans décision qui la confirme), **faible** (question ouverte, arguments des deux côtés).

## 1. Le système tel qu'il est conçu (faits retenus)

Source : `AGENTS.md` (garde-fous), `docs/propositions-brow-x.md` sections G et H, `docs/plan-autonomie-90.md`, `docs/agent-ia.md`, `docs/capacites-sav.md`, `docs/rgpd/`.

| Fait de conception | Source |
| --- | --- |
| Aujourd'hui : service en « ombre », il lit et calcule, il n'envoie rien | `AGENTS.md`, périmètre actuel |
| Cible : traiter seul le dossier jusqu'à sa clôture, conversation en plusieurs messages comprise | H2, H6 |
| Un modèle de langage (Claude, API Anthropic) lit le message libre, classe, extrait, puis choisit un modèle de réponse dans une liste fermée | H3, `docs/agent-ia.md` brique 2 |
| Le texte envoyé est toujours un modèle écrit avant, validé par une personne ; l'IA peut aider à rédiger le brouillon d'un modèle, jamais le texte au moment de l'envoi | H3, H8 |
| Du code vérifie les faits avant l'envoi (états Shopify et Futurlog, aucune date promise, jamais deux réponses) | `AGENTS.md` |
| Le service peut poser une question ouverte par modèle (pièce, adresse), une à la fois, une relance | H7 |
| Le service ouvre et relance des réclamations Futurlog par API | H2, H6 |
| Signature « L'équipe Brow.X Professionnel », sans mention d'automatisation ; consigne : « chaque échange doit donner l'impression qu'un membre de l'équipe traite la demande » | G2, `AGENTS.md` (expérience humaine) |
| Les cas hors modèle vont à l'équipe ; pour eux, l'IA peut proposer un texte libre qui ne part qu'après le clic d'une personne | `docs/agent-ia.md` brique 3 |
| Aujourd'hui le service ne rembourse jamais ; le lot 5 envisage des règles chiffrées de Brow.X (remboursement sous un seuil, geste, renvoi) appliquées sans personne | `docs/capacites-sav.md`, `docs/plan-autonomie-90.md` lot 5 |
| Le modèle d'IA lit aussi des pièces (photos, attestation, pièce d'identité quand elle est demandée) | `docs/rgpd/registre-traitement.md` |
| Clé Anthropic : organisation de l'Agence ou de Brow.X, point resté ouvert | `docs/rgpd/accord-sous-traitance.md` annexe 1.1 |
| Clientes : surtout des professionnelles de la beauté, dont des entrepreneures individuelles ; quelques demandes de Suisse, Belgique, Espagne, Pays-Bas | contexte, registre |

Position de Simon à tester : le service est une automatisation de réponses validées par un humain, comparable à l'e-mail marketing automatisé ; l'IA ne fait que trier, extraire et choisir ; donc aucune obligation de signaler une IA.

## 2. Ce qui est applicable au 2026-11-17

Vérifié sur la version consolidée du règlement (UE) 2024/1689 au 27 juillet 2026 (EUR-Lex, lue le 2026-11-17) : <https://eur-lex.europa.eu/legal-content/FR/TXT/HTML/?uri=CELEX:02024R1689-20260727>.

| Point | État | Source |
| --- | --- | --- |
| Article 50 (transparence) | **Applicable depuis le 2 août 2026.** Aucun report du paragraphe 1 | article 113 ; lignes directrices, point 153 |
| Règlement « omnibus » (UE) 2026/1744 du 8 juillet 2026 | Publié au JO le 24 juillet 2026, modifie le règlement sur l'IA | en-tête de la version consolidée (acte M1) |
| Seul délai accordé sur l'article 50 | Paragraphe 2 (marquage lisible par machine), pour les systèmes génératifs mis sur le marché avant le 2 août 2026 : conformité au plus tard le **2 décembre 2026** | article 111 §4 (ajouté par M1) |
| Haut risque de l'annexe III | Reporté au **2 décembre 2027** | article 113, point c) i) |
| Maîtrise de l'IA (article 4) | Applicable, reformulé : « prennent des mesures pour favoriser » la maîtrise de l'IA du personnel, sans niveau garanti | article 4 §1 (M1) |
| Lignes directrices de la Commission sur l'article 50 | Publiées le 20 juillet 2026, adoptées formellement le 5 novembre 2026, C(2026) 7702 final. Non contraignantes (point 5) | <https://digital-strategy.ec.europa.eu/en/library/guidelines-transparency-obligations-providers-and-deployers-ai-systems> ; version française : <https://ec.europa.eu/newsroom/dae/redirection/document/134801> |
| Questions et réponses de la Commission sur l'article 50 | En ligne | <https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act> |
| Code de bonne pratique sur la transparence des contenus générés par l'IA | Publié le 10 juin 2026 ; ne concerne que les paragraphes 2 et 4 | lignes directrices, points 146 à 148 |
| Autorité française pour l'article 50 | Schéma publié par la DGE et la DGCCRF (page datée du 9 septembre 2025) : DGCCRF et Arcom pour l'interaction directe, « sous réserve » d'une loi. **Loi de désignation : non trouvée** à ma lecture | <https://www.entreprises.gouv.fr/priorites-et-actions/transition-numerique/soutenir-le-developpement-de-lia-au-service-de-0> |
| Lignes directrices conjointes Commission et CEPD sur l'articulation règlement IA et RGPD | Annoncées « en cours d'élaboration » | lignes directrices article 50, note 37 |

Conséquence de calendrier : tant que le service reste en ombre, il n'interagit avec personne et l'article 50 §1 n'a pas d'objet. L'obligation naît le jour où un envoi automatique est ouvert. Il n'y a pas de période de grâce à attendre.

## 3. Question 1 : article 50 §1, information sur l'interaction avec une IA

### Réponse courte

Très probablement oui : le service, une fois les envois ouverts, est un système d'IA destiné à interagir directement avec des personnes physiques, et l'exception « évident » ne joue pas. Le fait que le texte envoyé soit un modèle écrit par un humain ne sort pas le service du paragraphe 1, qui vise l'interaction et non l'auteur du texte. **Certitude : moyenne à élevée** sur le champ, **élevée** sur l'exception. La comparaison avec l'e-mail marketing automatisé ne tient pas ; la comparaison avec le routage de tickets tient seulement pour la part du service qui remet le dossier à une personne.

### Texte

Article 50 §1 (version consolidée) : « Les fournisseurs veillent à ce que les systèmes d'IA destinés à interagir directement avec des personnes physiques soient conçus et développés de manière que les personnes physiques concernées soient informées qu'elles interagissent avec un système d'IA, sauf si cela ressort clairement du point de vue d'une personne physique normalement informée et raisonnablement attentive et avisée, compte tenu des circonstances et du contexte d'utilisation. »

Article 50 §5 : l'information est donnée « de manière claire et reconnaissable au plus tard au moment de la première interaction ou de la première exposition ».

Article 50 §6 : ces obligations sont « sans préjudice des autres obligations de transparence prévues par le droit de l'Union ou le droit national ».

Article 3 : le « fournisseur » est celui qui « développe ou fait développer un système d'IA […] et le met sur le marché ou met le système d'IA en service sous son propre nom ou sa propre marque » (point 3) ; le « déployeur » est celui qui utilise le système « sous sa propre autorité » (point 4) ; la « mise en service » est « la fourniture d'un système d'IA en vue d'une première utilisation directement au déployeur ou pour usage propre dans l'Union » (point 11).

Article 99 §4 g) : la violation de l'article 50 est passible d'une amende pouvant aller jusqu'à 15 000 000 EUR ou 3 % du chiffre d'affaires mondial ; pour une PME, le plus faible des deux plafonds (article 99 §6).

Ce que le texte ne dit pas : il ne définit ni « interagir », ni « directement ». Il ne parle pas de l'auteur du contenu envoyé.

### Autorités : lignes directrices C(2026) 7702

Quatre conditions cumulatives (point 30) : un système d'IA, destiné à interagir, directement, avec des personnes physiques.

- **Système d'IA** (point 30 i) : la définition « exclut les simples mécanismes de réponse automatisée ne reposant pas sur l'IA », avec pour exemples les messages d'absence et les réponses rapides fondées sur des règles.
- **Interagir** (point 30 ii) : un échange bidirectionnel d'informations ou d'actions, de caractère conversationnel ou réactif. Le courrier électronique est cité comme canal. Le système répond par des « sorties contextuelles (y compris tout type de contenu ou d'actions) ». Un échange unique suffit. Ne sont pas visés les systèmes qui ne recueillent qu'un retour ponctuel, comme les filtres anti-spam.
- **Directement** (point 30 iii) : cela couvre la capacité du système « à écrire et à envoyer des messages ». Est exclue l'interaction qui passe par un intermédiaire humain, par exemple quand des conseillers du service client utilisent une IA pour les aider à répondre. Deux précisions : « la simple possibilité pour les êtres humains d'intervenir ou d'examiner les sorties » ne permet pas d'écarter l'obligation ; un service qui combine des réponses d'IA et des contenus choisis par un humain reste dans le champ, sauf si les sorties ont été « soigneusement examinées et envoyées par des êtres humains en tant que principaux interlocuteurs ».
- **Agents d'IA** (point 31) : visés quand ils interagissent avec des personnes pour exécuter des tâches, « gérer la correspondance » compris. Ils doivent indiquer leur nature artificielle et la personne pour le compte de laquelle ils agissent.
- **Exemples dans le champ** : agents conversationnels d'assistance à la clientèle, de gestion des plaintes, de commerce électronique.
- **Exemples hors champ** : filtres anti-spam, traduction, « recherche et extraction d'informations […] sans production ou modification de contenu », systèmes dorsaux d'aide à la décision où la personne ne voit que la sortie « sans avoir la possibilité d'interagir directement avec le système ».
- **Forme de l'information** (points 34 à 40) : libre, mais claire et au plus tard à la première interaction. Exemple donné pour l'e-mail : un courrier envoyé par un agent d'IA « qui porte une étiquette d'IA dans son en-tête » (point 36). **Insuffisant seul** (point 38) : une information placée uniquement dans les conditions d'utilisation, une URL ou la documentation ; une mention générale du type « les services sur ce site web utilisent l'IA » ; une référence ambiguë à un « assistant ». Une seule notification bien visible avant la première interaction suffit en général (point 40), mais le « traitement des plaintes » figure parmi les contextes où des rappels sont attendus, et le système doit dire sa nature quand on la lui demande.
- **Exception « évident »** (points 42 à 45) : à interpréter « de manière restrictive », réservée aux cas où il ne subsiste « pratiquement aucun doute » pour un membre moyen du public visé. Un public uniquement professionnel peut relever le niveau attendu. Contre-exemple donné : un outil d'assistance dont les réponses peuvent être perçues « comme ayant été générées par un être humain ».
- **Droit de la consommation** (point 50) : l'article 50 §1 s'applique sans préjudice de la directive 2005/29/CE sur les pratiques déloyales.
- **Rôles** (points 10 à 15, 27) : l'article 50 ne s'applique pas aux modèles d'IA à usage général en tant que tels (point 27). Une entreprise qui a développé un système interactif en interne et le met en service pour son propre usage sous son nom est un fournisseur (point 11, exemple). Une personne morale « reste un déployeur même si elle fait intervenir des tiers (par exemple, des sous-traitants) » qui exploitent le système en son nom (point 14). On peut être à la fois fournisseur et déployeur (point 15).

### Interprétation appliquée au service Brow.X

**1. C'est un système d'IA.** Le choix de la réponse dépend de l'inférence d'un modèle de langage sur un texte libre. L'exclusion du point 30 i vise les mécanismes sans IA. Certitude : élevée.

**2. La comparaison avec l'e-mail marketing automatisé ne tient pas.** Un scénario d'e-mails marketing se déclenche sur une règle (un panier abandonné, une date) et n'attend pas de lire ce que la personne écrit. Ici, la cliente écrit librement, un modèle de langage comprend sa demande, et le service lui répond selon ce qu'elle a écrit, puis lit sa réponse et poursuit (H2, H7). C'est la description d'un échange « réactif » au sens du point 30 ii. La part purement déterministe du service (une route où aucun appel au modèle n'intervient) ressemble, elle, à une réponse fondée sur des règles ; mais dès que le modèle de langage classe le message ou choisit le modèle, l'argument tombe. Certitude : moyenne à élevée.

**3. La comparaison avec le routage de tickets tient à moitié.** Quand le service classe un message et le remet à l'équipe, ou propose un texte qu'une personne relit et envoie, la cliente interagit avec une personne : c'est le cas exclu du point 30 iii (conseillers aidés par l'IA). Cette part du service est hors du paragraphe 1. Quand le service envoie lui-même la réponse, plus aucun humain n'est l'interlocuteur. Certitude : élevée pour la part humaine, moyenne à élevée pour la part automatique.

**4. L'argument « le texte est écrit par un humain » : le point le plus discutable.** Pour Simon : l'IA ne produit aucun contenu, elle sélectionne ; la cliente ne lit que des phrases validées par l'équipe ; cela rapproche le service d'un système « sans production ou modification de contenu », cité hors champ. Contre : (a) le paragraphe 1 porte sur l'interaction, pas sur le contenu, qui relève des paragraphes 2 et 4 ; (b) les lignes directrices admettent comme sortie « tout type de contenu ou d'actions » ; (c) l'exemple hors champ suppose que la personne n'a pas « la possibilité d'interagir directement avec le système », alors qu'ici elle lui écrit et qu'il lui répond ; (d) la seule porte de sortie décrite est qu'un humain examine et envoie chaque sortie comme interlocuteur principal, ce qui n'est pas la validation d'un modèle des semaines plus tôt ; (e) le but du texte, tel que le résume le point 28 des lignes directrices en renvoyant au considérant 132 (la version consolidée ne reprend pas les considérants, non relus ici), est que la personne sache à qui elle parle pour régler sa confiance, et ce but vaut autant quand l'IA se trompe de modèle que quand elle se trompe de phrase. Les lignes directrices ne traitent pas expressément le cas « modèle écrit par un humain, choisi par une IA ». Lecture la plus probable : dans le champ. Certitude : moyenne.

**5. L'exception « évident » ne joue pas, et la conception actuelle la ferme.** La signature d'équipe et la consigne de donner l'impression d'un traitement humain visent exactement l'inverse de l'évidence. Que les clientes soient des professionnelles de la beauté ne change rien : le public professionnel qui relève le seuil est celui qui connaît le système (développeurs, personnel formé), pas un public professionnel d'un autre métier. Certitude : élevée.

**6. Qui porte l'obligation.**

| Acteur | Rôle probable | Conséquence |
| --- | --- | --- |
| Anthropic | Fournisseur du modèle d'IA à usage général (chapitre V). L'article 50 ne vise pas les modèles (point 27) | Aucune obligation au titre du paragraphe 1 pour ce service |
| Waimia | Développe le système. Fournisseur si elle le met en service auprès de Brow.X sous son propre nom, et clairement fournisseur si le cœur du système est réutilisé pour d'autres clients (`AGENTS.md`, leçon sur le `core`) | Porte l'obligation de conception : le système doit être fait pour informer |
| Brow.X | Déployeur dans tous les cas (elle décide de l'usage ; le recours à un prestataire n'y change rien, point 14). Fournisseur aussi si l'on retient qu'elle « fait développer » le système et le met en service pour son propre usage sous sa marque | Pas d'obligation propre au paragraphe 1 en tant que simple déployeur ; exposée au droit de la consommation et au RGPD (sections 6 et 7) |

Le texte ne permet pas de trancher seul entre Waimia et Brow.X : cela dépend de qui fournit le système à qui et sous quel nom, donc du contrat et des faits. Deux remarques : la décision G6 (« Brow.X a tout signé et en porte la responsabilité ») règle au mieux la répartition entre les deux sociétés, pas la désignation du fournisseur par le règlement, qui s'apprécie sur les faits ; et un fournisseur qui livre un système conçu pour ne pas informer ne peut pas se décharger sur le déployeur, puisque l'obligation est une obligation de conception. Certitude sur la répartition : faible à moyenne. C'est une question pour l'avocat.

**7. Le bouton « Demander à l'agent » de l'application** est lui aussi une interaction directe avec un système d'IA, mais avec le personnel de Brow.X, qui sait qu'il utilise une IA : c'est l'exemple même de l'exception (assistant interne réservé à du personnel formé). Garder le libellé explicite. Certitude : élevée.

### Ce qu'il faudrait changer selon la réponse

- **Si l'article 50 §1 s'applique (lecture la plus probable)** : une mention claire dans chaque premier message envoyé sans personne, dans le message lui-même (une information dans la seule politique de confidentialité est jugée insuffisante, point 38) ; un modèle de réponse honnête quand une cliente demande si elle parle à une personne, ou le renvoi immédiat à l'équipe ; la consigne « donner l'impression qu'un membre de l'équipe traite la demande » réécrite pour les envois automatiques ; la mention prévue dans le système dès sa conception, avec une trace (date, modèle, mention présente) pour prouver la conformité. Formulations en section 10.
- **Si un avocat conclut que le paragraphe 1 ne s'applique pas** : garder cet avis écrit, et traiter quand même le risque de pratique trompeuse (section 7), qui ne dépend pas de l'article 50.
- **Pour sortir du champ sans mention** : il faudrait qu'une personne examine et envoie chaque réponse (le clic), ce qui renonce à l'autonomie ; ou que l'envoi ne repose sur aucune IA (règles pures sur le formulaire), ce qui ne couvre qu'une petite part des demandes.

## 4. Question 2 : article 50 §2 et §4, contenu « généré par IA »

### Réponse courte

Non : un modèle dont le brouillon a été écrit avec l'aide d'une IA, puis validé par une personne et envoyé tel quel, n'a pas à être marqué ni étiqueté par Brow.X ou Waimia au titre des paragraphes 2 et 4. **Certitude : élevée** pour le paragraphe 4, **moyenne à élevée** pour le paragraphe 2. Un point reste à regarder : la « proposition de réponse » en texte libre (exceptions), qui est, elle, un texte généré par un système que Waimia a construit.

### Texte

Article 50 §2 : les fournisseurs de systèmes d'IA « qui génèrent des contenus de synthèse de type audio, image, vidéo ou texte » veillent à ce que les sorties soient « marquées dans un format lisible par machine ». L'obligation ne s'applique pas quand le système remplit « une fonction d'assistance pour la mise en forme standard » ou ne modifie pas « de manière substantielle les données d'entrée fournies par le déployeur ».

Article 50 §4, second alinéa : les déployeurs d'un système qui génère ou manipule « des textes publiés dans le but d'informer le public sur des questions d'intérêt public » l'indiquent, sauf si le contenu « a fait l'objet d'un processus d'examen humain ou de contrôle éditorial » et qu'une personne « assume la responsabilité éditoriale de la publication ».

Article 111 §4 : pour les systèmes génératifs mis sur le marché avant le 2 août 2026, conformité au paragraphe 2 au plus tard le 2 décembre 2026.

### Autorités

- Le paragraphe 2 pèse sur le **fournisseur du système génératif**, et l'obligation porte sur un marquage lisible par machine, pas sur une mention visible (point 71).
- Sont hors du paragraphe 2 les sorties qui « ne font que reproduire des contenus existants ou permettent la présentation ou l'agencement de contenus déjà existants » (point 65), ainsi que les courtes suites de caractères et les sorties de machine à machine (point 68).
- Le paragraphe 4 ne vise le texte que s'il est **publié**, c'est-à-dire accessible à un nombre indéterminé de lecteurs, et s'il porte sur une question d'intérêt public (point 131). L'examen humain doit être un examen de fond ; une relecture formelle ne suffit pas (points 130 et suivants, questions et réponses 7 et 8).
- La correction d'orthographe et les retouches mineures sont de la « mise en forme standard » ; un résumé ou une réécriture qui change le fond ne l'est pas (points 90 à 92).

### Interprétation

**Au moment de l'envoi**, le service ne génère aucun texte : il reproduit un modèle existant et y pose des variables lues par le code. C'est le cas du point 65. Pas de marquage. Certitude : élevée.

**Au moment où le brouillon du modèle est écrit avec une IA**, l'obligation de marquage est celle du fournisseur de l'outil génératif utilisé, pas celle de la personne qui s'en sert. Le texte est ensuite repris, corrigé et validé par une personne, puis stocké comme modèle. Rien dans le paragraphe 2 n'impose à Brow.X ou à Waimia de marquer ce modèle ni de le signaler à la cliente. Certitude : moyenne à élevée (le règlement ne dit rien du devenir d'un texte après relecture, hors du paragraphe 4).

**Le paragraphe 4 est sans objet** : un e-mail de SAV adressé à une cliente n'est ni « publié », ni un texte sur une question d'intérêt public. La relecture humaine et la responsabilité éditoriale sont une exception à une obligation qui ne s'applique déjà pas ici. Elles restent utiles ailleurs : elles nourrissent la défense en droit de la consommation (le contenu est bien celui de Brow.X). Certitude : élevée.

**Point à regarder : la proposition de réponse (texte libre de l'IA, envoyé après un clic).** Le proposeur est un système qui génère du texte, et Waimia ou Brow.X en est le fournisseur au sens du règlement. Le paragraphe 2 pourrait donc viser ses sorties. Arguments pour l'écarter : la sortie est un gabarit relu, modifiable et envoyé par une personne ; le marquage lisible par machine d'un court texte d'e-mail a peu de sens technique, et le règlement réserve « l'état de la technique » ; l'exception des applications « interentreprises » (point 87) ne convient pas, car la sortie quitte l'entreprise. Je n'ai pas trouvé de passage des lignes directrices qui règle ce cas d'un outil interne de rédaction dont la sortie est envoyée par un humain. Certitude : faible. Question pour l'avocat ; échéance à garder en tête, le 2 décembre 2026 pour un système en service avant le 2 août 2026.

### Ce qu'il faudrait changer

Rien pour les modèles. Garder la trace de la validation humaine de chaque modèle (qui, quand, quelle version) : elle prouve que le texte est celui de Brow.X. Pour la proposition de réponse, attendre l'avis de l'avocat avant d'ouvrir la phase visible, ou à défaut ajouter un en-tête technique d'e-mail signalant un brouillon assisté par IA (coût faible, sans effet pour la cliente).

## 5. Question 3 : qualification du système

### Réponse courte

Le service n'est pas un système à haut risque au sens de l'annexe III et ne relève d'aucune pratique interdite ; il relève, une fois les envois ouverts, des seules obligations de transparence de l'article 50 et de la maîtrise de l'IA de l'article 4. **Certitude : élevée**, avec un point de vigilance sur la lecture des pièces d'identité.

### Texte

Annexe III (version consolidée), huit domaines : biométrie ; infrastructures critiques ; éducation ; emploi ; accès aux services privés essentiels et aux services publics (aide sociale, solvabilité et note de crédit, tarification en assurance vie et santé, appels d'urgence) ; répression ; migration ; justice et processus démocratiques. Le service après-vente d'un commerçant n'y figure pas. Le point 8 a) vise les systèmes utilisés par les autorités judiciaires ou pour elles, y compris en règlement extrajudiciaire d'un litige : il ne vise pas le traitement d'une réclamation par le vendeur lui-même.

Le haut risque de l'annexe III ne s'applique de toute façon qu'à partir du 2 décembre 2027 (article 113).

### Interprétation

- **Solvabilité, crédit** : le service n'évalue pas la solvabilité. Un remboursement sous un seuil n'est pas une note de crédit. Certitude : élevée.
- **Biométrie** : le modèle lit une pièce d'identité « pour vérifier qu'elle est présente et conforme à la demande » (`docs/rgpd/registre-traitement.md`). Tant qu'il ne compare pas un visage à une personne et n'identifie personne par ses traits, ce n'est ni de l'identification biométrique à distance ni de la catégorisation biométrique. À ne jamais faire évoluer vers une comparaison de visages sans réexamen. Certitude : moyenne à élevée.
- **Reconnaissance des émotions** : le classement du « ton » d'un message écrit (colère, menace) n'est pas une reconnaissance des émotions à partir de données biométriques, seule visée par le règlement. Certitude : élevée (article 3, point 39 : reconnaissance des émotions « sur la base de leurs données biométriques »).
- **Pratiques interdites (article 5)** : rien dans la conception n'y ressemble (manipulation, exploitation de vulnérabilités, notation sociale). Certitude : élevée.
- **Article 4** : Brow.X et Waimia doivent prendre des mesures pour que les personnes qui utilisent le système (Myriam, Cindy) en comprennent le fonctionnement et les limites. Le mode d'emploi (`docs/mode-emploi.md`) y contribue ; le dater et le conserver.

### Ce qu'il faudrait changer

Rien. Écrire une ligne de qualification dans le registre (« risque limité : article 50 ; hors annexe III ») et la revoir à chaque nouvelle capacité, en particulier toute lecture d'image de visage.

## 6. Question 4 : RGPD

### Réponse courte

| Sujet | Réponse | Certitude |
| --- | --- | --- |
| Base légale | Exécution du contrat pour le SAV d'une cliente partie au contrat ; intérêt légitime pour les interlocutrices d'une société cliente et pour le choix de faire lire les messages par un modèle de langage, à documenter | moyenne à élevée |
| Information (articles 13 et 14) | Obligatoire sur les destinataires et sur le transfert vers les États-Unis, quelle que soit la réponse sur l'article 50. Mentionner l'IA n'est pas exigé par le RGPD hors décision automatisée ; c'est une bonne pratique | élevée sur les destinataires et transferts, moyenne sur l'IA |
| Article 22, service actuel | Une réponse d'information, une question ouverte, l'ouverture d'une réclamation ne sont pas des décisions à effet juridique ou significatif | élevée, avec un cas à vérifier (refus d'annulation) |
| Article 22, lot 5 | Un refus automatique entre très probablement dans l'article 22 et dans l'article 47 de la loi Informatique et Libertés. Un remboursement accordé seul n'est traité par aucune source lue | moyenne pour le refus, faible pour l'accord |
| Sous-traitance | Brow.X responsable, Waimia sous-traitant, Anthropic sous-traitant ultérieur si la clé est chez Waimia. L'accord du dépôt est un projet à compléter | élevée sur les rôles |
| Transferts | Clauses contractuelles types, avec une évaluation écrite du transfert à conserver. Inscription d'Anthropic au Data Privacy Framework : non trouvée | élevée sur le mécanisme |
| Conservation | Durée de la relation, puis archivage limité à la prescription ; les durées de l'accord restent entre crochets | moyenne |
| AIPD | Pas présumée obligatoire pour le service actuel, mais recommandée dans le doute ; présumée requise au lot 5 | moyenne |

### Texte

- **Article 6 §1** : b) traitement « nécessaire à l'exécution d'un contrat auquel la personne concernée est partie » ; f) intérêts légitimes, sauf si prévalent les droits de la personne.
- **Article 13 §1** : e) « les destinataires ou les catégories de destinataires » ; f) l'intention de transférer vers un pays tiers, la référence aux garanties et le moyen d'en obtenir une copie. **Article 13 §2 f)** : « l'existence d'une prise de décision automatisée, y compris un profilage, visée à l'article 22, paragraphes 1 et 4 », avec des informations utiles sur la logique et les conséquences.
- **Article 22 §1** : droit de ne pas faire l'objet d'une décision « fondée exclusivement sur un traitement automatisé […] produisant des effets juridiques la concernant ou l'affectant de manière significative de façon similaire ». §2 a) : exception si la décision est nécessaire à la conclusion ou à l'exécution d'un contrat. §3 : dans ce cas, au moins le droit « d'obtenir une intervention humaine », d'exprimer son point de vue et de contester.
- **Loi Informatique et Libertés, article 47** (Légifrance, lu le 2026-11-17 : <https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000037823131>) : aucune décision à effet juridique ou significatif ne peut être prise sur le seul fondement d'un traitement automatisé, sauf dans les cas a) et c) de l'article 22 §2, avec ses garanties, et « à condition que les règles définissant le traitement ainsi que les principales caractéristiques de sa mise en œuvre soient communiquées […] à l'intéressé s'il en fait la demande ».
- **Article 28** : contrat de sous-traitance ; §2 et §4 pour les sous-traitants ultérieurs.
- **Article 35** : analyse d'impact quand le traitement est susceptible d'engendrer un risque élevé.
- **Article 5 §1 c) et e)** : minimisation, conservation limitée.
- **Décision d'exécution (UE) 2021/914** (clauses contractuelles types), clause 14 : les parties évaluent la législation du pays de destination et en gardent une trace, à remettre à l'autorité sur demande.

Point de texte important : l'article 22 ne parle pas d'IA. Une règle chiffrée exécutée par du code est un « traitement automatisé » au même titre qu'un modèle de langage. L'argument « l'IA ne fait que trier » ne sert donc à rien pour l'article 22 : ce qui compte est qu'aucune personne ne prenne la décision.

### Autorités

- **Décision automatisée.** Lignes directrices du G29 reprises par le CEPD (WP251 rév.01, <https://ec.europa.eu/newsroom/article29/redirection/document/49826>) : « exclusivement » veut dire sans intervention humaine dans la décision ; un contrôle humain ne compte que s'il est réel et exercé par quelqu'un qui peut changer la décision. Un effet juridique touche les droits de la personne, y compris ses droits tirés d'un contrat. L'effet « similaire » suppose une conséquence sérieuse (situation financière, accès à un service, effet durable). L'exception « contrat » suppose qu'il n'existe pas de moyen aussi efficace et moins intrusif.
- **CJUE, 7 décembre 2023, C-634/21, SCHUFA** : trois conditions cumulatives (une décision, exclusivement automatisée, à effet juridique ou significatif) ; l'article 22 §1 pose une interdiction de principe (point 52).
- **CJUE, 27 février 2025, C-203/22, Dun & Bradstreet Austria** : en cas de décision automatisée, la personne peut exiger une explication compréhensible de la procédure et des principes appliqués.
- **Conclusions de l'avocate générale Medina, 15 octobre 2026, C-568/25** (vente à distance, refus automatique d'un moyen de paiement) : non contraignantes, la Cour n'a pas statué, et elles n'ont été lues que sur un miroir non officiel. Elles retiennent l'article 22 quand le refus peut empêcher le contrat, et exigent pour l'exception « contrat » l'absence d'alternative moins intrusive. C'est le texte le plus proche du commerce en ligne ; à relire à la source avant de le citer.
- **CNIL**, « Profilage et décision entièrement automatisée » (<https://www.cnil.fr/fr/profilage-et-decision-entierement-automatisee>) : interdiction de principe ; exemple d'effet significatif : une décision qui a des conséquences sur la situation financière.
- **CNIL**, conseils sur les agents conversationnels, 19 février 2021 (<https://www.cnil.fr/fr/chatbots-les-conseils-de-la-cnil-pour-respecter-les-droits-des-personnes>) : une conversation sans intervention humaine ne peut conduire à elle seule à des décisions importantes pour la personne.
- **Décision favorable, seuil de faible montant** : **non trouvé**. Aucune source lue ne traite d'un remboursement accordé seul ni ne fixe de montant sous lequel un refus cesserait d'être significatif.
- **« Omnibus numérique » RGPD** (proposition COM(2025) 837 du 19 novembre 2025) : elle réécrit l'article 22. Au 2026-11-17 : mandat du Conseil du 21 octobre 2026, Parlement sans position, pas de trilogue, rien au Journal officiel. **L'article 22 actuel s'applique sans changement.**
- **Base légale.** Référentiel CNIL « gestion des activités commerciales » (<https://www.cnil.fr/sites/default/files/atoms/files/referentiel_traitements-donnees-caractere-personnel_gestion-activites-commerciales.pdf>) : réclamations et service après-vente relèvent de l'exécution du contrat. CEPD, lignes directrices 2/2019 : l'article 6 §1 b) ne couvre pas ce qui est utile mais pas objectivement nécessaire au contrat. CEPD, lignes directrices 1/2024 version 2.0 du 10 novembre 2026 : l'intérêt légitime ne peut pas fonder à lui seul une décision automatisée.
- **Information sur l'IA.** Les fiches IA de la CNIL sur l'information et sur l'analyse d'impact ne visent que le développement de systèmes, pas leur déploiement. Pour le déploiement, la foire aux questions de la CNIL sur l'IA générative (18 juillet 2024, <https://www.cnil.fr/fr/les-questions-reponses-de-la-cnil-sur-lutilisation-dun-systeme-dia-generative>) demande de la vigilance sur les données envoyées à un système utilisé par API, un contrat de sous-traitance avec le fournisseur et une attention aux transferts hors de l'Union ; elle n'impose pas, au titre du RGPD, de dire aux clients qu'une IA lit leurs messages. La fiche CNIL et France Num pour les petites entreprises (mars 2025) présente cette information comme une possibilité. Le WP251 tient pour une bonne pratique d'informer même hors article 22. Publication CNIL de 2025 ou 2026 sur l'IA dans la relation client : **non trouvée**.
- **Analyse d'impact.** Lignes directrices WP248 : neuf critères, deux suffisent en général à présumer l'obligation ; parmi eux la décision automatisée à effet significatif, l'usage innovant, les données très personnelles, le traitement qui empêche d'exercer un droit ou de bénéficier d'un contrat. Liste CNIL des traitements soumis (délibération 2018-327) : rien sur le SAV ni sur l'IA générative en tant que telle. Liste CNIL des traitements dispensés (délibération 2019-118) : le SAV n'y figure pas, et la CNIL recommande l'analyse en cas de doute. Fiche CNIL sur l'analyse d'impact des systèmes d'IA : les systèmes d'IA générative relèvent de l'usage innovant ; un traitement de profilage ou de décision automatisée fondé sur l'IA appelle toujours une analyse.
- **Transferts.** Le Data Privacy Framework est en vigueur : le Tribunal a rejeté le recours en annulation (T-553/23, 3 septembre 2025) ; un pourvoi est pendant (C-703/25 P), non jugé à ma connaissance. Le CEPD a demandé le 31 juillet 2026 à la Commission d'examiner l'effet d'un arrêt américain sur ce cadre. Inscription d'Anthropic au registre officiel : **non trouvée** (registre illisible par outil) ; son addendum repose sur les clauses contractuelles types (`docs/rgpd/sources.md`). CEPD, recommandations 01/2020 : évaluer la loi et les pratiques du pays de destination pour le transfert précis.
- **Conservation.** Référentiel CNIL : données du contrat gardées pendant la relation, puis en archivage intermédiaire pour un délai raisonnable, dans la limite de la prescription. Aucune durée chiffrée propre aux réclamations.
- **Pièce d'identité.** Référentiel CNIL : la simple consultation d'un justificatif peut suffire ; une copie ne se garde que si la loi le prévoit ou pour une preuve, avec des mesures de sécurité renforcées. Position d'une autorité sur la lecture d'une pièce d'identité par un modèle de langage : **non trouvée**.

### Interprétation

**Base légale.** Le SAV d'une commande relève du contrat. Deux nuances. Une entrepreneure individuelle est partie au contrat ; la salariée d'un salon qui écrit pour sa société ne l'est pas, et ses données relèvent de l'intérêt légitime. Faire lire les messages par un modèle de langage est un moyen choisi par Brow.X, utile mais pas « objectivement nécessaire » au contrat : mieux vaut écrire une courte mise en balance de l'intérêt légitime (gain de délai pour la cliente, données limitées, pas d'entraînement, exceptions vers une personne) que de tout faire reposer sur le contrat. Le projet d'accord laisse ce point entre crochets (article 5 a).

**Information.** Indépendamment du règlement sur l'IA, la politique de confidentialité de Brow.X doit nommer les catégories de destinataires (l'agence prestataire, le fournisseur du modèle d'IA, l'hébergeur) et le transfert vers les États-Unis avec ses garanties. Le projet d'accord le prévoit déjà (article 5 b : mention « à ajouter à la politique de confidentialité et au formulaire de contact ») : je n'ai pas vérifié que c'est fait sur le site. Dire que le tri est fait par une IA est la suite logique, et sert aussi l'article 50.

**Article 22, service actuel.**

- Réponse d'information sur une commande ou un colis : aucune décision, aucun effet sur les droits. Hors article 22.
- Question ouverte, demande de pièce : une étape d'instruction, pas une décision.
- Ouverture ou relance d'une réclamation chez le logisticien : un acte favorable à l'instruction du dossier, sans effet sur les droits de la cliente. Ne pas l'ouvrir revient à laisser le dossier à l'équipe, pas à refuser.
- **Cas à vérifier** : tout modèle dont le sens est un refus opposé à une demande, même courtois. Le dépôt contient un modèle « commande trop avancée » (réponse à une demande d'annulation). S'il part sans personne, c'est le service qui dit non à une demande portant sur le contrat. L'effet est sans doute limité (pour une consommatrice, le droit de rétractation reste ouvert), mais le registre du dépôt affirme « pas de refus automatique » : il faut soit laisser ce modèle à l'équipe, soit vérifier qu'il ne ferme aucun droit et le dire dans le texte.

**Article 22, lot 5 (règles chiffrées sans personne).**

- La validation d'une règle par Brow.X, à l'avance, n'est pas une intervention humaine dans la décision individuelle : le WP251 exige quelqu'un qui puisse changer la décision prise pour cette personne.
- **Refus automatique** (remboursement, geste, renvoi) : il touche un droit ou une attente née du contrat et la situation financière de la cliente. Lecture la plus probable : article 22 et article 47 applicables. Il faudrait alors pouvoir invoquer l'exception « contrat », ce qui suppose de montrer qu'aucun moyen moins intrusif n'existe ; or laisser les refus à l'équipe est précisément ce moyen, et c'est ce que fait le service aujourd'hui. Un refus automatique est donc difficile à justifier. Le doute porte sur le caractère « significatif » d'un petit montant : aucune source ne donne de seuil.
- **Accord automatique** (remboursement sous un seuil) : le texte ne distingue pas selon le sens de la décision, et aucune autorité lue ne traite le cas. La loi suisse, elle, l'exempte expressément quand la demande est satisfaite. Risque pratique faible, puisque personne n'a intérêt à contester ; incertitude juridique réelle.
- Dans les deux cas, si l'article 22 s'applique : information préalable dans la politique de confidentialité (article 13 §2 f), revue par une personne sur demande, possibilité de contester, explication de la règle sur demande (article 47, arrêt Dun & Bradstreet).

**Sous-traitance.** Les rôles du projet d'accord sont cohérents. Trois points fragiles, déjà notés dans `docs/rgpd/` : la propriété de la clé Anthropic décide de qui contracte avec Anthropic ; l'offre gratuite de GitHub n'est pas couverte par son addendum ; l'applicabilité de l'addendum de Neon à l'offre gratuite n'est pas confirmée. S'y ajoute un écart interne : la décision G6 dit que Brow.X « a tout signé », alors que l'accord et le registre du dépôt sont des projets à champs vides marqués « à faire relire par un juriste avant signature ». Un traitement de données réelles sans contrat de sous-traitance signé est un manquement à l'article 28, pour les deux parties.

**Transferts.** Le mécanisme (clauses contractuelles types, module 3) tient sans le Data Privacy Framework. Ce qui manque est l'évaluation écrite du transfert, que la clause 14 impose de conserver ; le registre la marque « à réaliser ». Elle doit dire quelles données partent (texte des messages, pièces, pièce d'identité), où (stockage aux États-Unis, inférence « global » ou « us »), et combien de temps (jusqu'à 30 jours, deux ans si le contenu est signalé).

**Conservation.** Les durées proposées dans l'accord (12 mois après clôture) sont dans l'esprit du référentiel. Elles doivent être arrêtées par Brow.X et écrites dans la politique de confidentialité.

**Analyse d'impact.** Service actuel : un critère sûr (usage innovant), un second discutable (pièces d'identité et photos envoyées à un modèle hébergé aux États-Unis). Pas de présomption d'obligation, mais la CNIL recommande l'analyse dans le doute, et le projet d'accord la pose déjà comme une décision à prendre (article 6.6). Lot 5 : décision automatisée à effet, refus possible d'un droit, usage innovant : au moins deux critères, analyse présumée requise avant mise en service. La décision appartient à Brow.X ; Waimia fournit la description technique.

**Pièce d'identité.** C'est le point le plus sensible du traitement. Le modèle la lit seulement pour constater qu'elle est présente et conforme. La minimisation pousse à se demander si un contrôle sans modèle (présence d'une pièce jointe, puis vérification par une personne) ne suffirait pas, puisque cette lecture ajoute une copie de 30 jours aux États-Unis. Aucune autorité lue ne tranche.

### Ce qu'il faudrait changer

- Compléter et faire signer l'accord de sous-traitance avant toute ouverture d'envoi ; lever l'écart avec G6.
- Mettre à jour la politique de confidentialité de Brow.X (texte en section 10) et la mention du formulaire de contact.
- Écrire la mise en balance de l'intérêt légitime et l'évaluation du transfert.
- Faire une analyse d'impact courte maintenant, à compléter avant le lot 5.
- Lot 5 : accords automatiques possibles sous seuil, avec revue humaine sur simple réponse ; tout refus et toute réponse moins favorable que la demande restent à l'équipe. C'est la conception la plus simple à défendre, et elle évite d'avoir à plaider l'exception « contrat ».
- Vérifier le modèle « commande trop avancée » et tout modèle au sens négatif.
- Réexaminer la lecture de la pièce d'identité par le modèle.

## 7. Question 5 : droit de la consommation, signature « L'équipe Brow.X Professionnel »

### Réponse courte

Risque réel mais non tranché. Aucune décision de justice, aucune position de la DGCCRF ni de la Commission n'a été trouvée sur le fait de laisser croire qu'une personne répond. La signature d'équipe, seule, se défend : le texte est bien celui de l'équipe, validé par elle, envoyé pour le compte de Brow.X. Ce qui expose, c'est l'ensemble : une consigne écrite de « donner l'impression qu'un membre de l'équipe traite la demande », aucune information, et une réponse qui peut peser sur ce que la cliente décide de faire de ses droits. Le fait que la cliente soit une professionnelle ne supprime pas le risque : les pratiques trompeuses s'appliquent aussi entre professionnels. **Certitude : faible à moyenne** sur la qualification ; **élevée** sur l'applicabilité aux professionnelles.

### Texte

Code de la consommation (Légifrance, lu le 2026-11-17 : <https://www.legifrance.gouv.fr/codes/id/LEGISCTA000032227305>).

- L121-1 : une pratique est déloyale si elle est contraire à la diligence professionnelle et altère, ou peut altérer, « de manière substantielle le comportement économique du consommateur normalement informé et raisonnablement attentif et avisé ».
- L121-2 : pratique trompeuse quand elle repose sur des présentations « fausses ou de nature à induire en erreur » portant notamment sur « d) Le service après-vente », « f) L'identité, les qualités, les aptitudes et les droits du professionnel », « g) Le traitement des réclamations et les droits du consommateur ».
- L121-3 : omission trompeuse d'une information substantielle.
- L121-4 : liste des pratiques réputées trompeuses. Aucune ne vise la simulation d'une personne.
- L121-5 : « Les dispositions des articles L. 121-2 à L. 121-4 sont également applicables aux pratiques qui visent les professionnels et les non-professionnels. »
- L132-2 (lu par extraction, non relu à l'écran) : deux ans d'emprisonnement et 300 000 euros d'amende, pouvant être portée à 10 % du chiffre d'affaires ; peines aggravées quand la pratique passe par un support numérique.
- Article liminaire : la consommatrice est une personne physique qui agit hors de son activité professionnelle. Une professionnelle de la beauté qui achète pour son activité est une « professionnelle ».
- Directive 2005/29/CE : elle couvre les pratiques « avant, pendant et après » la transaction (article 3 §1) ; la « décision commerciale » comprend celle d'« exercer un droit contractuel » (article 2 k) ; l'article 6 §1 vise le service après-vente, le traitement des réclamations et l'identité du professionnel.

### Autorités

- Orientations de la Commission sur la directive 2005/29/CE (2021/C 526/01) : la directive s'applique au stade du service après-vente et aux pratiques qui utilisent des algorithmes, des décisions automatisées et de l'IA. Elles ne disent rien des agents conversationnels qui imitent une personne.
- Lignes directrices sur l'article 50, point 50 : l'obligation d'information de l'article 50 §1 s'ajoute au droit de la consommation, qui s'applique même quand la nature artificielle est évidente ; point 38 : les « représentations anthropomorphes susceptibles d'induire les utilisateurs en erreur » ne valent pas information.
- CJUE, 10 juillet 2019, C-649/17, Amazon EU : le vendeur doit offrir un moyen de le contacter rapidement et de communiquer efficacement ; un formulaire ou un e-mail peut suffire. Aucun droit général à un interlocuteur humain n'en découle.
- Pays-Bas, ACM et AP, opinion du 2 octobre 2025 sur les agents conversationnels de service client (<https://www.acm.nl/system/files/documents/opinie-acm-en-ap-chatbots-bij-klantenservice.pdf>) : un contact humain doit toujours rester possible ; il faut dire clairement à l'utilisateur qu'il communique avec une machine ; les artifices qui donnent l'impression d'un contact humain sont critiqués. C'est l'avis de deux autorités néerlandaises, pas une règle française, mais il montre le sens dans lequel des autorités de consommation lisent le sujet.
- DGCCRF : **non trouvé**. Aucune enquête, fiche ou décision sur ce point.
- Proposition de règlement « Digital Fairness Act » (COM(2026) 1100, présentée le 11 novembre 2026, non adoptée) : d'après la lecture de la proposition par la recherche, un article prévoirait, pour le service client en ligne après contrat, un contact humain sur demande de la consommatrice quand les autres moyens sont inefficaces ; une source secondaire signale aussi des règles sur les agents d'IA. Texte en discussion, limité aux consommateurs, non relu par moi : à suivre, sans effet aujourd'hui.

### Interprétation

**Ce qui se défend.** « L'équipe Brow.X Professionnel » n'est pas un faux nom de personne. Le message vient bien de Brow.X, son contenu a été écrit et validé par l'équipe, et l'équipe en répond. Une signature collective sur un envoi automatique est une pratique ancienne (confirmations de commande, avis d'expédition).

**Ce qui expose.** Trois éléments, pris ensemble :

1. La réponse est adaptée à ce que la cliente a écrit. Elle laisse donc entendre qu'une personne a lu le message et regardé le dossier, ce qu'un avis d'expédition ne fait pas.
2. La consigne écrite du projet est de produire cette impression. En cas de contrôle ou de litige, c'est la pièce qui fait passer d'un oubli à une intention.
3. L'effet possible sur une décision : une cliente qui croit qu'une personne a examiné sa demande peut renoncer à insister, à contester ou à exercer un droit. Le critère d'altération du comportement économique est là. Il est faible pour une réponse d'information (« votre colis est en route »), plus sérieux pour une demande de pièce d'identité, et net pour un refus (lot 5).

**Lien avec l'article 50.** Si l'article 50 §1 s'applique et n'est pas respecté, l'argument de la diligence professionnelle devient difficile à tenir : une obligation légale d'informer existait. Inversement, respecter l'article 50 éteint l'essentiel du risque de tromperie sur ce point.

**Si la cliente est une professionnelle.** L121-5 lui étend les pratiques trompeuses (L121-2 à L121-4). Elle perd en revanche les protections réservées à la consommatrice : droit de rétractation légal, garantie légale de conformité, médiation de la consommation. L'appréciation du caractère trompeur se fait sans doute au regard d'un professionnel moyen, plus averti ; cela ne suffit pas à rendre évident qu'une IA répond. Une entrepreneure individuelle qui achète pour un usage mixte peut être traitée en consommatrice quand la part professionnelle n'est pas prédominante (directive 2011/83/UE, considérant 17). Le service ne sait pas, message par message, à quel statut il a affaire : il faut donc concevoir pour le cas le plus protégé. Certitude : moyenne.

**Droits impératifs et lot 5.** Pour une consommatrice, le droit de rétractation (L221-18) et la garantie légale de conformité (L217-3 et suivants, d'ordre public) ne peuvent pas être réduits par une règle chiffrée du vendeur. Un refus automatique qui écarterait un droit légal engage Brow.X comme tout refus, et l'article L241-5 prévoit une amende civile contre le vendeur qui fait obstacle de mauvaise foi à la garantie légale. Tout refus écrit à une consommatrice devrait indiquer le médiateur de la consommation (L616-1 : à vérifier pour le détail). Certitude : moyenne à élevée sur le principe ; les articles ont été lus par extraction, à relire à l'écran.

### Ce qu'il faudrait changer

- Ne jamais ajouter d'indice humain fabriqué : prénom de conseillère, « je », délai artificiel d'envoi, formule du type « j'ai regardé votre dossier ». La signature d'équipe peut rester.
- Vérifier que chaque modèle ne dit que des choses vraies de la manière dont la demande a été traitée (« nous avons vérifié l'état de votre commande » est vrai si le code l'a fait).
- Ajouter la mention de la section 10 aux envois sans personne.
- Garder dans chaque réponse automatique une voie simple vers une personne (répondre à ce message suffit, si une réponse de contestation part bien à l'équipe).
- Réécrire la consigne « donner l'impression qu'un membre de l'équipe traite la demande » : l'objectif légitime est la qualité et le ton, pas l'illusion.
- Lot 5 : aucun refus automatique qui touche un droit légal ; voir aussi la section 6 (article 22 du RGPD).

## 8. Question 6 : clientes hors de France

### Réponse courte

Pour la Belgique, l'Espagne et les Pays-Bas, le règlement sur l'IA et le RGPD s'appliquent de la même façon : rien ne change sur le fond, seules l'autorité et la loi de consommation locale peuvent différer. Pour la Suisse, le RGPD et le règlement sur l'IA continuent de s'appliquer à Brow.X, et la loi suisse sur la protection des données s'ajoute, avec une règle plus stricte sur le refus automatique. **Certitude : élevée** pour l'Union, **moyenne** pour la Suisse.

### Texte

- Règlement sur l'IA, article 2 §1 : il s'applique aux fournisseurs qui mettent en service un système dans l'Union et aux déployeurs établis dans l'Union. Le lieu de résidence de la cliente n'est pas un critère.
- RGPD, article 3 §1 : il s'applique au traitement fait dans le cadre des activités d'un établissement dans l'Union, « que le traitement ait lieu ou non dans l'Union ».
- Règlement Rome I (593/2008) : la vente est régie par la loi du pays du vendeur (article 4 §1 a), mais une consommatrice garde la protection des règles impératives de son pays de résidence si le vendeur dirige son activité vers ce pays (article 6).
- Suisse, loi fédérale sur la protection des données (RS 235.1, <https://www.fedlex.admin.ch/eli/cc/2022/491/fr>) : elle s'applique aux états de fait « qui déploient des effets en Suisse » (article 3) ; devoir d'informer lors de la collecte (article 19) ; information sur toute décision prise exclusivement par traitement automatisé qui a des effets juridiques ou affecte la personne de manière significative, avec droit de faire valoir son point de vue et d'exiger une revue par une personne physique (article 21 al. 1 et 2) ; exception quand la décision est en lien direct avec un contrat « et la demande de cette dernière est satisfaite » (article 21 al. 3 a) ; règles sur la communication de données à l'étranger (articles 16 et 17).
- Suisse, loi contre la concurrence déloyale (RS 241), article 3 : indications inexactes ou fallacieuses sur soi-même ou ses prestations.
- Espagne, Ley 10/2025 du 26 décembre 2025 sur les services d'attention à la clientèle (<https://www.boe.es/eli/es/l/2025/12/26/10/con>) : elle interdit le répondeur automatique comme seul moyen d'attention au client et impose une attention personnalisée, mais elle vise les services de base et les entreprises d'au moins 250 salariés, ou de plus de 50 millions d'euros de chiffre d'affaires, ou de plus de 43 millions de bilan.
- Belgique, Code de droit économique, livre VI : pratiques déloyales, étendues aux relations entre entreprises par la loi du 4 avril 2019 (texte consolidé non relu).

### Autorités

- Suisse, Préposé fédéral (PFPDT), communiqué du 9 novembre 2023 (<https://www.edoeb.admin.ch/fr/09112023-la-loi-actuelle-sur-la-protection-des-donnees-est-directement-applicable-a-lia>) : quand un modèle de langage communique directement avec un utilisateur, celui-ci « a le droit de savoir s'il parle ou écrit à une machine ».
- Suisse, régulation de l'IA : décision du Conseil fédéral du 12 février 2025 ; projet mis en consultation annoncé pour le printemps 2027, non publié au 2026-11-17.
- Espagne, AESIA : reprend les questions et réponses de la Commission sur l'article 50 ; une fiche destinée au public rappelle que ces systèmes ne doivent pas se faire passer pour des humains. Le projet de loi espagnol sur l'IA est caduc (fiche du Congrès).
- Pays-Bas : opinion ACM et AP du 2 octobre 2025 citée en section 7 ; un guide définitif était annoncé pour l'automne 2026, non trouvé.
- CEPD, lignes directrices 3/2018 : le RGPD s'applique quelle que soit la localisation ou la nationalité de la personne concernée.

### Interprétation

| Pays | Ce qui change | Certitude |
| --- | --- | --- |
| Belgique | Rien pour le règlement sur l'IA et le RGPD. Une consommatrice garde ses règles impératives belges si Brow.X dirige son activité vers la Belgique. Les pratiques déloyales sont aussi sanctionnées entre entreprises | élevée, moyenne pour le détail belge |
| Espagne | Rien pour le règlement sur l'IA et le RGPD. La Ley 10/2025 ne vise pas une entreprise de la taille de Brow.X. Autorité nationale pour l'article 50 : AESIA | élevée ; les seuils sont à revérifier si Brow.X grandit |
| Pays-Bas | Rien sur les textes. C'est le pays où les autorités ont pris la position la plus nette contre l'apparence humaine et pour un contact humain possible | élevée sur les textes, moyenne sur le risque pratique |
| Suisse | Le RGPD et le règlement sur l'IA restent applicables à Brow.X. La loi suisse s'ajoute si le traitement produit des effets en Suisse : information à la collecte, et, pour une décision automatisée à effet significatif, information plus droit à une revue humaine, sauf si la demande de la cliente est satisfaite. Un remboursement accordé seul passe ; un refus seul ne passe pas. Le PFPDT attend que la personne sache qu'elle écrit à une machine. Les États-Unis ne sont pas un pays reconnu adéquat par la Suisse sans garantie : les clauses types doivent couvrir la Suisse (l'addendum d'Anthropic prévoit un complément suisse, `docs/rgpd/sources.md`) | moyenne |

Le droit de rétractation suisse pour la vente à distance et la loi applicable au contrat avec une cliente suisse n'ont pas été lus : **non trouvé**.

### Ce qu'il faudrait changer

- Une mention unique, conforme à la lecture la plus exigeante (article 50 §1, PFPDT, ACM et AP), vaut pour tous les pays. Pas de variante par pays.
- Traduire la mention dans la langue du modèle envoyé.
- Lot 5 : exclure au moins les clientes suisses de tout refus automatique, ou prévoir pour toutes la revue humaine sur demande, ce qui règle aussi l'article 22 du RGPD.
- Ajouter à la politique de confidentialité une ligne sur les transferts qui couvre aussi la Suisse.


## 9. Tableau : décision de conception, risque, recommandation

| Décision de conception | Risque | Recommandation |
| --- | --- | --- |
| Envoi d'un modèle choisi par un modèle de langage, sans personne, sans mention | Article 50 §1 probablement applicable depuis le 2 août 2026 ; amende jusqu'à 3 % du chiffre d'affaires (plafond bas pour une PME) ; pèse sur le fournisseur du système | Mention dans le message dès le premier envoi automatique (section 10). À confirmer par l'avocat avant l'ouverture des envois |
| Position « c'est une automatisation comme l'e-mail marketing » | Contredite par les lignes directrices (échange réactif, e-mail cité, gestion de correspondance) ; non tranchée pour le cas précis du modèle écrit par un humain | Ne pas bâtir la conformité sur cet argument ; le garder comme argument subsidiaire dans un avis écrit |
| Consigne « donner l'impression qu'un membre de l'équipe traite la demande » | Ferme l'exception « évident » ; pièce à charge pour une pratique trompeuse (L121-2, applicable aussi aux professionnelles par L121-5) | Réécrire : viser le ton et la qualité, pas l'illusion. Aucun indice humain fabriqué |
| Signature « L'équipe Brow.X Professionnel » | Faible, seule ; plus net si la réponse pèse sur une décision de la cliente | Garder la signature, ajouter la mention, garder une voie vers une personne |
| Information dans la seule politique de confidentialité | Jugée insuffisante seule pour l'article 50 §1 (point 38) | Politique de confidentialité et formulaire en complément, jamais à la place de la mention dans le message |
| Modèles dont le brouillon est écrit avec une IA, validés par une personne | Aucun au titre de l'article 50 §2 et §4 | Tracer la validation (qui, quand, version) |
| Proposition de réponse en texte libre, envoyée après un clic | Hors article 50 §1 (une personne est l'interlocutrice) ; article 50 §2 incertain pour le proposeur, échéance du 2 décembre 2026 | Question à l'avocat ; marquer « proposition IA » dans l'interface (déjà fait), garder la colonne d'origine |
| Questions ouvertes par modèle (pièce, adresse) | Renforce le caractère d'échange, donc l'article 50 §1 ; demande de pièce d'identité par un envoi automatique | Mention obligatoire sur ces envois ; demande de pièce d'identité laissée à l'équipe ou clairement signalée |
| Ouverture et relance de réclamations Futurlog | Faible : acte d'instruction, pas de décision sur la cliente | Rien à changer |
| Modèle « commande trop avancée » (refus d'annulation) envoyé seul | Refus automatique d'une demande ; contredit le registre (« pas de refus automatique ») | Laisser à l'équipe, ou vérifier qu'il ne ferme aucun droit et corriger le registre |
| Lot 5 : remboursement accordé sous un seuil, sans personne | Article 22 et article 47 non tranchés pour une décision favorable ; risque pratique faible | Possible avec information et revue humaine sur simple réponse ; analyse d'impact avant |
| Lot 5 : refus ou geste moindre décidé par règle, sans personne | Article 22 et article 47 très probablement applicables ; exception « contrat » difficile ; droit suisse : revue humaine exigible ; garantie légale et rétractation impératives pour une consommatrice | Ne pas automatiser les refus : ils restent à l'équipe |
| Lecture de pièces par le modèle, pièce d'identité comprise | Minimisation ; copie jusqu'à 30 jours aux États-Unis ; aucune position d'autorité | Réexaminer la nécessité pour la pièce d'identité ; l'écrire dans l'analyse d'impact |
| Transfert vers Anthropic (États-Unis) | Mécanisme valable (clauses types) mais évaluation du transfert non faite ; information des personnes à vérifier | Écrire l'évaluation ; compléter la politique de confidentialité ; trancher la propriété de la clé |
| Accord de sous-traitance et registre à l'état de projet, G6 « tout est signé » | Article 28 : traitement réel sans contrat signé | Compléter, faire relire, signer avant l'ouverture des envois |
| Clientes hors de France | Aucun régime plus léger ; Suisse plus stricte sur le refus automatique | Une seule mention pour tous ; pas de refus automatique |
| Réutilisation du cœur du système pour d'autres clients | Waimia devient clairement fournisseur au sens du règlement sur l'IA | Prévoir la mention dans le cœur, activée par défaut |

## 10. Formulation minimale d'information

À n'utiliser qu'après relecture de l'avocat. Principe tiré des lignes directrices : dire qu'il s'agit d'une IA (un mot vague comme « assistant » ne suffit pas), le dire dans le message, au plus tard au premier envoi automatique, et dire pour qui le service agit. Une seule mention par conversation suffit en général.

### Où la placer

| Emplacement | Rôle | Effet sur l'expérience |
| --- | --- | --- |
| **Dans le message automatique**, une ligne sous la signature, même taille que le texte | Remplit l'article 50 §1 et §5. C'est le seul emplacement qui suffit seul, d'après la lecture des lignes directrices | Une ligne ; le ton du message ne change pas |
| **Formulaire de contact**, sous le bouton d'envoi | Informe avant la première interaction pour les demandes passées par le formulaire ; sert aussi le RGPD | Discret, lu une fois |
| **Politique de confidentialité** | Obligatoire pour le RGPD (destinataires, transferts) ; complément pour l'article 50, jamais suffisant seul | Aucun |

Une question reste pour l'avocat : une mention placée sous la signature est-elle assez « claire et reconnaissable », ou faut-il une ligne en tête du message ? Les lignes directrices citent en exemple une étiquette dans l'en-tête de l'e-mail.

### Textes proposés

**Pied de message, version recommandée :**

> Cette réponse vous a été envoyée automatiquement : notre service d'assistance utilise une intelligence artificielle pour lire votre demande et choisir la réponse, dont le texte est rédigé par notre équipe. Pour qu'une personne de l'équipe reprenne votre demande, répondez simplement à ce message.

**Pied de message, version courte :**

> Réponse automatique, choisie par une intelligence artificielle parmi les textes de notre équipe. Répondez à ce message pour être mise en relation avec une personne.

**Formulaire de contact :**

> Votre message est d'abord lu par notre service d'assistance automatisé, qui utilise une intelligence artificielle. Les demandes qui le nécessitent sont traitées par notre équipe. En savoir plus (lien vers la politique de confidentialité).

**Politique de confidentialité, paragraphe à adapter :**

> Service après-vente. Pour répondre plus vite à vos demandes, vos messages et les informations de votre commande sont lus par un service automatisé qui utilise un modèle d'intelligence artificielle. Il classe votre demande, vérifie l'état de votre commande et de votre colis, et vous envoie une réponse rédigée par notre équipe, ou transmet votre demande à l'une de ses membres. Ce service est exploité pour notre compte par [nom de l'agence] ; le modèle d'intelligence artificielle est fourni par Anthropic. Vos données peuvent être traitées aux États-Unis, sur la base des clauses contractuelles types de la Commission européenne, dont vous pouvez demander une copie à [adresse]. Elles ne servent pas à entraîner des modèles. Elles sont conservées [durée]. Aucune décision de refus n'est prise sans l'intervention d'une personne. Vous pouvez à tout moment demander qu'une personne traite votre demande, en répondant à nos messages ou en écrivant à [adresse].

**Réponse quand une cliente demande si elle parle à une personne** (à prévoir comme modèle, ou renvoi immédiat à l'équipe) :

> Les premières réponses de notre service d'assistance sont envoyées automatiquement, avec l'aide d'une intelligence artificielle. Votre demande est transmise à une personne de l'équipe, qui vous répondra directement.

**Si le lot 5 ouvre un remboursement automatique**, ajouter à la politique de confidentialité et au message de remboursement :

> Ce remboursement a été accordé automatiquement, selon une règle fixée par Brow.X. Si vous souhaitez qu'une personne réexamine votre demande, répondez à ce message.

## 11. Questions à poser à un avocat

Règlement sur l'IA

1. Un service qui lit un e-mail avec un modèle de langage, choisit un modèle de réponse écrit et validé par un humain, et l'envoie sans personne, est-il « destiné à interagir directement » au sens de l'article 50 §1, au vu des points 30 et 31 des lignes directrices C(2026) 7702 ? L'argument « aucun contenu n'est généré » a-t-il une chance devant une autorité ?
2. Entre Waimia et Brow.X, qui est le « fournisseur » du système ? Que change le contrat (livraison sous le nom de qui, propriété du code, réutilisation du cœur pour d'autres clients) ? La clause G6 (« Brow.X porte la responsabilité ») protège-t-elle Waimia face à une autorité, ou seulement entre les parties ?
3. Une mention sous la signature de l'e-mail satisfait-elle l'article 50 §5 (« claire et reconnaissable ») ? Une mention au formulaire de contact suffit-elle pour les demandes qui en viennent ?
4. Une mention par conversation suffit-elle, ou faut-il la répéter à chaque envoi, le traitement des réclamations étant cité parmi les contextes sensibles (point 40) ?
5. Le proposeur de réponse en texte libre (sortie relue et envoyée par une personne) relève-t-il de l'article 50 §2, et que faut-il avoir fait au 2 décembre 2026 ?
6. Quelle autorité française contrôle l'article 50 aujourd'hui, la loi de désignation n'ayant pas été trouvée ?
7. Le règlement « omnibus » (UE) 2026/1744 change-t-il autre chose pour ce service que le délai sur l'article 50 §2 et la reformulation de l'article 4 ?

RGPD

8. Quelle base légale retenir pour la lecture des messages par un modèle de langage : contrat, intérêt légitime, ou les deux selon que la cliente est partie au contrat ou non ?
9. Le modèle « commande trop avancée » envoyé sans personne est-il une décision au sens de l'article 22 et de l'article 47 de la loi Informatique et Libertés ?
10. Lot 5 : un remboursement accordé seul sous un seuil entre-t-il dans l'article 22 ? Un refus de faible montant est-il « significatif » ? L'exception « nécessaire à l'exécution du contrat » peut-elle être invoquée alors qu'une équipe humaine traite déjà ces cas ? Que valent sur ce point les conclusions dans l'affaire C-568/25 ?
11. La validation préalable d'une règle chiffrée par Brow.X peut-elle compter comme une intervention humaine ? (Les lignes directrices disent non ; à confirmer.)
12. Une analyse d'impact est-elle obligatoire dès le service actuel, compte tenu de la lecture de pièces d'identité par un modèle hébergé aux États-Unis ?
13. La lecture d'une pièce d'identité par le modèle, pour constater sa présence et sa conformité, respecte-t-elle la minimisation ? Faut-il la retirer ?
14. L'accord de sous-traitance peut-il avoir effet au 2026-10-28, date antérieure à sa signature (article 2 du projet) ? Que faire pour la période déjà écoulée ?
15. L'évaluation du transfert vers Anthropic : contenu attendu, et incidence du pourvoi C-703/25 P et de la lettre du CEPD du 31 juillet 2026.
16. La politique de confidentialité actuelle de Brow.X couvre-t-elle les destinataires et le transfert ? (Non vérifiée dans ce dossier.)

Consommation et pays étrangers

17. La combinaison signature d'équipe, absence de mention et consigne interne d'apparence humaine peut-elle être qualifiée de pratique trompeuse (L121-2, 2° d, f ou g ; L121-3), y compris envers une professionnelle (L121-5) ? La mention de la section 10 suffit-elle à l'écarter ?
18. Comment traiter une entrepreneure individuelle qui achète pour un usage en partie personnel : consommatrice ou professionnelle, pour la rétractation et la garantie légale ?
19. Lot 5 : quelles règles chiffrées sont compatibles avec la garantie légale de conformité et le droit de rétractation ? Faut-il indiquer le médiateur dans chaque refus écrit ?
20. Clientes suisses : la loi suisse sur la protection des données s'applique-t-elle à Brow.X, faut-il un représentant en Suisse (article 14), et quelle loi régit la vente ?
21. La proposition de règlement « Digital Fairness Act » du 11 novembre 2026 contient-elle des règles sur le contact humain et sur les agents d'IA qui toucheraient ce service, et à quelle échéance ?

## 12. Écarts relevés dans le dépôt

Ils ne sont pas corrigés ici (aucun autre fichier n'a été touché).

1. `docs/propositions-brow-x.md` G6 dit que Brow.X « a tout signé » ; `docs/rgpd/accord-sous-traitance.md` et `docs/rgpd/registre-traitement.md` sont des projets à champs vides, « à faire relire par un juriste avant signature ».
2. Le registre et l'accord affirment « pas de refus automatique » ; le modèle T13 « commande trop avancée » est branché (`docs/routage.md`).
3. Le registre décrit « décision par règles en code » et « aucune décision à effet juridique ou significatif sans humain » ; la cible H (autonomie de bout en bout, lot 5) n'y figure pas. Il devra être mis à jour avant le lot 5.
4. `AGENTS.md` porte la consigne « chaque échange doit donner l'impression qu'un membre de l'équipe traite la demande », qui pèse contre le projet sur les questions 1 et 5.
5. L'accord (article 5 b) prévoit une mention « à ajouter à la politique de confidentialité et au formulaire de contact » : état réel sur le site non vérifié.
6. `docs/rgpd/sources.md` date du 2026-11-06 : les lignes directrices 1/2024 du CEPD ont été révisées le 10 novembre 2026 et le « Digital Fairness Act » proposé le 11 novembre 2026.

## 13. Limites de ce dossier

- **Lu à la source par moi** : version consolidée du règlement (UE) 2024/1689 au 27 juillet 2026 (articles 2, 3, 4, 6, 50, 99, 111, 113, annexe III) ; lignes directrices C(2026) 7702 en français (sections 1 à 4, 7 et 8, et le début de la section 6.2) ; questions et réponses de la Commission ; articles L121-2 et L121-5 du code de la consommation ; article 47 de la loi Informatique et Libertés ; passages de l'opinion ACM et AP.
- **Lu par deux recherches déléguées, non relu intégralement par moi** : RGPD, lignes directrices du G29 et du CEPD, arrêts SCHUFA et Dun & Bradstreet, fiches CNIL, référentiel CNIL, proposition « omnibus » RGPD et mandat du Conseil, droit suisse, espagnol, belge, Rome I, directive 2005/29/CE et ses orientations. Les citations en sont reprises telles que relevées ; trois ont été contrôlées et se sont trouvées exactes. Les autres sont à contrôler avant tout usage externe.
- **Lu sur une source non officielle** : conclusions dans l'affaire C-568/25 (miroir néerlandais) ; article L132-2 et articles sur la garantie légale (extraction, non relus à l'écran) ; état de la loi française de désignation des autorités (page ministérielle de 2025 et presse).
- **Non trouvé** : position de la DGCCRF, d'un juge ou de la Commission sur l'apparence humaine d'un service automatisé ; position d'une autorité sur une décision automatique favorable ou sur un seuil de montant ; inscription d'Anthropic au Data Privacy Framework ; issue du pourvoi C-703/25 P ; publication CNIL récente sur l'IA dans la relation client ; position d'une autorité sur la lecture d'une pièce d'identité par un modèle de langage ; guide définitif ACM et AP ; texte consolidé belge ; règles suisses sur la rétractation et la loi applicable.
- **Non lus** : les considérants du règlement sur l'IA (la version consolidée ne les reprend pas) ; le code de bonne pratique du 10 juin 2026 ; le texte du règlement (UE) 2026/1744 lui-même (seuls ses effets dans la version consolidée ont été lus) ; la politique de confidentialité et les conditions générales de vente actuelles de Brow.X.
- Aucune décision de justice n'interprète encore l'article 50. Les lignes directrices ne lient pas le juge.
