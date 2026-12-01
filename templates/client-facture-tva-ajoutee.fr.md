# Modèle client · n° de TVA ajouté à la commande (T170)

FACTURE-1201 (décision n° 20 de Simon, 2026-12-01) : « Facture à refaire : ne revient plus à l’équipe : le service modifie la facture depuis Shopify selon la demande (TVA, etc.) et la renvoie. » Périmètre de ce modèle : le n° de TVA seul. Texte court, sans répéter le n° de TVA. Actif en ombre : ne part que de l’exécuteur du geste « n° de TVA », après l’écriture réussie dans la commande (jamais avant), modifiable par l’équipe dans l’application.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Nous avons ajouté votre numéro de TVA à la commande n° {numero_commande}. La facture mise à jour est téléchargeable dans votre espace client, sur notre site, dans le détail de la commande.

Belle journée à vous !

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom retenu par le routeur après contrôle d’identité (R13 d) ; absent ou douteux : « Bonjour, » (core/modeles.ts, repli de remplir).
- `{numero_commande}` : n° de la commande du geste, relu à l’envoi.

## Valeurs à renseigner (H10)

Aucune.

## Conditions de fait

- Commande ancrée par la voie 1, expéditeur authentifié, non annulée
- Le message demande seulement d’ajouter un n° de TVA intracommunautaire (vocabulaire fermé), un seul n° de forme valide (clé française contrôlée) ; un SIRET ou un SIREN, deux n°, une adresse ou une raison sociale vont à l’équipe
- Premier message du fil, ou réponse à la demande d’informations T92
- Aucun `vat_number` différent déjà présent dans la commande ; un `vat_number` identique : aucune écriture, la réponse part
- Écriture faite par le geste « n° de TVA » (Réglages) : un seul orderUpdate de l’attribut `vat_number`, relu ; la réponse ne part qu’après cette écriture réussie

## Statut

`actif_ombre`. Route du jour : exception (ombre seule, MODELES_OMBRE_SEULE).
État après envoi : étape `close`, attente de `aucune`. Signature G2.
