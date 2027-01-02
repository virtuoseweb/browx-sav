// Pour chaque motif qui laisse une demande à l’équipe : la vraie raison en clair, ce qui manque au service pour répondre seul, et ce qu’il faudrait
// changer pour que ce cas soit traité seul (demande de Brow.X du 2026-12-16 : « Demande à lire » ne dit rien). Une entrée par motif d’exception du
// graphe du routeur (core/route/graphe.ts) ; application/lib/explications-motifs.spec.ts relit le graphe et refuse un motif sans explication.
// Ce module n’importe pas le graphe (il tirerait core/route.ts dans le paquet du navigateur) : seulement les libellés de ./libelles.ts.
//
// Le texte est écrit pour l’équipe : jamais un code, un nom de motif ni un terme technique. « Les deux lecteurs » désigne les deux lectures
// de l’IA qui classent le message ; « Futurlog » et « le transporteur » sont nommés tels quels. Un motif émis à plusieurs endroits du routeur
// a une phrase vraie à chacun de ces endroits (au besoin plus générale). Inconnu : null, jamais une phrase devinée.
import { FAMILLE_ETRANGERE, SIGNAL, libelleIntention } from './libelles.ts';

export interface Explication {
  arret: string; // ce qui a arrêté le service
  manque: string; // ce qui manque pour qu’il réponde seul
  automatiser: string; // ce qu’on pourrait changer pour que ce cas soit traité seul, ou « voulu »
}

// Garde-fou voulu (AGENTS.md, « Garde-fous ») : le service ne le franchit pas, une personne décide.
const VOULU = 'Rien : c’est voulu, une personne doit décider.';

const NB = ' ';
// Typographie française de l’application : espace insécable avant « : ; ? ! % » », après « «  ».
const typo = (t: string): string => t.replace(/ ([:;?!%»])/g, `${NB}$1`).replace(/« /g, `«${NB}`);
const e = (arret: string, manque: string, automatiser: string): Explication => ({ arret: typo(arret), manque: typo(manque), automatiser: typo(automatiser) });

// --- Motifs écrits un par un, dans l’ordre du routeur ---
const ECRITES: Record<string, Explication> = {
  // Entrée et état du fil
  adresse_client_invalide: e(
    'Notre dernier message est revenu : l’adresse de la cliente n’existe pas ou ne reçoit pas de courrier.',
    'Une adresse qui fonctionne pour joindre la cliente.',
    'Rien : sans adresse valable, le service ne peut pas écrire. Il faut joindre la cliente autrement.',
  ),
  adresse_brow_x_reprise_humaine: e(
    'Le message vient d’une adresse de Brow.X : une personne de l’équipe écrit dans ce fil.',
    'Rien ne manque : le service ne répond pas à l’équipe.',
    VOULU,
  ),
  // Règle choisie (gel dès qu'une personne écrit, AGENTS.md) : la plus grosse cause de demandes laissées ; elle se change par décision, pas par le code seul.
  fil_humain: e(
    'Une personne de l’équipe avait déjà écrit dans cette conversation : le service se retire alors, par règle.',
    'Rien ne manque pour répondre : c’est la règle qui l’arrête.',
    'C’est un garde-fou choisi : le lever se décide avec Simon, après mesure de ce que le service aurait répondu dans ces conversations.',
  ),
  // RELANCE-NOUVEAU-FIL-1219 (R11 a) : fil neuf qui cite un message de la boutique, équipe dernière autrice d'un autre fil de la même cliente.
  relance_dossier_suivi: e(
    'La cliente relance dans une nouvelle conversation, sous un message de la boutique, alors qu’une personne de l’équipe lui a écrit en dernier dans une autre conversation.',
    'Rien ne manque : son dossier est déjà suivi par une personne, qui a le contexte.',
    VOULU,
  ),
  spam_ancien: e(
    'Ce message d’une cliente était dans les spams depuis plus de deux semaines. Le service l’en a sorti, mais n’y répond pas seul avec un tel retard : elle a pu vous réécrire ailleurs depuis.',
    'Savoir si sa demande est encore en attente.',
    'Relire la réponse préparée, puis l’envoyer si la demande attend toujours. Les messages plus récents sont traités seuls, avec une phrase d’excuse.',
  ),
  fil_clos_rouvert: e(
    'Ce fil était clos et la cliente vient d’y réécrire.',
    'Une règle qui dise quoi faire quand une cliente réécrit dans un fil clos.',
    'Écrire cette règle, par exemple traiter le message comme une nouvelle demande. Aujourd’hui rien ne la prévoit, et le service laisse une personne lire.',
  ),
  ecriture_ambigue_jamais_de_renvoi: e(
    'Un envoi du service a eu une issue incertaine : on ne sait pas si le message est parti chez la cliente.',
    'Savoir si le message est parti. Vérifiez dans la boîte d’envoi.',
    'Rien : c’est voulu, le service ne renvoie jamais un envoi incertain, pour ne jamais écrire deux fois à la cliente.',
  ),

  // Lectures avant les deux lecteurs
  texte_masque: e(
    'Le message contient du texte caché, invisible à la lecture.',
    'Un message sans texte caché.',
    VOULU,
  ),
  consigne_ia: e(
    'Le message, ou une pièce jointe, contient une phrase qui s’adresse à une IA pour lui donner des ordres, ou l’un des deux lecteurs en a repéré une.',
    'Un message sans consigne adressée à une IA.',
    VOULU,
  ),
  ecriture_non_latine: e(
    'Le message est écrit dans un alphabet que le service ne lit pas, comme l’arabe, le cyrillique ou le chinois.',
    'Une lecture de cet alphabet, ou une traduction.',
    'Faire lire ces alphabets par l’IA et répondre en français. Aujourd’hui le service ne lit que l’alphabet latin.',
  ),
  langue_non_confirmee: e(
    'Le service n’a pas pu confirmer la langue du message, ou elle n’est pas dans sa liste. Pour une réponse à une de nos questions, elle est seule jugée.',
    'Une langue reconnue avec certitude : français, anglais, espagnol, italien ou allemand.',
    'Ajouter les langues qui manquent et lire les messages très courts dont la langue reste incertaine. La réponse du service est toujours en français.',
  ),

  // Dossier validé par l’équipe
  validation_incomplete: e(
    'Ce dossier est noté validé par l’équipe, mais la trace de la validation ou le type de dossier manque dans la base.',
    'La validation et le type de dossier (erreur de produit ou livré non reçu).',
    VOULU,
  ),
  envoi_a_faire_a_la_main: e(
    'L’équipe a écrit dans ce fil après avoir validé le dossier : le service ne reprend pas la main.',
    'Rien ne manque : l’envoi suivant est à faire par vous.',
    VOULU,
  ),
  dossier_deja_ticket: e(
    'Une demande à Futurlog est déjà ouverte pour ce dossier : le service n’en ouvre pas une seconde.',
    'Rien ne manque : le dossier a déjà sa demande chez Futurlog.',
    'Rien : c’est voulu, le service n’ouvre jamais deux demandes pour le même dossier.',
  ),
  commande_deja_traitee: e(
    'La commande a déjà été annulée, remboursée ou retournée, ou un autre cas est déjà enregistré pour elle.',
    'Savoir ce qui a déjà été fait sur la commande avant de répondre. Vérifiez-le dans Shopify.',
    'Écrire une réponse type pour chaque cas (déjà remboursée, déjà retournée, annulée). Aujourd’hui une personne décide, pour ne pas promettre ce qui est déjà fait.',
  ),
  etat_non_relu: e(
    'Le service n’a pas pu relire l’état de la commande chez Futurlog au moment de décider.',
    'Une lecture de l’état de la commande qui fonctionne.',
    'Fiabiliser la lecture chez Futurlog, ou lire le suivi directement chez le transporteur quand Futurlog ne répond pas.',
  ),
  f3_exige_statut_livre: e(
    'Le dossier de colis livré mais non reçu est validé, mais Futurlog ne note pas la commande livrée.',
    'Une commande livrée selon Futurlog.',
    'Rien : c’est voulu, on ne traite pas un colis livré mais non reçu tant qu’il n’est pas livré.',
  ),

  // Pièces jointes
  texte_a_lire_pieces: e(
    'La cliente a répondu avec des pièces, mais son texte dit autre chose que ce qui était attendu : un autre numéro de commande, un autre sujet ou une demande de règlement.',
    'Un message qui ne fait que décrire les pièces envoyées.',
    'Apprendre au service à reconnaître un texte qui ne fait que décrire les pièces, et à le laisser passer.',
  ),
  pieces_a_lire: e(
    'Des pièces jointes doivent d’abord être lues par l’IA ; le message est ensuite examiné de nouveau.',
    'Le résultat de la lecture des pièces.',
    'Rien à faire : la demande est reprise après la lecture, ou elle vous revient si la lecture échoue.',
  ),
  pieces_non_lues: e(
    'Une pièce jointe n’a pas pu être lue : format, taille, nombre de pièces, plafond de dépense ou échec de l’IA.',
    'Une pièce lisible : photo, image ou PDF de taille raisonnable.',
    'Lire plus de formats et de tailles, et relever le plafond de lecture si besoin.',
  ),
  pieces_non_conformes: e(
    'Les pièces lues ne correspondent pas à ce qui était demandé, ou une pièce attendue est absente.',
    'Les pièces demandées dans notre message.',
    'Rien : c’est voulu, une personne valide les pièces d’un dossier.',
  ),
  photos_produit_recues: e(
    'La cliente a envoyé des photos après notre demande pour un produit défectueux, mais le service ne les a pas lues : commande inconnue, ou lecture des photos coupée.',
    'Le numéro de commande du dossier et la lecture des photos activée.',
    'Activer la lecture des photos de produits défectueux. Le service prépare alors la fiche de remboursement, que l’équipe confirme.',
  ),
  veto_sante: e(
    'Le message ou les photos parlent de santé : allergie, brûlure, réaction.',
    'Rien ne manque : le sujet est trop sensible pour une réponse automatique.',
    VOULU,
  ),
  produit_defectueux_non_livre: e(
    'Le produit signalé défectueux est dans une commande que Futurlog ne note pas livrée, ou dont l’état n’a pas pu être relu.',
    'Une commande livrée et un état lisible.',
    'Rien : c’est voulu, un défaut ne se traite que sur une commande livrée.',
  ),
  identite_non_confirmee: e(
    'Le service ne peut pas confirmer que la personne qui écrit est bien celle de la commande : adresse différente de celle de la commande, ou expéditeur non vérifié.',
    'Une preuve d’identité : écrire depuis l’adresse de la commande, ou citer le code postal ou la raison sociale de la commande.',
    'Rien : c’est voulu, le service ne donne jamais d’informations d’une commande à une personne qu’il ne reconnaît pas.',
  ),
  piece_jointe_inattendue: e(
    'La cliente a joint une pièce que nous n’avions pas demandée. L’IA la lit, et l’a jugée à risque : elle contredit le message, son type n’est pas sûr ou elle n’a pas pu être lue. Ou bien le texte seul aurait aussi arrêté le service sans qu’on sache encore pourquoi.',
    'Une pièce qui va avec le message, ou la raison du texte.',
    'La lecture des pièces est déjà ouverte (16 décembre) : regarder la pièce dans les exemples. Quand le texte seul aurait arrêté le service, la demande est rangée sous la raison du texte.',
  ),

  // Formule de clôture
  formule_seule_en_attente: e(
    'La cliente a seulement écrit un merci alors que nous attendions sa réponse : numéro, précision ou pièces.',
    'La réponse attendue.',
    'Laisser le service attendre en silence : un simple merci n’appelle aucune réponse.',
  ),
  formule_avec_marqueur: e(
    'Le message est un merci, mais il contient un point d’interrogation : il peut cacher une question.',
    'Savoir si une question suit le merci.',
    'Faire lire ces messages par l’IA pour distinguer un vrai merci d’une question.',
  ),
  premier_message_non_clos: e(
    'Le premier message de la cliente est seulement un merci, sans échange avant.',
    'Une demande à traiter : un merci en premier message n’en contient pas.',
    'Clore ces messages sans réponse. Aujourd’hui une personne vérifie qu’il ne s’agit pas d’une réponse à un envoi fait hors du service.',
  ),

  // Réponse attendue
  sans_numero_ni_piece: e(
    'Nous attendions un numéro de commande et la réponse n’en contient aucun, ni pièce jointe.',
    'Un numéro de commande.',
    'Aider la cliente à retrouver son numéro, ou chercher la commande par son adresse e-mail. Ce second choix est à décider avec Brow.X.',
  ),
  second_numero: e(
    'Nous attendions un seul numéro de commande et la cliente en donne plusieurs.',
    'Savoir de quelle commande elle parle.',
    'Lui demander laquelle, ou traiter chaque commande. À décider avec Brow.X.',
  ),
  resolu_probable: e(
    'La cliente semble dire que son problème est réglé, au lieu de répondre à notre question.',
    'La confirmation que la demande est bien réglée.',
    'Clore seul quand la cliente dit clairement que c’est réglé. Aujourd’hui une personne confirme.',
  ),
  reponse_hors_cadre: e(
    'Nous attendions un numéro de commande, mais la réponse contient autre chose : un autre sujet, un signal à surveiller ou un message long.',
    'Une réponse qui ne contient que le numéro.',
    'Faire lire ces réponses mêlées par l’IA pour séparer le numéro du reste.',
  ),
  numero_seul_ne_repond_pas: e(
    'La cliente a répondu par un numéro seul, alors que nous lui demandions une précision sur autre chose.',
    'La précision demandée.',
    'Rien : le service ne peut pas deviner la précision attendue, la cliente doit la donner.',
  ),
  moins_de_3_mots: e(
    'Le message ou la réponse compte moins de trois mots : trop court pour être compris.',
    'Un message d’au moins trois mots.',
    'Lire les messages très courts avec leur contexte, comme l’objet ou le message d’avant. Aujourd’hui le service ne l’essaie pas.',
  ),
  reponse_attendue_sans_piece: e(
    'Nous attendions des pièces, justificatifs ou attestation, et la cliente écrit sans en joindre.',
    'Les pièces demandées.',
    'Laisser le service attendre les pièces quand la cliente remercie ou annonce qu’elle les envoie. Ouvrir cette règle après mesure.',
  ),
  reponse_apres_modele: e(
    'La cliente répond à l’un de nos messages types, et le service ne traite pas seul les réponses de ce genre.',
    'Savoir si la réponse est un merci, une relance ou une nouvelle demande.',
    'Ouvrir le traitement des réponses aux messages du service après mesure.',
  ),
  suite_a_classer: e(
    'La cliente répond dans un fil en attente ; avant de décider, le service doit lire de quel genre de réponse il s’agit : merci, relance ou nouvelle demande.',
    'La lecture du genre de réponse.',
    'Rien à faire : le passage lit la réponse puis reprend la décision.',
  ),
  suite_relance_rembourse: e(
    'La cliente relance, mais sa commande est déjà remboursée : le service n’envoie pas de relance sur une commande remboursée.',
    'Rien ne manque : la commande est réglée.',
    'Mettre en service la réponse type prévue pour ce cas, aujourd’hui inactive.',
  ),
  suite_meme_modele: e(
    'Le même message type est déjà parti dans ce dossier : le service n’en envoie jamais deux fois le même.',
    'Rien ne manque : la cliente a déjà reçu cette réponse.',
    'Rien : c’est voulu, jamais deux fois le même message dans un dossier.',
  ),
  suite_plafond_tours: e(
    'Ce fil a atteint le nombre maximal de réponses automatiques fixé dans les réglages.',
    'Rien ne manque : la limite est un réglage.',
    'Relever la limite dans les réglages si vous voulez que le service continue seul.',
  ),

  // Classification par les deux lecteurs
  classification_absente: e(
    'L’une des deux lectures de l’IA manque : la lecture n’a pas abouti.',
    'Les deux lectures du message.',
    'Relancer la lecture quand elle échoue et surveiller la clé et le plafond de dépense de l’IA.',
  ),
  intention_inconnue: e(
    'L’un des deux lecteurs a rendu un sujet qui n’est pas dans la liste du service.',
    'Un sujet de la liste.',
    'Rien : c’est voulu, le service ne réagit qu’à une liste fermée de sujets.',
  ),
  preuve_invalide: e(
    'L’un des deux lecteurs a cité des passages qui ne se trouvent pas dans le message : sa lecture n’est pas prouvée.',
    'Une lecture dont chaque passage cité se retrouve dans le message.',
    'Rien : c’est voulu, le service refuse une lecture qu’il ne peut pas vérifier.',
  ),
  mixed: e(
    'Un des deux lecteurs a jugé que le message contient plusieurs demandes à la fois.',
    'Savoir répondre aux deux demandes dans un seul message, ou qu’une seule demande soit lue.',
    'Étendre la réponse groupée à d’autres demandes mêlées. Elle existe déjà pour deux demandes simples, avec une réponse type chacune.',
  ),
  fusion_deux_demandes: e(
    'Le message contient deux demandes. Le service sait répondre à chacune et prépare un seul message pour les deux, mais ne l’envoie pas encore seul.',
    'L’ouverture de l’envoi groupé.',
    'Ouvrir l’envoi groupé après mesure.',
  ),
  langue_non_concordante: e(
    'Un des deux lecteurs lit le message dans une autre langue que celle détectée par le service.',
    'Une langue lue pareil par les deux lecteurs et par le détecteur.',
    'Mieux accorder la détection de langue. Le service répond de toute façon en français.',
  ),
  divergence_livre_non_recu: e(
    'Les deux lecteurs ne lisent pas la même demande, et une des lectures est « colis livré mais non reçu ». Ou la commande lue ne permet pas de les départager.',
    'Un moyen de trancher : la commande lue, ou un mot clair de non-réception.',
    'Départager avec la commande. C’est déjà fait quand la commande est lue et livrée chez Futurlog.',
  ),
  divergence_non_joignable: e(
    'Les deux lecteurs ne lisent pas la même demande, et une des lectures est un sujet pour lequel le service ne peut pas poser de question de précision.',
    'Un accord entre les deux lecteurs.',
    'Étendre les sujets où la question de précision est permise. À décider avec Brow.X.',
  ),
  precision_divergente: e(
    'Un seul des deux lecteurs juge qu’il manque une précision, et aucun sujet lu ne permet de la demander.',
    'Que les deux lecteurs s’accordent sur ce qui manque.',
    'Autoriser la question de précision pour ces sujets, ou mesurer quel lecteur a raison.',
  ),
  manques_differents: e(
    'Les deux lecteurs jugent qu’il manque une précision, mais pas la même, et aucun sujet lu ne permet de la demander.',
    'Que les deux lecteurs s’accordent sur ce qui manque.',
    'Autoriser la question de précision pour ces sujets, ou mesurer quel lecteur a raison.',
  ),
  divergence_ab: e(
    'Les deux lecteurs ne lisent pas la même demande, et le service ne peut pas poser de question de précision pour trancher.',
    'Que les deux lecteurs lisent la même demande.',
    'Mesurer sur les cas réels quelle lecture est la bonne, puis départager par le code.',
  ),
  manques_differents_livre_non_recu: e(
    'Les deux lecteurs lisent un colis livré mais non reçu, mais voient des informations manquantes différentes.',
    'Un accord sur ce qui manque.',
    'Aligner la lecture des informations manquantes. Aujourd’hui le service ne règle seul que le manque du numéro de commande.',
  ),
  veto_t9_livre_non_recu: e(
    'Colis livré mais non reçu : il manque autre chose que le numéro de commande.',
    'Cette information, que seule une personne peut demander.',
    'Rien de simple : pour ce sujet, le service ne pose qu’une question et seulement pour le numéro. Une personne demande le reste.',
  ),
  divergence_numero_ab: e(
    'Les deux lecteurs ne lisent pas le même numéro de commande, ou un seul en cite un que le service ne retient pas.',
    'Un numéro de commande clair, écrit tel quel dans le message.',
    'Rien de simple : le service ne devine pas un numéro, la cliente doit l’écrire clairement.',
  ),
  categorie_inconnue: e(
    'La catégorie choisie dans le formulaire du site n’est pas dans la liste du service.',
    'Une catégorie connue.',
    'Ajouter cette catégorie à la liste, ou corriger le formulaire du site.',
  ),
  categorie_incompatible: e(
    'La catégorie du formulaire ne va pas avec la demande lue par les deux lecteurs, et aucune question ne peut trancher.',
    'Une catégorie qui correspond à la demande.',
    'Faire primer la lecture du message sur la catégorie quand elles s’opposent, après mesure.',
  ),

  // N° de commande
  deux_numeros: e(
    'Le message cite deux numéros de commande ou plus.',
    'Savoir de laquelle la cliente parle.',
    'Traiter chaque commande séparément, ou demander laquelle. À décider avec Brow.X.',
  ),
  ecart_numero_schema_code: e(
    'Le numéro de commande lu par l’IA n’est pas celui que le service retrouve dans le texte.',
    'Un numéro que les deux lectures retrouvent.',
    'Rien : c’est voulu, le service ne retient qu’un numéro qu’il retrouve lui-même dans le message.',
  ),
  numeros_connus_multiples: e(
    'La cliente n’a pas écrit de numéro, et plusieurs commandes sont connues pour son adresse.',
    'Savoir de quelle commande elle parle.',
    'Choisir seul la plus récente quand c’est évident, ou demander laquelle. À décider avec Brow.X.',
  ),
  relance_apres_envoi: e(
    'La cliente réécrit moins de sept jours après un de nos envois : le service y voit une relance et laisse l’équipe lire.',
    'Une règle qui dise quoi répondre à une relance.',
    'Répondre seul aux relances par une réponse type adaptée. C’est déjà prévu pour les réclamations ouvertes chez Futurlog.',
  ),

  // Demande de précision
  numero_introuvable: e(
    'Le numéro cité ne correspond à aucune commande connue de Shopify et de Futurlog.',
    'Le bon numéro de commande.',
    'Répondre seul que la commande est introuvable et demander de vérifier le numéro. La réponse type existe déjà, mais n’est pas ouverte.',
  ),
  precision_numero_deja_donne: e(
    'Le service voulait demander le numéro de commande, mais le message le contient déjà, ou il est connu pour cette cliente.',
    'Une lecture claire de la demande : le numéro est là, ce qui manque est autre chose.',
    'Demander la précision qui manque vraiment au lieu du numéro. À étudier cas par cas.',
  ),
  seconde_t9_interdite: e(
    'Nous avons déjà posé une question de précision dans ce dossier : le service n’en pose jamais une seconde.',
    'Rien ne manque : la cliente doit répondre à la première question.',
    'Rien : c’est voulu, jamais deux questions de précision.',
  ),
  t9_pas_premier_envoi: e(
    'Le service voulait poser une question de précision, mais un message est déjà parti dans ce fil : la question ne se pose qu’en premier message.',
    'Rien ne manque : le premier message est déjà parti.',
    'Rien : c’est voulu, pas de question après un premier envoi.',
  ),
  sous_type_portail_en_echec: e(
    'Un des deux lecteurs juge que la cliente n’arrive pas à utiliser le site ou le portail pour sa démarche de rétractation.',
    'Un parcours prévu pour ce cas : le service n’a pas de réponse type.',
    'Écrire la réponse qui oriente la cliente quand le portail ne fonctionne pas.',
  ),
  sous_type_article_en_trop: e(
    'Un des deux lecteurs juge que la cliente a reçu un article en trop.',
    'Un parcours prévu pour ce cas : le service n’a ni réponse type ni dossier.',
    'Écrire le parcours de l’article en trop avec Brow.X, puis le mesurer.',
  ),
  sous_type_colis_vide: e(
    'Un des deux lecteurs juge que le colis est arrivé vide.',
    'Un parcours prévu pour ce cas : le service n’a ni réponse type ni dossier.',
    'Écrire le parcours du colis vide avec Brow.X, puis le mesurer.',
  ),
  veto_t9_signal: e(
    'Le service voulait poser une question de précision, mais le message parle d’un autre sujet ou contient un signal à surveiller : la question ne suffirait pas.',
    'Un message sans autre sujet ni signal.',
    'Répondre aux deux sujets à la fois, ou traiter d’abord celui qui n’est pas la précision manquante.',
  ),
  remboursement_demande: e(
    'Le message demande un remboursement, ou de l’argent rendu : le service ne pose pas de question de précision dans ce cas.',
    'La décision d’une personne sur le remboursement.',
    'Rien : c’est voulu, le remboursement attend le feu vert d’une personne.',
  ),
  numero_expediteur_non_verifie: e(
    'Le service voulait demander le numéro de commande, mais l’expéditeur n’est pas vérifié ou répond depuis une autre adresse que celle d’écriture.',
    'Un message dont l’expéditeur est vérifié.',
    'Rien : c’est voulu, le service n’écrit pas à une adresse dont il n’est pas sûr.',
  ),
  numero_probable_non_ancre: e(
    'Un numéro qui ressemble à une commande est cité, mais sans « numéro » ni « commande » devant : le service ne le retient pas.',
    'Un numéro précédé du mot commande ou de n°.',
    'Demander à la cliente de confirmer ce numéro, ou le vérifier dans Shopify. À décider avec Brow.X.',
  ),
  urgence_prime_sur_precision: e(
    'Le message est urgent : annulation, modification ou délai. Le service ne pose pas de question avant, une personne doit voir tout de suite.',
    'Rien ne manque : le sujet est urgent.',
    'Répondre seul aux urgences simples. L’annulation avant expédition est déjà préparée pour confirmation.',
  ),
  t9_reprise_impossible: e(
    'Le service voulait poser une question de précision, mais la réponse de la cliente ne mènerait à aucune réponse automatique possible.',
    'Un sujet pour lequel une réponse automatique existe.',
    'Écrire la réponse correspondant au sujet lu.',
  ),
  veto_t9_vocabulaire: e(
    'Le service aurait demandé une précision, mais des mots du message sont hors de sa liste de mots connus.',
    'Un message fait seulement des mots que le service connaît.',
    'Élargir la liste de mots après mesure. Les mots en cause sont affichés sur la demande.',
  ),

  // Intention sans parcours automatique
  intention_facture_sans_flux: e(
    'Le message demande une facture ou sa correction, et aucune réponse type du service ne couvre ce cas précis. La facture elle-même n’est pas lisible par le service.',
    'Soit la lecture des factures, soit une réponse type adaptée à la demande.',
    'Donner au service la lecture des factures, ou écrire les réponses types manquantes. Le cas du numéro de TVA seul est déjà traité.',
  ),
  intention_autre_sav_sans_flux: e(
    'Le message est une demande générale que le service ne sait pas traiter : aucune réponse type ni fiche d’information ne la couvre.',
    'Une réponse type ou une fiche d’information qui couvre ce sujet.',
    'Ajouter la réponse ou la fiche correspondante dans « Réponses types ». Le service saura alors la choisir seul.',
  ),
  intention_hors_perimetre_sans_flux: e(
    'Le message n’est pas une demande de SAV, comme un démarchage ou un partenariat, ou aucune réponse type ne le couvre.',
    'Une réponse type pour ce genre de message.',
    'Ajouter les réponses types manquantes. Certains démarchages sont déjà classés sans réponse.',
  ),
  intention_point_relais_sans_flux: e(
    'La cliente parle d’un point relais, mais la réponse type n’existe que pour un colis arrivé au point relais, et la commande n’est pas dans cet état.',
    'Une commande dont le colis est arrivé au point relais, ou une réponse type pour les autres cas.',
    'Écrire les réponses types pour les autres étapes : colis pas encore arrivé, retrait impossible.',
  ),
  intention_suivi_retour_sans_flux: e(
    'La cliente demande où en est un retour qu’elle a posté : le service ne suit pas les retours.',
    'La lecture des retours et une réponse type de suivi de retour.',
    'Écrire la réponse type de suivi de retour et lui donner la lecture des retours.',
  ),
  intention_annulation_sans_flux: e(
    'La cliente demande d’annuler sa commande, et le service n’a pas de réponse automatique adaptée à l’état de la commande : la réponse « trop tard » ne couvre que certains états.',
    'Une commande dans un état couvert, ou une réponse type pour l’état actuel.',
    'Étendre les réponses d’annulation. Le service prépare déjà, pour confirmation, l’annulation d’une commande pas encore partie.',
  ),
  intention_modification_sans_flux: e(
    'La cliente demande de modifier sa commande, contenu, adresse ou point relais, et le service ne le fait pas seul.',
    'Une modification que le service peut préparer. Aujourd’hui seule la modification d’adresse est préparée pour confirmation.',
    'Mesurer ces gestes, puis décider avec Simon de les passer en automatique.',
  ),
  partenariat_porteur: e(
    'Le message vient d’un centre de formation ou d’une école, ou parle d’élèves ou de gros volumes : un partenariat important.',
    'Rien ne manque : une personne doit étudier.',
    VOULU,
  ),
  sans_demande_non_close: e(
    'Le message ne contient aucune demande, mais ce n’est pas un simple remerciement que le service peut clore : message étranger, signal ou premier message.',
    'Un message qui se ferme seul, comme un remerciement après un de nos envois.',
    'Élargir les cas de clôture automatique après mesure.',
  ),

  // Partenariat déclaré
  conversation_en_cours: e(
    'Une conversation est déjà entamée sur ce sujet : l’objet du message est une réponse, ou le fil n’est plus nouveau.',
    'Rien ne manque : l’équipe a déjà échangé.',
    'Rien : c’est voulu, le service ne répond pas dans une conversation déjà commencée.',
  ),
  partenariat_expediteur_non_verifie: e(
    'L’expéditeur d’un message de partenariat n’est pas vérifié, ou répond depuis une autre adresse que celle d’écriture.',
    'Un message dont l’expéditeur est vérifié.',
    VOULU,
  ),
  demarchage_commercial: e(
    'Le message est une offre commerciale : vente, service, ou une entreprise qui parle en « nous ». Ce n’est pas une demande de créatrice.',
    'Rien ne manque : ce n’est pas une demande de partenariat.',
    'Classer ces démarchages sans réponse. C’est déjà fait quand il n’y a pas de commande.',
  ),
  partenariat_avec_commande: e(
    'Le message de partenariat cite aussi une commande, ou une commande est connue pour cette adresse.',
    'Savoir si la cliente parle de sa commande ou du partenariat.',
    'Séparer la partie partenariat de la partie commande dans la réponse. À décider avec Brow.X.',
  ),

  // Sans n° de commande
  t6_deja_envoye: e(
    'Nous avons déjà demandé le numéro de commande dans ce fil : le service ne le redemande pas.',
    'Rien ne manque : la cliente doit répondre.',
    'Rien : c’est voulu, jamais deux fois la même question.',
  ),
  numero_connu_base: e(
    'La cliente n’a pas écrit de numéro, mais une commande est connue pour son adresse : lui demander le numéro serait inutile.',
    'La confirmation que c’est bien cette commande.',
    'Utiliser la commande connue après vérification de l’identité. À décider avec Brow.X.',
  ),
  numero_absent: e(
    'Le message n’a pas de numéro de commande et le service ne peut pas le demander pour ce sujet.',
    'Un numéro de commande.',
    'Étendre les sujets pour lesquels le service redemande le numéro.',
  ),

  // Commande lue
  code_transporteur_inconnu: e(
    'Le code du transporteur lu chez Futurlog n’est pas dans la liste connue du service.',
    'Ce transporteur dans la liste du service.',
    'Ajouter ce transporteur à la liste. Signalez-le à Simon.',
  ),
  state_code_inconnu: e(
    'Futurlog a donné un code d’état que le service ne connaît pas.',
    'Ce code d’état dans la liste du service.',
    'Ajouter ce code d’état à la liste. Signalez-le à Simon.',
  ),
  commande_annulee: e(
    'La commande est annulée.',
    'Rien à lire : la commande n’existe plus.',
    'Écrire une réponse type pour une commande annulée. Aujourd’hui une personne répond.',
  ),
  reference_temporelle_non_verifiee: e(
    'La cliente cite une date que le service ne sait pas vérifier.',
    'Une date que le service peut comparer à la commande.',
    'Apprendre au service à lire plus de formes de dates, après mesure.',
  ),
  reference_temporelle_incompatible: e(
    'La date citée par la cliente, commande, expédition ou livraison, ne correspond pas aux dates de la commande trouvée : c’est peut-être une autre commande.',
    'Savoir de quelle commande elle parle.',
    'Chercher la commande qui correspond à la date citée. À décider avec Brow.X.',
  ),
  pas_la_plus_recente: e(
    'La cliente parle de sa dernière commande, mais une commande plus récente existe.',
    'Savoir de quelle commande elle parle.',
    'Répondre pour la commande la plus récente quand la cliente dit « la dernière ». À décider avec Brow.X.',
  ),
  numero_faible_hors_fenetre: e(
    'Le numéro est écrit sans « numéro » ni « commande » devant, et la commande trouvée n’est pas plausible pour ce sujet : trop ancienne ou dans un autre état.',
    'Un numéro écrit clairement comme un numéro de commande.',
    'Rien de simple : le service ne devine pas un numéro.',
  ),
  commande_concurrente_plausible: e(
    'Une autre commande de la cliente peut être celle dont elle parle : numéro proche à un chiffre près, plusieurs commandes évoquées, ou commande récente.',
    'Savoir de quelle commande elle parle.',
    'Répondre quand toutes les autres commandes sont plus anciennes et que le numéro est écrit. C’est déjà fait pour le suivi de colis.',
  ),
};

// --- Réclamation, état de la commande, cadence ---
const TABLE: Record<string, Explication> = {
  reclamation_deja_repondue: e(
    'Une réclamation est ouverte et notre message d’avancement est déjà parti : le service ne répond pas deux fois.',
    'Rien ne manque : la cliente a déjà sa réponse.',
    'Rien : c’est voulu, jamais deux réponses sur la même réclamation.',
  ),
  reclamation_mail_futurlog_recu: e(
    'Futurlog a répondu à la réclamation depuis : une personne doit lire sa réponse avant d’écrire à la cliente.',
    'La lecture de la réponse de Futurlog.',
    'Lire les réponses de Futurlog et en tirer la réponse à la cliente. Aujourd’hui une personne le fait.',
  ),
  reclamation_commande_non_ancree: e(
    'Une réclamation est ouverte, mais le numéro de commande de la cliente n’est pas écrit clairement.',
    'Un numéro écrit comme un numéro de commande.',
    'Rien de simple : le service ne devine pas un numéro.',
  ),
  reclamation_ouverte_autre_demande: e(
    'Une réclamation est ouverte pour cette commande, mais le message contient autre chose qu’une demande d’avancement.',
    'Un message qui ne demande que l’avancement.',
    'Répondre à l’avancement et à l’autre demande dans un seul message, après mesure.',
  ),
  ecart_parcel_lines_autre_intention: e(
    'Les articles du colis ne correspondent pas à ceux de la commande : écart entre Futurlog et Shopify.',
    'Savoir quel article manque ou est en trop.',
    'Répondre seul quand l’écart est clair. C’est déjà traité pour un article manquant prouvé.',
  ),
  etat_incoherent_futurlog_shopify: e(
    'Futurlog et Shopify se contredisent : Shopify dit la commande expédiée, Futurlog la dit en préparation ou colisée.',
    'Savoir lequel dit vrai.',
    'Rien de simple : en cas de contradiction, une personne vérifie dans Futurlog.',
  ),
  commande_en_preparation_en_retard: e(
    'La commande est encore en préparation depuis plus d’un jour ouvré, ou sa date de création est inconnue.',
    'Une commande en préparation depuis un jour ouvré au plus.',
    'Écrire une réponse type pour une préparation en retard, sans promettre de date.',
  ),
  commande_en_preparation_incomplete: e(
    'La commande en préparation est incomplète ou en stock insuffisant, ou son état n’a pas pu être lu : « très prochainement » serait faux.',
    'Une commande dont le stock est suffisant et lu.',
    'Écrire une réponse type pour une commande qui attend du stock.',
  ),
  retrait_en_difficulte: e(
    'Le colis est au point relais, mais la cliente dit ne pas pouvoir le retirer : code refusé, retrait refusé ou colis introuvable.',
    'Une réponse qui aide à retirer le colis.',
    'Écrire la réponse type de retrait impossible.',
  ),
  etats_colis_non_homogenes: e(
    'La commande a plusieurs colis à des étapes différentes, ou aucun colis lu chez Futurlog.',
    'Des colis tous dans la même étape.',
    'Répondre colis par colis. À décider avec Brow.X.',
  ),
  lien_suivi_absent: e(
    'Le lien de suivi du colis manque chez Futurlog.',
    'Un lien de suivi lisible.',
    'Répondre sans le lien. C’est déjà prévu pour certains cas, en observation.',
  ),
  lien_suivi_non_conforme: e(
    'Le lien de suivi du colis chez Futurlog n’est pas un lien que le service accepte d’envoyer.',
    'Un lien de suivi conforme.',
    'Répondre sans le lien. C’est déjà prévu pour certains cas, en observation.',
  ),
  suivi_tentative_echouee: e(
    'Le transporteur indique une tentative de livraison échouée.',
    'Une réponse qui tienne compte de la tentative échouée.',
    'Écrire la réponse type de tentative échouée avec Brow.X.',
  ),
  suivi_transporteur_contredit: e(
    'Le transporteur dit le colis pas encore livré, alors que Futurlog le dit livré.',
    'Savoir lequel dit vrai.',
    'Rien de simple : en cas de contradiction, une personne vérifie.',
  ),
  suivi_90_ambigu: e(
    'Futurlog dit la commande livrée, mais une condition pour répondre seul manque : identité, lien de suivi, mot hors liste ou mention de non-réception.',
    'Toutes les conditions de la réponse « livrée » réunies.',
    'Répondre sans lien de suivi, ou élargir la liste de mots. C’est déjà préparé pour certains cas, en observation.',
  ),
  trente_non_colise_sans_ligne: e(
    'La commande est notée à préparer chez Futurlog mais n’est pas encore colisée, et aucune réponse n’est prévue pour ce cas.',
    'Une réponse type pour ce cas.',
    'Écrire la réponse type d’une commande pas encore colisée.',
  ),
  historique_colisage_insuffisant: e(
    'Le service ne sait pas depuis combien de temps la commande est colisée.',
    'La date du colisage.',
    'Lire la date du colisage dans Futurlog, ou garder l’historique des passages.',
  ),
  historique_insuffisant: e(
    'Le colis est en route, mais le service n’a pas la date de son dernier mouvement.',
    'La date du dernier mouvement du colis.',
    'Lire cette date chez le transporteur. C’est déjà préparé, en observation.',
  ),
  mouvement_recent_cas_b: e(
    'Le dernier mouvement du colis date d’environ deux jours ouvrés : trop vieux pour dire « en route », trop récent pour ouvrir une réclamation. Ou la cliente demande de l’argent.',
    'Un colis dont le mouvement est clairement récent ou clairement ancien.',
    'Écrire une réponse pour ce délai intermédiaire. À décider avec Brow.X.',
  ),
  preuve_transporteur_absente: e(
    'Le colis semble immobile, mais le service n’a pas la preuve du transporteur : la date du dernier événement.',
    'La preuve de l’immobilité, lue chez le transporteur.',
    'Lire le suivi chez le transporteur pour ouvrir la réclamation seul. C’est déjà préparé, en observation.',
  ),
  ticket_futurlog_existant: e(
    'Le colis ne bouge plus, mais un ticket Futurlog existe déjà pour cette commande : le service n’en ouvre jamais un second.',
    'La suite du ticket déjà ouvert.',
    'Regarder la réponse de Futurlog dans le ticket, puis relancer dans ce même ticket si besoin.',
  ),
  tickets_futurlog_non_relus: e(
    'Le colis ne bouge plus, mais les tickets Futurlog n’ont pas pu être relus : le service n’ouvre pas de réclamation sans savoir s’il y en a déjà une.',
    'La liste à jour des tickets Futurlog.',
    'Cliquer sur « Actualiser » : le service relit les tickets, puis reprend la demande.',
  ),
  ecriture_futurlog_ambigue: e(
    'Une demande à Futurlog a été tentée et son résultat est incertain : on ne sait pas si le ticket est ouvert.',
    'Savoir si le ticket est ouvert. Vérifiez dans MyFuturLog.',
    'Rien : c’est voulu, le service ne rejoue jamais une demande dont l’issue est incertaine.',
  ),
  etat_sans_ligne: e(
    'L’étape de la commande chez Futurlog n’a pas de réponse prévue pour ce sujet.',
    'Une réponse type pour cette étape.',
    'Écrire la réponse type de cette étape avec Brow.X.',
  ),
  changement_adresse_ou_relais: e(
    'La cliente parle d’une adresse, d’un lieu de livraison, d’un contact ou d’un point relais : la réponse « trop tard » ne convient pas.',
    'Une réponse qui traite le changement d’adresse ou de point relais.',
    'Préparer le changement d’adresse pour confirmation. C’est déjà construit, en observation.',
  ),
  trop_tard_colis_immobile: e(
    'La commande est colisée depuis plus d’un jour ouvré, ou le colis est immobile : c’est une réclamation, pas un simple « trop tard ».',
    'Une réponse qui ouvre la réclamation.',
    'Ouvrir la réclamation chez Futurlog seul. C’est déjà prévu pour un colis immobile, après mesure.',
  ),
  defaut_decision_demandee: e(
    'La cliente signale un produit défectueux et demande aussi un remboursement, un retour, un échange ou une annulation.',
    'La décision d’une personne sur cette demande.',
    'Demander d’abord une vidéo du défaut avant de passer la main. La réponse est écrite, elle n’est pas ouverte.',
  ),
  defaut_non_visible: e(
    'Le dommage n’est pas affirmé clairement : nié, posé en question, lié à l’usage, ou le message contient un mot hors liste. Le service ne demande pas de photo.',
    'Un dommage décrit clairement, avec des mots que le service connaît.',
    'Demander des photos pour ces cas, ou élargir la liste de mots après mesure.',
  ),
  livree_apres_message: e(
    'La cliente a écrit qu’elle n’avait rien reçu avant la livraison du colis : une attestation de non-réception n’a plus de raison d’être.',
    'Un message écrit après la livraison, ou qui dit que le suivi indique « livré ».',
    'Rien à changer : la réponse donne l’état du colis d’aujourd’hui et invite la cliente à écrire si elle ne l’a pas.',
  ),
  a_verifier_colis_multiples_ou_code_inconnu: e(
    'Colis livré mais non reçu : tous les colis ne sont pas livrés, ou le transporteur n’est pas connu avec certitude.',
    'Des colis tous livrés et un transporteur connu.',
    'Traiter colis par colis, ou compléter la liste des transporteurs.',
  ),
  etat_en_retard_possible: e(
    'La cliente dit son colis livré mais non reçu, alors que Futurlog le montre encore en route : il a peut-être du retard.',
    'Un colis noté livré.',
    'Répondre que le colis est encore en route. À décider avec Brow.X.',
  ),
  autre_commande_probable: e(
    'La cliente dit son colis livré mais non reçu, alors que la commande n’est pas encore expédiée : elle parle sans doute d’une autre commande.',
    'Savoir de quelle commande elle parle.',
    'Demander la commande concernée. À décider avec Brow.X.',
  ),
  point_relais_ou_annulee: e(
    'Colis livré mais non reçu : la commande est au point relais, ou annulée.',
    'Une commande livrée à domicile.',
    'Écrire la réponse type pour un colis au point relais.',
  ),
  aucune_preuve_de_retour: e(
    'La cliente parle de rétractation, sans citer de demande de retour dans son message.',
    'Une demande de retour écrite par la cliente.',
    'Rien de simple : le service ne présume pas une demande de retour.',
  ),
  lignes_non_lues: e(
    'La cliente cite un article, mais le service n’a pas pu lire les articles de la commande.',
    'La lecture des articles de la commande.',
    'Fiabiliser la lecture des articles dans Shopify.',
  ),
  article_hors_commande: e(
    'L’article cité par la cliente ne figure pas dans sa commande.',
    'Un article de la commande.',
    'Rien : c’est voulu, le service ne traite pas un retour pour un article qu’il ne trouve pas.',
  ),
  retour_ou_remboursement_existant: e(
    'Un retour ou un remboursement existe déjà pour cette commande.',
    'Savoir ce qui a déjà été fait avant de répondre. Vérifiez-le dans Shopify.',
    'Écrire une réponse type pour chaque cas déjà réglé.',
  ),
  retractation_commande_1_annulation: e(
    'La cliente se rétracte, mais la commande n’est pas encore préparée : c’est une annulation à faire, et le dossier est urgent.',
    'Une annulation de la commande.',
    'Annuler seul une commande pas encore partie. C’est déjà préparé pour confirmation.',
  ),
  retractation_hors_etat_90: e(
    'La cliente se rétracte, mais la commande n’est pas livrée.',
    'Une commande livrée.',
    'Écrire une réponse pour une rétractation avant livraison.',
  ),
  commande_incomplete_r10: e(
    'La cliente signale une erreur de produit sur une commande incomplète ou en stock insuffisant.',
    'Une commande complète dont le stock est lu.',
    'Écrire une réponse pour une commande en attente de stock.',
  ),
  erreur_preparation_hors_90: e(
    'La cliente signale une erreur de produit, mais la commande n’est pas livrée.',
    'Une commande livrée.',
    'Écrire une réponse pour une erreur signalée avant livraison.',
  ),
  colis_multiples_c8: e(
    'La cliente signale une erreur de produit sur une commande en plusieurs colis.',
    'Savoir dans quel colis est l’erreur.',
    'Traiter colis par colis. À décider avec Brow.X.',
  ),
  parcel_lines_inconnues: e(
    'Le service ne connaît pas les articles de chaque colis chez Futurlog.',
    'Le contenu des colis, lu chez Futurlog.',
    'Fiabiliser la lecture du contenu des colis.',
  ),
  intention_sans_ligne: e(
    'Ce sujet n’a pas de réponse prévue pour l’état actuel de la commande.',
    'Une réponse type pour ce sujet et cet état.',
    'Écrire la réponse type manquante avec Brow.X.',
  ),

  // Avant tout envoi
  seconde_demande: e(
    'Nous avons déjà posé une question de précision : le service n’envoie ni demande de justificatifs, ni nouvelle question avant la réponse de la cliente.',
    'La réponse de la cliente à la première question.',
    'Rien : c’est voulu, pas de seconde question avant la réponse.',
  ),
  brouillon_t1_a_16h: e(
    'Le message « colis préparé » doit être déposé en brouillon au passage de 11 h seulement, et c’est le passage de 19 h 30 qui l’a préparé.',
    'Le passage de 11 h.',
    'Rien : c’est voulu, la fenêtre d’envoi est fixée avec Brow.X.',
  ),
  brouillon_t1_hors_11h: e(
    'Le message « colis préparé » doit être déposé en brouillon au passage de 11 h seulement, et il a été préparé à un autre moment.',
    'Le passage de 11 h.',
    'Rien : c’est voulu, la fenêtre d’envoi est fixée avec Brow.X.',
  ),
  t1_apres_enlevement: e(
    'Le message « colis préparé » arriverait après l’enlèvement du jour : il serait faux.',
    'Un envoi avant l’enlèvement du jour.',
    'Rien : c’est voulu, le message n’a de sens qu’avant l’enlèvement.',
  ),
};

// --- Familles étrangères et signaux : une phrase par famille ou signal, écrite d’après les listes de mots de la spécification du routage ---
const SUJET_FAMILLE: Record<string, string> = {
  autoErreur: 'une erreur de produit : article manquant, en trop ou différent',
  envoiErrone: 'un envoi erroné',
  defaut: 'un produit défectueux',
  nonReception: 'un colis non reçu',
  annulMod: 'une annulation ou une modification de commande',
  livreNonRecu: 'un colis indiqué livré mais non reçu',
};

const VETOS: Record<string, Explication> = Object.fromEntries(
  Object.keys(SUJET_FAMILLE).filter((f) => Object.hasOwn(FAMILLE_ETRANGERE, f)).map((f) => [
    `veto_${f}`,
    e(
      `Le message parle aussi d’un autre sujet que celui lu par les deux lecteurs : ${SUJET_FAMILLE[f]}. Des mots du message le révèlent.`,
      'Un message qui ne parle que d’un seul sujet.',
      'Apprendre au service à traiter ce sujet en plus de l’autre dans un seul message, après mesure.',
    ),
  ]),
);

const SIGNAUX: Record<string, Explication> = {
  signal_defaut: e(
    'Le message évoque un produit abîmé ou qui ne fonctionne pas, en plus de sa demande.',
    'Un message qui ne parle que de sa demande.',
    'Répondre au défaut et à la demande dans un seul message. Le défaut seul est déjà traité par une demande de photos.',
  ),
  signal_sante: e(
    'Le message évoque la santé : allergie, brûlure, réaction.',
    'Rien ne manque : le sujet est trop sensible pour une réponse automatique.',
    VOULU,
  ),
  signal_colis_recu_sans_contenu: e(
    'La cliente dit avoir reçu le colis sans son contenu, ou le colis vide.',
    'Une vérification de ce qui manque : photos ou attestation.',
    'Répondre seul à l’article manquant ou au colis vide quand la cliente le dit clairement. L’article manquant est déjà couvert pour certains cas.',
  ),
  signal_evenement_transporteur: e(
    'Le message parle d’un incident chez le transporteur : avis de passage, colis au relais ou retour à l’expéditeur.',
    'Le suivi lu chez le transporteur.',
    'Lire le suivi chez le transporteur et répondre seul. C’est déjà préparé pour le suivi de colis, en observation.',
  ),
  signal_retour_deja_poste: e(
    'La cliente dit avoir déjà renvoyé le colis, ou attendre son remboursement.',
    'Le suivi du retour.',
    'Lire les retours chez Futurlog et répondre seul sur l’état du retour.',
  ),
  signal_parcours_deja_tente: e(
    'La cliente dit avoir déjà essayé de passer par le site ou le portail sans y arriver.',
    'Une réponse qui oriente vers une autre voie.',
    'Écrire la réponse qui oriente la cliente quand le portail ne fonctionne pas.',
  ),
  signal_verifications_deja_faites: e(
    'La cliente dit avoir déjà vérifié : voisin, boîte aux lettres, point relais ou bureau de poste.',
    'Une réponse qui ne redemande pas ces vérifications.',
    'Écrire la variante de la réponse « livré non reçu » sans la liste des vérifications à faire.',
  ),
  signal_autre_commande: e(
    'Le message évoque plusieurs commandes, ou une autre commande que celle visée.',
    'Savoir de quelle commande elle parle.',
    'Lister les commandes de la cliente et répondre pour chacune, ou pour la plus plausible. À décider avec Brow.X.',
  ),
};

// Motifs du graphe : hors les familles et signaux générés, tout est écrit à la main ci-dessus.
export const EXPLICATIONS: Record<string, Explication> = { ...ECRITES, ...TABLE, ...VETOS, ...SIGNAUX };

// Messages écartés sans réponse (route « aucune action »), un par un : jamais devinés.
const EXCLUSIONS: Record<string, Explication> = {
  // Page « Pourquoi laissées » (store/causes-laissees.ts) : une conversation reprise par l'équipe est rejouée en ombre comme si personne n'avait répondu ;
  // sa cause affichée est celle du rejeu. Ces deux issues n'ont pas de motif du routeur.
  // POURQUOI-VRAIE-1218 : « il avait de quoi répondre » n'est vrai que si la réponse est prouvée ; la réponse rejouée est séparée selon son auteur.
  fil_humain_ombre_repond: e(
    'Une personne de l’équipe avait déjà écrit dans cette conversation, et le service s’est retiré. Rejouée sans cette réponse, il aurait envoyé une réponse type écrite par Brow.X.',
    'La preuve que cette réponse fait ce que l’équipe a fait : le juge compare chaque cas à la réponse de l’équipe.',
    'Le retrait dès qu’une personne écrit est un garde-fou choisi : le lever se décide avec Simon, d’après le juge sur ces conversations.',
  ),
  fil_humain_ombre_repond_appris: e(
    'Une personne de l’équipe avait déjà écrit dans cette conversation, et le service s’est retiré. Rejouée sans cette réponse, il aurait envoyé un modèle écrit par l’IA, pas encore prouvé.',
    'La preuve que ce modèle fait ce que l’équipe a fait. Souvent, l’équipe a fait une action (remboursement, renvoi, modification) là où le modèle n’envoyait qu’un texte.',
    'Mesurer ces modèles contre les réponses de l’équipe, et préparer l’action quand l’équipe en fait une. Ne pas les ouvrir avant.',
  ),
  // ETAT-NON-DATE-1219 : la simulation retire un état de colis né après le message ; en direct, le service lit l'état du moment.
  fil_humain_ombre_etat_non_date: e(
    'Une personne de l’équipe avait déjà écrit dans cette conversation, et le service s’est retiré. Rejouée après coup, la simulation ne retrouve plus l’état du colis au moment du message : il a changé depuis.',
    'Rien en direct : le service lit l’état du colis du moment. Seule la simulation est aveugle ici.',
    'Garder l’état du colis à chaque passage, pour pouvoir rejouer ces conversations.',
  ),
  fil_humain_ombre_non_rejoue: e(
    'Une personne de l’équipe avait déjà écrit dans cette conversation, et le service s’est retiré. La conversation n’a pas encore pu être rejouée sans la réponse de l’équipe.',
    'Le rejeu de cette conversation, pour savoir ce qui aurait encore arrêté le service.',
    'Rien à changer ici : le rejeu se refait au passage suivant.',
  ),
  // Route décidée hors exception (une réponse type), route du jour exception : la réponse n'est pas encore ouverte en envoi seul.
  reponse_trouvee_non_ouverte: e(
    'Le service avait trouvé la bonne réponse type, mais elle n’est pas encore autorisée à partir seule.',
    'Assez de cas où cette réponse fait ce que l’équipe a fait.',
    'L’ouvrir en envoi seul quand le juge l’a prouvée, sur décision de Simon.',
  ),
  fil_humain_ombre_rien: e(
    'Une personne de l’équipe avait déjà écrit dans cette conversation, et le service s’est retiré. Rejouée sans cette réponse, il n’aurait rien envoyé : le message n’appelait pas de réponse.',
    'Rien ne manque.',
    'Rien à changer : il n’y avait rien à répondre.',
  ),
  // Hors du routeur (jobs/passage.ts) : le message du formulaire de contact porte un libellé de champ que le service ne connaît pas.
  formulaire_non_conforme: e(
    'Le message vient du formulaire de contact, mais il contient un champ que le service ne connaît pas : il ne peut pas lire le formulaire sûrement.',
    'Un formulaire dont tous les champs sont connus du service.',
    'Ajouter le nouveau champ du formulaire à la liste lue par le service.',
  ),
  // Ancien motif (jusqu'au 2026-11-24, avant la décision « répondre aussi aux plaintes et menaces ») : gardé pour les étapes d'avant.
  menace: e(
    'Le message contenait une menace (plainte, avocat, avis public) : à l’époque, le service s’arrêtait dès ce mot.',
    'Rien de plus aujourd’hui : depuis le 24 novembre, une menace suit la chaîne ordinaire, avec un accusé, et la demande vous est signalée comme urgente.',
    'Déjà fait : la règle a changé le 24 novembre.',
  ),
  // Suite après une de nos réponses : la cliente remercie seulement (core/route.ts, suite remerciement) ; aucun message n'est à envoyer.
  remerciement_apres_reponse: e(
    'La cliente vous remercie après votre réponse, sans rien demander.',
    'Rien ne manque : la demande garde l’état d’avant ce message.',
    'Rien : si vous lui avez promis quelque chose, cela reste à faire.',
  ),
  suite_remerciement: e(
    'La cliente remercie seulement, après notre réponse : il n’y a rien à lui répondre.',
    'Rien ne manque : le service ne répond pas à un simple merci.',
    'Rien : c’est voulu, pas de nouveau message sans raison de l’écrire.',
  ),
  // Recours (core/recours.ts) : aucune réponse nécessaire, la demande est close.
  sans_demande_clos: e(
    'Le message ne contient aucune demande (un merci, une confirmation) : il n’y a rien à répondre.',
    'Rien ne manque : la conversation peut être close.',
    'Rien : c’est voulu, pas de nouveau message sans raison de l’écrire.',
  ),
  // Ancien motif (avant le 2026-12-15, séparé depuis en mots hors liste et en signal) : gardé pour les décisions d'avant.
  veto_t9: e(
    'Le service aurait demandé une précision, mais le message contenait des mots ou un signal qu’il ne traite pas seul.',
    'Un message sans ces mots ni ce signal.',
    'Les décisions récentes nomment les mots exacts : se servir de celles-ci pour élargir la liste après mesure.',
  ),
  exclusion_reponse_automatique: e(
    'Le message est une réponse automatique, comme une absence ou un accusé de réception.',
    'Rien ne manque : il n’y a personne à qui répondre.',
    'Rien : c’est voulu, le service ne répond jamais à un robot.',
  ),
  exclusion_rebond_autre: e(
    'Le message est un rebond : un courrier revenu non distribué qui n’est pas un de nos envois.',
    'Rien ne manque : il n’y a personne à qui répondre.',
    'Rien : c’est voulu, le service ne répond pas à un message revenu.',
  ),
  exclusion_no_reply: e(
    'Le message vient d’une adresse qui n’accepte pas de réponse.',
    'Rien ne manque : on ne peut pas répondre à cette adresse.',
    'Rien : une réponse ne serait jamais lue.',
  ),
  exclusion_futurlog: e(
    'Le message vient de Futurlog : ce n’est pas une cliente.',
    'Rien ne manque : le message n’est pas une demande de cliente.',
    'Rien : les réponses de Futurlog sont suivies à part, dans les réclamations.',
  ),
  exclusion_notification: e(
    'Le message est une notification automatique d’un autre service.',
    'Rien ne manque : il n’y a pas de demande.',
    'Rien : c’est voulu, le service ne répond pas aux notifications.',
  ),
  exclusion_liste_diffusion: e(
    'Le message vient d’une liste de diffusion ou d’une lettre d’information.',
    'Rien ne manque : il n’y a pas de demande.',
    'Rien : c’est voulu, le service ne répond pas aux envois en masse.',
  ),
  exclusion_spam: e(
    'Le message a été reconnu comme du courrier indésirable.',
    'Rien ne manque : il n’y a pas de demande.',
    'Rien : c’est voulu, le service ne répond pas aux courriers indésirables.',
  ),
};

// Explication d’un motif, ou null s’il est inconnu (jamais deviné). Les motifs du graphe sont dans EXPLICATIONS ; le reste, ce sont les motifs qui
// ne sortent plus du routeur mais restent dans des décisions en base (`intention_<sujet>_sans_flux` d’un sujet qui a un parcours depuis) et les exclusions.
export function explicationDe(motif: string): Explication | null {
  if (Object.hasOwn(EXPLICATIONS, motif)) return EXPLICATIONS[motif]!;
  if (Object.hasOwn(EXCLUSIONS, motif)) return EXCLUSIONS[motif]!;
  const intention = /^intention_(.+)_sans_flux$/.exec(motif)?.[1];
  if (intention !== undefined) {
    const libelle = libelleIntention(intention);
    if (libelle === null) return null;
    const sujet = libelle.charAt(0).toLocaleLowerCase('fr-FR') + libelle.slice(1);
    return e(
      `Le service n’avait pas de réponse automatique pour le sujet « ${sujet} » à la date de cette décision.`,
      'Une réponse type adaptée à ce sujet et à l’état de la commande.',
      'Rien : décision d’une version antérieure du service, la demande est à relire.',
    );
  }
  const famille = /^veto_(.+)$/.exec(motif)?.[1];
  if (famille !== undefined && Object.hasOwn(FAMILLE_ETRANGERE, famille)) return VETOS[motif] ?? null;
  const signal = /^signal_(.+)$/.exec(motif)?.[1];
  if (signal !== undefined && Object.hasOwn(SIGNAL, signal)) return SIGNAUX[motif] ?? null;
  return null;
}
