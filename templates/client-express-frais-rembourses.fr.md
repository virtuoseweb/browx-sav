# Modèle client · Livraison express en retard : frais remboursés (T65)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : Frais de livraison express en retard.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message et sommes sincèrement désolés pour ce retard de livraison, qui reste tout à fait exceptionnel.

À titre commercial, nous avons procédé au remboursement intégral de vos frais de livraison express, soit {montant_rembourse}. Il devrait apparaître d’ici quelques jours sur votre moyen de paiement d’origine, selon les délais de votre banque.

Nous vous remercions sincèrement pour votre confiance et vous renouvelons toutes nos excuses pour ce contretemps.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) : prénom de la commande accepté seulement en voie 1 et s’il figure dans le message ou le nom affiché (core/route.ts:1620-1627) ; absent : « Bonjour, » (core/modeles.ts, repli de remplir) ; {montant_rembourse} : différence entre totalRefundedSet relu après le clic et la valeur gardée à la création de la fiche (connectors/shopify.ts:241, champ déjà lu), jamais le total ni le montant proposé

## Valeurs à renseigner (H10)

- `{A_RENSEIGNER:titres_livraison_express}` (condition) : Les intitulés exacts des lignes d’expédition express dans Shopify

## Conditions de fait

- Demande de remboursement des frais de livraison lue
- Ligne d’expédition dans titres_livraison_express
- Délai de 2 jours ouvrés dépassé, calculé par le code
- Remboursement de la ligne créé au clic et relu
- Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe
- totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche
- Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe
- Règle remplie seulement si l’état Futurlog n’est pas 90 au-delà de 2 jours ouvrés après l’expédition ; sinon fiche « sans règle »

## Statut

`inactif_champ_non_lu` ; manques : shippingLines.title lu par le connecteur depuis le lot D, pas encore porté jusqu’au moteur (SOURCE-TITRE-LIVRAISON) ; montant de la ligne d’expédition non lu par la fiche : la règle express_retard n’a jamais de montant (MONTANTS-PAR-LIGNE).
État après envoi : étape `close`, attente de `evenement`. Le suivi du colis continue par les modèles du flux 1.
