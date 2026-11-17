# Modèle client · Certificat numérique d’un kit (T35)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 15 · Accès à une formation ou à un contenu numérique acheté.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message et pour votre confiance !

Veuillez trouver votre certificat digital en pièce jointe de cet e-mail.

Hâte de voir vos résultats sur les réseaux !

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; pièce jointe : fichier_certificat

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:fichier_certificat}` (piece_jointe) : Le PDF du certificat digital, le même pour toutes les acheteuses du kit
- `{A_RENSEIGNER:produit_kit_certificat}` (condition) : Le produit du catalogue qui donne droit au certificat

## Conditions de fait

- Commande trouvée à l'adresse de l'expéditrice, non annulée, sans remboursement
- Statut financier de la commande : payée (champ à lire ; non lu, la condition vaut faux)
- Le message demande seulement le certificat (68/1 mêle un temps de pose : équipe)
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Exactement une ligne de commande porte le produit renseigné dans produit_kit_certificat

## Statut

`inactif_champ_non_lu` ; manques : displayFinancialStatus non lu (connectors/shopify.ts:235-246) : la condition « payée » vaut faux ; pièce jointe d’un modèle client autre que T4 et T7 à brancher.
État après envoi : étape `close`, attente de `aucune`. Idem.
