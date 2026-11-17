# Modèle client · Formation : commande introuvable (T36)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 15 · Accès à une formation ou à un contenu numérique acheté.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci d’avoir contacté Brow.X Professionnel.

Nous ne retrouvons pas de commande de formation associée à cette adresse e-mail. Pourriez-vous nous transmettre le numéro qui figure dans l’e-mail de confirmation de votre commande ?

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

prenom : sortie.prenom du routeur, jamais le prénom Shopify brut ; absent : la salutation devient « Bonjour, » (core/modeles.ts:2-3, seul repli permis ; toute autre variable absente lève variable_manquante, donc aucun envoi) (aucune commande lue : toujours « Bonjour, »)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Le message parle de l'accès à une formation achetée
- Aucune commande trouvée à l'adresse de l'expéditrice ni par un numéro cité
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Fin d’attente : réglage fin_attente_sans_reponse (même règle que tout état d’attente)

## Statut

`actif_ombre`.
État après envoi : étape `attente_numero`, attente de `cliente`, relance `T27`. N° reçu : recherche puis ACCES_FORMATION si toutes ses conditions sont vraies, sinon équipe ; sans réponse : règle de fin d’attente.
