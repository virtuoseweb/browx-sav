# Modèle client · Menace (avis, avocat, association) : demande suivie par un responsable (T141)

Signalements (Simon, 2026-11-24 : « Lorsqu’il y a plainte/menace le système doit répondre convenablement ») : accusé écrit par délégation sur le ton des modèles Brow.X, actif en ombre, modifiable par l’équipe dans l’application. Ton calme, aucune reconnaissance de faute, aucune contre-menace, aucun terme juridique. Le passage le place devant la réponse de fond (un seul message, core/fusion.ts) ; le dossier est marqué urgent et l’équipe est prévenue. Le médiateur n’est pas connu du dépôt : marqueur « [à personnaliser : médiateur] », visible tant que Brow.X ne l’a pas remplacé ; il ne bloque ni l’ombre ni la simulation, l’envoi réel le refuse (core/a-personnaliser.ts).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous avons bien pris en compte votre mécontentement. Votre dossier est suivi personnellement par une personne responsable de notre service client, qui vérifie chaque élément de votre commande.

Si vous le souhaitez, une voie de recours existe aussi auprès du médiateur : [à personnaliser : médiateur].

Merci pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune (le médiateur est un marqueur « à personnaliser »).

## Conditions de fait

- Menace écrite : avis négatif, avocat, mise en demeure, association de consommateurs, signalement, tribunal, réseaux sociaux (core/route/lexiques.ts signalementLu, type `menace`)
- Expéditeur authentifié, sans Reply-To différent ; aucune donnée de commande révélée
- Jamais deux fois dans un dossier ; après l’envoi, le dossier reste suivi par l’équipe (urgent)

## Statut

`actif_ombre`.
État après envoi : étape `equipe`, attente de `equipe` (le dossier reste à l’équipe).
