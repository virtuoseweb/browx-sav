# Design de l'application

Langage visuel fourni par Simon (2026-11-11, DESIGN.md « Vercel Inspired »), repris ici en jetons et adapté à une application dense :
tableaux, chronologies, canvas. Le guide d'origine décrit une page marketing ; ses manques (survol, focus, chargement, écrans
d'application) sont tranchés au §8. Aucun logo ni marque de tiers dans l'application : seulement ce langage.

## 1. Principes

- **L'encre est la marque.** `#171717` porte le texte, l'action principale et les surfaces inversées. Aucune couleur d'accent.
- **Une action principale par écran**, en encre ; tout le reste est secondaire (blanc et filet).
- **Rayon de 6 px dans l'application, jamais de pilule**, marqueurs et onglets compris (décision de Simon ; le guide prévoit des
  pilules pour le marketing seulement).
- **Graisse 600 au plus.** La voix des titres vient de l'interlettrage négatif, pas de la graisse.
- **Mono pour la couche technique seulement** : identifiants, codes de motif, n° de commande, en-têtes de tableau, horodatages.
- **Le dégradé multicolore n'existe qu'en grand**, sur l'écran de connexion. Jamais en icône, en marqueur ou en bandeau.
- **Ombres empilées légères avec filet intérieur**, jamais une ombre unique et lourde.

## 2. Couleurs

| Jeton | Valeur | Usage |
| --- | --- | --- |
| `ink` | `#171717` | texte principal, bouton principal, surface inversée |
| `on-ink` | `#ffffff` | texte sur encre |
| `body` | `#4d4d4d` | texte secondaire, liens du menu inactifs |
| `mute` | `#888888` | indications et texte d'appoint, jamais une information nécessaire (voir §8) |
| `hairline` | `#ebebeb` | filets, bordures de carte, de champ, lignes de tableau |
| `hairline-strong` | `#a1a1a1` | filet appuyé, bordure de champ au survol |
| `canvas` | `#ffffff` | cartes, fenêtres, champs |
| `canvas-soft` | `#fafafa` | fond de page, en-tête de tableau |
| `canvas-soft-2` | `#f5f5f5` | survol, zone en retrait, squelette |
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
| `selection` | `#171717` sur `#f2f2f2` | sélection de texte |

Dégradé de l'écran de connexion, un seul objet, ordre fixe : `#007cf0` → `#00dfd8`, `#7928ca` → `#ff0080`, `#ff4d4d` → `#f9cb28`.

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

- **Barre du haut** (mesurée au lot U8) : 56 px, collante, fond `canvas`, filet bas. Trois zones : le nom du service à gauche (lien vers
  Aujourd'hui), un **champ unique** au centre, à droite la **phrase d'état** et le menu Compte (bouton secondaire, panneau de niveau 4 :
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
- **Menu latéral** : 240 px, collant sous la barre, défile seul ; lignes de 32 px en `body-sm`, rayon 6 px ; ligne active en `ink`, graisse
  500, avec un indicateur d'encre de 2 px à gauche (sans rayon), inactive en `body`. **Équipe** : treize entrées (Aujourd'hui, Notifications, Demandes,
  Pourquoi laissées, À confirmer, Clientes, Colis revenus, Non expédiées, Stocks, Mes chiffres, E-mails clientes, Base de connaissance, Parcours, Réglages) en un seul groupe **sans intitulé** ;
  À confirmer (route `/remboursements` ; remboursements à valider et actions à confirmer) et Base de connaissance (informations à vérifier)
  portent leur compteur, absent à zéro, « ? » en `etat-echec` si la lecture échoue ; pour À confirmer, si une seule des deux lectures échoue,
  le compte connu suivi de « ? » (« 1 ? » : au moins 1, le reste non compté), dit en mots pour les lecteurs d'écran. **Administration** : les mêmes, puis un groupe
  intitulé « Espace Simon » (`caption` en `body`), seul groupe titré, dont les lignes portent les compteurs : à droite de la ligne
  (exceptions urgentes sur 7 jours, alertes non acquittées), `caption`, chiffres tabulaires, famille `etat-echec` ou `etat-attention`,
  absent à zéro, « ? » en échec si la lecture échoue.
- **Détails techniques** : bloc repliable (`<details>`, carte de rayon 8 px, titre « Détails techniques ») réservé à l'administration ; il
  porte codes, motifs, règles, modèles, fils et empreintes. Il n'est jamais rendu pour l'équipe, même replié : le vérificateur des mots
  (`scripts/verifier-mots-equipe.ts`) échoue s'il le trouve dans une page de l'équipe.
- **Panneau de l'agent** (« Demander à l'agent ») : au bureau, panneau fixe de 420 px à droite, posé **sous la barre** (haut à 56 px, jusqu'au
  bas de la fenêtre), fond `canvas`, sans rayon, niveau 5, non modal : la page reste utilisable ; il s'ouvre depuis le champ unique, le
  bloc « Demander à l'agent » d'Aujourd'hui ou « Demander sur cette demande ». Au téléphone, **plein écran** (barre comprise), modal, fermé
  par « Fermer » ou Échap. Ses réponses sont en police de texte, jamais en mono.
- **Ce que j'ai vérifié** (page d'une demande) : colonne de droite de 340 px à partir de 1 200 px, collante sous la barre ; en dessous,
  elle passe sous la conversation et Répondre. En tête, l'enquête en mots d'équipe : l'état en `body-md-strong` (« Colis en chemin, à confirmer »), les faits qui le fondent
  en liste, « À faire : … », la réponse type conseillée, puis « Vérifié le … » en `caption` `body` ; un filet `hairline` la sépare des
  lignes vérifiées, chacune avec sa source en `caption` (Shopify, Futurlog, Service). Suit « Ce que le service a fait », une chronologie.
- **Bouton principal** : fond `ink`, texte blanc, `body-sm-strong`, hauteur 32 px (40 px dans une fenêtre), rayon 6 px.
- **Bouton secondaire** : fond `canvas`, filet `hairline`, texte `ink`.
- **Bouton destructif** (arrêt, ouverture d'un disjoncteur) : fond `error-deep`, texte blanc, toujours suivi d'une confirmation qui
  nomme l'effet.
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
- **Contrôle segmenté** (période) : filet `hairline` autour, rayon 6 px, segment courant en `canvas-soft-2` et `ink`.
- **Écran de connexion** : seul endroit du dégradé ; carte de 12 px de rayon, titre `display-lg`, un bouton principal.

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
- **Barres mensuelles** : deux barres par mois (courante pleine, référence hachurée), 4 px d'arrondi au sommet, valeur sur la dernière barre.
  Un mois sans donnée n'a pas de barre (page SAV : avant la première demande).
- **Barres horizontales** : barre de 8 px par ligne de 32 px, libellé tronqué à 36 caractères (texte complet en titre), valeur à droite,
  échelle commune ; période comparée en seconde barre hachurée (motifs SAV).
- **Courbe** : ligne de 2 px, marqueurs de 8 px, prévision en tirets, scénarios en aplat léger ; un null coupe la ligne.
- **Mini-courbe** : sans axe, `aria-label` complet, dernière valeur marquée ; la valeur est aussi écrite dans la cellule.
- **Carte de chaleur** (cohortes) : un bleu en cinq paliers, valeur écrite dans chaque cellule, cellule absente hachurée.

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

- **Contraste** (mesuré) : `mute` fait 3,5:1 sur blanc et ne porte jamais une information nécessaire ; `link` fait 4,36:1 sur
  `canvas-soft`, donc tout lien de texte est en `link-deep` (5,5:1 sur `canvas-soft`), `link` restant la couleur du focus ; `link` sur
  `link-soft` fait 3,6:1, donc texte `link-deep` (4,5:1) sur fond pâle ; `warning` ne sert pas au texte, remplacé par `warning-deep` (4,5:1
  sur `warning-soft`) ; texte d'erreur en `error-deep` (4,6:1 sur `error-soft`). Tout texte respecte 4,5:1.
- **Focus** : contour de 2 px `link`, décalé de 2 px, sur tout élément actif au clavier ; jamais retiré.
- **Survol** : fond `canvas-soft-2` ou filet `hairline-strong` ; seuls la couleur et l'opacité changent, jamais la géométrie.
- **Chargement** : squelettes `canvas-soft-2` vers `hairline`, 1,2 s, immobiles si `prefers-reduced-motion` ; calqués sur la page
  (cartes, filtres, tableau) et précédés du titre de la page.
- **Thème** : clair seulement en V1.
- **Densité** : `body-sm` est la taille par défaut ; aucun texte d'application sous 12 px.
- **Téléphone** : sous 600 px, une barre unique de 56 px (nom, boutons Recherche et Menu de 44 px) ; la recherche s'ouvre sous la
  barre ; le menu devient un panneau plein écran sous la barre (état du service en tête, groupes en lignes de 48 px, compte en bas),
  bouton « Menu » qui devient « Fermer », fermé par Échap (focus rendu au bouton) et au changement de page, `main` seul inerte. Les
  tableaux passent en cartes séparées (une ligne, une carte), cibles tactiles de 44 px au moins.
