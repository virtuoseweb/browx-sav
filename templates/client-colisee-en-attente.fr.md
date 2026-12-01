# Modèle client · commande colisée, en attente d'enlèvement

Cas A2 (`docs/flux-ou-est-mon-colis.md` §4). Texte utilisé par l'équipe Brow.X, transmis par Simon le 2026-10-29.
Aucun texte libre généré : seul le contenu ci-dessous est autorisé.

Objet : `Re: <objet d'origine>` (réponse dans le fil Gmail)

```
Bonjour {prenom},

Merci pour votre message.

Votre commande a été colisée et sera récupérée par votre transporteur aujourd'hui. Vous recevrez très prochainement un email contenant votre numéro de suivi afin de suivre l'acheminement de votre colis.

Merci pour votre commande et votre confiance.

Belle journée à vous,
L’équipe Brow.X Professionnel ✨
```

## Variante avec lien de suivi

Réunion Brow.X du 2026-11-30 : « se servir du lien tracking pour répondre avec précision quand le lien est généré ; état colisé = il y a forcément un lien ». Phrase de T11 (`client-colis-en-acheminement.fr.md`), sans date promise. Ajoutée seulement quand le lien de Futurlog est conforme (`core/route/lien-suivi.ts`) ; sinon le texte ci-dessus part tel quel.

Avec un lien de suivi conforme, paragraphe ajouté après celui qui commence par `Votre commande a été colisée` : `Vous pouvez suivre son évolution ici : {lien_suivi}.`

## Variables

- `{prenom}` : prénom de la commande Shopify, après contrôle d'identité (§5). Absent ou douteux : « Bonjour, ».
- `{lien_suivi}` : seulement dans la variante ci-dessus, `Parcels[].TrackingUrl` validée (`core/route/lien-suivi.ts`), insérée telle quelle.

## Conditions d'envoi

- Déclencheur : le client demande si sa commande est partie ou où elle en est (exemple anonymisé : « j'ai effectué une commande
  (#…) avec livraison 24/48h, je ne vois pas si elle a été expédiée ou non. Pouvez-vous m'en dire plus ? »). Jamais en réponse à une
  autre demande (retour, annulation, erreur de commande) qui porterait sur une commande colisée, ni sans demande du client.
- Décision de Simon (2026-10-29) : le transporteur enlève les colis chez Futurlog après 16 h. Le passage de 11 h a lieu
  avant l'enlèvement, et un colis colisé ce jour-là part le jour même ; le passage de 19 h 30 (Brow.X, 2026-11-30, remplace celui de 16 h) a lieu
  après : T1 n'y part jamais (jamais après 16 h 30, `core/route/calendrier.ts` ENLEVEMENT_AU_PLUS_TARD_MIN). « aujourd'hui » est juste un jour ouvré, si la
  commande est colisée depuis au plus 1 jour ouvré. Sinon : cas C (colis immobile).
- Tout passage après 16 h reste exclu pour T1 : la condition est tenue par la limite de 16 h 30 du routeur et de l'envoi.
- Une fois le colis scanné, Shopify passe la commande en traitée et le n° de suivi est envoyé : ce n'est plus A2 mais B.
