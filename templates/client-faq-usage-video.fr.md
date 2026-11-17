# Modèle client · Vidéo du protocole d’une gamme (T39)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : FAQ d'usage (protocole, application, temps de pose).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre commande et votre confiance.

Vous trouverez toutes les explications concernant les étapes d’application et le protocole d’utilisation dans cette vidéo : {A_RENSEIGNER:lien_video_protocole}

N’hésitez pas à revenir vers nous si vous avez la moindre question complémentaire.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:lien_video_protocole}` (texte) : L’adresse https de la vidéo de protocole de cette gamme
- `{A_RENSEIGNER:gamme_video}` (condition) : Les produits du catalogue que cette vidéo couvre

## Conditions de fait

- Question d'usage sans mot de défaut d'usage ni d'astuce de technique
- Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Commande trouvée, identité confirmée, au moins un produit de la commande dans gamme_video, aucun produit d’une autre gamme vidéo

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Message suivant : moteur, puis équipe si aucune ligne ne répond.
