# Modèle client · Page de retour : commande non trouvée (T193)

REPONSES-TYPES-1223 (2026-12-23) : texte écrit à partir des demandes laissées à l’équipe, pas par Brow.X ; à relire par Brow.X, modifiable par l’équipe dans l’application. Aucun chemin automatique : ni le routeur, ni le moteur, ni une relance ne l’envoient. Sujet : Page de retour, commande introuvable.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous sommes désolés que la page de retour ne retrouve pas votre commande n° {numero_commande}.

Nous prenons votre demande de retour en charge directement par e-mail : vous n’avez pas à recommencer la démarche en ligne.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu après contrôle d’identité ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
{numero_commande} : n° de la commande de la cliente.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- La page de retour ne retrouve pas la commande (dossiers d’origine 815 et 817)
- La demande de retour est traitée par l’équipe, par e-mail
- Envoi par une personne de l’équipe ; la demande reste à l’équipe

## Statut

`feu_vert` (une personne décide de l’envoi), à relire par Brow.X.
État après envoi : étape `equipe`, attente de `equipe`.
