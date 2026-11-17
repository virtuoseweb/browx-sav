# Modèle client · Usage : temps de pose du brow lift (T83)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : FAQ d’usage.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message et pour votre confiance !

Concernant le temps de pose du brow lift : step 1, 6 à 8 minutes ; step 2, 3 à 4 minutes (soit la moitié du temps de pose du step 1).

Important : ces temps de pose sont donnés à titre indicatif et ne doivent pas être considérés comme un temps fixe pour chaque cliente. Il est essentiel d’évaluer la nature des poils ou des cils tout au long du processus et d’effectuer des vérifications régulières afin de déterminer quand le résultat souhaité est atteint et que le produit est prêt à être retiré.

N’hésitez pas à revenir vers nous si vous avez la moindre question complémentaire.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:produit_brow_lift}` (condition) : Les produits brow lift du catalogue auxquels ces temps s’appliquent

## Conditions de fait

- Question sur le temps de pose du brow lift
- Commande trouvée, identité confirmée, le produit renseigné figure dans la commande ET est nommé dans le message (danger : temps de pose d’un autre produit)
- Aucun mot de défaut d’usage, de réaction ni de santé
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond
- Au plus une réponse du service déjà envoyée dans le fil, et c’était FAQ_USAGE_VIDEO (cas 53/3)

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Message suivant : LIMITE_SUIVI_TECHNIQUE une fois, puis équipe.
