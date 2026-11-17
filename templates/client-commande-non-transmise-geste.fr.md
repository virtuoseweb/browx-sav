# Modèle client · Commande non transmise, avec un bon d’achat (T46)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Geste commercial (e-mail 20).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous sommes sincèrement désolés pour cet incident : votre commande n° {numero_commande} n’était pas remontée dans notre système jusqu’à présent. Nous faisons le nécessaire pour qu’elle soit préparée dans les meilleurs délais.

Pour vous présenter nos excuses pour ce désagrément, nous avons le plaisir de vous offrir un bon d’achat de {montant_geste} à valoir sur votre prochaine commande avec le code promo {code_promo}.

Vous recevrez votre numéro de suivi dès l’expédition de votre colis.

Nous vous souhaitons une belle réception.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée ; montant_geste : réglage geste_montant_eur, forme « 5 € » ; code_promo : code créé par le service dans Shopify (discountCodeBasicCreate), relu avant l’envoi

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande payée, non annulée ni remboursée, depuis au moins 6 jours calendaires
- Commande absente chez Futurlog par une lecture fiable (à outiller)
- Transmission relancée et relue (à outiller)
- Aucun code déjà créé pour cette commande
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe

## Statut

`inactif_connecteur` ; manques : mêmes manques que COMMANDE_NON_TRANSMISE ; portée write_discounts (nouvelle version de l’app).
État après envoi : étape `attente_expedition`, attente de `evenement`. Clôture à l’envoi du suivi.
