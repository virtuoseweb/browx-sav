// DOCUMENTS-IA-1223 (relecture du 2026-12-23) : en attente de l'attestation, aucun classifieur ne lit le message ; les lexiques laissaient passer « c'est bon j'ai mon
// colis, je vous envoie quand même l'attestation » et la réclamation s'ouvrait. La réclamation F3 sans clic et la nouvelle demande du document exigent donc que CHAQUE
// mot écrit par la cliente soit compris : une liste fermée de mots qui n'annoncent ni réception, ni refus, ni question, et quelques phrases entières (dont « je n'ai
// toujours pas reçu mon colis »). Un mot hors liste : une personne lit. Module pur.
import { stripQuoted, texteSousCitation } from './anonymize.ts';
import { plier } from './route/texte.ts';

// Phrases entières, écrites sur le texte replié (sans accent ni apostrophe, lettre doublée réduite à une) et retirées avant la lecture mot à mot : seules, elles
// donnent un sens sûr à des mots que la liste refuse (« reçu », « pas », « colis »).
const COLIS = '(?:(?:mon|le|ce|ma|la|cete|notre|de|du) )?(?:colis|paquet|comande|livraison|marchandise)(?: (?:no |n |numero |num )?#?\\d{4,20})?';
const PHRASES: readonly RegExp[] = [
  // Elle confirme n'avoir rien reçu.
  new RegExp(`\\b(?:(?:car|et|que|a ce jour|malheureusement|efectivement) )*(?:je )?(?:nai|nous navons|navoir) (?:(?:malheureusement|toujours|a ce jour|efectivement|bien) )*(?:pas|rien|jamais)(?: (?:encore|toujours))? recu(?: ${COLIS})?(?: a ce jour)?\\b`, 'g'),
  new RegExp(`\\b${COLIS} (?:est (?:toujours )?introuvable|na (?:toujours |malheureusement )*(?:pas|jamais) ete (?:livre|recu)|nest (?:toujours |jamais )*(?:pas )?arive|non recue?)\\b`, 'g'),
  /\btoujours (?:pas|rien) recu\b/g,
  new RegExp(`\\b(?:je )?nai (?:toujours |malheureusement )*(?:pas|aucune) (?:de )?(?:traces?|nouveles?) ${COLIS}\\b`, 'g'),
  // Les vérifications que T7 lui demande.
  /\b(?:jai|nous avons|apres avoir) (?:bien |deja )?(?:verifie|demande|regarde|cherche|interoge)(?: (?:aupres de|aupres du|dans|chez|a))?(?: (?:mes|mon|ma|la|le|les|nos|notre|tous mes))? (?:voisins?|voisines?|voisinage|entourage|gardiene?|boite aux letres|boite a letres)(?:(?: et| ainsi que)?(?: (?:aupres de|aupres du|dans|chez|a))?(?: (?:mes|mon|ma|la|le|les|nos|notre))? (?:voisins?|voisines?|voisinage|entourage|gardiene?|boite aux letres|boite a letres))*\b/g,
  new RegExp(`\\bpersone na (?:rien )?(?:vu|recu|recupere)(?: ${COLIS})?\\b`, 'g'),
  // Ce que porte le document.
  new RegExp(`\\b(atestations?|latestation|documents?|formulaires?|declaration|reclamation)((?: (?:sur|lhoneur|honeur|de|non|reception|rempli\\w*|complete|signe|date|demande|dument|et))*) (?:pour|concernant|de|du|relati\\w*(?: a)?) ${COLIS}(?: non recue?)?`, 'g'),
  /\b(?:denegation|absence|defaut) de reception\b/g, /\bde non reception\b/g, /\bnon reception\b/g, /\bnon livraison\b/g,
  // Second envoi, après notre nouvelle demande.
  /\bcete fois(?: ci)?\b/g,
  // Politesses.
  /\bsi vous avez besoin (?:dautres?|dun autre|dune autre) (?:documents?|informations?|elements?|pieces?)\b/g, /\bjai oublie de (?:vous )?(?:joindre|metre|envoyer)\b/g,
  /\bjai bien (?:recu|pris note de) votre (?:mail|email|e mail|courriel|mesage|reponse)\b/g, /\b(?:acuser|confirmer|me confirmer) (?:la |sa |bone |la bone |de sa |de la )*reception\b/g,
  /\bvous pouvez (?:donc )?(?:ouvrir|lancer) (?:la|une|ma) (?:reclamation|enquete)\b/g, /\bnhesitez pas(?: a (?:me|nous) (?:contacter|recontacter))?(?: si besoin)?\b/g,
  /\b(?:envoye|provenance) (?:de|depuis) (?:mon|ma) (?:iphone|ipad|mobile|samsung|telephone|apareil android|galaxy)\b/g, /\benvoye depuis lapli\w* mail\w*(?: \w+)?\b/g,
  /\b(?:telecharg\w*|obten\w*|envoye a partir de|envoye avec) outlok(?: pour (?:ios|android|mac|windows))?\b/g, /\bgarant\w* sans virus(?: \w+){0,2}\b/g,
];

const MOTS = new Set(plier(
  're bonjour bonsoir madame monsieur mesdames mesieurs mademoisele chere chers cher equipe service client clients clientele sav a au aux tous toutes tout toute '
  + 'voici voila ci desous desus joint jointe joints jointes joindre joins trouverez trouver vouloir veuilez plait sil svp vous nous je me te vos votre mon ma mes le la les l un une des de du d en et ou y ce cet cete ces '
  + 'piece pieces anexe anexes atache pj fichier fichiers photo photos scan scane copie photocopie image images pdf jpg png format recto verso '
  + 'atestation atestations latestation datestation document documents doc docs declaration formulaire papier papiers justificatif justificatifs justificative justificatives element elements carte cni identite didentite passeport honeur lhoneur sur '
  + 'demande demandes demandee afin requis necesaire necesaires rempli remplie remplis remplies complete completes signe signes date dates dument bien comme convenu suite '
  + 'envoie envoi envoye envoyes envoyer transmets transmet transmetre transmis transfere adrese fais fait faire faisant parvenir renvoie retourne retournes retour reponse repondre '
  + 'mavez mavait aviez avez que qui pour par avec dans selon conformement ainsi atente latente reste restant disposition dinformation information informations complement complementaire complementaires concernant poursuivre litige traiter traitement suivi dosier '
  + 'merci remercie remercions remerciant remerciements beaucoup infiniment vraiment davance avance aide laide comprehension reactivite patience prie prions '
  + 'cordialement cdlt cdt bien sincerement salutations sinceres distinguees distinguee meileures meileure respectueusement amicalement '
  + 'bone bon bele beau jour journee journe soiree soire semaine wekend fin fetes fete dane anee ane joyeuses joyeux noel tres mail email courriel mesage reclamation ouvrir '
  + 'corrige corrigee nouveau nouvele version',
).split(' '));

// Signature en minuscules : après une formule de politesse, en toute fin de message, au plus trois mots, dont un nom connu, jamais un mot de cette liste. « Merci » n'en est pas une :
// « Merci, voici le document, tout est réglé » n'a pas de signature.
const FIN = /\b(?:cordialement|cdlt|cdt|sincerement|salutations(?: distinguees?| sinceres)?|respectueusement|bone (?:journe|journee|soire|soiree)|bien a vous)((?: [a-z]+){1,3})$/;
const PAS_UN_NOM = new Set(plier(
  'jai jais je tu il ele on ils eles nous cest cetait est etait sont suis ete ai as avons avait avaient ont a eu ne na nai ni pas plus rien jamais non oui si sinon ok okay mais car donc or sauf quand meme cas au ou '
  + 'colis paquet comande livraison livre livreur facteur poste recu recue recupere retrouve trouve arive finalement enfin hier matin aujourdhui demain ce ca cela stop atendez atendre anulez anuler inutile bon bone '
  + 'tout tous toute regle resolu fini termine clos classe clase afaire probleme souci bien rentre rentree reste '
  + 'rembourse remboursement rembourser renvoi renvoyer apelez apeler tel voisin voisine mari fils file mere pere',
).split(' '));

const mots = (texte: string): string[] => plier(texte.replace(/[#]/g, ' # ')).split(' ').filter((x) => x !== '' && x !== '#');

// Nom écrit en fin de message sans formule (« Dans l'attente de votre retour\nCamille Exemple ») : après une fin de phrase ou à la ligne, un à quatre mots en capitale
// initiale, dont un nom connu. Un message tout en capitales n'a pas de nom reconnaissable.
const PIED = /\s*Envoyé (?:de mon|de ma|depuis mon|depuis ma|depuis l['’]|à partir de|à partir d['’]|avec) ?(?:iPhone|iPad|mobile|Samsung|Galaxy|téléphone|smartphone|appareil|application|appli|Outlook|Yahoo|Gmail)[\p{L} ]{0,40}\s*$/iu;
const NOM_FINAL = /(?:[\n.!,]|\bretour|\bréponse|\bdisposition|\bavance)\s*((?:\p{Lu}[\p{L}'’-]*\.?[ \t\n]*){1,4})$/u;
function sansNomFinal(corps: string, estSignature: (x: readonly string[]) => boolean): string {
  const c = corps.trimEnd();
  if (c === c.toUpperCase()) return c;
  const m = NOM_FINAL.exec(c);
  return m === null || !estSignature(mots(m[1]!)) ? c : c.slice(0, c.length - m[1]!.length);
}

// `noms` : nom affiché de l'expéditrice, prénom de la commande ; admis partout. Une question ou un texte écrit sous la citation : une personne lit.
export function accompagnementSeul(textes: readonly string[], noms: readonly (string | null)[] = []): boolean {
  const connus = new Set(noms.flatMap((n) => (n === null ? [] : mots(n))));
  // Au moins un nom connu, et aucun mot courant : « Problème Résolu » n'est pas une signature.
  const estSignature = (x: readonly string[]): boolean => x.some((y) => connus.has(y)) && !x.some((y) => PAS_UN_NOM.has(y));
  return textes.every((texte) => {
    if (plier(texteSousCitation(texte)) !== '') return false;
    const corps = stripQuoted(texte).replace(/<?https?:\/\/\S+|\S+@\S+/g, ' ');
    if (corps.includes('?')) return false;
    let t = plier(sansNomFinal(corps.replace(PIED, ''), estSignature));
    for (const p of PHRASES) t = t.replace(p, (_m, document: unknown) => (typeof document === 'string' ? ` ${document} ` : ' '));
    t = t.replace(/ +/g, ' ').trim();
    const signature = FIN.exec(t)?.[1];
    if (signature !== undefined && estSignature(signature.trim().split(' '))) t = t.slice(0, t.length - signature.length);
    return t.split(' ').every((x) => x === '' || /^[\d#]+$/.test(x) || MOTS.has(x) || connus.has(x));
  });
}
