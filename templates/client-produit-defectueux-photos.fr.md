# Modèle client · produit défectueux, demande de photos

Cas T16. Provenance : brouillon de la section F.1 de `docs/propositions-brow-x.md` (diagnostic du 2026-11-16), recopié au caractère près,
validé par la décision G1 de Simon du 2026-11-16 (« T1 à T15 et les brouillons de la section F sont acceptés tels quels ») ; signature G2.
Aucun texte libre généré. Le modèle demande des photos avant toute décision : aucun remboursement, renvoi ni geste annoncé.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Nous vous remercions pour votre message et sommes sincèrement désolés que le produit reçu dans votre commande n°{numero_commande} ne vous donne pas satisfaction.

Afin que nous puissions examiner votre demande, pourriez-vous, s’il vous plaît, nous transmettre :

Une photo du produit concerné, sur laquelle le défaut est visible ;

Une photo de l’étiquette ou du numéro de lot du produit, s’il est présent ;

Une courte description du problème constaté.

Dès réception de ces éléments, nous reviendrons vers vous dans les meilleurs délais afin de vous proposer une solution adaptée.

Bien cordialement,

L’équipe Brow.X Professionnel ✨
```

## Variables

- `{prenom}` : prénom selon `docs/routage.md` §4 bis.1 ; absent ou douteux : « Bonjour, » (règle de `core/modeles.ts`).
- `{numero_commande}` : `#` et 5 chiffres, comme les autres modèles, après contrôle d'identité (`docs/flux-ou-est-mon-colis.md` §5). Absent : le modèle n'est pas rendu (variable manquante).

## Statut

Validé le 2026-11-16, ombre d'abord. Code T16 déclaré (lot 1) : aucune règle du routeur ne l'émet encore ; son branchement (lot ultérieur) passe par l'ombre.
Flux `produit_defectueux` (`store/db.ts`, `FLUX_DU_CODE`), réglable à part. C'est une demande à la cliente : jamais après T9 (`NATURE_APRES_T9`, C11).
