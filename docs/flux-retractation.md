# Flux « Rétractation avec retour produits » · spécification

Statut : brouillon. Demande de Brow.X reçue par Simon le 2026-10-19, transmise le 2026-10-29. Deuxième flux, après « Où est mon colis ».
Mêmes garde-fous que `flux-ou-est-mon-colis.md` §8 (liste fermée, modèle fixe, seuil de confiance, débit, interrupteur, journal, exceptions).

## 1. Demande de Brow.X

Répondre automatiquement à toute demande de retour liée à une rétractation ou à un changement d'avis, avec le modèle
`templates/client-retractation-retour.fr.md`, personnalisé avec le prénom et, s'il est identifiable, le n° de commande.
Exclus par Brow.X : produit défectueux, erreur de préparation, produit non conforme (flux SAV distinct, à venir).

Exemples fournis par Brow.X (servent de jeu de test, pas de liste de mots-clés) :
- « Je souhaite retourner mon produit. »
- « J'ai commandé le mauvais produit et je souhaiterais l'échanger. »
- « Comment puis-je faire pour retourner ma commande ? »
- « J'ai commandé un produit dont je n'ai finalement plus besoin. »
- « Le produit ne correspond pas à mes attentes. »
- « Je souhaite être remboursé(e), car j'ai changé d'avis. »

## 2. Politique publique (lue le 2026-10-29, `browxprofessionnel.com/pages/retours-echanges`, mise à jour du 14 octobre 2026)

- Retour sous 14 jours calendaires après la livraison, **exclusivement** par le portail. Passé ce délai, le portail refuse la demande :
  le service n'a pas à calculer le délai.
- Portail : page `browxprofessionnel.com/pages/portail-de-retour`, qui intègre `returns.futurlog.com/Brow.X-Professionnel`.
  Champs demandés au client (capture de Simon, 2026-10-29) : « Numéro de commande / tracking » et « Code postal d'expédition ». Rappeler le
  n° de commande dans la réponse lui évite de le chercher.
- Produits acceptés : non ouverts, non utilisés, emballage d'origine. Cosmétiques descellés exclus.
- Frais déduits du remboursement : 5,99 € France, 7,99 € UE hors France, 25 € international hors UE, à la charge de la cliente (confirmés par
  Brow.X, 2026-11-10 : « les frais de retour dépendent du pays de livraison »). Remboursement 5 à 10 jours ouvrés après contrôle.

## 3. Déclencheur et classification

Le déclencheur est l'intention, classée par le LLM, et non une liste de mots-clés : « retourner mon produit » apparaît aussi dans les
messages sur un produit défectueux. La question décisive est l'origine du retour.

| Message | Intention | Action |
| --- | --- | --- |
| Le client a changé d'avis, n'en a plus besoin, s'est trompé en commandant, produit qui ne lui convient pas | `retractation` | modèle |
| Produit reçu défectueux, abîmé, cassé | `produit_defectueux` | exceptions (flux à venir) |
| Mauvais produit **reçu** (« on m'a envoyé… »), quantité incorrecte, article manquant, conditionnement | `erreur_preparation` | flux `flux-erreur-produit.md` |
| Mauvais produit **commandé** (« j'ai commandé… ») | `retractation` | modèle |
| Message mixte ou ambigu, colère, menace, litige | — | exceptions |

- La catégorie « Retour / Remboursement » du formulaire ne suffit pas : elle mélange les deux motifs. Le motif est toujours classé.
- Langues (Simon, 2026-11-10, d'après le point 11 de Brow.X) : messages compris en français, anglais, espagnol, italien et allemand ;
  réponse toujours en français avec les modèles de Brow.X. Autre langue : exception. Les preuves de demande de retour (T3) ne sont lues
  qu'en français : un message étranger qui en a besoin part en exception (`docs/routage.md` §2 étape 1).
- Demande d'échange : traitée comme une rétractation (retour puis nouvelle commande), le modèle ne promet pas d'échange.

## 4. Table de décision (code)

| Situation | Action |
| --- | --- |
| `retractation`, confiance au-dessus du seuil, commande identifiée, expédiée et livrée (Futurlog 90) | modèle avec n° de commande |
| `retractation`, aucune commande identifiable ou identité non confirmée (`flux-ou-est-mon-colis.md` §5) | modèle sans n° de commande |
| `retractation`, commande identifiée, expédiée mais pas encore livrée (Futurlog 40 à 70) | exceptions : cas humain (§4 bis), sans modèle |
| `retractation`, commande identifiée mais pas encore expédiée | exceptions : c'est une annulation, pas un retour (règle selon l'état Futurlog : `capacites-sav.md`, ligne « Annulation ») |
| Le client répond après l'envoi du modèle | exceptions, jamais de second envoi dans le fil |
| Toute autre intention ou confiance sous le seuil | exceptions |

**Les faits de la commande départagent rétractation et annulation (2026-12-01, mandat de Simon, décision par délégation, à valider)** : les vrais modèles lisent parfois `annulation` pour « je n'en ai plus besoin » (r120, une fois sur trois) ; la divergence A ≠ B tombait en exception. La commande lue tranche, comme pour le suivi et la non-réception (`docs/routage.md` §2, concordance (b ter)) : tous les colis livrés (90) : `retractation`, flux 2 et tous ses vetos et gardes (délai de 14 jours, retour ou remboursement déjà présent, preuve de retour, identité) ; commande pas encore expédiée (1, 25, 30) : `annulation`, route d'avant (exception urgente à 1, 25 ou 30 non colisé, T13 si colisée depuis un jour ouvré au plus), aucun geste ni règle d'argent changés. Une annulation lue sur un colis livré n'est pas basculée si le message dit la non-réception ou demande l'argent. En route (40 à 70) : rien ne change (l'annulation y garde T13, la rétractation l'exception du §4 bis). Sans commande lue : comme avant. Scénarios r183 et r184 ; tests `core/route-retractation-faits.test.ts`.

## 4 bis. Colis déjà expédié (Brow.X, 2026-11-10, point 13)

Aucun modèle fourni : cas humain. Procédure indiquée par Brow.X, selon le transporteur :

- **Mondial Relay** : la cliente laisse le colis au point relais sans le retirer ; il revient seul à Brow.X.
- **Autres transporteurs** : la cliente refuse la livraison ou renvoie le colis par le portail de retour, frais de retour à sa charge.
- **Remboursement** : seulement après réception du colis à l'entrepôt et vérification de son état ; aucun remboursement automatique via
  Shopify, traitement manuel par l'équipe.
- **Frais d'expédition initiaux** : non remboursés, « le service de livraison ayant déjà été effectué, sous réserve des dispositions
  légales applicables ».

**Tranché (Simon, 2026-11-10)** : la politique de Brow.X s'applique telle quelle ; Brow.X porte le risque et l'assume. Fait consigné :
pour une consommatrice, l'article L221-24 du Code de la consommation impose le remboursement des frais de livraison initiaux (livraison
standard) ; la règle ne vaut sans réserve qu'avec des clientes professionnelles. Le service ne rembourse jamais lui-même.

## 5. Variables

- `{prenom}` : prénom de la commande Shopify après contrôle d'identité ; sinon prénom du champ « Nom » du formulaire ; sinon « Bonjour, ».
- `{numero_commande}` : affiché sous la forme `#15672` (saisies `15672` et `#15672` acceptées), seulement s'il correspond à une commande
  du client. Sinon, variante sans numéro.
- `{lien_portail}` : `https://browxprofessionnel.com/pages/portail-de-retour` (formulaire Futurlog intégré), confirmé par Brow.X le 2026-10-29.

## 6. Envoi

- Réponse dans le fil d'origine (en-têtes `In-Reply-To` et `References`), avec l'objet imposé par Brow.X. Le rattachement du cas se fait
  par la base, pas par l'objet.
- Aucune écriture externe autre que l'e-mail : pas de ticket (la fiche de validation des flux 3 et 4, migration 0038, ne s'ouvre jamais ici), pas d'écriture Shopify, pas de remboursement, jamais (traité à la main par
  l'équipe de Brow.X après réception et contrôle ; aucun remboursement automatique via Shopify, Brow.X, 2026-11-10). Ce flux est donc moins risqué que le cas C et peut passer en autonomie tôt, après rejeu et mode ombre.

## 7. Texte du modèle

Décision de Simon (2026-10-29) : le modèle part tel que Brow.X l'a fourni, sans correction. La coquille « deux options » est levée par
Brow.X (point 17, 2026-11-10) : « Vous avez le choix entre les deux options suivantes : » devient « Les frais de retour dépendent de
votre pays : » (T3). Signature : « L'équipe Brow.X Professionnel » (point 5). Le rappel des conditions de retour reste présenté au
rendez-vous de livraison (`tasks/todo.md`).

## 8. Mesures

Précision de la classification `retractation` contre les décisions de l'équipe (rejeu, puis ombre), en particulier les faux positifs
sur des produits défectueux ; volume par semaine ; taux de relance du client après envoi.
