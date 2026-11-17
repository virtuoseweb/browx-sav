# Modèle client · Demande de remboursement transmise (T43)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Remboursement par le service (e-mail 19).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Votre demande concernant votre commande n° {numero_commande} a bien été transmise à notre équipe. Nous revenons vers vous dès que nous avons du nouveau.

Merci pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; numero_commande : commande Shopify ancrée, forme #12345, identité confirmée

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Demande de remboursement lue, aucune règle de montant applicable
- Fiche « sans règle » créée
- Premier envoi du dossier sur ce sujet
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe
- Fiche « sans règle » créée dans la même transaction que l’envoi

## Statut

`feu_vert` ; manques : fiche de feu vert (application).
État après envoi : étape `attente_feu_vert`, attente de `equipe`. La personne décide le montant et rembourse dans Shopify ; la confirmation part seule à la relecture.
