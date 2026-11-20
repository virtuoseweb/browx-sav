# Propositions à soumettre à Brow.X

Statut : brouillon du 2026-11-06. Deux points bloquent la mise en service d'un e-mail client chacun (`tasks/todo.md`, section « Pour le rendez-vous de livraison »).
Un message par proposition, une seule question par message (`AGENTS.md`, leçons actives).

## A. Pièce d'identité (flux 4, e-mail B)

**Problème.** L'e-mail B demande une copie de pièce d'identité « via le canal sécurisé indiqué » (`templates/client-livre-non-recu-verifications.fr.md:24`).
Aucun canal n'existe : les clientes l'enverraient par e-mail, et le service lit cette boîte.

**Recommandation.** Option qui n'ajoute ni sous-traitant ni interface.

1. Ne jamais la demander d'avance. Elle n'est demandée que si Futurlog ou le transporteur l'exige pour son enquête.
2. Une personne de l'équipe Brow.X la demande, dans le fil de la cliente. Jamais le service. Le ticket Futurlog existe alors déjà.
3. Méthode : réponse dans le fil, vers la boîte SAV dédiée (déjà en place). Le versement à Futurlog se fait par un canal à confirmer (MyFuturLog ou réponse à
   l'e-mail de Futurlog) : `ReplySupportRequest` n'accepte aucune pièce jointe (`flux-erreur-produit.md` §5), donc le ticket ouvert par l'API ne suffit pas.
   Cybermalveillance conseille de marquer la copie en inscrivant par-dessus le motif, la date et le destinataire, et cite le service
   https://filigrane.beta.gouv.fr (https://www.cybermalveillance.gouv.fr/tous-nos-contenus/fiches-reflexes/usurpation-identite-que-faire).
   Proposition sans source : demander aussi de masquer les zones inutiles à l'enquête.
4. Jamais transmise au LLM. Le message qui la contient est traité par l'humain, la pièce jointe n'est ni lue ni extraite.
5. Conservation : exception à la règle « Gmail reste l'archive » (`flux-erreur-produit.md` §6, `flux-livre-non-recu.md` §7). La personne qui l'a demandée
   la supprime de Gmail, corbeille comprise, une fois transmise à Futurlog et le dossier clos, puis note « pièce reçue le …, transmise le … » (dans la base,
   à défaut dans le journal du dossier). Même règle si une cliente l'envoie sans qu'on la lui demande. Aucune durée n'est citée d'une source officielle :
   celle-ci est une règle de prudence proposée, à valider.

**Phrase de remplacement de la puce** (le reste de l'e-mail B est inchangé). La puce actuelle est sous « Si le colis reste introuvable, merci de nous transmettre : »
et se lit de travers dans la liste. La puce « Une copie recto verso d’une pièce d’identité… » est supprimée et la phrase est placée seule, après la dernière puce (celle de l'attestation) :

```
Inutile de nous envoyer une pièce d’identité pour le moment : si le transporteur en exige une, un membre de notre équipe vous la demandera personnellement.
```

**Limites.** Un e-mail n'est pas un canal confidentiel : le risque reste faible parce que la demande est rare et décidée par une personne.
Non confirmé :
- le canal de versement de la pièce à Futurlog (MyFuturLog ou réponse à son e-mail) ;
- Futurlog et les transporteurs acceptent-ils une copie marquée ? Le guide de France Travail signale que certains organismes peuvent refuser un document filigrané
  s'il gêne la lisibilité ou le QR code (https://www.francetravail.fr/candidat/soyez-vigilants/filigrane-facile--un-nouveau-ser.html) ;
- l'accès à la boîte SAV (personnes nommées, validation en deux étapes) ;
- le repérage d'une pièce envoyée sans demande : non résolu. Piste à valider, non écrite : traiter toute pièce jointe d'image ou de PDF reçue dans ce flux comme une exception.

**Options écartées.**

- Dépôt chez un prestataire (espace de partage sécurisé) : un sous-traitant de plus à déclarer, un compte et un coût, pour un cas rare.
  La suppression resterait à faire à la main.
- Page de dépôt maison : une interface, exclue en V1 (`architecture.md` §2), hébergée hors Vercel Hobby (usage commercial exclu), avec une maintenance
  de sécurité disproportionnée pour des données sensibles.

**Tranché (décision G3 de Simon, 2026-11-16).** Brow.X considère l'e-mail comme le canal sécurisé : l'e-mail B (T7) part tel quel, retenu seulement par l'interrupteur général d'envoi et le mode du flux 4 (ombre tant que la mesure n'est pas lue). Le message ci-dessous reste comme trace de la question posée.

**Message à Brow.X**

```
Bonjour Cindy,

Pour un colis indiqué livré mais non reçu, nous proposons de ne plus demander la pièce d'identité dans l'e-mail de vérifications.
Nous la demanderions seulement si Futurlog ou le transporteur l'exige.
Une personne de votre équipe la demanderait alors à la cliente, par e-mail.
Elle serait supprimée dès qu'elle est transmise et le dossier clos.

À la place de la demande, l'e-mail se terminerait par : « Inutile de nous envoyer une pièce d’identité pour le moment : si le transporteur en exige une, un membre de notre équipe vous la demandera personnellement. »

Êtes-vous d'accord ?
```

## B. Attestation du flux 3 (erreur de produit)

**Statut (2026-11-16, lot 1) : remplacé par le PDF de Brow.X.** Brow.X a répondu au point 3 (2026-11-10) « Remplacer par le modèle en pièce jointe »
avec son « Attestation sur l'honneur de non détention des produits » ; c'est elle que T4 joint désormais
(`templates/pieces-jointes/attestation-non-detention-produits.pdf`, métadonnées d'auteur vidées ; décision G5). La proposition ci-dessous
(`attestation-non-conformite-commande`) n'est plus utilisée par le service ; elle reste à disposition si Brow.X veut corriger le texte de non-réception.

**Problème.** L'e-mail n° 1 joint le formulaire GLS de non-réception de colis (`attestation-honneur-gls.docx`) : la cliente y déclare ne pas avoir reçu son colis,
alors qu'elle l'a reçu, et il engage envers GLS France sous l'article 441-7 du code pénal. Le transporteur est souvent un autre que GLS.

**Recommandation.** Remplacer par une attestation de non-conformité de commande : produit reçu différent, quantité ou conditionnement incorrect, article manquant.
Champs : nom, n° de commande, date de réception, produit commandé, produit reçu ou manquant, déclaration, engagement à conserver le produit reçu jusqu'à la décision,
« Fait à / Le / Signature ». Aucune menace pénale ni nom de transporteur ; pied de page « Modèle à valider par Brow.X ».
Fichiers : `templates/pieces-jointes/attestation-non-conformite-commande.md` (source) et `.pdf` (A4, même mise en forme que l'annexe C, sans nom d'auteur).

Après validation, il restera à changer le libellé de l'e-mail n° 1 (« attestation sur l'honneur de non-détention du produit », `templates/client-erreur-produit-justificatifs.fr.md:23`)
et la note de ce modèle, qui renvoie au `.docx` GLS. Ces fichiers ne sont pas modifiés ici.

**Limites.** Brow.X voudra peut-être une mention de sanction pour la valeur de la déclaration : décision à lui laisser. La politique publique exige aussi une copie de pièce
d'identité avec l'attestation et une réclamation sous 24 h (`tasks/todo.md`) : hors de cette proposition.

**Hors service tant que Brow.X n'a pas validé.** L'e-mail n° 1 du flux 3 n'est pas envoyé par le service.

**Message à Brow.X**

```
Bonjour Cindy,

Le formulaire joint pour les erreurs de produit est celui de GLS pour un colis non reçu.
Il ne convient pas : la cliente a bien reçu son colis.

Nous avons préparé une attestation adaptée, en pièce jointe.
Elle déclare que la commande n'est pas conforme et que la cliente garde le produit reçu.
Elle ne contient aucune menace de sanction.

Pouvez-vous valider cette attestation ?
```

## C. Questions pour la suite (2026-11-06)

Décisions de Simon (2026-11-06) :
- la liste part en un seul e-mail, en remplacement des messages A et B et de la règle « une question par message » pour cette fois ;
- pièce d'identité : Brow.X considère l'e-mail comme le canal sécurisé ; « canal sécurisé » sert à rassurer ;
- aucune demande laissée à l'équipe, sauf les demandes de remboursement ; quand le service n'est pas sûr de la route, il pose la
  demande de précision ouverte T9 (à reporter dans `docs/routage.md`, qui réserve encore T9 au message pas clair, arbitrage 15) ;
- une seule adresse d'équipe : le support client `info@browxprofessionnel.com` (remis en cause par sa réponse 15, section D) ;
- l'e-mail est écrit à la première personne (« je ») et vouvoie Cindy.

Question 4 : transmission sans lecture des pièces par `CreateSupportRequest` (`Attachments`, 3 fichiers de 5 Mo au plus,
`docs/flux-ou-est-mon-colis.md:105`), format d'envoi non testé ; elle remplace la proposition A (« le service ne transmet pas la
pièce ») si Brow.X accepte, et l'accord RGPD (`docs/rgpd/accord-sous-traitance.md`) est à réécrire en conséquence.
Joindre `templates/pieces-jointes/attestation-non-conformite-commande.pdf` (question 3).

Bonjour Cindy,

J'avance sur le service client automatique. Pour la suite, j'ai besoin de vos réponses sur les points ci-dessous. Pour chacun : le problème en une phrase, puis ce que j'ai besoin de savoir. Une réponse courte suffit.

**1. Vos réponses types**
- Problème : en relisant les réponses de l'équipe sur trois mois, presque chacune est écrite à la main, différemment à chaque fois. Le service n'envoie que vos textes : sans réponse type, la demande revient à l'équipe. C'est le cas aujourd'hui d'environ deux messages sur trois.
- Ce que j'ai besoin de savoir : pouvez-vous m'envoyer les réponses types que l'équipe utilise, même si elle les adapte ? Si vous n'en avez pas, une réponse pour ces cas suffit : commande en préparation, colis en route, colis au point relais, commande trop tard pour être annulée ou modifiée, demande de facture, question sur un produit.

**2. Quand une demande n'est pas claire**
- Problème : quand le service n'est pas sûr de comprendre la demande, il demande une précision au client, une seule fois, avec vos mots, jamais avec un questionnaire.
- Ce que j'ai besoin de savoir : la phrase que l'équipe utilise quand le client ne dit pas ce qui ne va pas, quand il parle d'un produit sans dire lequel, et quand il ne donne pas son numéro de commande.

**3. Attestation pour une erreur de produit**
- Problème : quand une cliente reçoit le mauvais produit, l'e-mail lui fait signer le formulaire GLS « je n'ai pas reçu mon colis ». C'est faux puisqu'elle l'a reçu, et le colis vient souvent d'un autre transporteur.
- Ce que j'ai besoin de savoir : acceptez-vous de le remplacer par l'attestation jointe (« le produit reçu n'est pas celui commandé ») ?

**4. Pièce d'identité (colis indiqué livré mais non reçu)**
- Problème : l'e-mail demande la pièce d'identité « via le canal sécurisé indiqué », mais aucun canal n'est indiqué. Je propose que la cliente réponde simplement à l'e-mail. Le service joint alors ses documents au ticket Futurlog, sans les ouvrir : personne ne les lit, ni l'IA ni l'équipe.
- Ce que j'ai besoin de savoir : cela vous convient-il ? Et dans quels cas le transporteur exige-t-il vraiment la pièce d'identité ?

**5. Signature**
- Problème : les e-mails sont signés de trois façons : « L'équipe Brow.X Professionnel », « L'équipe service client » et « Le service client ».
- Ce que j'ai besoin de savoir : quelle signature mettre en bas de tous les e-mails ?

**6. « informée »**
- Problème : deux e-mails disent « nous vous tiendrons informée », au féminin, alors que certains clients sont des hommes.
- Ce que j'ai besoin de savoir : puis-je écrire « nous revenons vers vous dès que nous avons du nouveau » ?

**7. Délai avant de réclamer à Futurlog**
- Problème : il faut une règle claire pour décider qu'un colis est bloqué.
- Ce que j'ai besoin de savoir : ces délais vous conviennent-ils ? 2 jours ouvrés sans mouvement pour un colis en route, 1 jour ouvré pour un colis prêt mais pas encore enlevé.

**8. Colis perdu**
- Problème : quand Futurlog confirme qu'un colis est perdu, il faut savoir quoi proposer au client. Le remboursement reste traité par l'équipe.
- Ce que j'ai besoin de savoir : quand renvoyer la commande, et quand la rembourser ?

**9. Ce qui reste à l'équipe**
- Problème : le service traite les demandes lui-même et, quand il n'est pas sûr, il demande une précision au client (point 2). Seules les demandes de remboursement restent à l'équipe, plus quelques cas où une personne doit décider :
  - une réaction à un produit (irritation, allergie) ;
  - une menace juridique (avocat, litige, opposition bancaire) ;
  - une conversation que l'équipe a déjà reprise ;
  - un client dont l'adresse e-mail ne fonctionne plus ;
  - les photos d'une erreur de produit, à vérifier avant tout renvoi ;
  - un colis livré non reçu, car votre modèle de ticket demande la date de livraison et la signature, que le service ne peut pas lire automatiquement.
- Ce que j'ai besoin de savoir : cette liste vous convient-elle ? Pour le colis livré non reçu, puis-je ouvrir le ticket sans la date et la signature quand le service ne les a pas ?

**10. Point relais**
- Problème : l'e-mail « livré mais non reçu » demande de vérifier chez les voisins et dans la boîte aux lettres, alors que 62 % des colis sont livrés en point relais.
- Ce que j'ai besoin de savoir : voulez-vous une version de cet e-mail pour les points relais ?

**11. Langues**
- Problème : environ un message sur six n'est pas en français (anglais, espagnol, puis italien et allemand), et presque tous les colis GLS partent en Allemagne. Vos e-mails n'existent qu'en français.
- Ce que j'ai besoin de savoir : pouvez-vous me donner vos e-mails en anglais et en espagnol, et en allemand pour l'Allemagne ? Sinon, le service répond-il en français ?

**12. Délai de 24 h pour une erreur de produit**
- Problème : votre politique demande une réclamation sous 24 h, mais l'e-mail ne le dit pas au client.
- Ce que j'ai besoin de savoir : faut-il l'ajouter ?

**13. Rétractation d'un colis encore en route**
- Problème : une cliente veut parfois renvoyer une commande qu'elle n'a pas encore reçue.
- Ce que j'ai besoin de savoir : faut-il lui dire de ne pas aller chercher le colis, pour qu'il revienne tout seul ?

**14. Fermetures**
- Problème : le service ne doit pas annoncer de délais pendant que l'équipe est fermée.
- Ce que j'ai besoin de savoir : vos dates de congés et de ponts prévues.

**15. Adresse de l'équipe**
- Problème : le service ne doit jamais répondre automatiquement à l'équipe. Je retiens une seule adresse : info@browxprofessionnel.com.
- Ce que j'ai besoin de savoir : l'équipe répond-elle aux clients uniquement depuis cette adresse ?

**16. Formulaire DPD**
- Problème : dans le formulaire DPD fourni, l'adresse de retour est restée vide.
- Ce que j'ai besoin de savoir : pouvez-vous m'envoyer la version complète ?

**17. « deux options »**
- Problème : l'e-mail de retour annonce « deux options », puis donne trois tarifs selon le pays.
- Ce que j'ai besoin de savoir : puis-je écrire « Les frais de retour dépendent de votre pays : » ?

Merci beaucoup,
Simon

## D. Réponses de Brow.X (Cindy, reçues le 2026-11-10)

Texte transmis par Simon, conservé tel quel (typographie et émojis compris), sauf les questions recopiées qui sont retirées. Les
numéros de Cindy suivent l'e-mail à 18 points : son 15 est notre 14, et ainsi de suite. Pièce jointe de sa réponse :
`docs/sources/brow-x/attestation-non-detention-produits-2026-11-10.pdf`, « Attestation sur l'honneur de non détention des
produits » (coordonnées d'exemple et `XXX` surlignés, signature « quasiment identique à celle de la carte d'identité »). C'est un
document source, pas une pièce envoyable. **Rattachement à confirmer** : son texte (« ne pas avoir reçu les produits de la commande »)
est celui d'une non-réception ; « le modèle en pièce jointe » du point 3 peut désigner ce PDF ou notre
`attestation-non-conformite-commande.pdf`.

**1. Réponses types**

1. Commande en cours de préparation :

```
Bonjour [Prénom],

Merci pour votre commande et votre confiance ! 💗

Votre commande n° [Numéro] est actuellement en cours de préparation par notre équipe logistique.

Vous recevrez très prochainement un email contenant votre numéro de suivi dès son expédition.

Belle journée à vous !

L'équipe Brow.X Professionnel ✨
```

2. Colis en cours d'acheminement :

```
Bonjour [Prénom],

Bonne nouvelle ! 💗

Votre commande n° [Numéro] a bien été préparée et remise au transporteur. Elle est actuellement en cours d'acheminement vers sa destination.

Vous pouvez suivre son évolution ici : [Lien de suivi].

Nous vous souhaitons une belle réception et vous remercions encore pour votre confiance !

L'équipe Brow.X Professionnel ✨
```

3. Colis disponible au point relais :

```
Bonjour [Prénom],

Bonne nouvelle ! Votre commande n° [Numéro] est disponible dans votre point relais. 📦

Nous vous invitons à la récupérer dès que possible, en respectant le délai de garde indiqué par le transporteur.

Vous pouvez consulter les informations de retrait ici : [Lien de suivi].

Merci pour votre confiance et belle découverte de vos produits !

L'équipe Brow.X Professionnel ✨
```

4. Commande trop avancée pour être annulée ou modifiée :

```
Bonjour [Prénom],

Merci pour votre message ! 💗

Votre commande n° [Numéro] étant déjà à un stade avancé de préparation ou d'expédition, nous ne sommes malheureusement plus en mesure de l'annuler ou de la modifier.

Merci pour votre compréhension et votre confiance.

L'équipe Brow.X Professionnel ✨
```

5. Demande de facture :

```
Bonjour [Prénom],

Merci pour votre message ! 💗

Vous trouverez en pièce jointe la facture correspondant à votre commande n° [Numéro].

Nous restons à votre disposition si vous avez besoin d'informations complémentaires.

Belle journée à vous !

L'équipe Brow.X Professionnel ✨
```

6. Question concernant un produit :

```
Bonjour [Prénom],

Merci pour l'intérêt que vous portez à nos produits et à notre boutique Brow.X Professionnel ! 💗

Notre équipe reviendra vers vous dès que possible afin de répondre à votre demande et de vous apporter toutes les informations nécessaires.

En attendant, n'hésitez pas à consulter notre blog Brow.X Professionnel, où vous retrouverez de nombreux conseils, nos nouveautés, des recommandations ainsi que des informations sur les spécificités et l'utilisation de nos produits selon vos prestations.

Merci pour votre patience et votre confiance !

Belle journée à vous ✨

L'équipe Brow.X Professionnel
```

**2. Demande pas claire**

```
Bonjour [Prénom]
Merci pour votre message !
Afin de mieux vous aider, pourriez-vous préciser votre demande et nous indiquer le produit concerné ou votre numéro de commande, si nécessaire ?
Merci pour votre retour !
L'équipe Brow.X Professionnel
```

**3. Attestation pour une erreur de produit** : « Remplacer par le modèle en pièce jointe. »

**4. Pièce d'identité** : « C'est okay pour nous, dans le cas ou futurlog nous fait un retour comme quoi les documents de sont pas
complets il y aura une intervention humaine. Demande de la pièce identité dans les suivants : Colis perdu(s) // Contestation de
livraison »
(Remplacé le 2026-11-15 : consigne de Brow.X, transmise par Simon. L'IA lit les pièces que le flux demande, pièce d'identité comprise, et les joint comme preuve au ticket Futurlog ; voir la fin de la section E.)

**5. Signature** : « L'équipe Brow.X Professionnel »

**6. « informée »** : « Yes " nous revenons vers vous dès que nous avons du nouveau » »

**7. Délais avant réclamation** : « Okay. 2 jours ouvrés sans mouvement pour un colis en route, 1 jour ouvré pour un colis prêt mais
pas encore enlevé. »

**8. Colis perdu** : « Lorsque Futurlog confirme officiellement la perte d'un colis, nous devons contacter la cliente pour lui
proposer deux options : la réexpédition de sa commande dans les meilleurs délais ; le remboursement intégral de sa commande. La
décision dépend uniquement du choix de la cliente. Important : Aucun remboursement ne doit être effectué automatiquement via Shopify.
Toute demande de remboursement doit être transmise à notre équipe pour validation et traitement manuel. »

**9. Ce qui reste à l'équipe** : « A valider avec toi par téléphone. je suis dispo jusqu'à midi en semaine. »

**10. Point relais** : « Non pas nécessaire. Un ticket doit être fait à futur blog pour ouvrir une réclamation à mondial relay. »
(« futur blog » : Futurlog.)

**11. Langues** : « L'agent IA doit être capable de comprendre et d'analyser les messages des clientes en français, anglais, espagnol
et italien. Cependant, toutes les réponses doivent être générées en français, quelle que soit la langue utilisée par la cliente, afin
de faciliter le suivi des conversations et des dossiers SAV par notre équipe. C'est possible ? »

**12. Délai pour une erreur de produit** : « 24-48h après réception du colis »

**13. Rétractation d'un colis encore en route** : « En cas de rétractation d'une commande déjà expédiée, la procédure dépend du
transporteur : Mondial Relay : La cliente doit laisser son colis au point relais sans le récupérer afin qu'il nous soit
automatiquement retourné. Autres transporteurs : La cliente peut refuser la livraison ou retourner son colis via notre portail de
retour. Les frais de retour sont à sa charge. Remboursement : Le remboursement sera effectué uniquement après réception du colis dans
notre entrepôt et vérification de son état. Les frais d'expédition initiaux ne sont pas remboursés, le service de livraison ayant
déjà été effectué, sous réserve des dispositions légales applicables. Important : Aucun remboursement automatique via Shopify. Le
traitement doit être effectué par notre équipe. »

**14. Fermetures** (son 15) : « On peut générer les emails même IA meme pendant les congés/ jours fériés / ponts »

**15. Adresse de l'équipe** (son 16) : « On ne répond pas au client seulement via cette adresse email: info@browxprofessionnel.com. »

**16. Formulaire DPD** (son 17) : pas de réponse.

**17. « deux options »** (son 18) : « Je reviens vers toi. Oui, les frais de retour dépendent du pays de livraison : France : 5,99 € ;
Union européenne (hors France) : 7,99 € ; International (hors UE) : 25 €. Ces frais sont à la charge de la cliente et seront déduits
du montant du remboursement. »

## E. Fiche d'appel avec Cindy (point 9, avant midi en semaine)

Ce que ses réponses laissent ouvert, dans l'ordre d'importance. Une réponse courte par point suffit.

1. **Ce qui reste à l'équipe.** La liste du point 9, plus trois cas apparus dans ses réponses : la question sur un produit (son modèle
   6 dit « Notre équipe reviendra vers vous »), le colis perdu (la cliente choisit réexpédition ou remboursement) et la rétractation
   d'un colis déjà expédié. Ces cas restent-ils à l'équipe ?
2. **Colis livré non reçu.** « Futurlog accepte-t-il un ticket "livré non reçu" sans date ni signature, en retrouvant lui-même la
   preuve de livraison auprès du transporteur ? » Même question pour le ticket de réclamation Mondial Relay (point 10).
   - Oui : le ticket part seul (n° de commande, n° de suivi, transporteur, pièces de la cliente) ; ce cas sort de la liste de l'équipe,
     qui garde seulement les réponses de Futurlog (« documents incomplets », point 4).
   - Non : le cas reste à l'équipe, qui saisit date et signature avant l'envoi, en attendant un lecteur du lien de suivi
     (`capacites-sav.md` §3, point 8).
   Pour Mondial Relay, le ticket demande-t-il aussi l'attestation et la pièce d'identité ?
3. **Attestation jointe.** Le modèle « non détention des produits » sert-il à l'erreur de produit (point 3) ou au colis non reçu ?
   Sa signature doit ressembler à celle de la carte d'identité : faut-il alors la pièce d'identité pour une erreur de produit ?
4. **Adresses de l'équipe.** L'équipe répond-elle aux clients depuis d'autres adresses que info@browxprofessionnel.com ? Lesquelles ?
5. **Délai d'erreur de produit.** Phrase à ajouter à l'e-mail : « Merci de nous signaler toute erreur dans les 24 à 48 h suivant la
   réception de votre colis. » Cela vous convient-il ?
6. **Textes manquants.** Colis perdu (réexpédition ou remboursement) et rétractation d'un colis en route : m'envoyez-vous le texte de
   l'e-mail, ou l'équipe répond-elle elle-même ?
7. **Réclamation en cours.** « afin de rester informée de toute évolution » devient-il « afin de suivre toute évolution de la
   livraison » ?
8. **Facture.** Où l'équipe récupère-t-elle la facture PDF d'une commande ?
9. **Lien de suivi.** Le lien des modèles « en route » et « point relais » est-il celui du transporteur, ou celui de l'e-mail
   d'expédition Shopify ?
10. **Week-end.** Le service peut-il aussi envoyer le samedi et le dimanche ?
11. **Formulaire DPD.** La version complète, avec l'adresse de retour.
12. **Demande de précision.** Sur des demandes réelles du 10 au 13 novembre, le service aurait demandé une précision au client deux fois ;
   les deux fois, l'équipe a répondu directement sans rien demander. Préférez-vous que ces demandes vous reviennent, plutôt que de poser
   la question au client ? (mesure en ombre du 2026-11-13, `tasks/todo.md`)

Réglé, sans question : la lecture des pièces par l'IA pour vérifier le dossier et les joindre au ticket Futurlog. C'est une consigne de Brow.X du 2026-11-15, transmise par Simon, qui remplace le point 4 du 2026-11-10.

Pour information, sans question : le service comprend aussi l'allemand (colis GLS vers l'Allemagne) et répond toujours en français
avec vos modèles ; la politique de remboursement s'applique telle que vous l'avez écrite (Simon, 2026-11-10).

## F. Modèles manquants (diagnostic des 64 demandes laissées, 2026-11-16)

Source : diagnostic du 2026-11-16 (`tasks/todo.md`). Sur 64 demandes que le service aurait laissées à l'équipe, 42 devaient l'être ; 7 ne manquent que d'un
texte de Brow.X, 2 d'une règle. Les brouillons ci-dessous reprennent les tournures des modèles reçus le 2026-11-10 (section D) : ce sont des propositions
à corriger par Cindy, jamais envoyées telles quelles. Aucun n'annonce une date, un remboursement ou un geste que Brow.X n'a pas décidé. Rien n'est branché
avant sa réponse ; chaque modèle validé passe d'abord en ombre. Même forme que la section C (un seul e-mail, « je », vouvoiement).

Bonjour Cindy,

En relisant les demandes que le service aurait laissées à l'équipe, la plupart devaient l'être. Pour quelques cas fréquents, il ne lui manque que votre texte. Pour chacun : le problème, ce dont j'ai besoin, et un brouillon que vous pouvez corriger librement.

**1. Produit défectueux**
- Problème : une cliente écrit qu'un produit ne fonctionne pas ou est abîmé. Il n'existe pas de réponse type, donc l'équipe répond à la main à chaque fois.
- Ce que j'ai besoin de savoir : ce texte vous convient-il pour demander les photos avant toute décision ?

```
Bonjour {prenom},

Nous vous remercions pour votre message et sommes sincèrement désolés que le produit reçu dans votre commande n°{numero_commande} ne vous donne pas satisfaction.

Afin que nous puissions examiner votre demande, pourriez-vous, s’il vous plaît, nous transmettre :

Une photo du produit concerné, sur laquelle le défaut est visible ;

Une photo de l’étiquette ou du numéro de lot du produit, s’il est présent ;

Une courte description du problème constaté.

Dès réception de ces éléments, nous reviendrons vers vous dans les meilleurs délais afin de vous proposer une solution adaptée.

Bien cordialement,

L’équipe Brow.X Professionnel
```

**2. Colis non retiré, retourné chez nous**
- Problème : quand un colis n'est pas retiré au point relais, il revient chez vous. Votre règle de remboursement ou de réexpédition est connue de l'équipe, mais pas écrite pour le service.
- Ce que j'ai besoin de savoir : que proposez-vous à la cliente dans ce cas (remboursement hors frais de port, nouvel envoi payant, autre), et avec quelle phrase ? En attendant, ce texte d'attente vous convient-il ?

```
Bonjour {prenom},

Nous vous remercions pour votre message.

Votre commande n°{numero_commande} n’a pas pu être retirée au point relais et nous est retournée par le transporteur. Dès son retour dans nos entrepôts, nous reviendrons vers vous afin de vous proposer une solution.

Bien cordialement,

L’équipe Brow.X Professionnel
```

**3. Accès à une formation achetée**
- Problème : des clientes écrivent qu'elles n'ont pas reçu ou ne trouvent pas l'accès à une formation achetée sur la boutique.
- Ce que j'ai besoin de savoir : comment l'accès est-il envoyé (e-mail automatique, plateforme, lien dans la commande), et quelle phrase l'équipe utilise-t-elle pour le renvoyer ? Je n'ai pas de brouillon : je ne connais pas le parcours.

**4. Questions avant achat**
- Problème : plusieurs demandes sont des questions sur un produit avant de commander (compatibilité, utilisation, différence entre deux produits). Votre réponse « question produit » (reçue le 10/11) fait patienter la cliente, mais la réponse reste à l'équipe.
- Ce que j'ai besoin de savoir : pouvez-vous m'envoyer les réponses aux questions qui reviennent le plus souvent (une ligne chacune) ? Le service ne répondrait seul qu'à une question qui correspond exactement à l'une d'elles, et laisserait toutes les autres à l'équipe.

**5. Demandes de partenariat**
- Problème : des influenceuses et des professionnelles proposent une collaboration. Le service les laisse à l'équipe.
- Ce que j'ai besoin de savoir : voulez-vous une réponse type (par exemple « nous étudions chaque proposition et revenons vers vous si elle correspond à nos projets »), ou préférez-vous que l'équipe réponde toujours elle-même ?

Merci d'avance,
Simon

## G. Décisions de Simon du 2026-11-16 (pour Brow.X, qui en porte la responsabilité)

Source : message de Simon du 2026-11-16, après lecture de l'onglet « Simulé » (62 demandes laissées sur 68). Objectif fixé : le service doit pouvoir
répondre à presque tout, d'abord prouvé en ombre ; l'envoi réel reste coupé tant que la mesure d'ombre n'est pas lue. Ces décisions remplacent les
points encore « à confirmer par Brow.X » des sections A à F et de `docs/routage.md` (questions 37 et 41 comprises).

1. **Réponses types : toutes validées.** T1 à T15 et les brouillons de la section F sont acceptés tels quels. Plus aucun modèle n'est « bloqué en
   attente de confirmation » : ce qui retient un envoi, c'est l'interrupteur général (ombre), pas le modèle.
2. **Signature.** Tous les modèles clients se terminent par « L’équipe Brow.X Professionnel ✨ ».
3. **Pièce d'identité.** Brow.X considère l'e-mail comme le canal sécurisé : l'e-mail B part tel quel.
4. **Pièces jointes.** Le service peut lire les pièces reçues, et il les joint lui-même aux tickets Futurlog (`Attachments`).
5. **Attestations.** Le service envoie les attestations que Brow.X a fournies, y compris le formulaire GLS « colis non reçu » pour une erreur de
   produit, bien qu'il ne convienne pas (la cliente a reçu son colis). L'écart est noté ici et sera signalé à Brow.X ; il ne bloque rien.
   Précision du lot 1 (2026-11-16) : la pièce de T4 est le PDF de non-détention que Brow.X a demandé de joindre le 2026-11-10 (point 3, « Remplacer
   par le modèle en pièce jointe »), pas le formulaire GLS `.docx`, que Brow.X a remplacé et que le service ne sait pas joindre. Écarts notés pour Brow.X
   (`docs/flux-erreur-produit.md` §8) : texte de non-réception pour une erreur de produit, en-tête d'exemple pré-rempli.
6. **RGPD et règlement sur l'IA.** Brow.X a tout signé et en porte la responsabilité ; aucun point de conformité ne retient une fonction.
7. **Questions ouvertes.** Simon : « tranche toutes les questions toi-même mais justifie les décisions ». Chaque arbitrage est écrit, avec sa raison,
   là où la règle vit (`docs/routage.md`, spec du flux).
8. **Exemple donné.** Une cliente qui demande si sa commande est partie, en réponse à l'e-mail de la boutique, doit recevoir la réponse type
   (commande en préparation ou colis en route), pas être laissée à l'équipe pour « autre commande plausible ».

**Arbitrages du lot 6 (2026-11-16, T16 et T18), tranchés au titre du point 7.** Le détail vit dans `docs/routage.md` §3.1 et §5.3.

- **T16 (demande de photos) ne part que pour un dommage visible** sur une commande livrée (état 90, tous les colis), identité prouvée, sans retour ni
  remboursement demandé. Raison : le modèle demande « une photo sur laquelle le défaut est visible » ; pour un défaut d'usage (ne tient pas, ne colle pas),
  l'équipe conseille d'abord. Un retour ou un remboursement demandé est une décision de l'équipe, jamais une demande de photos. Revue du lot 6 : un produit
  seulement « ouvert », un dommage nié (« rien n'est cassé ») ou porté par l'emballage, un défaut d'usage écrit sous toute forme (« ne prend pas », « rien ne
  sort ») restent à l'équipe ; les faits (90, remboursement, retour) sont relus juste avant l'envoi.
- **T17 (colis non retiré) et la formation ne sont pas branchés.** T17 : aucun état Futurlog ne prouve encore le retour du colis à Brow.X ; un colis
  au point relais (70) qui revient reste à l'équipe. Formation : aucun modèle ni flux dédié, la demande reste à l'équipe.
- **T18 (réponse d'attente au partenariat) ne part que sur la catégorie « Partenariat / Collaboration » du formulaire**, comme T15 sur la sienne.
  Raison : reconnaître un partenariat écrit par e-mail exigerait de changer les consignes des deux lectures automatiques, ce qui déplacerait toutes
  les autres lectures sans mesure ; un e-mail de partenariat reste donc à l'équipe tant qu'une évaluation ne l'a pas mesuré. Une offre commerciale
  (distribution, revente, devis, agence) ne reçoit pas T18 : ce n'est pas la proposition à laquelle le modèle répond. Revue du lot 6 : la catégorie seule ne
  suffit pas, le message doit parler d'un partenariat ; une formation, des tarifs, un achat en gros ou une candidature restent à l'équipe.
- **Écart à signaler à Brow.X** : T16 demande « une courte description du problème constaté », que la cliente a souvent déjà donnée dans son premier
  message. Le modèle est gardé tel quel (point 1) ; Brow.X peut retirer cette ligne si elle le souhaite.

Ce qui ne change pas : jamais deux réponses dans un fil, aucune date de livraison promise, aucun texte libre de l'IA envoyé sans clic, faits vérifiés
par le code avant tout envoi (états Shopify et Futurlog, identité), toute règle nouvelle mesurée d'abord en ombre.

## H. Décisions de Simon du 2026-11-17 (cible d'autonomie)

1. **Objectif chiffré** : au moins 90 % de « aurait répondu seul », mesuré sur TOUTES les demandes de l'onglet Simulé, sans retirer du compte les
   demandes laissées à raison.
2. **Autonomie de bout en bout** : le service traite le dossier seul jusqu'à sa clôture, y compris une conversation en plusieurs messages à plusieurs
   jours d'intervalle. Il répond, ouvre et suit les réclamations Futurlog, et fait les bonnes actions pour le traitement du dossier.
3. **Des modèles pour chaque situation, pas de texte généré** : chaque cas a un modèle de réponse. L'IA n'écrit pas la réponse envoyée ; elle peut
   seulement aider à rédiger le brouillon d'un modèle. Dans un flux, l'IA choisit le modèle adapté à chaque étape de la conversation, jusqu'à la
   résolution. Le code vérifie les faits avant tout envoi (inchangé).
4. **Réponses réelles de l'équipe comme source de modèles** : une réponse déjà envoyée par l'équipe peut être enregistrée comme réponse type depuis le
   dossier.
5. **Mesure d'ombre** : le nombre de conversations rejouées par passage est un réglage (`ombre_fils_par_passage`), sans valeur figée dans le code ;
   posé à 70 le 2026-11-17 pour la phase de test.

6. **L'autonomie n'est pas limitée au texte** (précision de Simon, 2026-11-17) : quand une demande ne se règle pas par une réponse seule, l'agent
   fait les opérations nécessaires, dans l'ordre : recherches (commande Shopify, expédition et suivi Futurlog, historique de la conversation),
   appels aux connecteurs et à l'API Futurlog (ouvrir, compléter, relancer une réclamation), puis réponse par modèle à chaque étape. Une demande
   compte comme traitée seule quand toute cette suite d'étapes s'est déroulée sans personne. Les opérations restent une liste fermée exécutée par
   le code, avec ses contrôles ; l'IA choisit l'étape et le modèle, elle n'écrit pas le texte envoyé.
7. **Questions ouvertes par modèle** (Simon, 2026-11-17) : le service peut poser d'autres questions ouvertes que la demande de précision T9. L'IA
   dresse la liste des questions utiles à partir des conversations réelles, en fait des modèles, et ils entrent dans les flux à l'étape où ils
   servent (demande de pièce, d'adresse, de vidéo, choix entre deux issues, relance). Limites gardées : une seule question à la fois, une seule
   relance, aucun menu ni liste numérotée, jamais deux demandes de suite sans réponse, texte de modèle validé avant d'être actif, ombre d'abord.
8. **Modèles écrits à l'avance, jamais au moment de l'envoi** (Simon, 2026-11-17) : l'IA peut rédiger le brouillon d'un modèle, une personne le
   valide, puis il sert tel quel. Au moment de répondre, l'IA trie et choisit parmi les modèles validés ; elle n'écrit rien. Raison donnée par
   Simon : rester une automatisation de réponses validées par un humain, et non un agent qui rédige (obligations d'information du règlement
   européen sur l'IA et RGPD). Point juridique à faire confirmer avant l'ouverture des envois : l'article 50 du règlement sur l'IA (information
   de la personne qui interagit avec un système d'IA) et l'article 22 du RGPD (décision entièrement automatisée) ; non tranché ici.
9. **Le dossier pour Brow.X est tranché par délégation** (Simon, 2026-11-17 au soir) : Claude tranche lui-même les questions de la section I
   (textes des modèles, questions à la cliente, délais de relance, règles de traitement), en s'appuyant sur ce que l'équipe a réellement fait dans
   les conversations, et en justifiant chaque choix. Les modèles sont des e-mails types que l'équipe pourra modifier dans l'application comme elle
   le préfère. But : un service complet et autonome, capable de gérer presque toutes les situations le jour où l'ombre sera levée.
   **Seule exception : le remboursement.** L'action de rembourser dans Shopify attend le feu vert d'une personne de l'équipe. Tout le reste peut
   être automatisé. Une fois l'ombre levée et l'écriture permise, un rapport quotidien dit tout ce que le service a fait dans la journée.
   Ce point remplace, pour les textes, l'exigence « validé par Brow.X avant d'être actif » de H7 et H8 : un texte tranché par délégation est actif
   en ombre, et reste modifiable par l'équipe. Les envois restent coupés tant que Simon ne les ouvre pas.
10. **Valeurs à renseigner et attente Futurlog** (Simon, 2026-11-17, 20 h 50). (a) Les décisions se prennent sur ce que la boîte e-mail montre :
    réponses de l'équipe, brouillons, modèles, pièces jointes et documents types déjà utilisés. (b) Quand une information manque (un prix, une
    zone, un délai, une adresse), le modèle est écrit quand même, avec une valeur à renseigner à l'endroit voulu ; l'équipe ouvre le modèle dans
    l'application et remplace cette valeur. Dès que c'est fait, le modèle fonctionne, sans autre intervention. (c) Aucun délai de relance vers
    Futurlog : Futurlog répond toujours ; le service attend et suit les dossiers en attente, c'est tout.
    Lecture de Claude, à infirmer si besoin : tant qu'une valeur n'est pas renseignée, le modèle n'est jamais envoyé à une cliente (un e-mail
    avec un trou ne part pas) ; la demande est comptée en ombre comme « modèle prêt, valeur à renseigner » et l'application liste les modèles
    incomplets. Le point (c) remplace les relances F3 à échéance pour les réclamations Futurlog ; les dossiers en attente restent visibles avec
    leur ancienneté, sans relance automatique.
11. **L'équipe modifie tous les modèles** (Simon, 2026-11-17, 22 h) : une personne de l'équipe peut enregistrer le texte d'un modèle même quand
    son sujet répond seul. L'arbitrage U7 (administration seule dans ce cas) est levé. L'enregistrement vaut validation du texte (auteur et date
    gardés, journal, retour possible à la version précédente).

Conséquences à construire (suivi : `tasks/todo.md`) : un déroulé d'étapes par type de dossier (recherche, action, réponse, attente, relance, clôture), états de conversation suivis entre deux messages, catalogue de modèles complété à partir des
réponses réelles, choix du modèle par l'IA à chaque étape avec vérification des faits par le code, validation humaine avant F2 et F3 levée en ombre,
simulation de la suite d'un dossier (réponse de Futurlog, relance, solution finale). Tout reste en ombre jusqu'à mesure.

## Lot 12 (2026-11-17, brouillons à valider par Brow.X, aucune décision H modifiée)

Quatre modèles ajoutés en ombre, textes de brouillon : `client-delai-livraison` (T19), `client-info-douane` (T20), `client-boutique-physique` (T21), `client-commande-sur-le-site` (T22). À confirmer par Brow.X :

- T20 : la formulation sur les frais de douane hors Union européenne, contre les conditions générales de vente et la liste des pays concernés.
- T21 : qu'il n'existe aucun point de vente ni retrait sur place.
- T22 : la phrase « nous ne distribuons pas de produits gratuits » et l'orientation vers la commande sur le site.
- T19 : qu'aucune date ne soit annoncée (le texte renvoie au lien de suivi).

Tant que Brow.X n'a pas validé, les modèles restent en ombre ; aucun réglage d'envoi n'est ouvert. Ils sont en plus fermés au routeur (`MESSAGES_BLOQUES`) : ouvrir « Suivi de colis » ou « Question produit » pour T11 ou T15 n'envoie pas T19 à T22. Le texte de T20 dit « hors Union européenne » (et non « en dehors de l'Union européenne ») pour passer le filet d'anonymisation : à trancher. Trou antérieur au lot, à décider : T11 répond encore à une demande de remboursement.

### H12. Décision de Simon du 2026-11-19 : valeurs remplies par délégation, écritures, base de connaissance, réponses générées

Verbatim (extraits) : « tu mets réellement quelque chose qui permettrait de gagner les dossiers […] ensuite ils personnaliseront » ; « tu dois traiter les dossiers annulation/renvoi/modification d'adresse toi même, à la rigueur tu fais ressortir les réponses déjà préparées et le travail déjà fait dans l'app avec une notification pour demander une confirmation avant l'envoi » ; « faire les changements demandés toi même si nécessaire quand c'est encore possible, envoyer les bons tickets, les suivre et répondre au client en suivant le dossier jusqu'à la bonne résolution en autonomie de bout en bout » ; « tu as normalement accès à toutes les fiches produit Shopify donc tu devrais être capable de répondre à ces questions et j'active les recherches internet de l'agent IA […] pour qu'il soit capable d'enrichir et construire sa propre base et tout ce qu'il enregistre sera ensuite modifiable/personnalisable (sa mémoire) par l'équipe » ; « les recherches sont faites pour créer la base de connaissance, pas une fois que le client pose une question, ou alors la question sert à enrichir la base » ; « pas grave si ce n'est pas un modèle de réponse pour les informations comme celles-ci mais construire des modèles de réponse quand c'est possible, ou permettre d'enregistrer ces réponses créées comme modèle et de générer une réponse avec l'IA puis de pouvoir l'enregistrer comme modèle » ; « quand tout ça est fait, lève les gardes par la mesure et juge toi même l'ombre par rapport aux réponses réelles ».

Ce que cela change :

- a. **Valeurs** (amende H10) : les valeurs à renseigner sont remplies par délégation avec la meilleure valeur connue (fiches Shopify, zones de livraison Shopify, réponses passées de la boîte). Chaque valeur ainsi posée est marquée « proposée, à vérifier par l'équipe » et reste modifiable. Une valeur qu'aucune source ne donne reste vide et le modèle ne part pas.
- b. **Écritures** : annulation, renvoi et modification d'adresse sont construites (Shopify et Futurlog), avec vérification des faits avant chaque geste (encore possible ou non). Ma lecture, à infirmer : tant qu'un geste n'est pas mesuré, il est préparé puis attend la confirmation d'une personne dans l'application (notification) ; le remboursement garde son feu vert (H9).
- c. **Base de connaissance** : construite à l'avance depuis les fiches produit Shopify et des recherches web, enregistrée dans l'application, modifiable par l'équipe. Une question sans réponse dans la base l'enrichit ; la recherche n'est jamais faite au fil de la réponse à une cliente.
  Précision de Simon le même jour (« oui c'est ça ») : quand il manque une information pour répondre, le service enregistre la question, fait la recherche et enregistre la réponse dans la base ; la base est utilisée par défaut ; tout ce qui est mémorisé est visible dans l'application, avec ce qui a été ajouté au fil du temps, et l'équipe peut ajouter, préciser ou modifier chaque entrée. Les lectures a à e ci-dessus sont confirmées.
- d. **Réponses générées** (amende « aucun texte généré par l'IA envoyé sans le clic d'un membre de l'équipe » pour ce seul cas) : pour une question d'information couverte par la base, l'IA peut rédiger la réponse à partir de la base seule. Ma lecture, à infirmer : ces réponses passent d'abord en ombre, puis par confirmation dans l'application, et ne partent seules qu'après mesure ; santé, allergie et litige restent à l'équipe. Toute réponse (de l'équipe ou générée) peut être enregistrée comme modèle.
- e. **Gardes** : levées une à une par la mesure, l'ombre étant jugée contre les réponses réelles de l'équipe ; chaque levée est inscrite dans `docs/decisions-delegation.md` avec ses chiffres.

Précisions de Simon du 2026-11-19 au soir : « pas nécessairement besoin de confirmation, ça dépend de l'option et configuration souhaitée » ; « il faudra améliorer d'un point de vue UI/UX le panneau qui permet de gérer tous les réglages pour que ce soit lisible, clair, facile à comprendre, bien organisé et structuré ».

- f. **Mode par geste** (remplace ma lecture du point b) : chaque geste (annulation, renvoi, modification d'adresse, réponse tirée de la base) a un réglage à trois positions : coupé, préparé puis confirmé par une personne, automatique. La position est choisie dans l'application. Le remboursement n'a pas de position automatique (H9).
- h. **Boîte Gmail comme source de la base** (Simon, même nuit : « analyse aussi les réponses gmail aux questions produits / ingère l'information dans la boîte mail en plus des fiches shopify ») : les réponses passées de l'équipe aux questions produit alimentent la base de connaissance, origine « réponse de l'équipe », état « à vérifier ». Seul le fait produit est gardé, jamais une donnée personnelle ni le texte de la cliente.
- g. **Panneau des réglages** : refonte de la page Réglages (organisation par thème, une phrase claire par réglage, état lisible d'un coup d'œil, ce qui part réellement mis en évidence).
- i. **H13 (Simon, 2026-11-20) : plus aucune fermeture en dur.** Remboursement validé par une personne par défaut, annulation préparée puis confirmée,
  le reste coupé ; l'automatique fonctionne sans verrou caché. Les preuves du premier appel sont des réglages d'administration posés par Simon seul ;
  la position automatique et les plafonds d'argent sont réservés à l'administration, journalisés, avec un panneau qui nomme l'effet. Fait (lots R, X
  et A) : chaque carte de Réglages dit ce qui part réellement ; « Automatique » est proposé pour l'annulation et le remboursement, pas encore pour
  l'adresse, le renvoi ni la réponse tirée de la base (`docs/decisions-delegation.md`, H13).

## I. Dossier pour Brow.X : ce qu'il faut pour que le service traite seul (2026-11-17)

**Réglé, à ne plus envoyer (H9, 2026-11-17 au soir).** Les 28 questions de cette section ont été tranchées par délégation : décisions,
modèles et valeurs à renseigner dans `docs/decisions-delegation.md`. Les e-mails ci-dessous restent comme trace ; aucun ne part chez Brow.X.
Ce qui manque encore est une valeur à renseigner (H10) : celles du texte se saisissent dans l'application (page Réponses types) ; les
valeurs de condition et les pièces jointes ne s'y saisissent pas encore (tranche 6) ; les chiffres qui suivent sont remplacés
par le tableau de `docs/plan-autonomie-90.md`.

Source : `docs/plan-autonomie-90.md` (lots 2 à 5), diagnostic des modèles du 2026-11-17, textes des gabarits `templates/client-delai-livraison.fr.md`, `client-info-douane.fr.md`, `client-boutique-physique.fr.md`, `client-commande-sur-le-site.fr.md` et des brouillons du lot 12. Forme demandée par Cindy (2026-10-29) : une seule question à la fois, phrases courtes, aucun détail technique. Chaque e-mail ci-dessous est donc court, autonome et prêt à copier ; ils partent l'un après l'autre, dans l'ordre. Rien n'est envoyé : ce sont des brouillons pour Simon.

**Pour Simon (à ne pas transmettre).** 28 e-mails, 28 questions. Chaque question appelle une réponse courte : oui ou non, un nombre, un texte corrigé ou un tableau rempli. L'ordre suit ce que le plan a vérifié : la boutique, la douane et l'obtention des produits d'abord ; le délai de livraison ne rapporte rien sur le corpus, il passe en dernier de la série 1. Les textes viennent des gabarits et de `modeles.json` (hors dépôt : `~/.claude/handoffs/browx-sav-20261117/lot12/modeles.json`), aux variables près : `{prenom}`, `{numero_commande}` et `{lien_suivi}` deviennent [Prénom], [Numéro] et [Lien de suivi], la convention des modèles de Brow.X (section D) ; les variables des tableaux (pays, formation, produit, organisme) prennent un nom français entre crochets. Un écart de mot : le texte de douane (e-mail 2) suit le gabarit (« hors Union européenne »), pas `modeles.json` (« en dehors de l’Union européenne ») ; voir la section Lot 12, qui laisse la formulation à trancher. Chaque e-mail dit aussi ce que le service fait en attendant : il laisse la demande à l'équipe. Les e-mails 1, 6, 14, 19 et 28, premiers de leur série, rappellent en une phrase que rien ne part chez les clientes tant que Brow.X n'a pas validé. Les chiffres, en dossiers entiers sur 81, viennent de `docs/plan-autonomie-90.md` (tableau « Chiffres » et section « Gain recalculé après le lot 12 ») ; là où la source n'en donne pas, je n'en donne pas.

| Série | E-mails | Ce que la série débloque (dossiers sur 81) |
| --- | --- | --- |
| 1. Quatre textes prêts | 1 à 5 | 2 dossiers entiers, 3 avec le témoin conditionnel (bornes hautes, un seul dossier chacun : boutique, douane, obtention des produits). Le texte de délai (5) ne rapporte rien sur le corpus mais couvre une situation fréquente. Le texte de douane demande deux e-mails : sa formulation (2), puis la liste des pays (3). Les réponses closent aussi la question 8 de la conception du moteur (porte de validation des quatre modèles) |
| 2. Questions à la cliente | 6 à 13 | Aucun chiffre vérifié : ces textes servent aux conversations en plusieurs messages, dont le moteur ne donne aucun gain seul (tableau « Chiffres », ligne « moteur de conversation »). Les e-mails 7 et 8 donnent le texte puis le délai de la relance unique. Les e-mails 9 à 13 ne serviront qu'après une autre décision (voir « À savoir ») : ils sont placés après les trois autres |
| 3. Tableaux et textes de l'équipe | 14 à 18 | +3 pour l'ensemble des tables, à condition qu'elles soient fournies et datées (tableau « Chiffres », ligne « tables de référence ») ; le plan ne détaille pas le gain par tableau. Les e-mails 14, 15 et 18 sont des tableaux, le 16 un texte à compléter, le 17 un texte à valider. Le 18 n'a pas encore de texte : il sera rédigé à partir du tableau reçu |
| 4. Règles à décider | 19 à 27 | +2 vérifiés (tableau « Chiffres », ligne « décisions de Brow.X »). Le remboursement touche 7 dossiers sur 81 (section « Décisions qui ne sont pas les miennes »), mais le gain n'est pas établi. Aucun e-mail ne propose de règle ; « 0 » est une réponse valable aux e-mails 19 et 20. L'e-mail 22 (dossier sans photo du carton) concerne 1 dossier : il est facultatif |
| 5. Délai sans nouvelle de Futurlog | 28 | Aucun chiffre. Sans ce nombre, le service ne sait pas quand rendre une réclamation à l'équipe |

Aucun total n'est donné : la borne de 9 dossiers à plusieurs étapes n'est pas vérifiée (tableau « Chiffres », dernière ligne) et les 90 % ne se lisent pas sur ce corpus (paragraphe « Conséquence »).

À savoir avant d'envoyer :
- Ce dossier remplace l'e-mail de la section F pour les points 2 (colis non retiré, e-mail 26) et 3 (accès à une formation, e-mail 15) : ne pas envoyer la section F telle quelle. Si elle est déjà partie, dire en tête des e-mails 15 et 26 que c'est un rappel. Le texte d'attente du point F.2 existe (`templates/client-colis-non-retire.fr.md`, validé par la décision G1) mais n'est pas branché, faute de fait lu prouvant le retour du colis : l'e-mail 26 n'en parle donc pas.
- Même validés, cinq textes de la série 2 (e-mails 9 à 13) ne serviront qu'après une autre décision : quatre de Simon, que ce dossier ne demande pas à Brow.X (9 à 12), une de Brow.X, demandée plus loin (13). 9 : l'accusé de réception exige la levée de la validation humaine des demandes de ticket (colis livré non reçu et erreur de produit, aujourd'hui en ombre), décision de Simon. 10 : le fil est déjà repris par l'équipe quand la question serait posée, la reprise d'un tel fil est une décision de Simon. 11 : un colis livré non reçu est resté à l'équipe au point 9 de la section C, valider le texte ne rouvre pas ce cas, décision de Simon. 12 : un défaut d'usage est réservé à l'équipe (`docs/capacites-sav.md`, ligne « Produit défectueux »), décision de Simon, non demandée par ce dossier. 13 : la règle de l'e-mail 27 (changement d'adresse ou de point relais), décision de Brow.X. Chacun de ces cinq e-mails le dit à Cindy en une ligne.
- Aucune règle n'est proposée à la place de Brow.X. Quand elle n'existe pas, l'e-mail la demande et dit que la demande reste à l'équipe. L'e-mail 19 (remboursement) part de la réponse reçue le 2026-11-10 (section D, point 8), l'e-mail 28 (délais de réclamation) du point 7. Les e-mails 21 à 24 partent de réponses réelles de l'équipe, lues dans le corpus anonymisé : renvoi à ses frais d'un article manquant, photo des produits ou de la boîte, douane suisse. L'e-mail 24 pose la question restée ouverte dans les dossiers où la cliente refuse de repayer la douane sur un renvoi.
- Les e-mails 14, 15 et 16 montrent un texte dont la validation n'est pas encore demandée : pour les 14 et 15, la validation vient dans un second échange, après le tableau (texte rempli renvoyé à Cindy pour accord, décision H7 : texte validé avant d'être actif). L'e-mail 16 demande le texte complet, nom et lien écrits en dur : ce sera aussi la validation. Pour le 15, le tableau d'équipe remplace la lecture Shopify prévue au départ (métachamp de formation) ; le 18 n'est utilisé par aucun modèle aujourd'hui, la donnée est absente du corpus.
- Retour en stock (e-mail 17) : le texte PRODUIT_INDISPONIBLE existe déjà (réponse de l'équipe, aucune date, une seule variable, le nom du produit, que le code ne sait pas encore lire dans Shopify). Le tableau de date de retour et de produit de remplacement n'est pas demandé : annoncer une date de retour est un délai promis, que le modèle écarte ; le produit de remplacement est une règle, à reprendre au tour suivant.
- Écarté de ce dossier, à reprendre au tour suivant : les textes qui supposent une règle encore absente (conformité réglementaire, suivi technique, demande d'informations de partenariat, mauvais produit à garder ou à renvoyer (choix fermé proposé à la cliente : à décider d'abord par Simon, garde-fou « aucune question fermée »), point relais « trop tard » ou « non modifiable », colis relais retourné après duplication de commande, confirmation d'annulation avec remboursement), les modèles non demandés pour ce dossier (conseil produit et fiches de conseil, vidéos de protocole, nom du transporteur, délai de réclamation) et les onze modèles retirés (règle écrite, date ferme ou langue). Règles qui relèvent de Brow.X et de Simon, non demandées ici : facture de complément, code promo, duplication de commande (5 dossiers, section « Décisions qui ne sont pas les miennes »). Le détail est dans `modeles.json`.
- Réponses attendues et décisions qu'elles ferment : l'e-mail 8 donne le délai avant relance d'une demande de documents (il ferme la question 9 de la conception du moteur pour les documents seulement) et l'e-mail 28 le délai avant de rendre une réclamation (question 10).

### Série 1 · Valider les quatre textes déjà prêts

#### E-mail 1 · Boutique physique

Objet : Boutique physique

Bonjour Cindy,

Rien ne part chez vos clientes tant que vous n'avez pas validé. Je prépare le service client automatique. Un premier texte est prêt, écrit à partir de la réponse de votre équipe.

- Problème : des personnes demandent s'il existe une boutique ou un retrait sur place.
- Ce que j'ai besoin de savoir : ce texte, qui dit que vous n'avez ni boutique ni retrait sur place, est-il exact ? Oui, non, ou le texte corrigé.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

```
Bonjour [Prénom],

Merci pour votre message et l’intérêt que vous portez à nos produits.

Nous n’avons pas de boutique physique et ne proposons pas le retrait des commandes sur place. L’ensemble de notre gamme est disponible directement sur notre e-shop.

N’hésitez pas si vous avez la moindre question lors de votre commande.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 2 · Frais de douane : le texte

Objet : Frais de douane : le texte

Bonjour Cindy,

Voici un deuxième texte prêt.

- Problème : des clientes hors Union européenne demandent s'il y a des frais de douane. Votre équipe a répondu ainsi pour la Suisse. J'ai écrit « hors Union européenne » pour que le texte serve aussi à d'autres pays.
- Ce que j'ai besoin de savoir : ce texte est-il conforme à vos conditions générales de vente ? Oui, non, ou le texte corrigé.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

```
Bonjour [Prénom],

Merci pour votre message.

Pour une livraison hors Union européenne, des frais de douane peuvent être à régler si votre colis fait l’objet d’un contrôle douanier lors de son arrivée. Ce n’est pas automatique, mais il est possible que votre colis soit contrôlé.

Nous restons à votre disposition si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 3 · Frais de douane : les pays

Objet : Frais de douane : les pays

Bonjour Cindy,

Une suite à l'e-mail précédent.

- Problème : pour l'instant, le service n'enverrait ce texte qu'aux questions sur la Suisse. Je ne connais pas les autres pays concernés.
- Ce que j'ai besoin de savoir : pour quels autres pays hors Union européenne ce même texte est-il valable ? Une liste de pays suffit, ou « aucun autre ».
- En attendant votre réponse : le service laisse à l'équipe toute question sur un autre pays.

Merci d'avance,
Simon

#### E-mail 4 · Obtenir les produits et les kits

Objet : Obtenir les produits et les kits

Bonjour Cindy,

Voici un troisième texte prêt.

- Problème : des personnes demandent comment obtenir les produits ou les kits, comme s'ils étaient offerts. Le texte renvoie vers la commande sur le site.
- Ce que j'ai besoin de savoir : la phrase « Nous ne distribuons pas de produits gratuits » est celle de votre équipe. Ce texte, avec cette phrase, vous convient-il ? Oui, non, ou le texte corrigé.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

```
Bonjour [Prénom],

Nous vous remercions pour votre intérêt pour nos produits.

Pour obtenir nos produits et nos kits, il est nécessaire de passer commande directement sur notre site internet. Nous ne distribuons pas de produits gratuits.

N’hésitez pas à visiter notre boutique en ligne pour effectuer votre commande et découvrir l’ensemble de nos gammes.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 5 · Délai de livraison

Objet : Délai de livraison

Bonjour Cindy,

Voici un quatrième texte prêt, écrit à partir de la réponse de votre équipe.

- Problème : des clientes demandent quand leur colis arrivera. Le texte ci-dessous ne donne aucune date : il renvoie vers le lien de suivi du transporteur.
- Ce que j'ai besoin de savoir : ce texte, qui ne donne aucune date, vous convient-il ? Oui, non, ou le texte corrigé.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

```
Bonjour [Prénom],

Nous comprenons votre attente.

Votre commande n° [Numéro] a bien été remise au transporteur et elle est actuellement en cours d’acheminement. Nous passons par des sociétés de transport indépendantes et n’avons malheureusement aucun pouvoir sur leurs délais de livraison.

Si une date estimée est affichée sur le suivi, elle est donnée par le transporteur à titre indicatif. Vous pouvez suivre l’avancement de votre colis à tout moment ici : [Lien de suivi].

Nous vous remercions pour votre patience et votre confiance.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

### Série 2 · Les questions que le service pourrait poser à une cliente

#### E-mail 6 · Numéro de commande introuvable

Objet : Numéro de commande introuvable

Bonjour Cindy,

Rien ne part chez vos clientes tant que vous n'avez pas validé. Je passe aux questions que le service pourrait poser à une cliente. Chaque texte est écrit à partir d'une réponse réelle de votre équipe.

- Problème : une cliente cite un numéro de commande que le service ne retrouve pas. Le texte ne dit pas qu'elle se trompe : il lui demande le numéro qui figure dans son e-mail de confirmation.
- Ce que j'ai besoin de savoir : ce texte vous convient-il pour cette situation ? Oui, non, ou le texte corrigé.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

```
Bonjour [Prénom],

Merci pour votre message.

Nous ne retrouvons pas de commande portant le numéro indiqué. Pourriez-vous nous transmettre le numéro qui figure dans l’e-mail de confirmation de votre commande ?

Merci pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 7 · Rappel quand les documents n'arrivent pas

Objet : Rappel quand les documents n'arrivent pas

Bonjour Cindy,

Voici le texte suivant.

- Problème : après une demande de documents, une cliente ne répond pas. Le service enverrait ce rappel une seule fois, sans le répéter.
- Ce que j'ai besoin de savoir : ce texte vous convient-il ? Oui, non, ou le texte corrigé.
- En attendant votre réponse : le service ne relance pas, la demande reste à l'équipe.

```
Bonjour [Prénom],

Merci de bien vouloir nous transmettre les documents demandés afin que nous puissions donner suite à votre dossier.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 8 · Rappel : combien de jours avant de relancer

Objet : Rappel : combien de jours avant de relancer

Bonjour Cindy,

Une suite à l'e-mail précédent.

- Problème : le service doit savoir quand envoyer ce rappel.
- Ce que j'ai besoin de savoir : au bout de combien de jours ouvrés sans réponse de la cliente faut-il lui envoyer le rappel ? Un nombre.
- En attendant votre réponse : le service ne relance pas, la demande reste à l'équipe.

Merci d'avance,
Simon

#### E-mail 9 · Accusé de réception des documents

Objet : Accusé de réception des documents

Bonjour Cindy,

Voici le texte suivant.

- Problème : une cliente vient d'envoyer les documents demandés pour sa réclamation. Le service lui confirme qu'ils sont transmis au service logistique, sans rien promettre d'autre.
- Ce que j'ai besoin de savoir : ce texte vous convient-il ? Oui, non, ou le texte corrigé.
- En attendant : même avec votre accord, ce texte ne servira qu'après une autre décision. D'ici là, la demande reste à l'équipe.

```
Bonjour [Prénom],

Merci pour ces informations.

Nous allons les transmettre à notre service logistique afin de compléter votre dossier de réclamation auprès du transporteur.

Nous vous remercions pour votre patience et ne manquerons pas de revenir vers vous dès que nous aurons un retour de leur part.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 10 · Mauvais produit : photo du code-barres

Objet : Mauvais produit : photo du code-barres

Bonjour Cindy,

Voici le texte suivant.

- Problème : une cliente signale avoir reçu un mauvais produit et joint déjà une photo. Votre équipe lui demande aussi la photo du code-barres.
- Ce que j'ai besoin de savoir : ce texte vous convient-il pour cette situation ? Oui, non, ou le texte corrigé.
- En attendant : même avec votre accord, ce texte ne servira qu'après une autre décision. D'ici là, la demande reste à l'équipe.

```
Bonjour [Prénom],

Merci pour la photo.

Pourriez-vous également nous envoyer une photo du code-barres situé à l’arrière du produit reçu, s’il vous plaît ?

Merci d’avance.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 11 · Colis reçu par erreur : demande de photo

Objet : Colis reçu par erreur : demande de photo

Bonjour Cindy,

Voici le texte suivant.

- Problème : une cliente écrit qu'elle a reçu un colis qui n'est pas le sien. Votre équipe lui demande une photo du colis.
- Ce que j'ai besoin de savoir : ce texte vous convient-il pour cette situation ? Oui, non, ou le texte corrigé.
- En attendant : même avec votre accord, ce texte ne servira qu'après une autre décision. D'ici là, la demande reste à l'équipe.

```
Bonjour [Prénom],

Merci pour votre message, et nous sommes désolés pour ce désagrément.

Afin de pouvoir étudier votre réclamation, pourriez-vous nous transmettre une photo du colis reçu par erreur, sans son étiquette, ou son numéro de suivi si vous l’avez ?

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 12 · Produit qui ne fonctionne pas : demande de vidéo

Objet : Produit qui ne fonctionne pas : demande de vidéo

Bonjour Cindy,

Voici le texte suivant.

- Problème : une cliente écrit qu'un produit ne fonctionne pas, un premier conseil lui a déjà été donné, et elle dit que le problème continue. Votre équipe lui demande une courte vidéo.
- Ce que j'ai besoin de savoir : ce texte vous convient-il pour cette situation ? Oui, non, ou le texte corrigé.
- En attendant : même avec votre accord, ce texte ne servira qu'après une autre décision. D'ici là, la demande reste à l'équipe.

```
Bonjour [Prénom],

Nous avons bien pris en compte votre retour.

Afin de pouvoir examiner votre réclamation, pourriez-vous s’il vous plaît nous envoyer une courte vidéo montrant le dysfonctionnement du produit concerné ?

Nous vous remercions par avance pour votre aide et votre confiance, et restons à votre disposition.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 13 · Changement d'adresse ou de point relais : demande d'information

Objet : Changement d'adresse ou de point relais : demande d'information

Bonjour Cindy,

Voici le dernier texte de cette série.

- Problème : une cliente demande de changer l'adresse ou le point relais d'une commande déjà en cours de traitement. Votre équipe lui demande l'adresse complète ou une capture d'écran du point relais.
- Ce que j'ai besoin de savoir : ce texte vous convient-il pour cette situation ? Oui, non, ou le texte corrigé.
- En attendant : même avec votre accord, ce texte ne servira qu'après votre règle sur l'adresse et le point relais, demandée plus loin. D'ici là, la demande reste à l'équipe.

```
Bonjour [Prénom],

Merci pour votre message.

Votre commande étant déjà en cours de traitement, merci de nous transmettre l’adresse complète de livraison souhaitée (ou le point relais souhaité, en capture d’écran). Nous pourrons ainsi vérifier s’il est encore possible de modifier le lieu de livraison.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

### Série 3 · Les informations que l'équipe a en tête

#### E-mail 14 · Livraison par pays : frais et délais

Objet : Livraison par pays : frais et délais

Bonjour Cindy,

Rien ne part chez vos clientes tant que vous n'avez pas validé. Je passe aux informations que votre équipe a en tête et que le service ne peut lire nulle part. Chaque e-mail contient un petit tableau à remplir ou un texte à valider.

- Problème : des clientes demandent si vous livrez dans leur pays, pour quel prix et en combien de temps. Le service ne dirait que ce qui est écrit dans votre tableau, avec le texte ci-dessous. Un pays absent du tableau reste à l'équipe.
- Ce que j'ai besoin de savoir : pouvez-vous remplir ce tableau, une ligne par pays ou territoire où vous livrez ? Écrivez le pays comme dans la phrase : en Suisse, au Canada. Une fois le tableau reçu, je vous renverrai ce texte rempli avec vos informations, pour votre accord.
- En attendant votre réponse : le service laisse ces demandes à l'équipe.

```
Bonjour [Prénom],

Merci pour votre message.

Oui, nous livrons [Pays]. Les frais de livraison sont de [Frais de livraison] et le délai de livraison estimé est de [Délai].

Nous restons à votre disposition si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

| Pays | Frais de livraison | Délai estimé |
| --- | --- | --- |
|   |   |   |
|   |   |   |
|   |   |   |

Date de mise à jour du tableau : 

Merci d'avance,
Simon

#### E-mail 15 · Accès à une formation achetée

Objet : Accès à une formation achetée

Bonjour Cindy,

Voici le tableau suivant.

- Problème : des clientes écrivent qu'elles ne trouvent pas l'accès à une formation achetée sur la boutique. Le service ne peut lire ni le nom de la formation ni son lien. Il ne l'enverrait qu'à la personne qui a passé la commande.
- Ce que j'ai besoin de savoir : pouvez-vous remplir ce tableau, une ligne par formation en ligne ? Dans la dernière colonne, répondez oui ou non. Une fois le tableau reçu, je vous renverrai ce texte rempli avec vos informations, pour votre accord.
- En attendant votre réponse : le service laisse ces demandes à l'équipe.

```
Bonjour [Prénom],

Merci d’avoir contacté Brow.X Professionnel.

Voici le lien pour accéder à votre formation [Nom de la formation] : [Lien d’accès]

N’hésitez pas à nous contacter si vous avez la moindre question.

L’équipe Brow.X Professionnel ✨
```

| Nom de la formation | Lien d'accès | Même lien pour toutes les clientes ? (oui ou non) |
| --- | --- | --- |
|   |   |   |
|   |   |   |
|   |   |   |

Date de mise à jour du tableau : 

Merci d'avance,
Simon

#### E-mail 16 · Organisme de formation

Objet : Organisme de formation

Bonjour Cindy,

Voici un texte à compléter.

- Problème : des personnes demandent comment commander et comment se former. Votre équipe les renvoie vers un organisme de formation. Je n'ai ni son nom ni son lien.
- Ce que j'ai besoin de savoir : quel est le nom de l'organisme, et son lien ? Vous pouvez me renvoyer le texte ci-dessous avec les deux écrits à la place des crochets : ce sera aussi votre accord sur le texte.
- En attendant votre réponse : le service laisse ces demandes à l'équipe.

```
Bonjour [Prénom],

Nous vous remercions pour votre message.

Vous pouvez commander directement l’ensemble de nos produits sur notre site internet. Concernant la formation, vous pouvez suivre les formations dispensées par [Organisme] : [Lien]

N’hésitez pas à nous contacter si vous avez d’autres questions.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 17 · Retour en stock d'un produit

Objet : Retour en stock d'un produit

Bonjour Cindy,

Voici un texte à valider.

- Problème : des clientes demandent quand un produit en rupture sera de nouveau disponible. Le texte ci-dessous ne donne aucune date. Il renvoie vers l'alerte de retour en stock de la fiche du produit.
- Ce que j'ai besoin de savoir : ce texte, qui dit qu'une alerte peut être configurée sur la fiche du produit, vous convient-il ? Oui, non, ou le texte corrigé.
- En attendant votre réponse : le service laisse ces demandes à l'équipe.

```
Bonjour [Prénom],

Merci pour votre intérêt pour nos produits.

Le produit [Nom du produit] est actuellement en rupture de stock, mais nous faisons notre possible pour le rendre de nouveau disponible sur le site dans les plus brefs délais.

En attendant, vous pouvez configurer une alerte directement sur la fiche du produit sur notre site web. Vous recevrez ainsi une notification automatique dès son retour en stock.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 18 · Contenu des kits et des packs

Objet : Contenu des kits et des packs

Bonjour Cindy,

Voici le dernier tableau.

- Problème : des clientes demandent ce que contient un kit ou un pack. Le service ne peut pas le lire. Je ne vous demande pas les ingrédients : toute question d'allergie ou de santé reste à l'équipe.
- Ce que j'ai besoin de savoir : pouvez-vous remplir ce tableau, une ligne par kit ou par pack ? Je vous proposerai ensuite un texte à valider.
- En attendant votre réponse : le service laisse ces demandes à l'équipe.

| Kit ou pack | Produits qu'il contient | Produits à ajouter séparément |
| --- | --- | --- |
|   |   |   |
|   |   |   |
|   |   |   |

Date de mise à jour du tableau : 

Merci d'avance,
Simon

### Série 4 · Les règles à décider

#### E-mail 19 · Remboursement par le service

Objet : Remboursement par le service

Bonjour Cindy,

Rien ne part chez vos clientes tant que vous n'avez pas validé. Je passe aux règles que seule votre équipe peut décider. Une règle par e-mail. Je ne propose aucune règle : quand vous n'en avez pas, dites-le moi.

- Problème : vous m'avez demandé qu'aucun remboursement ne soit automatique. Toute demande de remboursement va donc à votre équipe.
- Ce que j'ai besoin de savoir : jusqu'à quel montant, en euros, le service pourrait-il rembourser une cliente sans vous demander ? Un nombre. Répondez 0 si le service ne doit jamais rembourser.
- En attendant votre réponse : le service ne rembourse rien, toute demande de remboursement reste à l'équipe.

Merci d'avance,
Simon

#### E-mail 20 · Geste commercial

Objet : Geste commercial

Bonjour Cindy,

Voici la règle suivante.

- Problème : quand une cliente a eu un souci, il arrive que votre équipe fasse un geste commercial. Je n'ai aucune règle écrite à ce sujet.
- Ce que j'ai besoin de savoir : jusqu'à quelle valeur, en euros, le service peut-il proposer un geste commercial à une cliente sans vous demander ? Un nombre. Répondez 0 si le service ne doit jamais en proposer.
- En attendant votre réponse : le service ne propose aucun geste, la demande reste à l'équipe.

Merci d'avance,
Simon

#### E-mail 21 · Renvoi gratuit

Objet : Renvoi gratuit

Bonjour Cindy,

Voici la règle suivante.

- Problème : dans une réponse récente, votre équipe a renvoyé un article manquant entièrement à ses frais. Je ne sais pas si c'est votre règle à chaque fois.
- Ce que j'ai besoin de savoir : quand l'erreur vient de vous (article manquant ou mauvais produit), le renvoi est-il toujours gratuit pour la cliente ? Oui ou non.
- En attendant votre réponse : le service ne promet aucun renvoi, la demande reste à l'équipe.

Merci d'avance,
Simon

#### E-mail 22 · Dossier sans photo du carton

Objet : Dossier sans photo du carton

Bonjour Cindy,

Voici la règle suivante.

- Problème : une cliente écrit qu'elle a jeté le carton. Elle ne peut plus envoyer la photo du colis. Vos réponses diffèrent : une fois, votre équipe a accepté la photo des produits reçus avec l'attestation signée. Une autre fois, elle a demandé la photo de la boîte, qu'elle disait indispensable.
- Ce que j'ai besoin de savoir : quand le carton est jeté, acceptez-vous un dossier sans photo du carton ? Oui ou non. Si cela dépend du cas, dites-moi lequel.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

Merci d'avance,
Simon

#### E-mail 23 · Frais de douane déjà payés

Objet : Frais de douane déjà payés

Bonjour Cindy,

Voici la règle suivante.

- Problème : dans une réponse récente, votre équipe a écrit que les frais de douane pour la Suisse restent à la charge de la personne qui reçoit le colis. Une cliente peut aussi vous réclamer des frais déjà payés. Je n'ai pas votre règle pour ce cas.
- Ce que j'ai besoin de savoir : Brow.X rembourse-t-il, en tout ou en partie, des frais de douane déjà payés par une cliente ? Oui, non, ou une phrase si cela dépend du cas.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

Merci d'avance,
Simon

#### E-mail 24 · Douane d'un renvoi

Objet : Douane d'un renvoi

Bonjour Cindy,

Voici la règle suivante.

- Problème : une cliente a refusé de payer la douane une seconde fois, sur le renvoi d'un article manquant. Je n'ai pas votre règle pour ce cas.
- Ce que j'ai besoin de savoir : quand vous renvoyez un article oublié hors Union européenne, qui paie la douane de ce renvoi ? Vous, la cliente, ou cela dépend du cas ?
- En attendant votre réponse : le service laisse cette demande à l'équipe.

Merci d'avance,
Simon

#### E-mail 25 · Annulation d'une commande

Objet : Annulation d'une commande

Bonjour Cindy,

Voici la règle suivante.

- Problème : votre règle du 29 octobre dit à quel moment une commande peut encore être annulée. Aujourd'hui, le service n'annule rien lui-même. Il n'enverrait le texte ci-dessous qu'après l'annulation. Si la commande est déjà en préparation, il ne l'enverrait pas : la demande resterait à l'équipe.
- Ce que j'ai besoin de savoir : quand la commande n'est pas encore en préparation, le service peut-il l'annuler lui-même, puis envoyer ce texte ? Oui ou non. Le remboursement resterait fait par votre équipe.
- En attendant votre réponse : le service n'annule rien lui-même, la demande reste à l'équipe (sauf le cas « trop tard » que vous avez déjà écrit).

```
Bonjour [Prénom],

Votre demande a bien été prise en compte. Votre commande n° [Numéro] a été annulée.

Nous vous remercions pour votre confiance.

L’équipe Brow.X Professionnel ✨
```

Merci d'avance,
Simon

#### E-mail 26 · Colis non retiré, revenu chez vous

Objet : Colis non retiré, revenu chez vous

Bonjour Cindy,

Voici la règle suivante.

- Problème : quand un colis n'est pas retiré au point relais, il vous revient. La cliente écrit alors à l'équipe. Je n'ai pas votre règle pour ce cas.
- Ce que j'ai besoin de savoir : que proposez-vous à la cliente quand son colis vous est revenu ? Une ou deux phrases, avec vos mots, suffisent.
- En attendant votre réponse : le service laisse cette demande à l'équipe.

Merci d'avance,
Simon

#### E-mail 27 · Modification de l'adresse ou du point relais

Objet : Modification de l'adresse ou du point relais

Bonjour Cindy,

Voici la règle suivante.

- Problème : des clientes demandent de changer leur adresse ou leur point relais après la commande. Pour le point relais, votre équipe l'a parfois modifié, parfois refusé. Je n'ai pas votre règle.
- Ce que j'ai besoin de savoir : jusqu'à quelle étape de la commande acceptez-vous de changer l'adresse ou le point relais ? Une phrase, par exemple « tant que la commande est en préparation » ou « jamais ».
- En attendant votre réponse : le service laisse cette demande à l'équipe.

Merci d'avance,
Simon

### Série 5 · Le délai avant de rendre une réclamation

#### E-mail 28 · Réclamation sans nouvelle de Futurlog

Objet : Réclamation sans nouvelle de Futurlog

Bonjour Cindy,

Rien ne part chez vos clientes tant que vous n'avez pas validé. C'est le dernier e-mail.

- Problème : vous m'avez déjà donné le délai avant d'ouvrir une réclamation. Ma question porte sur l'après : la réclamation est ouverte, et Futurlog ne répond pas.
- Ce que j'ai besoin de savoir : au bout de combien de jours ouvrés sans nouvelle de Futurlog le service doit-il vous rendre la réclamation ? Un nombre.
- En attendant votre réponse : le suivi de la réclamation reste à l'équipe.

Merci d'avance,
Simon
