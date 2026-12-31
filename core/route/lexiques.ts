// Lexiques versionnés du routage (spec §2.1 et R2, R3, R8). Chaque entrée est un motif replié (voir texte.ts) :
// un veto bloque, il ne choisit jamais. Version du lexique : 2026-11-06.
import type { Signal } from './types.ts';
import { sansNumeroTva } from '../tva.ts';
import { compilerLexique, compilerTemoins, plagesCooccurrence, type CleTemoin, type LexiqueBloquant } from './lexique-bloquant.ts';
import { LEXIQUE_DE } from './lexique-de.ts';
import { LEXIQUE_EN } from './lexique-en.ts';
import { LEXIQUE_ES } from './lexique-es.ts';
import { LEXIQUE_IT } from './lexique-it.ts';
import { contient, corrigerFautes, jetons, motif, NEGATIONS, nie, plages, plier, positions, type Plage } from './texte.ts';

export const VERSION_LEXIQUES = '2026-11-17.8'; // .8 du 17 : revue adverse du lot 12 (T20 vocabulaire fermé, T22 achat déjà fait) ; .7 du 17 : lot 12 (T19 DELAI_DEMANDE et EXPRESS, T20 douane, T21 boutique physique, T22 obtention des produits) ; .6 du 17 : revue adverse de l'annonce, tour 2 (autre commande évoquée par un ordinal ou un adjectif d'altérité : autreCommandeEvoqueeAnnonce) ; .5 du 17 : arbitrage (porte du suivi retirée, pictogramme ignoré, signature après formule de politesse) ; .4 du 17 : revue adverse, tour 4 (nombres admis de T13 et T16, champ « Commande » de T18, pictogramme hors vocabulaire) ; .3 du 17 : revue adverse, tour 3 (vocabulaire fermé du suivi, signature par noms connus, T13 sans négation, T16 par proposition, T9 retour sans négation et à objet unique) ; .2 du 17 : revue adverse (vocabulaires fermés de T9, T13, T16 et T18, retour construit, proposition de partenariat, plusieurs commandes évoquées) ; .1 du 17 : revue finale (argent rendu élargi et retour nié, T16 et T18 par condition positive, symptômes de santé) ; .2 : lot 4 (« mes deux commandes », « mes 2 commandes », « les 2 commandes ») ; .3 : revue du lot 4 (autre commande, plusieurs envois, fr en es it) ; .4 : lot 6 (DEFAUT découpé en dommage visible et défaut fonctionnel, DEMARCHAGE) ; .5 : revue du lot 6 (T16 : « ouvert » hors dommage visible, rien et aucun, emballage, T16_BLOQUANTS ; T18 : PARTENARIAT_ECRIT, PAS_UN_PARTENARIAT, agence)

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
// PRO-PARTENARIAT-1202 (T31, décision 33) : un mot de dommage écrit, sans la condition positive de T16 (« cassé et ne fonctionne plus » : dommageVisibleT16
// est faux dès qu'une négation est lue) ; la vidéo n'est demandée que pour un défaut de fonctionnement sans dommage.
export const dommageEcrit = (texteBrut: string): boolean => aUnMotif(plier(texteBrut.normalize('NFKC')), DOMMAGE_VISIBLE);
const DEFAUT = [...DOMMAGE_VISIBLE, ...compiler(['ouvert|ouverts|ouverte|ouvertes', 'defectueu*']), ...DEFAUT_FONCTIONNEL];

// Lecture propre à T16 (revue du lot 6, 2026-11-16) : la famille DEFAUT ci-dessus, qui sert de veto à toutes les intentions, ne change pas.
// (1) « ouvert » n'est pas un dommage visible : c'est souvent le geste de la cliente (« je l'ai ouverte, rien n'est cassé ») ; il reste dans DEFAUT.
// (2) Négation et emballage : remplacés par la condition positive de la revue finale (dommageVisibleT16, plus bas).
// (3) T16_BLOQUANTS refuse T16 dès qu'une occurrence existe, sans négation (« je ne sais pas, la pompe fonctionne pas » : le « pas » d'avant ne
//     l'efface plus) : défaut fonctionnel élargi (plus, jamais, rien ne sort, ne prend pas, assouplir, effet) et produits intacts. « En bon état »
//     n'y est pas : « colis en bon état mais flacon cassé » est un dommage visible ; « colis écrasé » seul est écarté par l'emballage.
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
  // Revue finale (2026-11-17) : une pompe « bloquée » ou « coincée » est un défaut de fonction.
  'bloque*|coince*',
]);

// Revue finale (2026-11-17) : la lecture précédente énumérait des refus (négation à trois mots, emballage à trois mots) et échouait ouverte
// (« je ne pense pas que le flacon soit cassé », « mon colis est arrivé complètement abîmé », « le casse » italien, « ça pique, j'ai des plaques »).
// Condition POSITIVE, échec fermé : message en français (langue détectée), sans « ? », et sans aucun mot de REFUS_T16 (négation, question sur l'état,
// usage ou durée, partie du corps, photo déjà évoquée) ; puis un dommage visible lu dans une proposition (règle du tour 3, plus bas : produit
// PRODUITS_T16 avant lui à dix mots au plus, aucun emballage EMBALLAGES_T16 avant lui). « Le colis est arrivé en bon état mais
// le flacon est cassé » reste T16 ; « le colis est écrasé » seul, non. Les symptômes vont à la famille santé (veto urgent).
const PRODUITS_T16 = compiler([
  'flacon*', 'tube|tubes', 'pot|pots', 'pompe*', 'bouchon*', 'capuchon*', 'couvercle*', 'pinceau*', 'brosse*', 'goupillon*', 'pince|pinces',
  'produit|produits', 'teinture*', 'colle|coles', 'gel|gels', 'lotion*', 'creme*', 'serum*', 'bouteille*', 'fiole*', 'palette*', 'crayon*',
  'recharge*', 'applicateur*', 'embout*', 'spatule*', 'miroir*', 'pipette*', 'soin|soins',
]);
const EMBALLAGES_T16 = compiler([
  'colis', 'carton|cartons', 'paquet|paquets', 'emballage*', 'boite|boites', 'enveloppe*', 'envelope*', 'sachet*', 'colissimo', 'coffret*',
  'etui|etuis', 'blister*', 'papier*', 'film', 'livraison*',
]);
const REFUS_T16 = compiler([
  // négation, où qu'elle soit
  'ne|pas|non|jamais|rien|aucun|aucune|sans|ni|guere|nest|netait|nai|navais|navait|nont|nen|ny',
  // question ou doute sur l'état
  'si|comment|pourquoi|estce|savoir|normal*|douteu*|bizare*',
  'est ce',
  // usage, durée, usure
  'utilis*|usage*|aplication*|aplique*|pose|poses|poser|apres|depuis|fois|jour|jours|semaine*|mois|an|ans|anee*|sest|devenu*|vieil*|temps|use*',
  'au bout',
  'se sont',
  // partie du corps (contact du produit) : jamais une demande de photos
  'doigt*|yeux|oeil|peau|visage|paupiere*|main|mains|levre*|bouche|nez|joue|joues|front|cou',
  // photo déjà évoquée ou jointe
  'photo*|image*|deja|joint|jointe|jointes',
  'ci joint*',
]);
// Revue adverse, tour 3 (2026-11-17) : le nom le plus proche AVANT le dommage laissait passer « la boîte du flacon est abîmée », « le colis avec
// les flacons est arrivé écrasé » (le dommage porte sur l'emballage). Condition POSITIVE : le dommage est lu dans une PROPOSITION (ponctuation
// du texte brut, ou « mais ») qui nomme un produit avant lui et AUCUN emballage avant lui. « Le colis est arrivé en bon état mais le flacon est cassé »
// reste T16 ; « la boîte de la teinture est abîmée, mais le tube en bon état » non.
function dommageVisibleT16(texteBrut: string, replie: string): boolean {
  if (langueDetectee(texteBrut) !== 'fr' || /[?¿]/.test(texteBrut) || aUnMotif(replie, REFUS_T16)) return false;
  return texteBrut.split(/[.,;:!…\n()«»"]+|(?<![\p{L}])mais(?![\p{L}])/iu).some((proposition) => {
    const r = plier(proposition);
    const emballages = posTous(r, EMBALLAGES_T16);
    const produits = posTous(r, PRODUITS_T16);
    // Aucun emballage AVANT le dommage dans la proposition (« le tube fuit dans la boîte » reste T16 : la boîte vient après).
    return posTous(r, DOMMAGE_VISIBLE).some((i) => !emballages.some((j) => j < i) && produits.some((j) => j < i && i - j <= 10));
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
// Revue finale (2026-11-17) : T18 partait sur « ce n'est pas un partenariat, je veux acheter », « où acheter le kit ? », une collaboration
// impayée, un achat en gros (« in bulk », « al por mayor », « all'ingrosso »), une agence anglaise. Condition POSITIVE, échec fermé :
// (1) une auto-présentation de créatrice à la première personne (je, j', I, my… à quatre mots au plus d'un mot d'identité : créatrice,
// influenceuse, ambassadrice, contenu, UGC, blog, abonnés…) ; (2) aucune négation, où qu'elle soit (« n'hésitez pas » seul est admis, formule
// de politesse) ; (3) aucun mot d'argent, d'achat, de prix ou de revente, toutes langues ; (4) aucune voix d'entreprise (nous, notre, our, we,
// wir…) ; (5) aucune demande de cours (masterclass, académie, atelier).
const PREMIERE_PERSONNE = compiler(['je|jai|jaimerais|jaime|moi|i|im|ive|my|yo|soy|io|sono|ich|bin']);
const IDENTITE_CREATRICE = compiler([
  'createur|createurs|creatrice|creatrices|cree|cre', 'influen*', 'ambasad*', 'contenu*', 'ugc', 'blog*', 'youtub*', 'instagram*', 'tiktok*',
  'abone*', 'followers', 'content', 'creator*', 'influencer*', 'blogger*',
]);
const NEGATIONS_T18 = compiler(['ne|pas|non|jamais|rien|aucun|aucune|sans|ni|nest|netait|nai|navais|navait|nont|nen|ny|not|dont|no|never|nunca|mai|nicht|kein*']);
const ARGENT_ACHAT = [
  ...compiler([
    'achat*|achet*|acheter|comande*|comander|paye*|paie*|paiement*|payer|regle*|virement*|factur*|remise*|reduction*|promo*|code*|prix|gros|stock*',
    'vendre|vend|vends|vendons|vendez|vente|ventes|salon|institut|boutique*|magasin*|revendeu*',
    'buy*|bought|purchas*|price*|pricing|rate|rates|fee|fees|pay|paid|payment*|invoice*|discount*|bulk|order|orders|shop|store|team|offer|offers|package*',
    'comprar|compra|precio*|mayor|acquist*|prezz*|kaufen|preis*|rabat*|groshandel*',
    'masterclas*|academi*|cours|atelier*|workshop*|ecole*',
  ]),
  /(?:^| )[a-z]*ingros[a-z]*(?= |$)/g,
];
const VOIX_ENTREPRISE = compiler(['nous|notre|nos|our|we|us|company|firm|nuestra|nuestro|nosotros|noi|nostra|nostro|wir|unser*']);
// Candidat (lot 6) : un mot de partenariat, aucune demande de formation, de tarifs, d'achat en gros ou d'emploi. Sert à entrer dans la branche T18,
// où le démarchage garde son motif propre ; la réponse elle-même exige partenariatPositif.
export function partenariatEcrit(texteSansChampCommande: string): boolean {
  const replie = plier(texteSansChampCommande);
  return aUnMotif(replie, PARTENARIAT_ECRIT) && !aUnMotif(replie, PAS_UN_PARTENARIAT);
}
// Voix d'une entreprise (nous, our, we, wir…) : une offre, pas la proposition d'une créatrice ; lue comme démarchage par le routeur.
export function voixEntreprise(texteSansChampCommande: string): boolean {
  return aUnMotif(plier(texteSansChampCommande), VOIX_ENTREPRISE);
}
export function partenariatPositif(texteSansChampCommande: string): boolean {
  const replie = plier(texteSansChampCommande).replace(/(?:^| )n?hesitez pas(?= |$)/g, ' ');
  return (
    partenariatEcrit(texteSansChampCommande) && cooccurrence(replie, PREMIERE_PERSONNE, IDENTITE_CREATRICE, 4) &&
    !aUnMotif(replie, NEGATIONS_T18) && !aUnMotif(replie, ARGENT_ACHAT) && !aUnMotif(replie, VOIX_ENTREPRISE)
  );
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

// Revue finale (2026-11-17) : symptômes décrits sans le mot savant (« ça pique, j'ai des plaques », « mes yeux pleurent »). Échec fermé : ces mots
// rendent la demande urgente et la laissent à l'équipe, quelle que soit l'intention. Jamais « bouton » (celui d'une pompe).
const SANTE = compiler([
  'irrit*', 'reaction*', 'allergi*', 'brulure*', 'brule*', 'rougeur*', 'gonfle*', 'demangeaison*', 'infection*',
  'pique|piquent|piquait|picot*', 'plaque|plaques', 'pleur*', 'larme|larmes', 'grate|gratent|gratait', 'douleur*', 'enfle*', 'eczema*',
  'urticaire*', 'oedeme*', 'medecin*', 'dermato*', 'pharmacie*', 'pharmacien*',
]);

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
  'eu le carton',
  'dans le colis',
  'en ouvrant',
  'carton vide',
  'colis vide',
  'etait|est|arive|arivee|etaient vide|vides',
  'a linterieur',
  'pas dedans',
  'netait pas dedans',
  'aucun produit',
]);
// NON-RECU-1224 : « je n'ai jamais reçu le colis », « je n'ai reçu aucun colis » (ou aucun mail, aucun suivi) disent que le colis manque, pas qu'il est
// vide : ce signal arrêtait à tort la réponse du livré non reçu (4 messages réels sur 4 au 2026-12-24). « Pas reçu le colis complet » garde le signal.
const SIG_RECU_LE_COLIS = compiler(['recu le colis']);
const SIG_RECU_COLIS_PARTIEL = compiler(['recu le colis complet|entier|incomplet', 'recu le colis en entier|entiere']);
const SIG_RECU_AUCUN = compiler(['recu aucun']);
const SIG_RECU_AUCUN_ENVOI = compiler(['recu aucun colis|carton|paquet|mail|email|code|suivi|message|sms|avis|numero|lien', 'recu aucun e mail']);
// Négation du verbe « reçu » seulement : juste avant lui, ou séparée par ces mots. « Ce n'est pas normal, j'ai reçu le colis » : reçu, le signal reste.
const ENTRE_NEGATION_ET_RECU = new Set(['encore', 'toujours', 'bien', 'du', 'tout', 'avoir'].map(plier));
function recuNie(js: string[], recu: number): boolean {
  let i = recu - 1;
  while (i >= 0 && ENTRE_NEGATION_ET_RECU.has(js[i]!)) i--;
  return i >= 0 && NEGATIONS.includes(js[i]!);
}
function plagesSansContenu(replie: string): Plage[] {
  const de = (re: RegExp[]): Plage[] => re.flatMap((r) => plages(replie, r));
  const js = jetons(replie);
  const envois = new Set(de(SIG_RECU_AUCUN_ENVOI).map((x) => x.debut));
  return [...de(SIG_COLIS_SANS_CONTENU), ...de(SIG_RECU_COLIS_PARTIEL), ...de(SIG_RECU_LE_COLIS).filter((x) => !recuNie(js, x.debut)), ...de(SIG_RECU_AUCUN).filter((x) => !envois.has(x.debut))];
}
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
const MOTS_VERIFICATIONS_HORS_POINT_RELAIS = [
  'voisin*',
  'gardien*',
  'boite aux lettres',
  'avis de passage',
  'bureau de poste',
  'livreur appele*',
  'la poste na',
  'la poste ma dit',
  'la poste a repondu',
];
const SIG_VERIFICATIONS = compiler(['point relais', ...MOTS_VERIFICATIONS_HORS_POINT_RELAIS]);
// T12, T59 (POURQUOI-1216) : la dérogation du point relais retire aussi la mention nue de « vérifications déjà faites » ; sans cela, le même mot
// bloquait encore par l'autre signal (T7, T13) et la dérogation ne servait à rien. Les autres mots restent.
const SIG_VERIFICATIONS_SANS_POINT_RELAIS = compiler(MOTS_VERIFICATIONS_HORS_POINT_RELAIS);
const SIG_AUTRE_COMMANDE = compiler([
  'mes comande*',
  'les deux comande*',
  'cele davant',
  'cele de la semaine derniere',
  'lautre comande',
  'la precedente',
  'une autre comande',
  // Lot « commande retrouvée » (2026-11-16), second filet depuis la revue finale (2026-11-17, R6 sur le fait) : deux commandes nommées sans leur n°
  // gardent l'exception même quand l'autre est terminée. Jamais les ordinaux, « plusieurs » ni « deux » seul : « c'est ma première commande » dit la fidélité, pas une seconde commande.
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
// Revue finale (2026-11-17) : le seul « rembours* » laissait partir T9 sur « rendez-moi mon argent », « rembourcer », « ranbourser ». La garde
// lit désormais toute la famille de l'argent rendu, fautes comprises : radical flou r[ae][mn]bou?r[cs] (rembours, rembourc, ranbours, rambours,
// rembors), « argent », « un avoir », « bon d'achat », dédommagement, indemnisation, restitution. Échec fermé : « teinte argent » ou « un avoir »
// mal lu ne coûtent qu'une T9 (la demande va à l'équipe). Les mots étrangers sont dans la clé `remboursement` de chaque lexique-xx.ts.
const REMBOURSEMENT = [
  ...compiler(['rembours*', 'argent|largent|dargent', 'un|mon avoir', 'bon|bons dachat', 'dedomag*', 'indemni*', 'restitu*', 'geste comercial']),
  /(?:^| )[ldjnsmt]?r[ae][mn]bou?r[cs][a-z]*(?= |$)/g,
];
const RETOURS_PRODUIT = compiler(['retourn*', 'renvoy*', 'echang*', 'retractation*']);
// Négation d'un verbe de retour (revue finale, 2026-11-17) : « je ne veux pas retourner », « pas d'échange », « je refuse de renvoyer »,
// « plutôt que de retourner ». Fenêtre de quatre mots avant le verbe ; une occurrence niée n'exempte pas.
const NEGATIONS_RETOUR = new Set(['non', 'pas', 'jamais', 'sans', 'ni', 'ne', 'rien', 'aucun', 'aucune', 'plutot']);
// Retour nié comme nom (« sans retour », « pas de retour », « aucun échange ») : où qu'il soit, il retire l'exemption.
const RETOUR_NIE = compiler(['sans|pas|aucun|aucune|ni|non retour*|renvoi*|echange*', 'pas de retour*|renvoi*|echange*']);
function retourNonNie(replie: string): boolean {
  if (aUnMotif(replie, RETOUR_NIE)) return false;
  const js = jetons(replie);
  return posTous(replie, RETOURS_PRODUIT).some((i) =>
    !js.slice(Math.max(0, i - 4), i).some((j) => NEGATIONS_RETOUR.has(j) || j.startsWith('refus') || j.startsWith('evit')));
}
// Revue adverse (2026-11-17) : la fenêtre de quatre mots et FAUX_RETOURS énuméraient des refus (« pas question de vous le renvoyer », « aucune
// envie de devoir le retourner », « on m'a renvoyée vers vous », « je garde le coffret »). Condition POSITIVE, exigée EN PLUS de retourNonNie :
// une demande de retour CONSTRUITE dans une même proposition (ponctuation du texte brut) : verbe de retour (jamais « rétractation », qui ne
// prouve aucun retour) précédé, à deux clitiques au plus (vous, le, la, les, l', lui), d'un verbe de souhait de la cliente (souhaite, voudrais,
// veux, aimerais, peux, puis-je, comment) ou du sujet « je » ; son objet est un clitique (le, la, les, l') ou un produit dans les trois mots qui
// suivent ; aucune négation dans la proposition avant le verbe. Sinon, la demande d'argent reste à l'équipe.
const VERBES_RETOUR = compiler(['retourn*', 'renvoy*', 'renvoie|renvoies|renvoient', 'echang*']);
const SOUHAITS_RETOUR = new Set(['vais', 'souhaite', 'souhaiterais', 'souhaiterai', 'voudrais', 'veux', 'voulais', 'aimerais', 'jaimerais', 'peux', 'pourais', 'puis', 'comment', 'je', 'j']);
const CLITIQUES_RETOUR = new Set(['vous', 'le', 'la', 'les', 'l', 'lui', 'je']);
const OBJETS_CLITIQUES = new Set(['le', 'la', 'les', 'l']);
const OBJETS_RETOUR = [...PRODUITS_T16, ...compiler(['cofret*', 'colis', 'comande*', 'article*', 'cils', 'kit|kits', 'rehauseu*', 'achat*'])];
const NEGATION_PROPOSITION = /^(?:ne|n|pas|plus|jamais|non|aucun|aucune|rien|sans|ni|plutot|guere|question|envie|refus.*|evit.*|n[aeiouy].*)$/;
function retourDemande(texteBrut: string): boolean {
  return texteBrut.split(/[.,;:!?¿¡\n()«»"]+/).some((proposition) => {
    const replie = plier(proposition);
    const js = jetons(replie);
    const objets = posTous(replie, OBJETS_RETOUR);
    return posTous(replie, VERBES_RETOUR).some((i) => {
      let k = i - 1;
      let objetClitique = /^lechang/.test(js[i]!); // forme élidée : « l'échanger »
      while (k >= 0 && i - 1 - k < 2 && CLITIQUES_RETOUR.has(js[k]!) && js[k] !== 'je') {
        if (OBJETS_CLITIQUES.has(js[k]!)) objetClitique = true;
        k--;
      }
      if (k < 0 || !SOUHAITS_RETOUR.has(js[k]!)) return false;
      if (js.slice(0, k).some((j) => NEGATION_PROPOSITION.test(j))) return false;
      return objetClitique || objets.some((j) => j > i && j - i <= 3);
    });
  });
}
// Revue adverse, tour 3 (2026-11-17) : la négation n'était lue qu'AVANT le verbe de retour ; « je voudrais renvoyer le coffret, je ne peux pas »
// gardait l'exemption. Condition POSITIVE sur tout le message : AUCUNE négation, où qu'elle soit (NEGATION_PROPOSITION, dont toute élision
// « n'… », un mot inconnu en « n » + voyelle comptant comme négation, sauf « numéro » et « n° » suivi de chiffres), et UN SEUL objet nommé
// (« remboursée du coffret, je renvoie la colle » nomme deux objets : la demande d'argent ne porte pas sur l'objet retourné).
function retourSansNegationNiAutreObjet(texteBrut: string): boolean {
  const replie = plier(texteBrut).replace(/(^| )no ?(?=\d)/g, '$1');
  const js = jetons(replie);
  if (js.some((j) => j !== 'numero' && NEGATION_PROPOSITION.test(j))) return false;
  const objets = new Set(posTous(replie, OBJETS_RETOUR).map((i) => js[i]!.replace(/[sx]$/, '')));
  return objets.size <= 1;
}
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
// ANNONCE-PIECE-1219 (Brow.X, 2026-12-19 ; mesure sur 289 messages reçus avec une pièce jointe : 90 lus « résolution », dont 65 par `trouve*`, presque
// tous « vous trouverez ci-joint » ou « veuillez trouver ») : la formule qui annonce une pièce jointe n'est pas une cliente qui a retrouvé son colis.
// Ce contexte, et lui seul, est retiré du texte replié avant la lecture de RESOLUTION : « trouverez » (deuxième personne du futur, jamais « j'ai trouvé »),
// « veuillez / merci de / prie de / voudrez bien trouver », et « trouve, trouver, trouvez » à trois mots au plus de « ci joint », « ci dessous »,
// « ci apres », « en piece jointe », « en pj » ou « en annexe ». « J'ai trouvé mon colis », « je l'ai retrouvé chez le voisin » restent lus.
// Formes repliées (core/route/texte.ts plier : ponctuation en espaces, lettres doublées réduites : « veuilez », « desous », « anexe »).
const CI_JOINT = '(?:ci ?joint\\w*|ci ?desous|ci ?apres|en pieces? jointes?|en pj|en anexe)';
const ANNONCE_PIECE = new RegExp(
  '\\btrouverez\\b|\\b(?:veuilez|voudrez bien|merci de|prie de)(?: bien)? trouver\\b'
  + `|\\btrouve[rz]?\\b(?=(?: \\w+){0,3} ${CI_JOINT}\\b)|(?<=\\b${CI_JOINT} (?:\\w+ ){0,3})trouve[rz]?\\b`, 'g');
export const sansAnnonceDePiece = (replie: string): string => replie.replace(ANNONCE_PIECE, ' ');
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
// Décision de Simon du 2026-11-22 : « litige » n'est pas une menace (ouvrir ou suivre un litige auprès du transporteur, de PayPal, de la banque ;
// nos propres modèles T7 et la réclamation sans photo écrivent « dossier de litige »). Les autres entrées restent.
const MENACE = compiler(['avocat*', 'mise en demeure', 'opposition bancaire', 'faire opposition']);
// S0 du lot suites (2026-11-23) : dans une boutique de cosmétique, l'avocat est aussi un ingrédient (« huile d'avocat », « crème à l'avocat », « à base
// d'avocat »). Ce contexte, et lui seul, est retiré du texte replié avant la lecture de `avocat*` (menace, plainte ou litige). Borné par EXCLUSION :
// « mon avocat », « un avocat », « avocate », « mes avocats », « cabinet d'avocats », un avocat écrit sans déterminant restent lus (rien d'assoupli
// sur une vraie menace). Texte replié : l'apostrophe est retirée (« davocat », « lavocat »).
const AVOCAT_INGREDIENT = new RegExp(
  '\\b(?:l|d)?(?:huiles?|beu?r+es?|extraits?|cremes?|masques?|pulpes?|noyaux?|parfums?|senteurs?|baumes?|serums?|laits?|lotions?|savons?|soins?|gels?|shampo+ings?|'
  + 'aromes?|notes?|fruits?|base|enrichie?s?|formulee?s?)\\s+(?:(?:a|au|de|du|d|a\\s?l|l|aux)\\s?)?avocats?\\b', 'g');
export const sansAvocatIngredient = (replie: string): string => replie.replace(AVOCAT_INGREDIENT, ' ');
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

// MODELES-MANQUANTS-1202 (point 8) : preuve positive faible d'une langue comprise : au moins un de ses mots outils dans le texte. Sert seulement quand le
// détecteur est incertain, sans mot hors liste, et que A et B concordent sur cette langue (core/route.ts) ; un charabia n'en a aucune.
export function preuveDeLangue(texte: string, code: string): boolean {
  const liste = code === 'fr' ? FR : AUTRES_LANGUES.find(([c]) => c === code)?.[1];
  return liste !== undefined && jetons(plier(texte)).some((j) => liste.has(j));
}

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

// =============== Vocabulaire fermé (revue adverse, 2026-11-17) ===============
// Chaque garde de T9, T13, T16 et T18 énumérait des tournures à refuser et échouait ouverte : un mot d'argent mal écrit (« rembouser »,
// « recréditer »), un lieu (« mon institut », « mon boulot »), un symptôme (« je me suis coupée »), une négation rare (« nullement »), une
// fraude (« ma carte a été volée ») laissaient partir la réponse. Condition POSITIVE, échec fermé : CHAQUE jeton du texte lu (replié, citation
// et objet de notification compris) appartient au vocabulaire fermé du modèle ; un seul mot hors liste, et la demande reste à l'équipe.
// Admis hors liste : les jetons faits de chiffres (n° de commande, code postal, téléphone ; R6 n'admet que le n° retenu et le code postal), et
// une signature finale faite des seuls noms connus, prénom Shopify et nom d'affichage (sansSignatureConnue, tour 3). Une autre écriture (cyrillique…) est effacée par plier() : la garde de lecture du routeur la lit (trois lettres). Les listes sont relevées sur les
// témoins qui partaient avant ce correctif, réduites au nécessaire ; elles s'écrivent en mots naturels, repliés par plier().
const vocabulaire = (mots: string): ReadonlySet<string> => new Set(mots.split(/\s+/).filter(Boolean).flatMap((m) => jetons(plier(m))));
const POLITESSE = 'bonjour bonsoir madame monsieur merci beaucoup cordialement bien à vous bonne journée soirée svp s\'il vous plaît d\'avance';
// T9 (demande de précision) : message vague, suivi ou retour. Jamais un mot d'argent hors du lexique de la garde (« rembourser » y est : la garde
// remboursement_demande le lit avant), ni lieu, ni carte, ni montant. Décision de Simon du 2026-11-22 (veto_t9_vocabulaire, mesuré à part) : la liste
// s'élargit aux seuls mots outils et mots génériques d'une demande de nouvelles (que, pour, sur, mais, question, information, suivi, numéro,
// livraison, expédiée…) ; aucun mot d'argent, de lieu, de date, de quantité ni de négation n'y entre (« recréditer », « montant », « compensation »
// restent hors liste, test à l'appui). Non mesuré sur les cas réels : à relire en ombre.
export const VOCABULAIRE_T9 = vocabulaire(`${POLITESSE} je j' j'ai ai n'ai ne n' pas rien reçu reçue toujours encore jamais un une le la les l' de d'
  du des au à avec ma mon mes votre vos ce cette c'est ci-joint ci-jointe ci-jointes joint jointe jointes voici voir vois photo photos capture
  commande colis coffret produit article cils colle souci problème dernier dernière comprends comprend revenir vers moi me vous il ils elle est
  est-elle est-il partie parti arrivé arrivée arriver en suis via site écrit et où y peux pouvez puis-je vérifier souhaite souhaiterais voudrais aimerais
  retourner renvoyer échanger l'échanger être remboursée remboursé rembourser remboursement trompée trompé mauvais mauvaise convient conviennent
  sous blister ouvert demain dès bien
  que qu' qui quoi pour sur concernant suite mais donc car si aussi tout déjà comment quel quelle savoir sais aide aider m'aider question
  information informations nouvelle nouvelles réponse suivi numéro livraison expédiée expédié envoyée envoyé commandé commandée a avez pourriez
  possible nous notre`);
// T13 (« trop tard ») : la seule demande d'annuler ou de changer le contenu, avec sa raison la plus courante. Jamais « retirer » (aller chercher
// un colis), « pour », « par », « autre », un lieu, un contact, un paiement.
export const VOCABULAIRE_T13 = vocabulaire(`${POLITESSE} je j' j'ai ai en besoin de d' annuler d'annuler l'annuler annulez annulation ma mon la le
  l' un une commande pouvez vous voudrais souhaite souhaiterais aimerais ajouter rajouter ajoutez rajoutez enlever enlevez supprimer supprimez
  changer changez modifier modifiez remplacer remplacez article flacon tube pot teinte quantité colle gel pinceau brosse recharge teinture
  palette à au du elle est déjà expédiée expédié crois il`);
export const VOCABULAIRE_T13_EN = vocabulaire('hello hi please cancel can you add one more item to order my i need it thanks thank the a an remove change this');
// T16 (photos d'un dommage visible) : jamais une négation, un doute (« si », « au cas où », « peut-être »), un usage, une durée, le corps, un
// prix, une teinte (« trop claire » n'est pas un dommage), une autre commande, une plainte.
export const VOCABULAIRE_T16 = vocabulaire(`${POLITESSE} commande colis le la l' les un une de d' du à au en et est sont il elle ils elles a été
  arrivé arrivée arrivés arrivées reçu reçue reçus dans avec mais bon état j'ai ai souci produit produits flacon flacons tube tubes pot pots
  bouchon capuchon couvercle pompe pinceau brosse teinture colle gel crème sérum lotion bouteille fiole recharge applicateur cassé cassée cassés
  cassées casse abîmé abîmée abîmés fuit fuient fuite coule coulé écrasé écrasée écrasés endommagé endommagée ouvert ouverte l'arrière arrière
  inutilisable boîte votre expédiée confirmée code postal mon ma voici numéro`);
// NUMERO-ABSENT-QUESTION-1201 : vocabulaire de la question du n° (T9 `numero_commande`) pour une erreur de préparation ou un défaut sans n° : celui de T9, celui de T16
// (le dommage et les produits) et les seuls mots d'un article manquant ou d'une erreur de lot. Même fermeture que les autres : aucun mot d'argent, de santé, de lieu,
// de date, de quantité chiffrée ni de négation hors liste n'y entre ; un mot hors liste laisse la demande à l'équipe (veto_t9_vocabulaire). Non mesuré sur les cas réels.
export const VOCABULAIRE_T9_NUMERO: ReadonlySet<string> = new Set([
  ...VOCABULAIRE_T9, ...VOCABULAIRE_T16,
  ...vocabulaire('manque manquent manquant manquants manquante manquantes oublié oubliée oubliés oubliées erreur erreurs lot lots bon bonne regarder regardiez'),
]);
// T18 (partenariat) : une créatrice qui se présente et propose ; jamais une fin, un contrat, une plainte, une image, une arnaque.
export const VOCABULAIRE_T18 = vocabulaire(`${POLITESSE} je j' suis créatrice créateur de d' contenu contenus et vous propose proposer une un
  collaboration collaborer autour vos votre produits produit influenceuse influenceur beauté j'aimerais aimerais devenir ambassadrice ambassadeur
  marque crée créons du ugc souhaiterais souhaite partenariat avec n'hésitez pas à me contacter travailler`);
// Signature finale (revue adverse, tour 3, 2026-11-17) : le retrait d'une fin « en forme de nom propre » (une à trois majuscules après une
// ponctuation) effaçait « Fraude. », « Carte Volée », « Coupée. », « Commandée Deux Fois. » avant le contrôle : le clavier capitalise de lui-même
// une phrase d'un mot, la garde échouait ouverte sur le dernier mot du message. Condition POSITIVE : seul un segment final (après une
// ponctuation ou un saut de ligne) dont CHAQUE jeton est un nom CONNU (prénom Shopify, nom d'affichage du From) est retiré, trois fois au plus.
// Ces noms ne sont admis nulle part ailleurs (« trop claire » chez une Claire). Une ligne « -- » n'exempte plus rien : son bloc suit la même règle.
const FINS_DE_SEGMENT = ['.', '!', '?', '…', ',', ';', ':', '\n'];
function sansSignatureConnue(texte: string, noms: ReadonlySet<string>): string {
  let t = texte;
  for (let i = 0; i < 3; i++) {
    t = t.replace(/[\s.!…]+$/u, '');
    const coupe = Math.max(...FINS_DE_SEGMENT.map((c) => t.lastIndexOf(c)));
    const fin = jetons(plier(t.slice(coupe + 1)));
    if (fin.length === 0 || !fin.every((j) => noms.has(j))) break;
    t = t.slice(0, Math.max(coupe, 0));
  }
  return t;
}
// Signature après une formule de politesse (arbitrage de l'orchestrateur, 2026-11-17) : une fin de message faite d'une ou deux lignes courtes
// sans verbe, après une ligne close par « Cordialement », « Merci », « Bonne journée » (ou leurs équivalents en, es, it, de), ou écrite après
// cette formule et une virgule sur la même ligne (« Merci, Nadia »), est une signature : retirée avant le vocabulaire fermé, même si le nom est
// inconnu. Condition de la ligne : quatre mots au plus, chacun commençant par une majuscule, sans chiffre, « ? » ni « ! », aucune terminaison
// verbale (-ez, -ée, -ées, -és, -ais, -ait), aucun mot des vocabulaires fermés (hors politesse), aucun mot d'alerte (fraude, urgences, plainte…),
// rien que lire() reconnaisse. Un mot de demande dans ces lignes les laisse lues (la porte se ferme).
const FORMULES_SIGNATURE = [
  'cordialement', 'bien cordialement', 'merci', 'merci beaucoup', "merci d'avance", 'bonne journée', 'bonne soirée', 'belle journée', 'bien à vous',
  'salutations', 'sincères salutations', 'à bientôt', 'regards', 'best regards', 'kind regards', 'best', 'thanks', 'thank you', 'many thanks', 'cheers',
  'saludos', 'un saludo', 'atentamente', 'gracias', 'muchas gracias', 'cordiali saluti', 'saluti', 'distinti saluti', 'grazie', 'grazie mille',
  'mit freundlichen grüßen', 'viele grüße', 'liebe grüße', 'beste grüße', 'danke', 'vielen dank',
].map(plier);
const ALERTE_SIGNATURE = vocabulaire(`fraude frauduleuse piratage piraté pirate usurpation arnaque arnaqueurs escroquerie escroc vol volée volé voleur
  doublon erreur décès décédé décédée urgence urgences hôpital hospitalisée hospitalisé blessée blessé saignement saigne enceinte bébé allergie
  brûlure plainte avocat police gendarmerie tribunal justice remboursement rembourser annuler annulation retour contrat résilié résiliation
  autre commandée fois coupée coupé svp stop fin`);
let demandeSignature: ReadonlySet<string> | null = null;
function motDeDemande(j: string): boolean {
  if (demandeSignature === null) {
    const politesse = new Set([...vocabulaire(POLITESSE), ...FORMULES_SIGNATURE.flatMap((f) => jetons(f))]);
    demandeSignature = new Set([
      ...[VOCABULAIRE_T9, VOCABULAIRE_T13, VOCABULAIRE_T13_EN, VOCABULAIRE_T16, VOCABULAIRE_T18, VOCABULAIRE_SUIVI].flatMap((v) => [...v]),
      ...ALERTE_SIGNATURE,
    ].filter((m) => !politesse.has(m)));
  }
  return demandeSignature.has(j);
}
const finitParFormule = (ligne: string): boolean => {
  const r = plier(ligne);
  return FORMULES_SIGNATURE.some((f) => r === f || r.endsWith(` ${f}`));
};
function ligneDeSignature(ligne: string): boolean {
  const t = ligne.trim();
  if (t === '' || /[\d?!¿¡]/.test(t)) return false;
  const mots = t.split(/[\s,.;:]+/u).filter(Boolean);
  const js = jetons(plier(t));
  if (js.length === 0 || js.length > 4 || mots.length > 4) return false;
  if (!mots.every((m) => /^\p{Lu}/u.test(m) && !/(?:ez|ée|ées|és|ais|ait)$/iu.test(m))) return false;
  if (js.some(motDeDemande)) return false;
  const L = lire(t);
  return !Object.values(L.familles).some(Boolean) && L.signaux.size === 0 && !L.remboursement && !L.autreIntentionProuvee;
}
export function sansSignaturePolitesse(texte: string): string {
  const lignes = texte.replace(/\s+$/u, '').split(/\r?\n/);
  for (const k of [2, 1]) {
    if (lignes.length <= k) continue;
    const sig = lignes.slice(-k);
    const avant = lignes.slice(0, -k);
    if (finitParFormule(avant[avant.length - 1]!.replace(/[\s,.!…]+$/u, '')) && sig.every(ligneDeSignature)) return avant.join('\n');
  }
  // Même ligne : « …, Merci, Nadia » ; la formule précède une virgule, la signature suit.
  const derniere = lignes[lignes.length - 1]!;
  const m = /^(.*\S)\s*,\s*([^,]+?)[\s.]*$/u.exec(derniere);
  if (m !== null && finitParFormule(m[1]!) && ligneDeSignature(m[2]!)) return [...lignes.slice(0, -1), m[1]!].join('\n');
  return texte;
}

// Jeton fait de chiffres (n° de commande, code postal, quantité), avec « # » ou « no » (n°) collé.
const NOMBRE = /^(?:#|no)?(\d+)$/;
// `nombres` : nombres admis (chiffres seuls) ; absent, tout nombre est admis (T9, T18 ; T13 et T16 le passent depuis le tour 4). Un texte vide (tout retiré) n'est pas fermé.
export function vocabulaireFerme(
  texteBrut: string, liste: ReadonlySet<string>, noms: readonly (string | null)[] = [], nombres?: ReadonlySet<string>,
): boolean {
  const r = horsVocabulaire(texteBrut, liste, noms, nombres);
  return r.jetons > 0 && r.refuses.length === 0;
}
// Les jetons (repliés) du texte qui sont hors de la liste, dans l'ordre, sans doublon : la même lecture que vocabulaireFerme, pour dire à l'équipe quels
// mots ont bloqué (écran d'une demande). `jetons` : nombre de jetons lus (0 : texte vide, refusé lui aussi).
export function horsVocabulaire(
  texteBrut: string, liste: ReadonlySet<string>, noms: readonly (string | null)[] = [], nombres?: ReadonlySet<string>,
): { jetons: number; refuses: string[] } {
  const admisNoms = new Set(noms.flatMap((n) => (n === null ? [] : jetons(plier(n)))));
  const js = jetons(plier(sansSignaturePolitesse(sansSignatureConnue(texteBrut.normalize('NFKC'), admisNoms))));
  const refuses = js.filter((j) => {
    const n = NOMBRE.exec(j);
    if (n !== null) return !(nombres === undefined || nombres.has(n[1]!));
    return !liste.has(j);
  });
  return { jetons: js.length, refuses: [...new Set(refuses)] };
}

// T18, champ « Commande » du formulaire (revue adverse, tour 4, 2026-11-17) : ce champ est un texte libre ; le retirer en entier avant les gardes
// laissait passer une demande écrite dedans (achat en gros, colis non reçu, menace). Condition POSITIVE : la ligne n'est ignorée que si son contenu
// est vide, un n° de commande (« 15432 », « #15432 », « n° 15432 ») ou fait des seuls mots de partenariat déjà admis par VOCABULAIRE_T18 ; sinon
// elle reste dans le texte lu (« Commande » n'y est pas admis : exception). « aucune », « néant », « pas de commande » : lus, donc l'équipe.
const PARTENARIAT_CHAMP = vocabulaire('partenariat collaboration collaborer ugc influenceuse influenceur ambassadrice ambassadeur');
export function champCommandeNeutre(contenu: string): boolean {
  if (contenu.trim() === '') return true;
  const js = jetons(plier(contenu.normalize('NFKC')));
  if (js.length === 0) return false;
  const sansNo = js.length === 2 && js[0] === 'no' ? js.slice(1) : js;
  if (sansNo.length === 1 && NOMBRE.test(sansNo[0]!)) return true;
  return js.every((j) => PARTENARIAT_CHAMP.has(j) && VOCABULAIRE_T18.has(j));
}

// =============== Lot 12 (2026-11-17) : T19 à T22 (docs/routage.md §3.1) ===============
// Lexiques de déclenchement et vétos des quatre réponses. Condition POSITIVE (déclencheur + vétos de la spécification) ; tout autre texte garde la
// sortie d'avant. Aucune entrée étrangère n'est un mot français une fois repliée (leçon active : « zoll », « dogana », « aduana » sont sûrs).
// `elision` : 0 pour les vetos (« j'exige » se replie en « jexige » : l'élision collée devant un lemme court reste un veto), 6 sinon (motif).
const motifsDans = (sources: string[], replie: string, elision?: number): boolean => sources.some((src) => contient(replie, motif(src, elision)));
const replieDe = (texteBrut: string): string => plier(texteBrut.normalize('NFKC'));
// Au plus un « ? » (T21, T22) : le texte lu, « ¿ » et « ？ » compris (NFKC).
const nbInterrogations = (texteBrut: string): number => (texteBrut.normalize('NFKC').match(/[?¿]/g) ?? []).length;

// T19 : un mot de délai (quand, date, heure, délai, combien de temps, « pourquoi … si long ») et AUCUN mot d'express. Avec un mot d'express, T11 reste.
const DELAI_DEMANDE = ['quand', 'date|dates', 'heure|heures', 'delai|delais', 'combien de temps'];
const EXPRESS = [
  'express', '24h', '48h', '24 h', '48 h', '24 48', 'chrono*', 'livraison rapide', 'supplement*',
  'envio urgente', 'expressversand', 'spedizione espressa',
];
export function delaiDemande(texteBrut: string): boolean {
  const r = replieDe(texteBrut);
  return motifsDans(DELAI_DEMANDE, r) || (motifsDans(['pourquoi'], r) && motifsDans(['long|longue|longs|longues|longtemps|longuement'], r));
}
export const motExpress = (texteBrut: string): boolean => motifsDans(EXPRESS, replieDe(texteBrut));

// T20 : douane vers un pays tiers de la liste fermée validée par Brow.X (au départ : la Suisse). Un territoire de l'UE hors douane (Canaries,
// outre-mer) n'y est jamais : la réponse dit « en dehors de l'Union européenne ».
const MOTS_DOUANE = ['douane*', 'dedouan*', 'customs', 'aduana', 'dogana', 'zoll'];
export const PAYS_TIERS_DOUANE = ['suisse', 'schweiz', 'svizzera', 'switzerland', 'suiza'];
// Paiement fait, montant, plainte : frais déjà payés ou litige (dossiers 78 et 87), l'équipe lit. Ceinture en plus du vocabulaire fermé : les formes
// verbales (payer, taxée, prélevé…), les montants (symbole, « francs », « Fr. », « euros »), les possessifs de colis ou de commande, les verbes de
// blocage et le remboursement dans les langues du lot (revue adverse, 2026-11-17).
const PAIEMENT_OU_PLAINTE = [
  'paye|payee|payes|payees', 'payer', 'paie|paient|paiement*', 'regle|reglee|regles|reglees', 'facture*', 'rembours*', 'montant*', 'chf', 'avis', 'exige*',
  'reclamation*', 'taxe|taxee|taxes|taxees', 'preleve*', 'debit*', 'franc|francs', 'fr', 'euro|euros', 'eur', 'paid|pay', 'bezahl*', 'pagat*', 'pagad*', 'refund*', 'money',
];
const POSSESSIF_COLIS = ['ma|mon|mes|ta|ton|tes|sa|son|ses command*|colis', 'bloque*', 'retenu*'];
// Mots admis : la question seule (« y a-t-il des frais de douane si je fais livrer en Suisse ? »). Aucun nombre n'est admis. Un lieu écrit après le
// pays (« en suisse à Lausanne ») est retiré avant le contrôle (lieuFinalApresPays) ; un second pays, une négation, un verbe de paiement ou de litige
// sortent du vocabulaire : l'équipe lit.
export const VOCABULAIRE_T20 = vocabulaire(`${POLITESSE} je j' j'ai ai il y a y a-t-il a-t-il des de d' du les le la l' frais douane douanes dedouanement dédouanement
  si faire fais fait livrer livraison livre en à au vers pour une un est-ce que qu' possible peut peuvent faut vous nous vos votre commander
  suisse customs aduana dogana zoll schweiz svizzera switzerland suiza`);
// Un seul lieu final, capitalisé, introduit par « à », « a », « in », « nach » ou « en » (« à Lausanne », « en Suisse à Lausanne ») : retiré avant le
// vocabulaire fermé ; le pays est lu avant.
const LIEU_FINAL = /\s+(?:à|a|in|nach)\s+\p{Lu}[\p{L}'’-]*(?:[\s-]\p{Lu}[\p{L}'’-]*)?\s*[.!?]*\s*$/u;
export function lieuFinalApresPays(texteBrut: string): string {
  const t = texteBrut.normalize('NFKC');
  const m = LIEU_FINAL.exec(t);
  if (m === null) return texteBrut;
  const avant = t.slice(0, m.index);
  return motifsDans(PAYS_TIERS_DOUANE, replieDe(avant)) ? avant : texteBrut;
}
export function questionDouane(texteBrut: string, noms: readonly (string | null)[] = []): boolean {
  const r = replieDe(texteBrut);
  return motifsDans(MOTS_DOUANE, r) && paysTiersDouane(r) && !paiementOuPlainte(r) && !possessifColis(r) &&
    !deviseEcrite(texteBrut) && nbInterrogations(texteBrut) <= 1 && vocabulaireFerme(lieuFinalApresPays(texteBrut), VOCABULAIRE_T20, noms, new Set());
}
const paysTiersDouane = (r: string): boolean => motifsDans(PAYS_TIERS_DOUANE, r);
const paiementOuPlainte = (r: string): boolean => motifsDans(PAIEMENT_OU_PLAINTE, r, 0);
const possessifColis = (r: string): boolean => motifsDans(POSSESSIF_COLIS, r, 0);
const deviseEcrite = (texteBrut: string): boolean => /[€$£]/.test(texteBrut);

// T21 : boutique physique ou retrait sur place ; vocabulaire fermé ; aucun possessif de commande ou de colis, ni suivi, relais, locker ; au plus un « ? ».
const BOUTIQUE_PHYSIQUE = [
  'boutique|boutiques physique|physiques', 'magasin*', 'point|points de vente|ventes', 'showroom', 'retrait sur place', 'venir chercher',
  'physical store', 'pick up in store',
];
const POSSESSIF_COMMANDE = ['ma|mon|mes|ta|ton|tes|sa|son|ses command*|colis', 'suivi*', 'relais', 'locker*'];
export const VOCABULAIRE_T21 = vocabulaire(`${POLITESSE} je j' j'ai ai souhaiterais souhaite voudrais aimerais savoir puis si vous avez avez-vous une un la le l' les de d' du des
  en france où ou et il y a est possible d'acheter acheter achète sur place directement proposez proposer retrait commandes produit produits boutique
  boutiques physique physiques magasin magasins showroom point points vente ventes venir chercher brow x browx marque gamme gammes kits kit cils nous vos votre que`);
export function questionBoutique(texteBrut: string, noms: readonly (string | null)[] = []): boolean {
  const r = replieDe(texteBrut);
  return motifsDans(BOUTIQUE_PHYSIQUE, r) && !possessifCommande(r) && nbInterrogations(texteBrut) <= 1 && vocabulaireFerme(texteBrut, VOCABULAIRE_T21, noms);
}
const possessifCommande = (r: string): boolean => motifsDans(POSSESSIF_COMMANDE, r, 0);

// T22 : une créatrice demande comment OBTENIR les produits (verbe d'obtention et objet produit) ; vocabulaire fermé ; aucun mot de formation, de
// partenariat, d'argent ou de revente ; au plus un « ? ». La phrase « nous ne distribuons pas de produits gratuits » est celle de l'équipe (dossier 55).
const VERBES_OBTENTION = ['obtenir', 'recevoir', 'avoir', 'commander', 'acheter'];
const OBJETS_PRODUIT = ['kit|kits', 'produit|produits', 'gamme|gammes'];
const HORS_ORIENTATION = [
  'formation*', 'cours', 'partenariat*', 'collabor*', 'ambassad*', 'contrat*', 'remuner*', 'tarif*', 'remise*', 'gros', 'revente|revendre', 'distribu*',
];
export const VOCABULAIRE_T22 = vocabulaire(`${POLITESSE} je j' j'ai ai voulais voudrais souhaiterais aimerais savoir comment peut peux pouvons pouvez nous on obtenir
  recevoir avoir commander acheter ces ses ce cet cette le la l' les un une des de d' du au à en et ou pour faut il kit kits produit produits gamme gammes
  brow x browx k pure marque niveau intéresse intéressé intéressée m'intéresse m'intéressent énormément j'aimerais j'aimerai cela beaucoup très commence commencer débuter débute démarre tout
  maintenant depuis quelque quelques mois partager partage bien votre retour j'attends j'attend attends`);
// Achat ou commande déjà faits, écrits avec ou sans l'accord (« j'ai acheter », « j'ai commandé ») : la cliente a déjà un compte ou une commande que
// la lecture Shopify (60 jours, même adresse) peut ne pas voir. Revue adverse, 2026-11-17 : elle reste à l'équipe.
const ACHAT_FAIT_A = [motif('ai|jai|avons|ont', 0)];
const ACHAT_FAIT_B = [motif('acheter|achete|achetee|achetes|achetees|commander|commande|commandee|commandes|commandees', 0)];
export function questionObtention(texteBrut: string, noms: readonly (string | null)[] = []): boolean {
  const r = replieDe(texteBrut);
  return motifsDans(VERBES_OBTENTION, r) && motifsDans(OBJETS_PRODUIT, r) && !horsOrientation(r) && !achatFait(r) && nbInterrogations(texteBrut) <= 1 &&
    vocabulaireFerme(texteBrut, VOCABULAIRE_T22, noms);
}
const horsOrientation = (r: string): boolean => motifsDans(HORS_ORIENTATION, r, 0);
const achatFait = (r: string): boolean => suivi(r, ACHAT_FAIT_A, ACHAT_FAIT_B, 3);

// Moteur de conversation (lot 3, tranche 2, revue adverse) : les REFUS des branches T20 à T22, séparés de leurs déclencheurs. L'IA remplace le déclencheur
// (et le vocabulaire fermé) ; ces refus restent au code, pour TOUTES les fiches de FAQ (union : un refus d'une branche vaut pour les trois). En plus des
// listes ci-dessus : plainte ou litige écrits (le vocabulaire fermé les refusait) et tout chiffre (aucun vocabulaire fermé n'admettait de nombre).
const PLAINTE_OU_LITIGE = ['plainte*', 'plaindre', 'arnaque*', 'arnaqu*', 'escroc*', 'escroquerie*', 'avocat*', 'litige*', 'tribunal', 'justice', 'scam*', 'fraud*', 'lawyer*'];
// Possessif à distance (« mes prochaines commandes », « mon tout dernier colis ») : le vocabulaire fermé refusait l'adjectif intercalé.
const POSSESSIF_A = [motif('ma|mon|mes|ta|ton|tes|sa|son|ses', 0)];
const POSSESSIF_B = [motif('commande|commandes|colis|achat|achats|livraison|livraisons', 0)];
// Litige seul (plainte, arnaque, avocat, tribunal…), sans la demande de paiement ou de remboursement du veto `paiement_ou_plainte` : sujets laissés à
// l'équipe par tout proposeur de réponse (core/connaissance-reponse.ts sujetReserveEquipe ; parcours réel du lot K/V, défaut 2).
export const litigeLu = (texteBrut: string): boolean => motifsDans(PLAINTE_OU_LITIGE, sansAvocatIngredient(replieDe(texteBrut)), 0);
// Refus `paiement_ou_plainte` depuis le 2026-11-24 : PAIEMENT_OU_PLAINTE sans les mots de plainte (avis, exigence, réclamation), lus par `plainte`.
const PLAINTE_FAQ = ['avis', 'exige*', 'reclamation*'];
const PAIEMENT_FAIT = PAIEMENT_OU_PLAINTE.filter((m) => !PLAINTE_FAQ.includes(m));
export const VETOS_FAQ = ['paiement_ou_plainte', 'plainte', 'devise', 'possessif', 'achat_fait', 'hors_orientation', 'plusieurs_questions', 'chiffre'] as const;
export type VetoFaq = (typeof VETOS_FAQ)[number];
export function vetosFaq(texteBrut: string): VetoFaq[] {
  const r = replieDe(texteBrut);
  const lus: VetoFaq[] = [];
  // Signalements (Simon, 2026-11-24 : « On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte ») : la plainte, le litige et la
  // menace sortent du refus `paiement_ou_plainte` (qui ne garde que le paiement fait et le montant, des FAITS) vers le refus `plainte`, que ni la condition
  // `sans_paiement_ni_plainte` ni le recours ne lisent. Le nom `paiement_ou_plainte` est gardé (codes déjà écrits en ombre).
  if (motifsDans(PAIEMENT_FAIT, r, 0)) lus.push('paiement_ou_plainte');
  if (motifsDans([...PLAINTE_OU_LITIGE, ...PLAINTE_FAQ], sansAvocatIngredient(r), 0)) lus.push('plainte');
  if (deviseEcrite(texteBrut)) lus.push('devise');
  if (possessifColis(r) || possessifCommande(r) || suivi(r, POSSESSIF_A, POSSESSIF_B, 3)) lus.push('possessif');
  if (achatFait(r)) lus.push('achat_fait');
  if (horsOrientation(r)) lus.push('hors_orientation');
  if (nbInterrogations(texteBrut) > 1) lus.push('plusieurs_questions');
  if (/\p{Nd}/u.test(texteBrut.normalize('NFKC'))) lus.push('chiffre');
  return lus;
}

// --- Signalements (Simon, 2026-11-24, docs/decisions-delegation.md « Signalements ») ---
// « Lorsqu'il y a plainte/menace le système doit répondre convenablement. On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte. »
// Un signalement n'est plus une raison de ne pas répondre : le message suit la chaîne ordinaire, la réponse de fond est précédée de l'accusé du
// signalement (core/signalement.ts, T140 à T143), le dossier est urgent et la route du jour reste l'exception (l'équipe est prévenue). Un type par
// message, dans l'ordre : paiement contesté, menace, montant cité (ou double prélèvement supposé), plainte. Le mot « litige » seul n'en est pas un
// (décision du 2026-11-22) ; un litige ouvert auprès de PayPal ou de la banque est un paiement contesté. Texte replié (apostrophe retirée).
export const SIGNALEMENTS = ['paiement_conteste', 'menace', 'montant', 'plainte'] as const;
export type Signalement = (typeof SIGNALEMENTS)[number];
const PAIEMENT_CONTESTE_SIGNALE = [
  'contest* le|la|mon|ma|un|une|du|ce|cette paiement|prelevement|debit|transaction|achat', 'paiement|prelevement|debit non autorise*', 'chargeback',
  'retrofacturation', 'opposition bancaire', 'faire|ferai|fait|faite|ferais opposition', 'litige paypal|bancaire', 'reclamation paypal|bancaire',
];
const LITIGE_PAIEMENT = /\blitige\b[^.!?\n]{0,40}\b(?:paypal|banque|bancaire|carte)\b|\b(?:paypal|banque)\b[^.!?\n]{0,40}\blitige\b/;
const MENACE_SIGNALEE = [
  'mise en demeure', 'tribunal*', 'justice', 'huissier*', 'porter|porterai|porterais|porte|deposer|deposerai|deposerais plainte', 'avis negatif|negatifs',
  'mauvais|mauvaise|mauvaises avis|note|notes|commentaire|commentaires', 'trustpilot', 'association* de|des consommateur*', 'ufc', 'dgccrf',
  'signalconso', 'signal conso', 'reseaux sociaux', 'mediateur*', 'lawyer*',
];
const DOUBLE_PRELEVEMENT = [
  'debite|debitee|debites|debitees deux|2 fois', 'paye|payee|payes|payees deux|2 fois', 'preleve|prelevee|preleves|prelevees deux|2 fois',
  'facture|facturee deux|2 fois', 'double paiement|prelevement|debit|facturation',
];
const MONTANT_CITE = /\d+(?:[.,]\d{1,2})?\s?(?:€|eur\b|euros?\b|chf\b|francs?\b)|€\s?\d/i;
const MOTS_PAIEMENT_MONTANT = ['preleve*', 'prelevement*', 'debit*', 'rembours*', 'paiement*', 'trop', 'au lieu de', 'erreur*', 'surfactur*'];
// LIVRAISON-MONTANT-1201 : un montant cité pour décrire la commande ou le mode de livraison choisi (« plus de 200 € de produits », « livraison express à 35 € »)
// sans mot de contestation de paiement (MOTS_PAIEMENT_MONTANT, DOUBLE_PRELEVEMENT) est une plainte de livraison, pas un paiement à contrôler : l'accusé T143
// « notre équipe contrôle le paiement et les prélèvements » aurait été faux (cas réel anonymisé, scénario r223).
const MOTS_LIVRAISON_MONTANT = ['livr*', 'expedi*', 'express', 'frais de port', 'frais d envoi', 'frais denvoi'];
const PLAINTE_SIGNALEE = [
  'plainte*', 'plaindre', 'inadmissible*', 'inacceptable*', 'scandal*', 'honteu*', 'mecontent*', 'insatisf*', 'arnaque*', 'arnaqu*', 'escroc*',
  'escroquerie*', 'lamentable*', 'deplorable*', 'pas serieux|serieuse|professionnel|professionnelle', 'fraud*', 'scam*',
];
export function signalementLu(texteBrut: string): Signalement | null {
  const r = sansAvocatIngredient(replieDe(texteBrut));
  if (motifsDans(PAIEMENT_CONTESTE_SIGNALE, r, 0) || LITIGE_PAIEMENT.test(r)) return 'paiement_conteste';
  if (lire(texteBrut).menace || motifsDans(MENACE_SIGNALEE, r, 0)) return 'menace';
  // FACTURE-MONTANT-1126 : un montant écrit dans une simple demande de facture (aucun mot de paiement, de prélèvement ni de remboursement) n'est pas un
  // signalement ; ref16 et ref17 : deux demandes de copie de facture recevaient l'accusé T143 « nous contrôlons votre paiement ».
  const factureSeule = motifsDans(['facture*'], r, 0) && !motifsDans(MOTS_PAIEMENT_MONTANT, r, 0);
  const livraisonSeule = motifsDans(MOTS_LIVRAISON_MONTANT, r, 0) && !motifsDans(MOTS_PAIEMENT_MONTANT, r, 0);
  if (motifsDans(DOUBLE_PRELEVEMENT, r, 0) || (MONTANT_CITE.test(texteBrut.normalize('NFKC')) && !factureSeule && !livraisonSeule)) return 'montant';
  if (motifsDans(PLAINTE_SIGNALEE, r, 0)) return 'plainte';
  return null;
}
// Flux manquants (Simon, 2026-11-22) : mots de la partie écrite que lisent les fiches nouvelles du moteur, rendus en codes (FaitsReprise.motsLus),
// jamais le texte. `douane` (MOTS_DOUANE de T20), `express` (EXPRESS de T19), `formation` (formation, cours), `partenariat_revente` (le reste de
// HORS_ORIENTATION : partenariat, collaboration, ambassadrice, contrat, rémunération, tarif, remise, gros, revente, distribution).
const MOTS_FORMATION = ['formation*', 'cours'];
const MOTS_PARTENARIAT_REVENTE = HORS_ORIENTATION.filter((m) => !MOTS_FORMATION.includes(m));
export function motsDeReprise(texteBrut: string): string[] {
  const r = replieDe(texteBrut);
  const lus: string[] = [];
  if (motifsDans(MOTS_DOUANE, r)) lus.push('douane');
  if (motifsDans(EXPRESS, r)) lus.push('express');
  if (motifsDans(MOTS_FORMATION, r, 0)) lus.push('formation');
  if (motifsDans(MOTS_PARTENARIAT_REVENTE, r, 0)) lus.push('partenariat_revente');
  // Flux manquants, lot du 2026-11-23 (conseil, livraison avant achat, facture, professionnel, partenariat, formation, code promo, frais de retour) :
  // mots de la partie écrite, rendus en codes, lus par les fiches T14, T68, T86, T91 à T96, T98 à T101 (core/route/catalogue.ts).
  if (motifsDans(MOTS_GUIDE, r)) lus.push('guide');
  if (motifsDans(MOTS_LIVRAISON, r)) lus.push('livraison');
  if (motifsDans(MOTS_FACTURE, r)) lus.push('facture');
  if (motifsDans(MOTS_FACTURE_CORRECTION, r, 0)) lus.push('facture_correction');
  if (numeroTvaEcrit(texteBrut)) lus.push('tva_numero');
  if (motifsDans(MOTS_PROFESSIONNEL, r)) lus.push('professionnel');
  if (partenariatEcrit(texteBrut)) lus.push('partenariat');
  if (aUnMotif(plier(texteBrut), PISTE_DISTRIBUTION) || motifsDans(['dropship*', 'drop shipping'], r)) lus.push('distribution_revente');
  if (motifsDans(['fourni*', 'inclu*', 'compris'], r) && motifsDans(['produit*', 'kit*', 'materiel*'], r)) lus.push('produits_formation');
  if (motifsDans(MOTS_CODE_PROMO, r)) lus.push('code_promo');
  if (motifsDans(MOTS_CODE_REFUSE, r, 0)) lus.push('code_refuse');
  if (motifsDans(['retour*', 'renvoi*', 'renvoyer', 'return*'], r) && motifsDans(['frais', 'cout*', 'payant*', 'gratuit*', 'combien', 'prix', 'fee|fees', 'cost*'], r)) lus.push('frais_retour');
  // T32 (2026-12-16) : une adresse écrite (numéro puis type de voie) ; la réponse qui la demande n'est alors jamais choisie.
  if (/\b\d{1,4}\s*(?:bis|ter)?\s*,?\s+(?:rue|avenue|av|boulevard|bd|bld|chemin|allee|place|impasse|route|quai|cours|residence|lotissement|lieu dit|rte|chem)\b/.test(r)) lus.push('adresse');
  if (motifsDans(MOTS_APPEL, r, 0)) lus.push('appel'); // élision 0 : « m'appeler » se replie en « mapeler »
  // Questions produit (2026-11-23) : sujet d'une question sur un produit, lu par les fiches T120 à T128 et par la fiche T15 (repli seulement quand aucun
  // sujet n'est lu). La formation (T128) reprend le mot `formation` lu plus haut.
  for (const [code, mots] of SUJETS_LEXIQUES) if (motifsDans(mots, r, 0)) lus.push(code);
  if (motifsDans(['combien de temps|minutes'], r) && motifsDans(['pose|poser|posee|poses|pause', 'laisser', 'agir', 'appliqu*'], r, 0) && !lus.includes('sujet_temps_pose')) lus.push('sujet_temps_pose');
  // Signalements (2026-11-24) : le type lu, en code, pour les accusés T140 à T143 (conditions signalement_<type>).
  const s = signalementLu(texteBrut);
  if (s !== null) lus.push(`signalement_${s}`);
  return lus;
}
// Questions produit (2026-11-23) : lexiques étroits, un sujet par code (T120 à T127). Une alternative « a|b » vaut pour un seul jeton ; les formes élidées
// se replient collées (« d'emploi » → « demploi », « l'utiliser » → « lutiliser »).
const SUJETS_LEXIQUES: readonly (readonly [string, string[]])[] = [
  ['sujet_protocole', [
    'protocole*', 'mode demploi|dutilisation', 'mode d emploi|utilisation', 'comment utiliser|lutiliser|appliquer|lappliquer|proceder', 'comment sutilise|sapplique',
    'comment ca sutilise|sapplique', 'comment faire la pose', 'etapes de pose|application', 'etapes du protocole', 'how to use',
  ]],
  ['sujet_temps_pose', ['temps de pose|pause', 'duree de pose|pause', 'temps dapplication', 'laisser poser|agir', 'combien de minutes']],
  ['sujet_echec', [
    'pas tenu|tenue', 'tient pas', 'tiens pas', 'na pas pris|prise', 'pas pris|prise', 'rien pris', 'resultat decevant*', 'decu|decue|decevant*', 'pas de resultat',
    'aucun resultat', 'pose ratee|rate', 'echec*', 'trop frise*|boucle*', 'pas assez frise*|boucle*|courbe*|recourbe*',
  ]],
  ['sujet_gamme', [
    'quelle gamme|formule', 'quel kit|produit', 'quels produits|kits', 'par quoi commencer', 'pour debuter', 'debutant*', 'difference entre|avec', 'la difference',
    'choisir entre', 'me conseiller', 'me conseillez|conseilleriez', 'vous conseillez|conseilleriez', 'kit decouverte',
  ]],
  ['sujet_composition', [
    'composition*', 'ingredient*', 'inci', 'vegan*', 'cruelty free', 'paraben*', 'ammoniaque', 'formule du|de|des', 'contient il|elle|ils|elles', 'sans peroxyde|parfum',
  ]],
  ['sujet_compatibilite', ['compatible*', 'compatibilit*', 'melanger', 'utiliser avec', 'autre marque', 'associer', 'combiner', 'en meme temps que']],
  ['sujet_conservation', ['conserv*', 'perime*', 'peremption', 'apres ouverture', 'une fois ouvert*', 'se garde', 'shelf life', 'sachet|tube|flacon ouvert*']],
  ['sujet_disponibilite', [
    'rupture*', 'en stock', 'reassort*', 'restock*', 'back in stock', 'out of stock', 'plus|pas|nouveau disponible*', 'indisponible*', 'sera disponible*',
    'disponible quand', 'revient|reviendra en stock', 'de retour en stock',
  ]],
];
// Codes de sujet d'une question produit : un seul lu suffit pour qu'une fiche de la famille T120 à T128 réponde à la place de l'attente T15.
export const SUJETS_PRODUIT: readonly string[] = [...SUJETS_LEXIQUES.map(([c]) => c), 'formation'];
export const sujetProduitEcrit = (texteBrut: string): boolean => motsDeReprise(texteBrut).some((m) => SUJETS_PRODUIT.includes(m));
// Guide d'utilisation numérique (« article manquant » qui n'en est pas un : guides et livrets PDF, analyse Futurlog et boîte, point 7).
const MOTS_GUIDE = ['guide*', 'livret*', 'notice*', 'pdf', 'ebook*', 'e book*'];
// Livraison avant achat : frais, délai, pays livrés.
const MOTS_LIVRAISON = ['livr*', 'frais de port', 'frais d envoi', 'frais denvoi', 'expedi*', 'delai*', 'shipping', 'envio*', 'spedizion*', 'versand*'];
// Facture ; correction ou mention à ajouter (n° de TVA, raison sociale, adresse de facturation).
const MOTS_FACTURE = ['factur*', 'invoice*', 'rechnung*', 'fattur*'];
const MOTS_FACTURE_CORRECTION = [
  'tva', 'intracom*', 'raison sociale', 'siret', 'siren', 'societe', 'entreprise', 'adresse de facturation', 'corrig*', 'correct*', 'modifi*', 'refaire', 'erreur*', 'vat',
];
// N° de TVA intracommunautaire ou SIRET écrit : un mot de TVA (TVA, VAT, intracom…, SIRET, SIREN) et un identifiant d'au moins 8 chiffres ; un booléen, la valeur
// n'est jamais gardée (aucune donnée personnelle en base).
export function numeroTvaEcrit(texteBrut: string): boolean {
  const t = texteBrut.normalize('NFKC').toUpperCase().replace(/(?<=\d)[ .](?=\d)/g, '');
  if (!/\b(?:TVA|VAT|INTRACOM\w*|SIRET|SIREN|IVA|UST)\b/.test(t)) return false;
  return /\b(?:[A-Z]{2} ?)?[0-9A-Z]{0,2}\d{8,14}\b/.test(t);
}
// FACTURE-1201 (décision n° 20 de Simon, 2026-12-01) : « TVA seule ». Condition POSITIVE, échec fermé (vocabulaireFerme) : une demande d'ajouter le n° de TVA
// intracommunautaire à la facture d'une commande, rien d'autre. Ni raison sociale, SIRET, adresse, montant, société ni « refaire » ne sont admis : un
// message qui en porte un mot reste à l'équipe (T93 ou l'exception). Le n° de TVA lui-même est retiré avant le contrôle (core/tva.ts sansNumeroTva) ; les
// nombres admis sont le n° de commande seul.
export const VOCABULAIRE_T170 = vocabulaire(`${POLITESSE} que ma mon la le l' de d' du au à en et sur pour je j' j'ai ai voudrais souhaite souhaiterais aimerais
  ajouter ajoutez ajout rajouter mettre mettez mise jour numéro n° tva intracommunautaire facture commande n° pouvez-vous pourriez-vous pouvez vous
  hello hi please add my vat number to invoice order thanks thank you for the on can you could
  hola gracias por favor hallo bitte danke`);
const SANS_CHAMP_COMMANDE = /^[ \t]*Commande : .*$/gm;
export function demandeTvaSeule(texteBrut: string, noms: readonly (string | null)[], nombres: ReadonlySet<string>): boolean {
  const texte = sansNumeroTva(texteBrut.replace(SANS_CHAMP_COMMANDE, ''));
  return vocabulaireFerme(texte, VOCABULAIRE_T170, noms, nombres);
}

// Professionnelle (salon, institut, esthéticienne, compte pro) ; jamais « professionnel » seul : c'est le nom de la marque.
const MOTS_PROFESSIONNEL = ['salon*', 'institut*', 'esthetici*', 'compte pro*', 'prix pro*', 'mon activite', 'ma structure', 'auto entrepreneu*', 'autoentrepreneu*', 'prothesiste*', 'lash artist*', 'brow artist*'];
// Code promotionnel ; refusé au panier.
const MOTS_CODE_PROMO = [
  'code promo*', 'code de reduction', 'code reduc*', 'code promotionnel*', 'coupon*', 'bon de reduction', 'code de bienvenue', 'code bienvenue', 'code avantage',
  'code vip', 'promo code', 'discount code', 'codigo de descuento', 'codice sconto', 'gutschein*', 'rabattcode*',
];
const MOTS_CODE_REFUSE = [
  'marche pas', 'fonctionne pas', 'passe pas', 'accepte pas', 'pas accepte*', 'refus*', 'invalide*', 'expire*', 'applique pas', 'pas applique*', 'pas pris en compte',
  'doesnt work', 'not working', 'invalid',
];
// Demande d'un appel ou d'un rendez-vous téléphonique (analyse Futurlog et boîte, point 14 : refusée, renvoi au guide, à la vidéo, à la formation).
const MOTS_APPEL = ['appel*', 'appeler', 'telephon*', 'rappeler', 'me rappeler', 'visio*', 'numero de telephone'];
// Noms renseignés écrits (FaitsReprise.nomsRenseignesEcrits) : pour chaque valeur `noms_reconnus_*` de Contexte.valeursRenseignees, vraie si l'un de ses
// noms, replié, est écrit comme une suite de mots entiers (« belgique » ne se lit pas dans « belgiques »). Aucun extracteur libre : seuls les noms renseignés.
export function nomsRenseignesEcrits(texteBrut: string, valeurs: Readonly<Record<string, readonly string[]>> | undefined): string[] {
  if (valeurs === undefined || valeurs === null) return [];
  const r = ` ${replieDe(texteBrut)} `;
  return Object.entries(valeurs)
    .filter(([nom, noms]) => nom.startsWith('noms_reconnus_') && Array.isArray(noms) && noms.some((n) => {
      const pli = typeof n === 'string' ? replieDe(n).trim() : '';
      return pli !== '' && r.includes(` ${pli} `);
    }))
    .map(([nom]) => nom)
    .sort();
}
// Démarchage d'une prestation (Simon, 2026-11-22 : « le démarchage commercial devient aucune réponse ») : une entreprise (voix « nous ») qui offre un
// service (prestataire, devis, agence, nos services, notre société), SANS aucun mot de distribution ni de revente (distribu*, revend*, grossiste,
// référencer, wholesale, reseller, tarif partenaire, revente) : une demande de distribution est une piste (T69, T70), jamais un silence. Échec fermé.
const OFFRE_SERVICE = compiler(['prestataire*', 'devis', 'agence*', 'notre societe', 'nos services', 'agency|agencies']);
const PISTE_DISTRIBUTION = compiler(['distribu*', 'referenc*', 'revend*', 'revente', 'grosiste*', 'tarif* partenaire*', 'distributor*', 'wholesale*', 'reseler*']);
// DEMARCHAGE-VENTES-1228 (demande 944) : la même offre à la première personne : « je peux vous aider à générer des commandes », payée à la commission ou au partage, ET le
// n° de messagerie privée demandé à la boutique. Les deux ensemble : une cliente qui donne son WhatsApp, une créatrice ou une revendeuse n'y sont jamais.
const OFFRE_DE_VENTES = compiler([
  'generer|augmenter|booster|multiplier vos|tes|des ventes|commandes', 'a la comision', 'commandes|ventes suplementaire*',
]);
const MESSAGERIE_DEMANDEE = compiler(['votre|ton|vos numero*|contact* whatsap|telegram']);
const MOT_DE_CREATRICE = compiler(['instagram', 'tiktok', 'contenu*', 'ugc', 'institut*', 'salon*', 'mes clientes', 'ambassadrice*', 'influenceu*']);
export function offreDeVentesSeule(replie: string): boolean {
  return aUnMotif(replie, OFFRE_DE_VENTES) && aUnMotif(replie, MESSAGERIE_DEMANDEE) && !aUnMotif(replie, PISTE_DISTRIBUTION) && !aUnMotif(replie, MOT_DE_CREATRICE);
}
// DEMARCHAGE-PRODUIT-1231 (demandes 126, 409, 696, 993 : le même fournisseur, quatre fois en six semaines) : un inconnu présente SON produit en
// anglais ET demande s'il nous intéresse. Une offre de fabrication, de marque blanche ou de distribution, un salon, une créatrice ou une commande : l'équipe, comme avant.
const PRODUIT_PRESENTE = /\b(?:share|introduce)\b[^.!?]{0,60}\b(?:with|to) you\b/i;
const INTERET_DEMANDE = /\b(?:(?:are|if|would) you(?: are| be)? interested in|(?:do|would) you (?:want|like) to (?:try|know))\b/i;
const PAS_UNE_OFFRE_DE_PRODUIT = /\b(?:distribut\w*|wholesal\w*|resell\w*|retail\w*|suppl(?:y|ier|iers)|manufactur\w*|label\w*|partner\w*|collab\w*|cooperat\w*|catalog\w*|my (?:salon|studio|shop|store|clients?|customers?|order|lashes|brows)|your (?:products?|range|brand|prices?|kits?)|ambassador|instagram|tiktok|content|(?:your|a|my|our) training|course|students?|ordered|(?:I|we)(?: have)? (?:purchased|bought)|received my|refund|parcel|invoice|delivery|shipping)\b/i;
export function offreDeProduitSeule(texte: string): boolean {
  return PRODUIT_PRESENTE.test(texte) && INTERET_DEMANDE.test(texte) && !PAS_UNE_OFFRE_DE_PRODUIT.test(texte);
}
export function offreDeServiceSeule(texteSansChampCommande: string): boolean {
  const replie = plier(texteSansChampCommande);
  if (offreDeProduitSeule(texteSansChampCommande)) return true;
  if (offreDeVentesSeule(replie)) return true;
  return voixEntreprise(texteSansChampCommande) && aUnMotif(replie, OFFRE_SERVICE) && !aUnMotif(replie, PISTE_DISTRIBUTION);
}
// PRO-PARTENARIAT-1202 (décision 38 de Simon, 2026-12-02 : « Professionnels et partenariats ») : vocabulaire fermé des quatre lectures de
// core/route/negociation.ts (lecturePartenariat, familleProAnglaise). Motifs repliés (texte.ts) ; une alternative `a|b` vaut pour un seul jeton.
// Partenariat porteur (fil 12) : une structure de formation possédée ou dirigée, des élèves comptés ou des volumes, ET une demande de partenariat durable,
// de tarifs préférentiels ou professionnels, ou d'équipement. Une formatrice employée « dans un centre de formation » n'y est pas (T164 garde son cas),
// ni un institut ou un salon (professionnel qui demande les prix : T161).
export const PORTEUR_STRUCTURE = compiler([
  'mon|notre centre de formation', 'mon|notre école*|académie*|organisme*', 'dirige* un|une|le|la|notre|mon centre de formation',
  'dirige* un|une|le|la|notre|mon école*|académie*|organisme*', 'nous formons',
]);
// « Volume » seul est une technique de pose de cils (« volume russe », « pose en volume ») : seules les formes commerciales comptent.
export const PORTEUR_VOLUMES = compiler([
  'gros volume*', 'volume* important*', 'volume* de commande*', 'grande* quantite*', 'grosse* quantite*', 'grosse* commande*', 'commande* regulier*',
]);
// Élèves comptés, sur le texte replié : « 40 élèves », « une soixantaine d'élèves » (l'apostrophe repliée colle « d » au nom).
export const PORTEUR_ELEVES = /(?:^| )(?:\d+|dix|quinze|vingt|trente|quarante|cinquante|soixante|cent|[a-z]+aine)s? (?:d ?)?(?:eleve|stagiaire|apprenant|etudiant)/;
export const PORTEUR_DEMANDE = compiler([
  'partenariat*', 'partenaire*', 'collaborat*', 'collaborer', 'tarif*|prix|condition*|remise* preferentiel*', 'equiper', 'equipement*', 'durable*', 'long terme',
  'tarif*|prix professionnel*', 'tarif|tarifs|prix|compte pro', 'tarif*|prix de gros',
]);
// Distribution d'une marque (fil 1) : devenir distributrice, distribuer la marque ; T69 (gammes ouvertes, moteur) et non T161. « Distribuez-vous en
// Belgique ? » (une question de livraison) n'y est pas : seules les formes de la personne qui distribue.
export const DISTRIBUTION_MARQUE = compiler([
  'distributeur*', 'distributrice*', 'distribuer', 'distribution exclusive*', 'distribution de|des votre|vos|la|les marque*|produit*|gamme*', 'importateur*', 'importatrice*',
]);
// Débutante (fil 11) : une personne qui vient de se former ou qui débute, et qui demande l'ambassadrice, un partenariat simple ou la revente : T160.
export const DEBUTANTE = compiler([
  'je viens de me former', 'je viens de me lancer', 'je viens de commencer*', 'je viens de terminer ma formation', 'je viens d\'être formée*',
  'je viens d\'obtenir mon diplôme*|certificat*', 'fraîchement formée*|diplômée*|certifiée*', 'jeune diplômée*', 'je débute*', 'débutante*', 'je me lance',
  'je sors de formation', 'je sors de l\'école', 'je commence mon activité', 'nouvelle dans le métier',
]);
export const DEBUTANTE_DEMANDE = compiler(['ambassad*', 'partenariat*', 'partenaire*', 'collaborat*', 'collaborer', 'revendre', 'revente', 'revendeu*', 'représenter votre|vos marque*|produit*']);
export const DEBUTANTE_HORS = compiler(['contrat*', 'mettre fin', 'résili*', 'impayé*', 'arnaque*', 'facture*', 'payer', 'paiement*', 'rémunér*', 'salaire*']);
// Professionnel qui demande les prix (fil 25), au-delà des mots de TARIF_PRO : un catalogue, une grille ou « vos tarifs » demandés par une personne qui se dit
// professionnelle (salon, institut, esthéticienne, compte pro). Les deux sont requis : une cliente qui demande le catalogue n'est pas une professionnelle.
export const PRO_MARQUEUR = compiler([
  'esthéticien*', 'prothésiste*', 'onglerie*', 'mon|notre|un|une salon*|institut*|spa|cabinet*', 'je suis professionnel*|pro', 'en tant que professionnel*|pro',
  'siret', 'compte pro*|professionnel*',
]);
export const PRO_PRIX = compiler(['catalogue*', 'grille*', 'liste de|des prix|tarif*', 'vos tarif*|prix', 'tarification*', 'condition* tarifaire*']);
// Anglais (fil 25 : « professional pricing », « wholesale account ») : lu seulement pour un message détecté anglais, jamais sur un texte français. Déclencheur
// et vocabulaire fermé : tout mot hors liste (refund, broken, never, not, distributor…) garde l'exception d'avant. La réponse T161 part en français.
export const PRO_PRIX_ANGLAIS = compiler([
  'professional pricing|price*|rate*', 'pro pricing|price*', 'wholesale*', 'trade account*|pricing|price*', 'price list*', 'bulk pricing|price*', 'salon pricing|price*',
  'resell', 'reseller*',
]);
export const VOCABULAIRE_PRO_ANGLAIS = vocabulaire(`hello hi dear good morning afternoon team i i'm we we're am are own run manage have has work at as a an the
  my our your beauty salon nail nails lash lashes brow brows studio spa institute clinic business professional professionals esthetician beautician
  technician artist and would like love to know get receive see open set up create account accounts pricing price prices list catalog catalogue
  wholesale trade rates rate products product range brand do does you offer is there any possible available please thank thanks in advance
  regards best kind sincerely could can send me us for about interested information info resell reseller i'd we'd also`);
// T20 : la réponse dit « en dehors de l'Union européenne » ; seul un pays de la liste fermée validée par Brow.X la rend juste (jamais les Canaries ni l'outre-mer).
export const paysTiersDouaneEcrit = (texteBrut: string): boolean => paysTiersDouane(replieDe(texteBrut));

// T13, négation (revue adverse, tour 3) : « ne », « n' », « plus » (et « no longer ») ne sont plus dans le vocabulaire ; « je ne souhaite plus
// annuler » ou « je ne voudrais plus, s'il vous plaît, changer » restent à l'équipe. Seule la raison courante, écrite telle quelle et close par
// une ponctuation ou la fin du texte, est retirée avant le contrôle : « je n'en ai plus besoin », « I no longer need it ».
export function sansRaisonT13(texte: string): string {
  return texte
    .replace(/(^|[\s,;.!])je n['’‘ʼ]en ai plus besoin(?=\s*(?:[.!,;]|$))/giu, '$1')
    .replace(/(^|[\s,;.!])I no longer need (?:it|them)(?=\s*(?:[.!,;]|$))/giu, '$1');
}

// Vocabulaire d'une question de suivi sur une commande (revue adverse, tour 3). La porte qui l'exigeait de tout le texte (suiviFerme, dernière
// porte de T1, T2, T10 à T12) est retirée par l'arbitrage du 2026-11-17 (R6 tient par le fait) ; la liste ne sert plus qu'à reconnaître un mot
// de demande dans une signature après une formule de politesse (motDeDemande).
export const VOCABULAIRE_SUIVI = vocabulaire(`${POLITESSE} que ma mon la le l' de d' du au à en et commande colis n° numéro
  est partie parti bien route est-elle est-il où se trouve trouve-t-elle elle il me dire tenir courant je j' j'ai ai n'ai n'est ne n' pas jamais rien vois voir
  arrivée arrivé arriver arrivés point relais retirer récupérer puis-je peux passer code retrait suivi bloqué bloquée ne bouge bouger plus
  avance toujours reçu reçue eu mail d'expédition expédition expédiée expédié pouvez-vous faire quelque chose regarder vérifier que dois-je quand
  sera livrée livré a été votre suivez avec lien ci-dessous une capture compte confirmée voulais savoir si était
  question sur via site écrit depuis ici voici postal doit être demain
  hello hi where is my order has shipped thanks thank you for keeping me posted please have not received any tracking
  hola dónde está mi pedido ha salido el gracias por mantenerme informada informado su ayuda con este
  buongiorno è partito il mio ordine grazie mille resto in attesa di una risposta dove si trova per favore
  hallo ist die bestellung versandt danke dass sie mich auf dem laufenden halten guten tag wo meine bitte schön`);
// T150 (SUIVI-LIVRE-1126, 2026-11-26) : question de suivi d'une commande indiquée livrée. Condition POSITIVE, échec fermé (vocabulaireFerme) : la sonde
// du lot montrait que la famille nonReception laisse passer « je ne trouve pas mon colis », « il n'est pas dans ma boîte aux lettres », « le livreur ne
// l'a pas déposé », « mon colis a disparu », « volée », « perdu » ; « indiquée comme livrée » y serait faux. VOCABULAIRE_SUIVI sans aucune négation
// (ne, n', pas, jamais, rien, plus, not), sans réception (reçu, eu, received), sans blocage, sans point relais ni retrait, sans action demandée
// (faire quelque chose), sans pièce (capture), sans date (demain). Tout autre mot : l'exception d'avant.
export const VOCABULAIRE_T150 = vocabulaire(`${POLITESSE} que ma mon la le l' de d' du au à en et commande colis n° numéro
  est partie parti bien route est-elle est-il où se trouve trouve-t-elle elle il me dire tenir courant je j' j'ai ai
  arrivée arrivé arriver arrivés suivi
  avance mail d'expédition expédition expédiée expédié pouvez-vous regarder vérifier quand
  sera livrée livré a été votre avec lien voulais savoir si était question sur via site depuis code postal
  hello hi where is my order has shipped thanks thank you for keeping me posted please
  hola dónde está mi pedido ha salido el gracias por mantenerme informada informado su ayuda con este
  buongiorno è partito il mio ordine grazie mille resto in attesa di una risposta dove si trova per favore
  hallo ist die bestellung versandt danke dass sie mich auf dem laufenden halten guten tag wo meine bitte schön`);
// Plusieurs commandes évoquées (revue adverse, 2026-11-17, R6) : le fait (concurrente active) ne voit ni une commande terminée ni une commande
// passée sous une autre adresse. Une réponse de suivi (T1, T2, T10 à T12) ne vise qu'UNE commande : classes grammaticales fermées, cinq langues,
// où qu'elles soient : altérité (autre, other, otro, altro, ander…), ordinal ou antériorité (seconde, 2e, d'avant, précédente, previous…),
// pronom démonstratif (celle, celui, that one), multiplicité (commandé deux fois, ordered twice, both, beide, ambos, entrambi), nom de commande ou de colis au
// pluriel ou précédé d'un déterminant pluriel (mes, des, les, deux, 2, plusieurs). « Ma première commande » n'en est pas : la fidélité.
const PLUSIEURS_COMMANDES = compiler([
  'autre|autres|lautre|lautres|dautre|dautres|other|others|another|otro|otra|otros|otras|altro|altra|altri|altre|laltro|laltra|ander*|weitere*',
  'second|seconde|secondes|deuxieme*|2e|2eme|segundo|segunda|secondo|seconda|zweite*|precedent*|previous|earlier|anterior*|vorherige*|ancien*|lanciene*|davant|older',
  'cele|celes|celui|ceux|celeci|celela',
  'that|this one',
  'comande* deux|2|3|trois|plusieurs fois',
  'ordered twice',
  'both|beide|beiden|ambos|ambas|entrambi|entrambe|chacune|chacun',
  'comandes|paquets|envois|livraisons|orders|parcels|packages|shipments|pedidos|paquetes|envios|ordini|pachi|spedizioni|bestelungen|pakete|sendungen|lieferungen',
  'mes|des|les|nos|vos|ces|deux|deu|2|3|trois|plusieurs|tous|toutes|two|dos|due|zwei colis|comande*|paquet*|envoi*|order*|parcel*|package*|pedido*|paquete*|ordine*|paco|pachi|bestelung*|paket*',
  'mes|des|les|nos|vos|ces|deux|deu|2|3|trois|plusieurs|tous|toutes|two|dos|due|zwei * colis|comande*|paquet*|envoi*|orders|parcels|packages|pedidos|paquetes|ordini|pachi|bestelungen|pakete',
]);
export function plusieursCommandesEvoquees(texteBrut: string): boolean {
  return aUnMotif(plier(texteBrut), PLUSIEURS_COMMANDES);
}

// N° lu par la formule d'annonce (core/route/numero.ts, numerosAnnonces ; revue adverse du 2026-11-17, tour 2) : il n'est strict que si le MESSAGE
// ENTIER n'évoque pas une autre commande. Au filet R6 (plusieursCommandesEvoquees) s'ajoutent, pour ce seul contrôle, les ordinaux et adjectifs
// d'altérité employés seuls (« C'était ma première, la nouvelle n'est jamais arrivée », « It was my first, the new one never came ») : un mot
// d'ALTERITE_ANNONCE à trois mots au plus d'un nom de commande ou d'un verbe (VERBES_ANNONCE, être, avoir, arriver, recevoir, commander…). Le filet
// R6 n'en reçoit rien : « ma première commande » y reste la fidélité. Au doute, aucun n° strict : la demande reste à l'équipe.
const ALTERITE_ANNONCE = compilerSansElisionMin([
  'premier|premiere|premieres|1er|1ere|1re|nouvel|nouvele|nouveles|nouveau|nouveaux|ancien*|dernier|derniere|dernieres|precedent*',
  'first|1st|new|newer|old|older|last|latest|previous|primer|primera|primero|nueva|nuevo|vieja|viejo|ultima|ultimo|prima|primo|nuova|nuovo',
  'vecchia|vecchio|erste*|neue|neuen|neuer|alte|alten|alter|letzte*|vorherige*',
]);
const NOMS_ANNONCE = compilerSansElisionMin([
  'comande*|cde|cmd|colis|paquet*|envoi*|one|order*|parcel*|package*|pedido*|paquete*|ordine|ordini|paco|pachi|bestelung*|paket*|sendung*|lieferung*',
]);
const VERBES_ANNONCE = compilerSansElisionMin([
  'est|etait|etaient|cest|cetait|nest|netait|a|ai|as|ont|avait|sont|arive*|recu|recue|recus|recues|pase|pasee|livre|livree|livres|livrees|envoye*|expedie*|venu|venue|parti|partie',
  'is|was|were|are|has|have|had|came|arived|received|got|ordered|placed|delivered|shiped|sent|isnt|wasnt',
  'es|era|fue|ha|he|lego|legado|legada|recibi*|pedi|hice|enviad*|entregad*',
  'e|ho|arivat*|ricevut*|ordinat*|spedit*|consegnat*',
  'ist|war|hat|habe|kam|angekomen|erhalten|bestelt|geliefert|verschickt|versendet',
]);
function compilerSansElisionMin(sources: string[]): RegExp[] {
  return sources.map((src) => motif(src, 0));
}
const FENETRE_ALTERITE = 3;
export function autreCommandeEvoqueeAnnonce(texteBrut: string): boolean {
  const replie = plier(texteBrut);
  if (aUnMotif(replie, PLUSIEURS_COMMANDES)) return true;
  const js = jetons(replie);
  const est = (j: string, re: RegExp[]): boolean => re.some((r) => new RegExp(r.source).test(j));
  for (let i = 0; i < js.length; i++) {
    if (!est(js[i]!, ALTERITE_ANNONCE)) continue;
    for (let k = Math.max(0, i - FENETRE_ALTERITE); k <= Math.min(js.length - 1, i + FENETRE_ALTERITE); k++) {
      if (k !== i && (est(js[k]!, NOMS_ANNONCE) || est(js[k]!, VERBES_ANNONCE))) return true;
    }
  }
  return false;
}

// Proposition de partenariat construite (revue adverse, 2026-11-17, T18) : un verbe de proposition ou de souhait affirmé (propose, aimerais,
// souhaiterais, souhaite, voudrais) suivi, à trois mots au plus, de son objet (collaboration, collaborer, partenariat, ambassadrice, travailler).
// « Je souhaite mettre fin à ma collaboration » n'en est pas une (cinq mots), ni une question.
const VERBES_PROPOSITION = compiler(['propose|proposer|aimerais|jaimerais|souhaiterais|souhaite|voudrais']);
const OBJETS_PROPOSITION = compiler(['colaboration*|colaborer|partenariat*|ambasadrice*|ambasadeur*|travailer']);
export function propositionPartenariat(texteSansChampCommande: string): boolean {
  if (/[?¿]/.test(texteSansChampCommande)) return false;
  return suivi(plier(texteSansChampCommande), VERBES_PROPOSITION, OBJETS_PROPOSITION, 3);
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
  // Revue finale (2026-11-17) : l'exemption ne vient plus que d'un verbe de retour FRANÇAIS non nié (retourNonNie). La clé `retour` étrangère
  // n'exempte plus : sa négation (« I do not want to return it », « no quiero devolverlo ») n'est pas lue, l'exemption échouait ouverte.
  // Revue adverse (2026-11-17) : et une demande de retour construite (retourDemande), condition positive.
  // Revue adverse, tour 3 : et aucune négation ni second objet dans tout le message (retourSansNegationNiAutreObjet).
  const retourProduit = retourNonNie(replie) && !aUnMotif(replie, FAUX_RETOURS) && retourDemande(texteBrut) && retourSansNegationNiAutreObjet(texteBrut);

  const signaux = new Set<Signal>(etrangers.flatMap((m) => m.signaux));
  if (defaut) signaux.add('defaut');
  if (sante) signaux.add('sante');
  if (plagesSansContenu(replie).length > 0) signaux.add('colis_recu_sans_contenu');
  if (marqueurNonNie(replie, options.sansPointRelais === true ? SIG_EVENEMENT_SANS_POINT_RELAIS : SIG_EVENEMENT)) signaux.add('evenement_transporteur');
  if (aUnMotif(replie, SIG_RETOUR_POSTE)) signaux.add('retour_deja_poste');
  if (cooccurrence(replie, PARCOURS_A, PARCOURS_B, 5)) signaux.add('parcours_deja_tente');
  if (aUnMotif(replie, options.sansPointRelais === true ? SIG_VERIFICATIONS_SANS_POINT_RELAIS : SIG_VERIFICATIONS)) signaux.add('verifications_deja_faites');
  if (aUnMotif(replie, SIG_AUTRE_COMMANDE) || cooccurrence(replie, AUTRE_A, AUTRE_B, 3) || suivi(replie, PREMIERE_COMANDE, PAS_ARIVEE, 5))
    signaux.add('autre_commande');

  return {
    replie,
    familles,
    signaux,
    ia: aUnMotif(replie, IA) || ou('ia'),
    menace: aUnMotif(sansAvocatIngredient(replie), MENACE) || ou('menace'),
    indiceTemporel: aUnMotif(replie, TEMPOREL_URGENCE) || ou('indiceTemporel'),
    resolution: aUnMotif(sansAnnonceDePiece(replie), RESOLUTION) || ou('resolution'),
    autreIntentionProuvee: aUnMotif(replie, AUTRE_INTENTION) || ou('autreIntentionProuvee'),
    bloquantReprise: aUnMotif(replie, BLOQUANTS_REPRISE) || ou('bloquantReprise') || /\?/.test(texteBrut),
    marqueurCloture: aUnMotif(replie, BLOQUANTS_CLOTURE) || ou('bloquantReprise') || /\?/.test(texteBrut),
    preuveT3: aUnMotif(replie, PREUVES_T3),
    remboursement,
    remboursementSansRetour: remboursement && !retourProduit,
    referenceTemporelleEtrangere: ou('referenceTemporelle'),
    dommageVisible: dommageVisibleT16(texteBrut, replie),
    // Bloquant : toute occurrence compte, sans négation (revue du lot 6) ; un « pas » placé avant ne doit pas rouvrir T16.
    defautFonctionnel: aUnMotif(replie, DEFAUT_FONCTIONNEL) || aUnMotif(replie, T16_BLOQUANTS),
    demarchage: aUnMotif(replie, DEMARCHAGE),
  };
}

// Témoins de lire() (2026-12-16, demande de Brow.X : « la raison exacte, le mot qui l'a bloqué ») : pour chaque famille du §2.1 et chaque signal de R8,
// les plages de jetons qui l'ont déclenché, par les MÊMES motifs que lire() (français) et les lexiques étrangers (langue notée). Les jetons sont ceux
// du texte replié avant correction des fautes (un jeton pour un jeton). Affichage seulement, jamais une décision. Test d'invariant : une famille ou un
// signal vrai dans lire() a au moins une plage ici (core/route/temoins.test.ts).
export interface TemoinLu extends Plage { langue: 'fr' | LangueComprise }
export interface TemoinsDeLecture { jetons: string[]; temoins: Partial<Record<CleTemoin, TemoinLu[]>> }
const TEMOINS_ETRANGERS = LEXIQUES_ETRANGERS.map((l) => ({ langue: l.langue as LangueComprise, lire: compilerTemoins(l) }));
export function temoinsDeLecture(texteBrut: string, options: { sansPointRelais?: boolean } = {}): TemoinsDeLecture {
  const avant = jetons(plier(texteBrut));
  const replie = corrigerFautes(avant, VOCABULAIRE).join(' ');
  const js = jetons(replie);
  const de = (re: RegExp[]): Plage[] => re.flatMap((r) => plages(replie, r));
  const nonNie = (re: RegExp[]): Plage[] => de(re).filter((p) => !nie(js, p.debut));
  const fr: Partial<Record<CleTemoin, Plage[]>> = {
    autoErreur: [...de(AUTO_ERREUR), ...plages(replie, PAR_ERREUR)],
    envoiErrone: de(ENVOI_ERRONE),
    defaut: nonNie(DEFAUT),
    sante: de(SANTE),
    nonReception: [...plagesCooccurrence(replie, NR_NEGATIONS, NR_RECEPTION, 4), ...de(NR_PHRASES)],
    livre: de(LIVRE),
    annulMod: [...de(ANNUL_MOD), ...plages(replie, CHANGER)],
    colis_recu_sans_contenu: plagesSansContenu(replie),
    evenement_transporteur: nonNie(options.sansPointRelais === true ? SIG_EVENEMENT_SANS_POINT_RELAIS : SIG_EVENEMENT),
    retour_deja_poste: de(SIG_RETOUR_POSTE),
    parcours_deja_tente: plagesCooccurrence(replie, PARCOURS_A, PARCOURS_B, 5),
    verifications_deja_faites: de(SIG_VERIFICATIONS),
    autre_commande: [...de(SIG_AUTRE_COMMANDE), ...plagesCooccurrence(replie, AUTRE_A, AUTRE_B, 3), ...plagesCooccurrence(replie, PREMIERE_COMANDE, PAS_ARIVEE, 5, true)],
  };
  const temoins: Partial<Record<CleTemoin, TemoinLu[]>> = {};
  const ajouter = (cle: CleTemoin, p: Plage[], langue: TemoinLu['langue']): void => {
    if (p.length > 0) (temoins[cle] ??= []).push(...p.map((x) => ({ ...x, langue })));
  };
  for (const [cle, p] of Object.entries(fr) as [CleTemoin, Plage[]][]) ajouter(cle, p, 'fr');
  const avantJoint = avant.join(' ');
  for (const e of TEMOINS_ETRANGERS) for (const [cle, p] of Object.entries(e.lire(avantJoint)) as [CleTemoin, Plage[]][]) ajouter(cle, p, e.langue);
  return { jetons: avant, temoins };
}

// Preuve d'une demande de retour dans un passage cité : verbe au présent, futur ou conditionnel (jamais « j'ai renvoyé »).
export function preuveDemandeRetour(passage: string): boolean {
  const replie = plier(passage);
  return aUnMotif(replie, PREUVES_T3) && !aUnMotif(replie, PASSE_COMPOSE);
}
