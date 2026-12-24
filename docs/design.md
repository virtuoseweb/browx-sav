# Design de l'application

Langage visuel fourni par Simon (2026-11-11, DESIGN.md « Vercel Inspired »), repris ici en jetons et adapté à une application dense :
tableaux, chronologies, canvas. Le guide d'origine décrit une page marketing ; ses manques (survol, focus, chargement, écrans
d'application) sont tranchés au §8. Aucun logo ni marque de tiers dans l'application : seulement ce langage.

**Habillage Brow.X (réunion du 2026-12-17, « branding aux couleurs de Brow.X », « plus de couleur », « boutons simplifiés »).** Couleurs et logo
relevés sur le thème Shopify public de browxprofessionnel.com : bordeaux du logo (`#840113`, titres `#911d2e`), rose pâle de l'en-tête
(`#fce9e7`), vert sauge de la marque (`#606b57`, `#acbf9b`, fonds `#f3f6ef`). Le site emploie Figtree, Asap et Montserrat ; l'application garde
Geist (chargée sans réseau au build). Le logo (`application/components/marque-browx.png`, recadré du fichier public `MainLogo.ai.png`) est le
seul logo de l'application : barre du haut et écran de connexion. Les noms de jetons n'ont pas changé : seules leurs valeurs ont suivi.

## 1. Principes

- **Le bordeaux est la marque, le vert est l'action.** `marque` (bordeaux) signe l'application : logo, liseré de 3 px en haut de la barre,
  ligne active du menu, titres de groupe des Réglages ; jamais un bouton. `action` (vert sauge foncé) porte le bouton principal. L'encre
  `ink` reste la couleur du texte.
- **Une action principale par écran**, en vert ; tout le reste est secondaire (blanc et filet `filet-bouton`), le destructif en rouge plein.
- **Rayon de 6 px dans l'application, jamais de pilule**, marqueurs et onglets compris (décision de Simon ; le guide prévoit des
  pilules pour le marketing seulement).
- **Graisse 600 au plus.** La voix des titres vient de l'interlettrage négatif, pas de la graisse.
- **Mono pour la couche technique seulement** : identifiants, codes de motif, n° de commande, en-têtes de tableau, horodatages.
- **Le dégradé multicolore n'existe qu'en grand**, sur l'écran de connexion. Jamais en icône, en marqueur ou en bandeau.
- **Ombres empilées légères avec filet intérieur**, jamais une ombre unique et lourde.

## 2. Couleurs

| Jeton | Valeur | Usage |
| --- | --- | --- |
| `marque` | `#911d2e` | liseré de la barre, filet de la ligne active du menu, filet des titres de section des Réglages |
| `marque-deep` | `#840113` | texte de marque : « SAV » de la barre, ligne active du menu (9:1 sur `marque-soft`), titres de groupe |
| `marque-soft` | `#fce9e7` | fond de la ligne active du menu, sélection de texte |
| `marque-pale` | `#fdf4f3` | en-tête des cartes de lecture des Réglages |
| `action` | `#3f5a3a` | bouton principal (texte blanc 7,68:1), lien de pagination, case cochée |
| `action-fort` | `#2d4229` | survol du bouton principal ; texte d'un choix en cours (9:1 sur `action-soft`) |
| `on-action` | `#ffffff` | texte sur `action` |
| `action-soft` | `#e6ecde` | fond d'un choix en cours (segment, bouton `aria-current`), survol de la pagination |
| `filet-bouton` | `#c9cfc1` | filet d'un bouton secondaire (le texte nomme le bouton ; le filet le rend visible sur la page) |
| `ink` | `#171717` | texte principal, surface inversée (17,9:1 sur blanc, 16,4:1 sur `canvas-soft`) |
| `on-ink` | `#ffffff` | texte sur encre |
| `body` | `#4d4d4d` | texte secondaire, liens du menu inactifs |
| `mute` | `#888888` | indications et texte d'appoint, jamais une information nécessaire (voir §8) |
| `hairline` | `#e1e3dc` | filets, bordures de carte, de champ, lignes de tableau |
| `hairline-strong` | `#a3a99c` | filet appuyé, bordure de champ au survol |
| `canvas` | `#ffffff` | cartes, fenêtres, champs |
| `canvas-soft` | `#f3f6ef` | fond de page (sauge pâle : les cartes blanches s'en détachent), en-tête de tableau |
| `canvas-soft-2` | `#e9eee3` | survol, zone en retrait, squelette |
| `link` | `#0070f3` | lien, information, focus |
| `link-deep` | `#0761d1` | lien pressé ou visité |
| `link-soft` | `#d3e5ff` | fond d'information |
| `error` | `#ee0000` | icône et bordure d'erreur |
| `error-deep` | `#c50000` | texte d'erreur |
| `error-soft` | `#f7d4d6` | fond d'erreur |
| `warning` | `#f5a623` | icône et bordure d'attention |
| `warning-deep` | `#ab570a` | texte d'attention |
| `warning-soft` | `#ffefcf` | fond d'attention |
| `success` | `#1f9d55` | pastille et filet de succès, jamais du texte (3,49:1 sur blanc) |
| `success-deep` | `#0a6b2b` | texte de succès (5,72:1 sur `success-soft`) |
| `success-soft` | `#ddf3e4` | fond de succès |
| `beta-deep` | `#5b1f9e` | texte et pastille de l'étiquette « Bêta · proposition » de la démonstration (8,1:1 sur `beta-soft`) |
| `beta-soft` | `#efe5fa` | fond de l'étiquette bêta ; famille distincte de l'attention (orange) |
| `selection` | `ink` sur `#fce9e7` | sélection de texte |

Dégradé de l'écran de connexion, un seul objet, ordre fixe, aux couleurs Brow.X : `#ffe0dd` → `#911d2e` → `#fce9e7` → `#acbf9b` → `#606b57`.

## 3. Typographie

Polices : Geist et Geist Mono (paquet npm `geist`, licence libre), chargées par `next/font`. Repli : Inter (`"ss01", "ss02"`) et
JetBrains Mono.

| Jeton | Taille / interligne | Graisse | Interlettrage | Usage dans l'application |
| --- | --- | --- | --- | --- |
| `display-lg` | 32 / 40 | 600 | -1,28 px | titre de l'écran de connexion |
| `display-md` | 24 / 32 | 600 | -0,96 px | titre de page (Client, Dossier, Flux) |
| `display-sm` | 20 / 28 | 600 | -0,6 px | titre de section, de carte |
| `body-md` | 16 / 24 | 400 | 0 | texte courant d'une fenêtre |
| `body-md-strong` | 16 / 24 | 500 | 0 | valeur mise en avant (compteur) |
| `body-sm` | 14 / 20 | 400 | -0,28 px | **défaut de l'application** : cellules, menu, champs |
| `body-sm-strong` | 14 / 20 | 500 | -0,28 px | boutons, emphase de ligne |
| `caption` | 12 / 16 | 400 | 0 | marqueurs, légendes |
| `caption-mono` | 12 / 16 | 400 | 0 | en-têtes de tableau en capitales, étiquettes techniques |
| `code` | 13 / 20 | 400 | 0 | identifiants, codes de motif, extraits |

Titres en casse de phrase, sans point final dans l'application (le point final du guide reste marketing). Chiffres tabulaires
(`font-variant-numeric: tabular-nums`) dans les tableaux et compteurs.

## 4. Espacement et grille

Base 4 px : `4, 8, 12, 16, 24, 32, 40, 48, 64`. Les valeurs de 96 px et plus sont marketing et ne servent pas ici.

- Gouttière de page : 24 px au bureau, 16 px sur téléphone. Largeur utile maximale : 1400 px.
- Carte : 16 px (dense) ou 24 px (fenêtre, carte de synthèse). Entre cartes : 16 px.
- Cellule de tableau : 8 px vertical, 12 px horizontal ; ligne de 40 px.
- Pile titre et texte serrée (8 px), écart plus large (16 à 24 px) avant les actions.

## 5. Rayons

| Jeton | Valeur | Usage |
| --- | --- | --- |
| `xs` | 4 px | marqueur, case à cocher, nœud de chronologie |
| `sm` | 6 px | boutons, champs, menus, onglets, ligne de menu |
| `md` | 8 px | cartes, nœuds du canvas |
| `lg` | 12 px | fenêtre modale, carte de connexion |

Pas de 64, 100 ni 9999 px dans l'application. Seul cercle permis : la pastille d'état de 8 px (§7).

## 6. Élévation

| Niveau | Ombre | Usage |
| --- | --- | --- |
| 0 | aucune | fond de page, surface inversée |
| 1 | `inset 0 0 0 1px #00000014` | carte par défaut, tableau |
| 2 | niveau 1 + `0 1px 1px #00000005, 0 2px 2px #0000000a` | carte cliquable, nœud du canvas |
| 3 | niveau 1 + `0 2px 2px #0000000a, 0 8px 8px -8px #0000000a` | nœud sélectionné |
| 4 | niveau 1 + `0 2px 2px #0000000a, 0 8px 16px -4px #0000000a` | menu déroulant, notification |
| 5 | niveau 1 + `0 1px 1px #00000005, 0 8px 16px -4px #0000000a, 0 24px 32px -8px #0000000f` | fenêtre modale |

## 7. Composants de l'application

- **Barre du haut** (mesurée au lot U8) : 56 px, collante, fond `canvas`, filet bas, liseré `marque` de 3 px en haut. Trois zones : le logo
  Brow.X (26 px de haut) et le mot « SAV » en `marque-deep` à gauche (lien vers Aujourd'hui, nom accessible « SAV Brow.X »), un **champ unique** au centre, à droite la **phrase d'état** et le menu Compte (bouton secondaire, panneau de niveau 4 :
  adresse et déconnexion). Un lien d'évitement « Aller au contenu » la précède, visible au focus.
  - Champ unique : 560 px au plus, 32 px, rayon 6 px. Agent ouvert, texte indicatif « Chercher une cliente ou poser une question » : une
    saisie propose deux gestes sous le champ, « Chercher » (fiche d'une cliente ou d'une commande) et « Demander » (panneau de l'agent),
    Entrée prenant le geste mis en avant. Agent coupé ou réglage illisible : recherche seule, texte indicatif « Nom, e-mail ou n° de commande ».
  - Phrase d'état : un bouton secondaire de 32 px, `body-sm` de graisse 500, pastille de la famille devant ; il dit l'état en une phrase
    (« Je trie, vos réponses partent », « En pause, rien ne part » en famille `etat-echec`) et ouvre un panneau de 360 px, rayon 8 px,
    niveau 4 : phrase longue, état par sujet, « Mettre en pause » (case de confirmation, bouton destructif). Elle remplace les trois marqueurs
    de l'état (arrêt, envoi réel, mode), qui ne sont plus dans la barre. Jusqu'à 900 px, elle quitte la barre pour la tête du menu, en
    pleine largeur, et son panneau s'ouvre en place sous elle, au niveau 1 (menu visible d'emblée de 601 à 900 px, derrière « Menu » au téléphone).
  - L'état, le champ et les compteurs sont lus par le layout : ils datent du dernier chargement complet de la page, pas de la navigation interne.
- **Menu latéral** : 240 px, collant sous la barre, défile seul ; lignes de 32 px en `body-sm`, rayon 6 px ; ligne active en `marque-deep`
  sur `marque-soft`, graisse 600, avec un indicateur `marque` de 3 px à gauche, inactive en `body`. **Équipe** : treize entrées (Aujourd'hui, À traiter, Notifications,
  À confirmer, Clientes, Colis revenus, Non expédiées, Litiges, Stocks, Mes chiffres, E-mails clientes, Base de connaissance, Parcours, Réglages) en un seul groupe **sans intitulé** ;
  À confirmer (route `/remboursements` ; remboursements à valider et actions à confirmer) et Base de connaissance (informations à vérifier)
  portent leur compteur, absent à zéro, « ? » en `etat-echec` si la lecture échoue ; pour À confirmer, si une seule des deux lectures échoue,
  le compte connu suivi de « ? » (« 1 ? » : au moins 1, le reste non compté), dit en mots pour les lecteurs d'écran. **Administration** : les mêmes, puis un groupe
  intitulé « Espace Simon » (`caption` en `body`), seul groupe titré, dont les lignes portent les compteurs : à droite de la ligne
  (exceptions urgentes sur 7 jours, alertes non acquittées), `caption`, chiffres tabulaires, famille `etat-echec` ou `etat-attention`,
  absent à zéro, « ? » en échec si la lecture échoue.
- **Détails techniques** : bloc repliable (`<details className="dm-details">`, `app/globals.css`), posé en bas de page sous un filet `hairline`,
  chevron à gauche, titre « Détails techniques » puis, en `body`, ce qu'il contient ; un seul motif pour tous les écrans (revue de design du
  2026-12-23, remplace la carte sans chevron de l'accueil et des clientes). Réservé à l'administration et replié à l'ouverture : l'écran
  d'équipe se lit d'abord, le même pour les deux rôles. Il porte codes, motifs, règles, modèles, fils et empreintes. Il n'est jamais rendu pour l'équipe, même replié : le vérificateur des mots
  (`scripts/verifier-mots-equipe.ts`) échoue s'il le trouve dans une page de l'équipe.
- **Panneau de l'agent** (« Demander à l'agent ») : au bureau, panneau fixe de 420 px à droite, posé **sous la barre** (haut à 56 px, jusqu'au
  bas de la fenêtre), fond `canvas`, sans rayon, niveau 5, non modal : la page reste utilisable ; il s'ouvre depuis le champ unique, le
  bloc « Demander à l'agent » d'Aujourd'hui ou « Demander sur cette demande ». Au téléphone, **plein écran** (barre comprise), modal, fermé
  par « Fermer » ou Échap. Ses réponses sont en police de texte, jamais en mono.
- **Ce que j'ai vérifié** (page d'une demande) : colonne de droite de 340 px à partir de 1 200 px, collante sous la barre ; en dessous,
  elle passe sous la conversation et Répondre. En tête, l'enquête en mots d'équipe : l'état en `body-md-strong` (« Colis en chemin, à confirmer »), les faits qui le fondent
  en liste, « À faire : … », la réponse type conseillée, puis « Vérifié le … » en `caption` `body` ; un filet `hairline` la sépare des
  lignes vérifiées, chacune avec sa source en `caption` (Shopify, Futurlog, Service). Suit « Ce que le service a fait », une chronologie.
- **Boutons : trois variantes, pas une de plus** (`.bouton-principal`, `.bouton-secondaire`, `.bouton-destructif`, toutes dans `globals.css`).
  Désactivé : demi-opacité et curseur interdit, pour toutes. Survol : seule la teinte change.
- **Bouton principal** : fond `action`, texte `on-action`, `body-sm-strong`, hauteur 32 px (40 px dans une fenêtre), rayon 6 px ; survol `action-fort`.
- **Bouton secondaire** : fond `canvas`, filet `filet-bouton`, texte `ink` ; survol filet `action` sur `canvas-soft`. Choix en cours
  (`aria-current`) : `action-fort` sur `action-soft`, filet `action`, jamais l'aspect du principal.
- **Pagination** (« Page suivante », « Suivante ») : boutons secondaires au texte et au filet `action`, graisse 600, pour ne pas se noyer
  dans le fond (réunion du 2026-12-17).
- **Bouton destructif** (arrêt, ouverture d'un disjoncteur) : fond `error-deep`, texte blanc (6,2:1), survol `#a00000`, toujours suivi
  d'une confirmation qui nomme l'effet. Le bordeaux de la marque n'est jamais sur un bouton : le rouge reste le seul signal de danger.
- **Champ** : hauteur 32 px (filtres) ou 40 px (formulaires), filet `hairline`, `hairline-strong` au survol, rayon 6 px.
- **Tableau** : en-tête `caption-mono` en capitales sur `canvas-soft`, cellules `body-sm`, filets `hairline` entre lignes, survol
  `canvas-soft-2`, identifiants en `code`. Un motif, une intention ou une route s'écrit en clair (`application/lib/libelles.ts`) ; son
  code va au second rang ou en infobulle. Une valeur absente s'écrit en `caption` couleur `body`, moins appuyée que les valeurs.
  Au téléphone, une carte par ligne ; un en-tête triable n'y est jamais caché mais atteignable : il devient une rangée « Trier par » de liens
  de 44 px en `body-sm`, au-dessus des cartes (Clientes, mesuré au lot U8).
- **Marqueur** : `caption`, rayon 4 px, fond pâle et texte foncé de la même famille.
- **Pastille d'état** : cercle de 8 px devant un libellé, jamais seule (la couleur ne porte jamais l'information seule).
- **Carte** : fond `canvas`, rayon 8 px, niveau 1 ; titre `display-sm`.
- **Carte de mesure** : libellé `body-sm` de graisse 500 couleur `body`, valeur `display-md` en chiffres tabulaires : le nombre se lit
  avant son libellé. Quatre au plus par rangée, deux au téléphone.
- **Chronologie de dossier** : rail vertical `hairline`, nœuds de 4 px de rayon, horodatage en `code` `body`, un événement par
  ligne (message reçu, classification A et B, route et motif, modèle, ticket, relance, intervention humaine).
- **Nœud du canvas** : carte de 8 px, niveau 2, titre `body-sm-strong`, type en `caption-mono` (déclencheur, condition, action,
  sortie), compteur en `body-md-strong` ; arêtes `hairline-strong` de 1 px, arête parcourue en `ink`.
- **Fenêtre modale** : fond `canvas`, rayon 12 px, niveau 5, voile `#00000066`.
- **Notification** : rayon 8 px, niveau 4, `body-sm`, en bas à droite, 5 s ; une erreur reste jusqu'à fermeture.
- **État vide**, deux niveaux. Pleine page : fond `canvas-soft`, rayon 12 px, 48 px de marge, une phrase en `body-md` et une action au
  plus. Ligne (sous-section ou tableau vide) : une phrase `body-sm` couleur `body`, 16 px de marge, dans le cadre du tableau.
- **Erreur de page** (`app/(app)/error.tsx`, `app/global-error.tsx`) : même cadre que l'état vide pleine page, titre « Cette page n'a pas pu
  s'afficher », une phrase d'équipe, deux actions (« Réessayer » par `retry`, « Revenir à l'accueil » par un lien plein). Jamais le message ni
  la pile de l'erreur ; seule la référence (`digest` de Next) peut s'afficher. `global-error` remplace la coquille : HTML simple, sans les styles.
- **Page introuvable** (`app/(app)/not-found.tsx`) : texte choisi selon le rôle (`lib/coquille.ts`) ; l'équipe lit « Voir les demandes ».
- **Contrôle segmenté** (période) : filet `hairline` autour, rayon 6 px, segment courant en `canvas-soft-2` et `ink` ; dans les Réglages
  (positions), segment courant en `action-fort` sur `action-soft` avec filet `action`.
- **En-tête d'un écran réglable** (`.entete-reglages`) : le bouton « Réglages » à droite du titre, au même endroit partout ; le panneau s'ouvre sous
  l'en-tête sans déplacer le bouton.
- **Filtres d'une liste** (« À traiter ») : les états, puis une rangée « Sujet » et « Affichage et filtres », replié, qui dit les choix en cours.
- **Sections vides à la suite** (« Litiges », « Argent à réclamer ») : pas de titres sans contenu ; une seule ligne dit ce qui est vide.
- **Réglages** (présentation) : titre de section précédé d'un filet `marque` de 3 px ; chaque groupe titré (« Réponses aux clientes »…) est une
  carte blanche, titre en `marque-deep` ; les deux cartes de lecture du haut ont un en-tête `marque-pale`.
- **Écran de connexion** : seul endroit du dégradé ; carte de 12 px de rayon, logo Brow.X de 40 px, titre `display-lg` « Service client », un bouton principal.

### Graphiques (Mes chiffres)

Composants serveur minces de `components/graphiques/`, calculs dans `lib/graphiques/modeles.ts`, styles dans `graphiques.css`.
- Règles communes : une seule échelle par figure ; la légende nomme les séries en encre `body`, la pastille porte la teinte et le motif
  (jamais la couleur seule) ; référence hachurée à 45°, mois en cours en pointillé ; sous chaque figure, « Voir les chiffres » ouvre la
  table équivalente (`TableDonnees`), mêmes nombres que le dessin ; une valeur absente s'écrit « – », jamais 0.
  Le cadre défilant d'une figure large (`graph-defile`, atteignable au clavier : `tabIndex` 0) porte `role="group"` et pour nom accessible le titre du graphique (`aria-labelledby` vers `<id>-titre`) :
  barres mensuelles, barres horizontales, courbe et carte de chaleur.
  Texte du dessin à 12 px au moins (taille du dessin, sans taille plus fine) ; au bureau le dessin s'élargit à son cadre et son texte grandit
  (18 à 20 px mesurés) ; un graphique large porte sa largeur propre (attribut `width`, égal au viewBox) et ne
  descend jamais dessous (`.graph-svg-large`) : au téléphone le cadre défile au lieu de réduire le texte (`application/lib/plancher-texte.spec.ts`).
- Teintes (habillage Brow.X, 2026-12-19) : série courante en vert d’action (`--action`), référence en bordeaux de marque éclairci (`--graphe-seconde`), contrastes vérifiés par `lib/graphiques/couleurs.spec.ts`.
- **Barres mensuelles** : deux barres par mois (courante pleine, référence hachurée), 4 px d'arrondi au sommet, valeur sur la dernière barre.
  Un mois sans donnée n'a pas de barre (page SAV : avant la première demande).
- **Barres horizontales** : barre de 8 px par ligne de 32 px, libellé tronqué à 36 caractères (texte complet en titre), valeur à droite,
  échelle commune ; période comparée en seconde barre hachurée (motifs SAV).
- **Courbe** : ligne de 2 px, marqueurs de 8 px, prévision en tirets, scénarios en aplat léger ; un null coupe la ligne.
- **Mini-courbe** : sans axe, `aria-label` complet, dernière valeur marquée ; la valeur est aussi écrite dans la cellule.
- **Carte de chaleur** (cohortes) : un vert (celui de l’action) en cinq paliers, valeur écrite dans chaque cellule, cellule absente hachurée.

Composants propres aux pages SAV et Relances (`app/(app)/business/chiffres.css`) :
- **Table à deux niveaux** (`cf-qui`, « Qui a traité », délais) : un `<tbody>` par groupe, chacun avec son en-tête de groupe (`th scope="rowgroup"`, qui ne couvre que son `<tbody>`), et en-têtes de ligne en
  `body-sm` de casse normale (groupe en graisse 600), nombres alignés à droite.
- **Cartes de relance** (`cf-relances`, `cf-relance`) : grille de deux colonnes, une seule sous 720 px ; nom en titre avec le marqueur
  du but (Retenir, Relancer, Remercier), puis définition, compte, boutons et idée de message ; boutons de 44 px de haut au téléphone.

### États du SAV

| État | Famille | Exemple |
| --- | --- | --- |
| ombre | `body` sur `canvas-soft-2`, pastille `mute` | mode de flux, décision non suivie d'action |
| brouillon | `link-deep` sur `link-soft` | mode de flux, brouillon prêt |
| envoi, envoyé, réussi | `ink` sur `canvas-soft-2` | mode de flux, envoi parti |
| exception, ambigu, attention | `warning-deep` sur `warning-soft` | motif d'exception, issue ambiguë |
| échec, disjoncteur ouvert, arrêt | `error-deep` sur `error-soft` | refus, interrupteur d'arrêt |
| succès (`.etat-succes`) | `success-deep` sur `success-soft`, pastille `success` | « Comme votre équipe » du Suivi du service ; toujours avec le glyphe ✓ et le mot, jamais la couleur seule |
| annulé, clos | `body` sur `canvas-soft` | envoi annulé, dossier clos |

## 8. Arbitrages (manques du guide)

- **Contraste** (mesuré ; fond de page `canvas-soft` sauge depuis l'habillage du 2026-12-17 : `body` 7,7:1, `link-deep` 5,3:1, `error-deep` 5,7:1,
  `warning-deep` 4,7:1, `success-deep` 6,1:1, `action` 7:1) : `mute` fait 3,5:1 sur blanc et ne porte jamais une information nécessaire ; `link` fait moins de 4,5:1 sur
  `canvas-soft`, donc tout lien de texte est en `link-deep`, `link` restant la couleur du focus ; `link` sur
  `link-soft` fait 3,6:1, donc texte `link-deep` (4,5:1) sur fond pâle ; `warning` ne sert pas au texte, remplacé par `warning-deep` (4,5:1
  sur `warning-soft`) ; texte d'erreur en `error-deep` (4,6:1 sur `error-soft`). Tout texte respecte 4,5:1.
- **Focus** : contour de 2 px `link`, décalé de 2 px, sur tout élément actif au clavier ; jamais retiré.
- **Survol** : fond `canvas-soft-2`, filet `hairline-strong` ou, pour un bouton, filet `action` ; seuls la couleur et l'opacité changent, jamais la géométrie.
- **Chargement** : squelettes `canvas-soft-2` vers `hairline`, 1,2 s, immobiles si `prefers-reduced-motion` ; calqués sur la page
  (cartes, filtres, tableau) et précédés du titre de la page.
- **Thème** : clair seulement en V1.
- **Densité** : `body-sm` est la taille par défaut ; aucun texte d'application sous 12 px.
- **Téléphone** : sous 600 px, une barre unique de 56 px (nom, boutons Recherche et Menu de 44 px) ; la recherche s'ouvre sous la
  barre ; le menu devient un panneau plein écran sous la barre (état du service en tête, groupes en lignes de 48 px, compte en bas),
  bouton « Menu » qui devient « Fermer », fermé par Échap (focus rendu au bouton) et au changement de page, `main` seul inerte. Les
  tableaux passent en cartes séparées (une ligne, une carte), cibles tactiles de 44 px au moins.
