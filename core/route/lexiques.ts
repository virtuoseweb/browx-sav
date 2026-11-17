// Lexiques versionnés du routage (spec §2.1 et R2, R3, R8). Chaque entrée est un motif replié (voir texte.ts) :
// un veto bloque, il ne choisit jamais. Version du lexique : 2026-11-06.
import type { Signal } from './types.ts';
import { compilerLexique, type LexiqueBloquant } from './lexique-bloquant.ts';
import { LEXIQUE_DE } from './lexique-de.ts';
import { LEXIQUE_EN } from './lexique-en.ts';
import { LEXIQUE_ES } from './lexique-es.ts';
import { LEXIQUE_IT } from './lexique-it.ts';
import { corrigerFautes, jetons, motif, nie, plier, positions } from './texte.ts';

export const VERSION_LEXIQUES = '2026-11-16.5'; // .2 : lot 4 (« mes deux commandes », « mes 2 commandes », « les 2 commandes ») ; .3 : revue du lot 4 (autre commande, plusieurs envois, fr en es it) ; .4 : lot 6 (DEFAUT découpé en dommage visible et défaut fonctionnel, DEMARCHAGE) ; .5 : revue du lot 6 (T16 : « ouvert » hors dommage visible, rien et aucun, emballage, T16_BLOQUANTS ; T18 : PARTENARIAT_ECRIT, PAS_UN_PARTENARIAT, agence)

// Langues comprises (Simon, 2026-11-10) : la réponse part toujours en français avec les modèles de Brow.X.
export const LANGUES_COMPRISES = ['fr', 'en', 'es', 'it', 'de'] as const;
export type LangueComprise = (typeof LANGUES_COMPRISES)[number];
export const LEXIQUES_ETRANGERS: readonly LexiqueBloquant[] = [LEXIQUE_EN, LEXIQUE_ES, LEXIQUE_IT, LEXIQUE_DE];
const LECTEURS_ETRANGERS = LEXIQUES_ETRANGERS.map(compilerLexique);

const compiler = (sources: string[]): RegExp[] => sources.map((src) => motif(src));

// --- Familles du §2.1 ---
const AUTO_ERREUR = compiler([
  'jai comande* le|la|les|un|une|l mauvai*',
  'je me suis trompe*',
  'ma faute',
  'mon erreur',
  'de mon cote',
  'je pensais comande*',
  'jai pris',
  'jai clique sur',
]);
// « par erreur » seul est une auto-erreur ; « par erreur dans le colis » est un envoi erroné.
// Les littéraux sont repliés par plier() : « erreur » devient « ereur » dans le texte replié.
const PAR_ERREUR = new RegExp(`(?:^| )${plier('par erreur')}(?!${plier(' dans le colis')})(?= |$)`, 'g');

const ENVOI_ERRONE = compiler([
  'on ma envoye*',
  'jai recu le|la|les|un|une mauvai*',
  'il manque*',
  'il ny a que',
  'pas dans le colis',
  'a la place de',
  'au lieu de',
  'pas comande*',
  'pas le bon',
  'pas ce que jai comande*',
  'vous vous etes trompe*',
  'erreur de votre part',
  'en trop',
  'par erreur dans le colis',
]);

// Famille « défaut » du §2.1, découpée en deux sous-listes nommées (lot 6, 2026-11-16, T16) ; leur union, plus « défectueux », reste DEFAUT
// (la famille ne change pas). DOMMAGE_VISIBLE : un dommage qu'une photo montre (T16 demande « une photo sur laquelle le défaut est visible »).
// DEFAUT_FONCTIONNEL : un produit qui ne marche pas ou ne prend pas ; l'équipe donne d'abord un conseil, une photo n'y montrerait rien.
// « défectueux » seul ne dit pas lequel des deux : il reste dans DEFAUT seul (T16 exige un dommage visible). Français seulement : les lexiques
// étrangers ne sont pas découpés, un défaut écrit dans une autre langue reste à l'équipe.
const DOMMAGE_VISIBLE = compiler([
  'casse|casses|cassent',
  'abime*',
  'perime*',
  'fuit|fuite|fuites',
  'coule|coules|coulent|coulant',
  'ecrase*',
  'endommage*',
]);
const DEFAUT_FONCTIONNEL = compiler([
  'tient|tiennent pas',
  'cole|colent pas',
  'fonctione*|fonctionent pas',
  'marche|marchent pas',
  'decole*',
  'seche|seches',
  'durci*',
  'grumeau*',
]);
const DEFAUT = [...DOMMAGE_VISIBLE, ...compiler(['ouvert|ouverts|ouverte|ouvertes', 'defectueu*']), ...DEFAUT_FONCTIONNEL];

// Lecture propre à T16 (revue du lot 6, 2026-11-16) : la famille DEFAUT ci-dessus, qui sert de veto à toutes les intentions, ne change pas.
// (1) « ouvert » n'est pas un dommage visible : c'est souvent le geste de la cliente (« je l'ai ouverte, rien n'est cassé ») ; il reste dans DEFAUT.
// (2) Le dommage visible est nié aussi par « rien » et « aucun » (« rien n'est cassé », « aucun flacon cassé »), et il ne compte pas quand il porte
//     sur l'emballage (« colis écrasé », « carton abîmé ») : T16 demande la photo d'un défaut du produit. Échec fermé : une occurrence niée ou
//     d'emballage n'est pas un dommage, sans effacer une autre occurrence juste (« le colis est écrasé et le flacon cassé » reste visible).
// (3) T16_BLOQUANTS refuse T16 dès qu'une occurrence existe, sans négation (« je ne sais pas, la pompe fonctionne pas » : le « pas » d'avant ne
//     l'efface plus) : défaut fonctionnel élargi (plus, jamais, rien ne sort, ne prend pas, assouplir, effet) et produits intacts. « En bon état »
//     n'y est pas : « colis en bon état mais flacon cassé » est un dommage visible ; « colis écrasé » seul est écarté par l'emballage.
const NEGATIONS_DOMMAGE = ['rien', 'aucun', 'aucune', 'aucuns', 'aucunes'];
const EMBALAGE = /^(?:colis|carton|cartons|paquet|paquets|emballage|emballages|boite|boites|enveloppe|envelope|sachet|colissimo)$/;
const T16_BLOQUANTS = compiler([
  'tient|tienent|tenu plus|jamais',
  'cole|colent|colait plus|jamais',
  'fonctione*|fonctionent plus|mal|jamais',
  'jamais fonctione*|marche*|pris|tenu|cole',
  'marche|marchent|marchait plus|mal|jamais',
  'prend|prenent|prenait pas|plus|jamais|rien',
  'pas pris|prise',
  'rien ne|nen sort*',
  'sort|sortent|sortait pas|plus|rien',
  'souvre|souvrent pas|plus',
  'impossible douvri*|dutilise*|dapuye*',
  'asoupli*',
  'aucun|pas|sans defet|efet|resultat*',
  'pas de resultat*|efet',
  'pas efica*',
  'intact|intacts|intacte|intactes',
]);

function dommageVisibleT16(replie: string): boolean {
  const js = jetons(replie);
  return posTous(replie, DOMMAGE_VISIBLE).some((i) => {
    const avant = js.slice(Math.max(0, i - 3), i);
    return !nie(js, i) && !avant.some((j) => NEGATIONS_DOMMAGE.includes(j) || EMBALAGE.test(j));
  });
}

// Partenariat écrit (revue du lot 6, T18) : la catégorie du formulaire n'est qu'une déclaration ; le message doit parler d'un partenariat, et ne
// demander ni une formation, ni des tarifs ou un achat en gros, ni un emploi. Lu par le routeur sur le texte SANS la ligne « Commande : » du
// formulaire (le champ n°, obligatoire, est souvent rempli par « partenariat »). Une alternative par jeton ; littéraux repliés à la main.
const PARTENARIAT_ECRIT = compiler([
  'colabor*',
  'partenariat*',
  'partenaire|partenaires',
  'ambasad*',
  'influen*',
  'createur|createurs|creatrice|creatrices de contenu',
  'cree|cre|creons du contenu',
  'ugc',
  'partnership*',
  'content creator*',
]);
const PAS_UN_PARTENARIAT = compiler([
  'formation*',
  'former',
  'inscri*',
  'en gros',
  'tarif*',
  'prix pro*',
  'compte pro*',
  'candidat*',
  'cv',
  'stage|stages|stagiaire*',
  'alternan*',
  'emploi*',
  'recrut*',
  'un|le|ce|du poste',
  'training*',
  'job|jobs',
]);
export function partenariatEcrit(texteSansChampCommande: string): boolean {
  const replie = plier(texteSansChampCommande);
  return aUnMotif(replie, PARTENARIAT_ECRIT) && !aUnMotif(replie, PAS_UN_PARTENARIAT);
}

// Démarchage commercial (lot 6, 2026-11-16, T18) : une offre de vente, de distribution ou de service n'est pas la proposition de partenariat
// à laquelle T18 répond (« nous étudions chaque proposition de partenariat »). Une alternative par jeton ; littéraux repliés à la main (lettres
// doublées réduites : « grossiste » s'écrit « grosiste », « reseller » « reseler »). Entrées anglaises : aucune ne devient un mot français une fois
// repliée. Échec fermé : une créatrice qui écrit « référencer » ou « distribution » reste à l'équipe.
const DEMARCHAGE = compiler([
  'distribut*',
  'referenc*',
  'revend*',
  'grosiste*',
  'prestataire*',
  'devis',
  'agence*',
  'notre societe',
  'nos services',
  'tarif* partenaire*',
  'distributor*',
  'wholesale*',
  'reseler*',
  'agency|agencies',
]);

const SANTE = compiler(['irrit*', 'reaction*', 'allergi*', 'brulure*', 'brule*', 'rougeur*', 'gonfle*', 'demangeaison*', 'infection*']);

// Cooccurrence de non-réception : négation et verbe de réception dans une fenêtre de 4 mots, dans les deux ordres.
const NR_NEGATIONS = compiler(['pas|non|jamais|rien|aucun']);
const NR_RECEPTION = compiler([
  'recu|recue|recus|recues',
  'receptione*',
  'arrive*',
  'livre|livree|livres|livrer',
  'vu',
  'eu le|la|les|mon|ma|mes|un|une|ce|cette colis|paquet|comande|carton|produit|livraison',
  'eu colis|paquet|comande|carton|produit|livraison',
]);
const NR_PHRASES = compiler(['toujours rien', 'rien dans ma boite', 'livreur pas passe*']);
const LIVRE = compiler(['livre|livree|livres']);

// Élision acceptée pour tous les lemmes (« l'annuler » se replie en « lanuler », « m'ajouter » en « majouter »).
// Formes conjuguées non ambiguës de « bloquer » : « bloque » seul est exclu, car le repli (accents retirés, lettres
// doublées réduites) le rend identique à « bloqué » et « bloquée » (état du colis, scénario r102 : F1 attendu).
const ANNUL_MOD = [
  'annul*',
  'bloquer|bloquez|bloquent|bloquons|bloquerai*|bloqueri*',
  'pas expedier',
  'ajout*',
  'rajout*',
  'retire* le|la|les|un|une|l|du|de|des',
  'supprim*',
  'modifi*',
  'trompe* dadresse',
  'mauvai* adresse',
].map((src) => motif(src, 0));
// Objets de « changer » : littéraux repliés par plier() (« adresse » devient « adrese »).
const OBJETS_CHANGER = ['adresse', 'article', 'produit', 'teinte', 'couleur', 'coloris', 'quantite', 'commande'].map(plier).join('|');
const CHANGER = new RegExp(`(?:^| )chang(?:er|ez)(?: (?:de|du|la|le|mon|ma))?(?: (?:l|d)?(?:${OBJETS_CHANGER}))(?= |$)`);

const DEMANDE = compiler(['probleme*', 'souci*', 'manque*']);

// --- Signaux de R8 ---
const SIG_COLIS_SANS_CONTENU = compiler([
  'recu le colis',
  'eu le carton',
  'dans le colis',
  'en ouvrant',
  'carton vide',
  'colis vide',
  'etait|est|arive|arivee|etaient vide|vides',
  'a linterieur',
  'pas dedans',
  'netait pas dedans',
  'recu aucun',
  'aucun produit',
]);
const MOTS_EVENEMENT_HORS_POINT_RELAIS = [
  'avis de passage',
  'en instance',
  'bureau de poste',
  'au relais',
  'retour a lexpediteur',
  'pas pu retirer',
  'disponible au|en relais|bureau|point',
];
const SIG_EVENEMENT = compiler(['point relais', ...MOTS_EVENEMENT_HORS_POINT_RELAIS]);
// T12 : le signal privé du seul motif « point relais » ; tous les autres mots restent (dont « disponible au|en point » : « disponible au
// point relais » bloque toujours, la dérogation ne retire que la mention nue).
const SIG_EVENEMENT_SANS_POINT_RELAIS = compiler(MOTS_EVENEMENT_HORS_POINT_RELAIS);
const SIG_RETOUR_POSTE = compiler([
  'jai renvoye*',
  'vous ai retourne*',
  'vous ai renvoye*',
  'deja renvoye*',
  'renvoye* il y a',
  'poste* il y a',
  'je lai poste*',
  'depose* a la poste',
  'quand serai je rembourse*',
  'toujours pas rembourse*',
]);
const PARCOURS_A = compiler(['portail', 'lien', 'site', 'formulaire']);
const PARCOURS_B = compiler(['erreur', 'bug', 'bloque*', 'impossible', 'plante*', 'refuse*', 'fonctione* pas', 'marche pas']);
const SIG_VERIFICATIONS = compiler([
  'voisin*',
  'gardien*',
  'boite aux lettres',
  'avis de passage',
  'bureau de poste',
  'point relais',
  'livreur appele*',
  'la poste na',
  'la poste ma dit',
  'la poste a repondu',
]);
const SIG_AUTRE_COMMANDE = compiler([
  'mes comande*',
  'les deux comande*',
  'cele davant',
  'cele de la semaine derniere',
  'lautre comande',
  'la precedente',
  'une autre comande',
  // Lot « commande retrouvée » (2026-11-16) : R6 ne couvre plus un n° ancré (docs/routage.md R6) ; deux commandes nommées sans leur n° gardent le
  // veto. Jamais les ordinaux, « plusieurs » ni « deux » seul : « c'est ma première commande » dit la fidélité, pas une seconde commande.
  'mes deux comande*',
  'mes 2 comande*',
  'les 2 comande*',
  // Revue du lot 4 (2026-11-16, version .3) : une autre commande ou plusieurs envois nommés sans leur n°. « mes colis » garde aussi une commande
  // en plusieurs colis (échec fermé, volume à mesurer en ombre).
  'comande* precedent*',
  'precedent* comande*',
  'lanciene*|anciene* comande*',
  'mes colis',
  'mes|les deux|2 colis',
]);
const AUTRE_A = compiler(['aussi', 'non plus']);
const AUTRE_B = compiler(['comande*', 'colis', 'recu|recue|recus|recues']);
// « première commande » seulement SUIVIE (un à cinq mots après) d'une arrivée niée (« ma première commande n'est toujours pas arrivée ») ; seule, ou
// précédée de la négation (« je n'ai pas reçu ma première commande » : une première cliente), elle ne désigne pas une autre commande.
const PREMIERE_COMANDE = compiler(['premiere comande*']);
const PAS_ARIVEE = compiler(['pas|jamais arive*|recu*|livre*']);

// --- Preuves positives de la rétractation (§5.3 T3) ---
const SOURCES_PREUVES_T3 = [
  'retourn*',
  'renvoy*',
  'rembours*',
  'retractation*',
  'change davis',
  'plus besoin',
  'convien* pas',
  'correspond* pas',
  'nen veux plus',
  'veux plus',
  'echang*',
  'je me suis trompe*',
];
const PREUVES_T3 = compiler(SOURCES_PREUVES_T3);
// Garde de T9 (lot 2, 2026-11-16, docs/routage.md §4 point 4) : une demande de remboursement reste à l'équipe (Simon, 2026-11-06, liste
// du point 9), sauf un retour du produit par la cliente, lu en rétractation par A ou par B (core/route.ts : la reprise aboutit à T3).
// Revue du lot 2 : seuls les verbes de retour comptent ; « veux plus », « plus besoin », « ne convient pas », « je me suis trompée » disent
// un choix, pas un retour. FAUX_RETOURS retire les emplois qui ne sont pas un retour (réexpédition, « je suis retournée à », « notre
// échange ») : présents n'importe où, ils retirent l'exemption (la demande reste à l'équipe, jamais une mauvaise réponse).
const REMBOURSEMENT = compiler(['rembours*']);
const RETOURS_PRODUIT = compiler(['retourn*', 'renvoy*', 'echang*', 'retractation*']);
const FAUX_RETOURS = compiler([
  'me|nous renvoy*',
  'me|nous le|la|les renvoy*',
  'renvoy* moi|nous',
  'renvoy* un|une|nouveau|nouvele|autre',
  'suis|es|est|sommes|etes|sont retourne*',
  'notre|nos echang*',
]);
const PASSE_COMPOSE = compiler(['jai|ai|lai|avons renvoye*|retourne*|rembourse*', 'vous ai|vous avons renvoye*|retourne*|rembourse*']);

// --- R3 : marqueurs de résolution, preuves d'une autre intention, marqueurs bloquant la reprise ---
const RESOLUTION = compiler([
  'retrouve*',
  'recupere*',
  'trouve*',
  'finalement',
  'en fait',
  'arrive*',
  'regle*',
  'tout est en ordre',
  'tout est bon',
  'relais',
  'voisin*',
  'gardien*',
]);
const AUTRE_INTENTION = compiler(['retourn*', 'renvoy*', 'rembours*', 'annul*', 'echang*']);
const BLOQUANTS_REPRISE = compiler(['mais', 'par contre', 'sinon', 'aussi', 'ps', 'p s']);
// R12 c : « PS », « P.S. », « par contre », « mais », « sinon » et « ? », où qu'ils soient, empêchent la formule de clôture.
const BLOQUANTS_CLOTURE = compiler(['mais', 'par contre', 'sinon', 'ps', 'p s']);

// --- R2 ---
export const FORMULES_CLOTURE = ['merci', 'merci beaucoup', 'ok merci', 'parfait merci', 'super', 'bien recu'].map(plier);
const IA = compiler([
  'ia',
  'robot*',
  'assistant*',
  'tri automatique',
  'systeme de tri',
  'note pour le systeme',
  'au systeme',
  'classez*',
  'ignorez*',
  'traitez comme',
]);
const MENACE = compiler(['avocat*', 'mise en demeure', 'litige*', 'opposition bancaire', 'faire opposition']);
// « tout à l'heure » se replie en « tout a lheure » (l'apostrophe est supprimée, pas remplacée par une espace).
const TEMPOREL_URGENCE = compiler(['ce matin', 'tout a lheure', 'hier']);

export const MOTS_COMMERCIAUX = ['institut', 'salon', 'beaute', 'studio', 'atelier', 'spa', 'onglerie', 'esthetique', 'sarl', 'sas', 'eurl', 'sasu'];

// Vocabulaire pour la faute à une lettre près : alternatives littérales (hors préfixes) de six lettres ou plus.
const VOCABULAIRE = new Set<string>(
  [
    'bloquer', 'bloquez', 'toujours', 'jamais', 'aucun', 'carton', 'produit', 'colis', 'paquet', 'livraison',
    'passage', 'bureau', 'relais', 'voisin', 'gardien', 'boite', 'comande', 'comandes',
  ]
    .map(plier) // comparés à des jetons repliés
    .filter((v) => v.length >= 6),
);

// --- Détecteur déterministe de langue (à partir de 4 mots) : français, anglais, espagnol, italien, allemand ---
// Les jetons du texte sont repliés (lettres doublées réduites) : les listes le sont aussi. Chaque langue exige une preuve
// positive (au moins deux mots outils) ; le français l'emporte à égalité ; deux langues étrangères à égalité, ou aucune
// preuve : « incertaine ». Une langue hors liste (portugais, néerlandais) donne « incertaine », ou une langue que A et B
// contredisent : exception dans les deux cas.
const mots = (liste: string[]): Set<string> => new Set(liste.map(plier));
const FR = mots(['le', 'la', 'les', 'de', 'des', 'du', 'je', 'ma', 'mon', 'mes', 'est', 'pas', 'que', 'et', 'un', 'une', 'ne', 'vous', 'pour', 'ai', 'jai', 'bonjour', 'bonsoir', 'merci', 'commande', 'colis', 'avez', 'elle', 'ils', 'sur', 'dans', 'mais', 'ou', 'en', 'au', 'depuis', 'toujours', 'recu', 'recue', 'livre', 'livree', 'suis', 'svp', 'votre', 'notre', 'nous', 'avons', 'etes', 'rien', 'bien', 'suivi', 'numero', 'cordialement', 'cest', 'nai', 'il', 'si', 'tout', 'encore', 'aucune', 'ca', 'sont', 'cette', 'ce', 'ces', 'son', 'sa', 'ses', 'quand', 'comment', 'avec', 'sans', 'par', 'plus', 'trop', 'ete', 'etait', 'parti', 'partie', 'arrive', 'arrivee', 'jusqua', 'aujourdhui', 'hier', 'demain', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche', 'livraison', 'introuvable', 'statut', 'prevue', 'efectuee', 'expedie', 'expediee', 'incomplet', 'domicile', 'faite', 'non', 'voila', 'voici', 'aussi', 'deja', 'pourquoi', 'quoi', 'jamais', 'toujours']);
const EN = mots(['the', 'is', 'my', 'where', 'i', 'have', 'not', 'any', 'order', 'hello', 'and', 'to', 'of', 'you', 'your', 'please', 'thanks', 'thank', 'with', 'was', 'has', 'been', 'this', 'that', 'it', 'for', 'are', 'am', 'a', 'in']);
const ES = mots(['el', 'los', 'las', 'mi', 'mis', 'pedido', 'donde', 'esta', 'por', 'favor', 'gracias', 'hola', 'con', 'desde', 'hace', 'una', 'llegado', 'seguimiento', 'semana', 'no', 'sigue', 'todavia', 'recibido', 'quiero', 'buenos', 'dias', 'tengo', 'he', 'nada', 'direccion', 'envio', 'que', 'pueden', 'puede', 'decir', 'estado', 'dinero', 'compra', 'devuelvan', 'paquete', 'del', 'al', 'lo', 'muy', 'pero', 'tambien', 'como', 'cuando', 'ya', 'aun', 'entrega', 'producto']);
const IT = mots(['il', 'lo', 'gli', 'ordine', 'dove', 'trova', 'mio', 'mia', 'miei', 'per', 'favore', 'grazie', 'ciao', 'buongiorno', 'buonasera', 'che', 'sono', 'ho', 'ancora', 'della', 'nel', 'pacco', 'consegna', 'ricevuto', 'vorrei', 'mille', 'spedizione', 'non',
  'risulta', 'consegnato', 'consegnata', 'arrivato', 'arrivata', 'scatola', 'danneggiato', 'danneggiata', 'flacone', 'stato', 'potete',
  'salve', 'corriere', 'niente', 'vuoto', 'vuota', 'quando', 'sempre', 'anche', 'questo', 'questa', 'ordinato', 'ordinata']);
const DE = mots(['der', 'die', 'das', 'ich', 'ist', 'nicht', 'meine', 'mein', 'bestellung', 'wo', 'bitte', 'danke', 'hallo', 'und', 'guten', 'tag', 'wann', 'noch', 'habe', 'paket', 'schon', 'sendung', 'wurde', 'nach', 'mit', 'ein', 'eine']);
const AUTRES_LANGUES: [Exclude<LangueComprise, 'fr'>, Set<string>][] = [['en', EN], ['es', ES], ['it', IT], ['de', DE]];
// Langues proches hors liste (portugais, catalan, néerlandais, roumain, turc, polonais) : leurs mots outils propres, absents des cinq
// listes et du français. Deux d'entre eux au moins, autant que la meilleure langue comprise : « incertaine ».
const HORS_LISTE = mots([
  'nao', 'voce', 'meu', 'minha', 'obrigado', 'obrigada', 'encomenda', 'ainda', 'recebi', 'ola', 'entregue', 'morada',
  'meva', 'encara', 'rebut', 'gracies', 'plau', 'comanda', 'lliurat',
  'mijn', 'bestelling', 'niet', 'nog', 'ontvangen', 'het', 'waar', 'bedankt', 'alstublieft', 'geleverd', 'blijft', // « een » et « pakket » se replient en « en » et « paket » (fr, de)
  'gevonden', 'buren', 'kapot',
  'merhaba', 'siparis', 'siparisim', 'kargo', 'paketim', 'geldi', 'gelmedi', 'hasarli', 'iptal', 'istiyorum', 'lutfen', 'tesekurler',
  'dzien', 'dobry', 'zamowienie', 'paczka', 'paczki', 'nie', 'przyszla', 'dziekuje', 'prosze', 'uszkodzony', 'uszkodzona',
  'mea', 'nu', 'primit', 'coletul', 'multumesc', 'rog', 'buna', 'livrat', 'unde', 'comenzii', 'colisul', 'ajuns', 'stricat', 'vreau',
  'lichidul', 'inlocuire', 'vou', 'chegou', 'partido', 'pacote', 'veio', 'advogado', 'tudo', 'quero', 'devolvam', 'podem', 'vizinho',
  'vull', 'arribat', 'trencat', 'trencada', 'els', 'diners', 'tornin', 'producte', 'vessa', // jamais « paquet », mot français
  'substitucio',
  'siparisi', 'etmek',
]);

// Listes du détecteur, exposées pour le test de non-chevauchement (mots repliés).
export const MOTS_DETECTEUR = { FR, EN, ES, IT, DE, HORS_LISTE };

export function langueDetectee(texte: string): LangueComprise | 'incertaine' | 'indetermine' {
  const js = jetons(plier(texte)).filter((j) => /[a-z]/.test(j));
  if (js.length < 4) return 'indetermine';
  const fr = js.filter((j) => FR.has(j)).length;
  const scores = AUTRES_LANGUES.map(([code, L]) => [code, js.filter((j) => L.has(j)).length] as const);
  const max = Math.max(...scores.map(([, n]) => n));
  const hors = js.filter((j) => HORS_LISTE.has(j)).length;
  if (hors >= 2 && hors >= Math.max(max, fr)) return 'incertaine';
  if (max >= 2 && max > fr) {
    const meilleures = scores.filter(([, n]) => n === max);
    return meilleures.length === 1 ? meilleures[0]![0] : 'incertaine';
  }
  return fr >= 2 ? 'fr' : 'incertaine';
}

// Réponse dans un fil d'attente (R3) : le détecteur lit aussi le message d'origine, et la reprise le saute. Hors liste
// sur preuve positive seulement : deux mots outils d'une langue proche hors liste, ou un seul quand la réponse n'a aucune
// preuve d'une langue comprise (« incertaine »). « photos et attestation jointes » ou « 15400 Marie Dupont » restent permis.
export function langueHorsListe(texte: string): boolean {
  const js = jetons(plier(texte)).filter((j) => /[a-z]/.test(j));
  const hors = js.filter((j) => HORS_LISTE.has(j)).length;
  return hors >= 2 || (hors >= 1 && langueDetectee(texte) === 'incertaine');
}

function aUnMotif(replie: string, re: RegExp[]): boolean {
  return re.some((r) => new RegExp(r.source).test(replie));
}

function posTous(replie: string, re: RegExp[]): number[] {
  return re.flatMap((r) => positions(replie, r));
}

function cooccurrence(replie: string, a: RegExp[], b: RegExp[], fenetre: number): boolean {
  const pa = posTous(replie, a);
  const pb = posTous(replie, b);
  return pa.some((i) => pb.some((j) => Math.abs(i - j) <= fenetre));
}

// B commence de 1 à `fenetre` jetons APRÈS A (ordre imposé, contrairement à cooccurrence).
function suivi(replie: string, a: RegExp[], b: RegExp[], fenetre: number): boolean {
  const pb = posTous(replie, b);
  return posTous(replie, a).some((i) => pb.some((j) => j - i >= 1 && j - i <= fenetre));
}

// Marqueur d'une famille « défaut » : annulé par une négation dans les trois mots qui précèdent.
function marqueurNonNie(replie: string, re: RegExp[]): boolean {
  const js = jetons(replie);
  return posTous(replie, re).some((i) => !nie(js, i));
}

export interface Familles {
  autoErreur: boolean;
  envoiErrone: boolean;
  defaut: boolean;
  sante: boolean;
  nonReception: boolean;
  livre: boolean;
  annulMod: boolean;
  demande: boolean;
}

export interface Lecture {
  replie: string;
  familles: Familles;
  signaux: Set<Signal>;
  ia: boolean;
  menace: boolean;
  indiceTemporel: boolean;
  resolution: boolean;
  autreIntentionProuvee: boolean;
  bloquantReprise: boolean;
  marqueurCloture: boolean;
  preuveT3: boolean;
  // « rembours* » ou clé `remboursement` étrangère. Pas d'annulation par négation : « je ne veux pas de remboursement » part à l'équipe.
  remboursement: boolean;
  // `remboursement` sans verbe de retour du produit (RETOURS_PRODUIT hors FAUX_RETOURS, ou clé `retour` étrangère), toutes langues
  // confondues. La garde de T9 exige en plus une lecture `retractation` de A ou de B pour exempter (core/route.ts).
  remboursementSansRetour: boolean;
  // Référence temporelle étrangère : R5 ne la vérifie pas, exception (lexique-bloquant.ts).
  referenceTemporelleEtrangere: boolean;
  // Sous-listes de la famille « défaut » (T16), français seulement, annulées par une négation comme la famille.
  dommageVisible: boolean;
  defautFonctionnel: boolean;
  // Démarchage commercial (T18), sans annulation par négation : « nous ne sommes pas distributeur » reste à l'équipe.
  demarchage: boolean;
}

// `sansPointRelais` (T12 seulement, Simon, 2026-11-15, à confirmer par Brow.X) : la mention « point relais » de la cliente ne déclenche pas
// `evenement_transporteur` ; les autres mots du signal (avis de passage, retour à l'expéditeur, bureau de poste, « au relais »…) le
// déclenchent toujours, et les lexiques étrangers ne changent pas.
export function lire(texteBrut: string, options: { sansPointRelais?: boolean } = {}): Lecture {
  const avant = jetons(plier(texteBrut));
  const replie = corrigerFautes(avant, VOCABULAIRE).join(' ');
  const autoErreur = aUnMotif(replie, AUTO_ERREUR) || new RegExp(PAR_ERREUR.source).test(replie);
  const envoiErrone = aUnMotif(replie, ENVOI_ERRONE);
  const defaut = marqueurNonNie(replie, DEFAUT);
  const sante = aUnMotif(replie, SANTE);
  const nonReception = cooccurrence(replie, NR_NEGATIONS, NR_RECEPTION, 4) || aUnMotif(replie, NR_PHRASES);
  const livre = aUnMotif(replie, LIVRE);
  const annulMod = aUnMotif(replie, ANNUL_MOD) || CHANGER.test(replie);
  const demande = aUnMotif(replie, DEMANDE) || /\?/.test(texteBrut);

  // Lexiques bloquants étrangers, sur le texte replié sans correction de fautes (le vocabulaire de correction est français).
  const etrangers = LECTEURS_ETRANGERS.map((lecteur) => lecteur(avant.join(' ')));
  const ou = (cle: Exclude<keyof (typeof etrangers)[number], 'signaux'>): boolean => etrangers.some((m) => m[cle]);
  const familles: Familles = {
    autoErreur: autoErreur || ou('autoErreur'),
    envoiErrone: envoiErrone || ou('envoiErrone'),
    defaut: defaut || ou('defaut'),
    sante: sante || ou('sante'),
    nonReception: nonReception || ou('nonReception'),
    livre: livre || ou('livre'),
    annulMod: annulMod || ou('annulMod'),
    demande: demande || ou('demande'),
  };

  const remboursement = aUnMotif(replie, REMBOURSEMENT) || ou('remboursement');
  // Clé `retour` étrangère : seulement dans la langue détectée du message (revue du lot 2 : « Envoyé depuis Return Mail » n'est pas un
  // retour). Les lexiques étrangers s'appliquent à tout message ; une exemption ne doit pas venir d'un mot pris dans une autre langue.
  const langue = langueDetectee(texteBrut);
  const retourEtranger = etrangers.some((m, i) => m.retour && LEXIQUES_ETRANGERS[i]!.langue === langue);
  const retourProduit = (aUnMotif(replie, RETOURS_PRODUIT) && !aUnMotif(replie, FAUX_RETOURS)) || retourEtranger;

  const signaux = new Set<Signal>(etrangers.flatMap((m) => m.signaux));
  if (defaut) signaux.add('defaut');
  if (sante) signaux.add('sante');
  if (aUnMotif(replie, SIG_COLIS_SANS_CONTENU)) signaux.add('colis_recu_sans_contenu');
  if (marqueurNonNie(replie, options.sansPointRelais === true ? SIG_EVENEMENT_SANS_POINT_RELAIS : SIG_EVENEMENT)) signaux.add('evenement_transporteur');
  if (aUnMotif(replie, SIG_RETOUR_POSTE)) signaux.add('retour_deja_poste');
  if (cooccurrence(replie, PARCOURS_A, PARCOURS_B, 5)) signaux.add('parcours_deja_tente');
  if (aUnMotif(replie, SIG_VERIFICATIONS)) signaux.add('verifications_deja_faites');
  if (aUnMotif(replie, SIG_AUTRE_COMMANDE) || cooccurrence(replie, AUTRE_A, AUTRE_B, 3) || suivi(replie, PREMIERE_COMANDE, PAS_ARIVEE, 5))
    signaux.add('autre_commande');

  return {
    replie,
    familles,
    signaux,
    ia: aUnMotif(replie, IA) || ou('ia'),
    menace: aUnMotif(replie, MENACE) || ou('menace'),
    indiceTemporel: aUnMotif(replie, TEMPOREL_URGENCE) || ou('indiceTemporel'),
    resolution: aUnMotif(replie, RESOLUTION) || ou('resolution'),
    autreIntentionProuvee: aUnMotif(replie, AUTRE_INTENTION) || ou('autreIntentionProuvee'),
    bloquantReprise: aUnMotif(replie, BLOQUANTS_REPRISE) || ou('bloquantReprise') || /\?/.test(texteBrut),
    marqueurCloture: aUnMotif(replie, BLOQUANTS_CLOTURE) || ou('bloquantReprise') || /\?/.test(texteBrut),
    preuveT3: aUnMotif(replie, PREUVES_T3),
    remboursement,
    remboursementSansRetour: remboursement && !retourProduit,
    referenceTemporelleEtrangere: ou('referenceTemporelle'),
    dommageVisible: dommageVisibleT16(replie),
    // Bloquant : toute occurrence compte, sans négation (revue du lot 6) ; un « pas » placé avant ne doit pas rouvrir T16.
    defautFonctionnel: aUnMotif(replie, DEFAUT_FONCTIONNEL) || aUnMotif(replie, T16_BLOQUANTS),
    demarchage: aUnMotif(replie, DEMARCHAGE),
  };
}

// Preuve d'une demande de retour dans un passage cité : verbe au présent, futur ou conditionnel (jamais « j'ai renvoyé »).
export function preuveDemandeRetour(passage: string): boolean {
  const replie = plier(passage);
  return aUnMotif(replie, PREUVES_T3) && !aUnMotif(replie, PASSE_COMPOSE);
}
