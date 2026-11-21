# Modèle client · Renvoi gratuit créé (T47)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Renvoi gratuit (e-mail 21).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre patience.

Nous avons procédé à la création de votre commande de renvoi sous la référence {numero_commande_renvoi}, pour {articles_renvoyes}. Les produits vous seront réexpédiés dans les meilleurs délais, entièrement à nos frais.

Vous recevrez un numéro de suivi dès l’expédition de votre colis.

Nous vous remercions pour votre patience ainsi que pour votre compréhension tout au long de nos échanges.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande_renvoi : nom de la commande créée par le service, relue dans Shopify ; articles_renvoyes : phrase fixe assemblée par le code selon le nombre de lignes (« l’article manquant », « les articles manquants », « le produit commandé », « les produits commandés »)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande de renvoi créée et relue, liée à la commande d’origine
- Un des quatre faits de preuve vrai
- Stock disponible pour chaque ligne
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Fait de preuve parmi : manque pur (lignes) ; qualification « erreur reconnue par Futurlog » ou « perte confirmée » posée par une personne (un clic) ; retour du produit erroné relu en stock
- Plafonds globaux renseignés et non atteints

## Statut

`inactif_reglage` ; manques : geste_renvoi coupé par défaut (H13) : à confirmer ou automatique dans Réglages ; sans preuve_ordercreate_jeton, une personne crée le renvoi dans Shopify et donne son n°, relu avant l’envoi ; automatique : trois plafonds (renvois_max_par_jour, renvois_valeur_max_jour_centimes, renvois_max_par_demandeur_90_jours) relus à l’intention.
État après envoi : étape `attente_expedition`, attente de `evenement`. RENVOI_EXPEDIE quand le suivi apparaît.
