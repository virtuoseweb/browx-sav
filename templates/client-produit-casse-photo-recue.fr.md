# Modèle client · Produit cassé : photo reçue, étiquette et carton demandés (T190)

REPONSES-TYPES-1223 (2026-12-23) : texte écrit à partir des demandes laissées à l’équipe, pas par Brow.X ; à relire par Brow.X, modifiable par l’équipe dans l’application. Aucun chemin automatique : ni le routeur, ni le moteur, ni une relance ne l’envoient. Sujet : Produit cassé.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous sommes désolés que votre produit soit arrivé abîmé et nous vous remercions pour la photo.

Pour étudier votre demande, pourriez-vous nous envoyer une photo de l’étiquette ou du numéro de lot du produit, s’il est présent, et une photo du carton reçu ?

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : prénom retenu après contrôle d’identité ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Produit arrivé abîmé, photo du produit déjà reçue (dossiers d’origine 825 et 834)
- L’étiquette ou le numéro de lot et le carton reçu manquent encore
- Envoi par une personne de l’équipe ; la cliente doit ensuite envoyer les photos

## Statut

`feu_vert` (une personne décide de l’envoi), à relire par Brow.X.
État après envoi : étape `attente_pieces`, attente de `cliente`.
