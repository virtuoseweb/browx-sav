# Modèle client · Frais de douane à la charge de la cliente (T51)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Frais de douane déjà payés (e-mail 23).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Concernant les frais de douane, nous souhaitons vous apporter une précision : les expéditions à destination de {pays_livraison} sont soumises à d’éventuels frais de douane et taxes d’importation, conformément à nos conditions générales de vente. Ce pays étant hors Union européenne, ces frais restent à la charge du destinataire.

Nous vous remercions pour votre compréhension et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; pays_livraison : pays de l’adresse de livraison Shopify (countryCode), nom français avec article tiré d’une table fixe (« la Suisse », « le Royaume-Uni »), envoi bloqué pour un code absent de la table

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande livrée (état 90) hors UE
- Le message parle de frais de douane payés, sans autre demande
- Aucune réponse déjà envoyée sur la douane dans le fil
- Pays de livraison (countryCodeV2, lu depuis le lot D) présent dans pays_tiers_douane ; pays non listé : équipe
- Mention des conditions générales de vente : reprise de l’équipe (78/2), non vérifiée (CGV absentes du dépôt)

## Statut

`actif_ombre` ; aucun manque (pays lu depuis le lot D, variable pays_livraison sourcée par une table fermée, `core/route/sources.ts`).
État après envoi : étape `close`, attente de `aucune`. Contestation : équipe.
