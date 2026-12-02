# Modèle client · colis non retiré revenu : réexpédition au choix

Cas T181, lot MODELES-MANQUANTS-1202 (2026-12-02). Provenance : décision 29 de Simon du 2026-12-02 (`docs/decisions-delegation.md`), sur la pratique de l'équipe relevée dans les fils (19, 26) ; tarifs de la page publique des retours de Brow.X. Texte tranché par délégation (H9), modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Votre colis de la commande n° {numero_commande} n’a pas été retiré dans le délai imparti et nous est retourné par le transporteur. Ce retour ne peut malheureusement pas être interrompu.

Nous pouvons vous le réexpédier : 5,99 € pour un envoi en point relais, ou 7,99 € pour une livraison à domicile.

Pourriez-vous nous indiquer le mode de réexpédition que vous préférez ?

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité ; absent ou douteux : « Bonjour, » (repli de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (voie 1, 2 ou 3).

## Valeurs

Tarifs de réexpédition 5,99 € (point relais) et 7,99 € (domicile) : décision 29, page publique des retours ; à vérifier par l'équipe (H12), écrits dans le texte comme T113. Aucun prix n'est réglé par le service.

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T181 (`core/route.ts`) : un retour Futurlog est annoncé pour la commande (GetReturns relevé, `retours_futurlog`, lu par le passage), le message dit un colis non retiré ou renvoyé à l'expéditeur (lexique fermé `NON_RETIRE`), intention de suivi, de point relais ou de non-réception lue par A et B, premier message du fil, identité par la voie 1, 2 ou 3, ni remboursement, ni retour Shopify, ni article remboursé, aucune demande d'argent écrite, aucun signalement ni urgence. Sinon la sortie d'avant.
Suite : la réponse de la cliente (son choix) va à l'équipe, qui fait la réexpédition et envoie la facture de réacheminement (décisions 29 et 39). Ce modèle remplace pour ce cas `client-colis-non-retire.fr.md` (sans code) et ne touche pas T55 (réexpédition ou remboursement, `inactif_champ_non_lu`).
État après envoi : `attente_choix`, attente de la cliente.
