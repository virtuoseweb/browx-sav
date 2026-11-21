# Modèle client · Article manquant renvoyé (T64)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Article manquant.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous sommes sincèrement désolés pour ce désagrément et comprenons parfaitement votre déception à la réception de votre commande incomplète.

Bien entendu, nous allons vous réexpédier {articles_manquants} dans les meilleurs délais, entièrement à nos frais. Vous recevrez très prochainement un numéro de suivi afin de pouvoir suivre son acheminement.

Nous vous remercions encore pour votre confiance et vous présentons une nouvelle fois toutes nos excuses pour cet incident.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; articles_manquants : phrase fixe assemblée par le code (« l’article manquant », « les articles manquants »)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Manque pur calculé sur les lignes : chaque code des colis est commandé et chaque quantité expédiée est au plus celle de la commande, au moins une ligne en moins
- Shopify FULFILLED, une seule expédition, R10 lue et fausse (GetOrderErrors sans erreur) ; tant que R10 n’est pas lue, action inactive
- Livraison dans l’Union européenne ; signalement au plus 2 jours ouvrés après la livraison
- Commande de renvoi créée par le service avant la réponse (un seul orderCreate, relu) ; aucun renvoi ni remboursement déjà fait sur ces lignes
- Plafonds globaux renseignés et non atteints (renvois_max_par_jour, renvois_valeur_max_jour_centimes, renvois_max_par_demandeur_90_jours)
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_reglage` ; manques : `renvoi_sur_manque_lignes` et `manque_prouve_par_lignes` coupés par défaut (administration seule, lot V2) ; `geste_renvoi` coupé par défaut (H13) et plafonds globaux vides ; date de livraison lue dans Shopify (`deliveredAt`), tous transporteurs (le plan ne la prévoyait que pour UPS).
Rôle `confirmation` : la réponse annonce un numéro de suivi, T48 la suit (D10). État après envoi : étape `attente_expedition`, attente de `evenement`. RENVOI_EXPEDIE au suivi.
