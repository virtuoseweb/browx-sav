# Modèle client · Rappel : choix attendu (T72)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 7 · Rappel quand la réponse n’arrive pas (relance unique).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous revenons vers vous concernant votre commande n° {numero_commande}.

Merci de nous indiquer la solution que vous préférez afin que nous puissions donner suite à votre demande.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {numero_commande} : commande Shopify ancrée, identité confirmée, forme #12345 (FORMATS, core/modeles.ts:163)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Question d’origine : ARTICLE_MANQUANT_HORS_UE_DEUX_ISSUES, COLIS_RETOURNE_DEUX_ISSUES, ERREUR_PRODUIT_DEUX_ISSUES ou COLIS_PERDU_CHOIX
- Aucune réponse de la cliente depuis, tous fils du demandeur confondus ; échéance relance_delai_jours_ouvres atteinte
- relances = 0 ; aucun fil du dossier en HUMAIN ; conversation non gelée

## Statut

`actif_ombre`.
État après envoi : étape `inchangee`, attente de `cliente`. Seconde échéance sans réponse : équipe (Brow.X garde le colis ou l’argent : jamais de clôture silencieuse).
