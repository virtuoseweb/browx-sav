# Modèle client · Article manquant hors Union européenne : renvoi ou remboursement (T52)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Douane d’un renvoi (e-mail 24).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous sommes sincèrement désolés pour ce désagrément et comprenons parfaitement votre déception à la réception de votre commande incomplète.

Comme pour votre commande, les expéditions à destination de {pays_livraison} sont soumises à d’éventuels frais de douane et taxes d’importation, qui restent à la charge du destinataire, conformément à nos conditions générales de vente.

Nous pouvons vous réexpédier {articles_manquants} entièrement à nos frais, ce renvoi pouvant lui aussi être soumis à ces frais, ou, si vous préférez les éviter, vous rembourser {articles_manquants}.

Merci de nous indiquer la solution que vous préférez.

Nous vous remercions encore pour votre confiance et vous présentons une nouvelle fois toutes nos excuses pour cet incident.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; articles_manquants : phrase fixe assemblée par le code selon le nombre de lignes (« l’article manquant », « les articles manquants ») ; pays_livraison : table fixe des pays avec article, depuis l’adresse Shopify

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Écart prouvé (ParcelLines ou réponse Futurlog), sujet « Article manquant »
- Livraison hors UE
- douane_renvoi_prise_en_charge_eur vide
- Aucun renvoi ni remboursement déjà fait
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Pays de livraison (countryCodeV2, lu depuis le lot D) présent dans pays_tiers_douane ; pays non listé : équipe
- Mention des conditions générales de vente : reprise de l’équipe (78/2), non vérifiée (CGV absentes du dépôt)

## Statut

`inactif_champ_non_lu` ; manques : prix payé de chaque ligne lu en somme seulement (lecture des montants du lot D), pas ligne par ligne ; manque pur calculé sur les lignes.
État après envoi : étape `attente_choix`, attente de `cliente`, relance `T72`. « Renvoi » : RENVOI_COMMANDE_CREEE (inactif : équipe) ; « remboursement » : fiche au prix payé de la ligne, clic, REMBOURSEMENT_EFFECTUE.
