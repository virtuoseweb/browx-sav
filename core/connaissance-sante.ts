// Fiches SANTÉ validées de la base de connaissance (décision 16 de Simon, 2026-12-01 soir : « Santé, allergie, produit périmé. Automatisé à partir de
// la base de connaissance, qui peut être enrichie en amont par recherche web »). 18 fiches rédigées et sourcées le 2026-12-01 (pages de la marque,
// règlement (CE) n° 1223/2009, ANSM, Anses, DGCCRF, service-public.gouv.fr), à relire par l'équipe Brow.X avant toute mise en service. Aucune n'est un avis
// médical. Module pur, sans base ni réseau.
// « Santé validée » (lot SANTE-1201) : une fiche SEMÉE PAR LE DÉPÔT depuis cette liste, et elle seule. Le drapeau vit ici, en code, sans colonne : une
// information de la base est une fiche santé validée quand elle est d'origine `equipe`, écrite par le service, jamais modifiée par l'équipe, et que son
// empreinte (question, réponse, sources : core/connaissance-controle.ts empreinteInformation) est celle d'une fiche ACTIVE de FICHES_SANTE. Par
// construction : jamais une fiche Shopify, jamais une recherche web, jamais un texte écrit ou modifié par l'équipe (l'empreinte change). Seules ces fiches
// peuvent répondre à un message de santé, et seulement par leur texte fixe (core/connaissance-reponse.ts traiterSante : l'IA choisit la fiche, elle
// n'écrit rien) ; le contrôle `sensible` reste en vigueur pour toutes les autres informations.
// `prudence` : `info` (information générale) ; `reaction` (la cliente déclare une réaction : la réponse part et le dossier reste urgent et signalé à
// l'équipe, R9 du routeur, pour que la marque puisse déclarer un effet indésirable) ; `non_couvert` (aucune source fiable : la réponse renvoie à un
// professionnel de santé).
// Valeur inconnue (H10 b) : marqueur « [à personnaliser : …] » (core/a-personnaliser.ts ; la forme {A_RENSEIGNER:…} est refusée par le contrôle d'une
// information de l'équipe, accolades). Même règle que le catalogue des modèles (moteur_valeur_a_renseigner) : une fiche qui porte un marqueur est semée
// mais INACTIVE, jamais candidate (FICHES_SANTE_ACTIVES l'exclut), listée dans FICHES_SANTE_INACTIVES ; une fois la valeur connue, le texte complété
// entre dans le dépôt (nouvelle question semée), jamais par une écriture dans l'application.
import type { FicheGenerale } from './connaissance-generales.ts';
import { porteUnMarqueur } from './a-personnaliser.ts';
import { plier } from './anonymize.ts';
import { AUTEUR_SERVICE, empreinteInformation, santeLue, sensibleBase } from './connaissance-controle.ts';
import type { Source } from './connaissance-controle.ts';
import { normaliserPourFiltre } from './filtre-texte-ia.ts';

export const PRUDENCES_SANTE = ['info', 'reaction', 'non_couvert'] as const;
export type PrudenceSante = (typeof PRUDENCES_SANTE)[number];

export interface FicheSante extends FicheGenerale {
  code: string; // F01 à F18
  prudence: PrudenceSante;
  formulations: readonly string[]; // cinq formulations de la question, dont une en anglais (corpus des tests)
}

const LU = '2026-12-01';
const web = (url: string, titre: string) => ({ type: 'web', url, titre, lu_le: LU }) as const;
const produit = (chemin: string, titre: string) => web(`https://browxprofessionnel.com/products/${chemin}`, `Fiche produit Brow.X Professionnel : ${titre}`);
const REGLEMENT = web('https://eur-lex.europa.eu/eli/reg/2009/1223/oj', 'Règlement (CE) n° 1223/2009 relatif aux produits cosmétiques');
const REGLEMENT_CONSOLIDE = web('https://eur-lex.europa.eu/legal-content/FR/TXT/HTML/?uri=CELLAR:b8b575b5-2a9c-11f0-8a44-01aa75ed71a1', 'Règlement (CE) n° 1223/2009, version consolidée');
const ANSM_COLORATIONS = web('https://ansm.sante.fr/uploads/2021/03/11/0e7b1006d4bf0500e3ac7ef489ebdea6.pdf', 'ANSM, colorations capillaires : conseils d’utilisation');
const ANSM_COSMETIQUES = web('https://ansm.sante.fr/uploads/2021/03/11/71d7cd061c2b47e0ab20a040b0435887.pdf', 'ANSM, bien utiliser les produits cosmétiques');
const ANSES_N28 = web('https://vigilanses.anses.fr/sites/default/files/VigilAnses_N28_Teintures.pdf', 'Anses, VigilAnses n° 28 : teintures');
const ANSES_ARTICLE = web('https://www.anses.fr/fr/article/cosmetiques-comment-mieux-proteger-sante-consommateurs', 'Anses, cosmétiques : comment mieux protéger la santé des consommateurs');
const ANSES_COSMETOVIGILANCE = web('https://www.anses.fr/fr/nos-missions/surveiller-et-alerter/dispositifs-de-cosmetovigilance-et-tatouvigilance', 'Anses, cosmétovigilance et tatouvigilance');
const SANTE_GOUV = web('https://sante.gouv.fr/soins-et-maladies/signalement-sante-gouv-fr/article/signaler-un-effet-indesirable-lie-a-un-produit-cosmetique', 'Ministère de la Santé, signaler un effet indésirable lié à un produit cosmétique');
const URGENCES = web('https://www.service-public.gouv.fr/particuliers/vosdroits/F33954', 'Service-public.gouv.fr, numéros d’urgence');
const DGCCRF = web('https://www.economie.gouv.fr/dgccrf/cosmetiques-quand-des-produits-reserves-aux-professionnels-sont-vendus-des-particuliers', 'DGCCRF, produits réservés aux professionnels vendus à des particuliers');
const THUYA_GEL = produit('gel-permanent-thuya-pour-brow-lift', 'Gel Permanent Thuya');
const THUYA_NEUTRALISANT = produit('browlift-thuya-gel-neutralisant-thuya-step-2', 'Crème Neutralisante Thuya');
const ELAN = produit('elan-emulsion-oxydante-2', 'émulsion oxydante Élan');
const BRONSUN_CREME = produit('bronsun-teinture-creme-sourcils-et-cils', 'teinture crème Bronsun');
const NOEMI = produit('noemi-gel-teinture-hybride-pour-cils-et-sourcils', 'teinture hybride Noemi');

export const FICHES_SANTE: readonly FicheSante[] = [
  {
    code: 'F01', prudence: 'info', sujet: 'Santé, test d’allergie avant usage',
    question: 'Faut-il faire un test d’allergie avant d’utiliser le produit ?',
    formulations: [
      'Faut-il faire un test d’allergie avant d’utiliser le produit ?', 'Combien de temps avant l’application dois-je faire le test cutané ?',
      'Comment faire le test d’allergie avant une teinture ou un lash lift ?', 'Quel est le délai du patch test avant la prestation ?',
      'Do I need to do a patch test before using this product, and how long before?',
    ],
    reponse: 'Le test cutané et son délai dépendent du produit : suivez la notice ou la fiche du produit concerné. D’après les fiches du site, le délai est d’au moins 24 heures pour la teinture Thuya, de 24 heures pour la poudre décolorante Bronsun, de 24 à 48 heures pour le kit Brow.X Pro 2-en-1 et de 48 heures pour les teintures crème Bronsun. Pour la méthode, [à personnaliser : protocole du test cutané recommandé par Brow.X]. Une absence de réaction au test ne garantit pas l’absence de réaction ultérieure.',
    sources: [
      produit('thuya-teinture-sourcils-cils', 'teinture Thuya'), produit('bronsun-poudre-decolorante-pour-sourcils-10g', 'poudre décolorante Bronsun'),
      produit('brow-x-pro-kit-2-en-1-brow-lift-express', 'kit Brow.X Pro 2-en-1'), produit('bronsun-kit-teinture-creme-sourcils-cils-7-couleurs-developpeur', 'kit teinture crème Bronsun'),
      ANSM_COLORATIONS,
    ],
  },
  {
    code: 'F02', prudence: 'info', sujet: 'Santé, antécédent de réaction à une teinture',
    question: 'J’ai déjà fait une allergie à une teinture, puis-je utiliser vos produits ?',
    formulations: [
      'J’ai déjà fait une allergie à une teinture, puis-je utiliser vos produits ?', 'Ma cliente a déjà réagi au henné noir, puis-je faire la prestation ?',
      'Je suis allergique à une teinture capillaire, puis-je teindre mes sourcils ?', 'Mon client a déjà eu une réaction lors d’une précédente prestation cils, que faire ?',
      'I had an allergic reaction to a hair dye before, can I still use this product?',
    ],
    reponse: 'Nous ne pouvons pas évaluer une situation personnelle. Certaines mentions de produits indiquent de ne pas les utiliser après une réaction à une coloration ou au henné noir, par exemple l’émulsion oxydante Élan sur notre site. Demandez l’avis d’un médecin ou d’un allergologue avant toute utilisation, et consultez la liste des ingrédients sur l’emballage du produit.',
    sources: [ELAN, REGLEMENT_CONSOLIDE, ANSES_N28],
  },
  {
    code: 'F03', prudence: 'reaction', sujet: 'Santé, réaction cutanée après usage',
    question: 'J’ai fait une réaction allergique après avoir utilisé ce produit, que dois-je faire ?',
    formulations: [
      'J’ai des rougeurs et des démangeaisons depuis une prestation avec votre produit.', 'Ma peau gonfle et brûle après l’application, que dois-je faire ?',
      'J’ai fait une réaction allergique après avoir utilisé ce produit.', 'Mes paupières sont rouges et irritées depuis hier.',
      'I have a rash and itching after using this product, what should I do?',
    ],
    reponse: 'Arrêtez d’utiliser le produit ; s’il est encore sur la peau, rincez-le immédiatement. Consultez un professionnel de santé (médecin ou pharmacien) ; en cas de difficultés pour respirer ou de gonflement de la gorge, appelez le 15 ou le 112 sans attendre. Envoyez-nous le nom du produit, son numéro de lot et des photos de la zone touchée. Gardez le produit et son emballage.',
    sources: [ANSES_ARTICLE, ANSES_N28, ANSM_COSMETIQUES, ANSM_COLORATIONS, URGENCES],
  },
  {
    code: 'F04', prudence: 'reaction', sujet: 'Santé, réaction d’une cliente après une prestation',
    question: 'Ma cliente a réagi après la prestation, que dois-je faire ?',
    formulations: [
      'Ma cliente a réagi après la prestation, que dois-je faire ?', 'Une cliente a les paupières gonflées après un lash lift avec votre produit.',
      'Mon client se plaint de brûlures après la teinture de ses sourcils.', 'Une cliente me dit être allergique depuis la prestation.',
      'My client had a reaction after the treatment I did with your product.',
    ],
    reponse: 'Votre cliente doit arrêter tout contact avec le produit, rincer immédiatement la zone s’il est encore en place, et consulter un professionnel de santé (médecin ou pharmacien) ; en cas de difficultés pour respirer ou de gonflement de la gorge, elle doit appeler le 15 ou le 112. Envoyez-nous le nom du produit, son numéro de lot, la date de la prestation et des photos, avec l’accord de la personne concernée. Gardez le produit et son emballage.',
    // Six sources dans la rédaction, cinq au plus en base (SOURCES_MAX) : l'ANSM colorations, redondante avec l'ANSM cosmétiques sur ces points, est retirée.
    sources: [ANSES_ARTICLE, ANSES_N28, ANSM_COSMETIQUES, SANTE_GOUV, URGENCES],
  },
  {
    code: 'F05', prudence: 'reaction', sujet: 'Santé, produit entré dans l’œil',
    question: 'Du produit est entré dans l’œil pendant la prestation, que faire ?',
    formulations: [
      'Du produit est entré dans l’œil de ma cliente pendant la prestation.', 'J’ai du produit dans l’œil, que dois-je faire ?',
      'Mon œil pique et brûle depuis le lash lift.', 'La colle ou le produit de lamination a coulé dans l’œil.', 'Product got into my eye, what should I do?',
    ],
    reponse: 'Arrêtez d’utiliser le produit et rincez immédiatement et abondamment l’œil à l’eau. Consultez ensuite un médecin ou un pharmacien, ou contactez un centre antipoison en indiquant le produit ; en cas de difficultés pour respirer ou de gonflement de la gorge, appelez le 15 ou le 112. Envoyez-nous le nom du produit, son numéro de lot et des photos de l’emballage et, si possible, de la zone touchée. Gardez le produit et son emballage.',
    sources: [produit('browlift-express-browx-pro-2-en-1', 'Brow Lift Express Brow.X Pro 2-en-1'), REGLEMENT_CONSOLIDE, ANSES_ARTICLE, ANSES_N28, URGENCES],
  },
  {
    code: 'F06', prudence: 'non_couvert', sujet: 'Santé, grossesse et allaitement',
    question: 'Puis-je utiliser ce produit pendant ma grossesse ou l’allaitement ?',
    formulations: [
      'Puis-je utiliser ce produit pendant ma grossesse ?', 'Mes clientes enceintes peuvent-elles faire un lash lift ou un brow lift ?',
      'Est-ce compatible avec l’allaitement ?', 'Y a-t-il une contre-indication pour les femmes enceintes ?', 'Can I use this product while pregnant or breastfeeding?',
    ],
    reponse: 'Cela dépend du produit. Pour le Gel Permanent et la Crème Neutralisante Thuya, la fiche indique de ne pas les utiliser pendant la grossesse et l’allaitement. Pour les autres produits, indiquez-nous le nom du produit, relisez sa notice et demandez conseil à un médecin, une sage-femme ou un pharmacien avant toute utilisation.',
    sources: [THUYA_GEL, THUYA_NEUTRALISANT],
  },
  {
    code: 'F07', prudence: 'info', sujet: 'Santé, âge minimum d’utilisation',
    question: 'À partir de quel âge peut-on utiliser ce produit ?',
    formulations: [
      'À partir de quel âge peut-on utiliser ce produit ?', 'Puis-je faire une teinture de sourcils à une mineure ?',
      'Y a-t-il un âge minimum pour un lash lift ou un brow lift ?', 'Ma cliente a 15 ans, est-ce possible ?', 'What is the minimum age to use this product?',
    ],
    reponse: 'L’âge minimum dépend du produit et figure sur sa notice ou son étiquette. Selon notre site, le Gel Permanent et la Crème Neutralisante Thuya ne s’utilisent pas sur les personnes de moins de 18 ans, et l’émulsion oxydante Élan est réservée aux professionnels et non destinée aux moins de 16 ans. Pour un autre produit, indiquez-nous son nom.',
    sources: [THUYA_GEL, THUYA_NEUTRALISANT, ELAN, REGLEMENT_CONSOLIDE],
  },
  {
    code: 'F08', prudence: 'non_couvert', sujet: 'Santé, peau lésée ou intervention récente',
    question: 'Puis-je utiliser le produit sur une peau abîmée, irritée ou après une intervention ?',
    formulations: [
      'Puis-je utiliser le produit sur une peau abîmée ou irritée ?', 'Ma cliente a une coupure ou une rougeur sur la paupière, est-ce possible ?',
      'Peut-on faire la prestation après une intervention sur les paupières ou les sourcils ?',
      'Ma cliente a eu une opération ou du microblading récemment, quand puis-je faire un brow lift ?',
      'Can I use this on irritated skin or after a cosmetic procedure?',
    ],
    reponse: 'Plusieurs fiches indiquent de ne pas utiliser le produit sur une peau irritée ou lésée, en cas d’éruption cutanée sur le visage, ou si les yeux sont infectés ou irrités. Pour une intervention récente (chirurgie, microblading, traitement médical), nous n’avons pas d’information : demandez l’avis du médecin ou du praticien qui a réalisé l’acte avant toute prestation. Indiquez-nous le produit concerné.',
    sources: [ELAN, THUYA_GEL, produit('earlybalm-pro', 'Early Balm Pro')],
  },
  {
    code: 'F09', prudence: 'info', sujet: 'Santé, usage par une personne non professionnelle',
    question: 'Puis-je utiliser vos produits moi-même à la maison sans être professionnelle ?',
    formulations: [
      'Puis-je utiliser vos produits moi-même à la maison ?', 'Ces produits sont-ils vendus aux particuliers ?',
      'Je ne suis pas esthéticienne, puis-je faire mon lash lift seule ?', 'Faut-il une formation pour utiliser ces produits ?',
      'Can I use your products at home if I’m not a professional?',
    ],
    reponse: 'Nos fiches produits indiquent : « Nous stockons des produits réservés à un usage professionnel uniquement. » Elles recommandent aussi de suivre une formation professionnelle avant d’utiliser ces produits. La DGCCRF rappelle que l’utilisation de ces produits par des particuliers non formés peut présenter de multiples risques. Indiquez-nous le produit concerné et lisez sa notice.',
    sources: [produit('thuya-teinture-sourcils-cils', 'teinture Thuya'), NOEMI, DGCCRF],
  },
  {
    code: 'F10', prudence: 'info', sujet: 'Santé, liste des ingrédients (INCI)',
    question: 'Où trouver la liste des ingrédients (INCI) d’un produit ?',
    formulations: [
      'Où trouver la liste des ingrédients (INCI) d’un produit ?', 'Pouvez-vous m’envoyer la composition de ce produit ?',
      'Je ne vois pas les ingrédients sur la fiche produit.', 'Quelle est la composition du développeur ?', 'Where can I find the ingredient list (INCI) of this product?',
    ],
    reponse: 'La liste des ingrédients, précédée du mot « Ingrédients », figure sur l’emballage du produit ou sur la notice jointe : c’est la référence. Sur le site, certaines fiches produits la reprennent dans une rubrique « Ingredients ». Si elle manque pour votre produit, indiquez-nous son nom et sa teinte exacte : [à personnaliser : réponse de l’équipe quand la liste des ingrédients manque sur la fiche].',
    sources: [REGLEMENT, THUYA_NEUTRALISANT, BRONSUN_CREME, DGCCRF],
  },
  {
    code: 'F11', prudence: 'info', sujet: 'Santé, présence d’un allergène précis',
    question: 'Ce produit contient-il de la PPD, de l’ammoniaque, du latex ou du parfum ?',
    formulations: [
      'Est-ce que ce produit contient de la PPD ?', 'Y a-t-il de l’ammoniaque dans cette teinture ?', 'Ce produit contient-il du latex ou du parfum ?',
      'Je suis allergique à un ingrédient, comment vérifier si le produit me convient ?', 'Does this product contain PPD, ammonia, latex or fragrance?',
    ],
    reponse: 'La liste des ingrédients de l’emballage, pour le produit exact et sa teinte, est la référence pour le vérifier. Sur certaines fiches, un « (+/-) » signifie que l’ingrédient peut être présent selon la teinte ; un parfum est signalé par « parfum » ou « aroma ». Selon l’ANSM, les mentions « sans PPD » ou « sans ammoniaque » ne garantissent pas l’absence de réaction allergique. En cas d’allergie connue, demandez conseil à un allergologue.',
    sources: [BRONSUN_CREME, REGLEMENT, ANSM_COLORATIONS, ANSES_N28],
  },
  {
    code: 'F12', prudence: 'info', sujet: 'Santé, fiche de données de sécurité (FDS)',
    question: 'Avez-vous la fiche de données de sécurité (FDS) de ce produit ?',
    formulations: [
      'Avez-vous la fiche de données de sécurité (FDS) de ce produit ?', 'Où trouver la FDS ou le MSDS d’un produit ?', 'J’ai besoin d’une FDS pour mon salon.',
      'Pouvez-vous m’envoyer la fiche de sécurité de ce flacon ?', 'Do you have the safety data sheet (SDS) for this product?',
    ],
    reponse: 'Pour un produit cosmétique fini, la réglementation européenne sur les produits chimiques (REACH) n’impose pas de fiche de données de sécurité. Les informations de sécurité figurent sur l’emballage et la notice : précautions d’emploi, ingrédients, numéro de lot. Pour un document du fournisseur, [à personnaliser : disponibilité d’une fiche de données de sécurité du fournisseur et procédure].',
    sources: [web('https://eur-lex.europa.eu/eli/reg/2006/1907/oj', 'Règlement (CE) n° 1907/2006 (REACH)'), web('https://www.inrs.fr/dam/inrs/CataloguePapier/ED/TI-ED-6483.pdf', 'INRS, ED 6483'), REGLEMENT],
  },
  {
    code: 'F13', prudence: 'info', sujet: 'Santé, produit périmé reçu',
    question: 'J’ai reçu un produit dont la date de péremption est dépassée, que dois-je faire ?',
    formulations: [
      'J’ai reçu un produit dont la date de péremption est dépassée.', 'Le produit livré est périmé, que dois-je faire ?',
      'La date limite d’utilisation de mon colis est déjà passée.', 'Mon flacon reçu a une date de durabilité dépassée.', 'I received a product that is past its expiry date.',
    ],
    reponse: 'Ne l’utilisez pas et, s’il est encore scellé, ne l’ouvrez pas. Envoyez-nous le numéro de commande, une photo nette de la date et du numéro de lot sur l’emballage et une photo du colis reçu, afin que nous examinions votre demande. Si vous l’avez déjà utilisé et constatez une réaction, dites-le-nous.',
    sources: [REGLEMENT, ANSM_COSMETIQUES, web('https://browxprofessionnel.com/pages/retours-echanges', 'Retours et échanges du site Brow.X Professionnel'),
      { type: 'equipe', url: null, titre: 'Pratiques de l’équipe Brow.X (synthèse anonymisée de la boîte SAV)', lu_le: '2026-11-26' }],
  },
  {
    code: 'F14', prudence: 'info', sujet: 'Santé, date de péremption dépassée chez soi',
    question: 'La date de péremption de mon produit est dépassée, puis-je encore l’utiliser ?',
    formulations: [
      'La date de péremption de mon produit est dépassée, puis-je encore l’utiliser ?', 'Mon flacon est périmé depuis quelques semaines, est-ce un problème ?',
      'Peut-on utiliser un produit après sa date de durabilité ?', 'Le produit a l’air normal mais la date est passée.', 'Can I still use a product after its expiry date?',
    ],
    reponse: 'Nous vous déconseillons d’utiliser un produit dont la date de durabilité minimale est dépassée : l’ANSM demande de la respecter. Une fois le produit ouvert, respectez aussi la durée d’utilisation après ouverture indiquée sur l’emballage. En cas de doute, ne l’utilisez pas. Si vous avez déjà utilisé le produit et constatez une réaction, dites-le-nous.',
    sources: [ANSM_COSMETIQUES, REGLEMENT, ANSES_ARTICLE],
  },
  {
    code: 'F15', prudence: 'info', sujet: 'Santé, lire une date de péremption',
    question: 'Comment lire la date de péremption et le symbole du pot ouvert sur l’emballage ?',
    formulations: [
      'Comment lire la date de péremption sur l’emballage ?', 'Que signifie le symbole du pot ouvert avec un chiffre ?', 'C’est quoi le sablier sur mon produit ?',
      'Je ne trouve pas la date limite sur le flacon.', 'What does the open jar symbol with a number mean?',
    ],
    reponse: 'La date de durabilité minimale est précédée d’un sablier ou de « à utiliser de préférence avant fin » ; elle s’écrit en mois et année, ou en jour, mois et année. Le pot ouvert suivi d’un nombre, par exemple 12M, indique pendant combien de mois le produit peut être utilisé après ouverture. Un produit de plus de 30 mois de durabilité peut n’indiquer que cette durée après ouverture.',
    sources: [REGLEMENT, ANSM_COSMETIQUES],
  },
  {
    code: 'F16', prudence: 'info', sujet: 'Santé, conservation après ouverture',
    question: 'Combien de temps puis-je garder le produit après ouverture et comment le conserver ?',
    formulations: [
      'Combien de temps puis-je garder le produit après ouverture ?', 'Comment conserver mes produits une fois ouverts ?', 'Quelle est la durée après ouverture de la teinture ?',
      'Faut-il garder le produit au frais ?', 'How long can I keep the product after opening it?',
    ],
    reponse: 'La durée après ouverture est propre à chaque produit : elle figure sur l’emballage (pot ouvert) et sur certaines fiches, par exemple 12 mois pour la teinture hybride Noemi et le Gel Permanent Thuya, 6 mois pour la colle OKO. Refermez bien le produit et évitez les écarts de température, la chaleur et le soleil direct ; Thuya précise de garder son gel au frais et à l’abri de la lumière.',
    sources: [NOEMI, THUYA_GEL, produit('oko-lash-lifting-glue-5-ml', 'colle OKO'), ANSM_COSMETIQUES],
  },
  {
    code: 'F17', prudence: 'info', sujet: 'Santé, changement de texture, d’odeur ou de couleur',
    question: 'Mon produit a changé de texture, d’odeur ou de couleur, puis-je encore l’utiliser ?',
    formulations: [
      'Mon produit a changé de texture, est-ce normal ?', 'Le flacon sent mauvais ou a une odeur différente.', 'La couleur du produit a viré, puis-je encore l’utiliser ?',
      'Il y a des taches ou des grumeaux dans mon gel.', 'My product smells strange and its colour has changed, can I still use it?',
    ],
    reponse: 'N’utilisez pas un produit dont l’aspect, la couleur ou l’odeur vous paraît anormal, ou qui contient un corps étranger : c’est la consigne de l’ANSM. Envoyez-nous le nom du produit, son numéro de lot, la date indiquée sur l’emballage, le numéro de commande et des photos du produit et de l’étiquette. Si vous l’avez déjà utilisé et constatez une réaction, dites-le-nous.',
    sources: [ANSM_COSMETIQUES],
  },
  {
    code: 'F18', prudence: 'reaction', sujet: 'Santé, signaler un effet indésirable',
    question: 'Où puis-je signaler un effet indésirable après l’utilisation d’un produit ?',
    formulations: [
      'Où puis-je signaler un effet indésirable après l’utilisation d’un produit ?', 'Comment déclarer une réaction à un produit cosmétique ?',
      'À qui signaler une allergie liée à un produit acheté chez vous ?', 'Je veux faire une déclaration de cosmétovigilance.',
      'Where can I report an adverse reaction to a cosmetic product?',
    ],
    reponse: 'Si la réaction est en cours, arrêtez le produit, rincez la zone et consultez un médecin ou un pharmacien ; en cas de difficultés pour respirer ou de gonflement de la gorge, appelez le 15 ou le 112. Vous pouvez déclarer l’effet sur le portail de signalement du ministère de la Santé (signalement.social-sante.gouv.fr) ; l’Anses est chargée de la cosmétovigilance. Prévenez-nous aussi : envoyez-nous le nom du produit, son numéro de lot, la date d’utilisation et des photos, et gardez le produit et son emballage.',
    sources: [SANTE_GOUV, ANSES_COSMETOVIGILANCE, web('https://signalement.social-sante.gouv.fr/', 'Portail de signalement des événements sanitaires'), ANSES_N28, URGENCES],
  },
];

// Actives : sans marqueur (H10 b). Inactives : semées, jamais candidates, à compléter dans le dépôt.
export const FICHES_SANTE_ACTIVES: readonly FicheSante[] = FICHES_SANTE.filter((f) => !porteUnMarqueur(f.reponse));
export const FICHES_SANTE_INACTIVES: readonly string[] = FICHES_SANTE.filter((f) => porteUnMarqueur(f.reponse)).map((f) => f.code);

const empreinteDe = (f: FicheSante): string => empreinteInformation(f.question, f.reponse, f.sources as unknown as Source[]);
// Empreintes des fiches actives (seules à pouvoir répondre), et de toutes les fiches semées (jamais candidates du chemin ordinaire de la base : une fiche
// santé ne répond que par son texte fixe, jamais réécrite par l'IA).
export const EMPREINTES_SANTE_ACTIVES: ReadonlyMap<string, FicheSante> = new Map(FICHES_SANTE_ACTIVES.map((f) => [empreinteDe(f), f]));
export const EMPREINTES_SANTE: readonly string[] = FICHES_SANTE.map(empreinteDe);

// Vrai pour une information de la base qui est une fiche santé validée (relu sur la ligne, jamais sur la saisie).
export const ficheSanteValidee = (i: { origine: string; creePar: string; modifieeParEquipe: boolean; empreinte: string }): boolean =>
  i.origine === 'equipe' && i.creePar === AUTEUR_SERVICE && !i.modifieeParEquipe && EMPREINTES_SANTE_ACTIVES.has(i.empreinte);

// Sujet de santé d'un message, plus large que le lexique du routeur (famille santé) et que SENSIBLE_BASE : allergie, composition et allergènes, grossesse,
// âge, péremption et conservation, aspect changé, œil, effet indésirable, fiche de sécurité, usage hors institut (décision 16). Il n'ouvre que le chemin
// santé de la base, en ombre (core/connaissance-reponse.ts) : un message lu ici à tort coûte un appel, puis suit le chemin d'avant (fiche non couverte).
const SUJET_SANTE: readonly RegExp[] = [
  /\b(?:perime\w*|peremption|expir\w*|expiry|durabilite|date limite|ddm|apres (?:son |l |l')?ouverture|une fois ouverts?|conserv\w*|au frais|after opening)\b/,
  /\b(?:ppd|paraphenylenediamine|ammoniaque|ammonia|latex|parfum|fragrance|composition|inci|allergene\w*|ingredients?)\b/,
  /\b(?:fds|msds|sds|fiche de (?:donnees de )?securite|safety data sheet)\b/,
  /(?:\boeil\b|\byeux\b|\beyes?\b|œil)/,
  /\b(?:enceinte\w*|grossesse|allait\w*|pregnan\w*|breastfeed\w*|age minimum|quel age|minimum age|moins de \d+ ans)\b/,
  /\b(?:effets? indesirables?|cosmetovigilance|adverse|rash|itch\w*|patch test|test cutane\w*|test d allergie)\b/,
  /\b(?:peau (?:abimee|lesee|irritee)|microblading|intervention|texture|odeur|grumeaux?|smells?|sent mauvais|a vire)\b/,
  /\b(?:reagi\w*|reagir|henne|sablier|pot ouvert|open jar|date est (?:passee|depassee))\b/,
  /\b(?:a la maison|at home|particuliers?|pas (?:une )?(?:estheticienne|professionnelle))\b/,
];
export const sujetSanteLu = (texte: string): boolean => {
  const p = plier(normaliserPourFiltre(texte)).replace(/['’]/g, ' ').replace(/\s+/g, ' ');
  return santeLue(texte) || sensibleBase(texte) || SUJET_SANTE.some((r) => r.test(p));
};
