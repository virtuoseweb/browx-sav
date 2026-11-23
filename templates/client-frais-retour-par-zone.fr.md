# Modèle client · Frais de retour par zone (T99)

Flux manquants (Simon, 2026-11-23) : texte écrit d’après les pratiques réelles de l’équipe (boîte SAV, 180 jours, lue par script local anonymisé) et la page publique de la boutique ; actif en ombre, modifiable par l’équipe dans l’application. Un marqueur « [à personnaliser : …] » reste visible dans le texte tant que Brow.X ne l’a pas remplacé : il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Les frais de retour sont à la charge de la cliente et dépendent du pays : en France métropolitaine, 5,99 € ; dans l’Union européenne, 7,99 € ; hors de l’Union européenne et en outre-mer, 25 €. Ils sont déduits du montant du remboursement des produits retournés. Les frais d’expédition initiaux ne sont pas remboursés.

Un retour est possible dans les 14 jours suivant la réception, pour un article inutilisé, dans son état et son emballage d’origine. Pour effectuer un retour, rendez-vous sur notre portail de retour : {lien_portail}

Nous restons à votre disposition pour toute question.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{lien_portail} : adresse du portail de retour (constante LIEN_PORTAIL de core/modeles.ts, la même que T3 ; docs/flux-retractation.md §5), fournie par le rendu, jamais par l’IA.

## Valeurs à renseigner (H10)

Aucune.

Marqueurs « à personnaliser » du texte : aucun. Frais depuis l’outre-mer : 25 €, déduits de la page publique d’expédition (« International et DOM-TOM : 25 € »), à confirmer par Brow.X, modifiables dans l’application.

## Conditions de fait

- Aucun n° de commande ; aucune demande de retour posée (une demande de retour va à la rétractation, T3)
- Le message demande ce que coûte un retour
- Montants décidés le 2026-11-23 : France 5,99 €, Union européenne 7,99 €, hors Union européenne et outre-mer 25 € (outre-mer déduit de la page d’expédition, à confirmer par Brow.X)
- Premier message du fil, aucun signal, ni paiement ni plainte

## Statut

`actif_ombre`.
État après envoi : étape `close`, attente de `aucune`.
