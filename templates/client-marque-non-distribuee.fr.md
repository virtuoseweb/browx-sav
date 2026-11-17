# Modèle client · Marque non distribuée (T85)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Orientation : produit d’une autre marque.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous ne commercialisons pas les produits de la marque {A_RENSEIGNER:marque_non_distribuee}.

N’hésitez pas à visiter notre boutique en ligne pour découvrir l’ensemble de nos gammes.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:marque_non_distribuee}` (texte) : Le nom de la marque que Brow.X ne vend pas (sert aussi à reconnaître la demande ; une réponse par marque)

## Conditions de fait

- La marque renseignée est citée dans le message, aucun produit du catalogue Brow.X n’est nommé
- Question sur la vente de ce produit, sans demande de distribution, de revente ni de tarif
- Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Réponse envoyée et inscrite au rapport quotidien ; aucune attente ; dossier clos.
