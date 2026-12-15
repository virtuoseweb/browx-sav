# Modèle client · Conseil : tailles des pads (T81)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Conseil produit avant achat.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 3 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message. La différence entre les pads dépend de la forme que vous souhaitez obtenir et du type d’œil de vos clientes. Nous vous conseillons d’avoir au moins trois formes : une hybride, une plate et une curvy.

Notre kit Brow.X Pro - Kit Pads Essentiels réunit ces trois formes :
- Wavina Pads Hybride Sans Colle (forme hybride) ;
- Mini Shell Flat Pads Lash Lift (forme plate) ;
- Perlina Curvy Pads Lash Lift (forme curvy).
https://browxprofessionnel.com/products/brow-x-pro-kit-pads-essentiels

Concernant la taille, tout dépend de la longueur des cils de vos clientes. Choisir la bonne taille demande des connaissances : n’hésitez pas à suivre une formation, car nous ne pouvons pas dispenser une formation complète par message.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir)

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:gamme_pads_tailles}` (condition) : La gamme de pads concernée dans le catalogue

## Conditions de fait

- Le message demande la différence entre les tailles de pads de la gamme renseignée
- Aucune commande liée, aucune marque tierce citée, une seule question
- Produit renseigné actif au catalogue (relu à l’envoi)
- Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)
- Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation
- Expéditeur authentifié, ni réponse automatique, ni rebond

## Statut

`pret_valeur_a_renseigner`.
État après envoi : étape `close`, attente de `aucune`. Message suivant : LIMITE_SUIVI_TECHNIQUE une fois, puis équipe.
