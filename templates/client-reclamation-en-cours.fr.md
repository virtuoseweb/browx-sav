# Modèle client · réclamation en cours

Cas C (colis immobile). Aucun texte libre généré : seul le contenu ci-dessous est autorisé.
Version A = texte validé par Brow.X, à utiliser tel quel. Version B = variante neutre proposée, à faire valider
(le genre du client ne se déduit pas d'un prénom).

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fils 2 et 33 du document ; signature de la maison gardée.
Excuses ajoutées le 2026-12-23 (`COLIS-IMMOBILE-1223`, Brow.X : « lui présenter nos excuses pour ce désagrément »).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

## Version A · validée par Brow.X

```
Bonjour,

Merci pour votre message, et toutes nos excuses pour ce désagrément.

Votre colis semble bloqué en cours d’acheminement. Nous ouvrons une réclamation auprès du transporteur pour le localiser, et nous reviendrons vers vous dès que nous aurons sa réponse.

En attendant, vous pouvez suivre votre colis depuis la page de suivi de commande de notre site, avec le numéro de commande indiqué dans votre e-mail de confirmation.

Nous vous remercions sincèrement pour votre patience, votre compréhension et votre confiance.

Bien cordialement,
L’équipe Brow.X Professionnel ✨
```

## Version B · variante neutre (à valider)

Seule la phrase modifiée est indiquée : « …afin de suivre toute évolution de la livraison. » Sans objet depuis le 2026-12-15 : la phrase « …afin de rester informée… » n’existe plus dans la version A (lot `REPONSES-BROWX-1215`).

## Variante avec lien de suivi

Réunion Brow.X du 2026-11-30 (même consigne que pour `client-colisee-en-attente.fr.md`). Phrase de T11, sans date promise, ajoutée à la version A seulement quand le lien de Futurlog est conforme (`core/route/lien-suivi.ts`) ; sinon le texte part tel quel.

Avec un lien de suivi conforme, paragraphe ajouté après celui qui commence par `En attendant` : `Vous pouvez suivre son évolution ici : {lien_suivi}.`

## Variables

Aucune dans le corps de base ; `{lien_suivi}` seulement dans la variante ci-dessus. Rattachement au fil Gmail par l'identifiant du fil, pas par le texte.

## Statut

Validé le 2026-11-16, ombre d'abord (décision G1 de Simon, `docs/propositions-brow-x.md` section G : toutes les réponses types sont acceptées ; ce qui retient un envoi, c'est l'interrupteur général et le réglage du sujet, pas le modèle). Signature G2.
Action T2, après le ticket F1 (cas C du flux 1). La version B reste une proposition, jamais envoyée : seule la version A est le bloc rendu.
