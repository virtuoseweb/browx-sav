// QUESTION-EN-PLUS-1223 (demande 861) : colis livré mais non reçu, la cliente demande aussi si sa première commande serait remboursée si elle en refait une, et dit
// avoir déjà fait une réclamation. L'attestation est partie (T7), la question n'a reçu aucune réponse et personne n'en a été averti. T7 part toujours ; quand le
// message pose une question à laquelle T7 ne répond pas, l'exécuteur rend la demande à l'équipe avec l'envoi, comme après une réponse d'attente
// (jobs/actions.ts estAttente). Liste fermée de ce que T7 traite : toute autre question revient à une personne. Au pire, l'équipe voit une demande de trop.
// Module pur.
import { plier } from './route/texte.ts';

// Écrit sur le texte replié : sans accent ni apostrophe, lettre doublée réduite à une.
const INTERROGE = /\b(?:savoir (?:si|ce|quel\w*|coment|quand|combien|ou)|me demande (?:si|coment|quand)|jaimerais savoir|voulais savoir|voudrais savoir)\b/;
// Ce que T7 traite : où est le colis, des nouvelles, quoi faire, est-ce normal, de l'aide, ouvrir une réclamation, être remboursée ou livrée de nouveau.
const TRAITE_PAR_T7 = new RegExp([
  String.raw`\bou (?:es|est|en est|en sont|se trouve\w*|sont|a ete|peut|il est|ele est)\b`,
  String.raw`\b(?:informations?|infos?|nouveles?|renseign\w*|suivi|explication\w*|expliquer|que se pase|quest ce qu\w*)\b`,
  String.raw`\b(?:que|quoi|coment) (?:dois je |puis je |doit on |peut on )?(?:faire|proceder)\b`, String.raw`\bcoment (?:cela|ca) se fait\b`, String.raw`\b(?:marche a suivre|demarches?|procedure)\b`,
  String.raw`\bnormal\b`, String.raw`\bretard\b`,
  String.raw`\b(?:m?aider|aide|verifier|regarder|voir avec|faire le necesaire|faire quelque chose|intervenir|localiser|retrouver)\b`,
  String.raw`\b(?:ouvrir|lancer|faire) (?:une |la )?(?:reclamation|enquete)\b`,
  String.raw`\b(?:rembours\w*|renvoyer|renvoi|re?xped\w*|nouvel envoi|envoyer (?:de nouveau|a nouveau|un autre))\b`,
  String.raw`\bquand\b.*\b(?:recevoir|recevrai|livr\w*|ariv\w*)\b`,
].join('|'));
// Sujets que T7 ne traite jamais, même à côté d'un mot de la liste : une autre commande, des produits en double, une réclamation déjà faite.
const AUTRE_COMMANDE = /\b(?:(?:nouvele|autre|seconde|deuxieme) comande|(?:re)?comander (?:a nouveau|de nouveau)|recomande\w*|(?:refaire|repaser|refais|repase|refase|repaserai) (?:une |ma |la )?comande|racheter|en double)\b/;
const RECLAMATION_FAITE = /\b(?:jai|nous avons|on a) (?:deja |bien )*(?:fait|ouvert|depose|lance|efectue|envoye|rempli|signale) (?:deja )?(?:une |la |ma |mon |lune |des )?(?:reclamation|enquete|declaration|atestation|litige)\b|\b(?:reclamation|enquete) (?:est )?(?:deja )?en cours\b/;

// Un retour à la ligne simple coupe souvent une phrase (e-mail en texte brut) ; une ligne vide la termine.
const phrases = (texte: string): string[] =>
  texte.replace(/https?:\/\/\S+/g, ' ').replace(/\r\n?/g, '\n').split(/\n\s*\n/).flatMap((p) => p.replace(/\n/g, ' ').match(/[^.!?…]+[.!?…]*/g) ?? []);

// `texte` : ce que la cliente a écrit, citation et champs du formulaire retirés (jobs/entree.ts texteDuMessage).
export function questionHorsT7(texte: string): boolean {
  if (RECLAMATION_FAITE.test(plier(texte))) return true;
  return phrases(texte).some((ph) => {
    const t = plier(ph);
    if (t === '' || !(ph.includes('?') || INTERROGE.test(t))) return false;
    return AUTRE_COMMANDE.test(t) || !TRAITE_PAR_T7.test(t);
  });
}
