# Modèle client · colis non retiré, retourné à Brow.X

Provenance : brouillon de la section F.2 de `docs/propositions-brow-x.md` (diagnostic du 2026-11-16), recopié tel quel, validé par la décision G1 de
Simon du 2026-11-16 ; signature G2. Aucun texte libre généré.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message.

Votre commande n°{numero_commande} n’a pas pu être retirée au point relais et nous est retournée par le transporteur. Dès son retour dans nos entrepôts, nous reviendrons vers vous afin de vous proposer une solution.

Bien cordialement,

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom selon `docs/routage.md` §4 bis.1 ; absent ou douteux : « Bonjour, ».
- `{numero_commande}` : `#` et 5 chiffres, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5).

## Statut

Non branché : aucun fait lu ne prouve le retour à l'expéditeur. Condition de branchement : un état ou un événement Futurlog de retour identifié par une
sonde GetShipments. Aucun code ne pointe vers ce fichier (pas de T17 dans `core/route/types.ts`).
