# Modèle client · erreur de produit, confirmation de réexpédition (n° 5)

Flux `docs/flux-erreur-produit.md`. Texte de la procédure Brow.X (e-mail à Simon du 2026-10-19), recopié tel quel ; seuls les
crochets sont remplacés par des variables. Aucun texte libre généré.

Objet : `Solution apportée à votre commande n°{numero_commande}`

```
Bonjour {prenom},

Nous revenons vers vous concernant votre réclamation relative à votre commande.

Après vérification auprès de notre prestataire logistique, nous vous confirmons que la solution suivante a été validée : {detail_solution}.

[Si réexpédition :] Nous procédons à la réexpédition de {produit_et_quantite}. Nous vous communiquerons les informations de suivi dès qu'elles seront disponibles.

Nous vous présentons une nouvelle fois toutes nos excuses pour cette erreur et vous remercions sincèrement pour votre patience et votre compréhension.

Bien cordialement,

L’équipe Brow.X Professionnel ✨
```

## Notes

Envoi : exceptions seulement (humain). `{detail_solution}` est du texte libre qui engage Brow.X ; la ligne « Si réexpédition » n'est gardée que dans ce cas.
