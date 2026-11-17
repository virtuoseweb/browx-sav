# Modèle client · Remboursement au retour du colis (T42)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Remboursement par le service (e-mail 19).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre retour.

Nous avons bien pris en compte votre demande de remboursement. Dès réception de votre colis retourné dans nos locaux, nous procéderons au remboursement de votre commande n° {numero_commande} sur votre moyen de paiement d’origine.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Colis en retour vers l’entrepôt lu dans Futurlog
- Demande de remboursement lue, aucun remboursement ni renvoi déjà fait
- Montant de la fiche : total moins frais de port initiaux si le colis est passé par l’état 70 (non retiré), total payé sinon
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Colis bloqué en route sans passage par l’état 70 et sans refus de la cliente (motif lu) ; refus de livraison : règle de rétractation (D13, D17) ; motif illisible : REMBOURSEMENT_DEMANDE_TRANSMISE
- Fiche créée dans la même transaction que l’envoi
- Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe

## Statut

`inactif_champ_non_lu` ; manques : motif du retour illisible (bloqué, refusé, non retiré) : GetReturns absent, aucun historique d’états.
État après envoi : étape `attente_retour_colis`, attente de `evenement`. Fiche créée dès l’envoi (attente du retour, ancienneté au rapport) ; la personne vérifie le retour et rembourse ; confirmation REMBOURSEMENT_EFFECTUE.
