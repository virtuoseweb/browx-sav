# Modèle client · Point relais : trop tard pour changer (T60)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Modification de l’adresse ou du point relais (e-mail 27).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Malheureusement, il est désormais trop tard pour modifier le point relais ou rediriger votre livraison.

Si vous souhaitez recevoir vos produits au plus vite, nous vous recommandons de passer une nouvelle commande sur notre site afin qu’elle puisse vous être livrée rapidement à l’adresse ou au point relais de votre choix.

Concernant {commandes_concernees}, nous procéderons au remboursement intégral {retour_colis}.

Nous vous remercions encore pour votre confiance et restons à votre disposition pour toute question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; commandes_concernees : numéros des commandes citées, retrouvées avec identité confirmée, assemblés par le code (« votre commande n° #12345 », « vos commandes n° #12345 et #12346 ») ; retour_colis : phrase fixe selon le nombre (« dès que le colis nous sera retourné à l’entrepôt », « dès que les colis nous seront retournés à l’entrepôt »)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- États Futurlog 40, 55 ou 60 pour chaque commande
- Livraison en point relais
- Aucun remboursement déjà fait
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Fiche « remboursement intégral au retour » (total payé) créée dans la même transaction que l’envoi
- Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe
- Livraison en point relais lue dans Futurlog (transporteur Mondial Relay) ; autre transporteur : équipe

## Statut

`feu_vert` ; manques : fiche de feu vert (application).
État après envoi : étape `attente_retour_colis`, attente de `evenement`. Fiche « remboursement intégral au retour » créée dès l’envoi (total payé), ancienneté au rapport ; la personne vérifie le retour et rembourse ; confirmation REMBOURSEMENT_EFFECTUE.
