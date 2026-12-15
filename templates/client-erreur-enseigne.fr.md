# Modèle client · numéro de commande d'une autre enseigne

Cas T182, lot MODELES-MANQUANTS-1202 (2026-12-02). Provenance : décision 30 de Simon du 2026-12-02 (`docs/decisions-delegation.md`) : le service constate que le numéro n'est pas le nôtre et répond « erreur d'enseigne », comme l'équipe (fil 4). Texte tranché par délégation (H9), modifiable par l'équipe dans l'application. Aucun texte libre généré par l'IA.

Texte aligné le 2026-12-15 (lot `REPONSES-BROWX-1215`) sur les « Réponses validées par Brow.X, 2026-12-15 », fil 4 du document ; signature de la maison gardée.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous avons bien lu votre message. Après vérification, le numéro que vous nous indiquez ne correspond à aucune commande passée sur browxprofessionnel.com : il s’agit d’une autre enseigne.

Nous vous invitons à vérifier l’e-mail de confirmation de votre achat et à contacter le service client du site concerné, qui pourra interroger son transporteur.

Si votre commande a bien été passée chez nous, il vous suffit de répondre à ce message avec son numéro.

Belle journée,
L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : aucune commande n'est retrouvée, donc aucun prénom sûr : « Bonjour, » (repli de `core/modeles.ts`).

## Statut

Ombre seule : route du jour toujours l'exception (`core/route/types.ts` MODELES_OMBRE_SEULE), aucun réglage d'envoi ouvert. Signature G2.
Action T182 (`core/route.ts`, `referenceEtrangere` de `core/route/numero.ts`) : premier message, expéditeur authentifié sans Reply-To différent, une référence écrite après une ancre de commande qui n'a pas la forme d'un n° Brow.X (lettres et chiffres, 6 à 9 chiffres, ou 3 à 4 chiffres ; jamais 10 chiffres et plus), aucun n° strict, faible ou non ancré, aucun n° connu en base, historique Shopify de l'expéditrice lu et vide, aucun mot « brow », aucun signalement ni urgence. Aucune donnée de commande révélée. Sinon la sortie d'avant.
État après envoi : `close`.
