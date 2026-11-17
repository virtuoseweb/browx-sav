# Modèle client · Rappel : photo attendue (T25)

Catalogue H10 (h9-h10-arbitrage-2026-11-17), décision H9 de Simon (2026-11-17) : texte tranché par délégation, actif en ombre, modifiable par l'équipe dans l'application. Sujet du registre : E-mail 7 · Rappel quand la réponse n’arrive pas (relance unique).

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci de bien vouloir nous transmettre la photo demandée afin que nous puissions donner suite à votre dossier.

L’équipe Brow.X Professionnel ✨
```

## Variables

{prenom} : sortie.prenom du routeur (R13 d) ; absent ou douteux, la ligne devient « Bonjour, » (repli de core/modeles.ts)

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Une question de notre part dans le fil (état d’attente attente_de = cliente) et aucune réponse reçue depuis, tous fils et dossiers du même demandeur confondus
- Échéance relance_delai_jours_ouvres atteinte, comptée en jours ouvrés (calendrier des fériés versionné)
- relances = 0 pour cette demande (une seule relance) ; aucun fil du dossier en HUMAIN ; conversation non gelée
- Question d’origine : DEMANDE_CODE_BARRES ou DEMANDE_PHOTO_COLIS_RECU_PAR_ERREUR

## Statut

`actif_ombre`.
État après envoi : étape `inchangee`, attente de `cliente`. Idem.
