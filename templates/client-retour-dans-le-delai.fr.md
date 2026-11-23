# Modèle client · Rétractation d’une commande livrée : modalités de retour (T110)

Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : texte écrit d’après la politique publiée de la boutique (droit de rétractation de 14 jours après réception, article inutilisé dans son emballage d’origine, frais de retour à la charge de la cliente, frais d’expédition initiaux non remboursés, remboursement après réception et contrôle du retour) et les pratiques de l’équipe ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts). Aucun montant remboursé, aucune date promise ; l’argent, l’annulation et le renvoi restent des actions préparées pour un clic de l’équipe.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Vous disposez d’un délai de rétractation de 14 jours à compter de la réception de votre commande n° {numero_commande}. Le retour est possible pour un article inutilisé, dans son état et son emballage d’origine. Pour l’effectuer, rendez-vous sur notre portail de retour : {lien_portail}

Les frais de retour sont à votre charge et dépendent du pays : en France métropolitaine, 5,99 € ; dans l’Union européenne, 7,99 € ; hors de l’Union européenne et en outre-mer, 25 €. Ils sont déduits du montant remboursé. Les frais d’expédition initiaux ne sont pas remboursés.

Dès réception de votre colis dans notre entrepôt, les produits sont contrôlés et votre remboursement est ensuite traité.

Nous restons à votre disposition pour toute question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande ancrée par la voie 1 (source numero_commande_voie1), relu à l’envoi.
{lien_portail} : adresse du portail de retour (constante LIEN_PORTAIL de core/modeles.ts, la même que T3 ; docs/flux-retractation.md §5), fournie par le rendu, jamais par l’IA.

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : aucun. Frais depuis l’outre-mer : 25 €, déduits de la page publique d’expédition (« International et DOM-TOM : 25 € »), à confirmer par Brow.X, modifiables dans l’application.

## Conditions de fait

- Commande ancrée par la voie 1 seule, livrée au plus 14 jours avant le message (date Shopify, sinon borne basse de nos observations)
- Demande de remboursement, d’avoir ou de geste écrite, ou rétractation ou annulation lue
- Aucun retour ni remboursement déjà fait ; aucun défaut, erreur de produit, non-réception ni sous-type lu

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
